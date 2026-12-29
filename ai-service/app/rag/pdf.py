"""Isolated parser. No filesystem references, URLs or actions are followed."""

import io
import json
import logging
import resource
import sys


def read():
    resource.setrlimit(resource.RLIMIT_CPU, (8, 9))
    if sys.platform != "darwin":
        resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2, 512 * 1024**2))
    logging.disable(logging.CRITICAL)
    from pypdf import PdfReader
    from pypdf.generic import IndirectObject

    reader = PdfReader(io.BytesIO(sys.stdin.buffer.read(2097153)), strict=True)
    if reader.is_encrypted or len(reader.pages) > 60:
        raise ValueError()
    prohibited = {
        "/JS",
        "/JavaScript",
        "/Launch",
        "/EmbeddedFiles",
        "/EmbeddedFile",
        "/OpenAction",
        "/AA",
        "/RichMedia",
        "/XFA",
        "/Filespec",
        "/SubmitForm",
    }

    def inspect(obj):
        if isinstance(obj, dict):
            if (
                prohibited.intersection(obj.keys())
                or str(obj.get("/S")) in prohibited
                or str(obj.get("/Type")) in prohibited
            ):
                raise ValueError()
            for value in obj.values():
                inspect(value)
        elif isinstance(obj, list):
            for value in obj:
                inspect(value)

    for generation, objects in reader.xref.items():
        if generation != 65535:
            for number in objects:
                if number:
                    inspect(
                        reader.get_object(IndirectObject(number, generation, reader))
                    )
    for number in reader.xref_objStm:
        inspect(reader.get_object(IndirectObject(number, 0, reader)))
    pages = []
    for page in reader.pages:
        pages.append(page.extract_text())
        if sum(map(len, pages)) > 250000:
            raise ValueError()
    print(json.dumps(pages))


if __name__ == "__main__":
    read()
