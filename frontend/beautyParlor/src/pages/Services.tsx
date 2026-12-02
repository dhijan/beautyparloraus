import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getBookingConfig } from "../api/bookingApi";
import type { Studio, Treatment } from "../api/bookingApi";
import { money } from "../lib/booking";
import { useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";

const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=900&q=80";

function Services() {
  const page = useSection("servicesPage");
  useSeo("services");

  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [studios, setStudios] = useState<Studio[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("all");

  // The bookable menu is the service list — one source, so /services can never
  // drift from what /book will actually take a booking for.
  useEffect(() => {
    getBookingConfig()
      .then((config) => {
        setTreatments(config.treatments);
        setCategories(config.categories);
        setStudios(config.studios);
      })
      .catch(() => setTreatments([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const needle = searchQuery.toLowerCase().trim();

    return treatments.filter((t) => {
      const haystack = `${t.title} ${t.label} ${t.description}`.toLowerCase();
      return haystack.includes(needle) && (selectedFilter === "all" || t.label === selectedFilter);
    });
  }, [treatments, searchQuery, selectedFilter]);

  const where = (t: Treatment) =>
    t.locations?.length && t.locations.length < studios.length
      ? studios
          .filter((s) => t.locations.includes(s.k))
          .map((s) => s.short)
          .join(", ")
      : "";

  return (
    <main className="bbh-page">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 20 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">
          {page.title} <em>{page.titleEmphasis}</em>
        </h1>

        <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 400, animationDelay: "0.12s" }}>
          {page.lede}
        </p>
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", marginTop: 40 }}>
        <label className="bbh-search" style={{ flex: "1 1 280px" }}>
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input
            type="search"
            placeholder="Search services…"
            aria-label="Search services"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>

        <div className="bbh-filters">
          {["all", ...categories].map((filter) => (
            <button
              key={filter}
              className={selectedFilter === filter ? "active" : ""}
              aria-pressed={selectedFilter === filter}
              onClick={() => setSelectedFilter(filter)}
            >
              {filter === "all" ? "All" : filter}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="bbh-state">Loading services…</p>
      ) : filtered.length === 0 ? (
        <p className="bbh-state">No services found. Try another search or filter.</p>
      ) : (
        <div className="bbh-svc-rows">
          {filtered.map((t, index) => (
            <article key={t.number} className="bbh-svc-row bbh-glass bbh-lift" data-reveal={index % 4}>
              <div className="bbh-thumb">
                <img src={mediaUrl(t.imageUrl) || FALLBACK_IMAGE} alt={t.title} loading="lazy" />
              </div>

              <div style={{ paddingTop: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="bbh-meta" style={{ color: "var(--bbh-brass-deep)" }}>
                    {t.number}
                  </span>
                  <span className="bbh-meta">{t.label}</span>
                </div>

                <h2>{t.title}</h2>

                {t.description && <p className="blurb">{t.description}</p>}
                {where(t) && <p className="bbh-meta">Available at {where(t)}</p>}
              </div>

              <div className="includes-col" style={{ paddingTop: 10 }}>
                <div className="bbh-meta">Appointment</div>

                <div className="bbh-includes">
                  <span>
                    <i>✓</i>
                    {t.dur} min
                  </span>
                  <span>
                    <i>✓</i>
                    {money(t.price)}
                  </span>
                </div>

                <Link
                  className="bbh-btn sm"
                  to={`/book?cat=${encodeURIComponent(t.label)}&treatment=${encodeURIComponent(t.number)}`}
                  style={{ marginTop: 22 }}
                >
                  {page.bookButtonText}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

export default Services;
