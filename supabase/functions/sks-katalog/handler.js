import './places.js';
import './travel.js';
import './fields.js';
import {sharedRoads} from './roads.js';
export function normalizeJPEG(source,codec){
 const s=atob(source.slice(23));
 const raw=Uint8Array.from(s,c=>c.charCodeAt(0));
 if(raw.length>94000||raw[0]!==255||raw[1]!==216||raw.at(-2)!==255||raw.at(-1)!==217)throw Error('photo');
 const {width,height,data}=codec.decode(raw,{useTArray:true,maxResolutionInMP:0.18,maxMemoryUsageInMB:24,tolerantDecoding:false});
 if(width>384||height>384||width<24||height<24)throw Error('photo');
 // New pixel buffer only. No EXIF, comments, embedded thumbnails or source bytes.
 const jpg=codec.encode({width,height,data},81).data;
 if(jpg.length>94000)throw Error('photo');
 let b='';for(let i=0;i<jpg.length;i+=4096)b+=String.fromCharCode(...jpg.subarray(i,i+4096));
 return 'data:image/jpeg;base64,'+btoa(b);
}
async function smallBody(req){
 if(Number(req.headers.get('content-length'))>151000||!req.body)throw Error();
 const reader=req.body.getReader(), chunks=[];let len=0;
 while(true){
  const {done,value}=await reader.read();if(done)break;
  if((len+=value.length)>151000){await reader.cancel();throw Error()}
  chunks.push(value);
 }
 return JSON.parse(await new Blob(chunks).text());
}
export function makeHandler({url,key,origin,salt,codec,send=fetch,router='',routeSend=fetch,capacity='limited',routeSecret=''}){
 const roads=sharedRoads({router,routeSend,capacity,origin,routeSecret});
 return async function(req){
  const headers={'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow',
   'X-Content-Type-Options':'nosniff','Content-Type':'application/json; charset=utf-8','Vary':'Origin',
   'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
   'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type, x-supabase-api-version'};
  function res(x,status=200){return new Response(JSON.stringify(x),{status,headers})}
  if(!/^https:\/\/[a-z0-9.-]+$/i.test(origin||'')||!url||!key||!salt||salt.length<32)return res({error:'offline'},503);
  if(req.headers.get('origin')!==origin)return res({error:'forbidden'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST'||!/^application\/json\b/i.test(req.headers.get('content-type')||''))return res({error:'input'},400);
  let op,p,uid=null,sid=null,net=null;
  try{
   const body=await smallBody(req);
   op=body.op;p=globalThis.SKSFields.sanitize(op,body.p);
  }catch{return res({error:'input'},400)}
  try{
   if(op==='search'||op==='contact'){
    // Honor only the last hop appended by the trusted gateway. A missing value shares a bucket.
    // The global DB limit remains in effect regardless of network headers.
    const last=(req.headers.get('x-forwarded-for')||'').split(',').at(-1).trim().toLowerCase();
    const ip=/^[0-9a-f:.]{3,48}$/.test(last)?last:'shared';
    const data=new TextEncoder().encode(salt+'|'+new Date().toISOString().slice(0,10)+'|'+ip.slice(0,64));
    net=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
   }else{
    const token=req.headers.get('authorization')||'';
    if(!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(token))return res({error:'auth'},401);
    const verified=await send(url+'/auth/v1/user',{headers:{authorization:token,apikey:key},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!verified.ok)return res({error:'auth'},401);
    const user=await verified.json();
    if(!user.id||user.is_anonymous||user.deleted_at||(user.banned_until&&Date.parse(user.banned_until)>Date.now()))return res({error:'auth'},401);
    uid=user.id;
    // Never use unverified claims for identity, profile number or administrative roles.
    const payload=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload),c=>c.charCodeAt(0))));
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(claims.session_id)||claims.sub!==uid)return res({error:'auth'},401);
    sid=claims.session_id;
    if(p.data?.photo){
     try{p.data.photo=normalizeJPEG(p.data.photo,codec)}catch{return res({error:'photo'},400)}
    }
   }
   async function rpc(op,p){
    const response=await send(url+'/rest/v1/rpc/sks_directory_rpc',{method:'POST',
     headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
     body:JSON.stringify({op,p,uid,sid,net}),redirect:'error',signal:AbortSignal.timeout(5200)});
    if(!response.ok)throw Error('offline');
    return response.json();
   }
   const a=op==='search'&&p.near?await globalThis.SKSTravel.search(p,rpc,(from,to)=>roads(from,to,rpc)):await rpc(op,p);
   return res(a,a.error==='limit'?429:a.error==='offline'?503:200);
  }catch{return res({error:'offline'},503)}
 }
}
