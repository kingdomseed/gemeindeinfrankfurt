"use client";

import { Box, Flex, Link } from "@chakra-ui/react";
import { useTranslations } from "next-intl";

import { Link as LocaleLink, usePathname } from "@/i18n/navigation";
import type { SectionKey } from "@/lib/domain/links";

import { activeSubNav } from "./sections";

// Secondary segmented sub-navigation shown inside Registrations and Setup hubs.
export function WorkspaceSubNav(props: { allowedSections: readonly SectionKey[] }) {
  const t = useTranslations("coordinator");
  const pathname = usePathname();
  const subNav = activeSubNav(pathname, props.allowedSections);
  if (!subNav) return null;

  return (
    <Box as="nav" aria-label={t(subNav.labelKey)} mb="5" _print={{ display: "none" }}>
      <Flex
        display="inline-flex"
        align="center"
        gap="1"
        p="1"
        bg="bg.subtle"
        borderWidth="1px"
        borderColor="border"
        rounded="lg"
        maxW="full"
        overflowX="auto"
        scrollbarWidth="none"
        overscrollBehaviorX="contain"
        css={{ "&::-webkit-scrollbar": { display: "none" } }}
      >
        {subNav.items.map((item) => (
          <Link
            key={item.key}
            asChild
            flexShrink={0}
            whiteSpace="nowrap"
            display="inline-flex"
            alignItems="center"
            minH="9"
            px="3"
            rounded="md"
            fontSize="sm"
            fontWeight="medium"
            textDecoration="none"
            touchAction="manipulation"
            userSelect="none"
            bg={item.active ? "bg" : "transparent"}
            color={item.active ? "fg" : "fg.muted"}
            shadow={item.active ? "xs" : undefined}
            _hover={{ color: "fg" }}
          >
            <LocaleLink href={item.href} aria-current={item.active ? "page" : undefined}>
              {t(item.labelKey)}
            </LocaleLink>
          </Link>
        ))}
      </Flex>
    </Box>
  );
}
