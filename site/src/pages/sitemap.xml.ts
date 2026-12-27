import type { APIRoute } from 'astro';
import { newestFirst, postPath } from '../utils/posts';
import { escapeXml } from '../utils/escapeXml';

export const GET: APIRoute = ({ site }) => {
  const paths = [import.meta.env.BASE_URL, ...newestFirst.map(postPath)];
  const urls = paths.map((path) => `<url><loc>${escapeXml(new URL(path, site).href)}</loc></url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
};
