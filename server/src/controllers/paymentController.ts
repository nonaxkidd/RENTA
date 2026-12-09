import { Request, Response } from "express";
import mongoose from "mongoose";
import { Listing } from "../models/Listing";
import { Payment } from "../models/Payment";
import { Reservation } from "../models/Reservation";
import { User } from "../models/User";
import { notify } from "../services/notify";
import { getPaymentProvider, paymentProviderName } from "../services/payments";
import { paymongoProvider } from "../services/payments/paymongo";
import { requireObjectId } from "../utils/params";

async function markReservationPaid(reservationId: string, paymentId: string) {
  const reservation = await Reservation.findById(reservationId);
  if (!reservation) return { ok: false as const, message: "Reservation not found." };
  if (reservation.queueStatus === "confirmed") return { ok: true as const, already: true };

  const claimed = await Listing.findOneAndUpdate(
    { _id: reservation.unitId, available: true },
    { $set: { available: false } }
  );

  if (!claimed) {
    reservation.queueStatus = "conflict";
    reservation.isActive = false;
    reservation.cancellationReason = "The listing was already reserved by a paid down payment.";
    await reservation.save();
    await Payment.findByIdAndUpdate(paymentId, {
      status: "needs_refund",
      paidAt: new Date(),
      note: "Paid after the listing was taken.",
    });
    return {
      ok: false as const,
      message: "Payment was received, but this listing was just reserved. Contact RENTA for a refund.",
    };
  }

  reservation.queueStatus = "confirmed";
  reservation.isActive = true;
  await reservation.save();

  await Payment.findByIdAndUpdate(paymentId, { status: "paid", paidAt: new Date() });
  await notify(reservation.tenantId, "payment_confirmed", "Down payment confirmed", "Your down payment was confirmed and the listing is now reserved.");
  if (claimed.ownerId) {
    await notify(claimed.ownerId, "payment_confirmed", "Down payment confirmed", `${claimed.title} is now reserved.`);
  }

  await Reservation.updateMany(
    {
      unitId: reservation.unitId,
      _id: { $ne: reservation._id },
      isActive: true,
    },
    {
      $set: {
        queueStatus: "conflict",
        isActive: false,
        cancellationReason: "Another tenant completed the down payment.",
      },
    }
  );

  return { ok: true as const };
}

function checkoutClientOrigin(req: Request) {
  const configured = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const requestOrigin = req.get("origin")?.trim().replace(/\/+$/, "") || "";
  if (requestOrigin && configured.includes(requestOrigin)) return requestOrigin;
  if (requestOrigin && process.env.NODE_ENV !== "production") {
    try {
      const url = new URL(requestOrigin);
      if ((url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
        return requestOrigin;
      }
    } catch {
      // Ignore a malformed Origin and use the configured site.
    }
  }
  return configured[0] || "http://localhost:5173";
}

export async function createCheckout(req: Request, res: Response) {
  try {
    const tenantId = req.auth?.userId;
    const reservationId = typeof req.body?.reservationId === "string" ? req.body.reservationId : "";

    if (!tenantId || !mongoose.isValidObjectId(tenantId) || !mongoose.isValidObjectId(reservationId)) {
      return res.status(400).json({ message: "Invalid reservation." });
    }

    const reservation = await Reservation.findOne({
      _id: reservationId,
      tenantId,
      isActive: true,
      queueStatus: "payment_pending",
    });

    if (!reservation) {
      return res.status(409).json({ message: "This reservation is not waiting for a down payment." });
    }

    const listing = await Listing.findById(reservation.unitId).select("title price available archivedAt");
    if (!listing || listing.archivedAt || listing.available !== true) {
      return res.status(409).json({ message: "This listing is no longer available." });
    }

    const tenant = await User.findById(tenantId).select("firstName lastName email phone");
    if (!tenant) {
      return res.status(401).json({ message: "Authentication required." });
    }

    const amountPesos = reservation.downPaymentAmount && reservation.downPaymentAmount > 0
      ? reservation.downPaymentAmount
      : listing.price;
    const amountCentavos = Math.round(amountPesos * 100);
    const clientOrigin = checkoutClientOrigin(req);

    await Payment.updateMany(
      { reservationId: reservation._id, status: "pending" },
      { $set: { status: "cancelled" } }
    );

    const provider = getPaymentProvider();
    reservation.downPaymentAmount = amountPesos;
    await reservation.save();
    const payment = await Payment.create({
      reservationId: reservation._id,
      listingId: listing._id,
      tenantId,
      amount: amountPesos,
      currency: "PHP",
      provider: provider.name,
      providerSessionId: "pending",
      status: "pending",
    });
    const started = await provider.createCheckout({
      paymentId: String(payment._id),
      amountCentavos,
      amountPesos,
      listingId: String(listing._id),
      listingTitle: listing.title,
      reservationId: String(reservation._id),
      tenantName: `${tenant.firstName} ${tenant.lastName}`.trim(),
      tenantEmail: tenant.email,
      tenantPhone: tenant.phone,
      clientOrigin,
    });
    payment.providerSessionId = started.sessionId;
    payment.checkoutUrl = started.checkoutUrl;
    await payment.save();

    res.json({
      checkoutUrl: started.checkoutUrl,
      amount: amountPesos,
      mock: provider.name === "sandbox",
    });
  } catch (error) {
    console.error("Failed to start checkout:", error);
    const name = error instanceof Error ? error.name : "";
    const status = name === "PaymentNotConfigured" ? 503 : name === "PaymentProviderError" ? 502 : 500;
    res.status(status).json({ message: error instanceof Error ? error.message : "Failed to start checkout." });
  }
}

export async function syncPayment(req: Request, res: Response) {
  try {
    const tenantId = req.auth?.userId;
    const reservationId = typeof req.body?.reservationId === "string" ? req.body.reservationId : "";
    if (!tenantId || !mongoose.isValidObjectId(reservationId)) {
      return res.status(400).json({ message: "Invalid reservation." });
    }

    const payment = await Payment.findOne({ reservationId, tenantId, status: { $in: ["pending", "paid"] } }).sort({
      createdAt: -1,
    });

    if (!payment) {
      return res.status(404).json({ message: "No checkout was started for this reservation." });
    }
    if (payment.status === "paid") {
      return res.json({ status: "paid" });
    }

    const provider = getPaymentProvider();
    const synced = await provider.sync(payment.providerSessionId);
    if (synced !== "paid") {
      return res.json({ status: "pending" });
    }

    const result = await markReservationPaid(reservationId, String(payment._id));
    if (!result.ok) {
      return res.status(409).json({ message: result.message, status: "needs_refund" });
    }

    res.json({ status: "paid" });
  } catch (error) {
    console.error("Failed to sync payment:", error);
    res.status(500).json({ message: "Failed to confirm payment." });
  }
}

export async function paymongoWebhook(req: Request, res: Response) {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const header = req.header("paymongo-signature") ?? undefined;
    const verified = paymongoProvider.verifyWebhook(raw, header);
    if (!verified.ok) return res.status(verified.status).json({ message: verified.message });
    if (verified.ignore) return res.json({ received: true });
    const { sessionId, reservationId } = verified;

    const payment = await Payment.findOne({ providerSessionId: sessionId });
    if (!payment || payment.status === "paid") {
      return res.json({ received: true });
    }

    await markReservationPaid(reservationId, String(payment._id));
    res.json({ received: true });
  } catch (error) {
    console.error("PayMongo webhook failed:", error);
    res.status(500).json({ message: "Webhook failed." });
  }
}

function mockEnabled() {
  return paymentProviderName() === "sandbox" && process.env.NODE_ENV !== "production";
}

export async function getMockPayment(req: Request, res: Response) {
  try {
    if (!mockEnabled()) return res.status(404).json({ message: "Mock payments are not enabled." });
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const payment = await Payment.findOne({ _id: id, tenantId: req.auth?.userId }).populate("listingId", "title price");
    if (!payment) return res.status(404).json({ message: "Payment not found." });
    const listing = payment.listingId as { title?: string; price?: number } | null;
    res.json({
      payment: {
        id: payment._id,
        status: payment.status,
        amount: payment.amount,
        title: listing && typeof listing === "object" ? listing.title : "Listing",
      },
    });
  } catch (error) {
    console.error("Failed to load mock payment:", error);
    res.status(500).json({ message: "Failed to load payment." });
  }
}

export async function payMockPayment(req: Request, res: Response) {
  try {
    if (!mockEnabled()) return res.status(404).json({ message: "Mock payments are not enabled." });
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const payment = await Payment.findOne({ _id: id, tenantId: req.auth?.userId, status: "pending" });
    if (!payment) return res.status(404).json({ message: "This payment is not waiting to be paid." });
    const result = await markReservationPaid(String(payment.reservationId), String(payment._id));
    if (!result.ok) return res.status(409).json({ message: result.message });
    res.json({ message: "Payment confirmed.", status: "paid" });
  } catch (error) {
    console.error("Mock payment failed:", error);
    res.status(500).json({ message: "Failed to confirm payment." });
  }
}

export async function cancelMockPayment(req: Request, res: Response) {
  try {
    if (!mockEnabled()) return res.status(404).json({ message: "Mock payments are not enabled." });
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const payment = await Payment.findOne({ _id: id, tenantId: req.auth?.userId, status: "pending" });
    if (!payment) return res.status(404).json({ message: "This payment is not waiting to be paid." });
    payment.status = "cancelled";
    await payment.save();
    res.json({ message: "Payment cancelled.", status: "cancelled" });
  } catch (error) {
    console.error("Mock cancel failed:", error);
    res.status(500).json({ message: "Failed to cancel payment." });
  }
}
