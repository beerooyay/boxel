"""Orthographic diagnostic renders of recorded volumes, no generative assets."""

from pathlib import Path
import argparse
import numpy as np
from scipy.ndimage import map_coordinates, shift
from PIL import Image, ImageDraw, ImageFont
import subprocess
from evaluate import reference, predict, HERE

F = "/System/Library/Fonts/Supplemental/Arial"
WHITE = "#f0f2f7"
MUTED = "#a5b2c3"
TEAL = "#80ebcf"
GOLD = "#ffbd76"


def label(d, x, y, s, size=20, color=WHITE, bold=False, anchor="la"):
    f = ImageFont.truetype(F + (" Bold" if bold else "") + ".ttf", size)
    d.text((x, y), s, font=f, fill=color, anchor=anchor)


def render(v, width=500, height=455):
    # Orthographic projection with oblique y axis. Front-left source has
    # negative x,y. Approximate overhead single-scattering and floor shadow.
    light = np.zeros_like(v)
    tau = np.zeros_like(v[0])
    for i in range(31, -1, -1):
        tau = shift(tau, [0.16, 0.42], order=1)
        light[i] = np.exp(-0.34 * (tau + 0.5 * v[i]))
        tau += v[i]
    y = np.arange(32, dtype="f")[:, None, None]
    # Rasterize orthographic samples. Image u=x+.31*y, up=z+.40*y
    u = np.linspace(-5.8, 37, width, dtype="f")[None, None, :]
    w = np.linspace(31.3, -7.8, height, dtype="f")[None, :, None]
    x = u - 0.31 * (y - 15.5)
    z = w - 0.4 * (y - 15.5)
    ground_y = w[0] / 0.4 + 15.5
    ground_x = u[0] - 0.31 * (ground_y - 15.5)
    grid = (
        np.sin(np.pi * (ground_x + 0.5) / 4) ** 64
        + np.sin(np.pi * (ground_y + 0.5) / 4) ** 64
    )
    board = (
        (ground_y >= -0.5)
        & (ground_y <= 31.5)
        & (ground_x >= -0.5)
        & (ground_x <= 31.5)
    )
    shadow = map_coordinates(tau, [ground_y + ground_x * 0, ground_x], order=1)
    floor = (0.016 + 0.012 * grid) * np.exp(-0.35 * shadow)
    rgb = np.where(board, floor, 0.005 + 0.005 * np.exp(-(((w[0] - 9) / 11) ** 2)))[
        ..., None
    ] * np.array([0.66, 0.91, 1.25], dtype="f")
    for yi in range(31, -1, -1):
        coords = np.broadcast_arrays(z[yi], x[yi])
        a = 1 - np.exp(-0.42 * map_coordinates(v[:, yi, :], coords, order=1))
        lighting = map_coordinates(light[:, yi, :], coords, order=1)
        # Pseudocolor the controlled quadrant consistently in every panel.
        tint = np.stack(
            [0.014 + 0.53 * lighting, 0.065 + 0.72 * lighting, 0.14 + 0.80 * lighting],
            axis=2,
        )
        if yi < 16:
            warm = np.stack(
                [
                    0.18 + 0.82 * lighting,
                    0.052 + 0.60 * lighting,
                    0.022 + 0.33 * lighting,
                ],
                axis=2,
            )
            tint = np.where((x[yi] < 15.5)[..., None], warm, tint)
        rgb += a[..., None] * (tint - rgb)
    return Image.fromarray(
        (255 * np.power(np.clip(rgb, 0, 1), 1 / 2.2)).astype("uint8")
    )


def make(vols, t):
    img = Image.new("RGB", (1620, 850), "#0b1018")
    d = ImageDraw.Draw(img)
    label(
        d,
        48,
        35,
        "RB LABS     /     PRISM                                      3D SMOKE     •     LEARNED DYNAMICS",
        18,
        TEAL,
        True,
    )
    label(d, 1570, 35, "FRAME    %02d   /   32" % round(t), 18, MUTED, True, "ra")
    label(d, 46, 78, "One decision, two futures", 53, WHITE, True)
    label(
        d,
        48,
        150,
        "The front-left source shuts off at frame 17. Gold marks the same region in all three views.",
        24,
        MUTED,
    )
    for j, (s, c, sub) in enumerate(
        [
            ("ALL FOUR ON", WHITE, "Mantaflow  /  control"),
            ("ONE OFF" if t > 16 else "ALL FOUR ON", GOLD, "Mantaflow  /  reference"),
            ("ONE OFF" if t > 16 else "ALL FOUR ON", TEAL, "Prism  /  prediction"),
        ]
    ):
        left = 48 + j * 514
        label(d, left, 218, s, 16, c, True)
        label(d, left, 245, sub, 25, WHITE, True)
        a = min(31, int(t) - 1)
        vol = vols[j]
        frac = t - 1 - a
        img.paste(render(vol[a] * (1 - frac) + vol[min(31, a + 1)] * frac), (left, 287))
    d.line((48, 765, 1574, 765), fill="#435064", width=2)
    split = 48 + (1574 - 48) * 15 / 31
    d.line((48, 765, 48 + (1574 - 48) * (t - 1) / 31, 765), fill=TEAL, width=4)
    d.line((split, 755, split, 775), fill=GOLD, width=3)
    label(d, 48, 788, "SHARED HISTORY", 16, MUTED, True)
    label(d, split + 14, 788, "16 PREDICTED STEPS", 16, TEAL, True)
    label(d, 1574, 788, "SCENE 200     /     32³ DENSITY", 16, MUTED, True, "ra")
    return img


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("root", type=Path)
    cli.add_argument("preds", type=Path)
    cli.add_argument("--movie", action="store_true")
    args = cli.parse_args()
    keep, cut = [reference(args.root, 200, a) for a in ("keep", "cut")]
    estimate = np.concatenate((keep[:16], predict(args.preds, 200, "net-43-16", "cut")))
    vols = [keep, cut, estimate]
    make(vols, 32).save(HERE / "branches.png")
    if args.movie:
        encoder = subprocess.Popen(
            [
                "ffmpeg",
                "-y",
                "-v",
                "error",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                "1620x850",
                "-r",
                "24",
                "-i",
                "-",
                "-vf",
                "pad=1620:850",
                "-c:v",
                "libx264",
                "-crf",
                "16",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(HERE / "branches.mp4"),
            ],
            stdin=subprocess.PIPE,
        )
        for t in np.linspace(1, 32, 125):
            encoder.stdin.write(make(vols, t).tobytes())
        encoder.stdin.close()
        assert encoder.wait() == 0
