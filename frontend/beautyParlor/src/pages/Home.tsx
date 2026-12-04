import { Fragment, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";

import { getFeaturedReviews } from "../api/reviewApi";
import { getHomepageStats } from "../api/homepageApi";
import { getBookingConfig } from "../api/bookingApi";
import { getCheckoutConfig, getShopProducts } from "../api/shopApi";

import type { Review } from "../types/review";
import type { HomepageStat } from "../types/homepage";
import type { Treatment } from "../api/bookingApi";
import type { ShopProduct } from "../types/shop";

import { FALLBACK_PRODUCT_IMAGE, defaultVariant, fmtPrice, groupVariants } from "../data/shopProducts";
import { useLocations, useSection } from "../lib/siteContent";
import type { SiteSections } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";
import SmartLink from "../components/SmartLink";

type HeroStat = Pick<HomepageStat, "id" | "value" | "suffix" | "label">;
type HomeContent = SiteSections["home"];
type OfferItem = { title: string; text: string; image: string; buttonText: string; link: string };

const STATS_FALLBACK: HeroStat[] = [
  { id: 1, value: "5000", suffix: "+", label: "Happy clients" },
  { id: 2, value: "3", suffix: "", label: "Suburbs in Sydney" },
  { id: 3, value: "10", suffix: "+", label: "Specialist therapists" },
  { id: 4, value: "20", suffix: "+", label: "Beauty treatments" },
];

// The four categories the design leads with, in order, when the owner has not
// picked featured treatments in Website Management.
const DEFAULT_FEATURED_LABELS = [
  "EYELASH EXTENSION",
  "BROW TATTOO",
  "ASAP FACIALS (AUSTRALIAN KIT)",
  "HENNA MEHENDI",
];

function pickFeatured(treatments: Treatment[], chosen: string[]) {
  if (chosen.length) {
    const picked = chosen
      .map((number) => treatments.find((t) => t.number === number))
      .filter((t): t is Treatment => Boolean(t));
    if (picked.length) return picked.slice(0, 8);
  }

  const wanted = DEFAULT_FEATURED_LABELS.map((label) => treatments.find((t) => t.label === label)).filter(
    (t): t is Treatment => Boolean(t)
  );
  const rest = treatments.filter((t) => !wanted.includes(t));
  return [...wanted, ...rest].slice(0, 4);
}

function IntroCopy({ intro }: { intro: HomeContent["intro"] }) {
  const words = intro.sentence.split(" ");

  return (
    <div className="bbh-hl" data-hl-wrap>
      <span className="mark">✳</span>

      {words.map((word, index) => {
        const pill = intro.pills.find((slot) => Number(slot.after) === index);

        return (
          <Fragment key={index}>
            <span style={{ "--i": index } as CSSProperties}>{word} </span>

            {pill && pill.image && (
              <span className="pill">
                <img src={mediaUrl(pill.image)} alt={pill.alt} loading="lazy" />
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function Home() {
  const home = useSection("home");
  const locations = useLocations();
  useSeo("home");

  const [stats, setStats] = useState<HeroStat[]>(STATS_FALLBACK);
  const [services, setServices] = useState<Treatment[]>([]);
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [checkoutOn, setCheckoutOn] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);

  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    getHomepageStats()
      .then((data) => {
        if (data.length) setStats(data);
      })
      .catch(() => {});

    getBookingConfig()
      .then((config) => setServices(config.treatments))
      .catch(() => {});

    // Products the owner marked "Feature on homepage", or the first few.
    getShopProducts({ featured: true })
      .then((featured) => (featured.length ? featured : getShopProducts()))
      .then(setProducts)
      .catch(() => {});

    getCheckoutConfig()
      .then((config) => setCheckoutOn(Boolean(config?.enabled)))
      .catch(() => {});

    getFeaturedReviews()
      .then(setReviews)
      .catch(() => {});
  }, []);

  // Safari and iOS ignore the autoplay attribute unless the element is
  // muted before play() is called.
  const heroVideo = home.hero.videoUrl;
  useEffect(() => {
    const element = video.current;
    if (!element) return;

    element.muted = true;
    element.play().catch(() => {});
  }, [heroVideo]);

  const featured = pickFeatured(services, (home.services.featured as string[]).filter(Boolean));
  const offers = home.offers.items as OfferItem[];
  // Grouped and priced the way /shop does, so a card here never quotes a size
  // or price the shop does not lead with.
  const preview = groupVariants(products, checkoutOn)
    .slice(0, 4)
    .map((group) => defaultVariant(group, checkoutOn));
  const quotes = reviews.slice(0, 4);
  const hero = home.hero;

  const sections: Record<string, ReactNode> = {
    intro: (
      <section className="bbh-intro" id="intro" key="intro">
        <div className="bbh-eyebrow brass">{home.intro.eyebrow}</div>

        <IntroCopy intro={home.intro} />

        <p className="bbh-intro-note" data-reveal="2">
          {home.intro.note}
        </p>
      </section>
    ),

    glimpse: (
      <section className="bbh-section" style={{ paddingTop: 104 }} key="glimpse">
        <div className="bbh-glimpse">
          {home.glimpse.cards.map((card, index) => (
            <SmartLink
              key={`${card.chip}-${index}`}
              data-reveal={index}
              to={card.link || "/lookbook"}
              className={`bbh-glimpse-card ${
                card.style === "ink" ? "ink" : card.style === "pale" ? "pale" : ""
              }`}
            >
              {card.style === "photo" && card.image && (
                <>
                  <img src={mediaUrl(card.image)} alt="" loading="lazy" />
                  <span className="shade"></span>
                </>
              )}

              <span className="bbh-chip">{card.chip}</span>
              <span className="pip"></span>

              <h3>
                {card.titleLine1}
                <br />
                {card.titleLine2}
              </h3>

              <p>{card.text}</p>
            </SmartLink>
          ))}
        </div>

        <div className="bbh-glimpse-cta" data-reveal="0">
          <span className="bbh-note">{home.glimpse.ctaNote}</span>
          <SmartLink className="bbh-btn" to={home.glimpse.ctaButton.link}>
            {home.glimpse.ctaButton.text}
          </SmartLink>
        </div>
      </section>
    ),

    offers:
      offers.length > 0 ? (
        <section className="bbh-section" id="offers" style={{ paddingTop: 120 }} key="offers">
          <div className="bbh-head">
            <div>
              <div className="bbh-eyebrow" data-reveal="0">
                {home.offers.eyebrow}
              </div>
              <h2 className="bbh-display bbh-h2" data-reveal="1">
                {home.offers.title} <em>{home.offers.titleEmphasis}</em>
              </h2>
            </div>
          </div>

          <div className="bbh-grid-3">
            {offers.map((offer, index) => (
              <article key={`${offer.title}-${index}`} className="bbh-prod bbh-glass bbh-lift" data-reveal={index % 3}>
                {offer.image && (
                  <div className="bbh-thumb">
                    <img src={mediaUrl(offer.image)} alt={offer.title} loading="lazy" />
                  </div>
                )}
                <h4>{offer.title}</h4>
                <p>{offer.text}</p>
                {offer.buttonText && offer.link && (
                  <div className="bbh-card-foot">
                    <SmartLink className="bbh-btn sm" to={offer.link}>
                      {offer.buttonText}
                    </SmartLink>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null,

    services: (
      <section className="bbh-section" id="services" style={{ paddingTop: 120 }} key="services">
        <div className="bbh-head">
          <div>
            <div className="bbh-eyebrow" data-reveal="0">
              {home.services.eyebrow}
            </div>
            <h2 className="bbh-display bbh-h2" data-reveal="1">
              {home.services.title} <em>{home.services.titleEmphasis}</em>
            </h2>
          </div>

          <Link className="bbh-btn ghost" to="/services" data-reveal="2">
            {home.services.buttonText.replace("{count}", String(services.length || "")).replace(/\s+/g, " ")}
          </Link>
        </div>

        <div className="bbh-grid-4">
          {featured.map((service, index) => (
            <Link
              key={service.number}
              to="/services"
              className="bbh-svc-card bbh-glass bbh-lift"
              data-reveal={index}
            >
              <div className="bbh-thumb">
                <img src={mediaUrl(service.imageUrl)} alt={service.title} loading="lazy" />
                <span className="tag">{service.label}</span>
              </div>

              <h3>{service.title}</h3>
              <p>{service.description}</p>

              <div className="bbh-card-foot">
                <span>{service.number}</span>
                <span>{home.services.cardLinkText}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    ),

    shop: (
      <section className="bbh-section" id="shop" style={{ paddingTop: 150 }} key="shop">
        <div className="bbh-head">
          <div>
            <div className="bbh-eyebrow" data-reveal="0">
              {home.shop.eyebrow}
            </div>
            <h2 className="bbh-display bbh-h2" data-reveal="1">
              {home.shop.title} <em>{home.shop.titleEmphasis}</em> {home.shop.titleEnd}
            </h2>
            <p data-reveal="2">{home.shop.text}</p>
          </div>

          <Link className="bbh-btn ghost" to="/shop" data-reveal="3">
            {home.shop.buttonText}
          </Link>
        </div>

        <div className="bbh-grid-4">
          {preview.map((product, index) => (
            <Link
              key={product.id}
              to={`/shop/product/${product.id}`}
              className="bbh-prod bbh-glass bbh-lift"
              data-reveal={index}
            >
              <div className="bbh-thumb">
                <img src={mediaUrl(product.imageUrl) || FALLBACK_PRODUCT_IMAGE} alt={product.name} loading="lazy" />
                {product.tag && <span className="tag ink">{product.tag}</span>}
              </div>

              <span className="cat">{product.categoryName}</span>
              <h4>{product.variantGroup}</h4>
              <p>{product.desc}</p>

              <div className="bbh-card-foot">
                <span className="bbh-price">
                  {product.salePrice !== null && <s className="bbh-was">{fmtPrice(product.price)}</s>}{" "}
                  {fmtPrice(product.currentPrice)}
                </span>
                <span className="bbh-rating">{product.variantLabel || ""}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    ),

    reviews:
      quotes.length > 0 ? (
        <section className="bbh-section" style={{ paddingTop: 140 }} key="reviews">
          <div className="bbh-split">
            <div className="bbh-sticky">
              <div className="bbh-eyebrow" data-reveal="0">
                {home.reviews.eyebrow}
              </div>
              <h2 className="bbh-display bbh-h2" data-reveal="1">
                {home.reviews.titleLine1}
                <br />
                <em>{home.reviews.titleEmphasis}</em>
              </h2>
              <div data-reveal="2" style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 26 }}>
                <div className="bbh-stars" style={{ fontSize: 15 }}>
                  ★★★★★
                </div>
                <span style={{ fontSize: 14, color: "rgba(23,20,15,.55)" }}>{home.reviews.ratingText}</span>
              </div>
            </div>

            <div className="bbh-quotes">
              {quotes.map((review, index) => (
                <figure key={review.id} className="bbh-quote bbh-glass bbh-lift" data-reveal={index % 2}>
                  <div className="bbh-stars">
                    {"★".repeat(review.rating)}
                    {"☆".repeat(Math.max(0, 5 - review.rating))}
                  </div>

                  <blockquote>“{review.reviewText}”</blockquote>

                  <figcaption>
                    <span className="bbh-avatar">{review.avatarLetter || review.clientName.charAt(0)}</span>
                    <span>
                      <strong>{review.clientName}</strong>
                      <span>
                        {review.serviceName || "Beauty client"}
                        {review.location ? ` — ${review.location}` : ""}
                      </span>
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      ) : null,

    about: (
      <section className="bbh-section" id="about" style={{ paddingTop: 150 }} key="about">
        <div className="bbh-about">
          <div style={{ position: "relative" }}>
            <div className="bbh-about-main" data-reveal="0">
              <img src={mediaUrl(home.about.mainImage)} alt={home.about.mainImageAlt} loading="lazy" />
            </div>

            <div className="bbh-about-accent" data-reveal="1">
              <div className="shot">
                <img src={mediaUrl(home.about.accentImage)} alt={home.about.accentImageAlt} loading="lazy" />
              </div>

              <div className="bbh-badge">
                <b>{home.about.badgeValue}</b>
                <div className="bbh-meta" style={{ marginTop: 5 }}>
                  {home.about.badgeLabel}
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="bbh-eyebrow" data-reveal="0">
              {home.about.eyebrow}
            </div>

            <h2 className="bbh-display bbh-h2" data-reveal="1" style={{ marginTop: 18 }}>
              {home.about.titleLine1}
              <br />
              <em>{home.about.titleEmphasis}</em>
            </h2>

            <p
              data-reveal="2"
              style={{ margin: "26px 0 0", maxWidth: 560, fontSize: 17, lineHeight: 1.6, color: "rgba(23,20,15,.72)" }}
            >
              {home.about.paragraph1}
            </p>

            <p
              data-reveal="3"
              style={{ margin: "16px 0 0", maxWidth: 560, fontSize: 15, lineHeight: 1.68, color: "rgba(23,20,15,.55)" }}
            >
              {home.about.paragraph2}
            </p>

            <div className="bbh-mission bbh-glass bbh-lift" data-reveal="4">
              <div className="icon">✳</div>
              <div>
                <h4>{home.about.missionTitle}</h4>
                <p>{home.about.missionText}</p>
              </div>
            </div>

            <div className="bbh-tags" data-reveal="5">
              {home.about.values.map((value) => (
                <span className="bbh-tag" key={value}>
                  <i>✓</i>
                  {value}
                </span>
              ))}
            </div>

            <SmartLink className="bbh-btn" to={home.about.button.link} data-reveal="6" style={{ marginTop: 30 }}>
              {home.about.button.text}
            </SmartLink>
          </div>
        </div>
      </section>
    ),

    booking: (
      <section className="bbh-section" id="booking" style={{ marginTop: 150 }} key="booking">
        <div className="bbh-dark bbh-book-panel" data-reveal="0">
          <div className="bbh-dark-glow" data-parallax="-0.06"></div>

          <div className="bbh-book">
            <div>
              <div className="bbh-eyebrow light">{home.booking.eyebrow}</div>

              <h2
                className="bbh-display"
                style={{ margin: "20px 0 0", fontSize: "clamp(38px,5vw,72px)", lineHeight: 0.98, letterSpacing: "-0.025em" }}
              >
                {home.booking.titleLine1}
                <br />
                <em style={{ color: "var(--bbh-brass)" }}>{home.booking.titleEmphasis}</em>
              </h2>

              <p style={{ margin: "22px 0 0", maxWidth: 440, fontSize: 15, lineHeight: 1.62, color: "rgba(242,239,233,.62)" }}>
                {home.booking.text}
              </p>

              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 34 }}>
                <SmartLink className="bbh-btn cream" to={home.booking.primaryButton.link}>
                  {home.booking.primaryButton.text}
                </SmartLink>

                <SmartLink className="bbh-btn outline-light" to={home.booking.secondaryButton.link}>
                  {home.booking.secondaryButton.text}
                </SmartLink>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {home.booking.contactRows.map((row) => (
                <div className="bbh-contact-row" key={row.label}>
                  <div>
                    <div className="bbh-eyebrow light">{row.label}</div>
                    <div className="val">{row.value}</div>
                  </div>
                  <span className="mark">{row.mark}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    ),

    locations: (
      <section className="bbh-section" id="locations" style={{ padding: "132px 24px 120px" }} key="locations">
        <div className="bbh-head">
          <h2 className="bbh-display bbh-h2" data-reveal="0">
            {home.locations.title} <em>{home.locations.titleEmphasis}</em>
          </h2>

          <div data-reveal="1" style={{ display: "flex", alignItems: "flex-end", gap: 24, flexWrap: "wrap" }}>
            <p style={{ margin: 0, maxWidth: 280 }}>{home.locations.text}</p>
            <Link className="bbh-btn ghost" to="/locations">
              {home.locations.buttonText}
            </Link>
          </div>
        </div>

        <div className="bbh-grid-4">
          {locations.map((studio, index) => (
            <div key={studio.k} className="bbh-loc-card bbh-glass bbh-lift" data-reveal={index}>
              <span className="bbh-meta" style={{ color: "var(--bbh-brass-deep)" }}>
                {studio.no}
              </span>

              <h3>{studio.name}</h3>

              <p>{studio.address}</p>

              <div className="lines">
                {studio.phone && <a href={`tel:${studio.tel}`}>{studio.phone}</a>}
                <span className="bbh-meta">{studio.hours}</span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Link className="bbh-btn sm" to={`/book?studio=${encodeURIComponent(studio.k)}`}>
                  Book
                </Link>
                {studio.mapUrl && (
                  <a className="bbh-btn sm outline" href={studio.mapUrl} target="_blank" rel="noreferrer">
                    Directions ↗
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    ),
  };

  return (
    <main id="top">
      <section className="bbh-hero" data-hero>
        {hero.videoUrl ? (
          <video
            key={hero.videoUrl}
            ref={video}
            data-hero-media
            src={mediaUrl(hero.videoUrl)}
            poster={hero.imageUrl ? mediaUrl(hero.imageUrl) : undefined}
            autoPlay
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
            onEnded={(event) => {
              // Freeze on the final frame rather than looping or going black.
              const element = event.currentTarget;
              element.pause();
              if (element.duration) {
                element.currentTime = Math.max(0, element.duration - 0.04);
              }
            }}
          />
        ) : (
          hero.imageUrl && (
            <img className="bbh-hero-fallback" data-hero-media src={mediaUrl(hero.imageUrl)} alt="" aria-hidden="true" />
          )
        )}

        <div className="bbh-hero-scrim v"></div>
        <div className="bbh-hero-scrim h"></div>

        <div className="bbh-hero-inner" data-hero-inner>
          <div className="bbh-hero-badge bbh-fade-up">
            <i></i>
            {hero.badge}
          </div>

          <h1 className="bbh-hero-title">
            <span>
              <span>{hero.titleLine1}</span>
            </span>
            <span>
              <span>
                <em>{hero.titleEmphasis}</em> {hero.titleLine2}
              </span>
            </span>
          </h1>

          <div className="bbh-hero-row">
            <div className="bbh-hero-actions bbh-fade-up" style={{ animationDelay: "0.58s" }}>
              <SmartLink className="bbh-btn cream" to={hero.primaryButton.link}>
                {hero.primaryButton.text}
              </SmartLink>

              <SmartLink className="bbh-btn glass" to={hero.secondaryButton.link}>
                {hero.secondaryButton.text}
              </SmartLink>
            </div>

            <p className="bbh-hero-blurb bbh-fade-up" style={{ animationDelay: "0.46s" }}>
              {hero.blurb}
            </p>
          </div>

          <div className="bbh-hero-foot bbh-fade-up" style={{ animationDelay: "0.72s" }}>
            <div className="bbh-hero-stats">
              {stats.map((stat) => (
                <div key={stat.id}>
                  <div className="bbh-stat-value">
                    {stat.value}
                    <span>{stat.suffix}</span>
                  </div>
                  <div className="bbh-stat-label">{stat.label}</div>
                </div>
              ))}
            </div>

            <div className="bbh-hero-open">
              <span className="pip"></span>
              <span className="txt">
                {hero.openLabel} <em>{hero.openHours}</em>
              </span>
              <span className="note">{hero.openNote}</span>
            </div>
          </div>
        </div>
      </section>

      <div className="bbh-overlap">
        {home.sections.filter((s) => s.visible).map((s) => sections[s.key] ?? null)}
      </div>
    </main>
  );
}

export default Home;
