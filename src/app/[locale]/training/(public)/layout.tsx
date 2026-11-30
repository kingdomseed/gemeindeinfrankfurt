import type { ReactNode } from "react";

import { MainColumn } from "@/features/shell/MainColumn";
import { TrainingContacts } from "@/features/shell/TrainingContacts";
import { TrainingCoordinatorLink } from "@/features/shell/TrainingCoordinatorLink";
import { siteContacts } from "@/lib/site";

// The registrant's pages share the narrow reading column.
export default function PublicTrainingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MainColumn>{children}</MainColumn>
      <TrainingContacts contacts={siteContacts()}>
        <TrainingCoordinatorLink />
      </TrainingContacts>
    </>
  );
}
