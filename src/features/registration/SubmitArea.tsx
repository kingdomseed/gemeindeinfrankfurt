import { Button, Stack, Text } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { CheckboxChoice } from "@/components/ui/choice";
import { Notice } from "@/components/ui/notice";
import type { RecoveryPhase } from "@/lib/domain/registration-form";

import { RecoveryLinkControl } from "./RecoveryLinkControl";
import type { ActionStatus } from "./types";

// The answer to the last submit, next to the button where the person is looking.
export function SubmitArea(props: {
  status: ActionStatus;
  message: string | undefined;
  validationSummary?: string | undefined;
  duplicateError?: string | undefined;
  onConfirmDuplicateChange?: (() => void) | undefined;
  recoveryStatus?: RecoveryPhase | undefined;
  onRequestEditLink?: (() => void) | undefined;
  pending: boolean;
  label: string;
}) {
  const t = useTranslations("register");
  const success = props.status === "done" || props.status === "saved";
  return (
    <Stack gap="4" align="flex-start">
      {props.message && (
        <Notice
          tone={success ? "success" : "warning"}
          announce={success ? "status" : "alert"}
          focus
        >
          {props.message}
        </Notice>
      )}
      {props.status === "duplicate" && (
        <Stack gap="3" align="flex-start">
          {props.onRequestEditLink && (
            <RecoveryLinkControl
              status={props.recoveryStatus}
              onRequest={props.onRequestEditLink}
            />
          )}
          <Stack gap="1">
            <CheckboxChoice
              name="confirm_duplicate"
              required
              invalid={Boolean(props.duplicateError)}
              describedBy={props.duplicateError ? "confirm-duplicate-error" : undefined}
              {...(props.onConfirmDuplicateChange && {
                onCheckedChange: props.onConfirmDuplicateChange,
              })}
            >
              {t("registerAnyway")}
            </CheckboxChoice>
            {props.duplicateError && (
              <Text id="confirm-duplicate-error" fontSize="sm" color="fg.error" ps="8">
                {props.duplicateError}
              </Text>
            )}
          </Stack>
        </Stack>
      )}
      {props.validationSummary && (
        <Notice tone="warning" announce="alert">
          {props.validationSummary}
        </Notice>
      )}
      <Button
        type="submit"
        px="6"
        disabled={props.pending}
        cursor={props.pending ? "wait" : undefined}
      >
        {props.pending ? t("sending") : props.label}
      </Button>
    </Stack>
  );
}
