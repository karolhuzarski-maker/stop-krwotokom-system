"""Use the real login form and a local-only Auth fixture. No mail is sent."""
import os
import unittest
from datetime import datetime, timedelta, timezone

from playwright.sync_api import expect, sync_playwright
from portal_modes import serve


class PasswordReset(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        engine = sync_playwright().start()
        cls.addClassCleanup(engine.stop)
        cls.browser = engine.chromium.launch(executable_path=os.getenv("SKS_CHROME"))
        cls.addClassCleanup(cls.browser.close)

    def open_form(self, width=390):
        p = self.browser.new_page(viewport={"width": width, "height": 850}, service_workers="block")
        self.addCleanup(p.context.close)
        p.route("**/*", serve)
        t = datetime(2026, 1, 1, tzinfo=timezone.utc)
        p.clock.install(time=t)
        p.clock.pause_at(t + timedelta(minutes=1))
        p.goto("https://sks.test/konto.html?role=guest")
        self.email = p.locator("#account-login-email")
        self.reset = p.locator("#reset-password")
        self.status = p.locator("#account-message")
        self.email.fill("first@example.test")
        p.evaluate("""() => {
          window.sent = [];
          api.auth.resetPasswordForEmail = async email => {
            sent.push(email);
            return {error: window.responseError || null};
          };
        }""")
        return p

    def test_mobile_resend_only_on_click(self):
        p = self.open_form(320)
        self.reset.evaluate("b => { b.click(); b.click(); }")
        expect(self.reset).to_contain_text("60 s")
        expect(self.status).to_contain_text("Spam")
        expect(self.reset).to_be_disabled()
        expect(p.locator("#sign-in-submit")).to_be_enabled()
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        self.assertNotIn("first@example.test", p.evaluate("JSON.stringify(sessionStorage)"))
        p.clock.run_for(1000)
        expect(self.reset).to_contain_text("59 s")
        p.clock.fast_forward(58000)
        expect(self.reset).to_contain_text("1 s")
        self.reset.evaluate("b => b.click()")
        p.clock.run_for(1000)
        expect(self.reset).to_be_enabled()
        self.assertEqual(p.evaluate("sent.length"), 1)
        self.reset.evaluate("b => b.click()")
        expect(self.reset).to_contain_text("60 s")
        self.assertEqual(p.evaluate("sent.length"), 2)

    def test_existing_limit_reload_and_address_correction(self):
        p = self.open_form(1366)
        p.evaluate("""window.responseError = {status:429, code:'over_email_send_rate_limit',
          message:'For security purposes, you can only request this after 8 seconds.'}""")
        self.reset.evaluate("b => b.click()")
        expect(self.reset).to_contain_text("8 s")
        expect(self.status).to_contain_text("Poczekaj")
        self.email.fill("typo@example.test")
        expect(self.reset).to_be_enabled()
        expect(self.status).not_to_contain_text("Poczekaj")
        self.email.fill("first@example.test")
        expect(self.reset).to_be_disabled()
        p.clock.fast_forward(3000)
        p.reload()
        expect(self.reset).to_contain_text("5 s")
        self.email.fill("second@example.test")
        expect(self.reset).to_be_enabled()
        self.email.fill("FIRST@example.test")
        expect(self.reset).to_be_disabled()
        expect(self.reset).to_contain_text("5 s")
        p.clock.fast_forward(5000)
        expect(self.reset).to_be_enabled()

    def test_failure_does_not_start_a_countdown(self):
        p = self.open_form()
        self.email.fill("invalid")
        self.reset.evaluate("b => b.click()")
        self.assertEqual(p.evaluate("sent.length"), 0)
        self.email.fill("first@example.test")
        p.evaluate("window.responseError = {status:500, message:'SMTP failed after 20 seconds'}")
        self.reset.evaluate("b => b.click()")
        expect(self.status).to_contain_text("Nie udało się wysłać")
        expect(self.reset).to_be_enabled()
        expect(self.reset).to_have_text("Nie pamiętam hasła")

    def test_timer_does_not_replace_login_errors(self):
        p = self.open_form()
        self.reset.evaluate("b => b.click()")
        expect(self.reset).to_be_disabled()
        p.evaluate("api.auth.signInWithPassword = async () => ({error:{status:400}})")
        p.locator("#account-login-password").fill("invalid")
        p.locator("#sign-in-submit").evaluate("b => b.click()")
        expect(self.status).to_contain_text("Nie udało się zalogować")
        p.clock.fast_forward(60000)
        expect(self.reset).to_be_enabled()
        expect(self.status).to_contain_text("Nie udało się zalogować")


if __name__ == "__main__":
    unittest.main(verbosity=2)
