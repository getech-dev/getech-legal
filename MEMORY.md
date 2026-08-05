# Decision log

Newest first. Format: what was decided / why / what was rejected and why.
Never contradict an entry here without flagging it first.

---

## 2026-08-05 — Europe is carried by a UK selection; the tickbox is gone

**Decided, final.** Selecting `uk` searches Strasbourg automatically and does NOT
search EUR-Lex. "Europe" is no longer a tickbox — it is shown in the picker as an
inert row reading "with UK", so the repositories behind it stay visible and
nobody has to guess whether a UK run reached Strasbourg. A plan that positively
names `eu` as a governing system opens EUR-Lex for that run.
**Built and passing 2026-08-05 — 278/278 invariants.**

**This entry was rewritten twice the same day; the reasoning is worth keeping.**
Draft 1 kept EUR-Lex behind its own tick. Ife removed the tick, which left
EUR-Lex unreachable, so draft 2 made the whole `eu` bucket ride with `uk`. That
was wrong in a way worth naming: `authorityWeight` scores an on-system source
1.15 and another system's law 0.4, so putting `eu` in the default engagement set
handed every EU document a ~3× promotion on UK questions with no EU dimension —
the promotion-of-noise failure that `authorityWeight`'s own comment was written
about. Ife then made the decisive point: **the UK left the Union but adopts the
Convention**, so the two halves of Europe should never have been treated alike.

The fact that settles it: **EU-derived legislation that still binds in the UK is
published as UK law on legislation.gov.uk**, which this engine already searches
under OGL. So EUR-Lex adds CJEU case law and little else to a UK matter — not
nothing, which is why naming `eu` still opens it, but not enough to earn a sweep
and governing weight on every UK question.

**Two traps this walked into. Do not re-introduce them.**

1. *`providerAppliesToSystems` fails open on an empty governing list.* An
   unplanned run therefore reached every provider, so a UK run with no alignment
   plan still pulled in EUR-Lex. Failing open is correct as a way of not
   filtering law away, and wrong as a way of ADDING another system's law. Fixed
   by `defaultGoverningSystems`, shared between the validator's
   named-nothing path and the engine's no-plan path so the two cannot drift.
2. *The narrowing must bite only on a bucket that CAME ALONG.* The first version
   keyed off `IMPLIED_ONLY_JURISDICTIONS`, which meant a scope of `["eu"]` — a
   question whose subject IS European law — also lost EUR-Lex. Four EU recall
   checks went red and caught it. The test is now whether the CARRIER (`uk`) is
   present, not whether the bucket is implied-capable.

**Why.** The ECHR is not foreign law to a UK lawyer — it is domesticated by the
Human Rights Act 1998. Any HRA or Convention-rights point needs Strasbourg
authority, so a UK-scoped run that silently omits it is under-retrieving on a
question of UK law. EU law is different: post-Brexit it bites only on assimilated
/ retained EU law, so auto-firing EUR-Lex on every UK question would spend a
sweep and add foreign-law noise to questions with no EU dimension.

The distinction already exists in the type system — `SYSTEMS_BY_JURISDICTION.eu`
is `["eu", "echr"]` (legal-system.ts) and `LegalSystem` keeps `echr` apart with
the comment "Council of Europe, not the EU. Kept apart because it is a different
order." This decision makes retrieval honour a split the types already record.

**Rejected.**
- *Adding `echr` to `SYSTEMS_BY_JURISDICTION.uk`.* Smallest diff, but it asserts
  that Strasbourg is a UK legal system. It is not. The tagging layer would then
  mislabel provenance, and provenance honesty is load-bearing here.
- *Leaving it as-is and telling users to tick both.* Rejected: it makes correct
  retrieval depend on the user already knowing the EU/Council-of-Europe
  distinction, which is exactly the knowledge the tool exists to supply.
- *Hiding the Europe row entirely.* Rejected: this codebase does not hide
  coverage. A user must be able to see that a UK run reaches Strasbourg.
- *Expanding the scope inside the engine.* Rejected: the engine's contract is
  "search exactly the jurisdictions you are handed", and the invariant that a
  UK-scoped retrieval returns only UK sources is worth keeping. Resolving user
  intent into scope is the API boundary's job, so `withImpliedJurisdictions` is
  applied in the run and align routes and in plan validation — not in `engine.ts`.

**One consequence worth remembering.** The alignment fallback — "naming no
governing system engages every system in the bucket" — now yields six systems for
a UK run, including `eu` and `echr`. That is load-bearing, not incidental: if it
stopped at the four UK systems, every HUDOC result would be tagged as a system
the plan does not engage, i.e. searched and then discarded as foreign.

---

## 2026-08-05 — HUDOC: request commercial reproduction permission from the ECHR

**Decided.** Send a written permission request to the European Court of Human
Rights (publications unit) to reproduce judgment text inside GE Tech. Sent
2026-08-05 to publishing@echr.coe.int.

**Why.** HUDOC is recorded `not_granted` in licensing.ts and the sweep is off.
The blocker turned out to be narrower than assumed: the ECHR copyright terms say
**nothing** about computational analysis, text mining or AI — unlike the Open
Justice Licence, there is no TDM carve-out. What puts GE Tech outside the free
grant is only that it is *commercial and access-restricted*, where the free grant
covers "private use or … information and education … free of charge". So this is
a commercial reproduction request, not a TDM licence request.

Prioritised above the E&W gap because Strasbourg coverage is a **UK** hole (see
entry above), the provider is already written and wired, and ECHR judgments are
in English — so no second-language retrieval stack is needed.

**Rejected.**
- *The ECHR web contact form* (`app.echr.coe.int/Contact/EchrContactForm`).
  Reachable, but it has no category matching a reproduction request, and it posts
  to an endpoint named `wsContactTest/api`. Kept as fallback.

---

## 2026-08-05 — BAILII will not be used, ever

**Decided.** BAILII is permanently off the table as a source. Do not revisit.

**Why.** Its terms prohibit precisely what this engine does, in almost these
words: "incorporating search results or HTML versions of judgments into another
website or **into the output of a computer program not provided by BAILII
itself**". It separately prohibits *storing* search results or HTML versions of
judgments, and prohibits bulk downloading by automated mechanisms. Its robots.txt
disallows the UK, Scotland, Northern Ireland, Ireland, Wales and EU paths for all
user-agents, and bans GPTBot site-wide. BAILII states it monitors for automated
access and blocks without notice.

It is therefore a *worse* position than Find Case Law, which excludes
computational analysis but publishes a free route to permission.

**Rejected.** *Using BAILII for depth of coverage pre-2003, where Find Case Law
thins out.* The coverage argument is real and irrelevant — the terms are refused
on their face, not balanced against benefit.

---

## 2026-08-05 — EU member-state law (France, Germany, Netherlands) is out of scope

**Decided.** No national law of any EU member state. Not now, not as part of the
current EU work.

**Why.** Two reasons, the second decisive. (1) `Jurisdiction` is
`us | ca | uk | eu` — there is no slot for a member state, so this is a data-model
change, not a provider file. (2) Retrieval is BM25 over a hand-authored **English**
concept map and English stopword lists. EUR-Lex sidesteps this by filtering to
`ENG`; national sources have no English edition. "Add France" therefore means a
stemmer, stopword list, concept map and verification layer in a second language.
That cost dwarfs every licensing question involved.

**Rejected.**
- *The European e-Justice ECLI search engine* as a one-integration shortcut.
  Verified 2026-08-05: the "resolver" redirects into a client-rendered search UI
  rather than returning a document, it surfaces metadata not full text, coverage
  is voluntary and uneven per member state, and the portal page was last updated
  17/11/2021.

**If revisited, France first.** Judilibre (Cour de cassation) via PISTE is free
under Licence Ouverte 2.0, and its bar on reusing judge identity data to evaluate
or predict professional practice is already satisfied by our no-judge-analytics
design. Its CGU (CGU_open_data_V8.pdf) has NOT been read.
