import { Suspense, lazy, useEffect } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";

import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import BackToTop from "./components/BackToTop";
import DiscountPopup from "./components/DiscountPopup";
import CartDrawer from "./components/CartDrawer";
import AnnouncementBar from "./components/AnnouncementBar";

const AdminLayout = lazy(() => import("./components/admin/AdminLayout"));
import AdminProtectedRoute from "./components/admin/AdminProtectedRoute";

import Home from "./pages/Home";
import About from "./pages/About";
import Services from "./pages/Services";
import Lookbook from "./pages/Lookbook";
import Locations from "./pages/Locations";
import Products from "./pages/Products";
import ProductDetail from "./pages/ProductDetail";
import Checkout from "./pages/Checkout";
import Book from "./pages/Book";
import Manage from "./pages/Manage";
import CheckoutSuccess from "./pages/CheckoutSuccess";
import Faq from "./pages/Faq";
import Policy from "./pages/Policy";

const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminResetPassword = lazy(() => import("./pages/AdminResetPassword"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminBookings = lazy(() => import("./pages/AdminBookings"));
const AdminOrders = lazy(() => import("./pages/AdminOrders"));
const AdminProducts = lazy(() => import("./pages/AdminProducts"));
const AdminCategories = lazy(() => import("./pages/AdminCategories"));
const AdminDiary = lazy(() => import("./pages/AdminDiary"));
const AdminRequests = lazy(() => import("./pages/AdminRequests"));
const AdminClients = lazy(() => import("./pages/AdminClients"));
const AdminStaff = lazy(() => import("./pages/AdminStaff"));
const AdminRoster = lazy(() => import("./pages/AdminRoster"));
const AdminTreatments = lazy(() => import("./pages/AdminTreatments"));
const AdminInventory = lazy(() => import("./pages/AdminInventory"));
const AdminClosures = lazy(() => import("./pages/AdminClosures"));
const AdminReports = lazy(() => import("./pages/AdminReports"));
const AdminWebsite = lazy(() => import("./pages/AdminWebsite"));
const AdminMedia = lazy(() => import("./pages/AdminMedia"));
const AdminOffers = lazy(() => import("./pages/AdminOffers"));
const AdminReviews = lazy(() => import("./pages/AdminReviews"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminBackup = lazy(() => import("./pages/AdminBackup"));
const AdminAccount = lazy(() => import("./pages/AdminAccount"));

import { useBbhEffects } from "./lib/bbhEffects";
import { SiteContentProvider } from "./lib/siteContent";

/** The public website: navigation, page, footer and the site's animations. */
function PublicSite({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const isShopPage = location.pathname.startsWith("/shop") || location.pathname.startsWith("/checkout");

  // Runs inside the content provider, after the page content exists, so the
  // scroll effects find the hero and the reveal-on-scroll elements.
  useBbhEffects(location.pathname);

  return (
    <div className="bbh">
      <div className="bbh-cursor" data-cursor aria-hidden="true"></div>

      <div className="bbh-blobs" aria-hidden="true">
        <span data-parallax="0.10"></span>
        <span data-parallax="-0.16"></span>
        <span data-parallax="0.06"></span>
      </div>

      <AnnouncementBar />
      <Navbar />

      {children}

      <Footer />
      <BackToTop />
      <CartDrawer />
      {!isShopPage && <DiscountPopup />}
    </div>
  );
}

function App() {
  const location = useLocation();
  const isAdminPage = location.pathname.startsWith("/admin");

  useEffect(() => {
    if (location.hash) {
      window.setTimeout(() => {
        document.querySelector(location.hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 0);
      return;
    }

    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location.pathname, location.hash]);

  const routes = (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/about" element={<About />} />

      <Route path="/services" element={<Services />} />
      <Route path="/lookbook" element={<Lookbook />} />
      <Route path="/locations" element={<Locations />} />
      <Route path="/shop" element={<Products />} />
      <Route path="/shop/product/:id" element={<ProductDetail />} />
      <Route path="/checkout" element={<Checkout />} />
      <Route path="/shop/checkout/success" element={<CheckoutSuccess />} />
      <Route path="/faq" element={<Faq />} />
      <Route path="/policies/:slug" element={<Policy />} />

      <Route path="/book" element={<Book />} />
      <Route path="/manage" element={<Manage />} />

      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin/reset-password" element={<AdminResetPassword />} />

      <Route path="/admin" element={<AdminProtectedRoute />}>
        <Route element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />

          <Route path="bookings" element={<AdminBookings />} />
          <Route path="diary" element={<AdminDiary />} />
          <Route path="requests" element={<AdminRequests />} />
          <Route path="closures" element={<AdminClosures />} />

          <Route path="orders" element={<AdminOrders />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="product-categories" element={<AdminCategories key="product" kind="product" />} />
          <Route path="inventory" element={<AdminInventory />} />

          <Route path="treatments" element={<AdminTreatments />} />
          <Route path="services" element={<Navigate to="/admin/treatments" replace />} />
          <Route path="service-categories" element={<AdminCategories key="service" kind="service" />} />

          <Route path="clients" element={<AdminClients />} />
          <Route path="staff" element={<AdminStaff />} />
          <Route path="roster" element={<AdminRoster />} />

          <Route path="website" element={<AdminWebsite />} />
          <Route path="media" element={<AdminMedia />} />
          <Route path="offers" element={<AdminOffers />} />
          <Route path="reviews" element={<AdminReviews />} />

          <Route path="reports" element={<AdminReports />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="backup" element={<AdminBackup />} />
          <Route path="account" element={<AdminAccount />} />

          {/* Older addresses from before the dashboard was reorganised. */}
          <Route path="team" element={<Navigate to="/admin/users" replace />} />
          <Route path="shop-settings" element={<Navigate to="/admin/settings" replace />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Route>

      {/* /contact, /blogs and /services/:slug are gone — send any stale
          inbound link home rather than rendering an empty shell. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );

  if (isAdminPage) {
    // The admin dashboard is a separate chunk, so guests never download it.
    return (
      <Suspense fallback={<p className="studio-muted" style={{ padding: 24 }}>Loading the admin dashboard…</p>}>
        {routes}
      </Suspense>
    );
  }

  return (
    <SiteContentProvider>
      <PublicSite>{routes}</PublicSite>
    </SiteContentProvider>
  );
}

export default App;
