const assert = require('node:assert/strict');
const { createHmac, webcrypto } = require('node:crypto');
const { test } = require('node:test');

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const implementation = import('../supabase/functions/sks-autoryzacja/handler.mjs');
const now = Date.parse('2026-12-08T12:00:00Z');
const stripeSecret = 'fake_test_signing_secret';
const origin = 'https://test.example.test';
const examUrl = `${origin}/test-autoryzacyjny.html`;
const ids = ['77095af8-ba67-46ef-a652-67d54dcfb43e', '012dbafa-df67-499c-ab30-8f787f59658f'];

function stripeEvent(session = {}, type = 'checkout.session.completed') {
  return {
    type, livemode: false,
    data: { object: {
      id: 'cs_test_candidate1', mode: 'payment', payment_status: 'paid', currency: 'pln',
      livemode: false, payment_link: 'plink_One', customer_details: { email: 'Kandydat@example.test' }, ...session
    } }
  };
}

function stripeRequest(event, { secret = stripeSecret, time = now, signature = true } = {}) {
  const body = JSON.stringify(event);
  const timestamp = Math.floor(time / 1000);
  const hash = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return new Request('https://db.example.test/functions/v1/sks-autoryzacja/stripe', {
    method: 'POST', body,
    headers: signature ? { 'Stripe-Signature': `t=${timestamp},v0=ignored,v1=${'0'.repeat(64)},v1=${hash}` } : {}
  });
}

function examRequest(input, requestOrigin = origin, method = 'POST') {
  return new Request('https://db.example.test/functions/v1/sks-autoryzacja/test', {
    method, headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(input) : undefined
  });
}

async function setup({ failFirstMark = false, modernKey = false } = {}) {
  const { createHandler } = await implementation;
  const env = {
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    SKS_STRIPE_LINK_1_YEAR: 'plink_One',
    SKS_STRIPE_LINK_3_YEARS: 'plink_Three',
    SKS_EXAM_URL: examUrl,
    SKS_EXAM_CODE_SECRET: 'fake_exam_code_for_automated_testing_only',
    SKS_EXAM_FROM: 'Stop Krwotokom System <stop@example.test>',
    RESEND_API_KEY: 'test_mail_provider',
    SUPABASE_URL: 'https://db.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test_legacy_service_role',
    SUPABASE_SECRET_KEYS: modernKey ? '{"default":"sb_secret_test"}' : undefined
  };
  const invitations = new Map();
  const mailRequests = [];
  const delivered = new Map();
  const examOperations = [];
  const errors = [];
  let markPending = failFirstMark;
  const handler = createHandler({ env: key => env[key], now: () => now, log: error => errors.push(error),
    fetch: async (target, options) => {
      const { hostname, pathname } = new URL(target);
      const data = JSON.parse(options.body);
      if (hostname === 'api.resend.com') {
        const key = options.headers['Idempotency-Key'];
        assert.ok(key);
        mailRequests.push(data);
        if (delivered.has(key)) assert.deepEqual(delivered.get(key), data);
        else delivered.set(key, data);
        return Response.json({ id: 'test_mail_id' });
      }
      assert.equal(hostname, 'db.example.test');
      if (modernKey) {
        assert.equal(options.headers.apikey, 'sb_secret_test');
        assert.equal(options.headers.Authorization, undefined);
      } else {
        assert.equal(options.headers.apikey, env.SUPABASE_SERVICE_ROLE_KEY);
        assert.equal(options.headers.Authorization, `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
      }
      if (pathname.endsWith('/sks_register_exam_invitation')) {
        if (!invitations.has(data.p_session)) invitations.set(data.p_session, {
          id: ids[invitations.size], email: data.p_email, years: data.p_years, sent: false
        });
        return Response.json(invitations.get(data.p_session));
      }
      if (pathname.endsWith('/sks_mark_exam_invitation_sent')) {
        if (markPending) {
          markPending = false;
          return new Response(null, { status: 500 });
        }
        const invitation = Array.from(invitations.values()).find(item => item.id === data.p_id);
        invitation.sent = true;
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith('/sks_exam_operation')) {
        examOperations.push(data);
        return Response.json({ status: data.p_code_verified ? 'ready' : 'invalid' });
      }
      throw new Error('Unexpected mocked RPC');
    }
  });
  return { handler, invitations, delivered, mailRequests, examOperations, errors };
}

test('a paid annual or three-year Checkout creates the correct personal invitation once', async () => {
  const { handler, invitations, delivered, mailRequests } = await setup({ modernKey: true });
  assert.equal((await handler(stripeRequest(stripeEvent()))).status, 200);
  assert.equal((await handler(stripeRequest(stripeEvent({}, 'checkout.session.async_payment_succeeded')))).status, 200);

  const second = stripeEvent({ id: 'cs_test_candidate2', payment_link: 'plink_Three', customer_details: {},
    customer_email: 'Drugi@example.test' });
  assert.equal((await handler(stripeRequest(second))).status, 200);
  assert.equal(invitations.size, 2);
  assert.equal(delivered.size, 2);
  assert.equal(mailRequests.length, 2);
  const [annual, threeYear] = [...delivered.values()];
  assert.deepEqual(annual.to, ['Kandydat@example.test']);
  assert.deepEqual(threeYear.to, ['Drugi@example.test']);
  assert.ok(annual.text.includes(`${examUrl}#${ids[0]}\n`));
  assert.ok(threeYear.text.includes(`${examUrl}#${ids[1]}\n`));
  assert.match(annual.text, /wariant na rok/);
  assert.match(threeYear.text, /wariant na 3 lata/);
  assert.match(annual.text, /Kod dostępu\n\d{8}\n/);
});

test('payment pending, other products, currencies and event types create no invitation', async () => {
  const { handler, invitations, delivered } = await setup();
  for (const event of [stripeEvent({ payment_status: 'unpaid' }), stripeEvent({ payment_link: 'plink_Other' }),
    stripeEvent({ currency: 'usd' }), stripeEvent({}, 'payment_intent.succeeded'), stripeEvent({ mode: 'subscription' })]) {
    assert.equal((await handler(stripeRequest(event))).status, 200);
  }
  assert.equal((await handler(stripeRequest(stripeEvent({}, 'checkout.session.async_payment_succeeded')))).status, 200);
  assert.equal(invitations.size, 1);
  assert.equal(delivered.size, 1);
});

test('rejects invalid signatures, stale timestamps, wrong modes and missing email before sending', async () => {
  const { handler, invitations, delivered } = await setup();
  for (const options of [{ secret: 'wrong' }, { time: now - 301000 }, { signature: false }]) {
    assert.equal((await handler(stripeRequest(stripeEvent(), options))).status, 400);
  }
  const live = stripeEvent({ id: 'cs_live_candidate1', livemode: true });
  live.livemode = true;
  assert.equal((await handler(stripeRequest(live))).status, 503);
  assert.equal((await handler(stripeRequest(stripeEvent({ customer_details: {} })))).status, 422);
  assert.equal(invitations.size, 0);
  assert.equal(delivered.size, 0);
});

test('a retry after provider acceptance uses the same recipient, link, code and mail key', async () => {
  const { handler, invitations, delivered, mailRequests } = await setup({ failFirstMark: true });
  const first = await handler(stripeRequest(stripeEvent()));
  assert.equal(first.status, 503);
  assert.equal((await handler(stripeRequest(stripeEvent({ customer_details: { email: 'Inny@example.test' } })))).status, 200);
  assert.equal(invitations.size, 1);
  assert.equal(delivered.size, 1);
  assert.equal(mailRequests.length, 2);
  assert.deepEqual(mailRequests[0], mailRequests[1]);
  assert.equal(invitations.get('cs_test_candidate1').sent, true);
});

test('candidate endpoint requires the invite code and forwards only valid answer shapes', async () => {
  const { handler, delivered, examOperations } = await setup();
  await handler(stripeRequest(stripeEvent()));
  const [mail] = delivered.values();
  const code = mail.text.match(/Kod dostępu\n(\d{8})/)[1];
  const wrongCode = `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;

  assert.equal((await handler(examRequest({}, 'https://other.example.test'))).status, 403);
  assert.equal((await handler(examRequest({}, origin, 'OPTIONS'))).headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await handler(examRequest({ id: ids[0], code, action: 'submit', answers: { '1': '1' } }))).status, 400);
  const wrong = await handler(examRequest({ id: ids[0], code: wrongCode, action: 'open' }));
  assert.equal((await wrong.json()).status, 'invalid');
  const correct = await handler(examRequest({ id: ids[0].toUpperCase(), code, action: 'save', answers: { '1': 2 } }));
  assert.equal((await correct.json()).status, 'ready');
  assert.deepEqual(examOperations, [
    { p_id: ids[0], p_code_verified: false, p_action: 'open', p_answers: {} },
    { p_id: ids[0], p_code_verified: true, p_action: 'save', p_answers: { '1': 2 } }
  ]);
});
