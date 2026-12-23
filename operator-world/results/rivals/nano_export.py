"""Re-export exact renderer pages and compare existing .bin/.meta fixtures.

The original fixtures saved the bytes, but omitted the brick coordinates.
Inject an extra writer into private temporary copies of the original programs
to export actual spatial topology and compact bytes without changing Prism.
"""

from pathlib import Path
import argparse
import shutil
import subprocess
import tempfile


def export(tmp, output, example, raw, packed, args, original):
    root = Path(__file__).resolve().parents[2]
    name = example + ".rs"
    source = (root / "examples" / name).read_text()
    marker = 'std::fs::write(stem.with_extension("meta")'
    if source.count(marker) != 1 or source.count("fn main()") != 1:
        raise RuntimeError(f"Check the export hook for {example}")
    writer = f"""
        for (ext, pages) in [("pages", &{raw}.pages), ("cindex", &{packed}.pages)] {{
            let data: Vec<u8> = pages.iter().flat_map(|x| x.to_le_bytes()).collect();
            std::fs::write(stem.with_extension(ext), data).unwrap();
        }}
        std::fs::write(stem.with_extension("records"), &{packed}.records).unwrap();
    """
    (tmp / name).write_text(source.replace(marker, writer + marker)
                           .replace("fn main()", "pub fn run()"))
    entry = tmp / "main.rs"
    # Compile in the same crate to inspect the original pub(crate) buffers.
    entry.write_text((root / "src/lib.rs").read_text() +
                     f"\nextern crate self as boxel_operator_world;\n"
                     f"mod {example};\nfn main() {{ {example}::run(); }}\n")
    binary = tmp / "export"
    subprocess.run(["rustc", "--edition=2024", "-O", str(entry), "-o", str(binary)], check=True)
    subprocess.run([str(binary), *args], check=True, stdout=subprocess.DEVNULL)
    inputs = sorted(original.glob("*.bin"))
    if len(inputs) != (25 if example == "spatial_precision" else 4):
        raise RuntimeError(f"Unexpected fixtures in {original}")
    for path in inputs:
        for ext in [".bin", ".meta"]:
            old = path.with_suffix(ext)
            if old.read_bytes() != (output / old.name).read_bytes():
                raise RuntimeError(f"Replay mismatch for {old}")
    print(f"{example}: matched all {len(inputs)} raw snapshots and byte counts")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("synthetic_snapshots", type=Path)
    cli.add_argument("mantaflow_snapshots", type=Path)
    cli.add_argument("mantaflow_input", type=Path)
    cli.add_argument("output", type=Path)
    a = cli.parse_args()
    a.output.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as folder:
        tmp = Path(folder)
        shutil.copytree(Path(__file__).resolve().parents[2] / "src", tmp, dirs_exist_ok=True)
        export(tmp, a.output, "spatial_precision", "native", "compact",
               ["11", "5", "16", a.output], a.synthetic_snapshots)
        export(tmp, a.output, "external_volume", "raw", "packed",
               [a.mantaflow_input, a.output, "48"], a.mantaflow_snapshots)
