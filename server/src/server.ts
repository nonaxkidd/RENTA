import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import mongoose from "mongoose";
import authRoutes from "./routes/authRoutes";
import dashboardRoutes from "./routes/dashboardRoutes";
import listingRoutes from "./routes/listingRoutes";
import favoriteRoutes from "./routes/favoriteRoutes";
import historyRoutes from "./routes/historyRoutes";
import verificationRoutes from "./routes/verificationRoutes";
import adminRoutes from "./routes/adminRoutes";
import reservationRoutes from "./routes/reservationRoutes";
import reviewRoutes from "./routes/reviewRoutes";
import paymentRoutes from "./routes/paymentRoutes";
import notificationRoutes from "./routes/notificationRoutes";
import meRoutes from "./routes/meRoutes";
import settingsRoutes from "./routes/settingsRoutes";
import superadminRoutes from "./routes/superadminRoutes";
import mediaRoutes from "./routes/mediaRoutes";
import { paymongoWebhook } from "./controllers/paymentController";
import { startMaintenance } from "./services/maintenance";

import { connectDB } from "./config/db";
import { sanitizeInput } from "./middleware/sanitize";
import { paymentProviderName } from "./services/payments";

dotenv.config();

const app = express();

const trustProxy = Number(process.env.TRUST_PROXY);
if (process.env.NODE_ENV !== "production") {
  app.set("trust proxy", 1);
} else if (Number.isFinite(trustProxy) && trustProxy > 0) {
  app.set("trust proxy", trustProxy);
}

const PORT = Number(process.env.PORT) || 5000;

const normalizeOrigin = (value: string) => value.trim().replace(/\/+$/, "");
const allowedOrigins = new Set(
  (process.env.CLIENT_ORIGIN || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean)
);
function isPrivateDevOrigin(origin: string) {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const parts = url.hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((part) => Number(part));
  if (nums.some((num) => !Number.isInteger(num) || num < 0 || num > 255)) return false;
  if (nums[0] === 10) return true;
  if (nums[0] === 192 && nums[1] === 168) return true;
  return nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31;
}

if (process.env.NODE_ENV !== "production") {
  allowedOrigins.add("http://127.0.0.1:5173");
  allowedOrigins.add("http://localhost:5173");
  allowedOrigins.add("https://127.0.0.1:5173");
  allowedOrigins.add("https://localhost:5173");
}

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({
  origin(origin, callback) {
    const allowed = !origin
      || allowedOrigins.has(normalizeOrigin(origin))
      || (process.env.NODE_ENV !== "production" && isPrivateDevOrigin(origin));
    if (allowed) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
}));
app.post(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json" }),
  paymongoWebhook
);
app.use(express.json({ limit: "1mb" }));
app.use(sanitizeInput);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/listings", listingRoutes);
app.use("/api/v1/favorites", favoriteRoutes);
app.use("/api/v1/history", historyRoutes);
app.use("/api/v1/verification", verificationRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/reservations", reservationRoutes);
app.use("/api/v1/reviews", reviewRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/me", meRoutes);
app.use("/api/v1/settings", settingsRoutes);
app.use("/api/v1/superadmin", superadminRoutes);
// Serve listing photos and avatars from local disk or MongoDB GridFS.
app.use("/api/v1/media", mediaRoutes);

app.get("/", (_req, res) => {
  res.send("RENTA Backend is running!");
});

app.get("/api/v1/health", (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "degraded",
    application: "RENTA API",
    database: connected ? "connected" : "disconnected",
    readyState: mongoose.connection.readyState,
    message: connected ? "Backend server is working successfully" : "Database is not connected",
  });
});

function refuseUnsafeProductionConfig() {
  if (process.env.NODE_ENV !== "production") return;
  if (process.env.OTP_LOG_CODE === "true") {
    console.error("Refusing to start: OTP_LOG_CODE must not be true in production.");
    process.exit(1);
  }
  if (!process.env.DOCUMENT_ENCRYPTION_KEY) {
    console.error("Refusing to start: DOCUMENT_ENCRYPTION_KEY is required in production.");
    process.exit(1);
  }
  if (process.env.PAYMONGO_MOCK === "true" || paymentProviderName() === "sandbox") {
    console.error("Refusing to start: sandbox payments cannot be used in production.");
    process.exit(1);
  }
  const jwtSecret = process.env.JWT_SECRET || "";
  if (jwtSecret.length < 32 || jwtSecret.includes("replace-with")) {
    console.error("Refusing to start: JWT_SECRET must be set to a random string of at least 32 characters.");
    process.exit(1);
  }
}

function productionError(_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) {
  if (res.headersSent) return;
  console.error(_err);
  const message = process.env.NODE_ENV === "production" ? "Server error" : _err instanceof Error ? _err.message : "Server error";
  res.status(500).json({ message });
}

async function startServer() {
  refuseUnsafeProductionConfig();
  await connectDB();
  startMaintenance();

  app.listen(PORT, () => {
    console.log(`RENTA server running at http://localhost:${PORT}`);
  });
}

app.use(productionError);

if (process.env.NODE_ENV !== "test") {
  startServer();
}

export { app };
