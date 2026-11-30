"use client";

import {
  Box,
  Button,
  chakra,
  Flex,
  Input,
  List,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useLocale, useTranslations } from "next-intl";

import { FormField } from "@/components/ui/form-field";
import type { Service } from "@/lib/services";

type Action = (form: FormData) => Promise<void>;

// Each service with its responsible ones, saved as soon as a person is added
// or removed; a service can be removed, and a new one added below.
export function ServiceList(props: {
  services: readonly Service[];
  // Coordinators and registrants, the people who can be responsible for a service.
  people: readonly string[];
  actions: { addResponsible: Action; removeResponsible: Action; add: Action; remove: Action };
}) {
  const t = useTranslations("coordinator.services");
  const locale = useLocale();
  return (
    <Stack gap="4">
      <List.Root listStyle="none" borderTopWidth="1px">
        {props.services.map((s) => {
          const name = s.kind ? t(`kinds.${s.kind}.name`) : s.name;
          const assigned = new Set(s.responsibleOnes);
          const available = props.people.filter((person) => !assigned.has(person));
          const hasResponsible = s.responsibleOnes.length > 0;
          return (
            <List.Item
              key={s.id}
              display="grid"
              gridTemplateColumns={{ base: "1fr", md: "minmax(0, 1fr) minmax(14rem, 20rem) auto" }}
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
                    {s.responsibleOnes.map((person) => (
                      <Flex
                        key={person}
                        align="center"
                        gap="1"
                        ps="2.5"
                        pe="1"
                        py="0.5"
                        rounded="md"
                        borderWidth="1px"
                        bg="bg.subtle"
                        fontSize="sm"
                        maxW="full"
                      >
                        <Text as="span" overflowWrap="anywhere">
                          {person}
                        </Text>
                        <form action={props.actions.removeResponsible}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="person" value={person} />
                          <Button
                            type="submit"
                            variant="ghost"
                            size="xs"
                            minW="7"
                            minH="7"
                            px="1.5"
                            color="fg.muted"
                            aria-label={t("removeResponsible", { person, service: name })}
                          >
                            ×
                          </Button>
                        </form>
                      </Flex>
                    ))}
                  </Flex>
                )}
                {available.length > 0 ? (
                  <form action={props.actions.addResponsible} key={s.responsibleOnes.join("|")}>
                    <input type="hidden" name="id" value={s.id} />
                    <NativeSelect.Root>
                      <NativeSelect.Field
                        name="person"
                        defaultValue=""
                        aria-label={t("responsibleFor", { service: name })}
                        aria-invalid={!hasResponsible || undefined}
                        onChange={(e) => {
                          if (e.currentTarget.value !== "") e.currentTarget.form?.requestSubmit();
                        }}
                      >
                        <option value="">
                          {hasResponsible ? t("addResponsible") : t("noOne")}
                        </option>
                        {available.map((person) => (
                          <option key={person} value={person}>
                            {person}
                          </option>
                        ))}
                      </NativeSelect.Field>
                      <NativeSelect.Indicator />
                    </NativeSelect.Root>
                  </form>
                ) : (
                  !hasResponsible && (
                    <Text fontSize="sm" color="fg.muted">
                      {t("noOne")}
                    </Text>
                  )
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
