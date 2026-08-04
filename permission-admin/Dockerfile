FROM node:22-bookworm-slim

ENV NODE_ENV=production

WORKDIR /permission-admin

# Copy dependency definitions first so Docker can cache
# the dependency installation layer.
COPY package.json package-lock.json ./

RUN npm ci \
      --omit=dev \
      --no-audit \
      --no-fund \
    && npm cache clean --force

# Copy application files only after dependencies.
COPY server.js ./
COPY public ./public

RUN mkdir -p \
      /permission-admin/data/permissions \
      /workspaces \
    && chown -R node:node /permission-admin

USER node

EXPOSE 4000

CMD ["node", "server.js"]