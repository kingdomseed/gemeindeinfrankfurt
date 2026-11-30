import { Box, Flex, Grid, Heading, List, Stack, Table, Text } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { ColumnHeader } from "@/components/ui/column-header";
import { Notice } from "@/components/ui/notice";
import { StatusTag } from "@/components/ui/status-tag";
import type { AvSession } from "@/lib/av";
import {
  avScheduleCoverage,
  avSlotKey,
  type AvAssignedPerson,
  type AvCandidateGroups,
  type AvStation,
} from "@/lib/domain/av";
import { berlinDayTime } from "@/lib/domain/sessions";
import type { Language } from "@/lib/domain/types";

import { AvAssignmentCell, type AvSlotActions } from "./AvAssignmentCell";

// Per-message AV & Translation roster across all training sessions: table on
// desktop and print, stacked cards per message on mobile phones.
export function AvSchedule(props: {
  locale: Language;
  sessions: readonly AvSession[];
  stations: readonly AvStation[];
  assignmentsBySlot: Readonly<Record<string, readonly AvAssignedPerson[]>>;
  candidates: AvCandidateGroups;
  canViewRegistrations: boolean;
  manage: AvSlotActions | null;
}) {
  const t = useTranslations("coordinator.av");
  const th = useTranslations("home");
  const coverage = avScheduleCoverage(props.sessions, props.stations, props.assignmentsBySlot);

  const stationLabel = (station: AvStation) =>
    station.kind ? t(`stations.${station.kind}`) : station.name;

  return (
    <Stack as="section" aria-labelledby="av-schedule-heading" gap="4">
      <Flex justify="space-between" align="baseline" gap="3" wrap="wrap">
        <Stack gap="0.5">
          <Heading as="h2" id="av-schedule-heading" size="xl">
            {t("scheduleTitle")}
          </Heading>
          <Text fontSize="sm" color="fg.muted">
            {t("coverage", {
              filled: coverage.filledSlots,
              total: coverage.totalSlots,
              messages: coverage.coveredSessions,
              totalMessages: coverage.totalSessions,
            })}
          </Text>
        </Stack>
        {!props.manage && (
          <Text fontSize="sm" color="fg.muted" _print={{ display: "none" }}>
            {t("adminsOnlyEdit")}
          </Text>
        )}
      </Flex>

      {props.stations.length === 0 ? (
        <Notice tone="neutral">{t("noStations")}</Notice>
      ) : (
        <>
          <Table.ScrollArea
            display={{ base: "none", lg: "block" }}
            _print={{ display: "block", overflow: "visible" }}
          >
            <Table.Root size="sm" variant="line">
              <Table.Header>
                <Table.Row bg="transparent">
                  <ColumnHeader>{t("messageColumn")}</ColumnHeader>
                  {props.stations.map((station) => (
                    <ColumnHeader key={station.id}>
                      <Stack gap="0" minW="10.5rem">
                        <Text as="span" fontWeight="medium">
                          {stationLabel(station)}
                        </Text>
                        <Text as="span" fontSize="xs" fontWeight="normal" color="fg.muted">
                          {t(`categories.${station.category}`)}
                        </Text>
                      </Stack>
                    </ColumnHeader>
                  ))}
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {props.sessions.map((session) => {
                  const messageName = t("message", { number: session.messageNumber });
                  const dayTime = berlinDayTime(
                    new Date(session.startsAt),
                    props.locale,
                    th("lordsDay"),
                  );
                  return (
                    <Table.Row key={session.id} bg="transparent" verticalAlign="top">
                      <Table.Cell as="th" scope="row" fontWeight="normal" whiteSpace="nowrap">
                        <Stack gap="1">
                          <Text fontWeight="medium">{messageName}</Text>
                          <Text fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
                            {dayTime}
                          </Text>
                          <Box>
                            <StatusTag tone={session.isOnline ? "brand" : "neutral"}>
                              {session.isOnline ? t("online") : t("inPerson")}
                            </StatusTag>
                          </Box>
                        </Stack>
                      </Table.Cell>
                      {props.stations.map((station) => {
                        const label = stationLabel(station);
                        const assigned =
                          props.assignmentsBySlot[avSlotKey(session.id, station.id)] ?? [];
                        return (
                          <Table.Cell key={station.id} minW="10.5rem">
                            <AvAssignmentCell
                              sessionId={session.id}
                              stationId={station.id}
                              slotLabel={`${messageName} — ${label}`}
                              assigned={assigned}
                              candidates={props.candidates}
                              canViewRegistrations={props.canViewRegistrations}
                              manage={props.manage}
                            />
                          </Table.Cell>
                        );
                      })}
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table.Root>
          </Table.ScrollArea>

          <List.Root
            listStyle="none"
            borderTopWidth="1px"
            display={{ base: "block", lg: "none" }}
            _print={{ display: "none" }}
          >
            {props.sessions.map((session) => {
              const messageName = t("message", { number: session.messageNumber });
              const dayTime = berlinDayTime(
                new Date(session.startsAt),
                props.locale,
                th("lordsDay"),
              );
              return (
                <List.Item key={session.id} py="4" borderBottomWidth="1px">
                  <Stack gap="3">
                    <Flex justify="space-between" align="baseline" gap="2" wrap="wrap">
                      <Box>
                        <Text fontWeight="semibold">{messageName}</Text>
                        <Text fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
                          {dayTime}
                        </Text>
                      </Box>
                      <StatusTag tone={session.isOnline ? "brand" : "neutral"}>
                        {session.isOnline ? t("online") : t("inPerson")}
                      </StatusTag>
                    </Flex>
                    <Stack gap="2.5">
                      {props.stations.map((station) => {
                        const label = stationLabel(station);
                        const assigned =
                          props.assignmentsBySlot[avSlotKey(session.id, station.id)] ?? [];
                        return (
                          <Grid
                            key={station.id}
                            templateColumns="minmax(7.5rem, 10rem) minmax(0, 1fr)"
                            columnGap="3"
                            rowGap="1"
                            alignItems="start"
                          >
                            <Stack gap="0">
                              <Text fontSize="sm" fontWeight="medium">
                                {label}
                              </Text>
                              <Text fontSize="xs" color="fg.muted">
                                {t(`categories.${station.category}`)}
                              </Text>
                            </Stack>
                            <AvAssignmentCell
                              sessionId={session.id}
                              stationId={station.id}
                              slotLabel={`${messageName} — ${label}`}
                              assigned={assigned}
                              candidates={props.candidates}
                              canViewRegistrations={props.canViewRegistrations}
                              manage={props.manage}
                            />
                          </Grid>
                        );
                      })}
                    </Stack>
                  </Stack>
                </List.Item>
              );
            })}
          </List.Root>
        </>
      )}
    </Stack>
  );
}
