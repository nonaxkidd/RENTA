import dns from "dns";
import mongoose from "mongoose";

// Some home networks refuse MongoDB SRV lookups. Public DNS still reaches Atlas.
// Vercel's own resolver works, so it is left alone there.
if (!process.env.VERCEL) {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

/** After a failed attempt, callers within this window share that failure instead of starting another attempt. */
const RETRY_AFTER_FAILURE_MS = 5_000;

let connecting: Promise<void> | null = null;
let failedAt = 0;

/**
 * Connects once and caches the promise (one connection per server process or Vercel function instance).
 * Rejects on failure, never exits the process. Once connected, the driver reconnects by itself.
 */
export function ensureDb(): Promise<void> {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (connecting && (failedAt === 0 || Date.now() - failedAt < RETRY_AFTER_FAILURE_MS)) return connecting;

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) return Promise.reject(new Error("MONGODB_URI is missing from .env"));

  // On Vercel: fail before the 30 s function limit, and keep each instance's pool small (Atlas caps connections).
  const options: mongoose.ConnectOptions = process.env.VERCEL ? { serverSelectionTimeoutMS: 10_000, maxPoolSize: 10 } : {};
  failedAt = 0;
  connecting = mongoose.connect(uri, options).then(
    () => {
      console.log("MongoDB connected successfully!");
    },
    (error: unknown) => {
      failedAt = Date.now();
      throw error;
    }
  );
  return connecting;
}

/** Local server and console scripts: connects or exits the process (throws instead on Vercel). */
export async function connectDB(): Promise<void> {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing from .env");
  }

  try {
    await ensureDb();
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    if (process.env.VERCEL) throw error;
    process.exit(1);
  }
}
