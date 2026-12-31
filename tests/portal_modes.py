"""Offline role and navigation regression tests, with the real portal scripts."""
import mimetypes
import os
import unittest
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
# Only the database client is a fixture. No session or network access to Supabase.
CLIENT = """
window.SK_PORTAL_CONFIG = {supabaseUrl:'https://fixture.supabase.co',publishableKey:'sb_publishable_fake'};
window.f = {role:new URLSearchParams(location.search).get('role'), calls:[], writes:[], queries:[]};
const id='11111111-1111-4111-8111-111111111111';
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const profile={instructor_id:'SKS-I-2099-111',display_name:'Test SKS',enabled:true,valid_until:'2099-12-31'};
const row={id:'a',instructor_user_id:id,training_date:day,location_name:'Kraków',participant_count:12};
const other={...row,id:'b',instructor_user_id:'different',location_name:'Obcy wpis',participant_count:37};
const invitation={id:'c',candidate_email:'case@example.org',checkout_individual_name:'Test Zgłoszenie',
 created_at:day,licence_years:3,attempt_no:1,mail_status:'delivered',source:'stripe'};
const ok=data=>({data,error:null});
const api={
 auth:{onAuthStateChange:fn=>{f.change=fn},getUser:async()=>ok({user:f.role==='guest'?null:{id,email:'own@example.org'}}),signOut:async()=>{f.role='guest'}},
 from:table=>({
  select(fields){
   this.fields=fields;
   return this;
  },
  eq(column,value){this.filter=[column,value];return this},
  maybeSingle:async()=>ok(f.role==='solo'?null:profile),
  order(){return this},
  async range(start,end){
   f.queries.push([table,this.filter,this.fields,start,end]);
   if(f.waitKit)await new Promise(r=>f.resumeKit=r);
   const filtered=[row,other].filter(x=>x[this.filter?.[0]]===this.filter?.[1]);
   const rows=f.noCourses?[]:f.wrong?[other]:f.many?Array.from({length:201},(_,i)=>({...row,id:'t'+i})):filtered;
   return {...ok(rows.slice(start,end+1)),count:rows.length};
  },
  insert(){f.writes.push('insert')},update(){f.writes.push('update')},delete(){f.writes.push('delete')}
 }),
 storage:{from:()=>({list:async()=>ok([])})},
 functions:{invoke:async(key,{body})=>{if(body.action!=='check')f.writes.push(key);return ok({status:'ready'})}},
 async rpc(key,body={}){
  f.calls.push(key);
  if(key==='sks_qr_panel'){
   const allowed=['dual','instructor'].includes(f.role) && f.pilot===true;
   if(body.op==='access')return ok({enabled:allowed});
   if(allowed && f.role==='dual' && body.op==='central')return ok([]);
   if(allowed && body.op==='load')return ok({
      org:{name:'SKS',days:90}, revision:0, sessions:[], files:[], quals:[],
      items:f.noCourses?[]:[{id:'s'+'a'.repeat(32),date:day,city:'Kraków',start:'',end:'',title:'Kurs STOP KRWOTOKOM SYSTEM',kind:'sks',count:10}]
   });
  }
  if(key==='portal_has_access')return ok(!['blocked','solo'].includes(f.role));
  if(key==='portal_is_admin')return ok(['dual','solo','blocked'].includes(f.role));
  if(key==='portal_admin_credential_desk'){
    if(f.waitDesk)await new Promise(r=>f.resumeDesk=r);
    return ok({cases:[],profiles:[{...profile,email:'own@example.org',status:'active',created_at:day}]});
  }
  if(key==='portal_admin_exam_overview')return ok({mode:'live',questions:30,mail_enabled:true,worker_ready:true,items:[invitation]});
  if(key==='portal_admin_list_courses')return ok([row,other]);
  if(key==='portal_admin_diag7')return ok({mode:'idle'});
  f.writes.push(key);throw Error('Unexpected request: '+key);
 }
};
window.supabase={createClient:()=>api};
"""

def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname != 'sks.test' or route.request.method != 'GET':
        return route.abort()
    path = unquote(url.path).lstrip('/') or 'index.html'
    if path == 'assets/js/portal-config.js':
        return route.fulfill(content_type='text/javascript', body=CLIENT)
    file = (ROOT / path).resolve()
    if ROOT not in file.parents or not file.is_file():
        return route.fulfill(status=404, body='')
    route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or 'application/octet-stream')


class PortalViews(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        cls.browser = engine.chromium.launch(executable_path=os.getenv('SKS_CHROME'))
        cls.addClassCleanup(cls.browser.close)

    def visit(self, view='home', role='dual', width=1366):
        ctx = self.browser.new_context(viewport={'width': width,'height': 850},
            locale='pl-PL', timezone_id='Europe/Warsaw', has_touch=width<660)
        self.addCleanup(ctx.close)
        ctx.route('**/*',serve)
        page = ctx.new_page()
        page.set_default_timeout(14000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('https://sks.test/?role='+role+'#panel/'+view)
        page.evaluate('SKAuth.init()')
        self.addCleanup(self.assertEqual, errors, [])
        self.addCleanup(lambda:self.assertEqual(page.evaluate('f.writes'), []))
        return page

    def central(self,p):
        p.wait_for_selector('#sk-registry')
        p.wait_for_selector('#ex-list .ex-row')
        self.assertIn('Test Zgłoszenie',p.inner_text('#ex-list'))
        self.assertIn('Obcy wpis',p.inner_text('#sk-central-course-slot'))
        self.assertFalse(p.locator('#sk-minikit').count())
        self.assertEqual(p.get_attribute('[data-view=central]','aria-pressed'),'true')

    def personal(self,p):
        p.wait_for_selector('.sk-grid')
        self.assertIn('Kraków',p.inner_text('#view'))
        self.assertNotIn('Obcy wpis',p.inner_text('#view'))
        self.assertNotIn('case@example.org',p.inner_text('#view'))
        self.assertFalse(p.locator('#sk-registry,#sk-central-exam,.sk-central-link').count())
        self.assertEqual(p.get_attribute('[data-view=przybornik]','aria-pressed'),'true')
        self.assertTrue(p.evaluate('SKAuth.getState().isAdmin && SKAuth.getState().instructorView'))

    def test_roundtrip(self):
        for width in (390,1366):
            with self.subTest(width=width):
                p=self.visit('central',width=width)
                self.central(p)
                click=p.tap if width==390 else p.click
                click('[data-view=przybornik]')
                self.personal(p)
                initial=p.evaluate('f.calls.length')
                for i in range(4):
                    click('[data-kit=skin%d]'%i)
                    self.assertEqual(p.get_attribute('#sk-minikit','data-look'),str(i))
                click('[data-kit=stats]')
                self.assertEqual(p.inner_text('[data-sum=courses] b'),'1')
                self.assertEqual(p.inner_text('[data-sum=people] b'),'12')
                click('[data-kit=stat-year]')
                self.assertEqual(p.inner_text('[data-sum=people] b'),'12')
                p.evaluate('SKAuth.refresh()')
                p.wait_for_selector('[data-sum=people]')
                self.assertTrue(p.evaluate("f.queries.every(([table,filter,fields])=>table==='sk_courses'&&filter[0]==='instructor_user_id'&&filter[1]===id&&!fields.includes('notes'))"))
                self.assertTrue(p.evaluate("async()=>{try{await SKAuth.examOverview();return false}catch{return true}}"))
                self.assertTrue(p.evaluate("async()=>{try{await SKAuth.listCentralCourses();return false}catch{return true}}"))
                self.assertFalse(p.evaluate("n=>f.calls.slice(n).some(s=>s.startsWith('portal_admin_'))",initial))
                click('[data-view=central]')
                self.central(p)
                p.go_back()
                self.personal(p)
                p.go_forward()
                self.central(p)

    def test_entry_points(self):
        p=self.visit()
        p.click('.sk-home-link[data-tab=przybornik]')
        self.personal(p)
        p.reload()
        self.personal(p)
        p.click('#nav button[onclick*="materials"]')
        p.wait_for_selector('#sk-material-library .card')
        self.assertFalse(p.locator('#sk-material-upload').count())
        p.click('#nav button[onclick*="home"]')
        self.assertFalse(p.locator('[data-tab=central]').count())
        p.click('[data-view=central]')
        self.central(p)
        p.click('#nav button[onclick*="przybornik"]')
        self.personal(p)
        p.click('[data-kit=demo]')
        p.wait_for_selector('#sk-kit-preview')
        p.click('[data-kit=calendar]')
        self.personal(p)

    def test_delayed_responses_and_logout(self):
        p=self.visit()
        p.evaluate('f.waitDesk=true')
        p.click('[data-view=central]')
        p.wait_for_function('!!f.resumeDesk')
        p.click('[data-view=przybornik]')
        self.personal(p)
        p.evaluate('f.waitDesk=false; f.resumeDesk()')
        self.personal(p)
        p.evaluate('f.waitKit=true')
        p.click('[data-kit=refresh]')
        p.wait_for_function('!!f.resumeKit')
        p.click('[data-view=central]')
        self.central(p)
        p.evaluate('f.waitKit=false; f.resumeKit()')
        self.central(p)
        p.click('[data-view=przybornik]')
        self.personal(p)
        p.click('#portal-controls button')
        p.wait_for_selector('#portal-controls a')
        self.assertFalse(p.locator('[data-view],#sk-minikit,#sk-registry').count())
        self.assertEqual(p.evaluate('SKAuth.getState().mode'),'guest')

    def test_owner_and_pagination(self):
        p=self.visit('przybornik')
        self.personal(p)
        p.evaluate('f.many=true')
        p.click('[data-kit=refresh]')
        p.click('[data-kit=stats]')
        p.wait_for_selector('[data-sum=courses]')
        self.assertEqual(p.inner_text('[data-sum=courses] b'),'201')
        p.evaluate('f.wrong=true')
        p.click('[data-kit=refresh]')
        p.wait_for_selector('#sk-minikit [role=alert]')
        self.assertNotIn('Obcy wpis',p.inner_text('#view'))
        self.assertFalse(p.locator('[data-sum=courses]').count())
        p.evaluate("f.role='blocked'; SKAuth.refresh()")
        p.wait_for_selector('#sk-kit-preview')
        self.assertFalse(p.locator('[data-view],#sk-minikit').count())
        self.assertTrue(p.locator('.sk-central-link').count())

    def test_pending_invite_and_private_pilot(self):
        p=self.visit('central')
        self.central(p)
        field=p.locator('#ex-create [name=recipient]')
        field.fill('draft@example.org')
        p.once('dialog',lambda dialog:dialog.dismiss())
        p.click('[data-view=przybornik]')
        self.assertEqual(field.input_value(),'draft@example.org')
        self.central(p)
        p.once('dialog',lambda dialog:dialog.accept())
        p.click('[data-view=przybornik]')
        self.personal(p)
        self.assertFalse(p.locator('#sk-qr-test').count())
        self.assertFalse(p.locator('[data-kit=poll],[data-kit=results]').count())
        p.evaluate("f.pilot=true; SKAuth.refresh()")
        self.personal(p)
        self.assertEqual(p.locator('[data-kit=results]').inner_text(),'Moje wyniki ankiet')
        self.assertEqual(p.locator('[data-kit=poll]').count(),1)
        p.click('[data-view=central]')
        self.central(p)
        self.assertFalse(p.locator('#sk-qr-test,[data-kit=poll]').count())
        self.assertEqual(field.input_value(),'')
        field.fill('draft@example.org')
        p.once('dialog',lambda dialog:dialog.dismiss())
        p.click('[data-my-results]')
        self.assertEqual(field.input_value(),'draft@example.org')
        p.once('dialog',lambda dialog:dialog.accept())
        p.click('[data-my-results]')
        frame=p.frame_locator('#sk-survey')
        self.assertEqual(frame.locator('h1').inner_text(),'Moje wyniki ankiet')
        self.assertTrue(p.evaluate("SKAuth.getState().instructorView"))
        self.assertFalse(p.locator('#sk-registry').count())
        self.assertIn('Nie masz jeszcze',frame.locator('#qrRows').inner_text())
        frame.locator('#qrRows button').click()
        self.assertEqual(frame.locator('#rowsSurvey textarea').count(),10)
        p.evaluate("f.pilot=false; SKAuth.refresh()")
        self.assertFalse(p.locator('#sk-survey').count())
        self.assertFalse(p.evaluate("!!window.SKSurvey"))

    def test_personal_qr_narrow_screens(self):
        p=self.visit('przybornik',width=360)
        self.personal(p)
        p.evaluate("f.pilot=true; SKAuth.refresh()")
        for width in (320,360,390,430,768,1366):
            with self.subTest(width=width):
                p.set_viewport_size({'width':width,'height':820})
                self.assertTrue(p.locator('[data-kit=results]').evaluate("""b=>
                    b.scrollWidth<=b.clientWidth && b.getBoundingClientRect().height>=44 &&
                    document.documentElement.scrollWidth<=innerWidth"""))
                p.click('[data-kit=results]')
                frame=p.frame_locator('#sk-survey')
                self.assertEqual(frame.locator('h1').inner_text(),'Moje wyniki ankiet')
                self.assertTrue(frame.locator('#qrHistory').evaluate("e=>document.documentElement.scrollWidth<=innerWidth"))
                frame.locator('#qrRows button').click()
                self.assertTrue(frame.locator('#surveyTitle').evaluate("e=>document.documentElement.scrollWidth<=innerWidth"))
                p.click('[data-view=przybornik]')
                self.personal(p)

    def test_small_screen(self):
        p=self.visit('przybornik',width=320)
        self.personal(p)
        self.assertLessEqual(abs(p.locator('.topbar').bounding_box()['y']),1)
        for width in (320,360,390,660,700,980,1181,1366):
            with self.subTest(width=width):
                p.set_viewport_size({'width':width,'height':820})
                self.assertTrue(p.evaluate("""() => {
                   const box = document.querySelector('#portal-status');
                   const bounds=box.getBoundingClientRect();
                   return box.scrollWidth<=box.clientWidth && [...box.children].every(el=>{
                       const r=el.getBoundingClientRect();
                       return r.left>=bounds.left && r.right<=bounds.right &&
                            r.height >= (innerWidth<=660 ? 44 : 40) && el.scrollWidth <= el.clientWidth;
                   }) && document.documentElement.scrollWidth <= innerWidth;
                }"""))

    def test_qr_example_without_courses(self):
        for width,skin in ((320,2),(390,0),(1366,1)):
            with self.subTest(width=width):
                p=self.visit('przybornik',role='instructor',width=width)
                p.evaluate("f.noCourses=true; f.pilot=true; SKAuth.refresh()")
                p.click('[data-kit=skin%d]'%skin)
                p.click('[data-kit=poll]')
                frame=p.frame_locator('#sk-survey')
                example=frame.get_by_role('button',name='Zobacz przykładową ankietę')
                example.wait_for()
                before=p.evaluate('f.calls.length')
                example.click()
                dialog=frame.locator('#qrmodal[open]')
                dialog.wait_for()
                self.assertIn('Podgląd bez zapisu',dialog.inner_text())
                self.assertTrue(dialog.evaluate('d=>d.scrollWidth<=d.clientWidth && document.documentElement.scrollWidth<=innerWidth'))
                self.assertEqual(dialog.locator('fieldset').count(),10)
                self.assertIn('zatamować krwotok',dialog.inner_text())
                self.assertEqual(frame.locator('form,canvas,[data-qr=open],[data-qr=save],.vsend').count(),0)
                dialog.locator('[name=q0][value="4"]').check()
                dialog.locator('#suggestion').fill('Przykładowa uwaga')
                self.assertFalse(frame.locator('body').evaluate('()=>window.kitDirty()'))
                dialog.get_by_role('button',name='Zamknij podgląd').click()
                example.click()
                self.assertEqual(dialog.locator('input:checked').count(),0)
                self.assertEqual(dialog.locator('#suggestion').input_value(),'')
                p.keyboard.press('Escape')
                dialog.wait_for(state='hidden')
                self.assertEqual(p.evaluate('f.calls.length'),before)
                frame.get_by_role('button',name='Dodaj szkolenie SKS').click()
                p.wait_for_selector('#sk-course-form')
                self.assertEqual(p.input_value('#sk-course-location_name'),'')

    def test_instructor_survey_without_admin(self):
        p=self.visit('przybornik',role='instructor',width=360)
        p.wait_for_selector('.sk-grid')
        p.evaluate("f.pilot=true; SKAuth.refresh()")
        p.wait_for_selector('[data-kit=poll]')
        self.assertFalse(p.locator('.sk-central-link,[data-my-results],[data-view]').count())
        p.tap('[data-kit=results]')
        frame=p.frame_locator('#sk-survey')
        self.assertEqual(frame.locator('h1').inner_text(),'Moje wyniki ankiet')
        self.assertLessEqual(abs(p.locator('.topbar').bounding_box()['y']),1)
        self.assertFalse(p.evaluate("SKAuth.getState().isAdmin"))
        self.assertFalse(p.evaluate("async()=>{try{await SKAuth.qrCall('central');return true}catch{return false}}"))
        p.evaluate("f.role='guest'; SKAuth.refresh()")
        self.assertFalse(p.locator('#sk-survey').count())
        self.assertFalse(p.evaluate('!!window.SKSurvey'))

    def test_single_roles(self):
        for role in ('guest','instructor','solo','blocked'):
            with self.subTest(role=role):
                p=self.visit('przybornik',role)
                p.wait_for_selector('.sk-grid' if role=='instructor' else '#sk-kit-preview')
                self.assertFalse(p.locator('[data-view],#sk-qr-test,[data-my-results],[data-kit=results],[data-kit=poll]').count())
                self.assertFalse(p.evaluate('SKAuth.setInstructorView(true)'))
                self.assertEqual(p.evaluate('f.queries.length'),1 if role=='instructor' else 0)
                p.evaluate("go('central')")
                if role in ('instructor','guest'):
                    self.assertFalse(p.locator('#sk-registry').count())
                    self.assertFalse(p.evaluate("f.calls.some(s=>s.startsWith('portal_admin_'))"))
                else:
                    p.wait_for_selector('#sk-registry')

if __name__=='__main__':
    unittest.main(verbosity=2)
