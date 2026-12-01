# Bylda V2 frontend handoff

**This branch is incomplete and must not be treated as the completed 202-view frontend or merged/deployed as a production replacement.** It contains an interactive frontend implementation pass and an explicit integration blueprint. Figma's seat-level MCP tool limit blocked the remaining detailed designs; exact asset downloads were rejected by the environment proxy. See [SCREEN_COVERAGE.md](SCREEN_COVERAGE.md), [QA_RESULTS.md](QA_RESULTS.md), and [INTEGRATION_CHECKLIST.md](INTEGRATION_CHECKLIST.md).

- Repository: https://github.com/tirthkachhia/bylda
- Branch: `feature/bylda-frontend-v2`
- Base: `41da2764b72f2f35a0e2d59622c302c100253254` (latest `main` verified before branch creation).
- Original main history was inspected; the requested branch did not exist remotely before creation. No existing developer branch was overwritten.
- Final commit: use `git rev-parse origin/feature/bylda-frontend-v2` after fetching. The GitHub delivery record contains the published revision; this file intentionally avoids a self-referential commit SHA.

## Checkout and local development

```sh
git fetch origin feature/bylda-frontend-v2
git switch --track origin/feature/bylda-frontend-v2
bun install --frozen-lockfile
bun run dev -- --host 0.0.0.0 --port 3000
```

Use the existing environment setup for live authentication. Never add secrets to this handoff. For isolated demonstration QA, pass **local-only dummy** Supabase values to the dev command so the unchanged root auth provider cannot contact a production service:

```sh
VITE_SUPABASE_URL=http://127.0.0.1:54321 \
VITE_SUPABASE_PUBLISHABLE_KEY=local-preview-placeholder \
bun run dev -- --host 0.0.0.0 --port 3000
```

The dummy URL is not a replacement backend. The demonstration adapter makes no backend requests. Existing root authentication may attempt local session restoration; production authentication remains unchanged. Open `/frontend-v2` in development. Use `?role=representative` for the personal demonstration, `?area=index` for the inventory, and `?node=2:16` for a retrieved canonical node. All review examples are synthetic. This route returns an unavailable notice in production builds.

Authenticated integration preview: `/app/v2`, protected by the same auth, onboarding, MFA and workspace-role gates as the existing application. Existing application routes retain their prior behavior. V2 paginates the existing call client and uses existing scoped Ask/history clients with preserved citations; it does not substitute fixtures for unconnected live intelligence. Existing call review, settings, integrations and billing remain reachable through their established routes.

## Build and checks

```sh
bun run typecheck
bun run lint
bun run test
bun run build
```

The existing build script first repackages `public/downloads/bylda-readymode-extension.zip`. This is an existing packaging side effect, not a frontend V2 change; restore only that generated file if it differs from the base. Do not alter the extension, packaging script or deployment configuration. No deployment command is needed for a build.

Browser checks are reproducible with the existing system Chromium and optional Playwright tooling installed in an isolated directory, without changing repository dependency versions:

```sh
npm install --prefix /tmp/bylda-v2-qa-tools @playwright/test
BYLDA_QA_TOOLS=/tmp/bylda-v2-qa-tools \
BYLDA_QA_URL=http://127.0.0.1:3000 \
BYLDA_QA_OUTPUT=/tmp/bylda-v2-qa \
node docs/frontend-v2/qa/browser-checks.cjs
```

Set `BYLDA_CHROMIUM` if Chromium is elsewhere. These checks cover demonstrated frontend behavior; they do not validate real backend integrations or complete visual design acceptance. They use reduced-motion mode for repeatable screenshots. One additional desktop capture was inspected with default motion after animations settled.

## Frontend structure and adapters

- `src/components/bylda-v2/`: shared workspace, domain presentations, primitives, visualizations, entry flows and floating Ask panel.
- `src/styles/bylda-v2.css`: scoped canonical light tokens, typography, glass and responsive/print rules. Architectural art and icon assets are not substituted with unrelated imagery.
- `src/lib/bylda-v2/types.ts`: proposed presentation contracts, not asserted backend endpoints.
- `fixtures.ts`: consistent demonstration objects and immutable weekly snapshot.
- `demo-service.ts`: per-instance memory, explicit `persisted:false`; demonstration chat restoration is role-scoped session storage.
- `live-service.ts`: compatibility wrapper over existing call and Ask clients; unconnected writes reject.
- `objectives.ts`: denominator, comparability and versioned objective state rules.
- `coverage.ts`: every canonical Figma view, detailed-reference availability, partial/blocked status and component family.
- Two new route files and generated route registration. The sole existing layout edit selects the V2 presentation shell after the original gates.

Dearth should replace/mock-map adapters without rebuilding presentation. Existing backend semantics must remain authoritative. Use the verified existing queries before proposing new data models or endpoints. The current broad `load()` interface is a frontend scaffold; production integration should preserve independent query pagination/error/cache boundaries.

## Documents

- [FRONTEND_SPEC.md](FRONTEND_SPEC.md): implemented areas, routes, interaction rules and limits.
- [SCREEN_COVERAGE.md](SCREEN_COVERAGE.md): full 202-view inventory with honest status.
- [BACKEND_REQUIREMENTS.md](BACKEND_REQUIREMENTS.md): capability inputs/outputs, support, rules and acceptance.
- [API_CONTRACT.md](API_CONTRACT.md): verified client contracts versus proposed frontend adapter types.
- [DATA_MAPPING.md](DATA_MAPPING.md): provenance, periods, denominator and evidence rules.
- [INTEGRATION_CHECKLIST.md](INTEGRATION_CHECKLIST.md): Dearth’s task matrix.
- [IMPLEMENTATION_ORDER.md](IMPLEMENTATION_ORDER.md): P0–P4 sequencing.
- [PROTECTED_FILES.md](PROTECTED_FILES.md): boundaries and final diff verification.
- [REPOSITORY_AUDIT.md](REPOSITORY_AUDIT.md): baseline architecture, checks and technical debt.
- [QA_RESULTS.md](QA_RESULTS.md): actual checks, visual comparisons and untested work.

Do not merge, enable auto-merge, deploy production, run migrations or modify backend services as part of this handoff.

## Continuation results and remaining work

The retry recovered 78 additional detailed references (157 total; 45 still unavailable) and added shared role-specific publications/three-page personal print, advanced investigations, versioned knowledge review, the recommendation planner, call save/share/dispute drafts, retained call exploration state, existing-client call pagination, and scoped live Ask history/citations. Run `qa/continuation-checks.cjs` with the same QA environment variables as the original script for the additional journeys.

Remaining frontend work: retrieve the 45 unavailable detailed references; finish exact variant composition even for retrieved frames; obtain the approved brand/architecture/dock assets; complete per-state responsive/keyboard/screen-reader/visual acceptance. Remaining integration work: map existing intelligence/report/objective/knowledge/admin clients, secured media/transcript behavior, server search, report generation/share/delivery/export, full Ask orchestration and authoritative structured-action status. Existing frontend demo writes remain local and explicitly labeled.
