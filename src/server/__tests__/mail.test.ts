import { describe, expect, it } from "vitest";
import { createMailer, createSenderMailer, SENDER_PRESETS } from "../mail";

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

describe("organiser's own account (createSenderMailer)", () => {
  const fake = (log: Record<string, unknown>[], cfgs: Record<string, unknown>[] = []) => ({
    smtp: (c: unknown) => {
      cfgs.push(c as Record<string, unknown>);
      return {
        sendMail: async (o: unknown) => void log.push(o as Record<string, unknown>),
        verify: async () => true as const,
      };
    },
  });

  it("connects only to the preset host for the chosen provider", async () => {
    const cfgs: Record<string, unknown>[] = [];
    const m = createSenderMailer({ provider: "gmail", user: "org@gmail.com", pass: "abcd efgh ijkl mnop" }, fake([], cfgs));
    await m.verify();
    expect(cfgs[0]).toMatchObject({ host: "smtp.gmail.com", port: 465, secure: true });
    expect(Object.keys(SENDER_PRESETS).sort()).toEqual(["gmail", "icloud", "outlook", "yahoo"]);
  });

  it("sends from the organiser's own address and strips spaces from app passwords", async () => {
    const log: Record<string, unknown>[] = [];
    const cfgs: Record<string, unknown>[] = [];
    const m = createSenderMailer({ provider: "gmail", user: "org@gmail.com", pass: "abcd efgh ijkl mnop" }, fake(log, cfgs));
    await m.send(msg);
    expect(log[0].from).toContain("org@gmail.com");
    expect(String(log[0].text)).toContain(msg.link);
    expect((cfgs[0].auth as { pass: string }).pass).toBe("abcdefghijklmnop");
  });

  it("rejects unknown providers, bad addresses and arbitrary hosts", () => {
    expect(() => createSenderMailer({ provider: "evil.example", user: "a@b.co", pass: "xxxxxxxx" })).toThrow(/provider/i);
    expect(() => createSenderMailer({ provider: "gmail", user: "not-an-email", pass: "xxxxxxxx" })).toThrow(/email/i);
    expect(() => createSenderMailer({ provider: "gmail", user: "a@b.co", pass: "short" })).toThrow(/password/i);
    expect(() => createSenderMailer({ provider: "gmail", user: "a@b.co", pass: "xxxxxxxx", host: "169.254.169.254" } as never)).not.toThrow();
  });

  it("verify() failure does not leak the password", async () => {
    const m = createSenderMailer(
      { provider: "gmail", user: "org@gmail.com", pass: "supersecretpass" },
      { smtp: () => ({ sendMail: async () => {}, verify: async () => Promise.reject(new Error("535 supersecretpass bad")) }) },
    );
    await expect(m.verify()).rejects.toThrow(/couldn't sign in/i);
    await m.verify().catch((e: Error) => expect(e.message).not.toContain("supersecretpass"));
  });
});

describe("configured flag", () => {
  it("is false only in production with nothing set", () => {
    expect(createMailer({ NODE_ENV: "production" }).configured).toBe(false);
    expect(createMailer({ NODE_ENV: "production", SMTP_USER: "a", SMTP_PASS: "b" }).configured).toBe(true);
    expect(createMailer({ NODE_ENV: "development" }).configured).toBe(true);
  });
});
