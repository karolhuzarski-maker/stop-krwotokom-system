"""Check SKS landing pages with local assets and fictitious accounts only."""
import mimetypes
import os
import re
import unittest
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://sks.test"
AUTH = """
window.SKAuth = {
  isConfigured: () => true, init: async () => {}, getSessionTiming: () => null,
  getState: () => ({mode: 'active', isAdmin: location.hash === '#panel/central',
                    profile: {display_name: 'Test SKS', instructor_id: 'SKS-I-2099-111'}}),
  listCentralInstructors: async () => [], listCentralCourses: async () => []
};
"""

# Keep normal links, course versions, errors and session warnings available.
RELEASE = re.compile(
    r"\b(?:historia zmian|lista zmian|dziennik zmian|changelog|release notes|"
    r"co nowego w (?:portalu|systemie|sks)|"
    r"(?:nowa wersja|aktualizacja|zmiany w|zaktualizowaliśmy)\s+"
    r"(?:regulamin\w*|polity\w* prywatności|portal\w*|system\w* sks)|"
    r"(?:regulamin|polityka prywatności|wersja portalu|wersja systemu sks)"
    r"\s*(?:sks\s*)?(?:[·:–-]\s*)?(?:wersja\s*|v\.?\s*)?\d+\.\d+)\b", re.I
)


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname != "sks.test":
        return route.abort()
    path = unquote(url.path).lstrip("/") or "index.html"
    if path == "assets/js/portal-auth.js":
        return route.fulfill(content_type="text/javascript", body=AUTH)
    file = (ROOT / path).resolve()
    if ROOT not in file.parents or not file.is_file():
        return route.fulfill(status=404, body="")
    route.fulfill(path=file, content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")


# Check the rendered page, including elements added by JS. A new strip between
# header and content must also fail when its wording or CSS class changes.
CHECK_LAYOUT = """
portal => {
  const unexpected = [];
  function check(parent, expected) {
    const children = [...document.querySelector(parent).children].filter(e =>
      e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' &&
      !e.matches('a.skip-link, .sk-session-notice'));
    expected.forEach((selector, i) => {
      if (!children[i]?.matches(selector)) unexpected.push(parent + ' → ' + selector);
    });
  }
  if (portal) {
    check('body', ['.shell']);
    check('.shell', ['.sidebar', '.main']);
    check('.main', ['header.topbar', 'main']);
    check('.main > main', ['#view']);
    check('#view', ['.page-head']);
  } else {
    check('body', ['#visitor']);
    check('#visitor', ['header.sitebar', '.proof-band', '#start']);
  }
  return unexpected;
}
"""


class PortalNotices(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        cls.browser = engine.chromium.launch(executable_path=os.getenv("SKS_CHROME"))
        cls.addClassCleanup(cls.browser.close)

    def visit(self, view, width):
        context = self.browser.new_context(viewport={"width": width, "height": 900},
                                           locale="pl-PL", service_workers="block")
        self.addCleanup(context.close)
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.goto(ORIGIN + "/" + ("#panel/" + view if view else ""))
        marker = {"": "#visitor #start", "home": ".sk-home-overview", "central": "#sk-registry"}
        page.locator(marker[view]).wait_for()
        return page

    def assert_clean(self, page, portal):
        self.assertEqual(page.evaluate(CHECK_LAYOUT, portal), [], "Dodatkowy element przy nagłówku SKS")
        self.assertNotRegex(page.locator("body").inner_text(), RELEASE, "Komunikat o zmianach na ekranie SKS")

    def test_public_instructor_and_admin(self):
        for width in (390, 1366):
            for view in ("", "home", "central"):
                with self.subTest(view=view or "public", width=width):
                    page = self.visit(view, width)
                    self.assert_clean(page, bool(view))

    def test_instructor_paths(self):
        # Exercise both links without contacting the public site or Stripe.
        online = "https://stopkrwotokom-system.pl/online/"
        for width, height in ((390, 844), (1366, 768)):
            with self.subTest(width=width):
                page = self.visit("", width)
                page.set_viewport_size({"width": width, "height": height})
                page.emulate_media(reduced_motion="reduce")
                page.context.route(online, lambda route: route.fulfill(
                    path=ROOT / "online" / "index.html", content_type="text/html; charset=utf-8"))
                page.locator("#start .hero-secondary").click()
                paths = page.locator("#instruktor .sks-paths a")
                self.assertEqual(paths.count(), 2)
                for link in paths.all():
                    self.assertTrue(link.evaluate("""a => {
                        const r = a.getBoundingClientRect();
                        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
                          r.top >= document.querySelector('.sitebar').getBoundingClientRect().bottom;
                    }"""))
                paths.filter(has_text="Kurs stacjonarny").click()
                page.wait_for_url(ORIGIN + "/#terminy")
                self.assertTrue(page.locator("#terminy h2").evaluate(
                    "h => h.getBoundingClientRect().top >= 0 && h.getBoundingClientRect().bottom <= innerHeight"))
                page.locator("#start .hero-secondary").click()
                with page.context.expect_page(timeout=6000) as opened:
                    paths.filter(has_text="Uproszczona ścieżka online").click()
                choice = opened.value
                choice.wait_for_url(online, timeout=6000)
                choice.locator("#wybor .plan.three").wait_for(timeout=6000)
                self.assertEqual(choice.locator("#wybor a[href^='https://buy.stripe.com/']").count(), 2)
                choice.close()

    def test_detects_new_strips_and_allows_ordinary_edits(self):
        for view, header in (("", ".sitebar"), ("home", ".topbar"), ("central", ".topbar")):
            with self.subTest(view=view or "public"):
                page = self.visit(view, 1366)
                page.locator("h1:visible").first.evaluate("h => h.append(' — szkolenie w Krakowie')")
                self.assert_clean(page, bool(view))
                for position in ("beforebegin", "afterend"):
                    page.locator(header).evaluate(
                        "(h,pos) => h.insertAdjacentHTML(pos, '<div id=probe>Nowe informacje</div>')",
                        position)
                    with self.assertRaisesRegex(AssertionError, "Dodatkowy element"):
                        self.assert_clean(page, bool(view))
                    page.locator("#probe").evaluate("e => e.remove()")
                page.locator(header).evaluate("h => h.append(' 27.12.2026 · Regulamin 1.4 · Zmiany')")
                with self.assertRaisesRegex(AssertionError, "Komunikat o zmianach"):
                    self.assert_clean(page, bool(view))


if __name__ == "__main__":
    unittest.main(verbosity=2)
