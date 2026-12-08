import { createHmac, timingSafeEqual } from "crypto";
import type { CheckoutRequest, CheckoutResult, PaymentProvider, WebhookResult } from "./types";

function authHeader(secret: string) {
  return `Basic ${Buffer.from(`${secret}:`).toString("base64")}`;
}

function sessionIsPaid(session: { attributes?: Record<string, unknown> }): boolean {
  const attributes = session.attributes ?? {};
  const payments = Array.isArray(attributes.payments) ? attributes.payments : [];
  const paymentPaid = payments.some((payment) => {
    if (!payment || typeof payment !== "object") return false;
    const status = (payment as { attributes?: { status?: string } }).attributes?.status;
    return status === "paid";
  });
  const intent = attributes.payment_intent as { attributes?: { status?: string } } | undefined;
  return paymentPaid || intent?.attributes?.status === "succeeded";
}

export const paymongoProvider: PaymentProvider = {
  name: "paymongo",

  async createCheckout(input: CheckoutRequest): Promise<CheckoutResult> {
    const secret = process.env.PAYMONGO_SECRET_KEY;
    if (!secret) {
      const error = new Error("PayMongo is not configured. Set PAYMONGO_SECRET_KEY to collect the down payment.");
      error.name = "PaymentNotConfigured";
      throw error;
    }

    const response = await fetch("https://api.paymongo.com/v1/checkout_sessions", {
      method: "POST",
      headers: {
        Authorization: authHeader(secret),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        data: {
          attributes: {
            billing: {
              name: input.tenantName,
              email: input.tenantEmail,
              phone: input.tenantPhone,
            },
            line_items: [
              {
                currency: "PHP",
                amount: input.amountCentavos,
                name: `Down payment — ${input.listingTitle}`,
                quantity: 1,
              },
            ],
            payment_method_types: ["gcash", "paymaya", "grab_pay", "card"],
            success_url: `${input.clientOrigin}/listings/${input.listingId}?reservation=${input.reservationId}`,
            cancel_url: `${input.clientOrigin}/listings/${input.listingId}?reservation=${input.reservationId}&paid=0`,
            description: `RENTA down payment (1 month) for ${input.listingTitle}`,
            metadata: { reservationId: input.reservationId },
          },
        },
      }),
    });

    const payload = (await response.json()) as {
      data?: { id?: string; attributes?: { checkout_url?: string } };
      errors?: { detail?: string }[];
    };

    if (!response.ok || !payload.data?.id || !payload.data.attributes?.checkout_url) {
      const error = new Error(payload.errors?.[0]?.detail || "PayMongo could not start checkout.");
      error.name = "PaymentProviderError";
      throw error;
    }

    return { checkoutUrl: payload.data.attributes.checkout_url, sessionId: payload.data.id };
  },

  verifyWebhook(raw: Buffer, header: string | undefined): WebhookResult {
    const webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET;
    if (!webhookSecret) return { ok: false, status: 503, message: "PayMongo webhook secret is not configured." };
    if (!header) return { ok: false, status: 401, message: "Invalid webhook signature." };

    const parts = Object.fromEntries(
      header.split(",").map((piece) => {
        const index = piece.indexOf("=");
        return [piece.slice(0, index), piece.slice(index + 1)];
      })
    );
    const signed = createHmac("sha256", webhookSecret).update(`${parts.t}.${raw.toString("utf8")}`).digest("hex");
    const expected = process.env.PAYMONGO_SECRET_KEY?.startsWith("sk_live") ? parts.li : parts.te;
    if (!expected || expected.length !== signed.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signed))) {
      return { ok: false, status: 401, message: "Invalid webhook signature." };
    }

    const event = JSON.parse(raw.toString("utf8")) as {
      data?: {
        attributes?: {
          type?: string;
          data?: { id?: string; attributes?: { metadata?: { reservationId?: string } } };
        };
      };
    };
    if (event.data?.attributes?.type !== "checkout_session.payment.paid") return { ok: true, ignore: true };
    const sessionId = event.data.attributes.data?.id;
    const reservationId = event.data.attributes.data?.attributes?.metadata?.reservationId;
    if (!sessionId || !reservationId) return { ok: true, ignore: true };
    return { ok: true, sessionId, reservationId };
  },

  async sync(sessionId: string): Promise<"paid" | "pending"> {
    const secret = process.env.PAYMONGO_SECRET_KEY;
    if (!secret) {
      const error = new Error("PayMongo is not configured.");
      error.name = "PaymentNotConfigured";
      throw error;
    }
    const response = await fetch(`https://api.paymongo.com/v1/checkout_sessions/${sessionId}`, {
      headers: { Authorization: authHeader(secret) },
    });
    const payload = (await response.json()) as { data?: { attributes?: Record<string, unknown> } };
    if (!response.ok || !payload.data) {
      const error = new Error("Could not check the payment with PayMongo.");
      error.name = "PaymentProviderError";
      throw error;
    }
    return sessionIsPaid(payload.data) ? "paid" : "pending";
  },
};
