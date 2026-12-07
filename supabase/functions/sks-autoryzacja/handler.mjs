const encoder = new TextEncoder();
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const stripeEvents = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
const examActions = new Set(['open', 'start', 'save', 'submit']);

const json = (body, status = 200, headers = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

function required(env, name) {
  const value = env(name)?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function importHmac(secret, usage) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function verifyStripeSignature(body, header, secret, now) {
  const fields = (header ?? '').split(',').map(part => part.trim());
  const timestamp = fields.find(part => /^t=\d+$/.test(part))?.slice(2);
  if (!timestamp || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const signatures = fields.filter(part => /^v1=[0-9a-f]{64}$/i.test(part));
  if (!signatures.length) return false;

  const prefix = encoder.encode(`${timestamp}.`);
  const payload = new Uint8Array(prefix.length + body.length);
  payload.set(prefix);
  payload.set(body, prefix.length);
  const key = await importHmac(secret, 'verify');
  for (const signature of signatures) {
    const bytes = Uint8Array.from(signature.slice(3).match(/../g), hex => parseInt(hex, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, payload)) return true;
  }
  return false;
}

export async function deriveExamCode(id, secret) {
  if (secret.length < 32) throw new Error('SKS_EXAM_CODE_SECRET is too short');
  const mac = await crypto.subtle.sign('HMAC', await importHmac(secret, 'sign'), encoder.encode(`sks-exam:${id}`));
  return String(new DataView(mac).getBigUint64(0) % 100000000n).padStart(8, '0');
}

function matchingCodes(entered, expected) {
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= entered.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}

function examUrl(env) {
  const url = new URL(required(env, 'SKS_EXAM_URL'));
  const localhost = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localhost) || url.username || url.password) throw new Error('Invalid SKS_EXAM_URL');
  return url;
}

function readPayment(event, env) {
  if (!stripeEvents.has(event?.type)) return null;
  const session = event.data?.object;
  if (session?.mode !== 'payment' || session.payment_status !== 'paid' || session.currency !== 'pln') return null;
  const oneYear = required(env, 'SKS_STRIPE_LINK_1_YEAR');
  const threeYears = required(env, 'SKS_STRIPE_LINK_3_YEARS');
  if (oneYear === threeYears || ![oneYear, threeYears].every(id => /^plink_[A-Za-z0-9]+$/.test(id))) {
    throw new Error('Invalid SKS payment link configuration');
  }
  const years = new Map([[oneYear, 1], [threeYears, 3]]).get(session.payment_link);
  if (!years) return null;
  const livemode = env('SKS_STRIPE_LIVEMODE') === 'true';
  if (event.livemode !== livemode || session.livemode !== livemode) throw new Error('Unexpected Stripe mode');
  const email = String(session.customer_details?.email ?? session.customer_email ?? '').trim();
  const sessionPrefix = livemode ? 'cs_live_' : 'cs_test_';
  if (!/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(session.id ?? '') || !session.id.startsWith(sessionPrefix) ||
    email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { invalid: true };
  }
  return { id: session.id, email, years };
}

export function createHandler({ env, fetch: fetcher = globalThis.fetch, now = Date.now, log = console.error }) {
  async function rpc(name, data) {
    let keys;
    try { keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); }
    catch { throw new Error('Invalid SUPABASE_SECRET_KEYS'); }
    const key = keys?.default ?? required(env, 'SUPABASE_SERVICE_ROLE_KEY');
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;
    const result = await fetcher(new URL(`/rest/v1/rpc/${name}`, required(env, 'SUPABASE_URL')), {
      method: 'POST', headers, body: JSON.stringify(data), signal: AbortSignal.timeout(6000)
    });
    if (!result.ok) throw new Error(`Supabase RPC ${name}: ${result.status}`);
    if (result.status === 204) return null;
    try { return await result.json(); }
    catch { throw new Error(`Invalid Supabase RPC response for ${name}`); }
  }

  async function sendInvitation(invitation) {
    const url = examUrl(env);
    url.hash = invitation.id;
    const code = await deriveExamCode(invitation.id, required(env, 'SKS_EXAM_CODE_SECRET'));
    const period = invitation.years === 1 ? 'rok' : '3 lata';
    const result = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${required(env, 'RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `sks-exam-invitation/${invitation.id}`
      },
      body: JSON.stringify({
        from: required(env, 'SKS_EXAM_FROM'), to: [invitation.email],
        subject: 'Zaproszenie do testu autoryzacyjnego Stop Krwotokom System',
        text: `Dziękujemy za wpłatę za wariant na ${period}.\n\nTwój link do testu\n${url.href}\n\nKod dostępu\n${code}\n\nTest ma 30 pytań. Na rozwiązanie masz 45 minut od kliknięcia „Rozpocznij test”. Do zaliczenia potrzeba 21 poprawnych odpowiedzi. Wynik zapiszemy przy Twoim zgłoszeniu.\n\nStop Krwotokom System`
      }),
      signal: AbortSignal.timeout(6000)
    });
    if (!result.ok) throw new Error(`Invitation sender returned ${result.status}`);
  }

  async function receiveStripe(request) {
    const raw = new Uint8Array(await request.arrayBuffer());
    if (raw.length > 1024 * 1024) return json({ error: 'payload_too_large' }, 413);
    if (!await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), required(env, 'STRIPE_WEBHOOK_SECRET'), now())) {
      return json({ error: 'invalid_signature' }, 400);
    }
    let event;
    try { event = JSON.parse(new TextDecoder().decode(raw)); }
    catch { return json({ error: 'invalid_payload' }, 400); }
    const payment = readPayment(event, env);
    if (!payment) return json({ received: true });
    if (payment.invalid) return json({ error: 'missing_payment_details' }, 422);

    const invitation = await rpc('sks_register_exam_invitation', {
      p_session: payment.id, p_email: payment.email, p_years: payment.years
    });
    if (!invitation.sent) {
      await sendInvitation(invitation);
      await rpc('sks_mark_exam_invitation_sent', { p_id: invitation.id });
    }
    return json({ received: true });
  }

  async function candidateExam(request, headers) {
    let input;
    try {
      const content = await request.text();
      if (content.length > 4096) return json({ status: 'invalid' }, 413, headers);
      input = JSON.parse(content);
    }
    catch { return json({ status: 'invalid' }, 400, headers); }
    if (!input || typeof input.id !== 'string' || !uuidPattern.test(input.id) ||
      typeof input.code !== 'string' || !/^\d{8}$/.test(input.code) || !examActions.has(input.action)) {
      return json({ status: 'invalid' }, 400, headers);
    }
    const id = input.id.toLowerCase();
    const code = await deriveExamCode(id, required(env, 'SKS_EXAM_CODE_SECRET'));
    const answers = input.answers ?? {};
    const selections = Object.entries(answers);
    if (typeof answers !== 'object' || Array.isArray(answers) || selections.length > 30 ||
      selections.some(([question, choice]) => !/^\d{1,19}$/.test(question) || !Number.isInteger(choice) || choice < 1 || choice > 8)) {
      return json({ status: 'invalid' }, 400, headers);
    }
    return json(await rpc('sks_exam_operation', {
      p_id: id, p_code_verified: matchingCodes(input.code, code), p_action: input.action, p_answers: answers
    }), 200, headers);
  }

  return async request => {
    let headers = {};
    try {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/stripe') && request.method === 'POST') return await receiveStripe(request);
      if (path.endsWith('/test')) {
        const origin = examUrl(env).origin;
        if (request.headers.get('Origin') !== origin) return json({ error: 'origin_not_allowed' }, 403);
        headers = {
          'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin'
        };
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
        if (request.method === 'POST') return await candidateExam(request, headers);
      }
      return json({ error: 'not_found' }, 404, headers);
    } catch (error) {
      log(error instanceof Error ? error.message : 'SKS authorization request failed');
      return json({ status: 'service_unavailable' }, 503, headers);
    }
  };
}
