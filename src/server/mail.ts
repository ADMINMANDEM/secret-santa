import type { MagicLinkMessage } from "./service";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Resend over plain fetch. With no RESEND_API_KEY and outside production, nothing is sent and
 * the link is handed back so the organiser UI can show it (dev only: in production this would
 * defeat the point, so a missing key is a hard error there).
 */
export function createMailer(env: Record<string, string | undefined> = process.env) {
  return {
    async send(m: MagicLinkMessage): Promise<{ devLink?: string }> {
      const key = env.RESEND_API_KEY;
      if (!key) {
        if (env.NODE_ENV === "production") throw new Error("RESEND_API_KEY is not set");
        return { devLink: m.link };
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: env.MAIL_FROM ?? "Secret Santa <onboarding@resend.dev>",
          to: m.to,
          subject: `Your Secret Santa for ${m.groupName}`,
          html: `<p>Hi ${esc(m.name)},</p>
<p>The draw for <b>${esc(m.groupName)}</b> is done. Open your private link to see who you're buying for:</p>
<p><a href="${esc(m.link)}">${esc(m.link)}</a></p>
<p><b>Keep this email.</b> The link is the only copy of your key. Nobody, including the organiser, can recover it, and if you lose it your assignment is gone.</p>`,
          text: `Hi ${m.name},\n\nThe draw for ${m.groupName} is done. Your private link:\n${m.link}\n\nKeep this email. The link is the only copy of your key. Nobody, including the organiser, can recover it.`,
        }),
      });
      if (!res.ok) throw new Error(`Resend responded ${res.status}`);
      return {};
    },
  };
}
