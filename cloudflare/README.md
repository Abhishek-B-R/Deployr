# Deployr backend on Cloudflare Containers

Replaces the DigitalOcean droplet's docker-compose. Runs on the **Social0** Cloudflare account
(wrangler profile `social0`, bound to this repo with `wrangler auth activate`). The `core/`
frontend stays on Vercel.

One container runs docker-cloner (:8080), docker-pull-and-builder (:8082 log websocket),
static-server (:8081) and Redis. nginx inside routes by host: `ws.*` to the websocket,
`<slug>.deployr.abhishekbr.com` to the static server, everything else to the cloner API.

User builds no longer use Docker (no daemon on Containers): the builder runs the project's
install and build commands as the unprivileged `builder` user with a clean environment, so a
build cannot read the R2 or database secrets.

```bash
cd cloudflare
npm install
npx wrangler deploy
npx wrangler secret put DATABASE_URL
npx wrangler secret put R2_ENDPOINT
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
```

Domains to route to the `deployr-api` Worker: `api.deployr.abhishekbr.com`,
`ws.deployr.abhishekbr.com` and `*.deployr.abhishekbr.com`.
