# Noesis 项目蓝图总览

## 当前概览

- **最近交付**：`v0.3.20`（阅读时长统计报表、书籍 AI 领域自动分类与手动覆盖、云端书目渐进加载与连续 AI 助读链路，基线见 [VERSION](../../reading_assistant/VERSION) 与 [CHANGELOG](../../reading_assistant/CHANGELOG.md)）
- **当前小版本**：[0.4 行为感知个性化问答与阅读教练](0.4/README.md)（状态：进行中）
- **下一步**：推进 [0.4.5 隐式反馈驱动解释风格校准与 Evolution 样本沉淀](0.4/0.4.5.md)，并在具备 Maven 与 `readest` 依赖的环境中验证 `0.4.1`–`0.4.4`
- **当前阻塞**：无（`v0.3` 阶段的真实 macOS Tauri / 双设备人工体验验收可与 `0.4` 采集层开发并行推进）

## 版本迁移范围说明

- **历史版本（`0.0`–`0.3`）**：沿用既有交付记录（客户端见 [readest/docs/reading-assistant/](../../readest/docs/reading-assistant/)，后端见 [reading_assistant/CHANGELOG.md](../../reading_assistant/CHANGELOG.md)），不做追溯改写。
- **蓝图管理范围（`0.4` 起）**：采用 `X.Y.Z` 功能编号管理（`0.4.0` 留作小版本基线，`0.4.1`–`0.4.9` 为独立排期功能）。功能验收后在授权范围内打 `v0.4.Z` 标签；每次改变实现或验收状态的提交同步更新对应功能页与总览。

## 小版本索引

| 小版本 | 主题 | 状态 | 总览入口 |
| :--- | :--- | :--- | :--- |
| `0.4` | 行为感知个性化问答与阅读教练 | 进行中 | [0.4/README.md](0.4/README.md) |
