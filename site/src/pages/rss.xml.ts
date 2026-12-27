import type { APIRoute } from 'astro';
import { newestFirst, postPath } from '../utils/posts';
import { escapeXml } from '../utils/escapeXml';

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => escapeXml(new URL(path, site).href);
  const home = import.meta.env.BASE_URL;
  const items = newestFirst.map(
    (post) => `<item>
<title>${escapeXml(post.title)}</title>
<link>${url(postPath(post))}</link>
<guid>${url(postPath(post))}</guid>
<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>
<description>${escapeXml(post.description)}</description>
</item>`,
  );
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>Mister Funable Field Notes</title>
<link>${url(home)}</link>
<atom:link href="${url(`${home}rss.xml`)}" rel="self" type="application/rss+xml"/>
<description>Notes on hardware, automation, and creative rabbit holes.</description>
<language>en</language>
${items.join('\n')}
</channel></rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml' } });
};
