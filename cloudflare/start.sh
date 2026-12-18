#!/usr/bin/env bash
set -euo pipefail

redis-server --daemonize yes --save '' --appendonly no
nginx

(cd /app/docker-cloner && exec node dist/index.js) &
(cd /app/docker-pull-and-builder && exec node dist/index.js) &
(cd /app/static-server && exec node dist/index.js) &

# Any service dying takes the container down so Cloudflare restarts it clean.
wait -n
exit 1
