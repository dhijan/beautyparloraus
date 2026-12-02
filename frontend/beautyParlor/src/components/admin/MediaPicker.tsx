import { useCallback, useEffect, useRef, useState } from "react";
import { listMedia, uploadMedia } from "../../api/adminApi";
import type { MediaItem } from "../../api/adminApi";
import { mediaUrl } from "../../lib/media";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/webm"];

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (items: MediaItem[]) => void;
  multiple?: boolean;
  kind?: "image" | "video" | "any";
  folder?: string;
  title?: string;
}

interface Pending {
  file: File;
  preview: string;
  problem: string;
}

function checkFile(file: File, kind: Props["kind"]) {
  const allowed = kind === "video" ? VIDEO_TYPES : kind === "image" ? IMAGE_TYPES : [...IMAGE_TYPES, ...VIDEO_TYPES];
  if (!allowed.includes(file.type)) {
    return kind === "video" ? "Use an MP4 or WebM video" : "Use a JPG, PNG or WebP picture";
  }
  const limit = file.type.startsWith("video/") ? 100 : 15;
  if (file.size > limit * 1024 * 1024) return `Larger than ${limit} MB`;
  return "";
}

/**
 * Choose a picture or video: upload new files from this computer or phone
 * (drag and drop, or tap to browse) with a preview first, or reuse one from
 * the Media Library. Nobody ever has to type an image address.
 */
function MediaPicker({ open, onClose, onSelect, multiple = false, kind = "image", folder = "general", title }: Props) {
  const [tab, setTab] = useState<"upload" | "library">("upload");
  const [pending, setPending] = useState<Pending[]>([]);
  const [altText, setAltText] = useState("");
  const [library, setLibrary] = useState<MediaItem[]>([]);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const loadLibrary = useCallback(() => {
    listMedia({ q: search, kind: kind === "any" ? "" : kind })
      .then((r) => setLibrary(r.items))
      .catch((e: Error) => setError(e.message));
  }, [search, kind]);

  useEffect(() => {
    if (open && tab === "library") {
      const t = window.setTimeout(loadLibrary, 200);
      return () => window.clearTimeout(t);
    }
  }, [open, tab, loadLibrary]);

  // Closing always clears what was being prepared, so the next open starts fresh.
  const close = useCallback(() => {
    setPending((current) => {
      current.forEach((p) => URL.revokeObjectURL(p.preview));
      return [];
    });
    setPicked([]);
    setAltText("");
    setError("");
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;

  const addFiles = (list: FileList | File[]) => {
    const files = Array.from(list).slice(0, multiple ? 10 : 1);
    setPending((current) => {
      current.forEach((p) => URL.revokeObjectURL(p.preview));
      return files.map((file) => ({ file, preview: URL.createObjectURL(file), problem: checkFile(file, kind) }));
    });
    setError("");
  };

  async function save() {
    const good = pending.filter((p) => !p.problem);
    if (!good.length) {
      setError("Choose at least one supported file.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await uploadMedia(good.map((p) => p.file), folder, altText.trim());
      if (result.failed.length) setError(result.failed.map((f) => `${f.name}: ${f.error}`).join(" "));
      if (result.media.length) {
        onSelect(result.media);
        close();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const chooseFromLibrary = () => {
    const items = library.filter((m) => picked.includes(m.id));
    if (!items.length) return;
    onSelect(items);
    close();
  };

  return (
    <div className="console-modal-layer" role="dialog" aria-modal="true" aria-label={title || "Choose a picture"}>
      <div className="console-modal-scrim" onClick={close} aria-hidden="true"></div>
      <div className="console-modal wide">
        <header className="console-modal-head">
          <h2>{title || (kind === "video" ? "Choose a video" : multiple ? "Choose pictures" : "Choose a picture")}</h2>
          <button className="studio-icon-btn" onClick={close} aria-label="Close">
            ×
          </button>
        </header>

        <div className="studio-pills tight" role="tablist">
          <button className={tab === "upload" ? "active" : ""} onClick={() => setTab("upload")} role="tab" aria-selected={tab === "upload"}>
            Upload new
          </button>
          <button className={tab === "library" ? "active" : ""} onClick={() => setTab("library")} role="tab" aria-selected={tab === "library"}>
            Media Library
          </button>
        </div>

        {error && (
          <p className="studio-error" role="alert" style={{ marginTop: 12 }}>
            {error}
          </p>
        )}

        {tab === "upload" ? (
          <div style={{ marginTop: 14 }}>
            <div
              className={`console-drop ${dragging ? "over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
              }}
              onClick={() => input.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
            >
              <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i>
              <strong>Drag {kind === "video" ? "a video" : multiple ? "pictures" : "a picture"} here, or tap to choose</strong>
              <span className="studio-muted">
                {kind === "video" ? "MP4 or WebM, up to 100 MB" : "JPG, PNG or WebP, up to 15 MB. Large photos are resized automatically."}
              </span>
              <input
                ref={input}
                type="file"
                hidden
                multiple={multiple}
                accept={kind === "video" ? VIDEO_TYPES.join(",") : kind === "image" ? IMAGE_TYPES.join(",") : [...IMAGE_TYPES, ...VIDEO_TYPES].join(",")}
                onChange={(e) => e.target.files && addFiles(e.target.files)}
              />
            </div>

            {pending.length > 0 && (
              <>
                <div className="console-media-grid" style={{ marginTop: 14 }}>
                  {pending.map((p) => (
                    <figure key={p.preview} className={`console-media-tile ${p.problem ? "bad" : ""}`}>
                      {p.file.type.startsWith("video/") ? <video src={p.preview} muted /> : <img src={p.preview} alt="" />}
                      <figcaption>
                        {p.file.name}
                        {p.problem && <span className="console-bad">{p.problem}</span>}
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <label className="studio-field" style={{ marginTop: 14 }}>
                  <span>Description for screen readers and Google (alt text)</span>
                  <input value={altText} onChange={(e) => setAltText(e.target.value)} maxLength={300} placeholder="e.g. Brow lamination result, soft natural arch" />
                </label>
                <div className="console-modal-foot">
                  <button className="studio-btn ghost" onClick={() => setPending([])} disabled={busy}>
                    Clear
                  </button>
                  <button className="studio-btn" onClick={save} disabled={busy}>
                    {busy ? "Uploading…" : `Upload and use ${pending.filter((p) => !p.problem).length > 1 ? "these" : "this"}`}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            <label className="studio-search">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or description" />
            </label>
            <div className="console-media-grid" style={{ marginTop: 14 }}>
              {library.length === 0 && <p className="studio-muted">No files yet. Upload one first.</p>}
              {library.map((m) => {
                const on = picked.includes(m.id);
                return (
                  <button
                    key={m.id}
                    className={`console-media-tile ${on ? "picked" : ""}`}
                    onClick={() => setPicked(multiple ? (on ? picked.filter((id) => id !== m.id) : [...picked, m.id]) : [m.id])}
                    aria-pressed={on}
                  >
                    {m.kind === "video" ? <video src={mediaUrl(m.url)} muted /> : <img src={mediaUrl(m.url)} alt={m.altText} loading="lazy" />}
                    <span className="console-media-name">{m.altText || m.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="console-modal-foot">
              <button className="studio-btn" onClick={chooseFromLibrary} disabled={!picked.length}>
                Use {picked.length > 1 ? `${picked.length} files` : "this file"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default MediaPicker;
