# Verification record

**This is not complete product acceptance.** The implemented component-family journeys were checked. Full 202-state visual/functional acceptance and live integrations remain incomplete.

## Automated checks

Baseline before implementation: build and TypeScript passed; Vitest 559 tests in 79 files passed; ESLint zero errors and 10 existing warnings. Final checks: **production build passed; frontend rebuild after the final data correction passed; TypeScript passed; 574 tests in 81 files passed; ESLint zero errors and the same 10 pre-existing warnings. Changed V2 frontend files have zero lint errors or warnings.** The final 15-test adapter/domain suite was also rerun after the measurement correction.

A local production-build HTTP check returned 200 for `/frontend-v2`, rendered “Development preview unavailable”, and did not contain the demonstration banner. This confirms the dev-only route guard in the built application.

The new adapter/domain suite has 15 passing tests covering measured-zero versus unavailable counts, invalid denominators, overlapping periods, insufficient objective samples, stable objective identity/version, representative-only data and Ask, optimistic version conflicts, reviewed/idempotent actions, cancellation, detached report snapshots, fail-closed live access, existing scoped call/Ask signatures, failed live loads and rejected unconnected writes.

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

An additional unauthenticated `/app/v2?role=manager` redirect check did not resolve within the 5-second assertion while using local dummy auth configuration under parallel build/test load. The page remained on the existing loading gate and did not render V2 data. **A completed live session/redirect test is not claimed.** Existing auth/MFA tests pass in the repository suite; original gate code is also verified byte-identical by the final diff audit. Real authenticated manager/representative sessions remain an integration acceptance requirement.

## Visual verification

- Compared the manager home implementation with retrieved node `2:16`: shell geometry, typography, layout regions and measurement presentation were inspected. Exact architectural background, mark, notation glyphs and dock icons are absent because asset download was blocked. Density/spacing and some component compositions differ. **Not visually accepted.**
- Compared Calls with retrieved `4:103`: table/lenses/inspector/evidence structure is present; missing static assets, simplified speaker marks and density differences remain. **Not visually accepted.**
- Compared the personal report with retrieved `6:2308`: editorial typography, counts, limitations and chapter structure are present. Intro/figure composition and print pagination differ. **Not visually accepted.**
- Inspected representative, prospects, knowledge and people reference screenshots while implementing shared components. No exact per-state pixel comparison or acceptance claim.
- Default-motion desktop home was captured after animations settled. Automated viewport captures use reduced motion for determinism.
- Browser print generated **two A4 pages**, confirmed with `pdfinfo`. This is not the three canonical print specimens. The generated PDF is untagged; accessible PDF generation is not implemented.
- No exact dark-theme reference was retrieved. No unapproved dark palette was invented.

Screenshots/PDF were kept as local QA artifacts under the task scratch directory. They contain only synthetic fixture data and were not uploaded or deployed. The final chat links the useful local artifacts; the reproducible browser script writes them to `BYLDA_QA_OUTPUT`.

## Accessibility and functional limits

Verified native label association, native required/email/password validation, tab arrows, dock keyboard movement, Radix dialog close/focus behavior, Ask Escape/focus restoration, reduced motion, status/error notices and responsive document width. Full screen-reader testing, contrast over the unavailable architectural art, every touch target and all 202 keyboard/focus states are not verified. Several advanced desktop-only workflows, filter/scroll restoration, full source playback, real transcript synchronization, production thread history/citations and uncertain-write reconciliation remain incomplete.

## Completion blockers

Detailed reference requests for 123 canonical views hit the connected Figma MCP seat limit. Figma asset URLs received HTTP 403 from the execution environment proxy. No retry or alternate source was used to bypass those restrictions. Missing designs/assets and unconnected canonical adapters prevent declaring the complete assignment done.
