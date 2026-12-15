# 0.5 账号统一、云端代理缓存与无感异步加载升级

## 目标

围绕「本地后端代理 + 10GB 缓存加速 + 统一账号与权限分流 + 异步无卡顿体验」对 `reading_assistant` 后端与 `readest` 客户端进行一体化升级：

1. **后端代理谷歌云端与 10GB 智能缓存**：本地后端通过宿主机 Clash（端口 `7897`，已开启局域网连接）使用 OAuth2 Refresh Token 直连 Google Drive，配合 10GB 本地缓存池（LRU + 热度淘汰）加速热门书籍读取，让管理员客户端无需自备 VPN。
2. **管理员上传双写同步**：管理员在书架页将本地书籍同步到后端后，后端先落盘本地存储，再同步上传至 Google Drive（沿用 `/Readest/books/{hash}/{filename}.epub` 格式）。
3. **云端书籍异步全量 RAG 向量化**：云端书籍不再依赖手动点击触发向量化，改为由后端通过 RabbitMQ 异步队列自动完成切片与向量化，全程不阻塞前台交互。
4. **权限隔离（`ADMIN` / `USER`）**：管理员直接浏览与拉取后端托管的云端书籍；普通用户无法看到托管云端书库，仍使用个人 Google Drive 或本地导入等方式。
5. **Readest 登录统一与集成清理**：移除「集成 → 内容来源 → Reading Assistant」入口，将 Readest 主登录直接替换为 Reading-Assistant 账号密码登录体系。
6. **书籍加载可中断返回**：点击书籍处于加载中时支持随时点击返回并立即中止加载流程，彻底消除卡死等待。

## 总体状态与下一步

- **总体状态**：已验收（`0.5.1`–`0.5.5` 全部完成双端单元测试与类型检查验证）
- **下一步**：在本地 `.env` 填入 `GOOGLE_DRIVE_CLIENT_ID`、`GOOGLE_DRIVE_CLIENT_SECRET`、`GOOGLE_DRIVE_REFRESH_TOKEN` 后重建后端容器 `docker compose up -d --build app`，即可进行全链路实测。

## 功能排期与状态

| 功能编号 | 功能名称 | 核心层级 | 依赖前置 | 关联提交 / 标签 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [0.5.1](0.5.1.md) | 后端 RBAC 角色权限体系（`ADMIN` / `USER`） | 后端安全与权限 | `0.4.13` | — | 已验收 |
| [0.5.2](0.5.2.md) | 后端 Google Drive 代理、10GB 缓存与异步 RAG 向量化 | 后端存储、代理与队列 | `0.5.1` | — | 已验收 |
| [0.5.3](0.5.3.md) | Readest 统一为 Reading-Assistant 登录并移除集成入口 | 客户端认证与设置 | `0.5.1` | — | 已验收 |
| [0.5.4](0.5.4.md) | Readest 云端书架按权限分流与管理员本地同步 | 客户端书架与同步 | `0.5.1`, `0.5.2`, `0.5.3` | — | 已验收 |
| [0.5.5](0.5.5.md) | Readest 书籍加载可中断与即时返回体验优化 | 客户端阅读器加载 | `0.4.13` | — | 已验收 |
| [0.5.6](0.5.6.md) | 云端书架动态分类、AI 批量归类与按需懒加载 | 后端分类与客户端书架 | `0.5.4` | `v0.5.7` | 已验收 |
| [0.5.7](0.5.7.md) | 更新日志净化、书籍分类重构与 App 级长效免登 | 前后端认证、分类与更新 | `0.5.3`, `0.5.6` | `v0.5.8` | 已验收 |

## 环境与架构约定

- **宿主机 Clash 代理**：宿主机 Clash Verge 已开启「局域网连接」，端口 `7897`；Docker Compose 中 `app` 容器通过 `host.docker.internal:7897` 访问代理。
- **Google Drive 凭证**：后端采用 OAuth2 Refresh Token（`GOOGLE_DRIVE_CLIENT_ID`、`GOOGLE_DRIVE_CLIENT_SECRET`、`GOOGLE_DRIVE_REFRESH_TOKEN`）通过 `.env` 注入，不提交至版本库。
- **整洁代码边界**：新增客户端取消逻辑统一使用标准 `AbortController`；后端缓存淘汰与单飞下载锁抽离为独立组件，保持与既有 `DocumentStorageService`、`BookIndexProducer` 一致的仓储与服务边界。
