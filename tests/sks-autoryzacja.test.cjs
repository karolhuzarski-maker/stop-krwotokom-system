const assert = require('node:assert/strict');
const { createHmac, webcrypto } = require('node:crypto');
const { test } = require('node:test');

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const implementation = import('../supabase/functions/sks-autoryzacja/handler.mjs');
const now = Date.parse('2026-12-08T12:00:00Z');
const stripeSecret = 'fake_test_signing_secret';
const resendSecret = Buffer.from('fake_resend_webhook_key_for_the_tests');
const workerSecret = 'fake_worker_secret_for_automated_testing_only';
const origin = 'https://test.example.test';
const examUrl = `${origin}/test-autoryzacyjny.html`;
const ids = ['77095af8-ba67-46ef-a652-67d54dcfb43e', '012dbafa-df67-499c-ab30-8f787f59658f'];
const jobIds = ['db20a694-beb5-4e00-b3ef-2f2c51fc590d', '6da4b4de-da92-47de-aa15-5388fe8d2665'];
const providerIds = ['3e60840e-45c4-4321-9af0-ef59a34a24e0', '38b8085f-7433-4f90-b54c-f3baa6c73773'];
const editorId = 'c0dace99-6ab7-4359-962d-f1bc34315f42';

function stripeEvent(session = {}, type = 'checkout.session.completed') {
  return {
    type, livemode: false,
    data: { object: {
      id: 'cs_test_candidate1', mode: 'payment', payment_status: 'paid', currency: 'pln',
      livemode: false, amount_total: 25000, payment_link: 'plink_One', customer_details: { email: 'Kandydat@example.test' }, ...session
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

function workerRequest(secret = workerSecret, at = now) {
  const timestamp = Math.floor(at / 1000).toString();
  const signature = createHmac('sha256', secret).update('sks-exam-mail-v1:' + timestamp).digest('hex');
  return new Request('https://db.example.test/functions/v1/sks-autoryzacja/mail-worker', {
    method: 'POST', headers: { 'X-SKS-Worker-Time': timestamp, 'X-SKS-Worker-Signature': signature }
  });
}

function resendRequest(type, { secret = resendSecret, time = now, tags = { sks_mail_job: jobIds[0] } } = {}) {
  const timestamp = Math.floor(time / 1000);
  const id = 'msg_example_signed_event';
  const body = JSON.stringify({ type, created_at: new Date(now).toISOString(), data: { email_id: providerIds[0], tags } });
  const mac = createHmac('sha256', secret).update(`${id}.${timestamp}.${body}`).digest('base64');
  return new Request('https://db.example.test/functions/v1/sks-autoryzacja/resend', {
    method: 'POST', body,
    headers: { 'svix-id': id, 'svix-timestamp': String(timestamp), 'svix-signature': `v1,${mac}` }
  });
}

async function setup({ failFirstFinish = false, modernKey = false, providerResponses = [] } = {}) {
  const { createHandler } = await implementation;
  const env = {
    STRIPE_WEBHOOK_SECRET: stripeSecret,
    SKS_STRIPE_LINK_1_YEAR: 'plink_One',
    SKS_STRIPE_LINK_3_YEARS: 'plink_Three',
    SKS_EXAM_URL: examUrl,
    SKS_EXAM_CODE_SECRET: 'fake_exam_code_for_automated_testing_only',
    SKS_EXAM_FROM: 'Stop Krwotokom System <stop@example.test>',
    SKS_EXAM_WORKER_SECRET: workerSecret,
    RESEND_API_KEY: 'test_mail_provider',
    RESEND_WEBHOOK_SECRET: 'whsec_' + resendSecret.toString('base64'),
    SUPABASE_URL: 'https://db.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test_legacy_service_role',
    SUPABASE_SECRET_KEYS: modernKey ? '{"default":"sb_secret_test"}' : undefined
  };
  const checkoutRegistrations = [];
  const invitations = new Map();
  const jobs = new Map();
  const mailRequests = [];
  const delivered = new Map();
  const examOperations = [];
  const mailOperations = [];
  const errors = [];
  let finishPending = failFirstFinish;
  const handler = createHandler({ env: key => env[key], now: () => now, log: error => errors.push(error),
    fetch: async (target, options) => {
      const { hostname, pathname } = new URL(target);
      const data = JSON.parse(options.body);
      if (hostname === 'api.resend.com') {
        const key = options.headers['Idempotency-Key'];
        assert.ok(key);
        mailRequests.push(data);
        if (providerResponses.length) return providerResponses.shift();
        if (delivered.has(key)) assert.deepEqual(delivered.get(key).mail, data);
        else delivered.set(key, { mail: data, id: providerIds[delivered.size] });
        return Response.json({ id: delivered.get(key).id });
      }
      assert.equal(hostname, 'db.example.test');
      if (modernKey) {
        assert.equal(options.headers.apikey, 'sb_secret_test');
        assert.equal(options.headers.Authorization, undefined);
      } else {
        assert.equal(options.headers.apikey, env.SUPABASE_SERVICE_ROLE_KEY);
        assert.equal(options.headers.Authorization, `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
      }
      if (pathname.endsWith('/sks_register_exam_invitation') || pathname.endsWith('/sks_register_exam_checkout')) {
        checkoutRegistrations.push({rpc: pathname.split('/').pop(), ...data});
        if (!invitations.has(data.p_session)) {
          const index = invitations.size;
          const invitation = { id: ids[index], email: data.p_email, years: data.p_years };
          invitations.set(data.p_session, invitation);
          jobs.set(jobIds[index], { id: jobIds[index], status: 'pending', invitation_id: invitation.id,
            email: invitation.email, years: invitation.years, source: 'stripe', pilot: false });
        }
        return Response.json({ id: invitations.get(data.p_session).id });
      }
      if (pathname.endsWith('/sks_claim_exam_email')) {
        const job = [...jobs.values()].find(item => item.status === 'pending');
        if (!job) return Response.json(null);
        job.status = 'sending';
        job.claim_id = editorId;
        return Response.json(job);
      }
      if (pathname.endsWith('/sks_finish_exam_email')) {
        mailOperations.push(data);
        if (finishPending) {
          finishPending = false;
          return new Response(null, { status: 500 });
        }
        const job = jobs.get(data.p_job_id);
        assert.equal(data.p_claim_id, job.claim_id);
        job.status = data.p_outcome === 'retry' ? 'scheduled' : data.p_outcome;
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith('/sks_exam_email_event')) {
        mailOperations.push(data);
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith('/sks_exam_operation')) {
        examOperations.push(data);
        return Response.json({ status: data.p_code_verified ? 'ready' : 'invalid' });
      }
      throw new Error('Unexpected mocked RPC');
    }
  });
  return { handler, invitations, jobs, delivered, mailRequests, examOperations, mailOperations, errors, checkoutRegistrations };
}

test('a paid Checkout queues one invitation and answers Stripe before sending mail', async () => {
  const { handler, invitations, jobs, delivered, mailRequests } = await setup({ modernKey: true });
  assert.equal((await handler(stripeRequest(stripeEvent()))).status, 200);
  assert.equal((await handler(stripeRequest(stripeEvent({}, 'checkout.session.async_payment_succeeded')))).status, 200);

  const second = stripeEvent({ id: 'cs_test_candidate2', payment_link: 'plink_Three', amount_total: 50000, customer_details: {},
    customer_email: 'Drugi@example.test' });
  assert.equal((await handler(stripeRequest(second))).status, 200);
  assert.equal(invitations.size, 2);
  assert.equal(jobs.size, 2);
  assert.equal(mailRequests.length, 0);
  assert.equal((await handler(workerRequest('incorrect'))).status, 401);
  assert.equal((await handler(workerRequest())).status, 200);
  assert.equal(delivered.size, 2);
  assert.equal(mailRequests.length, 2);
  const [annual, threeYear] = [...delivered.values()].map(item => item.mail);
  assert.deepEqual(annual.to, ['Kandydat@example.test']);
  assert.deepEqual(threeYear.to, ['Drugi@example.test']);
  assert.ok(annual.text.includes(`${examUrl}#${ids[0]}\n`));
  assert.ok(threeYear.text.includes(`${examUrl}#${ids[1]}\n`));
  assert.match(annual.text, /wariant na rok/);
  assert.match(threeYear.text, /wariant na 3 lata/);
  for (const mail of [annual, threeYear]) {
    assert.match(mail.text, /Kod dostępu\n\d{8}\n/);
    assert.match(mail.text, /„Otwórz zaproszenie”.*„Materiały do nauki”.*we własnym tempie/);
    assert.match(mail.text, /zapisać je w formacie PDF lub wydrukować/);
    assert.match(mail.text, /Otwarcie zaproszenia nie rozpoczyna egzaminu\..*45 minut.*dopiero.*„Rozpocznij test”/);
    assert.match(mail.text, /30 pytań.*21 poprawnych odpowiedzi \(70%\)/);
  }
  assert.deepEqual(annual.tags, [{ name: 'sks_mail_job', value: jobIds[0] }]);
});

test('both paid plans use the same invitation URL, period and code in plain text and branded HTML', async () => {
  const { handler, mailRequests, examOperations } = await setup();
  await handler(stripeRequest(stripeEvent()));
  await handler(stripeRequest(stripeEvent({
    id: 'cs_test_three_year', payment_link: 'plink_Three', amount_total: 50000,
    customer_details: { email: 'second@example.test' }
  }, 'checkout.session.async_payment_succeeded')));
  assert.equal((await handler(workerRequest())).status, 200);
  assert.equal(mailRequests.length, 2);
  assert.deepEqual(examOperations, []);
  for (const [i, mail] of mailRequests.entries()) {
    const url = examUrl + '#' + ids[i];
    const code = mail.text.match(/Kod dostępu\n(\d{8})\n/)[1];
    assert.ok(mail.text.includes(url));
    assert.deepEqual([...mail.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), [url]);
    assert.equal(mail.html.split(code).length, 2);
    assert.ok(mail.html.includes('Wariant na ' + (i ? '3 lata' : '1 rok')));
    assert.match(mail.html, /Otwórz zaproszenie/);
    assert.match(mail.html, /Otwarcie zaproszenia nie rozpoczyna testu/);
    assert.match(mail.html, /45 min/);
    assert.match(mail.html, /21\/30 \(70%\)/);
    assert.doesNotMatch(mail.html, /data:image|<script|<form|aria-disabled=|@example\.test/);
    assert.equal(mail.attachments.length, 2);
    assert.deepEqual(mail.attachments.map(item => item.content_id), ['sks-logo','hcore-logo']);
    assert.deepEqual([...mail.html.matchAll(/src="([^"]+)"/g)].map(m => m[1]), ['cid:sks-logo','cid:hcore-logo']);
    for (const item of mail.attachments) {
      assert.match(item.filename, /\.jpg$/);
      const jpg = Buffer.from(item.content, 'base64');
      assert.equal(jpg.readUInt16BE(0), 0xffd8);
      assert.equal(jpg.readUInt16BE(jpg.length - 2), 0xffd9);
    }
  }
});

test('only a current worker signature can process a manual invitation with no payment', async () => {
  const {handler,jobs,mailRequests} = await setup();
  jobs.set(jobIds[0],{id:jobIds[0],invitation_id:ids[0],email:'instructor@example.test',
    source:'waiver',years:1,pilot:false,status:'pending'});
  const raw = new Request(workerRequest().url, {method:'POST',headers:{'X-SKS-Worker-Secret':workerSecret}});
  const forged = workerRequest();
  forged.headers.set('X-SKS-Worker-Time',String(Math.floor(now / 1000)-1));
  for (const request of [raw,forged,workerRequest('different'),workerRequest(workerSecret,now-61000),workerRequest(workerSecret,now+61000)]) {
    assert.equal((await handler(request)).status,401);
  }
  assert.equal(mailRequests.length,0);
  assert.equal((await handler(workerRequest())).status,200);
  assert.equal(mailRequests.length,1);
  assert.deepEqual(mailRequests[0].to,['instructor@example.test']);
  assert.doesNotMatch(mailRequests[0].text,/wpłat|opłacon|Stripe/i);
  assert.doesNotMatch(mailRequests[0].text, /Materiały do nauki/);
  assert.equal(mailRequests[0].html, undefined);
  assert.equal(mailRequests[0].attachments, undefined);
  assert.match(mailRequests[0].text,/Kod dostępu\n\d{8}\n/);
  assert.ok(mailRequests[0].text.includes(examUrl+'#'+ids[0]));
});

test('a manual resend after a test-domain rejection uses the same link and code without starting an attempt', async () => {
  const refusal = Response.json({ name: 'validation_error',
    message: 'You can only send testing emails to your own email address (owner@example.test).' }, { status: 403 });
  const { handler, jobs, mailRequests, mailOperations, examOperations, errors } = await setup({ providerResponses: [refusal] });
  const invite = { invitation_id: ids[0], email: 'invitee@example.test', years: 1, source: 'waiver', pilot: false };
  jobs.set(jobIds[0], { ...invite, id: jobIds[0], status: 'pending' });
  assert.equal((await handler(workerRequest())).status, 200);
  assert.equal(mailOperations[0].p_outcome, 'failed');
  assert.equal(mailOperations[0].p_error, 'validation_error_test_domain');
  assert.doesNotMatch(JSON.stringify({ mailOperations, errors }), /owner@example|testing emails/);
  await handler(workerRequest());
  assert.equal(mailRequests.length, 1);
  jobs.set(jobIds[1], { ...invite, id: jobIds[1], status: 'pending' });
  assert.equal((await handler(workerRequest())).status, 200);
  assert.equal(mailRequests.length, 2);
  const [first, repeated] = mailRequests;
  assert.deepEqual(repeated.to, first.to);
  assert.ok(first.text.includes(examUrl + '#' + ids[0]));
  assert.match(first.text, /Kod dostępu\n\d{8}\n/);
  assert.equal(repeated.text, first.text);
  assert.notDeepEqual(repeated.tags, first.tags);
  assert.deepEqual(examOperations, []);
});

test('Resend validation errors are distinguished without saving provider messages', async () => {
  for (const [status, message, expected] of [
    [403, 'The example.test domain is not verified.', 'validation_error_unverified_domain'],
    [403, 'Different denial', 'validation_error'],
    [400, 'A field is missing', 'validation_error'],
    [401, 'API key is invalid', 'invalid_api_key']
  ]) {
    const response = Response.json({ name: 'validation_error', message }, { status });
    const { handler, jobs, mailOperations } = await setup({ providerResponses: [response] });
    jobs.set(jobIds[0], { id: jobIds[0], status: 'pending', invitation_id: ids[0], email: 'invitee@example.test', years: 1 });
    await handler(workerRequest());
    assert.equal(mailOperations[0].p_error, expected);
    assert.equal(mailOperations[0].p_outcome, 'failed');
  }
});

test('a different or missing amount cannot generate exam access', async () => {
  const { handler, invitations, jobs } = await setup();
  for (const change of [{amount_total:24999}, {amount_total:50000}, {amount_total:undefined}, {payment_link:'plink_Three'}]) {
    assert.equal((await handler(stripeRequest(stripeEvent(change)))).status, 422);
  }
  assert.equal(invitations.size, 0);
  assert.equal(jobs.size, 0);
});

test('pilot invitation never implies that the recipient paid', async () => {
  const { handler, jobs, delivered } = await setup();
  await handler(stripeRequest(stripeEvent()));
  jobs.get(jobIds[0]).pilot = true;
  assert.equal((await handler(workerRequest())).status, 200);
  const { mail } = [...delivered.values()][0];
  assert.match(mail.subject, /Pilotaż/);
  assert.doesNotMatch(mail.text, /wpłat|opłacon/i);
  assert.doesNotMatch(mail.text, /Materiały do nauki/);
  assert.equal(mail.html, undefined);
  assert.equal(mail.attachments, undefined);
  assert.match(mail.text, /Kod dostępu\n\d{8}\n/);
});

test('payment pending, other products, currencies and event types create no invitation', async () => {
  const { handler, invitations, delivered } = await setup();
  for (const event of [stripeEvent({ payment_status: 'unpaid' }), stripeEvent({ payment_link: 'plink_Other' }),
    stripeEvent({ currency: 'usd' }), stripeEvent({}, 'payment_intent.succeeded'), stripeEvent({ mode: 'subscription' })]) {
    assert.equal((await handler(stripeRequest(event))).status, 200);
  }
  assert.equal((await handler(stripeRequest(stripeEvent({}, 'checkout.session.async_payment_succeeded')))).status, 200);
  assert.equal((await handler(workerRequest())).status, 200);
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

test('a worker retry after provider acceptance keeps the same recipient, link, code and mail key', async () => {
  const { handler, invitations, jobs, delivered, mailRequests } = await setup({ failFirstFinish: true });
  assert.equal((await handler(stripeRequest(stripeEvent()))).status, 200);
  assert.equal((await handler(workerRequest())).status, 503);
  assert.equal((await handler(stripeRequest(stripeEvent({ customer_details: { email: 'Inny@example.test' } })))).status, 200);
  assert.equal(mailRequests.length, 1);
  jobs.get(jobIds[0]).status = 'pending'; // The database releases an abandoned claim after its lease.
  assert.equal((await handler(workerRequest())).status, 200);
  assert.equal(invitations.size, 1);
  assert.equal(delivered.size, 1);
  assert.equal(mailRequests.length, 2);
  assert.deepEqual(mailRequests[0], mailRequests[1]);
  assert.equal(jobs.get(jobIds[0]).status, 'accepted');
});

test('a temporary provider limit schedules a retry without failing the payment', async () => {
  const { handler, mailOperations } = await setup({ providerResponses: [Response.json({ name: 'rate_limit_exceeded' }, {
    status: 429, headers: { 'Retry-After': '8' }
  })] });
  assert.equal((await handler(stripeRequest(stripeEvent()))).status, 200);
  assert.equal((await handler(workerRequest())).status, 200);
  assert.deepEqual(mailOperations, [{ p_job_id: jobIds[0], p_claim_id: editorId, p_outcome: 'retry',
    p_provider_id: null, p_error: 'rate_limit_exceeded', p_retry_after: 8 }]);
});

test('signed delivery callbacks correlate to a job even before the provider ID was stored', async () => {
  const { handler, mailOperations } = await setup();
  assert.equal((await handler(resendRequest('email.delivered', { secret: Buffer.from('wrong') }))).status, 400);
  assert.equal((await handler(resendRequest('email.sent', { time: now - 301000 }))).status, 400);
  assert.equal((await handler(resendRequest('email.bounced'))).status, 200);
  assert.equal((await handler(resendRequest('email.delivered', { tags: {} }))).status, 200);
  assert.deepEqual(mailOperations, [
    { p_job_id: jobIds[0], p_provider_id: providerIds[0], p_status: 'bounced', p_event_at: new Date(now).toISOString() },
    { p_job_id: null, p_provider_id: providerIds[0], p_status: 'delivered', p_event_at: new Date(now).toISOString() }
  ]);
});

test('candidate endpoint requires the invite code and forwards only valid answer shapes', async () => {
  const { handler, delivered, examOperations } = await setup();
  await handler(stripeRequest(stripeEvent()));
  await handler(workerRequest());
  const [{ mail }] = delivered.values();
  const code = mail.text.match(/Kod dostępu\n(\d{8})/)[1];
  const wrongCode = `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;

  assert.equal((await handler(examRequest({}, 'https://other.example.test'))).status, 403);
  assert.equal((await handler(examRequest({}, origin, 'OPTIONS'))).headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await handler(examRequest({ id: ids[0], code, action: 'submit', revision: 1, editorId, answers: { '1': '1' } }))).status, 400);
  assert.equal((await handler(examRequest({ id: ids[0], code, action: 'save', revision: 1 }))).status, 400);
  const wrong = await handler(examRequest({ id: ids[0], code: wrongCode, action: 'open' }));
  assert.equal((await wrong.json()).status, 'invalid');
  const correct = await handler(examRequest({ id: ids[0].toUpperCase(), code, action: 'save', revision: 3, editorId, answers: { '1': 2 } }));
  assert.equal((await correct.json()).status, 'ready');
  assert.deepEqual(examOperations, [
    { p_id: ids[0], p_code_verified: false, p_action: 'open', p_answers: {}, p_revision: 0, p_editor_id: null },
    { p_id: ids[0], p_code_verified: true, p_action: 'save', p_answers: { '1': 2 }, p_revision: 3, p_editor_id: editorId }
  ]);
});

test('candidate name is validated and confined to a verified initial start', async () => {
  const { handler, delivered, examOperations } = await setup();
  await handler(stripeRequest(stripeEvent()));
  await handler(workerRequest());
  const [{ mail }] = delivered.values();
  const code = mail.text.match(/Kod dostępu\n(\d{8})/)[1];
  const start = {id:ids[0],code,action:'start'};
  const candidate = {first:'  Łucja    Maria ',last:'D’Ávila-Piątek'};
  for (const invalid of [{},null,{first:' ',last:'Nowak'},{first:'Jan',last:'K1'},{first:'A'.repeat(81),last:'B'},
      {first:'<img>',last:'Nowak'},{first:'Anna',last:'abc@example.test'}]) {
    const res = await handler(examRequest({...start,candidate:invalid}));
    assert.equal((await res.json()).status,'name_required');
  }
  assert.equal(examOperations.length,0);
  const wrong = code==='00000000'?'11111111':'00000000';
  await handler(examRequest({...start,candidate,code:wrong}));
  assert.equal(examOperations.at(-1).p_code_verified,false);
  assert.deepEqual(examOperations.at(-1).p_answers,{});
  await handler(examRequest({...start,candidate}));
  assert.deepEqual(examOperations.at(-1).p_answers,{candidate:{first:'Łucja Maria',last:'D’Ávila-Piątek'}});
  await handler(examRequest({...start,candidate,revision:2}));
  assert.deepEqual(examOperations.at(-1).p_answers,{});
  await handler(examRequest({...start,candidate,action:'save',revision:1,editorId,answers:{'1':2}}));
  assert.deepEqual(examOperations.at(-1).p_answers,{'1':2});
});

test('both licence links retain only the individual name, never a business or cardholder name', async () => {
  const {handler, jobs, checkoutRegistrations: received} = await setup();
  const customer_details = {email: 'one@example.test', name: 'Billing Name', business_name: 'Other LLC'};
  const one = stripeEvent({customer_details, collected_information: {individual_name: '  Anna  Łucja   Testowa '}});
  const three = stripeEvent({
    id:'cs_test_other', payment_link:'plink_Three', amount_total:50000,
    customer_details: {...customer_details, email:'two@example.test', individual_name:'Michał Testowy-Nowak'}
  }, 'checkout.session.async_payment_succeeded');
  for (const ev of [one, three]) assert.equal((await handler(stripeRequest(ev))).status,200);
  assert.deepEqual(received.map(x=>[x.rpc,x.p_years,x.p_individual_name]),[
    ['sks_register_exam_checkout',1,'Anna Łucja Testowa'],
    ['sks_register_exam_checkout',3,'Michał Testowy-Nowak']
  ]);
  assert.equal(jobs.size,2);
  assert.ok(!JSON.stringify([...jobs.values()]).includes('Łucja'));
});

test('older sessions and unsuitable name values keep the original invitation workflow', async () => {
  const {handler,checkoutRegistrations: received} = await setup();
  for (const name of [undefined,null,'  ',{},'a'.repeat(181),'a@example.test','<bad>','123']) {
    const ev=stripeEvent({customer_details:{email:'a@example.test', name:'Payer Name'},
      collected_information:{business_name:'Business',individual_name:name}});
    assert.equal((await handler(stripeRequest(ev))).status,200);
    const r=received.at(-1);
    assert.equal(r.rpc,'sks_register_exam_invitation');
    assert.equal(r.p_individual_name,undefined);
  }
  assert.equal(received.length,8);
});
