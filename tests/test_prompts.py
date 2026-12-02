import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import prompts  # noqa: E402
from boards import BOARDS  # noqa: E402


class Prompts(unittest.TestCase):
    def test_every_board_has_a_prompt(self):
        for key, b in BOARDS.items():
            with self.subTest(board=key):
                text = prompts.system_prompt(key)
                self.assertIn(b["name"], text)
                self.assertIn(b["fqbn"], text)

    def test_fix_prompt_keeps_the_tail_of_long_errors(self):
        p = prompts.fix_prompt({"idea": "x", "parts": [], "sketch": "s", "errors": "A" * 10000 + "LAST"})
        self.assertIn("LAST", p)
        self.assertLess(p.count("A"), 6100)


if __name__ == "__main__":
    unittest.main()
