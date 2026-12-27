// Only accepts an existing exam link and its eight-digit code. No request-body logging.
const origin = 'https://stopkrwotokom-system.pl';
const headers = {'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'content-type', 'Cache-Control':'private, no-store', Vary:'Origin'};
const json = (body,status=200) => Response.json(body,{status,headers});
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const limit = 3202048;
const encoder = new TextEncoder();
function importHmac(secret, usage) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}
export async function deriveExamCode(id, secret) {
  if (secret.length < 32) throw new Error('SKS_EXAM_CODE_SECRET is too short');
  const mac = await crypto.subtle.sign('HMAC', await importHmac(secret, 'sign'), encoder.encode(`sks-exam:${id}`));
  return String(new DataView(mac).getBigUint64(0) % 100000000n).padStart(8, '0');
}

function safeEqual(entered, expected) {
  if (entered.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= entered.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}

// Accept a bounded canvas JPEG, strip APP/COM segments (EXIF, ICC, comments) and
// require one image, no trailer. The viewer only decodes it as image/jpeg.
export function cleanPage(value) {
  if(typeof value!=='string' || value.length<300 || value.length>1600000 ||
      !value.startsWith('/9j/') || value.length%4 || /[^A-Za-z0-9+/=]/.test(value)) return null;
  let s;
  try { s=atob(value); } catch {return null}
  const byte=i=>s.charCodeAt(i), word=i=>byte(i)*256+byte(i+1);
  let i=2, base=s.slice(0,2), frame=false,scan=false,segments=0;
  while(i<s.length && ++segments<300) {
    const start=i;
    if(byte(i++)!==255) return null;
    while(byte(i)===255)i++;
    const tag=byte(i++);
    if(tag===217) return i===s.length && frame && scan ? btoa(base+s.slice(start)) : null;
    const size=word(i);
    if(!(size>=2 && i+size<=s.length))return null;
    if((tag>=224 && tag<=239)||tag===254){i+=size;continue}
    if(![192,193,194,196,218,219,221].includes(tag))return null;
    if([192,193,194].includes(tag)){
      if(frame||size<11||byte(i+2)!==8||![1,3].includes(byte(i+7)))return null;
      const h=word(i+3),w=word(i+5);
      if(Math.min(w,h)<32||Math.max(w,h)>2200||w*h>4400000)return null;
      frame=true;
    }
    i+=size;
    if(tag===218){
      if(!frame)return null;
      scan=true;
      while(i<s.length){
        const index=s.indexOf('\xff',i);
        if(index<0)return null;
        const next=byte(index+1);
        i=index;
        if(next!==0 && !(next>=208&&next<=215))break;
        i+=2;
      }
    }
    base+=s.slice(start,i);
  }
  return null;
}
async function bodyOf(req){
  if(Number(req.headers.get('content-length'))>limit || !req.body)throw Error('limit');
  const reader=req.body.getReader(), chunks=[];
  let bytes=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    bytes+=value.length;
    if(bytes>limit){await reader.cancel();throw Error('limit')}
    chunks.push(value);
  }
  return JSON.parse(await new Blob(chunks).text());
}
export function createProofHandler({env,fetcher=fetch}) {
  return async request=>{
    const bad=()=>json({status:'invalid'},400);
    if(request.headers.get('origin')!==origin) return json({status:'denied'},403);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST'||!/^application\/json\b/i.test(request.headers.get('content-type')||''))return bad();
    let input;
    try{input=await bodyOf(request)}catch{return bad()}
    const {id,code,action,revision=null,pages=[]}=input||{};
    if(typeof id!=='string'||!uuid.test(id)||typeof code!=='string'||!/^\d{8}$/.test(code)||
       !['status','external','attached'].includes(action)||
       (revision!==null && (typeof revision!=='string'||!uuid.test(revision)))||
       !Array.isArray(pages)||(action==='attached' ? pages.length<1||pages.length>4 : pages.length!==0)||
       Object.keys(input).some(k=>!['id','code','action','revision','pages'].includes(k)))return bad();
    try{
      const secret=env('SKS_EXAM_CODE_SECRET')?.trim();
      const key=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}').default||env('SUPABASE_SERVICE_ROLE_KEY');
      const url=env('SUPABASE_URL');
      if(!secret || !key || !url)throw Error();
      const valid=safeEqual(code,await deriveExamCode(id.toLowerCase(),secret));
      const clean=valid?pages.map(cleanPage):[];
      if(clean.some(x=>!x)||clean.reduce((n,x)=>n+x.length,0)>3200000)return json({status:'format'},422);
      const h={apikey:key,'Content-Type':'application/json'};
      if(!key.startsWith('sb_secret_'))h.Authorization='Bearer '+key;
      const res=await fetcher(new URL('/rest/v1/rpc/sks_submit_exam_proof',url),{
        method:'POST',headers:h,redirect:'error',signal:AbortSignal.timeout(20000),
        body:JSON.stringify({p_id:id,p_verified:valid,p_action:valid?action:'status',p_revision:revision,p_pages:clean})
      });
      if(!res.ok)throw Error();
      const data=await res.json();
      if(!data?.status)throw Error();
      return json({status:data.status,revision:data.revision,count:data.count,reason:data.reason,at:data.at});
    }catch{return json({status:'unavailable'},503)}
  };
}
