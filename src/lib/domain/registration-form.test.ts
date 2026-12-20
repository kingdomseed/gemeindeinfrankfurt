import { describe, expect, it } from "vitest";

import {
  initialRegistrationForm,
  orderedErrorFields,
  registrationFormReducer,
  validateRegistrationForm,
  type RegistrationFormState,
  type RegistrationValidationInput,
} from "./registration-form";

const fees = { trainingCents: 7000, outlineCents: 500, outlineCount: 1, waived: false };

function baseState(): RegistrationFormState<string> {
  return initialRegistrationForm({
    defaults: undefined,
    locale: "en",
    siteIds: ["site-1"],
  });
}

function validInput(
  overrides: Partial<Omit<RegistrationValidationInput, "values">> & {
    values?: Partial<RegistrationValidationInput["values"]>;
  } = {},
): RegistrationValidationInput {
  return {
    seatType: overrides.seatType ?? "full_time",
    seatLocked: overrides.seatLocked ?? false,
    hasSites: overrides.hasSites ?? true,
    requireDuplicateConfirm: overrides.requireDuplicateConfirm ?? false,
    values: {
      sessionCount: 0,
      firstName: "Test",
      lastName: "Person",
      partnerFirstName: "",
      partnerLastName: "",
      email: "test@example.com",
      locality: "loc-1",
      otherLocality: "",
      siteId: "site-1",
      confirmedAdult: true,
      acceptedRules: true,
      confirmDuplicate: false,
      ...overrides.values,
    },
  };
}

describe("registrationFormReducer", () => {
  it("auto-selects a single site and falls back to locale for outline", () => {
    const s = baseState();
    expect(s.fields).toEqual({
      seatType: "full_time",
      outline: "en",
      second: "",
      locality: "",
      otherLocality: "",
      siteId: "site-1",
    });
    expect(s.view).toEqual({ phase: "editing", fieldErrors: {} });
  });

  it("clears second outline when primary matches it, and rejects matching second", () => {
    let s = baseState();
    s = registrationFormReducer(s, { type: "set_second", second: "de" });
    expect(s.fields.second).toBe("de");
    s = registrationFormReducer(s, { type: "set_outline", outline: "de" });
    expect(s.fields.second).toBe("");
    s = registrationFormReducer(s, { type: "set_second", second: "de" });
    expect(s.fields.second).toBe("");
  });

  it("clears custom locality text when switching back to a known locality", () => {
    let s = baseState();
    s = registrationFormReducer(s, { type: "set_locality", locality: "other" });
    s = registrationFormReducer(s, { type: "set_other_locality", otherLocality: "Mainz" });
    s = registrationFormReducer(s, { type: "set_locality", locality: "loc-1" });
    expect(s.fields.locality).toBe("loc-1");
    expect(s.fields.otherLocality).toBe("");
  });

  it("clears missing-sessions error when leaving part_time and partner errors when leaving shared", () => {
    let s = registrationFormReducer(baseState(), { type: "set_seat_type", seatType: "part_time" });
    s = registrationFormReducer(s, {
      type: "validation_failed",
      errors: { session_ids: "required", email: "invalid" },
    });
    expect(s.view).toEqual({
      phase: "editing",
      fieldErrors: { session_ids: "required", email: "invalid" },
    });
    s = registrationFormReducer(s, { type: "set_seat_type", seatType: "full_time" });
    expect(s.view).toEqual({ phase: "editing", fieldErrors: { email: "invalid" } });

    s = registrationFormReducer(s, {
      type: "validation_failed",
      errors: { partner_first_name: "required", partner_last_name: "required", email: "invalid" },
    });
    s = registrationFormReducer(s, { type: "set_seat_type", seatType: "anaheim" });
    expect(s.view).toEqual({ phase: "editing", fieldErrors: { email: "invalid" } });
  });

  it("clears individual and dependent field errors as the user edits", () => {
    let s = registrationFormReducer(baseState(), {
      type: "validation_failed",
      errors: {
        first_name: "required",
        locality: "required",
        other_locality: "required",
        site_id: "required",
      },
    });
    s = registrationFormReducer(s, { type: "clear_field_error", field: "first_name" });
    expect(s.view).toEqual({
      phase: "editing",
      fieldErrors: { locality: "required", other_locality: "required", site_id: "required" },
    });
    s = registrationFormReducer(s, { type: "set_locality", locality: "loc-1" });
    expect(s.view).toEqual({ phase: "editing", fieldErrors: { site_id: "required" } });
    s = registrationFormReducer(s, { type: "set_site_id", siteId: "site-1" });
    expect(s.view).toEqual({ phase: "editing", fieldErrors: {} });
  });

  it("returns the same state when clearing an absent field error", () => {
    const s = baseState();
    const next = registrationFormReducer(s, { type: "clear_field_error", field: "email" });
    expect(next).toBe(s);
  });

  it("freezes the receipt snapshot across edits during submit and resets cleanly for another person", () => {
    let s = registrationFormReducer(baseState(), {
      type: "submit_start",
      receipt: { fees, summary: "original" },
    });
    s = registrationFormReducer(s, { type: "set_outline", outline: "ru" });
    s = registrationFormReducer(s, {
      type: "submit_result",
      result: { status: "done", calendarUrl: "/en/training/r/tok/calendar.ics" },
    });
    expect(s.view).toEqual({
      phase: "receipt",
      calendarUrl: "/en/training/r/tok/calendar.ics",
      receipt: { fees, summary: "original" },
    });

    const next = registrationFormReducer(s, { type: "register_another" });
    expect(next.formKey).toBe(1);
    expect(next.actionStatus).toBe("idle");
    expect(next.fields.outline).toBe("ru");
    expect(next.view).toEqual({ phase: "editing", fieldErrors: {} });
  });

  it("returns to editing with error/saved status when not done", () => {
    let s = registrationFormReducer(baseState(), {
      type: "submit_start",
      receipt: { fees, summary: "draft" },
    });
    s = registrationFormReducer(s, { type: "submit_result", result: { status: "duplicate" } });
    expect(s.actionStatus).toBe("duplicate");
    expect(s.view).toEqual({ phase: "editing", fieldErrors: {} });
  });

  it("tracks recovery transitions and clears duplicate state when identity changes", () => {
    let s = registrationFormReducer(baseState(), {
      type: "submit_result",
      result: { status: "duplicate" },
    });
    s = registrationFormReducer(s, { type: "recovery_start" });
    expect(s.recovery).toBe("sending");
    s = registrationFormReducer(s, { type: "recovery_result", status: "sent" });
    expect(s.recovery).toBe("sent");
    s = registrationFormReducer(s, {
      type: "validation_failed",
      errors: { confirm_duplicate: "required" },
    });
    expect(s.actionStatus).toBe("duplicate");
    s = registrationFormReducer(s, { type: "identity_changed" });
    expect(s.actionStatus).toBe("idle");
    expect(s.recovery).toBe("idle");
    expect(s.view).toEqual({ phase: "editing", fieldErrors: {} });

    const unchanged = registrationFormReducer(s, { type: "identity_changed" });
    expect(unchanged).toBe(s);
  });

  it("ignores recovery actions outside duplicate state or after submit/identity reset", () => {
    const idle = baseState();
    expect(registrationFormReducer(idle, { type: "recovery_start" })).toBe(idle);
    expect(registrationFormReducer(idle, { type: "recovery_result", status: "sent" })).toBe(idle);

    let s = registrationFormReducer(idle, {
      type: "submit_result",
      result: { status: "duplicate" },
    });
    s = registrationFormReducer(s, { type: "recovery_start" });
    const submitted = registrationFormReducer(s, {
      type: "submit_start",
      receipt: { fees, summary: "draft" },
    });
    expect(registrationFormReducer(submitted, { type: "recovery_result", status: "sent" })).toBe(
      submitted,
    );

    const renamed = registrationFormReducer(s, { type: "identity_changed" });
    expect(registrationFormReducer(renamed, { type: "recovery_result", status: "sent" })).toBe(
      renamed,
    );
  });

  it("clears stale non-duplicate actionStatus on validation_failed", () => {
    let s = registrationFormReducer(baseState(), {
      type: "submit_result",
      result: { status: "error" },
    });
    expect(s.actionStatus).toBe("error");
    s = registrationFormReducer(s, {
      type: "validation_failed",
      errors: { first_name: "required" },
    });
    expect(s.actionStatus).toBe("idle");
    expect(s.view).toEqual({ phase: "editing", fieldErrors: { first_name: "required" } });
  });
});

describe("validateRegistrationForm", () => {
  it("accepts a valid anaheim registration with zero sessions", () => {
    expect(validateRegistrationForm(validInput({ seatType: "anaheim" }))).toEqual({});
  });

  it("requires site_id for anaheim only when the training has sites", () => {
    expect(
      validateRegistrationForm(
        validInput({ seatType: "anaheim", hasSites: true, values: { siteId: "  " } }),
      ),
    ).toEqual({ site_id: "required" });
    expect(
      validateRegistrationForm(
        validInput({ seatType: "anaheim", hasSites: false, values: { siteId: "" } }),
      ),
    ).toEqual({});
  });

  it("requires at least one session for unlocked part_time seats", () => {
    expect(
      validateRegistrationForm(validInput({ seatType: "part_time", values: { sessionCount: 0 } })),
    ).toEqual({ session_ids: "required" });
    expect(
      validateRegistrationForm(
        validInput({ seatType: "part_time", seatLocked: true, values: { sessionCount: 0 } }),
      ),
    ).toEqual({});
  });

  it("requires partner names for unlocked shared seats", () => {
    expect(
      validateRegistrationForm(
        validInput({ seatType: "shared", values: { partnerFirstName: " ", partnerLastName: "" } }),
      ),
    ).toEqual({ partner_first_name: "required", partner_last_name: "required" });
    expect(
      validateRegistrationForm(
        validInput({
          seatType: "shared",
          seatLocked: true,
          values: { partnerFirstName: "", partnerLastName: "" },
        }),
      ),
    ).toEqual({});
  });

  it("validates whitespace-only text and email formats", () => {
    expect(
      validateRegistrationForm(validInput({ values: { firstName: "   ", lastName: "\t" } })),
    ).toEqual({ first_name: "required", last_name: "required" });
    expect(validateRegistrationForm(validInput({ values: { email: "  " } }))).toEqual({
      email: "required",
    });
    expect(validateRegistrationForm(validInput({ values: { email: "name@invalid" } }))).toEqual({
      email: "invalid",
    });
    expect(
      validateRegistrationForm(validInput({ values: { email: " Test@Example.COM " } })),
    ).toEqual({});
  });

  it("requires other_locality when locality is other", () => {
    expect(
      validateRegistrationForm(validInput({ values: { locality: "other", otherLocality: "   " } })),
    ).toEqual({ other_locality: "required" });
    expect(
      validateRegistrationForm(
        validInput({ values: { locality: "other", otherLocality: "Mainz" } }),
      ),
    ).toEqual({});
  });

  it("checks confirmation checkboxes and duplicate confirmation only when required", () => {
    expect(
      validateRegistrationForm(
        validInput({
          requireDuplicateConfirm: false,
          values: { confirmedAdult: false, acceptedRules: false, confirmDuplicate: false },
        }),
      ),
    ).toEqual({ confirmed_adult: "required", accepted_rules: "required" });
    expect(
      validateRegistrationForm(
        validInput({
          requireDuplicateConfirm: true,
          values: { confirmedAdult: true, acceptedRules: true, confirmDuplicate: false },
        }),
      ),
    ).toEqual({ confirm_duplicate: "required" });
  });

  it("orders errors in form order", () => {
    const fields = orderedErrorFields({
      accepted_rules: "required",
      site_id: "required",
      session_ids: "required",
      email: "invalid",
    });
    expect(fields).toEqual(["session_ids", "email", "site_id", "accepted_rules"]);
  });
});
