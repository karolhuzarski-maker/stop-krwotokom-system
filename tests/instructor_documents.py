"""Render real instructor documents against synthetic profiles, without contacting Supabase.

Run with Python, Playwright Chromium, PyMuPDF, pypdfium2 and Pillow.
SKS_CHROME can point to an existing Chrome executable.
"""
import base64
import ctypes
import io
import mimetypes
import os
import unittest
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

import fitz
import pypdfium2 as pdfium
import pypdfium2.raw as pdf
from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://portal.test"
NAME = "Łucja Małgorzata Świątek-Żółkiewska"
WIDE_NAME = "W" * 79 + " " + "W" * 80
ID = "SKS-I-2099-111"
AUTH = """
let profile = {display_name:'Łucja Małgorzata Świątek-Żółkiewska', instructor_id:'SKS-I-2099-111', valid_until:'2099-12-16'};
const state = () => ({mode:'active', isAdmin:false, email:'', profile});
window.useTestProfile = p => {Object.assign(profile,p); dispatchEvent(new Event('sk:access'));};
window.SKAuth = {isConfigured:()=>true, init:async()=>{}, getState:state,
  getSessionTiming:()=>null, listInstructorMaterials:async()=>[],
  refresh:async()=>{dispatchEvent(new Event('sk:access'));return state();},
  myCredential:async()=>({...profile,code:'abcdef0123456789abcdef0123456789'})};
window.print = () => {window.requestedPrint = true;};
"""
# Record what was actually painted, independently from HTML or PDF metadata.
PAINT = """
window.canvasLines = new WeakMap();
window.signatureLines = new Map();
const originalFill = CanvasRenderingContext2D.prototype.fillText;
CanvasRenderingContext2D.prototype.fillText = function(text,x,y,...args) {
  const m = this.measureText(text);
  if (!canvasLines.has(this.canvas)) canvasLines.set(this.canvas,[]);
  canvasLines.get(this.canvas).push({text,left:x-m.actualBoundingBoxLeft,right:x+m.actualBoundingBoxRight,
                                     top:y-m.actualBoundingBoxAscent,bottom:y+m.actualBoundingBoxDescent});
  return originalFill.call(this,text,x,y,...args);
};
const encode = HTMLCanvasElement.prototype.toDataURL;
HTMLCanvasElement.prototype.toDataURL = function(...args) {
  const result = encode.apply(this,args);
  if (this.width===1654 && this.height===1166) signatureLines.set(result,canvasLines.get(this));
  return result;
};
"""


def serve(route, real_adapter=False):
    url = urlsplit(route.request.url)
    if url.hostname != "portal.test":
        return route.abort()
    path = unquote(url.path).lstrip("/") or "index.html"
    if path == "assets/js/portal-auth.js" and not real_adapter:
        return route.fulfill(content_type="text/javascript", body=AUTH)
    file = (ROOT / path).resolve()
    if ROOT not in file.parents or not file.is_file():
        return route.fulfill(status=404, body="")
    return route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")


def image_bytes(data_url):
    return base64.b64decode(data_url.split(",", 1)[1])


def ink(image):
    return image.convert("L").point(lambda x: 255 if x < 120 else 0)


def coverage(reference, actual):
    nearby = actual.filter(ImageFilter.MaxFilter(7))
    return ImageChops.multiply(reference, nearby).histogram()[255] / max(1, reference.histogram()[255])


class PdfFormTest(unittest.TestCase):
    def test_fill_save_and_reopen(self):
        # PDFium creates field appearances as it does when a reader edits the PDF.
        # A saved /V alone is not proof that all characters print.
        template = ROOT / "assets/vendor/participant-fields-a5.pdf"
        for name in (NAME, WIDE_NAME, "W" * 160):
            with self.subTest(length=len(name)), pdfium.PdfDocument(template) as doc:
                doc.init_forms()
                page = doc[0]
                values = (name, "17.12.2099")
                for i, value in enumerate(values):
                    annot = pdf.FPDFPage_GetAnnot(page, i)
                    try:
                        self.assertTrue(pdf.FORM_SetFocusedAnnot(doc.formenv, annot))
                        raw = (value + "\0").encode("utf-16le")
                        text = (ctypes.c_ushort * (len(raw) // 2)).from_buffer_copy(raw)
                        pdf.FORM_ReplaceSelection(doc.formenv, page, text)
                        self.assertTrue(pdf.FORM_ForceToKillFocus(doc.formenv))
                    finally:
                        pdf.FPDFPage_CloseAnnot(annot)
                output = io.BytesIO()
                doc.save(output)
                page.close()
                with fitz.open(stream=output.getvalue(), filetype="pdf") as reopened:
                    page = reopened[0]
                    self.assertEqual({w.field_name: w.field_value for w in page.widgets()},
                                     dict(zip(("participant", "training_date"), values)))
                    for w in page.widgets():
                        visible = page.get_text(clip=w.rect)
                        self.assertEqual("".join(visible.split()), "".join(w.field_value.split()))
                        matrix = fitz.Matrix(4,4)
                        pix = page.get_pixmap(matrix=matrix, clip=w.rect)
                        with fitz.open(template) as blank:
                            bg = blank[0].get_pixmap(matrix=matrix, clip=w.rect)
                        # Some readers draw a widget border in the empty form.
                        # Measure only the new ink after typing.
                        original = Image.frombytes("RGB", (bg.width,bg.height), bg.samples)
                        filled = Image.frombytes("RGB", (pix.width,pix.height), pix.samples)
                        changed = ImageChops.difference(original,filled).convert("L").point(lambda x: 255 if x>65 else 0)
                        bounds = changed.getbbox()
                        self.assertIsNotNone(bounds, w.field_name)
                        x0, y0, x1, y1 = bounds
                        self.assertTrue(0 < x0 < x1 < changed.width and 0 < y0 < y1 < changed.height,
                                        (w.field_name, value[:15], bounds, changed.size))


class PortalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        cls.browser = engine.chromium.launch(executable_path=os.getenv("SKS_CHROME"))
        cls.addClassCleanup(cls.browser.close)

    def visit(self, tab, width, qualifications=False):
        context = self.browser.new_context(viewport={"width":width, "height":900}, locale="pl-PL")
        self.addCleanup(context.close)
        context.route("**/*", lambda route: serve(route, qualifications))
        if qualifications:
            context.add_init_script(path=ROOT / 'tests/qualification_fixture.js')
        context.add_init_script(PAINT)
        page = context.new_page()
        page.goto(ORIGIN + "/#panel/" + tab)
        return page

    def test_profile_qualification_and_privacy(self):
        page = self.visit("profile", 390, True)
        form = page.locator('#sk-qualification form')
        select = form.locator('select')
        select.wait_for()
        self.assertEqual(select.locator('option').all_text_contents(), [
            "Nie podano", "Ratownik KPP", "Ratownik medyczny", "Pielęgniarka", "Pielęgniarz", "Inne"])
        select.select_option('Ratownik KPP')
        self.assertEqual(form.locator('.sk-q-preview strong').text_content(), "Ratownik KPP")
        self.assertEqual(page.evaluate('fixture.edits'), 0)
        submit = form.locator('[type=submit]')
        submit.click()
        self.assertEqual(form.locator('.sk-q-summary strong').text_content(), "Ratownik KPP")
        select.select_option('Inne')
        field = form.locator('input')
        field.fill('<tag>')
        submit.click()
        form.locator('.sk-q-error').wait_for()
        self.assertEqual(page.evaluate('fixture.edits'), 1)
        field.fill('  Specjalista pielęgniarstwa ratunkowego  ')
        page.evaluate("selectCredentialLanguage('en')")
        self.assertIn("Specjalista", field.input_value())
        submit.click()
        page.evaluate("go('home'); go('profile')")
        form.wait_for()
        self.assertEqual(field.input_value(), "Specjalista pielęgniarstwa ratunkowego")
        self.assertNotIn("Specjalista", page.locator('#sk-instructor-id').inner_html())
        self.assertFalse(page.evaluate("document.documentElement.scrollWidth > innerWidth"))
        select.select_option('Pielęgniarka')
        self.assertTrue(field.is_hidden())
        form.locator('[data-reset]').click()
        self.assertEqual(select.input_value(), 'Inne')
        select.select_option('')
        submit.click()
        self.assertIsNone(page.evaluate('fixture.entries[0]'))
        page.evaluate("go('central')")
        self.assertEqual(page.locator('#sk-registry').count(), 0)
        page.evaluate("fixture.failed = true; go('profile')")
        page.locator('#sk-qualification [role=alert]').wait_for()
        self.assertEqual(form.count(), 0)
        page.evaluate("fixture.failed = false")
        page.locator('#sk-qualification button').click()
        select.select_option('Pielęgniarz')
        page.evaluate('fixture.stale = true')
        submit.click()
        form.locator('[data-reload]').wait_for()
        self.assertTrue(submit.is_disabled())
        self.assertIsNone(page.evaluate('fixture.entries[0]'))

    def test_registry_compare_filter_and_edit(self):
        for width in (390, 1360):
            with self.subTest(width=width):
                page = self.visit('home', width, True)
                page.evaluate("async () => {fixture.admin=true;await SKAuth.refresh();go('central')}")
                rows = page.locator('#sk-central-list tr:visible')
                category = page.locator('#sk-q-filter')
                category.wait_for()
                self.assertEqual(rows.count(), 4)
                category.select_option('Ratownik KPP')
                self.assertEqual(rows.count(), 1)
                rows.locator('input').check()
                category.select_option('Inne')
                rows.locator('input').check()
                compare = page.locator('#sk-q-compare article')
                self.assertEqual(compare.count(), 2)
                self.assertIn('Lekarz SOR', compare.last.inner_text())
                page.locator('#sk-q-clear').click()
                page.locator('#sk-central-search').fill('lacki kpp')
                self.assertEqual(rows.count(), 1)
                rows.locator('[data-view]').click()
                dialog = page.locator('#sk-q-dialog')
                self.assertIn('Bartosz Łącki', dialog.inner_text())
                dialog.locator('select').select_option('Inne')
                dialog.locator('input').fill('Ratownik wodny')
                self.assertEqual(page.evaluate('fixture.edits'), 0)
                dialog.locator('[type=submit]').click()
                self.assertIn('Ratownik wodny', compare.first.inner_text())
                self.assertEqual(page.evaluate('fixture.entries[1].custom_label'), 'Ratownik wodny')
                dialog.locator('[data-q-close]').click()
                self.assertEqual(rows.count(), 0)
                self.assertTrue(page.locator('#sk-q-empty').is_visible())
                page.locator('#sk-central-search').fill('wodny')
                self.assertEqual(rows.count(), 1)
                self.assertFalse(page.evaluate('document.documentElement.scrollWidth > innerWidth'))
                compare.first.locator('[data-view]').click()
                page.evaluate('fixture.stale = true')
                dialog.locator('select').select_option('Ratownik medyczny')
                dialog.locator('[type=submit]').click()
                dialog.locator('[data-reload]').wait_for()
                self.assertEqual(page.evaluate('fixture.edits'), 1)
                dialog.locator('[data-q-close]').click()
                page.locator('[data-uncheck]').click()
                self.assertTrue(page.locator('#sk-q-compare').is_hidden())
                page.locator('#sk-q-clear').click()
                category.select_option('empty')
                self.assertEqual(rows.count(), 1)
                rows.locator('[data-edit]').click()
                self.assertTrue(page.locator('#id-dialog').is_visible())
                page.locator('#id-dialog [data-close]').click()
                rows.locator('[data-credential]').click()
                self.assertTrue(page.locator('.sk-credential-dialog').is_visible())
                page.keyboard.press('Escape')
                page.evaluate("SKAuth.signOut()")
                self.assertEqual(page.locator('#sk-registry').count(), 0)

    def test_public_course_topics(self):
        page = self.visit("home", 1200)
        page.evaluate("backPublic()")
        for i, lang in enumerate(("pl", "en")):
            with self.subTest(lang=lang):
                group = page.locator("#sk-certificate-specimen-" + lang)
                layer = group.locator("image").last
                source = ROOT / layer.get_attribute("href")
                lines = [t.text for t in ElementTree.parse(source).iter("{http://www.w3.org/2000/svg}text")]
                self.assertEqual(len(lines), 2)
                topics = " · ".join(lines).split(" · ")
                self.assertEqual(len(topics), 5)
                self.assertTrue(all(topic and topic == topic.lower() for topic in topics))
                page.evaluate("""async () => Promise.all([...document.querySelectorAll('.sk-certificate-definitions image')]
                    .map(el => {const image = new Image(); image.src=el.getAttribute('href'); return image.decode()}))""")
                button = page.locator(".sk-certificate-trigger").nth(i)
                dialog = page.locator("#" + button.get_attribute("aria-controls"))
                for expanded in (False, True):
                    if expanded:
                        button.click()
                    sheet = (dialog if expanded else button).locator(".sk-certificate-sheet")
                    self.assertEqual(sheet.locator("use").get_attribute("href"), "#sk-certificate-specimen-" + lang)
                    # The grey template has a separate paper layer. With its new
                    # text hidden the complete writing area must be clear.
                    for hide_copy in ((False, True) if lang == "en" else (False,)):
                        layer.evaluate("""async (el, hide) => {
                            el.style.opacity = hide ? '0' : '1';
                            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                        }""", hide_copy)
                        image = Image.open(io.BytesIO(sheet.screenshot())).convert("L")
                        top, bottom = (770, 831) if lang == "pl" else (793, 853)
                        rect = (round(410*image.width/1654), round(top*image.height/1166),
                                round(1240*image.width/1654), round(bottom*image.height/1166))
                        region = image.crop(rect)
                        # Small antialiased letters on the pale Polish paper
                        # have a different contrast from those on the grey paper.
                        threshold = 220 if lang == "pl" else 156
                        dark_pixels = sum(region.histogram()[:threshold])
                        if hide_copy:
                            self.assertEqual(dark_pixels, 0, "old English lettering is visible through the new copy")
                        else:
                            self.assertGreater(dark_pixels, region.width * region.height * .015,
                                               (lang, expanded, region.size))
                    layer.evaluate("el => el.style.removeProperty('opacity')")
                dialog.locator("button").click()

    def test_credential_screen_and_final_a6(self):
        for width, name in ((1200, NAME), (360, WIDE_NAME)):
            page = self.visit("profile", width)
            page.evaluate("name=>useTestProfile({display_name:name})", name)
            if width == 360:
                page.add_style_tag(content=".sk-id-live strong {font-size:34px!important}")
            for lang in ("pl","en"):
                with self.subTest(width=width, lang=lang):
                    page.emulate_media(media="screen")
                    page.evaluate("lang=>selectCredentialLanguage(lang)", lang)
                    button = page.locator("#sk-id-print-button")
                    page.evaluate("window.requestedPrint=false")
                    button.click()
                    page.wait_for_function("window.requestedPrint")
                    page.emulate_media(media="print")
                    fields = page.locator(".sk-id-live").evaluate_all("""els => els.map(el => {
                      const canvas=el.querySelector('canvas'), b=el.closest('article').getBoundingClientRect();
                      const r=el.getBoundingClientRect();
                      return {lines:canvasLines.get(canvas), source:canvas.toDataURL(), w:canvas.width,h:canvas.height,
                              rect:[(r.left-b.left)/b.width,(r.top-b.top)/b.height,(r.right-b.left)/b.width,(r.bottom-b.top)/b.height]};
                    })""")
                    expected = [name.upper(), ID, "16.12.2099" if lang=="pl" else "16 DEC 2099"]
                    with fitz.open(stream=page.pdf(prefer_css_page_size=True,print_background=True),filetype="pdf") as doc:
                        self.assertEqual(len(doc),1)
                        p = doc[0]
                        self.assertAlmostEqual(p.rect.width,105*72/25.4,delta=2)
                        self.assertAlmostEqual(p.rect.height,148*72/25.4,delta=2)
                        pix = p.get_pixmap(matrix=fitz.Matrix(4,4))
                        printed = Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
                        self.assertEqual(len(fields),len(expected))
                        for f, value in zip(fields, expected):
                            self.assertEqual("".join("".join(r["text"] for r in f["lines"]).split()),"".join(value.split()))
                            self.assertTrue(all(0 <= r["left"] < r["right"] <= f["w"] and
                                                0 <= r["top"] < r["bottom"] <= f["h"] for r in f["lines"]))
                            rect = [round(n*(printed.width if i%2==0 else printed.height)) for i,n in enumerate(f["rect"])]
                            part = ink(printed.crop(rect))
                            original = Image.open(io.BytesIO(image_bytes(f["source"]))).convert("RGB")
                            reference = ink(original.resize(part.size,Image.Resampling.LANCZOS))
                            self.assertGreater(coverage(reference,part),.98)
                            self.assertGreater(coverage(part,reference),.98)

    def test_materials_and_personal_pdf(self):
        page = self.visit("home", 360)
        row = page.locator("#sk-participant-certificates")
        self.assertEqual(row.count(),0)
        page.evaluate("go('materials')")
        for number in (ID,"SKS-I-2099-222"):
            with self.subTest(number=number):
                page.evaluate("id=>useTestProfile({instructor_id:id})", number)
                page.wait_for_function("""() => [...document.querySelectorAll('#sk-participant-certificates img')]
                    .filter(i=>i.naturalWidth===1654).length===2""")
                self.assertEqual(row.locator("[data-certificate-number]").text_content(),number)
                self.assertTrue(row.evaluate("""el=>el.previousElementSibling.matches('.page-head') &&
                    el.nextElementSibling.id==='sk-material-library'"""))
                buttons = row.locator("button")
                left,right = [buttons.nth(i).bounding_box() for i in range(2)]
                self.assertEqual(left["y"],right["y"])
                self.assertLessEqual(left["x"]+left["width"],right["x"])
                for i in range(2):
                    btn = buttons.nth(i)
                    img = btn.locator("img").get_attribute("src")
                    lines = page.evaluate("img=>signatureLines.get(img)",img)
                    self.assertEqual("".join("".join(r["text"] for r in lines[:-1]).split()),"".join(NAME.split()))
                    self.assertEqual(lines[-1]["text"],number)
                    self.assertLess(max(r["bottom"] for r in lines[:-1]),lines[-1]["top"])
                    with page.expect_download() as downloading:
                        btn.click()
                    with fitz.open(downloading.value.path()) as doc:
                        self.assertEqual(len(doc),1)
                        self.assertEqual(doc.metadata["author"],NAME)
                        self.assertTrue(doc.metadata["subject"].endswith(number))
                        self.assertEqual({w.field_name:w.field_value for w in doc[0].widgets()},
                                         {"participant":"","training_date":""})
                        xref = doc[0].get_images()[0][0]
                        self.assertEqual(doc.extract_image(xref)["image"],image_bytes(img))
        page.evaluate("go('home')")
        self.assertEqual(row.count(),0)

    def test_completed_certificate_names_and_clear(self):
        # The completed version must print exactly what the preview shows,
        # without an editable annotation that a reader could redraw differently.
        page = self.visit("materials", 320)
        row = page.locator("#sk-participant-certificates")
        field = row.locator("[data-sk-person]")
        date = row.locator("[data-sk-date]")
        long_name = "Włodzimierz Stanisław Wróblewski-Wojciechowski"
        page.evaluate("name=>useTestProfile({display_name:name})", long_name)
        row.locator("summary").click()
        field.fill("A" * 161)
        self.assertFalse(field.evaluate("e=>e.checkValidity()"))
        field.fill(NAME)
        date.fill("2028-02-29")
        page.wait_for_function("""() => [...document.querySelectorAll('#sk-participant-certificates img')]
            .filter(i=>signatureLines.get(i.src)?.at(-1).text.includes('2028')).length===2""")
        self.assertFalse(page.evaluate("document.documentElement.scrollWidth > innerWidth"))
        for lang, stamp in (("pl", "29.02.2028"), ("en", "29 FEB 2028")):
            button = row.locator('[data-certificate-language="' + lang + '"]')
            preview = button.locator("img").get_attribute("src")
            lines = page.evaluate("s=>signatureLines.get(s)", preview)
            staff = [r for r in lines if 900 < r['top'] < 961 and r['left'] < 825]
            person = [r for r in lines if r['top'] < 800]
            for group, value, top, bottom in ((person, NAME, 544, 636), (staff, long_name, 902, 960)):
                self.assertEqual(''.join(''.join(r['text'] for r in group).split()), ''.join(value.split()))
                self.assertTrue(all(top <= r['top'] < r['bottom'] <= bottom for r in group))
                self.assertTrue(all(a['bottom'] < b['top'] for a,b in zip(group,group[1:])))
            self.assertTrue(all(285 < r['left'] < r['right'] < 815 for r in staff))
            self.assertTrue(all(185 < r['left'] < r['right'] < 1469 for r in person))
            self.assertEqual(lines[len(staff)]['text'], ID)
            self.assertGreater(lines[len(staff)]['top'], staff[-1]['bottom'])
            self.assertEqual(lines[-1]['text'], stamp)
            with page.expect_download() as downloading:
                button.click()
            with fitz.open(downloading.value.path()) as doc:
                self.assertEqual(len(doc),1)
                self.assertAlmostEqual(doc[0].rect.width,210*72/25.4,delta=1)
                self.assertAlmostEqual(doc[0].rect.height,148*72/25.4,delta=1)
                self.assertEqual(list(doc[0].widgets()),[])
                self.assertEqual(doc.metadata["author"],long_name)
                self.assertNotIn(NAME, str(doc.metadata))
                self.assertEqual(doc.extract_image(doc[0].get_images()[0][0])["image"], image_bytes(preview))
        row.locator("summary").click()
        page.wait_for_function("() => !document.querySelector('[data-sk-person]').value")
        self.assertEqual(date.input_value(),"")
        row.locator("summary").click()
        field.fill(NAME)
        date.fill("2028-02-29")
        page.evaluate("useTestProfile({instructor_id:'SKS-I-2099-333'})")
        self.assertEqual(field.input_value(),"")
        self.assertEqual(date.input_value(),"")
        self.assertFalse(row.locator("details").evaluate("el=>el.open"))

    def test_card_prefers_hyphens_and_ignores_announcements(self):
        page = self.visit("profile", 390)
        name = "Anna Zofia Aleksandra Maria Wawrzyńska-Świętochowska-Kowalewska"
        page.evaluate("""name=>{
            useTestProfile({display_name:name});
            const banner=document.createElement('div');
            banner.style.height='124px';
            document.querySelector('.shell .main').prepend(banner);
        }""", name)
        for lang in ("pl","en"):
            page.emulate_media(media="screen")
            page.evaluate("lang=>selectCredentialLanguage(lang)", lang)
            lines = page.locator(".sk-id-live-name canvas").evaluate("c=>canvasLines.get(c).map(r=>r.text)")
            self.assertEqual(''.join(''.join(lines).split()),''.join(name.upper().split()))
            self.assertTrue(any("KOWALEWSKA" in line for line in lines),lines)
            page.emulate_media(media="print")
            self.assertAlmostEqual(page.locator("#sk-instructor-id").bounding_box()["y"],0,delta=1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
