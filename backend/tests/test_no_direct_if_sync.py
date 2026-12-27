"""Infinite Flight is reached only through OryxGate (AGENTS.md, section 4.E)."""

import ast
import pathlib
import unittest

MAIN = pathlib.Path(__file__).resolve().parents[1] / "app" / "main.py"


class NoDirectIFSyncTests(unittest.TestCase):
    def test_startup_uses_no_direct_infinite_flight_service(self):
        imported = [
            node.module or ""
            for node in ast.walk(ast.parse(MAIN.read_text(encoding="utf-8-sig")))
            if isinstance(node, ast.ImportFrom)
        ]
        self.assertEqual([m for m in imported if m.startswith("app.services.if_")], [])


if __name__ == "__main__":
    unittest.main()
