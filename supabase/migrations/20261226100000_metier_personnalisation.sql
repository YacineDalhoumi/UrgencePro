-- Mode « travaux » — 1. Réglage métier et personnalisation de l'entreprise.
-- Uniquement des ajouts : les entreprises existantes restent en mode « urgence » (valeur par défaut).

alter table public.artisans
  add column if not exists metier text not null default 'urgence',
  add column if not exists corps_metier text,
  add column if not exists couleur_principale text,
  add column if not exists tva_intracom text,
  add column if not exists assurance_assureur text,
  add column if not exists assurance_numero text,
  add column if not exists assurance_zone text,
  add column if not exists conditions_paiement text,
  add column if not exists acompte_pct_defaut numeric(5, 2) not null default 30,
  add column if not exists onboarding_termine boolean not null default true;

do $$ begin
  alter table public.artisans add constraint artisans_metier_check check (metier in ('urgence', 'travaux'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.artisans add constraint artisans_corps_metier_check
    check (corps_metier is null or corps_metier in ('serrurerie', 'plomberie', 'electricite', 'chauffage', 'multi_services'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.artisans add constraint artisans_couleur_check check (couleur_principale is null or couleur_principale ~ '^#[0-9a-fA-F]{6}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.artisans add constraint artisans_acompte_check check (acompte_pct_defaut between 0 and 100);
exception when duplicate_object then null; end $$;

-- Logos : lisibles publiquement (page de signature, PDF, email), écrits seulement par le gérant de l'entreprise,
-- dans le dossier portant l'identifiant de son entreprise : logos/<artisan_id>/…
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy logos_ecriture on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and (storage.foldername(name))[1] = app.entreprise_courante() and app.est_gerant());
create policy logos_modification on storage.objects for update to authenticated
  using (bucket_id = 'logos' and (storage.foldername(name))[1] = app.entreprise_courante() and app.est_gerant());
create policy logos_suppression on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and (storage.foldername(name))[1] = app.entreprise_courante() and app.est_gerant());
create policy logos_lecture on storage.objects for select to authenticated
  using (bucket_id = 'logos' and (storage.foldername(name))[1] = app.entreprise_courante());
