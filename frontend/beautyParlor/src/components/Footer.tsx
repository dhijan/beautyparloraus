import { Link } from "react-router-dom";
import defaultLogo from "../assets/images/logo.png";
import { useLocations, useSection } from "../lib/siteContent";
import { mediaUrl } from "../lib/media";
import SmartLink from "./SmartLink";

function Footer() {
  const global = useSection("global");
  const locations = useLocations();

  // One line per phone number, so the two Hurstville studios share a line.
  const phones = locations.reduce<{ phone: string; tel: string; names: string[] }[]>((list, l) => {
    if (!l.phone) return list;
    const found = list.find((p) => p.tel === l.tel);
    const name = l.short.replace(/\s*(L\d|Level \d)$/i, "");
    if (found) {
      if (!found.names.includes(name)) found.names.push(name);
    } else list.push({ phone: l.phone, tel: l.tel, names: [name] });
    return list;
  }, []);

  const socials = [
    { label: "Instagram", icon: "fa-instagram", href: global.socials.instagram },
    { label: "Facebook", icon: "fa-facebook-f", href: global.socials.facebook },
    { label: "TikTok", icon: "fa-tiktok", href: global.socials.tiktok },
  ].filter((s) => s.href);

  return (
    <footer className="bbh-footer">
      <div className="bbh-section">
        <div className="bbh-footer-grid">
          <div>
            <Link to="/">
              <img src={global.logoUrl ? mediaUrl(global.logoUrl) : defaultLogo} alt={global.businessName} />
            </Link>

            <p>
              {global.footerText}
              <br />
              {global.footerHours}
            </p>

            <div className="bbh-socials">
              {socials.map((s) => (
                <a key={s.label} aria-label={s.label} href={s.href} rel="noopener noreferrer" target="_blank">
                  <i className={`fa-brands ${s.icon}`}></i>
                </a>
              ))}
            </div>
          </div>

          <div className="bbh-footer-col">
            <span className="bbh-eyebrow">Services</span>
            {global.footerServiceLinks.map((l, i) => (
              <SmartLink key={`${l.text}-${i}`} to={l.link}>
                {l.text}
              </SmartLink>
            ))}
          </div>

          <div className="bbh-footer-col">
            <span className="bbh-eyebrow">Studio</span>
            <Link to="/about">About us</Link>
            <Link to="/lookbook">Lookbook</Link>
            <Link to="/locations">Locations</Link>
            <Link to="/shop">Shop</Link>
            <Link to="/faq">FAQ</Link>
          </div>

          <div className="bbh-footer-col">
            <span className="bbh-eyebrow">Contact</span>
            {phones.map((p) => (
              <a key={p.tel} href={`tel:${p.tel}`}>
                {p.phone} — {p.names.join(" & ")}
              </a>
            ))}
            <a href={`mailto:${global.email}`}>{global.email}</a>
            <Link to="/book">Book an appointment</Link>
            <Link to="/manage">Manage a booking</Link>
          </div>
        </div>

        <div className="bbh-footer-bottom">
          <span>{global.copyright}</span>
          <span className="bbh-footer-legal">
            <Link to="/policies/privacy">Privacy</Link>
            <Link to="/policies/terms">Terms</Link>
            <Link to="/policies/delivery">Delivery</Link>
            <Link to="/policies/refund">Refunds</Link>
            <Link to="/policies/cancellation">Cancellations</Link>
          </span>
          <span>{global.footerTagline}</span>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
