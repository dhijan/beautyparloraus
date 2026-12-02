import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  createLocation,
  createStat,
  deleteStat,
  discardContent,
  getContentSection,
  listAdminStats,
  listContentSections,
  listContentVersions,
  listLocations,
  publishContent,
  restoreContentVersion,
  saveContentDraft,
  updateLocation,
  updateStat,
} from "../api/adminApi";
import type { AdminLocation, ContentKey, ContentSection } from "../api/adminApi";
import { getBookingConfig } from "../api/bookingApi";
import type { Treatment } from "../api/bookingApi";
import type { HomepageStat } from "../types/homepage";
import { CONTENT_PAGES } from "../components/admin/contentSchema";
import { FieldList } from "../components/admin/ContentForm";
import ImageField from "../components/admin/ImageField";
import { fmtDateTime, useAction } from "../lib/adminUi";

/* ------------------------------------------------------- locations */

function LocationsEditor() {
  const [locations, setLocations] = useState<AdminLocation[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<AdminLocation>>({});
  const { busy, run, Messages } = useAction();

  const load = useCallback(() => listLocations().then(setLocations), []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const start = (l: AdminLocation | null) => {
    setEditing(l ? l.k : "new");
    setDraft(
      l || { name: "", short: "", address: "", phone: "", email: "", hours: "", mapUrl: "", imageUrl: "", badge: "", transit: "", note: "", tags: [], isActive: true, pickupEnabled: true }
    );
  };

  const save = () =>
    run(async () => {
      const body = { ...draft, tags: (draft.tags || []).filter(Boolean) };
      if (editing === "new") await createLocation(body);
      else if (editing) await updateLocation(editing, body);
      await load();
      setEditing(null);
    }, "Location saved. The website shows it straight away.");

  const set = (k: keyof AdminLocation, v: unknown) => setDraft({ ...draft, [k]: v });

  return (
    <div className="studio-card" style={{ marginTop: 14 }}>
      <div className="studio-card-head">
        <div>
          <span className="studio-eyebrow">Salon locations</span>
          <p className="studio-muted">Names, addresses, phone numbers, emails, opening hours, Google Maps links and pictures. Changes go live as soon as you save.</p>
        </div>
        <button className="studio-btn ghost" onClick={() => start(null)}>
          <i className="fa-solid fa-plus" aria-hidden="true"></i> Add location
        </button>
      </div>
      <Messages />
      <div className="console-cards">
        {locations.map((l) => (
          <div key={l.k} className={`console-card-row ${l.isActive ? "" : "muted"}`}>
            <div>
              <strong>{l.name}</strong>
              <div className="studio-muted">
                {l.address} · {l.phone || "no phone"} · {l.hours || "no hours"}
                {!l.isActive && " · Hidden"}
              </div>
            </div>
            <button className="studio-btn ghost" onClick={() => start(l)}>
              Edit
            </button>
          </div>
        ))}
      </div>

      {editing && (
        <div className="console-editor" style={{ marginTop: 16 }}>
          <h3>{editing === "new" ? "New location" : `Edit ${draft.short}`}</h3>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Full name</span>
              <input value={draft.name || ""} onChange={(e) => set("name", e.target.value)} />
            </label>
            <label className="studio-field">
              <span>Short name</span>
              <input value={draft.short || ""} onChange={(e) => set("short", e.target.value)} placeholder="e.g. Hornsby" />
            </label>
            <label className="studio-field">
              <span>Phone</span>
              <input value={draft.phone || ""} onChange={(e) => set("phone", e.target.value)} />
            </label>
            <label className="studio-field">
              <span>Email</span>
              <input type="email" value={draft.email || ""} onChange={(e) => set("email", e.target.value)} />
            </label>
          </div>
          <div className="console-fields" style={{ marginTop: 12 }}>
            <label className="studio-field">
              <span>Address</span>
              <input value={draft.address || ""} onChange={(e) => set("address", e.target.value)} />
            </label>
            <label className="studio-field">
              <span>Opening hours</span>
              <input value={draft.hours || ""} onChange={(e) => set("hours", e.target.value)} placeholder="Mon–Sat: 9am–7pm | Sun: 10am–5pm" />
              <small className="studio-muted">Bookable times come from each therapist's roster under Staff Roster.</small>
            </label>
            <label className="studio-field">
              <span>Google Maps link</span>
              <input value={draft.mapUrl || ""} onChange={(e) => set("mapUrl", e.target.value)} placeholder="https://maps.google.com/…" />
            </label>
            <label className="studio-field">
              <span>Getting here</span>
              <input value={draft.transit || ""} onChange={(e) => set("transit", e.target.value)} />
            </label>
            <label className="studio-field">
              <span>Badge (optional)</span>
              <input value={draft.badge || ""} onChange={(e) => set("badge", e.target.value)} placeholder="Flagship" />
            </label>
            <label className="studio-field">
              <span>Highlights (one per line)</span>
              <textarea rows={3} value={(draft.tags || []).join("\n")} onChange={(e) => set("tags", e.target.value.split("\n"))} />
            </label>
            <label className="studio-field">
              <span>Note</span>
              <textarea rows={2} value={draft.note || ""} onChange={(e) => set("note", e.target.value)} />
            </label>
            <ImageField label="Location picture" value={draft.imageUrl || ""} onChange={(url) => set("imageUrl", url)} folder="locations" />
            <label className="console-toggle">
              <input type="checkbox" checked={draft.isActive !== false} onChange={(e) => set("isActive", e.target.checked)} />
              <span>Open: show on the website and take bookings</span>
            </label>
            <label className="console-toggle">
              <input type="checkbox" checked={draft.pickupEnabled !== false} onChange={(e) => set("pickupEnabled", e.target.checked)} />
              <span>Customers can collect online orders here</span>
            </label>
          </div>
          <div className="console-modal-foot">
            <button className="studio-btn ghost" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save location"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------- homepage stats */

function StatsEditor() {
  const [stats, setStats] = useState<HomepageStat[]>([]);
  const { busy, run, Messages } = useAction();
  const load = useCallback(() => listAdminStats().then(setStats), []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const save = (s: HomepageStat) =>
    run(async () => {
      await updateStat(s.id, s);
      await load();
    }, "Statistic saved and live.");

  return (
    <div className="studio-card" style={{ marginTop: 14 }}>
      <span className="studio-eyebrow">Homepage statistics (numbers in the banner)</span>
      <p className="studio-muted">These save and go live straight away.</p>
      <Messages />
      <div className="console-cards">
        {stats.map((s, i) => (
          <div key={s.id} className="console-card-row">
            <div className="studio-field-grid" style={{ flex: 1, marginTop: 0 }}>
              <label className="studio-field">
                <span>Number</span>
                <input value={s.value} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              </label>
              <label className="studio-field">
                <span>After number</span>
                <input value={s.suffix} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, suffix: e.target.value } : x)))} placeholder="+" />
              </label>
              <label className="studio-field">
                <span>Label</span>
                <input value={s.label} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              </label>
              <label className="studio-field">
                <span>Order</span>
                <input type="number" value={s.displayOrder} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, displayOrder: Number(e.target.value) } : x)))} />
              </label>
            </div>
            <label className="console-toggle">
              <input type="checkbox" checked={s.isActive} onChange={(e) => setStats(stats.map((x, j) => (j === i ? { ...x, isActive: e.target.checked } : x)))} />
              <span>Show</span>
            </label>
            <button className="studio-btn ghost" disabled={busy} onClick={() => save(s)}>
              Save
            </button>
            <button
              className="studio-btn danger"
              disabled={busy}
              onClick={() =>
                window.confirm("Delete this statistic?") &&
                run(async () => {
                  await deleteStat(s.id);
                  await load();
                }, "Statistic deleted.")
              }
            >
              Delete
            </button>
          </div>
        ))}
      </div>
      <button
        className="studio-btn ghost"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await createStat({ value: "1", suffix: "", label: "New statistic", displayOrder: stats.length + 1, isActive: false });
            await load();
          }, "Statistic added. Fill it in, tick Show and save.")
        }
      >
        <i className="fa-solid fa-plus" aria-hidden="true"></i> Add statistic
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- page */

function AdminWebsite() {
  const [params, setParams] = useSearchParams();
  const active = (CONTENT_PAGES.find((p) => p.key === params.get("page"))?.key || "home") as ContentKey;
  const schema = CONTENT_PAGES.find((p) => p.key === active)!;

  const [status, setStatus] = useState<Record<string, { hasUnpublishedChanges: boolean; publishedAt: string | null }>>({});
  const [section, setSection] = useState<ContentSection | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [versions, setVersions] = useState<{ id: number; publishedAt: string; publishedBy: string }[] | null>(null);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const { busy, run, Messages, setError } = useAction();

  const refreshStatus = useCallback(
    () =>
      listContentSections()
        .then((list) => setStatus(Object.fromEntries(list.map((s) => [s.key, s]))))
        .catch(() => {}),
    []
  );

  useEffect(() => {
    refreshStatus();
    getBookingConfig()
      .then((c) => setTreatments(c.treatments))
      .catch(() => {});
  }, [refreshStatus]);

  useEffect(() => {
    let live = true;
    getContentSection(active)
      .then((s) => {
        if (!live) return;
        setSection(s);
        setDraft(JSON.parse(JSON.stringify(s.draft)));
        setDirty(false);
        setVersions(null);
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      live = false;
    };
  }, [active, setError]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const choose = (key: ContentKey) => {
    if (dirty && !window.confirm("You have unsaved changes on this page. Leave without saving?")) return;
    setSection(null);
    setDraft(null);
    setDirty(false);
    setParams({ page: key });
  };

  const apply = (s: ContentSection) => {
    setSection(s);
    setDraft(JSON.parse(JSON.stringify(s.draft)));
    setDirty(false);
    refreshStatus();
  };

  const saveDraft = () =>
    run(async () => {
      const saved = await saveContentDraft(active, draft as never);
      apply({ ...section!, ...saved, draft: saved.draft });
    }, "Draft saved. Visitors do not see it until you publish.");

  const preview = () =>
    run(async () => {
      if (dirty) {
        const saved = await saveContentDraft(active, draft as never);
        apply({ ...section!, ...saved, draft: saved.draft });
      }
      window.open(`${schema.previewPath}${schema.previewPath.includes("?") ? "&" : "?"}preview=1`, "_blank", "noopener");
    }, "Preview opened in a new tab.");

  const publish = () =>
    window.confirm("Publish these changes to the live website now?") &&
    run(async () => {
      const done = await publishContent(active, draft as never);
      apply({ ...section!, ...done });
    }, "Published. The website now shows your changes.");

  const discard = () =>
    window.confirm("Discard your unpublished changes and go back to what the website shows now?") &&
    run(async () => {
      const done = await discardContent(active);
      apply({ ...section!, ...done });
    }, "Changes discarded.");

  const showHistory = () =>
    run(async () => {
      setVersions(await listContentVersions(active));
    });

  const restore = (id: number | "defaults") =>
    window.confirm(
      id === "defaults"
        ? "Load the original wording and pictures into the editor? Nothing changes on the website until you publish."
        : "Load this earlier version into the editor? Nothing changes on the website until you publish."
    ) &&
    run(async () => {
      const done = await restoreContentVersion(active, id);
      apply({ ...section!, ...done });
      setVersions(null);
    }, "Loaded into the editor. Check it, then Publish.");

  const pageStatus = status[active];
  const ctx = useMemo(() => ({ treatments }), [treatments]);

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Website Management</div>
          <h1>{schema.title}</h1>
        </div>
        <span className="studio-muted" style={{ maxWidth: 520 }}>
          {schema.intro}
        </span>
      </header>

      <div className="console-two-col">
        <nav className="console-page-list" aria-label="Website pages">
          {CONTENT_PAGES.map((p) => (
            <button key={p.key} className={p.key === active ? "active" : ""} onClick={() => choose(p.key)}>
              <i className={`fa-solid ${p.icon}`} aria-hidden="true"></i>
              <span>{p.title}</span>
              {status[p.key]?.hasUnpublishedChanges && <span className="console-dot" title="Unpublished changes"></span>}
            </button>
          ))}
        </nav>

        <div>
          <div className="console-toolbar">
            <span className="studio-muted">
              {dirty
                ? "Unsaved changes"
                : pageStatus?.hasUnpublishedChanges
                  ? "Draft saved — not published yet"
                  : `Published ${fmtDateTime(section?.publishedAt)}${section?.publishedBy ? ` by ${section.publishedBy}` : ""}`}
            </span>
            <div className="console-toolbar-actions">
              <button className="studio-btn ghost" onClick={saveDraft} disabled={busy || !dirty}>
                Save draft
              </button>
              <button className="studio-btn ghost" onClick={preview} disabled={busy || !draft}>
                Preview
              </button>
              <button className="studio-btn ghost" onClick={discard} disabled={busy || (!dirty && !pageStatus?.hasUnpublishedChanges)}>
                Cancel changes
              </button>
              <button className="studio-btn" onClick={publish} disabled={busy || !draft || (!dirty && !pageStatus?.hasUnpublishedChanges)}>
                Publish
              </button>
            </div>
          </div>

          <Messages />

          {!draft ? (
            <p className="studio-muted">Loading…</p>
          ) : (
            <div className="studio-card">
              <FieldList
                fields={schema.fields}
                value={draft}
                onChange={(v) => {
                  setDraft(v);
                  setDirty(true);
                }}
                ctx={ctx}
              />
            </div>
          )}

          {active === "home" && <StatsEditor />}
          {active === "locationsPage" && <LocationsEditor />}

          <div className="studio-card" style={{ marginTop: 14 }}>
            <span className="studio-eyebrow">History</span>
            <p className="studio-muted">Go back to an earlier published version, or to the original website wording.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="studio-btn ghost" onClick={showHistory} disabled={busy}>
                Show earlier versions
              </button>
              <button className="studio-btn ghost" onClick={() => restore("defaults")} disabled={busy}>
                Load original wording
              </button>
            </div>
            {versions && (
              <ul className="console-plain-list">
                {versions.length === 0 && <li className="studio-muted">No earlier versions yet.</li>}
                {versions.map((v) => (
                  <li key={v.id}>
                    <span>
                      Published {fmtDateTime(v.publishedAt)} by {v.publishedBy || "setup"}
                    </span>
                    <button className="studio-btn ghost" onClick={() => restore(v.id)} disabled={busy}>
                      Load this version
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminWebsite;
