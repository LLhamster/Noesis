# Noesis 工作区导航与协作约定

每次开启项目对话或进入开发任务时，先按以下顺序定位当前上下文：

1. 阅读项目蓝图总览：[docs/blueprint/README.md](docs/blueprint/README.md)
2. 阅读当前小版本总览：[docs/blueprint/0.4/README.md](docs/blueprint/0.4/README.md)
3. 阅读与本次任务对应的独立功能页（`docs/blueprint/0.4/0.4.Z.md`）

## 子项目规范入口

- **客户端（`readest/`）**：Next.js + Tauri 阅读器约定、测试命令、设计原语与墨水屏（`[data-eink='true']`）规范见 [readest/apps/readest-app/AGENTS.md](readest/apps/readest-app/AGENTS.md)。
- **后端（`reading_assistant/`）**：Spring Boot 3（Java 17）模块职责、运行栈与提示词模板约定见 [reading_assistant/README.md](reading_assistant/README.md)。

## 后端部署约定

- 当前后端服务器部署在**本地**，采用 **Docker**（[reading_assistant/docker-compose.yml](reading_assistant/docker-compose.yml)）方式运行。
- 修改后端代码后，需在 `reading_assistant/` 目录下使用本地 Compose 项目名原地重建并重启 `app` 容器（保留数据库与向量卷）：`docker compose -p reading_assistant up -d --build --no-deps app`。

## 版本与蓝图迁移说明

- `v0.0.4`–`v0.3.20` 的历史迭代记录保留在 [reading_assistant/CHANGELOG.md](reading_assistant/CHANGELOG.md) 与 [readest/docs/reading-assistant/](readest/docs/reading-assistant/)，当前已交付基线标记见 [reading_assistant/VERSION](reading_assistant/VERSION)。
- 自 `0.4` 小版本起，排期、实现边界、验收条件与交接进度统一在 [docs/blueprint/](docs/blueprint/) 维护；改变功能实现或验收状态的提交须同步更新对应的功能文档与总览。
- 每完成一个小版本（`0.4.Z`）的开发后，须在对应的功能文档（`docs/blueprint/0.4/0.4.Z.md`）中补充简明的 `## 功能链路` 说明（端到端数据/调用流向），并在回复中同步概述。
