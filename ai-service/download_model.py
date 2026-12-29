"""Explicit, hash-checked download. The service itself never downloads code or weights."""

import hashlib
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

REV = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
FILES = {
    "onnx/model.onnx": "6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452",
    "tokenizer.json": "be50c3628f2bf5bb5e3a7f17b1f74611b2561a3a27eeab05e5aa30f411572037",
}


def main():
    folder = Path(".models")
    folder.mkdir(mode=0o700, exist_ok=True)
    for name, digest in FILES.items():
        target = folder / Path(name).name
        if (
            target.exists()
            and hashlib.sha256(target.read_bytes()).hexdigest() == digest
        ):
            continue
        with TemporaryDirectory(dir=folder) as temp:
            part = Path(temp) / "download"
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--retry",
                    "4",
                    "--max-time",
                    "900",
                    "--proto",
                    "=https",
                    f"https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/{REV}/{name}",
                    "-o",
                    str(part),
                ],
                check=True,
            )
            if hashlib.sha256(part.read_bytes()).hexdigest() != digest:
                raise RuntimeError("Model checksum mismatch")
            part.replace(target)


if __name__ == "__main__":
    main()
