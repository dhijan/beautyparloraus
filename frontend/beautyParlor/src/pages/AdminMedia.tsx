import { useCallback, useEffect, useRef, useState } from "react";
import { deleteMedia, getMediaUsage, listMedia, replaceMedia, updateMedia } from "../api/adminApi";
import type { MediaItem } from "../api/adminApi";
import MediaPicker from "../components/admin/MediaPicker";
import { mediaUrl } from "../lib/media";
import { fmtDateTime, useAction } from "../lib/adminUi";

const sizeLabel = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Every picture and video uploaded for the website, with where each is used. */
function AdminMedia() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("");
  const [kind, setKind] = useState("");
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFolder, setUploadFolder] = useState("general");
  const [storage, setStorage] = useState("local");
  const replaceInput = useRef<HTMLInputElement>(null);
  const { busy, run, Messages } = useAction();

  const load = useCallback(
    () =>
      listMedia({ q, folder, kind, page }).then((r) => {
        setItems(r.items);
        setTotal(r.total);
        setFolders(r.folders);
        setStorage(r.storage);
      }),
    [q, folder, kind, page]
  );

  useEffect(() => {
    const t = window.setTimeout(() => load().catch(() => {}), 200);
    return () => window.clearTimeout(t);
  }, [load]);

  const open = (m: MediaItem) =>
    run(async () => {
      setSelected(await getMediaUsage(m.id));
    });

  const saveDetails = () =>
    selected &&
    run(async () => {
      const saved = await updateMedia(selected.id, { altText: selected.altText, folder: selected.folder, name: selected.name });
      setSelected({ ...selected, ...saved });
      await load();
    }, "Details saved.");

  const remove = () =>
    selected &&
    window.confirm(`Delete "${selected.name}" permanently?`) &&
    run(async () => {
      await deleteMedia(selected.id);
      setSelected(null);
      await load();
    }, "File deleted.");

  const replace = (file: File) =>
    selected &&
    run(async () => {
      const done = await replaceMedia(selected.id, file);
      setSelected(done);
      await load();
    }, "Replaced everywhere it is used.");

  const pages = Math.max(1, Math.ceil(total / 60));

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Website</div>
          <h1>Media Library</h1>
        </div>
        <div className="studio-head-actions">
          <select value={uploadFolder} onChange={(e) => setUploadFolder(e.target.value)} aria-label="Folder for new uploads" className="console-select">
            {folders.map((f) => (
              <option key={f} value={f}>
                Upload to: {f}
              </option>
            ))}
          </select>
          <button className="studio-btn" onClick={() => setUploadOpen(true)}>
            <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Upload pictures or videos
          </button>
        </div>
      </header>

      <Messages />

      <div className="studio-toolbar console-filters">
        <label className="studio-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search name or description"
          />
        </label>
        <select className="console-select" value={folder} onChange={(e) => { setFolder(e.target.value); setPage(1); }} aria-label="Folder">
          <option value="">All folders</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select className="console-select" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} aria-label="Type">
          <option value="">Pictures and videos</option>
          <option value="image">Pictures</option>
          <option value="video">Videos</option>
        </select>
        <span className="studio-muted">
          {total} file{total === 1 ? "" : "s"} · stored {storage === "s3" ? "in cloud storage" : "on the server's media volume"}
        </span>
      </div>

      <div className="console-two-col media">
        <div>
          <div className="console-media-grid big">
            {items.length === 0 && <p className="studio-muted">No files match. Upload pictures with the button above.</p>}
            {items.map((m) => (
              <button key={m.id} className={`console-media-tile ${selected?.id === m.id ? "picked" : ""}`} onClick={() => open(m)}>
                {m.kind === "video" ? <video src={mediaUrl(m.url)} muted /> : <img src={mediaUrl(m.url)} alt={m.altText} loading="lazy" />}
                <span className="console-media-name">{m.altText || m.name}</span>
              </button>
            ))}
          </div>
          {pages > 1 && (
            <div className="console-pager">
              <button className="studio-btn ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                ← Previous
              </button>
              <span className="studio-muted">
                Page {page} of {pages}
              </span>
              <button className="studio-btn ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next →
              </button>
            </div>
          )}
        </div>

        <aside className="studio-card console-sticky">
          {!selected ? (
            <p className="studio-muted">Choose a file to see where it is used, edit its description, replace or delete it.</p>
          ) : (
            <>
              <div className="console-media-large">
                {selected.kind === "video" ? <video src={mediaUrl(selected.url)} controls muted /> : <img src={mediaUrl(selected.url)} alt={selected.altText} />}
              </div>
              <p className="studio-muted" style={{ marginTop: 8 }}>
                {selected.width && selected.height ? `${selected.width} × ${selected.height} px · ` : ""}
                {sizeLabel(selected.size)} · uploaded {fmtDateTime(selected.createdAt)}
              </p>
              <div className="console-fields">
                <label className="studio-field">
                  <span>Name</span>
                  <input value={selected.name} onChange={(e) => setSelected({ ...selected, name: e.target.value })} />
                </label>
                <label className="studio-field">
                  <span>Description (alt text)</span>
                  <textarea rows={2} value={selected.altText} onChange={(e) => setSelected({ ...selected, altText: e.target.value })} />
                </label>
                <label className="studio-field">
                  <span>Folder</span>
                  <select value={selected.folder} onChange={(e) => setSelected({ ...selected, folder: e.target.value })}>
                    {folders.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="studio-field" style={{ marginTop: 12 }}>
                <span>Used on</span>
                {selected.usage?.length ? (
                  <ul className="console-plain-list">
                    {selected.usage.map((u) => (
                      <li key={u}>{u}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="studio-muted">Not used anywhere yet.</p>
                )}
              </div>
              <div className="console-modal-foot">
                <button className="studio-btn" onClick={saveDetails} disabled={busy}>
                  Save details
                </button>
                <button className="studio-btn ghost" onClick={() => replaceInput.current?.click()} disabled={busy}>
                  Replace file
                </button>
                <button className="studio-btn danger" onClick={remove} disabled={busy || Boolean(selected.usage?.length)} title={selected.usage?.length ? "Remove it from the pages listed first" : undefined}>
                  Delete
                </button>
                <input
                  ref={replaceInput}
                  type="file"
                  hidden
                  accept={selected.kind === "video" ? "video/mp4,video/webm" : "image/jpeg,image/png,image/webp"}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) replace(file);
                  }}
                />
              </div>
              {Boolean(selected.usage?.length) && (
                <p className="studio-muted">Files that are in use cannot be deleted. Replace it instead, or remove it from those pages first.</p>
              )}
            </>
          )}
        </aside>
      </div>

      <MediaPicker
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        multiple
        kind="any"
        folder={uploadFolder}
        title="Upload to the Media Library"
        onSelect={() => {
          setPage(1);
          load().catch(() => {});
        }}
      />
    </div>
  );
}

export default AdminMedia;
