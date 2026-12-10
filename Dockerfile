# The API serves the built console, so one image is the whole deployment.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/ads/package.json packages/ads/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mcp/package.json apps/mcp/
# better-sqlite3 ships prebuilt binaries, so no install script is needed (and
# the slim image has no compiler to run one).
RUN npm ci --legacy-peer-deps --ignore-scripts
COPY packages packages
COPY apps/web apps/web
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3040 DATA_DIR=/app/data
COPY package.json package-lock.json ./
COPY packages/ads/package.json packages/ads/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mcp/package.json apps/mcp/
# Server dependencies only; the console is already built.
RUN npm ci --legacy-peer-deps --ignore-scripts --omit=dev -w taffy-api -w taffy-ads && npm cache clean --force
COPY --from=build /app/packages/ads/dist packages/ads/dist
COPY --from=build /app/apps/web/dist apps/web/dist
COPY apps/api apps/api
COPY docs docs
RUN mkdir -p data && chown node:node data
USER node
EXPOSE 3040
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]
