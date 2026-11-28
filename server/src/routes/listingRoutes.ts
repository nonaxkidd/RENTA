import { Router } from "express";
import {
  getListings,
  getListingById,
  getMyListings,
  getBarangays,
  getBarangayCenter,
  createListing,
  updateListing,
  archiveListing,
  uploadListingPhoto,
  uploadListingPanorama,
} from "../controllers/listingController";
import { deleteTourScene, getVirtualTour, stitchTourRoom, updateVirtualTour } from "../controllers/tourController";
import { authenticate, requireRole } from "../middleware/authMiddleware";
import { upload, uploadPanorama, uploadTourCaptures } from "../utils/files";

const router = Router();

// IMPORTANT: "/mine" must be registered before "/:id",
// otherwise Express treats "mine" as an :id value.
router.get("/mine", authenticate, requireRole("owner"), getMyListings);
router.get("/barangays", getBarangays);
router.get("/barangay-center", getBarangayCenter);

router.get("/", getListings);
router.get("/:id", getListingById);

router.post("/photo", authenticate, requireRole("owner"), upload.single("photo"), uploadListingPhoto);
router.post("/panorama", authenticate, requireRole("owner"), (req, res, next) => {
  uploadPanorama.single("photo")(req, res, (error) => {
    if (error) return res.status(400).json({ message: "360° photos must be JPEG or WebP and at most 15 MB." });
    next();
  });
}, uploadListingPanorama);
router.get("/:id/tour", authenticate, requireRole("owner", "admin"), getVirtualTour);
router.put("/:id/tour", authenticate, requireRole("owner", "admin"), updateVirtualTour);
router.delete("/:id/tour/scenes", authenticate, requireRole("owner", "admin"), deleteTourScene);
router.post("/:id/tour/stitch", authenticate, requireRole("owner", "admin"), (req, res, next) => {
  uploadTourCaptures.array("photos", 12)(req, res, (error) => {
    if (error) return res.status(400).json({ message: "Each capture must be a JPEG or WebP photo at most 8 MB. Send 10 to 12 photos." });
    next();
  });
}, stitchTourRoom);
router.post("/", authenticate, requireRole("owner"), createListing);
router.put("/:id", authenticate, requireRole("owner"), updateListing);
router.delete("/:id", authenticate, requireRole("owner"), archiveListing);

export default router;