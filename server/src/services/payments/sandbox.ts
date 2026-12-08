import type { CheckoutRequest, CheckoutResult, PaymentProvider, WebhookResult } from "./types";

export function sandboxAllowed() {
  return process.env.NODE_ENV !== "production";
}

export const sandboxProvider: PaymentProvider = {
  name: "sandbox",

  async createCheckout(input: CheckoutRequest): Promise<CheckoutResult> {
    if (!sandboxAllowed()) {
      const error = new Error("Sandbox payments cannot run in production.");
      error.name = "PaymentNotConfigured";
      throw error;
    }
    return {
      checkoutUrl: `${input.clientOrigin}/pay/mock/${input.paymentId}`,
      sessionId: input.paymentId,
    };
  },

  verifyWebhook(): WebhookResult {
    return { ok: false, status: 404, message: "Sandbox payments do not use webhooks. Use the Pay or Fail buttons." };
  },

  async sync(): Promise<"paid" | "pending"> {
    return "pending";
  },
};
