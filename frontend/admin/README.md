# XBoard 管理端

源码来自 [Xboard 97321b6](https://github.com/mydss-dev/Xboard/tree/97321b66206bbee2a1366d1b84705cea182ce29f/frontend/admin)，使用原 Shadcn 界面。

用 Node.js 24 在本目录运行 `npm ci --ignore-scripts`、`npm test` 和 `npm run build`。Rust 从 `frontend/admin/dist` 提供静态资源，并在 HTML 注入管理路径。页面与 API 同源，刷新子页面时保留管理路径。修改安全路径后，管理端会用新地址重新加载。

单独开发用 `npm run dev`，按 `.env.example` 设置 API 地址和管理路径。独立 Pages 打包命令为 `npm run build:cloudflare`，使用根路径。两种构建都会重建 dist 目录。

分支 CI 在隔离的 PostgreSQL 和本机临时 HTTP 端口上运行 [浏览器测试](../smoke.py)。插件由 Rust 内置，管理端保留配置和启停操作。
