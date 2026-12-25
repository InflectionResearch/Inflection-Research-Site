// Stripe calls this when someone pays, cancels or misses a payment. It opens or closes their access.
// Every message is checked against Stripe's signature, so nobody else can switch access on.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const LINKS: Record<string, string> = { plink_1UqTAILbKtjFhuiDjpx07cIO: "monthly", plink_1UqTAKLbKtjFhuiDcQs8b3aI: "yearly" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

async function signed(raw: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1] ?? "";
  if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const [k, v] of parts) {
    if (k !== "v1" || !/^[0-9a-f]{64}$/.test(v ?? "")) continue;
    const bytes = Uint8Array.from(v.match(/../g)!, (h) => parseInt(h, 16));
    if (await crypto.subtle.verify("HMAC", key, bytes, enc.encode(`${t}.${raw}`))) return true;
  }
  return false;
}

const id = (v: unknown): string => (typeof v === "string" ? v : (v as { id?: string } | null)?.id ?? "");

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method" });
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET")?.trim();
  if (!secret) return reply(503, { error: "not_ready" });
  const raw = await req.text();
  if (!(await signed(raw, req.headers.get("stripe-signature") ?? "", secret))) return reply(400, { error: "bad_signature" });

  const event = JSON.parse(raw), o = event.data.object, at = new Date(event.created * 1000).toISOString();
  const db = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  let result = "ignored";
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
    const plan = LINKS[id(o.payment_link)];
    if (plan && o.mode === "subscription" && ["paid", "no_payment_required"].includes(o.payment_status)) {
      if (!UUID.test(o.client_reference_id ?? "")) result = "no_member";
      else {
        const { data, error } = await db.rpc("stripe_paid", { member: o.client_reference_id, customer: id(o.customer), subscription: id(o.subscription), paid_plan: plan, event_at: at });
        if (error) { console.error("payment not saved:", error.code); return reply(500, { error: "try_again" }); }
        result = data;
      }
      if (result === "no_member") console.error("PAID WITHOUT A MEMBER, event", event.id); // needs a person to look
    }
  } else if (["customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const { data, error } = await db.rpc("stripe_changed", { subscription: o.id, new_status: o.status, event_at: at });
    if (error) { console.error("change not saved:", error.code); return reply(500, { error: "try_again" }); }
    result = data;
  }
  return reply(200, { result });
});
