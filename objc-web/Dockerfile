# 构建上下文为仓库根（docker compose 中 context: ..），
# 因为 tsconfig 的 @objc/api-client 指向 ../packages/api-client/src/index.ts。
FROM node:22-alpine AS build
WORKDIR /app
COPY objc-web/package.json objc-web/package-lock.json* ./objc-web/
RUN cd objc-web && npm ci
COPY objc-web/ ./objc-web/
COPY packages/api-client/ ./packages/api-client/
WORKDIR /app/objc-web
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=build /app/objc-web/.next/standalone ./
COPY --from=build /app/objc-web/.next/static ./.next/static
COPY --from=build /app/objc-web/public ./public
EXPOSE 3000
# 默认只绑容器 hostname IP，会导致容器内 127.0.0.1 健康检查与宿主端口映射失效
CMD ["node", "server.js", "-H", "0.0.0.0"]
