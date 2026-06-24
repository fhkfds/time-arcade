FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production PORT=8080

COPY package.json server.js ./
COPY public ./public
COPY scripts ./scripts
COPY library ./library

RUN mkdir -p /app/data \
    && node scripts/generate-demo-rom.js --if-missing \
    && chown -R node:node /app

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

CMD ["node", "server.js"]
