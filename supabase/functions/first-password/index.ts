// Last step of signing up: sets the first password on an account. Works once per account.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const ORIGINS = ["https://inflection-research.com", "https://www.inflection-research.com"];

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST" || !ORIGINS.includes(origin)) return reply(403, { error: "not_allowed" });

  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 4000) return reply(400, { error: "invalid" });
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return reply(400, { error: "invalid" });
  }
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) return reply(400, { error: "weak_password" });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!data.user) return reply(401, { error: "signed_out" });

    const claim = await admin.rpc("claim_first_password", { member: data.user.id });
    if (claim.error) throw claim.error;
    if (!claim.data) return reply(409, { error: "already_set" });
    const { error } = await admin.auth.admin.updateUserById(data.user.id, { password });
    if (error) {
      await admin.rpc("release_first_password", { member: data.user.id });
      if (error.code === "weak_password") return reply(400, { error: "weak_password" });
      throw error;
    }
    return reply(200, { ok: true });
  } catch (e) {
    console.error("first password failed:", (e as { code?: string }).code ?? (e as Error).name);
    return reply(500, { error: "server" });
  }
});
