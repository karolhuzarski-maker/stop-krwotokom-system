const { test } = require('node:test');
const assert = require('node:assert/strict');
const createAuth = require('../assets/js/portal-auth.js');
const config = { supabaseUrl: 'https://example-project.supabase.co', publishableKey: 'sb_publishable_test_public_key' };

function harness(options = {}) {
  const calls = [];
  const events = [];
  const listeners = new Map();
  const storage = options.storage || new Map();
  const timers = new Map();
  let time = options.now || Date.now(), nextTimerId = 1;
  const user = { id: 'user-a', email: 'instructor@example.test' };
  const profile = { instructor_id: 'SKS-I-2026-001', display_name: 'Test', enabled: true, valid_until: '2027-12-31' };
  let currentUser = options.guest ? null : user;
  let courseMutation = null;
  const query = {
    select(columns) { calls.push(['select', columns]); return this; },
    eq(column, value) { calls.push(['eq', column, value]); return this; },
    order(column, config) { calls.push(['order', column, config]); return this; },
    async limit(count) { calls.push(['limit', count]); return options.courseList || { data: [], error: null }; },
    async insert(payload) { calls.push(['insert', payload]); return options.courseInsert || { data: null, error: null }; },
    update(payload) { calls.push(['update', payload]); courseMutation = 'update'; return this; },
    delete() { calls.push(['delete']); courseMutation = 'delete'; return this; },
    async maybeSingle() {
      if (courseMutation) {
        const operation = courseMutation;
        courseMutation = null;
        return operation === 'update'
          ? options.courseUpdate || { data: { id: 'some-id' }, error: null }
          : options.courseDelete || { data: { id: 'some-id' }, error: null };
      }
      return options.profileResult || { data: profile, error: null };
    }
  };
  const client = {
    storage: {
      from(bucket) {
        calls.push(['storage', bucket]);
        return {
          async list(prefix, config) {
            calls.push(['list', prefix, config]);
            return options.materialList || { data: [], error: null };
          },
          async createSignedUrl(filename, seconds) {
            calls.push(['signedUrl', filename, seconds]);
            return options.materialUrl || { data: { signedUrl: 'https://example.test/signed-pdf' }, error: null };
          },
          async upload(filename, file, config) {
            calls.push(['upload', filename, file, config]);
            return options.materialUpload || { data: { path: filename }, error: null };
          }
        };
      }
    },
    auth: {
      async getUser() { calls.push(['getUser']); return options.getUser ? options.getUser() : { data: { user: currentUser }, error: null }; },
      onAuthStateChange(handler) { calls.push(['subscribe']); options.onAuthSubscription?.(handler); },
      async signInWithPassword(input) { calls.push(['signIn', input]); return { data: { user }, error: options.signInError || null }; },
      async signOut(settings) { calls.push(['signOut', settings]); currentUser = null; return { error: null }; },
      async updateUser(input) { calls.push(['updateUser', input]); return { error: null }; },
      async resetPasswordForEmail(email, input) { calls.push(['reset', email, input]); return { error: options.resetError || null }; }
    },
    from(table) { calls.push(['from', table]); return query; },
    async rpc(name, args) {
      calls.push(args === undefined ? ['rpc', name] : ['rpc', name, args]);
      if (name === 'portal_has_access') return options.permission || { data: true, error: null };
      if (name === 'portal_is_admin') return options.centralPermission || { data: false, error: null };
      if (name === 'sks_qr_panel' && args?.op === 'access') {
        return options.qrAccess || { data: { enabled: false }, error: null };
      }
      if (name === 'portal_admin_list_instructors') return options.centralList || { data: [], error: null };
      if (name === 'portal_admin_list_courses') return options.courseCentralList || { data: [], error: null };
      if (name === 'portal_admin_exam_overview') return { data: { mode: 'pilot', items: [] }, error: null };
      if (name === 'portal_admin_create_exam_invitation') return { data: { status: 'pilot' }, error: null };
      if (name === 'portal_admin_pilot_attempt') return { data: { status: 'ready' }, error: null };
      if (name === 'portal_admin_list_exam_invitations') return options.examInvitationList || { data: [], error: null };
      if (name === 'portal_admin_resend_exam_invitation') return options.examResend || { data: true, error: null };
      throw new Error('Unexpected RPC: ' + name);
    }
  };
  const env = {
    location: { href: 'https://example.test/project/konto.html' },
    Date: { now: () => time },
    localStorage: {
      getItem(key) { return storage.get(key) || null; },
      setItem(key, value) { storage.set(key, value); },
      removeItem(key) { storage.delete(key); }
    },
    document: { addEventListener(name, callback) { listeners.set(name, callback); } },
    CustomEvent: class { constructor(type, settings) { this.type = type; this.detail = settings.detail; } },
    dispatchEvent(event) { events.push(event); },
    addEventListener(name, callback) { listeners.set(name, callback); },
    setTimeout(callback, delay) { const id = nextTimerId++; timers.set(id, { at: time + delay, callback }); return id; },
    clearTimeout(id) { timers.delete(id); },
    supabase: { createClient(url, key, settings) { calls.push(['createClient', url, key, settings]); return client; } }
  };
  function advance(milliseconds) {
    const end = time + milliseconds;
    while (true) {
      const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      time = due[1].at;
      timers.delete(due[0]);
      due[1].callback();
    }
    time = end;
  }
  return { auth: createAuth(env, options.config || config), calls, events, profile, client, storage, advance,
    jump(milliseconds) { time += milliseconds; },
    fire(name, detail = {}) { listeners.get(name)?.(detail); } };
}

test('missing, foreign or privileged configuration never loads an SDK or creates a client', async () => {
  for (const bad of [{}, { ...config, supabaseUrl: 'https://attacker.test' }, { ...config, publishableKey: 'sb_secret_private' }, { ...config, publishableKey: 'eyJlegacyJWT' }]) {
    const { auth, calls } = harness({ config: bad });
    assert.equal(auth.isConfigured(), false);
    assert.equal((await auth.init()).mode, 'disabled');
    await assert.rejects(auth.signIn('x', 'x'), /nie zostało/);
    assert.deepEqual(calls, []);
  }
});

test('verified session and explicit server permission activate only the own profile', async () => {
  const { auth, calls } = harness();
  assert.equal((await auth.init()).mode, 'active');
  assert.deepEqual(calls.find(c => c[0] === 'eq'), ['eq', 'user_id', 'user-a']);
  assert.deepEqual(calls.find(c => c[0] === 'rpc'), ['rpc', 'portal_has_access']);
  assert.ok(calls.some(c => c[0] === 'getUser'));
});

test('the server can enable surveys for an instructor without granting administrative rights', async () => {
  const { auth, calls } = harness({ qrAccess: { data: { enabled: true }, error: null } });
  const state = await auth.init();
  assert.equal(state.isAdmin, false);
  assert.equal(state.qrEnabled, true);
  assert.equal(auth.setInstructorView(true), false);
  await assert.rejects(auth.qrCall('central'));
  assert.equal(calls.some(c => c[2]?.op === 'central'), false);
  await auth.signOut();
  assert.equal(auth.getState().qrEnabled, false);
  await assert.rejects(auth.qrCall('load'));
});

test('missing survey access or an inactive profile keeps the survey closed', async () => {
  for (const options of [
    { qrAccess: {data: {enabled: 'true'}, error: null} },
    { qrAccess: {data: {enabled: true}, error: new Error('offline')} },
    { permission: {data: false, error: null}, qrAccess: {data: {enabled: true}, error: null} },
    { guest: true, qrAccess: {data: {enabled: true}, error: null} }
  ]) {
    const { auth } = harness(options);
    assert.equal((await auth.init()).qrEnabled, false);
    await assert.rejects(auth.qrCall('load'));
  }
});

test('missing or invalid session stays guest without querying profiles', async () => {
  for (const options of [{ guest: true }, { getUser: async () => ({ data: { user: null }, error: new Error('invalid session') }) }]) {
    const { auth, calls } = harness(options);
    assert.equal((await auth.init()).mode, 'guest');
    assert.equal(calls.some(c => c[0] === 'from'), false);
  }
});

test('denied, expired or revoked server permission never grants access', async () => {
  for (const permission of [false, null, 'true', 1]) {
    const { auth } = harness({ permission: { data: permission, error: null } });
    assert.equal((await auth.init()).mode, 'blocked');
  }
});

test('a missing profile cannot activate even if the permission response is true', async () => {
  const { auth } = harness({ profileResult: { data: null, error: null } });
  assert.equal((await auth.init()).mode, 'blocked');
});

test('profile or permission failures fail closed and discard previous access', async () => {
  for (const options of [
    { profileResult: { data: null, error: new Error('db offline') } },
    { permission: { data: null, error: new Error('rpc offline') } },
    { getUser: async () => { throw new Error('network offline'); } }
  ]) {
    const { auth } = harness(options);
    assert.equal((await auth.init()).mode, 'unavailable');
    assert.equal(auth.getState().profile, null);
  }
});

test('callers cannot change the stored permission snapshot', async () => {
  const { auth } = harness();
  await auth.init();
  const state = auth.getState();
  state.mode = 'blocked'; state.profile.instructor_id = 'changed';
  assert.equal(auth.getState().mode, 'active');
  assert.equal(auth.getState().profile.instructor_id, 'SKS-I-2026-001');
});

test('an in-flight refresh cannot restore access after sign-out', async () => {
  const { auth, client } = harness();
  await auth.init();
  let resolveUser;
  client.auth.getUser = () => new Promise(resolve => { resolveUser = resolve; });
  const pending = auth.refresh();
  await auth.signOut();
  resolveUser({ data: { user: { id: 'user-a', email: 'stale@example.test' } }, error: null });
  await pending;
  assert.equal(auth.getState().mode, 'guest');
  assert.equal(auth.getState().profile, null);
});

test('a token refresh does not count as activity; warning comes at 55 minutes and logout at 60', async () => {
  const h = harness({ now: 1000000000000 });
  await h.auth.init();
  h.advance(55 * 60 * 1000);
  assert.equal(h.auth.getSessionTiming().warning, true);
  assert.equal(h.auth.getSessionTiming().reason, 'idle');
  assert.equal(h.auth.getState().mode, 'active');
  await h.auth.refresh();
  h.advance(5 * 60 * 1000);
  await Promise.resolve();
  assert.equal(h.auth.getState().mode, 'guest');
  assert.deepEqual(h.calls.find(call => call[0] === 'signOut'), ['signOut', { scope: 'local' }]);
  assert.ok(h.events.some(event => event.type === 'sk:session-timing' && event.detail?.warning === true));
});

test('real activity extends the idle limit, but not the 24-hour maximum', async () => {
  const h = harness({ now: 1000000000000 });
  await h.auth.init();
  h.advance(55 * 60 * 1000);
  assert.equal(h.auth.getSessionTiming().warning, true);
  assert.equal(h.auth.extendSession(), true);
  assert.equal(h.auth.getSessionTiming().warning, false);
  for (let i = 0; i < 27; i++) {
    h.advance(50 * 60 * 1000);
    h.fire('pointerdown');
    assert.equal(h.auth.getState().mode, 'active');
  }
  h.advance(30 * 60 * 1000);
  assert.equal(h.auth.getSessionTiming().reason, 'maximum');
  assert.equal(h.auth.getSessionTiming().warning, true);
  assert.equal(h.auth.extendSession(), false);
  h.advance(5 * 60 * 1000);
  await Promise.resolve();
  assert.equal(h.auth.getState().mode, 'guest');
});

test('reopening after an idle timeout signs out before private profile queries', async () => {
  const storage = new Map();
  await harness({ now: 1000000000000, storage }).auth.init();
  const reopened = harness({ now: 1000000000000 + 61 * 60 * 1000, storage });
  assert.equal((await reopened.auth.init()).mode, 'guest');
  assert.equal(reopened.calls.some(call => call[0] === 'from'), false);
  assert.deepEqual(reopened.calls.find(call => call[0] === 'signOut'), ['signOut', { scope: 'local' }]);
});

test('returning to a background tab checks elapsed time even if its timers were paused', async () => {
  const h = harness({ now: 1000000000000 });
  await h.auth.init();
  h.jump(61 * 60 * 1000);
  h.fire('visibilitychange');
  await Promise.resolve();
  assert.equal(h.auth.getState().mode, 'guest');
  assert.ok(h.calls.some(call => call[0] === 'signOut'));
});

test('password setup requires fifteen characters and a verified invitation session', async () => {
  const { auth, calls } = harness({ guest: true });
  await assert.rejects(auth.setPassword('short'), /15/);
  await assert.rejects(auth.setPassword('x'.repeat(14)), /15/);
  await assert.rejects(auth.setPassword('😀'.repeat(14)), /15/);
  const boundary = harness();
  await boundary.auth.setPassword('x'.repeat(15));
  assert.equal(boundary.calls.filter(c=>c[0]==='updateUser').length,1);
  await assert.rejects(auth.setPassword('long-enough-test-password'), /Zaproszenie wygasło/);
  assert.equal(calls.some(c => c[0] === 'updateUser'), false);
  const valid = harness();
  await valid.auth.setPassword('long-enough-test-password');
  assert.deepEqual(valid.calls.find(c => c[0] === 'updateUser'), ['updateUser', { password: 'long-enough-test-password' }]);
});

test('sign-in forwards CAPTCHA and returns a generic credentials error', async () => {
  const { auth, calls } = harness({ signInError: { message: 'account exists, blocked' } });
  await assert.rejects(auth.signIn(' instructor@example.test ', 'password', 'captcha-token'), /Sprawdź dane/);
  const input = calls.find(c => c[0] === 'signIn')[1];
  assert.equal(input.email, 'instructor@example.test');
  assert.equal(input.options.captchaToken, 'captcha-token');
});

test('password reset returns to the account page and uses the CAPTCHA token', async () => {
  const { auth, calls } = harness();
  await auth.resetPassword(' instructor@example.test ', 'captcha-token');
  assert.deepEqual(calls.find(c => c[0] === 'reset'), ['reset', 'instructor@example.test', { redirectTo: 'https://example.test/project/konto.html', captchaToken: 'captcha-token' }]);
});

test('password reset reports only the remaining wait, never raw Auth diagnostics', async () => {
  for (const [resetError, seconds] of [
    [{ status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 8 seconds.' }, 8],
    [{ status: 429, message: 'Try again in 1 second.' }, 1],
    [{ status: 429, message: 'Rate limit exceeded' }, undefined],
    [{ status: 500, message: 'SMTP failed after 20 seconds' }, undefined]
  ]) {
    const { auth } = harness({ guest: true, resetError });
    await assert.rejects(auth.resetPassword('example@example.test'), error => {
      assert.equal(error.retryAfterSeconds, seconds);
      assert.doesNotMatch(error.message, /SMTP|security purposes|Try again|Rate limit/);
      return true;
    });
  }
});

test('the browser exposes no signup or privileged administration method', () => {
  const { auth } = harness();
  assert.equal(auth.signUp, undefined);
  assert.equal(auth.admin, undefined);
  assert.equal(Object.isFrozen(auth), true);
});


test('only an administrator can read or queue email for existing exam invitations', async () => {
  const id = '77095af8-ba67-46ef-a652-67d54dcfb43e';
  const ordinary = harness();
  await ordinary.auth.init();
  await assert.rejects(ordinary.auth.listCentralExamInvitations(), /Brak uprawnień/);
  await assert.rejects(ordinary.auth.resendExamInvitation(id), /Brak uprawnień/);
  assert.equal(ordinary.calls.some(call => call[1]?.startsWith?.('portal_admin_')), false);

  const admin = harness({ centralPermission: { data: true, error: null }, examResend: { data: false, error: null } });
  await admin.auth.init();
  assert.deepEqual(await admin.auth.listCentralExamInvitations(' test@example.test '), []);
  await assert.rejects(admin.auth.resendExamInvitation('bad-id'), /Nieprawidłowe zaproszenie/);
  assert.equal(await admin.auth.resendExamInvitation(id), false);
  assert.deepEqual(admin.calls.filter(call => call[1]?.startsWith?.('portal_admin_')), [
    ['rpc', 'portal_admin_list_exam_invitations', { p_email: 'test@example.test' }],
    ['rpc', 'portal_admin_resend_exam_invitation', { p_id: id }]
  ]);
});

test('ordinary instructor never receives the Central SKS role', async () => {
  const { auth, calls } = harness();
  const state = await auth.init();
  assert.equal(state.mode, 'active');
  assert.equal(state.isAdmin, false);
  await assert.rejects(auth.listCentralInstructors(), /Brak uprawnień/);
  assert.equal(calls.some(c => c[0] === 'rpc' && c[1] === 'portal_admin_list_instructors'), false);
});

test('only a verified positive server role enables the Central SKS register', async () => {
  const rows = [{ instructor_id: 'SKS-I-2026-001', display_name: 'Test', email: 'instructor@example.test',
    enabled: true, valid_until: '2029-11-23', created_at: '2026-11-23T18:00:00Z', status: 'active' }];
  const { auth, calls } = harness({
    centralPermission: { data: true, error: null },
    centralList: { data: rows, error: null }
  });
  assert.equal((await auth.init()).isAdmin, true);
  assert.deepEqual(await auth.listCentralInstructors(), rows);
  assert.ok(calls.some(c => c[0] === 'rpc' && c[1] === 'portal_admin_list_instructors'));
  await auth.signOut();
  assert.equal(auth.getState().isAdmin, false);
  await assert.rejects(auth.listCentralInstructors(), /Brak uprawnień/);
});

test('Central SKS role failure does not break instructor login and fails closed', async () => {
  const { auth } = harness({ centralPermission: { data: null, error: new Error('migration pending') } });
  const state = await auth.init();
  assert.equal(state.mode, 'active');
  assert.equal(state.isAdmin, false);
});

test('Central SKS register failures never return a fictitious list', async () => {
  const { auth } = harness({
    centralPermission: { data: true, error: null },
    centralList: { data: null, error: new Error('database offline') }
  });
  await auth.init();
  await assert.rejects(auth.listCentralInstructors(), /Nie udało się pobrać rejestru/);
});

test('active instructors can list private materials, not arbitrary Storage files', async () => {
  const { auth, calls } = harness({ materialList: { data: [
    { name: 'SK-01_Preambula_SKS_1.0.pdf' }, { name: 'random-file.html' }
  ], error: null } });
  await auth.init();
  const files = await auth.listInstructorMaterials();
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'SK-01_Preambula_SKS_1.0.pdf');
  assert.ok(calls.some(c => c[0] === 'storage' && c[1] === 'instructor-materials'));
});

test('private document links are short-lived and require authenticated access', async () => {
  const { auth, calls } = harness();
  await auth.init();
  assert.equal(await auth.getInstructorMaterialUrl('SK-02_Karta_programu_SKS_1.0.pdf'),
    'https://example.test/signed-pdf');
  assert.ok(calls.some(c => c[0] === 'signedUrl' && c[2] === 60));
  await assert.rejects(auth.getInstructorMaterialUrl('../../unsafe.pdf'), /Nieprawidłowy/);
  await auth.signOut();
  await assert.rejects(auth.getInstructorMaterialUrl('SK-01_Preambula_SKS_1.0.pdf'), /Brak aktywnego/);
  await assert.rejects(auth.listInstructorMaterials(), /Brak aktywnego/);
});

test('only central administrator can upload PDF files to private materials', async () => {
  const file = { name: 'SK-03_Standard_szkoleniowy_SKS_1.0.pdf', type: 'application/pdf', size: 12345 };
  const instructor = harness();
  await instructor.auth.init();
  await assert.rejects(instructor.auth.uploadInstructorMaterials([file]), /Centrali SKS/);
  assert.equal(instructor.calls.some(c => c[0] === 'upload'), false);
  const central = harness({ centralPermission: { data: true, error: null } });
  await central.auth.init();
  assert.deepEqual(await central.auth.uploadInstructorMaterials([file]), [file.name]);
  assert.ok(central.calls.some(c => c[0] === 'upload' && c[1] === file.name &&
    c[3].upsert === true && c[3].contentType === 'application/pdf'));
});

test('admin upload rejects unsupported filenames and oversized files before sending', async () => {
  const { auth, calls } = harness({ centralPermission: { data: true, error: null } });
  await auth.init();
  for (const file of [
    { name: 'folder\\SK-01_bad.pdf', type: 'application/pdf', size: 1000 },
    { name: '../SK-01_bad.pdf', type: 'application/pdf', size: 1000 },
    { name: 'SK-01_bad.html', type: 'text/html', size: 1000 },
    { name: 'SK-01_bad.pdf', type: 'application/pdf', size: 100 * 1024 * 1024 + 1 },
    { name: 'SK-01_bad.pdf', type: 'text/html', size: 1000 }
  ]) await assert.rejects(auth.uploadInstructorMaterials([file]), /Nieobsługiwany format lub rozmiar/);
  assert.equal(calls.some(c => c[0] === 'upload'), false);
});

test('the 50-page instructor bundle fits the live 100 MiB limit and stays private', async () => {
  const name = 'SKS_Komplet_1.0.pdf';
  const file = { name, type: 'application/pdf', size: 11854049 };
  const { auth, calls } = harness({ centralPermission: { data: true, error: null } });
  await auth.init();
  assert.deepEqual(await auth.uploadInstructorMaterials([file]), [name]);
  assert.ok(calls.some(c => c[0] === 'storage' && c[1] === 'instructor-materials'));
  assert.ok(calls.some(c => c[0] === 'upload' && c[1] === name && c[3].contentType === 'application/pdf'));
});

test('private material API errors cannot show fictitious available documents', async () => {
  const { auth } = harness({ materialList: { data: null, error: new Error('Storage is offline') } });
  await auth.init();
  await assert.rejects(auth.listInstructorMaterials(), /Nie udało się pobrać/);
});

test('instructor inserts only date, location, number and optional notes without selecting owner', async () => {
  const { auth, calls } = harness();
  await auth.init();
  await auth.addInstructorCourse({training_date:'2026-12-16',location_name:'  Kraków  ',
    participant_count:14,notes:'  dla OSP  ',instructor_user_id:'another-user'});
  const call = calls.find(c => c[0] === 'insert');
  assert.ok(call);
  assert.deepEqual(call[1], { training_date:'2026-12-16', location_name:'Kraków',
    participant_count:14, notes:'dla OSP' });
  assert.ok(calls.some(c => c[0] === 'from' && c[1] === 'sk_courses'));
});

test('revoked instructor cannot create a course record even as Central SKS admin', async () => {
  const { auth, calls } = harness({
    permission:{ data:false,error:null },
    centralPermission:{ data:true,error:null }
  });
  await auth.init();
  await assert.rejects(auth.addInstructorCourse({training_date:'2026-12-16',
    location_name:'Kraków',participant_count:5}),/aktywnej autoryzacji/);
  assert.equal(calls.some(c => c[0] === 'insert'), false);
});

test('invalid course data are rejected locally', async () => {
  const { auth, calls } = harness();
  await auth.init();
  const base = {training_date:'2026-12-16',location_name:'Kraków',participant_count:12,notes:''};
  for (const payload of [
    {...base,training_date:'2026-02-31'},
    {...base,training_date:'invalid'},
    {...base,location_name:' '},
    {...base,participant_count:0},
    {...base,participant_count:1001},
    {...base,participant_count:1.1},
    {...base,notes:'x'.repeat(1001)}
  ]) await assert.rejects(auth.addInstructorCourse(payload));
  assert.equal(calls.some(c => c[0] === 'insert'), false);
});

test('personal course listing filters by verified session user even for Central SKS admin', async () => {
  const rows = [{id:'abc',training_date:'2026-12-16',location_name:'Kraków',
    participant_count:12,notes:''}];
  const { auth, calls } = harness({centralPermission:{data:true,error:null},
    courseList:{data:rows,error:null}});
  await auth.init();
  assert.deepEqual(await auth.listMyCourses(), rows);
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'instructor_user_id' && c[2] === 'user-a'));
  assert.ok(calls.some(c => c[0] === 'limit' && c[1] === 200));
});

test('only Central SKS admin can load the complete course register', async () => {
  const ordinary = harness();
  await ordinary.auth.init();
  await assert.rejects(ordinary.auth.listCentralCourses(),/Brak uprawnień/);
  assert.equal(ordinary.calls.some(c => c[0] === 'rpc' && c[1] === 'portal_admin_list_courses'), false);
  const data = [{instructor_id:'SKS-I-2026-001',display_name:'Test',participant_count:12}];
  const admin = harness({centralPermission:{data:true,error:null},
    courseCentralList:{data,error:null}});
  await admin.auth.init();
  assert.deepEqual(await admin.auth.listCentralCourses(), data);
  assert.ok(admin.calls.some(c => c[0] === 'rpc' && c[1] === 'portal_admin_list_courses'));
});

test('failed course queries do not invent saved records', async () => {
  const { auth } = harness({courseList:{data:null,error:new Error('offline')},
    courseInsert:{data:null,error:new Error('offline')}});
  await auth.init();
  await assert.rejects(auth.listMyCourses(),/Nie udało się pobrać/);
  await assert.rejects(auth.addInstructorCourse({training_date:'2026-12-16',
    location_name:'Kraków',participant_count:12}),/Nie udało się zapisać/);
});

test('instructor may update only own identified course and four editable fields', async () => {
  const id = '3a021c91-3541-4f6f-9b7f-16934d6f5d09';
  const { auth, calls } = harness();
  await auth.init();
  await auth.updateInstructorCourse(id, {
    training_date: '2026-11-23', location_name: '  Kraków  ',
    participant_count: 18, notes: '  zmiana liczby  ', instructor_user_id: 'hacker'
  });
  assert.deepEqual(calls.find(c => c[0] === 'update'), ['update', {
    training_date: '2026-11-23', location_name: 'Kraków',
    participant_count: 18, notes: 'zmiana liczby'
  }]);
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'id' && c[2] === id));
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'instructor_user_id' && c[2] === 'user-a'));
  assert.ok(calls.some(c => c[0] === 'select' && c[1] === 'id'));
});

test('instructor can delete only own course with explicit id and verified account', async () => {
  const id = '4f24321b-accb-4dfe-bf5a-1fdfc1a6f49e';
  const { auth, calls } = harness();
  await auth.init();
  assert.equal(await auth.deleteInstructorCourse(id), true);
  assert.ok(calls.some(c => c[0] === 'delete'));
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'id' && c[2] === id));
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'instructor_user_id' && c[2] === 'user-a'));
});

test('invalid edit and delete ids cannot reach Supabase mutations', async () => {
  const { auth, calls } = harness();
  await auth.init();
  for (const id of ['invalid', '../id', '', '1']) {
    await assert.rejects(auth.updateInstructorCourse(id, {training_date:'2026-11-23',location_name:'Kraków',participant_count:1}), /identyfikator/);
    await assert.rejects(auth.deleteInstructorCourse(id), /identyfikator/);
  }
  assert.equal(calls.some(c => c[0] === 'update' || c[0] === 'delete'), false);
});

test('blocked accounts cannot edit or delete even if admin role is set', async () => {
  const { auth, calls } = harness({
    permission: {data:false,error:null},
    centralPermission: {data:true,error:null}
  });
  await auth.init();
  const id = '3a021c91-3541-4f6f-9b7f-16934d6f5d09';
  await assert.rejects(auth.updateInstructorCourse(id, {training_date:'2026-11-23',location_name:'Kraków',participant_count:1}), /aktywnej autoryzacji/);
  await assert.rejects(auth.deleteInstructorCourse(id), /aktywnej autoryzacji/);
  assert.equal(calls.some(c => c[0] === 'update' || c[0] === 'delete'), false);
});

test('no affected row or RLS error never reports successful update or deletion', async () => {
  const id = '3a021c91-3541-4f6f-9b7f-16934d6f5d09';
  const denied = harness({
    courseUpdate:{data:null,error:null},
    courseDelete:{data:null,error:null}
  });
  await denied.auth.init();
  await assert.rejects(denied.auth.updateInstructorCourse(id, {training_date:'2026-11-23',location_name:'Kraków',participant_count:1}), /Nie znaleziono/);
  await assert.rejects(denied.auth.deleteInstructorCourse(id), /Nie znaleziono/);
  const errors = harness({courseUpdate:{data:null,error:new Error('RLS')}});
  await errors.auth.init();
  await assert.rejects(errors.auth.updateInstructorCourse(id, {training_date:'2026-11-23',location_name:'Kraków',participant_count:1}), /Nie udało się zapisać zmian/);
});

test('course modifications are rejected if auth user session no longer verifies', async () => {
  const id = '3a021c91-3541-4f6f-9b7f-16934d6f5d09';
  const { auth, calls } = harness({getUser: async () => ({ data: {user:null},error:null })});
  await auth.init();
  // An authenticated user is necessary for mode=active; test session loss after init.
  // Here init will become guest, and mutations must not be issued.
  await assert.rejects(auth.deleteInstructorCourse(id));
  assert.equal(calls.some(c => c[0] === 'delete'), false);
});


test('only the central account can use the private exam controls', async () => {
  const id = '77095af8-ba67-46ef-a652-67d54dcfb43e';
  const ordinary = harness();
  await ordinary.auth.init();
  await assert.rejects(ordinary.auth.examOverview(), /Brak uprawnień/);
  await assert.rejects(ordinary.auth.inviteToExam('test@example.test',1,'cash',id), /Brak uprawnień/);
  await assert.rejects(ordinary.auth.pilotAttempt(id,'open',{},0,null), /Brak uprawnień/);
  assert.equal(ordinary.calls.some(c => c[1]?.startsWith?.('portal_admin_')), false);
  const admin = harness({ centralPermission: { data: true, error: null } });
  await admin.auth.init();
  assert.equal((await admin.auth.examOverview()).mode, 'pilot');
  await assert.rejects(admin.auth.inviteToExam('bad',1,'waiver',id), /Nieprawidłowe/);
  await assert.rejects(admin.auth.inviteToExam('test@example.test',2,'cash',id), /Nieprawidłowe/);
  await assert.rejects(admin.auth.inviteToExam('test@example.test',1,'stripe',id), /Nieprawidłowe/);
  assert.equal((await admin.auth.inviteToExam(' Test@example.test ',1,'waiver',id)).status, 'pilot');
  assert.equal((await admin.auth.pilotAttempt(id,'open',{},0,null)).status, 'ready');
  assert.deepEqual(admin.calls.filter(c => c[1]?.startsWith?.('portal_admin_')), [
    ['rpc', 'portal_admin_exam_overview', { p_email: '' }],
    ['rpc', 'portal_admin_create_exam_invitation', { p_email: 'test@example.test', p_years: 1, p_source: 'waiver', p_request: id }],
    ['rpc', 'portal_admin_pilot_attempt', { p_id: id, p_action: 'open', p_answers: {}, p_revision: 0, p_editor_id: null }]
  ]);
});

test('initial session event cannot displace the verified admin during pilot startup', async () => {
  let confirm, emit;
  const pending = new Promise(resolve => { confirm = resolve; });
  const admin = harness({ centralPermission:{ data:true, error:null },
    getUser: () => pending, onAuthSubscription: handler => { emit = handler; } });
  const opening = admin.auth.pilotAttempt('77095af8-ba67-46ef-a652-67d54dcfb43e','open',{},0,null);
  await new Promise(resolve => setImmediate(resolve));
  emit('INITIAL_SESSION');
  admin.advance(1);
  confirm({data:{user:{id:'user-a',email:'admin@example.test'}},error:null});
  assert.equal((await opening).status, 'ready');
  assert.equal(admin.calls.filter(c=>c[0]==='getUser').length,1);
});

test('instructor desk is invisible and fails closed for ordinary accounts', async () => {
  const {auth, calls} = harness();
  await auth.init();
  await assert.rejects(auth.instructorDesk(),/Centrali/);
  await assert.rejects(auth.correctInstructor({},'Adam','Test',''),/Centrali/);
  await assert.rejects(auth.setInstructorReview({},'decline'),/Centrali/);
  await assert.rejects(auth.instructorActivation(null),/Centrali/);
  assert.equal(calls.some(c=>c[0]==='rpc' && c[1].startsWith('portal_admin_')),false);
});
test('admin separates corrections, declines, invitation and renewal from permissions', async () => {
  const {auth,client} = harness({centralPermission:{data:true,error:null}});
  await auth.init();
  const calls=[];
  client.rpc=async(name,args)=>{calls.push([name,args]);return {data:{status:'saved'}};};
  client.functions={invoke:async(name,opts)=>{calls.push([name,opts.body]);return {data:{status:'ready'}};}};
  const item={id:'exam',email:'example@example.test',version:'new',stamp:'rev',instructor_id:'SKS-I-test',
    enabled:false,valid_until:'2099-12-31',contact:'wrong@example.test',isAdmin:true};
  await auth.correctInstructor(item,'Ala','Nowak','info@example.test');
  assert.deepEqual(calls.pop(),['portal_admin_correct_instructor',{p_id:'SKS-I-test',p_stamp:'rev',
    p_first:'Ala',p_last:'Nowak',p_contact:'info@example.test'}]);
  await assert.rejects(auth.setInstructorReview(item,'invite'));
  await auth.instructorActivation(null);
  assert.deepEqual(calls.pop(),['sks-instruktorzy',{action:'check'}]);
  for (const confirmed of [false,true]) {
    await auth.instructorActivation({...item,confirmed},'Ala','Nowak');
    assert.deepEqual(calls.pop(),['sks-instruktorzy',{exam:item.id,email:item.email,first:'Ala',last:'Nowak',
      action:confirmed?'activate':'invite',version:'new'}]);
  }
});

test('credentials are restricted to active profiles, status and history to the owner', async()=>{
  const {auth,calls} = harness({permission:{data:false,error:null}});
  await auth.init();
  await assert.rejects(auth.myCredential(), /autoryzacji/);
  await assert.rejects(auth.changeCredential({},'resume','nieuprawnione'), /uprawnień/);
  await assert.rejects(auth.credentialHistory('SKS-I-test'), /uprawnień/);
  await assert.rejects(auth.instructorDesk(), /uprawnień/);
  assert.equal(calls.some(c=>c[0]==='rpc'&&c[1].includes('credential')),false);
});
test('issuer-only fallback is limited to an explicitly missing credential RPC', async()=>{
  const {auth,client} = harness({centralPermission:{data:true,error:null}});
  await auth.init();
  client.rpc=async name=>name==='portal_admin_instructor_desk'?
    {data:{profiles:[],cases:[]}}:{error:{code:'PGRST202'}};
  assert.deepEqual(await auth.myCredential(),{legacy:true});
  assert.deepEqual(await auth.instructorDesk(),{profiles:[],cases:[]});
  client.rpc=async()=>({error:{code:'42501'}});
  await assert.rejects(auth.myCredential(), /potwierdzić/);
  await assert.rejects(auth.instructorDesk(), /rejestru/);
});
test('status updates send the decision, ID, reason and version, never an expiry, e-mail or QR',async()=>{
  const {auth,client}=harness({centralPermission:{data:true,error:null}});
  await auth.init();
  const calls=[];
  client.rpc=async (fn,p)=>{calls.push({fn,p});return {data:{status:'saved'}}};
  const row={instructor_id:'demo',stamp:'version',valid_until:'2031-02-02',email:'fixture@example.test',code:'x'};
  await assert.rejects(auth.changeCredential(row,'activate','test'));
  for(const action of ['suspend','revoke','resume']) {
    await auth.changeCredential(row,action,'test');
    assert.deepEqual(calls.shift(),{fn:'portal_admin_set_credential',
      p:{p_id:'demo',p_stamp:'version',p_action:action,p_reason:'test'}});
  }
});

test('qualification writes use the verified account and never accept identity or licence fields', async () => {
  const {auth,client} = harness();
  await auth.init();
  const calls = [];
  let data = null, error = null;
  client.from = table => {
    assert.equal(table,'sks_instructor_qualifications');
    const chain = {async maybeSingle(){ return {data,error}; }};
    for (const action of ['select','eq','insert','update','delete']) {
      chain[action] = (...args) => { calls.push([action,...args]); return chain; };
    }
    return chain;
  };
  assert.equal(await auth.myQualification(),null);
  assert.deepEqual(calls.splice(0),[['select','kind,custom_label'],['eq','user_id','user-a']]);
  data = {kind:'Inne',custom_label:'Lekarz SOR'};
  assert.equal((await auth.saveMyQualification(null,{kind:'Inne',custom_label:'  Lekarz SOR ',user_id:'foreign',enabled:true})).status,'saved');
  assert.deepEqual(calls[0],['insert',{...data,user_id:'user-a'}]);
  calls.length=0;
  const previous = data;
  data = {kind:'Pielęgniarka',custom_label:null};
  await auth.saveMyQualification(previous,{kind:'Pielęgniarka',custom_label:'old label'});
  assert.deepEqual(calls.splice(0),[['update',data],['eq','user_id','user-a'],['eq','kind','Inne'],
    ['eq','custom_label','Lekarz SOR'],['select','kind,custom_label']]);
  assert.equal((await auth.saveMyQualification(data,null)).kind,null);
  assert.deepEqual(calls.splice(0),[['delete'],['eq','user_id','user-a'],['eq','kind','Pielęgniarka'],['select','kind,custom_label']]);
  data=null;
  assert.equal((await auth.saveMyQualification(previous,{kind:'Ratownik KPP'})).status,'stale');
  error={code:'23505'};
  assert.equal((await auth.saveMyQualification(null,{kind:'Pielęgniarz'})).status,'stale');
  error={code:'42501'};
  await assert.rejects(auth.saveMyQualification(null,{kind:'Ratownik KPP'}));
  await assert.rejects(auth.myQualification());
  await assert.rejects(auth.setInstructorQualification({instructor_id:'other'},null,{kind:'Pielęgniarz'}),/Centrali/);
  client.auth.getUser = async()=>({data:{user:{id:'another'}}});
  await assert.rejects(auth.saveMyQualification(null,{kind:'Ratownik KPP'}),/konto/);
});

test('blocked, signed-out and malformed qualification writes stop before accessing the table', async()=>{
  for (const options of [{guest:true},{permission:{data:false,error:null}}]) {
    const {auth,calls} = harness(options);
    await auth.init();
    await assert.rejects(auth.myQualification());
    await assert.rejects(auth.saveMyQualification(null,{kind:'Pielęgniarz'}));
    assert.ok(!calls.some(c=>c[1]==='sks_instructor_qualifications'));
  }
  const {auth,calls}=harness();
  await auth.init();
  for (const custom_label of ['', ' ', '012', 'A'.repeat(101), '<html>', 'A\tB']) {
    await assert.rejects(auth.saveMyQualification(null,{kind:'Inne',custom_label}),/kwalifikacji/);
  }
  await assert.rejects(auth.saveMyQualification(null,{kind:'Unknown'}),/kwalifikacji/);
  assert.ok(!calls.some(c=>c[1]==='sks_instructor_qualifications'));
});

test('admin qualification correction sends only ID, stamp, original and new qualification', async()=>{
  const {auth,client}=harness({centralPermission:{data:true,error:null}});
  await auth.init();
  const original={kind:'Ratownik KPP',custom_label:null};
  const calls=[];
  client.rpc=async (fn,p)=>{calls.push({fn,p});return {data:{status:'saved'}};};
  await auth.setInstructorQualification({instructor_id:'SKS-I-test',stamp:'version',enabled:true},
    original,{kind:'Inne',custom_label:'  Technik  ',valid_until:'2099-01-01'});
  assert.deepEqual(calls,[{fn:'portal_admin_set_qualification',
    p:{p_id:'SKS-I-test',p_stamp:'version',p_previous:original,p_kind:'Inne',p_custom_label:'Technik'}}]);
});
