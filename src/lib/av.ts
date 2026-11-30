import "server-only";
import { z } from "zod";

import { currentCoordinatorName, type CoordinatorClient } from "@/lib/auth";
import {
  avSlotKey,
  avStationCategories,
  avStationKinds,
  type AvAssignedPerson,
  type AvStation,
} from "@/lib/domain/av";
import type { ServingOneRecord } from "@/lib/domain/serving-ones";

const kindSchema = z.enum(avStationKinds).nullable();
const categorySchema = z.enum(avStationCategories);
const slotSchema = z.enum(["primary", "partner"]).nullable();

export type WebcastLogin = {
  website: string;
  userName: string;
  changedBy: string;
  changedAt: string;
};

export type AvSession = {
  id: string;
  messageNumber: number;
  startsAt: string;
  endsAt: string;
  isOnline: boolean;
};

function toAssignedPerson(so: ServingOneRecord): AvAssignedPerson {
  return {
    servingOneId: so.id,
    name: so.name,
    registrationId: so.registrationId,
    registrationSlot: so.registrationSlot,
  };
}

// Loads the AV & Translation stations, per-message schedule assignments,
// serving ones, team metadata, and (when serves_av()) the webcast login.
export async function loadAvWorkspace(supabase: CoordinatorClient, trainingId: string) {
  const [
    stationsRes,
    assignmentsRes,
    sessionsRes,
    servingOnesRes,
    avServiceRespRes,
    coordinatorsRes,
    loginRes,
  ] = await Promise.all([
    supabase
      .from("av_stations")
      .select("id, kind, category, name, sort_order")
      .eq("training_id", trainingId)
      .order("sort_order")
      .order("name"),
    supabase
      .from("av_assignments")
      .select(
        "session_id, station_id, serving_one_id, position, created_at, sessions!inner(training_id)",
      )
      .eq("sessions.training_id", trainingId)
      .order("position")
      .order("created_at"),
    supabase
      .from("sessions")
      .select("id, message_number, starts_at, ends_at, is_online")
      .eq("training_id", trainingId)
      .order("message_number"),
    supabase
      .from("serving_ones")
      .select("id, name, registration_id, registration_slot")
      .eq("training_id", trainingId)
      .order("name"),
    supabase
      .from("service_responsibles")
      .select("serving_one_id, services!inner(training_id, kind)")
      .eq("services.training_id", trainingId)
      .in("services.kind", ["tech", "translation"]),
    supabase.from("coordinators").select("user_id, display_name, serves_av").order("display_name"),
    supabase
      .from("webcast_logins")
      .select("website, user_name, changed_by, changed_at")
      .eq("training_id", trainingId)
      .maybeSingle(),
  ]);

  if (stationsRes.error) throw stationsRes.error;
  if (assignmentsRes.error) throw assignmentsRes.error;
  if (sessionsRes.error) throw sessionsRes.error;
  if (servingOnesRes.error) throw servingOnesRes.error;
  if (avServiceRespRes.error) throw avServiceRespRes.error;
  if (coordinatorsRes.error) throw coordinatorsRes.error;
  if (loginRes.error) throw loginRes.error;

  const stations: AvStation[] = stationsRes.data.map((row) => ({
    id: row.id,
    kind: kindSchema.parse(row.kind),
    category: categorySchema.parse(row.category),
    name: row.name,
    sortOrder: row.sort_order,
  }));

  const sessions: AvSession[] = sessionsRes.data.map((row) => ({
    id: row.id,
    messageNumber: row.message_number,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isOnline: row.is_online,
  }));

  const servingOnes: ServingOneRecord[] = servingOnesRes.data.map((row) => ({
    id: row.id,
    name: row.name,
    registrationId: row.registration_id,
    registrationSlot: slotSchema.parse(row.registration_slot),
  }));

  const soById = new Map(servingOnes.map((so) => [so.id, so]));

  const assignmentsBySlot: Record<string, AvAssignedPerson[]> = {};
  for (const row of assignmentsRes.data) {
    const so = soById.get(row.serving_one_id);
    if (!so) continue;
    const key = avSlotKey(row.session_id, row.station_id);
    assignmentsBySlot[key] ??= [];
    assignmentsBySlot[key].push(toAssignedPerson(so));
  }

  const avServiceSeen = new Set<string>();
  const avServiceServingOnes: AvAssignedPerson[] = [];
  for (const row of avServiceRespRes.data) {
    if (avServiceSeen.has(row.serving_one_id)) continue;
    const so = soById.get(row.serving_one_id);
    if (!so) continue;
    avServiceSeen.add(row.serving_one_id);
    avServiceServingOnes.push(toAssignedPerson(so));
  }

  return {
    stations,
    sessions,
    assignmentsBySlot,
    servingOnes,
    avServiceServingOnes,
    coordinatorNames: coordinatorsRes.data.map((c) => c.display_name),
    avCoordinatorNames: coordinatorsRes.data.filter((c) => c.serves_av).map((c) => c.display_name),
    login: loginRes.data
      ? {
          website: loginRes.data.website,
          userName: loginRes.data.user_name,
          changedBy: loginRes.data.changed_by,
          changedAt: loginRes.data.changed_at,
        }
      : null,
  };
}

export type AvWorkspace = Awaited<ReturnType<typeof loadAvWorkspace>>;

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
