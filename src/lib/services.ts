import "server-only";
import { z } from "zod";

import type { CoordinatorClient } from "@/lib/auth";
import type { ServiceResponsible, ServingOneRecord } from "@/lib/domain/serving-ones";

export const serviceKinds = [
  "tech",
  "rules",
  "hymns",
  "verses",
  "questions",
  "testing",
  "name_tags",
  "outlines",
  "attendance",
  "groups",
  "outline_payments",
  "open_session_outlines",
  "whatsapp_group",
  "payments",
  "translation",
] as const;
export type ServiceKind = (typeof serviceKinds)[number];

const kind = z.enum(serviceKinds).nullable();
const slotSchema = z.enum(["primary", "partner"]).nullable();

export type ServingOne = ServingOneRecord;

export type Service = {
  id: string;
  // Null for a service a coordinator added; its name is then `name`.
  kind: ServiceKind | null;
  name: string;
  responsibleOnes: readonly ServiceResponsible[];
};

// The services page: services with their assigned serving ones (registered or
// unlinked), all serving ones for manual linking, and coordinators.
export async function loadServices(supabase: CoordinatorClient, trainingId: string) {
  const [services, servingOnesRes, responsiblesRes, coordinators] = await Promise.all([
    supabase
      .from("services")
      .select("id, kind, name")
      .eq("training_id", trainingId)
      .order("sort_order")
      .order("name"),
    supabase
      .from("serving_ones")
      .select("id, name, registration_id, registration_slot")
      .eq("training_id", trainingId)
      .order("name"),
    supabase
      .from("service_responsibles")
      .select("service_id, serving_one_id, position, created_at, services!inner(training_id)")
      .eq("services.training_id", trainingId)
      .order("position")
      .order("created_at"),
    supabase.from("coordinators").select("display_name").order("display_name"),
  ]);
  if (services.error) throw services.error;
  if (servingOnesRes.error) throw servingOnesRes.error;
  if (responsiblesRes.error) throw responsiblesRes.error;
  if (coordinators.error) throw coordinators.error;

  const servingOnes: ServingOne[] = servingOnesRes.data.map((row) => ({
    id: row.id,
    name: row.name,
    registrationId: row.registration_id,
    registrationSlot: slotSchema.parse(row.registration_slot),
  }));
  const byId = new Map(servingOnes.map((so) => [so.id, so]));
  const assignedByService = new Map<string, ServiceResponsible[]>();

  for (const link of responsiblesRes.data) {
    const so = byId.get(link.serving_one_id);
    if (!so) continue;
    const list = assignedByService.get(link.service_id) ?? [];
    list.push({
      servingOneId: so.id,
      name: so.name,
      registrationId: so.registrationId,
      registrationSlot: so.registrationSlot,
    });
    assignedByService.set(link.service_id, list);
  }

  return {
    services: services.data.map((s): Service => ({
      id: s.id,
      kind: kind.parse(s.kind),
      name: s.name,
      responsibleOnes: assignedByService.get(s.id) ?? [],
    })),
    servingOnes,
    coordinatorNames: coordinators.data.map((c) => c.display_name),
  };
}

export type ServicesPage = Awaited<ReturnType<typeof loadServices>>;
