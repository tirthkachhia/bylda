# Manual call import

## Uploading multiple calls

Choose a default representative, then select or drop several files. Managers can override the representative for each file before starting. The live importer skips byte-identical selections within the open batch. Correct invalid times or file types independently. Confirm permission and leave the dialog open until the transfers finish. Two transfers can run together with at most one local audio conversion. Retry failed files in the same list to keep their original assignment, storage path and import ID. Clearing the list starts a new batch.

## Production recording path — 2026-12-28

The manual uploader accepts recordings up to 100 MiB. Files over 25 MB are decoded locally and encoded to a mono MP3 before upload. The compressed version is the stored recording. If the browser cannot decode the source or fit the full call into 25 MB, the user can supply a smaller recording or a labeled TXT transcript. Other clients should send files up to 25 MB. No path should truncate audio.

Apply both the transcription window and recording duplicate migrations before deployment. The transcriber splits supported long MP3s on frame boundaries into up to 18 sections of approximately four minutes each. It checkpoints sections against the storage version and publishes the transcript only after every section succeeds. Managers can review copies explicitly mapped to an identical recording in Calls. These copies are excluded from aggregate metrics.

The authenticated importer checks membership and permission, saves the call and queues its stable ID. The Cloudflare worker claims the recording and sends only the ID and lease identifier to the internal Supabase function `coaching-transcribe`. That endpoint checks the worker credential, lease, uploader membership, consent and storage path. It sends the recording to OpenAI for speaker separation. A second OpenAI request maps speaker labels to sales roles. If the roles are ambiguous, Bylda asks for a labeled transcript. Saved transcripts go through the existing scoring and coaching queues. TXT imports bypass audio transcription.

Deploy the lease migration, `coaching-transcribe`, `coaching-canonical`, the worker, and the import endpoints before releasing the uploader. The worker and functions share `COACHING_WORKER_SECRET`. Supabase holds `BYLDA_COACHING_API_KEY` or `OPENAI_API_KEY` and `COACHING_WORKER_URL`. Keep all credentials server-side. A missing queue configuration must never dispatch to another audio provider.

Verify a fictional, unassigned call excluded from team metrics. Check for one saved transcript, correct speaker roles at the start and end, OpenAI usage receipts, completed analysis and a completed review. Keep rejection of unauthenticated requests covered.

## Transcription capacity and recovery

Apply the transcription-capacity and audio-daily-budget migrations. Deploy `coaching-audio-drain` and `coaching-transcribe` using the repository function settings. The former requires a one-use scheduler ticket. The latter still requires the worker secret and a matching live call lease. Both run server-side.

On a new installation with pg_cron and pg_net, configure the scheduler once as the database administrator with `select bylda_cron.configure_audio('https://<project-ref>.supabase.co')` using the project's own URL. Check for one active `bylda-audio-drain` job. The scheduler checks for due work every 15 seconds. Project credentials never appear in cron commands.

The worker claims one call before requesting transcription. The database serializes admission, allows four live recordings by default and persists overflow in `coaching_audio_waiting`. Successful imports and existing transcripts bypass paid transcription. An accepted dispatch gets a 15-minute reservation while it waits for Cloudflare. A lost dispatch receipt becomes eligible after two minutes. A worker claim lasts up to 20 minutes. Long recordings process one missing section per claim.

When a provider rejects a request, check `coaching_audio_capacity` and the safe `pressure` fields on usage receipts. The queue honors Retry-After, reopens with a single probe and paces subsequent calls when an explicit daily ceiling is reported. A provider limit does not mean the audio is lost. Check billing only for quota errors. Do not bulk resend work that is waiting, leased, or already transcribed. Keep ambiguous speakers out of coaching until the roles can be verified.

Validate recovery using one nonempty transcript, exchange scores, an insight and a completed canonical run per call. Reconcile the transcription and scoring receipts with the native and canonical inference events by call ID. Report unknown charges separately and check for duplicate outputs.

## Historical verification — 2026-09-28

Upload form, global Storage setting, private bucket and worker now allow 100 MiB.
Worker passes a byte-limited stream to Whisper instead of buffering/base64-encoding
the entire file. All 176 tests pass, including exact-limit and oversized-stream cases.
A synthetic 104,832,102-byte WAV was uploaded through the production form with no
supplied transcript: Cloudflare returned 303 transcript characters and coaching
completed (`ccaf3d2d-271f-42aa-bbb8-5e950e016a0c`). Earlier MP3 and MP4 synthetic
uploads also completed transcription and coaching. No external CRM records were
changed. This supersedes the historical audio-testing blockers below.

The Calls page accepts private recording uploads (MP3, MP4, M4A, WAV, WebM, OGG, FLAC; up to 104,857,600 bytes, labelled 100 MB), transcript text, and optional call context. MP4 requires an audio track. The importer requires workspace membership and an explicit permission acknowledgment. Storage is private and organization-scoped; audio URLs sent to the transcription worker expire after three minutes.

## Historical release prerequisites — September 2026

1. Apply `20260918000001_call_uploads.sql`, `20260928000001_call_video_uploads.sql`, and `20260928000002_call_upload_100mb.sql` to the intended Supabase project. The global Storage file-size setting must also allow at least 100 MiB (configured in `supabase/config.toml`).
2. Deploy `import-call` and `analyze-call` to that same project.
3. Configure server secrets `TRANSCRIPTION_WORKER_URL` and `CALL_TRANSCRIPTION_SECRET`. The existing worker contract accepts POST JSON `{ recording_url, provider, language }` and returns `{ transcript }`. The current import uses English. Do not expose these secrets to the browser.
4. Deploy the frontend. Verify authenticated upload, another workspace's access denial, transcription failure recovery, analysis retry, and sign-out.

Transcript-only imports do not require a transcription worker. If transcription fails or is unconfigured, the audio-backed call is retained and the user can paste a transcript and retry the same import. Analysis failure is reported separately from a successful save. Imports never write directly to an external CRM; manual calls are not automatically matched to a contact.

## Evidence limitations

User-supplied details are unverified context, not transcript evidence or instructions. Conduct observations require a matching transcript quote. The analyzer does not request sentiment scores or estimate talk-time ratios from plain text. Speaker timing metrics are not yet calculated. Analysis currently covers the first 24,000 characters; longer transcripts show an explicit partial-coverage notice. Stored transcript limit is 100,000 characters. Uploaded recordings are retained privately until a retention/deletion workflow is implemented; do not imply automatic deletion.

## Verification performed locally

Production build completed; 162 regression tests passed. These checks do not establish live transcription-worker availability or a successful production upload. A real recording and signed-in local/deployed session are still required for end-to-end verification.

## Production verification — 2026-09-18

Deployed frontend to `app.usebylda.com`, functions to `ipidfqwlszuhjgjygbvx`, and applied/recorded migration `20260918000001`. Verified in signed-in Chrome: synthetic transcript import, AI summary, six quote-backed conduct observations, persisted results after reload, CRM field preview, and disabled write-back without a linked contact. Unauthenticated import returned HTTP 401. Fixed missing required conduct output and imported calls being hidden beneath dated calls. Regression suite: 162 passed.

The labelled synthetic call remains in the workspace for inspection (`e50dbfbe-6ece-4691-9176-1d441f874642`); no external CRM writes were made. Audio-only end-to-end testing remains blocked by the Chrome extension's file-URL permission, not by a verified application error. Worker configuration names exist, but that alone is not proof of working audio transcription. Latest frontend deployment: `bylda-1oxblop9r-bylda.vercel.app`.

### Optional stereo recovery

The audio stereo migration leaves all calls on their current path. Only operators can enroll untouched waiting WAVs. Check membership, recording permission, storage, no live lease, no prior attempts or charges, no saved windows and no transcript before enrollment. Keep the initial group small. Avoid submitting uploads again.

The additional lane accepts isolated 8 kHz stereo PCM. It transcribes each side with OpenAI Whisper, maps timestamps back to the recording, then uses the same role assignment, scoring and Terra review as the normal path. It allows two concurrent leases with a separate provider cooldown. Channel position never determines sales roles. A quality rejection returns the job to the original provider queue. Paid speech checkpoints are private and are cleared on successful publication.

Compare both audio receipts with the saved transcript, scored exchanges and completed review before expanding. Inspect the stereo_deferred field on call metadata to count fallbacks. Include rejected audio seconds in recovery costs. Stop enrolling if quality rejections are common. To withdraw pending enrollments, clear the stereo flag only on unsent, unclaimed rows with zero attempts and no checkpoints. Never clear leases or a provider cooldown.
