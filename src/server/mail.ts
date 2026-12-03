import nodemailer from "nodemailer";
import type { MagicLinkMessage } from "./service";

type Env = Record<string, string | undefined>;
type SmtpConfig = { host: string; port: number; secure: boolean; auth: { user: string; pass: string } };
type Outgoing = { from: string; to: string; subject: string; html: string; text: string };
export type SmtpTransport = { sendMail: (o: Outgoing) => Promise<unknown> };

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
) {
  const makeSmtp = deps.smtp ?? ((cfg: SmtpConfig) => nodemailer.createTransport(cfg) as unknown as SmtpTransport);

  return {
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
