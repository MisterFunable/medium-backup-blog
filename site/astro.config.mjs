import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import tailwindcss from '@tailwindcss/vite';
import { rehypeMediumPost } from './scripts/markdownPlugin.mjs';

export default defineConfig({
  site: 'https://misterfunable.github.io',
  base: '/medium-backup-blog/',
  trailingSlash: 'always',
  // Files instead of inline code, so the Content-Security-Policy in
  // Layout.astro can refuse every inline script.
  build: { inlineStylesheets: 'never' },
  markdown: {
    processor: unified({ rehypePlugins: [rehypeMediumPost] }),
  },
  vite: {
    plugins: [tailwindcss()],
    build: { assetsInlineLimit: 0 },
  },
});
