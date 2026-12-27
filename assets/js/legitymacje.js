'use strict';
const SKCredential = (() => {
  const valid = code => typeof code==='string' && /^[a-f0-9]{32}$/.test(code);
  const url = code => 'https://stopkrwotokom-system.pl/id.html#'+code;
  const labels = {suspend:'Zawieś uprawnienia',revoke:'Cofnij uprawnienia',resume:'Przywróć uprawnienia'};
  const past = {suspend:'Zawieszenie',revoke:'Cofnięcie',resume:'Przywrócenie'};
  const note = {
    suspend:'Instruktor utraci dostęp do funkcji instruktorskich. Skan pokaże nieaktywne uprawnienia. Możesz później zdjąć zawieszenie.',
    revoke:'Instruktor utraci uprawnienia. Skan pokaże nieaktywne uprawnienia. Jego konto i historia pozostaną w rejestrze.',
    resume:'Zdejmiesz blokadę. Jeśli licencja wygasła, dostęp pozostanie nieaktywny do jej odnowienia.'
  };
  const error = {
    protected:'Konto administratora jest chronione.',
    stale:'Dane zmieniły się w innej karcie. Odśwież rejestr.',
    busy:'Trwa zatwierdzanie dostępu. Odśwież rejestr za chwilę.',
    invalid:'Sprawdź powód decyzji i aktualny status instruktora.'
  };
  function svg(code) {
    if(!valid(code) || typeof window.qrcode!=='function') return '';
    const qr=window.qrcode(0,'M');
    qr.addData(url(code),'Byte');
    qr.make();
    const size=qr.getModuleCount();
    let path='';
    for(let y=0;y<size;y++) {
      for(let x=0;x<size;x++) if(qr.isDark(y,x)) path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
    }
    return '<svg class="sk-live-qr" role="img" aria-label="QR" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(size+8)+' '+(size+8)+'" shape-rendering="crispEdges">'+
      '<rect width="100%" height="100%" fill="white"/><path fill="#000" d="'+path+'"/></svg>';
  }
  const tasks=new WeakMap();
  function nameLines(ctx, value, width) {
    if (ctx.measureText(value).width <= width) return [value];
    const lines = [];
    let line = '';
    for (const word of value.split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width <= width) {
        line += ' ' + word;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      // If the whole surname cannot fit, break at the hyphen first.
      for (const unit of word.match(/[^-‐]*[-‐]|[^-‐]+$/gu) || []) {
        if (line && ctx.measureText(line + unit).width > width) {
          lines.push(line);
          line = '';
        }
        if (ctx.measureText(unit).width <= width) {
          line += unit;
          continue;
        }
        // A very long unbroken word can still need several lines. Balance
        // them to avoid leaving a single letter alone at the end.
        const letters = Array.from(unit);
        while (letters.length) {
          const rest = letters.join('');
          const parts = Math.ceil(ctx.measureText(rest).width / width);
          let count = Math.ceil(letters.length / parts);
          while (count > 1 && ctx.measureText(letters.slice(0, count).join('')).width > width) count--;
          line = letters.splice(0, count).join('');
          if (letters.length) { lines.push(line); line = ''; }
        }
      }
    }
    lines.push(line);
    return lines;
  }

  // Keep the readable HTML underneath. Printing uses the same high-resolution
  // lettering as the preview, independent of the PDF viewer's font metrics.
  function paintFields(badge) {
    const cardWidth = badge.getBoundingClientRect().width;
    if (!cardWidth) return;
    const scale = 1800 / cardWidth;
    for (const field of badge.querySelectorAll('.sk-id-live')) {
      const box = field.getBoundingClientRect();
      const strong = field.querySelector('strong');
      if (!strong || !box.width || !box.height) continue;
      const canvas = field.querySelector('canvas') || document.createElement('canvas');
      canvas.width = Math.round(box.width * scale);
      canvas.height = Math.round(box.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const frame = getComputedStyle(field);
      const type = getComputedStyle(strong);
      const padding = Math.max(2, Math.ceil(parseFloat(frame.paddingLeft) * scale));
      const width = Math.max(1, canvas.width - 2 * padding);
      const value = strong.textContent.trim().normalize('NFC').toUpperCase();
      const wrap = field.classList.contains('sk-id-live-name');
      let size = Math.min(parseFloat(type.fontSize) * scale, canvas.height * 0.82);
      let lines;
      let step;
      for (;;) {
        ctx.font = type.fontWeight + ' ' + size + 'px ' + type.fontFamily;
        lines = wrap ? nameLines(ctx, value, width) : [value];
        step = size * 1.16;
        const widest = Math.max(...lines.map(line => ctx.measureText(line).width));
        if ((widest <= width && lines.length * step <= canvas.height) || size <= 1) break;
        size = Math.max(1, size * Math.min(0.9, width / widest));
      }
      const metrics = lines.map(line => ctx.measureText(line));
      const ascent = Math.max(...metrics.map(m => m.actualBoundingBoxAscent ?? size * 0.8));
      const descent = Math.max(...metrics.map(m => m.actualBoundingBoxDescent ?? size * 0.2));
      const baseline = (canvas.height - (lines.length - 1) * step + ascent - descent) / 2;
      ctx.fillStyle = frame.backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = type.color;
      lines.forEach((line, i) => ctx.fillText(line, padding, baseline + i * step));
      canvas.setAttribute('aria-hidden', 'true');
      field.append(canvas);
    }
  }

  function mount(badge,profile,en) {
    if(!badge) return;
    paintFields(badge);
    const target=badge.querySelector('.sk-id-verification-note');
    const button=document.getElementById('sk-id-print-button');
    const info=document.querySelector('.sk-id-availability');
    const timer=window.setTimeout(()=>{if(badge.isConnected && !target.querySelector('.sk-live-qr')) info.textContent='Weryfikacja trwa dłużej. Odśwież profil, jeśli kod się nie pojawi.';},10000);
    button.disabled=true;
    target.textContent=en?'CHECKING…':'POBIERANIE KODU…';
    const task=(async()=>{
      try {
        const card=await window.SKAuth.myCredential();
        // Older database during rollout: keep the previous issuer-verification card only
        // when PostgREST explicitly reports a missing RPC. Network errors fail closed.
        if (badge.isConnected && card?.legacy===true) {
          badge.classList.add('sk-issuer-only');
          target.textContent=en?'VERIFY WITH ISSUER':'POTWIERDŹ U ORGANIZATORA';
          info.textContent='Wersja bez QR. Uprawnienia potwierdza organizator.';
          button.disabled=false;
          return true;
        }
        if(!badge.isConnected || card?.instructor_id!==profile.instructor_id ||
          card.display_name!==profile.display_name || card.valid_until!==profile.valid_until) throw Error();
        const code=svg(card.code);
        if(!code) throw Error();
        const text=en?'Verify licence':'Sprawdź licencję';
        target.innerHTML='<a href="'+url(card.code)+'" target="_blank" rel="noopener noreferrer" aria-label="'+text+'">'+
          '<svg class="sk-id-qr-caption" viewBox="0 0 400 160" aria-hidden="true" focusable="false">'+
          '<g font-size="50" letter-spacing="3"><text y="54">'+(en?'ONLINE':'SPRAWDŹ')+'</text>'+
          '<text y="127">'+(en?'CHECK':'ONLINE')+'</text></g></svg>'+code+'</a>';
        info.textContent='Po zeskanowaniu kodu widać imię i nazwisko, numer oraz status licencji. Kod pozostaje ten sam po odnowieniu.';
        button.disabled=false;
        return true;
      } catch {
        if(badge.isConnected) {
          target.textContent=en?'QR UNAVAILABLE':'BRAK KODU QR';
          info.textContent='Nie udało się potwierdzić danych do wydruku. Odśwież profil i spróbuj ponownie.';
        }
        return false;
      } finally { clearTimeout(timer); }
    })();
    tasks.set(badge,task);
  }
  function register(registry,desk,active,afterChange) {
    const dialog=document.createElement('dialog');
    dialog.className='sk-credential-dialog';
    dialog.setAttribute('aria-labelledby','sk-credential-title');
    registry.append(dialog);
    let busy=false,version=0;
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
    dialog.addEventListener('close',()=>{version++;dialog.replaceChildren()});
    registry.addEventListener('click',e=>{
      const btn=e.target.closest('button[data-credential]');
      if(!btn || !active() || busy || dialog.open) return;
      const row=desk.profiles[Number(btn.dataset.credential)];
      if(!row||!valid(row.code)) return;
      const v=++version;
      const held=['suspended','revoked'].includes(row.status);
      const options=row.protected?[]:held?(row.status==='suspended'?['resume','revoke']:['resume']):row.enabled?['suspend','revoke']:[];
      const input=options.length? `
        <form class="sk-status-form">
          <label>Zmień status
            <select name="decision" required>
              <option value="">Wybierz działanie</option>
              ${options.map(op=>'<option value="'+op+'">'+labels[op]+'</option>').join('')}
            </select>
          </label>
          <div class="sk-status-confirm" hidden>
            <p class="sk-status-note"></p>
            <label>Powód widoczny tylko w Centrali
              <textarea name="reason" minlength="4" maxlength="300" rows="2" placeholder="Wpisz powód decyzji" required></textarea>
            </label>
            <label class="sk-status-check"><input type="checkbox" required name="sure"><span></span></label>
            <button type="submit" class="sk-status-apply"></button>
          </div>
          <p role="alert"></p>
        </form>` : '<p>'+(row.protected?'Konto administratora jest chronione.':'Brak aktywnej licencji do zmiany.')+'</p>';
      dialog.innerHTML=`
        <div class="sk-cred-head"><small>LEGITYMACJA INSTRUKTORA</small><button type="button" class="sk-cred-close">Zamknij</button></div>
        <h2 id="sk-credential-title">${mk(row.display_name)}</h2>
        <div class="sk-cred-main">
          <div class="sk-cred-qr">${svg(row.code)}</div>
          <div><b>${mk(row.instructor_id)}</b>${centralStateLabel(row.status)}
            <p>Termin licencji<br><b>${row.valid_until?mk(dateFormat(row.valid_until)):'—'}</b></p>
            <a href="${url(row.code)}" rel="noopener noreferrer" target="_blank">Sprawdź online</a>
          </div>
        </div>
        ${input}
        <details><summary>Historia zmian statusu</summary><div class="sk-status-log" role="status"></div></details>`;
      dialog.querySelector('.sk-cred-close').onclick=()=>{if(!busy)dialog.close()};
      const details=dialog.querySelector('details');
      const log=details.querySelector('.sk-status-log');
      details.ontoggle=async()=>{
        if(!active() || !details.open || log.childElementCount) return;
        log.textContent='Pobieranie historii…';
        try{
          const events=await window.SKAuth.credentialHistory(row.instructor_id);
          if(!active() || v!==version || !dialog.open) return;
          const stamp=date=>new Date(date).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'});
          log.innerHTML=events.length?events.map(h=>'<p><b>'+mk(past[h.event])+' · '+mk(stamp(h.at))+'</b><br>'+mk(h.reason)+'</p>').join(''):'<p>Brak ręcznych zmian statusu.</p>';
        }catch { log.textContent='Nie udało się pobrać historii. Otwórz ją ponownie.'; }
      };
      dialog.showModal();
      const form=dialog.querySelector('form');
      if(!form) return;
      const {decision,reason,sure}=form.elements;
      const alert=form.querySelector('[role=alert]');
      decision.onchange=()=>{
        const action=decision.value;
        sure.checked=false;
        alert.textContent='';
        form.querySelector('.sk-status-confirm').hidden=!action;
        form.querySelector('.sk-status-note').textContent=note[action]||'';
        form.querySelector('.sk-status-check span').textContent='Potwierdzam zmianę dla '+row.display_name+' ('+row.instructor_id+').';
        form.querySelector('button').textContent=labels[action]||'Zapisz';
      };
      form.onsubmit=async ev=>{
        ev.preventDefault();
        if(busy||!active()||!sure.checked||!options.includes(decision.value))return;
        if(reason.value.trim().length<4){alert.textContent='Podaj powód decyzji (co najmniej 4 znaki).';return;}
        busy=true;
        const controls=Array.from(dialog.querySelectorAll('button,textarea,select,input'));
        controls.forEach(n=>n.disabled=true);
        const search=registry.querySelector('input[type="search"]')?.value||'';
        const uncertain='Nie potwierdzono operacji. Odśwież rejestr przed ponowieniem.';
        try {
          const result=await window.SKAuth.changeCredential(row,decision.value,reason.value.trim());
          if(!active() || v!==version) return;
          if(result.status==='saved') {
            dialog.close();
            afterChange('Zapisano zmianę statusu · '+row.instructor_id,search);
          } else alert.textContent=error[result.status]||uncertain;
        }catch{ alert.textContent=uncertain; }
        finally { busy=false; controls.forEach(n=>n.disabled=false);sure.checked=false; }
      };
    });
  }
  return Object.freeze({mount,register,valid,ready:badge=>tasks.get(badge)});
})();
