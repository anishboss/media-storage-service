# ==============================================================================
# Multi-Stage Production Dockerfile for @dianomax/media-storage-service
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build Application
# ------------------------------------------------------------------------------
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package manifests
COPY package*.json ./

# Install all dependencies (including devDependencies required for compilation)
RUN npm ci

# Copy TypeScript configuration, source files, and public assets
COPY tsconfig.json ./
COPY src/ ./src/
COPY public/ ./public/

# Compile TypeScript to JavaScript in /app/dist
RUN npm run build

# Prune devDependencies to keep production image minimal
RUN npm prune --omit=dev

# ------------------------------------------------------------------------------
# Stage 2: Production Minimal Runtime
# ------------------------------------------------------------------------------
FROM node:20-alpine AS runner

WORKDIR /app

# Set default production environment variables
ENV NODE_ENV=production
ENV PORT=4000

# Set ownership of app directory for the unprivileged node user
RUN chown -R node:node /app

# Switch to non-root node user for container security
USER node

# Copy production dependencies, build outputs, and public assets from builder
COPY --chown=node:node --from=builder /app/package*.json ./
COPY --chown=node:node --from=builder /app/node_modules/ ./node_modules/
COPY --chown=node:node --from=builder /app/dist/ ./dist/
COPY --chown=node:node --from=builder /app/public/ ./public/

# Expose default service port
EXPOSE 4000

# Container Healthcheck targeting the /health endpoint
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT:-4000}/health || exit 1

# Start the media storage service CLI
CMD ["node", "dist/bin/cli.js"]
