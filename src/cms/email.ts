import type { EmailAdapter, SendEmailOptions } from "payload";
import { Resend } from "resend";

const DEFAULT_FROM_NAME = "Gemeinde in Frankfurt";
const DEFAULT_FROM_ADDRESS = "noreply@gemeindeinfrankfurt.de";

export type ResendEmailSender = {
  emails: Pick<Resend["emails"], "send">;
};

export type CmsEmailLogger = {
  warn: (msg: string) => void;
};

// Public base URL of the site, without a trailing slash.
export function cmsSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

// Splits a header-style address ("Name <email@host>") into its name and address,
// falling back cleanly to the default church address when unset or malformed.
export function parseFromAddress(raw: string | undefined): { name: string; address: string } {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return { name: DEFAULT_FROM_NAME, address: DEFAULT_FROM_ADDRESS };
  }

  const angleMatch = /^"?([^"<>]*?)"?\s*<\s*([^<>\s]+@[^<>\s]+)\s*>$/.exec(trimmed);
  if (angleMatch) {
    const name = angleMatch[1]?.trim() || DEFAULT_FROM_NAME;
    const address = angleMatch[2] ?? DEFAULT_FROM_ADDRESS;
    return { name, address };
  }

  if (/^[^<>\s]+@[^<>\s]+$/.test(trimmed)) {
    return { name: DEFAULT_FROM_NAME, address: trimmed };
  }

  return { name: DEFAULT_FROM_NAME, address: DEFAULT_FROM_ADDRESS };
}

function isAddressObject(value: unknown): value is { address: string; name?: string } {
  if (typeof value !== "object" || value === null) return false;
  if (!("address" in value)) return false;
  return typeof value.address === "string";
}

function formatSingleAddress(value: SendEmailOptions["from"]): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (isAddressObject(value)) {
    const address = value.address.trim();
    if (!address) return undefined;
    const name = typeof value.name === "string" ? value.name.trim() : "";
    return name ? `"${name}" <${address}>` : address;
  }
  return undefined;
}

// Extracts trimmed recipient email strings from Nodemailer-style address values.
export function normalizeRecipients(value: SendEmailOptions["to"]): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  const result: string[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) result.push(trimmed);
    } else if (isAddressObject(item)) {
      const trimmed = item.address.trim();
      if (trimmed) result.push(trimmed);
    }
  }
  return result;
}

export function defaultCmsSender() {
  const parsedFrom = parseFromAddress(process.env.EMAIL_FROM);
  return {
    defaultFromName: DEFAULT_FROM_NAME,
    defaultFromAddress: parsedFrom.address,
  };
}

// Sends one email via Resend using the configured church domain address.
export async function sendCmsEmail(
  message: SendEmailOptions,
  logger: CmsEmailLogger,
  createClient: (apiKey: string) => ResendEmailSender = (apiKey) => new Resend(apiKey),
): Promise<{ id: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    logger.warn("[cms-email skipped: RESEND_API_KEY not set]");
    return { id: "skipped" };
  }

  const to = normalizeRecipients(message.to);
  if (to.length === 0) {
    throw new Error("CMS email failed: missing recipient");
  }

  const { defaultFromName, defaultFromAddress } = defaultCmsSender();
  const from = formatSingleAddress(message.from) ?? `"${defaultFromName}" <${defaultFromAddress}>`;
  const subject = typeof message.subject === "string" ? message.subject : "";
  const html = typeof message.html === "string" ? message.html : undefined;
  const text = typeof message.text === "string" ? message.text : undefined;
  const cc = normalizeRecipients(message.cc);
  const bcc = normalizeRecipients(message.bcc);
  const replyTo = normalizeRecipients(message.replyTo);

  const base = {
    from,
    to,
    subject,
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {}),
    ...(replyTo.length > 0 ? { replyTo } : {}),
  };

  const body = (() => {
    if (html !== undefined && text !== undefined) return { html, text };
    if (html !== undefined) return { html };
    if (text !== undefined) return { text };
    return null;
  })();

  if (!body) {
    throw new Error("CMS email failed: empty body");
  }

  const client = createClient(apiKey);
  const { data, error } = await client.emails.send({ ...base, ...body });
  if (error) {
    throw new Error(`CMS email failed: ${error.message}`);
  }
  return { id: data.id };
}

// Payload EmailAdapter backed by the project's existing Resend setup.
export function createCmsEmailAdapter(
  createClient: (apiKey: string) => ResendEmailSender = (apiKey) => new Resend(apiKey),
): EmailAdapter<{ id: string }> {
  const { defaultFromName, defaultFromAddress } = defaultCmsSender();

  return ({ payload }) => ({
    defaultFromAddress,
    defaultFromName,
    name: "resend",
    sendEmail: (message) => sendCmsEmail(message, payload.logger, createClient),
  });
}
