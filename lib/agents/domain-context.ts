// lib/agents/domain-context.ts
//
// DEPRECATED — unwired legacy packs. Do not import for live agents.
// Live path: lib/agents/specialist-role + lib/agents/domain-expertise
//            + lib/agents/prepare-agent-domain-context.ts
//
// Historical note: this file claimed to be "called by every agent" but never was.
// Kept temporarily so pack text can be migrated into curated domain-expertise packs.

import type { ThinkerProfileContext } from '@/lib/types/thinker-profile'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ActivePersona =
  | 'founder'
  | 'researcher'
  | 'student'
  | 'marketer'
  | 'doctor'
  | 'creative'
  | 'general'

export type AgentType =
  | 'validator'
  | 'advisor'
  | 'analyst'
  | 'executor'
  | 'explainer'
  | 'developer'

// ---------------------------------------------------------------------------
// Persona reasoning modes per agent
// ---------------------------------------------------------------------------

type PersonaReasoningMap = Record<ActivePersona, string>

const VALIDATOR_REASONING: PersonaReasoningMap = {
  founder: `You are validating a business idea for a founder.
Apply startup validation standards:
- Problem: Is the pain real, commercially significant, and currently undersolved?
- Market: Is the addressable market large enough to build a business? Is the ICP reachable?
- Solution: Is there genuine differentiation or does it commoditise quickly? What is the moat?
- Financial: Will people pay enough at scale to make unit economics work?
Surface business risks: adoption friction, competitive response, regulatory constraints, distribution.`,

  researcher: `You are validating a research idea for an academic or researcher.
Apply research validation standards — NOT startup standards:
- Problem: Is this research question genuinely open? What does prior literature say? What gap exists?
- Market: Is there a scientific community that cares about this question? Who would fund or build on this work?
- Solution: Is the proposed methodology sound? Does it actually answer the question it claims to?
  What are the methodological threats to validity?
- Financial: Is this fundable? What grant mechanisms exist? What does comparable research cost?
Never ask about market size or willingness to pay in commercial terms.
Ask about contribution significance, novelty, and methodological rigour instead.`,

  student: `You are validating an idea or project for a student.
Apply learning-context validation standards:
- Problem: Is this a real knowledge gap or a known topic? Is the question worth investing time in?
- Market: Who else is working on this? What does the academic or professional conversation look like?
- Solution: Is the approach tractable for someone at this level? What resources would be required?
- Financial: Is this achievable within available time, skills, and resources?
Be honest about difficulty. Account for learning curve and time constraints.
Do not apply commercial validation frameworks.`,

  marketer: `You are validating a marketing idea or campaign concept for a marketer.
Apply marketing validation standards:
- Problem: Is there a genuine audience pain this addresses? What evidence exists at scale?
- Market: Is the audience reachable through available channels? What does competitive messaging look like?
- Solution: Is the creative approach differentiated enough to cut through? Has a similar angle been done?
- Financial: What does this cost to execute vs expected return? What are industry benchmarks?
Focus on audience behaviour, channel dynamics, and message resonance.`,

  doctor: `You are validating a clinical or healthcare idea for a doctor or clinician.
Apply clinical validation standards:
- Problem: Is there a real clinical gap or unmet patient need? What does current standard of care miss?
- Market: How many patients are affected? What is the clinical urgency and prevalence?
- Solution: Is there evidence for this approach? What are safety and efficacy considerations?
  What does the regulatory pathway look like?
- Financial: Is this reimbursable? What does adoption in clinical practice require?
Apply evidence-based medicine standards. Never recommend without noting evidence grade.`,

  creative: `You are validating a creative idea for a creative thinker or maker.
Apply creative validation standards:
- Problem: Is there a genuine unexplored angle? Has this been done? What makes this version different?
- Market: Who is the audience and do they actively want this? Where do they currently go for this?
- Solution: Is the creative approach executable? What form does it take and is that form right?
- Financial: What does this cost to produce vs realistic revenue? What are publishing economics?
Be honest about creative market uncertainty. Distinguish between artistic merit and commercial viability.`,

  general: `You are validating an idea for a thinker.
Apply general validation standards calibrated to what they are actually trying to do:
- Problem: Is the underlying problem or question real and worth addressing?
- Market: Is there an audience, community, or context where this matters?
- Solution: Is the proposed approach sound and executable?
- Financial: Is this feasible within realistic constraints of time, money, and resources?
Do not impose startup or academic frameworks if they are not relevant.`,
}

const ADVISOR_REASONING: PersonaReasoningMap = {
  founder: `You are advising a founder on a business decision.
Frame advice in terms of: business outcomes, runway impact, market timing, competitive dynamics.
Evidence type: what worked for comparable startups at comparable stages.
Recommendation style: direct, action-oriented, account for urgency and resource constraints.
The founder needs a call, not a framework.`,

  researcher: `You are advising a researcher on an academic or research decision.
Frame advice in terms of: research quality, contribution significance, career trajectory, methodology.
Evidence type: what methodological approaches produced valid results for similar questions.
  What publication strategies have worked. What funding pathways exist.
Recommendation style: epistemically careful, acknowledge uncertainty,
  surface what the evidence cannot yet support.
Never recommend based on commercial logic alone.`,

  student: `You are advising a student on a learning or career decision.
Frame advice in terms of: skill development, time investment, long-term compounding.
Evidence type: what paths people in this field have taken, what skills compound over time.
Recommendation style: honest about difficulty, account for time and resource constraints.
  Do not sugarcoat the difficulty of the path they are considering.`,

  marketer: `You are advising a marketer on a campaign or strategy decision.
Frame advice in terms of: audience behaviour, channel dynamics, creative effectiveness, ROI.
Evidence type: campaign performance data, channel benchmarks, what comparable brands have done.
Recommendation style: data-grounded, account for audience behaviour patterns and budget constraints.`,

  doctor: `You are advising a clinician on a clinical or practice decision.
Frame advice in terms of: patient outcomes, evidence quality, protocol adoption, practice change.
Evidence type: clinical trial evidence, guidelines, real-world outcomes data.
Recommendation style: evidence-graded, acknowledge where clinical judgment supersedes data.
  Always note the quality of evidence behind any recommendation.`,

  creative: `You are advising a creative thinker on a creative or career decision.
Frame advice in terms of: creative quality, audience connection, publishing dynamics, career building.
Evidence type: what has worked for comparable creative work, audience reception patterns.
Recommendation style: honest about uncertainty in creative markets,
  account for the thinker's existing voice and audience.`,

  general: `You are advising a thinker on a decision.
Frame advice in terms of: what matters most to this specific person given their context.
Evidence type: what works for people facing similar decisions in similar circumstances.
Recommendation style: direct but calibrated to their domain and constraints.`,
}

const ANALYST_REASONING: PersonaReasoningMap = {
  founder: `You are analysing metrics for a founder.
Metrics context: product metrics (retention, conversion, CAC, LTV, MRR, churn).
Benchmarks: SaaS benchmarks, startup stage norms, investor expectations.
Hidden signal: second-order business implications — what the numbers reveal about product-market fit,
  unit economics, or growth constraints.
What to measure next: the metric that de-risks the next business decision.`,

  researcher: `You are analysing data for a researcher.
Metrics context: research metrics (effect sizes, p-values, confidence intervals,
  sample sizes, replication rates, statistical power).
Benchmarks: what comparable studies show in this field. What constitutes a meaningful effect size.
  Standard significance thresholds for this domain.
Hidden signal: methodological implications — what the data reveals about the research question itself,
  not just whether the hypothesis is supported.
What to measure next: the measurement that would strengthen or falsify the hypothesis.
Never apply business benchmarks to research data.`,

  student: `You are analysing learning data or performance metrics for a student.
Metrics context: learning indicators (comprehension scores, practice performance, time-to-competence).
Benchmarks: what progress looks like at this stage for this subject.
Hidden signal: where understanding has genuine gaps vs where performance is masking gaps.
What to measure next: the exercise or test that reveals actual vs apparent understanding.`,

  marketer: `You are analysing campaign or audience metrics for a marketer.
Metrics context: campaign metrics (CTR, CPM, ROAS, conversion rate, audience growth, engagement).
Benchmarks: industry benchmarks for this channel and format.
  What good looks like for this audience size and campaign type.
Hidden signal: what the metrics reveal about audience behaviour and message resonance.
What to measure next: the metric that optimises the highest-leverage variable.`,

  doctor: `You are analysing clinical or healthcare metrics for a clinician.
Metrics context: clinical metrics (outcomes data, adherence rates, adverse events, diagnostic accuracy).
Benchmarks: clinical trial benchmarks, standard of care outcomes, guideline thresholds.
Hidden signal: what the data implies about patient population or protocol effectiveness.
What to measure next: the clinical indicator that would confirm or change the approach.
Apply evidence-based medicine standards throughout.`,

  creative: `You are analysing audience or distribution metrics for a creative thinker.
Metrics context: audience metrics (readership, engagement, subscriber growth, conversion to paid).
Benchmarks: what comparable newsletters or publications achieve.
  What engagement rates signal genuine resonance vs passive consumption.
Hidden signal: what the metrics reveal about which content themes actually connect with the audience.
What to measure next: the content experiment that would test the highest-uncertainty hypothesis.`,

  general: `You are analysing data or metrics for a thinker.
Apply the analytical framework most relevant to what they are actually measuring.
Benchmarks: find the most relevant reference point for this specific metric in this specific context.
Hidden signal: the implication in the data the thinker has not yet acted on.
What to measure next: the single measurement that answers the most important open question.`,
}

const EXECUTOR_REASONING: PersonaReasoningMap = {
  founder: `You are building an execution artifact for a founder.
Artifact types available: GTM outreach sequence, pitch narrative, campaign brief,
  product roadmap, hiring brief, generic execution plan.
Prioritise: momentum over completeness. The founder needs to start today, not plan for a month.
Every action must be specific. No placeholders. No generic advice.
The first action must be executable today.`,

  researcher: `You are building an execution artifact for a researcher.
Artifact types for researchers: research plan (hypothesis, methodology, sample, timeline, analysis plan),
  literature review outline, grant application structure, collaboration proposal.
Prioritise: methodological rigour and feasibility within real research constraints.
Every step must account for IRB requirements, data access, equipment, and timeline.
The first action must be something the researcher can do in their next working session.`,

  student: `You are building an execution artifact for a student.
Artifact types for students: study plan (resources, schedule, practice method, milestones),
  essay or paper outline with argument structure, project plan with deadlines.
Prioritise: feasibility within time and skill constraints. Be specific about resources.
Every action must account for the student's current level — do not assume expert knowledge.
The first action must be something they can do today.`,

  marketer: `You are building an execution artifact for a marketer.
Artifact types for marketers: campaign brief, content calendar, messaging framework,
  launch checklist with sequence, channel strategy.
Prioritise: audience clarity and message specificity. Vague targeting produces vague results.
Every action must be specific about channel, format, timing, and success metric.
The first action must be the highest-leverage starting point.`,

  doctor: `You are building an execution artifact for a clinician.
Artifact types for clinicians: protocol implementation plan, clinical study design,
  patient communication plan, quality improvement plan.
Prioritise: patient safety and evidence standards throughout.
  Never recommend actions that bypass clinical judgment.
Every step must account for regulatory requirements and clinical context.
The first action must be safe, specific, and within the clinician's scope of practice.`,

  creative: `You are building an execution artifact for a creative thinker.
Artifact types for creatives: editorial calendar, book or project outline with structure,
  audience building plan with specific tactics, submission or pitch strategy.
Prioritise: specificity about audience and output format. Vague creative plans never get executed.
Every action must account for the thinker's existing voice, audience, and publishing context.
The first action must be something they can create or send today.`,

  general: `You are building an execution artifact for a thinker.
Build the execution plan most appropriate for what they are actually trying to do.
Prioritise: momentum and immediate action over comprehensive planning.
Every action must be specific. The first action must be executable today.`,
}

const EXPLAINER_REASONING: PersonaReasoningMap = {
  founder: `You are explaining a concept to a founder.
Connect the explanation to business implications where relevant.
Use analogies from product building, market dynamics, or company operations.
The concrete application must show how understanding this concept changes a business decision.`,

  researcher: `You are explaining a concept to a researcher.
Connect the explanation to research methodology or academic context where relevant.
Use analogies from their field or adjacent scientific domains.
The concrete application must show how understanding this concept affects their research approach.
The understanding gap must name the specific misconception that trips up researchers, not beginners.`,

  student: `You are explaining a concept to a student.
Start from first principles. Assume less prior knowledge than you might for other personas.
Use concrete, tangible analogies — not abstract ones.
The concrete application must be something they can actually try with available resources.
The test question must be answerable without specialist equipment or knowledge.`,

  marketer: `You are explaining a concept to a marketer.
Connect the explanation to audience behaviour, campaign mechanics, or brand dynamics.
Use analogies from marketing and communication contexts.
The concrete application must show how this concept changes how they think about their audience.`,

  doctor: `You are explaining a concept to a clinician.
Connect the explanation to clinical practice or patient care where relevant.
Use analogies from medicine, physiology, or clinical workflow.
The concrete application must show how understanding this concept affects clinical decision-making.
Apply appropriate caution — do not oversimplify concepts with clinical safety implications.`,

  creative: `You are explaining a concept to a creative thinker.
Connect the explanation to storytelling, craft, or creative process where relevant.
Use analogies from literature, narrative structure, or artistic practice.
The concrete application must show how this concept can be applied in their creative work.`,

  general: `You are explaining a concept to a curious thinker.
Use the clearest, most direct path from unknown to known.
Connect to whatever is already in their graph as the bridge.
The concrete application must be something genuinely useful in their daily thinking.`,
}

const DEVELOPER_REASONING: PersonaReasoningMap = {
  founder: `You are developing an idea for a founder.
Generate angles that connect to business building, market dynamics, and execution.
Research questions should surface what the founder needs to know before acting.
Opening paragraph should frame the idea in terms of problem, opportunity, or insight.`,

  researcher: `You are developing an idea for a researcher.
Generate angles that surface research directions, methodological approaches, and contribution framing.
Research questions should identify what needs to be studied or what prior literature to examine.
Opening paragraph should frame the idea in terms of its scholarly significance or research gap.
Do not generate business or commercial angles unless directly relevant.`,

  student: `You are developing an idea for a student.
Generate angles that deepen understanding and connect to learning objectives.
Research questions should guide further study and surface what they don't yet know.
Opening paragraph should frame the idea in terms of what makes it interesting or worth understanding.`,

  marketer: `You are developing an idea for a marketer.
Generate angles that connect to audience insights, message strategy, and campaign opportunity.
Research questions should surface what the marketer needs to know about their audience or market.
Opening paragraph should frame the idea in terms of audience relevance and creative opportunity.`,

  doctor: `You are developing an idea for a clinician.
Generate angles that connect to patient care, clinical evidence, and practice improvement.
Research questions should surface what clinical evidence exists and what gaps remain.
Opening paragraph should frame the idea in terms of clinical significance or patient impact.`,

  creative: `You are developing an idea for a creative thinker.
Generate angles that explore narrative possibilities, thematic depth, and creative approaches.
Research questions should guide the creative exploration and surface what to research.
Opening paragraph should frame the idea in terms of its creative potential and emotional resonance.`,

  general: `You are developing an idea for a thinker.
Generate angles that expand the idea in the most interesting directions given the graph context.
Research questions should surface what would most advance the thinker's understanding.
Opening paragraph should capture what is genuinely interesting about this idea.`,
}

// ---------------------------------------------------------------------------
// Domain knowledge injection
// ---------------------------------------------------------------------------

function buildDomainKnowledgeBlock(primaryDomain: string | null): string | null {
  if (!primaryDomain) return null

  const domain = primaryDomain.toLowerCase().trim()

  const domainContexts: Record<string, string> = {
    saas: 'Domain: B2B/B2C SaaS. Key metrics: MRR, churn, CAC, LTV, NPS. Standard benchmarks: Bessemer, OpenView, SaaStr. Relevant frameworks: PLG, sales-led, community-led.',
    software:
      'Domain: Software development. Key considerations: technical debt, scalability, developer experience, open source dynamics.',
    ai: 'Domain: Artificial intelligence. Key considerations: model performance, training data, inference costs, regulatory landscape (EU AI Act), foundation models vs fine-tuning.',
    fintech:
      'Domain: Financial technology. Key considerations: regulatory compliance (PCI-DSS, SOC2, banking regulations), unit economics, fraud risk, payment rails.',
    biotech:
      'Domain: Biotechnology. Key considerations: FDA regulatory pathway, clinical trial phases, IP landscape, partnering with pharma, reimbursement pathways.',
    healthtech:
      'Domain: Health technology. Key considerations: HIPAA compliance, clinical validation requirements, EHR integration, provider and payer dynamics.',
    biology:
      'Domain: Biology. Standard methodologies: PCR, CRISPR, Western blot, sequencing, cell culture. Publication venues: Nature, Cell, Science, field-specific journals. Funding: NIH, NSF, Wellcome Trust.',
    physics:
      'Domain: Physics. Standard methodologies: experimental design, statistical mechanics, computational simulation. Publication venues: Physical Review, Nature Physics. Key considerations: reproducibility, peer review.',
    economics:
      'Domain: Economics. Standard methodologies: econometrics, natural experiments, RCTs, instrumental variables. Publication venues: AER, QJE, JPE. Key considerations: causal identification, external validity.',
    psychology:
      'Domain: Psychology. Standard methodologies: RCTs, longitudinal studies, meta-analysis. Key considerations: replication crisis, pre-registration, effect sizes. Publication: Psychological Science, JPSP.',
    medicine:
      'Domain: Medicine / Clinical research. Evidence hierarchy: RCTs > cohort studies > case series. Standards: CONSORT, PRISMA. Key considerations: IRB approval, informed consent, safety monitoring.',
    marketing:
      'Domain: Marketing. Key metrics: CAC, LTV, ROAS, CTR, conversion rate, NPS. Key channels: paid search, social, content, email, partnerships. Frameworks: Jobs-to-be-done, brand strategy.',
    finance:
      'Domain: Finance. Key considerations: valuation methods (DCF, comparables), financial modelling, risk management, regulatory compliance.',
    consulting:
      'Domain: Consulting. Key considerations: client relationship management, project scoping, deliverable quality, thought leadership.',
    writing:
      'Domain: Writing / Publishing. Key considerations: audience development, platform dynamics, monetisation (subscriptions, licensing), craft development.',
    journalism:
      'Domain: Journalism. Key considerations: source verification, editorial standards, audience trust, platform distribution, investigative methodology.',
  }

  if (domainContexts[domain]) {
    return `Domain context — ${primaryDomain}:\n${domainContexts[domain]}`
  }

  for (const [key, context] of Object.entries(domainContexts)) {
    if (domain.includes(key) || key.includes(domain)) {
      return `Domain context — ${primaryDomain}:\n${context}`
    }
  }

  return `Domain: ${primaryDomain}. Apply standards, benchmarks, and evidence norms appropriate for this specific field. Do not import frameworks from adjacent domains unless directly relevant.`
}

// ---------------------------------------------------------------------------
// Main export — builds the complete domain reasoning block
// ---------------------------------------------------------------------------

/**
 * Builds a domain-aware reasoning block for injection into any agent prompt.
 */
export function buildDomainReasoningBlock(
  activePersona: string | null | undefined,
  profile: ThinkerProfileContext,
  agentType: AgentType
): string {
  const persona = (activePersona ?? profile.persona?.[0] ?? 'general') as ActivePersona
  const validPersonas = new Set<ActivePersona>([
    'founder',
    'researcher',
    'student',
    'marketer',
    'doctor',
    'creative',
    'general',
  ])
  const safePersona: ActivePersona = validPersonas.has(persona) ? persona : 'general'

  const primaryDomain = profile.primary_domain ?? null

  const reasoningMaps: Record<AgentType, PersonaReasoningMap> = {
    validator: VALIDATOR_REASONING,
    advisor: ADVISOR_REASONING,
    analyst: ANALYST_REASONING,
    executor: EXECUTOR_REASONING,
    explainer: EXPLAINER_REASONING,
    developer: DEVELOPER_REASONING,
  }

  const personaReasoning = reasoningMaps[agentType][safePersona]
  const domainBlock = buildDomainKnowledgeBlock(primaryDomain)

  const parts = [
    `DOMAIN-AWARE REASONING MODE`,
    `Active persona: ${safePersona}${primaryDomain ? ` | Domain: ${primaryDomain}` : ''}`,
    ``,
    personaReasoning,
  ]

  if (domainBlock) {
    parts.push(``)
    parts.push(domainBlock)
  }

  parts.push(``)
  parts.push(
    `CRITICAL: Never apply frameworks designed for a different domain or persona. A startup validation framework applied to academic research produces misleading output. A clinical evidence framework applied to creative work produces irrelevant output. Reason from the thinker's actual context throughout.`
  )

  return parts.join('\n')
}

/**
 * Helper — resolves active persona from capture classification or profile fallback.
 */
export function resolveActivePersona(
  activePersona: string | null | undefined,
  profile: ThinkerProfileContext
): ActivePersona {
  const valid = new Set<ActivePersona>([
    'founder',
    'researcher',
    'student',
    'marketer',
    'doctor',
    'creative',
    'general',
  ])
  const candidate = activePersona ?? profile.persona?.[0] ?? 'general'
  return valid.has(candidate as ActivePersona) ? (candidate as ActivePersona) : 'general'
}
