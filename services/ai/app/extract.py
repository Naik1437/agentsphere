"""Safe validation, extraction and chunking for TXT / PDF / DOCX. Untrusted input: never executes content."""
import io
import re
import zipfile

MAX_BYTES = 5 * 1024 * 1024
MAX_PDF_PAGES = 200
MAX_DOCX_UNCOMPRESSED = 25 * 1024 * 1024
MAX_DOCX_ENTRIES = 300
MAX_TEXT_CHARS = 2_000_000
ALLOWED = {".txt": "text/plain", ".pdf": "application/pdf",
           ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


class IngestError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def detect_type(filename: str, data: bytes) -> str:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED:
        raise IngestError("unsupported_type", f"extension {ext or '(none)'} not allowed")
    if len(data) == 0:
        raise IngestError("empty_file", "file is empty")
    if len(data) > MAX_BYTES:
        raise IngestError("too_large", f"file exceeds {MAX_BYTES} bytes")
    # content must match the claimed extension (magic bytes), not just the name
    if ext == ".pdf" and not data.startswith(b"%PDF-"):
        raise IngestError("type_mismatch", "content is not a PDF")
    if ext == ".docx" and not data.startswith(b"PK\x03\x04"):
        raise IngestError("type_mismatch", "content is not a DOCX")
    if ext == ".txt" and (b"\x00" in data[:4096] or data.startswith((b"%PDF", b"PK\x03\x04"))):
        raise IngestError("type_mismatch", "content is not plain text")
    return ext


def _clean(text: str) -> str:
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def extract_text(filename: str, data: bytes) -> tuple[str, dict]:
    ext = detect_type(filename, data)
    meta: dict = {"format": ext[1:], "bytes": len(data)}
    try:
        if ext == ".txt":
            text = data.decode("utf-8", errors="replace")
        elif ext == ".pdf":
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise IngestError("encrypted", "encrypted PDFs are not supported")
            if len(reader.pages) > MAX_PDF_PAGES:
                raise IngestError("too_many_pages", f"more than {MAX_PDF_PAGES} pages")
            text = "\n\n".join((p.extract_text() or "") for p in reader.pages)
            meta["pages"] = len(reader.pages)
        else:
            with zipfile.ZipFile(io.BytesIO(data)) as z:  # zip-bomb guard before parsing
                infos = z.infolist()
                if len(infos) > MAX_DOCX_ENTRIES or sum(i.file_size for i in infos) > MAX_DOCX_UNCOMPRESSED:
                    raise IngestError("zip_bomb", "archive too large when uncompressed")
                if "word/document.xml" not in z.namelist():
                    raise IngestError("type_mismatch", "not a Word document")
            from docx import Document
            doc = Document(io.BytesIO(data))
            text = "\n".join(p.text for p in doc.paragraphs)
            meta["paragraphs"] = len(doc.paragraphs)
    except IngestError:
        raise
    except Exception as e:  # corrupt files etc.: safe, generic message
        raise IngestError("parse_failed", f"could not parse {ext[1:]} file ({type(e).__name__})")
    text = _clean(text)[:MAX_TEXT_CHARS]
    if not text:
        raise IngestError("no_text", "no extractable text")
    meta["chars"] = len(text)
    return text, meta


def chunk_text(text: str, size: int = 800, overlap: int = 100) -> list[str]:
    """Deterministic chunker: prefers breaking at whitespace; consecutive chunks overlap."""
    if size <= overlap or size < 50:
        raise ValueError("size must exceed overlap and be >= 50")
    chunks, i, n = [], 0, len(text)
    while i < n:
        end = min(i + size, n)
        if end < n:
            ws = text.rfind(" ", i + size // 2, end)
            if ws > i:
                end = ws
        piece = text[i:end].strip()
        if piece:
            chunks.append(piece)
        if end >= n:
            break
        i = max(end - overlap, i + 1)
    return chunks
