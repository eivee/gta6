# Fork addition: the map plus the sync server (server/) in one image, deployed by Coolify.
# The SQLite database lives in /data, which Coolify mounts as a volume.

FROM node:26 AS web
WORKDIR /app
RUN npm install -g pnpm@12.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM golang:1.27-alpine AS server
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
# Coolify passes the deployed commit; update-check compares it with the branch head.
ARG SOURCE_COMMIT=""
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.commit=${SOURCE_COMMIT}" -o /out/server .

FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata \
  && adduser -D -H -u 10001 app \
  && mkdir -p /data && chown app:app /data
COPY --from=web /app/dist /srv/www
COPY --from=server /out/server /usr/local/bin/server
USER app
ENV ADDR=:8080 DATA_DIR=/data WEB_ROOT=/srv/www
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["server"]
