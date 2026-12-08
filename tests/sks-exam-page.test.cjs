const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

class Element {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.events = {};
    this.hidden = false;
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  querySelectorAll(tag) {
    return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]);
  }
  querySelector(tag) { return this.querySelectorAll(tag)[0]; }
  focus() {}
  addEventListener(action, listener) { this.events[action] = listener; }
  trigger(action) { this.events[action]({ preventDefault() {} }); }
}

test('final answers are sent immediately while an older autosave is waiting for its response', async () => {
  const html = readFileSync(join(__dirname, '../test-autoryzacyjny.html'), 'utf8');
  const script = readFileSync(join(__dirname, '../assets/js/egzamin.js'), 'utf8');
  const elements = new Map(Array.from(html.matchAll(/<([a-z]+)([^>]*\sid="([^"]+)"[^>]*)>/g), match => {
    const node = new Element(match[1]);
    node.hidden = match[2].split(/\s+/).includes('hidden');
    return [match[3], node];
  }));
  const get = id => elements.get(id);
  get('exam-code-form').append(new Element('button'));
  get('exam-code').value = '12345678';
  const events = [];
  let elapsed = 0;
  let pendingSave;
  let scheduledSave;
  const serverTime = Date.parse('2026-12-08T12:00:00Z');
  const deadline = 3000;
  const editor = 'c0dace99-6ab7-4359-962d-f1bc34315f42';
  const active = {
    status: 'active', editor_id: editor, revision: 0, answers: {},
    server_time: new Date(serverTime).toISOString(), deadline: new Date(serverTime + deadline).toISOString(),
    questions: Array.from({ length: 30 }, (_, i) => ({ id: String(i + 1), prompt: 'Pytanie testowe', choices: ['A', 'B'] }))
  };
  runInNewContext(script, {
    window: { location: { hash: '#77095af8-ba67-46ef-a652-67d54dcfb43e' },
      SK_PORTAL_CONFIG: { supabaseUrl: 'https://test.supabase.co' }, addEventListener() {} },
    document: { getElementById: get, createDocumentFragment: () => new Element('fragment'),
      createElement: tag => new Element(tag), addEventListener() {} },
    URL, AbortSignal, performance: { now: () => elapsed }, setInterval: () => 1, clearInterval() {},
    setTimeout: fn => { scheduledSave = fn; return 2; }, clearTimeout: () => { scheduledSave = null; },
    fetch: async (_, options) => {
      const request = JSON.parse(options.body);
      events.push(request);
      if (request.action === 'save') return await new Promise(resolve => { pendingSave = resolve; });
      if (request.action === 'submit') {
        assert.ok(elapsed < deadline);
        return Response.json({ status: 'finished', score: Object.keys(request.answers).length, total: 30, passed: false });
      }
      return Response.json(active);
    }
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  get('exam-code-form').trigger('submit');
  await settle();
  const options = get('exam-questions').querySelectorAll('input');
  options[0].trigger('change');
  elapsed = 250;
  scheduledSave();
  await settle();
  options[2].trigger('change');
  options[4].trigger('change');
  elapsed = 500;
  get('exam-form').trigger('submit');
  await settle();
  assert.equal(get('exam-result-score').textContent, 'Wynik 3/30 (próg 21/30).');
  assert.deepEqual(events.map(item => [item.action, item.revision, item.answers]), [
    ['open', 0, {}], ['save', 1, { '1': 1 }], ['submit', 4, { '1': 1, '2': 1, '3': 1 }]
  ]);
  elapsed = 3500;
  pendingSave(Response.json({ ...active, editor_id: undefined, questions: undefined, revision: 1 }));
  await settle();
  assert.equal(get('exam-result-score').textContent, 'Wynik 3/30 (próg 21/30).');
  assert.equal(get('exam-form').hidden, true);
});
