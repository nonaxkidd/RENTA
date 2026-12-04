/**
 * Server console command that creates a super admin account (SPEC §4.10).
 *
 *   npm run create:superadmin                  prompts for the details (password typed hidden, twice)
 *
 * Headless deploys set SUPERADMIN_EMAIL, SUPERADMIN_FIRST_NAME, SUPERADMIN_LAST_NAME, SUPERADMIN_PHONE
 * and SUPERADMIN_PASSWORD instead. Details are never read from arguments: other users of the machine
 * can see them, and shells keep them in history.
 *
 * The command writes to whatever database MONGODB_URI names. It prints that host (never the
 * credentials) and asks for confirmation before it writes.
 *
 * The database target helpers at the bottom are shared with the seed scripts, which refuse to run
 * against anything but a local database.
 */
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import os from "os";
import readline from "readline";
import { Writable } from "stream";
import { z } from "zod";

import { connectDB } from "../config/db";
import { User } from "../models/User";
import { accountLabel, countSuperadminsTowardCap } from "../services/accountGuards";
import { recordAudit } from "../services/audit";
import { getPlatformSettings } from "../services/platformSettings";
import { emailSchema, phoneSchema } from "../utils/contact";
import { runWithTransaction } from "../utils/dbTransaction";
import { firstIssueMessage } from "../utils/validation";

/** Seed scripts print this after seeding: they never create a super admin. */
export const SUPERADMIN_HINT = "Create a super admin with: npm run create:superadmin";

/** Floor for super admin passwords. A higher security.adminMinPasswordLength setting wins. */
export const SUPERADMIN_MIN_PASSWORD_LENGTH = 12;

/** Environment variables for headless mode. */
export const SUPERADMIN_ENV = {
  firstName: "SUPERADMIN_FIRST_NAME",
  lastName: "SUPERADMIN_LAST_NAME",
  email: "SUPERADMIN_EMAIL",
  phone: "SUPERADMIN_PHONE",
  password: "SUPERADMIN_PASSWORD",
} as const;

export interface SuperAdminInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
}

export type CreateSuperAdminErrorCode =
  | "INVALID_INPUT"
  | "SUPERADMIN_EXISTS"
  | "ALREADY_SUPERADMIN"
  | "EMAIL_IN_USE";

export type CreateSuperAdminResult =
  | {
      ok: true;
      user: { id: string; firstName: string; lastName: string; email: string };
      /** Always false: RENTA provisions a single root Super Admin account. */
      recovery: boolean;
      /** Active root Super Admin accounts after bootstrap (one). */
      activeSuperAdmins: number;
      /** Non-archived super admins now (what security.maxSuperAdmins limits in the app). */
      superAdminsTowardCap: number;
      maxSuperAdmins: number;
      /** Other super admins notified (always zero for the single-root model). */
      notified: number;
    }
  | { ok: false; code: CreateSuperAdminErrorCode; message: string };

const SUPERADMIN_EXISTS_MESSAGE =
  "A root Super Admin account already exists. RENTA allows one non-archived Super Admin; do not create another one.";
const ALREADY_SUPERADMIN_MESSAGE = "That email already belongs to an active super admin. Nothing was changed.";
const EMAIL_IN_USE_MESSAGE = "An account with this email already exists. Use another email.";

function nameSchema(label: string) {
  return z.string().trim().min(1, `${label} is required.`).max(60, `${label} is too long.`);
}

/** At least `minLength` characters, at most 72 bytes (the bcrypt limit), letters and digits. */
export function superAdminPasswordSchema(minLength = SUPERADMIN_MIN_PASSWORD_LENGTH) {
  return z
    .string()
    .min(minLength, `Use at least ${minLength} characters for the password.`)
    .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Use at most 72 characters for the password.")
    .refine((value) => /\p{L}/u.test(value) && /\p{Nd}/u.test(value), "Use both letters and numbers in the password.");
}

export function superAdminInputSchema(minPasswordLength = SUPERADMIN_MIN_PASSWORD_LENGTH) {
  return z.object({
    firstName: nameSchema("First name"),
    lastName: nameSchema("Last name"),
    email: emailSchema,
    phone: phoneSchema,
    password: superAdminPasswordSchema(minPasswordLength),
  });
}

/** The password floor for a new super admin: 12, or security.adminMinPasswordLength when higher. */
export async function superAdminMinPasswordLength(): Promise<number> {
  const settings = await getPlatformSettings();
  return Math.max(SUPERADMIN_MIN_PASSWORD_LENGTH, settings.security.adminMinPasswordLength);
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;
}

function failure(code: CreateSuperAdminErrorCode, message: string): CreateSuperAdminResult {
  return { ok: false, code, message };
}

/**
 * Creates the single root Super Admin (email verified, no forced password change) and writes a
 * critical audit entry by "Server console" in the same transaction when the database supports one.
 *
 * Refuses (ok: false) invalid input, an email that is already used, or any run while a
 * non-archived root Super Admin already exists. Expects an open database connection.
 */
export async function createSuperAdminAccount(input: SuperAdminInput): Promise<CreateSuperAdminResult> {
  const settings = await getPlatformSettings();
  const minPasswordLength = Math.max(SUPERADMIN_MIN_PASSWORD_LENGTH, settings.security.adminMinPasswordLength);
  const parsed = superAdminInputSchema(minPasswordLength).safeParse(input);
  if (!parsed.success) return failure("INVALID_INPUT", firstIssueMessage(parsed.error));
  const details = parsed.data;

  const existing = await User.findOne({ email: details.email }).select("defaultRole status").lean();
  if (existing?.defaultRole === "superadmin" && existing.status === "active") {
    return failure("ALREADY_SUPERADMIN", ALREADY_SUPERADMIN_MESSAGE);
  }

  const existingSuperAdmins = await countSuperadminsTowardCap();
  if (existingSuperAdmins >= 1) return failure("SUPERADMIN_EXISTS", SUPERADMIN_EXISTS_MESSAGE);
  if (existing) return failure("EMAIL_IN_USE", EMAIL_IN_USE_MESSAGE);

  const passwordHash = await bcrypt.hash(details.password, 12);
  const label = accountLabel({ ...details, defaultRole: "superadmin" });
  const note = [
    "Bootstrap: no non-archived root Super Admin existed.",
    `Machine: ${os.hostname()}.`,
  ].join(" ");

  let userId: mongoose.Types.ObjectId;
  try {
    userId = await runWithTransaction(async (session) => {
      const [user] = await User.create(
        [
          {
            firstName: details.firstName,
            lastName: details.lastName,
            email: details.email,
            phone: details.phone,
            passwordHash,
            defaultRole: "superadmin",
            status: "active",
            emailVerified: true,
            mustChangePassword: false,
            passwordChangedAt: new Date(),
          },
        ],
        session ? { session } : undefined
      );
      // With a session, recordAudit re-throws, so the account is never created without its audit entry.
      await recordAudit({
        actorId: null,
        actorName: "Server console",
        action: "Created super admin from server console",
        targetType: "user",
        targetId: user._id,
        targetLabel: label,
        note,
        category: "admin_accounts",
        severity: "critical",
        session,
      });
      return user._id;
    });
  } catch (error) {
    // Someone else took the email between the check and the insert.
    if (isDuplicateKeyError(error)) return failure("EMAIL_IN_USE", EMAIL_IN_USE_MESSAGE);
    throw error;
  }

  return {
    ok: true,
    user: { id: String(userId), firstName: details.firstName, lastName: details.lastName, email: details.email },
    recovery: false,
    activeSuperAdmins: 1,
    superAdminsTowardCap: await countSuperadminsTowardCap(),
    maxSuperAdmins: settings.security.maxSuperAdmins,
    notified: 0,
  };
}

/**
 * Headless input from SUPERADMIN_* variables. Null when none is set (interactive mode); the names of
 * the missing ones when only some are set.
 */
export function readHeadlessInput(
  env: Record<string, string | undefined> = process.env
): { input: SuperAdminInput } | { missing: string[] } | null {
  const names = Object.values(SUPERADMIN_ENV);
  if (!names.some((name) => env[name]?.trim())) return null;
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length > 0) return { missing };
  return {
    input: {
      firstName: env[SUPERADMIN_ENV.firstName] ?? "",
      lastName: env[SUPERADMIN_ENV.lastName] ?? "",
      email: env[SUPERADMIN_ENV.email] ?? "",
      phone: env[SUPERADMIN_ENV.phone] ?? "",
      password: env[SUPERADMIN_ENV.password] ?? "",
    },
  };
}

/* ====================================================================================
 * Console (interactive and headless)
 * ==================================================================================== */

const USAGE = [
  "Usage: npm run create:superadmin",
  "",
  "Creates a super admin in the database that MONGODB_URI names.",
  "  Interactive: prompts for the details. The password is typed hidden, twice.",
  `  Headless:    set ${Object.values(SUPERADMIN_ENV).join(", ")}.`,
  "Details are never read from arguments.",
  "",
  "  --help      Show this help.",
].join("\n");

class PromptCancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "PromptCancelledError";
  }
}

/** readline output that can be muted while a password is typed, so nothing is echoed. */
class MutableOutput extends Writable {
  muted = false;

  get columns(): number | undefined {
    return process.stdout.columns;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    if (!this.muted) process.stdout.write(chunk);
    callback();
  }
}

class Prompter {
  private readonly output = new MutableOutput();
  private readonly rl: readline.Interface;
  private rejectPending: ((error: Error) => void) | null = null;
  private closed = false;

  constructor() {
    // historySize 0: the up arrow must never bring a typed password back into a visible prompt.
    this.rl = readline.createInterface({ input: process.stdin, output: this.output, terminal: true, historySize: 0 });
    this.rl.on("SIGINT", () => {
      this.output.muted = false;
      process.stdout.write("\nCancelled. Nothing was written.\n");
      process.exit(130);
    });
    // End of input (Ctrl+D, or Ctrl+Z then Enter on Windows) cancels like Ctrl+C.
    this.rl.on("close", () => {
      this.closed = true;
      this.output.muted = false;
      this.rejectPending?.(new PromptCancelledError());
      this.rejectPending = null;
    });
  }

  ask(query: string, hidden = false): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new PromptCancelledError());
        return;
      }
      this.rejectPending = reject;
      if (hidden) {
        process.stdout.write(query);
        this.output.muted = true;
      }
      this.rl.question(hidden ? "" : query, (answer) => {
        this.rejectPending = null;
        if (hidden) {
          this.output.muted = false;
          process.stdout.write("\n");
        }
        resolve(answer);
      });
    });
  }

  /** Asks until the answer passes `schema` and the optional async check (which returns a problem or null). */
  async askValid<T>(query: string, schema: z.ZodType<T>, check?: (value: T) => Promise<string | null>): Promise<T> {
    for (;;) {
      const parsed = schema.safeParse(await this.ask(query));
      if (!parsed.success) {
        console.log(`  ${firstIssueMessage(parsed.error)}`);
        continue;
      }
      const problem = check ? await check(parsed.data) : null;
      if (problem) {
        console.log(`  ${problem}`);
        continue;
      }
      return parsed.data;
    }
  }

  close(): void {
    this.rejectPending = null;
    if (!this.closed) this.rl.close();
  }
}

function parseArgs(argv: readonly string[]): { help: boolean } | { error: string } {
  let help = false;
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") help = true;
    else return { error: "Unknown argument. The bootstrap command accepts no account details or recovery flags." };
  }
  return { help };
}

async function emailProblem(email: string): Promise<string | null> {
  const existing = await User.findOne({ email }).select("defaultRole status").lean();
  if (!existing) return null;
  return existing.defaultRole === "superadmin" && existing.status === "active"
    ? "That email already belongs to an active super admin. Use another email."
    : EMAIL_IN_USE_MESSAGE;
}

async function askNewPassword(prompter: Prompter, minLength: number): Promise<string> {
  const schema = superAdminPasswordSchema(minLength);
  for (;;) {
    const password = await prompter.ask(`Password (at least ${minLength} characters, letters and numbers): `, true);
    const parsed = schema.safeParse(password);
    if (!parsed.success) {
      console.log(`  ${firstIssueMessage(parsed.error)}`);
      continue;
    }
    if ((await prompter.ask("Type the password again: ", true)) !== password) {
      console.log("  The passwords do not match. Try again.");
      continue;
    }
    return password;
  }
}

async function runInteractive(host: string): Promise<CreateSuperAdminResult | null> {
  const existing = await User.find({ defaultRole: "superadmin", status: { $ne: "archived" } })
    .select("firstName lastName email status")
    .sort({ createdAt: 1 })
    .lean();
  if (existing.length > 0) {
    const list = existing.map((user) => `  - ${user.firstName} ${user.lastName} <${user.email}> (${user.status})`);
    console.error(["", "Refused. A root Super Admin account already exists:", ...list, SUPERADMIN_EXISTS_MESSAGE].join("\n"));
    return null;
  }

  const minLength = await superAdminMinPasswordLength();
  const prompter = new Prompter();
  let input: SuperAdminInput;
  try {
    console.log("\nEnter the new super admin's details. Press Ctrl+C to cancel.");
    const firstName = await prompter.askValid("First name: ", nameSchema("First name"));
    const lastName = await prompter.askValid("Last name: ", nameSchema("Last name"));
    const email = await prompter.askValid("Email: ", emailSchema, emailProblem);
    const phone = await prompter.askValid("Mobile number (09XXXXXXXXX): ", phoneSchema);
    const password = await askNewPassword(prompter, minLength);
    input = { firstName, lastName, email, phone, password };

    console.log(
      [
        "",
        `About to create this super admin on ${host}:`,
        `  Name:   ${firstName} ${lastName}`,
        `  Email:  ${email}`,
        `  Mobile: ${phone}`,
      ].join("\n")
    );
    const answer = (await prompter.ask("Type yes to create the root Super Admin, or anything else to cancel: ")).trim();
    if (!/^y(es)?$/i.test(answer)) {
      console.log("Cancelled. Nothing was written.");
      return null;
    }
  } finally {
    prompter.close();
  }

  return createSuperAdminAccount(input);
}

/** Prints the outcome and returns the exit code. */
function report(result: CreateSuperAdminResult, headless: boolean): number {
  if (!result.ok) {
    // Headless deploys may run the command on every deploy: an existing account is success.
    if (headless && result.code === "ALREADY_SUPERADMIN") {
      console.log(result.message);
      return 0;
    }
    console.error(`Refused. ${result.message}`);
    return 1;
  }
  const lines = [
    "",
    `Super admin created: ${result.user.firstName} ${result.user.lastName} <${result.user.email}>.`,
    'The audit log records it as "Server console" with severity critical.',
  ];
  if (result.notified > 0) lines.push(`Notified ${result.notified} other active super admin(s).`);
  if (result.superAdminsTowardCap > result.maxSuperAdmins) {
    lines.push(
      `There are now ${result.superAdminsTowardCap} super admins. Platform settings allow ${result.maxSuperAdmins}, ` +
        "so the app refuses to add more until the count is back under the limit."
    );
  }
  lines.push("Sign in with this email on the RENTA site.");
  if (headless) lines.push("Remove SUPERADMIN_PASSWORD and the other SUPERADMIN_* values from the environment now.");
  console.log(lines.join("\n"));
  return 0;
}

async function main(argv: readonly string[]): Promise<number> {
  dotenv.config({ quiet: true });

  const args = parseArgs(argv);
  if ("error" in args) {
    console.error(`${args.error}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.error("MONGODB_URI is missing. Set it in server/.env or in the environment.");
    return 1;
  }

  const headless = readHeadlessInput(process.env);
  if (headless && "missing" in headless) {
    console.error(`Headless mode needs every SUPERADMIN_* value. Missing: ${headless.missing.join(", ")}.`);
    return 1;
  }
  if (!headless && !process.stdin.isTTY) {
    console.error(
      "There is no terminal for the prompts. Run this in PowerShell, cmd or Windows Terminal " +
        "(Git Bash needs winpty), or set the SUPERADMIN_* environment variables."
    );
    return 1;
  }

  const host = describeMongoHosts(uri);
  console.log("RENTA: create a super admin");
  console.log(`Database host: ${host}${isLocalMongoUri(uri) ? " (local)" : ""}`);
  console.log(headless ? "Mode: headless (SUPERADMIN_* environment variables)" : "Mode: interactive");

  await connectDB();
  try {
    const result = headless
      ? await createSuperAdminAccount(headless.input)
      : await runInteractive(host);
    if (!result) return 1;
    const code = report(result, !!headless);
    // Give fire-and-forget notification email/push a moment before the connection closes.
    if (result.ok && result.notified > 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    return code;
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      console.log("\nCancelled. Nothing was written.");
      return 1;
    }
    throw error;
  } finally {
    await mongoose.disconnect();
  }
}

/* ====================================================================================
 * Database target helpers (also used by the seed scripts)
 * ==================================================================================== */

// Same split as the MongoDB driver's connection string parser: credentials end at the first "@".
const MONGO_URI_PATTERN = /^(mongodb(?:\+srv)?):\/\/(?:([^:@]*)(?::([^@]*))?@)?([^/?@]*)(.*)$/i;
const UNESCAPED_CREDENTIAL = /[:/?#[\]@]/;

/**
 * The host list of a MongoDB connection string, without credentials, database or options. Null when
 * the string is not a connection string the driver would accept (nothing from it is shown then).
 */
export function parseMongoHosts(uri: string): { srv: boolean; hosts: string[] } | null {
  const match = MONGO_URI_PATTERN.exec(uri.trim());
  if (!match) return null;
  const [, scheme, username, password, hostList, rest] = match;
  // A stray "@" or an unescaped character in the credentials means the split above is unreliable.
  if (rest.startsWith("@")) return null;
  if ((username && UNESCAPED_CREDENTIAL.test(username)) || (password && UNESCAPED_CREDENTIAL.test(password))) return null;
  const hosts = hostList.split(",").map((host) => host.trim()).filter(Boolean);
  if (hosts.length === 0) return null;
  return { srv: scheme.toLowerCase() === "mongodb+srv", hosts };
}

/** "cluster0.example.mongodb.net" or "127.0.0.1:27018". Never includes credentials. */
export function describeMongoHosts(uri: string): string {
  return parseMongoHosts(uri)?.hosts.join(", ") ?? "(unreadable MONGODB_URI)";
}

function isLocalHost(host: string): boolean {
  let value = host.toLowerCase();
  try {
    value = decodeURIComponent(value);
  } catch {
    return false;
  }
  if (value.startsWith("/") && value.endsWith(".sock")) return true; // Unix domain socket
  const name = value.startsWith("[") ? value.slice(1, value.indexOf("]")) : value.replace(/:\d+$/, "");
  return name === "localhost" || name === "::1" || /^127(?:\.\d{1,3}){3}$/.test(name);
}

/** True when every host is localhost, 127.x.x.x, [::1] or a Unix socket. SRV strings never count. */
export function isLocalMongoUri(uri: string): boolean {
  const parsed = parseMongoHosts(uri);
  return !!parsed && !parsed.srv && parsed.hosts.every(isLocalHost);
}

export interface SeedTargetOptions {
  /** Defaults to process.argv.slice(2). */
  argv?: readonly string[];
  /** Defaults to process.env.MONGODB_URI. */
  uri?: string;
  /** Extra line for the remote warning, such as what the script deletes. */
  warning?: string;
  /** Pause after the remote warning so Ctrl+C can still cancel. Default 5000. */
  delayMs?: number;
}

/**
 * Seed scripts create demo accounts with published passwords, so they only run against localhost or
 * 127.0.0.1. `--allow-remote` overrides that after a loud warning. Seeds never create a super admin.
 * Resolves false when the script must stop; the reason is already printed. Call it before connecting.
 *
 * @param command How the script is started, e.g. "npm run seed:demo".
 */
export async function confirmSeedTarget(command: string, options: SeedTargetOptions = {}): Promise<boolean> {
  const uri = (options.uri ?? process.env.MONGODB_URI ?? "").trim();
  if (!uri) {
    console.error(`${command}: MONGODB_URI is missing from .env.`);
    return false;
  }
  if (isLocalMongoUri(uri)) return true;

  const host = describeMongoHosts(uri);
  const argv = options.argv ?? process.argv.slice(2);
  if (!argv.includes("--allow-remote")) {
    const retry = command.startsWith("npm run ") ? `${command} -- --allow-remote` : `${command} --allow-remote`;
    console.error(
      [
        `Refused. MONGODB_URI points to ${host}, not localhost or 127.0.0.1.`,
        "Seed scripts create demo accounts with published passwords, so they only run against a local database.",
        `To seed this database anyway, run: ${retry}`,
      ].join("\n")
    );
    return false;
  }

  const delayMs = options.delayMs ?? 5000;
  const lines = [
    `WARNING: ${command} is about to write to a REMOTE database: ${host}`,
    "The demo accounts use passwords that are published in the README.",
    "Change their passwords or deactivate them before anyone else can reach this database.",
    ...(options.warning ? [options.warning] : []),
    "Seeds never create a super admin.",
  ];
  if (delayMs > 0) lines.push(`Starting in ${Math.ceil(delayMs / 1000)} seconds. Press Ctrl+C to cancel.`);
  const bar = "!".repeat(78);
  console.warn([bar, ...lines.map((line) => `!! ${line}`), bar].join("\n"));
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  return true;
}

// Run only when started as a script (npm run create:superadmin), never when imported by tests or seeds.
if (/createSuperAdmin\.[cm]?[jt]s$/i.test(process.argv[1] ?? "")) {
  main(process.argv.slice(2))
    .catch((error: unknown) => {
      console.error("Could not create the super admin:", error instanceof Error ? error.message : error);
      return 1;
    })
    .then((code) => {
      process.exitCode = code;
      // Exit anyway if something (a mail connection, a timer) still holds the event loop.
      setTimeout(() => process.exit(code), 3000).unref();
    });
}
