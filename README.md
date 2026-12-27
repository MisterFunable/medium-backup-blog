# Mister Funable Field Notes

Static Astro + Tailwind site that mirrors Mister Funable's Medium exports (markdown + images) into `site/`, then deploys to GitHub Pages. The sync pipeline guarantees local copies of every post, predictable URLs, and a posts manifest for the landing page hero/feed.

## Repository Layout

```
.
├── AGENTS.md                  # Engineering playbook for GPT collaborators
├── exports/medium_posts/      # Source markdown + images (read-only inputs)
├── fetch_medium_posts.py      # Medium feed exporter that populates exports/
├── site/                      # Astro project (actual website)
│   ├── scripts/syncPosts.mjs  # Copies markdown/images into src/
│   ├── src/content/posts/     # Generated copies with frontmatter
│   ├── src/data/posts.ts      # Generated post manifest (landing page data)
│   ├── public/medium-assets/  # Copied image folders
│   └── README.md              # Site-specific notes
└── .tool-versions             # Node version pin
```

> Never edit files under `exports/medium_posts/` manually. Re-run the exporter (`fetch_medium_posts.py`) if you need new content.

## Prerequisites

- Node.js 24 (install via `asdf install` to honor `.tool-versions`)
- Python 3.10+ (`make install-python`). No API key needed: new posts come from the public Medium feed.
- GitHub repository (`github.com/MisterFunable/medium-backup-blog`)

## Workflow

1. **Install dependencies**
   ```bash
   cd site
   npm install
   ```

2. **Sync Medium posts**
   ```bash
   npm run sync:posts
   ```
   This script:
   - Copies every `NN - title.md` file into `site/src/content/posts`
   - Injects frontmatter (title, description/excerpt, order, reading time, hero image, source URL)
   - Copies `images/NN/` folders into `site/public/medium-assets/NN`
   - Builds `site/src/data/posts.ts` for the post list, feed and sitemap
   - Makes smaller WebP copies of every picture in `site/public/medium-img` (not committed; the first run takes about 30 seconds)

3. **Develop locally**
   ```bash
   npm run dev
   ```
   Starts Astro on `http://localhost:4321`. Tailwind hot reload is already configured.

4. **Build + preview**
   ```bash
   npm run build
   npm run preview
   ```
   `build` automatically re-runs `sync:posts`. The static output lands in `site/dist`.

## Deploying to GitHub Pages

1. **Commit & push**  
   - Commit the entire repo (including `site/` and top-level configs).  
   - Push to `main` on GitHub (`https://github.com/MisterFunable/medium-backup-blog`).

2. **Workflows** (already in `.github/workflows/`)
   - `deploy.yml` builds and deploys on every push to `main`.
   - `sync-posts.yml` runs weekly: it fetches new posts, commits them and deploys.
   - GitHub switches scheduled workflows off after 60 days without repository activity. The sync re-enables itself on each run; if it is ever off, turn it back on in the Actions tab.

3. **Enable Pages**  
   - In the GitHub repo: **Settings → Pages → Build and deployment → GitHub Actions**.
   - After the first successful workflow run, GitHub provides the Pages URL.

4. **Custom domains / subpaths**  
   - If hosting at `https://<user>.github.io/blog`, set `site` and `base` inside `site/astro.config.mjs`.

## Updating Content

1. Fetch new posts from Medium:
   ```bash
   make fetch
   # or: python fetch_medium_posts.py --download-images --prepend-order
   ```
2. Sync to Astro:
   ```bash
   make sync
   # or: cd site && npm run sync:posts
   ```
3. Commit the regenerated files in `site/`.
4. Push to `main` → GitHub Actions redeploys automatically.

The feed only carries the 10 newest posts. To import older ones, use the paid API instead:
`pip install medium-api`, set `RAPIDAPI_KEY`, then run
`python fetch_medium_posts.py --source api --download-images --prepend-order`.
Posts that are already exported are skipped.

If a post still shows a picture from Medium's servers, mirror it with
`python fetch_medium_posts.py --repair-images`.

## Useful Commands

| Command                 | Description                                               |
| ----------------------- | --------------------------------------------------------- |
| `npm run sync:posts`    | Rebuilds markdown copies, images, and manifest.           |
| `npm run dev`           | Local dev server with live refresh.                       |
| `npm run build`         | Production build (includes sync step).                    |
| `npm run preview`       | Serves `dist/` locally.                                   |
| `npm run check`         | Runs `astro check` to validate types + content schema.    |
| `npm test`              | Tests search and the handling of HTML inside posts.       |

Need more details? See `site/README.md` for additional context, or update `AGENTS.md` whenever the stack/process changes so future collaborators stay aligned. Happy publishing! 🎉

