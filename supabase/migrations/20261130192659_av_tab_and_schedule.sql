-- Dedicated AV tab & AV/translation schedule:
-- - Admins manage AV/translation stations and assign serving ones per message.
-- - Admins and members marked serves_av read the AV tab and its workspace links.
-- - Webcast login access remains strictly serves_av() only.

create or replace function is_coordinator_admin() returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from coordinators
    where user_id = auth.uid() and (role = 'admin' or is_admin)
  );
$$;

-- AV & Translation stations ---------------------------------------------------

create table av_stations (
  id uuid primary key default gen_random_uuid(),
  training_id uuid not null references trainings (id) on delete cascade,
  kind text check (kind in (
    'webcast', 'zoom', 'sound_slides', 'translation_en', 'translation_ru', 'translation_fa'
  )),
  category text not null default 'av' check (category in ('av', 'translation')),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (training_id, kind)
);

create index av_stations_training_order_idx
  on av_stations (training_id, sort_order, name);

insert into av_stations (training_id, kind, category, name, sort_order)
select t.id, s.kind, s.category, s.name, s.sort_order
from trainings t
cross join (values
  ('webcast', 'av', 'Webcast', 1),
  ('zoom', 'av', 'Zoom', 2),
  ('sound_slides', 'av', 'Ton & Folien', 3),
  ('translation_en', 'translation', 'Übersetzung: Englisch', 4),
  ('translation_ru', 'translation', 'Übersetzung: Russisch', 5)
) as s (kind, category, name, sort_order)
where not exists (select 1 from av_stations existing where existing.training_id = t.id);

-- AV & Translation assignments per message ------------------------------------

create table av_assignments (
  session_id uuid not null references sessions (id) on delete cascade,
  station_id uuid not null references av_stations (id) on delete cascade,
  serving_one_id uuid not null references serving_ones (id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (session_id, station_id, serving_one_id)
);

create index av_assignments_station_idx
  on av_assignments (station_id);

create index av_assignments_serving_one_idx
  on av_assignments (serving_one_id);

create index av_assignments_session_station_order_idx
  on av_assignments (session_id, station_id, position, created_at);

create or replace function validate_av_assignment() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_session_training uuid;
  v_station_training uuid;
  v_so_training uuid;
begin
  select training_id into v_session_training from sessions where id = new.session_id;
  select training_id into v_station_training from av_stations where id = new.station_id;
  select training_id into v_so_training from serving_ones where id = new.serving_one_id;

  if v_session_training is null
    or v_station_training is null
    or v_so_training is null
    or v_session_training <> v_station_training
    or v_session_training <> v_so_training
  then
    raise exception 'session, station, and serving one must belong to the same training'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger av_assignments_validate
  before insert or update on av_assignments
  for each row execute function validate_av_assignment();

-- RLS, privileges & Realtime --------------------------------------------------

alter table av_stations enable row level security;
alter table av_assignments enable row level security;

create policy "admins and AV read av_stations" on av_stations
  for select to authenticated using ((select is_coordinator_admin()) or (select serves_av()));
create policy "admins add av_stations" on av_stations
  for insert to authenticated with check ((select is_coordinator_admin()));
create policy "admins change av_stations" on av_stations
  for update to authenticated
  using ((select is_coordinator_admin())) with check ((select is_coordinator_admin()));
create policy "admins remove av_stations" on av_stations
  for delete to authenticated using ((select is_coordinator_admin()));

create policy "admins and AV read av_assignments" on av_assignments
  for select to authenticated using ((select is_coordinator_admin()) or (select serves_av()));
create policy "admins add av_assignments" on av_assignments
  for insert to authenticated with check ((select is_coordinator_admin()));
create policy "admins change av_assignments" on av_assignments
  for update to authenticated
  using ((select is_coordinator_admin())) with check ((select is_coordinator_admin()));
create policy "admins remove av_assignments" on av_assignments
  for delete to authenticated using ((select is_coordinator_admin()));

revoke all on av_stations, av_assignments from public, anon;
grant select, insert, update, delete on av_stations, av_assignments to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['av_stations', 'av_assignments'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end;
$$;

-- External links support for 'av' section ------------------------------------

alter table training_links
  drop constraint if exists training_links_section_check;

alter table training_links
  add constraint training_links_section_check check (
    section in (
      'overview', 'registrations', 'outlines', 'groups', 'attendance',
      'messages', 'testing', 'services', 'av', 'emails', 'report', 'setup'
    )
  );

drop policy if exists "coordinators read training_links" on training_links;
drop policy if exists "coordinators add training_links" on training_links;
drop policy if exists "coordinators remove training_links" on training_links;

create policy "coordinators read training_links" on training_links
  for select to authenticated using (
    case
      when section = 'av' then (select is_coordinator_admin()) or (select serves_av())
      else (select is_coordinator())
    end
  );
create policy "coordinators add training_links" on training_links
  for insert to authenticated with check (
    case
      when section = 'av' then (select is_coordinator_admin()) or (select serves_av())
      else (select is_coordinator())
    end
  );
create policy "coordinators remove training_links" on training_links
  for delete to authenticated using (
    case
      when section = 'av' then (select is_coordinator_admin()) or (select serves_av())
      else (select is_coordinator())
    end
  );

-- Atomic AV assignment RPCs (Admin only) --------------------------------------

create or replace function assign_av_person(
  p_session uuid,
  p_station uuid,
  p_serving_one uuid
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_sess_training uuid;
  v_stat_training uuid;
  v_so_training uuid;
  v_next_pos integer;
  v_count integer;
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator_admin() then
    raise exception 'Only admins can manage AV assignments' using errcode = '42501';
  end if;

  select training_id into v_sess_training from sessions where id = p_session;
  select training_id into v_stat_training from av_stations where id = p_station;
  select training_id into v_so_training from serving_ones where id = p_serving_one;

  if v_sess_training is null or v_stat_training is null or v_so_training is null then
    return;
  end if;

  if v_sess_training <> v_stat_training or v_sess_training <> v_so_training then
    raise exception 'session, station, and serving one must belong to the same training'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from av_assignments
    where session_id = p_session
      and station_id = p_station
      and serving_one_id = p_serving_one
  ) then
    return;
  end if;

  select count(*), coalesce(max(position), 0) + 1
  into v_count, v_next_pos
  from av_assignments
  where session_id = p_session and station_id = p_station;

  if v_count >= 10 then
    raise exception 'an AV slot may have at most 10 assigned serving ones' using errcode = '22023';
  end if;

  insert into av_assignments (session_id, station_id, serving_one_id, position)
  values (p_session, p_station, p_serving_one, v_next_pos)
  on conflict (session_id, station_id, serving_one_id) do nothing;
end;
$$;

create or replace function assign_av_registration(
  p_session uuid,
  p_station uuid,
  p_registration uuid,
  p_slot text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_training uuid;
  v_stat_training uuid;
  v_reg registrations%rowtype;
  v_full text;
  v_so_id uuid;
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator_admin() then
    raise exception 'Only admins can manage AV assignments' using errcode = '42501';
  end if;

  if p_slot not in ('primary', 'partner') then
    raise exception 'invalid registration slot' using errcode = '22023';
  end if;

  select training_id into v_training from sessions where id = p_session;
  select training_id into v_stat_training from av_stations where id = p_station;
  if v_training is null or v_stat_training is null then
    return null;
  end if;
  if v_training <> v_stat_training then
    raise exception 'session and station belong to different trainings' using errcode = '22023';
  end if;

  select *
  into v_reg
  from registrations
  where id = p_registration
    and training_id = v_training
    and status = 'active';

  if not found then
    return null;
  end if;

  if p_slot = 'primary' then
    v_full := regexp_replace(btrim(v_reg.first_name || ' ' || v_reg.last_name), '\s+', ' ', 'g');
  else
    if v_reg.seat_type <> 'shared'
      or btrim(coalesce(v_reg.partner_first_name, '')) = ''
      or btrim(coalesce(v_reg.partner_last_name, '')) = ''
    then
      raise exception 'registration has no partner slot' using errcode = '22023';
    end if;
    v_full := regexp_replace(
      btrim(v_reg.partner_first_name || ' ' || v_reg.partner_last_name),
      '\s+',
      ' ',
      'g'
    );
  end if;

  perform pg_advisory_xact_lock(hashtext('serving_ones:' || v_training::text));

  select id into v_so_id
  from serving_ones
  where training_id = v_training
    and registration_id = p_registration
    and registration_slot = p_slot;

  if v_so_id is null then
    select id into v_so_id
    from serving_ones
    where training_id = v_training
      and registration_id is null
      and normalize_person_name(name) = normalize_person_name(v_full)
    limit 1;

    if v_so_id is not null then
      update serving_ones
      set
        registration_id = p_registration,
        registration_slot = p_slot,
        name = v_full
      where id = v_so_id;
      perform sync_services_for_serving_one(v_so_id);
    else
      insert into serving_ones (training_id, name, registration_id, registration_slot)
      values (v_training, v_full, p_registration, p_slot)
      returning id into v_so_id;
    end if;
  end if;

  perform assign_av_person(p_session, p_station, v_so_id);
  return v_so_id;
end;
$$;

create or replace function assign_av_unregistered(
  p_session uuid,
  p_station uuid,
  p_name text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_training uuid;
  v_stat_training uuid;
  v_so_id uuid;
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator_admin() then
    raise exception 'Only admins can manage AV assignments' using errcode = '42501';
  end if;

  select training_id into v_training from sessions where id = p_session;
  select training_id into v_stat_training from av_stations where id = p_station;
  if v_training is null or v_stat_training is null then
    return null;
  end if;
  if v_training <> v_stat_training then
    raise exception 'session and station belong to different trainings' using errcode = '22023';
  end if;

  v_so_id := add_serving_one(v_training, p_name);
  if v_so_id is not null then
    perform assign_av_person(p_session, p_station, v_so_id);
  end if;
  return v_so_id;
end;
$$;

create or replace function unassign_av_person(
  p_session uuid,
  p_station uuid,
  p_serving_one uuid
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator_admin() then
    raise exception 'Only admins can manage AV assignments' using errcode = '42501';
  end if;

  delete from av_assignments
  where session_id = p_session
    and station_id = p_station
    and serving_one_id = p_serving_one;
end;
$$;

revoke all on function
  assign_av_person(uuid, uuid, uuid),
  assign_av_registration(uuid, uuid, uuid, text),
  assign_av_unregistered(uuid, uuid, text),
  unassign_av_person(uuid, uuid, uuid)
from public, anon;

grant execute on function
  assign_av_person(uuid, uuid, uuid),
  assign_av_registration(uuid, uuid, uuid, text),
  assign_av_unregistered(uuid, uuid, text),
  unassign_av_person(uuid, uuid, uuid)
to authenticated, service_role;

-- Preserve av_assignments when serving_ones rows merge -----------------------

create or replace function merge_or_unlink_serving_one(p_serving_one uuid) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_so serving_ones%rowtype;
  v_existing_unlinked uuid;
  v_affected uuid[];
  v_service uuid;
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator() then
    return null;
  end if;

  select *
  into v_so
  from serving_ones
  where id = p_serving_one
  for update;

  if not found then
    return null;
  end if;

  if v_so.registration_id is null then
    return v_so.id;
  end if;

  perform pg_advisory_xact_lock(hashtext('serving_ones:' || v_so.training_id::text));

  select coalesce(array_agg(service_id), '{}')
  into v_affected
  from service_responsibles
  where serving_one_id = v_so.id;

  select id
  into v_existing_unlinked
  from serving_ones
  where training_id = v_so.training_id
    and registration_id is null
    and id <> v_so.id
    and normalize_person_name(name) = normalize_person_name(v_so.name)
  limit 1;

  if v_existing_unlinked is not null then
    insert into service_responsibles (service_id, serving_one_id, position, created_at)
    select sr.service_id, v_existing_unlinked, sr.position, sr.created_at
    from service_responsibles sr
    where sr.serving_one_id = v_so.id
    on conflict (service_id, serving_one_id) do nothing;

    insert into av_assignments (session_id, station_id, serving_one_id, position, created_at)
    select a.session_id, a.station_id, v_existing_unlinked, a.position, a.created_at
    from av_assignments a
    where a.serving_one_id = v_so.id
    on conflict (session_id, station_id, serving_one_id) do nothing;

    delete from serving_ones where id = v_so.id;

    foreach v_service in array v_affected loop
      perform sync_service_responsible_names(v_service);
    end loop;

    return v_existing_unlinked;
  end if;

  update serving_ones
  set
    registration_id = null,
    registration_slot = null
  where id = v_so.id;

  return v_so.id;
end;
$$;

create or replace function link_serving_one(
  p_serving_one uuid,
  p_registration uuid,
  p_slot text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_so serving_ones%rowtype;
  v_reg registrations%rowtype;
  v_full text;
  v_existing uuid;
  v_affected uuid[];
  v_service uuid;
begin
  if current_user in ('anon', 'authenticated') and not is_coordinator() then
    return null;
  end if;

  if p_slot not in ('primary', 'partner') then
    raise exception 'invalid registration slot' using errcode = '22023';
  end if;

  select * into v_so from serving_ones where id = p_serving_one for update;
  if not found then
    return null;
  end if;

  select * into v_reg
  from registrations
  where id = p_registration
    and training_id = v_so.training_id
    and status = 'active';
  if not found then
    return null;
  end if;

  if p_slot = 'primary' then
    v_full := regexp_replace(btrim(v_reg.first_name || ' ' || v_reg.last_name), '\s+', ' ', 'g');
  else
    if v_reg.seat_type <> 'shared'
      or btrim(coalesce(v_reg.partner_first_name, '')) = ''
      or btrim(coalesce(v_reg.partner_last_name, '')) = ''
    then
      raise exception 'registration has no partner slot' using errcode = '22023';
    end if;
    v_full := regexp_replace(
      btrim(v_reg.partner_first_name || ' ' || v_reg.partner_last_name),
      '\s+',
      ' ',
      'g'
    );
  end if;

  perform pg_advisory_xact_lock(hashtext('serving_ones:' || v_so.training_id::text));

  select id into v_existing
  from serving_ones
  where training_id = v_so.training_id
    and registration_id = p_registration
    and registration_slot = p_slot;

  select coalesce(array_agg(service_id), '{}')
  into v_affected
  from service_responsibles
  where serving_one_id = p_serving_one;

  if v_existing is not null and v_existing <> p_serving_one then
    insert into service_responsibles (service_id, serving_one_id, position, created_at)
    select sr.service_id, v_existing, sr.position, sr.created_at
    from service_responsibles sr
    where sr.serving_one_id = p_serving_one
    on conflict (service_id, serving_one_id) do nothing;

    insert into av_assignments (session_id, station_id, serving_one_id, position, created_at)
    select a.session_id, a.station_id, v_existing, a.position, a.created_at
    from av_assignments a
    where a.serving_one_id = p_serving_one
    on conflict (session_id, station_id, serving_one_id) do nothing;

    delete from serving_ones where id = p_serving_one;

    update serving_ones
    set name = v_full
    where id = v_existing
      and name is distinct from v_full;

    foreach v_service in array v_affected loop
      perform sync_service_responsible_names(v_service);
    end loop;
    perform sync_services_for_serving_one(v_existing);

    return v_existing;
  end if;

  update serving_ones
  set
    registration_id = p_registration,
    registration_slot = p_slot,
    name = v_full
  where id = p_serving_one;

  perform sync_services_for_serving_one(p_serving_one);
  return p_serving_one;
end;
$$;

-- Copy last training now copies av_stations (without assignments) -----------

create or replace function copy_training(p_source uuid, p_slug text, p_title jsonb, p_shift interval)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  new_id uuid;
begin
  insert into trainings (slug, title, fee_cents, outline_price_cents, payee_name,
                         payee_iban, payment_reference, venue, rules)
  select p_slug, p_title, fee_cents, outline_price_cents, payee_name,
         payee_iban, payment_reference, venue, rules
  from trainings where id = p_source
  returning id into new_id;

  insert into sessions (training_id, message_number, starts_at, ends_at, is_tested, is_online)
  select new_id, message_number, starts_at + p_shift, ends_at + p_shift, is_tested, is_online
  from sessions where training_id = p_source;

  insert into localities (training_id, name, is_home)
  select new_id, name, is_home from localities where training_id = p_source;

  insert into training_sites (training_id, name, sort_order)
  select new_id, name, sort_order from training_sites where training_id = p_source;

  insert into services (training_id, kind, name, sort_order)
  select new_id, kind, name, sort_order from services where training_id = p_source;

  insert into av_stations (training_id, kind, category, name, sort_order)
  select new_id, kind, category, name, sort_order from av_stations where training_id = p_source;

  return new_id;
end;
$$;
