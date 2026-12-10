// إشعار ويب لصاحب المطعم لما طلب جديد ينزل.
// بينده من تريجر على orders (شوف admin/push-subscriptions.sql).
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC") ||
  "BO6eJtF3FJNR-dLCKUFZaCf-2XRtL3iDkGU1qeUvD0M9WvL-mhSQGyQtL7dPvdd4VGm_8mSc2TIK50V63pRq0wc";
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE") ||
  "mTJMf8nIAikhd9mVXcKUGlKTV8lWnB4oF4ZtU4YPgRY";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:support@alexfood-demo.com";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

const SB_URL = Deno.env.get("SUPABASE_URL") || "https://fpbekhovhyivnwioximc.supabase.co";

function serviceKey(): string {
  const raw = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SB_SECRET_KEY") ||
    Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  const t = raw.trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t);
      return j.default || (Object.values(j)[0] as string) || "";
    } catch (_) { return ""; }
  }
  return t;
}

const KEY = serviceKey();

function json(o: unknown, status = 200) {
  return new Response(JSON.stringify(o), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

// PostgREST بياخد مفتاح الخدمة في الهيدر apikey. لو رفض، بنجرب Authorization كمان.
async function sb(path: string, init: RequestInit = {}): Promise<Response> {
  const base: Record<string, string> = { apikey: KEY, "Content-Type": "application/json" };
  const withAuth: Record<string, string> = { ...base, Authorization: `Bearer ${KEY}` };
  const merged = { ...(init.headers as Record<string, string> || {}) };
  let res = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...base, ...merged } });
  if (res.status === 401) {
    res = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...withAuth, ...merged } });
  }
  return res;
}

Deno.serve(async (req) => {
  let body: { order_id?: string } = {};
  try { body = await req.json(); } catch (_) { /* ignore */ }
  const orderId = body.order_id;
  if (!orderId) return json({ error: "order_id required" }, 400);
  if (!KEY) return json({ error: "service key missing" }, 500);

  const oRes = await sb(`orders?select=id,code,restaurant_id,total&id=eq.${encodeURIComponent(orderId)}`);
  if (!oRes.ok) return json({ error: "orders read failed", status: oRes.status, body: (await oRes.text()).slice(0, 200) }, 500);
  const orders = await oRes.json();
  const order = Array.isArray(orders) ? orders[0] : null;
  if (!order) return json({ error: "order not found" }, 404);

  const iRes = await sb(`order_items?select=id&order_id=eq.${encodeURIComponent(order.id)}`, {
    headers: { Prefer: "count=exact", Range: "0-0" }
  });
  const range = iRes.headers.get("content-range") || "*/0";
  const items = Number((range.split("/")[1] || "0")) || 0;

  const rRes = await sb(`restaurants?select=name&id=eq.${encodeURIComponent(order.restaurant_id)}`);
  const rests = rRes.ok ? await rRes.json() : [];
  const restName = (Array.isArray(rests) && rests[0] && rests[0].name) || "مطعمك";

  const sRes = await sb(`push_subscriptions?select=id,endpoint,p256dh,auth,fail_count&restaurant_id=eq.${encodeURIComponent(order.restaurant_id)}`);
  if (!sRes.ok) return json({ error: "subs read failed", status: sRes.status, body: (await sRes.text()).slice(0, 200) }, 500);
  const subs = await sRes.json();

  const payload = JSON.stringify({
    title: `طلب جديد #${order.code}`,
    body: `${restName} · ${items} صنف · الإجمالي ${order.total} ج.م`,
    url: "./?order=" + encodeURIComponent(String(order.code || "")),
    tag: "af-order-" + order.code
  });

  let sent = 0, gone = 0, failed = 0;
  for (const s of (Array.isArray(subs) ? subs : [])) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 900 }
      );
      sent++;
      await sb(`push_subscriptions?id=eq.${s.id}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ last_ok_at: new Date().toISOString(), fail_count: 0 })
      });
    } catch (e) {
      const status = (e as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        gone++;
        await sb(`push_subscriptions?id=eq.${s.id}`, { method: "DELETE" });
      } else {
        failed++;
        await sb(`push_subscriptions?id=eq.${s.id}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ fail_count: (s.fail_count || 0) + 1 })
        });
      }
    }
  }

  return json({ ok: true, v: 3, order: order.code, subs: (subs || []).length, sent, gone, failed });
});
