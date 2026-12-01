# Repository audit before implementation

Repository: `tirthkachhia/bylda`. Latest `main` at branch creation: `41da2764b72f2f35a0e2d59622c302c100253254`. Clean clone; no pre-existing working-tree edits. Requested branch was absent in `git ls-remote` and created from that main commit. The latest eight main commits and all remote branch names were inspected. Existing backend and feature branches were not modified.

## Existing architecture

- React 19 + TypeScript, TanStack Start/Router, Vite 7, Tailwind 4, Radix UI primitives, TanStack Query. Existing Inter, Newsreader and Geist Mono dependencies were reused.
- File-based routes under `src/routes`, generated `src/routeTree.gen.ts`. `/app` has existing Supabase session, onboarding, authenticator and workspace guards. `LiveWorkspaceShell` supplies existing Page 30 presentation. Auth/setup routes are separate.
- Components: `src/components/app`, `src/components/app/coaching`, reusable Radix wrappers under `src/components/ui`. Existing domain/query clients under `src/lib/coaching`, `src/lib/queries.ts`, `src/lib/invokeEdge.ts` and `src/integrations/supabase`.
- Styling: scoped Page 30/figma/revenue styles alongside global Tailwind. Existing app-level `ScreenMotion` animation is retained. New V2 CSS is scoped rather than replacing the old theme system.
- Existing services include call ingestion/hydration, transcription/speaker segments, behavioral analysis, source snapshot navigation, feedback, coaching assignments, immutable reports, Ask retrieval/history, versioned playbooks, integrations, teams, billing and notifications. Presence in source is **not deployment verification**.
- Protected backend: `supabase/` functions/migrations/tests/config, `workers/`, `N8N/`, infrastructure/deployment files, `.github/`, server code and existing auth/service/query modules. See the explicit tracked-file baseline in `FILE_BOUNDARIES.json`.

## Baseline checks

Run after frozen-lockfile installation and before frontend implementation:

| Check                                       | Result                                   |
| ------------------------------------------- | ---------------------------------------- |
| TypeScript                                  | Passed                                   |
| Vitest                                      | 79 files, 559 tests passed               |
| ESLint                                      | Zero errors; 10 existing warnings        |
| Existing production build (`bun run build`) | Passed; existing bundle/runtime warnings |

The build's existing extension-packaging step modified its generated ZIP. That generated artifact was restored from base; extension source, packaging script and shipped ZIP are not part of this change. No production migrations, seeds, demo database resets, deployment commands or external writes were run. Existing schema tests use their isolated test databases.

Tooling: the environment did not initially provide Bun. Bun and optional Playwright were installed under an isolated workspace scratch directory. The repository's `bun.lock` and package versions are unchanged. Baseline and final installs use the existing frozen lockfile; the environment Bun version differs from CI's pinned 1.3.14.

## Technical debt and implementation risks

1. Existing design coverage references a different older Figma file and Day 0 states. It cannot establish coverage of the new canonical 202 views. Those historical documents were preserved; the new matrix is separate.
2. Existing `LiveWorkspaceShell` has five destinations and a different IA. It is preserved for existing routes. V2 has its own four-destination shell inside the same original gates; no production cutover is claimed.
3. Several frontend modules import shared analysis code from protected backend paths. Those modules were inspected, not refactored. New V2 presentation does not duplicate the extraction pipeline.
4. Existing authentication, permissions and query clients are protected. The new live adapter uses their interfaces, rather than introducing an alternate auth/data architecture. Most canonical live mappings remain incomplete.
5. Figma detail access stopped at a seat-level tool quota after the canonical inventory and a subset of detailed references. Figma asset URLs returned proxy HTTP 403. Missing art/glyphs were not replaced by unrelated assets.
6. The continued personal print implementation produces exactly three A4 pages, confirmed with pdfinfo. Server generation and accessible tagged PDF remain unimplemented; full visual acceptance is pending.
7. The existing workflow validates PRs and pushes to main; it contains no deploy step. Recent GitHub deployment history shows 52 production-labelled deployments, all on main ancestry, and 41 preview-labelled deployments. Vercel is an external integration, so its current full project settings cannot be proven by repository inspection. This branch must never be merged or deployed to production as part of this assignment.

## Product-boundary decisions

No new framework, package version, server, migration or CI/deployment setting. No real sample transcript or customer recording. Unconnected live writes reject. The dev demonstration never authenticates or enables the legacy guest store. Existing working pages remain available while V2 is reviewed and integrated.
