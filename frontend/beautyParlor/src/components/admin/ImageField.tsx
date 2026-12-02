import { useState } from "react";
import MediaPicker from "./MediaPicker";
import { mediaUrl } from "../../lib/media";

interface Props {
  label: string;
  value: string;
  onChange: (url: string, alt?: string) => void;
  kind?: "image" | "video";
  folder?: string;
  hint?: string;
}

/** A picture (or video) chosen from the Media Library, with Replace and Remove. */
function ImageField({ label, value, onChange, kind = "image", folder, hint }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <div className="studio-field console-image-field">
      <span>{label}</span>
      <div className="console-image-row">
        <div className="console-image-preview">
          {value ? (
            kind === "video" ? (
              <video src={mediaUrl(value)} muted playsInline />
            ) : (
              <img src={mediaUrl(value)} alt="" />
            )
          ) : (
            <span className="studio-muted">None</span>
          )}
        </div>
        <div className="console-image-actions">
          <button type="button" className="studio-btn ghost" onClick={() => setOpen(true)}>
            <i className={`fa-solid ${kind === "video" ? "fa-film" : "fa-image"}`} aria-hidden="true"></i>
            {value ? "Replace" : kind === "video" ? "Choose video" : "Choose picture"}
          </button>
          {value && (
            <button type="button" className="studio-btn danger" onClick={() => onChange("")}>
              Remove
            </button>
          )}
        </div>
      </div>
      {hint && <small className="studio-muted">{hint}</small>}
      <MediaPicker
        open={open}
        onClose={() => setOpen(false)}
        kind={kind}
        folder={folder}
        onSelect={(items) => items[0] && onChange(items[0].url, items[0].altText)}
      />
    </div>
  );
}

export default ImageField;
