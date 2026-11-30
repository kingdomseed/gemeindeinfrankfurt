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
import { useEffect, useRef, useState } from "react";

import { FormField } from "@/components/ui/form-field";
import { Link as LocaleLink } from "@/i18n/navigation";
import { filterAvailableCandidates, type ServiceCandidateGroups } from "@/lib/domain/serving-ones";
import type { Service } from "@/lib/services";

import { detailHref } from "./display";

type Action = (form: FormData) => Promise<void>;

// Each service with its responsible ones (registered registrants linked to
// their registration, or unregistered serving ones), plus adding new ones inline.
export function ServiceList(props: {
  services: readonly Service[];
  candidates: ServiceCandidateGroups;
  canViewRegistrations: boolean;
  actions: {
    assign: Action;
    addUnregistered: Action;
    removeResponsible: Action;
    add: Action;
    remove: Action;
  };
}) {
  const t = useTranslations("coordinator.services");
  const locale = useLocale();
  const [addingForServiceId, setAddingForServiceId] = useState<string | null>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addingForServiceId) {
      inlineInputRef.current?.focus();
    }
  }, [addingForServiceId]);

  return (
    <Stack gap="4">
      <List.Root listStyle="none" borderTopWidth="1px">
        {props.services.map((s) => {
          const name = s.kind ? t(`kinds.${s.kind}.name`) : s.name;
          const available = filterAvailableCandidates(props.candidates, s.responsibleOnes);
          const hasResponsible = s.responsibleOnes.length > 0;
          const isAddingInline = addingForServiceId === s.id;
          const chipKey = s.responsibleOnes.map((r) => `${r.servingOneId}:${r.name}`).join("|");

          return (
            <List.Item
              key={s.id}
              display="grid"
              gridTemplateColumns={{ base: "1fr", md: "minmax(0, 1fr) minmax(14rem, 21rem) auto" }}
              columnGap="4"
              rowGap="2"
              alignItems="start"
              py="2.5"
              borderBottomWidth="1px"
            >
              <Box minW="0">
                <Text>
                  {name}
                  {s.kind && locale !== "de" && s.name !== name && (
                    <Text as="span" fontSize="sm" color="fg.muted" lang="de">
                      {` ${s.name}`}
                    </Text>
                  )}
                </Text>
                {s.kind && (
                  <Text fontSize="xs" color="fg.muted">
                    {t(`kinds.${s.kind}.what`)}
                  </Text>
                )}
              </Box>
              <Stack gap="2" minW="0">
                {hasResponsible && (
                  <Flex wrap="wrap" gap="1.5">
                    {s.responsibleOnes.map((person) => {
                      const unlinked = person.registrationId === null;
                      return (
                        <Flex
                          key={person.servingOneId}
                          align="center"
                          gap="1"
                          ps="2.5"
                          pe="1"
                          py="0.5"
                          rounded="md"
                          borderWidth="1px"
                          borderStyle={unlinked ? "dashed" : "solid"}
                          bg="bg.subtle"
                          fontSize="sm"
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
                              <LocaleLink href={detailHref(person.registrationId)}>
                                {person.name}
                              </LocaleLink>
                            </Link>
                          ) : (
                            <Text as="span" overflowWrap="anywhere">
                              {person.name}
                            </Text>
                          )}
                          {unlinked && (
                            <Text as="span" fontSize="xs" color="fg.muted" ms="1">
                              ({t("notRegisteredBadge")})
                            </Text>
                          )}
                          <form action={props.actions.removeResponsible}>
                            <input type="hidden" name="id" value={s.id} />
                            <input type="hidden" name="servingOneId" value={person.servingOneId} />
                            <Button
                              type="submit"
                              variant="ghost"
                              size="xs"
                              minW="7"
                              minH="7"
                              px="1.5"
                              color="fg.muted"
                              aria-label={t("removeResponsible", {
                                person: person.name,
                                service: name,
                              })}
                            >
                              ×
                            </Button>
                          </form>
                        </Flex>
                      );
                    })}
                  </Flex>
                )}
                <form action={props.actions.assign} key={chipKey}>
                  <input type="hidden" name="id" value={s.id} />
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      name="target"
                      defaultValue=""
                      aria-label={t("responsibleFor", { service: name })}
                      aria-invalid={!hasResponsible || undefined}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        if (value === "__new__") {
                          e.currentTarget.value = "";
                          setAddingForServiceId(s.id);
                          return;
                        }
                        if (value !== "") e.currentTarget.form?.requestSubmit();
                      }}
                    >
                      <option value="">{hasResponsible ? t("addResponsible") : t("noOne")}</option>
                      {available.registered.length > 0 && (
                        <optgroup label={t("groupRegistered")}>
                          {available.registered.map((candidate) => (
                            <option key={candidate.value} value={candidate.value}>
                              {candidate.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {available.unregistered.length > 0 && (
                        <optgroup label={t("groupUnregistered")}>
                          {available.unregistered.map((candidate) => (
                            <option key={candidate.value} value={candidate.value}>
                              {candidate.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value="__new__">{t("addUnregisteredOption")}</option>
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                </form>
                {isAddingInline && (
                  <chakra.form
                    action={async (formData) => {
                      await props.actions.addUnregistered(formData);
                      setAddingForServiceId(null);
                    }}
                    display="flex"
                    gap="2"
                    alignItems="center"
                    flexWrap="wrap"
                  >
                    <input type="hidden" name="id" value={s.id} />
                    <Input
                      ref={inlineInputRef}
                      name="person"
                      size="sm"
                      flex="1 1 10rem"
                      required
                      maxLength={200}
                      placeholder={t("unregisteredNamePlaceholder")}
                      aria-label={t("unregisteredNamePlaceholder")}
                    />
                    <Button type="submit" size="sm" variant="outline" color="fg">
                      {t("addPerson")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      color="fg.muted"
                      onClick={() => setAddingForServiceId(null)}
                    >
                      {t("cancel")}
                    </Button>
                  </chakra.form>
                )}
              </Stack>
              <form action={props.actions.remove}>
                <input type="hidden" name="id" value={s.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  color="fg"
                  aria-label={`${t("remove")}: ${name}`}
                >
                  {t("remove")}
                </Button>
              </form>
            </List.Item>
          );
        })}
      </List.Root>
      <chakra.form
        action={props.actions.add}
        key={props.services.length}
        display="flex"
        alignItems="flex-end"
        gap="3"
        flexWrap="wrap"
      >
        <Box flex="1 1 16rem">
          <FormField label={t("newService")}>
            <Input name="name" required maxLength={100} />
          </FormField>
        </Box>
        <Button type="submit" variant="outline" color="fg">
          {t("add")}
        </Button>
      </chakra.form>
    </Stack>
  );
}
