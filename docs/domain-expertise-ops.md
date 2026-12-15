# Domain expertise — failure modes & corrective action

Ship stack: specialist resolver → expertise packs → peer capabilities → UI stance cue.  
Gate: `DOMAIN_EXPERTISE_V1` (default **ON**). Migrations: `075_specialist_roles.sql`, `076_syntheses_specialist_stance.sql`.

## Response ladder

1. **Normal path** — Soft-fail and targeted fixes (below). Agents keep running; expertise may skip one run.
2. **Emergency only — kill switch** — Use **only** when agents are not performing (systematic failures, agents aborting, or production-breaking behavior). Not for single wrong stances, pack tuning, or quality polish.

---

## Emergency kill switch (`DOMAIN_EXPERTISE_V1=0`)

**When:** Agents are not performing — widespread soft-fails, agent runs dying, or domain stack clearly breaking the product path.

**Not when:** One wrong “Analysed as: …”, one bad synthesiser cluster, latency on a single first resolve, or pack wording that needs a code fix.

**How:**

1. Set **`DOMAIN_EXPERTISE_V1=0`** (or `false` / `off`) on the Vercel / app runtime env.
2. Redeploy (or wait for env hot-reload if your host supports it).
3. Agents continue with **pre-rewrite behavior**: composition lens + profile only; no stance resolve, no expertise/capability injection.
4. UI cues disappear (`domain_expertise_enabled: false` → no DomainStanceCue).

No migration rollback required. Taxonomy tables can stay; they are unused while the flag is off.

**After the emergency:** Fix root cause, then re-enable (`unset` or `DOMAIN_EXPERTISE_V1=1`) and redeploy. Do not leave the kill switch on as standing config.

---

## Failure modes → corrective action (normal path)

| Failure mode | How it shows up | Automatic behavior | Corrective action |
|--------------|-----------------|--------------------|-------------------|
| **Prep / resolve / pack throws** | Logs `[prepareAgentDomainContext] soft-fail` | Soft-fail: agent still runs **without** expertise; `input_context.domain_expertise_soft_fail=true` | Check Anthropic errors, missing tables, RLS; fix. Soft-fail is enough — kill switch only if agents stop performing |
| **Migration 075 not applied** | Catalog empty / insert errors on `specialist_roles` | Soft-fail or heuristic → `general`; sightings may fail | Apply `075_specialist_roles.sql` |
| **Migration 076 not applied** | Synthesiser insert errors on `specialist_stance` | Synth row may fail for that cluster | Apply `076_syntheses_specialist_stance.sql` |
| **Classifier LLM down** | Resolver classify fails | Heuristic from keywords/profile, else `general` | Transient: retry; sustained: fix Anthropic key/quota. Kill switch only if agent path itself fails |
| **Constructor LLM down** | New domain pack build fails | Constructor falls back to general pack text | Curated domains still fine; new domains weaker until constructor recovers |
| **Bad / spam role keys** | Pathological keys | Register rejected if confidence &lt; 0.45 or pathological key | Deprecate row (`status=deprecated`) in `specialist_roles` |
| **Wrong stance on idea** | “Analysed as: X” clearly wrong | Stance cached on `ideas.specialist_stance` | Clear cache: `UPDATE ideas SET specialist_stance = null WHERE id = '<uuid>';` then re-run agent |
| **Wrong cluster stance** | Bad synth thesis domain | Ephemeral; stored only on `syntheses.specialist_stance` | Re-run synthesiser after supersede / delete complete row for that `cluster_hash` |
| **Latency / cost on first resolve** | Extra LLM (resolver ± constructor) | Resolve-once per idea; packs cached on role row; Explorer caches block on session; Synthesiser pays per **new** cluster | Optimize / cache; not an emergency kill unless agents stop completing |
| **Quality regression (Tesla-class)** | Invented ratios, wrong framework | Capability modules + packs should gate | Fix pack/capability in code — do not use kill switch for quality tuning |
| **Period arithmetic (Eternal-class)** | ~3100× trailing P/E from quarterly PAT; annual target÷quarter as run-rate | Finance `compute-metrics` period tags + soft `finance_arithmetic_warnings` on Analyst `input_context` | Fix extractors/gates in `lib/agents/capabilities/finance/`; regression covers Eternal fixtures |
| **P&L layering (inventory double-count)** | Shrinkage treated as additive outside EBITDA; unproven cross-subsidy; invented ceilings/timelines | P&L LAYERING + MIX≠SUBSIDY gates; soft codes `inventory_loss_double_count`, `cross_subsidy_unproven`, etc. | Fix `compute-metrics` / `arithmetic-validate` / finance gates — not kill switch |
| **Explorer live weak vs ChatGPT** | Finance asks answered from memory; 2.5s search timeout | Finance mode forces search, 20s budget, always inject, session `finance_live_pack` | `lib/agents/finance-domain/*` + Explorer wiring |
| **Cross-agent pack missing** | Agents disagree on figures | `resolveFinanceLivePack` + `ideas.finance_live_pack` (migration 077) + structured fields | Apply `077_ideas_finance_live_pack.sql` |

---

## Verify healthy path

```bash
npx tsx scripts/domain-expertise-p4-regression.ts
npx tsx scripts/finance-domain-golden.ts
npx tsx scripts/specialist-role-smoke.ts   # needs DB + env
npx tsx scripts/capabilities-smoke.ts
```

SQL checks:

```sql
-- Catalog seeded
select count(*) from specialist_roles where status = 'active';

-- Stance landing on ideas
select id, specialist_stance->>'specialist_role' as role
from ideas
where specialist_stance is not null
order by updated_at desc nulls last
limit 20;

-- Soft-fails in progressions
select idea_id, agent_type, input_context->>'domain_expertise_soft_fail' as soft_fail
from idea_progressions
where (input_context->>'domain_expertise_soft_fail') = 'true'
order by created_at desc
limit 20;

-- Finance arithmetic soft warnings (Analyst)
select idea_id, input_context->'finance_arithmetic_warnings' as warnings
from idea_progressions
where agent_type = 'analyst'
  and input_context->'finance_arithmetic_warnings' is not null
order by created_at desc
limit 20;

-- Synthesiser cluster stance
select cluster_hash, specialist_stance->>'specialist_role' as role, status
from syntheses
where specialist_stance is not null
order by created_at desc
limit 20;
```

---

## What this stack does *not* touch

- Connector / Tagger cron
- Linguistic extractor / Thinker Model synthesiser Edge (profile map — not capture specialist stance)
- Edge `run-agents` Developer (not on production cron; capture Developer uses Next.js path)

Cron production surface for this work: **brain Synthesiser** (`/api/agents/synthesiser`) already uses cluster domain prep.
