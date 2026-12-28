import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grouped, insert, settle } from './order.js';

// 'a B:sf' -> hidden a, B on the site with the place sf. Capitals are on the site.
const list = (text) => text.split(' ').filter(Boolean).map((word) => {
  const [path, place = 'x'] = word.split(':');
  return { path, place, live: path !== path.toLowerCase() };
});
const names = (photos) => photos.map((ph) => ph.path).join(' ');

test('photos on the site come first, each group in its own order', () => {
  assert.equal(names(grouped(list('a B c D'))), 'B D a c');
});

test('a photo on the site lands next to the ones on the site, not next to a hidden one', () => {
  const spots = { live: { prev: 'B', next: 'D' }, hidden: { next: 'a' } };
  assert.equal(names(insert(list('a B c D'), list('N'), { spots })), 'a B c N D');
  assert.equal(names(insert(list('a B c D'), list('N'), { spots: { live: { prev: 'D' }, hidden: { next: 'a' } } })), 'a B c D N');
  assert.equal(names(insert(list('a B c D'), list('N'), { spots: { live: { next: 'B' }, hidden: { next: 'a' } } })), 'a N B c D');
});

test('a mixed selection: each photo goes to its own group, in its order', () => {
  const spots = { live: { prev: 'D' }, hidden: { next: 'a' } };
  assert.equal(names(insert(list('a B c D'), list('n M p Q'), { spots })), 'n p a B c D M Q');
});

test('no spot: behind the last one of the place in the same group, else of the place, else the end', () => {
  assert.equal(names(insert(list('A:p B:q c:p'), list('N n'), { place: 'p' })), 'A N B c n');
  assert.equal(names(insert(list('a:p B:q'), list('N'), { place: 'p' })), 'a N B');
  assert.equal(names(insert(list('A:p B:q'), list('N'), { place: 'new' })), 'A B N');
  assert.equal(names(insert(list('A B'), list('N'))), 'A B N');
});

test('an order that looks the same as an earlier one becomes that one', () => {
  assert.equal(names(settle(list('a B D c'), list('a B c D'))), 'a B c D');
  assert.equal(names(settle(list('a D B c'), list('a B c D'))), 'a D B c');
  assert.equal(names(settle(list('a B D c'), list('B D'), list('a B c D'))), 'a B c D');
  assert.equal(names(settle(list('a B'), list('B a z'), list(''))), 'a B');
});

test('settle keeps the hidden and place values of the photos it is given', () => {
  const now = list('B:new a D');
  assert.deepEqual(settle(now, list('a B D')).map((ph) => ph.place), ['x', 'new', 'x']);
});
