// إشعار ويب لصاحب المطعم لما طلب جديد ينزل.
// بينده من تريجر على orders (شوف admin/push-subscriptions.sql)،
// وفيه وضع تجربة (test) بيتبعت من زر «جرّب الإشعار» في الإعدادات.
import webpush from "npm:web-push@3.6.7";

// المفاتيح كلها من أسرار المشروع. مفيش أي مفتاح مكتوب في الكود.
const VAPID_PUBLIC = (Deno.env.get("VAPID_PUBLIC") || "").trim();
const VAPID_PRIVATE = (Deno.env.get("VAPID_PRIVATE") || "").trim();
const VAPID_SUBJECT = (Deno.env.get("VAPID_SUBJECT") || "mailto:support@alexfood-demo.com").trim();

const SB_URL = Deno.env.get("SUPABASE_URL") || "https://fpbekhovhyivnwioximc.supabase.co";

/* بصمة قصيرة للمفتاح العام (١٢ حرف من SHA-256). المفتاح العام مش سر، بس
   بنرجّع البصمة عشان نقدر نقارن مفتاح الصفحة بمفتاح السيرفر من غير ما
   نطبع المفتاح في كل رد. */
let VAPID_FP = "";
try {
  const dg = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VAPID_PUBLIC));
  VAPID_FP = Array.from(new Uint8Array(dg)).slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");
} catch (_) { VAPID_FP = "err"; }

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

// اللوحة بتنده الدالة من المتصفح، فلازم CORS وإلا النداء يفشل قبل ما يوصل.
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400"
};

function json(o: unknown, status = 200) {
  return new Response(JSON.stringify(o), {
    status,
    headers: { "Content-Type": "application/json", ...CORS }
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

// صاحب المطعم بس اللي يقدر يطلب إشعار تجربة لمطعمه.
async function callerId(req: Request): Promise<string> {
  const h = req.headers.get("Authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  if (!m) return "";
  const token = m[1].trim();
  if (!token || token === KEY) return "";
  const res = await fetch(`${SB_URL}/auth/v1/user`, {
    headers: { apikey: KEY, Authorization: `Bearer ${token}` }
  });
  if (!res.ok) return "";
  try {
    const u = await res.json();
    return String((u && u.id) || "");
  } catch (_) { return ""; }
}

async function subsFor(restaurantId: string) {
  const res = await sb(
    `push_subscriptions?select=id,endpoint,p256dh,auth,fail_count,created_at&restaurant_id=eq.${encodeURIComponent(restaurantId)}`
  );
  if (!res.ok) throw new Error("subs read failed: " + res.status);
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

async function sendAll(restaurantId: string, payload: string) {
  const subs = await subsFor(restaurantId);
  let sent = 0, gone = 0, failed = 0, retried = 0;
  for (const s of subs) {
    let ok = false;
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 900 }
        );
        ok = true;
        sent++;
        await sb(`push_subscriptions?id=eq.${s.id}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ last_ok_at: new Date().toISOString(), fail_count: 0 })
        });
      } catch (e) {
        const status = (e as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          /* محاولة تانية قبل ما نعتبره ميت: الرفض ساعات بيكون لحظي */
          if (attempt === 0) { retried++; continue; }
          gone++;
          /* مش بنحذف الصف على طول. بنحذفه بس لو فيه اشتراك تاني للمطعم
             (يعني الجهاز سجّل واحد جديد)، عشان ما نسيبهوش بصفر اشتراكات. */
          if (subs.filter((x) => x.id !== s.id).length > 0) {
            await sb(`push_subscriptions?id=eq.${s.id}`, { method: "DELETE" });
          } else {
            await sb(`push_subscriptions?id=eq.${s.id}`, {
              method: "PATCH",
              headers: { Prefer: "return=minimal" },
              body: JSON.stringify({ fail_count: (s.fail_count || 0) + 1 })
            });
          }
        } else {
          failed++;
          await sb(`push_subscriptions?id=eq.${s.id}`, {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ fail_count: (s.fail_count || 0) + 1 })
          });
          break;
        }
      }
    }
  }
  return { subs: subs.length, sent, gone, failed, retried, vapid_fp: VAPID_FP };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return json({ error: "vapid secrets missing", vapid: "missing" }, 500);
  }
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

  let body: { order_id?: string; restaurant_id?: string; test?: boolean } = {};
  try { body = await req.json(); } catch (_) { /* ignore */ }
  if (!KEY) return json({ error: "service key missing" }, 500);

  /* ---- وضع التجربة: صاحب المطعم بيبعت إشعار لنفسه ---- */
  if (body.test) {
    const rid = String(body.restaurant_id || "").trim();
    if (!rid) return json({ error: "restaurant_id required" }, 400);
    const uid = await callerId(req);
    if (!uid) return json({ error: "sign in required" }, 401);
    const own = await sb(
      `restaurants?select=id,name&id=eq.${encodeURIComponent(rid)}&owner_id=eq.${encodeURIComponent(uid)}`
    );
    if (!own.ok) return json({ error: "restaurant read failed", status: own.status }, 500);
    const rows = await own.json();
    const resto = Array.isArray(rows) ? rows[0] : null;
    if (!resto) return json({ error: "not your restaurant" }, 403);
    const payload = JSON.stringify({
      title: "إشعار تجربة",
      body: `${resto.name} · لو الإشعار ده وصل، يبقى كل طلب جديد هيوصلك كده`,
      url: "./",
      tag: "af-test"
    });
    const r = await sendAll(rid, payload);
    return json({ ok: true, v: 4, test: true, vapid: "env", ...r });
  }

  const orderId = body.order_id;
  if (!orderId) return json({ error: "order_id required" }, 400);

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

  const payload = JSON.stringify({
    title: `طلب جديد #${order.code}`,
    body: `${restName} · ${items} صنف · الإجمالي ${order.total} ج.م`,
    url: "./?order=" + encodeURIComponent(String(order.code || "")),
    tag: "af-order-" + order.code
  });

  const r = await sendAll(order.restaurant_id, payload);
  return json({ ok: true, v: 4, order: order.code, vapid: "env", ...r });
});
