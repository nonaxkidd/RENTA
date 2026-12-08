import mongoose from "mongoose";

const DEFAULT_URI = "mongodb://127.0.0.1:27017/renta";
const RETRY_DELAYS_MS = [1000, 2000, 5000, 10000];

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectDB(): Promise<void> {
  const uri = process.env.MONGODB_URI || DEFAULT_URI;
  const attempts = RETRY_DELAYS_MS.length + 1;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await mongoose.connect(uri);
      console.log("MongoDB connected successfully!");
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`MongoDB connection failed (attempt ${attempt} of ${attempts}): ${message}`);
      if (attempt === attempts) {
        console.error("Could not connect to MongoDB. Start a local MongoDB server or set MONGODB_URI, then restart the API.");
        return;
      }
      await wait(RETRY_DELAYS_MS[attempt - 1]);
    }
  }
}
