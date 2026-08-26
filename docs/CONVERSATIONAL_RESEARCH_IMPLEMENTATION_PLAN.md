# Conversational Research Assistant

## Outcome

The research preflight is a durable, multi-turn conversation. The structured alignment plan remains behind the conversation and feeds the existing retrieval, authority, verification, citation, and memo pipeline only after explicit approval.

## Status

- Overall: 100%
- Current work: release and deployment monitoring
- Completed: conversational turns, durable history, prior-plan carry-forward, deterministic blocking, plan/question/user-bound approval, optional plan disclosure, deep-link restoration, failure recovery, desktop/mobile verification, typecheck, lint, and production build.
- Remaining: merge to `main`, Coolify deployment, and production smoke check.

## Product contract

1. Users explain and correct matters naturally in one composer.
2. The assistant asks only material questions and incorporates prior answers.
3. Structured scope remains inspectable but is not a form users must complete.
4. Blocking ambiguity prevents research.
5. A research run requires explicit approval bound to the exact plan and question.
6. The existing research engine and its evidence safeguards remain unchanged.

## Verification evidence

- Web TypeScript: pass.
- Web ESLint: pass.
- Clean-cache Next.js production build: pass.
- Browser: two alternating turns, composer focus recovery, optional plan, explicit approval, and repository-survey handoff pass.
- Responsive browser check at 390px: no horizontal overflow.
- Direct API paths without an approved plan fail before repository traffic.

## Known risk

An approval may be replayed by the same authenticated subject for the exact same plan and question during its 30-minute lifetime. Authenticated quotas and route rate limits bound cost. Durable single-use needs shared idempotency storage coordinated with the existing survey-to-brief two-request sequence.

## Rollback

Revert the focused conversational-release commit. No database migration or research-engine change is involved.
