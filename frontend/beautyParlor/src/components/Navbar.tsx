import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import defaultLogo from "../assets/images/logo.png";
import { useCart } from "../lib/cart";
import { useSection } from "../lib/siteContent";
import { mediaUrl } from "../lib/media";

const LINKS = [
  { to: "/services", label: "Services" },
  { to: "/about", label: "About" },
  { to: "/lookbook", label: "Lookbook" },
  { to: "/shop", label: "Shop" },
  { to: "/locations", label: "Locations" },
];

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);
  const cart = useCart();
  const global = useSection("global");
  const logo = global.logoUrl ? mediaUrl(global.logoUrl) : defaultLogo;
  const tel = `tel:${global.phone.replace(/[^\d+]/g, "")}`;

  // Never leave the body scroll-locked, even if the drawer unmounts open.
  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <header className="bbh-header" data-header>
      <nav className={`bbh-nav ${menuOpen ? "open" : ""}`}>
        <div className="bbh-nav-top">
          <Link to="/" className="bbh-brand" onClick={close}>
            <img src={logo} alt={global.businessName} />
            <span>{global.businessName}</span>
          </Link>

          <button
            className={`bbh-burger ${menuOpen ? "open" : ""}`}
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span></span>
            <span></span>
            <span></span>
          </button>
        </div>

        <ul className="bbh-nav-links">
          {LINKS.map((link) => (
            <li key={link.to}>
              <NavLink
                to={link.to}
                onClick={close}
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                {link.label}
              </NavLink>
            </li>
          ))}
        </ul>

        {cart.count > 0 && (
          <button
            className="bbh-cart-btn"
            onClick={() => {
              close();
              cart.setOpen(true);
            }}
            aria-label={`Open cart, ${cart.count} item${cart.count === 1 ? "" : "s"}`}
          >
            <i className="fa-solid fa-bag-shopping" aria-hidden="true"></i>
            <span className="count">{cart.count}</span>
          </button>
        )}

        <Link className="bbh-btn sm" to="/book" onClick={close}>
          Book now
          <span className="dot"></span>
        </Link>

        {/* Secondary entry point — only surfaced in the mobile sheet, as the
            desktop bar has no room for it. */}
        <div className="bbh-nav-secondary">
          <Link to="/manage" onClick={close}>
            Manage booking
          </Link>

          <a href={tel}>{global.phone}</a>
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
