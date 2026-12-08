import nodemailer from "nodemailer";

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER || process.env.GMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass || (!host && !process.env.GMAIL_USER)) {
    const error = new Error("Email is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS.");
    error.name = "MailNotConfigured";
    throw error;
  }

  const transporter = host
    ? nodemailer.createTransport({
        host,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_PORT === "465",
        auth: { user, pass },
      })
    : nodemailer.createTransport({
        service: "gmail",
        auth: { user, pass },
      });

  await transporter.sendMail({
    from: `RENTA <${user}>`,
    to,
    subject,
    text,
  });
}

export const sendGmail = sendMail;
