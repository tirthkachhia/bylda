create or replace function public.complete_coaching_canonical_chunk(p_job uuid,p_token uuid,p_chunk integer,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.coaching_canonical_jobs; c public.calls; t public.call_transcripts; combined jsonb; chunk jsonb; observation jsonb; run uuid; turn_count integer; withheld integer;
begin
 select * into j from coaching_canonical_jobs where id=p_job for update;
 -- A lost lease is terminal for this attempt. SQLSTATE 40001 asks the
 -- caller to replay the transaction, but the same token cannot become valid.
 if not found or j.status is distinct from 'processing' or p_token is null
    or j.lease_token is distinct from p_token or j.lease_expires_at is null
    or j.lease_expires_at <= clock_timestamp() then
  return jsonb_build_object('state','superseded');
 end if;
 select * into c from calls where id=j.call_id for update;
 select * into t from call_transcripts where call_id=c.id and organization_id=c.organization_id order by created_at desc,id desc limit 1 for update;
 if t.id is distinct from j.transcript_id or t.transcript_text is distinct from j.source_snapshot->>'transcript_text' or c.rep_id is distinct from j.rep_id
  or coalesce(t.structured_turns,'null'::jsonb) is distinct from coalesce(j.source_snapshot->'structured_turns','null'::jsonb) then
  update coaching_canonical_jobs set status='failed',lease_token=null,lease_expires_at=null,error_message='Transcript or representative changed; retry using the current source.',updated_at=now() where id=j.id;
  return jsonb_build_object('state','superseded');
 end if;
 if p_chunk is distinct from jsonb_array_length(j.results) or p_result->>'version' is distinct from 'canonical-v1' or p_result->>'complete' is distinct from 'true'
  or jsonb_typeof(p_result->'observations') is distinct from 'array' or jsonb_typeof(p_result->'covered_turn_ids') is distinct from 'array' then raise exception 'Incomplete canonical source chunk'; end if;
 combined=j.results||jsonb_build_array(p_result);
 if jsonb_array_length(combined)<j.chunks then
  update coaching_canonical_jobs set results=combined,status='queued',lease_token=null,lease_expires_at=null,updated_at=now() where id=j.id;
  return jsonb_build_object('state','processing','nextChunk',jsonb_array_length(combined),'chunks',j.chunks);
 end if;
 select sum(jsonb_array_length(value->'covered_turn_ids')),sum(coalesce((value->>'withheld')::integer,0)) into turn_count,withheld from jsonb_array_elements(combined);
 insert into coaching_canonical_runs(organization_id,call_id,rep_id,transcript_id,rule_version,call_occurred_at,started_at,source_snapshot,coverage,models)
 values(j.organization_id,j.call_id,j.rep_id,j.transcript_id,'canonical-v1',coalesce(c.started_at,c.created_at),j.started_at,j.source_snapshot,
  jsonb_build_object('complete',true,'chunks',j.chunks,'analyzed_turns',turn_count,'withheld',withheld,'denominator','independently verified detected opportunities, not exhaustive exposure'),
  (select coalesce(jsonb_agg(distinct model),'[]') from jsonb_array_elements(combined) part cross join lateral jsonb_array_elements_text(part->'models') model)) returning id into run;
 for chunk in select value from jsonb_array_elements(combined) loop
  for observation in select value from jsonb_array_elements(chunk->'observations') loop
   insert into coaching_canonical_observations(organization_id,run_id,call_id,rep_id,behavior_key,anchor,observed,stage,opportunity,explanation,confidence,evidence)
   values(j.organization_id,run,j.call_id,j.rep_id,observation->>'key',(observation->>'anchor')::integer,(observation->>'observed')::boolean,observation->>'stage',observation->>'opportunity',observation->>'explanation',observation->>'confidence',
    jsonb_build_object('context',observation->'context','rep',observation->'rep','buyer',observation->'buyer') ||
     case when jsonb_typeof(observation->'script')='object' then jsonb_build_object('script',observation->'script') else '{}'::jsonb end);
  end loop;
 end loop;
 update coaching_canonical_jobs set results=combined,status='completed',run_id=run,lease_token=null,lease_expires_at=null,error_message=null,updated_at=now() where id=j.id;
 return jsonb_build_object('state','completed','runId',run);
end $$;
