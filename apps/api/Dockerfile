# syntax=docker/dockerfile:1
# HomeLedger API. Build from the REPO ROOT:  docker build -f apps/api/Dockerfile .
#   --target runtime   (default) the API image
#   --target migrate   one-shot `prisma migrate deploy` image (full deps: the Prisma CLI is a dev dependency)
#
# Runtime base: Node 22 LTS on Debian slim. glibc (not Alpine/musl) because the Prisma schema engine
# and exceljs's dependencies are best supported there; CI/dev use Node 20 but nothing here is
# Node-20-specific (engines: >=20.19), and Node 22 is the current LTS.
ARG NODE_VERSION=22
ARG TURBO_VERSION=2.11.14

FROM node:${NODE_VERSION}-slim AS base
ENV TURBO_TELEMETRY_DISABLED=1 CI=1
# pnpm comes from package.json "packageManager" (corepack reads it); nothing to pin here.
# OpenSSL must be present when `pnpm install` runs: Prisma's postinstall picks the schema-engine
# binary (used by the `migrate` target) for the OpenSSL it detects. The slim image does not ship it.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable
WORKDIR /repo

# 1. Only the workspace packages the API needs (package.json files + lockfile in out/json, sources in out/full).
FROM base AS pruner
ARG TURBO_VERSION
COPY . .
RUN npx --yes turbo@${TURBO_VERSION} prune @hl/api --docker

# 2. Full install + build (Prisma client generation is a turbo task that runs before tsc).
FROM base AS build
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
RUN pnpm turbo run build --filter=@hl/api
# Keep only what runs: package.json + dist of every workspace package, and the texts that CSV exports
# are written with.
RUN mkdir /out \
 && find apps/api packages -path '*/node_modules' -prune -o \( \( -name dist -o -name locales \) -print -prune \) -o -name package.json -print \
    | xargs -I{} cp -r --parents {} /out

# 3. Production dependencies only.
FROM base AS prod-deps
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile --prod

# One-shot migrations: schema + migrations + the Prisma CLI. Reads DATABASE_URL from the environment.
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /repo/packages/db
USER node
# Call the binary directly: `pnpm exec` would make corepack download pnpm at runtime.
CMD ["/repo/node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production PORT=4000 UPLOAD_DIR=/data/uploads
WORKDIR /repo
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=build /out/ .
# Nest writes the generated schema.gql next to dist/ on boot; uploads live on a volume.
RUN mkdir -p /data/uploads && chown -R node:node /data /repo/apps/api
USER node
WORKDIR /repo/apps/api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
