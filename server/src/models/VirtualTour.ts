import mongoose, { Schema, Document } from "mongoose";

export interface ITourScene {
  roomName: string;
  panoramaUrl: string;
  thumbnailUrl: string;
  initialYaw: number;
  initialPitch: number;
  initialHfov: number;
}

export interface ITourHotspot {
  sourceRoom: string;
  destinationRoom: string;
  pitch: number;
  yaw: number;
  label: string;
}

export interface IVirtualTour extends Document {
  listingId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  status: "draft" | "published";
  scenes: ITourScene[];
  hotspots: ITourHotspot[];
}

const sceneSchema = new Schema<ITourScene>(
  {
    roomName: { type: String, required: true, maxlength: 40 },
    panoramaUrl: { type: String, required: true },
    thumbnailUrl: { type: String, required: true },
    initialYaw: { type: Number, default: 0 },
    initialPitch: { type: Number, default: 0 },
    initialHfov: { type: Number, default: 100 },
  },
  { _id: false }
);

const hotspotSchema = new Schema<ITourHotspot>(
  {
    sourceRoom: { type: String, required: true, maxlength: 40 },
    destinationRoom: { type: String, required: true, maxlength: 40 },
    pitch: { type: Number, default: 0 },
    yaw: { type: Number, default: 0 },
    label: { type: String, required: true, maxlength: 40 },
  },
  { _id: false }
);

const virtualTourSchema = new Schema<IVirtualTour>(
  {
    listingId: { type: Schema.Types.ObjectId, ref: "Listing", required: true, unique: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
    scenes: { type: [sceneSchema], default: [] },
    hotspots: { type: [hotspotSchema], default: [] },
  },
  { timestamps: true }
);

export const VirtualTour = mongoose.model<IVirtualTour>("VirtualTour", virtualTourSchema);
