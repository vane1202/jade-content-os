# Claude 桌面协作

脚本策划的“Claude 桌面协作（手动）”使用用户已登录的桌面客户端。桌面端没有工作台可用的自动生成接口，因此此入口不做自动调用，也不复制登录凭据。

## 使用步骤

1. 在脚本引擎选择 Claude 桌面协作，点击“准备Claude桌面任务”。
2. 复制任务，在Claude桌面端的新聊天中粘贴并发送。任务包含当前选题、关联资料、产线规则与输出结构。
3. 将Claude最终JSON粘贴回工作台，点击“校验并预览”。
4. 确认内容后点击“应用生成结果”。不完整、错任务或超时长结果不会写入脚本。应用保留人工稿历史和版本检查。

任务可关闭后从“复制任务 / 回填结果”继续。回填统一转为简体中文，沿用打印版和手机版导出。模型由用户在桌面选择，工作台不伪造已核验模型或额度状态。

## 实现位置

- scripts/codex-script-service.mjs：准备任务、请求编号匹配、回填校验、沿用版本检查应用。
- scripts/local-server.mjs：同源POST /api/script-desktop-prepare 与 /api/script-desktop-import。
- src/codex-script-ui.js：手动协作选项、复制与回填预览。

官方参考：https://code.claude.com/docs/en/desktop#cli-flag-equivalents （桌面为交互式，print与output-format不可用）。
