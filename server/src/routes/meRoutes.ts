// Authenticated self-service endpoints. Preferences remain available during a required password change.
import { Router } from "express";
import {
  createSupportRequest,
  exportMyData,
  getMyPreferences,
  getPushPublicKey,
  listMySupportRequests,
  removeAvatar,
  sendTestPush,
  subscribePush,
  unsubscribePush,
  updateMyPreferences,
  uploadAvatar,
} from "../controllers/meController";
import { authenticate } from "../middleware/authMiddleware";
import { uploadSingle } from "../utils/files";

const router = Router();
router.use(authenticate);

router.get("/preferences", getMyPreferences);
router.patch("/preferences", updateMyPreferences);

router.post("/avatar", uploadSingle("avatar", "avatar"), uploadAvatar);
router.delete("/avatar", removeAvatar);

router.get("/push/public-key", getPushPublicKey);
router.post("/push/subscriptions", subscribePush);
router.delete("/push/subscriptions", unsubscribePush);
router.post("/push/test", sendTestPush);

router.get("/export", exportMyData);
router.get("/support-requests", listMySupportRequests);
router.post("/support-requests", createSupportRequest);

export default router;
