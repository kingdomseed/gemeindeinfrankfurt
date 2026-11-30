import { Container, Flex, Link, Text } from "@chakra-ui/react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { Contact } from "@/lib/site";

// "Questions?" and the training coordinators to write to, under the training pages.
export function TrainingContacts({
  contacts,
  children,
}: {
  contacts: readonly Contact[];
  children?: ReactNode;
}) {
  const t = useTranslations("common");
  if (contacts.length === 0 && !children) return null;
  return (
    <Container maxW="3xl" pb="8" _print={{ display: "none" }}>
      <Flex
        wrap="wrap"
        justify="center"
        align="center"
        columnGap="3"
        rowGap="1"
        fontSize="sm"
        color="fg.muted"
      >
        {contacts.length > 0 && (
          <Text>
            {t("questions")}{" "}
            {contacts.map((c, i) => (
              <span key={c.email}>
                {i > 0 && ", "}
                <Link href={`mailto:${c.email}`} color="inherit" textDecoration="underline">
                  {c.name}
                </Link>
              </span>
            ))}
          </Text>
        )}
        {contacts.length > 0 && children && <Text aria-hidden="true">·</Text>}
        {children}
      </Flex>
    </Container>
  );
}
