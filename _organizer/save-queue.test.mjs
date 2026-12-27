import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createSaver } from './save-queue.js';

const settle = () => new Promise((done) => setImmediate(done));
const conflict = () => Object.assign(new Error('stale'), { status: 409 });

// A page with a draft and a rev, and a server whose answers the test gives:
// each request waits in `requests` until answer() or fail().
function setup() {
  const page = { draft: 'live', rev: 1 };
  const requests = [];
  const log = [];
  const ask = (kind) => new Promise((resolve, reject) => {
    requests.push({ kind, draft: page.draft, rev: page.rev, resolve, reject });
  });
  const saver = createSaver({
    send: async () => { page.rev = await ask('save'); },
    reload: async () => {
      Object.assign(page, await ask('load'));
      saver.reset();
    },
    onError: (e) => log.push(`error: ${e.message}`),
    onSaved: () => log.push('saved'),
  });
  return {
    page, requests, log, saver,
    edit(draft) { page.draft = draft; saver.changed(); },
    async answer(value) { requests.at(-1).resolve(value); await settle(); },
    async fail(error) { requests.at(-1).reject(error); await settle(); },
    sent: () => requests.filter((r) => r.kind === 'save').map((r) => `${r.draft}@${r.rev}`),
  };
}

test('a failed save, then flush, sends the newest draft', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.edit('one');
  await settle();
  s.page.draft = 'two';
  await s.fail(new Error('offline'));
  assert.deepEqual(s.log, ['error: offline']);
  assert.equal(s.saver.unsaved(), true);
  const failed = s.saver.flush();
  await settle();
  await s.fail(new Error('offline'));
  assert.equal(await failed, false);
  const worked = s.saver.flush();
  await settle();
  await s.answer(2);
  assert.equal(await worked, true);
  assert.equal(s.saver.unsaved(), false);
  assert.deepEqual(s.sent(), ['one@1', 'two@1', 'two@1']);
  mock.timers.tick(60000);
  await settle();
  assert.equal(s.requests.length, 3);
});

test('two edits on an old rev never send the old draft after a 409', async () => {
  const s = setup();
  s.edit('one');
  await settle();
  s.edit('two');
  const flushed = s.saver.flush();
  await s.fail(conflict());
  s.edit('three'); // while the reload runs
  await s.answer({ draft: 'other device', rev: 7 });
  assert.equal(await flushed, true);
  assert.deepEqual(s.sent(), ['one@1']);
  assert.deepEqual(s.page, { draft: 'other device', rev: 7 });
  s.edit('after');
  await settle();
  await s.answer(8);
  assert.deepEqual(s.sent(), ['one@1', 'after@7']);
});

test('a reload that fails after a 409 is tried again', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.edit('one');
  await settle();
  await s.fail(conflict());
  await s.fail(new Error('offline'));
  assert.deepEqual([s.log, s.saver.unsaved()], [['error: offline'], true]);
  mock.timers.tick(5000);
  await settle();
  await s.fail(conflict());
  await s.answer({ draft: 'other device', rev: 7 });
  assert.deepEqual([s.page.draft, s.saver.unsaved()], ['other device', false]);
});

test('an edit during a running save is sent afterwards, one request at a time', async () => {
  const s = setup();
  s.edit('one');
  await settle();
  s.edit('two');
  s.edit('three');
  await settle();
  assert.equal(s.requests.length, 1);
  const flushed = s.saver.flush();
  await s.answer(2);
  assert.deepEqual(s.sent(), ['one@1', 'three@2']);
  await s.answer(3);
  assert.equal(await flushed, true);
  assert.equal(s.requests.length, 2);
  assert.equal(await s.saver.flush(), true);
});

test('a failed save is tried again after 5 seconds, or at the next edit', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  s.edit('one');
  await settle();
  await s.fail(new Error('offline'));
  mock.timers.tick(4999);
  await settle();
  assert.equal(s.requests.length, 1);
  mock.timers.tick(1);
  await settle();
  assert.equal(s.requests.length, 2);
  await s.fail(new Error('offline'));
  s.edit('two');
  await settle();
  await s.answer(2);
  mock.timers.tick(60000);
  await settle();
  assert.deepEqual(s.sent(), ['one@1', 'one@1', 'two@1']);
  assert.deepEqual(s.log, ['error: offline', 'error: offline', 'saved']);
});
