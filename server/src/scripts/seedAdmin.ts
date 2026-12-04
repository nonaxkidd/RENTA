import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import { connectDB } from "../config/db";
import { User } from "../models/User";
import { confirmSeedTarget, SUPERADMIN_HINT } from "./createSuperAdmin";

dotenv.config();

// Local demos only: the password is published in the README. Seeds never create a super admin.
async function seedAdmin() {
  if (!(await confirmSeedTarget("npm run seed:admin"))) {
    process.exitCode = 1;
    return;
  }

  try {
    await connectDB();

    const adminEmail = "admin@renta.local";
    const adminPassword = "Admin12345!";

    const existingAdmin = await User.findOne({
      email: adminEmail,
    });

    if (existingAdmin) {
      console.log("Admin account already exists.");
    } else {
      const passwordHash = await bcrypt.hash(
        adminPassword,
        12
      );

      await User.create({
        firstName: "RENTA",
        lastName: "Administrator",
        email: adminEmail,
        passwordHash,
        defaultRole: "admin",
        status: "active",
        emailVerified: true,
      });

      console.log("Admin account created successfully!");
      console.log(`Email: ${adminEmail}`);
    }

    console.log(SUPERADMIN_HINT);
  } catch (error) {
    console.error("Admin creation failed:", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedAdmin();
