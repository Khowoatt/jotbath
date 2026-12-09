/* จดบาท push worker (Cloudflare Workers, ฟรี)
   เก็บเฉพาะ: push subscription, วันที่ของเดือนที่ต้องเตือน, ล่วงหน้ากี่วัน, ชั่วโมงที่เตือน
   ไม่มีชื่อรายการ ยอดเงิน หรืออีเมลผู้ใช้
   Bindings: KV namespace "SUBS"
   Variables/Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@gmail.com), ALLOWED_ORIGIN (https://you.github.io)
   Cron trigger: "0 * * * *" (ทุกชั่วโมง) */
const enc = new TextEncoder();
const b64u = {
  enc(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec(str) { const p = '='.repeat((4 - (str.length % 4)) % 4); const b = atob((str + p).replace(/-/g, '+').replace(/_/g, '/')); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
};
const cat = (...arr) => { const n = arr.reduce((s, a) => s + a.length, 0), o = new Uint8Array(n); let k = 0; for (const a of arr) { o.set(a, k); k += a.length; } return o; };

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

/* RFC 8291 (aes128gcm) */
export async function encryptPayload(sub, payload) {
  const uaPub = b64u.dec(sub.keys.p256dh), auth = b64u.dec(sub.keys.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

export async function vapidAuth(endpoint, env) {
  const pub = b64u.dec(env.VAPID_PUBLIC_KEY);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), d: env.VAPID_PRIVATE_KEY, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const u = new URL(endpoint);
  const h = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const c = b64u.enc(enc.encode(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:admin@example.com' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(h + '.' + c));
  return 'vapid t=' + h + '.' + c + '.' + b64u.enc(sig) + ', k=' + env.VAPID_PUBLIC_KEY;
}

async function sendPush(sub, data, env) {
  const body = await encryptPayload(sub, JSON.stringify(data));
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'normal', Authorization: await vapidAuth(sub.endpoint, env) },
    body
  });
}

async function keyOf(endpoint) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(endpoint));
  return 's:' + b64u.enc(h).slice(0, 32);
}

function cors(env, req) {
  const o = req.headers.get('Origin') || '';
  const allow = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = !allow.length || allow.includes(o);
  return { ok, h: { 'Access-Control-Allow-Origin': ok ? o || '*' : 'null', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } };
}
const json = (o, s, h) => new Response(JSON.stringify(o), { status: s || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, h) });

/* วันที่ตามเวลาไทย */
function bkkNow(ms) { const d = new Date((ms || Date.now()) + 7 * 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours() }; }
export function dueToday(rec, now) {
  const t = new Date(Date.UTC(now.y, now.m, now.d + (rec.lead || 0)));
  const dim = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  const day = t.getUTCDate();
  /* วันที่ 29-31 ในเดือนที่ไม่มีวันนั้น ให้เตือนวันสุดท้ายของเดือน */
  return (rec.days || []).some(x => Math.min(x, dim) === day);
}

export default {
  async fetch(req, env) {
    const { ok, h } = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    if (req.method === 'GET' && (path === '' || path === '/')) return json({ ok: true, app: 'jotbath-push' }, 200, h);
    if (!ok) return json({ error: 'origin' }, 403, h);
    if (req.method !== 'POST') return json({ error: 'method' }, 405, h);
    let b; try { b = await req.json(); } catch (e) { return json({ error: 'json' }, 400, h); }

    if (path === '/subscribe') {
      const s = b.sub;
      if (!s || typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || !s.keys || !s.keys.p256dh || !s.keys.auth) return json({ error: 'sub' }, 400, h);
      const days = (Array.isArray(b.days) ? b.days : []).map(Number).filter(x => x >= 1 && x <= 31).slice(0, 31);
      const rec = { sub: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }, days, lead: [0, 1, 3].includes(+b.lead) ? +b.lead : 1, hour: Math.max(0, Math.min(23, +b.hour || 8)), at: Date.now() };
      await env.SUBS.put(await keyOf(s.endpoint), JSON.stringify(rec));
      return json({ ok: true }, 200, h);
    }
    if (path === '/unsubscribe') {
      if (typeof b.endpoint === 'string') await env.SUBS.delete(await keyOf(b.endpoint));
      return json({ ok: true }, 200, h);
    }
    if (path === '/test') {
      if (typeof b.endpoint !== 'string') return json({ error: 'endpoint' }, 400, h);
      const raw = await env.SUBS.get(await keyOf(b.endpoint));
      if (!raw) return json({ error: 'notfound' }, 404, h);
      const r = await sendPush(JSON.parse(raw).sub, { t: 'test' }, env);
      return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502, h);
    }
    return json({ error: 'notfound' }, 404, h);
  },

  async scheduled(ev, env, ctx) {
    const now = bkkNow(ev.scheduledTime);
    let cursor;
    do {
      const page = await env.SUBS.list({ prefix: 's:', cursor });
      for (const k of page.keys) {
        const raw = await env.SUBS.get(k.name);
        if (!raw) continue;
        const rec = JSON.parse(raw);
        if ((rec.hour ?? 8) !== now.h || !dueToday(rec, now)) continue;
        try {
          const r = await sendPush(rec.sub, { t: 'due', lead: rec.lead || 0 }, env);
          if (r.status === 404 || r.status === 410) await env.SUBS.delete(k.name);
        } catch (e) { /* ข้ามรายนี้ไป */ }
      }
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
  }
};
