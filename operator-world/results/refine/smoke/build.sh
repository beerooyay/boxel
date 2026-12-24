#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=${1:?absolute build folder}
sh ../../forecast/direct/runtime/build.sh "$out"
clang++ -std=c++20 -O3 -ffp-contract=off -dynamiclib extract.cpp -o "$out/extract.dylib"
clang++ -std=c++20 -O3 -Wall -Wextra -ffp-contract=off -DACCELERATE_NEW_LAPACK -framework Accelerate decide.cpp "$out/libprism_direct.a" -o "$out/decide"
