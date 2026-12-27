"""
Export Medium posts to Markdown files, with chronological prefixes and local
image mirroring. Posts already in the output directory are left alone.

Usage:
  pip install -r requirements.txt
  python fetch_medium_posts.py --download-images --prepend-order

The default source is the public RSS feed: no key, but only the newest ten
posts. For a full export use --source api (medium-api and a RAPIDAPI_KEY).
"""

from __future__ import annotations

import argparse
import mimetypes
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Iterable, Set
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen
from xml.etree import ElementTree


INVALID_FILENAME_CHARS = r'[\\/*?:"<>|]'
SOURCE_LINE_PATTERN = re.compile(r"<!--\s*Source:\s*(.*?)\s*-->")
# Medium puts the caption in the alt text, and a caption can hold links:
# ![Photo by [Ana](https://ana.test)](https://miro.medium.com/a.png)
IMAGE_PATTERN = re.compile(
    r"!\[(?P<alt>(?:[^\[\]]|\[[^\[\]]*\])*)\]\((?P<url>[^)\s]+)(?:\s+\"[^\"]*\")?\)"
)
# What the exporter wrote when it took the caption's link for the image: the
# linked page saved as img-NN.html, and the picture left on Medium's servers.
MISREAD_IMAGE_PATTERN = re.compile(
    r"<!-- Image Source: (?P<link>\S+)(?: \| Local: (?P<local>\S+))? -->\n"
    r"(?P<image>!\[[^\[\]\n]*\[[^\n]*\]\(https?://[^)\s]+\))"
)
IMAGE_EXTENSIONS = {".jpg", ".png", ".webp", ".gif", ".avif"}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Download Medium posts for a user and save them as Markdown files."
    )
    parser.add_argument(
        "--username",
        default="funable",
        help="Medium username to export posts for (default: %(default)s).",
    )
    parser.add_argument(
        "--source",
        choices=("rss", "api"),
        default="rss",
        help="rss: newest ten posts, no key. api: every post, needs RAPIDAPI_KEY (default: %(default)s).",
    )
    parser.add_argument(
        "--out-dir",
        default="exports/medium_posts",
        help="Directory where Markdown files should be written (default: %(default)s).",
    )
    parser.add_argument(
        "--prepend-order",
        action="store_true",
        help="Prefix filenames with chronological order indexes (oldest → newest).",
    )
    parser.add_argument(
        "--download-images",
        action="store_true",
        help="Download every image referenced in the markdown body.",
    )
    parser.add_argument(
        "--repair-images",
        action="store_true",
        help="Mirror images that earlier exports left on Medium, then exit.",
    )
    parser.add_argument(
        "--images-dir",
        help="Directory to store downloaded images (defaults to <out-dir>/images).",
    )
    return parser


@dataclass
class Post:
    article_id: str
    title: str
    url: str
    published_at: datetime
    markdown: str
    tags: list[str] = field(default_factory=list)


def html_to_markdown(html: str) -> str:
    from bs4 import BeautifulSoup
    from markdownify import markdownify

    soup = BeautifulSoup(html, "html.parser")
    # Medium's read counter, not a picture.
    for img in soup.select('img[src*="medium.com/_/stat"]'):
        img.decompose()
    # An embed is an iframe whose own address is in its query string.
    for frame in soup.find_all("iframe"):
        src = frame.get("src", "")
        target = parse_qs(urlparse(src).query).get("url", [src])[0]
        link = soup.new_tag("a", href=target)
        link.string = target
        paragraph = soup.new_tag("p")
        paragraph.append(link)
        frame.replace_with(paragraph)
    for caption in soup.find_all("figcaption"):
        caption.name = "p"
    text = markdownify(str(soup), heading_style="ATX", bullets="-")
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def fetch_rss_posts(username: str) -> list[Post]:
    url = f"https://medium.com/feed/@{username}"
    request = Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urlopen(request, timeout=45) as response:
            return parse_rss(response.read())
    except (HTTPError, URLError, ElementTree.ParseError) as exc:
        sys.exit(f"Could not read {url}: {exc}. Was the Medium username changed?")


def parse_rss(xml: bytes) -> list[Post]:
    posts = []
    for item in ElementTree.fromstring(xml).iter("item"):
        html = item.findtext("{http://purl.org/rss/1.0/modules/content/}encoded")
        if not html:
            continue
        title = (item.findtext("title") or "").strip()
        posts.append(
            Post(
                article_id=(item.findtext("guid") or "").rstrip("/").split("/")[-1],
                title=title,
                url=(item.findtext("link") or "").split("?")[0],
                published_at=parsedate_to_datetime(item.findtext("pubDate"))
                .astimezone(timezone.utc)
                .replace(tzinfo=None),
                tags=[c.text for c in item.findall("category") if c.text],
                markdown=f"# {title}\n\n{html_to_markdown(html)}",
            )
        )
    return posts


def fetch_api_posts(username: str) -> list:
    api_key = os.getenv("RAPIDAPI_KEY")
    if not api_key:
        sys.exit("RAPIDAPI_KEY not found in environment.")
    try:
        from medium_api import Medium
    except ImportError:
        sys.exit("medium-api is required. Install it with `pip install medium-api`.")
    user = Medium(api_key).user(username=username)
    user.fetch_articles(markdown=True)
    return list(user.articles or [])


def next_order(out_dir: Path) -> int:
    """The number after the highest one used. Numbering by position in the
    fetched list reused numbers, and with them another post's image folder."""
    names = [p.name for p in out_dir.glob("*.md")]
    used = [int(m.group(1)) for name in names if (m := re.match(r"(\d+) - ", name))]
    used += [int(p.name) for p in (out_dir / "images").glob("*") if p.name.isdigit()]
    return max(used, default=0) + 1


def sanitize_title(title: str, fallback: str) -> str:
    """Remove filesystem-hostile characters but otherwise keep the original title."""
    cleaned = re.sub(INVALID_FILENAME_CHARS, "", title).strip()
    cleaned = re.sub(r"\s+", " ", cleaned.replace("\n", " "))
    return cleaned or fallback


def sanitize_folder_component(text: str, fallback: str) -> str:
    cleaned = re.sub(INVALID_FILENAME_CHARS, "", text).strip().replace(" ", "_")
    return cleaned or fallback


def ensure_unique(name: str, seen: Set[str]) -> str:
    candidate = name
    idx = 2
    while candidate.lower() in seen:
        candidate = f"{name} ({idx})"
        idx += 1
    seen.add(candidate.lower())
    return candidate


def extract_article_id_from_url(url: str | None) -> str | None:
    if not url:
        return None
    parsed = urlparse(url.strip())
    path = parsed.path.strip("/")
    if not path:
        return None
    slug = path.split("/")[-1]
    candidate = slug.split("-")[-1]
    candidate = candidate.strip()
    return candidate if candidate and candidate.isalnum() else None


def collect_existing_article_ids(out_dir: Path) -> Set[str]:
    ids: Set[str] = set()
    if not out_dir.exists():
        return ids

    for md_file in out_dir.glob("*.md"):
        try:
            with md_file.open("r", encoding="utf-8") as handle:
                for _ in range(5):
                    line = handle.readline()
                    if not line:
                        break
                    match = SOURCE_LINE_PATTERN.search(line)
                    if match:
                        article_id = extract_article_id_from_url(match.group(1))
                        if article_id:
                            ids.add(article_id.lower())
                        break
        except OSError:
            continue

    return ids


def upgrade_medium_image_url(url: str) -> str:
    if "miro.medium.com" not in url and "cdn-images-1.medium.com" not in url:
        return url

    upgraded = re.sub(r"resize:[^/]+", "resize:fit:2400", url)
    upgraded = re.sub(r"max/\d+", "max/2400", upgraded)
    return upgraded


def determine_extension(url: str, content_type: str | None) -> str:
    parsed = urlparse(url)
    suffix = Path(parsed.path).suffix.lower()
    if suffix in {".jpg", ".jpeg", ".png", ".webp", ".gif"}:
        return ".jpg" if suffix == ".jpeg" else suffix

    if content_type:
        guessed = mimetypes.guess_extension(content_type.split(";")[0].strip())
        if guessed:
            if guessed == ".jpe":
                return ".jpg"
            return guessed

    return ".jpg"


def download_image(url: str, dest_dir: Path, base_name: str) -> Path | None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    req = Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urlopen(req, timeout=45) as response:
            data = response.read()
            content_type = response.headers.get("Content-Type")
    except (HTTPError, URLError) as exc:
        print(f"[warn] Failed to download image {url}: {exc}", file=sys.stderr)
        return None

    extension = determine_extension(url, content_type)
    # These files are published on the blog, so a web page or an SVG, which can
    # both carry scripts, must never be saved as a picture.
    kind = (content_type or "").split(";")[0].strip().lower()
    if extension not in IMAGE_EXTENSIONS or not (
        kind in {"", "application/octet-stream"}
        or (kind.startswith("image/") and "svg" not in kind)
    ):
        print(f"[warn] Not a picture ({kind}): {url}", file=sys.stderr)
        return None

    dest_path = dest_dir / f"{base_name}{extension}"
    dest_path.write_bytes(data)
    return dest_path


def process_markdown_images(
    markdown_text: str,
    download_images: bool,
    article_images_dir: Path | None,
    markdown_dir: Path,
    first_image: int = 1,
) -> str:
    if not download_images or article_images_dir is None:
        return markdown_text

    cache: dict[str, str] = {}
    image_counter = first_image

    def replacement(match: re.Match[str]) -> str:
        nonlocal image_counter
        alt = match.group("alt")
        raw_url = match.group("url").strip()
        if not raw_url.startswith(("http://", "https://")):
            return match.group(0)  # already local
        remote_url = upgrade_medium_image_url(raw_url)
        display_target = remote_url
        comment = f"<!-- Image Source: {remote_url}"

        local_rel = cache.get(remote_url)
        if local_rel is None:
            base_name = f"img-{image_counter:02d}"
            downloaded_path = download_image(remote_url, article_images_dir, base_name)
            if downloaded_path:
                rel_path = os.path.relpath(downloaded_path, start=markdown_dir).replace(
                    os.sep, "/"
                )
                cache[remote_url] = rel_path
                local_rel = rel_path
                image_counter += 1

        if local_rel:
            display_target = local_rel
            comment += f" | Local: {local_rel}"

        comment += " -->"
        return f"{comment}\n![{alt}]({display_target})"

    return IMAGE_PATTERN.sub(replacement, markdown_text)


def repair_images(out_dir: Path, images_dir: Path) -> int:
    """Mirror the pictures that captions with links kept out of the backup."""
    repaired = 0
    for md_file in sorted(out_dir.glob("*.md")):
        text = md_file.read_text(encoding="utf-8")
        order = re.match(r"(\d+) - ", md_file.name)
        if not order or not MISREAD_IMAGE_PATTERN.search(text):
            continue
        folder = images_dir / order.group(1)
        used = [
            int(m.group(1))
            for path in folder.glob("img-*")
            if (m := re.match(r"img-(\d+)", path.name))
        ]
        pages: Set[str] = set()

        def restore(match: re.Match[str]) -> str:
            nonlocal repaired
            image, local = match.group("image"), match.group("local")
            if local:
                pages.add(local)
                image = image.replace(f"({local})", f"({match.group('link')})")
            fixed = process_markdown_images(
                image,
                download_images=True,
                article_images_dir=folder,
                markdown_dir=out_dir,
                first_image=max(used, default=0) + 1,
            )
            if "| Local: " not in fixed:
                return match.group(0)
            used.append(max(used, default=0) + 1)
            repaired += 1
            return fixed

        fixed_text = MISREAD_IMAGE_PATTERN.sub(restore, text)
        md_file.write_text(fixed_text, encoding="utf-8")
        for page in pages:
            path = out_dir / page
            if page.endswith(".html") and page not in fixed_text and path.exists():
                path.unlink()
    return repaired


def build_markdown_payload(
    article,
    download_images: bool,
    out_dir: Path,
    images_dir: Path,
    folder_label: str,
) -> str:
    """Combine the exported markdown with metadata and optional local asset refs."""
    source_url = article.url or f"https://medium.com/p/{article.article_id}"
    metadata_lines = [f"<!-- Source: {source_url} -->"]
    if article.published_at:
        metadata_lines.append(f"<!-- Published: {article.published_at.isoformat()} -->")
    if article.tags:
        metadata_lines.append(f"<!-- Tags: {', '.join(article.tags)} -->")
    metadata_lines.append("")  # blank line before actual markdown

    raw_body = (article.markdown or "").strip()
    body = raw_body if raw_body else f"# {article.title or 'Untitled'}\n"

    body = process_markdown_images(
        body,
        download_images=download_images,
        article_images_dir=(images_dir / folder_label) if download_images else None,
        markdown_dir=out_dir,
    )

    return "\n".join(metadata_lines) + body + ("\n" if not body.endswith("\n") else "")


def export_articles(
    ordered_articles,
    out_dir: Path,
    existing_ids: Set[str],
    *,
    prepend_order: bool,
    order_width: int,
    download_images: bool,
    images_dir: Path,
) -> tuple[int, int, Iterable[tuple[int, str, Path]]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    seen_names: Set[str] = {path.stem.lower() for path in out_dir.glob("*.md")}
    saved_paths = []
    skipped = 0

    idx = next_order(out_dir) - 1
    for article in ordered_articles:
        if article.article_id and article.article_id.lower() in existing_ids:
            skipped += 1
            continue

        idx += 1
        title = article.title or f"Untitled {article.article_id}"
        sanitized = sanitize_title(title, fallback=f"article-{article.article_id or idx}")
        prefix = f"{idx:0{order_width}d}" if prepend_order else ""
        prefixed_name = f"{prefix} - {sanitized}" if prefix else sanitized
        unique_name = ensure_unique(prefixed_name[:120].rstrip(" ."), seen_names)
        destination = out_dir / f"{unique_name}.md"
        folder_label = sanitize_folder_component(
            prefix or sanitized, fallback=f"article-{article.article_id or idx}"
        )
        payload = build_markdown_payload(
            article,
            download_images=download_images,
            out_dir=out_dir,
            images_dir=images_dir,
            folder_label=folder_label,
        )
        destination.write_text(payload, encoding="utf-8")
        saved_paths.append((idx, title, destination))
        if article.article_id:
            existing_ids.add(article.article_id.lower())

    return len(saved_paths), skipped, saved_paths


def main() -> None:
    args = build_parser().parse_args()

    if args.repair_images:
        target = Path(args.out_dir)
        images = Path(args.images_dir) if args.images_dir else target / "images"
        print(f"Mirrored {repair_images(target, images)} images.")
        return

    found = (fetch_rss_posts if args.source == "rss" else fetch_api_posts)(args.username)
    if not found:
        # An account with posts never answers with none: say so instead of
        # reporting a backup that did not happen.
        sys.exit(f"No articles found for {args.username}.")

    out_dir = Path(args.out_dir)
    images_dir = Path(args.images_dir) if args.images_dir else out_dir / "images"
    if args.download_images:
        images_dir.mkdir(parents=True, exist_ok=True)

    articles = sorted(
        found,
        key=lambda art: (
            art.published_at if isinstance(art.published_at, datetime) else datetime.max
        ),
    )
    order_width = 2

    existing_ids = collect_existing_article_ids(out_dir)
    print(
        f"Found {len(articles)} articles for {args.username}. "
        f"{len(existing_ids)} already present in {out_dir}."
    )

    written, skipped, records = export_articles(
        articles,
        out_dir,
        existing_ids,
        prepend_order=args.prepend_order,
        order_width=order_width,
        download_images=args.download_images,
        images_dir=images_dir,
    )

    if written:
        print(f"\nExported {written} new posts to {out_dir}:\n")
        for idx, title, path in records:
            print(f"{idx:02d}. {title} -> {path}")
    else:
        print("\nNo new posts to export.")

    if skipped:
        print(f"\nSkipped {skipped} posts already in {out_dir}.")



if __name__ == "__main__":
    main()
