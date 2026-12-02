import { Link, Navigate, useParams } from "react-router-dom";
import { paragraphs, useSection } from "../lib/siteContent";
import type { SiteSections } from "../lib/siteContent";
import { useSeo } from "../lib/seo";

type PolicyKey = keyof SiteSections["policies"];
const KEYS: PolicyKey[] = ["privacy", "terms", "delivery", "refund", "cancellation"];

/** Privacy, terms, delivery, refund and cancellation policies, edited in Website Management. */
function Policy() {
  const { slug } = useParams();
  const policies = useSection("policies");
  const global = useSection("global");
  const key = KEYS.find((k) => k === slug);
  const policy = key ? policies[key] : null;

  useSeo(null, policy ? { title: `${policy.title} | ${global.businessName}`, description: paragraphs(policy.body)[0]?.slice(0, 160) } : undefined);

  if (!policy) return <Navigate to="/" replace />;

  return (
    <main className="bbh-page">
      <Link to="/" className="bbh-back">
        ← Back home
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 20 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">{policy.title}</h1>
      </div>

      <article className="bbh-policy-text" style={{ marginTop: 36 }}>
        {paragraphs(policy.body).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </article>

      <nav className="bbh-filters" style={{ marginTop: 40 }} aria-label="Other policies">
        {KEYS.filter((k) => k !== key).map((k) => (
          <Link key={k} to={`/policies/${k}`} className="bbh-btn sm outline">
            {policies[k].title}
          </Link>
        ))}
      </nav>
    </main>
  );
}

export default Policy;
