import json
import re
import subprocess
import sys
import threading
import unicodedata
from pathlib import Path

import psutil

MAX_CHARS = 250000


class InvalidDocument(Exception):
    pass


def extract(data: bytes, kind: str):
    try:
        if kind == "pdf":
            with subprocess.Popen(
                [sys.executable, "-I", str(Path(__file__).with_name("pdf.py"))],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                env={},
            ) as process:
                finished = threading.Event()

                def monitor():
                    try:
                        child = psutil.Process(process.pid)
                        while not finished.wait(0.025):
                            if child.memory_info().rss > 512 * 1024**2:
                                process.kill()
                                break
                    except psutil.NoSuchProcess:
                        return

                threading.Thread(target=monitor, daemon=True).start()
                try:
                    output, _ = process.communicate(data, timeout=12)
                finally:
                    finished.set()
                    if process.poll() is None:
                        process.kill()
                if process.returncode:
                    raise InvalidDocument()
                pages = json.loads(output)
        else:
            pages = [data.decode("utf-8-sig")]
    except (UnicodeError, subprocess.SubprocessError, ValueError) as exc:
        raise InvalidDocument() from exc
    if sum(map(len, pages)) > MAX_CHARS:
        raise InvalidDocument()
    for i, text in enumerate(pages):
        text = unicodedata.normalize(
            "NFC", text.replace("\r\n", "\n").replace("\r", "\n")
        )
        if re.search(r"[\x00-\x08\x0b\x0e-\x1f]", text):
            raise InvalidDocument()
        pages[i] = text.strip()
    if not any(any(c.isalnum() for c in page) for page in pages):
        raise InvalidDocument()
    return pages
