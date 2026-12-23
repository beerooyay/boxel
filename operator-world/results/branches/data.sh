#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
export ROOT="${1:?fresh output folder}"
mkdir -p "$ROOT"
schedules() {
  for i in "$@"; do
    echo "$i keep"
    echo "$i cut"
    for j in {1..15}; do echo "$i wait$j"; done
  done
}
{
  case ${2:-all} in
    observers) schedules {120..129} {220..229} ;;
    decisions) schedules {110..119} {210..219} ;;
    all)
      for i in {0..19}; do echo "$i train"; done
      for i in 30 31; do echo "$i keep"; echo "$i cut"; done
      schedules {100..109} {200..209} ;;
    extras)
      for i in {100..109} {200..209}; do for j in {1..15}; do echo "$i wait$j"; done; done ;;
    *) exit 1 ;;
  esac
} | xargs -n 2 -P 3 bash -ec '"$BLENDER" -b -t 4 --python-exit-code 1 --python bake.py -- "$ROOT" "$1" "$2" > "$ROOT/$1-$2.log" 2>&1 || { tail "$ROOT/$1-$2.log"; exit 255; }; grep "^OK" "$ROOT/$1-$2.log"' bake
