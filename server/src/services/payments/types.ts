export type CheckoutRequest = {
  paymentId: string;
  amountCentavos: number;
  amountPesos: number;
  listingId: string;
  listingTitle: string;
  reservationId: string;
  tenantName: string;
  tenantEmail: string;
  tenantPhone?: string;
  clientOrigin: string;
};

export type CheckoutResult = {
  checkoutUrl: string;
  sessionId: string;
};

export type WebhookResult =
  | { ok: true; ignore: true }
  | { ok: true; ignore?: false; sessionId: string; reservationId: string }
  | { ok: false; status: number; message: string };

export interface PaymentProvider {
  name: "sandbox" | "paymongo";
  createCheckout(input: CheckoutRequest): Promise<CheckoutResult>;
  verifyWebhook(raw: Buffer, header: string | undefined): WebhookResult;
  sync(sessionId: string): Promise<"paid" | "pending">;
}
