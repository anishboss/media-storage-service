# Media Storage Service

A production-ready Node.js & TypeScript object storage service for **Files**, **Images**, **Videos**, **Audio**, and **Documents**.

Designed with the **Port & Adapter (Strategy) Pattern** and **Factory Pattern**, this service allows you to develop locally using **MinIO** and transition to **AWS S3** (or Cloudflare R2 / Wasabi) at any later phase with **zero code modifications**—only changing environment variables.

---

## 🏗️ Architecture Design

```
   [ Web / Mobile Client ]
       │            │
       │ (1) Direct │ (2) Presigned URL
       ▼ Upload     ▼ Direct to Storage
[ MediaController (Decoupled) ] ──────────┐
       │ (Multipart Disk Streaming)       │
       ▼                                  │
[ IStorageService Interface ] ◄───────────┘
       │
[ S3StorageService Adapter (AWS SDK v3) ]
       │
  ┌────┴───────────────────────────┐
  ▼                                ▼
[ MinIO (Local Dev) ]       [ AWS S3 (Production) ]
http://127.0.0.1:9000        s3.amazonaws.com
```

### Why does switching from MinIO to AWS S3 require NO code changes?

1. **100% S3 Compatibility**: MinIO implements the official Amazon S3 v4 REST specification.
2. **Standard AWS SDK v3**: Built on `@aws-sdk/client-s3` and `@aws-sdk/lib-storage`.
3. **Storage Interface Abstraction**: Application controllers interact strictly with `IStorageService`. Zero vendor-specific SDK logic exists in route controllers.

---

## 📁 Project Structure

```
media-storage-service/
├── .env                              # Active configuration
├── .env.example                      # Template demonstrating MinIO vs AWS S3
├── .dockerignore                     # Docker build exclusion rules
├── Dockerfile                        # Multi-stage production container
├── Dockerfile.local                  # Live-reload local development container
├── docker-compose.yml                # Production Compose stack with MinIO
├── docker-compose.local.yml          # Development Compose stack with MinIO
├── package.json
├── tsconfig.json
├── features/                         # Dedicated feature documentation & tracker
│   ├── README.md                     # Feature index
│   ├── 01-object-storage-abstraction-s3-minio.md
│   ├── 02-file-image-video-uploads.md
│   ├── 03-direct-vs-presigned-uploads.md
│   ├── 04-streaming-and-http-range-requests.md
│   └── 05-aws-s3-production-migration-guide.md
├── public/
│   └── index.html                    # Interactive web test console
└── src/
    ├── config/
    │   └── env.config.ts             # Typed environment loader
    ├── storage/
    │   ├── storage.interface.ts      # Core IStorageService contract
    │   ├── s3.storage.ts             # Unified S3/MinIO adapter
    │   └── storage.factory.ts        # Storage factory
    ├── controllers/
    │   └── media.controller.ts       # Unified media controller
    ├── routes/
    │   └── media.routes.ts           # REST API routes
    ├── middlewares/
    │   ├── upload.middleware.ts      # Multi-format Multer disk storage
    │   └── error.middleware.ts       # Central error handler
    ├── utils/
    │   └── media-type.util.ts        # MIME detection & key generator
    ├── app.ts                        # Express setup
    └── server.ts                     # Bootstrap & auto-bucket creation
```

---

## 🚀 Quick Start

### 1. Prerequisites

Ensure your local MinIO instance is running at `http://127.0.0.1:9000`.

### 2. Configure Environment (`.env`)

The `.env` file is pre-configured for your local MinIO:

```env
PORT=4000
STORAGE_PROVIDER=s3
STORAGE_BUCKET=media-bucket
STORAGE_ENDPOINT=http://127.0.0.1:9000
STORAGE_REGION=us-east-1
STORAGE_ACCESS_KEY=minioadmin
STORAGE_SECRET_KEY=minioadmin
STORAGE_FORCE_PATH_STYLE=true
```

### 3. Run Development Server

```bash
npm run dev
```

### 4. Open Test Dashboard

Visit **`http://localhost:4000`** in your browser to test:

- Direct and Presigned uploads for files, images, and videos.
- Inline image rendering and document downloads.
- Video streaming with HTTP 206 range seeking.

---

## 🐳 Docker Deployment & Containerization

The service includes hardened production and local development Docker environments with zero-code MinIO integration:

### 1. Run Complete Stack with Docker Compose

To launch MinIO storage + Media Storage Service + Web Test Console instantly:

```bash
# Production stack
docker compose up -d

# Development stack (with hot reload & mounted code)
docker compose -f docker-compose.local.yml up
```

- **Web Test Console**: `http://localhost:4000`
- **MinIO S3 Endpoint**: `http://localhost:9000`
- **MinIO Web Console**: `http://localhost:9001` (Credentials: `minioadmin` / `minioadmin`)

### 2. Standalone Production Container (`Dockerfile`)

Multi-stage minimal Alpine image running under unprivileged user `node`:

```bash
# Build production image
npm run docker:build

# Run container with environment file
npm run docker:run
```

### 3. Standalone Development Container (`Dockerfile.local`)

Container configured with `tsx watch` for active feature development:

```bash
# Build local dev image
npm run docker:local:build

# Run with local source mounted for live code edits
npm run docker:local:run
```

For deep-dive documentation on container architecture, health checks, and networking, see [features/12-docker-containerization-and-deployment.md](./features/12-docker-containerization-and-deployment.md).

---

## 📡 REST API Reference

| Method   | Endpoint                           | Description                                                                                                 |
| -------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/media/upload`                | Direct multipart upload (`file` field). Piped directly to storage.                                          |
| `POST`   | `/api/media/upload-multiple`       | Batch multipart upload (`files` field, up to 25 files concurrently).                                        |
| `POST`   | `/api/media/presigned-upload-url`  | Generate presigned PUT URL for client-to-storage direct upload.                                             |
| `POST`   | `/api/media/presigned-upload-urls` | Generate batch of presigned PUT URLs for client-to-storage direct uploads.                                  |
| `GET`    | `/api/media`                       | List media with cursor pagination (`limit`, `continuationToken`), folders (`delimiter`), search, & sorting. |
| `GET`    | `/api/media/folders`               | List virtual directory folders under an optional `?prefix=` path.                                           |
| `GET`    | `/api/media/stats`                 | Storage analytics: bytes, object counts, and media category breakdown.                                      |
| `GET`    | `/api/media/:key/view`             | Inline view (images/PDFs) or streaming (videos/audio with Range seeking).                                   |
| `GET`    | `/api/media/:key/metadata`         | Object metadata inspector (size, MIME, ETag, custom S3 headers).                                            |
| `GET`    | `/api/media/:key/exists`           | Check if object exists in storage (supports `HEAD /:key` as well).                                          |
| `GET`    | `/api/media/:key/download`         | Force file download (`Content-Disposition: attachment`).                                                    |
| `GET`    | `/api/media/:key/presigned-url`    | Get time-limited signed download/view URL.                                                                  |
| `POST`   | `/api/media/batch-delete`          | Batch delete multiple media objects (`{ keys: string[] }`).                                                 |
| `POST`   | `/api/media/copy`                  | Copy media object within storage (`{ sourceKey, destinationKey }`).                                         |
| `POST`   | `/api/media/move`                  | Move / Rename media object (`{ sourceKey, destinationKey }`).                                               |
| `DELETE` | `/api/media/:key`                  | Delete single media object from storage.                                                                    |

_(Note: `/api/videos/*` routes remain fully supported as backward-compatible aliases)._

---

## 🔄 Switching to AWS S3 (Production)

To switch to AWS S3, simply update your `.env` variables without changing any code:

```env
STORAGE_PROVIDER=s3
STORAGE_BUCKET=your-production-bucket-name
STORAGE_ENDPOINT=
STORAGE_REGION=us-east-1
STORAGE_ACCESS_KEY=YOUR_AWS_ACCESS_KEY_ID
STORAGE_SECRET_KEY=YOUR_AWS_SECRET_ACCESS_KEY
STORAGE_FORCE_PATH_STYLE=false
```

For complete IAM and bucket setup instructions, read [features/05-aws-s3-production-migration-guide.md](./features/05-aws-s3-production-migration-guide.md).

---

## 🌿 Git Branching Strategy

| Branch            | Role       | Environment         | Trigger / Action                                                     |
| ----------------- | ---------- | ------------------- | -------------------------------------------------------------------- |
| **`development`** | Staging    | Stage / Pre-release | Validates all PRs & pushes; builds staging packages.                 |
| **`main`**        | Production | Stable Production   | Tested releases merged via PR; tags (`v*`) publish to NPM `@latest`. |

---

## 🤝 Contributing

We welcome contributions! Please read our [**Contributing Guide (CONTRIBUTING.md)**](./CONTRIBUTING.md) for details on code style, branch guidelines, local MinIO testing, and pull request procedures.
