import nodemailer from "nodemailer";

// Two ways to send mail, tried in this order:
// 1. Brevo's HTTPS API (BREVO_API_KEY + BREVO_SENDER_EMAIL). Works on hosts that block outgoing
//    mail ports, such as Render's free plan.
// 2. Gmail over SMTP (GMAIL_USER + GMAIL_APP_PASSWORD). Fine locally and on paid hosts.

const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const BREVO_TIMEOUT_MS = 15_000;

function brevoConfig(): { apiKey: string; senderEmail: string; senderName: string } | null {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  if (!apiKey || !senderEmail) return null;
  return { apiKey, senderEmail, senderName: process.env.BREVO_SENDER_NAME?.trim() || "RENTA" };
}

function gmailConfigured(): boolean {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

/** True when Brevo or Gmail is set up (sendMail would try to send). */
export function isMailConfigured(): boolean {
  return brevoConfig() !== null || gmailConfigured();
}

async function sendWithBrevo(
  config: NonNullable<ReturnType<typeof brevoConfig>>,
  to: string,
  subject: string,
  text: string
): Promise<void> {
  const response = await fetch(BREVO_SEND_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": config.apiKey,
    },
    body: JSON.stringify({
      sender: { name: config.senderName, email: config.senderEmail },
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
    signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
  });

  if (!response.ok) {
    // Brevo answers errors with {"code": "...", "message": "..."}; never include the API key.
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo rejected the email (HTTP ${response.status}): ${detail.slice(0, 300)}`);
  }
}

async function sendWithGmail(to: string, subject: string, text: string): Promise<void> {
  const user = process.env.GMAIL_USER as string;
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass: process.env.GMAIL_APP_PASSWORD },
  });

  await transporter.sendMail({
    from: `RENTA <${user}>`,
    to,
    subject,
    text,
  });
}

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const brevo = brevoConfig();
  if (brevo) return sendWithBrevo(brevo, to, subject, text);
  if (gmailConfigured()) return sendWithGmail(to, subject, text);

  const error = new Error(
    "Email is not configured. Set BREVO_API_KEY and BREVO_SENDER_EMAIL, or GMAIL_USER and GMAIL_APP_PASSWORD."
  );
  error.name = "MailNotConfigured";
  throw error;
}
