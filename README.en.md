<div align="center">

<h1>
  <img src="assets/noesis-hero.svg" alt="Noesis" width="880" />
</h1>

<p><a href="README.md">← 简体中文</a> · <strong>English</strong></p>

<p>
  <a href="reading_assistant/VERSION"><img src="https://img.shields.io/badge/release-v0.6.4-111827?style=flat-square" alt="Release v0.6.4" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Android%20%C2%B7%20Web-374151?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/client-Next.js%2016%20%C2%B7%20Tauri%20v2-0f172a?style=flat-square" alt="Client Stack" />
  <img src="https://img.shields.io/badge/backend-Spring%20Boot%203%20%C2%B7%20Java%2017-1e293b?style=flat-square" alt="Backend Stack" />
  <img src="https://img.shields.io/badge/e--ink-optimized-4b5563?style=flat-square" alt="E-Ink Optimized" />
</p>

<h3>Cross-Device Reading, Context-Aware AI Companion & Long-Term Thinking Space</h3>

<p>
  Noesis unifies a cross-platform ebook reader, self-hosted cloud library, hybrid RAG assistant, and an independent Thinking Space —<br />
  turning every highlight, question, and reflection into a lasting, evolving knowledge base.
</p>

<p>
  <a href="#highlights">Highlights</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#milestones">Milestones</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="STARTUP_GUIDE.md">Startup Guide</a> ·
  <a href="docs/blueprint/README.md">Blueprints</a>
</p>

</div>

---

## Why Noesis

Most readers stop at rendering files, while most AI tools live outside the page you are reading. Noesis closes the full loop from reading to long-term thinking:

- **Frictionless Reading**: Sync books, progress, annotations, and reading preferences across macOS, Windows, Android, and Web, with first-class E-Ink support.
- **Grounded yet Fluid AI**: Ask directly on highlighted passages with seamless blending of book context and general knowledge, then auto-polish answers into clean study notes.
- **Long-Term Thinking**: A dedicated Thinking Space (Agent Harness) automatically classifies freeform discussions, injects your evolving cognitive context, and distills lasting insights.
- **Fully Self-Hosted**: Books, search indexes, vectors, and release update proxies stay under your control — enabling direct, VPN-free access across LAN and Tailscale.

<div align="center">
  <a href="readest/README.md">
    <img src="readest/data/screenshots/landing_all_platforms.png" alt="Noesis cross-platform reader preview" width="880" />
  </a>
  <p><sub>Desktop, tablet, and mobile reading experience · Client customized from Readest</sub></p>
</div>

---

## Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>1. Managed Cloud Library & Cross-Device Reading</h4>
      <ul>
        <li><strong>Unified Auth & RBAC</strong>: Single account login across client and backend with <code>ADMIN</code> / <code>USER</code> isolation and long-lived app sessions.</li>
        <li><strong>Backend Proxy + 10GB Hot Cache</strong>: Server-side Google Drive proxy with LRU caching and asynchronous RabbitMQ RAG indexing.</li>
        <li><strong>Dynamic Categories & Instant Navigation</strong>: AI batch categorization, SWR bookshelf caching, cancellable book loading, and persistent reading preferences.</li>
        <li><strong>E-Ink & Gesture Polish</strong>: Dedicated <code>[data-eink='true']</code> high-contrast styling and native Android edge-swipe back support.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>2. Context-Aware AI Assistant & Polished Notes</h4>
      <ul>
        <li><strong>Quick & Deep Modes</strong>: Quick mode pairs current page context with general knowledge; Deep mode engages full-book RAG, memory, and reader profile.</li>
        <li><strong>Adaptive Formatting</strong>: ChatGPT-inspired typography with semantic highlights, GFM comparison tables, and lightweight callout blocks.</li>
        <li><strong>Auto-Polished Notes</strong>: Saving an AI answer automatically strips conversational filler and distills concise study notes synced across devices.</li>
        <li><strong>Bidirectional Passage Jump</strong>: Jump from any historical quote straight back to the exact book location and return seamlessly.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>3. Independent Thinking Space (Agent Harness)</h4>
      <ul>
        <li><strong>Freeform Dialogue & Auto-Classification</strong>: Start open discussions that automatically classify into existing topics, new subjects, or casual archives after 5 turns.</li>
        <li><strong>Cognitive Context Injection</strong>: Feeds your stance, open questions, author thesis context, and recent shifts into every deep dialogue.</li>
        <li><strong>Settlement & Insight Distillation</strong>: Auto-settles after 20 minutes of idle time (or on demand) into traceable Markdown insight cards and subject summaries.</li>
        <li><strong>Topic Evolution</strong>: Periodically refines insights and proposes subject merges, splits, or title promotions with one-click confirmation.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>4. Behavioral Profile & Self-Hosted Infrastructure</h4>
      <ul>
        <li><strong>Passive Reading Signals</strong>: Captures dwell time, backtracking, and lookup patterns to personalize explanations and reading coaching.</li>
        <li><strong>Bidirectional MCP Ecosystem</strong>: Acts as both an MCP Server exposing library/memory tools and an MCP Client calling external search tools.</li>
        <li><strong>VPN-Free Update Proxy</strong>: Backend proxies and caches GitHub Releases manifests and installers for fast, direct multi-device updates.</li>
        <li><strong>One-Command Stack</strong>: Docker Compose orchestrates Spring Boot, MySQL, Redis, Elasticsearch, Qdrant, and RabbitMQ.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients (Readest / Next.js 16 + Tauri v2)"]
        Desktop["macOS · Windows"]
        Mobile["Android · iOS · E-Ink"]
        Web["Web Browser"]
    end

    subgraph Core["Noesis Backend (Spring Boot 3 · Java 17)"]
        Auth["Auth & RBAC"]
        Library["Cloud Proxy & 10GB Cache"]
        Assistant["AI Chat · Note Polish · Thinking Harness"]
        Updater["Release Update Proxy & Cache"]
    end

    subgraph Infra["Data & Search Infrastructure"]
        MySQL["MySQL 8.4"]
        ES["Elasticsearch + IK"]
        Qdrant["Qdrant Vector DB"]
        Redis["Redis 7"]
        MQ["RabbitMQ"]
    end

    subgraph External["External Services (Server-Proxied)"]
        LLM["LLM & Embedding API / MCP"]
        GDrive["Google Drive Library"]
        GH["GitHub Releases"]
    end

    Clients <-->|"JWT · Progress · Notes · SSE Streaming"| Core
    Auth --> MySQL
    Auth --> Redis
    Library --> MySQL
    Library --> MQ
    Library <-->|"Proxy + LRU Cache"| GDrive
    Assistant --> ES
    Assistant --> Qdrant
    Assistant --> MySQL
    Assistant <--> LLM
    Updater <-->|"Proxy + Disk Cache"| GH
```

---

## Milestones

| Milestone | Scope | Status | Blueprint |
| :--- | :--- | :---: | :--- |
| **`0.6`** | **Reading & Thinking Agent Harness, VPN-Free Update Proxy & AI Assistant Redesign** | `v0.6.4` | [0.6 Blueprint](docs/blueprint/0.6/README.md) |
| **`0.5`** | **Unified Auth & RBAC, Backend Cloud Proxy, 10GB Cache & Dynamic Categories** | Accepted | [0.5 Blueprint](docs/blueprint/0.5/README.md) |
| **`0.4`** | **Behavior-Aware Personalized Q&A, Cognitive Profile & Reading Coach** | Accepted | [0.4 Blueprint](docs/blueprint/0.4/README.md) |
| **`0.0–0.3`** | Core Library, Reading Progress, Hybrid RAG, MCP & Initial Readest Integration | Archived | [Backend Changelog](reading_assistant/CHANGELOG.md) |

---

## Quick Start

### 1. Start the Backend Stack

```bash
cd reading_assistant
cp -n .env.example .env
# Fill in database, JWT secret, model API keys, and optional proxy settings
docker compose up -d --build
docker compose ps
```

### 2. Start the Client

```bash
git submodule update --init --recursive
cd readest
cp -n apps/readest-app/.env.tauri.example apps/readest-app/.env.tauri
cp -n apps/readest-app/.env.web.example apps/readest-app/.env.web
pnpm install

# Desktop development
pnpm tauri dev

# Or Web development (http://localhost:3000)
pnpm dev-web
```

Sign in directly from the client login screen with your backend URL and account credentials to access your **Local Bookshelf**, **Cloud Library**, and **Thinking Space**. See [STARTUP_GUIDE.md](STARTUP_GUIDE.md) for mobile builds and batch book import.

---

## Repository Layout

| Path | Responsibility | Docs |
| :--- | :--- | :--- |
| `readest/` | Cross-platform reader UI, cloud bookshelf, AI assistant & Thinking Space | [Client README](readest/README.md) · [App Guide](readest/apps/readest-app/AGENTS.md) |
| `reading_assistant/` | Spring Boot 3 backend: auth, cloud proxy cache, RAG, memory, harness & update proxy | [Backend README](reading_assistant/README.md) · [Changelog](reading_assistant/CHANGELOG.md) |
| `docs/blueprint/` | `0.4+` feature blueprints, architecture boundaries & acceptance tracking | [Blueprint Overview](docs/blueprint/README.md) |

---

## License & Acknowledgements

The reader client is built on top of [Readest](https://github.com/readest/readest). See [readest/LICENSE](readest/LICENSE) for client licensing terms.
