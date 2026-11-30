-- Track serving ones (registered or unregistered) per training, assign them
-- to services via a join table (keeping services.responsible_ones and
-- services.lead synced), auto-link them when a matching registration appears or
-- changes, and support manual linking/unlinking.

create or replace function normalize_person_name(p_name text) returns text
language sql
immutable
strict
set search_path = public
as $$
  select lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'));
$$;

create table serving_ones (
  id uuid primary key default gen_random_uuid(),
  training_id uuid not null references trainings (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  registration_id uuid references registrations (id) on delete set null,
  registration_slot text check (
    (registration_id is null and registration_slot is null)
    or (registration_id is not null and registration_slot in ('primary', 'partner'))
  ),
  created_at timestamptz not null default now()
);

create unique index serving_ones_training_reg_slot_uidx
  on serving_ones (training_id, registration_id, registration_slot)
  where registration_id is not null;

create unique index serving_ones_training_unlinked_name_uidx
  on serving_ones (training_id, normalize_person_name(name))
  where registration_id is null;

create index serving_ones_registration_idx
  on serving_ones (registration_id)
  where registration_id is not null;

create table service_responsibles (
  service_id uuid not null references services (id) on delete cascade,
  serving_one_id uuid not null references serving_ones (id) on delete cascade,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (service_id, serving_one_id)
);

create index service_responsibles_serving_one_idx
  on service_responsibles (serving_one_id);

create index service_responsibles_service_order_idx
  on service_responsibles (service_id, position, created_at);

-- RLS & privileges -----------------------------------------------------------

alter table serving_ones enable row level security;
alter table service_responsibles enable row level security;

create policy "coordinators select serving_ones" on serving_ones
  for select to authenticated using ((select is_coordinator()));
create policy "coordinators insert serving_ones" on serving_ones
  for insert to authenticated with check ((select is_coordinator()));
create policy "coordinators update serving_ones" on serving_ones
  for update to authenticated using ((select is_coordinator())) with check ((select is_coordinator()));
create policy "coordinators delete serving_ones" on serving_ones
  for delete to authenticated using ((select is_coordinator()));

create policy "coordinators select service_responsibles" on service_responsibles
  for select to authenticated using ((select is_coordinator()));
create policy "coordinators insert service_responsibles" on service_responsibles
  for insert to authenticated with check ((select is_coordinator()));
create policy "coordinators update service_responsibles" on service_responsibles
  for update to authenticated using ((select is_coordinator())) with check ((select is_coordinator()));
create policy "coordinators delete service_responsibles" on service_responsibles
  for delete to authenticated using ((select is_coordinator()));

revoke all on serving_ones, service_responsibles from public, anon;
grant select, insert, update, delete on serving_ones, service_responsibles to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['serving_ones', 'service_responsibles'] loop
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

-- Validation, name matching, and denormalized array sync ---------------------

create or replace function validate_serving_one() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.name := regexp_replace(btrim(coalesce(new.name, '')), '\s+', ' ', 'g');
  if new.name = '' or char_length(new.name) > 200 then
    raise exception 'serving one name must be 1..200 chars' using errcode = '22023';
  end if;

  if new.registration_id is not null then
    if not exists (
      select 1
      from registrations r
      where r.id = new.registration_id
        and r.training_id = new.training_id
        and r.status = 'active'
        and (
          new.registration_slot = 'primary'
          or (
            new.registration_slot = 'partner'
            and r.seat_type = 'shared'
            and btrim(coalesce(r.partner_first_name, '')) <> ''
            and btrim(coalesce(r.partner_last_name, '')) <> ''
          )
        )
    ) then
      raise exception 'serving_ones link requires an active matching registration slot'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger serving_ones_validate
  before insert or update on serving_ones
  for each row execute function validate_serving_one();

create or replace function sync_service_responsible_names(p_service uuid) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_names text[];
begin
  select coalesce(array_agg(so.name order by sr.position, sr.created_at, so.name), '{}')
  into v_names
  from service_responsibles sr
  join serving_ones so on so.id = sr.serving_one_id
  where sr.service_id = p_service;

  update services
  set
    responsible_ones = v_names,
    lead = coalesce(v_names[1], '')
  where id = p_service;
end;
$$;

create or replace function sync_services_for_serving_one(p_serving_one uuid) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_service uuid;
begin
  for v_service in
    select service_id
    from service_responsibles
    where serving_one_id = p_serving_one
  loop
    perform sync_service_responsible_names(v_service);
  end loop;
end;
$$;

-- Unlinks a serving one from its registration, merging into an existing
-- unlinked serving_ones row if one already exists with the same normalized name.
create or replace function merge_or_unlink_serving_one(p_serving_one uuid) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_so serving_ones%rowtype;
  v_existing_unlinked uuid;
  v_affected uuid[];
  v_service uuid;
begin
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

-- Returns the active registrant slot only when a single slot matches the name.
create or replace function find_unique_active_registration_slot(p_training uuid, p_name text)
returns table(registration_id uuid, registration_slot text, full_name text)
language sql
stable
security invoker
set search_path = public
as $$
  with candidates as (
    select
      r.id as registration_id,
      'primary'::text as registration_slot,
      regexp_replace(btrim(r.first_name || ' ' || r.last_name), '\s+', ' ', 'g') as full_name
    from registrations r
    where r.training_id = p_training
      and r.status = 'active'
      and btrim(r.first_name) <> '-'
    union all
    select
      r.id as registration_id,
      'partner'::text as registration_slot,
      regexp_replace(
        btrim(coalesce(r.partner_first_name, '') || ' ' || coalesce(r.partner_last_name, '')),
        '\s+',
        ' ',
        'g'
      ) as full_name
    from registrations r
    where r.training_id = p_training
      and r.status = 'active'
      and r.seat_type = 'shared'
      and btrim(coalesce(r.partner_first_name, '')) <> ''
      and btrim(coalesce(r.partner_first_name, '')) <> '-'
      and btrim(coalesce(r.partner_last_name, '')) <> ''
  ),
  matched as (
    select c.registration_id, c.registration_slot, c.full_name
    from candidates c
    where normalize_person_name(c.full_name) = normalize_person_name(p_name)
  )
  select m.registration_id, m.registration_slot, m.full_name
  from matched m
  where (select count(*) from matched) = 1;
$$;

-- Sync serving_ones when a registration is created, edited, switched off shared, or cancelled.
create or replace function sync_serving_ones_from_registration() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_so_id uuid;
  v_slot text;
  v_full text;
  v_match record;
begin
  perform pg_advisory_xact_lock(hashtext('serving_ones:' || new.training_id::text));

  if new.status = 'cancelled' then
    for v_so_id in
      select id from serving_ones where registration_id = new.id
    loop
      perform merge_or_unlink_serving_one(v_so_id);
    end loop;
    return new;
  end if;

  if new.status <> 'active' or btrim(new.first_name) = '-' then
    return new;
  end if;

  if new.seat_type <> 'shared' then
    for v_so_id in
      select id from serving_ones
      where registration_id = new.id and registration_slot = 'partner'
    loop
      perform merge_or_unlink_serving_one(v_so_id);
    end loop;
  end if;

  for v_slot, v_full in
    select s.slot, s.full_name
    from (
      select
        'primary'::text as slot,
        regexp_replace(btrim(new.first_name || ' ' || new.last_name), '\s+', ' ', 'g') as full_name
      union all
      select
        'partner'::text as slot,
        regexp_replace(
          btrim(coalesce(new.partner_first_name, '') || ' ' || coalesce(new.partner_last_name, '')),
          '\s+',
          ' ',
          'g'
        ) as full_name
      where new.seat_type = 'shared'
        and btrim(coalesce(new.partner_first_name, '')) <> ''
        and btrim(coalesce(new.partner_last_name, '')) <> ''
    ) s
  loop
    select id
    into v_so_id
    from serving_ones
    where training_id = new.training_id
      and registration_id = new.id
      and registration_slot = v_slot;

    if v_so_id is not null then
      update serving_ones
      set name = v_full
      where id = v_so_id
        and name is distinct from v_full;

      if found then
        perform sync_services_for_serving_one(v_so_id);
      end if;
    else
      select id
      into v_so_id
      from serving_ones
      where training_id = new.training_id
        and registration_id is null
        and normalize_person_name(name) = normalize_person_name(v_full)
      limit 1;

      if v_so_id is not null then
        select m.registration_id, m.registration_slot, m.full_name
        into v_match
        from find_unique_active_registration_slot(new.training_id, v_full) m;

        if v_match.registration_id = new.id and v_match.registration_slot = v_slot then
          update serving_ones
          set
            registration_id = new.id,
            registration_slot = v_slot,
            name = v_full
          where id = v_so_id;

          perform sync_services_for_serving_one(v_so_id);
        end if;
      end if;
    end if;
  end loop;

  return new;
end;
$$;

create trigger registrations_sync_serving_ones
  after insert or update of first_name, last_name, partner_first_name, partner_last_name, seat_type, status
  on registrations
  for each row execute function sync_serving_ones_from_registration();

-- Backfill existing services.responsible_ones into serving_ones + service_responsibles
do $$
declare
  v_srv record;
  v_entry record;
  v_match record;
  v_so_id uuid;
begin
  for v_srv in select id, training_id, responsible_ones from services loop
    for v_entry in
      select regexp_replace(btrim(person_name), '\s+', ' ', 'g') as clean_name, pos::integer as pos
      from unnest(v_srv.responsible_ones) with ordinality as u(person_name, pos)
      where btrim(person_name) <> ''
    loop
      v_match := null;
      select m.registration_id, m.registration_slot, m.full_name
      into v_match
      from find_unique_active_registration_slot(v_srv.training_id, v_entry.clean_name) m;

      if v_match.registration_id is not null then
        select id into v_so_id
        from serving_ones
        where training_id = v_srv.training_id
          and registration_id = v_match.registration_id
          and registration_slot = v_match.registration_slot;

        if v_so_id is null then
          insert into serving_ones (training_id, name, registration_id, registration_slot)
          values (v_srv.training_id, v_match.full_name, v_match.registration_id, v_match.registration_slot)
          returning id into v_so_id;
        end if;
      else
        select id into v_so_id
        from serving_ones
        where training_id = v_srv.training_id
          and registration_id is null
          and normalize_person_name(name) = normalize_person_name(v_entry.clean_name);

        if v_so_id is null then
          insert into serving_ones (training_id, name)
          values (v_srv.training_id, v_entry.clean_name)
          returning id into v_so_id;
        end if;
      end if;

      insert into service_responsibles (service_id, serving_one_id, position)
      values (v_srv.id, v_so_id, v_entry.pos)
      on conflict (service_id, serving_one_id) do nothing;
    end loop;

    perform sync_service_responsible_names(v_srv.id);
  end loop;
end;
$$;

-- Purge removes serving_ones (personal names) before anonymizing registrations.
create or replace function purge_personal_data(p_training uuid) returns void
language sql
security invoker
set search_path = public, extensions
as $$
  delete from serving_ones where training_id = p_training;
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

-- Coordinator RPCs -----------------------------------------------------------

create or replace function add_serving_one(p_training uuid, p_name text) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_clean text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_match record;
  v_so_id uuid;
begin
  if v_clean = '' or char_length(v_clean) > 200 then
    raise exception 'serving one name must be 1..200 chars' using errcode = '22023';
  end if;

  if not exists (select 1 from trainings where id = p_training) then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtext('serving_ones:' || p_training::text));

  select m.registration_id, m.registration_slot, m.full_name
  into v_match
  from find_unique_active_registration_slot(p_training, v_clean) m;

  if v_match.registration_id is not null then
    select id into v_so_id
    from serving_ones
    where training_id = p_training
      and registration_id = v_match.registration_id
      and registration_slot = v_match.registration_slot;

    if v_so_id is not null then
      return v_so_id;
    end if;

    select id into v_so_id
    from serving_ones
    where training_id = p_training
      and registration_id is null
      and normalize_person_name(name) = normalize_person_name(v_clean);

    if v_so_id is not null then
      update serving_ones
      set
        registration_id = v_match.registration_id,
        registration_slot = v_match.registration_slot,
        name = v_match.full_name
      where id = v_so_id;
      perform sync_services_for_serving_one(v_so_id);
      return v_so_id;
    end if;

    insert into serving_ones (training_id, name, registration_id, registration_slot)
    values (p_training, v_match.full_name, v_match.registration_id, v_match.registration_slot)
    returning id into v_so_id;
    return v_so_id;
  end if;

  select id into v_so_id
  from serving_ones
  where training_id = p_training
    and registration_id is null
    and normalize_person_name(name) = normalize_person_name(v_clean);

  if v_so_id is null then
    insert into serving_ones (training_id, name)
    values (p_training, v_clean)
    returning id into v_so_id;
  end if;

  return v_so_id;
end;
$$;

create or replace function assign_service_responsible_person(
  p_service uuid,
  p_serving_one uuid
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_srv_training uuid;
  v_so_training uuid;
  v_next_pos integer;
  v_count integer;
begin
  select training_id into v_srv_training from services where id = p_service;
  select training_id into v_so_training from serving_ones where id = p_serving_one;

  if v_srv_training is null or v_so_training is null then
    return;
  end if;

  if v_srv_training <> v_so_training then
    raise exception 'serving one belongs to a different training' using errcode = '22023';
  end if;

  if exists (
    select 1 from service_responsibles
    where service_id = p_service and serving_one_id = p_serving_one
  ) then
    return;
  end if;

  select count(*), coalesce(max(position), 0) + 1
  into v_count, v_next_pos
  from service_responsibles
  where service_id = p_service;

  if v_count >= 20 then
    raise exception 'a service may have at most 20 responsible ones' using errcode = '22023';
  end if;

  insert into service_responsibles (service_id, serving_one_id, position)
  values (p_service, p_serving_one, v_next_pos)
  on conflict (service_id, serving_one_id) do nothing;

  perform sync_service_responsible_names(p_service);
end;
$$;

create or replace function assign_service_registration(
  p_service uuid,
  p_registration uuid,
  p_slot text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_training uuid;
  v_reg registrations%rowtype;
  v_full text;
  v_so_id uuid;
begin
  if p_slot not in ('primary', 'partner') then
    raise exception 'invalid registration slot' using errcode = '22023';
  end if;

  select training_id into v_training from services where id = p_service;
  if v_training is null then
    return null;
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

  perform assign_service_responsible_person(p_service, v_so_id);
  return v_so_id;
end;
$$;

create or replace function assign_service_unregistered(
  p_service uuid,
  p_name text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_training uuid;
  v_so_id uuid;
begin
  select training_id into v_training from services where id = p_service;
  if v_training is null then
    return null;
  end if;

  v_so_id := add_serving_one(v_training, p_name);
  if v_so_id is not null then
    perform assign_service_responsible_person(p_service, v_so_id);
  end if;
  return v_so_id;
end;
$$;

create or replace function unassign_service_responsible(
  p_service uuid,
  p_serving_one uuid
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from service_responsibles
  where service_id = p_service
    and serving_one_id = p_serving_one;

  if found then
    perform sync_service_responsible_names(p_service);
  end if;
end;
$$;

create or replace function link_serving_one(
  p_serving_one uuid,
  p_registration uuid,
  p_slot text
) returns uuid
language plpgsql
security invoker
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

create or replace function unlink_serving_one(p_serving_one uuid) returns uuid
language sql
security invoker
set search_path = public
as $$
  select merge_or_unlink_serving_one(p_serving_one);
$$;

create or replace function remove_serving_one(p_serving_one uuid) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_affected uuid[];
  v_service uuid;
begin
  select coalesce(array_agg(service_id), '{}')
  into v_affected
  from service_responsibles
  where serving_one_id = p_serving_one;

  delete from serving_ones where id = p_serving_one;
  if found then
    foreach v_service in array v_affected loop
      perform sync_service_responsible_names(v_service);
    end loop;
  end if;
end;
$$;

-- Keep legacy string RPCs delegating to normalized serving_ones/service_responsibles.
create or replace function add_service_responsible(p_service uuid, p_person text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform assign_service_unregistered(p_service, p_person);
end;
$$;

create or replace function remove_service_responsible(p_service uuid, p_person text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_target text := coalesce(p_person, '');
begin
  delete from service_responsibles sr
  using serving_ones so
  where sr.service_id = p_service
    and sr.serving_one_id = so.id
    and (so.name = v_target or normalize_person_name(so.name) = normalize_person_name(v_target));

  if found then
    perform sync_service_responsible_names(p_service);
  end if;
end;
$$;

revoke all on function
  add_serving_one(uuid, text),
  assign_service_responsible_person(uuid, uuid),
  assign_service_registration(uuid, uuid, text),
  assign_service_unregistered(uuid, text),
  unassign_service_responsible(uuid, uuid),
  link_serving_one(uuid, uuid, text),
  unlink_serving_one(uuid),
  remove_serving_one(uuid),
  add_service_responsible(uuid, text),
  remove_service_responsible(uuid, text)
from public;

grant execute on function
  add_serving_one(uuid, text),
  assign_service_responsible_person(uuid, uuid),
  assign_service_registration(uuid, uuid, text),
  assign_service_unregistered(uuid, text),
  unassign_service_responsible(uuid, uuid),
  link_serving_one(uuid, uuid, text),
  unlink_serving_one(uuid),
  remove_serving_one(uuid),
  add_service_responsible(uuid, text),
  remove_service_responsible(uuid, text)
to authenticated, service_role;
