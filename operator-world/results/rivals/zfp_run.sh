#!/bin/sh
# Usage: sh zfp_run.sh /path/to/atlas-snapshots [...]
set -eu
src=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/prism-rivals.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
curl -fsSL https://codeload.github.com/LLNL/zfp/tar.gz/refs/tags/1.0.1 -o zfp.tar.gz
echo '4984db6a55bc919831966dd17ba5e47ca7ac58668f4fd278ebd98cd2200da66f  zfp.tar.gz' | shasum -a 256 -c - >&2
tar xzf zfp.tar.gz
cmake -S zfp-1.0.1 -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
    -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTING=OFF -DZFP_WITH_OPENMP=OFF \
    -DCMAKE_C_FLAGS=-fwrapv >&2
cmake --build build -j 4 --target zfp >&2
cc -O3 -fwrapv -Izfp-1.0.1/include -c "$src/zfp_bridge.c" -o bridge.o
ar rcs libbridge.a bridge.o
rustc --edition 2024 -O "$src/zfp.rs" -o bench \
    -L "$tmp" -L "$tmp/build/lib" -L "${ZSTD_LIBDIR:-/opt/homebrew/lib}" \
    -l static=bridge -l static=zfp -l zstd
cd - >/dev/null
"$tmp/bench" "$@"
