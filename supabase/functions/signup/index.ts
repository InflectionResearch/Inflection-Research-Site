// Step 1 of signing up: creates an account from a name and email, and signs this browser in so it can go on
// to choose a plan and a password. New accounts have no access until they're switched on.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const ORIGINS = ["https://inflection-research.com", "https://www.inflection-research.com"];

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

function publicKey(): string {
  const keys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_ANON_KEY")!;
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
  const email = str("email").trim().toLowerCase();
  if (str("website")) return reply(400, { error: "invalid" }); // hidden field that only bots fill in
  if (!first || !last || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "invalid" });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const allowed = await admin.rpc("signup_allowed", { source_hash: await hash("signup:" + ip) });
    if (allowed.error) throw allowed.error;
    if (!allowed.data) return reply(429, { error: "too_many" });

    // A throwaway password nobody ever sees: the person picks their own at the end of signing up.
    const temporary = crypto.randomUUID() + crypto.randomUUID().slice(0, 8);
    const names = { first_name: first, last_name: last };
    const { error } = await admin.auth.admin.createUser({ email, password: temporary, email_confirm: true, user_metadata: names });
    if (error) {
      if (error.code === "email_address_invalid" || error.code === "validation_failed") return reply(400, { error: "invalid" });
      if (error.code !== "email_exists" && error.code !== "user_already_exists") throw error;
      // Someone who left before choosing a password can start again. A finished account must sign in.
      const found = await admin.rpc("signup_unfinished", { member_email: email });
      if (found.error) throw found.error;
      if (!found.data) return reply(409, { error: "exists" });
      const restart = await admin.rpc("signup_restart", { member: found.data, first, last });
      if (restart.error) throw restart.error;
      const updated = await admin.auth.admin.updateUserById(found.data, { password: temporary, user_metadata: names });
      if (updated.error) throw updated.error;
    }
    const visitor = createClient(Deno.env.get("SUPABASE_URL")!, publicKey(), { auth: { persistSession: false, autoRefreshToken: false } });
    const signedIn = await visitor.auth.signInWithPassword({ email, password: temporary });
    if (signedIn.error) throw signedIn.error;
    const { access_token, refresh_token } = signedIn.data.session;
    return reply(200, { access_token, refresh_token });
  } catch (e) {
    console.error("signup failed:", (e as { code?: string }).code ?? (e as Error).name);
    return reply(500, { error: "server" });
  }
});
