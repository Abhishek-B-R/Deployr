import { Container, getContainer } from "@cloudflare/containers";

const SECRETS = ["DATABASE_URL", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;
const PREVIEW_HOST = /^[^.]+\.(deployr\.website|deployr\.abhishekbr\.com|abhishekbr\.site)$/;

export class DeployrStack extends Container<Env> {
  defaultPort = 8000;
  // Long enough that a build streaming logs is never put to sleep mid-way.
  sleepAfter = "20m";
  // 0, not now: the DO object gets recycled while the container runs, and a reset clock never expires.
  private lastRequest = 0;

  override fetch(req: Request) {
    this.lastRequest = Date.now();
    return super.fetch(req);
  }

  // start.sh runs as bash PID 1, which ignores SIGTERM, so the default stop() never ends it. Kill it.
  override async onActivityExpired() {
    console.log("Idle, destroying container");
    if (this.ctx.container?.running) await this.destroy();
  }

  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    // @cloudflare/containers 0.3.7 never sleeps while a WebSocket/stream counts as in flight, and a leaked
    // one kept this 4 GiB instance up 24/7 (Dec 2026 bill). Sleep after 20m with no HTTP request instead.
    // isActivityExpired is private in the library's types, hence the cast.
    (this as any).isActivityExpired = () => Date.now() - this.lastRequest > 20 * 60_000;
    const vars: Record<string, string> = {};
    for (const k of SECRETS) {
      const v = (env as unknown as Record<string, unknown>)[k];
      if (typeof v === "string" && v) vars[k] = v;
    }
    this.envVars = vars;
  }
}

export default {
  // API, log websocket and every preview site land here; nginx inside routes them (see nginx.conf).
  fetch(req: Request, env: Env) {
    const host = req.headers.get("X-Original-Host") ?? new URL(req.url).hostname;
    const isWs = req.headers.get("Upgrade") === "websocket" || host.startsWith("ws.");
    const isPreview = PREVIEW_HOST.test(host) && !host.startsWith("api.") && !host.startsWith("ws.");
    // The cloner API was gated by the droplet's nginx; only the Vercel app knows this secret.
    if (!isWs && !isPreview) {
      const secret = (env as unknown as { INTERNAL_SECRET?: string }).INTERNAL_SECRET;
      if (!secret || req.headers.get("x-internal-secret") !== secret) {
        return new Response("Forbidden", { status: 403 });
      }
    }
    return getContainer(env.DEPLOYR).fetch(req);
  },
};
