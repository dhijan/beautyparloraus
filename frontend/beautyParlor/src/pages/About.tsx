import { Link } from "react-router-dom";
import { useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";

function About() {
  const about = useSection("about");
  useSeo("about");

  return (
    <main className="bbh-page">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 20 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">
          {about.title} <em>{about.titleEmphasis}</em>
        </h1>

        <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 400, animationDelay: "0.12s" }}>
          {about.lede}
        </p>
      </div>

      <div className="bbh-story" data-reveal="0">
        {about.storyImage && <img src={mediaUrl(about.storyImage)} alt={about.storyImageAlt} loading="lazy" />}

        <span className="shade"></span>

        <div className="cap">
          <p>{about.quote}</p>
          <span className="bbh-meta" style={{ color: "rgba(242,239,233,.6)", whiteSpace: "nowrap" }}>
            {about.quoteBy}
          </span>
        </div>
      </div>

      <div className="bbh-split" style={{ marginTop: 96 }}>
        <div className="bbh-sticky">
          <div className="bbh-eyebrow" data-reveal="0">
            {about.historyEyebrow}
          </div>

          <h2 className="bbh-display bbh-h2" data-reveal="1" style={{ marginTop: 18 }}>
            {about.historyTitle}
            <br />
            <em>{about.historyTitleEmphasis}</em>
          </h2>

          <p className="bbh-lede" data-reveal="2" style={{ marginTop: 22, maxWidth: 380 }}>
            {about.historyText}
          </p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {about.milestones.map((milestone, index) => (
            <div key={`${milestone.year}-${index}`} className="bbh-milestone bbh-glass bbh-lift" data-reveal={index}>
              <span className="year">{milestone.year}</span>
              <div>
                <h3>{milestone.title}</h3>
                <p>{milestone.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {about.team.length > 0 && (
        <section style={{ marginTop: 110 }}>
          <div className="bbh-head">
            <h2 className="bbh-display bbh-h2" data-reveal="0">
              {about.teamTitle} <em>{about.teamTitleEmphasis}</em>
            </h2>

            <p data-reveal="1" style={{ maxWidth: 300 }}>
              {about.teamText}
            </p>
          </div>

          <div className="bbh-grid-4">
            {about.team.map((person, index) => (
              <article key={`${person.name}-${index}`} className="bbh-person" data-reveal={index}>
                <div className="bbh-thumb">
                  {person.image && <img src={mediaUrl(person.image)} alt={person.name} loading="lazy" />}
                  {person.studio && <span className="tag">{person.studio}</span>}
                </div>

                <h3>{person.name}</h3>
                <span className="bbh-meta" style={{ marginTop: 6 }}>
                  {person.role}
                </span>
              </article>
            ))}
          </div>
        </section>
      )}

      <section style={{ marginTop: 110 }}>
        <div className="bbh-eyebrow" data-reveal="0">
          {about.valuesEyebrow}
        </div>

        <div className="bbh-grid-3" style={{ marginTop: 30 }}>
          {about.values.map((principle, index) => (
            <div key={`${principle.title}-${index}`} className="bbh-principle bbh-glass bbh-lift" data-reveal={index % 3}>
              <span className="bbh-meta" style={{ color: "var(--bbh-brass-deep)" }}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3>{principle.title}</h3>
              <p>{principle.text}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="bbh-dark bbh-cta-split" data-reveal="0" style={{ marginTop: 96 }}>
        <div className="bbh-dark-glow" data-parallax="-0.05"></div>

        <div>
          <h2 className="bbh-display" style={{ fontSize: "clamp(32px,4vw,56px)" }}>
            {about.ctaTitle} <em style={{ color: "var(--bbh-brass)" }}>{about.ctaTitleEmphasis}</em>
          </h2>

          <p style={{ margin: "16px 0 0", maxWidth: 460, fontSize: 15, lineHeight: 1.62, color: "rgba(242,239,233,.62)" }}>
            {about.ctaText}
          </p>
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link className="bbh-btn cream" to="/book">
            Book now
          </Link>

          <Link className="bbh-btn outline-light" to="/locations">
            Locations
          </Link>
        </div>
      </div>
    </main>
  );
}

export default About;
