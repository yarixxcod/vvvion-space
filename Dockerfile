FROM node:22-bookworm-slim AS build
WORKDIR /app
ARG NPM_REGISTRY=
ARG NODE_OPTIONS=
ENV npm_config_fetch_retries=5
ENV npm_config_fetch_retry_mintimeout=2000
ENV npm_config_fetch_retry_maxtimeout=30000
COPY package.json package-lock.json ./
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
  && npm ci
COPY . .
RUN node scripts/check-tanstack-security.mjs
ENV NITRO_PRESET=node-server
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ARG NPM_REGISTRY=
ARG VVVION_BUILD_SHA=
ENV VVVION_BUILD_SHA=${VVVION_BUILD_SHA}
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=8080
ENV npm_config_fetch_retries=5
ENV npm_config_fetch_retry_mintimeout=2000
ENV npm_config_fetch_retry_maxtimeout=30000
COPY --from=build /app/.output ./.output
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build /app/scripts/migration-plan.mjs ./scripts/migration-plan.mjs
COPY --from=build /app/scripts/pg-config.mjs ./scripts/pg-config.mjs
COPY --from=build /app/scripts/check-tanstack-security.mjs ./scripts/check-tanstack-security.mjs
COPY package.json package-lock.json ./
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
  && npm ci --omit=dev
# Nitro bundles PGlite's JavaScript but can omit its adjacent binary assets.
RUN set -e; out=/app/.output/server/_libs; mkdir -p "$out"; \
    for f in /app/node_modules/@electric-sql/pglite/dist/*.wasm /app/node_modules/@electric-sql/pglite/dist/*.data /app/node_modules/@electric-sql/pglite/dist/*.tar.gz; do \
      [ -f "$f" ] || continue; [ -s "$out/${f##*/}" ] || cp -- "$f" "$out/"; \
    done; test -s "$out/pglite.data"
# Verify the final image can load the migrator without a database or secrets.
RUN node scripts/check-tanstack-security.mjs && node scripts/migrate.mjs
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
  && rm -rf /var/lib/apt/lists/*
EXPOSE 8080
CMD ["sh", "-c", "i=0; until node scripts/migrate.mjs; do i=$((i+1)); if [ \"$i\" -ge 15 ]; then exit 1; fi; sleep 2; done; exec node .output/server/index.mjs"]
