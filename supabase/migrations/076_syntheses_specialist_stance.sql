-- Persist cluster specialist stance on syntheses (audit; does not write ideas.specialist_stance)

alter table public.syntheses
  add column if not exists specialist_stance jsonb;

comment on column public.syntheses.specialist_stance is
  'Cluster-resolved specialist stance + capability modules from prepareAgentDomainContext (ephemeral; not copied to ideas).';
