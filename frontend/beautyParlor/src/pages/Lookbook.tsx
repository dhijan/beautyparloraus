import { useState } from "react";
import { Link } from "react-router-dom";
import { useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";

function Lookbook() {
  const page = useSection("lookbook");
  useSeo("lookbook");
  const [filter, setFilter] = useState("all");

  const shots = page.images.filter((shot) => shot.image && (filter === "all" || shot.category === filter));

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

          <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 430, marginTop: 18, animationDelay: "0.12s" }}>
            {page.lede}
          </p>
        </div>

        <div className="bbh-filters">
          {[{ key: "all", label: "All" }, ...page.filters].map((option) => (
            <button
              key={option.key}
              className={filter === option.key ? "active" : ""}
              aria-pressed={filter === option.key}
              onClick={() => setFilter(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bbh-masonry">
        {shots.map((shot, index) => (
          <figure
            key={`${shot.image}-${index}`}
            className="bbh-shot"
            data-reveal={index % 4}
            style={{ height: Number(shot.height) || 300 }}
          >
            <img src={mediaUrl(shot.image)} alt={shot.caption} loading="lazy" />

            <figcaption>
              <span>{shot.caption}</span>
              <span className="bbh-meta">{shot.studio}</span>
            </figcaption>
          </figure>
        ))}
      </div>

      <div style={{ marginTop: 40, display: "flex", justifyContent: "center" }}>
        <Link className="bbh-btn" to="/book">
          {page.buttonText}
        </Link>
      </div>
    </main>
  );
}

export default Lookbook;
