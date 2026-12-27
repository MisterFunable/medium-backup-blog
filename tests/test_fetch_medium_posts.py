import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_medium_posts as f  # noqa: E402

FEED = b"""<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item>
  <title><![CDATA[A & B: hello]]></title>
  <link>https://funable.medium.com/a-b-hello-0ab68088a6e0?source=rss</link>
  <guid isPermaLink="false">https://medium.com/p/0ab68088a6e0</guid>
  <category><![CDATA[ai]]></category>
  <pubDate>Tue, 09 Jun 2026 04:15:11 GMT</pubDate>
  <content:encoded><![CDATA[<h3>Part</h3><p>Text with <a href="https://x.test">link</a></p>
<img alt="" src="https://cdn-images-1.medium.com/max/1/a.png">
<img src="https://medium.com/_/stat?event=post.clientViewed" width="1" height="1">]]></content:encoded>
</item></channel></rss>"""


class ParseFeed(unittest.TestCase):
    def test_reads_a_post_without_the_tracking_pixel(self):
        (post,) = f.parse_rss(FEED)
        self.assertEqual(post.title, "A & B: hello")
        self.assertIn("0ab68088a6e0", str(vars(post)))
        self.assertIn("[link](https://x.test)", post.markdown)
        self.assertIn("a.png", post.markdown)
        self.assertNotIn("_/stat", post.markdown)


class NextOrder(unittest.TestCase):
    def test_never_reuses_a_number_taken_by_a_file_or_an_image_folder(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            self.assertEqual(f.next_order(out), 1)
            (out / "03 - Post.md").write_text("x")
            self.assertEqual(f.next_order(out), 4)
            (out / "images" / "07").mkdir(parents=True)
            self.assertEqual(f.next_order(out), 8)


class Images(unittest.TestCase):
    CAPTION = 'By [Ana](https://ana.test/x%5B%5D=1)'

    def reply(self, kind, data=b"data"):
        response = mock.MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = data
        response.headers = {"Content-Type": kind}
        return mock.patch.object(f, "urlopen", return_value=response)

    def test_a_link_in_the_caption_is_not_the_image(self):
        with tempfile.TemporaryDirectory() as d, self.reply("image/png") as get:
            out = Path(d)
            text = f.process_markdown_images(
                f"![{self.CAPTION}](https://miro.medium.com/a.png)", True, out / "images/01", out
            )
            self.assertEqual(get.call_args.args[0].full_url, "https://miro.medium.com/a.png")
            self.assertIn(f"![{self.CAPTION}](images/01/img-01.png)", text)

    def test_a_web_page_is_never_saved_as_a_picture(self):
        for kind in ("text/html; charset=utf-8", "image/svg+xml"):
            with tempfile.TemporaryDirectory() as d, self.reply(kind):
                self.assertIsNone(f.download_image("https://x.test/a.png", Path(d), "img-01"))
                self.assertEqual(list(Path(d).iterdir()), [])

    def test_repair_replaces_the_saved_page_with_the_picture(self):
        with tempfile.TemporaryDirectory() as d, self.reply("image/png"):
            out = Path(d)
            folder = out / "images" / "07"
            folder.mkdir(parents=True)
            (folder / "img-01.html").write_text("page")
            post = out / "07 - Post.md"
            post.write_text(
                "<!-- Image Source: https://ana.test | Local: images/07/img-01.html -->\n"
                "![By [Ana](images/07/img-01.html)](https://miro.medium.com/a.png)\n"
            )
            self.assertEqual(f.repair_images(out, out / "images"), 1)
            self.assertIn("![By [Ana](https://ana.test)](images/07/img-02.png)", post.read_text())
            self.assertEqual([p.name for p in folder.iterdir()], ["img-02.png"])
            self.assertEqual(f.repair_images(out, out / "images"), 0)


if __name__ == "__main__":
    unittest.main()
