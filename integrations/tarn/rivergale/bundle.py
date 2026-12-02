"""Read the common handoff and verify all assets before installing either adapter."""
import hashlib
import json
from pathlib import Path

ASSETS = ("Rivergale.glb", "RivergaleSoles.json", "RivergaleWalkSoles.bin")
CLIPS = ("ForearmLedWalk", "DiagonalJog", "BoundSprint", "RiseUpright",
         "UprightWalk", "StandingJump", "ChargedJump")
MANIFEST = "RivergaleMotion.json"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_manifest(output, clips, ground_offset, jump):
    record = {"schema": 1, "clips": clips, "ground_offset_m": ground_offset, "jump": jump,
              "sha256": {name: digest(output / name) for name in ASSETS}}
    (output / MANIFEST).write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")


def load_bundle(path):
    directory = Path(path)
    record = json.loads((directory / MANIFEST).read_text(encoding="utf-8"))
    if record["schema"] != 1 or set(record["clips"]) != set(CLIPS):
        raise ValueError(f"Incompatible Rivergale motion bundle: {directory}")
    for name in ASSETS:
        if digest(directory / name) != record["sha256"][name]:
            raise ValueError(f"Asset does not match the motion bundle: {directory / name}")
    return record
