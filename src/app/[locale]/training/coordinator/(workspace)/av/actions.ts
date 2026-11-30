"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import type { FormState } from "@/features/coordinator/types";
import { requireAdminAuth, requireSectionAuth } from "@/lib/auth";
import { revealWebcastPassword, saveWebcastLogin } from "@/lib/av";
import { avStationCategories, avStationKinds, findAvStationPreset } from "@/lib/domain/av";

const id = z.uuid();
const slot = z.enum(["primary", "partner"]);
const nonEmptyName = z.string().trim().min(1).max(200);
const stationName = z.string().trim().min(1).max(100);
const regTargetSchema = z.tuple([z.uuid(), slot]);

function parseTarget(raw: string) {
  if (raw.startsWith("reg:")) {
    const parts = raw.slice(4).split(":");
    const [registrationId, registrationSlot] = regTargetSchema.parse(parts);
    return { kind: "registration" as const, registrationId, registrationSlot };
  }
  if (raw.startsWith("so:")) {
    return { kind: "serving_one" as const, servingOneId: id.parse(raw.slice(3)) };
  }
  if (raw.startsWith("name:")) {
    return { kind: "name" as const, name: nonEmptyName.parse(raw.slice(5)) };
  }
  throw new Error("Invalid AV assignment target");
}

// The webcast password, for a member serving in AV. Logged each time.
export async function showWebcastPassword(rawTrainingId: string) {
  const supabase = await requireSectionAuth("av");
  return revealWebcastPassword(supabase, id.parse(rawTrainingId));
}

const login = z.object({
  website: z.url().max(500),
  user_name: z.string().trim().min(1).max(200),
  password: z.string().max(200),
});

// Stores a new webcast login from Lebensstrom. Only AV-assigned members may.
export async function updateWebcastLogin(
  rawTrainingId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const supabase = await requireSectionAuth("av");
  const { data: av } = await supabase.rpc("serves_av");
  if (av !== true) return { status: "error" };
  const parsed = login.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error" };
  await saveWebcastLogin(supabase, id.parse(rawTrainingId), {
    website: parsed.data.website,
    userName: parsed.data.user_name,
    password: parsed.data.password,
  });
  refresh();
  return { status: "saved" };
}

const presetStationForm = z.object({ kind: z.enum(avStationKinds) });

// Admins only: adds one of the built-in AV or translation preset stations (such as Farsi).
export async function addAvPresetStation(rawTrainingId: string, form: FormData) {
  const supabase = await requireAdminAuth();
  const trainingId = id.parse(rawTrainingId);
  const parsed = presetStationForm.parse(Object.fromEntries(form));
  const preset = findAvStationPreset(parsed.kind);
  if (!preset) throw new Error("Unknown AV preset");

  const { error } = await supabase.from("av_stations").upsert(
    {
      training_id: trainingId,
      kind: preset.kind,
      category: preset.category,
      name: preset.defaultName,
      sort_order: preset.sortOrder,
    },
    { onConflict: "training_id,kind", ignoreDuplicates: true },
  );
  if (error) throw error;
  refresh();
}

const customStationForm = z.object({
  name: stationName,
  category: z.enum(avStationCategories),
});

// Admins only: adds a custom AV or translation station at the end of the schedule.
export async function addCustomAvStation(rawTrainingId: string, form: FormData) {
  const supabase = await requireAdminAuth();
  const trainingId = id.parse(rawTrainingId);
  const parsed = customStationForm.parse(Object.fromEntries(form));

  const { data: last, error: lastError } = await supabase
    .from("av_stations")
    .select("sort_order")
    .eq("training_id", trainingId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastError) throw lastError;

  const { error } = await supabase.from("av_stations").insert({
    training_id: trainingId,
    kind: null,
    category: parsed.category,
    name: parsed.name,
    sort_order: Math.max(6, last?.sort_order ?? 0) + 1,
  });
  if (error) throw error;
  refresh();
}

// Admins only: removes an AV or translation station (and any assignments in it).
export async function removeAvStation(form: FormData) {
  const supabase = await requireAdminAuth();
  const stationId = id.parse(form.get("id"));
  const { error } = await supabase.from("av_stations").delete().eq("id", stationId);
  if (error) throw error;
  refresh();
}

const assignAvForm = z.object({
  sessionId: z.uuid(),
  stationId: z.uuid(),
  target: z.string().min(1),
});

// Admins only: atomically assigns a registered person, serving one, or coordinator
// to an AV/translation station for one message.
export async function assignAvSlot(form: FormData) {
  const supabase = await requireAdminAuth();
  const parsed = assignAvForm.parse(Object.fromEntries(form));
  const target = parseTarget(parsed.target);

  if (target.kind === "registration") {
    const { error } = await supabase.rpc("assign_av_registration", {
      p_session: parsed.sessionId,
      p_station: parsed.stationId,
      p_registration: target.registrationId,
      p_slot: target.registrationSlot,
    });
    if (error) throw error;
  } else if (target.kind === "serving_one") {
    const { error } = await supabase.rpc("assign_av_person", {
      p_session: parsed.sessionId,
      p_station: parsed.stationId,
      p_serving_one: target.servingOneId,
    });
    if (error) throw error;
  } else {
    const { error } = await supabase.rpc("assign_av_unregistered", {
      p_session: parsed.sessionId,
      p_station: parsed.stationId,
      p_name: target.name,
    });
    if (error) throw error;
  }
  refresh();
}

const unregisteredAvForm = z.object({
  sessionId: z.uuid(),
  stationId: z.uuid(),
  person: nonEmptyName,
});

// Admins only: adds an unregistered serving one by name and assigns them to a slot.
export async function addUnregisteredAvSlot(form: FormData) {
  const supabase = await requireAdminAuth();
  const parsed = unregisteredAvForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("assign_av_unregistered", {
    p_session: parsed.sessionId,
    p_station: parsed.stationId,
    p_name: parsed.person,
  });
  if (error) throw error;
  refresh();
}

const removeAvSlotForm = z.object({
  sessionId: z.uuid(),
  stationId: z.uuid(),
  servingOneId: z.uuid(),
});

// Admins only: unassigns one serving one from an AV/translation slot.
export async function removeAvSlot(form: FormData) {
  const supabase = await requireAdminAuth();
  const parsed = removeAvSlotForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("unassign_av_person", {
    p_session: parsed.sessionId,
    p_station: parsed.stationId,
    p_serving_one: parsed.servingOneId,
  });
  if (error) throw error;
  refresh();
}
