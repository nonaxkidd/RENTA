/** Cuts a string to at most `max` characters. Non-strings pass through unchanged. */
export function truncateText(value: unknown, max: number): unknown {
  return typeof value === "string" ? value.slice(0, max) : value;
}

/**
 * Mongoose setter that trims and shortens free-form request data (user agents, IPs, names)
 * instead of failing the whole save with a maxlength error.
 */
export function truncateSetter(max: number) {
  return (value: unknown) => (typeof value === "string" ? value.trim().slice(0, max) : value);
}

/** Mongoose setter for email fields that must never fail on length: trim, lowercase, shorten. */
export function emailSetter(max = 254) {
  return (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase().slice(0, max) : value);
}
