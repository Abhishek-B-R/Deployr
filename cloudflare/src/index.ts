import { Container, getContainer } from "@cloudflare/containers";

const SECRETS = ["DATABASE_URL", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;

export class DeployrStack extends Container<Env> {
  defaultPort = 8000;
  // Long enough that a build streaming logs is never put to sleep mid-way.
  sleepAfter = "20m";

  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    const vars: Record<string, string> = {};
    for (const k of SECRETS) {
      const v = (env as unknown as Record<string, unknown>)[k];
      if (typeof v === "string" && v) vars[k] = v;
    }
    this.envVars = vars;
  }
}

export default {
  // api.*, ws.* and every <slug>.deployr.abhishekbr.com land here; nginx inside routes by host.
  fetch: (req: Request, env: Env) => getContainer(env.DEPLOYR).fetch(req),
};
