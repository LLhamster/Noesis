# Noesis 双项目启动与日常使用指南

本文整理了 `Noesis` 工作区下后端 [`reading_assistant/`](reading_assistant/README.md) 与跨平台阅读客户端 [`readest/`](readest/README.md) 的本地启动、客户端打包及日常使用流程。

## 一、启动后端 `reading_assistant` 并导入书籍

### 1. 检查环境变量配置（仅首次启动需要）

进入 `Noesis/reading_assistant` 目录，确认 `.env` 已配置完成（如尚未创建，可从 `.env.example` 复制）：

```bash
cd reading_assistant
cp -n .env.example .env
```

确认 `.env` 中的以下配置项已填写：
- **中间件密码**：`MYSQL_PASSWORD`、`MYSQL_ROOT_PASSWORD`、`REDIS_PASSWORD`、`RABBITMQ_PASSWORD`、`QDRANT_API_KEY`。
- **JWT 密钥**：`SECURITY_JWT_SECRET`（至少 32 字符随机字符串）。
- **模型配置**：`MODEL_API_KEY`（生成问答模型 API Key）与 `EMBEDDING_API_KEY`（DashScope 向量模型 API Key）。
- **绑定地址**：本机使用保持 `APP_BIND_ADDRESS` 为 `127.0.0.1`；若手机或平板需要在局域网内连接 Mac 后端，改为 `0.0.0.0`。

### 2. 启动后端 Docker 服务栈

确保 Docker Desktop 已运行，然后执行：

```bash
cd reading_assistant
docker compose up --build -d
docker compose ps
```

- **默认服务端口**：本机 `127.0.0.1:8080`（可通过 `docker compose logs -f app` 查看实时日志）。
- **日常停止服务（保留全部数据库与书籍数据）**：
  ```bash
  docker compose down
  ```
  *注意：保留数据时切勿添加 `-v` 参数，否则会删除 Docker 数据卷。*

#### 构建时出现 Docker Hub token 请求 EOF

如果报错停在 `resolve image config for docker-image://docker.io/docker/dockerfile:1`，尚未进入 Maven 编译；失败发生在下载外部 Dockerfile 解析器时。v0.3.7 起使用 BuildKit 内置解析器，省去这次额外拉取，仍保留 Maven 缓存挂载。机制见 [Docker 官方说明](https://docs.docker.com/reference/dockerfile/#syntax)。

在 `reading_assistant` 目录重新构建并启动：

```bash
docker compose build app elasticsearch
docker compose up -d
docker compose ps
```

如果接下来在 `load metadata for ...` 或拉取基础镜像时仍出现 `auth.docker.io` 的 EOF，需要检查 Docker Desktop 的代理与到 Docker Hub 的连接；终端代理可用不代表 Docker 引擎的网络也已配置。使用支持 `RUN --mount=type=cache` 的 BuildKit，不要通过关闭 BuildKit 绕过错误。

### 3. 批量导入 EPUB 书籍并构建 RAG 向量索引

将 EPUB 文件按 `书名__作者__状态.epub`（例如 `乡土中国__费孝通__完结.epub`）放入本地书籍目录后，运行增量导入脚本：

```bash
cd reading_assistant
bash scripts/import-books-batch.sh \
  --dir ./books \
  --filename-metadata \
  --rebuild-rag
```

## 二、启动或打包客户端 `readest`

首次克隆后，从 Noesis 根目录初始化客户端依赖，并准备客户端环境文件。

```bash
git submodule update --init --recursive
cp -n readest/apps/readest-app/.env.tauri.example readest/apps/readest-app/.env.tauri
cp -n readest/apps/readest-app/.env.web.example readest/apps/readest-app/.env.web
```

根据你的日常使用方式，在 `Noesis/readest` 下选择对应命令：

| 使用场景 | 所在目录 | 执行命令 | 产物或访问入口 |
| :--- | :--- | :--- | :--- |
| **macOS 桌面端（开发调试）** | `Noesis/readest` | `pnpm tauri dev` | 直接弹出 macOS 桌面客户端窗口并支持热更新 |
| **macOS 桌面端（打包 `.app`）** | `Noesis/readest/apps/readest-app` | `pnpm dev-macos` | 自动打包并打开 `Noesis/readest/target/release/bundle/macos/Readest.app`（可拖入 `/Applications` 长期使用） |
| **iOS 模拟器调试** | `Noesis/readest/apps/readest-app` | `pnpm dev-ios-sim` | 编译并安装到当前启动的 iOS 模拟器 |
| **iOS 真机打包安装** | `Noesis/readest/apps/readest-app` | `pnpm dev-ios` | 编译 IPA 并安装到连接的 iOS 设备 |
| **Android 真机打包安装** | `Noesis/readest/apps/readest-app` | `pnpm dev-android` | 编译 APK 并安装到连接的 Android 设备 |
| **Web 浏览器端调试** | `Noesis/readest` | `pnpm dev-web` | 浏览器访问本机 `localhost:3000` |

客户端界面修复由 `pnpm tauri dev`／`pnpm dev-web` 的开发进程热更新。已打包的安装版需要重新构建并打开新应用；macOS 使用上表的 `pnpm dev-macos`。

## 三、在客户端中配置与日常正常使用

### 1. 连接 `reading_assistant` 书库并下载远程书籍

1. 打开 Readest 并停留在**书库（Library）**主界面。
2. 点击右上角设置图标 → **Integrations（集成）** → 在 **Content Sources（内容来源）** 下点击 **Reading Assistant**。
3. 填写后端连接信息：
   - **Server URL**：本机填写 `127.0.0.1:8080`（带 `http` 前缀；移动端填写 Mac 的局域网 IP 与 `8080` 端口）。
   - **Username / Password**：输入账号密码，首次使用可直接点击 **Register（注册）**，已有账号点击 **Sign In（登录）**。
4. 登录成功后，下方列表会展示后端已导入的 EPUB/PDF 书籍，点击右侧 **Import** 即可下载原文件并加入本地书架。

同一后端的书籍和 AI 索引在账号间共享，切换后端账号无需重复登记同一本书；笔记、阅读进度和助读会话仍各自保存。云端书籍的 EPUB 原文件由客户端当前授权的 Google Drive 账号读取，因此使用同一云端书库时，各设备应连接能够访问这些文件的 Google 账号。

在 Reading Assistant 的 **Storage target（存储位置）** 下：

- 选择 **Local device（本地）** 时显示实际书籍目录。支持自定义目录的设备提供 **Change folder（更改目录）**，沿用 Readest 的迁移与重启流程，修改的是整个应用使用的书库位置。
- 选择 **Google Drive** 时显示已授权账号和 `/Readest/books` 路径。点击 **Manage Google Drive（管理 Google Drive）** 可在当前页面管理账号授权；更换账号需断开后重新授权，不会自动迁移原账号的文件。
- 浏览器版本使用浏览器存储，不能通过此处选择操作系统文件夹。

选择来源后，点击 **同步书籍到后端**，自动扫描所选位置的 EPUB、登记缺少的书籍并建立未就绪的 AI 索引。显示结果后可查看失败列表并重试，也可取消任务。此操作不传输阅读进度或批注。

### 2. 使用独立的本地与 Google Drive 云端书架

1. 首页底部居中的本地图标／云朵图标切换 **本地书库／云端书库**，左上角显示当前书库名称。本地导入入口保持可用；两个书架不会自动合并或互相镜像。
2. 在 **设置 → 集成 → Reading Assistant → 存储位置 → Google Drive → 管理 Google Drive** 完成账号授权。云端书架读取当前账号 `/Readest/books/<hash>/*.epub`，`/Readest/library.json` 只提供标题、作者等元数据。
3. 云端书目按扫描结果逐步显示为封面网格，不等待全部扫描完成；已显示的书封可先点击阅读，后续书籍继续追加。点击封面直接阅读：EPUB 临时加载到内存，供阅读器解析，不写入本地书架或持久文件。这里仍需传输完整 EPUB，不是按章节流式读取。断网、断开或更换 Google 账号后会关闭云端内容，重新打开需再次联网校验；若临时文件缓存仍有效且远端版本未变，可复用内存内容。
4. 上传与下载均位于 **设置 → 集成 → Reading Assistant → 存储位置 → 书籍传输 → 管理传输**。选择本地来源后，可选择本地 EPUB 上传至云端；选择 Google Drive 后，可选择云端书籍下载为本地副本。这些操作不会自动触发，历史已下载副本保留。
5. 首页右上角只有一个同步图标：本地书库同步本地书籍，云端书库同步云端书籍。连接 Reading Assistant 并登录后，点击登记 EPUB 和补齐 RAG 索引。此操作不传输进度／批注，也不将云端 EPUB 加入本地书库。
6. 同一账号的书目在内存中缓存 2 分钟，切换立即展示已有书目，过期后重新验证；书籍目录最多并发扫描 4 个。封面按可见区域加载、最多并发 2 个，优先读取独立封面，缺失时提取 EPUB 内封面。近期 EPUB 最多缓存 64 MiB，复用前检查远端版本。显式传输页“刷新”或成功同步云端书籍后刷新书目。断网、断开或切换账号后缓存清空，不写入本地文件系统；首次获取仍受实际云盘带宽影响。


Google Drive 设置仅管理授权，不再启用旧的自动书库同步面板；其他存储提供方保持原有行为。目前云端书架及后端批量同步支持 EPUB。

### 3. 使用阅读器内 AI 助读（划词提问与章节问答）

1. 在书架中打开从 Reading Assistant 导入的书籍。
2. 在正文中**划词选中任意段落**，或打开右侧边栏（Notebook）切换到 **AI** 标签页。
3. 在输入框右下角选择 **快速／深度**，输入问题后点击圆形**向上箭头**发送。
4. 生成中，箭头切换为**停止图标**；点击可停止生成并保留已收到的回答。
5. 在历史引用中点击 **跳回引用原文**。精确定位成功后原文会显示黄色临时高亮，点击其他位置后清除；点击 **返回阅读位置** 可回到跳转前。无法精确定位的旧引用仍会提示按章节回退。
