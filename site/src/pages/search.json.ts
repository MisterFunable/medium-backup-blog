import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

const plain = (markdown: string) =>
  markdown
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<iframe[\s\S]*?<\/iframe>/g, ' ')
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, '')
    .replace(/```\w*|[*`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The text of every post, fetched by the home page on the first search. */
export const GET: APIRoute = async () => {
  const posts = await getCollection('posts');
  const text = Object.fromEntries(posts.map((post) => [post.data.permalink, plain(post.body ?? '')]));
  return new Response(JSON.stringify(text), { headers: { 'Content-Type': 'application/json' } });
};
