#!/bin/sh
set -eu
cd "$(dirname "$0")"
target=${1:-/tmp/forecast-direct}
mkdir -p "$target"
rustc --crate-name boxel_operator_world --crate-type rlib --edition 2024 -O ../../../../src/lib.rs -o "$target/libboxel_operator_world.rlib"
rustc --crate-name prism_direct --crate-type staticlib --edition 2024 -O --extern boxel_operator_world="$target/libboxel_operator_world.rlib" checkpoint.rs -o "$target/libprism_direct.a"
clang++ -std=c++20 -O3 -Wall -Wextra -ffp-contract=off -DACCELERATE_NEW_LAPACK -framework Accelerate run.cpp "$target/libprism_direct.a" -o "$target/run"
