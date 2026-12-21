# --- Phase 1: Build / Install dependencies ---
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm prune --omit=dev


# --- Phase 2: Production runtime ---
FROM node:22-alpine AS runner
WORKDIR /app
USER node
ENV NODE_ENV=production
ENV PORT=3000
COPY --chown=node:node --from=builder /app/package*.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/ ./
EXPOSE 3000
CMD ["node", "app.js"]