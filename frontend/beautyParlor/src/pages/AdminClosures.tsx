import { useCallback, useEffect, useState } from "react";

import {
  createBlock,
  deleteBlock,
  getBlocks,
  getStudioContext,
} from "../api/studioApi";
import type { AffectedBooking, Block, RosterTherapist } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import StudioBar from "../components/admin/StudioBar";
import { useStudioScope } from "../lib/studioScope";
import { can, getAdminSession } from "../api/adminAuthApi";
import { dLabel, nextDays, sydneyToday, t12, t2m } from "../lib/booking";

const HOURS = (() => {
  const out: string[] = [];
  for (let m = 7 * 60; m <= 21 * 60; m += 30) {
    out.push(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
})();

function AdminClosures() {
  const session = getAdminSession();
  const canEdit = can(session, "closuresEdit");
  const isOwner = session?.role === "owner";

  const [studio, setStudio] = useStudioScope();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [staff, setStaff] = useState<RosterTherapist[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [affected, setAffected] = useState<AffectedBooking[] | null>(null);

  const [draft, setDraft] = useState({
    studio: session?.studio || (studio !== "all" ? studio : "all"),
    staffId: "all",
    date: sydneyToday(),
    from: "13:00",
    to: "15:00",
    reason: "",
  });

  const load = useCallback(async () => {
    try {
      setBlocks(await getBlocks(studio));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [studio]);

  useEffect(() => {
    getStudioContext()
      .then((ctx) => {
        setStudios(ctx.studios);
        setStaff(ctx.staff);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function add() {
    if (t2m(draft.from) >= t2m(draft.to)) {
      setError("The end time must be after the start.");
      return;
    }

    setBusy(true);
    try {
      const created = await createBlock(draft);
      setAffected(created.affected);
      setDraft({ ...draft, reason: "" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    setBusy(true);
    try {
      await deleteBlock(id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const studioShort = (key: string) =>
    key === "all" ? "All studios" : studios.find((s) => s.k === key)?.short || key;

  const labelFor = (block: Block) =>
    [
      dLabel(block.date),
      `${t12(block.from)}–${t12(block.to)}`,
      studioShort(block.studio),
      block.staffId === "all"
        ? "Everyone"
        : staff.find((s) => s.id === block.staffId)?.name || block.staffId,
    ].join(" · ");

  const draftStaff = staff.filter((s) => draft.studio === "all" || s.studio === draft.studio);

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Studio console</div>
          <h1>Closures &amp; blocked time</h1>
        </div>

        <div className="studio-head-actions">
          <StudioBar studios={studios} studio={studio} onChange={setStudio} />
        </div>
      </header>

      <p className="studio-muted">
        Blocked time disappears from the public booking flow immediately. Existing
        appointments are not cancelled automatically.
      </p>

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}

      {affected && (
        <div className="studio-card" role="status">
          <span className="studio-eyebrow">Closure added</span>
          {affected.length === 0 ? (
            <p className="studio-muted">No existing appointments fall in that time.</p>
          ) : (
            <>
              <p className="studio-error">
                {affected.length} appointment{affected.length === 1 ? "" : "s"} already
                booked in that time. Contact these guests and move them in the day view:
              </p>
              <ul className="studio-moves">
                {affected.map((b) => (
                  <li key={b.ref}>
                    <span>
                      {t12(b.time)} · {b.name} · {b.phone}
                    </span>
                    <span className="mono">{b.ref}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className="studio-split narrow-left">
        {canEdit ? (
          <div className="studio-card">
            <span className="studio-eyebrow">Add a closure</span>

            <div className="studio-field-stack">
              <label className="studio-field">
                <span>Studio</span>
                <select
                  value={draft.studio}
                  disabled={!isOwner}
                  onChange={(e) =>
                    setDraft({ ...draft, studio: e.target.value, staffId: "all" })
                  }
                >
                  {isOwner && <option value="all">All studios</option>}
                  {studios
                    .filter((s) => isOwner || s.k === session?.studio)
                    .map((s) => (
                      <option key={s.k} value={s.k}>
                        {s.short}
                      </option>
                    ))}
                </select>
              </label>

              <label className="studio-field">
                <span>Therapist</span>
                <select
                  value={draft.staffId}
                  onChange={(e) => setDraft({ ...draft, staffId: e.target.value })}
                >
                  <option value="all">Everyone</option>
                  {draftStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>Date</span>
                <select
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                >
                  {nextDays(90).map((d) => (
                    <option key={d} value={d}>
                      {dLabel(d)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>From</span>
                <select
                  value={draft.from}
                  onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {t12(h)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>To</span>
                <select
                  value={draft.to}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {t12(h)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>Reason</span>
                <input
                  value={draft.reason}
                  maxLength={160}
                  onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
                  placeholder="Training, stocktake, public holiday…"
                />
              </label>

              <button className="studio-btn full" onClick={add} disabled={busy}>
                Block this time
              </button>
            </div>
          </div>
        ) : (
          <div className="studio-card">
            <span className="studio-eyebrow">Closures</span>
            <p className="studio-muted">Ask a manager to add or remove blocked time.</p>
          </div>
        )}

        <div className="studio-stack">
          {loading ? (
            <p className="studio-muted">Loading closures…</p>
          ) : blocks.length === 0 ? (
            <div className="studio-card studio-empty">
              <h3>Nothing blocked</h3>
              <p>Every chair is open on the upcoming dates.</p>
            </div>
          ) : (
            blocks.map((b) => (
              <div className="studio-card studio-block-row" key={b.id}>
                <span className="studio-mark" aria-hidden="true">
                  ◷
                </span>

                <div>
                  <strong>{b.reason}</strong>
                  <div className="studio-eyebrow">{labelFor(b)}</div>
                </div>

                {canEdit && (isOwner || b.studio !== "all") && (
                  <button
                    className="studio-btn ghost"
                    onClick={() => remove(b.id)}
                    disabled={busy}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default AdminClosures;
