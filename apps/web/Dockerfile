# syntax=docker/dockerfile:1
# HomeLedger web (Next.js standalone). Build from the REPO ROOT:  docker build -f apps/web/Dockerfile .
#
# NEXT_PUBLIC_* values are INLINED INTO THE BROWSER BUNDLE AT BUILD TIME, so they are build args
# here, not runtime env. They are public by design (publishable key, public URL); no secret is a build arg.
#   NEXT_PUBLIC_API_URL                   public origin, e.g. https://example.com . One domain behind Caddy
#                                         means the API is same-origin; it must be absolute (https://...)
#                                         because the browser derives wss://.../graphql from it.
#   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY     Clerk PRODUCTION publishable key (pk_live_...).
# CLERK_SECRET_KEY is runtime-only (compose env_file). Demo mode (NEXT_PUBLIC_HL_DEMO) is dev-only: it is
# not an arg here and the code ignores it when NODE_ENV=production.
ARG NODE_VERSION=22
ARG TURBO_VERSION=2.11.14

FROM node:${NODE_VERSION}-slim AS base
ENV TURBO_TELEMETRY_DISABLED=1 CI=1 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS pruner
ARG TURBO_VERSION
COPY . .
RUN npx --yes turbo@${TURBO_VERSION} prune @hl/web --docker

FROM base AS build
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# The GraphQL codegen reads the API's committed schema; apps/api is not part of the web workspace subset.
COPY apps/api/schema.gql ./apps/api/schema.gql
RUN test -n "$NEXT_PUBLIC_API_URL" && test -n "$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" \
 || { echo "build args NEXT_PUBLIC_API_URL and NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY are required" >&2; exit 1; }
ENV NODE_ENV=production \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
RUN pnpm turbo run build --filter=@hl/web

FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /repo
# Standalone output: server.js + only the node_modules the traced code needs (repo-root relative).
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
USER node
WORKDIR /repo/apps/web
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/sign-in').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
