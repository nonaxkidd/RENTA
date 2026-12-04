import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { getToken, homeForRole, useStoredUser, type Role } from "../lib/auth";

interface ProtectedRouteProps {
  children: ReactNode;
  /** Omit to admit any signed-in role. Roles are otherwise matched exactly. */
  allowedRole?: Role;
}

function ProtectedRoute({
  children,
  allowedRole,
}: ProtectedRouteProps) {
  const location = useLocation();
  // Guarded parse of the stored user; re-renders on sign-in/sign-out.
  const user = useStoredUser();
  const token = getToken();

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (user.mustChangePassword && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }

  const allowed = !allowedRole || user.role === allowedRole;

  if (!allowed) {
    return <Navigate to={homeForRole(user.role)} replace />;
  }

  return children;
}

export default ProtectedRoute;
