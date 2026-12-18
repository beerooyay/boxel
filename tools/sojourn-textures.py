"""python3 tools/sojourn-textures.py path/to/textures  (requires Pillow)."""
from pathlib import Path
import sys
from PIL import Image, ImageOps

root = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / 'demo/sojourn'
out.mkdir(exist_ok=True)


def load(name):
    with Image.open(root / f'T_rg_humanoid_{name}.png') as image:
        return image.resize((1536, 1536), Image.Resampling.LANCZOS)


# Invert the tangent Y component to match the flipped UV coordinate.
# Author's metallic channel is zero. Keep smoothness from its alpha.
normal = load('Normal')
relief = Image.merge('RGBA', (
    normal.getchannel('R'), ImageOps.invert(normal.getchannel('G')),
    load('Emission').getchannel('R'), load('MetallicSmoothness').getchannel('A')
))
relief.save(out / 'relief.webp', lossless=True, method=4)
for i in range(1, 6):
    load(f'v{i}_Albedo').save(out / f'stone-{i}.webp', quality=91, method=5)
