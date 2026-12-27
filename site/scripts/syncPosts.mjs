import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SITE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXPORT_ROOT = path.resolve(SITE_ROOT, '../exports/medium_posts');
const POSTS_DIR = path.resolve(SITE_ROOT, 'src/content/posts');
const MEDIA_DEST = path.resolve(SITE_ROOT, 'public/medium-assets');
const MANIFEST_PATH = path.resolve(SITE_ROOT, 'src/data/posts.ts');
// Built from the pictures on every sync and not committed.
const RESIZED_DIR = path.resolve(SITE_ROOT, 'public/medium-img');
const IMAGES_PATH = path.resolve(SITE_ROOT, 'src/data/images.json');
const IMAGE_WIDTHS = [800, 1600];
const BASE_PATH = '/medium-backup-blog/';

const COMMENT_REGEX = /<!--([\s\S]*?)-->/g;
// The alt text holds Medium's caption, which can itself contain links.
const IMAGE_MARKDOWN_SOURCE = String.raw`!\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\((images\/(\d{2})\/([^)]+))\)`;
const PICTURE_FILE = /\.(png|jpe?g|gif|webp|avif)$/i;
const createImageRegex = () => new RegExp(IMAGE_MARKDOWN_SOURCE, 'g');

const ensureDir = (dir) => fs.mkdir(dir, { recursive: true });

const cleanDir = async (dir) => {
  await fs.rm(dir, { recursive: true, force: true });
  await ensureDir(dir);
};

const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/['"“”‘’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const yamlString = (value) => JSON.stringify(value ?? '').replace(/\\n/g, '\\n');

const plainText = (markdown) =>
  markdown
    .replace(COMMENT_REGEX, '')
    .replace(createImageRegex(), '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/\\([_*`[\]#.-])/g, '$1')
    .replace(/[*`]+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

const plainExcerpt = (markdown, limit = 180) => {
  const text = plainText(markdown.replace(/```[\s\S]*?```/g, '').replace(/^#{1,6} .*$/gm, ''));
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '')}…`;
};

// The page prints the title itself, so the copy in the body comes out. File
// names lose characters such as "/" and ":", so the heading is the better title.
const splitTitle = (markdown, fallback) => {
  const match = markdown.match(/^# +(.+)$/m);
  const before = match ? markdown.slice(0, match.index).replace(COMMENT_REGEX, '').trim() : '';
  if (!match || before) return { title: fallback, body: markdown };
  return {
    title: plainText(match[1]) || fallback,
    body: markdown.slice(0, match.index) + markdown.slice(match.index + match[0].length),
  };
};

const toReadingTime = (markdown) => {
  const words = markdown
    .replace(COMMENT_REGEX, '')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
};

const parseFilename = (filename) => {
  const match = filename.match(/^(\d+)\s*-\s*(.+)\.md$/i);
  if (!match) {
    return { order: 999, slug: slugify(filename.replace('.md', '')), label: filename.replace('.md', '') };
  }
  const order = Number(match[1]);
  const label = match[2];
  return { order, slug: slugify(label), label };
};

const extractMetadata = (markdown) => {
  const sourceMatch = markdown.match(/<!--\s*Source:\s*(.*?)\s*-->/);
  const publishedMatch = markdown.match(/<!--\s*Published:\s*(.*?)\s*-->/);
  const tagsMatch = markdown.match(/<!--\s*Tags:\s*(.*?)\s*-->/);
  const imageRegex = createImageRegex();
  const firstImageMatch = imageRegex.exec(markdown);

  const sourceUrl = sourceMatch ? sourceMatch[1].trim() : '';
  const publishedAtRaw = publishedMatch ? publishedMatch[1].trim() : '';
  // Medium's times are UTC, written without a zone. Read as local time they
  // moved with the machine, so every run rewrote every post.
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(publishedAtRaw);
  const publishedAt = new Date(zoned || !publishedAtRaw ? publishedAtRaw : `${publishedAtRaw}Z`);
  const heroImageRelative = firstImageMatch ? firstImageMatch[2].replace(/^images\//, '') : null;
  const tags = tagsMatch
    ? tagsMatch[1].split(',').map((t) => t.trim()).filter(Boolean)
    : [];

  return {
    sourceUrl,
    publishedAt: Number.isNaN(publishedAt.getTime()) ? null : publishedAt,
    heroImageRelative,
    tags,
  };
};

const rewriteMarkdownImages = async (markdown) => {
  const copies = new Set();
  const matches = [];
  const regex = createImageRegex();
  const replaced = markdown.replace(regex, (whole, alt, relPath, folderNum, _file, offset) => {
    const cleaned = relPath.replace(/^images\//, '');
    matches.push({ folderNum });
    const image = `![${plainText(alt)}](${BASE_PATH}medium-assets/${cleaned})`;
    const end = offset + whole.length;
    const ownLine =
      (offset === 0 || markdown[offset - 1] === '\n') &&
      (end === markdown.length || markdown[end] === '\n');
    // The marker tells markdownPlugin.mjs that the next paragraph is a caption.
    return alt.trim() && ownLine
      ? `${image}\n\n<!-- caption -->\n\n${alt.trim()}\n`
      : image;
  });

  for (const { folderNum } of matches) {
    if (copies.has(folderNum)) continue;
    const srcDir = path.join(EXPORT_ROOT, 'images', folderNum);
    const destDir = path.join(MEDIA_DEST, folderNum);
    await ensureDir(path.dirname(destDir));
    try {
      // Pictures only: anything else here would be served from the blog's address.
      await fs.cp(srcDir, destDir, {
        recursive: true,
        filter: async (src) => PICTURE_FILE.test(src) || (await fs.stat(src)).isDirectory(),
      });
      copies.add(folderNum);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  return replaced.replace(/(Local:\s*)(images\/(\d{2})\/[^\s]+)(\s*-->)/g, (_m, prefix, rel, _folder, suffix) => {
    const newPath = `${BASE_PATH}medium-assets/${rel.replace(/^images\//, '')}`;
    return `${prefix}${newPath}${suffix}`;
  });
};

const buildFrontmatter = (data) => {
  const tagsYaml = data.tags.length
    ? `\ntags:\n${data.tags.map((t) => `  - ${yamlString(t)}`).join('\n')}`
    : '\ntags: []';
  const lines = [
    '---',
    `title: ${yamlString(data.title)}`,
    `description: ${yamlString(data.description)}`,
    `permalink: ${yamlString(data.slug)}`,
    `order: ${data.order}`,
    `publishedAt: ${yamlString(data.publishedAt)}`,
    `readingTime: ${data.readingTime}`,
    `heroImage: ${yamlString(data.heroImage || '')}`,
    `sourceUrl: ${yamlString(data.sourceUrl)}`,
    tagsYaml,
    '---',
    '',
  ];
  return lines.join('\n');
};

const resizeImages = async () => {
  await ensureDir(RESIZED_DIR);
  const files = (await fs.readdir(MEDIA_DEST, { recursive: true })).filter((f) => PICTURE_FILE.test(f));
  const images = {};
  const wanted = new Set();
  const queue = [...files];

  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const source = path.join(EXPORT_ROOT, 'images', file);
      const { autoOrient, pages } = await sharp(source).metadata();
      const { width, height } = autoOrient;
      const { mtimeMs } = await fs.stat(source);
      const stem = file.replace(/\.[^.]+$/, '');
      const resized = [];
      for (const w of new Set(IMAGE_WIDTHS.map((max) => Math.min(max, width)))) {
        const name = `${stem}-${w}.webp`;
        const target = path.join(RESIZED_DIR, name);
        wanted.add(name);
        resized.push({ src: `${BASE_PATH}medium-img/${name}`, width: w });
        const made = await fs.stat(target).catch(() => null);
        if (made && made.mtimeMs >= mtimeMs) continue;
        await ensureDir(path.dirname(target));
        await sharp(source).rotate().resize({ width: w }).webp({ quality: 80 }).toFile(target);
      }
      images[`${BASE_PATH}medium-assets/${file}`] = { width, height, animated: (pages ?? 1) > 1, resized };
    }
  };
  const workers = Math.max(1, Math.min(6, os.availableParallelism() - 1));
  await Promise.all(Array.from({ length: workers }, worker));

  for (const file of await fs.readdir(RESIZED_DIR, { recursive: true })) {
    if (file.endsWith('.webp') && !wanted.has(file)) await fs.rm(path.join(RESIZED_DIR, file));
  }
  await fs.writeFile(IMAGES_PATH, `${JSON.stringify(images, null, 1)}\n`, 'utf-8');
  return files.length;
};

async function main() {
  const entries = [];

  await cleanDir(POSTS_DIR);
  await cleanDir(MEDIA_DEST);

  const files = (await fs.readdir(EXPORT_ROOT)).filter((file) => file.endsWith('.md')).sort();

  for (const file of files) {
    const sourcePath = path.join(EXPORT_ROOT, file);
    const raw = await fs.readFile(sourcePath, 'utf-8');

    const { order, slug, label } = parseFilename(file);
    const { sourceUrl, publishedAt, heroImageRelative, tags } = extractMetadata(raw);
    const { title, body } = splitTitle(raw, label);
    const rewrittenMarkdown = await rewriteMarkdownImages(body);

    const description = plainExcerpt(body);
    const readingTime = toReadingTime(body);
    const heroImage = heroImageRelative ? `${BASE_PATH}medium-assets/${heroImageRelative}` : null;

    const frontmatter = buildFrontmatter({
      title,
      description,
      slug,
      order,
      publishedAt: publishedAt ? publishedAt.toISOString() : '',
      readingTime,
      heroImage,
      sourceUrl,
      tags,
    });

    const destFilename = `${String(order).padStart(2, '0')}-${slug}.md`;
    await fs.writeFile(path.join(POSTS_DIR, destFilename), frontmatter + rewrittenMarkdown, 'utf-8');

    entries.push({
      order,
      permalink: slug,
      title,
      description,
      heroImage,
      publishedAt: publishedAt ? publishedAt.toISOString() : '',
      readingTime,
      sourceUrl,
      tags,
    });
  }

  const sorted = entries.sort((a, b) => a.order - b.order);
  const manifest = `export type PostSummary = {
  order: number;
  permalink: string;
  title: string;
  description: string;
  heroImage: string | null;
  publishedAt: string;
  readingTime: number;
  sourceUrl: string;
  tags: string[];
};

export const postsIndex: PostSummary[] = ${JSON.stringify(sorted, null, 2)};`;

  await ensureDir(path.dirname(MANIFEST_PATH));
  await fs.writeFile(MANIFEST_PATH, manifest, 'utf-8');

  console.log(`Resized ${await resizeImages()} pictures`);
  console.log(`Synced ${sorted.length} posts into ${POSTS_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

