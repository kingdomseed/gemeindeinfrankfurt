import { Link } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { Link as LocaleLink } from "@/i18n/navigation";

// Discreet link to the coordinator workspace shown under public training pages.
export function TrainingCoordinatorLink() {
  const t = useTranslations("coordinator");
  return (
    <Link
      asChild
      display="inline-flex"
      alignItems="center"
      minH="11"
      color="inherit"
      textDecoration="underline"
      textDecorationColor="border.emphasized"
      _hover={{ color: "fg", textDecorationColor: "currentColor" }}
    >
      <LocaleLink href="/training/coordinator">{t("title")}</LocaleLink>
    </Link>
  );
}
