import { NextFunction, Request, Response } from "express";

function scrub(value: unknown): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach(scrub);
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (key.startsWith("$") || key.includes(".")) {
      delete (value as Record<string, unknown>)[key];
      continue;
    }
    scrub((value as Record<string, unknown>)[key]);
  }
}

export function sanitizeInput(req: Request, _res: Response, next: NextFunction) {
  scrub(req.body);
  next();
}
