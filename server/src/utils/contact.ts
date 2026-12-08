import { z } from "zod";
import validator from "validator";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => validator.isEmail(value), { message: "Enter a valid email address." });

export const gmailSchema = emailSchema;

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^(09\d{9}|\+639\d{9})$/, "Use a Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX.");
