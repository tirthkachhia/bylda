# Verified change manifest

Base: `41da2764b72f2f35a0e2d59622c302c100253254`. Branch: `feature/bylda-frontend-v2`.

62 changed/new paths, all confined to isolated frontend presentation, frontend types/fixtures/adapters/tests, two reviewed routing files and handoff documentation. No protected backend, service, schema, migration, worker, infrastructure, deployment, environment, CI or dependency-version file changed. Original auth/MFA/onboarding/authorization gates are byte-identical after removing the two added presentation-shell lines.

The original build-generated extension ZIP is restored after builds. All file names below are checked against the base with Git.

| Path | Scope |
| --- | --- |
| `docs/frontend-v2/API_CONTRACT.md` | Handoff / reproducible QA |
| `docs/frontend-v2/BACKEND_REQUIREMENTS.md` | Handoff / reproducible QA |
| `docs/frontend-v2/CHANGE_MANIFEST.md` | Handoff / reproducible QA |
| `docs/frontend-v2/DATA_MAPPING.md` | Handoff / reproducible QA |
| `docs/frontend-v2/FILE_BOUNDARIES.json` | Handoff / reproducible QA |
| `docs/frontend-v2/FRONTEND_SPEC.md` | Handoff / reproducible QA |
| `docs/frontend-v2/HANDOFF.md` | Handoff / reproducible QA |
| `docs/frontend-v2/IMPLEMENTATION_ORDER.md` | Handoff / reproducible QA |
| `docs/frontend-v2/INTEGRATION_CHECKLIST.md` | Handoff / reproducible QA |
| `docs/frontend-v2/PROTECTED_FILES.md` | Handoff / reproducible QA |
| `docs/frontend-v2/QA_RESULTS.md` | Handoff / reproducible QA |
| `docs/frontend-v2/REPOSITORY_AUDIT.md` | Handoff / reproducible QA |
| `docs/frontend-v2/SCREEN_COVERAGE.md` | Handoff / reproducible QA |
| `docs/frontend-v2/canonical-screen-inventory.json` | Handoff / reproducible QA |
| `docs/frontend-v2/qa/browser-checks.cjs` | Handoff / reproducible QA |
| `docs/frontend-v2/qa/continuation-checks.cjs` | Handoff / reproducible QA |
| `docs/frontend-v2/qa/final-reference-checks.cjs` | Handoff / reproducible QA |
| `docs/frontend-v2/verification.json` | Handoff / reproducible QA |
| `src/components/bylda-v2/AdminReview.tsx` | Isolated frontend |
| `src/components/bylda-v2/Administration.tsx` | Isolated frontend |
| `src/components/bylda-v2/Ask.tsx` | Isolated frontend |
| `src/components/bylda-v2/ByldaWorkspace.tsx` | Isolated frontend |
| `src/components/bylda-v2/CallExchangeActions.tsx` | Isolated frontend |
| `src/components/bylda-v2/Calls.tsx` | Isolated frontend |
| `src/components/bylda-v2/Development.tsx` | Isolated frontend |
| `src/components/bylda-v2/DevelopmentPlanning.tsx` | Isolated frontend |
| `src/components/bylda-v2/DevelopmentReview.tsx` | Isolated frontend |
| `src/components/bylda-v2/Entry.tsx` | Isolated frontend |
| `src/components/bylda-v2/Home.tsx` | Isolated frontend |
| `src/components/bylda-v2/Intelligence.tsx` | Isolated frontend |
| `src/components/bylda-v2/Investigations.tsx` | Isolated frontend |
| `src/components/bylda-v2/KnowledgeCollections.tsx` | Isolated frontend |
| `src/components/bylda-v2/KnowledgeWorkflow.tsx` | Isolated frontend |
| `src/components/bylda-v2/Publication.tsx` | Isolated frontend |
| `src/components/bylda-v2/RecoveryStates.tsx` | Isolated frontend |
| `src/components/bylda-v2/Reports.tsx` | Isolated frontend |
| `src/components/bylda-v2/context.tsx` | Isolated frontend |
| `src/components/bylda-v2/primitives.tsx` | Isolated frontend |
| `src/components/bylda-v2/visualizations.tsx` | Isolated frontend |
| `src/lib/bylda-v2/action-error.ts` | Isolated frontend |
| `src/lib/bylda-v2/admin-fixtures.ts` | Isolated frontend |
| `src/lib/bylda-v2/ask-scope.ts` | Isolated frontend |
| `src/lib/bylda-v2/ask-specimens.ts` | Isolated frontend |
| `src/lib/bylda-v2/continuation.test.ts` | Isolated frontend |
| `src/lib/bylda-v2/contracts.test.ts` | Isolated frontend |
| `src/lib/bylda-v2/coverage.ts` | Isolated frontend |
| `src/lib/bylda-v2/demo-service.ts` | Isolated frontend |
| `src/lib/bylda-v2/fixtures.ts` | Isolated frontend |
| `src/lib/bylda-v2/format.ts` | Isolated frontend |
| `src/lib/bylda-v2/investigation-fixtures.ts` | Isolated frontend |
| `src/lib/bylda-v2/knowledge.ts` | Isolated frontend |
| `src/lib/bylda-v2/live-service.test.ts` | Isolated frontend |
| `src/lib/bylda-v2/live-service.ts` | Isolated frontend |
| `src/lib/bylda-v2/objectives.ts` | Isolated frontend |
| `src/lib/bylda-v2/report-fixtures.ts` | Isolated frontend |
| `src/lib/bylda-v2/review-fixtures.ts` | Isolated frontend |
| `src/lib/bylda-v2/types.ts` | Isolated frontend |
| `src/routeTree.gen.ts` | Reviewed existing frontend routing |
| `src/routes/app.tsx` | Reviewed existing frontend routing |
| `src/routes/app.v2.tsx` | Isolated frontend |
| `src/routes/frontend-v2.tsx` | Isolated frontend |
| `src/styles/bylda-v2.css` | Isolated frontend |
