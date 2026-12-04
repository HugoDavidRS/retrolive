# syntax=docker/dockerfile:1

# 1) Compila el frontend (Vite) y el servidor (TypeScript).
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# 2) Solo dependencias de producción (todas en JavaScript; SQLite viene con Node).
FROM node:26-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# 3) Imagen final: sin compiladores, sin código fuente y con usuario sin privilegios.
FROM node:26-bookworm-slim
ENV NODE_ENV=production PORT=3000 DATABASE_FILE=/data/retrolive.db
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/server/main.js"]
