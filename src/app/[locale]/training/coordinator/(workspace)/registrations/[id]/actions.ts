"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { detailHref } from "@/features/coordinator/display";
import type { FormState, MergeState } from "@/features/coordinator/types";
import type { CancelState } from "@/features/registration/types";
import { redirect } from "@/i18n/navigation";
import { currentCoordinatorName, requireSectionAuth } from "@/lib/auth";
import type { Language } from "@/lib/domain/types";
import {
  coordinatorCancelRegistration,
  coordinatorMergeRegistrations,
  coordinatorSavePayment,
  coordinatorSendEditLink,
  coordinatorUpdateRegistration,
} from "@/lib/registrations";

const id = z.uuid();

// Marks the donation and the outlines as received (or not) and sets the waiver.
// Only the payments the form showed are touched: a waived donation and a seat
// without outlines keep what they had. A form rendered before someone else's
// change is refused, so it cannot undo that change.
export async function savePayment(
  rawId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const supabase = await requireSectionAuth("registrations");
  const registrationId = id.parse(rawId);
  const result = await coordinatorSavePayment(supabase, registrationId, form);
  if (result.status === "saved" || result.status === "stale") refresh();
  return result;
}

// A coordinator changes a registration. The cutoffs do not apply, and the
// registrant is not emailed.
export async function saveRegistration(
  rawId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const supabase = await requireSectionAuth("registrations");
  const registrationId = id.parse(rawId);
  const result = await coordinatorUpdateRegistration(supabase, registrationId, form);
  if (result.status === "saved" || result.status === "stale") refresh();
  return result;
}

// Cancels on the registrant's behalf, emailing them only when requested.
export async function cancelRegistration(
  rawId: string,
  _prev: CancelState,
  form: FormData,
): Promise<CancelState> {
  const supabase = await requireSectionAuth("registrations");
  const registrationId = id.parse(rawId);
  const sendEmail = form.get("send_email") === "on";
  const result = await coordinatorCancelRegistration(supabase, registrationId, { sendEmail });
  if (result.status === "cancelled") refresh();
  return result;
}

const mergeFormSchema = z.object({
  otherId: z.uuid(),
  keep: z.enum(["current", "other"]),
  send_edit_link: z.string().optional(),
});

// Atomically merges a duplicate registration into the kept one without sending
// any cancellation email, then redirects if the kept row was the other record.
export async function mergeRegistration(
  rawCurrentId: string,
  locale: Language,
  _prev: MergeState,
  form: FormData,
): Promise<MergeState> {
  const supabase = await requireSectionAuth("registrations");
  const currentId = id.parse(rawCurrentId);
  const parsed = mergeFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error" };

  const keepId = parsed.data.keep === "current" ? currentId : parsed.data.otherId;
  const duplicateId = parsed.data.keep === "current" ? parsed.data.otherId : currentId;
  if (keepId === duplicateId) return { status: "error" };

  const actorName = await currentCoordinatorName(supabase);
  const result = await coordinatorMergeRegistrations(supabase, actorName, {
    keepId,
    duplicateId,
    sendEditLink: parsed.data.send_edit_link === "on",
  });
  if (result.status !== "merged") return { status: "error" };

  if (keepId !== currentId) {
    return redirect({ href: detailHref(keepId), locale });
  }
  refresh();
  return { status: "merged" };
}

// Gives the registration a new edit link and emails it, in the language the
// person registered in. The old link stops working.
export async function sendEditLink(rawId: string): Promise<FormState> {
  const supabase = await requireSectionAuth("registrations");
  const registrationId = id.parse(rawId);
  const actorName = await currentCoordinatorName(supabase);
  const result = await coordinatorSendEditLink(supabase, actorName, registrationId);
  if (result.status === "saved") refresh();
  return result;
}
