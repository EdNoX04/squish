# Squish 🗜️

Drag-and-drop file compression with optional password + AES encryption and an
adjustable compression level. Pick your files, choose encryption
(None / ZipCrypto / AES-128/192/256), set a password and compression level, and
download the `.zip`.

- **Frontend:** React + Vite + Tailwind
- **Backend:** Python — FastAPI locally, a Vercel serverless function in production

## Local development

```bash
# backend (FastAPI) — supports up to 500 MB
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python main.py                       # http://localhost:8000

# frontend (in a second terminal)
cd frontend
npm install
npm run dev                          # http://localhost:5173
```

The Vite dev server proxies `/api` → `:8000`, so nothing else is needed.

## How hosting works

The frontend calls the relative path `/api/compress` in both dev and production:

- **Local:** handled by `backend/main.py` (FastAPI, 500 MB limit).
- **Vercel:** handled by `api/compress.py`, a Python serverless function. Vercel
  caps the request body at ~4.5 MB, so the hosted function enforces a **4 MB**
  total limit.

## Deploy to Vercel

1. Push this folder to GitHub (see below).
2. Vercel → **New Project** → import the repo.
3. **Root Directory:** repository root (`.`). Framework preset: **Other**.
4. `vercel.json` does the rest — builds `frontend/dist` and registers
   `api/compress.py` as the API.
5. Deploy → live at `https://<project>.vercel.app`.

## Push to GitHub

```bash
cd "Files Compression"
git init
git add .
git commit -m "Squish — file compression & encryption"
git branch -M main
git remote add origin https://github.com/<you>/squish.git
git push -u origin main
```

`.gitignore` excludes `node_modules`, build output, and the separate
`backbone-network/` project.

## Encryption notes

| UI choice | Backend | Notes |
|---|---|---|
| None | plain zip | no password |
| ZipCrypto | legacy zip encryption | broad support, cryptographically weak |
| AES-128/192/256 | pyzipper WinZip-AES | strong; opens in 7-Zip, Keka, WinZip |

> macOS Archive Utility can't open AES zips — use 7-Zip, Keka, or `unzip` with AES support.
