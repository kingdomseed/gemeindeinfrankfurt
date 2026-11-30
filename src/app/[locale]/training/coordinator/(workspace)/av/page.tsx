import { Box, Flex, Heading, HStack, Link, Stack } from "@chakra-ui/react";
import { getTranslations } from "next-intl/server";

import { Notice } from "@/components/ui/notice";
import { PageHeading } from "@/components/ui/page-heading";
import { PrintButton } from "@/components/ui/print-button";
import { StatusTag } from "@/components/ui/status-tag";
import { AvSchedule } from "@/features/coordinator/AvSchedule";
import { AvStationsPanel } from "@/features/coordinator/AvStationsPanel";
import { teamHref } from "@/features/coordinator/sections";
import { WebcastLogin } from "@/features/coordinator/WebcastLogin";
import { requireLocale } from "@/i18n/locale";
import { Link as LocaleLink } from "@/i18n/navigation";
import { loadAvWorkspace } from "@/lib/av";
import { buildAvCandidates } from "@/lib/domain/av";
import { canAccessSection } from "@/lib/domain/roles";
import { registrationPeople } from "@/lib/domain/serving-ones";

import { requireActiveWorkspace } from "../workspace";
import {
  addAvPresetStation,
  addCustomAvStation,
  addUnregisteredAvSlot,
  assignAvSlot,
  removeAvSlot,
  removeAvStation,
  showWebcastPassword,
  updateWebcastLogin,
} from "./actions";

export const dynamic = "force-dynamic";

type Props = PageProps<"/[locale]/training/coordinator/av">;

export async function generateMetadata({ params }: Props) {
  const locale = requireLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "coordinator.av" });
  return { title: t("title") };
}

export default async function AvPage({ params }: Props) {
  const ws = await requireActiveWorkspace((await params).locale, "av");
  if (!ws.ok) return ws.fallback;
  const { locale, data, supabase, currentUser, permissions } = ws.workspace;
  const t = await getTranslations("coordinator.av");

  const trainingId = data.training.id;
  const workspace = await loadAvWorkspace(supabase, trainingId);
  const registrants = registrationPeople(data.registrations);
  const candidates = buildAvCandidates({
    registrants,
    coordinatorNames: workspace.coordinatorNames,
    avCoordinatorNames: workspace.avCoordinatorNames,
    avServiceServingOnes: workspace.avServiceServingOnes,
    servingOnes: workspace.servingOnes,
    locale,
  });
  const canViewRegistrations = canAccessSection(
    currentUser.role,
    permissions,
    "registrations",
    currentUser.servesAv,
  );

  return (
    <Stack gap="10">
      <Flex justify="space-between" align="flex-end" gap="4" wrap="wrap">
        <PageHeading title={t("title")} subtitle={t("lead")} />
        <Box _print={{ display: "none" }}>
          <PrintButton label={t("print")} />
        </Box>
      </Flex>

      <Stack as="section" aria-labelledby="webcast-heading" gap="3" _print={{ display: "none" }}>
        <HStack gap="3" wrap="wrap">
          <Heading as="h2" id="webcast-heading" size="xl">
            {t("webcastTitle")}
          </Heading>
          <StatusTag tone="brand">{t("avOnly")}</StatusTag>
        </HStack>
        {currentUser.servesAv ? (
          <WebcastLogin
            login={workspace.login}
            reveal={showWebcastPassword.bind(null, trainingId)}
            save={updateWebcastLogin.bind(null, trainingId)}
          />
        ) : (
          <Notice tone="neutral">
            {workspace.avCoordinatorNames.length > 0
              ? t("notAv", { names: workspace.avCoordinatorNames.join(", ") })
              : t("notAvNobody")}{" "}
            {currentUser.isAdmin && (
              <Link asChild textDecoration="underline" color="fg">
                <LocaleLink href={teamHref}>{t("manageTeamAv")}</LocaleLink>
              </Link>
            )}
          </Notice>
        )}
      </Stack>

      {currentUser.isAdmin && (
        <AvStationsPanel
          stations={workspace.stations}
          actions={{
            addPreset: addAvPresetStation.bind(null, trainingId),
            addCustom: addCustomAvStation.bind(null, trainingId),
            remove: removeAvStation,
          }}
        />
      )}

      <AvSchedule
        locale={locale}
        sessions={workspace.sessions}
        stations={workspace.stations}
        assignmentsBySlot={workspace.assignmentsBySlot}
        candidates={candidates}
        canViewRegistrations={canViewRegistrations}
        manage={
          currentUser.isAdmin
            ? {
                assign: assignAvSlot,
                addUnregistered: addUnregisteredAvSlot,
                remove: removeAvSlot,
              }
            : null
        }
      />
    </Stack>
  );
}
