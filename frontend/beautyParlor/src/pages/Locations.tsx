import { Link } from "react-router-dom";
import { useLocations, useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";

function Locations() {
  const page = useSection("locationsPage");
  const locations = useLocations();
  useSeo("locations");

  return (
    <main className="bbh-page">
      <div className="bbh-page-head">
        <div>
          <Link to="/" className="bbh-back">
            ← Back home
          </Link>

          <h1 className="bbh-display bbh-h1 bbh-fade-up">
            {page.title} <em>{page.titleEmphasis}</em>
          </h1>

          <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 450, marginTop: 18, animationDelay: "0.12s" }}>
            {page.lede}
          </p>
        </div>

        <div
          className="bbh-fade-up"
          style={{ display: "flex", flexDirection: "column", gap: 6, textAlign: "right", animationDelay: "0.2s" }}
        >
          <span className="bbh-meta">{page.hoursLabel}</span>
          <span style={{ fontFamily: "var(--bbh-serif)", fontSize: 26, lineHeight: 1.2 }}>{page.hoursMain}</span>
          <span style={{ fontSize: 13.5, color: "rgba(23,20,15,.55)" }}>{page.hoursNote}</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 52 }}>
        {locations.map((studio, index) => (
          <article key={studio.k} className="bbh-studio bbh-glass bbh-lift" data-reveal={index}>
            <div className="shot">
              {studio.imageUrl && <img src={mediaUrl(studio.imageUrl)} alt={studio.name} loading="lazy" />}
              <span className="bbh-chip">
                Studio {studio.no}
                {studio.badge ? ` · ${studio.badge}` : ""}
              </span>
            </div>

            <div className="body">
              <h2>{studio.name}</h2>

              <p className="addr">{studio.address}</p>

              <dl className="bbh-facts">
                {studio.phone && (
                  <div>
                    <dt>Phone</dt>
                    <dd>
                      <a href={`tel:${studio.tel}`}>{studio.phone}</a>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Hours</dt>
                  <dd>{studio.hours}</dd>
                </div>
                {studio.transit && (
                  <div>
                    <dt>Getting here</dt>
                    <dd>{studio.transit}</dd>
                  </div>
                )}
                {studio.email && (
                  <div>
                    <dt>Email</dt>
                    <dd>
                      <a href={`mailto:${studio.email}`}>{studio.email}</a>
                    </dd>
                  </div>
                )}
              </dl>

              {studio.tags.length > 0 && (
                <div className="bbh-tags" style={{ marginTop: 22 }}>
                  {studio.tags.map((tag) => (
                    <span className="bbh-tag" key={tag}>
                      <i>✓</i>
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {studio.note && (
                <p style={{ margin: "16px 0 0", fontSize: 13, lineHeight: 1.6, color: "rgba(23,20,15,.5)" }}>{studio.note}</p>
              )}

              <div className="actions">
                <Link className="bbh-btn sm" to={`/book?studio=${encodeURIComponent(studio.k)}`}>
                  Book this studio
                </Link>

                {studio.mapUrl && (
                  <a className="bbh-btn sm ghost" href={studio.mapUrl} target="_blank" rel="noreferrer">
                    Get directions ↗
                  </a>
                )}

                {studio.phone && (
                  <a className="bbh-btn sm outline" href={`tel:${studio.tel}`}>
                    Call
                  </a>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      <div className="bbh-policy bbh-glass" data-reveal="0">
        <h4>{page.policyTitle}</h4>
        <p>{page.policyText}</p>
        <p style={{ marginTop: 10 }}>
          <Link to="/policies/cancellation">Read the full cancellation policy →</Link>
        </p>
      </div>

      <div className="bbh-dark bbh-cta-split" data-reveal="0" style={{ marginTop: 24 }}>
        <div className="bbh-dark-glow" data-parallax="-0.05"></div>

        <div>
          <div className="bbh-eyebrow light">{page.ctaEyebrow}</div>

          <h2 className="bbh-display" style={{ marginTop: 18, fontSize: "clamp(30px,3.6vw,50px)" }}>
            {page.ctaTitle} <em style={{ color: "var(--bbh-brass)" }}>{page.ctaTitleEmphasis}</em>
            {page.ctaTitleEnd}
          </h2>

          <p style={{ margin: "16px 0 0", maxWidth: 470, fontSize: 15, lineHeight: 1.62, color: "rgba(242,239,233,.62)" }}>
            {page.ctaText}
          </p>
        </div>

        <Link className="bbh-btn cream" to="/book">
          Book an appointment
        </Link>
      </div>
    </main>
  );
}

export default Locations;
