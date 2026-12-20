"use client";

import { chakra } from "@chakra-ui/react";
import { useLocale, useTranslations } from "next-intl";
import { useReducer, useRef, useTransition, type SyntheticEvent } from "react";

import { computeFees } from "@/lib/domain/fees";
import {
  initialRegistrationForm,
  orderedErrorFields,
  registrationFormReducer,
  validateRegistrationForm,
  type RegistrationFieldErrors,
  type RegistrationFieldName,
} from "@/lib/domain/registration-form";
import {
  isLanguage,
  picksSessions,
  type LocalityOption,
  type SeatType,
  type SiteOption,
} from "@/lib/domain/types";

import { AboutYouSection } from "./AboutYouSection";
import { ConfirmSection } from "./ConfirmSection";
import { LanguagesSection } from "./LanguagesSection";
import { Receipt } from "./Receipt";
import { RegistrationFormContext } from "./RegistrationFormContext";
import { SeatSection } from "./SeatSection";
import { SessionsSection } from "./SessionsSection";
import { SubmitArea } from "./SubmitArea";
import type {
  ActionState,
  ActionStatus,
  PaymentDetails,
  RecoveryState,
  RegistrationDefaults,
  SessionOption,
  SubmittedSummary,
} from "./types";

type Props = {
  sessions: SessionOption[];
  localities: LocalityOption[];
  sites: SiteOption[];
  prices: { feeCents: number; outlinePriceCents: number };
  payment: PaymentDetails;
  defaults?: RegistrationDefaults;
  version?: string;
  seatLocked?: boolean;
  submitLabel: string;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  onSendEditLink?: (form: FormData) => Promise<RecoveryState>;
  // Text shown after a submit, for each status this form's action can answer.
  messages: Partial<Record<ActionStatus, string>>;
};

// The registration form on both the register and the edit page. It owns the
// form state machine and shares it with the sections through RegistrationFormContext.
export function RegistrationForm(props: Props) {
  const locale = useLocale();
  const t = useTranslations("register");
  const d = props.defaults;

  const [state, dispatch] = useReducer(registrationFormReducer<SubmittedSummary>, undefined, () =>
    initialRegistrationForm<SubmittedSummary>({
      defaults: d,
      locale,
      siteIds: props.sites.map((s) => s.id),
    }),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [transitionPending, startTransition] = useTransition();
  const [recoveryPending, startRecoveryTransition] = useTransition();

  const { seatType, outline, second } = state.fields;
  const anaheim = seatType === "anaheim";
  const fees = computeFees(
    {
      seatType,
      outlineLanguage: anaheim ? null : outline,
      secondOutlineLanguage: anaheim ? null : second || null,
    },
    props.prices,
  );
  const pending = state.view.phase === "submitting" || transitionPending;

  // Submitting through a transition (instead of <form action>) keeps what the
  // person typed when the server answers with an error: React would otherwise
  // reset every uncontrolled field and the seat radio after the action.
  // Custom validation replaces native bubbles, which can fail silently on iOS Safari.
  function onSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const errors = validateRegistrationForm({
      seatType,
      seatLocked: Boolean(props.seatLocked),
      hasSites: props.sites.length > 0,
      requireDuplicateConfirm: state.actionStatus === "duplicate",
      values: {
        sessionCount: form.getAll("session_ids").length,
        firstName: readText(form, "first_name"),
        lastName: readText(form, "last_name"),
        partnerFirstName: readText(form, "partner_first_name"),
        partnerLastName: readText(form, "partner_last_name"),
        email: readText(form, "email"),
        locality: readText(form, "locality"),
        otherLocality: readText(form, "other_locality"),
        siteId: readText(form, "site_id"),
        confirmedAdult: form.get("confirmed_adult") === "on",
        acceptedRules: form.get("accepted_rules") === "on",
        confirmDuplicate: form.get("confirm_duplicate") === "on",
      },
    });
    const invalidFields = orderedErrorFields(errors);
    const firstInvalid = invalidFields[0];
    if (firstInvalid) {
      dispatch({ type: "validation_failed", errors });
      focusInvalidField(e.currentTarget, firstInvalid);
      return;
    }
    dispatch({
      type: "submit_start",
      receipt: {
        fees,
        summary: summarize(form, seatType, props.localities, props.sites),
      },
    });
    startTransition(async () => {
      try {
        const result = await props.action({ status: "idle" }, form);
        dispatch({ type: "submit_result", result });
      } catch {
        dispatch({ type: "submit_result", result: { status: "error" } });
      }
    });
  }

  if (state.view.phase === "receipt") {
    return (
      <Receipt
        fees={state.view.receipt.fees}
        summary={state.view.receipt.summary}
        sessionCount={props.sessions.length}
        payment={props.payment}
        calendarUrl={state.view.calendarUrl}
        onRegisterAnother={() => dispatch({ type: "register_another" })}
      />
    );
  }

  const fieldErrors: RegistrationFieldErrors =
    state.view.phase === "editing" ? state.view.fieldErrors : {};
  const invalidFields = orderedErrorFields(fieldErrors);
  const validationSummary =
    !pending && invalidFields.length > 0
      ? t("validation.summary", {
          fields: invalidFields.map((field) => fieldLabel(field)).join(", "),
        })
      : undefined;

  function fieldLabel(field: RegistrationFieldName): string {
    switch (field) {
      case "session_ids":
        return t("sessions");
      case "first_name":
        return t("firstName");
      case "last_name":
        return t("lastName");
      case "partner_first_name":
        return t("partnerFirstName");
      case "partner_last_name":
        return t("partnerLastName");
      case "email":
        return t("email");
      case "locality":
        return t("locality");
      case "other_locality":
        return t("otherLocalityLabel");
      case "site_id":
        return t("site");
      case "confirmed_adult":
        return t("confirmAdult");
      case "accepted_rules":
        return t("acceptRules");
      case "confirm_duplicate":
        return t("registerAnyway");
      default:
        return field satisfies never;
    }
  }

  function handleRequestEditLink() {
    const send = props.onSendEditLink;
    const formEl = formRef.current;
    if (
      !send ||
      !formEl ||
      recoveryPending ||
      pending ||
      state.recovery === "sending" ||
      state.recovery === "sent"
    ) {
      return;
    }
    const current = new FormData(formEl);
    const payload = new FormData();
    payload.set("first_name", readText(current, "first_name"));
    payload.set("last_name", readText(current, "last_name"));
    payload.set("email", readText(current, "email"));
    dispatch({ type: "recovery_start" });
    startRecoveryTransition(async () => {
      try {
        const result = await send(payload);
        dispatch({
          type: "recovery_result",
          status: result.status === "idle" ? "error" : result.status,
        });
      } catch {
        dispatch({ type: "recovery_result", status: "error" });
      }
    });
  }

  return (
    <RegistrationFormContext
      value={{
        state: { ...state.fields, errors: fieldErrors },
        actions: {
          setSeatType: (next) => dispatch({ type: "set_seat_type", seatType: next }),
          setOutline: (next) => dispatch({ type: "set_outline", outline: next }),
          setSecond: (next) => dispatch({ type: "set_second", second: next }),
          setLocality: (next) => dispatch({ type: "set_locality", locality: next }),
          setOtherLocality: (next) => dispatch({ type: "set_other_locality", otherLocality: next }),
          setSiteId: (next) => dispatch({ type: "set_site_id", siteId: next }),
          clearError: (field) => dispatch({ type: "clear_field_error", field }),
          onIdentityChange: () => dispatch({ type: "identity_changed" }),
        },
        meta: {
          defaults: d,
          locked: Boolean(props.seatLocked),
          feeCents: props.prices.feeCents,
          localities: props.localities,
          sites: props.sites,
        },
      }}
    >
      <chakra.form
        key={state.formKey}
        ref={formRef}
        noValidate
        onSubmit={onSubmit}
        display="flex"
        flexDirection="column"
        gap="10"
      >
        {props.version && <input type="hidden" name="version" value={props.version} />}
        <SeatSection />
        {picksSessions(seatType) && (
          <SessionsSection
            sessions={props.sessions}
            missing={Boolean(fieldErrors.session_ids)}
            onPick={() => dispatch({ type: "clear_field_error", field: "session_ids" })}
          />
        )}
        <AboutYouSection />
        <LanguagesSection />
        <ConfirmSection />
        <SubmitArea
          status={state.actionStatus}
          // Hidden while sending, so each answer mounts afresh and takes focus.
          message={pending ? undefined : props.messages[state.actionStatus]}
          validationSummary={validationSummary}
          duplicateError={
            fieldErrors.confirm_duplicate ? t("validation.confirmRequired") : undefined
          }
          onConfirmDuplicateChange={() =>
            dispatch({ type: "clear_field_error", field: "confirm_duplicate" })
          }
          recoveryStatus={recoveryPending ? "sending" : state.recovery}
          onRequestEditLink={props.onSendEditLink ? handleRequestEditLink : undefined}
          pending={pending}
          label={props.submitLabel}
        />
      </chakra.form>
    </RegistrationFormContext>
  );
}

function readText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function focusInvalidField(formEl: HTMLFormElement, field: RegistrationFieldName) {
  const el = formEl.querySelector<HTMLElement>(`[name="${field}"]`);
  if (!el) return;
  let scrollTarget: HTMLElement = el;
  if (field === "session_ids") {
    scrollTarget = el.closest("fieldset") ?? el;
  } else if (
    field === "confirmed_adult" ||
    field === "accepted_rules" ||
    field === "confirm_duplicate"
  ) {
    scrollTarget = el.closest("label") ?? el;
  }
  scrollTarget.scrollIntoView({
    behavior: "smooth",
    block: field === "session_ids" ? "start" : "center",
  });
  el.focus({ preventScroll: true });
}

function summarize(
  form: FormData,
  seatType: SeatType,
  localities: readonly LocalityOption[],
  sites: readonly SiteOption[],
): SubmittedSummary {
  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const language = (name: string) => {
    const v = text(name);
    return isLanguage(v) ? v : null;
  };
  const rawLocality = text("locality");
  const locality =
    rawLocality === "other"
      ? text("other_locality") || null
      : (localities.find((l) => l.id === rawLocality)?.name ?? null);
  const siteId = text("site_id");
  const site = sites.find((s) => s.id === siteId)?.name ?? null;
  const partner =
    seatType === "shared" ? ` + ${text("partner_first_name")} ${text("partner_last_name")}` : "";
  return {
    name: `${text("first_name")} ${text("last_name")}${partner}`,
    email: text("email"),
    locality,
    site,
    seatType,
    chosenSessions: picksSessions(seatType) ? form.getAll("session_ids").length : null,
    groupLanguage: language("group_language") ?? "de",
    outlineLanguage: language("outline_language"),
    secondOutlineLanguage: language("second_outline_language"),
  };
}
