import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { getAdminSession, verifyAdminSession } from "../../api/adminAuthApi";

function AdminProtectedRoute() {
  const location = useLocation();
  const session = getAdminSession();

  // The token can be revoked server-side (account disabled, password reset)
  // before it expires. A 401 here signs the person out via apiRequest.
  useEffect(() => {
    if (session) verifyAdminSession().catch(() => {});
    // Re-check on every console navigation is unnecessary; once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!session) {
    return (
      <Navigate
        to={`/admin/login?next=${encodeURIComponent(location.pathname)}`}
        replace
      />
    );
  }

  return <Outlet />;
}

export default AdminProtectedRoute;
