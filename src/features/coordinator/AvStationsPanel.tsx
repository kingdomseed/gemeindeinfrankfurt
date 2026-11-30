"use client";

import { Box, Button, chakra, Flex, Heading, Input, NativeSelect, Text } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { FormField } from "@/components/ui/form-field";
import { Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { missingAvPresets, type AvStation } from "@/lib/domain/av";

type Action = (form: FormData) => Promise<void>;

// Lets admins customize the columns/roles shown on the AV & Translation
// schedule (adding optional presets such as Farsi or custom stations).
export function AvStationsPanel(props: {
  stations: readonly AvStation[];
  actions: {
    addPreset: Action;
    addCustom: Action;
    remove: Action;
  };
}) {
  const t = useTranslations("coordinator.av");
  const missingPresets = missingAvPresets(props.stations.map((station) => station.kind));

  const labelFor = (station: AvStation) =>
    station.kind ? t(`stations.${station.kind}`) : station.name;

  return (
    <Box as="section" aria-labelledby="av-stations-heading" _print={{ display: "none" }}>
      <Panel gap="4">
        <Box>
          <Heading as="h2" id="av-stations-heading" size="lg">
            {t("stationsTitle")}
          </Heading>
          <Text fontSize="sm" color="fg.muted" mt="1">
            {t("stationsHelp")}
          </Text>
        </Box>

        {props.stations.length > 0 && (
          <Flex wrap="wrap" gap="2">
            {props.stations.map((station) => {
              const label = labelFor(station);
              return (
                <Flex
                  key={station.id}
                  align="center"
                  gap="2"
                  ps="2.5"
                  pe="1"
                  py="1"
                  rounded="md"
                  borderWidth="1px"
                  bg="bg"
                  fontSize="sm"
                >
                  <StatusTag tone={station.category === "translation" ? "brand" : "neutral"}>
                    {t(`categories.${station.category}`)}
                  </StatusTag>
                  <Text as="span" fontWeight="medium">
                    {label}
                  </Text>
                  <form action={props.actions.remove}>
                    <input type="hidden" name="id" value={station.id} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="xs"
                      minW="7"
                      minH="7"
                      px="1.5"
                      color="fg.muted"
                      aria-label={t("removeStation", { station: label })}
                    >
                      ×
                    </Button>
                  </form>
                </Flex>
              );
            })}
          </Flex>
        )}

        {missingPresets.length > 0 && (
          <Flex wrap="wrap" align="center" gap="2">
            <Text fontSize="xs" color="fg.muted">
              {t("quickAddPresets")}
            </Text>
            {missingPresets.map((preset) => (
              <form key={preset.kind} action={props.actions.addPreset}>
                <input type="hidden" name="kind" value={preset.kind} />
                <Button type="submit" size="xs" variant="outline" color="fg">
                  + {t(`stations.${preset.kind}`)}
                </Button>
              </form>
            ))}
          </Flex>
        )}

        <chakra.form
          action={props.actions.addCustom}
          key={props.stations.length}
          display="flex"
          alignItems="flex-end"
          gap="3"
          flexWrap="wrap"
        >
          <Box flex="2 1 14rem">
            <FormField label={t("customStationName")}>
              <Input
                name="name"
                size="sm"
                required
                maxLength={100}
                placeholder={t("stationNamePlaceholder")}
              />
            </FormField>
          </Box>
          <Box flex="1 1 9rem">
            <FormField label={t("stationCategory")}>
              <NativeSelect.Root size="sm">
                <NativeSelect.Field name="category" defaultValue="av">
                  <option value="av">{t("categories.av")}</option>
                  <option value="translation">{t("categories.translation")}</option>
                </NativeSelect.Field>
                <NativeSelect.Indicator />
              </NativeSelect.Root>
            </FormField>
          </Box>
          <Button type="submit" size="sm" variant="outline" color="fg">
            {t("addStation")}
          </Button>
        </chakra.form>
      </Panel>
    </Box>
  );
}
