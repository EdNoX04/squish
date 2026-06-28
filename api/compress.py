"""
Squish — Vercel Python serverless function.

This is the hosted version of the compression backend. Vercel detects the
exposed ASGI `app` and serves this file at /api/compress.

IMPORTANT: Vercel serverless functions cap the *request body* at ~4.5 MB, so the
hosted app enforces a 4 MB limit (the local FastAPI server in ../backend/main.py
keeps the original 500 MB limit). Same compression/encryption logic otherwise.
"""
import io
import zipfile
from typing import List, Optional

import pyzipper
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

app = FastAPI(title="Squish API (Vercel)", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

ENCRYPTION_MODES = {
    "none": None,
    "zipcrypto": "zipcrypto",
    "aes-128": 128,
    "aes-192": 192,
    "aes-256": 256,
}

# Vercel serverless request-body ceiling is ~4.5 MB.
MAX_TOTAL_BYTES = 4 * 1024 * 1024


async def _compress(files, password, encryption, level, archive_name):
    encryption = (encryption or "none").lower()
    if encryption not in ENCRYPTION_MODES:
        raise HTTPException(400, f"Unknown encryption type: {encryption}")

    enc = ENCRYPTION_MODES[encryption]
    if enc is not None and not password:
        raise HTTPException(400, "A password is required for encryption.")

    level = max(0, min(9, int(level)))
    compression = zipfile.ZIP_STORED if level == 0 else zipfile.ZIP_DEFLATED

    payloads, total = [], 0
    for f in files:
        data = await f.read()
        total += len(data)
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(
                413, "Hosted demo is limited to 4 MB total (Vercel serverless cap). "
                     "Run locally for files up to 500 MB.")
        payloads.append((f.filename or "file", data))

    if not payloads:
        raise HTTPException(400, "No files provided.")

    buffer = io.BytesIO()
    if enc in (128, 192, 256):
        with pyzipper.AESZipFile(buffer, "w", compression=compression,
                                 encryption=pyzipper.WZ_AES) as zf:
            try:
                zf.compresslevel = level
            except Exception:
                pass
            zf.setencryption(pyzipper.WZ_AES, nbits=enc)
            zf.setpassword(password.encode("utf-8"))
            for name, data in payloads:
                zf.writestr(name, data)
    elif enc == "zipcrypto":
        with pyzipper.ZipFile(buffer, "w", compression=compression) as zf:
            try:
                zf.compresslevel = level
            except Exception:
                pass
            zf.setpassword(password.encode("utf-8"))
            for name, data in payloads:
                zf.writestr(name, data)
    else:
        with zipfile.ZipFile(buffer, "w", compression=compression, compresslevel=level) as zf:
            for name, data in payloads:
                zf.writestr(name, data)

    buffer.seek(0)
    safe = "".join(c for c in archive_name if c.isalnum() or c in "-_") or "compressed"
    return StreamingResponse(
        buffer,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{safe}.zip"',
            "X-Original-Bytes": str(total),
        },
    )


# Register on the canonical path and a catch-all, so it works regardless of how
# Vercel forwards the request path to the ASGI app.
@app.post("/api/compress")
async def compress_canonical(
    files: List[UploadFile] = File(...),
    password: Optional[str] = Form(None),
    encryption: str = Form("none"),
    level: int = Form(6),
    archive_name: str = Form("compressed"),
):
    return await _compress(files, password, encryption, level, archive_name)


@app.post("/{_path:path}")
async def compress_catchall(
    files: List[UploadFile] = File(...),
    password: Optional[str] = Form(None),
    encryption: str = Form("none"),
    level: int = Form(6),
    archive_name: str = Form("compressed"),
):
    return await _compress(files, password, encryption, level, archive_name)


@app.get("/{_path:path}")
async def health(_path: str = ""):
    return {"status": "ok", "service": "squish", "hosted": True}
