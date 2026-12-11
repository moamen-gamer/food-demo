// حساب صاحب المنصة: تغيير الإيميل أو الباسورد من لوحة الإدارة.
// الباسورد الحالي بيتأكد الأول (تسجيل دخول حقيقي)، وبعدها التغيير بيتم عن طريق
// Admin API بمفتاح الخدمة — مش كتابة مباشرة في الجداول.
// مفيش أي باسورد بيتخزن أو بيرجع في الرد.

const SB_URL = Deno.env.get("SUPABASE_URL") || "https://fpbekhovhyivnwioximc.supabase.co";
const ADMIN_ID = "10a0af9b-6fe5-4446-93ce-16f2322533ff";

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

function anonKey(): string {
  const raw = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SB_PUBLISHABLE_KEY") || "";
  const t = raw.trim();
  if (t.startsWith("{")) {
    try {
      const j = JSON.parse(t);
      return j.default || (Object.values(j)[0] as string) || "";
    } catch (_) { return ""; }
  }
  return t;
}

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return json({ error: "AUTH_REQUIRED" }, 401);

  const KEY = serviceKey();
  if (!KEY) return json({ error: "SERVER_NOT_CONFIGURED" }, 500);

  // مين اللي بينده؟
  const meRes = await fetch(SB_URL + "/auth/v1/user", {
    headers: { apikey: anonKey(), Authorization: "Bearer " + jwt }
  });
  if (!meRes.ok) return json({ error: "AUTH_REQUIRED" }, 401);
  const me = await meRes.json();
  if (!me || me.id !== ADMIN_ID) return json({ error: "FORBIDDEN" }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { return json({ error: "BAD_BODY" }, 400); }

  const action = String(body.action || "");
  const current = String(body.currentPassword || "");
  if (!current) return json({ error: "CURRENT_PASSWORD_REQUIRED" }, 400);

  // تأكيد الباسورد الحالي: تسجيل دخول حقيقي على نفس الحساب
  const check = await fetch(SB_URL + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: anonKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ email: me.email, password: current })
  });
  if (!check.ok) return json({ error: "CURRENT_PASSWORD_WRONG" }, 400);

  if (action === "password") {
    const pw = String(body.newPassword || "");
    if (pw.length < 10) return json({ error: "PASSWORD_TOO_SHORT" }, 400);
    // تغيير الباسورد بحساب المستخدم نفسه (نفس الـAPI بتاع Supabase، مش كتابة في الجداول)
    const r = await fetch(SB_URL + "/auth/v1/user", {
      method: "PUT",
      headers: { apikey: anonKey(), Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw })
    });
    const txt = await r.text();
    console.log("user-update", r.status, txt.slice(0, 200));
    if (!r.ok) return json({ error: "UPDATE_FAILED", detail: txt.slice(0, 200) }, 400);
    return json({ ok: true, email: me.email });
  }

  if (action === "email") {
    const email = String(body.newEmail || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return json({ error: "EMAIL_INVALID" }, 400);
    // email_confirm: true → التغيير بيتم على طول من غير لينك تأكيد يعلّقه برّه
    const r = await fetch(SB_URL + "/auth/v1/admin/users/" + me.id, {
      method: "PUT",
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email, email_confirm: true })
    });
    const atxt = await r.text();
    console.log("admin-email-update", r.status, atxt.slice(0, 200));
    if (!r.ok) return json({ error: "UPDATE_FAILED", detail: atxt.slice(0, 200) }, 400);
    const d = JSON.parse(atxt);
    return json({ ok: true, email: d.email || email, confirmed: !!d.email_confirmed_at });
  }

  return json({ error: "BAD_ACTION" }, 400);
});
