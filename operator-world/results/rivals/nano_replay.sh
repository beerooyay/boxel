#!/bin/sh
# Run after generating the 25 synthetic snapshots and the four 48³ Mantaflow snapshots.
set -eu
here=$(CDPATH='' cd -- "$(dirname "$0")" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/nano-replay.XXXXXXXX")
echo "Writing the benchmark and all temporary sources in $work"
cd "$work"
commit=ecae2bda85744412b0cd47e1b8e1e4e76beb7b88
git clone --filter=blob:none --sparse --depth 1 --branch v14.0.0 \
    https://github.com/AcademySoftwareFoundation/openvdb.git openvdb
git -C openvdb sparse-checkout set nanovdb
test "$(git -C openvdb rev-parse HEAD)" = "$commit"
python3 "$here/nano_export.py" \
    "${SYNTHETIC_SNAPSHOTS:-/tmp/prism-heldout-snapshots}" \
    "${MANTA_SNAPSHOTS:-/tmp/prism-manta-noclip-snapshots}" \
    "${MANTA_BAKE:-/tmp/prism-manta-noclip}" "$work/input"
prefix=${ZSTD_PREFIX:-/opt/homebrew}
"${CXX:-clang++}" -std=c++20 -O3 -DNDEBUG -march=native \
    -Iopenvdb/nanovdb -I"$prefix/include" "$here/nano_compare.cpp" \
    -L"$prefix/lib" -lzstd -o nano_compare
./nano_compare "$work/input" > nano_queries.csv 2> nano_rounds.csv
cp "$here/nano_summary.py" .
python3 nano_summary.py
