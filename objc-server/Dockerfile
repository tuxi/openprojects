# go.mod 要求 go 1.26；官方镜像固定 GOTOOLCHAIN=local，基础镜像必须匹配 go.mod
FROM golang:1.26-alpine AS build
# 国内服务器到 proxy.golang.org 不通；goproxy.cn 海外亦可用，CI 不受影响
ENV GOPROXY=https://goproxy.cn,direct
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -o /out/server ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
USER app
COPY --from=build /out/server /server
EXPOSE 8080
ENTRYPOINT ["/server"]
