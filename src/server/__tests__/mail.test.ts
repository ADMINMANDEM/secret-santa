import { describe, expect, it } from "vitest";
import { createMailer } from "../mail";

const msg = { to: "ann@x.test", name: "Ann <b>", groupName: "Office", link: "https://app.test/m/1#k=abc" };

describe("mailer selection", () => {
  it("uses SMTP when configured, with the link in the body and HTML escaped", async () => {
    const sent: Record<string, string>[] = [];
    let cfg: Record<string, unknown> | undefined;
    const mailer = createMailer(
      { SMTP_USER: "me@gmail.com", SMTP_PASS: "app-pass", NODE_ENV: "production" },
      {
        smtp: (c) => {
          cfg = c as unknown as Record<string, unknown>;
          return { sendMail: async (o) => void sent.push(o as unknown as Record<string, string>) };
        },
      },
    );
    expect(await mailer.send(msg)).toEqual({});
    expect(cfg).toMatchObject({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: "me@gmail.com", pass: "app-pass" } });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("ann@x.test");
    expect(sent[0].from).toContain("me@gmail.com");
    expect(sent[0].text).toContain("https://app.test/m/1#k=abc");
    expect(sent[0].html).toContain("Ann &#60;b&#62;");
    expect(sent[0].html).not.toContain("<b>,");
  });

  it("dev mode with nothing configured returns the link instead of sending", async () => {
    expect(await createMailer({ NODE_ENV: "development" }).send(msg)).toEqual({ devLink: msg.link });
  });

  it("refuses to run in production with nothing configured", async () => {
    await expect(createMailer({ NODE_ENV: "production" }).send(msg)).rejects.toThrow(/not configured/i);
  });

  it("propagates SMTP failures so the draw rolls back", async () => {
    const mailer = createMailer(
      { SMTP_USER: "me@gmail.com", SMTP_PASS: "x" },
      { smtp: () => ({ sendMail: async () => Promise.reject(new Error("535 bad creds")) }) },
    );
    await expect(mailer.send(msg)).rejects.toThrow("535");
  });
});
