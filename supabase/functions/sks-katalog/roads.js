// No public input can choose a router, pass a distance, or request a batch directly.
async function fingerprint(s){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
export function sharedRoads({router,routeSend,capacity='limited',origin,routeSecret=''}){
 const host=router.match(/^https:\/\/([a-z0-9.-]+)(?:\/[a-z0-9_-]+)*$/i)?.[1]?.toLowerCase();
 const community=host&&/(^|\.)(project-osrm\.org|openstreetmap\.de)\.?$/i.test(host);
 const limited=capacity!=='dedicated'||!!community;
 const provider=fingerprint('SKS-K5|car|'+router);
 return async function rpcLookup(from,to,rpc){
  const distances={},ids=[];
  for(const a of from)if(a.id===to.id)distances[a.id]=0;else ids.push(a.id);
  if(!ids.length)return distances;
  if(!host||routeSecret&&(limited||!/^[-a-zA-Z0-9._~]{32,256}$/.test(routeSecret)))throw Error('router');
  const scope={provider:await provider,to:to.id,limited};
  let planned=await rpc('route_plan',{...scope,ids});
  // Followers only read the cache. They never reserve another outbound request.
  for(const ms of [220,480,1000,1650,2100]){
   if(!planned.pending)break;
   await new Promise(resolve=>setTimeout(resolve,ms+Math.floor(Math.random()*90)));
   planned=await rpc('route_plan',{...scope,ids,wait:true});
  }
  if(planned.pending)throw Error('slow');
  if(planned.error)throw Error(planned.error);
  Object.assign(distances,planned.distances);
  const missing=planned.missing;
  if(!Array.isArray(missing))throw Error('router');
  if(missing.length){
   // Dedicated servers receive at most five bounded matrices. One request for low traffic.
   const byId=new Map(from.map(x=>[x.id,x]));
   const values={};
   if(missing.length>(limited?50:250))throw Error('narrow');
   let failed=false;
   try{
    const work=[];
    for(let i=0;i<missing.length;i+=50){
     const rows=missing.slice(i,i+50).map(id=>byId.get(id));
     const lookup=globalThis.SKSTravel.makeRouter(router,(url,opts)=>routeSend(url,{
      ...opts,signal:AbortSignal.timeout(5200),
      headers:{'User-Agent':'StopKrwotokomSystem/1.0 (+'+origin+'/znajdz-instruktora.html)','Referer':origin+'/',...(routeSecret?{Authorization:'Bearer '+routeSecret}:{})}
     }));
     work.push(lookup(rows,to,true).then(batch=>Object.assign(values,batch)));
    }
    const result=await Promise.allSettled(work);
    failed=result.some(x=>x.status==='rejected');
   }catch{failed=true}
   const saved=await rpc('route_commit',{...scope,lease:planned.lease,values:failed?{}:values});
   if(!saved.ok||failed)throw Error('router');
   Object.assign(distances,values);
  }
  for(const t of from){
   const n=distances[t.id];
   if(n!==null&&(!Number.isFinite(n)||n<0||n>5000000))throw Error('router');
  }
  return distances;
 };
}
