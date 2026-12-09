/**
 * Sends a test email with the configured SMTP settings, to check that email delivery works
 * (`node scripts/send-test-email.mjs someone@example.org [another@example.org …]`).
 *
 * It first checks the connection and sign-in to the mail server, then sends one message to each address and prints
 * the server's reply, so a wrong host, port, TLS setting or password is reported with the server's own error.
 * In a deployment, run it inside the API container so it uses the deployed settings.
 *
 * @author Kwasi Adabo Boakye
 */

import nodemailer from 'nodemailer';
import { env } from '../src/config/env.js';
import { renderEmail } from '../src/services/mail.service.js';

const to = process.argv.slice(2);
if (!to.length || to.some((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a))) {
  console.error('Usage: node scripts/send-test-email.mjs <address> [address …]');
  process.exit(1);
}

const transport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
});

console.log(
  `SMTP ${env.SMTP_HOST}:${env.SMTP_PORT} (${env.SMTP_SECURE ? 'TLS' : 'STARTTLS if offered'})` +
    `${env.SMTP_USER ? `, signing in as ${env.SMTP_USER}` : ', no sign-in'}; from ${env.MAIL_FROM}`,
);
try {
  await transport.verify();
  console.log('Connection and sign-in: OK');
} catch (err) {
  console.error(`Connection or sign-in failed: ${err.message}`);
  process.exit(1);
}

const { html, text } = renderEmail({
  title: 'Test email from MARMS',
  body: `This is a test sent at ${new Date().toUTCString()} to check that MARMS can send email. No action is needed.`,
  actionUrl: env.PUBLIC_APP_URL,
  actionLabel: 'Open MARMS',
});

let failed = 0;
for (const address of to) {
  try {
    const info = await transport.sendMail({
      from: env.MAIL_FROM,
      to: address,
      subject: 'MARMS test email',
      html,
      text,
    });
    console.log(`${address}: accepted (${info.response})`);
  } catch (err) {
    failed++;
    console.error(`${address}: failed: ${err.message}`);
  }
}
process.exit(failed ? 1 : 0);
