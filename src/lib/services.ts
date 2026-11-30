import "server-only";
import { z } from "zod";

import { currentCoordinatorName, type CoordinatorClient } from "@/lib/auth";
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

export type WebcastLogin = {
  website: string;
  userName: string;
  changedBy: string;
  changedAt: string;
};

// The services page: services with their assigned serving ones (registered or
// unlinked), all serving ones for manual linking, coordinators, and the webcast
// login without its password.
export async function loadServices(supabase: CoordinatorClient, trainingId: string) {
  const [services, servingOnesRes, responsiblesRes, coordinators, me, login] = await Promise.all([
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
    supabase.from("coordinators").select("user_id, display_name, serves_av").order("display_name"),
    supabase.auth.getUser(),
    supabase
      .from("webcast_logins")
      .select("website, user_name, changed_by, changed_at")
      .eq("training_id", trainingId)
      .maybeSingle(),
  ]);
  if (services.error) throw services.error;
  if (servingOnesRes.error) throw servingOnesRes.error;
  if (responsiblesRes.error) throw responsiblesRes.error;
  if (coordinators.error) throw coordinators.error;
  if (login.error) throw login.error;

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

  const myId = me.data.user?.id;
  return {
    services: services.data.map((s): Service => ({
      id: s.id,
      kind: kind.parse(s.kind),
      name: s.name,
      responsibleOnes: assignedByService.get(s.id) ?? [],
    })),
    servingOnes,
    coordinatorNames: coordinators.data.map((c) => c.display_name),
    avNames: coordinators.data.filter((c) => c.serves_av).map((c) => c.display_name),
    servesAv: coordinators.data.some((c) => c.user_id === myId && c.serves_av),
    login: login.data
      ? {
          website: login.data.website,
          userName: login.data.user_name,
          changedBy: login.data.changed_by,
          changedAt: login.data.changed_at,
        }
      : null,
  };
}

export type ServicesPage = Awaited<ReturnType<typeof loadServices>>;

// Shows the webcast password to an AV coordinator and logs that it was shown.
// Null when the signed-in coordinator does not serve in AV or nothing is stored.
export async function revealWebcastPassword(
  supabase: CoordinatorClient,
  trainingId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("webcast_logins")
    .select("password")
    .eq("training_id", trainingId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const logged = await supabase.from("webcast_login_views").insert({
    training_id: trainingId,
    viewer_name: await currentCoordinatorName(supabase),
  });
  if (logged.error) throw logged.error;
  return data.password;
}

// Saves a new webcast login under the signed-in coordinator's name. A blank
// password keeps the one already stored.
export async function saveWebcastLogin(
  supabase: CoordinatorClient,
  trainingId: string,
  login: { website: string; userName: string; password: string },
) {
  const { error } = await supabase.from("webcast_logins").upsert({
    training_id: trainingId,
    website: login.website,
    user_name: login.userName,
    ...(login.password ? { password: login.password } : {}),
    changed_by: await currentCoordinatorName(supabase),
    changed_at: new Date().toISOString(),
  });
  if (error) throw error;
}
