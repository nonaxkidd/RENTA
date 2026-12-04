import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Register from "./pages/Register";
import ListingDetail from "./pages/ListingDetail";
import ComparePage from "./pages/ComparePage";
import TenantDashboard from "./pages/TenantDashboard";
import OwnerDashboard from "./pages/OwnerDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import SuperAdminDashboard from "./pages/superadmin/SuperAdminDashboard";
import MockPayment from "./pages/MockPayment";
import ChangePasswordRequired from "./pages/ChangePasswordRequired";
import TermsPage from "./pages/legal/TermsPage";
import PrivacyPage from "./pages/legal/PrivacyPage";
import NotFound from "./pages/NotFound";
import ProtectedRoute from "./components/ProtectedRoute";
import OfflineBanner from "./components/OfflineBanner";
import PwaUpdatePrompt from "./components/PwaUpdatePrompt";
import AnnouncementBanner from "./components/AnnouncementBanner";
import { ToastProvider } from "./components/ui/Toast";
import { I18nProvider } from "./i18n/I18nProvider";
import { getStoredUser, getToken, homeForRole } from "./lib/auth";
import { PlatformProvider } from "./lib/platform";
import { PreferencesProvider } from "./preferences/PreferencesProvider";

/** App-wide banners shown above every page. */
function AppChrome() {
  return (
    <>
      <OfflineBanner />
      <PwaUpdatePrompt />
      <AnnouncementBanner />
    </>
  );
}

/** /settings and /notifications open that view on the signed-in user's dashboard (other query params, e.g. ?section=, are kept). */
function DashboardViewRedirect({ view }: { view: "settings" | "notifications" }) {
  const location = useLocation();
  const user = getStoredUser();

  if (!getToken() || !user) {
    return <Navigate to="/login" replace />;
  }

  const params = new URLSearchParams({ view });
  new URLSearchParams(location.search).forEach((value, key) => {
    if (key !== "view") params.append(key, value);
  });

  return <Navigate to={`${homeForRole(user.role)}?${params.toString()}`} replace />;
}

function App() {
  return (
    <BrowserRouter>
      <PlatformProvider>
        <PreferencesProvider>
          <I18nProvider>
            <ToastProvider>
              <AppChrome />
              <Routes>

                <Route
                  path="/"
                  element={<Landing />}
                />

                <Route
                  path="/login"
                  element={<Login />}
                />

                <Route
                  path="/register"
                  element={<Register />}
                />

                <Route
                  path="/listings/:id"
                  element={<ListingDetail />}
                />

                <Route
                  path="/compare"
                  element={
                    <ProtectedRoute allowedRole="tenant">
                      <ComparePage />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/tenant"
                  element={
                    <ProtectedRoute allowedRole="tenant">
                      <TenantDashboard />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/owner"
                  element={
                    <ProtectedRoute allowedRole="owner">
                      <OwnerDashboard />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowedRole="admin">
                      <AdminDashboard />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/pay/mock/:paymentId"
                  element={
                    <ProtectedRoute allowedRole="tenant">
                      <MockPayment />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/change-password"
                  element={
                    <ProtectedRoute>
                      <ChangePasswordRequired />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="/terms"
                  element={<TermsPage />}
                />

                <Route
                  path="/privacy"
                  element={<PrivacyPage />}
                />

                <Route
                  path="/settings"
                  element={<DashboardViewRedirect view="settings" />}
                />

                <Route
                  path="/notifications"
                  element={<DashboardViewRedirect view="notifications" />}
                />

                <Route
                  path="/superadmin/*"
                  element={
                    <ProtectedRoute allowedRole="superadmin">
                      <SuperAdminDashboard />
                    </ProtectedRoute>
                  }
                />

                <Route
                  path="*"
                  element={<NotFound />}
                />

              </Routes>
            </ToastProvider>
          </I18nProvider>
        </PreferencesProvider>
      </PlatformProvider>
    </BrowserRouter>
  );
}

export default App;
