FROM node:24.11.1-alpine3.21 AS dependencies
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/content/package.json ./packages/content/package.json
COPY packages/sim/package.json ./packages/sim/package.json
COPY packages/protocol/package.json ./packages/protocol/package.json
COPY packages/persistence/package.json ./packages/persistence/package.json
COPY packages/renderer/package.json ./packages/renderer/package.json
COPY packages/engine-client/package.json ./packages/engine-client/package.json
COPY packages/ui/package.json ./packages/ui/package.json
COPY packages/audio/package.json ./packages/audio/package.json
RUN npm ci

FROM dependencies AS build
COPY . .
ARG PLANTBOY_BUILD_COMMIT
RUN if [ -n "$PLANTBOY_BUILD_COMMIT" ]; then printf '%s\n' "$PLANTBOY_BUILD_COMMIT" > .plantboy-deploy-commit; fi \
    && test -f .plantboy-deploy-commit && tr -d '\n' < .plantboy-deploy-commit | grep -Eq '^[0-9a-f]{40}$'
RUN PLANTBOY_BUILD_COMMIT="$(tr -d '\n' < .plantboy-deploy-commit)" npm run build

FROM node:24.11.1-alpine3.21 AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=80
ENV PLANTBOY_DATA_DIR=/data

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/content/package.json ./packages/content/package.json
COPY packages/sim/package.json ./packages/sim/package.json
COPY packages/protocol/package.json ./packages/protocol/package.json
COPY packages/persistence/package.json ./packages/persistence/package.json
COPY packages/renderer/package.json ./packages/renderer/package.json
COPY packages/engine-client/package.json ./packages/engine-client/package.json
COPY packages/ui/package.json ./packages/ui/package.json
COPY packages/audio/package.json ./packages/audio/package.json
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build --chown=node:node /app/.plantboy-deploy-commit ./.plantboy-deploy-commit
COPY --from=build --chown=node:node /app/apps/server/dist ./apps/server/dist
COPY --from=build --chown=node:node /app/apps/web/dist ./apps/web/dist
COPY --from=build --chown=node:node /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build --chown=node:node /app/packages/content/dist ./packages/content/dist
COPY --from=build --chown=node:node /app/packages/sim/dist ./packages/sim/dist
COPY --from=build --chown=node:node /app/packages/protocol/dist ./packages/protocol/dist
COPY --from=build --chown=node:node /app/packages/persistence/dist ./packages/persistence/dist
COPY --from=build --chown=node:node /app/packages/renderer/dist ./packages/renderer/dist
COPY --from=build --chown=node:node /app/packages/engine-client/dist ./packages/engine-client/dist
COPY --from=build --chown=node:node /app/packages/ui/dist ./packages/ui/dist
COPY --from=build --chown=node:node /app/packages/audio/dist ./packages/audio/dist

RUN mkdir -p /data && chown -R node:node /app /data
USER node
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:80/healthz').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "apps/server/dist/index.js"]
