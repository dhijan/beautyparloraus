import { useCallback, useEffect, useState } from "react";

import {
  deleteShift,
  getRoster,
  getStudioContext,
  setShift,
  updateStaffHours,
  updateStaffSkills,
} from "../api/studioApi";
import { can, getAdminSession } from "../api/adminAuthApi";
import { ApiError } from "../api/http";
import type { RosterTherapist, Shift } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import StudioBar from "../components/admin/StudioBar";
import { useStudioScope } from "../lib/studioScope";
import { WD, t12, t2m, dLabel, nextDays, sydneyToday } from "../lib/booking";

/** Monday first — how a roster is actually read. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

const DEFAULT_SHIFT: [string, string] = ["9:30", "17:30"];

/** The shift to fall back on when switching a day back on. */
const baseShift = (staff: RosterTherapist): [string, string] => {
  const firstOn = WEEK.find((d) => staff.hours[String(d)]);
  return firstOn === undefined ? DEFAULT_SHIFT : staff.hours[String(firstOn)];
};

function AdminRoster() {
  const [studio, setStudio] = useStudioScope();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [staff, setStaff] = useState<RosterTherapist[]>([]);
  const [hourOptions, setHourOptions] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [conflicts, setConflicts] = useState<
    { therapist: string; items: { ref: string; date: string; time: string; name: string }[] } | null
  >(null);
  const canEdit = can(getAdminSession(), "rosterEdit");
  const [categories, setCategories] = useState<string[]>([]);
  const [skillsFor, setSkillsFor] = useState<string | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [dayDraft, setDayDraft] = useState({
    staffId: "",
    date: sydneyToday(),
    studio: "",
    from: DEFAULT_SHIFT[0],
    to: DEFAULT_SHIFT[1],
  });

  const load = useCallback(async () => {
    try {
      const data = await getRoster(studio);
      setStaff(data.staff);
      setShifts(data.shifts);
      setHourOptions(data.hourOptions);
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
        setCategories(Array.from(new Set(ctx.treatments.map((t) => t.label))));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function save(id: string, hours: Record<string, [string, string]>) {
    // Optimistic: the grid is a lot of small toggles and waiting on each one
    // makes the roster feel broken.
    setStaff((prev) => prev.map((s) => (s.id === id ? { ...s, hours } : s)));

    try {
      const saved = await updateStaffHours(id, hours);
      setError("");
      // Appointments already booked outside the new hours are kept, but the
      // studio needs to move them.
      setConflicts(saved.conflicts.length ? { therapist: saved.name, items: saved.conflicts } : null);
    } catch (e) {
      setError((e as Error).message);
      await load();
    }
  }

  async function toggleSkill(s: RosterTherapist, label: string) {
    const cats = s.cats.includes(label) ? s.cats.filter((c) => c !== label) : [...s.cats, label];
    setStaff((prev) => prev.map((x) => (x.id === s.id ? { ...x, cats } : x)));

    try {
      await updateStaffSkills(s.id, cats);
      setError("");
    } catch (e) {
      setError((e as Error).message);
      await load();
    }
  }

  /** A 409 lists the appointments that would no longer fit; show them. */
  function showError(e: unknown, therapist: string) {
    const items = e instanceof ApiError ? (e.data.conflicts as { ref: string; date: string; time: string; name: string }[]) : null;
    setConflicts(items?.length ? { therapist, items } : null);
    setError((e as Error).message);
  }

  async function assignDay() {
    if (!dayDraft.staffId || !dayDraft.studio) {
      setError("Pick a therapist and a studio for the day.");
      return;
    }
    if (t2m(dayDraft.from) >= t2m(dayDraft.to)) {
      setError("A shift has to finish after it starts.");
      return;
    }

    try {
      await setShift(dayDraft);
      setConflicts(null);
      await load();
    } catch (e) {
      showError(e, staff.find((s) => s.id === dayDraft.staffId)?.name || "This therapist");
    }
  }

  async function clearDay(shift: Shift) {
    try {
      await deleteShift(shift.id);
      setConflicts(null);
      await load();
    } catch (e) {
      showError(e, shift.staffName);
    }
  }

  const studioName = (key: string) => studios.find((x) => x.k === key)?.short || key;

  function toggleDay(s: RosterTherapist, day: number) {
    if (!canEdit) return;
    const hours = { ...s.hours };

    if (hours[String(day)]) delete hours[String(day)];
    else hours[String(day)] = baseShift(s);

    save(s.id, hours);
  }

  /** The editor sets one span across every working day, as the design does. */
  function setSpan(s: RosterTherapist, index: 0 | 1, value: string) {
    const hours: Record<string, [string, string]> = {};

    Object.entries(s.hours).forEach(([day, span]) => {
      hours[day] = index === 0 ? [value, span[1]] : [span[0], value];
    });

    const bad = Object.values(hours).find((span) => t2m(span[0]) >= t2m(span[1]));

    if (bad) {
      setError("A shift has to finish after it starts.");
      return;
    }

    save(s.id, hours);
  }

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Studio console</div>
          <h1>Staff roster</h1>
        </div>

        <StudioBar studios={studios} studio={studio} onChange={setStudio} />
      </header>

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}

      {!canEdit && (
        <p className="studio-muted">You can view the roster. Ask a manager to change hours.</p>
      )}

      {conflicts && (
        <div className="studio-card" role="status">
          <span className="studio-eyebrow">Check these appointments</span>
          <p className="studio-error">
            {conflicts.therapist} has {conflicts.items.length} booking
            {conflicts.items.length === 1 ? "" : "s"} outside the new hours. They have
            not been cancelled — move them in the day view:
          </p>
          <ul className="studio-moves">
            {conflicts.items.map((c) => (
              <li key={c.ref}>
                <span>
                  {dLabel(c.date)} {t12(c.time)} · {c.name}
                </span>
                <span className="mono">{c.ref}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="studio-stack">
        {loading ? (
          <p className="studio-muted">Loading the roster…</p>
        ) : (
          staff.map((s) => {
            const span = baseShift(s);

            return (
              <div className="studio-card studio-roster-row" key={s.id}>
                <div className="studio-cell-name">
                  <span className="studio-avatar">{s.name.slice(0, 1)}</span>
                  <span>
                    <strong>{s.name}</strong>
                    <span className="studio-eyebrow">
                      {s.role} ·{" "}
                      {studios.find((x) => x.k === s.studio)?.short || s.studio}
                    </span>
                  </span>
                </div>

                <div className="studio-week">
                  {WEEK.map((day) => {
                    const shift = s.hours[String(day)];

                    return (
                      <button
                        key={day}
                        className={`studio-day-toggle ${shift ? "on" : ""}`}
                        disabled={!canEdit}
                        aria-pressed={Boolean(shift)}
                        onClick={() => toggleDay(s, day)}
                      >
                        <span>{WD[day]}</span>
                        <span>
                          {shift
                            ? `${shift[0].split(":")[0]}–${shift[1].split(":")[0]}`
                            : "Off"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="studio-span" style={{ flexWrap: "wrap" }}>
                  <button
                    className="studio-btn ghost"
                    onClick={() => setSkillsFor(skillsFor === s.id ? null : s.id)}
                    aria-expanded={skillsFor === s.id}
                  >
                    Skills ({s.cats.length})
                  </button>
                  <select
                    value={span[0]}
                    disabled={!canEdit}
                    aria-label={`${s.name} start time`}
                    onChange={(e) => setSpan(s, 0, e.target.value)}
                  >
                    {hourOptions.map((h) => (
                      <option key={h} value={h}>
                        {t12(h)}
                      </option>
                    ))}
                  </select>

                  <span className="studio-muted">to</span>

                  <select
                    value={span[1]}
                    disabled={!canEdit}
                    aria-label={`${s.name} finish time`}
                    onChange={(e) => setSpan(s, 1, e.target.value)}
                  >
                    {hourOptions.map((h) => (
                      <option key={h} value={h}>
                        {t12(h)}
                      </option>
                    ))}
                  </select>
                </div>

                {skillsFor === s.id && (
                  <div className="studio-pills tight" role="group" aria-label={`${s.name} skills`} style={{ flexBasis: "100%", flexWrap: "wrap" }}>
                    {categories.map((label) => (
                      <button
                        key={label}
                        className={s.cats.includes(label) ? "active" : ""}
                        aria-pressed={s.cats.includes(label)}
                        disabled={!canEdit}
                        onClick={() => toggleSkill(s, label)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <header className="studio-head" style={{ marginTop: 34 }}>
        <div>
          <div className="studio-eyebrow">Cover</div>
          <h2>Day assignments</h2>
        </div>

        <span className="studio-muted">
          Sends someone to another studio for one date. That day's studio and hours replace their usual ones
          for booking and the diary.
        </span>
      </header>

      <div className="studio-split narrow-left">
        {canEdit && (
          <div className="studio-card">
            <span className="studio-eyebrow">Assign a day</span>

            <div className="studio-field-stack">
              <label className="studio-field">
                <span>Therapist</span>
                <select value={dayDraft.staffId} onChange={(e) => setDayDraft({ ...dayDraft, staffId: e.target.value })}>
                  <option value="">Pick a therapist</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {studioName(s.studio)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>Date</span>
                <select value={dayDraft.date} onChange={(e) => setDayDraft({ ...dayDraft, date: e.target.value })}>
                  {nextDays(60).map((d) => (
                    <option key={d} value={d}>
                      {dLabel(d)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>Studio that day</span>
                <select value={dayDraft.studio} onChange={(e) => setDayDraft({ ...dayDraft, studio: e.target.value })}>
                  <option value="">Pick a studio</option>
                  {studios.map((s) => (
                    <option key={s.k} value={s.k}>
                      {s.short}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>From</span>
                <select value={dayDraft.from} onChange={(e) => setDayDraft({ ...dayDraft, from: e.target.value })}>
                  {hourOptions.map((h) => (
                    <option key={h} value={h}>
                      {t12(h)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="studio-field">
                <span>To</span>
                <select value={dayDraft.to} onChange={(e) => setDayDraft({ ...dayDraft, to: e.target.value })}>
                  {hourOptions.map((h) => (
                    <option key={h} value={h}>
                      {t12(h)}
                    </option>
                  ))}
                </select>
              </label>

              <button className="studio-btn full" onClick={assignDay}>
                Assign the day
              </button>
            </div>
          </div>
        )}

        <div className="studio-stack">
          {shifts.length === 0 ? (
            <div className="studio-card studio-empty">
              <h3>Nobody is covering elsewhere</h3>
              <p>Everyone is on their usual studio and hours.</p>
            </div>
          ) : (
            shifts.map((s) => (
              <div className="studio-card studio-block-row" key={s.id}>
                <span className="studio-mark">✳</span>

                <div>
                  <strong>
                    {s.staffName} · {studioName(s.studio)}
                  </strong>
                  <div className="studio-eyebrow">
                    {dLabel(s.date)} · {t12(s.from)}–{t12(s.to)} · usually {studioName(s.homeStudio)}
                  </div>
                </div>

                {canEdit && (
                  <button className="studio-btn ghost" onClick={() => clearDay(s)}>
                    Clear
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

export default AdminRoster;
