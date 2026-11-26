import { useLocation, useNavigate } from "react-router-dom";
import { logoutAdmin } from "../../api/adminAuthApi";

const pageInfo: Record<string, { title: string; subtitle: string }> = {
  "/admin/diary": {
    title: "Day view",
    subtitle: "Appointments, walk-ins and check-in for the selected studio.",
  },
  "/admin/requests": {
    title: "Booking requests",
    subtitle: "Online bookings waiting for the studio to confirm.",
  },
  "/admin/clients": {
    title: "Clients",
    subtitle: "Visit history and therapist notes.",
  },
  "/admin/roster": {
    title: "Roster",
    subtitle: "Working hours for each therapist.",
  },
  "/admin/treatments": {
    title: "Treatment menu",
    subtitle: "Prices and durations shown on the website and used for booking.",
  },
  "/admin/inventory": {
    title: "Inventory",
    subtitle: "Stock on hand, movements, transfers and purchase orders.",
  },
  "/admin/closures": {
    title: "Closures",
    subtitle: "Block out time for training, holidays and centre closures.",
  },
  "/admin/reports": {
    title: "Reports",
    subtitle: "Revenue, treatments and chair utilisation.",
  },
  "/admin/orders": {
    title: "Shop orders",
    subtitle: "Payment status, fulfilment, refunds and customer emails.",
  },
  "/admin/products": {
    title: "Shop catalogue",
    subtitle: "Add, edit, and hide the products sold on the website.",
  },
  "/admin/shop-settings": {
    title: "Shop settings",
    subtitle: "Delivery fee, GST tax invoices and discount codes.",
  },
  "/admin/team": {
    title: "Team access",
    subtitle: "Console accounts, roles and studio assignments.",
  },
};

interface AdminHeaderProps {
  openSidebar: () => void;
}

function AdminHeader({ openSidebar }: AdminHeaderProps) {
  const location = useLocation();
  const navigate = useNavigate();

  const currentPage = pageInfo[location.pathname] || {
    title: "Studio console",
    subtitle: "Brow Beauty Hub management.",
  };

  const handleLogout = () => {
    logoutAdmin();
    navigate("/admin/login");
  };

  return (
    <header className="admin-top-header">
      <button className="admin-mobile-menu" onClick={openSidebar} aria-label="Open menu">
        <i className="fa-solid fa-bars" aria-hidden="true"></i>
      </button>

      <div className="admin-header-text">
        <p className="admin-eyebrow">Brow Beauty Hub</p>
        <h1>{currentPage.title}</h1>
        <p>{currentPage.subtitle}</p>
      </div>

      <button className="admin-logout-btn" onClick={handleLogout}>
        <i className="fa-solid fa-right-from-bracket" aria-hidden="true"></i>
        Log out
      </button>
    </header>
  );
}

export default AdminHeader;
