import mongoose, { Schema } from "mongoose";
import { truncateSetter } from "../utils/strings";

/** The settings live in one document with this key. */
export const PLATFORM_SETTINGS_KEY = "platform" as const;

export interface IPlatformSetting {
  key: typeof PLATFORM_SETTINGS_KEY;
  /**
   * PlatformSettings sections (services/platformSettings.ts). Read it through getPlatformSettings(),
   * which merges with the defaults and drops invalid values; write it through
   * updatePlatformSettingsSection(), which validates and replaces one section at a time.
   */
  data?: Record<string, unknown>;
  updatedBy?: mongoose.Types.ObjectId;
  updatedByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const platformSettingSchema = new Schema<IPlatformSetting>(
  {
    key: { type: String, required: true, unique: true, enum: [PLATFORM_SETTINGS_KEY], default: PLATFORM_SETTINGS_KEY },
    // No default on purpose: a default here would clash with the per-section $set upserts.
    data: { type: Schema.Types.Mixed },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, set: truncateSetter(200) },
  },
  { timestamps: true, minimize: false }
);

export const PlatformSetting = mongoose.model<IPlatformSetting>("PlatformSetting", platformSettingSchema);
