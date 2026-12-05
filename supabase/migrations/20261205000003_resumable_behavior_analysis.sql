create table public.coaching_analysis_progress(
 call_id uuid primary key references calls(id) on delete cascade,
 organization_id uuid not null references organizations(id) on delete cascade,
 rep_id uuid,transcript_id uuid not null references call_transcripts(id) on delete cascade,
 source_snapshot jsonb not null,parameters jsonb,checkpoint jsonb,
 completed boolean not null default false,lease_token uuid,lease_expires_at timestamptz,
 started_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.coaching_analysis_progress enable row level security;
revoke all on public.coaching_analysis_progress from public,anon,authenticated;
grant all on public.coaching_analysis_progress to service_role;

create function public.native_analysis_source_current(p_call uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare j coaching_analysis_progress; c calls; t call_transcripts;
begin
 select * into c from calls where id=p_call for update;
 select * into j from coaching_analysis_progress where call_id=p_call for update;
 if j.call_id is null or j.lease_token is distinct from p_token or j.lease_expires_at<now() then return false; end if;
 select * into t from call_transcripts where call_id=p_call and organization_id=c.organization_id order by created_at desc,id desc limit 1;
 return coalesce(c.organization_id=j.organization_id and c.rep_id is not distinct from j.rep_id and t.id=j.transcript_id
  and t.transcript_text=j.source_snapshot->>'transcript_text'
  and coalesce(t.structured_turns,'null'::jsonb)=coalesce(j.source_snapshot->'structured_turns','null'::jsonb)
  and coalesce(t.speaker_segments,'null'::jsonb)=coalesce(j.source_snapshot->'speaker_segments','null'::jsonb)
  and coalesce(c.metadata->>'behavior_request_id','')=coalesce(j.source_snapshot->>'request_id',''),false);
end $$;

create function public.claim_native_analysis_progress(p_call uuid,p_transcript uuid,p_snapshot jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare j coaching_analysis_progress; c calls; t call_transcripts; token uuid=gen_random_uuid(); same_source boolean;
begin
 select * into c from calls where id=p_call for update;
 if c.id is null then raise exception 'Conversation unavailable'; end if;
 select * into t from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1;
 if t.id is distinct from p_transcript or t.transcript_text is distinct from p_snapshot->>'transcript_text'
  or coalesce(t.structured_turns,'null'::jsonb) is distinct from coalesce(p_snapshot->'structured_turns','null'::jsonb)
  or coalesce(t.speaker_segments,'null'::jsonb) is distinct from coalesce(p_snapshot->'speaker_segments','null'::jsonb)
  or coalesce(c.metadata->>'behavior_request_id','')<>coalesce(p_snapshot->>'request_id','') then raise exception 'Analysis source changed'; end if;
 select * into j from coaching_analysis_progress where call_id=p_call for update;
 same_source=j.call_id is not null and j.transcript_id=p_transcript and j.rep_id is not distinct from c.rep_id and j.source_snapshot=p_snapshot;
 if same_source and j.completed then return jsonb_build_object('state','completed'); end if;
 if same_source and j.lease_token is not null and j.lease_expires_at>now() then return jsonb_build_object('state','busy'); end if;
 if not same_source then
  insert into coaching_analysis_progress(call_id,organization_id,rep_id,transcript_id,source_snapshot,lease_token,lease_expires_at)
  values(p_call,c.organization_id,c.rep_id,p_transcript,p_snapshot,token,now()+interval '4 minutes')
  on conflict(call_id) do update set organization_id=excluded.organization_id,rep_id=excluded.rep_id,transcript_id=excluded.transcript_id,source_snapshot=excluded.source_snapshot,
   parameters=null,checkpoint=null,completed=false,lease_token=token,lease_expires_at=excluded.lease_expires_at,started_at=now(),updated_at=now();
 else update coaching_analysis_progress set lease_token=token,lease_expires_at=now()+interval '4 minutes',updated_at=now() where call_id=p_call; end if;
 select * into j from coaching_analysis_progress where call_id=p_call;
 return jsonb_build_object('state','acquired','token',token,'parameters',j.parameters,'checkpoint',j.checkpoint,'startedAt',j.started_at);
end $$;

create function public.save_native_analysis_progress(p_call uuid,p_token uuid,p_parameters jsonb default null,p_checkpoint jsonb default null) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not native_analysis_source_current(p_call,p_token) then raise exception 'Analysis lease or source is no longer current'; end if;
 if octet_length(coalesce(p_checkpoint,'{}')::text)>4000000 then raise exception 'Behavioral checkpoint exceeds supported size'; end if;
 update coaching_analysis_progress set parameters=coalesce(p_parameters,parameters),checkpoint=coalesce(p_checkpoint,checkpoint),lease_token=null,lease_expires_at=null,updated_at=now() where call_id=p_call;
end $$;

create function public.complete_native_analysis_progress(p_lease uuid,p_job_id uuid,p_attempt_token uuid,p_organization_id uuid,p_call_id uuid,p_transcript_id uuid,p_transcript_hash text,p_result jsonb) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare result boolean; checkpoint jsonb;
begin
 if not native_analysis_source_current(p_call_id,p_lease) then raise exception 'Analysis lease or source is no longer current'; end if;
 select p.checkpoint into checkpoint from coaching_analysis_progress p where call_id=p_call_id;
 if checkpoint is null or checkpoint->>'version' is distinct from 'behavior-step-v1' or jsonb_typeof(checkpoint->'chunks') is distinct from 'array' then raise exception 'Behavioral source coverage is incomplete'; end if;
 if checkpoint->'pending' is distinct from 'null'::jsonb or coalesce((checkpoint->>'totalChunks')::integer,0) not between 1 and 100
  or jsonb_array_length(checkpoint->'chunks') is distinct from (checkpoint->>'totalChunks')::integer then raise exception 'Behavioral source coverage is incomplete'; end if;
 result=complete_call_analysis(p_job_id,p_attempt_token,p_organization_id,p_call_id,p_transcript_id,p_transcript_hash,p_result);
 update coaching_analysis_progress set completed=result,lease_token=null,lease_expires_at=null,updated_at=now() where call_id=p_call_id and lease_token=p_lease;
 return result;
end $$;
revoke all on function public.native_analysis_source_current(uuid,uuid),public.claim_native_analysis_progress(uuid,uuid,jsonb),public.save_native_analysis_progress(uuid,uuid,jsonb,jsonb),public.complete_native_analysis_progress(uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.native_analysis_source_current(uuid,uuid),public.claim_native_analysis_progress(uuid,uuid,jsonb),public.save_native_analysis_progress(uuid,uuid,jsonb,jsonb),public.complete_native_analysis_progress(uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb) to service_role;
