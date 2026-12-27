import test from 'node:test';
import assert from 'node:assert/strict';
import { findPosts, highlight, snippet, toTerms } from '../src/utils/search.ts';

const post = (id, title, extra = {}) => ({ id, title, summary: '', tags: [], body: '', ...extra });
const posts = [
  post('body', 'Docker notes', { body: 'Long text that mentions ngrok near the end' }),
  post('title', 'Running N8N with Ngrok'),
  post('accent', 'Café y configuración', { tags: ['yu gi oh'] }),
];
const ids = (query) => findPosts(posts, toTerms(query)).map((p) => p.id);

test('a title match comes before a match in the text', () => {
  assert.deepEqual(ids('ngrok'), ['title', 'body']);
});

test('every word has to match', () => {
  assert.deepEqual(ids('ngrok docker'), ['body']);
  assert.deepEqual(ids('ngrok nothing'), []);
});

test('accents, case and hyphens do not matter', () => {
  assert.deepEqual(ids('CAFE configuracion'), ['accent']);
  assert.deepEqual(ids('Yu-Gi-Oh'), ['accent']);
});

test('markup in a query is only text', () => {
  assert.deepEqual(ids('<img src=x>'), []);
  assert.deepEqual(highlight('a <b> c', toTerms('<b>')), [
    { text: 'a ', match: false },
    { text: '<b>', match: true },
    { text: ' c', match: false },
  ]);
});

test('highlighting keeps the original letters', () => {
  const parts = highlight('El Café 🍌 es', toTerms('cafe'));
  assert.equal(parts.map((p) => p.text).join(''), 'El Café 🍌 es');
  assert.deepEqual(parts.filter((p) => p.match).map((p) => p.text), ['Café']);
});

test('the snippet shows the match', () => {
  const body = `${'word '.repeat(200)}target ${'tail '.repeat(200)}`;
  const text = snippet(post('x', 'T', { summary: 'S', body }), ['target']);
  assert.match(text, /^….*target.*…$/);
  assert.ok(text.length < 200);
  assert.equal(snippet(post('x', 'target', { summary: 'S', body }), ['target']), 'S');
});
