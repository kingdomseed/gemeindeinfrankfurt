import { List, Stack, Text } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { CheckboxChoice } from "@/components/ui/choice";
import { FormSection } from "@/components/ui/form-section";

import { useRegistrationForm } from "./RegistrationFormContext";

const attendRules = ["seat", "nameTag", "absences", "testing", "leaving"] as const;

// The attendance and training-material rules, word for word from the
// training's rules, and the two confirmations Lebensstrom requires.
export function ConfirmRules(props: {
  confirmed: boolean;
  errors?: {
    confirmedAdult?: string | undefined;
    acceptedRules?: string | undefined;
  };
  onChangeAdult?: (() => void) | undefined;
  onChangeRules?: (() => void) | undefined;
}) {
  const t = useTranslations("register");
  const adultError = props.errors?.confirmedAdult;
  const rulesError = props.errors?.acceptedRules;
  return (
    <FormSection legend={t("sectionConfirm")}>
      <Card>
        <Text fontWeight="medium">{t("rulesIntro")}</Text>
        <List.Root ps="5" gap="2">
          {attendRules.map((key) => (
            <List.Item key={key}>{t(`attendRules.${key}`)}</List.Item>
          ))}
        </List.Root>
        <Text fontWeight="medium" mt="2">
          {t("materialsTitle")}
        </Text>
        <List.Root ps="5" gap="2">
          <List.Item>{t("materialsRule")}</List.Item>
          <List.Item>{t("copiesRule")}</List.Item>
        </List.Root>
      </Card>
      <Stack gap="1">
        <CheckboxChoice
          name="confirmed_adult"
          required
          defaultChecked={props.confirmed}
          invalid={Boolean(adultError)}
          describedBy={adultError ? "confirmed-adult-error" : undefined}
          {...(props.onChangeAdult && { onCheckedChange: props.onChangeAdult })}
        >
          {t("confirmAdult")}
          <Text as="span" display="block" mt="0.5" fontSize="sm" color="fg.muted">
            {t("confirmAdultHelp")}
          </Text>
        </CheckboxChoice>
        {adultError && (
          <Text id="confirmed-adult-error" fontSize="sm" color="fg.error" ps="8">
            {adultError}
          </Text>
        )}
        <CheckboxChoice
          name="accepted_rules"
          required
          defaultChecked={props.confirmed}
          invalid={Boolean(rulesError)}
          describedBy={rulesError ? "accepted-rules-error" : undefined}
          {...(props.onChangeRules && { onCheckedChange: props.onChangeRules })}
        >
          {t("acceptRules")}
        </CheckboxChoice>
        {rulesError && (
          <Text id="accepted-rules-error" fontSize="sm" color="fg.error" ps="8">
            {rulesError}
          </Text>
        )}
      </Stack>
    </FormSection>
  );
}

export function ConfirmSection() {
  const t = useTranslations("register");
  const { state, actions, meta } = useRegistrationForm();
  // A stored registration has already confirmed both.
  const confirmed = Boolean(meta.defaults);
  return (
    <ConfirmRules
      confirmed={confirmed}
      errors={{
        confirmedAdult: state.errors.confirmed_adult ? t("validation.confirmRequired") : undefined,
        acceptedRules: state.errors.accepted_rules ? t("validation.confirmRequired") : undefined,
      }}
      onChangeAdult={() => actions.clearError("confirmed_adult")}
      onChangeRules={() => actions.clearError("accepted_rules")}
    />
  );
}
