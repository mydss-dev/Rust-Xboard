# Litchi iOS 风格测试主题

基于 Nice-Derrick/DK_Theme，保留原项目 MIT 许可证。此目录为独立二开版本。

## 启动与构建

安装依赖：`npm ci`。开发配置使用 `.env.development.local`，可设置 `VITE_ENABLE_MOCK=true` 本地演示。

生产构建使用 `.env.production.local`：

```env
VITE_APP_NAME=Litchi
VITE_API_BASE_URL=/
VITE_ENABLE_MOCK=false
```

执行 `npm run lint`、`npm run test:account`、`npm run test:navigation`、`npm run test:usability`、`npm run build`。输出目录为 `dist/`。

正式项目通过 Cloudflare Pages 的 Git 集成自动部署，构建方式以 README.md 为准。Worker 从 Cloudflare 环境变量读取后端与订阅路径，保留 API、订阅、服务端与 WebSocket 代理。不要在源码中写入账号、密码或订阅凭证。

## 功能归属

- `features/auth/auth-context.tsx`：账户和订阅的共享 React Query 缓存；账户更新通过同一组 accountKeys 或 refreshAccount 刷新。
- `pages/settings-page.tsx`：账户中心，统一管理通知、外观、改密和订阅重置。首页提醒仅展示已保存状态。
- `components/support-dialog.tsx`：账户页的支持弹层，未配置时保留 Telegram 入口并显示“暂未配置”。
- `components/announcements.tsx`：总览公告区域；无公告或请求失败时不保留空卡。
- `pages/tickets-page.tsx`：桌面双栏；手机使用带焦点管理的全屏会话，消息区与输入区正常占位，visualViewport 跟随可视区域变化。
- `components/subscription-qr-dialog.tsx`：订阅二维码共用弹窗，地址默认折叠。
- `lib/api/normalizers/`：接口字段适配；未提供在线检测信息为未知，佣金明细未提供与空数组分开处理。

手机全局顶部空栏已移除，账户外观保留系统、浅色和深色选项。登录注册页使用独立 AuthLayout。桌面订阅摘要按内容可用宽度出现。

## 验证范围

已检查 320 / 375 / 393px 手机布局、横屏二维码和 1440px 桌面布局；本地演示验证通知保存跨页同步、工单回复和关闭确认取消、外观选择、文档详情。数据适配有独立测试。真实支付、提现、划转、改密、重置订阅及真实工单写入不属于只读验收。iOS 实机软键盘还需要实际设备体验。

## 支持与公告配置

Telegram 客服与群组始终保留入口。将下面变量填入 `.env.production.local`，然后重新构建部署。URL 支持 `https://t.me/用户名`、`https://t.me/+邀请代码` 或 `https://telegram.me/用户名`；空值与原示例占位值显示“暂未配置”。LABEL 可填写 @用户名或自定义显示名。

```env
VITE_SUPPORT_TELEGRAM_CONTACT_LABEL=
VITE_SUPPORT_TELEGRAM_CONTACT_URL=
VITE_SUPPORT_TELEGRAM_GROUP_LABEL=
VITE_SUPPORT_TELEGRAM_GROUP_URL=
```

总览顶部显示最新公告，全部公告使用 `/announcements` 页面；列表与正文共享 `notices` 查询。手机端详情通过 URL 参数打开，返回列表保留搜索；电脑端并排阅读。

## 账户中心与扩展服务

账户首页只保留账户服务、偏好和账户管理入口。邮件通知使用 `/settings?panel=notifications` 弹层，旧 `/settings/notifications` 自动跳转；账户安全使用 `/settings/security`；工单和文档在账户页统一收进获取支持。DK 原版没有完整 i18n，当前不显示语言切换空壳。

Telegram 绑定状态读取 user.info 的 telegram_id，服务开关读取 user.comm/config 的 is_telegram；未开启时不请求机器人信息、不提供立即绑定。开启后从 getBotInfo 获取站点机器人，用户自行在机器人发送绑定或解绑命令，前端不自动发送。客服/群组配置不等于账户绑定配置。

礼品卡使用 `/gift-card`：types / history 只读查询，check 查询真实权益与 can_redeem，redeem 仅在用户确认后发送一次，不自动重试。盲盒查询数额不视为承诺，成功后展示实际 rewards。网络结果不明时提示核对记录和重新查询；不会自动重试兑换。兑换后刷新共享账户/订阅及记录。记录分页，不展示后台 notes 或原始 JSON。

本地演示兑换码 DEMO2026、MYSTERY2026、BLOCKED2026 仅在 mock 模式使用。生产配置必须保持 VITE_ENABLE_MOCK=false。真实站点验收只读 types/history 和绑定配置，不执行真实兑换、改密、订阅重置或绑定写操作。

## 桌面分组、手机五个入口与分层返回

桌面侧栏分为服务（总览、订阅、套餐、节点）与账户服务（订单中心、邀请返利、获取支持），底部保留紧凑账户卡，主体进入账户中心，右侧菜单提供外观、安全和退出。手机底栏仍为总览、订阅、套餐、节点、账户。公告只从总览顶部进入，侧栏不单列。桌面订单、邀请独立高亮，工单/文档归支持，其余账户页归底部账户卡；手机归属规则独立。手机任务页隐藏底栏，使用 44px 返回导航与 18px 居中标题，操作按钮在下方独立工具行。

`features/navigation/navigation-context.tsx` 管理当前登录会话内的来源、滚动和显式视图状态。详情先回本功能列表，再回真实来源；刷新直达时使用站内父级兜底，不使用不受控的 history.back。支持通过 `panel=support`、文档通过 `article`、手机会话通过 `ticket` 参数恢复，系统返回与关闭动作保持一致。仅保留搜索、筛选与滚动，不存储密码、兑换码或未提交草稿。通知关闭丢弃未保存变更，保存刷新共享账户后关闭。

## 实用性与密度修复

订阅用量通过 `lib/traffic.ts` 合计 u+d。趋势与周明细均按浏览器当地自然日窗口聚合，无日志的日期保持 null 并标记未上报/断点；真实零记录仍显示0。移除原来的重复指标卡与不完整数据周比较，不用未上报日期补零。

订阅页共用复制/二维码操作，平台筛选返回时保留；每个客户端保留下载、导入和确实存在的教程。`lib/client-guides.ts` 是本地教程入口与内容单一来源，站内 Link 保留导航来源，hash 会展开并定位对应教程。Clash 未配置图形客户端安装包时使用 mihomo 官方客户端指引，已知旧核心压缩包配置也回退至指引；可在 VITE_DOWNLOAD_CLASH_* 配置 HTTPS 图形客户端安装地址，不再冒充图形软件下载。

套餐的继续订单与创建结果明确携带 trade_no，详情直接按该标识查询；若旧列表筛选遮挡目标订单，会恢复全部订单。订单空态提供回到套餐入口；不支持的付款周期明确显示暂无该周期，不回退成其他周期。手机节点改为状态摘要、搜索/刷新、筛选/排序和列表；桌面保留统计和视图选择。

本轮验证覆盖 320/375/393/768/1024/1440 共72组布局。公告正文中的群链接占位属于后端内容，需在后台填入真实地址；客服/群组仍通过上方四个环境变量配置，前端不会编造链接。

## 桌面工作区与加载修正

桌面侧栏统一四字名称：服务总览、订阅中心、订购套餐、节点状态、订单中心、邀请返利、支持中心。桌面所有页面只用面包屑和页面标题；手机任务页仍使用18px返回导航。支持中心为独立 /support 页面，工单与文档面包屑和高亮统一归支持；旧桌面 panel=support 地址兼容跳转。桌面账户移除订单、邀请和支持重复入口，直接展开偏好/通知/密码/订阅安全/Telegram 分组，敏感写入仍使用原确认逻辑。桌面帮助改左列表右阅读，手机仍使用文章详情与本地指南展开。

首页公告加载时预留52px，避免公告返回后向下推内容；提醒、图表及已登录页面模块随应用装载，移除点击二级页才开始下载模块的等待。移动断点在首次渲染前读取，减少桌面结构切换为手机结构的闪动。登录忘记密码移到密码框下方右侧，44px触区。

## XBoard 原生接口核验

已核对用户仓库 mydss-dev/Xboard 的 V1 UserRoute 与控制器。invite/fetch.stat[4] 为可用余额、stat[1] 为累计佣金、stat[2] 为确认中；邀请记录独立读取 invite/details，按 current/page_size/total 分页，未返回状态时不捏造状态。comm/config 由 user-config 查询共享，telegram_discuss_link 优先作为群组地址，环境变量为备用。登录安全原位展开 getActiveSession，只展示名称/时间，移除通过 removeActiveSession 且须二次确认。真实接口验收仅GET，不撤销会话、不兑换、不付款或提现。

设计复核本轮通过 Gemini 实际接收源码文件与多批桌面/375px截图进行，包含深色账户展开、支持、工单、文档、公告、登录、首页/订阅/节点/订单/邀请以及 XBoard 会话功能。最终布局检查覆盖78组，逻辑测试21项。线上仍需对最终部署再次核对加载表现。

最终部署 6a0a62a9-82fe-4917-b800-ff7056429e60，index-3Fj-IZq0.js。当前浏览器只读线上验收：支持工作区、账户设置、双栏文档、会话读取、可用佣金映射均通过；一次首页加载未捕获布局位移，手机账户到邀请首次绘制约27ms。属于本次浏览器样本，不代表所有网络/设备。
