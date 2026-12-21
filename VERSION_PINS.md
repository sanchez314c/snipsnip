# Version Pins

Packages intentionally held back from latest, with rationale.

| Package | Pinned | Latest | Reason |
|---------|--------|--------|--------|
| zod | ^3.24.0 | 4.x | Zod 4 breaking change: `.default({})` on nested objects no longer infers inner field defaults. Would require rewriting all schema definitions in `src/config/schema.ts`. Migration planned for 0.2.0. |

Last reviewed: 2026-05-04
