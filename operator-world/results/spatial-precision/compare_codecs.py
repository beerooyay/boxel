"""Replayable storage comparison on exact, camera-window physical bricks.

Compare independent block compression and verify each roundtrip. Native
library timing is omitted because ctypes overhead and transposition would
make it incomparable to the Rust world-step timings.
"""

import argparse
import csv
import ctypes as ct
import ctypes.util
from pathlib import Path
import os
import struct
import sys

BRICK = 4096


def library(name):
    path = os.environ.get(name.upper() + "_LIB") or ctypes.util.find_library(name)
    if not path:
        path = f"/opt/homebrew/lib/lib{name}.dylib"
    return ct.CDLL(path)


lz4 = library("lz4")
lz4.LZ4_compressBound.argtypes = [ct.c_int]
lz4.LZ4_compressBound.restype = ct.c_int
lz4.LZ4_compress_default.argtypes = [ct.c_void_p, ct.c_void_p, ct.c_int, ct.c_int]
lz4.LZ4_compress_default.restype = ct.c_int
lz4.LZ4_decompress_safe.argtypes = [ct.c_void_p, ct.c_void_p, ct.c_int, ct.c_int]
lz4.LZ4_decompress_safe.restype = ct.c_int
zstd = library("zstd")
zstd.ZSTD_compressBound.argtypes = [ct.c_size_t]
zstd.ZSTD_compressBound.restype = ct.c_size_t
zstd.ZSTD_compress.argtypes = [
    ct.c_void_p,
    ct.c_size_t,
    ct.c_void_p,
    ct.c_size_t,
    ct.c_int,
]
zstd.ZSTD_compress.restype = ct.c_size_t
zstd.ZSTD_decompress.argtypes = [ct.c_void_p, ct.c_size_t, ct.c_void_p, ct.c_size_t]
zstd.ZSTD_decompress.restype = ct.c_size_t
zstd.ZSTD_isError.argtypes = [ct.c_size_t]
zstd.ZSTD_isError.restype = ct.c_uint


def lz4_size(block):
    src = ct.create_string_buffer(block)
    dst = ct.create_string_buffer(lz4.LZ4_compressBound(len(block)))
    count = lz4.LZ4_compress_default(src, dst, len(block), len(dst))
    assert count > 0
    out = ct.create_string_buffer(len(block))
    assert lz4.LZ4_decompress_safe(dst, out, count, len(block)) == len(block)
    assert out.raw == block
    return count


def zstd_size(block):
    src = ct.create_string_buffer(block)
    dst = ct.create_string_buffer(zstd.ZSTD_compressBound(len(block)))
    count = zstd.ZSTD_compress(dst, len(dst), src, len(block), 1)
    assert not zstd.ZSTD_isError(count)
    out = ct.create_string_buffer(len(block))
    assert zstd.ZSTD_decompress(out, len(block), dst, count) == len(block)
    assert out.raw == block
    return count


def compare(path):
    data = path.read_bytes()
    assert len(data) % BRICK == 0
    pages, prism = map(int, path.with_suffix(".meta").read_text().split(","))
    count = len(data) // BRICK
    totals = {
        "native": pages + len(data),
        "prism": prism,
        "mask_u16": pages,
        "lz4_best": pages,
        "zstd1_best": pages,
    }
    for start in range(0, len(data), BRICK):
        block = data[start : start + BRICK]
        values = struct.unpack("<2048H", block)
        planar = struct.pack(
            "<2048H", *(v for channel in range(4) for v in values[channel::4])
        )
        # Every generic record has a four-byte directory offset and one byte
        # for raw/compressed and interleaved/planar mode selection.
        totals["mask_u16"] += 5 + min(BRICK, 256 + 2 * sum(v != 0 for v in values))
        totals["lz4_best"] += 5 + min(BRICK, lz4_size(block), lz4_size(planar))
        totals["zstd1_best"] += 5 + min(BRICK, zstd_size(block), zstd_size(planar))
    scene, seed = path.stem.rsplit("-", 1)
    return {"scene": scene, "seed": seed, "bricks": count, **totals}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("snapshots", type=Path)
    args = parser.parse_args()
    files = sorted(args.snapshots.glob("*.bin"))
    assert files
    rows = [compare(path) for path in files]
    output = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    output.writeheader()
    output.writerows(rows)


if __name__ == "__main__":
    main()
