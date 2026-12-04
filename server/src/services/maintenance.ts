// STUB (Phase A) — owner: S5. Signatures are fixed; Phase B implements the sweeps (SPEC §4.8, §12).
// The document retention sweep was dropped (SPEC §13.1: documents are deleted on approval).

export interface InactivitySweepResult {
  /** Accounts moved to "suspended" because they were inactive too long. */
  deactivated: number;
}

export interface MaintenanceRunResult {
  inactivity: InactivitySweepResult;
}

/**
 * When settings.accountInactivity.deactivateInactiveAfterDays > 0: deactivates active tenant/owner
 * accounts (and admins when includeAdmins) whose lastLoginAt ?? createdAt is older; never super admins.
 */
export async function runInactivitySweep(now: Date = new Date()): Promise<InactivitySweepResult> {
  void now;
  return { deactivated: 0 };
}

/** Runs every maintenance sweep once (used by the hourly timer and the Vercel cron route). */
export async function runMaintenanceOnce(now: Date = new Date()): Promise<MaintenanceRunResult> {
  return { inactivity: await runInactivitySweep(now) };
}

/** Starts the hourly maintenance timer. No-op in tests and on Vercel (the cron route runs it there). */
export function startMaintenance(): void {
  if (process.env.NODE_ENV === "test" || process.env.VERCEL) return;
  // Phase B: setInterval(() => void runMaintenanceOnce(), 60 * 60 * 1000).unref()
}
