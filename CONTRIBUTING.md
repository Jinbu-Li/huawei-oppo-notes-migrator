# 参与贡献（Contributing）

欢迎提交 Issue 或 Pull Request，共同改进华为 ⇄ OPPO 笔记迁移的格式兼容性与稳定性。

## 提交反馈前

1. 先查阅 [使用指南](docs/GUIDE.md) 与 [兼容性说明](docs/COMPATIBILITY.md)，确认是否属于已知平台边界。
2. 提交 Bug 时请使用对应的 Issue 模板，注明软件版本、迁移方向、复现步骤与预期表现。
3. **隐私提醒**：切勿在 Issue、PR 或截图中包含真实的账号名、Cookie、CSRFToken、云端 `guid`/`recordId` 或私人笔记内容；请使用合成示例复现。

## 提交 Pull Request 流程

1. Fork 本仓库并从 `main` 创建特性或修复分支。
2. 保持改动聚焦，遵循现有纯 JavaScript（CommonJS）代码风格，避免引入不必要的外部依赖。
3. 提交前确保离线测试全部通过：
   ```bash
   npm test
   ```
4. 若改动涉及格式转换规则或新增兼容边界，请同步更新 `tests/run-tests.js` 与 `docs/COMPATIBILITY.md`。
