import { NavLink, Link } from "react-router-dom";
import { CAN, can, getAdminSession } from "../../api/adminAuthApi";

interface AdminSidebarProps {
  sidebarOpen: boolean;
  closeSidebar: () => void;
}

type Area = keyof typeof CAN;

// The studio side: bookings, chairs and stock.
const studioLinks: { label: string; path: string; icon: string; area: Area }[] = [
  { label: "Day view", path: "/admin/diary", icon: "fa-solid fa-calendar-day", area: "diary" },
  { label: "Requests", path: "/admin/requests", icon: "fa-solid fa-inbox", area: "requests" },
  { label: "Clients", path: "/admin/clients", icon: "fa-solid fa-user", area: "clients" },
  { label: "Roster", path: "/admin/roster", icon: "fa-solid fa-user-clock", area: "roster" },
  { label: "Treatments", path: "/admin/treatments", icon: "fa-solid fa-list", area: "treatments" },
  { label: "Inventory", path: "/admin/inventory", icon: "fa-solid fa-boxes-stacked", area: "inventory" },
  { label: "Closures", path: "/admin/closures", icon: "fa-solid fa-ban", area: "closures" },
  { label: "Reports", path: "/admin/reports", icon: "fa-solid fa-chart-pie", area: "reports" },
];

// The shop side and account administration.
const adminLinks: { label: string; path: string; icon: string; area: Area }[] = [
  { label: "Shop orders", path: "/admin/orders", icon: "fa-solid fa-box", area: "orders" },
  { label: "Shop catalogue", path: "/admin/products", icon: "fa-solid fa-bag-shopping", area: "products" },
  { label: "Shop settings", path: "/admin/shop-settings", icon: "fa-solid fa-sliders", area: "shopSettings" },
  { label: "Team access", path: "/admin/team", icon: "fa-solid fa-user-shield", area: "team" },
];

const ROLE_LABEL = { owner: "Owner", manager: "Manager", staff: "Staff" };

function AdminSidebar({ sidebarOpen, closeSidebar }: AdminSidebarProps) {
  const session = getAdminSession();
  const visibleStudio = studioLinks.filter((l) => can(session, l.area));
  const visibleAdmin = adminLinks.filter((l) => can(session, l.area));

  const renderLink = (link: (typeof studioLinks)[number]) => (
    <NavLink
      key={link.path}
      to={link.path}
      onClick={closeSidebar}
      className={({ isActive }) =>
        isActive ? "admin-side-link active" : "admin-side-link"
      }
    >
      <i className={link.icon} aria-hidden="true"></i>
      <span>{link.label}</span>
    </NavLink>
  );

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

      <nav className="admin-sidebar-nav" aria-label="Console">
        <div className="admin-sidebar-label">Studio</div>
        {visibleStudio.map(renderLink)}

        {visibleAdmin.length > 0 && (
          <>
            <div className="admin-sidebar-label">Business</div>
            {visibleAdmin.map(renderLink)}
          </>
        )}
      </nav>

      <div className="admin-sidebar-bottom">
        <Link to="/" className="admin-back-site">
          <i className="fa-solid fa-arrow-left" aria-hidden="true"></i>
          Back to Website
        </Link>
      </div>
    </aside>
  );
}

export default AdminSidebar;
