import { Button, Stack } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { Notice } from "@/components/ui/notice";
import type { RecoveryPhase } from "@/lib/domain/registration-form";

const recoveryNotices = {
  sent: { tone: "success", announce: "status", key: "editLinkSent" },
  cooldown: { tone: "neutral", announce: "status", key: "editLinkCooldown" },
  error: { tone: "warning", announce: "alert", key: "editLinkError" },
} as const;

export function RecoveryLinkControl(props: {
  status: RecoveryPhase | undefined;
  onRequest: () => void;
}) {
  const t = useTranslations("register");
  const status = props.status ?? "idle";
  const sending = status === "sending";
  const notice = status === "idle" || status === "sending" ? null : recoveryNotices[status];
  return (
    <Stack gap="2" align="flex-start">
      <Button
        type="button"
        variant="outline"
        onClick={props.onRequest}
        disabled={sending || status === "sent"}
        cursor={sending ? "wait" : undefined}
      >
        {sending ? t("sending") : t("sendEditLink")}
      </Button>
      {notice && (
        <Notice tone={notice.tone} announce={notice.announce} focus>
          {t(notice.key)}
        </Notice>
      )}
    </Stack>
  );
}
