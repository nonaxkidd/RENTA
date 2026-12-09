import mongoose, { Schema } from "mongoose";

export interface IUserPreference {
  userId: mongoose.Types.ObjectId;
  /**
   * Only the values the user changed, nested like UserPreferences (services/preferences.ts).
   * Read and write it through that service: it validates, merges with the defaults, and
   * always keeps notifications.categories.accountSecurity on. Defaults are not stored, so a
   * changed default reaches everyone who never picked a value.
   */
  prefs?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
}

const userPreferenceSchema = new Schema<IUserPreference>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    // No default on purpose: a default here would clash with the dotted $set upserts the service uses.
    prefs: { type: Schema.Types.Mixed },
  },
  { timestamps: true, minimize: false }
);

export const UserPreference = mongoose.model<IUserPreference>("UserPreference", userPreferenceSchema);
