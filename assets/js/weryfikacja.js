'use strict';
(() => {
  const ui = id => document.getElementById(id);
  const pl = {
    heading:'Weryfikacja instruktora',kicker:'CENTRALA SKS',refresh:'Sprawdź ponownie',
    number:'Numer instruktora',valid:'Licencja ważna do',until:'Licencja wygasła',contact:'Kontakt z Centralą',
    checked:'Sprawdzono',timeZone:'czas polski',
    loading:['…','Sprawdzamy uprawnienia…',''],
    active:['✓','Uprawnienia aktywne','Porównaj imię, nazwisko i numer z legitymacją. Kod potwierdza status licencji.'],
    expired:['×','Licencja wygasła','Instruktor nie ma obecnie ważnej autoryzacji SKS.'],
    inactive:['×','Uprawnienia nieaktywne','Ten numer nie potwierdza obecnie uprawnień do prowadzenia kursów SKS.'],
    unknown:['?','Nie rozpoznano kodu','Zeskanuj cały kod QR z legitymacji instruktora. Jeśli problem się powtórzy, skontaktuj się z Centralą SKS.'],
    error:['!','Nie udało się potwierdzić statusu','Sprawdź połączenie z internetem i spróbuj ponownie.']
  };
  const en = {
    heading:'Instructor verification',kicker:'SKS INSTRUCTOR REGISTRY',refresh:'Check again',
    number:'Instructor ID',valid:'Valid until',until:'Expired on',contact:'Contact the issuer',
    checked:'Checked',timeZone:'Warsaw time',
    loading:['…','Checking credentials…',''],
    active:['✓','Active instructor','Match the name and instructor ID with the card. The code confirms the current licence status.'],
    expired:['×','Licence expired','This instructor no longer holds a valid licence.'],
    inactive:['×','Inactive licence','This ID does not currently authorise the instructor to teach SKS courses.'],
    unknown:['?','Code not recognised','Scan the full QR code on the instructor card. If the problem persists, contact the issuer.'],
    error:['!','Unable to confirm status','Check your internet connection and try again.']
  };
  let lang = /^pl\b/i.test(navigator.language || 'pl') ? 'pl' : 'en';
  let state='loading', data=null, controller=null, version=0, freshTimer;
  function show(next, value=null) {
    state=next;
    data=value;
    const t=lang==='pl'?pl:en;
    document.documentElement.lang=lang;
    document.title=t.heading+' | STOP KRWOTOKOM SYSTEM';
    ui('language').lang=lang==='pl'?'en':'pl';
    ui('language').textContent=lang==='pl'?'EN':'PL';
    ui('language').setAttribute('aria-label',lang==='pl'?'English':'Polski');
    for (const id of ['heading','refresh','contact','kicker']) ui(id).textContent=t[id];
    ui('card').dataset.status=state;
    ui('profile').hidden=!data;
    ui('time').hidden=!data;
    ui('refresh').hidden=state==='loading';
    ui('help').hidden=!t[state][2];
    [ui('icon').textContent,ui('status').textContent,ui('help').textContent]=t[state];
    for(const id of ['number','expiry','name','time']) ui(id).textContent='';
    if(!data) return;
    const locale=lang==='pl'?'pl-PL':'en-GB';
    ui('name').textContent=data.display_name;
    ui('number').textContent=data.instructor_id;
    ui('id-label').textContent=t.number;
    ui('expiry-row').hidden=state==='inactive';
    ui('expiry-label').textContent=state==='expired'?t.until:t.valid;
    if(state!=='inactive') ui('expiry').textContent=new Date(data.valid_until+'T12:00:00Z').toLocaleDateString(locale,
      {timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
    const checked=new Date(data.checked_at).toLocaleString(locale,
      {timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'medium'});
    ui('time').textContent=t.checked+' '+checked+' · '+t.timeZone;
  }
  function stop() {
    version++;
    controller?.abort();
    clearTimeout(freshTimer);
    show('loading');
  }
  async function check() {
    stop();
    if(document.visibilityState==='hidden') return;
    const current=version;
    const code=location.hash.slice(1);
    if(!/^[a-f0-9]{32}$/.test(code)) return show('unknown');
    const req=new AbortController();
    controller=req;
    const timeout=setTimeout(()=>req.abort(),10000);
    try {
      const cfg=window.SK_PORTAL_CONFIG;
      const response=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/sks_verify_credential',{
        method:'POST',headers:{apikey:cfg.publishableKey,'Content-Type':'application/json'},
        body:JSON.stringify({p_code:code}),cache:'no-store',credentials:'omit',
        redirect:'error',referrerPolicy:'no-referrer',signal:req.signal
      });
      if(!response.ok) throw Error();
      const result=await response.json();
      if(current!==version) return;
      if(result?.status==='unknown') return show('unknown');
      if(!['active','inactive','expired'].includes(result?.status) ||
        typeof result.instructor_id!=='string'|| !result.instructor_id.trim() ||
        typeof result.display_name!=='string'|| !result.display_name.trim() ||
        !result.checked_at || !Number.isFinite(Date.parse(result.checked_at)) ||
        (result.status!=='inactive' && (!/^\d{4}-\d\d-\d\d$/.test(result.valid_until) ||
          !Number.isFinite(Date.parse(result.valid_until))))) throw Error();
      show(result.status,result);
      freshTimer=setTimeout(check,60000);
    } catch { if(current===version) show('error'); }
    finally { clearTimeout(timeout); }
  }
  ui('language').onclick=()=>{ lang=lang==='pl'?'en':'pl'; show(state,data); };
  ui('refresh').onclick=check;
  window.addEventListener('hashchange',check);
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',e=>{ if(e.persisted) check(); });
  document.addEventListener('visibilitychange',check);
  check();
})();
