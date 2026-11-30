"use client";

import {
  Box,
  Button,
  chakra,
  Flex,
  Input,
  Link,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Link as LocaleLink } from "@/i18n/navigation";
import {
  filterAvailableAvCandidates,
  type AvAssignedPerson,
  type AvCandidateGroups,
} from "@/lib/domain/av";

import { detailHref } from "./display";

export type AvSlotActions = {
  assign: (form: FormData) => Promise<void>;
  addUnregistered: (form: FormData) => Promise<void>;
  remove: (form: FormData) => Promise<void>;
};

// Interactive cell for one (message, station) slot on the AV schedule: shows
// assigned serving ones and, for Admins, candidate picker + inline quick-add.
export function AvAssignmentCell(props: {
  sessionId: string;
  stationId: string;
  slotLabel: string;
  assigned: readonly AvAssignedPerson[];
  candidates: AvCandidateGroups;
  canViewRegistrations: boolean;
  manage: AvSlotActions | null;
}) {
  const t = useTranslations("coordinator.av");
  const ts = useTranslations("coordinator.services");
  const [addingInline, setAddingInline] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addingInline) inputRef.current?.focus();
  }, [addingInline]);

  const available = filterAvailableAvCandidates(props.candidates, props.assigned);
  const chipKey = props.assigned.map((p) => `${p.servingOneId}:${p.name}`).join("|");
  const { manage } = props;

  if (props.assigned.length === 0 && !manage) {
    return (
      <Text fontSize="xs" color="fg.muted">
        —
      </Text>
    );
  }

  return (
    <Stack gap="1.5" minW="0">
      {props.assigned.length > 0 && (
        <Flex wrap="wrap" gap="1">
          {props.assigned.map((person) => {
            const unlinked = person.registrationId === null;
            return (
              <Flex
                key={person.servingOneId}
                align="center"
                gap="1"
                ps="2"
                pe={manage ? "0.5" : "2"}
                py="0.5"
                rounded="md"
                borderWidth="1px"
                borderStyle={unlinked ? "dashed" : "solid"}
                bg="bg.subtle"
                fontSize="xs"
                maxW="full"
              >
                {person.registrationId !== null && props.canViewRegistrations ? (
                  <Link
                    asChild
                    color="fg"
                    textDecoration="underline"
                    textDecorationColor="border.emphasized"
                    overflowWrap="anywhere"
                    _hover={{ textDecorationColor: "currentColor" }}
                  >
                    <LocaleLink href={detailHref(person.registrationId)}>{person.name}</LocaleLink>
                  </Link>
                ) : (
                  <Text as="span" overflowWrap="anywhere">
                    {person.name}
                  </Text>
                )}
                {unlinked && (
                  <Text as="span" color="fg.muted" ms="0.5">
                    ({ts("notRegisteredBadge")})
                  </Text>
                )}
                {manage && (
                  <chakra.form action={manage.remove} _print={{ display: "none" }}>
                    <input type="hidden" name="sessionId" value={props.sessionId} />
                    <input type="hidden" name="stationId" value={props.stationId} />
                    <input type="hidden" name="servingOneId" value={person.servingOneId} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="xs"
                      minW="6"
                      minH="6"
                      px="1"
                      color="fg.muted"
                      aria-label={t("removePersonFromSlot", {
                        person: person.name,
                        slot: props.slotLabel,
                      })}
                    >
                      ×
                    </Button>
                  </chakra.form>
                )}
              </Flex>
            );
          })}
        </Flex>
      )}

      {manage && (
        <Box _print={{ display: "none" }}>
          <form action={manage.assign} key={chipKey}>
            <input type="hidden" name="sessionId" value={props.sessionId} />
            <input type="hidden" name="stationId" value={props.stationId} />
            <NativeSelect.Root size="xs">
              <NativeSelect.Field
                name="target"
                defaultValue=""
                aria-label={t("assignFor", { slot: props.slotLabel })}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  if (value === "__new__") {
                    e.currentTarget.value = "";
                    setAddingInline(true);
                    return;
                  }
                  if (value !== "") e.currentTarget.form?.requestSubmit();
                }}
              >
                <option value="">
                  {props.assigned.length > 0 ? t("addPersonOption") : t("assignEmpty")}
                </option>
                {available.avTeam.length > 0 && (
                  <optgroup label={t("groupAvTeam")}>
                    {available.avTeam.map((candidate) => (
                      <option key={candidate.value} value={candidate.value}>
                        {candidate.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {available.registered.length > 0 && (
                  <optgroup label={ts("groupRegistered")}>
                    {available.registered.map((candidate) => (
                      <option key={candidate.value} value={candidate.value}>
                        {candidate.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {available.unregistered.length > 0 && (
                  <optgroup label={ts("groupUnregistered")}>
                    {available.unregistered.map((candidate) => (
                      <option key={candidate.value} value={candidate.value}>
                        {candidate.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="__new__">{ts("addUnregisteredOption")}</option>
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </form>

          {addingInline && (
            <chakra.form
              action={async (formData) => {
                await manage.addUnregistered(formData);
                setAddingInline(false);
              }}
              mt="1.5"
              display="flex"
              gap="1.5"
              alignItems="center"
              flexWrap="wrap"
            >
              <input type="hidden" name="sessionId" value={props.sessionId} />
              <input type="hidden" name="stationId" value={props.stationId} />
              <Input
                ref={inputRef}
                name="person"
                size="xs"
                flex="1 1 8rem"
                required
                maxLength={200}
                placeholder={ts("unregisteredNamePlaceholder")}
                aria-label={ts("unregisteredNamePlaceholder")}
              />
              <Button type="submit" size="xs" variant="outline" color="fg">
                {ts("addPerson")}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                color="fg.muted"
                onClick={() => setAddingInline(false)}
              >
                {ts("cancel")}
              </Button>
            </chakra.form>
          )}
        </Box>
      )}
    </Stack>
  );
}
