-- Only the transcription worker can read unfinished windows. Never expose a
-- checkpoint as a user transcript or a source for behavioral measurements.
create table public.coaching_transcription_windows (
  call_id uuid not null references public.calls(id) on delete cascade,
  source_version text not null,
  part integer not null check(part between 0 and 23),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(call_id,source_version,part)
);
alter table public.coaching_transcription_windows enable row level security;
revoke all on public.coaching_transcription_windows from public,anon,authenticated;
grant all on public.coaching_transcription_windows to service_role;
