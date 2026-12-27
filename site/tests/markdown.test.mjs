import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from '@astrojs/markdown-remark';
import { rehypeMediumPost } from '../scripts/markdownPlugin.mjs';

const renderer = await unified({ rehypePlugins: [rehypeMediumPost] }).createRenderer({
  syntaxHighlight: false,
});
const html = async (markdown) => (await renderer.render(markdown)).code;

test('HTML in a post is shown, never run', async () => {
  const out = await html(
    'Use <script>alert(1)</script> and <img src=x onerror=alert(1)>\n\n<script>alert(2)</script>\n\n<svg onload=alert(3)>\n',
  );
  assert.doesNotMatch(out, /<(script|img|svg)/i);
  assert.match(out, /&#x3C;script>alert\(1\)|&lt;script/);
});

test('an embed becomes a link, and only to an https address', async () => {
  const embed = (url) =>
    `<iframe src="https://cdn.embedly.com/widgets/media.html?url=${encodeURIComponent(url)}&amp;x=1" width="1"></iframe>`;
  assert.match(await html(embed('https://www.youtube.com/watch?v=abc')), /<a href="https:\/\/www\.youtube\.com\/watch\?v=abc">/);
  assert.doesNotMatch(await html(embed('javascript:alert(1)')), /<(a|iframe)/);
});

test('a caption joins its picture and keeps its links', async () => {
  const out = await html('![By Ana](https://x.test/a.png)\n\n<!-- caption -->\n\nBy [Ana](https://ana.test)\n\nText');
  assert.match(out, /<figure><img[^>]*alt="By Ana"[^>]*><figcaption>By <a href="https:\/\/ana\.test">Ana<\/a><\/figcaption><\/figure>/);
  assert.match(out, /<p>Text<\/p>/);
});

test('comments do not reach the page', async () => {
  assert.doesNotMatch(await html('<!-- Image Source: x -->\n\nText'), /<!--/);
});
