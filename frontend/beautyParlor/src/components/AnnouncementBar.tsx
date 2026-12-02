import { useState } from "react";
import { exitPreview, useContentStatus, useSection } from "../lib/siteContent";
import SmartLink from "./SmartLink";

const DISMISS_KEY = "bbh_announcement_dismissed";

/**
 * A thin message bar above the site, switched on in Website Management
 * (Announcement). Also shows the preview banner while the owner previews
 * unpublished changes.
 */
function AnnouncementBar() {
  const announcement = useSection("announcement");
  const { preview } = useContentStatus();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === announcement.text;
    } catch {
      return false;
    }
  });

  return (
    <>
      {preview && (
        <div className="bbh-preview-bar" role="status">
          <span>Preview: you are seeing unpublished changes. Visitors still see the published website.</span>
          <button onClick={exitPreview}>Exit preview</button>
        </div>
      )}
      {announcement.enabled && announcement.text && !dismissed && (
        <div className="bbh-announce" role="region" aria-label="Announcement">
          <span>{announcement.text}</span>
          {announcement.link && announcement.linkText && (
            <SmartLink to={announcement.link} className="bbh-announce-link">
              {announcement.linkText} →
            </SmartLink>
          )}
          <button
            aria-label="Dismiss announcement"
            onClick={() => {
              setDismissed(true);
              try {
                sessionStorage.setItem(DISMISS_KEY, announcement.text);
              } catch {
                // ignore
              }
            }}
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}

export default AnnouncementBar;
