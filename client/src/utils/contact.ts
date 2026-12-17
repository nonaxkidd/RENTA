export const PHONE_PATTERN = /^(09\d{9}|\+639\d{9})$/;

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim().toLowerCase());
}

export function isGmail(value: string) {
  return /^[^\s@]+@gmail\.com$/.test(value.trim().toLowerCase());
}

export function isPhMobile(value: string) {
  return PHONE_PATTERN.test(value.trim());
}

export function contactFieldError(_role: string, email: string, phone: string) {
  if (!isValidEmail(email)) {
    return "Enter a valid email address.";
  }
  if (!isPhMobile(phone)) {
    return "Use a Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX.";
  }
  return "";
}
