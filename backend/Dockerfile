FROM node:20-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma/

RUN npm install --legacy-peer-deps && npx prisma generate

COPY . .
RUN npm run build

FROM node:20-slim

WORKDIR /app

# openssl (prisma) + headless Chromium for the discovery email-finder B2 fallback
# (emailFinder/headless.ts). Chromium pulls most libs itself; the extras are the
# ones headless Chrome still needs on Debian slim. Only launched when
# EMAIL_HEADLESS_ENABLED=true AND B1 static found nothing → idle cost = 0.
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssl \
      chromium \
      libnss3 libatk-bridge2.0-0 libgbm1 libasound2 libxshmfence1 \
      libpango-1.0-0 libcairo2 fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/prisma ./prisma

USER appuser

EXPOSE 3001

CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
