// node --test tests/sks-dokumenty.test.mjs  (Node 22+, no network)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createProofHandler,deriveExamCode,cleanPage} from '../supabase/functions/sks-dokumenty/handler.mjs';
import {deriveExamCode as originalCode} from '../supabase/functions/sks-autoryzacja/handler.mjs';
const id=randomUUID(), secret=randomUUID();
const origin='https://stopkrwotokom-system.pl';
const code=await originalCode(id,secret);
const sample={SKS_EXAM_CODE_SECRET:secret,SUPABASE_URL:'https://mock.invalid',SUPABASE_SERVICE_ROLE_KEY:'demo'};
async function call(input,site=origin) {
  const calls=[];
  const handler=createProofHandler({
    env:k=>sample[k],fetcher:async(url,opt)=>{
      assert.equal(String(url),'https://mock.invalid/rest/v1/rpc/sks_submit_exam_proof');
      const body=JSON.parse(opt.body);
      calls.push(body);
      return Response.json({status:body.p_verified?body.p_action:'invalid',pages:['never return this']});
    }
  });
  const reply=await handler(new Request('https://mock.invalid/sks-dokumenty',{
    method:'POST',headers:{Origin:site,'Content-Type':'application/json'},body:JSON.stringify({id,code,...input})
  }));
  return {calls,status:reply.status,body:await reply.json()};
}
test('uses the same exam credentials as the invitation service',async()=>{
  assert.equal(await deriveExamCode(id,secret),code);
  const a=await call({action:'external'});
  assert.equal(a.calls.length,1);
  assert.deepEqual(a.calls[0],{p_id:id,p_action:'external',p_pages:[],p_verified:true,p_revision:null});
  assert.deepEqual(a.body,{status:'external'});
});
test('wrong code cannot submit and no data is returned',async()=>{
  const a=await call({action:'external',code:code==='12345678'?'11111111':'12345678'});
  assert.equal(a.calls[0].p_action,'status');
  assert.equal(a.calls[0].p_verified,false);
  assert.deepEqual(a.body,{status:'invalid'});
});
test('invalid input cannot insert, approve or disclose data',async()=>{
  for(const sample of [{action:'approve'},{action:'external',pages:['x']},{action:'attached',pages:[]},
    {action:'attached',pages:['not a JPEG']},{action:'external',id:'invalid'},{action:'attached',pages:Array(5).fill('x')},
    {action:'external',filename:'raw.jpg'},{action:'external',revision:'bad'}]){
    const a=await call(sample);
    assert.ok(a.status>=400);
    assert.equal(a.calls.length,0);
  }
  assert.equal((await call({action:'external'},'https://mock.invalid')).status,403);
  assert.equal(cleanPage('JVBERi0xLjU='),null);
});
test('file input is isolated from submission and the exam page loads the editor first',()=>{
  const html=readFileSync(new URL('../test-autoryzacyjny.html',import.meta.url),'utf8');
  assert.ok(html.includes('dokumenty.js?v=')&&html.indexOf('dokumenty.js')<html.indexOf('egzamin.js'));
  const client=readFileSync(new URL('../assets/js/dokumenty.js',import.meta.url),'utf8');
  assert.ok(client.includes("pages:action==='attached'?payload:[]"));
  assert.ok(!client.includes('localStorage')&&!client.includes('sessionStorage')&&!client.includes('FormData'));
});
