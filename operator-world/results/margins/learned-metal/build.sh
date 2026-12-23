#!/bin/sh
set -eu
cd "$(dirname "$0")"
target=${1:-/tmp/prism-sight-metal}
mkdir -p "$target"
rustc --crate-name boxel_operator_world --crate-type rlib --edition 2024 -O ../../../src/lib.rs -o "$target/libboxel_operator_world.rlib"
rustc --crate-name prism_seed --crate-type staticlib --edition 2024 -O --extern boxel_operator_world="$target/libboxel_operator_world.rlib" seed.rs -o "$target/libprism_seed.a"
clang++ -std=c++20 -O3 -ffp-contract=off -fobjc-arc -framework Foundation -framework Metal host.mm "$target/libprism_seed.a" -o "$target/run"
