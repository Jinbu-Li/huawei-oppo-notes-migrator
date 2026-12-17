# 安全与隐私说明（Security Policy）

## 设计原则

本工具处理用户的私人笔记与云端登录态，因此在架构上遵守以下约束：

1. **仅直连官方域名**：程序只在用户本机与 `cloud.huawei.com`、`cloud.heytap.com`、`owork-api-cn.oppo.com` 之间通信，不连接任何第三方服务器，无遥测与统计埋点。
2. **内存隔离会话**：两个厂商的登录窗使用非持久化内存分区（无 `persist:` 前缀），Cookie 与鉴权头不写入磁盘；程序关闭时随进程销毁。
3. **最小权限渲染沙盒**：渲染进程启用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，仅通过 `src/preload.js` 暴露受控 IPC 方法。
4. **临时目录自动清理**：Electron `userData` 重定向至系统临时目录，程序退出时立即删除；若遇异常强杀，下次启动时会自动检测并清理已退出进程的残留临时目录。
5. **防网盘误同步与明文清理**：选择本地中转目录时自动拦截常见云同步盘路径；迁移结束后提供官方退出入口与「一键清理隐私数据」（永久删除本地导出明文）。

## 使用建议

- 仅从本仓库官方 [GitHub Releases](https://github.com/Jinbu-Li/huawei-oppo-notes-migrator/releases) 下载构建产物，或自行克隆源码通过 `npm run pack` 编译。
- 迁移核对完毕后，请在华为与 OPPO 官方页面手动点击「退出登录」以立即撤销云端会话，再清理本地中转目录。

## 报告安全漏洞

如果你发现了安全漏洞（例如敏感信息泄露、XSS/协议注入或权限边界问题）：

- **请勿在公开 Issue 中粘贴任何真实的 Cookie、Token、账号信息或私人笔记内容。**
- 可通过 GitHub 仓库的 **Security → Report a vulnerability**（Private Vulnerability Reporting）或提交脱敏后的最小复现描述反馈。
