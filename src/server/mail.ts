import nodemailer from "nodemailer";
import type { MagicLinkMessage } from "./service";

type Env = Record<string, string | undefined>;
type SmtpConfig = { host: string; port: number; secure: boolean; auth: { user: string; pass: string }; requireTLS?: boolean; connectionTimeout?: number; greetingTimeout?: number; socketTimeout?: number };
// nodemailer defaults to ~2 minutes, which would hang a serverless function on an unreachable host.
const TIMEOUTS = { connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 };
type Outgoing = { from: string; to: string; subject: string; html: string; text: string };
export type SmtpTransport = { sendMail: (o: Outgoing) => Promise<unknown>; verify?: () => Promise<unknown> };
export type Mailer = { configured: boolean; send: (m: MagicLinkMessage) => Promise<{ devLink?: string }> };
export type SenderMailer = Mailer & { verify: () => Promise<void> };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function render(m: MagicLinkMessage) {
  return {
    subject: `Your Secret Santa for ${m.groupName}`,
    html: `<p>Hi ${esc(m.name)},</p>
<p>The draw for <b>${esc(m.groupName)}</b> is done. Open your private link to see who you're buying for:</p>
<p><a href="${esc(m.link)}">${esc(m.link)}</a></p>
<p><b>Keep this email.</b> The link is the only copy of your key. Nobody, including the organiser, can recover it, and if you lose it your assignment is gone.</p>`,
    text: `Hi ${m.name},\n\nThe draw for ${m.groupName} is done. Your private link:\n${m.link}\n\nKeep this email. The link is the only copy of your key. Nobody, including the organiser, can recover it.`,
  };
}

/**
 * Picks a delivery method from the environment:
 *   1. RESEND_API_KEY           -> Resend over HTTPS (needs a verified sending domain)
 *   2. SMTP_USER + SMTP_PASS    -> SMTP (defaults to Gmail; use an app password, no domain needed)
 *   3. neither, outside prod    -> nothing is sent and the link is handed back for the organiser UI
 *   4. neither, in production   -> hard error. Showing links to the organiser would defeat the point.
 */
export function createMailer(
  env: Env = process.env,
  deps: { smtp?: (cfg: SmtpConfig) => SmtpTransport } = {},
): Mailer {
  const makeSmtp = deps.smtp ?? ((cfg: SmtpConfig) => nodemailer.createTransport(cfg) as unknown as SmtpTransport);

  return {
    /** False only when production has no provider, so the draw must ask the organiser for a sender. */
    configured: Boolean(env.RESEND_API_KEY || (env.SMTP_USER && env.SMTP_PASS) || env.NODE_ENV !== "production"),
    async send(m: MagicLinkMessage): Promise<{ devLink?: string }> {
      const content = render(m);

      if (env.RESEND_API_KEY) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: env.MAIL_FROM ?? "Secret Santa <onboarding@resend.dev>", to: m.to, ...content }),
        });
        if (!res.ok) throw new Error(`Resend responded ${res.status}`);
        return {};
      }

      if (env.SMTP_USER && env.SMTP_PASS) {
        const port = Number(env.SMTP_PORT ?? 465);
        const transport = makeSmtp({
          host: env.SMTP_HOST ?? "smtp.gmail.com",
          port,
          secure: port === 465,
          auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
          ...TIMEOUTS,
        });
        // Gmail rewrites From to the authenticated account, so default to it.
        await transport.sendMail({ from: env.MAIL_FROM ?? `Secret Santa <${env.SMTP_USER}>`, to: m.to, ...content });
        return {};
      }

      if (env.NODE_ENV === "production") {
        throw new Error("Email is not configured: set RESEND_API_KEY or SMTP_USER and SMTP_PASS");
      }
      return { devLink: m.link };
    },
  };
}

/**
 * Fixed provider table. The organiser picks a KEY, never a host: letting a stranger type an SMTP
 * host would turn the server into a port scanner for whatever it can reach.
 */
export const SENDER_PRESETS = {
  gmail: { host: "smtp.gmail.com", port: 465 },
  yahoo: { host: "smtp.mail.yahoo.com", port: 465 },
  icloud: { host: "smtp.mail.me.com", port: 587 },
  outlook: { host: "smtp-mail.outlook.com", port: 587 },
} as const;

export type SenderCredentials = { provider: string; user: string; pass: string };

/**
 * Sends every link from the ORGANISER's own account. Credentials live in this closure for one
 * request: they're never stored, logged, or put in an error message.
 * Caveat the UI states plainly: providers keep a copy in the sender's Sent folder.
 */
export function createSenderMailer(
  creds: SenderCredentials,
  deps: { smtp?: (cfg: SmtpConfig) => SmtpTransport } = {},
): SenderMailer {
  const preset = (SENDER_PRESETS as Record<string, { host: string; port: number }>)[String(creds.provider)];
  if (!preset) throw new Error("Unknown email provider");
  const user = String(creds.user ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) || user.length > 200) throw new Error("That doesn't look like an email address");
  // Google shows app passwords as four groups of four with spaces; the spaces aren't part of it.
  const pass = String(creds.pass ?? "").replace(/\s+/g, "");
  if (pass.length < 8 || pass.length > 200) throw new Error("Enter the app password for that account");

  const make = deps.smtp ?? ((cfg: SmtpConfig) => nodemailer.createTransport(cfg) as unknown as SmtpTransport);
  const transport = make({
    host: preset.host,
    port: preset.port,
    secure: preset.port === 465,
    auth: { user, pass },
    ...TIMEOUTS,
    ...(preset.port === 587 ? { requireTLS: true } : {}),
  } as SmtpConfig);

  return {
    configured: true,
    async verify() {
      try {
        await transport.verify?.();
      } catch {
        // Deliberately generic: driver errors can echo the username and server banner.
        throw new Error("Couldn't sign in to that email account. Check the address and app password.");
      }
    },
    async send(m) {
      await transport.sendMail({ from: `Secret Santa <${user}>`, to: m.to, ...render(m) });
      return {};
    },
  };
}
