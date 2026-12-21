"""Layout and rhythm tests, including the screenshot shipped with Companion."""

import unittest
from pathlib import Path

import fitz
import reader


class ReaderTest(unittest.TestCase):
    def test_fingerstyle_example(self):
        path = Path(__file__).resolve().parents[2] / "public/examples/guitar-tab.png"
        score = reader.read(path.read_bytes())
        self.assertEqual(score["bars"], 6)
        self.assertEqual(score["optical"], [1])
        self.assertEqual(len(score["notes"]), 48)
        self.assertEqual({n["bar"] for n in score["notes"]}, set(range(1, 7)))

    def test_vector_pages(self):
        doc = fitz.open()
        for i in range(2):
            page = doc.new_page(width=420, height=270)
            page.insert_text((20, 22), "Drop D   Capo 4   Tempo 94")
            for y in range(100, 151, 10):
                page.draw_line((25, y), (395, y))
            for x in (25, 210, 395):
                page.draw_line((x, 100), (x, 150))
            for x in (66, 250):
                page.insert_text((x, 103), str(12 + i), fontsize=10)
                page.insert_text((x + 3, 153), "0", fontsize=10)
        result = reader.read(doc.tobytes())
        self.assertEqual(
            (result["bpm"], result["tuning"], result["capo"]), (94, "Drop D", 4)
        )
        self.assertEqual([p["end"] for p in result["pages"]], [2, 4])
        self.assertEqual(
            [(n["string"], n["fret"], n["tick"]) for n in result["notes"]],
            [(1, 12, 0), (6, 0, 0)] * 2 + [(1, 13, 0), (6, 0, 0)] * 2,
        )

    def test_rejects_text_only(self):
        doc = fitz.open()
        doc.new_page().insert_text((20, 20), "A document with no score")
        self.assertFalse(reader.looks_like_tab(doc.tobytes()))
        with self.assertRaisesRegex(ValueError, "No readable"):
            reader.read(doc.tobytes())

    def test_spacing(self):
        for beats in (3, 4):
            positions = [[(x, 1, 2)] for x in range(0, beats * 20, 10)]
            self.assertEqual(
                reader.rhythm(positions, beats * 20, 4, beats * 4),
                list(range(0, beats * 4, 2)),
            )


if __name__ == "__main__":
    unittest.main()
