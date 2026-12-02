import { Link, useLocation, useNavigate } from "react-router-dom";
import { getAdminSession, logoutAdmin } from "../../api/adminAuthApi";

const pageInfo: Record<string, { title: string; subtitle: string }> = {
  "/admin": { title: "Dashboard", subtitle: "Today's appointments, takings, orders and stock at a glance." },
  "/admin/bookings": { title: "Bookings", subtitle: "Every appointment, with what has been paid and what is still due." },
  "/admin/diary": { title: "Appointment calendar", subtitle: "Appointments, walk-ins and check-in for the selected location." },
  "/admin/requests": { title: "Requests to confirm", subtitle: "Pay-in-studio bookings waiting for the studio to confirm." },
  "/admin/clients": { title: "Customers", subtitle: "Visit history and therapist notes." },
  "/admin/staff": { title: "Staff management", subtitle: "Therapists, their location and what they are qualified for." },
  "/admin/roster": { title: "Staff roster", subtitle: "Working hours for each therapist. Bookable times come from here." },
  "/admin/treatments": { title: "Services", subtitle: "Prices, durations, pictures and locations shown on the website and used for booking." },
  "/admin/service-categories": { title: "Service categories", subtitle: "Groups of services on the website and booking page." },
  "/admin/product-categories": { title: "Product categories", subtitle: "Groups of products in the shop." },
  "/admin/inventory": { title: "Inventory", subtitle: "Stock at every location, sales, deliveries, transfers and stocktakes." },
  "/admin/closures": { title: "Salon closures", subtitle: "Block out time for training, holidays and centre closures." },
  "/admin/reports": { title: "Reports", subtitle: "Revenue, treatments and chair utilisation." },
  "/admin/orders": { title: "Orders", subtitle: "Online orders: packing, shipping, pick-up, refunds and customer emails." },
  "/admin/products": { title: "Products", subtitle: "Add, edit, price, picture and stock every product in the online shop." },
  "/admin/website": { title: "Website management", subtitle: "Edit any page's words and pictures, preview, then publish." },
  "/admin/media": { title: "Media library", subtitle: "All pictures and videos used on the website." },
  "/admin/offers": { title: "Offers and discounts", subtitle: "Discount codes and promotional sign-ups." },
  "/admin/reviews": { title: "Reviews", subtitle: "Client reviews shown on the homepage." },
  "/admin/settings": { title: "Business settings", subtitle: "Booking, payment, refund, delivery and GST settings." },
  "/admin/users": { title: "User management", subtitle: "Sign-in accounts, roles, locations and activity." },
  "/admin/backup": { title: "Backup and export", subtitle: "Spreadsheets and full backups." },
  "/admin/account": { title: "My account", subtitle: "Change your password." },
};

interface AdminHeaderProps {
  openSidebar: () => void;
}

function AdminHeader({ openSidebar }: AdminHeaderProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const session = getAdminSession();

  const currentPage = pageInfo[location.pathname] || {
    title: "Admin dashboard",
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

      <div className="console-header-actions">
        <Link to="/admin/account" className="admin-logout-btn" title="My account">
          <i className="fa-solid fa-circle-user" aria-hidden="true"></i>
          <span className="console-hide-sm">{session?.name}</span>
        </Link>
        <button className="admin-logout-btn" onClick={handleLogout}>
          <i className="fa-solid fa-right-from-bracket" aria-hidden="true"></i>
          Log out
        </button>
      </div>
    </header>
  );
}

export default AdminHeader;
