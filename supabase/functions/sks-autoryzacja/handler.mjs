import { invitationEmail } from './invitation.mjs';

const encoder = new TextEncoder();
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const stripeEvents = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
const examActions = new Set(['open', 'start', 'save', 'submit', 'status']);
const deliveryStates = new Map([
  ['email.sent', 'accepted'], ['email.delivered', 'delivered'], ['email.delivery_delayed', 'delayed'],
  ['email.bounced', 'bounced'], ['email.failed', 'failed'], ['email.suppressed', 'suppressed']
]);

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

function safeEqual(entered, expected) {
  if (entered.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= entered.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}

// pg_net queues request headers. Send a short-lived signature, never the Vault key.
async function workerAuthorized(headers, key, time) {
  const timestamp = headers.get('X-SKS-Worker-Time') || '';
  const signature = headers.get('X-SKS-Worker-Signature') || '';
  if (!/^\d{10}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature) ||
      Math.abs(time / 1000 - Number(timestamp)) > 60) return false;
  const mac = Uint8Array.from(signature.match(/../g), hex => parseInt(hex,16));
  return crypto.subtle.verify('HMAC', await importHmac(key, 'verify'), mac,
    encoder.encode('sks-exam-mail-v1:' + timestamp));
}

export async function verifyResendSignature(raw, headers, secret, now) {
  const id = headers.get('svix-id') ?? '';
  const timestamp = headers.get('svix-timestamp') ?? '';
  const signatures = (headers.get('svix-signature') ?? '').split(/\s+/);
  if (!/^[a-z0-9_-]+$/i.test(id) || !/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) {
    return false;
  }
  const secretBytes = Uint8Array.from(atob(secret.replace(/^whsec_/, '')), char => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const payload = encoder.encode(`${id}.${timestamp}.${raw}`);
  for (const candidate of signatures) {
    if (!/^v1,[a-z0-9+/]{43}=?$/i.test(candidate)) continue;
    const signature = Uint8Array.from(atob(candidate.slice(3)), char => char.charCodeAt(0));
    if (await crypto.subtle.verify('HMAC', key, signature, payload)) return true;
  }
  return false;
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
  if (session.amount_total !== (years === 1 ? 25000 : 50000)) return { invalid: true };
  const livemode = env('SKS_STRIPE_LIVEMODE') === 'true';
  if (event.livemode !== livemode || session.livemode !== livemode) throw new Error('Unexpected Stripe mode');
  const email = String(session.customer_details?.email ?? session.customer_email ?? '').trim();
  const sessionPrefix = livemode ? 'cs_live_' : 'cs_test_';
  if (!/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(session.id ?? '') || !session.id.startsWith(sessionPrefix) ||
    email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { invalid: true };
  }
  // The individual field is separate from billing/cardholder and company names.
  // Keep the full string intact. The candidate confirms their own names at exam start.
  const input = session.collected_information?.individual_name ?? session.customer_details?.individual_name;
  const full = typeof input === 'string' ? input.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
  const individual = full && [...full].length <= 180 && /\p{L}/u.test(full)
    && !/[\p{Cc}<>@\u202A-\u202E\u2066-\u2069]/u.test(full) ? full : null;
  return { id: session.id, email, years, individual };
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

  async function sendInvitation(job, sender) {
    const url = new URL(sender.url);
    url.hash = job.invitation_id;
    const code = await deriveExamCode(job.invitation_id, sender.codeSecret);
    const period = job.years === 1 ? 'rok' : '3 lata';
    const paidInvitation = job.source === 'stripe' && !job.pilot;
    const instructions = paidInvitation
      ? [
          'Po otwarciu linku wpisz 8-cyfrowy kod i kliknij „Otwórz zaproszenie”. Zobaczysz sekcję „Materiały do nauki”. Możesz zapoznać się z materiałami we własnym tempie, zapisać je w formacie PDF lub wydrukować.',
          'Otwarcie zaproszenia nie rozpoczyna egzaminu. Odliczanie 45 minut zacznie się dopiero po kliknięciu przycisku „Rozpocznij test”.',
          'Test składa się z 30 pytań. Do zaliczenia potrzeba co najmniej 21 poprawnych odpowiedzi (70%).'
        ].join('\n\n')
      : 'Test ma 30 pytań. Na rozwiązanie masz 45 minut od kliknięcia „Rozpocznij test”. Do zaliczenia potrzeba 21 poprawnych odpowiedzi.';
    let response;
    let data;
    try {
      response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sender.key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `sks-exam-invitation/${job.id}`
        },
        body: JSON.stringify({
          from: sender.from, to: [job.email], tags: [{ name: 'sks_mail_job', value: job.id }],
          subject: (job.pilot ? '[Pilotaż] ' : '') + 'Zaproszenie do testu autoryzacyjnego Stop Krwotokom System',
          ...(paidInvitation ? invitationEmail({ href: url.href, code, period }) : {}),
          text: `Zapraszamy na test autoryzacyjny SKS (wariant na ${period}).\n\nTwój link do testu\n${url.href}\n\nKod dostępu\n${code}\n\n${instructions} Wynik zapiszemy przy Twoim zgłoszeniu.\n\nStop Krwotokom System`
        }),
        signal: AbortSignal.timeout(6000)
      });
      data = await response.json();
    } catch {
      if (!response || response.ok) return { outcome: 'retry', error: 'resend_response_unknown' };
    }
    if (response.ok) {
      if (typeof data?.id !== 'string' || !uuidPattern.test(data.id)) return { outcome: 'retry', error: 'resend_response_unknown' };
      return { outcome: 'accepted', providerId: data.id };
    }
    const error = typeof data?.name === 'string' && /^[a-z_]{1,60}$/.test(data.name) ? data.name : `resend_http_${response.status}`;
    // Resend uses validation_error for several failures. Never persist its message (it can include addresses).
    if (error === 'validation_error' && typeof data.message === 'string') {
      if (response.status === 403 && /only send testing emails to your own email address/i.test(data.message)) {
        return { outcome: 'failed', error: 'validation_error_test_domain' };
      }
      if (response.status === 403 && /domain is not verified/i.test(data.message)) {
        return { outcome: 'failed', error: 'validation_error_unverified_domain' };
      }
      if ((response.status === 400 || response.status === 401) && /api key is invalid/i.test(data.message)) {
        return { outcome: 'failed', error: 'invalid_api_key' };
      }
    }
    if (response.status === 429 || response.status >= 500 || error === 'concurrent_idempotent_requests') {
      const retryAfter = response.headers.get('Retry-After');
      return { outcome: 'retry', error, retryAfter: /^\d+$/.test(retryAfter ?? '') ? Math.min(Number(retryAfter), 86400) : 0 };
    }
    return { outcome: response.status === 409 ? 'review' : 'failed', error };
  }

  async function drainMail(request) {
    const workerSecret = required(env, 'SKS_EXAM_WORKER_SECRET');
    if (workerSecret.length < 32) throw new Error('SKS_EXAM_WORKER_SECRET is too short');
    if (!await workerAuthorized(request.headers, workerSecret, now())) return json({ error: 'unauthorized' }, 401);
    const sender = { url: examUrl(env), codeSecret: required(env, 'SKS_EXAM_CODE_SECRET'),
      from: required(env, 'SKS_EXAM_FROM'), key: required(env, 'RESEND_API_KEY') };
    if (sender.codeSecret.length < 32) throw new Error('SKS_EXAM_CODE_SECRET is too short');
    let processed = 0;
    for (let i = 0; i < 4; i++) {
      const job = await rpc('sks_claim_exam_email', {});
      if (!job) break;
      const result = await sendInvitation(job, sender);
      await rpc('sks_finish_exam_email', {
        p_job_id: job.id, p_claim_id: job.claim_id, p_outcome: result.outcome,
        p_provider_id: result.providerId ?? null, p_error: result.error ?? null, p_retry_after: result.retryAfter ?? 0
      });
      processed += 1;
    }
    return json({ processed });
  }

  async function receiveResend(request) {
    const raw = await request.text();
    if (raw.length > 1024 * 1024) return json({ error: 'payload_too_large' }, 413);
    if (!await verifyResendSignature(raw, request.headers, required(env, 'RESEND_WEBHOOK_SECRET'), now())) {
      return json({ error: 'invalid_signature' }, 400);
    }
    let event;
    try { event = JSON.parse(raw); }
    catch { return json({ error: 'invalid_payload' }, 400); }
    const status = deliveryStates.get(event?.type);
    const providerId = event?.data?.email_id;
    const jobId = event?.data?.tags?.sks_mail_job;
    const eventTime = Date.parse(event?.created_at);
    if (!status || typeof providerId !== 'string' || !uuidPattern.test(providerId) || !Number.isFinite(eventTime)) {
      return json({ received: true });
    }
    await rpc('sks_exam_email_event', {
      p_job_id: typeof jobId === 'string' && uuidPattern.test(jobId) ? jobId : null,
      p_provider_id: providerId, p_status: status, p_event_at: new Date(eventTime).toISOString()
    });
    return json({ received: true });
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

    const registration = { p_session: payment.id, p_email: payment.email, p_years: payment.years };
    if (payment.individual) {
      await rpc('sks_register_exam_checkout', { ...registration, p_individual_name: payment.individual });
    } else {
      // Sessions already open before name collection was enabled still receive mail.
      await rpc('sks_register_exam_invitation', registration);
    }
    return json({ received: true });
  }

  function cleanCandidateName(value) {
    if (typeof value !== 'string') return '';
    const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
    return name.length <= 80 && /^\p{L}[\p{L}\p{M} .'\u2019\u02bc\u2010\u2011-]*$/u.test(name)
      && !/[.'\u2019\u2010\u2011-]{2,}/u.test(name) && !/['\u2019\u2010\u2011-]$/u.test(name) ? name : '';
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
    const revision = input.revision ?? 0;
    const editorId = input.editorId ?? null;
    const selections = Object.entries(answers);
    if (typeof answers !== 'object' || Array.isArray(answers) || selections.length > 30 ||
      selections.some(([question, choice]) => !/^\d{1,19}$/.test(question) || !Number.isInteger(choice) || choice < 1 || choice > 8)) {
      return json({ status: 'invalid' }, 400, headers);
    }
    if ((editorId !== null && (typeof editorId !== 'string' || !uuidPattern.test(editorId))) ||
      !Number.isInteger(revision) || revision < 0 || revision > 2147483647 ||
      (['save', 'submit', 'status'].includes(input.action) && !editorId) ||
      (['save', 'submit'].includes(input.action) && revision === 0)) {
      return json({ status: 'invalid' }, 400, headers);
    }
    const verified = safeEqual(input.code, code);
    const firstStart = input.action === 'start' && revision === 0;
    let payload = answers;
    if (verified && firstStart && input.candidate !== undefined) {
      const first = cleanCandidateName(input.candidate?.first);
      const last = cleanCandidateName(input.candidate?.last);
      if (!first || !last || first.length + last.length > 159) {
        return json({ status: 'name_required' }, 200, headers);
      }
      // Only a first start carries identity. No names in question answers or later saves.
      payload = { candidate: { first, last } };
    }
    const state = await rpc('sks_exam_operation', {
      p_id: id, p_code_verified: verified, p_action: input.action, p_answers: payload,
      p_revision: revision, p_editor_id: editorId
    });
    if (state?.status === 'name_required' && input.candidate === undefined) {
      return json({ status: 'unavailable' }, 200, headers);
    }
    return json(state, 200, headers);
  }

  return async request => {
    let headers = {};
    try {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/stripe') && request.method === 'POST') return await receiveStripe(request);
      if (path.endsWith('/resend') && request.method === 'POST') return await receiveResend(request);
      if (path.endsWith('/mail-worker') && request.method === 'POST') return await drainMail(request);
      if (path.endsWith('/test')) {
        const origin = examUrl(env).origin;
        if (request.headers.get('Origin') !== origin) return json({ error: 'origin_not_allowed' }, 403);
        headers = {
          'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin'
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
