import { readFileSync } from 'node:fs';

const IMAGES = new URL('../src/data/images.json', import.meta.url);
const POST_WIDTH = '(min-width: 928px) 896px, calc(100vw - 32px)';

const isBlank = (node) => node.type === 'text' && !node.value.trim();
const isElement = (node, name) => node?.type === 'element' && node.tagName === name;

const link = (href) => ({
  type: 'element',
  tagName: 'p',
  properties: {},
  children: [{ type: 'element', tagName: 'a', properties: { href }, children: [{ type: 'text', value: href }] }],
});

/** An embed becomes a link to what it embeds, as the exporter does. */
const embedTarget = (html) => {
  const src = html.match(/^\s*<iframe\b[^>]*?\ssrc="([^"]+)"/i)?.[1]?.replaceAll('&amp;', '&');
  if (!src) return null;
  try {
    const url = new URL(src);
    const target = new URL(url.searchParams.get('url') ?? url);
    return target.protocol === 'https:' ? target.href : null;
  } catch {
    return null;
  }
};

/**
 * Posts are text from Medium, so HTML inside them is never markup: a post that
 * mentions <script> would otherwise run it. Comments go, embeds become links
 * and everything else is printed as written.
 */
const cleanHtml = (node) => {
  if (/^\s*<!--\s*caption\s*-->\s*$/.test(node.value)) return [{ type: 'caption-marker' }];
  const text = node.value.replace(/<!--[\s\S]*?-->/g, '');
  if (!text.trim()) return [];
  const target = embedTarget(text);
  if (target) return [link(target)];
  if (/^\s*<br\s*\/?>\s*$/i.test(text)) return [{ type: 'element', tagName: 'br', properties: {}, children: [] }];
  // The closing half of an embed arrives as its own node.
  if (/^\s*<\/iframe>\s*$/i.test(text)) return [];
  return [{ type: 'text', value: text }];
};

const buildImage = (node, images, position) => {
  const { src, alt = '' } = node.properties;
  const info = images[src];
  const properties = {
    src,
    alt,
    decoding: 'async',
    loading: position === 0 ? 'eager' : 'lazy',
    ...(position === 0 && { fetchpriority: 'high' }),
  };
  if (!info) return { ...node, properties };
  Object.assign(properties, { width: info.width, height: info.height });
  // A resized GIF would lose its animation.
  if (info.animated) return { ...node, properties };
  properties.src = info.resized.at(-1).src;
  properties.srcset = info.resized.map((r) => `${r.src} ${r.width}w`).join(', ');
  properties.sizes = POST_WIDTH;
  return {
    type: 'element',
    tagName: 'a',
    properties: { href: src, className: ['full-image'], ariaLabel: alt ? `Full size: ${alt}` : 'Open full-size picture' },
    children: [{ ...node, properties }],
  };
};

export function rehypeMediumPost() {
  return (tree) => {
    const images = JSON.parse(readFileSync(IMAGES, 'utf-8'));
    let seen = 0;

    const visit = (parent, insideLink) => {
      parent.children = parent.children.flatMap((child) => {
        if (child.type === 'raw') return cleanHtml(child);
        if (isElement(child, 'img')) {
          const image = buildImage(child, images, seen);
          seen += 1;
          return [insideLink && isElement(image, 'a') ? image.children[0] : image];
        }
        if (child.children && !isElement(child, 'pre')) visit(child, insideLink || isElement(child, 'a'));
        return [child];
      });
    };
    visit(tree, false);

    // [paragraph with the picture] [marker] [caption] becomes one figure.
    const out = [];
    const rest = [...tree.children];
    while (rest.length) {
      const node = rest.shift();
      if (node.type !== 'caption-marker') {
        out.push(node);
        continue;
      }
      while (rest.length && isBlank(rest[0])) rest.shift();
      while (out.length && isBlank(out.at(-1))) out.pop();
      const caption = rest.shift();
      const picture = out.pop();
      if (!isElement(picture, 'p') || !isElement(caption, 'p')) {
        out.push(...[picture, caption].filter(Boolean));
        continue;
      }
      out.push({
        type: 'element',
        tagName: 'figure',
        properties: {},
        children: [...picture.children, { ...caption, tagName: 'figcaption' }],
      });
    }
    tree.children = out;
  };
}
