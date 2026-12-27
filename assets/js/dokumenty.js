// Files are opened locally. Only the flattened JPEG previews can leave this editor.
(() => {
  'use strict';
  const limit=4, maxSide=1950;
  function sheet(w,h) {
    if(!Number.isFinite(w+h) || Math.min(w,h)<1 || Math.max(w/h,h/w)>15)throw Error('format');
    const page=document.createElement('canvas');
    page.width=Math.round(w);
    page.height=Math.round(h);
    const ctx=page.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,page.width,page.height);
    return page;
  }
  async function renderFile(file,space) {
    if(!file.size || file.size>12*1024*1024)throw Error('size');
    if(space<1)throw Error('pages');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(bytes[0]===37 && bytes[1]===80 && bytes[2]===68 && bytes[3]===70) {
      const pdf=await import('../vendor/pdfjs-6.5.438/pdf.min.js');
      pdf.GlobalWorkerOptions.workerSrc=new URL('assets/vendor/pdfjs-6.5.438/pdf.worker.min.js',document.baseURI).href;
      const task=pdf.getDocument({data:bytes, useWasm:false, isEvalSupported:false, useWorkerFetch:false,
        enableXfa:false, disableFontFace:true, useSystemFonts:true, stopAtErrors:true,
        maxImageSize:32000000, canvasMaxAreaInBytes:48000000});
      const outputs=[];
      try{
        const doc=await task.promise;
        if(!doc.numPages||doc.numPages>space)throw Error('pages');
        for(let i=1;i<=doc.numPages;i++){
          const page=await doc.getPage(i);
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:maxSide/Math.max(base.width,base.height)});
          const canvas=sheet(viewport.width,viewport.height);
          await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,background:'#fff'}).promise;
          page.cleanup();
          outputs.push(canvas);
        }
        return outputs;
      }finally{await task.destroy()}
    }
    const kind=bytes[0]===255&&bytes[1]===216?'jpeg':
      bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'png':
      String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'?'webp':'';
    if(!kind)throw Error('format');
    const img=await createImageBitmap(new Blob([bytes],{type:'image/'+kind}),{imageOrientation:'from-image'});
    try{
      if(img.width*img.height>55000000||Math.min(img.width,img.height)<32)throw Error('format');
      const scale=Math.min(1,maxSide/Math.max(img.width,img.height));
      const canvas=sheet(img.width*scale,img.height*scale);
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      return [canvas];
    }finally{img.close()}
  }
  function paint(out, page, preview=null) {
    const src=page.canvas;
    if(out.width!==src.width)out.width=src.width;
    if(out.height!==src.height)out.height=src.height;
    const c=out.getContext('2d',{alpha:false});
    c.drawImage(src,0,0);
    c.fillStyle='#000';
    for(const [x,y,w,h] of preview?[...page.boxes,preview]:page.boxes)c.fillRect(x,y,w,h);
  }
  function flatten(pages){
    return pages.map(page=>{
      const out=sheet(page.canvas.width,page.canvas.height);
      paint(out,page);
      const budget=Math.min(1600000,Math.floor(3198000/pages.length));
      for(const size of [maxSide,1560,1280,1080]){
        let resized=out;
        if(Math.max(out.width,out.height)>size){
          const k=size/Math.max(out.width,out.height);
          resized=sheet(out.width*k,out.height*k);
          resized.getContext('2d').drawImage(out,0,0,resized.width,resized.height);
        }
        for(const quality of [.91,.82,.71,.60]){
          const value=resized.toDataURL('image/jpeg',quality);
          if(value.startsWith('data:image/jpeg;base64,') && value.length-23<=budget)return value.slice(23);
        }
      }
      throw Error('size');
    });
  }
  function mount(host,invitation,examCode,service){
    let pages=[], current=0, revision=null, mode='', busy=false, cancelled=false;
    let payload=null, drag=null, anchor=null, lastStatus='', generation=0;
    let uncertain=false;
    const url=new URL('/functions/v1/sks-dokumenty',service);
    const reasons={unreadable:'Zdjęcie jest nieczytelne. Dodaj wyraźniejsze zdjęcie lub PDF.',
      incomplete:'Brakuje danych potrzebnych do weryfikacji. Pokaż imię, nazwisko, uprawnienie, wystawcę i datę.',
      private:'Na kopii pozostały zbędne dane. Zasłoń je przed ponownym wysłaniem.',
      different:'Prześlij dokument potwierdzający właściwe uprawnienia.',
      expired:'Minęło 30 dni. Poprzednia kopia nie jest już dostępna. Prześlij ją ponownie lub wybierz weryfikację poza portalem.',
      contact:'Ustal z Centralą, w jaki sposób potwierdzisz uprawnienia.'};
    host.hidden=false;
    host.innerHTML=''+
      '<div class="pf-summary" role="status" tabindex="-1">'+
      '<h3>Sprawdzam zgłoszenie…</h3><p class="pf-state"></p><p class="pf-stamp" hidden></p></div>'+
      '<div class="pf-choices" hidden>'+
      '<button class="button" type="button" data-do="file">Dodaj dokument</button>'+
      '<button type="button" data-do="outside">Potwierdź kwalifikacje poza portalem</button></div>'+
      '<button type="button" data-do="refresh" hidden>Sprawdź status</button>'+
      '<p class="pf-return"><strong>Możesz wrócić później</strong>Otwórz ten sam link z zaproszenia i wpisz ten sam 8-cyfrowy kod. Zobaczysz wynik i status zgłoszenia bez ponownego testu.</p>'+
      '<button type="button" data-do="options" hidden>Wróć do wyboru sposobu weryfikacji</button>'+
      '<section class="pf-edit" hidden>'+
      '<h4>Dodaj dyplom lub potwierdzenie uprawnień</h4>'+
      '<p>Zostaw widoczne imię i nazwisko, rodzaj uprawnienia, wystawcę oraz datę i okres ważności. Zasłoń PESEL, adres, datę urodzenia i inne zbędne dane. Nie dodawaj dokumentu tożsamości.</p>'+
      '<label class="pf-pick">Wybierz zdjęcie lub PDF<input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" multiple></label>'+
      '<p class="pf-small">JPG, PNG, WEBP lub PDF bez hasła. Do 12 MB na plik i łącznie 4 strony.</p>'+
      '<p class="pf-draft" hidden>Dokument jest tylko w tej karcie. Jeśli ją zamkniesz przed wysłaniem, trzeba będzie ponownie dodać plik i zasłonić dane.</p>'+
      '<div class="pf-draw" hidden><div class="pf-bar"><button type="button" data-do="prev">Wstecz</button><strong class="pf-page"></strong><button type="button" data-do="next">Dalej</button></div>'+
      '<h4>Zasłoń dane na dokumencie</h4><p>Przeciągnij palcem lub myszką po danych albo dotknij dwóch przeciwległych rogów pola. Zostaw margines wokół tekstu. Każdy czarny prostokąt zakrywa wybrany obszar.</p>'+
      '<div class="pf-bar"><button type="button" data-do="scale">Powiększ</button><button type="button" data-do="pan" aria-pressed="false">Przesuwaj</button><button type="button" data-do="undo">Cofnij zasłonięcie</button><button type="button" data-do="remove">Usuń stronę</button></div>'+
      '<div class="pf-frame"><canvas tabindex="0" aria-label="Dokument do zasłonięcia danych. Strzałkami przesuń kursor. Spacją zaznacz pierwszy i drugi róg. Escape anuluje."></canvas></div>'+
      '<p class="pf-small pf-count" aria-live="polite"></p>'+
      '<button type="button" class="button" data-do="preview">Sprawdź podgląd przed wysłaniem</button></div></section>'+
      '<section class="pf-check" hidden><h4>Taką kopię zobaczy Centrala</h4>'+
      '<p>Sprawdź każdą stronę. Wyślemy tylko widoczne poniżej obrazy. Jeśli nadal widać PESEL lub inne zbędne dane, wróć do edycji.</p>'+
      '<div class="pf-images"></div><button type="button" data-do="back">Wróć do edycji</button>'+
      '<label class="pf-ack"><input type="checkbox" class="pf-verified">Sprawdziłem wszystkie strony. Na kopii nie ma numeru PESEL ani innych zbędnych danych.</label>'+
      '<button type="button" class="button" data-do="submit">Wyślij dokument do Centrali</button></section>'+
      '<section class="pf-offline" hidden><h4>Weryfikacja poza portalem</h4>'+
      '<p>Wybierz tę opcję, jeśli Centrala ma już Twój dokument lub chcesz potwierdzić kwalifikacje poza portalem.</p>'+
      '<p>Aby ustalić sposób weryfikacji, napisz na <strong>stop@h-core.edu.pl</strong> z adresu użytego przy zgłoszeniu. Nie wysyłaj zwykłym e-mailem skanów, numeru PESEL ani kodu do testu.</p>'+
      '<button type="button" class="button" data-do="external">Wyślij bez załącznika</button></section>'+
      '<p class="pf-error" role="alert"></p><p class="pf-small pf-bottom"><a href="polityka-prywatnosci.html" target="_blank" rel="noopener">Ochrona danych</a></p>';
    const el=s=>host.querySelector(s), btn=k=>el('[data-do="'+k+'"]');
    const status=el('.pf-state'), error=el('.pf-error'), file=el('input[type=file]'), ok=el('.pf-verified');
    const frame=el('.pf-frame'), canvas=el('canvas'), images=el('.pf-images');
    const summary=el('.pf-summary'), heading=el('.pf-summary h3'), stamp=el('.pf-stamp');
    let cursor=null;
    const page=()=>pages[current];
    function tell(msg){error.textContent=msg;if(msg)error.scrollIntoView({block:'nearest'})}
    function show(section){section.hidden=false;section.scrollIntoView({block:'start'})}
    function update(){
      if(cancelled)return;
      for(const node of host.querySelectorAll('button,input'))node.disabled=busy;
      btn('undo').disabled=busy||(!page()?.boxes.length&&!anchor);
      btn('prev').disabled=busy||current===0;
      btn('next').disabled=busy||current>=pages.length-1;
      btn('submit').disabled=busy||uncertain||!payload||!ok.checked;
      const choosing=!mode && !uncertain && ['waiting','correction','external'].includes(lastStatus);
      el('.pf-choices').hidden=!choosing;
      btn('outside').hidden=lastStatus==='external';
      btn('options').hidden=!mode||uncertain||mode==='preview';
      btn('refresh').hidden=!uncertain && (!!mode||!lastStatus||lastStatus==='waiting');
      btn('refresh').textContent=uncertain?'Sprawdź status zgłoszenia':'Odśwież status';
      el('.pf-return').hidden=!!mode&&!uncertain;
      el('.pf-draft').hidden=!pages.length;
      btn('external').disabled=busy||uncertain;
      el('.pf-draw').hidden=!pages.length;
      el('.pf-edit').hidden=uncertain||mode!=='file';
      el('.pf-check').hidden=uncertain||mode!=='preview';
      el('.pf-offline').hidden=uncertain||mode!=='outside';
      host.setAttribute('aria-busy',String(busy));
    }
    function clearPreview(){images.replaceChildren();payload=null;ok.checked=false}
    function reset(){
      generation++;clearPreview();
      for(const p of pages)p.canvas.width=0;
      pages=[];file.value='';canvas.width=0;current=0;drag=anchor=cursor=null;
    }
    function redraw(){
      if(!page())return;
      paint(canvas,page(),drag?.rect);
      el('.pf-page').textContent='Strona '+(current+1)+' z '+pages.length;
      el('.pf-count').textContent=anchor?'Wskaż przeciwległy róg.':'Liczba zasłonięć na stronie '+page().boxes.length+'.';
      if(anchor||cursor){
        const c=canvas.getContext('2d'),[x,y]=cursor||anchor;
        c.fillStyle='#ad1935';c.fillRect(x-13,y-3,26,6);c.fillRect(x-3,y-13,6,26);
      }
      update();
    }
    function focusPage(){
      anchor=cursor=drag=null;
      frame.classList.remove('pf-zoom','pf-pan');
      btn('scale').textContent='Powiększ';btn('pan').textContent='Przesuwaj';btn('pan').setAttribute('aria-pressed','false');
      frame.scrollTop=frame.scrollLeft=0;redraw();update();
    }
    function box(a,b){
      const x=Math.floor(Math.min(a[0],b[0])),y=Math.floor(Math.min(a[1],b[1]));
      return [x-3,y-3,Math.ceil(Math.abs(a[0]-b[0]))+6,Math.ceil(Math.abs(a[1]-b[1]))+6];
    }
    function finish(a,b){
      const r=box(a,b);
      if(r[2]>10&&r[3]>10){page().boxes.push(r);anchor=null}
      else anchor=a;
      drag=null;redraw();
    }
    function point(e){
      const r=canvas.getBoundingClientRect();
      return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*canvas.width,
        Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))*canvas.height];
    }
    canvas.onpointerdown=e=>{
      if(!page()||busy||mode!=='file'||frame.classList.contains('pf-pan')||!e.isPrimary||e.button!==0)return;
      e.preventDefault();cursor=null;canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,from:anchor||point(e)};
    };
    canvas.onpointermove=e=>{if(drag?.id===e.pointerId){drag.rect=box(drag.from,point(e));redraw()}};
    canvas.onpointerup=e=>{if(drag?.id===e.pointerId)finish(drag.from,point(e))};
    canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(drag){drag=null;redraw()}};
    canvas.onkeydown=e=>{
      if(!page()||busy||!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp',' ','Enter','Escape'].includes(e.key))return;
      e.preventDefault();cursor=cursor||[canvas.width/2,canvas.height/2];
      const step=e.shiftKey?40:5;
      if(e.key==='Escape'){cursor=anchor=null}
      else if(e.key===' '||e.key==='Enter'){if(anchor)finish(anchor,cursor);else anchor=cursor.slice()}
      else{const axis=['ArrowLeft','ArrowRight'].includes(e.key)?0:1;
        cursor[axis]=Math.min(axis?canvas.height:canvas.width,Math.max(0,cursor[axis]+step*(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)))}
      redraw();
    };
    file.onchange=async()=>{
      if(busy||!file.files.length)return;
      const inputs=Array.from(file.files),ticket=generation;
      file.value='';busy=true;update();tell('');
      el('.pf-pick').firstChild.textContent='Przygotowuję podgląd na tym urządzeniu…';
      try{
        if(inputs.length+pages.length>limit)throw Error('pages');
        const extra=[];
        for(const f of inputs)extra.push(...await renderFile(f,limit-pages.length-extra.length));
        if(cancelled||ticket!==generation)return;
        current=pages.length;pages.push(...extra.map(canvas=>({canvas,boxes:[]})));focusPage();
        show(el('.pf-draw'));
      }catch(e){if(!cancelled)tell(e.message==='size'?'Plik musi mieć od 1 bajtu do 12 MB.':e.message==='pages'?'Dodaj maksymalnie 4 strony łącznie. Wybierz potrzebne strony lub zdjęcia.':'Nie można otworzyć pliku. Wybierz zdjęcie JPG, PNG, WEBP lub PDF bez hasła.')}
      finally{busy=false;if(!cancelled)el('.pf-pick').firstChild.textContent='Wybierz zdjęcie lub PDF';update()}
    };
    const texts={
      waiting:['Potwierdź kwalifikacje','Dodaj zdjęcie lub PDF potwierdzający uprawnienia instruktorskie albo prowadzenie zajęć praktycznych z edukacji dla bezpieczeństwa.'],
      attached:['Dokument wysłany','Zgłoszenie czeka na weryfikację w Centrali SKS. Nie musisz wysyłać dokumentu ponownie.'],
      external:['Zgłoszenie wysłane bez załącznika','Zgłoszenie trafiło do Centrali SKS. Kwalifikacje potwierdzisz poza portalem. W razie potrzeby możesz tu dodać dokument.'],
      correction:['Uzupełnij zgłoszenie',''],
      approved:['Uprawnienia instruktora przyznane','Centrala SKS zatwierdziła Twoje zgłoszenie. Przy pierwszym logowaniu otwórz link z wiadomości e-mail i ustaw hasło. Jeśli masz już konto, zaloguj się do portalu.'],
      declined:['Odmowa autoryzacji','Centrala SKS odmówiła autoryzacji. W razie pytań napisz na stop@h-core.edu.pl.'],
      processing:['Trwa zatwierdzanie','Centrala przetwarza zgłoszenie. Odśwież status za chwilę.'],
      paused:['Weryfikacja wstrzymana','Wróć później przez ten sam link.'],
      locked:['Dostęp czasowo zablokowany','Odczekaj 15 minut i wróć przez link z zaproszenia.'],
      invalid:['Nie udało się potwierdzić dostępu','Otwórz ponownie link z zaproszenia i wpisz kod. W razie problemu skontaktuj się z Centralą.']
    };
    function display(data,submitted){
      const sameDraft=uncertain && mode && data.status===lastStatus && (data.revision||null)===revision;
      uncertain=false;
      lastStatus=data.status;revision=data.revision||null;
      if(!sameDraft){reset();mode=''}
      heading.textContent=texts[lastStatus][0];
      status.textContent=lastStatus==='correction'?(reasons[data.reason]||reasons.contact):texts[lastStatus][1];
      summary.dataset.state=lastStatus;
      stamp.textContent='';
      // The server returns the timestamp of this submission, never the attachment.
      if(lastStatus==='attached'||lastStatus==='external'){
        const details=[];
        if(data.at && Number.isFinite(Date.parse(data.at))){
          const when=new Date(data.at);
          const date=when.toLocaleDateString('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'});
          const time=when.toLocaleTimeString('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',second:'2-digit'});
          details.push('Odebrano '+date+' o '+time+' (czas polski)');
        }
        if(lastStatus==='attached' && data.count)details.push('Liczba stron '+data.count);
        stamp.textContent=details.join('  ·  ');
      }
      stamp.hidden=!stamp.textContent;
      if(sameDraft){
        tell('Portal nie potwierdził przyjęcia tej wysyłki. Sprawdź zgłoszenie przed kolejną próbą.');
      }else if(submitted){summary.focus();summary.scrollIntoView({block:'center'})}
    }
    async function requestProof(action){
      const response=await fetch(url,{method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(action==='status'?12000:35000),
        body:JSON.stringify({id:invitation,code:examCode,action,revision,pages:action==='attached'?payload:[]})});
      const data=await response.json();
      if(!response.ok || (!Object.hasOwn(texts,data.status)&&data.status!=='stale'))throw Error(data.status);
      return data;
    }
    async function send(action){
      if(busy||cancelled||!examCode||(uncertain&&action!=='status'))return;
      if(action==='attached'&&(!payload?.length||!ok.checked||mode!=='preview'))return;
      if(action==='external'&&mode!=='outside')return;
      busy=true;update();tell('');
      const submitting=action!=='status';
      const focusResult=submitting||uncertain;
      heading.textContent=submitting?'Wysyłam zgłoszenie…':'Sprawdzam status zgłoszenia…';
      status.textContent='';stamp.hidden=true;
      try{
        let data;
        try{data=await requestProof(action)}
        catch(e){
          if(cancelled)return;
          if(!submitting||e.message==='format')throw e;
          uncertain=true;
        }
        // A lost response or another tab can mean the submission already arrived.
        // Confirm by reading the current status. Never replay a file automatically.
        if(!cancelled&&submitting&&(uncertain||data?.status==='stale')){
          uncertain=true;update();
          heading.textContent='Sprawdzam, czy zgłoszenie dotarło…';
          data=await requestProof('status');
        }
        if(cancelled)return;
        if(!data||data.status==='stale')throw Error('unknown');
        display(data,focusResult);
      }catch(e){
        if(cancelled)return;
        if(e.message==='format'&&submitting){
          heading.textContent='Dokument wymaga poprawy';
          tell('Nie udało się przetworzyć kopii. Wróć do edycji i wybierz inny plik.');
        }else{
          uncertain=true;
          summary.dataset.state='unknown';
          heading.textContent='Brak potwierdzenia z portalu';
          status.textContent='Wynik testu jest zapisany. Sprawdź połączenie i odśwież status, zanim ponowisz wysyłkę.';
          summary.focus();
        }
      }finally{busy=false;update()}
    }
    ok.onchange=update;
    host.onclick=e=>{
      const action=e.target.closest('button')?.dataset.do;
      if(busy||!action||cancelled)return;
      tell('');
      if(action==='refresh')return send('status');
      if(action==='options'){
        if(pages.length&&!window.confirm('Wrócić do wyboru? Niewysłane pliki i zasłonięcia zostaną usunięte z tej karty. Wynik pozostanie zapisany.'))return;
        reset();mode='';update();summary.focus();return;
      }
      if(['file','outside'].includes(action)){
        if(action==='outside'&&pages.length&&!window.confirm('Przejść do zgłoszenia bez załącznika? Lokalne kopie i zasłonięcia zostaną usunięte.'))return;
        if(action==='outside')reset();
        clearPreview();mode=action;update();show(el(action==='file'?'.pf-edit':'.pf-offline'));return;
      }
      if(action==='external')return send('external');
      if(action==='submit')return send('attached');
      if(action==='back'){clearPreview();mode='file';update();show(el('.pf-draw'));return}
      if(!page()||mode!=='file')return;
      if(action==='scale')btn('scale').textContent=frame.classList.toggle('pf-zoom')?'Dopasuj':'Powiększ';
      if(action==='pan'){
        const pan=frame.classList.toggle('pf-pan');
        btn('pan').textContent=pan?'Zasłaniaj':'Przesuwaj';btn('pan').setAttribute('aria-pressed',String(pan));
      }
      if(action==='undo'){if(anchor)anchor=null;else page().boxes.pop();cursor=drag=null;redraw()}
      if(action==='remove'){
        pages.splice(current,1)[0].canvas.width=0;current=Math.max(0,current-1);canvas.width=0;focusPage();
      }
      if(action==='prev'||action==='next'){current+=action==='prev'?-1:1;focusPage()}
      if(action==='preview'){
        if(anchor||drag){tell('Dokończ zaznaczenie albo wybierz „Cofnij zasłonięcie”.');return}
        try{
          clearPreview();payload=flatten(pages);
          payload.forEach((value,i)=>{
            const img=document.createElement('img');img.alt='Podgląd strony '+(i+1);
            img.src='data:image/jpeg;base64,'+value;images.append(img);
          });
          mode='preview';update();show(el('.pf-check'));
        }catch{tell('Kopia jest zbyt duża. Dodaj mniejszy plik lub mniej stron.')}
      }
    };
    function warnDraft(event){
      if(!pages.length || cancelled)return;
      event.preventDefault();
      event.returnValue=true;
    }
    window.addEventListener('beforeunload',warnDraft);
    const cleanup=()=>{
      window.removeEventListener('beforeunload',warnDraft);
      cancelled=true;examCode='';reset();host.replaceChildren();host.hidden=true;
    };
    window.addEventListener('pagehide',cleanup,{once:true});
    window.addEventListener('pageshow',e=>{if(e.persisted&&cancelled)window.location.reload()});
    send('status');
    return cleanup;
  }
  window.SKProof={mount};
})();
