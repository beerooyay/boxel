#!/usr/bin/env bash
# Rebuild Rivergale rig 2 from ../source/RivergaleBase.glb. Needs Python 3.11 with requirements.txt.
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python}
$PY prepare.py
$PY build_rig.py          # oriented skeleton + bone-heat skin  -> work/rivergale_heat.blend
$PY wstats.py -- heat     # dump heat weights                   -> work/W_heat.npy
$PY fix_weights.py        # anatomical clean-up                 -> work/rivergale_v2.blend
$PY bake_export.py -- "$PWD/Build/RivergaleRig2.glb"
$PY verify_glb.py
