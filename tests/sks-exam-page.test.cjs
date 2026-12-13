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
  scrollIntoView() {}
  addEventListener(action, listener) { this.events[action] = listener; }
  trigger(action) { this.events[action]({ preventDefault() {} }); }
}

test('organizer address is plain text and copies without an invitation or mail app', async () => {
  const html = readFileSync(join(__dirname, '../test-autoryzacyjny.html'), 'utf8');
  const script = readFileSync(join(__dirname, '../assets/js/egzamin.js'), 'utf8');
  const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.doesNotMatch(html + script, /mailto:/i);
  assert.doesNotMatch(footer, /<form\b/i);
  assert.match(footer, /<button type="button" id="exam-copy"/);
  const email = footer.match(/<strong id="exam-email">([^<]+)<\/strong>/)[1];
  assert.equal(email, 'stop@h-core.edu.pl');
  const nodes = { 'exam-email':{textContent:email}, 'exam-copy':new Element('button'),
    'exam-copy-status':new Element(), 'exam-message':new Element() };
  const writes = [];
  const navigator = {clipboard:{writeText:async text => writes.push(text)}};
  runInNewContext(script, {
    window:{location:{hash:''}}, document:{getElementById:id=>nodes[id]}, navigator
  });
  assert.equal(nodes['exam-copy'].hidden, false);
  await nodes['exam-copy'].events.click();
  assert.deepEqual(writes, [email]);
  assert.match(nodes['exam-copy-status'].textContent, /Skopiowano/);
  delete navigator.clipboard;
  await nodes['exam-copy'].events.click();
  assert.match(nodes['exam-copy-status'].textContent, /ręcznie/);
  assert.equal(nodes['exam-email'].textContent, email);
});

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

test('study and navigation never consume an attempt and the guide leaves the DOM on start', async () => {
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
  const actions = [];
  const study = {
    intro: 'Wybierz lekcję.',
    sections: Array.from({ length: 5 }, (_, i) => ({
      title: 'Lekcja ' + (i + 1), lead: 'Przykład', steps: [['Krok', 'Opis']],
      focus: ['Wskazówka', 'Przykład'], cases: [['A', 'Pierwsze omówienie'], ['B', 'Drugie omówienie']]
    })),
    plan: Array(7).fill('Ćwiczenie'),
    sources: [['Informacje', 'https://example.test/guide'], ['Pomiń', 'http://example.test/other']]
  };
  runInNewContext(script, {
    window: { location: { hash: '#77095af8-ba67-46ef-a652-67d54dcfb43e' },
      SK_PORTAL_CONFIG: { supabaseUrl: 'https://test.supabase.co' }, addEventListener() {} },
    document: { getElementById: get, createDocumentFragment: () => new Element('fragment'),
      createElement: tag => new Element(tag), addEventListener() {} },
    URL, AbortSignal, performance: { now: () => 0 }, setInterval: () => 1, clearInterval() {},
    setTimeout, clearTimeout,
    fetch: async (_, options) => {
      const { action } = JSON.parse(options.body);
      actions.push(action);
      if (action === 'open') return Response.json({status: 'ready', study});
      return Response.json({status: 'active', editor_id: 'a', questions: [], answers: {}, attempt_no: 1,
        revision: 0, server_time: '2026-12-13T10:00:00Z', deadline: '2026-12-13T10:45:00Z'});
    }
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  get('exam-code-form').trigger('submit');
  await settle();
  const content = get('prep-content');
  assert.equal(get('exam-prep').hidden, false);
  assert.equal(get('prep-count').textContent, '5 lekcji');
  assert.equal(get('case-count').textContent, '10 zadań');
  assert.equal(content.children.length, 7);
  assert.equal(content.children[5].querySelectorAll('li').length, 7);
  assert.deepEqual(content.querySelectorAll('a').map(a => a.href), ['https://example.test/guide']);
  const [first, second] = content.children;
  first.open = true;
  first.querySelectorAll('button')[1].trigger('click');
  assert.equal(first.open, false);
  assert.equal(second.open, true);
  second.querySelectorAll('button')[0].trigger('click');
  assert.equal(second.open, false);
  get('goto-rules').trigger('click');
  get('prep-link').trigger('click');
  assert.deepEqual(actions, ['open']);
  get('exam-start').trigger('click');
  await settle();
  assert.deepEqual(actions, ['open', 'start']);
  assert.equal(get('exam-prep').hidden, true);
  assert.equal(content.children.length, 0);
  assert.equal(get('prep-tip').textContent, '');
  assert.equal(get('exam-form').hidden, false);
});
