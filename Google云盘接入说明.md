# Google云盘数据备份

本地工作台顶部入口：Google云盘备份。仅上传 workspace.json 中的业务记录，视频素材与成片不上传。素材路径与链接作为文字登记保留。账号资料卡属于业务记录；浏览器登录信息、API密钥、外部服务配置及视频文件不在备份范围内。

## 首次配置

1. 在 Google Cloud Console 创建或选择自己的项目，启用 Google Drive API。
2. 配置 Google Auth Platform 同意屏幕。如果应用处于外部测试模式，将自己的 Google 邮箱加入测试用户。
3. 创建“网页应用”类型 OAuth 客户端，将 `http://127.0.0.1:4318` 加入获授权 JavaScript 来源。
4. 将客户端 ID 填入工作台 Google云盘备份窗口，保存配置。不需要客户端密钥。
5. 点击连接Google云盘，选择账号并授权，然后点击备份当前数据。

授权范围 drive.file，只访问本应用创建或用户授权的文件，不代表全盘访问。访问令牌仅在页面内存中，刷新或过期后重新连接。不保存刷新令牌，不支持后台自动备份。

备份以独立 JSON 版本保存在云盘根目录，通过应用属性识别；查看最新100个版本。恢复会替换业务记录，操作前确认且自动保留当前本地备份，版本变化时拒绝恢复。不会恢复视频文件或各平台登录环境，也不会自动同步恢复结果至云端工作台。

代码：src/drive-ui.js、scripts/drive-backup.mjs、scripts/local-server.mjs。配置仅存 local-data/google-drive-config.json（客户端 ID，不含账号凭证）。

当前验收：本地导出、校验、恢复冲突保护及代码构建可测试；真实 Google 登录、上传与下载需配置客户端 ID 后验证，不能视为已连接。

官方文档：https://developers.google.com/identity/oauth2/web/guides/use-token-model
