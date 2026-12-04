// Mounted at /api/v1/superadmin (SPEC §4.4). Every route here is super-admin-only.
import { Router } from "express";
import { authenticate, requireSuperadmin } from "../middleware/authMiddleware";
import { getAuditLog } from "../controllers/adminController";
import {
  createAdmin,
  forceLogoutAdmin,
  forceLogoutUser,
  getOverview,
  getSettings,
  getSuspiciousActivity,
  listAdmins,
  listLoginEvents,
  listSessions,
  requireAdminPasswordChange,
  requireUserPasswordChange,
  resetAdminPassword,
  revokeSessionById,
  sendAnnouncement,
  setAdminStatus,
  updateAdmin,
  updateSettings,
} from "../controllers/superadminController";

const router = Router();

router.use(authenticate, requireSuperadmin);

router.get("/overview", getOverview);

router.get("/admins", listAdmins);
router.post("/admins", createAdmin);
router.patch("/admins/:id", updateAdmin);
router.patch("/admins/:id/status", setAdminStatus);
router.post("/admins/:id/force-logout", forceLogoutAdmin);
router.post("/admins/:id/require-password-change", requireAdminPasswordChange);
router.post("/admins/:id/reset-password", resetAdminPassword);

router.get("/security/login-events", listLoginEvents);
router.get("/security/sessions", listSessions);
router.delete("/security/sessions/:sid", revokeSessionById);
router.post("/security/users/:id/force-logout", forceLogoutUser);
router.post("/security/users/:id/require-password-change", requireUserPasswordChange);
router.get("/security/suspicious", getSuspiciousActivity);

router.get("/settings", getSettings);
router.patch("/settings/:section", updateSettings);

router.post("/announcements", sendAnnouncement);

// Same contract as GET /admin/audit (which is super-admin-only and returns every category).
router.get("/audit", getAuditLog);

export default router;
