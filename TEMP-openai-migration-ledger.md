# ChefVision OpenAI model migration

## Approved scope

- Application: `Martinez8406/noventra-chefvision`, base `e91ca528348efdd0d25dad89187a0f942cf85807`.
- User approved replacing the existing model with Luna after the recommendation of `gpt-6-luna` and reasoning effort `none`.
- One stage: migrate all existing OpenAI requests, share model configuration, document deployment and validate locally, then open a reviewable PR. No production deployment or merge is part of this stage.
- Preserve the direct OpenAI SDK, existing endpoints, prompts, output contracts, temperatures, authentication, rate limits, caches and database writes.
- Credentials: preserve the deployed `OPENAI_API_KEY` configuration. No credential creation, secret access or secret changes. Local environment has no key; verification uses fake credentials and mocked transports only.

## Official compatibility evidence (reviewed 2026-12-19)

- https://help.openai.com/en/articles/20001600 recommends Luna, starting with reasoning effort `none`, and representative evaluations before rollout.
- https://developers.openai.com/api/docs/models/gpt-6-luna documents text/image input, JSON output, Chat Completions and Responses support.
- https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra documents `reasoning_effort` for Chat Completions and `reasoning.effort` for Responses. Sampling parameters are supported with effort `none`.
- https://developers.openai.com/api/docs/deprecations lists retirement of the previous model on 2027-01-14.
- Existing SDK is `openai` 6.34.x, directly calling OpenAI; no provider/framework translation layer or dependency upgrade is needed.

## Workload coverage

| Workload | Existing route | Planned change | Verification |
|---|---|---|---|
| Dish description, allergens and ingredients | Chat Completions | Shared Luna options, `reasoning_effort: none` | Execute handler through real SDK with mocked OpenAI/Supabase transport; check saved translations and locale restrictions |
| Public category translation | Chat Completions | Same | Execute handler; validate JSON and fallback/error behavior |
| Recommendation translation | Chat Completions | Same | Execute handler; check header/item maps |
| Hotel Hub service notes | Chat Completions | Same | Execute handler; check translated and fallback results |
| Category translation during save | Chat Completions | Same | Execute handler; assert database write |
| Text PDF and menu photos | Chat Completions | Same | Existing import tests plus request-option and input-content assertions |
| Scanned PDFs | Responses | Shared Luna options, `reasoning: { effort: none }` | Existing PDF fallback test plus serialized request assertions |
| Connection diagnostic | Responses | Same | Execute script with mocked transport |

## Capability review

All migration guidance headings reviewed against these independent, buffered requests. Supported capabilities do not imply a need to add them to a model-only change.

| Capability | Applicability / outcome |
|---|---|
| Model selection | Applicable: Luna for all existing bounded translation/extraction workloads; local tests cannot establish real translation quality, latency or token cost. |
| Instruction file naming | No instruction files exist in this checkout; no compatibility files needed. |
| Chat Completions to Responses migration | Both existing routes support Luna. Preserve routes within approved model-only scope; a wider endpoint migration is an optional separate change. |
| Streaming | Not applicable: callers parse complete JSON, never consume incremental output. |
| WebSockets and recovery lanes | Not applicable: no persistent sessions, tool loops or incremental inputs. |
| Privacy / Zero Data Retention | No new storage or retention options. Project ZDR status is unknown; no ZDR claim made. |
| Residency | Preserve project endpoint/environment; deployment residency requirements are unknown. No regional configuration changes. |
| Processing tiers | Preserve existing default for all interactive user-triggered requests. No scheduled inference jobs, reserved capacity, Batch, Flex or priority changes. |
| Prompt cache keys | No existing explicit keys; no new keys for GPT-6. |
| Extended cache retention | Earlier-model feature not applicable; no existing retention settings. |
| Explicit cache breakpoints | No cache redesign authorized. Short one-shot translation/extraction prompts do not establish sufficient reusable-prefix benefit. |
| Cache diagnostics | No prior response ID is carried between independent calls; PDF extraction does not retain model response IDs. No diagnostics introduced. |
| State management | No model conversations or stored-response chaining; preserve existing single-request input construction and application cache/persistence. |
| Instruction persistence | Existing system/user prompts are supplied per request; no conversation chaining. |
| Encrypted reasoning items | Not applicable: effort none, no multi-turn replay or tool calls. |
| Reasoning effort | Applicable: explicitly none for both endpoints, as recommended and accepted. |
| Reasoning preservation | Not applicable: independent requests with effort none. |
| Reasoning summaries / preambles | Not applicable: JSON/text results only, no user-facing reasoning. |
| Verbosity | Preserve current defaults and JSON contracts; no new output-length setting selected. |
| Maximum output tokens | No existing limits; do not introduce new truncation behavior. |
| Assistant phases | Not applicable: no assistant history replay. |
| Compaction | Not applicable: bounded one-shot inputs with no growing conversation. |
| Structured outputs | Preserve current JSON mode, parsers and validation; no schema or PDF-output-contract redesign. |
| Tool choice | No tools in these requests. |
| Tool search / additional tools | Not applicable: no tool catalog. |
| Parallel tool calls | Not applicable: no model tool dispatch. |
| Programmatic tool calling | Not applicable: no model tools. |
| Model-aligned tool interfaces | Not applicable: no custom model-facing tools. |

## Validation and outcome

Implementation complete: all eight OpenAI invocation sites use shared request-time model options in `lib/openaiConfig.js`. The default is `gpt-6-luna`; a trimmed, nonblank `OPENAI_MODEL` overrides it. Each endpoint receives its correct explicit effort-none option. Existing prompts, temperatures, parsers, persistence and endpoint selection are unchanged. README and `.env.example` document configuration and deployment.

Validation completed locally:

- `npm ci --no-audit --no-fund`: passed with the existing lockfile; OpenAI SDK 6.34.0. No dependency or lockfile changes.
- `npm run test:openai`: 25/25 passed. Real OpenAI/Supabase SDKs and application handlers with mocked HTTP cover all translation handlers, category-save persistence, default/custom/blank model settings, multilingual/free-plan results, text/image/scanned-PDF request serialization, malformed/empty output, API failure, unauthenticated access, and the connection diagnostic.
- All eight pre-existing test commands exited 0: `test:promo`, `test:welcome`, `test:black-friday`, `test:menu-import`, `test:demo-venue`, `test:auth-redirect`, `test:menu-locale`, `test:public-menu`. The credential-dependent live Supabase section of `test:promo` explicitly skipped because `TEST_PROMO_USER_ID` and service-role credentials are unavailable; therefore the full live integration suite was not verified.
- `npm run build`: passed; Vite reported bundle-size and mixed static/dynamic import warnings unrelated to this model change.
- `git diff --check`: passed. Repository search found no remaining retired-model literals in runtime code.

The approved implementation stage is complete and ready for PR review. Live API evaluation and deployed-project access to Luna remain unverified without a production key. Representative live menu/translation checks should precede production rollout. No production merge or deployment performed. No other approved stages remain after this model migration PR.
