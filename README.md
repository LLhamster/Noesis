<div align="center">

<h1>
  <img src="assets/noesis-hero.svg" alt="Noesis" width="880" />
</h1>

<p><strong>简体中文</strong> · <a href="README.en.md">English →</a></p>

<p>
  <a href="reading_assistant/VERSION"><img src="https://img.shields.io/badge/release-v0.6.4-111827?style=flat-square" alt="Release v0.6.4" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Android%20%C2%B7%20Web-374151?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/client-Next.js%2016%20%C2%B7%20Tauri%20v2-0f172a?style=flat-square" alt="Client Stack" />
  <img src="https://img.shields.io/badge/backend-Spring%20Boot%203%20%C2%B7%20Java%2017-1e293b?style=flat-square" alt="Backend Stack" />
  <img src="https://img.shields.io/badge/e--ink-optimized-4b5563?style=flat-square" alt="E-Ink Optimized" />
</p>

<h3>跨端沉浸阅读、情境化 AI 助读与长期思辨空间</h3>

<p>
  Noesis 将电子书阅读器、云端托管书库、混合检索问答与独立思辨空间融为一体，<br />
  让每一次阅读、提问与灵光乍现，都沉淀为可回溯、可演进的个人认知资产。
</p>

<p>
  <a href="#核心体验">核心体验</a> ·
  <a href="#系统架构">系统架构</a> ·
  <a href="#版本演进">版本演进</a> ·
  <a href="#快速启动">快速启动</a> ·
  <a href="STARTUP_GUIDE.md">完整部署指南</a> ·
  <a href="docs/blueprint/README.md">项目蓝图</a>
</p>

</div>

---

## 为什么是 Noesis

大多数阅读器只解决「打开文件」，而大多数 AI 工具脱离了「你正在读的那一页」。Noesis 围绕一个完整的阅读与思考闭环构建：

- **读得顺畅**：跨 macOS、Windows、Android 与 Web 同步书库、进度、批注与阅读习惯，针对电子墨水屏深度优化。
- **问得透彻**：在段落上直接划词提问，自然融合书内上下文与通识背景，一键将回答润色为精炼读书笔记。
- **想得长远**：内置独立「思辨」空间，将碎片漫谈自动归类、注入历史认知底色并沉淀为思维年轮与思想札记。
- **完全自托管**：数据、索引、向量与更新代理全部掌握在自己手中，国内多端无需自备 VPN 即可直连书库与自动更新。

<div align="center">
  <a href="readest/README.md">
    <img src="readest/data/screenshots/landing_all_platforms.png" alt="Noesis 跨端阅读界面预览" width="880" />
  </a>
  <p><sub>桌面、平板与移动端跨平台阅读体验 · 客户端基于 Readest 深度定制</sub></p>
</div>

---

## 核心体验

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>1. 云端托管书房与极速跨端阅读</h4>
      <ul>
        <li><strong>统一账号与权限分流</strong>：客户端主登录与后端统一，支持 <code>ADMIN</code> / <code>USER</code> 角色隔离与 App 级长效免登。</li>
        <li><strong>后端代理 + 10GB 热点缓存</strong>：服务端统一托管 Google Drive 书库并配合 LRU 本地缓存，异步完成全量 RAG 向量化。</li>
        <li><strong>动态分类与丝滑切页</strong>：支持 AI 批量书籍归类、SWR 瞬时切页、加载随时中断返回与全局阅读习惯持久化。</li>
        <li><strong>电子墨水屏与手势适配</strong>：全站 <code>[data-eink='true']</code> 高对比度线框模式与 Android 边缘侧滑返回支持。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>2. 情境化 AI 助读与自动润色笔记</h4>
      <ul>
        <li><strong>快速 / 深度双模式</strong>：快速模式结合当前页与通识极速直答；深度模式联动全书 RAG、用户记忆与认知画像。</li>
        <li><strong>自然融合与精致排版</strong>：按问题形态自适应结构，支持语义高亮、Markdown 对比表格与轻量图标提示块。</li>
        <li><strong>一键润色保存笔记</strong>：将助读回答保存为笔记时，自动剔除寒暄与互动话术，凝练为可长期回看的读书笔记并实时跨端同步。</li>
        <li><strong>原文双向定位</strong>：历史引用一键跳回书内精确位置并高亮，支持原路返回先前阅读点。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>3. 独立「思辨」空间（Agent Harness）</h4>
      <ul>
        <li><strong>自由漫谈与自动归类</strong>：随时发起思考对话，满 5 轮自动通读全篇并归入已有命题、新建命题或闲聊归档。</li>
        <li><strong>认知底色注入</strong>：自动关联读者立场、待解困惑、作者论点底色与近期认知转折，让对谈有上下文温度。</li>
        <li><strong>思维年轮与思想札记</strong>：静默 20 分钟自动结算（亦支持手动结算），沉淀可回溯原文的思想札记与命题综述。</li>
        <li><strong>主题低频演进</strong>：定期精炼有效见解，自动提出命题合并、分裂或标题升格建议，一键确认生效。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>4. 行为感知画像与免 VPN 自托管</h4>
      <ul>
        <li><strong>无感阅读行为采集</strong>：记录章节停留、回读与查词信号，持续演进个人阅读画像与阅读教练建议。</li>
        <li><strong>双向 MCP 工具生态</strong>：既可作为 MCP Server 暴露书库与记忆能力，也可作为 MCP Client 接入外部检索工具。</li>
        <li><strong>免 VPN 更新代理</strong>：后端代理并本地缓存 GitHub Releases 清单与安装包，局域网 / Tailscale 多端直连高速更新。</li>
        <li><strong>全栈容器化部署</strong>：一套 Docker Compose 编排应用、MySQL、Redis、Elasticsearch、Qdrant 与 RabbitMQ。</li>
      </ul>
    </td>
  </tr>
</table>

---

## 系统架构

```mermaid
flowchart LR
    subgraph Clients["多端客户端（Readest / Next.js 16 + Tauri v2）"]
        Desktop["macOS · Windows"]
        Mobile["Android · iOS · E-Ink"]
        Web["Web 浏览器"]
    end

    subgraph Core["Noesis 后端（Spring Boot 3 · Java 17）"]
        Auth["统一认证 & RBAC"]
        Library["云端书库代理 & 10GB 缓存"]
        Assistant["AI 助读 · 笔记润色 · 思辨 Harness"]
        Updater["免 VPN 更新代理 & 缓存"]
    end

    subgraph Infra["数据与检索基础设施"]
        MySQL["MySQL 8.4"]
        ES["Elasticsearch + IK"]
        Qdrant["Qdrant 向量库"]
        Redis["Redis 7"]
        MQ["RabbitMQ"]
    end

    subgraph External["外部服务（经服务端统一代理）"]
        LLM["大模型 & Embedding API / MCP"]
        GDrive["Google Drive 书库"]
        GH["GitHub Releases"]
    end

    Clients <-->|"JWT · 进度 · 批注 · SSE 流式问答"| Core
    Auth --> MySQL
    Auth --> Redis
    Library --> MySQL
    Library --> MQ
    Library <-->|"代理 + LRU 缓存"| GDrive
    Assistant --> ES
    Assistant --> Qdrant
    Assistant --> MySQL
    Assistant <--> LLM
    Updater <-->|"代理 + 本地缓存"| GH
```

---

## 版本演进

自 `0.4` 起，全部排期、实现边界与验收记录统一维护在 [项目蓝图总览](docs/blueprint/README.md)：

| 里程碑 | 主题 | 状态 | 入口 |
| :--- | :--- | :---: | :--- |
| **`0.6`** | **阅读与思考 Agent Harness（独立思辨空间）与免 VPN 更新 / AI 助读重构** | `v0.6.4` | [0.6 蓝图](docs/blueprint/0.6/README.md) |
| **`0.5`** | **统一账号权限、后端云端代理、10GB 缓存与动态分类升级** | 已验收 | [0.5 蓝图](docs/blueprint/0.5/README.md) |
| **`0.4`** | **行为感知个性化问答、认知画像与阅读教练** | 已验收 | [0.4 蓝图](docs/blueprint/0.4/README.md) |
| **`0.0–0.3`** | 基础书库、阅读进度、RAG 检索、MCP 接入与 Readest 集成基线 | 归档 | [后端变更日志](reading_assistant/CHANGELOG.md) |

---

## 快速启动

### 1. 启动后端服务栈

确保已安装 Docker Desktop，在 `reading_assistant/` 目录准备好 `.env`（可从 `.env.example` 复制并填写密码、JWT 密钥、模型 API Key 及可选代理配置）：

```bash
cd reading_assistant
cp -n .env.example .env
docker compose up -d --build
docker compose ps
```

### 2. 启动客户端（桌面端或 Web 调试）

```bash
git submodule update --init --recursive
cd readest
cp -n apps/readest-app/.env.tauri.example apps/readest-app/.env.tauri
cp -n apps/readest-app/.env.web.example apps/readest-app/.env.web
pnpm install

# 桌面端开发调试
pnpm tauri dev

# 或 Web 浏览器调试（http://localhost:3000）
pnpm dev-web
```

### 3. 连接并开始阅读

打开客户端主登录页，填入后端地址（如 `http://127.0.0.1:8080` 或局域网 / Tailscale 地址）与账号密码登录后，即可在底部导航自由切换 **本地书架 / 云端书房 / 思辨空间**。

> 详细的环境变量说明、批量导书脚本与 Android / iOS / macOS 打包流程请参阅 [STARTUP_GUIDE.md](STARTUP_GUIDE.md)。

---

## 仓库结构

| 目录 | 职责 | 文档入口 |
| :--- | :--- | :--- |
| `readest/` | 跨平台阅读器客户端、云端书房、AI 助读与思辨空间界面 | [客户端 README](readest/README.md) · [开发规范](readest/apps/readest-app/AGENTS.md) |
| `reading_assistant/` | Spring Boot 3 后端：认证、云端代理缓存、RAG、记忆画像、思辨 Harness 与更新代理 | [后端 README](reading_assistant/README.md) · [变更日志](reading_assistant/CHANGELOG.md) |
| `docs/blueprint/` | `0.4+` 迭代蓝图、架构边界、验收清单与待跟进事项 | [蓝图总览](docs/blueprint/README.md) |

---

## 致谢与许可

客户端基于优秀的开源阅读器 [Readest](https://github.com/readest/readest) 深度定制，客户端许可条款详见 [readest/LICENSE](readest/LICENSE)。
