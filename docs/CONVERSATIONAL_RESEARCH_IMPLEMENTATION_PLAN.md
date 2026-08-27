# Conversational Research Assistant

## Outcome

The research preflight is a durable, multi-turn conversation. The structured alignment plan remains behind the conversation and feeds the existing retrieval, authority, verification, citation, and memo pipeline only after explicit approval.

## Status

- Overall: 99%. The conversation-first orchestration and long-form dialogue passed; final release acceptance corrected approval-token handoff, explicit-commission detection, retry approval refresh, partial-coverage synthesis, verified-finding fallback, duplicate backfill, and deterministic priority for reviewed CourtListener concept anchors.
- Current work: wait for the CourtListener daily cap to reset, then run one clean final browser acceptance, inspect the downloaded DOCX page by page, merge, monitor deployment, and smoke-test production.
- Completed: conversational turns, durable history, prior-plan carry-forward, deterministic blocking, plan/question/user-bound approval, deep-link restoration, failure recovery, initial deployment, and production smoke check.
- Completed locally: compact matter presentation, unified assistant typography, readable plan disclosure, smaller conversation composer, natural-language research approval, context-aware local/save messaging, desktop/mobile visual verification, keyboard-scrollable long matter, text wrapping hardening, typecheck, focused lint, production build, and independent reviewed-level critique.
- Completed in the final pass: full conversation preservation during survey/drafting, explicit assistant completion handoff above the memo, safe continuation after a completed run without overwriting the prior record, clearer local-preview persistence language, and readable trust/attribution/caveat typography.
- Corrected after finished-state visual review: retired Vaquill is no longer swept or advertised; Open US Law is the sole state-statute/constitution route; regulation gaps remain issue-specific; internal spec names, issue ids and HTML entities are removed from lawyer-facing prose; limitations are collapsed; the active composer is compact; and the capacity dashboard no longer interrupts the document.
- Corrected during live multi-turn acceptance: JSON-safe approval signing prevents unchanged plans failing their digest; “Yes, continue” after reload refreshes approval invisibly; incomplete issues no longer erase independently supported work; repository outcomes distinguish successful retrieval, incomplete authority review, and a genuine CourtListener timeout; compact export actions and readable trust text replace the sparse mobile finish state.
- Corrected after final reload: research deep links fetch their requested record directly, so a large seven-day history payload cannot prevent a completed memorandum from reopening.
- Corrected during final release acceptance: an in-memory approval token is now passed explicitly into the engine handoff; a reload refreshes that token without inserting another near-identical plan into the conversation; and scarce CourtListener opinion-text calls are spent on the highest-relevance hit for each material issue rather than provider arrival order.
- Corrected during extended acceptance: discussion about potentially useful research remains conversation rather than silently commissioning a run; failed-run retry invisibly refreshes approval; verified propositions survive an absent memo shell; incomplete authority categories limit rather than erase supported work; semantically represented findings are not repeated as standalone prose; and reviewed spoliation anchors are resolved before model-suggested cases can consume full-text capacity.
- Corrected after independent release review: the capacity API now projects both the shared 70/hour and 285/24-hour windows and computes readiness from the tighter ceiling; duplicate suppression now requires a shared source plus 75% token containment rather than topic overlap alone.
- Corrected after saved-conversation review: legacy retry records with unmatched assistant/user arrays are reduced to their newest valid alternating window before rendering or reuse as model context, so approvals appear as user turns and stale planning retries cannot read as an assistant monologue.
- Corrected during responsive conversation review: research capacity moved behind a compact context control in the composer; the control reports the real 24-turn/4,000-character conversation pressure, warns before exhaustion, and progressively discloses run and CourtListener limits only when requested.
- Corrected during viewport review: the application shell can no longer become a second, invisible scroll container when the composer regains focus. Mobile, tablet, and desktop now keep the conversation flow as the sole vertical scroller, eliminating the blank strip below the composer; tablet controls use compact labels instead of wrapping into tall pills.
- Persistence diagnosis: the misleading local-preview result was caused by launching an unauthenticated local shell while the history route correctly required an account. An authenticated production-mode preview against the tunnelled pilot database loads the saved account history; local production writes additionally require `APP_PUBLIC_ORIGIN` to match the preview origin, as designed by the CSRF gate.
- Remaining before release: the final end-to-end and DOCX render must be repeated after CourtListener's daily cap resets. The user explicitly authorized push, merge, deployment, monitoring, and PC shutdown on 2026-08-27 only after these gates pass.

## Local UX refinement acceptance criteria

1. A long initial matter is represented compactly and can be expanded without losing content.
2. Assistant turns read as dialogue, with the proposed understanding separated from the next question.
3. The research plan is progressive disclosure with scannable numbered issues and assumptions.
4. Research approval is a natural user reply in the conversation (for example, “Yes, continue”), never a detached workflow button.
5. The follow-up composer is compact, sticky, keyboard-friendly, and never obscures the active turn.
6. Desktop and 390px mobile layouts have no horizontal overflow and retain visible focus states.
7. No research-engine, quota, approval, retrieval, or evidence behavior changes.
8. A completed memorandum remains an active conversation: a lawyer can ask a short follow-up, the prior matter and result remain in context, and any new research still passes through scoped approval and the same evidence gates.
9. Successful research does not lead with a generic “Research coverage is incomplete” banner; limitations remain available in the memorandum and repository details.
10. Assistant turns use one consistent white conversational surface across alignment, completion, and follow-up states.
11. End-to-end timing is measured by stage and displayed honestly; performance changes are accepted only against the same focused scenario.
12. From the first message, ordinary conversation does not create a research plan unless the user is actually asking for research or the conversation has matured into a researchable task.
13. Questions about completed work are answered from the saved verified record; uncertainty is explained naturally and new repository work is offered only when it would materially help.
14. A research escalation preserves the conversation, proposes an inspectable plan, and still requires explicit approval before retrieval.
15. A long acceptance conversation must pass through talk → clarification → scoped research proposal → approval → engine handoff without a workflow button or generic failure state.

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
- Browser end to end: Riverside/Northstar full run and focused follow-up run reached completed memorandum views; 47 retained authorities were visible in the focused run and the conversation remained intact above the result.
- Browser legal-content acceptance: focused New York spoliation run surveyed 57 authorities, retained 43 with usable text in the desk, produced 16 verified findings and a continuous-prose CREAC memorandum, and discarded 6 unsupported assertions.
- Browser continuation acceptance: the saved Northstar memorandum accepted a new 48-hour sanctions-risk question, preserved the original matter and prior turns, and produced a focused five-issue follow-up plan in the same visible conversation. Follow-up records carry a parent link so only the newest point in a conversation appears in history.
- Finished-state visual acceptance: the generic “Research coverage is incomplete” card is absent; verification limits remain in the memorandum; assistant messages use the same white surface; and the composer reads “Ask a follow-up about this research.”
- Performance baseline: the focused run spent about 193.2 seconds gathering/classifying 57 authorities and about 260.6 seconds synthesising and independently verifying the supported propositions. The downloaded 12 KB DOCX contains 31 paragraph elements and 10 real footnotes; its three-page length is not the unit of work.
- Responsive browser check at 390px: no horizontal overflow.
- Direct API paths without an approved plan fail before repository traffic.
- Conversation-first browser acceptance: six exploratory/fact-shaping turns remained ordinary chat; a clear research request produced a reviewable plan; plain-language approval initiated retrieval; no workflow button was introduced.
- Finished-run conversation acceptance: “Why zero findings?” and a later confidence question were answered from the saved run without hiding the memo or launching repository work.
- Retrieval correction acceptance: advisory issues naming New York/SDNY/EDNY now constrain CourtListener even when no action is pending; personal-device preservation questions are distilled into index-ready ESI vocabulary. A live scoped query returned New York Appellate Division, Second Circuit and EDNY authority instead of nationwide noise.
- Final research acceptance: the corrected focused run swept 50 authorities in 231.4 seconds and produced a CREAC memorandum with 11 verified findings; 6 unsupported draft assertions were withheld. The visible memo relied on Shamash and Rossbach and candidly limited the employer-control conclusion.
- Extended conversation acceptance: six exploratory turns stayed conversational; asking what research would be useful did not create a plan; an explicit commission produced one plan beneath the assistant; natural approval began retrieval without a workflow button.
- Partial-coverage acceptance before daily exhaustion: an integrated New York spoliation run retained 25 focused authorities and produced 12 independently verified findings using VOOM, Shamash, Rossbach and Klipsch; one unsupported assertion was withheld. Subsequent repeat runs correctly returned no legal conclusions after the shared 285-request CourtListener daily cap was exhausted.
- Malformed-record regression: the exact observed 15-assistant/1-user shape now resolves to `user → assistant → user → assistant`; the inverse underflow case resolves without adjacent user turns; both speakers have programmatic labels inside the conversation log; web TypeScript, focused ESLint, and `git diff --check` pass. Browser visual verification remains part of the post-cap acceptance because the local browser session returned to the login screen on reload.
- Context-meter acceptance: a real six-message discussion remained conversational and measured 8% at two messages, 17% at four, and 25% at six; synthetic 20- and 24-message windows exercise the pre-limit warning and full-window states without consuming repository capacity.
- Responsive shell acceptance: at 390×844 and 768×900 there is zero horizontal overflow, the shell remains at scroll position zero, its bottom equals the viewport bottom, and the compact usage disclosure remains within the viewport. The former empty area below the composer is absent.

## Known risk

Broad multi-issue matters remain sensitive to CourtListener latency: one live six-issue run timed out after 120 seconds while the private Open US Law index returned 59 usable statutory records. The UI now names that outcome precisely. A separate run proved CourtListener can answer successfully, and the focused spoliation acceptance run produced a usable memorandum. End-to-end latency remains high (about 193 seconds for retrieval plus 261 seconds for synthesis and verification) and should be treated as a release-quality performance risk rather than hidden behind a generic spinner.

During extended QA the capacity panel exposed 30/70 hourly requests while exact CourtListener calls correctly refused with roughly 13 hours remaining on the shared 285-request daily cap. The capacity API and panel now include both windows and compute readiness/reset from the tighter ceiling. Release acceptance remains paused on the external daily reset so that this correction and the final memo can be verified together.

Independent world-class review verdict: HOLD pending reproducible post-reset runs and final DOCX render. Its P1 capacity-visibility/fairness finding was addressed locally by the dual-window circuit breaker; its P2 duplicate-suppression concern was addressed by requiring shared authority ids and raising containment to 75%. The remaining release blockers are the planned post-reset repetitions and final artifact/deployment evidence.

An approval may be replayed by the same authenticated subject for the exact same plan and question during its 30-minute lifetime. Authenticated quotas and route rate limits bound cost. Durable single-use needs shared idempotency storage coordinated with the existing survey-to-brief two-request sequence.

## Rollback

Revert the focused conversational-release commit. No database migration or research-engine change is involved.
