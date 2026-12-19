FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY server ./server
COPY shared ./shared
COPY client ./client
COPY tests ./tests
RUN npm test && npm run build && npm prune --omit=dev

FROM livekit/livekit-server:v1.14.1 AS livekit
FROM cloudflare/cloudflared:2026.12.2 AS cloud
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/client/dist ./client/dist
COPY --from=livekit /livekit-server ./bin/livekit-server
COPY --from=cloud /usr/local/bin/cloudflared ./bin/cloudflared
RUN mkdir data && chown node:node data
ENV MAFIA_PORTABLE=1
USER node
CMD ["node","dist/server.mjs"]
