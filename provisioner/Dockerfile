FROM node:22-bookworm-slim

ENV NODE_ENV=production

WORKDIR /provisioner

COPY package.json package-lock.json ./

RUN npm ci \
      --omit=dev \
      --no-audit \
      --no-fund \
    && npm cache clean --force

COPY server.js ./

RUN mkdir -p /workspaces

EXPOSE 5000

CMD ["node", "server.js"]