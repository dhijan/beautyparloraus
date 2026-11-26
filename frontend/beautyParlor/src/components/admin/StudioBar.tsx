import type { Studio } from "../../api/bookingApi";
import { getAdminSession } from "../../api/adminAuthApi";

interface StudioBarProps {
  studios: Studio[];
  studio: string;
  onChange: (key: string) => void;
}

/**
 * Scope switcher for the studio console. Pair with useStudioScope. Managers
 * and staff see their own studio as a fixed label instead of a switcher.
 */
function StudioBar({ studios, studio, onChange }: StudioBarProps) {
  const pinned = getAdminSession()?.studio;

  if (pinned) {
    return (
      <div className="studio-pills" aria-label="Studio">
        <button className="active" disabled>
          {studios.find((s) => s.k === pinned)?.short || pinned}
        </button>
      </div>
    );
  }

  return (
    <div className="studio-pills" role="group" aria-label="Choose studio">
      {[{ k: "all", short: "All" }, ...studios].map((s) => (
        <button
          key={s.k}
          className={studio === s.k ? "active" : ""}
          aria-pressed={studio === s.k}
          onClick={() => onChange(s.k)}
        >
          {s.short}
        </button>
      ))}
    </div>
  );
}

export default StudioBar;
