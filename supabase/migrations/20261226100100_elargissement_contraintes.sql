-- Mode « travaux » — 2. Valeurs autorisées élargies (points 1 et 2 du plan validé).
-- Chaque contrainte est remplacée par une version qui accepte TOUTES les anciennes valeurs et les nouvelles :
-- aucune donnée existante n'est modifiée ni refusée.

-- Étapes : ajout de visite_planifiee, devis_en_preparation, en_cours
alter table public.demandes drop constraint if exists demandes_etape_check;
alter table public.demandes add constraint demandes_etape_check check (etape in (
  'nouvelle', 'visite_planifiee', 'devis_en_preparation', 'devis_envoye', 'devis_signe',
  'planifiee', 'en_cours', 'terminee', 'refusee', 'annulee'));

-- Devis : ajout du statut « brouillon » (devis travaux relu par l'artisan avant tout envoi)
alter table public.devis drop constraint if exists devis_statut_check;
alter table public.devis add constraint devis_statut_check check (statut in (
  'brouillon', 'en_preparation', 'envoye', 'signe', 'refuse', 'expire', 'erreur'));

-- Factures : une facture d'acompte ou de solde n'est rattachée à aucune intervention
alter table public.factures alter column intervention_id drop not null;
