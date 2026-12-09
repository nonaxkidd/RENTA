import type { z } from "zod";

/** The first human-readable message of a zod error (what the API returns as `{ message }`). */
export function firstIssueMessage(error: z.ZodError, fallback = "Invalid input."): string {
  return error.issues[0]?.message || fallback;
}

/** zod `error` option for strict objects: names unknown keys instead of a generic message. */
export function strictObjectError(label: string) {
  return {
    error: (issue: { code?: string; keys?: string[] }) =>
      issue.code === "unrecognized_keys" && issue.keys?.length
        ? `Unknown ${label}: ${issue.keys.join(", ")}.`
        : `Send the ${label} values as an object.`,
  };
}
