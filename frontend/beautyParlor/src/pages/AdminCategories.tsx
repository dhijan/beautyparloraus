import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import {
  archiveCategory,
  createCategory,
  deleteCategory,
  listAdminCategories,
  moveCategoryItems,
  reorderCategories,
  updateCategory,
} from "../api/adminApi";
import type { ShopCategoryRecord } from "../types/shop";
import ImageField from "../components/admin/ImageField";
import { mediaUrl } from "../lib/media";
import { useAction } from "../lib/adminUi";

interface Props {
  kind: "product" | "service";
}

const blank = { name: "", description: "", imageUrl: "", parentId: "", isActive: true };

/** Product or service categories: add, rename, picture, order, hide, archive. */
function AdminCategories({ kind }: Props) {
  const [list, setList] = useState<ShopCategoryRecord[]>([]);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState(blank);
  const [moveTo, setMoveTo] = useState("");
  const { busy, run, Messages } = useAction();
  const noun = kind === "product" ? "products" : "services";

  const load = useCallback(() => listAdminCategories(kind).then(setList), [kind]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const live = list.filter((c) => !c.archived);
  const archived = list.filter((c) => c.archived);

  const start = (c: ShopCategoryRecord | null) => {
    setEditing(c ? c.id : "new");
    setMoveTo("");
    setForm(
      c
        ? { name: c.name, description: c.description, imageUrl: c.imageUrl, parentId: c.parentId ? String(c.parentId) : "", isActive: c.isActive }
        : blank
    );
  };

  const save = () =>
    run(async () => {
      const body = {
        name: form.name,
        description: form.description,
        imageUrl: form.imageUrl,
        parentId: form.parentId ? Number(form.parentId) : null,
        isActive: form.isActive,
      };
      if (editing === "new") await createCategory({ kind, ...body });
      else if (editing) await updateCategory(editing, body);
      await load();
      setEditing(null);
    }, editing === "new" ? "Category added. It appears on the website once it has active " + noun + "." : "Category saved.");

  const move = (index: number, dir: -1 | 1) =>
    run(async () => {
      const ids = live.map((c) => c.id);
      const [id] = ids.splice(index, 1);
      ids.splice(index + dir, 0, id);
      await reorderCategories(ids);
      await load();
    }, "Order saved.");

  const current = typeof editing === "number" ? list.find((c) => c.id === editing) : null;

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">{kind === "product" ? "Shop" : "Services"}</div>
          <h1>{kind === "product" ? "Product categories" : "Service categories"}</h1>
        </div>
        <div className="studio-head-actions">
          <span className="studio-muted" style={{ maxWidth: 360 }}>
            Renaming a category keeps every {kind === "product" ? "product" : "service, booking and staff qualification"} attached.
          </span>
          <button className="studio-btn" onClick={() => start(null)}>
            <i className="fa-solid fa-plus" aria-hidden="true"></i> Add category
          </button>
        </div>
      </header>

      <Messages />

      {editing && (
        <div className="studio-card console-editor">
          <h2 className="console-h2">{editing === "new" ? "New category" : `Edit ${current?.name}`}</h2>
          <div className="console-editor-grid">
            <div className="console-fields">
              <label className="studio-field">
                <span>Name</span>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
              </label>
              <label className="studio-field">
                <span>Description</span>
                <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </label>
              <label className="studio-field">
                <span>Sits inside (optional subcategory)</span>
                <select value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
                  <option value="">Top level</option>
                  {live
                    .filter((c) => c.id !== editing)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="console-toggle">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                <span>Show on the website</span>
              </label>
            </div>
            <div className="console-fields">
              <ImageField label="Category picture" value={form.imageUrl} onChange={(url) => setForm({ ...form, imageUrl: url })} folder="categories" />
              {current && current.itemCount > 0 && (
                <div className="console-subgroup">
                  <span className="studio-eyebrow">Move everything to another category</span>
                  <p className="studio-muted">
                    {current.itemCount} {noun} are in this category. Move them before archiving it.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <select className="console-select" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                      <option value="">Choose a category…</option>
                      {live
                        .filter((c) => c.id !== current.id)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <button
                      className="studio-btn ghost"
                      disabled={!moveTo || busy}
                      onClick={() =>
                        window.confirm(`Move all ${current.itemCount} ${noun}?`) &&
                        run(async () => {
                          const r = await moveCategoryItems(current.id, Number(moveTo));
                          await load();
                          return r;
                        }, "Moved.")
                      }
                    >
                      Move
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="console-modal-foot">
            {current && (
              <>
                <button
                  className="studio-btn ghost"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await archiveCategory(current.id, true);
                      await load();
                      setEditing(null);
                    }, "Category archived.")
                  }
                >
                  Archive
                </button>
                <button
                  className="studio-btn danger"
                  disabled={busy}
                  onClick={() =>
                    window.confirm(`Delete ${current.name}? Only categories that were never used can be deleted.`) &&
                    run(async () => {
                      await deleteCategory(current.id);
                      await load();
                      setEditing(null);
                    }, "Category deleted.")
                  }
                >
                  Delete
                </button>
              </>
            )}
            <button className="studio-btn ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy || form.name.trim().length < 2}>
              {busy ? "Saving…" : "Save category"}
            </button>
          </div>
        </div>
      )}

      <div className="studio-card studio-table-card scroll-x">
        <table className="console-table full">
          <thead>
            <tr>
              <th>Order</th>
              <th></th>
              <th>Category</th>
              <th className="num">{kind === "product" ? "Products" : "Services"}</th>
              <th>Website</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {live.map((c, i) => (
              <tr key={c.id}>
                <td>
                  <span className="console-sort-btns">
                    <button className="studio-icon-btn" disabled={i === 0 || busy} onClick={() => move(i, -1)} aria-label={`Move ${c.name} up`}>
                      ↑
                    </button>
                    <button className="studio-icon-btn" disabled={i === live.length - 1 || busy} onClick={() => move(i, 1)} aria-label={`Move ${c.name} down`}>
                      ↓
                    </button>
                  </span>
                </td>
                <td>{c.imageUrl ? <img className="console-thumb" src={mediaUrl(c.imageUrl)} alt="" /> : <span className="console-thumb empty" />}</td>
                <td>
                  <strong>{c.name}</strong>
                  {c.parentId && <span className="studio-muted"> · in {list.find((p) => p.id === c.parentId)?.name}</span>}
                  {c.description && <div className="studio-muted">{c.description}</div>}
                </td>
                <td className="num">
                  {c.activeItemCount} active / {c.itemCount}
                </td>
                <td>{c.isActive ? <span className="studio-badge confirmed">Shown</span> : <span className="studio-badge">Hidden</span>}</td>
                <td>
                  <button className="studio-btn ghost" onClick={() => start(c)}>
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {archived.length > 0 && (
        <div className="studio-card">
          <span className="studio-eyebrow">Archived</span>
          <ul className="console-plain-list">
            {archived.map((c) => (
              <li key={c.id}>
                <span>{c.name}</span>
                <button
                  className="studio-btn ghost"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await archiveCategory(c.id, false);
                      await load();
                    }, "Category restored.")
                  }
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="studio-muted">
        Assign {noun} to a category when you edit them under{" "}
        <Link to={kind === "product" ? "/admin/products" : "/admin/treatments"}>{kind === "product" ? "Products" : "Services"}</Link>.
      </p>
    </div>
  );
}

export default AdminCategories;
