"use server";

import type { ActionState, RecoveryState } from "@/features/registration/types";
import type { Language } from "@/lib/domain/types";
import { registerPublic, requestPublicEditLink } from "@/lib/registrations";

export async function register(
  locale: Language,
  _prev: { status: string },
  form: FormData,
): Promise<ActionState> {
  return registerPublic(locale, form);
}

export async function sendEditLink(form: FormData): Promise<RecoveryState> {
  return requestPublicEditLink(form);
}
