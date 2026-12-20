# 星启Ai（XingQi AI）

本地运行的 AI 影像创作台：**AI 换脸 / AI 生图 / 换发型 / 换背景 / 换衣服 / 风格库**，星空主题。
纯 Node.js 后端（零第三方依赖，Node ≥ 22.5）+ 本地化的前端（原生 ESM + MediaPipe 人脸模型）。

> 本机默认只监听 `127.0.0.1`，别人无法访问；要给别人用，见下方 [部署到云服务器](#部署到云服务器)。

## 功能

- **AI 换脸**：上传目标图 → 圈选人脸 → AI 生成提示词 → 调用图像模型 → 结果可下载
- **AI 生图**：描述想拍的效果，AI 生成拍摄方案（摘要 / 提示词 / 角度 / 风格要点）→ 一键出图，支持多轮修改
- **换发型 / 换背景 / 换衣服**：人像编辑
- **风格库 / 版本历史 / 额度与管理员账户体系**
- **人脸计算在浏览器本地完成**（MediaPipe FaceLandmarker / ImageSegementer），不依赖云端
- **可插拔 AI 接口**：任意 OpenAI 兼容的国内外 API 均可接入（见下）

## 快速开始

```powershell
cd local-face-studio
node server.mjs
# 打开 http://127.0.0.1:8787/
```

- 首次启动自动创建管理员：`demo` / `demo1234`（可用 `.env` 的 `DEMO_USER` / `DEMO_PASSWORD` 改）
- **不需要 `npm install`**（只用 Node 内置模块 + 全局 `fetch`）

## 接入 AI 接口

优先级：**页面「兼容 API」设置（存于 SQLite）> `.env` 环境变量 > mock 模式**。

### 方式 A：在网页里填（推荐，管理员）
1. 用管理员登录 → 右侧「**AI 连接方式**」下拉选 **兼容 API**
2. 填 接口地址 / 分析接口 / 分析模型 / 图片编辑模型 / API 密钥 → 勾选「允许已登录账户使用」→ **保存设置**
3. 点「**测试分析**」验证连通性
4. 回首页即可使用

### 方式 B：`.env`
复制 `.env.example` 为 `.env`，填：
```
AI_BASE_URL=https://api.openai.com/v1
AI_API_KEY=sk-xxxx
AI_MODEL=gpt-4o-mini
AI_IMAGE_MODEL=gpt-image-1
```
保存后重启 `node server.mjs`。

### 方式 C：不填 key = mock 模式
分析返回模板提示词；生成把输入图回显，用于跑通界面流程。

### 常见兼容接口（OpenAI 兼容端点）
| 服务 | 接口地址示例 |
|---|---|
| OpenAI | `https://api.openai.com/v1` |
| Azure OpenAI | `https://<资源>.openai.azure.com/openai/v1`（或兼容网关） |
| 通义千问（阿里云百炼） | `https://dashscope.aliyuncs.com/compatible-mode/v1` |
| 豆包 / 火山方舟 | `https://ark.cn-beijing.volces.com/api/v3` |
| 智谱 | `https://open.bigmodel.cn/api/paas/v4` |
| DeepSeek | `https://api.deepseek.com/v1` |
| 硅基流动 / OpenRouter 等 | 各自的兼容地址 |

- 文本分析支持 `/chat/completions` 与 `/responses`
- 图像生成会自动尝试：`/images/edits`（multipart）→ `/images/generations`（带 `image` 字段）→ `/chat/completions`（chat 式图像模型）；返回兼容 `b64_json` / `url` / chat 内嵌 data-url
- 换脸效果取决于所接图像模型是否支持带参考图的编辑

## 部署到云服务器

想把网站开放给**其他人**访问，需要部署到一台公网服务器（本机默认 `127.0.0.1` 只有自己能用）。

### 方式 1：一键脚本（Ubuntu/Debian 等，推荐）
```bash
# 登录到你的云服务器（root）
apt-get update && apt-get install -y git
git clone https://github.com/95hm85d6wg-gif/xingqi-ai.git /opt/xingqi-ai
cd /opt/xingqi-ai
nano .env        # 填 AI_BASE_URL / AI_API_KEY / AI_MODEL / AI_IMAGE_MODEL，并改 DEMO_PASSWORD

# 有域名（A 记录指向这台服务器的公网 IP）时：
DOMAIN=ai.example.com bash deploy/deploy.sh
# 没有域名、只想先 IP 直连：
#   bash deploy/deploy.sh    → 服务在 127.0.0.1:8787，再用你的反代/负载均衡暴露
```
脚本会：安装 Node ≥ 22 → 建 `xingqi` 系统用户 → 写 systemd 服务（崩溃自动重启）→ 配好 Caddy（有域名时自动 HTTPS）→ 自检健康。

**安全组 / 防火墙要放行**：有域名时放行入站 **80、443**；纯 IP 访问则自己决定放行端口。

### 方式 2：Docker Compose
```bash
cp .env.example .env    # 填 AI_*，改 DEMO_PASSWORD
docker compose up -d --build                    # 应用容器，仅宿主机 127.0.0.1:8787
cp Caddyfile.example Caddyfile                  # 有域名时：改成你的域名
docker compose --profile https up -d            # 应用 + Caddy（80/443，自动 HTTPS）
```
- 数据挂载在 `./data`（SQLite + 输出图），重建容器不丢数据。
- 容器内 `HOST=0.0.0.0` 让 Docker 网络能访问，宿主机端口映射只绑 `127.0.0.1`，不直接暴露公网。

### 方式 3：局域网 / 直接公网端口（不走域名）
```bash
HOST=0.0.0.0 PORT=8787 node server.mjs
# 别人访问 http://<服务器公网IP>:8787/  （记得放行防火墙/安全组）
```
> 注意：这种是明文 HTTP，登录 cookie 不加密传输；只建议内网或临时测试用。对外请用 HTTPS。

### 上线后必做
1. **改掉默认管理员密码**：网页「账户管理」→ 重置密码（或 `.env` 里启动前就设 `DEMO_PASSWORD=强密码`）。
2. **公网会让所有人共用你的 AI 密钥/额度**：给账户设低额度，定期看 `image_quota_used`。
3. 不要把 `data/` 或 `.env` 给任何人；服务器上 `.env` 权限设 600。
4. 域名 + HTTPS（Caddy 已自动）：在云厂商控制台放行**入站 80/443**，并把域名 A 记录指向服务器公网 IP。

## 后台管理（管理员）

右上角「**账户管理**」对话框（仅 `role=owner` 可见）：
- 创建账户：用户名 / 初始密码（留空自动生成临时密码）/ 额度（张）/ 角色
- 所有账户：改额度、重置密码、启用/禁用、删除
- 普通用户看不到管理按钮，访问管理接口返回 403

也可以直接调接口（需管理员 cookie）：
```
GET  /admin/users
POST /admin/user   {action:'create', name, password?, quota, role}
                   {action:'quota', id, quota}
                   {action:'set-password', id, password?}
                   {action:'disable'|'enable'|'delete', id}
                   {action:'role', id, role}
```

## API 一览（后端已实现）

- **账号**：`/api/account/login|logout|current|password`
- **配置**：`/api/config`、`/api/health`、`/api/compatible-api`（GET/POST）、`/api/compatible-api/test-analysis`
- **分析**：`/api/analyze`、`/api/side-landmarks`、`/api/target-view`
- **生成**：`/api/edit`、`/api/output-jobs`（队列，`?preview` / `?download` / `?result`）、`/api/creative-plan`、`/api/creative-edit-plan`、`/api/visual-check`
- **数据**：`/api/style-library`(+remove)、`/api/creative-history`(+favorite)、`/api/swap-draft`、`/api/save`
- **未实现（4xx）**：激活码登录 `/api/account/activation`、卡密兑换 `/api/account/image-card`、首次设置 `/api/account/setup`

数据存于 `data/app.sqlite`（node:sqlite），成片在 `data/outputs/`（运行时生成，已 `.gitignore`）。

## 文件结构

```
local-face-studio/
  server.mjs            # 后端：账号/会话、API、任务队列、AI 适配器、管理员、静态服务
  .env.example          # 环境变量模板
  public/               # 前端
    login.html / workspace.html
    app.js / *.mjs      # 业务逻辑（换脸/生图/人脸度量）
    style.css / xingqi-theme.css
    xingqi-admin.js     # 管理界面脚本
    vision/v1/...       # MediaPipe 模型 + wasm
  data/                 # 运行时数据（SQLite + 输出图）— gitignore
  docs/screenshots/     # 界面截图
  docs/FRONTEND.md      # ★ 前端修改指南：架构 / 入口行号 / API 契约 / 改造配方
  deploy/deploy.sh      # 云服务器一键部署（Node + systemd + 可选 Caddy HTTPS）
  Dockerfile            # 生产镜像（node:24-alpine）
  docker-compose.yml    # 应用 + 可选 Caddy 自动 HTTPS
  Caddyfile.example     # Caddyfile 模板
  test-*.mjs            # CDP 冒烟测试（需 Chrome --remote-debugging-port=9333）
```

## 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` / `AI_IMAGE_MODEL` / `AI_VISION_MODEL` | AI 接口（`.env` 备用；网页保存的兼容 API 优先） | OpenAI 默认值 / 空 |
| `PORT` | 监听端口 | `8787` |
| `HOST` | 监听地址；本地默认 `127.0.0.1`，服务器/局域网设 `0.0.0.0` | `127.0.0.1` |
| `DEMO_USER` / `DEMO_PASSWORD` | 首次启动（用户表为空时）创建的初始管理员 | `demo` / `demo1234` |

## 界面

星空主题：深空底 `#070a1a` + 纯 CSS 星点闪烁 + 蓝紫渐变强调。
截图见 [docs/screenshots](docs/screenshots)。

**想改前端？** 先看 [docs/FRONTEND.md](docs/FRONTEND.md) —— 什么时候该改哪个文件、
app.js 里每个流程的函数与行号、前后端 API 契约、常见改动配方（改品牌/换配色/加按钮/换排版/改提示词）以及必知的坑。

## 安全说明

- 仅监听 `127.0.0.1`（本机，别人访问不到）
- 会话 cookie：HttpOnly、SameSite=Lax；本地 http 用 `face_session`
- API 密钥保存在 `data/app.sqlite` 的 `kv` 表（明文，仅本机）；`.env` 中的密钥同样只在本机 —— **不要把 `data/` 或 `.env` 提交/发给别人**
- 默认管理员密码 `demo / demo1234` 请在「账户管理」里尽快改掉

## 免责声明

- 前端界面与 MediaPipe 资源来自对公开站点的逆向与分析，仅供学习与研究；
  若用于公开/商业用途，请自行确认相关素材与代码的许可与合规性。
- 使用生成式 AI 处理人物肖像请遵守当地法律法规与所接服务商的使用条款。

## License

MIT（见 [LICENSE](LICENSE)）—— 第三方/原站素材不在 MIT 覆盖范围内。
