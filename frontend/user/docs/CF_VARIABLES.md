# Cloudflare Pages 变量配置

项目：xboard-user。入口：Workers 和 Pages → xboard-user → 设置 → 变量和机密。生产与预览环境分别配置；当前已核对两类基础配置。

## 核心配置：已设置

| 变量 | 当前值 | 用途 |
| --- | --- | --- |
| XBOARD_API_BASE | https://api-xiao.top/ | Worker 后端代理目标；运行时和构建时均使用 |
| XBOARD_SUBSCRIPTION_PATH | /3ilzA | 原有订阅代理路径；构建时生成路由，Worker运行时识别 |
| NODE_VERSION | 22.16.0 | Pages构建Node版本；源码.node-version也已固定 |
| VITE_APP_NAME | Litchi | 网页品牌名 |
| VITE_API_BASE_URL | / | 前端使用同域API；正式构建脚本强制为/ |
| VITE_ENABLE_MOCK | false | 关闭演示数据；正式构建脚本强制为false |

其中 XBOARD_API_BASE 和 XBOARD_SUBSCRIPTION_PATH 必填；其余为已经固定或有默认值的构建与前端设置。

构建命令：npm run build:cloudflare。输出目录：dist。生产分支：master。

## 可选：TG客服和群链接，目前为空

| 变量 | 建议格式 |
| --- | --- |
| VITE_SUPPORT_TELEGRAM_CONTACT_LABEL | 客服名称或@用户名 |
| VITE_SUPPORT_TELEGRAM_CONTACT_URL | https://t.me/实际客服用户名 |
| VITE_SUPPORT_TELEGRAM_GROUP_LABEL | 群组显示名称 |
| VITE_SUPPORT_TELEGRAM_GROUP_URL | https://t.me/实际群名 或 https://t.me/+实际邀请代码 |

未填写时前端显示暂未配置。这四项只影响客服与群组入口，不是Telegram账号绑定开关；绑定需要后端配置机器人与is_telegram。

## 其他可选项：每项备注

| 变量 | 默认/为空行为 | 用途与填写要求 |
| --- | --- | --- |
| VITE_DOWNLOAD_V2RAYN_WINDOWS | 代码内v2rayN 7.19.5 Windows安装包 | 覆盖Windows客户端下载地址；填写公开HTTPS图形客户端安装包 |
| VITE_DOWNLOAD_V2RAYN_MAC_INTEL | 代码内v2rayN 7.19.5 macOS x64安装包 | 覆盖Intel Mac下载地址 |
| VITE_DOWNLOAD_V2RAYN_MAC_ARM | 代码内v2rayN 7.19.5 macOS arm64安装包 | 覆盖Apple Silicon Mac下载地址 |
| VITE_DOWNLOAD_CLASH_WINDOWS | 显示mihomo官方客户端指引 | 可填写实际Windows图形客户端安装包，勿填纯核心包 |
| VITE_DOWNLOAD_CLASH_MAC_INTEL | 显示mihomo官方客户端指引 | 可填写实际Intel Mac图形客户端安装包 |
| VITE_DOWNLOAD_CLASH_MAC_ARM | 显示mihomo官方客户端指引 | 可填写实际Apple Silicon Mac图形客户端安装包 |
| VITE_NODE_STATUS_API_PATH | /api/v1/user/server/fetch | 节点状态只读API路径，必须与后端实际路由一致 |
| VITE_NODE_STATUS_REFRESH_INTERVAL_MS | 15000 | 节点状态轮询间隔，毫秒；填有效正整数 |

## 旧版遗留

XBOARD_FRONTEND_CONFIG 是旧主题遗留变量，新版源码不再读取；可删除，但本次保留以便旧版回退。

VITE_变量会编译到浏览器资源中，只放公开信息，不放API密钥、密码、机器人Token。改动后重新部署才会更新前端资源；XBOARD_SUBSCRIPTION_PATH也需要重新构建路由。

前端无需配置GitHub Token、Cloudflare API Token、数据库密码、支付密钥或Telegram机器人Token；这些属于GitHub集成或后端服务配置。

Cloudflare Pages目前没有独立的变量备注字段；每个变量的逐行注释保存在仓库.env.example，本表提供中文查阅入口。不要把#备注拼到CF变量值后面。
