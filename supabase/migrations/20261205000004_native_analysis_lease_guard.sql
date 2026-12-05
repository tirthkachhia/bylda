create or replace function public.native_analysis_source_current(p_call uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare j coaching_analysis_progress; c calls; t call_transcripts;
begin
 select * into c from calls where id=p_call for update;
 select * into j from coaching_analysis_progress where call_id=p_call for update;
 if j.call_id is null or p_token is null or j.lease_token is distinct from p_token or j.lease_expires_at is null or j.lease_expires_at<=now() then return false; end if;
 select * into t from call_transcripts where call_id=p_call and organization_id=c.organization_id order by created_at desc,id desc limit 1;
 return coalesce(c.organization_id=j.organization_id and c.rep_id is not distinct from j.rep_id and t.id=j.transcript_id
  and t.transcript_text=j.source_snapshot->>'transcript_text'
  and coalesce(t.structured_turns,'null'::jsonb)=coalesce(j.source_snapshot->'structured_turns','null'::jsonb)
  and coalesce(t.speaker_segments,'null'::jsonb)=coalesce(j.source_snapshot->'speaker_segments','null'::jsonb)
  and coalesce(c.metadata->>'behavior_request_id','')=coalesce(j.source_snapshot->>'request_id',''),false);
end $$;