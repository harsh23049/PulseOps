FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY sdk/node/package.json sdk/node/
COPY demo-customer-app/package.json demo-customer-app/

FROM base AS deps
RUN npm ci -w @pulseops/backend --omit=dev --omit=optional --ignore-scripts

FROM base AS build
RUN npm ci -w @pulseops/backend --ignore-scripts
COPY backend/prisma backend/prisma
RUN npm -w @pulseops/backend run prisma:generate
WORKDIR /app/backend

FROM build AS migration
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER node
CMD ["../node_modules/.bin/prisma","migrate","deploy"]

FROM build AS compiled
COPY backend/tsconfig.json ./
COPY backend/src src
RUN npm run build && find dist -name '*.map' -delete

FROM base AS server
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=deps /app/node_modules node_modules
COPY --from=compiled /app/node_modules/.prisma node_modules/.prisma
COPY --from=compiled /app/backend/dist backend/dist
WORKDIR /app/backend
ENV NODE_ENV=production
USER node
HEALTHCHECK --interval=15s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health/ready').then(r=>process.exit(+!r.ok))"
CMD ["node","dist/server.js"]

FROM base AS webbuild
RUN npm ci -w @pulseops/frontend --ignore-scripts
COPY frontend frontend
RUN VITE_API_URL=/api/v1 npm -w @pulseops/frontend run build

FROM golang:1-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS edge
WORKDIR /build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN go mod init pulseops.local/edge && go get github.com/caddyserver/caddy/v2/cmd/caddy@v2.11.9 golang.org/x/net@v0.64.0 github.com/klauspost/compress@v1.20.2 && go mod verify
RUN go build -p 3 -trimpath -ldflags="-s -w" -o /out/caddy github.com/caddyserver/caddy/v2/cmd/caddy

FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf AS web
ENV XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates tzdata && mkdir /data /config && addgroup -g 10001 pulse && adduser -D -u 10001 -G pulse pulse && chown -R pulse:pulse /data /config
COPY --from=edge /out/caddy /usr/bin/caddy
COPY --from=webbuild /app/frontend/dist /srv
COPY infrastructure/release/Caddyfile /etc/caddy/Caddyfile
USER pulse
HEALTHCHECK --interval=15s CMD wget -qO- http://127.0.0.1:8081/live || exit 1
CMD ["caddy","run","--config","/etc/caddy/Caddyfile","--adapter","caddyfile"]
