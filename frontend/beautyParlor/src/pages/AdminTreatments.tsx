import { useEffect, useMemo, useState } from "react";

import { createTreatment, getTreatments, updateTreatment } from "../api/studioApi";
import { can, getAdminSession } from "../api/adminAuthApi";
import type { Treatment } from "../api/bookingApi";

const DURATIONS = [5, 10, 15, 20, 30, 40, 45, 60, 75, 90, 120, 150];

type Patch = Partial<
  Pick<Treatment, "dur" | "price" | "isActive" | "title" | "label" | "description">
>;

function AdminTreatments() {
  const [rows, setRows] = useState<Treatment[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", label: "", description: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const canEdit = can(getAdminSession(), "treatmentsEdit");
  const [adding, setAdding] = useState(false);
  const [fresh, setFresh] = useState({ title: "", label: "", dur: 30, price: "", description: "" });

  useEffect(() => {
    getTreatments()
      .then(setRows)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Categories drive the filters on /services and step 1 of /book, so the
  // field suggests the ones already in use instead of inviting a typo.
  const labels = useMemo(
    () => Array.from(new Set(rows.map((r) => r.label))).sort(),
    [rows]
  );

  async function save(number: string, patch: Patch) {
    const before = rows;
    setRows(rows.map((r) => (r.number === number ? { ...r, ...patch } : r)));

    try {
      await updateTreatment(number, patch);
      setError("");
    } catch (e) {
      setError((e as Error).message);
      setRows(before);
    }
  }

  async function addTreatment() {
    const price = Number(fresh.price);
    if (!fresh.title.trim() || !fresh.label.trim() || fresh.price === "" || !Number.isFinite(price)) {
      setError("Name, category and price are required.");
      return;
    }

    try {
      const created = await createTreatment({
        title: fresh.title.trim(),
        label: fresh.label.trim(),
        dur: fresh.dur,
        price,
        description: fresh.description.trim(),
      });
      setRows([...rows, created]);
      setFresh({ title: "", label: "", dur: 30, price: "", description: "" });
      setAdding(false);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function startEdit(t: Treatment) {
    setEditing(t.number);
    setDraft({ title: t.title, label: t.label, description: t.description });
  }

  async function saveEdit(number: string) {
    if (!draft.title.trim() || !draft.label.trim()) {
      setError("Name and category cannot be empty.");
      return;
    }

    await save(number, {
      title: draft.title.trim(),
      label: draft.label.trim(),
      description: draft.description.trim(),
    });

    setEditing(null);
  }

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Studio console</div>
          <h1>Service menu</h1>
        </div>

        <div className="studio-head-actions">
          <span className="studio-muted">
            One menu for every studio — it drives /services and online booking.
            Existing appointments keep the price they were booked at.
          </span>
          {canEdit && (
            <button className="studio-btn" onClick={() => setAdding(!adding)}>
              {adding ? "Close" : "＋ New treatment"}
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}

      {!canEdit && (
        <p className="studio-muted">Only the owner can change the menu and prices.</p>
      )}

      {adding && canEdit && (
        <div className="studio-card">
          <span className="studio-eyebrow">New treatment</span>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Name</span>
              <input
                value={fresh.title}
                maxLength={160}
                onChange={(e) => setFresh({ ...fresh, title: e.target.value })}
              />
            </label>
            <label className="studio-field">
              <span>Category</span>
              <input
                list="studio-menu-labels"
                value={fresh.label}
                maxLength={80}
                onChange={(e) => setFresh({ ...fresh, label: e.target.value })}
              />
            </label>
            <label className="studio-field">
              <span>Duration</span>
              <select
                value={fresh.dur}
                onChange={(e) => setFresh({ ...fresh, dur: Number(e.target.value) })}
              >
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d} min
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-field">
              <span>Price (AUD)</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={fresh.price}
                onChange={(e) => setFresh({ ...fresh, price: e.target.value })}
              />
            </label>
            <label className="studio-field" style={{ gridColumn: "1 / -1" }}>
              <span>Description shown on /services</span>
              <textarea
                rows={2}
                value={fresh.description}
                onChange={(e) => setFresh({ ...fresh, description: e.target.value })}
              />
            </label>
          </div>
          <div className="studio-card-foot">
            <button className="studio-btn" onClick={addTreatment}>
              Add to menu
            </button>
            <span className="studio-muted">
              A new category is only bookable once a manager ticks it for a
              therapist under Roster → Skills.
            </span>
          </div>
        </div>
      )}

      <div className="studio-card studio-table-card">
        <div className="studio-table-head studio-menu-row">
          <span>Treatment</span>
          <span>Category</span>
          <span>Duration</span>
          <span>Price</span>
          <span>Status</span>
          <span></span>
        </div>

        {loading ? (
          <p className="studio-muted studio-pad">Loading the menu…</p>
        ) : (
          rows.map((t) =>
            editing === t.number ? (
              <div className="studio-table-row" key={t.number}>
                <div className="studio-field-stack" style={{ width: "100%" }}>
                  <label className="studio-field">
                    <span>Name</span>
                    <input
                      value={draft.title}
                      onChange={(e) =>
                        setDraft({ ...draft, title: e.target.value })
                      }
                    />
                  </label>

                  <label className="studio-field">
                    <span>Category</span>
                    <input
                      list="studio-menu-labels"
                      value={draft.label}
                      onChange={(e) =>
                        setDraft({ ...draft, label: e.target.value })
                      }
                    />
                  </label>

                  <label className="studio-field">
                    <span>Description shown on /services</span>
                    <textarea
                      rows={3}
                      value={draft.description}
                      onChange={(e) =>
                        setDraft({ ...draft, description: e.target.value })
                      }
                    />
                  </label>

                  <div className="studio-drawer-actions">
                    <button
                      className="studio-btn solid"
                      onClick={() => saveEdit(t.number)}
                    >
                      Save
                    </button>
                    <button
                      className="studio-btn ghost"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="studio-table-row studio-menu-row" key={t.number}>
                <span className="studio-cell-name">
                  <span className="studio-ref">{t.number}</span>
                  {t.title}
                </span>

                <span className="studio-muted">{t.label}</span>

                <select
                  value={t.dur}
                  disabled={!canEdit}
                  aria-label={`${t.title} duration`}
                  onChange={(e) => save(t.number, { dur: Number(e.target.value) })}
                >
                  {/* A duration already set outside the list still shows. */}
                  {(DURATIONS.includes(t.dur)
                    ? DURATIONS
                    : [t.dur, ...DURATIONS]
                  ).map((d) => (
                    <option key={d} value={d}>
                      {d} min
                    </option>
                  ))}
                </select>

                <span className="studio-price">
                  <em>$</em>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    disabled={!canEdit}
                    aria-label={`${t.title} price`}
                    value={t.price}
                    onChange={(e) =>
                      setRows(
                        rows.map((r) =>
                          r.number === t.number
                            ? { ...r, price: Number(e.target.value) }
                            : r
                        )
                      )
                    }
                    onBlur={(e) => {
                      const price = Number(e.target.value);
                      if (!Number.isFinite(price) || price < 0) {
                        setError("Price must be zero or more.");
                        return;
                      }
                      save(t.number, { price });
                    }}
                  />
                </span>

                <button
                  className={`studio-status ${t.isActive ? "on" : ""}`}
                  disabled={!canEdit}
                  aria-pressed={t.isActive}
                  onClick={() => save(t.number, { isActive: !t.isActive })}
                >
                  {t.isActive ? "Bookable" : "Hidden"}
                </button>

                {canEdit ? (
                  <button className="studio-btn ghost" onClick={() => startEdit(t)}>
                    Edit
                  </button>
                ) : (
                  <span></span>
                )}
              </div>
            )
          )
        )}
      </div>

      <datalist id="studio-menu-labels">
        {labels.map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>
    </div>
  );
}

export default AdminTreatments;
