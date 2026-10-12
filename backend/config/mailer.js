import { createTransport } from "nodemailer";

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env;
  const port = Number(process.env.SMTP_PORT || 587);
  if (
    !SMTP_HOST ||
    !SMTP_USER ||
    !SMTP_PASS ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS are required.");
  }

  transporter = createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
  });

  return transporter;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character],
  );
}

export async function sendMail({ to, username, resetUrl }) {
  const fromAddress = process.env.MAIL_FROM_EMAIL || process.env.SMTP_USER;
  const fromName = process.env.MAIL_FROM_NAME || "Notes Platform";
  const safeUsername = escapeHtml(username);
  const safeResetUrl = escapeHtml(resetUrl);

  await getTransporter().sendMail({
    from: { name: fromName, address: fromAddress },
    to,
    subject: "Reset your Notes Platform password",
    text: `Hi ${username},\n\nUse this link to reset your password. It expires in 15 minutes:\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Hi ${safeUsername},</p><p>Use the link below to reset your password. It expires in 15 minutes.</p><p><a href="${safeResetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p>`,
  });
}

export async function sendVerificationMail({ to, username, verificationUrl }) {
  const fromAddress = process.env.MAIL_FROM_EMAIL || process.env.SMTP_USER;
  const fromName = process.env.MAIL_FROM_NAME || "Notes Platform";
  const safeUsername = escapeHtml(username);
  const safeVerificationUrl = escapeHtml(verificationUrl);

  await getTransporter().sendMail({
    from: { name: fromName, address: fromAddress },
    to,
    subject: "Verify your Notes Platform email",
    text: `Hi ${username},\n\nVerify your email address using this link. It expires in 30 minutes:\n${verificationUrl}\n\nIf you did not create this account, you can ignore this email.`,
    html: `<p>Hi ${safeUsername},</p><p>Verify your email address using the link below. It expires in 30 minutes.</p><p><a href="${safeVerificationUrl}">Verify email address</a></p><p>If you did not create this account, you can ignore this email.</p>`,
  });
}

export async function sendSupportMail({ ticketId, username, email, subject, message }) {
  const to = process.env.SUPPORT_EMAIL;
  if (!to) throw new Error("SUPPORT_EMAIL is not configured.");

  const fromAddress = process.env.MAIL_FROM_EMAIL || process.env.SMTP_USER;
  const fromName = process.env.MAIL_FROM_NAME || "Notes Platform";
  const safeUsername = escapeHtml(username);
  const safeEmail = escapeHtml(email);
  const safeSubject = escapeHtml(subject);
  const safeMessage = escapeHtml(message).replace(/\r?\n/g, "<br>");

  await getTransporter().sendMail({
    from: { name: fromName, address: fromAddress },
    to,
    replyTo: email,
    subject: `[Support ${ticketId}] ${subject}`,
    text: `Support request ${ticketId}\nFrom: ${username} <${email}>\n\n${subject}\n\n${message}`,
    html: `<p>Support request <strong>${ticketId}</strong></p><p>From: ${safeUsername} &lt;${safeEmail}&gt;</p><p><strong>${safeSubject}</strong></p><p>${safeMessage}</p>`,
  });
}
