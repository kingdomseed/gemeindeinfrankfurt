import { Heading, HStack, Stack } from "@chakra-ui/react";
import { getTranslations } from "next-intl/server";

import { Notice } from "@/components/ui/notice";
import { PageHeading } from "@/components/ui/page-heading";
import { StatusTag } from "@/components/ui/status-tag";
import { ServiceList } from "@/features/coordinator/ServiceList";
import { ServingOnesPanel } from "@/features/coordinator/ServingOnesPanel";
import { WebcastLogin } from "@/features/coordinator/WebcastLogin";
import { requireLocale } from "@/i18n/locale";
import { canAccessSection } from "@/lib/domain/roles";
import { buildServiceCandidates, registrationPeople } from "@/lib/domain/serving-ones";
import { loadServices } from "@/lib/services";

import { requireActiveWorkspace } from "../workspace";
import {
  addService,
  addServingOne,
  addUnregisteredServiceResponsible,
  assignServiceResponsible,
  linkServingOne,
  removeService,
  removeServiceResponsible,
  removeServingOne,
  showWebcastPassword,
  unlinkServingOne,
  updateWebcastLogin,
} from "./actions";

export const dynamic = "force-dynamic";

type Props = PageProps<"/[locale]/training/coordinator/services">;

export async function generateMetadata({ params }: Props) {
  const locale = requireLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "coordinator.services" });
  return { title: t("title") };
}

export default async function ServicesPage({ params }: Props) {
  const ws = await requireActiveWorkspace((await params).locale, "services");
  if (!ws.ok) return ws.fallback;
  const { locale, data, supabase, currentUser, permissions } = ws.workspace;
  const t = await getTranslations("coordinator.services");

  const trainingId = data.training.id;
  const page = await loadServices(supabase, trainingId);
  const registrants = registrationPeople(data.registrations);
  const candidates = buildServiceCandidates({
    registrants,
    coordinatorNames: page.coordinatorNames,
    servingOnes: page.servingOnes,
    locale,
  });
  const canViewRegistrations = canAccessSection(currentUser.role, permissions, "registrations");

  return (
    <Stack gap="10" maxW="3xl">
      <PageHeading title={t("title")} subtitle={t("lead")} />
      <Stack as="section" aria-labelledby="services-heading" gap="3">
        <Heading as="h2" id="services-heading" size="xl">
          {t("listTitle")}
        </Heading>
        <ServiceList
          services={page.services}
          candidates={candidates}
          canViewRegistrations={canViewRegistrations}
          actions={{
            assign: assignServiceResponsible,
            addUnregistered: addUnregisteredServiceResponsible,
            removeResponsible: removeServiceResponsible,
            add: addService.bind(null, trainingId),
            remove: removeService,
          }}
        />
      </Stack>
      <Stack as="section" aria-labelledby="serving-ones-heading" gap="3">
        <Heading as="h2" id="serving-ones-heading" size="xl">
          {t("servingOnesTitle")}
        </Heading>
        <ServingOnesPanel
          servingOnes={page.servingOnes}
          services={page.services}
          registrants={registrants}
          canViewRegistrations={canViewRegistrations}
          actions={{
            add: addServingOne.bind(null, trainingId),
            link: linkServingOne,
            unlink: unlinkServingOne,
            remove: removeServingOne,
          }}
        />
      </Stack>
      <Stack as="section" aria-labelledby="webcast-heading" gap="3">
        <HStack gap="3" wrap="wrap">
          <Heading as="h2" id="webcast-heading" size="xl">
            {t("webcastTitle")}
          </Heading>
          <StatusTag tone="brand">{t("avOnly")}</StatusTag>
        </HStack>
        {page.servesAv ? (
          <WebcastLogin
            login={page.login}
            reveal={showWebcastPassword.bind(null, trainingId)}
            save={updateWebcastLogin.bind(null, trainingId)}
          />
        ) : (
          <Notice tone="neutral">
            {page.avNames.length > 0
              ? t("notAv", { names: page.avNames.join(", ") })
              : t("notAvNobody")}
          </Notice>
        )}
      </Stack>
    </Stack>
  );
}
