"use client";

import {
  Box,
  Button,
  chakra,
  Flex,
  Heading,
  HStack,
  NativeSelect,
  SimpleGrid,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useFormatter, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import { CheckboxChoice, RadioChoices } from "@/components/ui/choice";
import { FormField } from "@/components/ui/form-field";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import type { MergeableRegistration } from "@/lib/coordinator";
import { displayLocality } from "@/lib/domain/locality";

import { displayName } from "./display";
import type { MergeState } from "./types";

export type MergeAction = (prev: MergeState, form: FormData) => Promise<MergeState>;

function defaultKeepSide(
  current: MergeableRegistration,
  other: MergeableRegistration,
): "current" | "other" {
  return Date.parse(other.created_at) > Date.parse(current.created_at) ? "other" : "current";
}

function CompareRow(props: { label: string; value: string }) {
  return (
    <Box fontSize="sm">
      <Text as="span" color="fg.muted">
        {props.label}:{" "}
      </Text>
      <Text as="span" overflowWrap="anywhere">
        {props.value}
      </Text>
    </Box>
  );
}

function paymentSummary(
  r: MergeableRegistration,
  tc: ReturnType<typeof useTranslations<"coordinator">>,
): string {
  const parts: string[] = [];
  if (r.waiver) {
    parts.push(r.waiver === "anaheim" ? tc("waivedAnaheim") : tc("waivedHardship"));
  } else if (r.seat_type === "anaheim") {
    parts.push(tc("seatShort.anaheim"));
  } else {
    parts.push(`${tc("donation")}: ${r.fee_paid ? tc("paid") : tc("notPaid")}`);
  }
  if (r.outline_language) {
    parts.push(`${tc("outlines")}: ${r.outline_paid ? tc("paid") : tc("notPaid")}`);
  }
  return parts.join(" · ");
}

function MergeCandidateCard(props: {
  side: "current" | "other";
  registration: MergeableRegistration;
  isNewer: boolean;
  keeping: boolean;
}) {
  const t = useTranslations("coordinator.merge");
  const tc = useTranslations("coordinator");
  const tl = useTranslations("common.languages");
  const format = useFormatter();

  const r = props.registration;
  const place = [displayLocality(r), r.training_sites?.name].filter(Boolean).join(" · ") || "—";
  const showSessions = r.seat_type === "part_time" || r.seat_type === "anaheim";
  const seat = `${tc(`seatShort.${r.seat_type}`)}${
    showSessions ? ` (${r.registration_sessions.length})` : ""
  }`;
  const outlines = [
    r.outline_language ? tl(r.outline_language) : "—",
    r.second_outline_language ? tl(r.second_outline_language) : null,
  ]
    .filter(Boolean)
    .join(" + ");

  return (
    <Stack
      gap="2"
      p="4"
      rounded="lg"
      borderWidth="1px"
      borderColor={props.keeping ? "border.emphasized" : "border"}
      bg="bg"
    >
      <HStack justify="space-between" wrap="wrap" gap="2">
        <Text fontWeight="semibold" fontSize="sm">
          {props.side === "current" ? t("thisRegistration") : t("otherRegistration")}{" "}
          <Text as="span" fontWeight="normal" color="fg.muted">
            ({props.isNewer ? t("newer") : t("older")})
          </Text>
        </Text>
        <StatusTag tone={props.keeping ? "brand" : "neutral"}>
          {props.keeping ? t("willKeep") : t("willRemove")}
        </StatusTag>
      </HStack>
      <CompareRow label={t("nameLabel")} value={displayName(r)} />
      <CompareRow label={t("emailLabel")} value={r.email} />
      <CompareRow
        label={t("registeredAtLabel")}
        value={format.dateTime(new Date(r.created_at), {
          dateStyle: "medium",
          timeStyle: "short",
        })}
      />
      <CompareRow label={t("seatLabel")} value={seat} />
      <CompareRow label={t("placeLabel")} value={place} />
      <CompareRow label={t("languagesLabel")} value={`${tl(r.group_language)} / ${outlines}`} />
      <CompareRow label={t("paymentLabel")} value={paymentSummary(r, tc)} />
      <CompareRow label={t("phoneLabel")} value={r.phone || "—"} />
      <CompareRow label={t("commentsLabel")} value={r.comments || "—"} />
    </Stack>
  );
}

function MergeCandidateSelect(props: {
  selectedId: string;
  suggested: readonly MergeableRegistration[];
  others: readonly MergeableRegistration[];
  disabled: boolean;
  onSelect: (nextId: string) => void;
}) {
  const t = useTranslations("coordinator.merge");
  const format = useFormatter();

  function optionLabel(r: MergeableRegistration) {
    const when = format.dateTime(new Date(r.created_at), {
      dateStyle: "short",
      timeStyle: "short",
    });
    return `${displayName(r)} · ${r.email} · ${when}`;
  }

  return (
    <FormField label={t("pickOther")}>
      <NativeSelect.Root disabled={props.disabled}>
        <NativeSelect.Field
          value={props.selectedId}
          onChange={(e) => props.onSelect(e.currentTarget.value)}
        >
          {props.suggested.length > 0 && (
            <optgroup label={t("groupSuggested")}>
              {props.suggested.map((r) => (
                <option key={r.id} value={r.id}>
                  {optionLabel(r)}
                </option>
              ))}
            </optgroup>
          )}
          {props.others.length > 0 && (
            <optgroup label={t("groupOthers")}>
              {props.others.map((r) => (
                <option key={r.id} value={r.id}>
                  {optionLabel(r)}
                </option>
              ))}
            </optgroup>
          )}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
    </FormField>
  );
}

function MergeSubmitButtons(props: {
  confirming: boolean;
  pending: boolean;
  onConfirm: () => void;
  onCancelConfirm: () => void;
  onClose?: (() => void) | undefined;
}) {
  const t = useTranslations("coordinator.merge");

  if (props.confirming) {
    return (
      <Flex wrap="wrap" gap="3">
        <Button type="submit" colorPalette="brand" px="6" loading={props.pending}>
          {t("confirmMerge")}
        </Button>
        <Button
          type="button"
          variant="outline"
          color="fg"
          disabled={props.pending}
          onClick={props.onCancelConfirm}
        >
          {t("keepBoth")}
        </Button>
      </Flex>
    );
  }

  return (
    <Flex wrap="wrap" gap="3">
      <Button
        type="button"
        variant="outline"
        color="fg"
        disabled={props.pending}
        onClick={props.onConfirm}
      >
        {t("mergeButton")}
      </Button>
      {props.onClose && (
        <Button
          type="button"
          variant="ghost"
          color="fg.muted"
          disabled={props.pending}
          onClick={props.onClose}
        >
          {t("closeButton")}
        </Button>
      )}
    </Flex>
  );
}

function MergeResultNotices(props: { status: MergeState["status"] }) {
  const t = useTranslations("coordinator.merge");
  if (props.status === "merged") {
    return (
      <Notice tone="success" announce="status">
        {t("mergedNotice")}
      </Notice>
    );
  }
  if (props.status === "error") {
    return (
      <Notice tone="warning" announce="alert">
        {t("mergeError")}
      </Notice>
    );
  }
  return null;
}

function CollapsedMergeSection(props: { onOpen: () => void }) {
  const t = useTranslations("coordinator.merge");
  return (
    <Stack
      as="section"
      aria-labelledby="merge-heading"
      borderTopWidth="1px"
      pt="6"
      gap="3"
      align="flex-start"
    >
      <Heading as="h2" id="merge-heading" size="xl">
        {t("title")}
      </Heading>
      <Text color="fg.muted">{t("secondaryLead")}</Text>
      <Button variant="outline" color="fg" onClick={props.onOpen}>
        {t("openButton")}
      </Button>
    </Stack>
  );
}

function MergeForm(props: {
  current: MergeableRegistration;
  selectedOther: MergeableRegistration;
  isCurrentNewer: boolean;
  keep: "current" | "other";
  confirming: boolean;
  pending: boolean;
  status: MergeState["status"];
  formAction: (payload: FormData) => void;
  onKeepChange: (value: "current" | "other") => void;
  onConfirm: () => void;
  onCancelConfirm: () => void;
  onClose?: (() => void) | undefined;
}) {
  const t = useTranslations("coordinator.merge");
  const currentAge = props.isCurrentNewer ? t("newer") : t("older");
  const otherAge = props.isCurrentNewer ? t("older") : t("newer");

  return (
    <chakra.form action={props.formAction} display="flex" flexDirection="column" gap="4">
      <input type="hidden" name="otherId" value={props.selectedOther.id} />

      <RadioChoices
        name="keep"
        value={props.keep}
        disabled={props.pending}
        onChange={props.onKeepChange}
        options={[
          {
            value: "current",
            label: t("keepThis", { name: displayName(props.current), age: currentAge }),
            description: t("keepDescription"),
          },
          {
            value: "other",
            label: t("keepOther", { name: displayName(props.selectedOther), age: otherAge }),
          },
        ]}
      />

      <CheckboxChoice name="send_edit_link" disabled={props.pending}>
        {t("sendEditLink")}
      </CheckboxChoice>

      <MergeResultNotices status={props.status} />

      <MergeSubmitButtons
        confirming={props.confirming}
        pending={props.pending}
        onConfirm={props.onConfirm}
        onCancelConfirm={props.onCancelConfirm}
        onClose={props.onClose}
      />
    </chakra.form>
  );
}

// Side-by-side comparison and atomic merge for duplicate registrations without
// sending any cancellation email to the registrant.
export function MergeDuplicatePanel(props: {
  current: MergeableRegistration;
  suggested: readonly MergeableRegistration[];
  others: readonly MergeableRegistration[];
  placement: "prominent" | "secondary";
  action: MergeAction;
}) {
  const t = useTranslations("coordinator.merge");

  const allCandidates = [...props.suggested, ...props.others];
  const [open, setOpen] = useState(props.placement === "prominent");
  const [selectedOtherId, setSelectedOtherId] = useState(allCandidates[0]?.id ?? "");
  const selectedOther = allCandidates.find((c) => c.id === selectedOtherId) ?? allCandidates[0];
  const [keep, setKeep] = useState<"current" | "other">(() =>
    selectedOther ? defaultKeepSide(props.current, selectedOther) : "current",
  );
  const [confirming, setConfirming] = useState(false);
  const [state, formAction, pending] = useActionState<MergeState, FormData>(
    async (prev, form) => {
      const result = await props.action(prev, form);
      if (result.status === "merged") setConfirming(false);
      return result;
    },
    { status: "idle" },
  );

  if (!selectedOther) {
    return <MergeResultNotices status={state.status} />;
  }

  if (props.placement === "secondary" && !open) {
    return <CollapsedMergeSection onOpen={() => setOpen(true)} />;
  }

  const isCurrentNewer =
    Date.parse(props.current.created_at) >= Date.parse(selectedOther.created_at);
  const bothPaid =
    (props.current.fee_paid && selectedOther.fee_paid) ||
    (props.current.outline_paid && selectedOther.outline_paid);
  const isProminent = props.placement === "prominent";

  return (
    <Box as="section" aria-labelledby="merge-heading">
      <Panel tone={isProminent ? "brand" : "neutral"} gap="4">
        <Stack gap="1">
          <Heading as="h2" id="merge-heading" size="xl">
            {t("title")}
          </Heading>
          <Text fontSize="sm">{isProminent ? t("prominentLead") : t("secondaryLead")}</Text>
          <Text fontSize="sm" color="fg.muted">
            {t("preserveNote")}
          </Text>
        </Stack>

        <MergeCandidateSelect
          selectedId={selectedOther.id}
          suggested={props.suggested}
          others={props.others}
          disabled={pending}
          onSelect={(nextId) => {
            setSelectedOtherId(nextId);
            const nextOther = allCandidates.find((c) => c.id === nextId);
            if (nextOther) setKeep(defaultKeepSide(props.current, nextOther));
            setConfirming(false);
          }}
        />

        <SimpleGrid columns={{ base: 1, md: 2 }} gap="4">
          <MergeCandidateCard
            side="current"
            registration={props.current}
            isNewer={isCurrentNewer}
            keeping={keep === "current"}
          />
          <MergeCandidateCard
            side="other"
            registration={selectedOther}
            isNewer={!isCurrentNewer}
            keeping={keep === "other"}
          />
        </SimpleGrid>

        {bothPaid && <Notice tone="warning">{t("bothPaidWarning")}</Notice>}

        <MergeForm
          current={props.current}
          selectedOther={selectedOther}
          isCurrentNewer={isCurrentNewer}
          keep={keep}
          confirming={confirming}
          pending={pending}
          status={state.status}
          formAction={formAction}
          onKeepChange={(value) => {
            setKeep(value);
            setConfirming(false);
          }}
          onConfirm={() => setConfirming(true)}
          onCancelConfirm={() => setConfirming(false)}
          onClose={isProminent ? undefined : () => setOpen(false)}
        />
      </Panel>
    </Box>
  );
}
