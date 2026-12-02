# Backend integration order for Dearth

> Current backend/live integration: [HANDOFF_IMPLEMENTATION.md](HANDOFF_IMPLEMENTATION.md) records the subsequently authorized implementation, contracts, verification and remaining acceptance. The original frontend-only status below is historical.

This is integration sequencing, not a declaration of frontend design completion. Obtain approved static assets and finish all canonical variants independently of this sequence.

1. **P0 — access, ingestion and evidence.** Keep existing Supabase auth/MFA and organization/representative gates. Reuse existing call importer, job status, playback, transcript, behavior-run/event and source-navigation clients. Map eligible denominators and evidence references. Verify the V2 pagination adapter and connect server search. Validate representative own/shared visibility and post-call feedback against actual authorized test data.
2. **P1 — manager intelligence and publications.** Reuse workspace intelligence, feedback exclusions and stored report queries. Confirm versioned cohort comparisons and reporting periods. Map immutable report snapshots into archive/reader/email/print. Connect existing report scheduling/delivery capabilities before proposing new services.
3. **P2 — connected development.** Reconcile existing coaching assignments with objective acceptance, eligibility, baseline/window, expected version, disputes, measurement and follow-up. Require adequate samples, explicit assignment review and idempotent execution. Validate the entire lifecycle against the same objective.
4. **P3 — Ask.** Reuse `coaching-ask`, citations and scoped history. Validate the now-wired scoped history, contextual call/report IDs and citations against authenticated data; connect structured inline snapshots and reviewed actions. Verify uncertainty/reconciliation before retrying writes. Do not replace the existing retrieval pipeline.
5. **P4 — advanced exploration.** Add comparable segments, contextual adaptability, mature organizational knowledge, versioned approval, advanced buyer patterns and deeper outcome investigations after confirming existing interfaces. Expand administration by reusing current settings, integrations, billing and audit clients.

For each step, Dearth owns backend wiring and any missing capability. Frontend follow-up owns exact variant composition, approved assets, responsive details and visual acceptance. No migration, deployment, production write or backend edit was performed by this branch.
