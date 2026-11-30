"use client";

import {
  Box,
  Button,
  chakra,
  Flex,
  Input,
  Link,
  List,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { FormField } from "@/components/ui/form-field";
import { Link as LocaleLink } from "@/i18n/navigation";
import { suggestRegistrationMatches, type RegistrantPerson } from "@/lib/domain/serving-ones";
import type { Service, ServingOne } from "@/lib/services";

import { detailHref } from "./display";

type Action = (form: FormData) => Promise<void>;

// Lets coordinators manage serving ones who have not registered yet and
// manually link (or unlink) them to active registrations.
export function ServingOnesPanel(props: {
  servingOnes: readonly ServingOne[];
  services: readonly Service[];
  registrants: readonly RegistrantPerson[];
  canViewRegistrations: boolean;
  actions: {
    add: Action;
    link: Action;
    unlink: Action;
    remove: Action;
  };
}) {
  const t = useTranslations("coordinator.services");
  const locale = useLocale();
  const [showLinked, setShowLinked] = useState(false);

  const serviceNamesByPerson = new Map<string, string[]>();
  for (const s of props.services) {
    const label = s.kind ? t(`kinds.${s.kind}.name`) : s.name;
    for (const r of s.responsibleOnes) {
      const list = serviceNamesByPerson.get(r.servingOneId) ?? [];
      list.push(label);
      serviceNamesByPerson.set(r.servingOneId, list);
    }
  }

  const unlinked = props.servingOnes.filter((so) => so.registrationId === null);
  const linked = props.servingOnes.filter(
    (so) => so.registrationId !== null && (serviceNamesByPerson.get(so.id)?.length ?? 0) > 0,
  );

  return (
    <Stack gap="4">
      <Text fontSize="sm" color="fg.muted">
        {t("servingOnesHelp")}
      </Text>

      <chakra.form
        action={props.actions.add}
        key={unlinked.map((u) => u.id).join("|")}
        display="flex"
        alignItems="flex-end"
        gap="3"
        flexWrap="wrap"
      >
        <Box flex="1 1 16rem">
          <FormField label={t("newServingOne")}>
            <Input
              name="name"
              required
              maxLength={200}
              placeholder={t("unregisteredNamePlaceholder")}
            />
          </FormField>
        </Box>
        <Button type="submit" variant="outline" color="fg">
          {t("addServingOne")}
        </Button>
      </chakra.form>

      {unlinked.length > 0 && (
        <List.Root listStyle="none" borderTopWidth="1px">
          {unlinked.map((person) => {
            const assigned = serviceNamesByPerson.get(person.id) ?? [];
            const matches = suggestRegistrationMatches(person.name, props.registrants, locale);
            return (
              <List.Item
                key={person.id}
                display="grid"
                gridTemplateColumns={{
                  base: "1fr",
                  md: "minmax(0, 1fr) minmax(14rem, 18rem) auto",
                }}
                columnGap="4"
                rowGap="2"
                alignItems="center"
                py="2.5"
                borderBottomWidth="1px"
              >
                <Box minW="0">
                  <Text fontWeight="medium">{person.name}</Text>
                  <Text fontSize="xs" color="fg.muted">
                    {assigned.length > 0 ? assigned.join(", ") : t("notAssignedYet")}
                  </Text>
                </Box>
                {props.registrants.length > 0 ? (
                  <form action={props.actions.link}>
                    <input type="hidden" name="servingOneId" value={person.id} />
                    <NativeSelect.Root>
                      <NativeSelect.Field
                        name="target"
                        defaultValue=""
                        aria-label={t("linkFor", { person: person.name })}
                        onChange={(e) => {
                          if (e.currentTarget.value !== "") e.currentTarget.form?.requestSubmit();
                        }}
                      >
                        <option value="">{t("linkToRegistration")}</option>
                        {matches.suggested.length > 0 && (
                          <optgroup label={t("suggestedMatches")}>
                            {matches.suggested.map((m) => (
                              <option
                                key={`${m.registrationId}:${m.slot}`}
                                value={`${m.registrationId}:${m.slot}`}
                              >
                                {m.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {matches.others.length > 0 && (
                          <optgroup label={t("allRegistrants")}>
                            {matches.others.map((m) => (
                              <option
                                key={`${m.registrationId}:${m.slot}`}
                                value={`${m.registrationId}:${m.slot}`}
                              >
                                {m.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </NativeSelect.Field>
                      <NativeSelect.Indicator />
                    </NativeSelect.Root>
                  </form>
                ) : (
                  <Text fontSize="xs" color="fg.muted">
                    {t("noRegistrantsToLink")}
                  </Text>
                )}
                <form action={props.actions.remove}>
                  <input type="hidden" name="servingOneId" value={person.id} />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    color="fg"
                    aria-label={t("removeServingOne", { person: person.name })}
                  >
                    {t("remove")}
                  </Button>
                </form>
              </List.Item>
            );
          })}
        </List.Root>
      )}

      {linked.length > 0 && (
        <Stack gap="2">
          <Box>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              color="fg.muted"
              px="0"
              aria-expanded={showLinked}
              onClick={() => setShowLinked((v) => !v)}
            >
              {t("linkedServingOnesToggle", { count: linked.length })}
            </Button>
          </Box>
          {showLinked && (
            <List.Root listStyle="none" borderTopWidth="1px">
              {linked.map((person) => {
                const assigned = serviceNamesByPerson.get(person.id) ?? [];
                return (
                  <List.Item
                    key={person.id}
                    display="flex"
                    justifyContent="space-between"
                    alignItems="center"
                    gap="4"
                    flexWrap="wrap"
                    py="2"
                    borderBottomWidth="1px"
                  >
                    <Flex align="baseline" gap="2" wrap="wrap" minW="0">
                      {person.registrationId !== null && props.canViewRegistrations ? (
                        <Link
                          asChild
                          fontWeight="medium"
                          color="fg"
                          textDecoration="underline"
                          textDecorationColor="border.emphasized"
                          _hover={{ textDecorationColor: "currentColor" }}
                        >
                          <LocaleLink href={detailHref(person.registrationId)}>
                            {person.name}
                          </LocaleLink>
                        </Link>
                      ) : (
                        <Text fontWeight="medium">{person.name}</Text>
                      )}
                      <Text fontSize="xs" color="fg.muted">
                        {assigned.join(", ")}
                      </Text>
                    </Flex>
                    <form action={props.actions.unlink}>
                      <input type="hidden" name="servingOneId" value={person.id} />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="sm"
                        color="fg"
                        aria-label={t("unlinkPerson", { person: person.name })}
                      >
                        {t("unlink")}
                      </Button>
                    </form>
                  </List.Item>
                );
              })}
            </List.Root>
          )}
        </Stack>
      )}
    </Stack>
  );
}
