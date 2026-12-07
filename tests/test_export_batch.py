"""Offline checks for the optional rank column in a deduplicated CSV."""

import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


EXPORTER = Path(__file__).resolve().parents[1] / "examples" / "export_batch.py"


class ExportBatchTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.source = self.folder / "observations.jsonl"

    def write_hits(self, hits):
        with self.source.open("w", encoding="utf-8") as stream:
            for note, keyword, rank_fields in hits:
                row = {"run_id": "synthetic-search", "observed_at": "2026-01-01T12:00:00Z",
                       "feed_id": note, "query_text": keyword, **rank_fields}
                stream.write(json.dumps(row, ensure_ascii=False) + "\n")

    def run_export(self, name, *flags):
        return subprocess.run([sys.executable, "-B", str(EXPORTER), str(self.source),
                               str(self.folder / name), *flags], capture_output=True)

    def read_csv(self, name):
        with (self.folder / name).open(encoding="utf-8-sig", newline="") as stream:
            return list(csv.DictReader(stream))

    def test_opt_in_preserves_every_hit_and_default_columns(self):
        keyword = '手冲,"咖啡"'
        self.write_hits([("A", keyword, {"result_rank": 8}), ("B", "器具", {}),
                         ("A", "器具", {"result_rank": "2"}), ("A", keyword, {}),
                         ("A", keyword, {"result_rank": 8})])
        self.assertEqual(self.run_export("old.csv").returncode, 0)
        self.assertEqual(self.run_export("new.csv", "--include-ranks").returncode, 0)
        old_rows = self.read_csv("old.csv")
        new_rows = self.read_csv("new.csv")
        self.assertEqual([row["笔记ID"] for row in new_rows], ["A", "B"])
        self.assertEqual(json.loads(new_rows[0].pop("逐词原始排名")), {keyword: [8, None, 8], "器具": [2]})
        self.assertEqual(json.loads(new_rows[1].pop("逐词原始排名")), {"器具": [None]})
        self.assertEqual(new_rows, old_rows)

    def test_invalid_rank_fails_only_when_needed_and_leaves_no_partial_file(self):
        for bad_rank in (0, -1, True, 2.5, "unknown"):
            with self.subTest(rank=bad_rank):
                self.write_hits([("A", "a", {"result_rank": 2}), ("A", "b", {"result_rank": bad_rank})])
                result = self.run_export("ranks.csv", "--include-ranks")
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(b"line 2", result.stderr)
                self.assertFalse((self.folder / "ranks.csv").exists())
        self.assertEqual(self.run_export("legacy.csv").returncode, 0)


if __name__ == "__main__":
    unittest.main()
