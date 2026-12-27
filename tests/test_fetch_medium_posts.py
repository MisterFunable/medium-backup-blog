import sys
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
