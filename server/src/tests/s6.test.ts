import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditLog } from "../models/AuditLog";
import { Notification } from "../models/Notification";
import { PlatformSetting, PLATFORM_SETTINGS_KEY } from "../models/PlatformSetting";
import { User } from "../models/User";
import { invalidatePlatformSettingsCache } from "../services/platformSettings";
import {
  confirmSeedTarget,
  createSuperAdminAccount,
  describeMongoHosts,
  isLocalMongoUri,
  parseMongoHosts,
  readHeadlessInput,
  type SuperAdminInput,
} from "../scripts/createSuperAdmin";

process.env.NODE_ENV = "test";

let mongo: MongoMemoryServer;

const details: SuperAdminInput = {
  firstName: "Ana",
  lastName: "Cruz",
  email: " Ana.Cruz@Example.com ",
  phone: "09171234567",
  password: "Bootstrap12345",
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    AuditLog.deleteMany({}),
    Notification.deleteMany({}),
    PlatformSetting.deleteMany({}),
  ]);
  invalidatePlatformSettingsCache();
});

describe("createSuperAdminAccount", () => {
  it("creates the first super admin with a critical Server console audit entry", async () => {
    const result = await createSuperAdminAccount(details);
    expect(result).toMatchObject({ ok: true, recovery: false, activeSuperAdmins: 1, notified: 0 });

    const user = await User.findOne({ email: "ana.cruz@example.com" }).select("+passwordHash").lean();
    expect(user).toMatchObject({
      firstName: "Ana",
      lastName: "Cruz",
      phone: "09171234567",
      defaultRole: "superadmin",
      status: "active",
      emailVerified: true,
      mustChangePassword: false,
    });
    expect(await bcrypt.compare(details.password, user!.passwordHash)).toBe(true);

    const entry = await AuditLog.findOne({ targetId: user!._id }).lean();
    expect(entry).toMatchObject({
      actorName: "Server console",
      action: "Created super admin from server console",
      targetType: "user",
      category: "admin_accounts",
      severity: "critical",
    });
    expect(entry?.actorId).toBeUndefined();
    expect(entry?.note).toMatch(/^Bootstrap/);
  });

  it("refuses to create a second super admin account", async () => {
    expect((await createSuperAdminAccount(details)).ok).toBe(true);

    const second = { ...details, email: "ben.reyes@example.com" };
    expect(await createSuperAdminAccount(second)).toMatchObject({ ok: false, code: "SUPERADMIN_EXISTS" });
    expect(await User.countDocuments({ defaultRole: "superadmin" })).toBe(1);
    expect(await Notification.countDocuments({})).toBe(0);

  });

  it("refuses an email that is already used", async () => {
    await User.create({ firstName: "Tess", lastName: "Tenant", email: "tess@gmail.com", passwordHash: "x", defaultRole: "tenant" });
    expect(await createSuperAdminAccount({ ...details, email: "tess@gmail.com" })).toMatchObject({
      ok: false,
      code: "EMAIL_IN_USE",
    });

    expect((await createSuperAdminAccount(details)).ok).toBe(true);
    expect(await createSuperAdminAccount(details)).toMatchObject({
      ok: false,
      code: "ALREADY_SUPERADMIN",
    });
    expect(await User.countDocuments({ defaultRole: "superadmin" })).toBe(1);
    expect(await AuditLog.countDocuments({})).toBe(1);
  });

  it("validates the details and honors a higher admin password minimum", async () => {
    const invalid = [
      { ...details, password: "Short123" },
      { ...details, password: "lettersonlypassword" },
      { ...details, password: "123456789012345" },
      { ...details, phone: "12345" },
      { ...details, email: "not-an-email" },
      { ...details, firstName: "   " },
    ];
    for (const input of invalid) {
      expect(await createSuperAdminAccount(input)).toMatchObject({ ok: false, code: "INVALID_INPUT" });
    }
    expect(await createSuperAdminAccount({ ...details, password: "lettersonlypassword" })).toMatchObject({
      message: "Use both letters and numbers in the password.",
    });

    await PlatformSetting.create({
      key: PLATFORM_SETTINGS_KEY,
      data: {
        security: { maxSuperAdmins: 1, requirePasswordChangeOnFirstLogin: true, minPasswordLength: 8, adminMinPasswordLength: 16 },
      },
    });
    invalidatePlatformSettingsCache();
    expect(await createSuperAdminAccount(details)).toMatchObject({
      ok: false,
      code: "INVALID_INPUT",
      message: "Use at least 16 characters for the password.",
    });
    expect(await createSuperAdminAccount({ ...details, password: "Bootstrap1234567" })).toMatchObject({ ok: true });
    expect(await User.countDocuments({})).toBe(1);
  });
});

describe("headless input", () => {
  it("is used only when every SUPERADMIN_* value is set", () => {
    expect(readHeadlessInput({})).toBeNull();
    expect(readHeadlessInput({ SUPERADMIN_EMAIL: "ana@example.com", SUPERADMIN_PASSWORD: "  " })).toEqual({
      missing: ["SUPERADMIN_FIRST_NAME", "SUPERADMIN_LAST_NAME", "SUPERADMIN_PHONE", "SUPERADMIN_PASSWORD"],
    });
    expect(
      readHeadlessInput({
        SUPERADMIN_EMAIL: "ana@example.com",
        SUPERADMIN_FIRST_NAME: "Ana",
        SUPERADMIN_LAST_NAME: "Cruz",
        SUPERADMIN_PHONE: "09171234567",
        SUPERADMIN_PASSWORD: "Bootstrap12345",
      })
    ).toEqual({
      input: { email: "ana@example.com", firstName: "Ana", lastName: "Cruz", phone: "09171234567", password: "Bootstrap12345" },
    });
  });
});

describe("database target helpers", () => {
  it("show hosts without credentials", () => {
    expect(describeMongoHosts("mongodb+srv://renta:S3cret@cluster0.abcd.mongodb.net/renta?retryWrites=true")).toBe(
      "cluster0.abcd.mongodb.net"
    );
    expect(describeMongoHosts("mongodb://u:p%40ss@db1.example.com:27017,db2.example.com:27017/renta?replicaSet=rs0")).toBe(
      "db1.example.com:27017, db2.example.com:27017"
    );
    expect(parseMongoHosts("mongodb://127.0.0.1:27018/renta")).toEqual({ srv: false, hosts: ["127.0.0.1:27018"] });
    // Unescaped "@" or "/" in the credentials: show nothing rather than a piece of the password.
    expect(describeMongoHosts("mongodb://u:p@ss@host/renta")).toBe("(unreadable MONGODB_URI)");
    expect(describeMongoHosts("mongodb://u:pa/ss@host/renta")).toBe("(unreadable MONGODB_URI)");
    expect(describeMongoHosts("postgres://localhost/renta")).toBe("(unreadable MONGODB_URI)");
  });

  it("treat only loopback hosts as local", () => {
    const local = [
      "mongodb://127.0.0.1:27018/renta",
      "mongodb://localhost/renta",
      "mongodb://[::1]:27017/renta",
      "mongodb://user:pw@LOCALHOST:27017,127.0.0.2:27018/renta?replicaSet=rs0",
    ];
    const remote = [
      "mongodb+srv://localhost/renta",
      "mongodb://localhost:27017,db.example.com/renta",
      "mongodb://localhost.example.com/renta",
      "mongodb://127.0.0.1.nip.io/renta",
      "mongodb://evil.example.com:27017/renta?appName=a@localhost",
      "not a connection string",
      "",
    ];
    for (const uri of local) expect(isLocalMongoUri(uri), uri).toBe(true);
    for (const uri of remote) expect(isLocalMongoUri(uri), uri).toBe(false);
  });
});

describe("confirmSeedTarget", () => {
  it("allows local databases and refuses remote ones without --allow-remote", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const remote = "mongodb+srv://renta:S3cret@cluster0.abcd.mongodb.net/renta";
    try {
      expect(await confirmSeedTarget("npm run seed:demo", { uri: "mongodb://127.0.0.1:27018/renta", argv: [] })).toBe(true);

      expect(await confirmSeedTarget("npm run seed:demo", { uri: remote, argv: [] })).toBe(false);
      const refusal = errors.mock.calls.flat().join("\n");
      expect(refusal).toContain("cluster0.abcd.mongodb.net");
      expect(refusal).toContain("npm run seed:demo -- --allow-remote");
      expect(refusal).not.toContain("S3cret");

      expect(await confirmSeedTarget("npm run seed:demo", { uri: remote, argv: ["--allow-remote"], delayMs: 0 })).toBe(true);
      const warning = warnings.mock.calls.flat().join("\n");
      expect(warning).toContain("REMOTE database: cluster0.abcd.mongodb.net");
      expect(warning).toContain("Seeds never create a super admin.");
      expect(warning).not.toContain("S3cret");

      expect(await confirmSeedTarget("npm run seed:demo", { uri: "", argv: [] })).toBe(false);
    } finally {
      errors.mockRestore();
      warnings.mockRestore();
    }
  });
});
