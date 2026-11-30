# Feature 12: Docker Containerization & Multi-Environment Deployment

## Overview

Feature 12 introduces comprehensive **Docker containerization** for `@dianomax/media-storage-service`. It provides enterprise-ready Docker environments for both production deployment and local development with zero external dependencies.

---

## Key Capabilities

1. **Multi-Stage Production Build (`Dockerfile`)**:
   - **Stage 1 (`builder`)**: Uses `node:20-alpine`, installs full dependencies via `npm ci`, compiles TypeScript source to `dist/`, and prunes devDependencies via `npm prune --omit=dev`.
   - **Stage 2 (`runner`)**: Ultra-lightweight minimal Alpine runtime containing only production assets, built JavaScript, and public dashboard files (~160MB vs >1GB unpruned).
   - **Non-Root Hardened Security**: Runs explicitly under unprivileged Alpine `node:node` user (UID 1000).
   - **Built-in Healthcheck**: Automatic Docker engine health inspection pinging `http://127.0.0.1:${PORT}/health`.

2. **Live-Reload Development Container (`Dockerfile.local`)**:
   - Designed for local iterative feature development.
   - Installs all development toolchains including `tsx`.
   - Boots up with `npm run dev` (`tsx watch src/server.ts`).
   - Pairs seamlessly with host directory volume mounts (`-v $(pwd)/src:/app/src`) for instant code reload.

3. **Optimized Build Context (`.dockerignore`)**:
   - Strictly excludes `node_modules`, `dist`, local `.env` secrets, git history, and temporary files from the Docker context for fast build times and zero credential leakage.

4. **Turnkey Docker Compose Orchestration**:
   - `docker-compose.yml`: Spins up MinIO S3 storage + production service container.
   - `docker-compose.local.yml`: Spins up MinIO S3 storage + live-reloading dev service container with hot-mounting.

---

## Container Specifications

### Production `Dockerfile`

- **Base Image**: `node:20-alpine`
- **User**: `node` (non-root)
- **Port**: `4000`
- **Healthcheck**: `wget --spider http://127.0.0.1:${PORT:-4000}/health`
- **Entrypoint**: `node dist/bin/cli.js`

### Development `Dockerfile.local`

- **Base Image**: `node:20-alpine`
- **Tooling**: Includes `curl` and development dependencies
- **Port**: `4000`
- **Command**: `npm run dev`

---

## Quick Start & Usage

### 1. Production Docker Container

#### Build the image:

```bash
npm run docker:build
# Or directly:
docker build -t media-storage-service .
```

#### Run the container:

```bash
npm run docker:run
# Or directly with environment file:
docker run -d \
  --name media-storage-service \
  -p 4000:4000 \
  --env-file .env \
  media-storage-service
```

---

### 2. Local Development Container with Live Reload

#### Build the local image:

```bash
npm run docker:local:build
# Or directly:
docker build -f Dockerfile.local -t media-storage-service:local .
```

#### Run with source code mounted for live editing:

```bash
npm run docker:local:run
# Or directly:
docker run -it --rm \
  --name media-storage-service-local \
  -p 4000:4000 \
  -v $(pwd)/src:/app/src \
  -v $(pwd)/public:/app/public \
  -v /app/node_modules \
  --env-file .env \
  media-storage-service:local
```

---

### 3. Full-Stack Docker Compose (Service + MinIO)

To run the complete storage architecture (MinIO + Media Storage Service + Web Test Console) with a single command:

#### Production Stack:

```bash
docker compose up -d
```

- Web Test Console: `http://localhost:4000`
- MinIO S3 API: `http://localhost:9000`
- MinIO Web Console: `http://localhost:9001` (Username: `minioadmin` / Password: `minioadmin`)

#### Development Stack (Hot-Reloading):

```bash
docker compose -f docker-compose.local.yml up
# Or using the dev profile:
docker compose --profile dev up app-dev minio
```

#### Stop and clean up:

```bash
docker compose down
```

---

## Network & MinIO Storage Configuration

When running inside Docker containers:

1. **Container-to-Container (Compose network)**: Set `STORAGE_ENDPOINT=http://minio:9000`.
2. **Container-to-Host MinIO**: On Docker Desktop (macOS/Windows), use `STORAGE_ENDPOINT=http://host.docker.internal:9000`. On Linux, use host gateway or host networking.
3. **AWS S3 / DigitalOcean Spaces**: Leave `STORAGE_ENDPOINT` empty (or set your Spaces URL) and provide cloud credentials in `.env`.
