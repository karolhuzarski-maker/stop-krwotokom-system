// Identical validation in the portal and Edge Function. Only allow-listed keys are returned.
(()=>{
'use strict';
const regions='dolnośląskie|kujawsko-pomorskie|lubelskie|lubuskie|łódzkie|małopolskie|mazowieckie|opolskie|podkarpackie|podlaskie|pomorskie|śląskie|świętokrzyskie|warmińsko-mazurskie|wielkopolskie|zachodniopomorskie'.split('|');
const labels={name:'Nazwa firmy lub imię i nazwisko',region:'Województwo',city:'Miejscowość',area:'Obszar działania',radius:'Promień dojazdu (km)',skills:'Kwalifikacje zawodowe i instruktorskie',about:'Opis działalności',phone:'Telefon',email:'E-mail',web:'Strona internetowa',fb:'Facebook',ig:'Instagram',li:'LinkedIn',photo:'Logo lub zdjęcie'};
const max={name:90,region:25,city:65,area:110,radius:4,skills:160,about:360,phone:22,email:180,web:240,fb:240,ig:240,li:240,photo:126000};
const channels=['phone','email','web','fb','ig','li'],optional=Object.keys(max).slice(3);
const fail=k=>{throw Error(k)};
const object=x=>{if(!x||typeof x!=='object'||Array.isArray(x))fail('input');return x};
const num=(n,lo,hi)=>{if(!Number.isSafeInteger(n)||n<lo||n>hi)fail('input');return n};
function field(s,n,k='input'){
 if(s==null)return '';
 if(typeof s!=='string'||s.length>n||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/u.test(s))fail(k);
 return s.trim().normalize('NFC');
}
function link(v,k){
 if(!v)return '';
 let u;
 try{u=new URL(v)}catch{fail(k)}
 const host=u.hostname.toLowerCase();
 if(u.protocol!=='https:'||!/^https:\/\//i.test(v)||u.username||u.password||u.port||/[\s\\]/u.test(v)||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)||
    /(?:^|\.)(local|localhost|internal|home|lan|onion)$/.test(host)||u.href.length>max[k])fail(k);
 if(k!=='web'){
  const base={fb:'facebook.com',li:'linkedin.com',ig:'instagram.com'}[k];
  if(![base,'www.'+base].includes(host)||!/^\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?\/?$/.test(u.pathname)||
    /^\/(?:l\.php|share|redirect|login|dialog|sharer|flx)(?:[/.]|$)/i.test(u.pathname)||u.search||u.hash)fail(k);
 }
 return u.href;
}
function prepare(raw,publish){
 const d=object(raw),out={};
 if(Object.keys(d).some(k=>k!=='show'&&k!=='place'&&!Object.hasOwn(max,k)))fail('input');
 if(!Array.isArray(d.show)||d.show.length>optional.length||d.show.some(k=>!optional.includes(k)))fail('input');
 for(const k of Object.keys(max)){
  let v=field(d[k],max[k],k);
  if(!v)continue;
  if(k==='region'&&!regions.includes(v))fail(k);
  if(k==='radius'&&(!/^\d{1,4}$/.test(v)||Number(v)>1500))fail(k);
  if(k==='radius')v=String(Number(v));
  if(k==='phone'){
   v=v.replace(/[() -]/g,'');
   if(!/^(?:\+\d{1,4})?\d{9}$/.test(v))fail(k);
  }
  if(k==='email'&&!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i.test(v))fail(k);
  if(['web','fb','ig','li'].includes(k))v=link(v,k);
  if(k==='photo'&&!/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(v))fail(k);
  out[k]=v;
 }
 out.show=optional.filter(k=>d.show.includes(k)&&out[k]);
 if(publish){
  for(const k of ['name','city','region']) if(!(out[k]?.length>=2))fail(k);
  if(!out.show.some(k=>channels.slice(0,3).includes(k)))fail('contact');
 }
 if(d.place!=null)out.place=num(d.place,1,999999999);
 if(globalThis.SKSTravel)globalThis.SKSTravel.checkPlace(out,publish);
 return out;
}
function sanitize(op,p){
 object(p);
 const out={};
 if(['admin','search'].includes(op)){
  for(const k of op==='admin'?['region','q']:['region','city','area','q'])out[k]=field(p[k],100);
  if(out.region&&!regions.includes(out.region))fail('input');
  out.offset=num(p.offset??0,0,1000000);
  if(op==='admin')out.licenseOffset=num(p.licenseOffset??0,0,1000000);
  if(op==='search'){
   out.min=num(p.min??-1,-1,1500);
   if(p.near!=null){
    out.near=num(p.near,1,999999999);
    if(!globalThis.SKSPlaces?.get(out.near))fail('place');
    out.maxKm=num(p.maxKm??0,0,1500);
    out.travel=p.travel??'auto';
    if(!['auto','air','road'].includes(out.travel))fail('input');
   }
   if(p.turn!=null)out.turn=num(p.turn,0,Number.MAX_SAFE_INTEGER);
  }
 }else if(!['mine','inspect','contact','save','publish','moderate','withdraw','hide','remove'].includes(op))fail('input');
 if(['inspect','contact','moderate'].includes(op)){
  if(typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id))fail('input');
  out.id=p.id;
 }
 if(['save','publish','moderate','withdraw','hide','remove'].includes(op))out.rev=num(p.rev,0,2147483646);
 if(op==='moderate'){
  if(!['ok','hidden','blocked'].includes(p.mode))fail('input');
  out.mode=p.mode;
 }
 if(op==='save'||op==='publish'){
  out.data=prepare(p.data,op==='publish');
  if(op==='publish'){
   if(p.consent!==true||p.version!=='SKS-K5')fail('consent');
   if(out.data.show.includes('photo')&&p.rights!==true)fail('rights');
   Object.assign(out,{version:'SKS-K5',consent:true,rights:p.rights===true});
  }
 }
 return out;
}
function project(d){return Object.fromEntries(['name','region','city',...(d.show||[]).filter(k=>optional.includes(k))].filter(k=>d[k]).map(k=>[k,d[k]]))}
globalThis.SKSFields=Object.freeze({labels,regions,max,optional,prepare,project,channels,link,sanitize});
})();
