import { Input, SimpleGrid } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { FormField } from "@/components/ui/form-field";
import { FormSection } from "@/components/ui/form-section";
import { SelectField } from "@/components/ui/select-field";

import { useRegistrationForm } from "./RegistrationFormContext";
import { TextField } from "./TextField";

export function AboutYouSection() {
  const t = useTranslations("register");
  const { state, actions, meta } = useRegistrationForm();
  const d = meta.defaults;
  let emailError: string | undefined;
  if (state.errors.email === "invalid") {
    emailError = t("validation.emailInvalid");
  } else if (state.errors.email === "required") {
    emailError = t("validation.required");
  }
  return (
    <FormSection legend={t("sectionAboutYou")}>
      <SimpleGrid columns={{ base: 1, sm: 2 }} gap="4">
        <TextField
          name="first_name"
          autoComplete="given-name"
          label={t("firstName")}
          value={d?.first_name}
          error={state.errors.first_name ? t("validation.required") : undefined}
          onChange={() => {
            actions.clearError("first_name");
            actions.onIdentityChange();
          }}
        />
        <TextField
          name="last_name"
          autoComplete="family-name"
          label={t("lastName")}
          value={d?.last_name}
          error={state.errors.last_name ? t("validation.required") : undefined}
          onChange={() => {
            actions.clearError("last_name");
            actions.onIdentityChange();
          }}
        />
        {state.seatType === "shared" && (
          <>
            <TextField
              name="partner_first_name"
              autoComplete="off"
              label={t("partnerFirstName")}
              value={d?.partner_first_name}
              disabled={meta.locked}
              error={state.errors.partner_first_name ? t("validation.required") : undefined}
              onChange={() => actions.clearError("partner_first_name")}
            />
            <TextField
              name="partner_last_name"
              autoComplete="off"
              label={t("partnerLastName")}
              value={d?.partner_last_name}
              disabled={meta.locked}
              error={state.errors.partner_last_name ? t("validation.required") : undefined}
              onChange={() => actions.clearError("partner_last_name")}
            />
          </>
        )}
        <TextField
          name="email"
          type="email"
          autoComplete="email"
          label={t("email")}
          value={d?.email}
          error={emailError}
          onChange={() => actions.clearError("email")}
        />
        <TextField
          name="phone"
          type="tel"
          autoComplete="tel"
          label={t("phone")}
          optional
          value={d?.phone}
        />
        <SelectField
          label={t("locality")}
          required
          error={state.errors.locality ? t("validation.choose") : undefined}
          field={{
            name: "locality",
            value: state.locality,
            onChange: (e) => actions.setLocality(e.currentTarget.value),
          }}
        >
          <option value="">{t("choose")}</option>
          {meta.localities.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value="other">{t("otherLocality")}</option>
        </SelectField>
        {meta.sites.length > 1 && (
          <SelectField
            label={t("site")}
            required
            error={state.errors.site_id ? t("validation.choose") : undefined}
            field={{
              name: "site_id",
              value: state.siteId,
              onChange: (e) => actions.setSiteId(e.currentTarget.value),
            }}
          >
            <option value="">{t("choose")}</option>
            {meta.sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        )}
        {state.locality === "other" && (
          <FormField
            label={t("otherLocalityLabel")}
            required
            error={state.errors.other_locality ? t("validation.required") : undefined}
          >
            <Input
              name="other_locality"
              value={state.otherLocality}
              onChange={(e) => actions.setOtherLocality(e.currentTarget.value)}
              autoComplete="address-level2"
              maxLength={100}
            />
          </FormField>
        )}
      </SimpleGrid>
      {meta.sites.length === 1 && <input type="hidden" name="site_id" value={state.siteId} />}
    </FormSection>
  );
}
