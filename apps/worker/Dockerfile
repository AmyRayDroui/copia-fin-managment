# syntax=docker/dockerfile:1
# HomeLedger import worker. Build from the REPO ROOT:  docker build -f apps/worker/Dockerfile .
# Same Node 22 LTS / Debian slim base as the API image (see apps/api/Dockerfile for the reasoning).
ARG NODE_VERSION=22
ARG TURBO_VERSION=2.11.14

FROM node:${NODE_VERSION}-slim AS base
ENV TURBO_TELEMETRY_DISABLED=1 CI=1
RUN corepack enable
WORKDIR /repo

FROM base AS pruner
ARG TURBO_VERSION
COPY . .
RUN npx --yes turbo@${TURBO_VERSION} prune @hl/worker --docker

FROM base AS build
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# The GraphQL codegen (a dependency of the domain packages) reads the API's committed schema.
COPY apps/api/schema.gql ./apps/api/schema.gql
RUN pnpm turbo run build --filter=@hl/worker
RUN mkdir /out \
 && find apps/worker packages -path '*/node_modules' -prune -o \( -name dist -print -prune \) -o -name package.json -print \
    | xargs -I{} cp -r --parents {} /out

FROM base AS prod-deps
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile --prod

FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production UPLOAD_DIR=/data/uploads
WORKDIR /repo
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=build /out/ .
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
WORKDIR /repo/apps/worker
# No HEALTHCHECK: the worker has no listener (it only consumes RabbitMQ). A crash exits the
# process and the compose restart policy brings it back; DLQ depth is watched by infra/monitor/dlq-check.sh.
CMD ["node", "dist/main.js"]
