# Circle Bot

开发进行中

## DSH 网页代理

在仓库根目录 `.env` 中设置 `CIRCLE_DSH_WEB_PORT=48000` 并重启。该端口供管理台打开 DSH 网页，`DSH_PORT` 供后端连接 DSH。本机使用时可设 `CIRCLE_DSH_WEB_PORT=0` 随机分配。

服务器部署时，将 `CIRCLE_PUBLIC_ORIGIN` 设为浏览器实际访问的管理台地址，例如 `http://192.168.1.20:5173`。管理台和代理会监听所有 IPv4 网卡，DSH 网页使用同一主机的 `48000` 端口。留空时仅监听本机。

使用 HTTPS 时填写 `https://bot.example.com` 这样的管理台地址。两个服务均监听回环地址，由反向代理在服务器外网地址的管理台端口和 `CIRCLE_DSH_WEB_PORT` 端口终止 TLS，分别转发至本机管理台和网页代理，保留含端口的 Host 并支持 WebSocket。
