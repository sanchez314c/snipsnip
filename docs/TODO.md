# TODO

## Implementation Status
- [x] CLI framework (commander)
- [x] Configuration system (zod validation)
- [x] Pruning pipeline architecture
- [x] Stage definitions (9 stages)
- [x] Token estimator
- [x] Dashboard and stats
- [ ] HTTP proxy server
- [ ] Request interception and message extraction
- [ ] Session janitor file rewriting
- [ ] Ollama integration for LLM-assisted summarization
- [ ] End-to-end testing with Claude Code

## Known Issues
- Pre-alpha: core proxy not yet functional
- Stats dashboard layout needs refinement

## Technical Debt
- Token estimation needs calibration against actual tokenizer
- No integration tests
- Dashboard HTML is embedded in TypeScript (should be separate template)
