# Verification record

**This is not complete product acceptance.** The implemented component-family journeys were checked. Full 202-state visual/functional acceptance and live integrations remain incomplete.

## Automated checks

Baseline before implementation: build and TypeScript passed; Vitest 559 tests in 79 files passed; ESLint zero errors and 10 existing warnings. Final checks: **production build passed; frontend rebuild after the final identity-state correction passed; TypeScript passed; 584 tests in 82 files passed; ESLint zero errors and the same 10 pre-existing warnings. Changed V2 frontend files have zero lint errors or warnings.** The full run includes all 25 adapter/domain tests.

A local production-build HTTP check returned 200 for `/frontend-v2`, rendered “Development preview unavailable”, and did not contain the demonstration banner. This confirms the dev-only route guard in the built application.

The adapter/domain suites have 25 passing tests covering measured-zero versus unavailable counts, invalid denominators, overlapping periods, insufficient objective samples, stable objective identity/version, representative-only data and Ask, optimistic version conflicts, reviewed/idempotent actions, cancellation, detached report snapshots, fail-closed live access, existing scoped call/Ask signatures, failed live loads and rejected unconnected writes.

The full repository Vitest run includes existing worker/schema tests against their isolated safe test services. No production service or database was migrated or written.

## Browser checks

`qa/browser-checks.cjs`: **14 of 14 checks passed** on system Chromium, using the development-only mock adapter and reduced-motion mode. Actual assertions include:

1. Four-destination manager shell → Acme analysis → authoritative event selection at 09:18.
2. Calls search, empty results, clearing filters, sort and technical density.
3. Import consent gate and explicit no-upload demonstration receipt; dialog Escape close.
4. Representative own/shared library; private-peer call unavailable; admin restricted.
5. Behavioral period comparison → supporting evidence, with sample/causation limits visible.
6. People dossier → new objective draft → explicit assignment review → acceptance → observation. No completion control for an unmeasured sample.
7. Supplied objective remains insufficient at 12 of 20 eligible situations.
8. Same snapshot identifier and limitation footer in report reader, email presentation and print presentation; code inspection confirms they consume the same report object. Browser PDF generated locally.
9. Ask continuous thread, inline snapshot, evidence navigation, explicit action confirmation, no-real-write success, insufficient-causation answer, full-view expansion, Escape focus recovery and reload restoration.
10. Registration validation → verification specimen → onboarding organization/workspace/team/roles/source/file-consent/processing specimen → first value → home.
11. Administration/security and error recovery specimens.
12. Dock arrow movement and Enter navigation.
13. Nine product areas at 390, 834, 1024 and 1440 widths: no horizontal document overflow; screenshots captured.
14. No uncaught browser page errors in the suite.

Additional targeted browser assertions after the final measurement adjustment: manager mobile rates use the team sample rather than the first representative; personal report has no document overflow at 390px; representative Ask returns 2/6 personal counts and no 8/26 team count.

A previous unauthenticated `/app/v2?role=manager` redirect check did not resolve within the 5-second assertion while using local dummy auth configuration under parallel build/test load. The page remained on the existing loading gate and did not render V2 data. **A completed live session/redirect test is not claimed.** Existing auth/MFA tests pass in the repository suite; original gate code is also verified byte-identical by the final diff audit. Real authenticated manager/representative sessions remain an integration acceptance requirement.

## Visual verification

- Compared the manager home implementation with retrieved node `2:16`: shell geometry, typography, layout regions and measurement presentation were inspected. Exact architectural background, mark, notation glyphs and dock icons are absent because asset download was blocked. Density/spacing and some component compositions differ. **Not visually accepted.**
- Compared Calls with retrieved `4:103`: table/lenses/inspector/evidence structure is present; missing static assets, simplified speaker marks and density differences remain. **Not visually accepted.**
- Compared the personal report with retrieved `6:2308`: editorial typography, counts, limitations and chapter structure are present. Intro/figure composition remains partial; personal print pagination was subsequently corrected to three pages. **Not visually accepted.**
- Inspected representative, prospects, knowledge and people reference screenshots while implementing shared components. No exact per-state pixel comparison or acceptance claim.
- Default-motion desktop home was captured after animations settled. Automated viewport captures use reduced motion for determinism.
- The continued personal browser-print layout generated **exactly three A4 pages**, confirmed with `pdfinfo`, with ordered chapter groups and page numbers. Page one was inspected as an actual rasterized PDF. Exact three-specimen visual acceptance remains pending. The generated PDF is untagged; accessible PDF generation is not implemented.
- No exact dark-theme reference was retrieved. No unapproved dark palette was invented.

Screenshots/PDF were kept as local QA artifacts under the task scratch directory. They contain only synthetic fixture data and were not uploaded or deployed. The final chat links the useful local artifacts; the reproducible browser script writes them to `BYLDA_QA_OUTPUT`.

## Accessibility and functional limits

Verified native label association, native required/email/password validation, tab arrows, dock keyboard movement, Radix dialog close/focus behavior, Ask Escape/focus restoration, reduced motion, status/error notices and responsive document width. Full screen-reader testing, contrast over the unavailable architectural art, every touch target and all 202 keyboard/focus states are not verified. Several advanced desktop-only variants, full source playback, real transcript synchronization, full conversation orchestration and production action reconciliation remain incomplete. Call exploration restoration and existing-client scoped history/citations are now implemented; real authenticated acceptance is still open.

## Completion blockers

Detailed references for 45 canonical views remain unavailable after recovering 78 more references on retry; requests hit the connected Figma MCP seat limit. Figma asset URLs received HTTP 403 from the execution environment proxy. Normal retries used the connected Figma tools and freshly returned asset URLs; the seat limit recurred and asset requests still returned HTTP 403. No alternate source bypass was used. Missing designs/assets and unconnected canonical adapters prevent declaring the complete assignment done.

## Continuation checks

`qa/continuation-checks.cjs` adds 13 passing assertions: separate team publication cohort; weekly-manager missing figures; three personal print sheets; retained call filters/density/selection; unreviewed local saved observation; submitted knowledge approval from v4 to v5; reconciliation of the original uncertain Ask action; count-only small segments; separate hypothetical adaptability samples; buyer known-outcome denominators; one recommendation/objective ID through assignment review; no mobile overflow in seven recovered views; no uncaught page errors.

The continued adapter/domain tests additionally cover report audience/period separation, unavailable snapshots, print chapter grouping, contextual scope restriction, immutable knowledge publication/stale versions, known versus missing buyer outcomes, actual live citation/source IDs, scoped history restoration and pagination authorization. Browser runs use synthetic fixtures and no production account. They do not prove every recovered Figma state or authenticated live backend behavior.

The initial continuation run found test locator ambiguity (duplicate visible headings and nested cell text); selectors were scoped to the intended publication/toolbar/cell. The complete suite was rerun after those corrections. No application failure was hidden by a fixture fallback.

The live workspace now remounts on organization, user, representative or manager-scope changes so prior workspace state cannot render under a changed identity. This is a frontend state boundary; the existing auth/MFA/authorization checks remain unchanged. TypeScript and the production build were rerun after this adjustment.
