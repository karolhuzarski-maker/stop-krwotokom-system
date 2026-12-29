// Distances always run FROM an instructor's public town TO the training town.
// Internal origin batches and metres are never accepted from browser input.
(()=>{
'use strict';
const towns=globalThis.SKSPlaces;
function air(a,b){
 const R=6371008.8,k=Math.PI/180;
 const h=Math.sin((b.lat-a.lat)*k/2)**2+Math.cos(a.lat*k)*Math.cos(b.lat*k)*Math.sin((b.lon-a.lon)*k/2)**2;
 return 2*R*Math.asin(Math.sqrt(Math.min(1,h)));
}
function checkPlace(data,publish){
 const hits=towns.exact(data.city,data.region);
 const base=data.place!=null?hits.find(t=>t.id===data.place):hits.length===1?hits[0]:null;
 if(data.place!=null&&!base)throw Error('place');
 if(publish&&data.show.includes('radius')&&+data.radius>0&&!base)throw Error('place');
 if(base&&data.region){data.place=base.id;data.city=base.name}
 return data;
}
function makeRouter(endpoint,send=fetch,seed=null){
 const cache=new Map();
 let busy=false,next=0;
 const read=(id,to)=>{
  if(id===to)return 0;
  if(seed?.[id]?.[to]!==undefined)return seed[id][to];
  const key=id+'-'+to,hit=cache.get(key);
  if(hit?.end>Date.now())return hit.meters;
  cache.delete(key);
 };
 return async function lookup(from,to,explicit){
  const distances={},rest=[];
  for(const a of from){
   const value=read(a.id,to.id);
   if(value===undefined)rest.push(a);else distances[a.id]=value;
  }
  if(rest.length===0)return distances;
  if(!explicit)return null;
  if(!endpoint||!/^https:\/\/[^/?#]+(?:\/[a-z0-9_-]+)*$/i.test(endpoint))throw Error('router');
  if(rest.length>50)throw Error('narrow');
  if(busy||Date.now()<next)throw Error('slow');
  busy=true;next=Date.now()+1300;
  try{
   const coords=[...rest,to].map(a=>a.lon.toFixed(6)+','+a.lat.toFixed(6)).join(';');
   const url=endpoint+'/table/v1/driving/'+coords+'?sources='+rest.map((_,i)=>i).join(';')+'&destinations='+rest.length+'&annotations=distance';
   const response=await send(url,{signal:AbortSignal.timeout(7200),redirect:'error',referrerPolicy:'no-referrer',credentials:'omit'});
   if(!response.ok)throw Error('router');
   const json=await response.json();
   if(json.code!=='Ok'||json.distances?.length!==rest.length||json.sources?.length!==rest.length||
     json.destinations?.length!==1)throw Error('router');
   const end=json.destinations[0]?.distance;
   if(!Number.isFinite(end)||end<0||end>1000)throw Error('router');
   for(const [i,town] of rest.entries()){
    const n=json.distances[i]?.[0],start=json.sources[i]?.distance;
    if(!Number.isFinite(start)||start<0||json.distances[i]?.length!==1)throw Error('router');
    if(n===null||start>1000){distances[town.id]=null;continue}
    if(!Number.isFinite(start)||!Number.isFinite(n)||n<0||n>5000000||n+start+end+50<air(town,to)*0.99)throw Error('router');
    distances[town.id]=n;
   }
   for(const a of rest){
    if(cache.size>=1000)cache.delete(cache.keys().next().value);
    cache.set(a.id+'-'+to.id,{meters:distances[a.id],end:Date.now()+(distances[a.id]===null?60000:86400000)});
   }
   return distances;
  }catch{throw Error('router')}finally{busy=false}
 };
}
async function search(p,rpc,lookup){
 const to=towns.get(p.near);
 if(!to)return {error:'place'};
 const q=await rpc('origins',p);
 if(q.error)return q;
 const eligible=[],straight={};
 for(const [code,km] of Object.entries(q.bases)){
  const from=towns.get(+code);
  if(!from||!(km>0))continue;
  const meters=air(from,to);
  // A road can start/end up to 1 km from each PRNG point. The SQL step tests the exact metres.
  const limit=1000*Math.min(km,p.maxKm||1500);
  if(p.travel==='air'?meters>limit:meters*0.99>limit+2050)continue;
  eligible.push(from);straight[from.id]=meters;
 }
 if(eligible.length>4000)return {error:'narrow'};
 let driving=null;
 if(p.travel!=='air'&&eligible.length){
  try{
   driving=await lookup(eligible,to,true);
   if(!driving||eligible.some(a=>!Object.hasOwn(driving,a.id)))throw Error('router');
  }
  catch(e){return {error:['narrow','slow'].includes(e.message)?e.message:'router'}}
 }
 const a=await rpc('search',{...p,meters:driving||straight});
 if(a.error)return a;
 return {...a,kind:p.travel==='air'?'air':'road',canRoute:!!eligible.length,unrouted:driving?Object.values(driving).filter(v=>v===null).length:0};
}
globalThis.SKSTravel=Object.freeze({air,makeRouter,search,checkPlace});
})();
