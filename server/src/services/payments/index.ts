import { paymongoProvider } from "./paymongo";
import { sandboxAllowed, sandboxProvider } from "./sandbox";
import type { PaymentProvider } from "./types";

export function paymentProviderName(): "sandbox" | "paymongo" {
  const chosen = process.env.PAYMENT_PROVIDER;
  if (chosen === "sandbox" || chosen === "paymongo") return chosen;
  if (process.env.PAYMONGO_MOCK === "true") return "sandbox";
  return "paymongo";
}

export function getPaymentProvider(): PaymentProvider {
  const name = paymentProviderName();
  if (name === "sandbox") {
    if (!sandboxAllowed()) {
      const error = new Error("Sandbox payments cannot run in production.");
      error.name = "PaymentNotConfigured";
      throw error;
    }
    return sandboxProvider;
  }
  return paymongoProvider;
}
