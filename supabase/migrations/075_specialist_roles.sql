-- Living specialist-role taxonomy + per-idea stance cache for domain expertise.
-- Global catalog: authenticated users read active roles; writes via service role only.

-- ─── specialist_roles (global living taxonomy) ───────────────────────────────

CREATE TABLE IF NOT EXISTS public.specialist_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  label text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  parent_category text,
  pack_source_default text NOT NULL DEFAULT 'constructed'
    CHECK (pack_source_default IN ('curated', 'constructed')),
  constructed_pack_text text,
  constructed_pack_version integer NOT NULL DEFAULT 0,
  curated_pack_id text,
  sighting_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'merged', 'deprecated')),
  merged_into_key text,
  registration_confidence real,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT specialist_roles_key_unique UNIQUE (key)
);

CREATE INDEX IF NOT EXISTS specialist_roles_status_idx
  ON public.specialist_roles (status)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS specialist_roles_sighting_count_idx
  ON public.specialist_roles (sighting_count DESC);

CREATE INDEX IF NOT EXISTS specialist_roles_aliases_gin_idx
  ON public.specialist_roles USING gin (aliases);

COMMENT ON TABLE public.specialist_roles IS
  'Living specialist-role taxonomy. Seeded at boot; grows as Aevron encounters new domains.';

-- ─── specialist_role_sightings (privacy-safe audit) ──────────────────────────

CREATE TABLE IF NOT EXISTS public.specialist_role_sightings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key text NOT NULL REFERENCES public.specialist_roles(key) ON DELETE CASCADE,
  idea_id uuid REFERENCES public.ideas(id) ON DELETE SET NULL,
  agent_type text,
  taxonomy_action text NOT NULL
    CHECK (taxonomy_action IN ('matched', 'merged', 'registered_new')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS specialist_role_sightings_role_key_created_at_idx
  ON public.specialist_role_sightings (role_key, created_at DESC);

COMMENT ON TABLE public.specialist_role_sightings IS
  'Audit of taxonomy matches/registrations. No raw capture text.';

-- ─── ideas: resolve-once stance cache ────────────────────────────────────────

ALTER TABLE public.ideas
  ADD COLUMN IF NOT EXISTS specialist_stance jsonb;

COMMENT ON COLUMN public.ideas.specialist_stance IS
  'Cached specialist-role resolution for this idea (resolve-once across output agents).';

-- ─── RLS ─────────────────────────────────────────────────────────────────────

ALTER TABLE public.specialist_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialist_role_sightings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read active specialist roles" ON public.specialist_roles;
CREATE POLICY "Authenticated read active specialist roles"
  ON public.specialist_roles FOR SELECT
  TO authenticated
  USING (status = 'active');

-- No INSERT/UPDATE/DELETE policies for authenticated — service role bypasses RLS.

DROP POLICY IF EXISTS "No direct user access to role sightings" ON public.specialist_role_sightings;
-- Sightings: no authenticated policies (service role only).

-- ─── Seed catalog ────────────────────────────────────────────────────────────

INSERT INTO public.specialist_roles (key, label, aliases, parent_category, pack_source_default, curated_pack_id, status)
VALUES
  -- Markets & capital
  ('finance_investing', 'Finance & investing', ARRAY['investing', 'equity analysis', 'stock analysis', 'valuation'], 'markets_capital', 'curated', 'finance_investing', 'active'),
  ('corporate_strategy', 'Corporate strategy', ARRAY['strategy', 'competitive strategy'], 'markets_capital', 'constructed', NULL, 'active'),
  ('macro_economics', 'Macroeconomics', ARRAY['macro', 'economics', 'monetary policy'], 'markets_capital', 'constructed', NULL, 'active'),
  ('fintech', 'Fintech', ARRAY['payments', 'financial technology'], 'markets_capital', 'constructed', NULL, 'active'),
  ('real_estate', 'Real estate', ARRAY['property', 'cre'], 'markets_capital', 'constructed', NULL, 'active'),
  -- Build & sell
  ('startup_founder', 'Startup / founder', ARRAY['founder', 'startup', 'venture'], 'build_sell', 'curated', 'startup_founder', 'active'),
  ('saas_product', 'SaaS / product', ARRAY['saas', 'product management', 'b2b saas'], 'build_sell', 'curated', 'saas_product', 'active'),
  ('marketing_growth', 'Marketing & growth', ARRAY['marketing', 'growth', 'demand gen'], 'build_sell', 'curated', 'marketing_growth', 'active'),
  ('sales_gtm', 'Sales & GTM', ARRAY['sales', 'go-to-market', 'gtm'], 'build_sell', 'constructed', NULL, 'active'),
  ('operations_supply_chain', 'Operations & supply chain', ARRAY['operations', 'supply chain', 'ops'], 'build_sell', 'constructed', NULL, 'active'),
  -- Sport & performance
  ('football_coaching', 'Football coaching', ARRAY['soccer coaching', 'football coach', 'soccer coach'], 'sport_performance', 'curated', 'football_coaching', 'active'),
  ('sports_performance', 'Sports performance', ARRAY['athletic performance', 'sports science'], 'sport_performance', 'constructed', NULL, 'active'),
  ('athlete_development', 'Athlete development', ARRAY['player development', 'talent development'], 'sport_performance', 'constructed', NULL, 'active'),
  -- Food & consumer
  ('food_fb', 'Food & beverage', ARRAY['f&b', 'food and beverage', 'cafe', 'restaurant', 'chai'], 'food_consumer', 'curated', 'food_fb', 'active'),
  ('consumer_brand', 'Consumer brand', ARRAY['cpg', 'brand building', 'fmcg'], 'food_consumer', 'constructed', NULL, 'active'),
  ('retail_operations', 'Retail operations', ARRAY['retail', 'store operations'], 'food_consumer', 'constructed', NULL, 'active'),
  -- Knowledge work
  ('research_methods', 'Research methods', ARRAY['academic research', 'research design', 'methodology'], 'knowledge_work', 'curated', 'research_methods', 'active'),
  ('education_learning', 'Education & learning', ARRAY['education', 'learning', 'pedagogy'], 'knowledge_work', 'constructed', NULL, 'active'),
  ('writing_publishing', 'Writing & publishing', ARRAY['writing', 'publishing', 'newsletter'], 'knowledge_work', 'constructed', NULL, 'active'),
  ('design_creative', 'Design & creative', ARRAY['design', 'creative', 'ux'], 'knowledge_work', 'constructed', NULL, 'active'),
  ('consulting_advisory', 'Consulting & advisory', ARRAY['consulting', 'advisory'], 'knowledge_work', 'constructed', NULL, 'active'),
  -- Health & science
  ('medicine_clinical', 'Medicine / clinical', ARRAY['clinical', 'medicine', 'healthcare clinical'], 'health_science', 'constructed', NULL, 'active'),
  ('healthtech', 'Healthtech', ARRAY['digital health', 'health tech'], 'health_science', 'constructed', NULL, 'active'),
  ('biotech', 'Biotech', ARRAY['biotechnology', 'life sciences'], 'health_science', 'constructed', NULL, 'active'),
  ('psychology_behavioral', 'Psychology / behavioral', ARRAY['psychology', 'behavioral science'], 'health_science', 'constructed', NULL, 'active'),
  -- Tech
  ('software_engineering', 'Software engineering', ARRAY['software', 'engineering', 'programming'], 'tech', 'constructed', NULL, 'active'),
  ('ai_ml', 'AI / ML', ARRAY['artificial intelligence', 'machine learning', 'llm'], 'tech', 'constructed', NULL, 'active'),
  ('data_analytics', 'Data analytics', ARRAY['analytics', 'data science'], 'tech', 'constructed', NULL, 'active'),
  -- Civic / other
  ('policy_regulation', 'Policy & regulation', ARRAY['policy', 'regulation', 'public policy'], 'civic', 'constructed', NULL, 'active'),
  ('legal_compliance', 'Legal & compliance', ARRAY['legal', 'compliance', 'law'], 'civic', 'constructed', NULL, 'active'),
  ('personal_life_decision', 'Personal life decision', ARRAY['personal', 'life decision'], 'civic', 'constructed', NULL, 'active'),
  ('general', 'General', ARRAY['unspecified', 'unknown'], 'general', 'curated', 'general', 'active')
ON CONFLICT (key) DO NOTHING;
