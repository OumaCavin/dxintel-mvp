FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
# The hosting platform assigns the real port through PORT and expects the
# server on 0.0.0.0:PORT. 3000 is only the local default.
ENV PORT=3000
ENV HOST=0.0.0.0

# The application has no npm dependencies, so there is nothing to install.
COPY package.json ./
COPY server ./server
COPY public ./public
COPY scripts ./scripts

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
# The check follows the port the server actually listens on, which the
# platform overrides through PORT.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/healthz" > /dev/null || exit 1

CMD ["node", "server/start.js"]
