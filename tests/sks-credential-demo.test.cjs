const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const demo = read('qr-demo/index.html');
const script = read('qr-demo/demo.js');

function render(language, hash) {
  const elements = Object.fromEntries([...demo.matchAll(/\bid="([^"]+)"/g)].map(([,id]) =>
    [id, { dataset: {}, setAttribute(name, value) { this[name] = value; } }]));
  const time = {};
  const root = {};
  runInNewContext(script, {
    document: { documentElement: root, getElementById: id => elements[id],
      querySelector: selector => selector === 'time' ? time : null },
    navigator: { language }, location: { hash }
  });
  return { elements, root, time };
}

test('sample on both public cards is separate from the real verification service', () => {
  const html = read('index.html');
  assert.equal(html.match(/src="assets\/images\/qr-demo\.svg"/g).length, 2);
  assert.equal(html.match(/SKS-I-DEMO-001/g).length, 2);
  assert.match(demo, /SKS-I-DEMO-001/);
  assert.match(demo, /connect-src 'none'/);
  assert.doesNotMatch(demo + script, /portal-config|supabase|sks_verify_credential|SKAuth/i);
});

test('the language switch preserves the example status, and an inactive card has no expiry', () => {
  const { elements: e, root, time } = render('en-US', '#pl');
  assert.equal(root.lang, 'pl');
  assert.equal(e.card.dataset.status, 'active');
  assert.equal(time.textContent, '31.12.2030');
  e.alternate.onclick();
  assert.equal(e.card.dataset.status, 'inactive');
  assert.equal(e['expiry-row'].hidden, true);
  e.language.onclick();
  assert.equal(root.lang, 'en');
  assert.equal(e.status.textContent, 'Inactive licence');
  e.alternate.onclick();
  assert.equal(e['expiry-row'].hidden, false);
  assert.equal(time.textContent, '31 Dec 2030');
  assert.equal(render('pl-PL', '#en').root.lang, 'en');
  assert.equal(render('en-GB', '').root.lang, 'en');
  assert.equal(render('pl-PL', '#not-a-language').root.lang, 'pl');
});
