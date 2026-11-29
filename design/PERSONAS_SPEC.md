# Personas — design draft (v1, 2026-11-28)

Status: for review. Not implemented.

## Operating model (decided by Viswa, 2026-11-28)

Sarathy front-runs everything. Viswa talks only to Sarathy. Personas are staff
that report to Sarathy; Sarathy reports to Viswa. No permission-asking for
escalation, no "shall I consult the tax persona?" — Sarathy decides, acts, and
reports the outcome. The secretary analogy is literal: Sarathy holds the case
file, reaches out to the specialist, documents the artifact, and answers from
it later.

## Thesis

A persona is **not a personality prompt**. Persona prompting improves tone and
framing, not factual accuracy (*When a Helpful Assistant Is Not Really
Helpful*, 2024 + 2026 replications; *When Does Persona Prompting Actually
Help?*, arXiv 2605.29420). Persona-conditioned retrieval also injects
selection bias (EMNLP 2026, financial analysis). What produces expert behaviour:

1. **Procedure** — the checklist a real professional runs unprompted.
2. **Evidence discipline** — admissible sources, freshness, citation form.
3. **Tools** — what the role may reach for.
4. **Framing** — tone, structure, what it refuses to hand-wave.

    persona = playbook + evidence contract + tool scope + voice
    knowledge = scoped, provenance-tracked KB + case files — never prompt text

## The durable asset is the case file, not the agent

A consultant without a case file is a search engine. What makes a real
engagement feel real is continuity: facts already established, documents
already gathered, advice already given, questions still open.

    workspace/cases/<persona>/<case-id>/
      case.md          # who, what, jurisdiction, status, opened/updated
      facts.md         # established facts, each with provenance
      sources.jsonl    # retrieved docs: url, jurisdiction, effective_from,
                       #   effective_to, retrieved_at, sha256
      advice/          # dated consultation outputs — append-only, immutable
      open-questions.md

Subagents are transport. If delegation is later replaced (jobs, tmux, a
different provider), the case file survives untouched.

## Two modes — complementary, never conflated

| Mode | What it is | When |
|---|---|---|
| **Lens** | persona injected into Sarathy's own conversation | quick, single-turn, "what's the FBAR threshold for 2026?" |
| **Consult** | subagent + case file + artifact | multi-source, multi-jurisdiction, "model my departure-tax exposure" |

If everything is a consult, a two-line question takes 90 seconds. If nothing
is, deep work never happens. Sarathy picks, silently, and announces consults
("checking with the tax advisor") so a slow turn reads as diligence.

## Injection (lens mode)

`ContextBuilder.build_system_prompt(persona=...)` appends one
`# Active Persona — <name>` section at the **end** of the prompt, after skills.
Stable prefix stays byte-identical → prompt caching survives.

Precedence, stated inside the block: identity/safety core > persona > skills >
session instructions. Sarathy stays Sarathy; the persona is a hat, and says so.

## Tool scope

Reuse the satellite plumbing: `tools_override` (advertised) + `allowed_tools`
(hard-enforced in `ToolRegistry.execute`). Frontmatter carries `tools:` and
`tools_deny:`.

Hard rule: a persona may only **narrow** the global tool set, never widen it.

## Knowledge and provenance

- Ingest: URL/PDF → normalize → chunk → FTS5 under the persona, with a
  `sources.jsonl` row (jurisdiction, effective dates, sha256).
- Retrieve neutral: persona KB → global KB → web. The persona changes the query
  plan (always check both jurisdictions), not what counts as evidence.
- Every high-stakes claim carries `[source, effective date]`. Newest source for
  a jurisdiction older than the staleness window → say so unprompted.
- Missing evidence → "I don't have the current rule for X". Never improvisation.

## No boilerplate disclaimers

Dropped, per Viswa. Replaced by the evidence contract: citations, effective
dates, staleness flags, explicit unknowns. That is the protection; "I am an AI"
is noise.

## Session binding

`session.metadata["persona"] = slug` — same mechanism as `reasoning_effort`,
`verbose`, `topic`. Default: none (plain Sarathy).

Commands: `/persona <slug>`, `/persona off`, `/persona list`, `/persona show`,
`/case [list|open <id>]`, `/consult off|on`.
Dashboard: picker in chat header, persona chip on session rows, Settings →
Personas segment (CRUD, tool checkboxes, KB upload/list, test box), Cases view.

## Seed roster (proposed)

1. `cross-border-tax` — US/CA (+ India where relevant). Playbook: residency and
   treaty tie-breaker → both countries' filing obligations → treaty article →
   FBAR / Form 8938 / FATCA thresholds → departure tax (s.128.1 deemed
   disposition) → retirement accounts (RRSP/TFSA/401k/IRA) → state nuance →
   cited output with open questions.
2. `wealth-manager` — allocation, tax-aware sequencing, India–Canada transfer
   plan anchored on the existing Personal-Finance doc.
3. `career-coach` — positioning, narrative, negotiation; grounded in real
   history from the KB.
4. `head-hunter` — market scan, role-fit scoring, outreach drafts.
5. `family-doctor` — records Q&A, appointment prep, question lists, trend
   reading. Never diagnoses; prepares.

## Phasing

**No gateway code is required for any of this.** Verified 2026-11-29:

- Personas are markdown files. `read_file` is the loader — the same mechanism
  skills already use. There is nothing to build.
- Activation is session memory, with a small state file as the durable backup
  for when context is compacted. No `/persona` command, no session metadata key.
- Consult jobs are `kind=sdd`. `--kind` is free text (TEXT column, default
  `sdd`), and `sdd-delegation` already covers "token-heavy, fully-scoped
  transform tasks". `jobctl run --dir <workspace>` gives the agent read access
  to `personas/` and `cases/`. No new kind, no launcher change.
- `tools_deny` in frontmatter is **advisory** — a promise Sarathy keeps, not
  enforcement. Hard enforcement exists in the satellite path if ever needed, but
  for a single-user system it is unnecessary.

What remains is authoring and verification, not engineering:

- **P1 Case files** — directory layout, provenance rows, append-only advice.
  Pure convention, no code.
- **P2 Personas** — the files (done for five), golden-question runs against
  `evals/expected.md`, status promoted from `planned` to `trial`.
- **P3 Consult** — a spec template for consult jobs + one pilot run to prove the
  case-file round trip.
- **P4 Packs** — fill jurisdiction/market packs with cited facts as questions
  actually require them. Lazy, demand-driven, never bulk.
- **P5 Optional** — per-persona TTS voice (the only genuine code change), and
  hard tool enforcement if the advisory model ever proves insufficient.

## Risks

- **Latency** — a consult is 5–15 model calls. Acceptable if announced.
- **Summary loss** — the artifact is the source of truth; quote it, re-open it,
  never paraphrase from memory.
- **Re-derivation** — without a shared persona KB every consult re-downloads the
  same statutes. Case files and the KB are two halves of one thing.
- **Front-running drift** — acting autonomously must still be legible: every
  consult reports who was consulted, what was found, what it cost.

## Open questions

1. Tax persona: US/CA only, or US/CA + India from day one?
2. Family doctor: records Q&A + appointment prep only, or symptom triage?
3. Per-persona model/voice overrides, or one model everywhere?
4. Build path: direct vs SDD job.
