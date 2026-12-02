import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { createBooking, getBookingConfig, getSlots } from "../api/bookingApi";
import type { Booking, BookingConfig, PaymentOption, Slot } from "../api/bookingApi";
import {
  MON,
  WD,
  dLabel,
  dParts,
  depositFor,
  icsFor,
  itemsLabel,
  money,
  money2,
  nextDays,
  t12,
} from "../lib/booking";
import { useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import QrPass from "../components/QrPass";

const STEP_LABELS = [
  "Studio",
  "Treatments",
  "Therapist",
  "Date & time",
  "Details",
  "Payment",
  "Confirmed",
];

const DAYS_AHEAD = 14;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const phoneOk = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return /^[+\d\s()-]+$/.test(value.trim()) && digits.length >= 8 && digits.length <= 15;
};

function Book() {
  const [params] = useSearchParams();
  const global = useSection("global");
  useSeo("book");
  const BIZ = {
    phone: global.phone,
    tel: `tel:${global.phone.replace(/[^\d+]/g, "")}`,
    policy: global.walkInPolicy,
  };

  const [config, setConfig] = useState<BookingConfig | null>(null);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState(0);
  const [cat, setCat] = useState(params.get("cat") || "all");
  const [studio, setStudio] = useState<string | null>(params.get("studio"));
  const [serviceIds, setServiceIds] = useState<string[]>(params.get("treatment") ? [String(params.get("treatment"))] : []);
  const [staffId, setStaffId] = useState("any");
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);

  const [slotState, setSlotState] = useState<{ key: string; slots: Slot[] }>({
    key: "",
    slots: [],
  });

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false);

  const [pay, setPay] = useState<PaymentOption>("in_store");

  const [booked, setBooked] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const studios = useMemo(() => config?.studios ?? [], [config]);
  const treatments = useMemo(() => config?.treatments ?? [], [config]);
  const roster = useMemo(() => config?.staff ?? [], [config]);
  const policy = config?.policy;
  const paymentOptions: PaymentOption[] = policy?.paymentOptions?.length ? policy.paymentOptions : ["in_store"];
  const onlinePay = pay === "full" || pay === "deposit";
  const maxTreatments = policy?.maxTreatments ?? 4;
  const cutoffHours = policy?.cutoffHours ?? 24;

  const chosen = serviceIds
    .map((id) => treatments.find((t) => t.number === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  const totalDur = chosen.reduce((n, t) => n + t.dur, 0);
  const totalPrice = chosen.reduce((n, t) => n + t.price, 0);
  const deposit = chosen.length ? depositFor(totalPrice) : 0;
  const payToday = pay === "full" ? totalPrice : pay === "deposit" ? deposit : 0;

  const studioRec = studios.find((s) => s.k === studio) || null;
  const staffPick = staffId === "any" ? null : roster.find((s) => s.id === staffId);
  const days = nextDays(Math.min(DAYS_AHEAD, policy?.maxDaysAhead ?? DAYS_AHEAD), policy?.today);

  // Therapists at this studio qualified for every chosen treatment (by the
  // category's stable id; older data falls back to the category name).
  const staffPool = roster.filter(
    (s) =>
      s.studio === studio &&
      chosen.every((t) =>
        t.categoryId !== null && s.categoryIds ? s.categoryIds.includes(t.categoryId) : (s.cats || []).includes(t.label)
      )
  );
  // Treatments offered at the chosen studio.
  const offeredHere = (t: { locations: string[] }) => !studio || !t.locations?.length || t.locations.includes(studio);

  useEffect(() => {
    getBookingConfig()
      .then((data) => {
        setConfig(data);
        const options = data.policy.paymentOptions || ["in_store"];
        setPay(options.includes("deposit") ? "deposit" : options[0]);
        // Coming from a location or service page: skip ahead.
        const fromStudio = params.get("studio");
        if (fromStudio && data.studios.some((s) => s.k === fromStudio)) setStep(params.get("treatment") ? 2 : 1);
        else setStudio(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
    // Read the link's choices once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Availability is the server's call, not ours — re-ask whenever the shape of
  // the appointment changes. Results are keyed so stale ones never show.
  const slotKey =
    studio && serviceIds.length && date
      ? `${studio}|${serviceIds.join(",")}|${date}|${staffId}`
      : "";

  useEffect(() => {
    if (!slotKey || !studio || !date) return;

    let live = true;

    getSlots({ studio, date, treatments: serviceIds, staff: staffId })
      .then((data) => {
        if (live) setSlotState({ key: slotKey, slots: data.slots });
      })
      .catch((e: Error) => {
        if (live) {
          setSlotState({ key: slotKey, slots: [] });
          setError(e.message);
        }
      });

    return () => {
      live = false;
    };
    // serviceIds is captured through slotKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey]);

  const slots = slotState.key === slotKey ? slotState.slots : [];
  const slotsLoading = Boolean(slotKey) && slotState.key !== slotKey;
  const openCount = slots.filter((s) => s.ok).length;

  const detailsProblem = !name.trim()
    ? "Enter your full name."
    : !phoneOk(phone)
      ? "Enter a valid mobile number."
      : !EMAIL_RE.test(email.trim())
        ? "Enter a valid email address for your confirmation."
        : !consent
          ? "Please accept the cancellation policy."
          : "";

  const stepReady = [
    Boolean(studio),
    chosen.length > 0,
    staffPool.length > 0,
    Boolean(date && time),
    !detailsProblem,
    true,
  ];

  // A chip is reachable once every step before it has what it needs.
  const reachable = (target: number) =>
    !booked && (target <= step || stepReady.slice(0, target).every(Boolean));

  const ready = step === 6 || stepReady[step];

  function toggleService(number: string) {
    setError("");
    setTime(null);
    setStaffId("any");
    setServiceIds((current) =>
      current.includes(number)
        ? current.filter((n) => n !== number)
        : current.length >= maxTreatments
          ? current
          : [...current, number]
    );
  }

  async function confirm() {
    if (!studio || !chosen.length || !date || !time) return;

    setSaving(true);
    setError("");

    let created: Awaited<ReturnType<typeof createBooking>>;

    try {
      created = await createBooking({
        studio,
        treatments: serviceIds,
        staffId,
        date,
        time,
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        notes: notes.trim(),
        paymentOption: pay,
      });
    } catch (e) {
      // Most likely the slot went while the form was being filled in.
      setError((e as Error).message);
      setTime(null);
      setStep(3);
      setSaving(false);
      return;
    }

    // Paying online: the time is held for a short while and the guest pays on
    // Stripe's page. The booking is confirmed when Stripe confirms payment.
    if (created.checkoutUrl) {
      window.location.assign(created.checkoutUrl);
      return;
    }

    setBooked(created);
    setStep(6);
    setSaving(false);
  }

  function next() {
    if (step === 6 || saving) return;
    if (step === 4 && detailsProblem) {
      setTouched(true);
      return;
    }
    if (!ready) return;
    if (step === 5) {
      confirm();
      return;
    }
    setStep(step + 1);
  }

  function restart() {
    setBooked(null);
    setStep(0);
    setStudio(null);
    setServiceIds([]);
    setStaffId("any");
    setDate(null);
    setTime(null);
    setConsent(false);
    setTouched(false);
    setError("");
  }

  const picked = [
    { k: "Studio", v: studioRec?.name, empty: !studioRec },
    {
      k: chosen.length > 1 ? "Treatments" : "Treatment",
      v: chosen.length ? `${chosen.map((t) => t.title).join(" + ")} · ${totalDur} min` : null,
      empty: !chosen.length,
    },
    {
      k: "Therapist",
      v: staffPick ? staffPick.name : chosen.length ? "First available" : null,
      empty: !chosen.length,
    },
    {
      k: "When",
      v: date && time ? `${dLabel(date)} · ${t12(time)}` : null,
      empty: !(date && time),
    },
    {
      k: "Guest",
      v: name.trim() ? `${name} · ${phone}` : null,
      empty: !name.trim(),
    },
  ];

  const bookedStaff = booked ? roster.find((s) => s.id === booked.staffId) : null;
  const bookedStudio = booked
    ? studios.find((s) => s.k === booked.studio) || null
    : null;

  const hint =
    step === 6
      ? "Keep the reference code — you will need it to move or cancel."
      : step === 5
        ? onlinePay
          ? "Confirmed as soon as your payment goes through."
          : "Requests are confirmed by the studio, usually within the hour."
        : step === 1
          ? `Pick up to ${maxTreatments} treatments for one visit.`
          : "You can change any earlier step from the chips above.";

  if (loading) {
    return (
      <main className="bbh-page">
        <p className="bbh-state" role="status">
          Loading the booking diary…
        </p>
      </main>
    );
  }

  if (!config) {
    return (
      <main className="bbh-page">
        <p className="bbh-state" role="alert">
          {error || "Online booking is unavailable right now."} Please call us on{" "}
          <a href={BIZ.tel}>{BIZ.phone}</a>.
        </p>
      </main>
    );
  }

  return (
    <main className="bbh-page">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 18 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">
          Book an <em>appointment</em>
        </h1>

        <p
          className="bbh-lede bbh-fade-up"
          style={{ maxWidth: 390, animationDelay: "0.12s" }}
        >
          Booked with us directly — no third party. You will get a reference code
          and a QR pass to show at reception.
        </p>
      </div>

      <div className="bbh-bk-steps">
        {STEP_LABELS.map((label, index) => (
          <button
            key={label}
            className={index === step ? "active" : ""}
            aria-current={index === step ? "step" : undefined}
            disabled={!reachable(index)}
            onClick={() => reachable(index) && setStep(index)}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            {label}
          </button>
        ))}
      </div>

      <div className="bbh-bk-shell">
        <div className="bbh-bk-card">
          {step === 0 && (
            <div>
              <h2>Choose your studio</h2>
              <p>
                All four studios run the same menu and the same standards — pick
                whichever is easiest to reach.
              </p>

              <div className="bbh-bk-grid">
                {studios.map((s) => (
                  <button
                    key={s.k}
                    className={`bbh-bk-option ${studio === s.k ? "selected" : ""}`}
                    aria-pressed={studio === s.k}
                    onClick={() => {
                      setStudio(s.k);
                      setStaffId("any");
                      setDate(null);
                      setTime(null);
                      setStep(1);
                    }}
                  >
                    <span className="bbh-bk-dot">
                      <i></i>Studio {s.no}
                    </span>
                    <strong>{s.name}</strong>
                    <span className="addr">{s.address}</span>
                    <span className="bbh-meta">{s.hours}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h2>Select your treatments</h2>
              <p>
                Choose one or more — they are done back to back by the same
                therapist. Durations are the real window we hold for you.{" "}
                {BIZ.policy}
              </p>

              <div className="bbh-bk-cats" role="group" aria-label="Treatment category">
                {["all", ...config.categories].map((key) => (
                  <button
                    key={key}
                    className={cat === key ? "active" : ""}
                    aria-pressed={cat === key}
                    onClick={() => setCat(key)}
                  >
                    {key === "all" ? "All treatments" : key}
                  </button>
                ))}
              </div>

              <div className="bbh-bk-list">
                {treatments
                  .filter((t) => (cat === "all" || t.label === cat) && offeredHere(t))
                  .map((t) => {
                    const on = serviceIds.includes(t.number);
                    const full = !on && serviceIds.length >= maxTreatments;
                    return (
                      <button
                        key={t.number}
                        className={`bbh-bk-svc ${on ? "selected" : ""}`}
                        aria-pressed={on}
                        disabled={full}
                        onClick={() => toggleService(t.number)}
                      >
                        <i>{on ? "✓" : ""}</i>
                        <span className="name">
                          <strong>{t.title}</strong>
                          <span className="bbh-meta">{t.label}</span>
                        </span>
                        <span className="dur">{t.dur} min</span>
                        <span className="price">{money(t.price)}</span>
                      </button>
                    );
                  })}
              </div>

              {chosen.length > 0 && (
                <p className="bbh-bk-hint" role="status" style={{ marginTop: 16 }}>
                  {chosen.length} selected · {totalDur} min · {money(totalPrice)}
                </p>
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <h2>Pick your therapist</h2>
              <p>
                {!chosen.length
                  ? "Choose a treatment first."
                  : staffPool.length
                    ? `Specialists at ${studioRec?.short} qualified for ${chosen
                        .map((t) => t.title)
                        .join(" + ")}.`
                    : chosen.length > 1
                      ? `No one at ${studioRec?.short || "this studio"} offers all of these in one visit. Go back and remove a treatment, or try another studio.`
                      : `${chosen[0].title} is not offered at ${studioRec?.short || "this studio"} — go back to step 01 and pick another location.`}
              </p>

              <div className="bbh-bk-grid">
                {(staffPool.length
                  ? [
                      {
                        id: "any",
                        name: "First available",
                        role: "Fastest way in",
                        initial: "✳",
                        meta: "Any specialist",
                      },
                    ]
                  : []
                )
                  .concat(
                    staffPool.map((s) => ({
                      id: s.id,
                      name: s.name,
                      role: s.role,
                      initial: s.name.slice(0, 1),
                      meta: studioRec?.short || "",
                    }))
                  )
                  .map((s) => (
                    <button
                      key={s.id}
                      className={`bbh-bk-option bbh-bk-person ${staffId === s.id ? "selected" : ""}`}
                      aria-pressed={staffId === s.id}
                      onClick={() => {
                        setStaffId(s.id);
                        setTime(null);
                        setStep(3);
                      }}
                    >
                      <span className="bbh-bk-avatar" aria-hidden="true">
                        {s.initial}
                      </span>
                      <span className="who">
                        <strong>{s.name}</strong>
                        <span className="role">{s.role}</span>
                        <span className="bbh-meta">{s.meta}</span>
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <h2>Choose a date &amp; time</h2>
              <p>
                Live availability for{" "}
                {staffPick ? staffPick.name : "the first available specialist"},
                holding {totalDur} minutes. Times are Sydney time. Greyed slots
                are already taken.
              </p>

              {error && (
                <p className="bbh-bk-warn" role="alert">
                  {error}
                </p>
              )}

              <div className="bbh-bk-days">
                {days.map((d) => {
                  const parsed = dParts(d);
                  return (
                    <button
                      key={d}
                      className={`bbh-bk-day ${date === d ? "selected" : ""}`}
                      aria-pressed={date === d}
                      aria-label={dLabel(d)}
                      onClick={() => {
                        setDate(d);
                        setTime(null);
                        setError("");
                      }}
                    >
                      <span className="wd">{WD[parsed.getDay()]}</span>
                      <span className="dd">{parsed.getDate()}</span>
                      <span className="mon">{MON[parsed.getMonth()]}</span>
                    </button>
                  );
                })}
              </div>

              <div className="bbh-bk-daybar">
                <span className="bbh-meta">
                  {date ? dLabel(date) : "Pick a day"}
                </span>
                <hr />
                <span className="count" role="status">
                  {!date
                    ? ""
                    : slotsLoading
                      ? "Checking the diary…"
                      : `${openCount} of ${slots.length} slots open`}
                </span>
              </div>

              <div className="bbh-bk-slots">
                {slots.map((s) => (
                  <button
                    key={s.time}
                    className={`bbh-bk-slot ${time === s.time ? "selected" : ""}`}
                    aria-pressed={time === s.time}
                    disabled={!s.ok}
                    onClick={() => setTime(s.time)}
                  >
                    {t12(s.time)}
                  </button>
                ))}
              </div>

              {date && !slotsLoading && openCount === 0 && (
                <p className="bbh-bk-warn">
                  Nothing left on this day for that therapist. Try the next date,
                  or choose <em>first available</em> back in step 03.
                </p>
              )}
            </div>
          )}

          {step === 4 && (
            <div>
              <h2>Your details</h2>
              <p>
                No account needed. We send your reference code and confirmation to
                the inbox below.
              </p>

              <div className="bbh-bk-fields">
                <label className="bbh-bk-field">
                  <span className="bbh-meta">Full name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Amelia Reid"
                    autoComplete="name"
                    maxLength={120}
                    required
                  />
                </label>

                <label className="bbh-bk-field">
                  <span className="bbh-meta">Mobile</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0412 345 678"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={20}
                    required
                  />
                </label>

                <label className="bbh-bk-field wide">
                  <span className="bbh-meta">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@email.com"
                    autoComplete="email"
                    maxLength={160}
                    required
                  />
                </label>

                <label className="bbh-bk-field wide">
                  <span className="bbh-meta">Anything we should know</span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="Allergies, first visit, event date, preferred shape…"
                  />
                </label>
              </div>

              <button
                className={`bbh-bk-consent ${consent ? "on" : ""}`}
                aria-pressed={consent}
                onClick={() => setConsent(!consent)}
              >
                <i>{consent ? "✓" : ""}</i>I understand changes within {cutoffHours}{" "}
                hours need a phone call, and I accept the cancellation policy.
              </button>

              {touched && detailsProblem && (
                <p className="bbh-bk-warn" role="alert">
                  {detailsProblem}
                </p>
              )}
            </div>
          )}

          {step === 5 && (
            <div>
              <h2>Choose how to pay</h2>
              <p>
                {paymentOptions.some((o) => o !== "in_store")
                  ? `Pay the full price now, or a ${policy?.depositPercent ?? 20}% deposit now and the rest at the studio. Your appointment is confirmed as soon as your payment goes through.`
                  : "Pay for your appointment in studio on the day."}
              </p>

              <div className="bbh-bk-grid">
                {paymentOptions
                  .map((k) =>
                    k === "full"
                      ? {
                          k,
                          tag: "Pay in full now",
                          amount: money2(totalPrice),
                          copy: "Nothing more to pay on the day. Paid securely on Stripe.",
                        }
                      : k === "deposit"
                        ? {
                            k,
                            tag: `Pay ${policy?.depositPercent ?? 20}% deposit now`,
                            amount: money2(deposit),
                            copy: `Remaining ${money2(totalPrice - deposit)} paid at the studio.`,
                          }
                        : {
                            k,
                            tag: "Pay in studio",
                            amount: "On the day",
                            copy: "The studio confirms your request, usually within the hour.",
                          }
                  )
                  .map((p) => (
                  <button
                    key={p.k}
                    className={`bbh-bk-option ${pay === p.k ? "selected" : ""}`}
                    aria-pressed={pay === p.k}
                    onClick={() => setPay(p.k)}
                  >
                    <span className="bbh-bk-dot">
                      <i></i>
                      {p.tag}
                    </span>
                    <strong>{p.amount}</strong>
                    <span className="addr">{p.copy}</span>
                  </button>
                ))}
              </div>

              {onlinePay && (
                <p className="bbh-bk-hint" style={{ marginTop: 14 }}>
                  After you confirm, we hold your time for {policy?.holdMinutes ?? 30} minutes while you pay{" "}
                  {money2(payToday)} AUD on Stripe. We never see or store your card details.
                </p>
              )}

              {error && (
                <p className="bbh-bk-warn" role="alert">
                  {error}
                </p>
              )}

              <div className="bbh-bk-note">
                <span>✳</span>
                <p>
                  Reschedule online up to {cutoffHours} hours before with your
                  reference code. Cancel at least {policy?.refundWindowHours ?? cutoffHours} hours ahead
                  for a refund of what you paid online; later cancellations{" "}
                  {policy?.lateCancelRefund === "full"
                    ? "are still refunded"
                    : policy?.lateCancelRefund === "keep_deposit"
                      ? "keep the deposit"
                      : "are not refunded"}
                  . <Link to="/policies/cancellation">Cancellation policy</Link>
                </p>
              </div>
            </div>
          )}

          {step === 6 && booked && (
            <div className="bbh-bk-done">
              <div>
                <span className="bbh-bk-status">
                  <i></i>Awaiting studio confirmation
                </span>

                <h2 className="bbh-display">
                  You are booked in,{" "}
                  <em>{booked.name.split(" ")[0] || "guest"}</em>
                </h2>

                <p
                  className="bbh-lede"
                  style={{ maxWidth: 430, marginTop: 12, fontSize: 14 }}
                >
                  Show the QR pass or quote your reference at reception. A
                  confirmation email is on its way to {email.trim() || "your inbox"}.
                </p>

                {error && (
                  <p className="bbh-bk-warn" role="alert">
                    {error}
                  </p>
                )}

                <div className="bbh-bk-refbox">
                  <div className="lbl">Your reference</div>
                  <div className="code">{booked.ref}</div>
                </div>

                <dl className="bbh-bk-summary">
                  {[
                    {
                      k: booked.items.length > 1 ? "Treatments" : "Treatment",
                      v: `${itemsLabel(booked)} · ${booked.dur} min`,
                    },
                    { k: "Therapist", v: bookedStaff?.name || "" },
                    { k: "Studio", v: bookedStudio?.name || "" },
                    {
                      k: "When",
                      v: `${dLabel(booked.date)} at ${t12(booked.time)}`,
                    },
                    {
                      k: "Paid online",
                      v: booked.amountPaid > 0 ? money2(booked.amountPaid) : "Nothing — pay in studio",
                    },
                    {
                      k: "Balance",
                      v: `${money2(booked.balanceDue)} on the day`,
                    },
                  ].map((row) => (
                    <div key={row.k}>
                      <dt>{row.k}</dt>
                      <dd>{row.v}</dd>
                    </div>
                  ))}
                </dl>

                <div className="bbh-bk-actions">
                  <a
                    className="bbh-btn sm"
                    href={icsFor(booked, null, bookedStudio)}
                    download="brow-beauty-hub.ics"
                  >
                    Add to calendar
                  </a>

                  <Link
                    className="bbh-btn sm outline"
                    to={`/manage?ref=${booked.ref}`}
                  >
                    Manage booking
                  </Link>

                  <button className="bbh-btn sm ghost" onClick={restart}>
                    Book another
                  </button>
                </div>
              </div>

              <QrPass reference={booked.ref} caption="Scan at reception" />
            </div>
          )}
        </div>

        <aside className="bbh-bk-aside">
          <div className="head">Your appointment</div>

          <dl className="bbh-bk-picked">
            {picked.map((p) => (
              <div key={p.k}>
                <dt>{p.k}</dt>
                <dd className={p.empty ? "empty" : ""}>
                  {p.v || (p.k === "Guest" ? "Not entered" : "Not chosen")}
                </dd>
              </div>
            ))}
          </dl>

          <div className="bbh-bk-totals">
            <div>
              <div className="lbl">{pay === "full" ? "Pay today" : pay === "deposit" ? "Deposit today" : "Pay today"}</div>
              <div className="deposit">{money2(payToday)}</div>
            </div>

            <div style={{ textAlign: "right" }}>
              <div className="lbl">Total (AUD)</div>
              <div className="total">{money(totalPrice)}</div>
            </div>
          </div>

          {step === 6 ? (
            <Link className="bbh-bk-next" to="/">
              Back to site
            </Link>
          ) : (
            <button
              className="bbh-bk-next"
              disabled={(!ready && step !== 4) || saving}
              onClick={next}
            >
              {saving
                ? "Booking…"
                : step === 5
                  ? pay === "full"
                    ? `Pay ${money2(totalPrice)} and book`
                    : pay === "deposit"
                      ? `Pay ${money2(deposit)} deposit and book`
                      : "Confirm booking"
                  : "Continue"}
            </button>
          )}

          {step > 0 && step < 6 && (
            <button className="bbh-bk-prev" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}

          <p className="bbh-bk-hint">{hint}</p>
        </aside>
      </div>
    </main>
  );
}

export default Book;
