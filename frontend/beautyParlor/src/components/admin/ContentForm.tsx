import { useState } from "react";
import ImageField from "./ImageField";
import type { Field } from "./contentSchema";
import type { Treatment } from "../../api/bookingApi";

type Value = Record<string, unknown>;

interface Ctx {
  treatments: Treatment[];
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

function LinkInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const PAGES = [
    ["/", "Homepage"],
    ["/book", "Book online"],
    ["/services", "Services"],
    ["/shop", "Shop"],
    ["/about", "About Us"],
    ["/lookbook", "Lookbook"],
    ["/locations", "Locations"],
    ["/faq", "FAQ"],
    ["/manage", "Manage a booking"],
  ];
  const known = PAGES.some(([p]) => p === value);
  return (
    <div className="console-link-input">
      <select value={known ? value : "__other"} onChange={(e) => e.target.value !== "__other" && onChange(e.target.value)}>
        {PAGES.map(([p, label]) => (
          <option key={p} value={p}>
            {label}
          </option>
        ))}
        <option value="__other">Another address…</option>
      </select>
      {!known && (
        <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder="https://… or /page" />
      )}
    </div>
  );
}

function FieldInput({ field, value, onChange, ctx }: { field: Field; value: unknown; onChange: (v: unknown) => void; ctx: Ctx }) {
  switch (field.type) {
    case "text":
      return (
        <label className="studio-field">
          <span>{field.label}</span>
          <input value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder} />
          {field.hint && <small className="studio-muted">{field.hint}</small>}
        </label>
      );
    case "textarea":
      return (
        <label className="studio-field">
          <span>{field.label}</span>
          <textarea rows={field.rows || 3} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
          {field.hint && <small className="studio-muted">{field.hint}</small>}
        </label>
      );
    case "number":
      return (
        <label className="studio-field">
          <span>{field.label}</span>
          <input type="number" step={field.step || 1} value={String(value ?? "")} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
          {field.hint && <small className="studio-muted">{field.hint}</small>}
        </label>
      );
    case "toggle":
      return (
        <label className="console-toggle">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          <span>{field.label}</span>
        </label>
      );
    case "select":
      return (
        <label className="studio-field">
          <span>{field.label}</span>
          <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    case "image":
      return <ImageField label={field.label} value={String(value ?? "")} onChange={(url) => onChange(url)} folder={field.folder} hint={field.hint} />;
    case "video":
      return <ImageField label={field.label} value={String(value ?? "")} onChange={(url) => onChange(url)} kind="video" folder="homepage" hint={field.hint} />;
    case "link":
      return (
        <div className="studio-field">
          <span>{field.label}</span>
          <LinkInput value={String(value ?? "")} onChange={onChange} />
          {field.hint && <small className="studio-muted">{field.hint}</small>}
        </div>
      );
    case "button": {
      const v = (value as { text?: string; link?: string }) || {};
      return (
        <div className="console-subgroup">
          <span className="studio-eyebrow">{field.label}</span>
          <div className="studio-field-grid" style={{ marginTop: 8 }}>
            <label className="studio-field">
              <span>Button text</span>
              <input value={v.text || ""} onChange={(e) => onChange({ ...v, text: e.target.value })} />
            </label>
            <div className="studio-field">
              <span>Button opens</span>
              <LinkInput value={v.link || ""} onChange={(link) => onChange({ ...v, link })} />
            </div>
          </div>
        </div>
      );
    }
    case "group":
      return (
        <details className="console-group" open>
          <summary>{field.label}</summary>
          {field.hint && <p className="studio-muted">{field.hint}</p>}
          <FieldList fields={field.fields} value={(value as Value) || {}} onChange={onChange} ctx={ctx} />
        </details>
      );
    case "sections": {
      const list = (value as { key: string; label: string; visible: boolean }[]) || [];
      return (
        <div className="console-subgroup">
          <span className="studio-eyebrow">{field.label}</span>
          {field.hint && <p className="studio-muted">{field.hint}</p>}
          <ol className="console-sortable">
            {list.map((s, i) => (
              <li key={s.key}>
                <label className="console-toggle">
                  <input
                    type="checkbox"
                    checked={s.visible}
                    onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, visible: e.target.checked } : x)))}
                  />
                  <span>{s.label}</span>
                </label>
                <span className="console-sort-btns">
                  <button type="button" className="studio-icon-btn" disabled={i === 0} onClick={() => onChange(move(list, i, i - 1))} aria-label={`Move ${s.label} up`}>
                    ↑
                  </button>
                  <button type="button" className="studio-icon-btn" disabled={i === list.length - 1} onClick={() => onChange(move(list, i, i + 1))} aria-label={`Move ${s.label} down`}>
                    ↓
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "treatments": {
      const chosen = ((value as string[]) || []).filter(Boolean);
      return (
        <div className="console-subgroup">
          <span className="studio-eyebrow">{field.label}</span>
          {field.hint && <p className="studio-muted">{field.hint}</p>}
          <div className="console-chip-list">
            {ctx.treatments.map((t) => {
              const on = chosen.includes(t.number);
              return (
                <button
                  type="button"
                  key={t.number}
                  className={`console-chip ${on ? "on" : ""}`}
                  aria-pressed={on}
                  disabled={!on && chosen.length >= 8}
                  onClick={() => onChange(on ? chosen.filter((n) => n !== t.number) : [...chosen, t.number])}
                >
                  {t.title}
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    case "list":
      return <ListField field={field} value={(value as unknown[]) || []} onChange={onChange} ctx={ctx} />;
    default:
      return null;
  }
}

function ListField({ field, value, onChange, ctx }: { field: Extract<Field, { type: "list" }>; value: unknown[]; onChange: (v: unknown) => void; ctx: Ctx }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const simple = field.fields === "text";

  return (
    <div className="console-subgroup">
      <span className="studio-eyebrow">{field.label}</span>
      {field.hint && <p className="studio-muted">{field.hint}</p>}
      <ol className="console-list">
        {value.map((item, i) => {
          const title = simple
            ? String(item ?? "")
            : String((item as Value)?.[field.titleKey || ""] ?? "") || `${field.itemLabel} ${i + 1}`;
          return (
            <li key={i} className={openIndex === i ? "open" : ""}>
              <div className="console-list-head">
                {simple ? (
                  <input
                    value={String(item ?? "")}
                    onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}
                    aria-label={`${field.itemLabel} ${i + 1}`}
                  />
                ) : (
                  <button type="button" className="console-list-title" onClick={() => setOpenIndex(openIndex === i ? null : i)}>
                    <i className={`fa-solid ${openIndex === i ? "fa-chevron-down" : "fa-chevron-right"}`} aria-hidden="true"></i>
                    {title || `${field.itemLabel} ${i + 1}`}
                  </button>
                )}
                <span className="console-sort-btns">
                  <button type="button" className="studio-icon-btn" disabled={i === 0} onClick={() => onChange(move(value, i, i - 1))} aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" className="studio-icon-btn" disabled={i === value.length - 1} onClick={() => onChange(move(value, i, i + 1))} aria-label="Move down">
                    ↓
                  </button>
                  <button
                    type="button"
                    className="studio-icon-btn danger"
                    onClick={() => window.confirm(`Remove this ${field.itemLabel.toLowerCase()}?`) && onChange(value.filter((_, j) => j !== i))}
                    aria-label={`Remove ${field.itemLabel}`}
                  >
                    ×
                  </button>
                </span>
              </div>
              {!simple && openIndex === i && (
                <div className="console-list-body">
                  <FieldList
                    fields={field.fields as Field[]}
                    value={(item as Value) || {}}
                    onChange={(v) => onChange(value.map((x, j) => (j === i ? v : x)))}
                    ctx={ctx}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="studio-btn ghost"
        onClick={() => {
          onChange([...value, JSON.parse(JSON.stringify(field.newItem))]);
          setOpenIndex(value.length);
        }}
      >
        <i className="fa-solid fa-plus" aria-hidden="true"></i> Add {field.itemLabel.toLowerCase()}
      </button>
    </div>
  );
}

export function FieldList({ fields, value, onChange, ctx }: { fields: Field[]; value: Value; onChange: (v: Value) => void; ctx: Ctx }) {
  return (
    <div className="console-fields">
      {fields.map((field) => (
        <FieldInput key={field.key} field={field} value={value[field.key]} onChange={(v) => onChange({ ...value, [field.key]: v })} ctx={ctx} />
      ))}
    </div>
  );
}
