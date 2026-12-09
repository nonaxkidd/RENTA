// Owner in Phase B: S3.
import { Router } from "express";
import { getPublicSettings } from "../controllers/settingsController";

const router = Router();

router.get("/public", getPublicSettings);

export default router;
