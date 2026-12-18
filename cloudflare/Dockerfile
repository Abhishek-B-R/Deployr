# All three Deployr services + Redis in one Cloudflare Container (build context = repo root).
# nginx :8000 routes by host, like the droplet did:
#   ws.*  -> build-log websocket (:8082)
#   api.* -> cloner API (:8080), also the default for workers.dev
#   anything else (<slug>.deployr.abhishekbr.com) -> static server (:8081)
FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      git nginx redis-server ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm i -g pnpm \
    && useradd --uid 1001 --create-home --shell /bin/bash builder

WORKDIR /app
COPY docker-cloner ./docker-cloner
COPY docker-pull-and-builder ./docker-pull-and-builder
COPY static-server ./static-server
RUN for s in docker-cloner docker-pull-and-builder static-server; do \
      (cd $s && pnpm install --frozen-lockfile && pnpm run build) || exit 1; \
    done

COPY cloudflare/nginx.conf /etc/nginx/conf.d/deployr.conf
COPY cloudflare/start.sh /app/start.sh
RUN rm -f /etc/nginx/sites-enabled/default

ENV REDIS_URL=redis://127.0.0.1:6379 BUILDER_UID=1001
EXPOSE 8000
CMD ["bash", "/app/start.sh"]
