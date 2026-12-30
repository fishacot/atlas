import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
function browserStub() {
  const elements = new Map();
  const element = () => ({
    innerHTML: '', textContent: '', value: '', dataset: {},
    querySelectorAll: () => [], replaceChildren() {}, append() {},
    scrollIntoView() {}, showModal() {}, close() {}
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element
  };
  const context = vm.createContext({ document, location: { protocol: 'file:' }, console });
  for (const script of scripts) vm.runInContext(script, context);
  return expression => vm.runInContext(expression, context);
}

test('спорная публикация обнаруживается, официальное обновление разрешает спор', () => {
  const run = browserStub();
  assert.equal(run("analyze(sample.slice(0,4).map(extract).filter(p=>p.event==='festival')).status"), 'conflict');
  assert.equal(run("analyze(sample.slice(0,5).map(extract).filter(p=>p.event==='festival')).status"), 'confirmed');
  assert.equal(run("analyze(sample.slice(0,5).map(extract).filter(p=>p.event==='festival')).fields.venue.value"), 'museum');
});
test('слух об отмене и подтверждённая отмена различаются', () => {
  const run = browserStub();
  assert.equal(run("analyze(sample.slice(0,7).map(extract).filter(p=>p.event==='fair')).status"), 'conflict');
  assert.equal(run("analyze(sample.map(extract).filter(p=>p.event==='fair')).status"), 'cancelled');
});
test('время извлекается, некорректные часы игнорируются', () => {
  const run = browserStub();
  assert.equal(run("extract({text:'Встреча в 9:05 в парке'}).fields.time"), '09:05');
  assert.equal(run("extract({text:'Встреча в 29:80'}).fields.time"), null);
});

test('локальный сервер отдаёт страницу и проверяет входные данные', async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...process.env, PORT: '18787' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => { throw Error('Сервер завершился до запуска.'); }),
      new Promise((_, reject) => setTimeout(() => reject(Error('Тайм-аут запуска.')), 5000).unref())
    ]);
    const base = 'http://127.0.0.1:18787';
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Город под вопросом/);
    const invalid = await fetch(base + '/api/analyze', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: '', posts: [] })
    });
    assert.equal(invalid.status, 400);
  } finally { child.kill(); }
});
