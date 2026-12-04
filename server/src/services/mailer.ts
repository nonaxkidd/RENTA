import nodemailer from "nodemailer";

/** True when GMAIL_USER and GMAIL_APP_PASSWORD are set (sendGmail would try to send). */
export function isMailConfigured(): boolean {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

export async function sendGmail(to: string, subject: string, text: string): Promise<void> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass) {
    const error = new Error("Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.");
    error.name = "GmailNotConfigured";
    throw error;
  }

  const transporter = nodemailer.createTransport({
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
