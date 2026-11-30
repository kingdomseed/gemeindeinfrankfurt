-- Merge duplicate registrations safely without sending a cancellation email,
-- while preserving payments, waivers, notes, attendance, study groups,
-- serving-one assignments (services + AV), and audit history.

alter table registration_events
  drop constraint if exists registration_events_kind_check;

alter table registration_events
  add constraint registration_events_kind_check check (kind in (
    'fee_received', 'fee_unmarked', 'outline_received', 'outline_unmarked',
    'waiver_set', 'waiver_removed', 'payment_edited', 'edited', 'cancelled',
    'link_sent', 'merged'
  ));

create or replace function merge_registrations(
  p_keep uuid,
  p_duplicate uuid
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keep registrations%rowtype;
  v_dup registrations%rowtype;
  v_fee_paid boolean;
  v_fee_paid_on date;
  v_fee_tx text;
  v_outline_paid boolean;
  v_outline_paid_on date;
  v_outline_tx text;
  v_waiver fee_waiver;
  v_waiver_reason text;
  v_phone text;
  v_payer_name text;
  v_site_id uuid;
  v_comments text;
  v_so serving_ones%rowtype;
  v_valid_slot boolean;
  v_keep_name text;
  v_target_so uuid;
  v_affected uuid[];
  v_service uuid;
  v_actor_name text;
begin
  if not is_coordinator() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_keep = p_duplicate then
    raise exception 'cannot merge a registration with itself' using errcode = '22023';
  end if;

  perform 1
  from registrations
  where id in (p_keep, p_duplicate)
  order by id
  for update;

  select * into v_keep from registrations where id = p_keep;
  select * into v_dup from registrations where id = p_duplicate;

  if v_keep.id is null
    or v_dup.id is null
    or v_keep.status <> 'active'
    or v_dup.status <> 'active'
    or v_keep.training_id <> v_dup.training_id
  then
    return 'not_found';
  end if;

  perform pg_advisory_xact_lock(hashtext('serving_ones:' || v_keep.training_id::text));

  v_fee_paid := v_keep.fee_paid;
  v_fee_paid_on := v_keep.fee_paid_on;
  v_fee_tx := v_keep.fee_transaction;
  if v_keep.seat_type <> 'anaheim' then
    if not v_keep.fee_paid and v_dup.fee_paid then
      v_fee_paid := true;
      v_fee_paid_on := v_dup.fee_paid_on;
      v_fee_tx := v_dup.fee_transaction;
    elsif v_keep.fee_paid and v_dup.fee_paid and v_keep.fee_transaction = '' and v_dup.fee_transaction <> '' then
      v_fee_tx := v_dup.fee_transaction;
    end if;
  end if;

  v_outline_paid := v_keep.outline_paid;
  v_outline_paid_on := v_keep.outline_paid_on;
  v_outline_tx := v_keep.outline_transaction;
  if v_keep.outline_language is not null then
    if not v_keep.outline_paid and v_dup.outline_paid then
      v_outline_paid := true;
      v_outline_paid_on := v_dup.outline_paid_on;
      v_outline_tx := v_dup.outline_transaction;
    elsif v_keep.outline_paid and v_dup.outline_paid and v_keep.outline_transaction = '' and v_dup.outline_transaction <> '' then
      v_outline_tx := v_dup.outline_transaction;
    end if;
  end if;

  v_waiver := v_keep.waiver;
  v_waiver_reason := v_keep.waiver_reason;
  if v_keep.seat_type <> 'anaheim' and v_keep.waiver is null and v_dup.waiver is not null then
    v_waiver := v_dup.waiver;
    v_waiver_reason := v_dup.waiver_reason;
  end if;

  v_phone := v_keep.phone;
  if btrim(v_keep.phone) = '' and btrim(v_dup.phone) <> '' then
    v_phone := v_dup.phone;
  end if;

  v_payer_name := v_keep.payer_name;
  if btrim(v_keep.payer_name) = '' and btrim(v_dup.payer_name) <> '' then
    v_payer_name := v_dup.payer_name;
  end if;

  v_site_id := coalesce(v_keep.site_id, v_dup.site_id);

  v_comments := v_keep.comments;
  if btrim(v_keep.comments) = '' then
    v_comments := v_dup.comments;
  elsif btrim(v_dup.comments) <> '' and lower(btrim(v_keep.comments)) <> lower(btrim(v_dup.comments)) then
    v_comments := left(btrim(v_keep.comments) || E'\n' || btrim(v_dup.comments), 2000);
  end if;

  update registrations
  set
    fee_paid = v_fee_paid,
    fee_paid_on = v_fee_paid_on,
    fee_transaction = v_fee_tx,
    outline_paid = v_outline_paid,
    outline_paid_on = v_outline_paid_on,
    outline_transaction = v_outline_tx,
    waiver = v_waiver,
    waiver_reason = v_waiver_reason,
    phone = v_phone,
    payer_name = v_payer_name,
    site_id = v_site_id,
    comments = v_comments
  where id = p_keep;

  insert into attendance (registration_id, session_id, mark, recorded_by, recorded_at)
  select p_keep, session_id, mark, recorded_by, recorded_at
  from attendance
  where registration_id = p_duplicate
  on conflict (registration_id, session_id) do nothing;

  if not exists (select 1 from study_group_members where registration_id = p_keep) then
    update study_group_members
    set registration_id = p_keep
    where registration_id = p_duplicate;
  end if;

  for v_so in
    select * from serving_ones
    where registration_id = p_duplicate
    order by created_at
    for update
  loop
    v_valid_slot := false;
    v_keep_name := null;

    if v_so.registration_slot = 'primary' then
      v_valid_slot := true;
      v_keep_name := regexp_replace(btrim(v_keep.first_name || ' ' || v_keep.last_name), '\s+', ' ', 'g');
    elsif v_so.registration_slot = 'partner'
      and v_keep.seat_type = 'shared'
      and btrim(coalesce(v_keep.partner_first_name, '')) <> ''
      and btrim(coalesce(v_keep.partner_last_name, '')) <> ''
    then
      v_valid_slot := true;
      v_keep_name := regexp_replace(
        btrim(v_keep.partner_first_name || ' ' || v_keep.partner_last_name),
        '\s+',
        ' ',
        'g'
      );
    end if;

    if v_valid_slot then
      select id into v_target_so
      from serving_ones
      where training_id = v_keep.training_id
        and registration_id = p_keep
        and registration_slot = v_so.registration_slot;

      if v_target_so is not null then
        select coalesce(array_agg(service_id), '{}')
        into v_affected
        from service_responsibles
        where serving_one_id = v_so.id;

        insert into service_responsibles (service_id, serving_one_id, position, created_at)
        select sr.service_id, v_target_so, sr.position, sr.created_at
        from service_responsibles sr
        where sr.serving_one_id = v_so.id
        on conflict (service_id, serving_one_id) do nothing;

        insert into av_assignments (session_id, station_id, serving_one_id, position, created_at)
        select a.session_id, a.station_id, v_target_so, a.position, a.created_at
        from av_assignments a
        where a.serving_one_id = v_so.id
        on conflict (session_id, station_id, serving_one_id) do nothing;

        delete from serving_ones where id = v_so.id;

        foreach v_service in array v_affected loop
          perform sync_service_responsible_names(v_service);
        end loop;
        perform sync_services_for_serving_one(v_target_so);
      else
        update serving_ones
        set
          registration_id = p_keep,
          name = v_keep_name
        where id = v_so.id;

        perform sync_services_for_serving_one(v_so.id);
      end if;
    else
      perform merge_or_unlink_serving_one(v_so.id);
    end if;
  end loop;

  update registration_events
  set registration_id = p_keep
  where registration_id = p_duplicate;

  v_actor_name := coalesce((select display_name from coordinators where user_id = auth.uid()), '');
  insert into registration_events (registration_id, kind, actor_id, actor_name)
  values (p_keep, 'merged', auth.uid(), v_actor_name);

  delete from registrations where id = p_duplicate;

  return 'merged';
end;
$$;

revoke all on function merge_registrations(uuid, uuid) from public, anon;
grant execute on function merge_registrations(uuid, uuid) to authenticated, service_role;
