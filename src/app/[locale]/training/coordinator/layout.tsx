import { TrainingContacts } from "@/features/shell/TrainingContacts";
import { siteContacts } from "@/lib/site";

export default function CoordinatorAreaLayout({
  children,
}: LayoutProps<"/[locale]/training/coordinator">) {
  return (
    <>
      {children}
      <TrainingContacts contacts={siteContacts()} />
    </>
  );
}
