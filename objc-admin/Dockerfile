# 构建上下文为仓库根（docker compose 中 context: ..），
# 因为 tsconfig 的 @objc/api-client 指向 ../packages/api-client/src/index.ts。
FROM node:22-alpine AS build
WORKDIR /app
COPY objc-admin/package.json objc-admin/package-lock.json* ./objc-admin/
RUN cd objc-admin && npm ci
COPY objc-admin/ ./objc-admin/
COPY packages/api-client/ ./packages/api-client/
WORKDIR /app/objc-admin
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/objc-admin/dist /usr/share/nginx/html
COPY --from=build /app/objc-admin/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
