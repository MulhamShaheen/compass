-- The writer can execute this operation without direct checkpoint or step writes.
create function public.mcp_complete_next_step(p_step uuid, p_quest uuid, p_minutes integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  saved_title text;
  profile public.profiles;
  recorded_at timestamptz;
  prior_minutes integer;
  game_day integer;
  cp_count bigint;
  quest_count bigint;
  points numeric;
begin
  if owner_id is null or p_step is null or p_quest is null or p_minutes is null
      or p_minutes not between 0 and 1440 then
    raise exception 'Invalid completion arguments' using errcode = '22023';
  end if;
  -- Match the lock order of write_today_next_step, including when a phone edits a step.
  perform 1 from public.quests where user_id = owner_id and id = p_quest for share;
  perform pg_advisory_xact_lock(hashtextextended('today:' || owner_id::text, 0));
  select minutes into prior_minutes from public.checkpoints
    where user_id = owner_id and id = p_step and quest_id = p_quest
      and source = 'manual' and source_ref = 'next-step:' || p_step::text;
  if found then
    if prior_minutes = p_minutes then return p_step; end if;
    return null;
  end if;

  select title into saved_title from public.today_next_steps
    where user_id = owner_id and id = p_step and quest_id = p_quest;
  if not found then return null; end if;
  select * into strict profile from public.profiles where user_id = owner_id;
  recorded_at := now() + profile.dev_day_offset * interval '24 hours';
  if not public.write_today_next_step(p_step, null, jsonb_build_object(
      'quest_id', p_quest, 'title', saved_title, 'minutes', p_minutes,
      'occurred_at', recorded_at, 'created_at', recorded_at, 'is_milestone', false
  )) then return null; end if;

  -- Mirror syncUnlocks for this transaction. Log each newly earned feature once.
  if profile.prologue_completed_at is null then return p_step; end if;
  game_day := (recorded_at at time zone profile.timezone)::date
    - (profile.prologue_completed_at at time zone profile.timezone)::date + 1;
  select count(*), count(distinct cp.quest_id),
    coalesce(sum(case when cp.minutes > 0 then round(cp.minutes / 6.0) else 2 end
      + case when cp.is_milestone then 25 else 0 end), 0)
    into cp_count, quest_count, points
    from public.checkpoints cp join public.quests q on q.id = cp.quest_id
    where cp.user_id = owner_id and q.type <> 'system';
  select points + coalesce(sum(round(extract(epoch from (e.ends_at - e.starts_at)) / 360)), 0)
    into points from public.compass_events e left join public.quests q on q.id = e.quest_id
    where e.user_id = owner_id and e.completed_at is not null and e.checkpoint_id is null
      and q.type is distinct from 'system';
  with eligible(feature, title, body, met) as (values
    ('prompts_rotate','Logbook prompts','Another question will wait for you tomorrow.',
      exists(select 1 from public.journal_entries where user_id = owner_id)),
    ('habits','Habits','Small things, done daily. Pick one to keep and one to starve.',
      game_day >= 3 or (select count(*) from public.weather_logs where user_id = owner_id) >= 2),
    ('side_quests','Side quests','Not every thread is the main story.', cp_count >= 3 or game_day >= 4),
    ('character','Character','Your attributes are waking up.', points >= 50),
    ('where_life_goes','Where life goes','Here''s where your time went.',
      (cp_count >= 5 and quest_count >= 2) or game_day >= 7),
    ('weekly_review','Weekly review','Five minutes to look back at the week and choose the next one.',game_day >= 7),
    ('calendar','Calendar','Want Compass to see your busy and free time?',
      exists(select 1 from public.weekly_reviews where user_id = owner_id))
  ), fresh as (
    insert into public.unlocks(user_id, feature, unlocked_at)
      select owner_id, feature, recorded_at from eligible where met
      on conflict do nothing returning feature
  )
  insert into public.checkpoints(user_id, quest_id, title, note, source, occurred_at, created_at)
    select owner_id, prologue.id, 'Unlocked: ' || e.title, e.body, 'system', recorded_at, recorded_at
    from fresh join eligible e using(feature)
    cross join lateral (select id from public.quests where user_id = owner_id and type = 'system' order by id limit 1) prologue;
  return p_step;
end $$;
revoke all on function public.mcp_complete_next_step(uuid,uuid,integer) from public, anon, authenticated, compass_mcp_reader;
grant execute on function public.mcp_complete_next_step(uuid,uuid,integer) to compass_mcp_writer;
