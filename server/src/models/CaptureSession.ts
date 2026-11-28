import mongoose, { Schema, Document } from "mongoose";

export interface ICaptureSession extends Document {
  listingId: mongoose.Types.ObjectId;
  roomName: string;
  userId: mongoose.Types.ObjectId;
  status: "processing" | "stitched" | "failed";
  photoCount: number;
  files: string[];
  failure?: string;
}

const captureSessionSchema = new Schema<ICaptureSession>(
  {
    listingId: { type: Schema.Types.ObjectId, ref: "Listing", required: true, index: true },
    roomName: { type: String, required: true, maxlength: 40 },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: ["processing", "stitched", "failed"], required: true },
    photoCount: { type: Number, required: true },
    files: { type: [String], default: [] },
    failure: { type: String, maxlength: 400 },
  },
  { timestamps: true }
);

export const CaptureSession = mongoose.model<ICaptureSession>("CaptureSession", captureSessionSchema);
