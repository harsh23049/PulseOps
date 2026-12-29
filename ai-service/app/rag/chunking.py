import re
from hashlib import sha256
from uuid import uuid5

from app.config import settings
from app.rag.extraction import InvalidDocument

CONFIG = f"sections2_{settings.chunk_tokens}_{settings.overlap_tokens}"


def sections(page, markdown):
    heading = []
    buffer = []
    fence = None
    for line in page.splitlines(keepends=True):
        if markdown and line.lstrip().startswith(("~~~", "```")):
            marker = line.lstrip()[:3]
            fence = None if marker == fence else fence or marker
        match = re.match(r"^(#{1,6})\s+(.+)", line) if markdown and not fence else None
        if match:
            if buffer:
                yield " / ".join(t for _, t in heading), "".join(buffer)
            buffer = []
            level = len(match[1])
            heading = [item for item in heading if item[0] < level] + [
                (level, match[2].strip())
            ]
        buffer.append(line)
    if buffer:
        yield " / ".join(t for _, t in heading), "".join(buffer)


def chunks(pages, kind, version, tokenizer):
    rows = []
    for page, text in enumerate(pages, 1):
        for heading, body in sections(text, kind == "md"):
            offsets = tokenizer.encode(body, add_special_tokens=False).offsets
            start = 0
            while start < len(offsets):
                end = min(start + settings.chunk_tokens, len(offsets))
                if end < len(offsets):
                    for pos in range(
                        end,
                        start
                        + max(
                            settings.overlap_tokens + 1, settings.chunk_tokens * 2 // 3
                        ),
                        -1,
                    ):
                        if "\n\n" in body[offsets[pos - 1][1] : offsets[pos][0]]:
                            end = pos
                            break
                content = body[offsets[start][0] : offsets[end - 1][1]].strip()
                if len(content) > 16000 or len(rows) >= 256:
                    raise InvalidDocument()
                digest = sha256(content.encode()).hexdigest()
                rows.append(
                    {
                        "id": str(uuid5(version, f"{CONFIG}/{len(rows)}/{digest}")),
                        "content": content,
                        "checksum": digest,
                        "heading": heading[:240] or None,
                        "page": page if kind == "pdf" else None,
                    }
                )
                if end == len(offsets):
                    break
                start = end - settings.overlap_tokens
    if not rows:
        raise InvalidDocument()
    return rows
