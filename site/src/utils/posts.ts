import { postsIndex, type PostSummary } from '../data/posts';
import images from '../data/images.json';

interface ImageInfo {
  width: number;
  height: number;
  animated: boolean;
  resized: { src: string; width: number }[];
}

const base = import.meta.env.BASE_URL;

/** Two early posts share a number with another, so the date decides. */
export const newestFirst = [...postsIndex].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

export const postPath = (post: Pick<PostSummary, 'permalink'>) => `${base}posts/${post.permalink}/`;

export const searchPath = (query: string) => `${base}?q=${encodeURIComponent(query)}`;

export const tagLabel = (tag: string) => tag.replaceAll('-', ' ');

export const imageInfo = (src: string | null) =>
  src ? (images as Record<string, ImageInfo>)[src] : undefined;
