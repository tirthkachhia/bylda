# PR #11 presentation restored over the live backend

PR #12 retained the frontend files from PR #11 but changed the live dispatcher to simpler data-oriented screens. That bypassed the original overview, call-library inspector and publication archive compositions. Keeping the files in the repository was not enough to preserve the frontend people saw.

This correction restores the PR #11 presentation around the live capabilities, based on current main (including its newer default-workspace/sign-in routing). It does not revert PR #12 or change the database migrations, edge functions, authorization, evidence exclusions, immutable snapshots or durable write receipts.

## Restored presentation

- Team home uses the original introduction/developments, landscape/priority, and relationships/progression/monitors grids. Personal home uses the original briefing, recent conversations, observed strengths and profile/progression columns.
- The approved behavior landscape uses the original rate table and selected-behavior inspector. The five-axis fingerprint is populated only when the server mapping and sample gates permit a measurement. An absent or insufficient measurement stays open.
- Calls use the original table/fingerprint/pattern lenses, retained selection, density controls, comparison dialog and right-hand inspector. Search and outcome filters use the live server query; the processing/failed collections explicitly describe their loaded-call scope. Call review uses the workspace styling while preserving the existing secured recording, transcript, source turns, notes, assignments and reanalysis handlers.
- People use the original representative rail, profile/coverage panels and development-focus inspector. Knowledge uses the original table and selected-object inspector around the existing save/submit/review/history actions.
- Objectives retain the server lifecycle and measured-sample gates while using the original measurement tiles and observation strip.
- Live and demonstration report archives share `ReportArchiveRow`, extracted from PR #11. The reader restores the contents/publication/coverage composition and editorial typography. Reader, email preview and print continue rendering the same stored snapshot and exact source links.
- The shell displays the actual workspace name instead of an integration-preview label. The newer default route, sign-out behavior, security gates, settings and retained source workflows remain intact.

No illustrative PR #11 findings, people, dates, percentages or transcripts are substituted into live views. Call-level canonical fingerprint rates remain unavailable because the current server contract does not provide them; that lens preserves the designed open-axis state rather than displaying representative-level rates as call measurements.

## Verification

`LiveWorkspace.test.tsx` checks the actual live dispatcher’s team/personal compositions, gated measurements, source-backed calls and outcome query, shared publication rows, knowledge inspector, objective completion gates and current processing state. Existing backend and source-navigation tests remain in the full suite.

`qa/live-browser-checks.cjs` exercises the actual local application routes and components with synthetic HTTP responses at the Supabase boundary. It is restricted to localhost, blocks external network requests, and uses no real credentials. Its checks cover the default `/app` route, manager and representative homes, call selection/search/density/review, report archive and reader, people/knowledge inspectors, objective planning, all seven main mobile areas, and runtime errors. Screenshots are written outside the repository for visual inspection.

Run a local dev server with dummy local-only Supabase values, install Playwright in an isolated tooling directory, then run:

```powershell
$env:VITE_SUPABASE_URL='http://127.0.0.1:54321'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='local-ui-check-placeholder'
bun run dev -- --host 127.0.0.1 --port 3011
# In a separate terminal:
$env:BYLDA_QA_TOOLS='<isolated directory containing @playwright/test>'
$env:BYLDA_QA_URL='http://127.0.0.1:3011'
$env:BYLDA_CHROMIUM='<Chrome or Chromium executable>'
node docs/frontend-v2/qa/live-browser-checks.cjs
```

Nine browser check groups pass, including desktop screenshot inspection and mobile overflow checks. These are local UI/contract checks, not proof of deployed authentication, provider playback or production migrations. Exact assets and all 202 canonical variants retain the acceptance limits recorded in the original design handoff.
