import { z } from "zod";

import type { FeeBreakdown } from "./fees";
import type { Language, SeatType } from "./types";

export const registrationFieldOrder = [
  "session_ids",
  "first_name",
  "last_name",
  "partner_first_name",
  "partner_last_name",
  "email",
  "locality",
  "other_locality",
  "site_id",
  "confirmed_adult",
  "accepted_rules",
  "confirm_duplicate",
] as const;

export type RegistrationFieldName = (typeof registrationFieldOrder)[number];

export type RegistrationFieldReason = "required" | "invalid";

export type RegistrationFieldErrors = Partial<
  Record<RegistrationFieldName, RegistrationFieldReason>
>;

export type RegistrationValidationInput = {
  seatType: SeatType;
  seatLocked: boolean;
  hasSites: boolean;
  requireDuplicateConfirm: boolean;
  values: {
    sessionCount: number;
    firstName: string;
    lastName: string;
    partnerFirstName: string;
    partnerLastName: string;
    email: string;
    locality: string;
    otherLocality: string;
    siteId: string;
    confirmedAdult: boolean;
    acceptedRules: boolean;
    confirmDuplicate: boolean;
  };
};

const emailSchema = z.email().max(200);

// Checks the same required and format rules as the server's registrationSchema
// so users get clear inline errors before submitting (especially on iOS Safari).
export function validateRegistrationForm(
  input: RegistrationValidationInput,
): RegistrationFieldErrors {
  const { values } = input;
  const errors: RegistrationFieldErrors = {};
  if (!input.seatLocked && input.seatType === "part_time" && values.sessionCount === 0) {
    errors.session_ids = "required";
  }
  if (values.firstName.trim().length === 0) errors.first_name = "required";
  if (values.lastName.trim().length === 0) errors.last_name = "required";
  if (!input.seatLocked && input.seatType === "shared") {
    if (values.partnerFirstName.trim().length === 0) errors.partner_first_name = "required";
    if (values.partnerLastName.trim().length === 0) errors.partner_last_name = "required";
  }
  const email = values.email.trim().toLowerCase();
  if (email.length === 0) {
    errors.email = "required";
  } else if (!emailSchema.safeParse(email).success) {
    errors.email = "invalid";
  }
  const locality = values.locality.trim();
  if (locality.length === 0) {
    errors.locality = "required";
  } else if (locality === "other" && values.otherLocality.trim().length === 0) {
    errors.other_locality = "required";
  }
  if (input.hasSites && values.siteId.trim().length === 0) errors.site_id = "required";
  if (!values.confirmedAdult) errors.confirmed_adult = "required";
  if (!values.acceptedRules) errors.accepted_rules = "required";
  if (input.requireDuplicateConfirm && !values.confirmDuplicate) {
    errors.confirm_duplicate = "required";
  }
  return errors;
}

export function orderedErrorFields(errors: RegistrationFieldErrors): RegistrationFieldName[] {
  return registrationFieldOrder.filter((field) => errors[field] !== undefined);
}

function omitFieldErrors(
  errors: RegistrationFieldErrors,
  fields: readonly RegistrationFieldName[],
): RegistrationFieldErrors {
  const toClear = new Set<string>(fields);
  let changed = false;
  const next: RegistrationFieldErrors = {};
  for (const field of registrationFieldOrder) {
    const value = errors[field];
    if (value === undefined) continue;
    if (toClear.has(field)) {
      changed = true;
    } else {
      next[field] = value;
    }
  }
  return changed ? next : errors;
}

export type RegistrationFormFields = {
  seatType: SeatType;
  outline: Language;
  second: Language | "";
  locality: string;
  otherLocality: string;
  siteId: string;
};

export type RegistrationActionResult =
  | { status: "idle" | "error" | "duplicate" | "closed" | "saved" | "stale" }
  | { status: "done"; calendarUrl: string };

export type RegistrationReceipt<TSummary> = {
  fees: FeeBreakdown;
  summary: TSummary;
};

export type RegistrationFormView<TSummary> =
  | { phase: "editing"; fieldErrors: RegistrationFieldErrors }
  | { phase: "submitting"; pendingReceipt: RegistrationReceipt<TSummary> }
  | { phase: "receipt"; calendarUrl: string; receipt: RegistrationReceipt<TSummary> };

export type RecoveryPhase = "idle" | "sending" | "sent" | "cooldown" | "error";

export type RegistrationFormState<TSummary> = {
  fields: RegistrationFormFields;
  formKey: number;
  actionStatus: RegistrationActionResult["status"];
  recovery: RecoveryPhase;
  view: RegistrationFormView<TSummary>;
};

export type RegistrationFormAction<TSummary> =
  | { type: "set_seat_type"; seatType: SeatType }
  | { type: "set_outline"; outline: Language }
  | { type: "set_second"; second: Language | "" }
  | { type: "set_locality"; locality: string }
  | { type: "set_other_locality"; otherLocality: string }
  | { type: "set_site_id"; siteId: string }
  | { type: "validation_failed"; errors: RegistrationFieldErrors }
  | { type: "clear_field_error"; field: RegistrationFieldName }
  | { type: "identity_changed" }
  | { type: "recovery_start" }
  | { type: "recovery_result"; status: Exclude<RecoveryPhase, "idle" | "sending"> }
  | { type: "submit_start"; receipt: RegistrationReceipt<TSummary> }
  | { type: "submit_result"; result: RegistrationActionResult }
  | { type: "register_another" };

export type InitialRegistrationFormDefaults = {
  seat_type: SeatType;
  locality_id: string | null;
  other_locality: string;
  site_id: string | null;
  outline_language: Language | null;
  second_outline_language: Language | null;
};

function initialLocality(d: InitialRegistrationFormDefaults | undefined): string {
  if (d?.locality_id) return d.locality_id;
  return d?.other_locality ? "other" : "";
}

function initialSiteId(
  d: InitialRegistrationFormDefaults | undefined,
  siteIds: readonly string[],
): string {
  if (d?.site_id) return d.site_id;
  return siteIds.length === 1 ? (siteIds[0] ?? "") : "";
}

export function initialRegistrationForm<TSummary>(init: {
  defaults: InitialRegistrationFormDefaults | undefined;
  locale: Language;
  siteIds: readonly string[];
}): RegistrationFormState<TSummary> {
  const d = init.defaults;
  return {
    fields: {
      seatType: d?.seat_type ?? "full_time",
      outline: d?.outline_language ?? init.locale,
      second: d?.second_outline_language ?? "",
      locality: initialLocality(d),
      otherLocality: d?.other_locality ?? "",
      siteId: initialSiteId(d, init.siteIds),
    },
    formKey: 0,
    actionStatus: "idle",
    recovery: "idle",
    view: { phase: "editing", fieldErrors: {} },
  };
}

// Explicit state machine for the registration/edit form: enforces cross-field
// invariants, captures the submitted receipt snapshot, and manages receipt view.
export function registrationFormReducer<TSummary>(
  state: RegistrationFormState<TSummary>,
  action: RegistrationFormAction<TSummary>,
): RegistrationFormState<TSummary> {
  switch (action.type) {
    case "set_seat_type": {
      const toClear: RegistrationFieldName[] = [];
      if (action.seatType !== "part_time") toClear.push("session_ids");
      if (action.seatType !== "shared") {
        toClear.push("partner_first_name", "partner_last_name");
      }
      const view =
        state.view.phase === "editing" && toClear.length > 0
          ? {
              phase: "editing" as const,
              fieldErrors: omitFieldErrors(state.view.fieldErrors, toClear),
            }
          : state.view;
      return {
        ...state,
        fields: { ...state.fields, seatType: action.seatType },
        view,
      };
    }
    case "set_outline":
      return {
        ...state,
        fields: {
          ...state.fields,
          outline: action.outline,
          second: action.outline === state.fields.second ? "" : state.fields.second,
        },
      };
    case "set_second":
      return {
        ...state,
        fields: {
          ...state.fields,
          second: action.second === state.fields.outline ? "" : action.second,
        },
      };
    case "set_locality": {
      const toClear: RegistrationFieldName[] =
        action.locality === "other" ? ["locality"] : ["locality", "other_locality"];
      const view =
        state.view.phase === "editing"
          ? {
              phase: "editing" as const,
              fieldErrors: omitFieldErrors(state.view.fieldErrors, toClear),
            }
          : state.view;
      return {
        ...state,
        fields: {
          ...state.fields,
          locality: action.locality,
          otherLocality: action.locality === "other" ? state.fields.otherLocality : "",
        },
        view,
      };
    }
    case "set_other_locality": {
      const view =
        state.view.phase === "editing"
          ? {
              phase: "editing" as const,
              fieldErrors: omitFieldErrors(state.view.fieldErrors, ["other_locality"]),
            }
          : state.view;
      return {
        ...state,
        fields: { ...state.fields, otherLocality: action.otherLocality },
        view,
      };
    }
    case "set_site_id": {
      const view =
        state.view.phase === "editing"
          ? {
              phase: "editing" as const,
              fieldErrors: omitFieldErrors(state.view.fieldErrors, ["site_id"]),
            }
          : state.view;
      return {
        ...state,
        fields: { ...state.fields, siteId: action.siteId },
        view,
      };
    }
    case "validation_failed":
      return state.view.phase === "editing"
        ? {
            ...state,
            actionStatus: state.actionStatus === "duplicate" ? "duplicate" : "idle",
            view: { phase: "editing", fieldErrors: action.errors },
          }
        : state;
    case "clear_field_error": {
      if (state.view.phase !== "editing") return state;
      const fieldErrors = omitFieldErrors(state.view.fieldErrors, [action.field]);
      if (fieldErrors === state.view.fieldErrors) return state;
      return { ...state, view: { phase: "editing", fieldErrors } };
    }
    case "identity_changed": {
      if (state.view.phase !== "editing" || state.actionStatus !== "duplicate") return state;
      return {
        ...state,
        actionStatus: "idle",
        recovery: "idle",
        view: {
          phase: "editing",
          fieldErrors: omitFieldErrors(state.view.fieldErrors, ["confirm_duplicate"]),
        },
      };
    }
    case "recovery_start":
      if (state.view.phase !== "editing" || state.actionStatus !== "duplicate") return state;
      return { ...state, recovery: "sending" };
    case "recovery_result":
      if (
        state.view.phase !== "editing" ||
        state.actionStatus !== "duplicate" ||
        state.recovery !== "sending"
      ) {
        return state;
      }
      return { ...state, recovery: action.status };
    case "submit_start":
      return {
        ...state,
        recovery: "idle",
        view: { phase: "submitting", pendingReceipt: action.receipt },
      };
    case "submit_result": {
      if (action.result.status === "done" && state.view.phase === "submitting") {
        return {
          ...state,
          actionStatus: "done",
          view: {
            phase: "receipt",
            calendarUrl: action.result.calendarUrl,
            receipt: state.view.pendingReceipt,
          },
        };
      }
      return {
        ...state,
        actionStatus: action.result.status,
        view: { phase: "editing", fieldErrors: {} },
      };
    }
    case "register_another":
      return {
        fields: state.fields,
        formKey: state.formKey + 1,
        actionStatus: "idle",
        recovery: "idle",
        view: { phase: "editing", fieldErrors: {} },
      };
    default:
      return action satisfies never;
  }
}
