import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string().max(320),
    permalink: z.string(),
    order: z.number().nonnegative(),
    publishedAt: z.string(),
    readingTime: z.number().min(1),
    heroImage: z.string().nullable(),
    sourceUrl: z.url({ protocol: /^https$/ }),
    tags: z.array(z.string()).default([]),
  }),
});

export const collections = { posts };
