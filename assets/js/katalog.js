(()=>{
'use strict';
const F=globalThis.SKSFields;
const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]));
const icons={
 pin:'<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
 car:'<path d="m4 10 2-6h12l2 6m-16 0h16c1 0 2 1 2 2v5H2v-5q0-2 2-2ZM4 17v3h3v-3m10 0v3h3v-3M5 13h2m10 0h2"/>',
 mail:'<rect x="2" y="4.5" width="20" height="15" rx="2"/><path d="m3 6 9 7 9-7"/>',
 phone:'<path d="M4.6 2h3l2.2 5.2-2.2 2.4q2 4.5 6.8 6.8l2.4-2.2 5.2 2.2v3C22 23 17 22 14 20.6 9.5 18.5 5.5 14.5 3.4 10 2 7 1 2 4.6 2Z"/>',
 globe:'<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/>',
 close:'<path d="M5 5l14 14m0-14L5 19"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
 person:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>',
 check:'<path d="M12 2c3 2 6 3 9 3v6q0 7.5-9 11Q3 18.5 3 11V5c3 0 6-1 9-3Z"/><path d="m8 11 3 3 5-5"/>',
 home:'<path d="m2 11 10-9 10 9M5 10v11h5v-6h4v6h5V10"/>',
 badge:'<circle cx="12" cy="8" r="6"/><path d="m8 13-2 9 6-3 6 3-2-9"/>',
 city:'<path d="M2 21h20M4 21V5l10-3v19m0-14 6 2v12M8 8h2m-2 4h2m-2 4h2"/>',
 grid:'<rect x="3" y="3" height="7" width="7" rx="1"/><rect x="14" y="3" height="7" width="7" rx="1"/><rect x="3" y="14" height="7" width="7" rx="1"/><rect x="14" y="14" height="7" width="7" rx="1"/>',
 refresh:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',
 card:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M14 9h5m-5 5h4M5 16q3-5 6 0"/><circle cx="8" cy="10" r="2"/>',
 eye:'<path d="M2 12q10-16 20 0-10 16-20 0Z"/><circle cx="12" cy="12" r="3"/>',
 info:'<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5m0-9v.5"/>'
};
const icon=k=>'<svg class="dk-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
const regions=(sel='',title='Wszystkie województwa')=>'<option value="">'+title+'</option>'+F.regions.map(r=>'<option '+(r===sel?'selected ':'')+'value="'+r+'">'+r+'</option>').join('');
const messages={router:'Trasy samochodowe są chwilowo niedostępne. Spróbuj ponownie lub wybierz odległość w linii prostej.',slow:'Serwer tras osiągnął limit zapytań. Spróbuj później lub wybierz odległość w linii prostej.',narrow:'Zawęź obszar dojazdu albo wybierz województwo instruktora.',place:'Wybierz miejscowość z listy i sprawdź województwo.',hold:'Publikację wstrzymała Centrala.',auth:'Zaloguj się ponownie.',inactive:'Licencja nie jest aktywna.',stale:'Wizytówka zmieniła się w innej sesji. Odśwież widok przed kolejnym zapisem.',gone:'Wizytówka nie jest już dostępna.',forbidden:'Brak uprawnień.',limit:'Za dużo zapytań. Spróbuj ponownie za minutę.',input:'Sprawdź poprawność danych.',consent:'Zaznacz zgodę na publikację.',rights:'Potwierdź prawo do użycia zdjęcia lub logo.',contact:'Udostępnij przynajmniej telefon, e-mail lub stronę internetową.',photo:'Wybierz prawidłowy plik JPG lub PNG do 4 MB i 12 megapikseli.',offline:'Nie udało się połączyć z katalogiem. Spróbuj ponownie.',web:'Podaj poprawny adres HTTPS.',fb:'Podaj adres profilu w domenie facebook.com bez parametrów.',ig:'Podaj adres profilu w domenie instagram.com bez parametrów.',li:'Podaj adres profilu w domenie linkedin.com bez parametrów.',phone:'Podaj 9 cyfr, opcjonalnie z prefiksem kraju.',email:'Sprawdź adres e-mail.',radius:'Podaj pełną liczbę kilometrów od 0 do 1500.'};
const explain=e=>messages[e.message]||(Object.hasOwn(F.labels,e.message)?'Uzupełnij pole „'+F.labels[e.message]+'”.':messages.offline);
const button=(op,label,cls='')=>'<button type="button" class="dk-btn '+cls+'" data-do="'+op+'">'+label+'</button>';
const licenseLabel=l=>({active:'Aktywna',suspended:'Zawieszona',revoked:'Cofnięta',expired:'Wygasła',inactive:'Nieaktywna',missing:'Brak legitymacji'})[l?.status]||'Brak potwierdzenia';
const licenseDate=l=>/^\d{4}-\d\d-\d\d$/.test(l?.until)?'Termin ważności · '+l.until.split('-').reverse().join('.'):'Brak daty ważności';
const licenseBadge=l=>'<strong class="'+(l?.status==='active'?'k4ok':'k4hold')+'">'+esc(licenseLabel(l))+'</strong>';
function licenses(root,rows){
 const box=root.querySelector('.k4registry');
 box.innerHTML=Array.isArray(rows)&&rows.length?rows.map(l=>'<section><b>'+esc(l.number)+'</b>'+licenseBadge(l)+'<small>'+esc(licenseDate(l))+'</small></section>').join(''):(Array.isArray(rows)?'Brak pasujących licencji.':'Brak potwierdzenia z rejestru.');
}

const selected=(r)=>r.moderation==='blocked'?'Blokada Centrali':r.moderation==='hidden'?'Ukryta przez Centralę':!r.active?'Nieaktywna licencja':r.visible?'Opublikowana':r.consent?'Ukryta':r.draft||r.saved?'Szkic':'Nieopublikowana';
const state=r=>'<span class="dk-state '+(r.visible?'dk-on':r.moderation!=='ok'||!r.active?'dk-off':'')+'">'+esc(selected(r))+'</span>';
function dialog(root,title,html){
 const d=document.createElement('dialog');d.className='dk-dialog';d.setAttribute('aria-label',title);
 d.innerHTML='<div class="dk-dialogtop"><h2>'+esc(title)+'</h2>'+button('close',icon('close')+'<span class="dk-sr">Zamknij</span>','dk-quiet')+'</div><div class="dk-body">'+html+'</div>';
 d.querySelector('[data-do=close]').onclick=()=>d.close();
 d.onclick=e=>{if(e.target===d&&e.clientX<d.getBoundingClientRect().left)d.close()};
 d.onclose=()=>d.remove();root.append(d);d.showModal();return d;
}
function wrapApi(transport){
 return async function(op,p={}){
  const r=await transport(op,F.sanitize(op,p));
  if(!r||r.error)throw Error(r?.error||'offline');return r;
 }
}
async function live(op,p){
 if(!['search','contact'].includes(op))return window.SKAuth.directory(op,p);
 const cfg=window.SK_PORTAL_CONFIG;
 const res=await fetch(cfg.supabaseUrl+'/functions/v1/sks-katalog',{
  method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),
  headers:{'Content-Type':'application/json',apikey:cfg.publishableKey},body:JSON.stringify({op,p})});
 return res.json();
}
function avatar(r){
 const safe=typeof r.photo==='string'&&/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(r.photo);
 return safe?'<img class="dk-face" src="'+esc(r.photo)+'" width="76" height="76" alt="">':'<span class="dk-face dk-initials">'+esc((r.name||'Instruktor').split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())+'</span>';
}
function channel(k){
 const l={phone:'Zadzwoń',email:'Napisz e-mail',web:'Strona internetowa',fb:'Facebook',ig:'Instagram',li:'LinkedIn'}[k];
 return (k==='phone'?icon('phone'):k==='email'?icon('mail'):k==='web'?icon('globe'):'')+l;
}
function destination(k,v){
 if(k==='phone'){if(!/^(?:\+\d{1,4})?\d{9}$/.test(v))return '';return 'tel:'+(v.startsWith('+')?'':'+48')+v}
 if(k==='email')return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i.test(v)?'mailto:'+v:'';
 try{return F.link(v,k)}catch{return ''}
}
function contactBlock(c,simulation){
 const tag=simulation?'div':'button';
 return '<div class="dk-lines">'+F.channels.filter(k=>c[k]&&destination(k,c[k])).map(k=>
  '<'+tag+' data-chan="'+k+'" '+(simulation?'':'type="button"')+'><strong>'+channel(k)+'</strong><span>'+esc(c[k])+'</span></'+tag+'>'
 ).join('')+'</div>';
}
function card(r,preview=false){
 const channels=r.channels||F.channels.filter(k=>r[k]);
 const line=(ic,t)=>'<p class="dk-line">'+icon(ic)+'<span>'+t+'</span></p>';
 const distance=r.radius!=null&&r.radius!==''?(+r.radius?'Dojazd do '+esc(r.radius)+' km':'Na miejscu'):'';
 return '<article class="dk-card"><div class="dk-top">'+avatar(r)+'<div class="dk-ident"><h3>'+esc(r.name||'Twoja nazwa')+'</h3><span class="dk-number">'+esc(r.number||'Numer instruktora')+'</span><span class="dk-license '+(r.active?'':'dk-muted')+'">'+icon('check')+(r.active?'Aktywna licencja':'Licencja nieaktywna')+'</span></div></div>'+
 trip(r)+'<div class="dk-facts">'+line('pin','<b>'+esc(r.city||'Miejscowość')+'</b>'+(r.region?' · '+esc(r.region):''))+
 (distance||r.area?line('car',[distance,esc(r.area)].filter(Boolean).join(' · ')):'')+
 (r.skills?line('badge',esc(r.skills)):'')+'</div>'+
 (r.about?'<p class="dk-bio">'+esc(r.about)+'</p>':'')+
 '<div class="dk-end">'+(preview?contactBlock(r,true):'<div class="dk-actions">'+channels.filter(k=>['phone','email','web'].includes(k)).map(k=>button(k,channel(k),k==='phone'?'dk-red':k==='web'?'dk-link':'')).join('')+'</div>'+
 (channels.some(k=>['fb','ig','li'].includes(k))?'<div class="dk-social">'+channels.filter(k=>['fb','ig','li'].includes(k)).map(k=>button(k,channel(k),'dk-link')).join('')+'</div>':''))+'</div></article>';
}
const pages=(n,offset,size)=>n<=size?'':'<div class="dk-pages">'+(offset?button('prev','Poprzednia'):'')+'<span>Strona '+(1+offset/size)+' z '+Math.ceil(n/size)+'</span>'+(offset+size<n?button('next','Następna'):'')+'</div>';
const mapSvg='<div class="dk-map" aria-hidden="true"></div>';
// An explicit PRNG choice survives only while the displayed name and region agree.
function placePicker(input,{region=()=>'',pick=()=>{},initial=null}={}){
 const P=globalThis.SKSPlaces;
 const list=document.createElement('ul'),hint=document.createElement('small');
 list.id=input.id+'-list';hint.id=input.id+'-help';
 list.className='dk-places';list.hidden=true;list.setAttribute('role','listbox');list.setAttribute('aria-label','Miejscowości');
 hint.className='dk-placehint';hint.setAttribute('role','status');
 input.parentElement.classList.add('dk-placefield');input.parentElement.append(list);
 (input.closest('label')||input.parentElement).append(hint);
 for(const [k,v] of Object.entries({autocomplete:'off',role:'combobox','aria-controls':list.id,'aria-autocomplete':'list','aria-expanded':'false','aria-describedby':hint.id}))input.setAttribute(k,v);
 let choice=P.get(initial),items=[],cursor=-1;
 const where=t=>[t.kind,'gm. '+t.gmina,'pow. '+t.powiat,t.region].join(' · ');
 const report=(msg,err=false)=>{hint.textContent=msg;hint.classList.toggle('dk-error',err);input.setAttribute('aria-invalid',String(err))};
 if(choice)report(where(choice));
 function close(){
  list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');cursor=-1;
 }
 function set(t,notify=true){
  choice=t;input.value=t?.name||'';close();report(t?where(t):'');
  if(t&&notify)pick(t);
 }
 function resolve(commit=true){
  const q=input.value.trim(),r=region();
  if(!q){if(commit)set(null);return null}
  if(choice&&choice.name===q&&(!r||choice.region===r))return choice;
  const matches=P.exact(q,r);
  if(matches.length===1){if(commit)set(matches[0],false);return matches[0]}
  return null;
 }
 function offer(){
  close();items=P.suggest(input.value,region(),30);
  if(!items.length)return;
  list.innerHTML=items.map((t,i)=>'<li id="'+list.id+'-'+i+'" role="option" aria-selected="false" data-idx="'+i+'"><b>'+esc(t.name)+'</b><small>'+esc(where(t))+'</small></li>').join('');
  list.hidden=false;list.scrollTop=0;input.setAttribute('aria-expanded','true');
 }
 function invalid(){
  const matches=P.exact(input.value,region()).length;
  input.focus();offer();
  report(matches>1?'Miejscowości o tej nazwie jest kilka. Wybierz właściwą lub dopisz gminę.':'Wybierz miejscowość z listy. Wpisz samą nazwę, bez ulicy.',true);
 }
 list.onmousedown=e=>e.preventDefault();
 list.onclick=e=>{const el=e.target.closest('li');if(el){e.preventDefault();set(items[+el.dataset.idx])}};
 input.addEventListener('input',()=>{
  choice=null;report('');offer();
  const matched=P.exact(input.value,region());
  if(matched.length>1)report('Wybierz miejscowość z listy. Możesz dopisać nazwę gminy.');
 });
 input.onfocus=()=>{if(!choice)offer()};
 let blur;
 input.addEventListener('focus',()=>clearTimeout(blur));
 input.onblur=()=>{blur=setTimeout(close,220)};
 input.addEventListener('click',()=>{if(!choice&&list.hidden)offer()});
 input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){close();return}
  if(e.key==='Enter'&&cursor>=0&&!list.hidden){e.preventDefault();set(items[cursor]);return}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();if(list.hidden)offer();if(!items.length)return;
  cursor=(cursor+(e.key==='ArrowDown'?1:cursor<0?0:-1)+items.length)%items.length;
  for(const [i,el] of [...list.children].entries())el.setAttribute('aria-selected',String(i===cursor));
  const el=list.children[cursor];input.setAttribute('aria-activedescendant',el.id);el.scrollIntoView({block:'nearest'});
 };
 return {resolve,invalid,set,close,changed:()=>{choice=null;report('');close()}};
}
const kmFmt=new Intl.NumberFormat('pl-PL',{maximumFractionDigits:1});
function trip(d){
 if(!Number.isFinite(d.meters))return '';
 const road=d.travelKind==='road',n=d.meters;
 const label=n===0?'Ta sama miejscowość':(n<50?'poniżej 0,1':kmFmt.format(n/1000))+' km '+(road?'drogą':'w linii prostej');
 return '<div class="dk-trip '+(road?'':'dk-air')+'">'+icon(road?'car':'pin')+esc(label)+'</div>';
}
const credits='<p class="dk-credit">Miejscowości · <a target="_blank" rel="noopener noreferrer" href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-nazw-geograficznych-prng/">PRNG, GUGiK</a> &nbsp; Trasy · <a target="_blank" rel="noopener noreferrer" href="https://project-osrm.org/">OSRM</a> · <a target="_blank" rel="noopener noreferrer" href="https://routing.openstreetmap.de/about.html">FOSSGIS</a> · <a target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/copyright">© autorzy OpenStreetMap (ODbL)</a> · <a target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/fixthemap">Popraw mapę</a></p>';
function search(root,call,demo,extensions){
 root.innerHTML='<div class="dk-hero"><div class="dk-limit">'+mapSvg+'<h1>Znajdź instruktora <span class="dk-brand-line">STOP KRWOTOKOM SYSTEM</span></h1><p>Wpisz miejsce szkolenia i sprawdź, kto może do Ciebie dojechać.</p></div></div>'+
 '<div class="dk-limit dk-content"><form class="dk-filters dk-near" autocomplete="off">'+
 '<label for="dk-dest" class="dk-destination">Miejsce szkolenia<span>'+icon('pin')+'<input id="dk-dest" maxlength="100" placeholder="Wpisz miejscowość, np. Ochojno"></span></label>'+
 '<label>Odległość<span>'+icon('car')+'<select name="travel"><option value="road">Drogą</option><option value="air">W linii prostej</option></select></span></label>'+
 '<label>Limit dojazdu<span><select name="maxKm"><option value="0">Według instruktora</option>'+[5,10,15,20,25,30,50,75,100,150,200,300,500].map(n=>'<option value="'+n+'">Do '+n+' km</option>').join('')+'</select></span></label>'+
 '<button type="submit" class="dk-btn dk-red">'+icon('search')+'Szukaj</button>'+
 '<div class="dk-subbar">'+button('filters','Więcej filtrów','dk-link')+(demo?button('example',icon('pin')+'Sprawdź Ochojno','dk-link'):'')+button('reset',icon('refresh')+'Wyczyść filtry','dk-link')+'</div>'+
 '<div class="dk-secondary" id="dk-secondary" hidden>'+
 '<label>Województwo instruktora<span>'+icon('pin')+'<select name="region">'+regions('','Cała Polska')+'</select></span></label>'+
 '<label>Baza instruktora<span>'+icon('city')+'<input name="city" maxlength="65" placeholder="np. Kraków"></span></label>'+
 '<label>Deklarowany dojazd<span>'+icon('car')+'<select name="min"><option value="-1">Dowolny</option><option value="0">Tylko na miejscu</option><option value="1">Z dojazdem</option>'+[25,50,100,150,200,300,500].map(n=>'<option value="'+n+'">Min. '+n+' km</option>').join('')+'</select></span></label>'+
 '<label>Firma lub nazwisko<span>'+icon('person')+'<input name="q" maxlength="90" placeholder="Wpisz nazwę"></span></label>'+
 '<label>Obszar działania<span>'+icon('pin')+'<input name="area" maxlength="100" placeholder="np. Podhale"></span></label></div>'+
 '<p class="dk-disclosure" hidden></p></form>'+
 '<div class="dk-count"><h2 aria-live="polite">Wyszukiwanie…</h2><span></span></div><div class="dk-route"></div><div class="dk-results"></div>'+
 '<div class="dk-note">'+icon('info')+'<span>Numer instruktora i status licencji potwierdza STOP KRWOTOKOM SYSTEM. Pozostałe informacje podaje instruktor. Cenę, termin i warunki ustalasz z organizatorem. Wyszukiwarka nie obsługuje rezerwacji ani płatności.</span></div>'+credits+'</div>';
 const form=root.querySelector('form'),out=root.querySelector('.dk-results'),count=root.querySelector('.dk-count h2');
 const dest=form.querySelector('#dk-dest'),place=placePicker(dest,{pick:update}),mode=form.elements.travel;
 const sub=form.querySelector('.dk-secondary'),filters=form.querySelector('[data-do=filters]'),route=root.querySelector('.dk-route'),order=count.nextElementSibling;
 const notice=form.querySelector('.dk-disclosure');
 function update(){
  const has=!!dest.value.trim();
  notice.hidden=!has;
  notice.textContent=mode.value==='air'?'Odległości w linii prostej są orientacyjne. Trasa samochodem może być dłuższa.':
   (demo?'Trasy z okolic Ochojna są zapisane w kopii. Przy innych trasach po kliknięciu „Szukaj” serwis OSRM może otrzymać punkty miejscowości i adres IP. Bez GPS i adresów ulicznych.':'Do wyznaczenia trasy serwer przekazuje do OSRM punkty miejscowości. Nie wpisuj adresu ani danych osobowych. Wybierz linię prostą, aby pominąć usługę tras.');
  form.elements.min.querySelector('option[value="0"]').disabled=has;
  if(has&&form.elements.min.value==='0')form.elements.min.value='-1';
 }
 dest.addEventListener('input',update);mode.onchange=update;
 filters.setAttribute('aria-controls',sub.id);
 function expand(show){
  sub.hidden=!show;filters.setAttribute('aria-expanded',String(show));
  const n=[...sub.querySelectorAll('input,select')].filter(a=>a.value&&a.value!=='-1').length;
  filters.textContent=(show?'Ukryj filtry':'Więcej filtrów')+(n?' ('+n+')':'');
 }
 sub.oninput=()=>expand(true);expand(false);
 let version=0,turn,query={},offset=0,expiry,contactBusy=false,chosen=null,invalid=false;
 const clearContact=()=>{for(const d of root.querySelectorAll('dialog')){d.close();d.remove()}};
 function expire(){
  ++version;clearContact();out.removeAttribute('aria-busy');
  count.textContent='Sprawdź aktualność wyników';order.textContent='';route.textContent='';
  out.innerHTML='<div class="dk-empty"><p>Od ostatniego wyszukiwania minęły dwie minuty. Potwierdź dostępność instruktorów.</p>'+button('resume','Odśwież wyniki','dk-red')+'</div>';
 }
 async function find(newQuery=true,jump=false){
  const token=++version;
  clearTimeout(expiry);clearContact();order.textContent='';route.textContent='';
  if(newQuery){
   turn=undefined;offset=0;
   query=Object.fromEntries(new FormData(form));query.min=Number(query.min);query.maxKm=Number(query.maxKm);
   chosen=place.resolve();invalid=false;
   if(!chosen&&(dest.value.trim()||query.maxKm)){
    invalid=true;out.replaceChildren();out.removeAttribute('aria-busy');count.textContent='Wybierz miejsce szkolenia';place.invalid();return;
   }
   if(chosen)query.near=chosen.id;
   place.close();update();
  }
  if(invalid)return;
  out.setAttribute('aria-busy','true');count.textContent=chosen&&query.travel==='road'?'Sprawdzam trasy…':'Wyszukiwanie…';
  try{
   const a=await call('search',{...query,turn,offset});
   if(token!==version||!out.isConnected)return;
   turn=a.turn;
   if(offset && !a.rows.length && a.total>0){
    offset=Math.floor((a.total-1)/6)*6;
    return find(false,jump);
   }
   if(a.rows.length)expiry=setTimeout(expire,120000);
   const nearby=!!chosen,driving=a.kind==='road'||(query.travel==='road'&&!a.canRoute);
   count.innerHTML=(nearby?esc(chosen.name):'Wyniki wyszukiwania')+' <span>'+a.total+'</span>';
   order.innerHTML=nearby?icon(driving?'car':'pin')+(driving?'Od najkrótszej trasy':'Od najbliższych w linii prostej'):icon('refresh')+'Kolejność rotacyjna';
   if(nearby){
    route.innerHTML='<p><b>'+esc('gm. '+chosen.gmina+' · '+chosen.region)+'</b> '+(query.maxKm?'· do '+query.maxKm+' km ':'')+'<br>'+
     (driving?'Porównujemy trasę samochodem między punktami miejscowości z limitem instruktora. Dokładny dojazd potwierdź przed szkoleniem.':
     'Szacunek w linii prostej. Droga może być dłuższa niż zadeklarowany dojazd.')+
     (a.unrouted?' Dla części miejscowości nie ustalono trasy. Pominięto je w wynikach.':'')+'</p>';
   }
   if(!a.rows.length){
    out.innerHTML='<div class="dk-empty">'+icon('search')+'<h3>'+(nearby?(a.unrouted?'Brak potwierdzonych dojazdów':'Brak instruktorów z dojazdem'):'Nie znaleziono wizytówek')+'</h3><p>'+(nearby?'Zmień miejsce szkolenia, zwiększ limit odległości lub wyczyść pozostałe filtry.':'Spróbuj innej miejscowości lub zmień filtry.')+'</p>'+button('reset','Wyczyść filtry')+'</div>';
   }else{
    out.innerHTML='<div class="dk-grid">'+a.rows.map(r=>card({...r,travelKind:a.kind})).join('')+'</div>'+pages(a.total,offset,6);
    // Opt-in extensions receive only the current public page, never contacts or account details.
    const extra=Object.freeze(a.rows.map(r=>Object.freeze({id:r.id,city:r.city,region:r.region,name:r.name})));
    if(typeof extensions?.map==='function'){
     const slot=document.createElement('section');slot.setAttribute('aria-label','Mapa wyników');
     out.prepend(slot);extensions.map(slot,extra);
    }
    out.querySelectorAll('.dk-grid > article').forEach((el,i)=>{
     if(typeof extensions?.badges==='function'){
      const slot=document.createElement('div');el.querySelector('.dk-ident').append(slot);
      extensions.badges(slot,extra[i]);
     }
     const r=a.rows[i];
     async function contact(btn){
      if(!btn||contactBusy||btn.disabled||version!==token)return;
      const k=btn.dataset.chan||btn.dataset.do;
      if(!F.channels.includes(k))return;
      contactBusy=true;btn.disabled=true;
      try{
       const c=await call('contact',{id:r.id});
       if(!el.isConnected||!btn.isConnected||version!==token||document.hidden)return;
       const href=destination(k,c[k]||'');
       if(!href)throw Error('gone');
       clearContact();
       if(!demo){
        const a=document.createElement('a');a.href=href;a.rel='noopener noreferrer nofollow ugc';a.referrerPolicy='no-referrer';
        if(href.startsWith('https:'))a.target='_blank';el.append(a);a.click();a.remove();
       }
       const d=dialog(root,r.name,(demo?'<p class="dk-hint">Dane fikcyjne. W tym pokazie nie nawiązujemy połączeń ani nie otwieramy stron kontaktowych.</p>':'')+contactBlock(c,demo));
       d.querySelector('[data-chan="'+k+'"]')?.classList.add('dk-picked');
       d.querySelector('.dk-lines').onclick=e=>contact(e.target.closest('button[data-chan]'));
       const closeLater=setTimeout(()=>{d.close();d.remove()},60000);
       d.addEventListener('close',()=>clearTimeout(closeLater),{once:true});
      }catch(err){
       if(!el.isConnected||version!==token||!btn.isConnected)return;
       clearContact();
       if(err.message==='gone'){
        el.remove();
        await find(false);
        if(version!==token+1||!out.isConnected)return;
       }
       dialog(root,'Kontakt','<p>'+esc(explain(err))+'</p>');
      }finally{contactBusy=false;btn.disabled=false}
     }
     el.onclick=e=>contact(e.target.closest('button'));
    });
   }
if(jump)count.scrollIntoView({block:'start'});
  }catch(e){if(token===version){
   const issue=['router','slow','narrow'].includes(e.message)&&query.travel==='road'&&query.near;
   count.textContent=issue?'Nie ustalono trasy':'Nie można wyświetlić wyników';
   out.innerHTML='<div class="dk-empty"><p>'+esc(explain(e))+'</p>'+button('retry','Spróbuj ponownie')+(issue?' '+button('air','Pokaż w linii prostej','dk-red'):'')+'</div>';
   if(jump)count.scrollIntoView({block:'start'});
  }}
  finally{if(token===version)out.removeAttribute('aria-busy')}
 }
 form.onsubmit=e=>{e.preventDefault();find(true,matchMedia('(max-width:740px)').matches)};
 root.onclick=e=>{
  const op=e.target.closest('[data-do]')?.dataset.do;
  if(op==='filters')expand(sub.hidden);
  if(op==='reset'||(demo&&op==='example')){
   form.reset();place.set(null);expand(false);
   if(op==='example')place.set(SKSPlaces.exact('Ochojno','małopolskie')[0]);
   update();find(true,op==='example'&&matchMedia('(max-width:740px)').matches)
  }
  if(op==='air'){mode.value='air';query.travel='air';turn=undefined;offset=0;update();find(false,true)}
  if(op==='resume'||op==='retry')find(false);
  if(op==='prev'||op==='next'){offset+=op==='prev'?-6:6;find(false,true)}
 };
 find();
 const refresh=()=>{
  if(!out.isConnected)return;
  if(document.visibilityState==='visible'){find(false);return}
  ++version;clearTimeout(expiry);clearContact();out.replaceChildren();count.textContent='';
 };
 document.addEventListener('visibilitychange',refresh);
 const onHistory=e=>{if(e.persisted)refresh()};window.addEventListener('pageshow',onHistory);
 return ()=>{version++;clearTimeout(expiry);clearContact();document.removeEventListener('visibilitychange',refresh);window.removeEventListener('pageshow',onHistory)};
}
async function resizeImage(file){
 if(!file||!['image/png','image/jpeg'].includes(file.type)||file.size>4194304||file.size<32)throw Error('photo');
 const a=new DataView(await file.arrayBuffer());let w=0,h=0;
 if(file.type==='image/png'&&a.getUint32(0)===0x89504e47&&a.getUint32(4)===0x0d0a1a0a&&a.getUint32(12)===0x49484452){w=a.getUint32(16);h=a.getUint32(20)}
 if(file.type==='image/jpeg'&&a.getUint16(0)===0xffd8){
  for(let i=2;i+10<a.byteLength;){
   const marker=a.getUint16(i);if([0xffc0,0xffc1,0xffc2].includes(marker)){h=a.getUint16(i+5);w=a.getUint16(i+7);break}
   const size=a.getUint16(i+2);if(size<2||marker===0xffda)break;i+=2+size;
  }
 }
 if(!w||!h||w*h>12000000||Math.max(w,h)>8000||Math.min(w,h)<24)throw Error('photo');
 const img=await createImageBitmap(file);
 try{
  const c=document.createElement('canvas');c.width=c.height=288;
  const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,288,288);
  const a=288/Math.max(img.width,img.height);
  g.drawImage(img,(288-img.width*a)/2,(288-img.height*a)/2,img.width*a,img.height*a);
  return c.toDataURL('image/jpeg',.84);
 }finally{img.close()}
}
const consent='Wyrażam zgodę na publikację przez Karola Huzarskiego H-CORE EDU w ogólnodostępnej wyszukiwarce STOP KRWOTOKOM SYSTEM danych z podglądu, w tym mojego numeru instruktora i statusu aktywnej licencji, aby zainteresowani mogli skontaktować się w sprawie szkolenia. Zgodę mogę w każdej chwili wycofać w zakładce „Moja wizytówka” bez wpływu na licencję i zgodność z prawem wcześniejszego przetwarzania.';
const rights='Mam prawo do użycia tej grafiki i zezwalam na jej publiczne wyświetlanie na mojej wizytówce. Jeśli to moje zdjęcie, zezwalam na rozpowszechnianie mojego wizerunku w tym celu do wycofania zgody.';
async function editor(root,call,demo,tools){
 const msg=(s,bad=false)=>{const a=root.querySelector('.dk-alert');if(a){a.textContent=s;a.classList.toggle('dk-error',bad)}};
 let current,photo='',working=false;
 async function load(){
  root.innerHTML='<p>Wczytywanie wizytówki…</p>';
  try{current=await call('mine');render()}catch(e){if(root.isConnected){root.innerHTML='<p>'+esc(explain(e))+'</p>'+button('reload','Odśwież');root.querySelector('button').onclick=load}}
 }
 function render(){
  if(!root.isConnected)return;
  delete root.dataset.changed;
  const x=current,d=x.draft||{show:[]};photo=d.photo||'';
  const hints={name:'np. Marta Nowak lub nazwa ośrodka',city:'np. Kraków',radius:'0 = na miejscu',area:'np. Kraków, Wieliczka, Podhale',phone:'+48 000 000 000',email:'kontakt@example.org',web:'https://',fb:'https://facebook.com/…',ig:'https://instagram.com/…',li:'https://linkedin.com/in/…',skills:'np. ratownik medyczny, instruktor KPP',about:'Komu i gdzie oferujesz szkolenia?'};
  const check=k=>'<label class="dk-pick"><input type="checkbox" name="show" value="'+k+'" '+(d.show.includes(k)?'checked':'')+' aria-label="Pokaż publicznie — '+F.labels[k]+'"> Pokaż</label>';
  const input=(k,wide=false)=>'<div class="dk-field '+(wide?'dk-wide':'')+'"><div><label for="dki-'+k+'">'+F.labels[k]+'</label>'+(F.optional.includes(k)?check(k):'')+'</div>'+
   (k==='region'?'<select id="dki-region" name="region">'+regions(d.region,'Wybierz województwo')+'</select>':k==='about'?'<textarea id="dki-about" name="about" rows="3" maxlength="360" placeholder="'+hints[k]+'">'+esc(d[k])+'</textarea>':
    '<input id="dki-'+k+'" name="'+k+'" value="'+esc(d[k])+'" maxlength="'+F.max[k]+'" placeholder="'+(hints[k]||'')+'" '+(k==='radius'?'inputmode="numeric"':k==='phone'?'inputmode="tel"':k==='email'?'inputmode="email"':'')+'>')+'</div>';
  root.innerHTML='<div class="dk-heading"><div><h1>Moja wizytówka</h1><p>Wizytówka jest dobrowolna i wliczona w cenę licencji STOP KRWOTOKOM SYSTEM. 0% prowizji, bez dodatkowych opłat. Ty ustalasz cenę i termin.</p></div>'+state(x)+'</div>'+
   '<p class="k4my">Licencja · '+licenseBadge(x.license)+' · '+esc(licenseDate(x.license))+'</p>'+
   (tools?'<div class="dk-tools"></div>':'')+
   (x.moderation!=='ok'?'<p class="dk-warning">'+esc(selected(x))+'. W sprawie przywrócenia wizytówki skontaktuj się z Centralą.</p>':'')+
   (!x.active?'<p class="dk-warning">Brak aktywnej licencji. Wizytówka jest niewidoczna. Nadal możesz ją ukryć, cofnąć zgodę lub usunąć dane.</p>':'')+
   '<form class="dk-editor" novalidate autocomplete="off"><div><section class="dk-box"><h2>Dane podstawowe</h2><p>Po publikacji te dane będą widoczne razem z numerem instruktora i statusem licencji.</p><div class="dk-fields">'+input('name',true)+input('city')+input('region')+'</div></section>'+
   '<section class="dk-box"><h2>Zdjęcie i zakres działania</h2><p>Zaznacz „Pokaż” przy każdym polu, które chcesz udostępnić. Pozostałe wartości zostaną w prywatnym szkicu. Aby klienci mogli znaleźć Cię po odległości, wybierz miejscowość z listy i pokaż promień dojazdu większy od zera.</p><div class="dk-fields">'+
   '<div class="dk-field dk-wide"><div><label for="dki-photo">Logo lub zdjęcie</label>'+check('photo')+'</div><input id="dki-photo" type="file" accept="image/png,image/jpeg"><small>JPG lub PNG, maks. 4 MB i 12 Mpx. Użyj własnego zdjęcia lub logo bez osób trzecich.</small><div class="dk-file"></div></div>'+
   input('area')+input('radius')+input('skills',true)+input('about',true)+'</div></section>'+
   '<section class="dk-box"><h2>Kontakt</h2><p>Wybierz co najmniej telefon, e-mail lub stronę. Użyj danych do kontaktu zawodowego. Odnośniki wymagają HTTPS.</p><div class="dk-fields">'+F.channels.map(k=>input(k)).join('')+'</div></section></div>'+
   '<aside><div class="dk-sticky"><div class="dk-heading"><h2>'+icon('eye')+' Podgląd publiczny</h2>'+button('preview','Powiększ','dk-link')+'</div><div class="dk-preview"></div>'+
   '<section class="dk-box dk-consent"><h2>Publikacja</h2><p class="dk-summary"></p>'+
   '<label><input type="checkbox" name="consent"><span>'+consent+'</span></label>'+
   '<label class="dk-rights" hidden><input type="checkbox" name="rights"><span>'+rights+'</span></label>'+
   '<p>Każdy może skopiować opublikowane dane. Po odnowieniu licencji wizytówka może wrócić, jeśli zgoda i publikacja są nadal włączone. '+(demo?'Wpisuj wyłącznie dane fikcyjne. <a href="zasady.html" target="_blank" rel="noopener">Projekt zasad i prywatności</a>':'<a href="polityka-prywatnosci.html" target="_blank" rel="noopener">Polityka prywatności</a> · <a href="regulamin-portalu.html" target="_blank" rel="noopener">Regulamin</a>')+'</p>'+
   '<div class="dk-ops">'+button('save','Zapisz szkic')+button('publish',x.visible?'Opublikuj zmiany':'Opublikuj','dk-red')+'</div>'+
   '<div class="dk-alert" role="status" aria-live="polite"></div>'+
   '<div class="dk-ops">'+(x.published?button('published','Zobacz wersję zapisaną do publikacji','dk-link'):'')+(x.requested?button('hide','Ukryj'):'')+(x.consent?button('withdraw','Wycofaj zgodę'):'')+(x.draft?button('remove','Usuń wizytówkę','dk-link'):'')+button('reload','Odśwież','dk-link')+'</div></section></div></aside></form>';
  if(tools)tools(root.querySelector('.dk-tools'),x,load);
  const form=root.querySelector('form'),el=form.elements;
  const picker=placePicker(el.city,{region:()=>el.region.value,initial:d.place,pick:t=>{el.region.value=t.region;reset()}});
  el.region.addEventListener('change',picker.changed);
  function data(){
   const o=Object.fromEntries(new FormData(form));delete o.rights;delete o.consent;
   o.show=new FormData(form).getAll('show');o.photo=photo;
   for(const k in o)if(typeof o[k]==='string'&&k!=='photo')o[k]=o[k].trim().replace(/[\r\n]+/g,' ');
   if(o.city&&o.region){
    const t=picker.resolve(false);
    if(t)o.place=t.id;
   }
   return o;
  }
  function model(p){return {...p,number:x.number,active:x.active}}
  function refresh(){
   const p=F.project(data());
   root.querySelector('.dk-file').innerHTML=photo?avatar({photo})+button('clearphoto','Usuń zdjęcie lub logo','dk-link'):'';
   root.querySelector('.dk-preview').innerHTML=card(model(p),true);
   root.querySelector('.dk-summary').textContent='Widoczne będą numer instruktora, status licencji'+(Object.keys(p).length?' oraz '+Object.keys(p).map(k=>F.labels[k].toLowerCase()).join(', '):'')+'.';
   root.querySelector('.dk-rights').hidden=!p.photo;
   form.querySelector('[data-do=save]').disabled=!x.active||x.moderation==='blocked'||working;
   form.querySelector('[data-do=publish]').disabled=!x.active||x.moderation!=='ok'||working;
  }
  function reset(){root.dataset.changed='yes';el.consent.checked=false;el.rights.checked=false;msg('');refresh()}
  form.oninput=e=>{e.target.removeAttribute('aria-invalid');if(!['consent','rights'].includes(e.target.name)&&e.target.type!=='file')reset()};
  form.querySelector('#dki-photo').onchange=async e=>{
   if(working||!e.target.files.length)return;
   working=true;refresh();
   try{photo=await resizeImage(e.target.files[0]);reset();msg('Dodano grafikę. Sprawdź pole „Pokaż” i podgląd.')}
   catch{msg(messages.photo,true);e.target.value=''}
   finally{working=false;refresh()}
  };
  form.onsubmit=e=>e.preventDefault();
  async function apply(op){
   if(working)return;
   const body={rev:x.rev};
   if(op==='publish'||op==='save')Object.assign(body,{data:data(),version:'SKS-K5',consent:el.consent.checked,rights:el.rights.checked});
   working=true;msg('Zapisywanie…');
   form.querySelectorAll('button,input,textarea,select').forEach(e=>e.disabled=true);
   try{
    current=await call(op,body);
    render();
    const text={save:'Szkic zapisany. Widok publiczny pozostał bez zmian.',publish:'Wizytówka opublikowana.',hide:'Wizytówka została ukryta.',withdraw:'Zgoda wycofana. Pozostał tylko prywatny szkic.',remove:'Wizytówka i szkic usunięte.'}[op];
    msg(text);root.querySelector('.dk-alert')?.scrollIntoView({block:'nearest'});
   }catch(e){
    form.querySelectorAll('button,input,textarea,select').forEach(a=>a.disabled=false);
    msg(explain(e),true);root.querySelector('.dk-alert')?.scrollIntoView({block:'nearest'});
    if(e.message==='place')picker.invalid();
    if(Object.hasOwn(F.labels,e.message))el.namedItem(e.message)?.setAttribute('aria-invalid','true');
   }finally{working=false;if(form.isConnected)refresh();else if(root.isConnected){
    const fresh=root.querySelector('form');fresh.querySelector('[data-do=save]').disabled=!current.active||current.moderation==='blocked';
    fresh.querySelector('[data-do=publish]').disabled=!current.active||current.moderation!=='ok';
   }}
  }
  form.onclick=e=>{
   const op=e.target.closest('button')?.dataset.do;if(!op||working)return;
   if(op==='preview'||op==='published')dialog(root,op==='preview'?'Podgląd przed publikacją':'Zapisana wersja',card(model(op==='preview'?F.project(data()):x.published),true));
   if(op==='clearphoto'){photo='';form.querySelector('#dki-photo').value='';form.querySelector('[value=photo]').checked=false;reset()}
   if(op==='reload'&&(!root.dataset.changed||confirm('Odświeżyć wizytówkę i odrzucić niezapisane zmiany?')))load();
   if(['publish','save','hide','withdraw'].includes(op))apply(op);
   if(op==='remove'){
    const d=dialog(root,'Usunąć wizytówkę?','<p>Usuniesz szkic, zdjęcie i opublikowane dane. Konto i licencja pozostaną bez zmian.</p><div class="dk-ops">'+button('cancel','Anuluj')+button('yes','Usuń trwale','dk-red')+'</div>');
    d.querySelector('[data-do=yes]').onclick=()=>{d.close();apply('remove')};
    d.querySelector('[data-do=cancel]').onclick=()=>d.close();
   }
  };
  refresh();
 }
 await load();
}
function administration(root,call){
 root.innerHTML='<div class="dk-heading"><div><h1>Wizytówki instruktorów</h1><p>Centrala · Wyszukiwarka STOP KRWOTOKOM SYSTEM</p></div>'+button('refresh',icon('refresh')+'Odśwież')+'</div>'+
  '<div class="dk-stats"></div><details class="k4register dk-box"><summary>Rejestr licencji</summary><p>Wyszukiwanie po numerze lub nazwisku obejmuje też osoby bez wizytówki. Filtr województwa dotyczy wizytówek. Zmiany licencji wykonujesz w dotychczasowym rejestrze Centrali.</p><div class="k4registry"></div><div class="dk-licensepages"></div></details><details class="dk-regions dk-box"><summary>Instruktorzy według województwa</summary><p>Widoczne / wszystkie wizytówki z podanym województwem. Instruktorzy bez wizytówki nie są przypisani do regionu.</p><div></div></details>'+
  '<form class="dk-adminsearch dk-box"><label>Wyszukaj instruktora<input name="q" maxlength="80" placeholder="Nazwisko, firma lub numer instruktora"></label><label>Województwo<select name="region">'+regions()+'</select></label><button type="submit" class="dk-btn dk-red">'+icon('search')+'Szukaj</button>'+button('reset','Wyczyść','dk-link')+'</form>'+
  '<p class="dk-alert" role="status"></p><div class="dk-records"></div><p class="dk-hint">Ukrycie wstrzymuje publikację. Blokada zatrzymuje również zapisywanie zmian i obowiązuje po usunięciu wizytówki. Przywrócenie wymaga aktywnej licencji, zgody i włączonej publikacji.</p>';
 let seq=0,offset=0,licenseOffset=0,rows=[],q={},busy=false;
 const form=root.querySelector('form'),list=root.querySelector('.dk-records'),msg=root.querySelector('.dk-alert');
 async function reload(){
  const v=++seq;list.setAttribute('aria-busy','true');
  try{
   const a=await call('admin',{...q,offset,licenseOffset});if(seq!==v||!root.isConnected)return;
   rows=a.rows;licenses(root,a.licenses);
   const statuses=root.querySelector('.dk-licensepages');
   statuses.innerHTML='<span>Licencje i konta · '+a.licenseTotal+'</span>'+
     (licenseOffset?button('license-prev','Wstecz'):'')+
     (licenseOffset+18<a.licenseTotal?button('license-next','Dalej'):'');
   root.querySelector('.dk-stats').innerHTML=[['Opublikowane',a.published],['Wszystkie wizytówki',a.all],['Aktywne blokady',a.blocked]].map(([k,n])=>'<div class="dk-box"><b>'+n+'</b><span>'+k+'</span></div>').join('');
   root.querySelector('.dk-regions div').innerHTML=F.regions.map(r=>'<div>'+r+' <strong>'+(a.regions[r]?.visible||0)+' / '+(a.regions[r]?.all||0)+'</strong></div>').join('');
   list.innerHTML=rows.length?rows.map((r,i)=>'<div class="dk-row dk-box" data-row="'+i+'"><div><strong>'+esc(r.name||r.person||'Brak treści')+'</strong><small>'+esc([r.num,r.region,r.name&&r.person!==r.name?r.person:''].filter(Boolean).join(' · '))+'</small></div>'+state(r)+'<div class="dk-ops">'+(r.saved?button('inspect','Podgląd'):'')+(r.moderation!=='ok'?button('ok',r.moderation==='blocked'?'Odblokuj':'Przywróć'):'')+(r.moderation==='ok'?button('hidden','Ukryj'):'')+(r.moderation!=='blocked'?button('blocked','Zablokuj','dk-link'):'')+'</div></div>').join('')+pages(a.total,offset,15):'<div class="dk-empty">Brak wizytówek dla tych filtrów.</div>';
  }catch(e){if(v===seq&&root.isConnected){
   msg.textContent=explain(e);list.replaceChildren();licenses(root,null);
   for(const node of root.querySelectorAll('.dk-stats,.dk-regions div,.dk-licensepages'))node.replaceChildren();
  }}
  finally{if(v===seq)list.removeAttribute('aria-busy')}
 }
 form.onsubmit=e=>{e.preventDefault();q=Object.fromEntries(new FormData(form));licenseOffset=0;offset=0;msg.textContent='';reload()};
 root.onclick=async e=>{
  const btn=e.target.closest('button[data-do]');if(!btn||busy)return;
  const op=btn.dataset.do,r=rows[Number(btn.closest('[data-row]')?.dataset.row)];
  if(op==='license-next'||op==='license-prev'){
   if(list.hasAttribute('aria-busy'))return;
   licenseOffset=Math.max(0,licenseOffset+(op==='license-next'?18:-18));await reload();
   root.querySelector('.k4register').scrollIntoView({block:'start'});return;
  }
  if(op==='refresh')return reload();
  if(op==='reset'){form.reset();return form.requestSubmit()}
  if(op==='prev'||op==='next'){offset+=op==='prev'?-15:15;form.scrollIntoView();return reload()}
  if(!r)return;
  try{
   if(op==='inspect'){
    const x=await call('inspect',{id:r.id});if(!root.isConnected)return;
    const c=d=>card({...d,number:x.number,active:x.active},true);
    dialog(root,'Podgląd Centrali',(x.published?'<h3>'+(x.visible?'Wersja publiczna':'Zapisana wersja · niewidoczna')+'</h3>'+c(x.published):'')+(x.draft?'<h3>Szkic · tylko pola wybrane do publikacji</h3>'+c(x.draft):''));return;
   }
   if(!['blocked','hidden','ok'].includes(op))return;
   const action={blocked:'Zablokuj',hidden:'Ukryj',ok:'Przywróć'}[op];
   const d=dialog(root,action+' wizytówkę','<p>'+esc(r.name||r.person)+' · '+esc(r.num)+'</p><p>'+({blocked:'Blokada pozostanie na koncie także po usunięciu wizytówki.',hidden:'Wizytówka zniknie do czasu przywrócenia przez Centralę.',ok:'Zniesiesz ograniczenie Centrali. Decyzja instruktora i licencja nadal obowiązują.'})[op]+'</p><div class="dk-ops">'+button('cancel','Anuluj')+button('confirm',action,'dk-red')+'</div>');
   d.querySelector('[data-do=cancel]').onclick=()=>d.close();
   d.querySelector('[data-do=confirm]').onclick=async()=>{
    if(busy)return;busy=true;d.close();
    try{await call('moderate',{id:r.id,rev:r.rev,mode:op});msg.textContent='Zapisano decyzję dla '+r.num+'.'}
    catch(err){msg.textContent=explain(err)}finally{busy=false;await reload()}
   };
  }catch(err){msg.textContent=explain(err)}
 };
 reload();
}
let pending;
function needPlaces(){
 if(globalThis.SKSPlaces&&globalThis.SKSTravel)return Promise.resolve();
 if(!pending){
  const script=name=>new Promise((resolve,reject)=>{
    const el=document.createElement('script');el.src='assets/js/katalog-'+name+'.js?v=k5';el.onload=resolve;el.onerror=reject;document.head.append(el);
  });
  pending=script('places').then(()=>script('travel')).catch(err=>{pending=null;throw err});
 }
 return pending;
}
function mount(container,mode,{transport=live,demo=false,tools=null,extensions=null}={}){
 const root=document.createElement('div');root.className='dk dk-'+mode;
 container.replaceChildren(root);const call=wrapApi(transport);
 if(mode==='search')return search(root,call,demo,extensions);
 if(mode==='editor'){
  root.textContent='Wczytywanie miejscowości…';
  const open=()=>needPlaces().then(()=>{if(root.isConnected)editor(root,call,demo,tools)}).catch(()=>{
   root.innerHTML='<p>Nie udało się pobrać listy miejscowości.</p>'+button('reload','Spróbuj ponownie');
   root.querySelector('button').onclick=open;
  });
  open();
 }
 if(mode==='admin')administration(root,call);
 return ()=>root.remove();
}
window.SKSDirectory=Object.freeze({mount,icon,consent,rights});
})();
