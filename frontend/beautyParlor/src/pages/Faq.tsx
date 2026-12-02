import { Link } from "react-router-dom";
import { paragraphs, useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";

function Faq() {
  const faq = useSection("faq");
  useSeo("faq");

  return (
    <main className="bbh-page">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 20 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">
          {faq.title} <em>{faq.titleEmphasis}</em>
        </h1>
        <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 420, animationDelay: "0.12s" }}>
          {faq.lede}
        </p>
      </div>

      <div className="bbh-faq" style={{ marginTop: 44 }}>
        {faq.items.map((item, index) => (
          <details key={`${item.question}-${index}`} className="bbh-faq-item bbh-glass" data-reveal={index % 3}>
            <summary>{item.question}</summary>
            {paragraphs(item.answer).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </details>
        ))}
      </div>

      <p className="bbh-note" style={{ marginTop: 32 }}>
        Still have a question? <Link to="/locations">Call or visit a studio</Link>.
      </p>
    </main>
  );
}

export default Faq;
