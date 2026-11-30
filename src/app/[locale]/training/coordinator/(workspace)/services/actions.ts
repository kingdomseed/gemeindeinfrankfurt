"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import type { FormState } from "@/features/coordinator/types";
import { requireSectionAuth } from "@/lib/auth";
import { revealWebcastPassword, saveWebcastLogin } from "@/lib/services";

const id = z.uuid();
const slot = z.enum(["primary", "partner"]);
const nonEmptyName = z.string().trim().min(1).max(200);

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
  throw new Error("Invalid assignment target");
}

const assignForm = z.object({ id: z.uuid(), target: z.string().min(1) });

// Atomically assigns a registered person, existing serving one, or named
// coordinator to a service.
export async function assignServiceResponsible(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = assignForm.parse(Object.fromEntries(form));
  const target = parseTarget(parsed.target);

  if (target.kind === "registration") {
    const { error } = await supabase.rpc("assign_service_registration", {
      p_service: parsed.id,
      p_registration: target.registrationId,
      p_slot: target.registrationSlot,
    });
    if (error) throw error;
  } else if (target.kind === "serving_one") {
    const { error } = await supabase.rpc("assign_service_responsible_person", {
      p_service: parsed.id,
      p_serving_one: target.servingOneId,
    });
    if (error) throw error;
  } else {
    const { error } = await supabase.rpc("assign_service_unregistered", {
      p_service: parsed.id,
      p_name: target.name,
    });
    if (error) throw error;
  }
  refresh();
}

const unregisteredAssignForm = z.object({ id: z.uuid(), person: nonEmptyName });

// Adds an unregistered serving one by name and assigns them to the service.
export async function addUnregisteredServiceResponsible(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = unregisteredAssignForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("assign_service_unregistered", {
    p_service: parsed.id,
    p_name: parsed.person,
  });
  if (error) throw error;
  refresh();
}

const unassignForm = z.object({ id: z.uuid(), servingOneId: z.uuid() });

// Atomically removes one serving one from a service.
export async function removeServiceResponsible(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = unassignForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("unassign_service_responsible", {
    p_service: parsed.id,
    p_serving_one: parsed.servingOneId,
  });
  if (error) throw error;
  refresh();
}

const newServingOneForm = z.object({ name: nonEmptyName });

// Adds a serving one (auto-linking if an unambiguous registration matches).
export async function addServingOne(rawTrainingId: string, form: FormData) {
  const supabase = await requireSectionAuth("services");
  const trainingId = id.parse(rawTrainingId);
  const parsed = newServingOneForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("add_serving_one", {
    p_training: trainingId,
    p_name: parsed.name,
  });
  if (error) throw error;
  refresh();
}

const linkServingOneForm = z.object({ servingOneId: z.uuid(), target: z.string().min(1) });

// Links an unlinked serving one to an active registration slot (merging if needed).
export async function linkServingOne(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = linkServingOneForm.parse(Object.fromEntries(form));
  const [registrationId, registrationSlot] = regTargetSchema.parse(parsed.target.split(":"));
  const { error } = await supabase.rpc("link_serving_one", {
    p_serving_one: parsed.servingOneId,
    p_registration: registrationId,
    p_slot: registrationSlot,
  });
  if (error) throw error;
  refresh();
}

const servingOneIdForm = z.object({ servingOneId: z.uuid() });

// Unlinks a serving one from its registration while keeping service assignments.
export async function unlinkServingOne(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = servingOneIdForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("unlink_serving_one", {
    p_serving_one: parsed.servingOneId,
  });
  if (error) throw error;
  refresh();
}

// Deletes a serving one record and removes them from any services.
export async function removeServingOne(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const parsed = servingOneIdForm.parse(Object.fromEntries(form));
  const { error } = await supabase.rpc("remove_serving_one", {
    p_serving_one: parsed.servingOneId,
  });
  if (error) throw error;
  refresh();
}

const newService = z.object({ name: z.string().trim().min(1).max(100) });

// Adds a service at the end of the list.
export async function addService(rawTrainingId: string, form: FormData) {
  const supabase = await requireSectionAuth("services");
  const trainingId = id.parse(rawTrainingId);
  const parsed = newService.parse(Object.fromEntries(form));
  const { data: last } = await supabase
    .from("services")
    .select("sort_order")
    .eq("training_id", trainingId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await supabase.from("services").insert({
    training_id: trainingId,
    name: parsed.name,
    sort_order: (last?.sort_order ?? 0) + 1,
  });
  if (error) throw error;
  refresh();
}

// Removes a service.
export async function removeService(form: FormData) {
  const supabase = await requireSectionAuth("services");
  const serviceId = id.parse(form.get("id"));
  const { error } = await supabase.from("services").delete().eq("id", serviceId);
  if (error) throw error;
  refresh();
}

// The webcast password, for a coordinator serving in AV. Logged each time.
export async function showWebcastPassword(rawTrainingId: string) {
  const supabase = await requireSectionAuth("services");
  return revealWebcastPassword(supabase, id.parse(rawTrainingId));
}

const login = z.object({
  website: z.url().max(500),
  user_name: z.string().trim().min(1).max(200),
  password: z.string().max(200),
});

// Stores a new webcast login from Lebensstrom. Only AV coordinators may.
export async function updateWebcastLogin(
  rawTrainingId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const supabase = await requireSectionAuth("services");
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
