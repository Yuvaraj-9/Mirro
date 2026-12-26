# Multi-stage production build for Mirro Async AI Worker (BullMQ + Gemini + Dagre)
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
ENV AI_WORKER_PORT=4001
EXPOSE 4001
CMD ["node", "dist/index.js"]
