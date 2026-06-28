import { useCallback, useMemo, useRef, useState } from "react";

const API = "/api/compress";

const ENCRYPTION_OPTIONS = [
  { value: "none", label: "None", hint: "No password, fastest" },
  { value: "zipcrypto", label: "ZipCrypto", hint: "Legacy, broad support, weak" },
  { value: "aes-128", label: "AES-128", hint: "Strong" },
  { value: "aes-192", label: "AES-192", hint: "Stronger" },
  { value: "aes-256", label: "AES-256", hint: "Strongest (recommended)" },
];

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${units[i]}`;
}

export default function App() {
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [archiveName, setArchiveName] = useState("compressed");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [encryption, setEncryption] = useState("aes-256");
  const [level, setLevel] = useState(6);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);

  const totalSize = useMemo(
    () => files.reduce((s, f) => s + f.size, 0),
    [files]
  );

  const needsPassword = encryption !== "none";
  const canCompress =
    files.length > 0 && !busy && (!needsPassword || password.length > 0);

  const addFiles = useCallback((list) => {
    const incoming = Array.from(list);
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => f.name + f.size));
      const merged = [...prev];
      for (const f of incoming) {
        if (!seen.has(f.name + f.size)) merged.push(f);
      }
      return merged;
    });
    setResult(null);
    setError("");
  }, []);

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
    },
    [addFiles]
  );

  const removeFile = (idx) =>
    setFiles((prev) => prev.filter((_, i) => i !== idx));

  const compress = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    setProgress(0);

    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("password", password);
    form.append("encryption", encryption);
    form.append("level", String(level));
    form.append("archive_name", archiveName || "compressed");

    try {
      const blob = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", API);
        xhr.responseType = "blob";
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable)
            setProgress(Math.round((ev.loaded / ev.total) * 100));
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
          else {
            const reader = new FileReader();
            reader.onload = () => {
              try {
                reject(new Error(JSON.parse(reader.result).detail || "Failed"));
              } catch {
                reject(new Error(`Server error (${xhr.status})`));
              }
            };
            reader.readAsText(xhr.response);
          }
        };
        xhr.onerror = () => reject(new Error("Network error — is the backend running?"));
        xhr.send(form);
      });

      const url = URL.createObjectURL(blob);
      setResult({
        url,
        name: `${(archiveName || "compressed").replace(/[^a-z0-9-_]/gi, "") || "compressed"}.zip`,
        size: blob.size,
        original: totalSize,
      });
      setProgress(100);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setFiles([]);
    setResult(null);
    setError("");
    setProgress(0);
  };

  const ratio =
    result && result.original
      ? Math.max(0, Math.round((1 - result.size / result.original) * 100))
      : 0;

  return (
    <div className="min-h-full text-slate-100 flex flex-col items-center px-4 py-10">
      <header className="text-center mb-8">
        <div className="inline-flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-indigo-400 to-fuchsia-500 grid place-items-center shadow-lg shadow-fuchsia-500/20">
            <span className="text-xl">🗜️</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Squish</h1>
        </div>
        <p className="text-slate-400 mt-2">
          Compress and encrypt any files, then download in one click.
        </p>
      </header>

      <main className="w-full max-w-xl space-y-5">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition
            ${dragging ? "border-indigo-400 bg-indigo-500/10" : "border-slate-700 bg-slate-900/40 hover:border-slate-500"}`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => e.target.files && addFiles(e.target.files)}
          />
          <div className="text-4xl mb-2">📁</div>
          <p className="font-medium">
            Drag & drop files here, or <span className="text-indigo-400">browse</span>
          </p>
          <p className="text-sm text-slate-500 mt-1">Any file type · up to 4 MB hosted, 500 MB locally</p>
        </div>

        {/* File list */}
        {files.length > 0 && (
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-2">
            <div className="flex justify-between text-sm text-slate-400 mb-1">
              <span>{files.length} file{files.length > 1 ? "s" : ""}</span>
              <span>{formatBytes(totalSize)}</span>
            </div>
            {files.map((f, i) => (
              <div
                key={f.name + f.size + i}
                className="flex items-center justify-between bg-slate-800/50 rounded-lg px-3 py-2"
              >
                <span className="truncate text-sm">{f.name}</span>
                <div className="flex items-center gap-3 shrink-0 pl-3">
                  <span className="text-xs text-slate-500">{formatBytes(f.size)}</span>
                  <button
                    onClick={() => removeFile(i)}
                    className="text-slate-500 hover:text-rose-400 text-lg leading-none"
                    title="Remove"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Options */}
        <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-5 space-y-5">
          <div>
            <label className="block text-sm text-slate-300 mb-1.5">Archive name</label>
            <div className="flex items-center rounded-lg bg-slate-800/60 border border-slate-700 overflow-hidden">
              <input
                value={archiveName}
                onChange={(e) => setArchiveName(e.target.value)}
                className="flex-1 bg-transparent px-3 py-2 outline-none"
                placeholder="compressed"
              />
              <span className="px-3 text-slate-500 text-sm">.zip</span>
            </div>
          </div>

          <div>
            <label className="block text-sm text-slate-300 mb-1.5">Encryption</label>
            <div className="grid grid-cols-5 gap-1.5">
              {ENCRYPTION_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  onClick={() => setEncryption(o.value)}
                  title={o.hint}
                  className={`rounded-lg py-2 text-xs font-medium transition
                    ${encryption === o.value
                      ? "bg-indigo-500 text-white"
                      : "bg-slate-800/60 text-slate-300 hover:bg-slate-700"}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              {ENCRYPTION_OPTIONS.find((o) => o.value === encryption)?.hint}
            </p>
          </div>

          {needsPassword && (
            <div>
              <label className="block text-sm text-slate-300 mb-1.5">Password</label>
              <div className="flex items-center rounded-lg bg-slate-800/60 border border-slate-700 overflow-hidden">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="flex-1 bg-transparent px-3 py-2 outline-none"
                  placeholder="Enter a password"
                />
                <button
                  onClick={() => setShowPassword((s) => !s)}
                  className="px-3 text-slate-400 hover:text-slate-200 text-sm"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex justify-between text-sm text-slate-300 mb-1.5">
              <label>Compression level</label>
              <span className="text-slate-400">
                {level === 0 ? "Store (none)" : level <= 3 ? `${level} · Fast` : level <= 6 ? `${level} · Balanced` : `${level} · Max`}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="9"
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
              className="w-full accent-indigo-500"
            />
          </div>
        </div>

        {/* Action */}
        {!result && (
          <button
            disabled={!canCompress}
            onClick={compress}
            className={`w-full rounded-2xl py-3.5 font-semibold transition
              ${canCompress
                ? "bg-gradient-to-r from-indigo-500 to-fuchsia-500 hover:opacity-90"
                : "bg-slate-800 text-slate-500 cursor-not-allowed"}`}
          >
            {busy ? `Compressing… ${progress}%` : "Compress & Download"}
          </button>
        )}

        {busy && (
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {result && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-3">
            <div className="text-3xl">✅</div>
            <p className="font-medium">{result.name} is ready</p>
            <p className="text-sm text-slate-400">
              {formatBytes(result.original)} → {formatBytes(result.size)}
              {ratio > 0 && <span className="text-emerald-400"> · {ratio}% smaller</span>}
            </p>
            <div className="flex gap-2 justify-center pt-1">
              <a
                href={result.url}
                download={result.name}
                className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-900 font-semibold px-5 py-2.5"
              >
                Download
              </a>
              <button
                onClick={reset}
                className="rounded-xl bg-slate-800 hover:bg-slate-700 px-5 py-2.5"
              >
                Start over
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="text-slate-600 text-xs mt-10">
        Squish · React + FastAPI · files never leave your machine in local dev
      </footer>
    </div>
  );
}
