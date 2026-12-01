# Verified change manifest

Base: `41da2764b72f2f35a0e2d59622c302c100253254`. Branch: `feature/bylda-frontend-v2`.

42 changed/new paths, all confined to isolated frontend presentation, frontend types/fixtures/adapters/tests, two reviewed routing files and handoff documentation. No protected backend, service, schema, migration, worker, infrastructure, deployment, environment, CI or dependency-version file changed. Original auth/MFA/onboarding/authorization gate code is byte-identical after removing the two added presentation-shell lines.

The original build-generated extension ZIP was restored. All file names below were checked against the base with Git.

| Path                                               | Scope                              |
| -------------------------------------------------- | ---------------------------------- |
| `docs/frontend-v2/API_CONTRACT.md`                 | Handoff / reproducible QA          |
| `docs/frontend-v2/BACKEND_REQUIREMENTS.md`         | Handoff / reproducible QA          |
| `docs/frontend-v2/CHANGE_MANIFEST.md`              | Handoff / reproducible QA          |
| `docs/frontend-v2/DATA_MAPPING.md`                 | Handoff / reproducible QA          |
| `docs/frontend-v2/FILE_BOUNDARIES.json`            | Handoff / reproducible QA          |
| `docs/frontend-v2/FRONTEND_SPEC.md`                | Handoff / reproducible QA          |
| `docs/frontend-v2/HANDOFF.md`                      | Handoff / reproducible QA          |
| `docs/frontend-v2/IMPLEMENTATION_ORDER.md`         | Handoff / reproducible QA          |
| `docs/frontend-v2/INTEGRATION_CHECKLIST.md`        | Handoff / reproducible QA          |
| `docs/frontend-v2/PROTECTED_FILES.md`              | Handoff / reproducible QA          |
| `docs/frontend-v2/QA_RESULTS.md`                   | Handoff / reproducible QA          |
| `docs/frontend-v2/REPOSITORY_AUDIT.md`             | Handoff / reproducible QA          |
| `docs/frontend-v2/SCREEN_COVERAGE.md`              | Handoff / reproducible QA          |
| `docs/frontend-v2/canonical-screen-inventory.json` | Handoff / reproducible QA          |
| `docs/frontend-v2/qa/browser-checks.cjs`           | Handoff / reproducible QA          |
| `docs/frontend-v2/verification.json`               | Handoff / reproducible QA          |
| `src/components/bylda-v2/Administration.tsx`       | New isolated frontend              |
| `src/components/bylda-v2/Ask.tsx`                  | New isolated frontend              |
| `src/components/bylda-v2/ByldaWorkspace.tsx`       | New isolated frontend              |
| `src/components/bylda-v2/Calls.tsx`                | New isolated frontend              |
| `src/components/bylda-v2/Development.tsx`          | New isolated frontend              |
| `src/components/bylda-v2/Entry.tsx`                | New isolated frontend              |
| `src/components/bylda-v2/Home.tsx`                 | New isolated frontend              |
| `src/components/bylda-v2/Intelligence.tsx`         | New isolated frontend              |
| `src/components/bylda-v2/Reports.tsx`              | New isolated frontend              |
| `src/components/bylda-v2/context.tsx`              | New isolated frontend              |
| `src/components/bylda-v2/primitives.tsx`           | New isolated frontend              |
| `src/components/bylda-v2/visualizations.tsx`       | New isolated frontend              |
| `src/lib/bylda-v2/contracts.test.ts`               | New isolated frontend              |
| `src/lib/bylda-v2/coverage.ts`                     | New isolated frontend              |
| `src/lib/bylda-v2/demo-service.ts`                 | New isolated frontend              |
| `src/lib/bylda-v2/fixtures.ts`                     | New isolated frontend              |
| `src/lib/bylda-v2/format.ts`                       | New isolated frontend              |
| `src/lib/bylda-v2/live-service.test.ts`            | New isolated frontend              |
| `src/lib/bylda-v2/live-service.ts`                 | New isolated frontend              |
| `src/lib/bylda-v2/objectives.ts`                   | New isolated frontend              |
| `src/lib/bylda-v2/types.ts`                        | New isolated frontend              |
| `src/routeTree.gen.ts`                             | Reviewed existing frontend routing |
| `src/routes/app.tsx`                               | Reviewed existing frontend routing |
| `src/routes/app.v2.tsx`                            | New isolated frontend              |
| `src/routes/frontend-v2.tsx`                       | New isolated frontend              |
| `src/styles/bylda-v2.css`                          | New isolated frontend              |
