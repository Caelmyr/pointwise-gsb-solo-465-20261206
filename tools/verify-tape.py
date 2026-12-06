#!/usr/bin/env python3
"""Independent verifier: decodes the tape from bits + fixed header only.

It never opens the expanded image or any leaf data; it reconstructs the
canonical prefix table solely from the separately stored fixed-width header,
walks the bit stream in X+ then Y+ order, and prints every cell so an operator
can check grays back against the sealed plate one cell at a time.
"""
import json
import sys
from pathlib import Path

ART = Path(__file__).resolve().parent.parent / "artifacts"


def parse_header(bits: str):
    count = int(bits[:16], 2)
    entries, offset = [], 16
    for _ in range(count):
        gray = int(bits[offset:offset + 8], 2)
        length = int(bits[offset + 8:offset + 11], 2)
        entries.append((gray, length))
        offset += 11
    assert offset == len(bits), "fixed header has stray bits"
    return entries


def canonical(entries):
    ordered = sorted(entries, key=lambda gl: (gl[1], gl[0]))
    codes, value, previous = {}, 0, None
    for gray, length in ordered:
        if previous is None:
            value = 0
        else:
            value = (value + 1) << (length - previous)
        codes[(gray, length)] = format(value, f"0{length}b")
        previous = length
    return codes


def decode(stream, word_to_gray):
    out, pos = [], 0
    while pos < len(stream):
        for word, gray in word_to_gray.items():
            if stream.startswith(word, pos):
                out.append((pos, gray, word))
                pos += len(word)
                break
        else:
            raise AssertionError(f"undecodable prefix at bit {pos}")
    return out


def main():
    report = json.loads((ART / "06-tape-report.json").read_text())
    header_bits = (ART / "08-header.bin").read_text().strip()
    tape_bits = (ART / "07-tape.bin").read_text().strip()
    entries = parse_header(header_bits)
    code_by_pair = canonical(entries)
    word_to_gray = {word: gray for (gray, _length), word in code_by_pair.items()}

    cells = decode(tape_bits, word_to_gray)
    assert len(cells) == 64
    # page windows
    for width in (56, 55):
        boundaries, cursor, page = [], 0, 0
        for start, _gray, word in cells:
            end = start + len(word)
            if end > (page + 1) * width and start < len(tape_bits):
                window_end = min((page + 1) * width, len(tape_bits))
                if start < window_end and end > window_end:
                    boundaries.append((width, start, cells.index((start, _gray, word))))
        print(f"page width {width}: straddles = {boundaries or 'none'}")

    print(f"decoded {len(cells)} cells from {len(tape_bits)} bits using header only")
    for y in range(8):
        row = cells[y * 8:(y + 1) * 8]
        print("y=" + str(y), " ".join(f"({x},{g},{w})" for x, (_s, g, w) in enumerate(row)))
    # cross-check against the report's own sealed rows (a check value, not an image)
    sealed_rows = report["seal"]["rows"]
    for y in range(8):
        got = [g for (_s, g, _w) in cells[y * 8:(y + 1) * 8]]
        assert got == sealed_rows[y], f"row {y} mismatch"
    assert report["tape"]["losslessRebuildFromBitsOnly"] is True
    print("INDEPENDENT VERIFY OK: 64 grays rebuilt from bits+header, row-by-row match sealed ledger")


if __name__ == "__main__":
    sys.exit(main())
