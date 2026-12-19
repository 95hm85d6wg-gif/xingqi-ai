#!/usr/bin/env bash
# 星启Ai 一键部署脚本（在 Linux 云服务器上以 root 运行）
# 适用：Ubuntu 22.04 / 24.04（Debian 12 也可），x86_64
#
# 用法：
#   1) 先在服务器上装好 git 并克隆仓库（或把项目目录上传到 /opt/xingqi-ai）
#   2) cd /opt/xingqi-ai/deploy && sudo bash deploy.sh
#
# 可选环境变量：
#   APP_DIR=/opt/xingqi-ai      项目目录（默认脚本上级目录的上级）
#   DOMAIN=ai.example.com        有域名时一并安装 Caddy 并自动 HTTPS
#   PORT=8787                    应用内部端口（默认 8787）
#   APP_USER=xingqi              运行服务的系统用户（默认 xingqi）
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
DOMAIN="${DOMAIN:-}"
PORT="${PORT:-8787}"
APP_USER="${APP_USER:-xingqi}"
NODE_MAJOR=22

log() { printf '\n\033[1;36m[星启Ai 部署]\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31m[错误]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "请用 root 或 sudo 运行本脚本"
[ -f "$APP_DIR/server.mjs" ] || die "在 $APP_DIR 没找到 server.mjs，请确认 APP_DIR 指向项目目录"

# ---------- 1. 安装 Node.js ----------
if command -v node >/dev/null 2>&1; then
  CUR_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
else
  CUR_MAJOR=0
fi
if [ "$CUR_MAJOR" -lt "$NODE_MAJOR" ]; then
  log "安装 Node.js ${NODE_MAJOR}.x（当前：$(node -v 2>/dev/null || echo 无)）"
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg
    curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR}.x | bash -
    apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    dnf module install -y nodejs:${NODE_MAJOR}/common
    dnf install -y nodejs
  elif command -v yum >/dev/null 2>&1; then
    curl -fsSL https://rpm.nodesource.com/setup_${NODE_MAJOR}.x | bash -
    yum install -y nodejs
  else
    die "未识别的包管理器，请手动安装 Node.js >= ${NODE_MAJOR}"
  fi
fi
log "Node 版本：$(node -v)（要求 >= 22.5）"

# ---------- 2. 创建运行用户 ----------
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  log "创建系统用户 $APP_USER"
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
fi

# ---------- 3. 准备数据目录与 .env ----------
mkdir -p "$APP_DIR/data/outputs"
touch "$APP_DIR/.env"
chown -R "$APP_USER:$APP_USER" "$APP_DIR/data"
# 让运行用户能读代码、读 .env；.env 只有本人可读
chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"

ensure_env() {
  local key="$1" val="$2"
  if ! grep -qE "^${key}=" "$APP_DIR/.env"; then
    printf '%s=%s\n' "$key" "$val" >> "$APP_DIR/.env"
  fi
}
ensure_env HOST "127.0.0.1"
ensure_env PORT "$PORT"

if ! grep -qE '^AI_API_KEY=.+' "$APP_DIR/.env"; then
  log "⚠️  .env 里还没有 AI_API_KEY。稍后编辑 $APP_DIR/.env 填入 AI_BASE_URL/AI_API_KEY/AI_MODEL/AI_IMAGE_MODEL 后重启服务，"
  log "    或直接用管理员登录网页在「兼容 API」表单里配置。"
fi

# ---------- 4. 安装 systemd 服务 ----------
log "写入 systemd 服务 /etc/systemd/system/xingqi-ai.service"
cat > /etc/systemd/system/xingqi-ai.service <<EOF
[Unit]
Description=星启Ai (XingQi AI) local face studio server
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=HOST=127.0.0.1
Environment=PORT=${PORT}
EnvironmentFile=${APP_DIR}/.env
ExecStart=$(command -v node) ${APP_DIR}/server.mjs
Restart=always
RestartSec=3
# 安全加固
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
# 可写的只有 data 目录
ReadWritePaths=${APP_DIR}/data
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable xingqi-ai.service
systemctl restart xingqi-ai.service
sleep 2
systemctl --no-pager --full status xingqi-ai.service | sed -n '1,12p' || true

# ---------- 5. 验证 ----------
for i in 1 2 3 4 5; do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
  log "服务已启动：http://127.0.0.1:${PORT}/api/health OK"
else
  echo "服务未通过健康检查，最近日志："
  journalctl -u xingqi-ai.service -n 30 --no-pager || true
  die "服务启动失败，请查看上面日志"
fi

# ---------- 6. （可选）域名 + HTTPS：Caddy ----------
if [ -n "$DOMAIN" ]; then
  log "安装 Caddy 并配置 HTTPS（域名 $DOMAIN）"
  if ! command -v caddy >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
      apt-get update -y && apt-get install -y caddy
    else
      die "该发行版请手动安装 Caddy 后自行配置反代到 127.0.0.1:${PORT}"
    fi
  fi
  cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    encode zstd gzip
    reverse_proxy 127.0.0.1:${PORT} {
        flush_interval -1
    }
}
EOF
  systemctl enable caddy >/dev/null 2>&1 || true
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
  log "Caddy 已配置；请确认域名 $DOMAIN 的 DNS A 记录已指向本机公网 IP，并放行 80/443 端口。"
  log "打开：https://${DOMAIN}/"
else
  log "未提供 DOMAIN：服务只监听 127.0.0.1:${PORT}。"
  log "要用域名/HTTPS 访问，可重跑：DOMAIN=你的域名 bash $0"
  log "或使用 Nginx/云负载均衡把 80/443 反代到 127.0.0.1:${PORT}。"
fi

# ---------- 7. 防火墙提示 ----------
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi active; then
  log "检测到 ufw 已启用，放行端口 80/443（若有）…"
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

cat <<EOF

============================================================
  星启Ai 部署完成 ✅
  服务管理：
    systemctl status xingqi-ai     # 查看状态
    journalctl -u xingqi-ai -f     # 查看日志
    systemctl restart xingqi-ai    # 改完 .env 后重启
  配置文件：${APP_DIR}/.env
  数据目录：${APP_DIR}/data   （SQLite + 输出图）
  默认管理员：${APP_DIR}/.env 里的 DEMO_USER / DEMO_PASSWORD
  记得：1) 改掉默认管理员密码；2) 把 .env 的 AI_* 填好或网页里配「兼容 API」。
============================================================
EOF
