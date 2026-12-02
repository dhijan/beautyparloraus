import { NavLink, Link } from "react-router-dom";
import { CAN, can, getAdminSession } from "../../api/adminAuthApi";

interface AdminSidebarProps {
  sidebarOpen: boolean;
  closeSidebar: () => void;
}

type Area = keyof typeof CAN;

interface NavItem {
  label: string;
  path: string;
  icon: string;
  area: Area;
}

// Grouped the way the business works. Each link only shows for roles that
// may use it; the server enforces the same rules on every request.
const GROUPS: { label: string; links: NavItem[] }[] = [
  {
    label: "",
    links: [{ label: "Dashboard", path: "/admin", icon: "fa-solid fa-gauge", area: "dashboard" }],
  },
  {
    label: "Bookings",
    links: [
      { label: "Bookings", path: "/admin/bookings", icon: "fa-solid fa-receipt", area: "bookings" },
      { label: "Appointment calendar", path: "/admin/diary", icon: "fa-solid fa-calendar-day", area: "diary" },
      { label: "Requests to confirm", path: "/admin/requests", icon: "fa-solid fa-inbox", area: "requests" },
      { label: "Salon closures", path: "/admin/closures", icon: "fa-solid fa-ban", area: "closures" },
    ],
  },
  {
    label: "Shop",
    links: [
      { label: "Orders", path: "/admin/orders", icon: "fa-solid fa-box", area: "orders" },
      { label: "Products", path: "/admin/products", icon: "fa-solid fa-bag-shopping", area: "products" },
      { label: "Product categories", path: "/admin/product-categories", icon: "fa-solid fa-tags", area: "productCategories" },
      { label: "Inventory", path: "/admin/inventory", icon: "fa-solid fa-boxes-stacked", area: "inventory" },
    ],
  },
  {
    label: "Services",
    links: [
      { label: "Services", path: "/admin/treatments", icon: "fa-solid fa-spa", area: "treatments" },
      { label: "Service categories", path: "/admin/service-categories", icon: "fa-solid fa-layer-group", area: "serviceCategories" },
    ],
  },
  {
    label: "People",
    links: [
      { label: "Customers", path: "/admin/clients", icon: "fa-solid fa-user", area: "clients" },
      { label: "Staff management", path: "/admin/staff", icon: "fa-solid fa-user-tie", area: "staffManage" },
      { label: "Staff roster", path: "/admin/roster", icon: "fa-solid fa-user-clock", area: "roster" },
    ],
  },
  {
    label: "Website",
    links: [
      { label: "Website management", path: "/admin/website", icon: "fa-solid fa-pen-ruler", area: "website" },
      { label: "Media library", path: "/admin/media", icon: "fa-solid fa-photo-film", area: "media" },
      { label: "Offers & discounts", path: "/admin/offers", icon: "fa-solid fa-percent", area: "offers" },
      { label: "Reviews", path: "/admin/reviews", icon: "fa-solid fa-star", area: "reviews" },
    ],
  },
  {
    label: "Business",
    links: [
      { label: "Reports", path: "/admin/reports", icon: "fa-solid fa-chart-pie", area: "reports" },
      { label: "Business settings", path: "/admin/settings", icon: "fa-solid fa-sliders", area: "settings" },
      { label: "User management", path: "/admin/users", icon: "fa-solid fa-user-shield", area: "team" },
      { label: "Backup & export", path: "/admin/backup", icon: "fa-solid fa-cloud-arrow-down", area: "backup" },
      { label: "My account", path: "/admin/account", icon: "fa-solid fa-key", area: "account" },
    ],
  },
];

const ROLE_LABEL = { owner: "Owner", manager: "Manager", staff: "Staff" };

function AdminSidebar({ sidebarOpen, closeSidebar }: AdminSidebarProps) {
  const session = getAdminSession();

  return (
    <aside className={`admin-sidebar ${sidebarOpen ? "open" : ""}`}>
      <div className="admin-sidebar-top">
        <h2>BBH Admin</h2>
        <p>
          {session
            ? `${session.name} · ${ROLE_LABEL[session.role]}${session.studio ? ` · ${session.studio}` : ""}`
            : "Management Panel"}
        </p>
      </div>

      <nav className="admin-sidebar-nav" aria-label="Admin dashboard">
        {GROUPS.map((group) => {
          const links = group.links.filter((l) => can(session, l.area));
          if (!links.length) return null;
          return (
            <div key={group.label || "home"}>
              {group.label && <div className="admin-sidebar-label">{group.label}</div>}
              {links.map((link) => (
                <NavLink
                  key={link.path}
                  to={link.path}
                  end={link.path === "/admin"}
                  onClick={closeSidebar}
                  className={({ isActive }) => (isActive ? "admin-side-link active" : "admin-side-link")}
                >
                  <i className={link.icon} aria-hidden="true"></i>
                  <span>{link.label}</span>
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>

      <div className="admin-sidebar-bottom">
        <Link to="/" className="admin-back-site" target="_blank" rel="noopener">
          <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>
          View website
        </Link>
      </div>
    </aside>
  );
}

export default AdminSidebar;
