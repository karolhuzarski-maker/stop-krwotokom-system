const {test} = require('node:test');
const assert = require('node:assert/strict');
const handler = import('../supabase/functions/sks-instruktorzy/handler.mjs');
const actor = '9c0df425-46ea-4634-9a7f-db26ce50a33a';
const user = '63613d29-af68-4314-a6c6-b2eaf7d7fd26';
const ticket = 'e5424614-6289-423b-bafd-d7779385bd9e';
const input = {exam:'0c36d500-366b-4b07-a9f2-27f816669598',email:'form@example.test',
  action:'invite',first:'Anna',last:'Test',version:'new'};
const login = 'from-exam@example.test';
const redirect='https://stopkrwotokom-system.pl/konto.html';
const link='https://demo.supabase.co/auth/v1/verify?token=synthetic-link&type=invite&redirect_to='+encodeURIComponent(redirect);
const token = 'Bearer test.session.credentialonly';
async function run(options={}) {
  const calls = [];
  const env = key => ({SUPABASE_URL:'https://demo.supabase.co',SUPABASE_ANON_KEY:'test-public',
    SUPABASE_SERVICE_ROLE_KEY:'server-example',SKS_EXAM_FROM:'Stop Krwotokom System <stop@example.test>',
    RESEND_API_KEY:options.off ? null:'mail-example'}[key]);
  const fetcher = async (url,opt) => {
    const {pathname,searchParams} = new URL(url);
    const body = opt.body ? JSON.parse(opt.body) : null;
    calls.push({path:pathname,body});
    if (url === 'https://api.resend.com/emails') {
      calls.at(-1).key=opt.headers['Idempotency-Key'];
      calls.at(-1).authorization=opt.headers.Authorization;
      calls.at(-1).api=opt.headers.apikey;
      const n=calls.filter(c=>c.path==='/emails').length;
      if (options.lost && n===1) throw Error('lost');
      if (options.receiptInvalid) return Response.json({});
      if (options.statusCode) return new Response(null,{status:options.statusCode});
      return Response.json({id:'63b5efde-53ab-4b54-9f7a-0081653eee01'});
    }
    if (pathname === '/auth/v1/user' || pathname.includes('portal_')) {
      assert.equal(opt.headers.Authorization,token);
      assert.equal(opt.headers.apikey,'test-public');
    } else assert.equal(opt.headers.apikey,'server-example');
    if (pathname === '/auth/v1/user') return Response.json({id:actor,email_confirmed_at:'2025-01-01'});
    if (pathname.endsWith('/portal_is_admin')) return Response.json(!options.denied);
    if (pathname.endsWith('/portal_admin_instructor_decision')) {
      if (options.denied) return new Response(null,{status:403});
      return Response.json({status:options.status||'reserved',ticket,email:login,confirmed:!!options.existing,
        target:options.existing ? user:null});
    }
    if (pathname === '/auth/v1/admin/generate_link') {
      assert.equal(searchParams.get('redirect_to'),'https://stopkrwotokom-system.pl/konto.html');
      if (options.fail) return new Response(null,{status:429});
      return Response.json({id:user,email:options.wrong ? 'other@example.test':login,action_link:options.link||link,
        email_confirmed_at:options.verified?'2026-01-01':null,verification_type:'invite',redirect_to:redirect});
    }
    if (pathname.endsWith('/sks_finish_instructor')) {
      if (options.unknown) throw Error('finish');
      if (options.finish) return Response.json({status:options.finish});
      return Response.json(body.p_user ? {status:'approved',id:'SKS-I-TEST',until:'2030-01-01'} : {status:'retry'});
    }
    throw Error('unexpected path');
  };
  const fn = (await handler).createInstructorHandler({env,fetcher});
  const response = await fn(new Request('https://demo.supabase.co/functions/v1/sks-instruktorzy',{
    method:'POST',headers:{Origin:options.origin || 'https://stopkrwotokom-system.pl',
      Authorization:token,'Content-Type':'application/json'},
    body:JSON.stringify({...input,action:options.check?'check':options.existing?'activate':'invite',target:actor,ticket:actor})}));
  const result = await response.json();
  assert.doesNotMatch(JSON.stringify(result),/server-example|ticket|from-exam|credentialonly|mail-example|synthetic-link|action_link|@/);
  return {calls,result};
}
test('instructor preview uses only the authenticated admin check',async()=>{
  const {calls,result}=await run({check:true});
  assert.equal(result.status,'ready');
  assert.deepEqual(calls.map(c=>c.path),['/auth/v1/user','/rest/v1/rpc/portal_is_admin']);
});
test('wrong origin, denied role, pilot, conflicting and repeated decisions never send',async()=>{
  for (const o of [{origin:'https://example.test'},{denied:true},{status:'locked'},{status:'already'},
    {status:'busy'},{status:'conflict'},{status:'ineligible'},{status:'mismatch'}]) {
    const {calls,result}=await run(o);
    assert.ok(!calls.some(c=>c.path.includes('generate_link') || c.path.includes('invite') || c.path.includes('finish') || c.path==='/emails'));
    assert.notEqual(result.status,'approved');
  }
});
test('only the database address, ticket and Auth user reach the privileged calls',async()=>{
  const {calls,result}=await run();
  assert.equal(result.status,'approved');
  assert.equal(result.invited,true);
  assert.deepEqual(calls[2].body,{type:'invite',email:login,redirect_to:redirect});
  assert.deepEqual(calls[3].body,{p_exam:input.exam,p_ticket:ticket,p_user:user});
});
test('existing verified user receives a renewal without an invitation',async()=>{
  const {calls,result}=await run({existing:true});
  assert.equal(result.invited,false);
  assert.equal(calls.length,4);
  assert.equal(calls[3].path,'/emails');
  assert.equal(result.notification,'accepted');
  assert.doesNotMatch(calls[3].body.html,/synthetic-link|Ustaw hasło/);
  assert.ok(calls[3].body.html.includes('href="'+redirect+'"'));
  assert.deepEqual(calls[2].body,{p_exam:input.exam,p_ticket:ticket,p_user:user});
});
test('an unsuccessful or mismatched invite never enables the account',async()=>{
  for (const o of [{fail:true},{wrong:true}]) {
    const {calls,result}=await run(o);
    assert.equal(result.status,'retry');
    assert.equal(calls[3].body.p_user,null);
  }
  assert.equal((await run({unknown:true})).result.status,'verify');
});

test('new instructor gets one Polish confirmation after final approval, with the password link only in the email',async()=>{
  const {calls,result}=await run();
  assert.deepEqual(calls.map(c=>c.path),['/auth/v1/user','/rest/v1/rpc/portal_admin_instructor_decision',
    '/auth/v1/admin/generate_link','/rest/v1/rpc/sks_finish_instructor','/emails']);
  const c=calls.at(-1), mail=c.body;
  assert.equal(c.authorization,'Bearer mail-example');
  assert.equal(c.api,undefined);
  assert.equal(c.key,'sks-instructor-approved/'+input.exam);
  assert.equal(mail.subject,'Przyznano uprawnienia instruktora SKS');
  assert.equal(mail.reply_to,'stop@h-core.edu.pl');
  assert.equal(mail.from,'STOP KRWOTOKOM SYSTEM <stop@example.test>');
  assert.deepEqual(mail.to,[login]);
  assert.match(mail.html,/Ustaw hasło do portalu/);
  assert.ok(mail.html.includes(link.replaceAll('&','&amp;')));
  assert.ok(mail.text.includes(link));
  for (const body of [mail.html,mail.text]) {
    assert.match(body,/Potwierdziliśmy Twoje kwalifikacje/);
    assert.match(body,/01\.01\.2030/);
    assert.doesNotMatch(body,/form@example|from-exam|credentialonly|SKS-I-TEST|server-example|mail-example/);
  }
  assert.equal(result.notification,'accepted');
});
test('failed or uncertain database decision never sends a success message',async()=>{
  for (const options of [{unknown:true},{finish:'retry'},{finish:'stale'},{fail:true},{wrong:true},
    {verified:true},{off:true},{link:link.replace('demo.supabase.co','other.invalid')},
    {link:link.replace('invite','recovery')},{link:link.replace('konto.html','other')},{link:'invalid'}]) {
    const {calls,result}=await run(options);
    assert.notEqual(result.status,'approved');
    assert.ok(!calls.some(c=>c.path==='/emails' || c.path==='/auth/v1/invite'));
    if(options.off) assert.deepEqual(calls.map(c=>c.path),['/auth/v1/user']);
  }
});
test('transport retry reuses body, link and idempotency key and does not repeat the decision',async()=>{
  const {calls,result}=await run({lost:true});
  assert.equal(result.notification,'accepted');
  assert.equal(calls.length,6);
  assert.equal(calls[4].path,'/emails');
  assert.deepEqual(calls[4],calls[5]);
  assert.equal(calls.filter(c=>c.path.endsWith('sks_finish_instructor')).length,1);
});
test('mail error is separate from approval and never reports delivery',async()=>{
  for(const [opt,notification,count] of [[{statusCode:403},'rejected',1],[{statusCode:409},'unknown',1],
    [{receiptInvalid:true},'unknown',2],[{statusCode:503},'unknown',2]]){
    const {calls,result}=await run(opt);
    assert.equal(result.status,'approved');
    assert.equal(result.notification,notification);
    assert.equal(result.invited,false);
    assert.equal(calls.filter(c=>c.path==='/emails').length,count);
    assert.equal(calls.filter(c=>c.path.endsWith('sks_finish_instructor')).length,1);
  }
});

test('both approval emails use the SKS brand, with Centrala SKS only in the signature',async()=>{
  for (const existing of [false,true]) {
    const {calls,result}=await run({existing});
    assert.equal(result.notification,'accepted');
    const mail=calls.at(-1).body;
    assert.equal(mail.subject,'Przyznano uprawnienia instruktora SKS');
    assert.equal(mail.from,'STOP KRWOTOKOM SYSTEM <stop@example.test>');
    assert.equal(mail.reply_to,'stop@h-core.edu.pl');
    assert.match(mail.html,/>Przyznano uprawnienia instruktora<\/h1>/);
    assert.ok(mail.text.startsWith('Przyznano uprawnienia instruktora\n'));
    for (const body of [mail.html,mail.text]) {
      assert.equal(body.split('Centrala SKS').length,2);
      assert.ok(body.lastIndexOf('Centrala SKS') > body.indexOf(existing?'Zaloguj się do portalu':'Ustaw hasło do portalu'));
      assert.ok(body.includes(existing?'dotychczasowego adresu e-mail':'Link do ustawienia hasła jest jednorazowy'));
      assert.doesNotMatch(body,/Accept invitation|You.ve been invited|Uprawnienia instruktora przyznane/);
    }
    assert.ok(mail.html.includes('<strong>Centrala SKS</strong>'));
    assert.ok(mail.text.endsWith('Centrala SKS\nH-CORE EDU\nstop@h-core.edu.pl'));
  }
});
