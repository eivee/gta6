# Builds https://github.com/fbritoferreira/gta6 (static Vite site) and serves dist/ with nginx.
FROM node:26 AS build
ARG REPO=https://github.com/fbritoferreira/gta6.git
ARG BRANCH=main
WORKDIR /app
RUN npm install -g pnpm@12.21.0
# Busts the layer cache whenever the branch head moves, so a redeploy always builds the latest commit.
ADD https://api.github.com/repos/fbritoferreira/gta6/commits/main /tmp/head.json
RUN git clone --depth 1 --branch "$BRANCH" "$REPO" . && git log -1 --format='%H %s' && git rev-parse HEAD > /build-commit
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM nginx:1.29-alpine
RUN apk add --no-cache curl
COPY --from=build /build-commit /build-commit

# Run nightly by a Coolify scheduled task: redeploys through the Coolify API when main has moved
# past the commit this image was built from. Needs COOLIFY_API_URL, COOLIFY_API_TOKEN (deploy
# permission) and GTA6_APP_UUID in the container environment.
RUN cat > /usr/local/bin/update-check <<'EOF' && chmod +x /usr/local/bin/update-check
#!/bin/sh
set -eu
head=$(curl -fsS -m 30 -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/fbritoferreira/gta6/commits/main)
built=$(cat /build-commit)
if [ "$head" = "$built" ]; then
  echo "Up to date at $built"
  exit 0
fi
echo "main is at $head, site was built from $built: starting a deploy"
curl -fsS -m 30 -X POST "$COOLIFY_API_URL/api/v1/deploy" \
  -H "Authorization: Bearer $COOLIFY_API_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"uuid\":\"$GTA6_APP_UUID\"}"
echo
EOF
RUN cat > /etc/nginx/conf.d/default.conf <<'EOF'
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    # nginx's default mime.types has no .mjs; MapLibre's worker is a module script and browsers
    # refuse to run it as application/octet-stream.
    include /etc/nginx/mime.types;
    types { text/javascript mjs; }

    gzip on;
    gzip_types text/plain text/css application/javascript application/json image/svg+xml application/xml;

    location / {
        try_files $uri $uri/ $uri.html =404;
    }

    # The service worker and HTML must not be cached long, so updates show up.
    location = /sw.js { add_header Cache-Control "no-cache"; }
    location ~* \.html$ { add_header Cache-Control "no-cache"; }

    location ~* \.(webp|jpg|png|svg|woff2?)$ {
        add_header Access-Control-Allow-Origin "*";
        add_header Cache-Control "public, max-age=86400";
    }
    location ~* \.json$ {
        add_header Access-Control-Allow-Origin "*";
        add_header Cache-Control "no-cache";
    }

    error_page 404 /404.html;
}
EOF
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
