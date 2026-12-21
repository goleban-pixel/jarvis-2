# ---------- 1) Derleme ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY db ./db
COPY data ./data
RUN npm run build && npm prune --omit=dev

# ---------- 2) Çalışma ----------
# bookworm-slim: @livekit/rtc-node yerel ikilileri glibc ister (alpine/musl ÇALIŞMAZ)
FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
RUN useradd -r -u 1001 jarvis
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER jarvis
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Önce veritabanı göçleri, sonra bot (ROLE ortam değişkeni ile süreç tipi seçilir)
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/src/index.js"]
