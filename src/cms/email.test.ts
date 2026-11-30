import { afterEach, describe, expect, it, vi } from "vitest";

import { sendCmsUserInvite, type InviteContext } from "./collections/Users";
import {
  normalizeRecipients,
  parseFromAddress,
  sendCmsEmail,
  type ResendEmailSender,
} from "./email";

const origEnv = {
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
};

afterEach(() => {
  process.env.RESEND_API_KEY = origEnv.RESEND_API_KEY;
  process.env.EMAIL_FROM = origEnv.EMAIL_FROM;
  process.env.NEXT_PUBLIC_SITE_URL = origEnv.NEXT_PUBLIC_SITE_URL;
});

function mockInviteCtx(overrides?: { user?: unknown; context?: Record<string, unknown> }) {
  const updateResetToken = vi.fn<InviteContext["updateResetToken"]>().mockResolvedValue({});
  const sendEmail = vi.fn<InviteContext["sendEmail"]>().mockResolvedValue({ id: "sent_1" });
  const logError = vi.fn<InviteContext["logError"]>();
  const ctx: InviteContext = {
    user: overrides && "user" in overrides ? overrides.user : { id: 1 },
    context: overrides?.context ?? {},
    updateResetToken,
    sendEmail,
    logError,
  };
  return { ctx, updateResetToken, sendEmail, logError };
}

describe("parseFromAddress", () => {
  it("extracts quoted or unquoted display name and address", () => {
    expect(parseFromAddress('"Video Training" <training@gemeindeinfrankfurt.de>')).toEqual({
      name: "Video Training",
      address: "training@gemeindeinfrankfurt.de",
    });
    expect(parseFromAddress("Gemeinde <noreply@gemeindeinfrankfurt.de>")).toEqual({
      name: "Gemeinde",
      address: "noreply@gemeindeinfrankfurt.de",
    });
  });

  it("handles bare addresses and falls back when unset or invalid", () => {
    expect(parseFromAddress("admin@gemeindeinfrankfurt.de")).toEqual({
      name: "Gemeinde in Frankfurt",
      address: "admin@gemeindeinfrankfurt.de",
    });
    expect(parseFromAddress(undefined)).toEqual({
      name: "Gemeinde in Frankfurt",
      address: "noreply@gemeindeinfrankfurt.de",
    });
  });
});

describe("normalizeRecipients", () => {
  it("normalizes strings, address objects, and mixed lists", () => {
    expect(normalizeRecipients(undefined)).toEqual([]);
    expect(normalizeRecipients(" one@example.com ")).toEqual(["one@example.com"]);
    expect(
      normalizeRecipients([
        { address: "two@example.com", name: "Two" },
        "three@example.com",
        { address: "   " },
      ]),
    ).toEqual(["two@example.com", "three@example.com"]);
  });
});

describe("sendCmsEmail", () => {
  it("skips sending with a warning when RESEND_API_KEY is unset", async () => {
    delete process.env.RESEND_API_KEY;
    process.env.EMAIL_FROM = '"Video Training" <mail@gemeindeinfrankfurt.de>';
    const warn = vi.fn<(msg: string) => void>();
    const createClient = vi.fn<(apiKey: string) => ResendEmailSender>();

    const result = await sendCmsEmail(
      {
        to: "editor@example.com",
        subject: "Reset password",
        text: "Hello",
      },
      { warn },
      createClient,
    );

    expect(result).toEqual({ id: "skipped" });
    expect(warn).toHaveBeenCalledOnce();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("sends through Resend with default from address and throws on error", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    process.env.EMAIL_FROM = '"Video Training" <mail@gemeindeinfrankfurt.de>';

    const send = vi
      .fn<ResendEmailSender["emails"]["send"]>()
      .mockResolvedValueOnce({ data: { id: "email_1" }, error: null, headers: null })
      .mockResolvedValueOnce({
        data: null,
        error: { name: "application_error", statusCode: 500, message: "boom" },
        headers: null,
      });

    await expect(
      sendCmsEmail(
        {
          to: "editor@example.com",
          subject: "Reset password",
          html: "<p>Reset</p>",
          text: "Reset",
          replyTo: "reply@gemeindeinfrankfurt.de",
        },
        { warn: vi.fn<(msg: string) => void>() },
        () => ({ emails: { send } }),
      ),
    ).resolves.toEqual({ id: "email_1" });

    expect(send).toHaveBeenCalledWith({
      from: '"Gemeinde in Frankfurt" <mail@gemeindeinfrankfurt.de>',
      to: ["editor@example.com"],
      subject: "Reset password",
      html: "<p>Reset</p>",
      text: "Reset",
      replyTo: ["reply@gemeindeinfrankfurt.de"],
    });

    await expect(
      sendCmsEmail(
        {
          to: "editor@example.com",
          subject: "Fail",
          text: "Fail",
        },
        { warn: vi.fn<(msg: string) => void>() },
        () => ({ emails: { send } }),
      ),
    ).rejects.toThrow("CMS email failed: boom");
  });
});

describe("sendCmsUserInvite", () => {
  it("skips on update, unauthenticated create, or skipInviteEmail context", async () => {
    const u = mockInviteCtx();
    await sendCmsUserInvite({
      doc: { id: 2, email: "editor@example.com" },
      operation: "update",
      ctx: u.ctx,
    });
    expect(u.updateResetToken).not.toHaveBeenCalled();

    const noUser = mockInviteCtx({ user: null });
    await sendCmsUserInvite({
      doc: { id: 2, email: "editor@example.com" },
      operation: "create",
      ctx: noUser.ctx,
    });
    expect(noUser.updateResetToken).not.toHaveBeenCalled();

    const skipped = mockInviteCtx({ context: { skipInviteEmail: true } });
    await sendCmsUserInvite({
      doc: { id: 2, email: "editor@example.com" },
      operation: "create",
      ctx: skipped.ctx,
    });
    expect(skipped.updateResetToken).not.toHaveBeenCalled();
  });

  it("sets a 24h reset token and emails the /admin/reset link on admin create", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.gemeindeinfrankfurt.de/";
    const { ctx, updateResetToken, sendEmail } = mockInviteCtx();

    await sendCmsUserInvite({
      doc: { id: 7, email: "editor@example.com" },
      operation: "create",
      ctx,
    });

    expect(updateResetToken).toHaveBeenCalledOnce();
    const updateArg = updateResetToken.mock.calls[0]?.[0];
    expect(updateArg?.id).toBe(7);
    const token = updateArg?.resetPasswordToken;
    expect(token).toMatch(/^[a-f0-9]{40}$/);

    expect(sendEmail).toHaveBeenCalledOnce();
    const emailArg = sendEmail.mock.calls[0]?.[0];
    expect(emailArg?.to).toBe("editor@example.com");
    expect(emailArg?.text).toContain(`https://www.gemeindeinfrankfurt.de/admin/reset/${token}`);
    expect(emailArg?.html).toContain(`https://www.gemeindeinfrankfurt.de/admin/reset/${token}`);
  });
});
