# 星启Ai — 生产镜像（零第三方依赖，仅 Node 官方镜像 + 项目文件）
FROM node:24-alpine

WORKDIR /app

# 只拷贝运行必需的文件；data/ 通过卷挂载（不写进镜像）
COPY package.json server.mjs ./
COPY public ./public

# 数据目录（SQLite + 输出图片），由 compose 挂载到宿主机卷
RUN mkdir -p /app/data/outputs

# 服务器上监听 0.0.0.0；本地默认仍是 127.0.0.1
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787

EXPOSE 8787

# 健康检查：/api/health 返回 200
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "server.mjs"]
