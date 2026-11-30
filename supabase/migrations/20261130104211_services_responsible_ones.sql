-- Responsible ones per service (multiple people) and the full 15 standard
-- service areas (splitting testing, outlines, outline payments, open-session
-- outlines, WhatsApp group, and translation into separate assignable rows).

alter table services
  drop constraint if exists services_kind_check;

alter table services
  add constraint services_kind_check check (kind in (
    'tech',
    'rules',
    'hymns',
    'verses',
    'questions',
    'testing',
    'name_tags',
    'outlines',
    'attendance',
    'groups',
    'outline_payments',
    'open_session_outlines',
    'whatsapp_group',
    'payments',
    'translation'
  )),
  add column responsible_ones text[] not null default '{}',
  add constraint services_responsible_ones_limit check (cardinality(responsible_ones) <= 20);

-- Preserve any existing single lead in responsible_ones while keeping lead in
-- sync for zero-downtime deploy compatibility.
update services
  set responsible_ones = array[btrim(lead)]
  where btrim(lead) <> ''
    and cardinality(responsible_ones) = 0;

-- Keep any coordinator-added custom rows after the 15 standard rows.
update services
  set sort_order = sort_order + 15
  where kind is null
    and sort_order <= 15;

-- Add missing standard rows to existing trainings and keep names and order up to date.
insert into services (training_id, kind, name, sort_order)
select t.id, k.kind, k.name, k.sort_order
from trainings t
cross join (values
  ('tech', 'Technik', 1),
  ('rules', 'Regeln', 2),
  ('hymns', 'Lieder', 3),
  ('verses', 'Versen', 4),
  ('questions', 'Fragen / Ankündigungen', 5),
  ('testing', 'Testing', 6),
  ('name_tags', 'Namensschilder', 7),
  ('outlines', 'Hefte', 8),
  ('attendance', 'Anwesenheit', 9),
  ('groups', 'Gruppen', 10),
  ('outline_payments', 'Heftebezahlung', 11),
  ('open_session_outlines', 'Gliederungen für offene Sitzungen', 12),
  ('whatsapp_group', 'WhatsApp-Gruppe', 13),
  ('payments', 'Bezahlung', 14),
  ('translation', 'Übersetzung', 15)
) as k (kind, name, sort_order)
on conflict (training_id, kind) do update
  set name = excluded.name,
      sort_order = excluded.sort_order;

-- Purge clears both responsible_ones and the legacy lead column.
create or replace function purge_personal_data(p_training uuid) returns void
language sql security invoker as $$
  update registrations set
    first_name = '-', last_name = '-',
    partner_first_name = case when seat_type = 'shared' then '-' end,
    partner_last_name = case when seat_type = 'shared' then '-' end,
    email = '-', phone = '', comments = '', waiver_reason = '', payer_name = '',
    fee_transaction = '', outline_transaction = '',
    edit_token_hash = encode(gen_random_bytes(32), 'hex')
  where training_id = p_training;
  update services set lead = '', responsible_ones = '{}' where training_id = p_training;
  update reimbursements set paid_by = '' where training_id = p_training;
$$;

-- Atomically adds one person to a service's responsible_ones array (respecting RLS).
create or replace function add_service_responsible(p_service uuid, p_person text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  trimmed text := btrim(coalesce(p_person, ''));
begin
  if trimmed = '' or char_length(trimmed) > 200 then
    raise exception 'responsible person name must be 1..200 chars' using errcode = '22023';
  end if;

  update services
  set
    responsible_ones = case
      when trimmed = any(responsible_ones) then responsible_ones
      else array_append(responsible_ones, trimmed)
    end,
    lead = coalesce(
      case
        when trimmed = any(responsible_ones) then responsible_ones[1]
        else (array_append(responsible_ones, trimmed))[1]
      end,
      ''
    )
  where id = p_service;
end;
$$;

-- Atomically removes one person from a service's responsible_ones array (respecting RLS).
create or replace function remove_service_responsible(p_service uuid, p_person text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  target text := coalesce(p_person, '');
begin
  update services
  set
    responsible_ones = array_remove(responsible_ones, target),
    lead = coalesce((array_remove(responsible_ones, target))[1], '')
  where id = p_service;
end;
$$;

revoke all on function add_service_responsible(uuid, text), remove_service_responsible(uuid, text) from public;
grant execute on function add_service_responsible(uuid, text), remove_service_responsible(uuid, text) to authenticated, service_role;
