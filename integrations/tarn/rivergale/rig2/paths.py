"""Locations for the Rivergale rig 2 pipeline."""
from pathlib import Path
ROOT=Path(__file__).resolve().parent
SOURCE=ROOT.parent/'source'/'RivergaleBase.glb'
WORK=str(ROOT/'work')    # intermediates, ignored by git
BUILD=str(ROOT/'Build')  # engine-ready output
Path(WORK).mkdir(exist_ok=True); Path(BUILD).mkdir(exist_ok=True)
