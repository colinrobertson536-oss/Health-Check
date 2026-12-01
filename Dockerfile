# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

RUN corepack enable && mkdir -p /data/blobs && chown node:node /app /data/blobs
COPY --chown=node:node . .
USER node

RUN --mount=type=cache,id=health-check-pnpm,target=/home/node/.local/share/pnpm/store,uid=1000,gid=1000 \
    pnpm install --frozen-lockfile
RUN BETTER_AUTH_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')" \
    pnpm --filter @openvitals/web build && rm -rf apps/web/.next/cache

EXPOSE 3000
CMD ["pnpm", "--filter", "@openvitals/web", "start", "--hostname", "0.0.0.0"]
