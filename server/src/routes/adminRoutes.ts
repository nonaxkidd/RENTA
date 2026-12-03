import { Router } from "express";
import {
  getStats,
  getOwners,
  reviewOwner,
  getAdminListings,
  reviewListing,
  getUsers,
  createUser,
  updateUser,
  setUserStatus,
  resetUserPassword,
  getReports,
  getAuditLog,
  getPayments,
  markPaymentRefunded,
} from "../controllers/adminController";
import { readOwnerDocument } from "../controllers/verificationController";
import { authenticate, requireRole, requireSuperadmin } from "../middleware/authMiddleware";

const router = Router();

// Every route in this file is administrator-only
router.use(authenticate, requireRole("admin"));

router.get("/stats", getStats);
router.get("/owners", getOwners);
router.patch("/owners/:id/review", reviewOwner);
router.get("/listings", getAdminListings);
router.patch("/listings/:id/review", reviewListing);
router.get("/users", getUsers);
router.post("/users", createUser);
router.patch("/users/:id", updateUser);
router.patch("/users/:id/status", setUserStatus);
router.patch("/users/:id/password", resetUserPassword);
router.get("/reports", getReports);
router.get("/audit", requireSuperadmin, getAuditLog);
router.get("/payments", getPayments);
router.patch("/payments/:id/refund", markPaymentRefunded);
router.get("/owners/:id/documents/:kind", readOwnerDocument);

export default router;