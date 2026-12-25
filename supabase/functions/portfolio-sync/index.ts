// Reads and writes the private portfolio data for the daily IBKR sync.
// There is no password to leak: GitHub signs a short-lived token that proves the call comes from
// this repository's own workflow on the main branch, and that signature is checked here.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.3.1";

const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "inflection-research-sync";
const REPOSITORY_ID = "1431617424";
const WORKFLOW = "InflectionResearch/Inflection-Research-Site/.github/workflows/sync-and-deploy.yml@";
const REFS = ["refs/heads/main", "refs/heads/accounts"];
const JWKS = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

async function trusted(req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, JWKS, { issuer: ISSUER, audience: AUDIENCE, algorithms: ["RS256"] });
    return payload.repository_id === REPOSITORY_ID && REFS.includes(String(payload.ref)) &&
      payload.workflow_ref === WORKFLOW + payload.ref && ["schedule", "workflow_dispatch"].includes(String(payload.event_name));
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (!(await trusted(req))) return json(401, { error: "not_allowed" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  if (req.method === "GET") {
    const { data, error } = await db.rpc("sync_read");
    return error ? json(500, { error: "read_failed" }) : json(200, data);
  }
  if (req.method === "PUT") {
    let docs;
    try { docs = await req.json(); } catch { return json(400, { error: "invalid" }); }
    if (docs?.portfolio?.version !== 2 || !docs.portfolio.holdings?.length || !docs["sync-state"]) return json(400, { error: "invalid" });
    const { error } = await db.rpc("sync_write", { docs: { portfolio: docs.portfolio, "sync-state": docs["sync-state"] } });
    return error ? json(500, { error: "write_failed" }) : json(200, { ok: true });
  }
  return json(405, { error: "method" });
});
