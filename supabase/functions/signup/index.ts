// Creates a login for someone subscribing on the website. New accounts have no access until they're switched on.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const ORIGINS = ["https://inflection-research.com", "https://www.inflection-research.com"];

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

async function hash(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  const first = str("first").trim().slice(0, 60), last = str("last").trim().slice(0, 60);
  const email = str("email").trim().toLowerCase(), password = str("password");
  if (str("website")) return reply(200, { ok: true }); // hidden field that only bots fill in
  if (!first || !last || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "invalid" });
  if (password.length < 8 || new TextEncoder().encode(password).length > 72) return reply(400, { error: "weak_password" });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const allowed = await admin.rpc("signup_allowed", { source_hash: await hash("signup:" + ip) });
    if (allowed.error) throw allowed.error;
    if (!allowed.data) return reply(429, { error: "too_many" });

    const { error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { first_name: first, last_name: last },
    });
    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists") return reply(409, { error: "exists" });
      if (error.code === "weak_password") return reply(400, { error: "weak_password" });
      if (error.code === "email_address_invalid" || error.code === "validation_failed") return reply(400, { error: "invalid" });
      throw error;
    }
    return reply(200, { ok: true });
  } catch (e) {
    console.error("signup failed:", (e as { code?: string }).code ?? (e as Error).name);
    return reply(500, { error: "server" });
  }
});
