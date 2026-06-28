"""
Squish — file compression + encryption backend.

Exposes a single endpoint that takes one or more uploaded files, compresses
them into a .zip, optionally encrypts the archive with a password, and streams
the result back as a download.
"""
import io
import zipfile
from typing import List, Optional

import pyzipper
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

app = FastAPI(title="Squish API", version="1.0.0")

# Allow the Vite dev server (and anything in local dev) to call the API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Map the UI's encryption choice to a pyzipper config.
ENCRYPTION_MODES = {
    "none": None,
    "zipcrypto": "zipcrypto",   # legacy, weak — broad compatibility
    "aes-128": 128,
    "aes-192": 192,
    "aes-256": 256,
}

MAX_TOTAL_BYTES = 500 * 1024 * 1024  # 500 MB safety cap


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/compress")
async def compress(
    files: List[UploadFile] = File(...),
    password: Optional[str] = Form(None),
    encryption: str = Form("none"),
    level: int = Form(6),
    archive_name: str = Form("compressed"),
):
    encryption = (encryption or "none").lower()
    if encryption not in ENCRYPTION_MODES:
        raise HTTPException(400, f"Unknown encryption type: {encryption}")

    enc = ENCRYPTION_MODES[encryption]
    if enc is not None and not password:
        raise HTTPException(400, "A password is required for encryption.")

    # Clamp compression level 0–9. 0 means "store" (no compression).
    level = max(0, min(9, int(level)))
    compression = zipfile.ZIP_STORED if level == 0 else zipfile.ZIP_DEFLATED

    # Read all uploads up front, enforcing the size cap.
    payloads = []
    total = 0
    for f in files:
        data = await f.read()
        total += len(data)
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(413, "Total upload exceeds 500 MB limit.")
        payloads.append((f.filename or "file", data))

    if not payloads:
        raise HTTPException(400, "No files provided.")

    buffer = io.BytesIO()

    if enc in (128, 192, 256):
        # AES encryption via pyzipper (WinZip-compatible AES).
        with pyzipper.AESZipFile(
            buffer,
            "w",
            compression=compression,
            encryption=pyzipper.WZ_AES,
        ) as zf:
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
        # No encryption — plain zip.
        with zipfile.ZipFile(
            buffer, "w", compression=compression, compresslevel=level
        ) as zf:
            for name, data in payloads:
                zf.writestr(name, data)

    buffer.seek(0)
    safe_name = "".join(c for c in archive_name if c.isalnum() or c in "-_") or "compressed"
    filename = f"{safe_name}.zip"

    return StreamingResponse(
        buffer,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Original-Bytes": str(total),
        },
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
