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
  && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3 \
  && install -d /usr/share/postgresql-common/pgdg \
  && node -e 'fetch("https://www.postgresql.org/media/keys/ACCC4CF8.asc").then(async (res) => { if (!res.ok) throw new Error(res.status); require("node:fs").writeFileSync("/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc", await res.text()); })' \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-18 \
  && pg_dump --version \
  && rm -rf /var/lib/apt/lists/*
# Downloads by a link: the release file itself, checked by its sum. The running site looks for a newer one once a day.
ARG YTDLP_VERSION=2026.12.12
ARG YTDLP_SHA256=64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf
RUN mkdir -p /opt/vvvion \
  && node -e 'const { createHash } = require("node:crypto"); fetch(`https://github.com/yt-dlp/yt-dlp/releases/download/${process.argv[1]}/yt-dlp`).then(async (res) => { const bytes = Buffer.from(await res.arrayBuffer()), sum = createHash("sha256").update(bytes).digest("hex"); if (!res.ok || sum !== process.argv[2]) throw new Error(`yt-dlp ${res.status} ${sum}`); require("node:fs").writeFileSync("/opt/vvvion/yt-dlp", bytes, { mode: 0o644 }); })' "$YTDLP_VERSION" "$YTDLP_SHA256" \
  && test "$(python3 -I /opt/vvvion/yt-dlp --version)" = "$YTDLP_VERSION"
EXPOSE 8080
CMD ["sh", "-c", "i=0; until node scripts/migrate.mjs; do i=$((i+1)); if [ \"$i\" -ge 15 ]; then exit 1; fi; sleep 2; done; exec node .output/server/index.mjs"]
