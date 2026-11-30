import { randomBytes } from "node:crypto";

import type { CollectionAfterChangeHook, CollectionConfig } from "payload";

import { cmsSiteUrl } from "@/cms/email";

const INVITE_VALIDITY_MS = 24 * 60 * 60 * 1000;

export type UserDoc = {
  id: number | string;
  email?: string;
};

export type InviteContext = {
  user: unknown;
  context: Record<string, unknown>;
  updateResetToken: (args: {
    id: number | string;
    resetPasswordToken: string;
    resetPasswordExpiration: string;
  }) => Promise<unknown>;
  sendEmail: (message: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => Promise<unknown>;
  logError: (entry: { err: unknown; msg: string }) => void;
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Issues a one-time 24h reset token and emails a setup link when an admin
// creates a new CMS editor account.
export async function sendCmsUserInvite(opts: {
  doc: UserDoc;
  operation: "create" | "update";
  ctx: InviteContext;
}) {
  const { doc, operation, ctx } = opts;
  if (operation !== "create" || !ctx.user || ctx.context.skipInviteEmail === true) {
    return;
  }
  const email = doc.email?.trim() ?? "";
  if (!email) return;

  const token = randomBytes(20).toString("hex");
  const expiration = new Date(Date.now() + INVITE_VALIDITY_MS).toISOString();

  await ctx.updateResetToken({
    id: doc.id,
    resetPasswordToken: token,
    resetPasswordExpiration: expiration,
  });

  const resetUrl = `${cmsSiteUrl()}/admin/reset/${token}`;
  const safeEmail = escapeHtml(email);
  const safeResetUrl = escapeHtml(resetUrl);

  try {
    await ctx.sendEmail({
      to: email,
      subject: "Zugang zum CMS / CMS Admin Access – Gemeinde in Frankfurt",
      text: [
        `Hallo (${email}),`,
        "",
        "für dich wurde ein Zugang zum Redaktionsbereich (CMS) von Gemeinde in Frankfurt eingerichtet.",
        "Über diesen einmaligen Link kannst du dein eigenes Passwort festlegen (24 Stunden gültig):",
        resetUrl,
        "",
        "—",
        "",
        "A CMS editor account has been created for you at Gemeinde in Frankfurt.",
        "Use this one-time link to set your own password (valid for 24 hours):",
        resetUrl,
      ].join("\n"),
      html: [
        `<p>Hallo (${safeEmail}),</p>`,
        "<p>für dich wurde ein Zugang zum Redaktionsbereich (CMS) von Gemeinde in Frankfurt eingerichtet. Über diesen Link kannst du dein eigenes Passwort festlegen (24 Stunden gültig):</p>",
        `<p><a href="${safeResetUrl}">${safeResetUrl}</a></p>`,
        "<hr>",
        "<p>A CMS editor account has been created for you at Gemeinde in Frankfurt. Use this one-time link to set your own password (valid for 24 hours):</p>",
        `<p><a href="${safeResetUrl}">${safeResetUrl}</a></p>`,
      ].join(""),
    });
  } catch (err) {
    ctx.logError({ err, msg: `Failed to send CMS invite email to ${email}` });
  }
}

const inviteAfterChange: CollectionAfterChangeHook<UserDoc> = async ({ doc, operation, req }) => {
  await sendCmsUserInvite({
    doc,
    operation,
    ctx: {
      user: req.user,
      context: req.context,
      updateResetToken: ({ id, resetPasswordToken, resetPasswordExpiration }) =>
        req.payload.update({
          collection: "users",
          id,
          data: { resetPasswordToken, resetPasswordExpiration },
          req,
          overrideAccess: true,
        }),
      sendEmail: (message) => req.payload.sendEmail(message),
      logError: (entry) => req.payload.logger.error(entry),
    },
  });
  return doc;
};

// Editors who sign in to /admin. Training coordinators sign in with Supabase
// Auth instead; the two are separate. An editor can turn on an API key, which
// the weekly import of events from the announcement email uses.
export const Users: CollectionConfig = {
  slug: "users",
  admin: { useAsTitle: "email" },
  auth: { useAPIKey: true },
  hooks: { afterChange: [inviteAfterChange] },
  fields: [],
};
