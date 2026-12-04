import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "../config/db";
import { User } from "../models/User";
import { confirmSeedTarget, SUPERADMIN_HINT } from "./createSuperAdmin";

dotenv.config();

// Local demos only: these passwords are published in the README. Seeds never create a super admin.
const accounts = [
  { firstName: "RENTA", lastName: "Administrator", email: "admin@renta.local", password: "Admin12345!", role: "admin" as const },
  { firstName: "Maria", lastName: "Santos", email: "owner@gmail.com", password: "Owner12345!", role: "owner" as const },
  { firstName: "Juan", lastName: "Dela Cruz", email: "tenant@gmail.com", password: "Tenant12345!", role: "tenant" as const },
];

async function main() {
  if (!(await confirmSeedTarget("npx tsx src/scripts/seedLocalUsers.ts"))) {
    process.exitCode = 1;
    return;
  }
  await connectDB();

  for (const account of accounts) {
    const existing = await User.findOne({ email: account.email });
    if (existing) {
      console.log("EXISTS", account.email);
      continue;
    }

    await User.create({
      firstName: account.firstName,
      lastName: account.lastName,
      email: account.email,
      passwordHash: await bcrypt.hash(account.password, 12),
      defaultRole: account.role,
      status: "active",
      emailVerified: true,
    });
    console.log("CREATED", account.email);
  }

  console.log(SUPERADMIN_HINT);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
