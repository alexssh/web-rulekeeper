#!/usr/bin/env python3
"""Print the changes of one version from CHANGELOG.md: the notes of its GitHub release.

Usage: python3 tools/notes.py x.y.z
"""
import sys

from check import CHANGELOG, sections


def main():
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 tools/notes.py x.y.z")
    notes = dict(sections(CHANGELOG.read_text(encoding="utf-8"))).get(sys.argv[1])
    if not notes:
        sys.exit(f"CHANGELOG.md has no changes for {sys.argv[1]}")
    print(notes)


if __name__ == "__main__":
    main()
