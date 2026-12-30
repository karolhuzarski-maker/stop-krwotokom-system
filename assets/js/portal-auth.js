/* Invite-only access. The server and RLS enforce permissions, not this UI. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.SKAuth = factory(root, root.SK_PORTAL_CONFIG || {});
})(typeof window !== 'undefined' ? window : globalThis, function createPortalAuth(env, config) {
  'use strict';
  const sdkUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.supabaseUrl || '') &&
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey || '');
  const timingKey = 'sks-instructor-session-timing-v1';
  const idleMs = 60 * 60 * 1000;
  const maximumMs = 24 * 60 * 60 * 1000;
  const warningMs = 5 * 60 * 1000;
  let client, initialization, revision = 0;
  let activeUserId = null, timingMemory = null, timingTimer = null, expiring = false;
  let state = { mode: configured ? 'guest' : 'disabled', email: '', profile: null, isAdmin: false };
  // A tab-local view preference. Only the server determines the two permissions.
  let instructorOwner = null, viewRevision = 0;
  const dualAccess = () => !!activeUserId && state.isAdmin === true &&
    state.mode === 'active' && !!state.profile?.instructor_id;
  const inInstructorView = () => dualAccess() && instructorOwner === activeUserId;
  const centralAccess = () => state.isAdmin === true && !inInstructorView();
  function setInstructorView(enabled) {
    if (!dualAccess() || typeof enabled !== 'boolean') return false;
    if (enabled !== inInstructorView()) {
      instructorOwner = enabled ? activeUserId : null;
      ++viewRevision;
    }
    return true;
  }
  const snapshot = () => ({
    mode: state.mode, email: state.email, profile: state.profile && { ...state.profile },
    isAdmin: state.isAdmin === true, qrEnabled: state.qrEnabled === true,
    ...(dualAccess() ? { instructorView: inInstructorView() } : {})
  });
  const now = () => (env.Date || Date).now();
  function parseTiming(raw) {
    try {
      const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return value && typeof value.userId === 'string' && value.userId &&
        Number.isFinite(value.startedAt) && value.startedAt > 0 &&
        Number.isFinite(value.lastActivityAt) && value.lastActivityAt >= value.startedAt ? value : null;
    } catch (_) { return null; }
  }
  function readTiming() {
    try { if (env.localStorage) return parseTiming(env.localStorage.getItem(timingKey)); }
    catch (_) {}
    return timingMemory;
  }
  function writeTiming(value) {
    timingMemory = value;
    try { env.localStorage?.setItem(timingKey, JSON.stringify(value)); } catch (_) {}
  }
  function clearTiming() {
    timingMemory = null;
    try { env.localStorage?.removeItem(timingKey); } catch (_) {}
  }
  function stopTimingTimer() {
    if (timingTimer != null) env.clearTimeout?.(timingTimer);
    timingTimer = null;
  }
  function timingStatus(value) {
    const idleEnd = value.lastActivityAt + idleMs;
    const maximumEnd = value.startedAt + maximumMs;
    const remainingMs = Math.min(idleEnd, maximumEnd) - now();
    return { remainingMs: Math.max(0, remainingMs), warning: remainingMs <= warningMs,
      expired: remainingMs <= 0 || now() < value.startedAt || now() < value.lastActivityAt,
      reason: maximumEnd <= idleEnd ? 'maximum' : 'idle' };
  }
  function getSessionTiming() {
    if (!activeUserId || (state.mode !== 'active' && state.mode !== 'blocked')) return null;
    const value = readTiming();
    return value && value.userId === activeUserId ? timingStatus(value) : null;
  }
  function notifyTiming(value) {
    if (env.dispatchEvent && env.CustomEvent) {
      env.dispatchEvent(new env.CustomEvent('sk:session-timing', { detail: value }));
    }
  }
  function scheduleTiming() {
    stopTimingTimer();
    const status = getSessionTiming();
    if (!status) {
      if (activeUserId && (state.mode === 'active' || state.mode === 'blocked')) {
        void expireSession('idle');
      } else notifyTiming(null);
      return;
    }
    if (status.expired) { void expireSession(status.reason); return; }
    notifyTiming(status);
    const next = status.warning ? status.remainingMs : status.remainingMs - warningMs;
    timingTimer = env.setTimeout(() => scheduleTiming(), Math.max(1, Math.min(next, 2147483647)));
  }
  function rememberTiming(userId) {
    let value = readTiming();
    if (!value || value.userId !== userId) {
      value = { userId, startedAt: now(), lastActivityAt: now() };
      writeTiming(value);
    }
    return timingStatus(value);
  }
  function extendSession() {
    const value = readTiming();
    if (!value || value.userId !== activeUserId || !getSessionTiming()) return false;
    const status = timingStatus(value);
    if (status.expired) { void expireSession(status.reason); return false; }
    if (status.reason === 'maximum' && status.warning) return false;
    writeTiming({ ...value, lastActivityAt: now() });
    scheduleTiming();
    return true;
  }
  function recordActivity() {
    const value = readTiming();
    if (!activeUserId || !value || value.userId !== activeUserId) return;
    const status = timingStatus(value);
    if (status.expired) { void expireSession(status.reason); return; }
    if (now() - value.lastActivityAt >= 15000) extendSession();
  }
  function bindTimingEvents() {
    if (!env.document?.addEventListener) return;
    for (const event of ['pointerdown', 'keydown', 'touchstart', 'scroll']) {
      env.document.addEventListener(event, recordActivity, { passive: true });
    }
    env.document.addEventListener('visibilitychange', () => {
      if (!env.document.hidden) scheduleTiming();
    });
    env.addEventListener?.('pageshow', () => scheduleTiming());
    env.addEventListener?.('storage', event => {
      if (event.key !== timingKey) return;
      timingMemory = parseTiming(event.newValue);
      if (activeUserId && !event.newValue) {
        ++revision;
        activeUserId = null;
        stopTimingTimer();
        publish({ mode: 'guest', email: '', profile: null, isAdmin: false });
      }
      scheduleTiming();
    });
  }
  async function expireSession(reason) {
    if (expiring) return snapshot();
    expiring = true;
    try {
      const pending = signOut();
      if (env.dispatchEvent && env.CustomEvent) {
        env.dispatchEvent(new env.CustomEvent('sk:session-expired', { detail: { reason } }));
      }
      return await pending;
    } finally { expiring = false; }
  }
  function publish(next) {
    state = next;
    if (!dualAccess() || activeUserId !== instructorOwner) {
      if (instructorOwner) ++viewRevision;
      instructorOwner = null;
    }
    if (env.dispatchEvent && env.CustomEvent) env.dispatchEvent(new env.CustomEvent('sk:access', { detail: snapshot() }));
    return snapshot();
  }
  function loadScript(url, ready) {
    if (ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = env.document.createElement('script');
      script.src = url;
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.onload = () => ready() ? resolve() : reject(new Error('Usługa kont jest chwilowo niedostępna.'));
      script.onerror = () => { script.remove(); reject(new Error('Nie udało się połączyć z usługą kont.')); };
      env.document.head.appendChild(script);
    });
  }
  // Dostęp do własnych ankiet przyznaje serwer niezależnie od roli Centrali.
  async function qrAvailable(api) {
    if (config.qrPilot === false) return false;
    try {
      const probe = api.rpc('sks_qr_panel',{op:'access',body:{}});
      const result = await (typeof probe.abortSignal==='function' && typeof AbortSignal.timeout==='function'
        ? probe.abortSignal(AbortSignal.timeout(3500)) : probe);
      return !result.error && result.data?.enabled===true;
    } catch { return false; }
  }
  async function qrCall(op,body={}) {
    const owner=activeUserId,version=viewRevision;
    const central=op==='central';
    const valid=()=>owner && activeUserId===owner && version===viewRevision &&
      state.mode==='active' && state.qrEnabled===true &&
      (central ? centralAccess() : (!state.isAdmin || inInstructorView()));
    const check=()=>{if(!valid())throw Error('Zmieniono konto lub widok. Wróć do Przybornika.')};
    if(!['load','list','save','open','pause','resume','close','share','central'].includes(op))throw Error('Niedostępna operacja.');
    check();
    const api=await requireClient();check();
    const result=await api.rpc('sks_qr_panel',{op,body});
    check();
    if(result.error){
      if(result.error.code==='42501'){
        publish({...state,qrEnabled:false});
        throw Error('Brak dostępu do ankiet. Odśwież portal.');
      }
      throw Error(result.error.code==='P0001'?result.error.message:'Nie udało się połączyć. Sprawdź zasięg i spróbuj ponownie.');
    }
    return result.data;
  }
  async function refresh() {
    if (!client) return snapshot();
    const version = ++revision;
    try {
      const storedTiming = readTiming();
      if (storedTiming) {
        const status = timingStatus(storedTiming);
        if (status.expired) return await expireSession(status.reason);
      }
      // getUser verifies the session with Auth; no trust in editable local data.
      const { data, error } = await client.auth.getUser();
      if (version !== revision) return snapshot();
      if (error || !data.user) {
        activeUserId = null;
        clearTiming();
        stopTimingTimer();
        return publish({ mode: 'guest', email: '', profile: null, isAdmin: false });
      }
      const timing = rememberTiming(data.user.id);
      if (timing.expired) return await expireSession(timing.reason);
      const profileResult = await client.from('instructor_access')
        .select('display_name,instructor_id,enabled,valid_until').eq('user_id', data.user.id).maybeSingle();
      const permission = await client.rpc('portal_has_access');
      // The central role is granted in a private database allowlist.
      // If the central migration is not yet installed, normal instructor login still works.
      const centralRole = await client.rpc('portal_is_admin');
      const isAdmin = centralRole.error == null && centralRole.data === true;
      const qrEnabled=permission.data===true && !permission.error && !!profileResult.data?.instructor_id &&
        !profileResult.error && await qrAvailable(client);
      if (version !== revision) return snapshot();
      const latestValue = readTiming();
      if (!latestValue || latestValue.userId !== data.user.id) return await expireSession('idle');
      const latestTiming = timingStatus(latestValue);
      if (latestTiming.expired) return await expireSession(latestTiming.reason);
      if (profileResult.error || permission.error) throw new Error('Nie można potwierdzić uprawnień.');
      activeUserId = data.user.id;
      const result = publish({
        mode: permission.data === true && profileResult.data ? 'active' : 'blocked',
        email: data.user.email || '', profile: profileResult.data || null,
        isAdmin, qrEnabled
      });
      scheduleTiming();
      return result;
    } catch (_) {
      if (version !== revision) return snapshot();
      return publish({ mode: 'unavailable', email: '', profile: null, isAdmin: false });
    }
  }
  async function init() {
    if (!configured) return snapshot();
    if (!initialization) initialization = (async () => {
      await loadScript(sdkUrl, () => Boolean(env.supabase && env.supabase.createClient));
      client = env.supabase.createClient(config.supabaseUrl, config.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'sks-instructor-session' }
      });
      bindTimingEvents();
      client.auth.onAuthStateChange(event => {
        // init() already awaits the first verified profile. A concurrent check
        // here would invalidate that request while a pilot is opening.
        if (event === 'INITIAL_SESSION') return;
        if (event === 'SIGNED_OUT') {
          ++revision;
          activeUserId = null;
          clearTiming();
          stopTimingTimer();
          publish({ mode: 'guest', email: '', profile: null, isAdmin: false });
          notifyTiming(null);
          return;
        }
        // Avoid calling Auth methods while the SDK holds its auth-event lock.
        env.setTimeout(() => { refresh(); }, 0);
      });
      return refresh();
    })().catch(() => {
      publish({ mode: 'unavailable', email: '', profile: null, isAdmin: false });
      throw new Error('Usługa kont jest chwilowo niedostępna. Spróbuj ponownie później.');
    });
    await initialization;
    return snapshot();
  }
  async function requireClient() {
    if (!configured) throw new Error('Logowanie nie zostało jeszcze uruchomione.');
    await init();
    if (!client) throw new Error('Usługa kont jest chwilowo niedostępna.');
    const timing = getSessionTiming();
    if (activeUserId && (!timing || timing.expired)) {
      await expireSession(timing?.reason || 'idle');
      throw new Error('Sesja wygasła. Zaloguj się ponownie.');
    }
    return client;
  }
  async function signIn(email, password, captchaToken) {
    const api = await requireClient();
    const { data, error } = await api.auth.signInWithPassword({
      email: String(email || '').trim(), password,
      options: { captchaToken: captchaToken || undefined }
    });
    if (error) throw new Error('Nie udało się zalogować. Sprawdź dane lub spróbuj ponownie później.');
    if (data?.user?.id) writeTiming({ userId: data.user.id, startedAt: now(), lastActivityAt: now() });
    else clearTiming();
    return refresh();
  }
  async function signOut() {
    ++revision;
    activeUserId = null;
    stopTimingTimer();
    clearTiming();
    const result = publish({ mode: configured ? 'guest' : 'disabled', email: '', profile: null, isAdmin: false });
    notifyTiming(null);
    if (client) {
      // Supabase clears this browser first. Other devices stay signed in.
      try { await client.auth.signOut({ scope: 'local' }); } catch (_) {}
    }
    return result;
  }
  async function listCentralInstructors() {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const api = await requireClient();
    const { data, error } = await api.rpc('portal_admin_list_instructors');
    if (error || !Array.isArray(data)) throw new Error('Nie udało się pobrać rejestru instruktorów.');
    return data;
  }
  // Private instructor materials: Supabase Storage RLS remains authoritative.
  const materialMimeTypes = Object.freeze({
    "pdf": "application/pdf",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "ppt": "application/vnd.ms-powerpoint",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "doc": "application/msword",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xls": "application/vnd.ms-excel",
    "odt": "application/vnd.oasis.opendocument.text",
    "odp": "application/vnd.oasis.opendocument.presentation",
    "ods": "application/vnd.oasis.opendocument.spreadsheet",
    "txt": "text/plain",
    "csv": "text/csv",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "zip": "application/zip",
    "mp4": "video/mp4",
    "webm": "video/webm",
    "mp3": "audio/mpeg",
    "wav": "audio/wav"
  });
  const materialNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,179}[.](pdf|pptx|ppt|docx|doc|xlsx|xls|odt|odp|ods|txt|csv|jpg|jpeg|png|webp|zip|mp4|webm|mp3|wav)$/;
  function materialUploadName(fileName) {
    const input = String(fileName || '');
    const dot = input.lastIndexOf('.');
    if (dot <= 0 || /[\\/]/.test(input)) return '';
    const ext = input.slice(dot + 1).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(materialMimeTypes, ext)) return '';
    let stem = input.slice(0, dot).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[^A-Za-z0-9]+/, '')
      .slice(0, 180).replace(/[._-]+$/, '');
    if (stem === 'SKS_Kurs_podstawowy_23_slajdy_03_po_audycie' && (ext === 'pptx' || ext === 'pdf')) {
      stem = 'SK-03_Prezentacja_kursu_podstawowego';
    }
    const name = stem + '.' + ext;
    return materialNamePattern.test(name) ? name : '';
  }
  function mayReadMaterials() {
    return state.mode === 'active' || state.isAdmin === true;
  }
  async function listInstructorMaterials() {
    if (!mayReadMaterials()) throw new Error('Brak aktywnego dostępu do materiałów SKS.');
    const api = await requireClient();
    const store = api.storage.from('instructor-materials');
    const result = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await store.list('', { limit: 100, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error || !Array.isArray(data)) throw new Error('Nie udało się pobrać prywatnej biblioteki SKS.');
      result.push(...data.filter(item => item && materialNamePattern.test(item.name)));
      if (data.length < 100) break;
    }
    return result;
  }
  async function getInstructorMaterialUrl(fileName, download = false) {
    if (!mayReadMaterials()) throw new Error('Brak aktywnego dostępu do materiałów SKS.');
    if (typeof fileName !== 'string' || !materialNamePattern.test(fileName)) throw new Error('Nieprawidłowy dokument SKS.');
    const api = await requireClient();
    const forceDownload = download || !fileName.endsWith('.pdf');
    const { data, error } = await api.storage.from('instructor-materials')
      .createSignedUrl(fileName, 60, forceDownload ? { download: fileName } : {});
    if (error || !data || !data.signedUrl) throw new Error('Nie można otworzyć pliku. Spróbuj ponownie.');
    return data.signedUrl;
  }
  async function uploadInstructorMaterials(inputFiles) {
    if (!centralAccess()) throw new Error('Publikacja materiałów wymaga uprawnień Centrali SKS.');
    const files = Array.from(inputFiles || []);
    if (!files.length || files.length > 15) throw new Error('Wybierz od 1 do 15 plików.');
    const prepared = files.map(file => {
      const name = materialUploadName(file && file.name);
      const mislabeledPdf = name.endsWith('.pdf') && /^(text\/html|application\/xhtml\+xml)(;|$)/i.test(file.type || '');
      if (!name || mislabeledPdf || !Number.isFinite(file.size) || file.size < 1 || file.size > 100 * 1024 * 1024) {
        throw new Error('Nieobsługiwany format lub rozmiar pliku (limit 100 MB): ' + (file && file.name || 'plik'));
      }
      return { file, name, mime: materialMimeTypes[name.split('.').pop()] };
    });
    if (new Set(prepared.map(entry => entry.name)).size !== prepared.length) {
      throw new Error('Dwa wybrane pliki mają tę samą nazwę po normalizacji. Zmień jedną z nazw.');
    }
    const api = await requireClient();
    const store = api.storage.from('instructor-materials');
    const uploaded = [];
    for (const entry of prepared) {
      const { error } = await store.upload(entry.name, entry.file, {
        upsert: true, contentType: entry.mime, cacheControl: '60'
      });
      if (error) {
        const previous = uploaded.length ? ' Opublikowano wcześniej: ' + uploaded.join(', ') + '.' : '';
        throw new Error('Nie udało się przesłać: ' + entry.name + '. Sprawdź migrację 013 i limity Storage w Supabase.' + previous + ' (' + (error.message || 'błąd magazynu') + ')');
      }
      uploaded.push(entry.name);
    }
    return uploaded;
  }

  // Zapis szkoleń: bazowa tabela ma RLS; klient nigdy nie przyjmuje właściciela z formularza.
  const courseIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function normalizeCourseInput(input) {
    const date = String(input && input.training_date || '').trim();
    const location = String(input && input.location_name || '').trim();
    const count = Number(input && input.participant_count);
    const notes = String(input && input.notes || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date + 'T12:00:00Z')) ||
        new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date) {
      throw new Error('Wybierz poprawną datę szkolenia.');
    }
    if (location.length < 2 || location.length > 140) {
      throw new Error('Miejsce szkolenia musi mieć od 2 do 140 znaków.');
    }
    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      throw new Error('Podaj liczbę uczestników od 1 do 1000.');
    }
    if (notes.length > 1000) throw new Error('Uwagi mogą mieć maksymalnie 1000 znaków.');
    return {training_date:date,location_name:location,participant_count:count,notes};
  }
  async function verifiedInstructorUser(api) {
    const result = await api.auth.getUser();
    if (result.error || !result.data || !result.data.user) {
      throw new Error('Sesja wygasła. Zaloguj się ponownie.');
    }
    return result.data.user;
  }
  // Keep the optional qualification separate from the profile used for ID cards.
  const qualificationKinds = Object.freeze(['Ratownik KPP','Ratownik medyczny','Pielęgniarka','Pielęgniarz','Inne']);
  function qualificationFields(value) {
    if (value === null) return null;
    const kind = value?.kind;
    const label = kind === 'Inne' ? String(value.custom_label || '').normalize('NFC').trim() : null;
    if (!qualificationKinds.includes(kind) || (kind === 'Inne' &&
        (!/\p{L}/u.test(label) || /[\p{Cc}<>]/u.test(label) || Array.from(label).length > 100))) {
      throw new Error('Sprawdź nazwę kwalifikacji.');
    }
    return {kind, custom_label:label};
  }
  async function qualificationOwner() {
    const api = await requireClient();
    if (state.mode !== 'active') throw new Error('Brak aktywnej autoryzacji.');
    const user = await verifiedInstructorUser(api);
    if (!user.id || user.id !== activeUserId || state.mode !== 'active') throw new Error('Zmieniono konto.');
    return {table:api.from('sks_instructor_qualifications'), id:user.id};
  }
  async function myQualification() {
    const {table,id} = await qualificationOwner();
    const {data,error} = await table.select('kind,custom_label').eq('user_id',id).maybeSingle();
    if (error || activeUserId !== id || state.mode !== 'active') throw new Error('Nie można odczytać kwalifikacji.');
    return data;
  }
  async function saveMyQualification(previous, value) {
    const fields = qualificationFields(value);
    const {table,id} = await qualificationOwner();
    // Compare the previous entry so a simultaneous edit in the registry is not lost.
    let write;
    if (previous) {
      write = (fields ? table.update(fields) : table.delete())
        .eq('user_id',id).eq('kind',previous.kind);
      if (previous.kind === 'Inne') write = write.eq('custom_label',previous.custom_label);
    } else {
      if (!fields) throw new Error('Brak wpisu do usunięcia.');
      write = table.insert({user_id:id,...fields});
    }
    const {data,error} = await write.select('kind,custom_label').maybeSingle();
    if (id !== activeUserId || state.mode !== 'active') throw new Error('Zmieniono konto.');
    if (error?.code === '23505' || (!error && !data)) return {status:'stale'};
    if (error) throw new Error('Nie udało się zapisać kwalifikacji.');
    return {status:'saved',kind:fields ? data.kind : null,custom_label:fields ? data.custom_label : null};
  }
  async function setInstructorQualification(row, previous, value) {
    const fields = qualificationFields(value);
    return adminExamCall('portal_admin_set_qualification', {
      p_id:row.instructor_id, p_stamp:row.stamp,
      p_previous:previous ? {kind:previous.kind,custom_label:previous.custom_label} : null,
      p_kind:fields?.kind ?? null, p_custom_label:fields?.custom_label ?? null
    });
  }
  async function addInstructorCourse(input) {
    if (state.mode !== 'active') throw new Error('Dodawanie szkoleń wymaga aktywnej autoryzacji.');
    const payload = normalizeCourseInput(input);
    const api = await requireClient();
    const { error } = await api.from('sk_courses').insert(payload);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        throw new Error('Rejestr szkoleń wymaga jednorazowej aktywacji w Supabase.');
      }
      throw new Error('Nie udało się zapisać szkolenia. Spróbuj ponownie lub skontaktuj się z Centralą SKS.');
    }
    return true;
  }
  async function updateInstructorCourse(courseId, input) {
    if (state.mode !== 'active') throw new Error('Edycja szkolenia wymaga aktywnej autoryzacji.');
    if (typeof courseId !== 'string' || !courseIdPattern.test(courseId)) {
      throw new Error('Nieprawidłowy identyfikator szkolenia.');
    }
    const payload = normalizeCourseInput(input);
    const api = await requireClient();
    const user = await verifiedInstructorUser(api);
    // RLS and column-scoped SQL grants enforce ownership and prevent changing the instructor.
    const { data, error } = await api.from('sk_courses').update(payload)
      .eq('id', courseId).eq('instructor_user_id', user.id)
      .select('id').maybeSingle();
    if (error) throw new Error(error.code==='P0001'?'Nie można zmienić terminu ani usunąć szkolenia z uruchomioną ankietą.':'Nie udało się zapisać zmian. Spróbuj ponownie.');
    if (!data) throw new Error('Nie znaleziono szkolenia lub nie masz uprawnień do jego edycji.');
    return true;
  }
  async function deleteInstructorCourse(courseId) {
    if (state.mode !== 'active') throw new Error('Usuwanie szkolenia wymaga aktywnej autoryzacji.');
    if (typeof courseId !== 'string' || !courseIdPattern.test(courseId)) {
      throw new Error('Nieprawidłowy identyfikator szkolenia.');
    }
    const api = await requireClient();
    const user = await verifiedInstructorUser(api);
    const { data, error } = await api.from('sk_courses').delete()
      .eq('id', courseId).eq('instructor_user_id', user.id)
      .select('id').maybeSingle();
    if (error) throw new Error(error.code==='P0001'?'Nie można zmienić terminu ani usunąć szkolenia z uruchomioną ankietą.':'Nie udało się usunąć szkolenia. Spróbuj ponownie.');
    if (!data) throw new Error('Nie znaleziono szkolenia lub nie masz uprawnień do jego usunięcia.');
    return true;
  }
  // Wyłącznie rejestr zalogowanego instruktora. Pomijamy notatki oraz dane ankiet.
  async function listKitCourses(){
    const uid=activeUserId, version=viewRevision, admin=state.isAdmin===true;
    const valid=()=>uid && activeUserId===uid && version===viewRevision &&
      state.mode==='active' && admin===(state.isAdmin===true) && (!admin || inInstructorView());
    const problem=()=>Error('Rejestr zmienił się lub sesja wygasła. Odśwież kalendarz.');
    if(!valid())throw problem();
    const api=await requireClient(),user=await verifiedInstructorUser(api);
    if(!valid()||user.id!==uid)throw problem();
    // An administrator can read the entire registry. Check the owner on every page as well.
    const fields='id,training_date,location_name,participant_count';
    const rows=[], ids=new Set();
    let expected;
    for(;;){
      const offset=rows.length;
      const result=await api.from('sk_courses')
        .select(admin ? fields+',instructor_user_id' : fields,{count:'exact'})
        .eq('instructor_user_id',uid).order('training_date',{ascending:false}).order('id')
        .range(offset,offset+199);
      if(!valid() || result.error || !Array.isArray(result.data) ||
         !Number.isSafeInteger(result.count) || result.count<0)throw problem();
      if(expected===undefined)expected=result.count;
      if(expected!==result.count || offset+result.data.length>expected)throw problem();
      for(const row of result.data){
        if(!row.id||ids.has(row.id)||(admin && row.instructor_user_id!==uid))throw problem();
        ids.add(row.id);
        const {training_date,location_name,participant_count}=row;
        rows.push({id:row.id,training_date,location_name,participant_count,starts:row.starts,ends:row.ends});
      }
      if(rows.length===expected)break;
      if(!result.data.length)throw problem();
    }
    return rows;
  }

  async function listMyCourses() {
    if (state.mode !== 'active') throw new Error('Wymagana aktywna autoryzacja instruktora.');
    const api = await requireClient();
    const authResult = await api.auth.getUser();
    if (authResult.error || !authResult.data || !authResult.data.user) {
      throw new Error('Sesja wygasła. Zaloguj się ponownie.');
    }
    const { data, error } = await api.from('sk_courses')
      .select('id,training_date,location_name,participant_count,notes,created_at')
      .eq('instructor_user_id', authResult.data.user.id)
      .order('training_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200);
    if (error || !Array.isArray(data)) throw new Error('Nie udało się pobrać Twoich szkoleń.');
    return data;
  }
  async function listCentralCourses() {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const api = await requireClient();
    const { data, error } = await api.rpc('portal_admin_list_courses');
    if (error || !Array.isArray(data)) throw new Error('Nie udało się pobrać centralnego rejestru szkoleń.');
    return data;
  }
  async function adminExamCall(fn, args) {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const api = await requireClient();
    const { data, error } = await api.rpc(fn, args);
    if (error || !data || typeof data !== 'object') throw new Error('Nie udało się potwierdzić operacji.');
    return data;
  }
  async function instructorDesk() {
    const api = await requireClient();
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const newer = await api.rpc('portal_admin_credential_desk', {});
    const data = newer.error?.code === 'PGRST202'
      ? await adminExamCall('portal_admin_instructor_desk', {}) : newer.data;
    if (!data) throw new Error('Brak rejestru.');
    if (!Array.isArray(data.profiles) || !Array.isArray(data.cases)) throw new Error('Brak rejestru.');
    return data;
  }
  async function myCredential() {
    if (state.mode !== 'active') throw new Error('Brak autoryzacji.');
    const api = await requireClient();
    const { data, error } = await api.rpc('portal_my_credential', {});
    if (error?.code === 'PGRST202') return {legacy:true};
    if (error || !data) throw new Error('Nie można potwierdzić legitymacji.');
    return data;
  }
  async function changeCredential(row, action, reason) {
    if (!['suspend','revoke','resume'].includes(action)) throw new Error('Błędna decyzja.');
    return adminExamCall('portal_admin_set_credential', {
      p_id:row.instructor_id, p_stamp:row.stamp, p_action:action, p_reason:reason
    });
  }
  async function credentialHistory(id) {
    return adminExamCall('portal_admin_credential_history', {p_id:id});
  }
  async function correctInstructor(row, first, last, contact) {
    return adminExamCall('portal_admin_correct_instructor', {
      p_id:row.instructor_id, p_stamp:row.stamp, p_first:first, p_last:last, p_contact:contact
    });
  }
  function proofVersion(row) {
    return row.proof_revision ? row.version+'|'+row.proof_revision : row.version;
  }
  async function reviewExamProof(row, action, reason = null) {
    if (!row.proof_revision || !['read','correct'].includes(action)) throw new Error('Nieprawidłowe zgłoszenie.');
    return adminExamCall('portal_admin_exam_proof', {
      p_id:row.id,p_revision:row.proof_revision,p_action:action,p_reason:reason
    });
  }
  async function setInstructorReview(row, action) {
    if (!['restore','decline'].includes(action)) throw new Error('Nieznana decyzja.');
    return adminExamCall('portal_admin_instructor_decision', {
      p_exam:row.id,p_action:action,p_email:row.email,p_first:null,p_last:null,p_version:proofVersion(row)
    });
  }
  async function instructorActivation(row, first, last) {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const api = await requireClient();
    const body = row ? { action:row.confirmed ? 'activate' : 'invite', exam:row.id,
      email:row.email, first, last, version:proofVersion(row) } : {action:'check'};
    const { data, error } = await api.functions.invoke('sks-instruktorzy', {body});
    if (error || !data?.status) throw new Error('Nie udało się potwierdzić operacji.');
    return data;
  }
  async function examOverview(email = '') {
    const data = await adminExamCall('portal_admin_exam_overview', { p_email: String(email).trim().slice(0,254) });
    if (!Array.isArray(data.items) || !['off','pilot','manual','live'].includes(data.mode)) throw new Error('Brak danych.');
    return data;
  }
  async function inviteToExam(email, years, source, requestId) {
    const address = String(email).trim().toLowerCase();
    if (address.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address) ||
        ![1,3].includes(years) || !['cash','transfer','waiver'].includes(source) || !requestId)
      throw new Error('Nieprawidłowe dane zaproszenia.');
    return adminExamCall('portal_admin_create_exam_invitation', {
      p_email: address, p_years: years, p_source: source, p_request: requestId
    });
  }
  async function pilotAttempt(id, action, answers, revision, editorId) {
    await init();
    if (action === 'open' && configured && state.mode === 'guest') await refresh();
    return adminExamCall('portal_admin_pilot_attempt', {
      p_id: id, p_action: action, p_answers: answers, p_revision: revision, p_editor_id: editorId
    });
  }
  async function listCentralExamInvitations(email = '') {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    const api = await requireClient();
    const { data, error } = await api.rpc('portal_admin_list_exam_invitations', { p_email: String(email).trim().slice(0, 254) });
    if (error || !Array.isArray(data)) throw new Error('Nie udało się pobrać zaproszeń do testu.');
    return data;
  }
  async function resendExamInvitation(id) {
    if (!centralAccess()) throw new Error('Brak uprawnień Centrali SKS.');
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      throw new Error('Nieprawidłowe zaproszenie.');
    }
    const api = await requireClient();
    const { data, error } = await api.rpc('portal_admin_resend_exam_invitation', { p_id: id });
    if (error || typeof data !== 'boolean') throw new Error('Nie udało się ponowić wysyłki.');
    return data;
  }
  async function directory(op, p) {
    const owner = activeUserId, revision = viewRevision;
    const adminOp = ['admin','inspect','moderate'].includes(op);
    const allowed = () => owner && owner === activeUserId && revision === viewRevision &&
      (adminOp ? centralAccess() : (!dualAccess() || inInstructorView()));
    if (!allowed()) throw Error('auth');
    const api = await requireClient();
    const session = (await api.auth.getSession()).data.session;
    if (!session || session.user.id !== owner || !allowed()) throw Error('auth');
    const response = await env.fetch(config.supabaseUrl + '/functions/v1/sks-katalog', {
      method:'POST', cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(14000),
      headers:{'Content-Type':'application/json', apikey:config.publishableKey, Authorization:'Bearer ' + session.access_token},
      body:JSON.stringify({op,p})
    });
    const result = await response.json();
    if (!allowed()) throw Error('auth');
    return result;
  }
  async function setPassword(password) {
    if (typeof password !== 'string' || Array.from(password).length < 15) throw new Error('Hasło musi mieć co najmniej 15 znaków.');
    const api = await requireClient();
    const verified = await api.auth.getUser();
    if (verified.error || !verified.data.user) throw new Error('Zaproszenie wygasło. Poproś organizatora o nowy link.');
    const { error } = await api.auth.updateUser({ password });
    if (error) throw new Error('Nie udało się ustawić hasła. Spróbuj ponownie lub poproś o nowy link.');
    return refresh();
  }
  async function resetPassword(email, captchaToken) {
    const api = await requireClient();
    const { error } = await api.auth.resetPasswordForEmail(String(email || '').trim(), {
      redirectTo: new URL('konto.html', env.location.href).href,
      captchaToken: captchaToken || undefined
    });
    if (!error) return;
    if (error.status === 429 || error.code === 'over_email_send_rate_limit') {
      // Supabase Auth includes the remaining seconds in the recovery error text.
      // Only pass the delay to the UI, never the raw provider message.
      const match = /\b(?:after|in)\s+(\d{1,5})\s+seconds?\b/i.exec(error.message);
      const seconds = Number(match?.[1]);
      if (seconds > 0) {
        const wait = new Error('Poczekaj przed kolejną wysyłką. Sprawdź pocztę i folder Spam.');
        wait.retryAfterSeconds = seconds;
        throw wait;
      }
      throw new Error('Zbyt wiele prób wysłania linku. Spróbuj ponownie później.');
    }
    throw new Error('Nie udało się wysłać wiadomości. Spróbuj ponownie później.');
  }
  async function mountCaptcha(element, onToken) {
    if (!config.turnstileSiteKey) return { reset() {}, remove() {} };
    await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', () => Boolean(env.turnstile));
    const id = env.turnstile.render(element, {
      sitekey: config.turnstileSiteKey, language: 'pl',
      callback: onToken, 'expired-callback': () => onToken(''), 'error-callback': () => onToken('')
    });
    return { reset() { onToken(''); env.turnstile.reset(id); }, remove() { env.turnstile.remove(id); } };
  }
  return Object.freeze({
    isConfigured: () => configured, needsCaptcha: () => Boolean(config.turnstileSiteKey),
    getState: snapshot, qrCall, qrActivity:recordActivity, setInstructorView, getSessionTiming, extendSession, init, refresh, signIn, signOut,
    directory, setPassword, resetPassword, mountCaptcha, listCentralInstructors,
    listInstructorMaterials, getInstructorMaterialUrl, uploadInstructorMaterials,
    addInstructorCourse, updateInstructorCourse, deleteInstructorCourse, listKitCourses, listMyCourses, listCentralCourses,
    instructorDesk, correctInstructor, setInstructorReview, instructorActivation, reviewExamProof,
    qualificationKinds, myQualification, saveMyQualification, setInstructorQualification,
    myCredential, changeCredential, credentialHistory,
    diagnostics7: () => adminExamCall('portal_admin_diag7', {}),
    diagnostics7Receipt: (exam, result) => adminExamCall('portal_admin_diag7_receipt', {p_exam:exam, p_result:result}),
    examOverview, inviteToExam, pilotAttempt, listCentralExamInvitations, resendExamInvitation
  });
});
