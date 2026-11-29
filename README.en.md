<div align="center">

<h1><img src="assets/noesis-hero.svg" alt="Noesis" width="880"></h1>

<p><a href="README.md">← 简体中文</a> · <strong>English</strong></p>

<p><strong>Cross-device reading, source retrieval, and AI assistance</strong></p>

<p>Manage your EPUB library in one place, pick up where you left off on another device, and ask about the passage you are reading.</p>

<p>
  <a href="#quick-start">Quick start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="reading_assistant/VERSION">v0.3.18</a>
</p>

</div>

Noesis is an intelligent reading and memory system built on [Readest](readest/README.md). Its Java backend brings book indexing, source-grounded Q&A, and account-linked notes into the reading workflow.

> **Try it in the reader**  
> Connect Google Drive, select the cloud shelf from the bottom navigation, sync its books and AI indexes, then click a cover to read and ask about selected text.

## Reader preview

<div align="center">

<a href="readest/README.md">
  <img src="readest/data/screenshots/landing_all_platforms.png" alt="Readest on desktop, tablet, and phone" width="880">
</a>

<p><sub>Reader preview from the Readest client repository</sub></p>

</div>

## Features

| Feature | How to use it |
| :--- | :--- |
| Batch cloud import | Import EPUBs from Integrations. Readest checks each book for duplicates and reports imports, skips, and failures. |
| Cross-device library | Switch between independent local and Google Drive shelves. Read cloud EPUBs online in memory, or explicitly upload and download copies. |
| Source-grounded AI assistance | Prepare an AI index for a cloud book in the remote library. In the reader, open **Notebook → AI** to ask about a chapter or selected text and see the retrieved sources. |
| Continuous conversations and streaming answers | Save and switch conversations per book, pin the panel for successive selections, choose quick or deep mode, stop an answer while it streams, and jump from a historical quote to the text and back. |
| Account-linked notes | Edit or delete notes in the AI panel. Reopening the book loads the notes for your account and preserves their locations in the text. |

## Architecture

```mermaid
flowchart LR
    App["Readest client"]
    Drive["Google Drive"]
    API["Spring Boot API"]
    DB["MySQL"]
    Search["Elasticsearch"]
    App <-->|"EPUB files and library sync"| Drive
    App <-->|"Catalog, notes, and AI Q&A"| API
    API -->|"Book and account records"| DB
    API -->|"Text indexing and retrieval"| Search
```

Imported EPUB files live in Google Drive at `/Readest/books/<book-hash>/<book-title>.epub`. The Noesis backend maintains book IDs, file references, account notes, and the extracted text used by AI assistance. The client uses Next.js, TypeScript, and Tauri. The backend stack also includes Redis, RabbitMQ, and Qdrant. See the [Docker Compose configuration](reading_assistant/docker-compose.yml).

## Quick start

These steps are for local macOS development. Start Docker Desktop and make sure the Readest prerequisites are installed, including Node.js, pnpm, Rust, and the Tauri system dependencies.

1. From the Noesis workspace root, configure and start the backend. On first setup, fill in the database, authentication, and model settings in `reading_assistant/.env`. See the [startup guide (Chinese)](STARTUP_GUIDE.md) for the configuration fields.

   ```bash
   cd reading_assistant
   cp -n .env.example .env
   # Configure .env before starting the stack
   docker compose up -d --build
   docker compose ps
   ```

2. Open another terminal at the Noesis workspace root and start Readest. Install the dependencies on first run.

   ```bash
   git submodule update --init --recursive
   cd readest
   cp -n apps/readest-app/.env.tauri.example apps/readest-app/.env.tauri
   pnpm install
   pnpm tauri dev
   ```

3. In Readest, open **Settings → Integrations → Reading Assistant**, connect to `http://localhost:8080`, and sign in. Choose local storage or authorize Google Drive on that page, then click **Sync books to backend** to register EPUB files and prepare missing AI indexes.

For app packaging, mobile debugging, and everyday use, see the [startup guide (Chinese)](STARTUP_GUIDE.md).

## Repositories and documentation

Noesis maintains the client and backend in a single Git repository.

| Path | Responsibilities | Documentation |
| :--- | :--- | :--- |
| `readest/` | Reader client, library sync, and AI assistance interface | [Client README](readest/README.md) · [Integration notes](readest/docs/reading-assistant/) |
| `reading_assistant/` | Accounts, book records, notes, retrieval-augmented generation (RAG), and MCP integration | [Backend README](reading_assistant/README.md) · [Changelog](reading_assistant/CHANGELOG.md) |

## Version and verification

| Area | Status |
| :--- | :--- |
| Current integration version | `v0.3.18`, progressive cloud shelf discovery: read available books while the remaining catalog loads |
| Code verification | 14,606 client tests, 365 backend checks and 32 storage/dialog browser checks passed; TypeScript and lint passed. See the version record for skips and manual verification limits. |
| End-to-end acceptance | Model transport streaming/cancellation and reopened-EPUB quote navigation were verified automatically. macOS UI, complete quick/deep flows, Google Drive, and two-device acceptance remain pending. |

[Version marker](reading_assistant/VERSION) · [v0.3.18 delivery and verification record (Chinese)](readest/docs/reading-assistant/v0.3.18.md)

## Credits and license

The reader client is based on Readest. See the [Readest license](readest/LICENSE) for the client license terms.
