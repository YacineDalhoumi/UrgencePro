-- Mode « travaux » — 3. Tables et colonnes ajoutées (aucune suppression, aucun renommage).

-- ——— Projet (la demande en mode travaux) ———
alter table public.demandes
  add column if not exists type_travaux text,
  add column if not exists type_logement text,
  add column if not exists anciennete_logement text,
  add column if not exists quantites text,
  add column if not exists delai_souhaite text,
  add column if not exists budget_indicatif text,
  add column if not exists qualification jsonb;

do $$ begin
  alter table public.demandes add constraint demandes_type_logement_check
    check (type_logement is null or type_logement in ('maison', 'appartement', 'local_professionnel', 'autre'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.demandes add constraint demandes_anciennete_check
    check (anciennete_logement is null or anciennete_logement in ('moins_2_ans', 'plus_2_ans', 'inconnue'));
exception when duplicate_object then null; end $$;

-- Visite technique : une intervention courte de nature « visite »
alter table public.interventions add column if not exists nature text not null default 'intervention';
do $$ begin
  alter table public.interventions add constraint interventions_nature_check check (nature in ('intervention', 'visite'));
exception when duplicate_object then null; end $$;

-- ——— Clients : champs utiles aux factures entre professionnels ———
alter table public.clients
  add column if not exists type_client text not null default 'particulier',
  add column if not exists siren text,
  add column if not exists tva_intracom text,
  add column if not exists adresse_facturation text;
do $$ begin
  alter table public.clients add constraint clients_type_check check (type_client in ('particulier', 'professionnel'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.clients add constraint clients_siren_check check (siren is null or siren ~ '^[0-9]{9}$');
exception when duplicate_object then null; end $$;

-- ——— Bibliothèque d'ouvrages ———
create table if not exists public.ouvrages (
  id uuid primary key default gen_random_uuid(),
  artisan_id text not null references public.artisans(id) on delete cascade,
  categorie text not null default 'Divers',
  code text,
  designation text not null check (length(trim(designation)) between 2 and 300),
  description text,
  unite text not null default 'u' check (unite in ('u', 'm', 'm2', 'ml', 'forfait', 'h')),
  prix_unitaire_ht numeric(12, 2) not null check (prix_unitaire_ht >= 0),
  part_fourniture_pct numeric(5, 2) not null default 0 check (part_fourniture_pct between 0 and 100),
  tva_defaut numeric(4, 2) not null default 10 check (tva_defaut in (20, 10, 5.5)),
  exemple boolean not null default false,
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (artisan_id, code)
);
create index if not exists ouvrages_artisan_idx on public.ouvrages(artisan_id, categorie, designation);
alter table public.ouvrages enable row level security;

-- ——— Devis travaux : sections, options, remise, acompte ———
alter table public.devis
  add column if not exists metier text not null default 'urgence',
  add column if not exists objet text,
  add column if not exists sections jsonb not null default '[]'::jsonb,
  add column if not exists remise_ht numeric(12, 2) not null default 0,
  add column if not exists acompte_pct numeric(5, 2) not null default 0,
  add column if not exists montant_acompte_ttc numeric(12, 2),
  add column if not exists options_choisies jsonb not null default '[]'::jsonb,
  add column if not exists ventilation_tva jsonb not null default '[]'::jsonb,
  add column if not exists conditions text,
  add column if not exists brouillon_ia jsonb,
  add column if not exists valide_par uuid,
  add column if not exists valide_at timestamptz;

-- ——— Chantiers : plusieurs jours, plusieurs techniciens ———
create table if not exists public.chantiers (
  id uuid primary key default gen_random_uuid(),
  artisan_id text not null references public.artisans(id) on delete cascade,
  demande_id uuid not null references public.demandes(id) on delete cascade,
  devis_id uuid references public.devis(id) on delete set null,
  titre text not null,
  adresse text,
  date_debut date not null,
  date_fin date not null,
  statut text not null default 'planifie' check (statut in ('planifie', 'en_cours', 'termine', 'annule')),
  notes text,
  constat text,
  reserves text,
  demarre_at timestamptz,
  termine_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chantiers_dates_check check (date_fin >= date_debut)
);
create unique index if not exists chantiers_un_par_projet on public.chantiers(demande_id) where statut <> 'annule';
create index if not exists chantiers_artisan_dates_idx on public.chantiers(artisan_id, date_debut, date_fin);
alter table public.chantiers enable row level security;

-- Un technicien ne peut pas être affecté à deux chantiers le même jour
create table if not exists public.chantier_techniciens (
  chantier_id uuid not null references public.chantiers(id) on delete cascade,
  technicien_id text not null references public.techniciens(id),
  artisan_id text not null references public.artisans(id) on delete cascade,
  date_debut date not null,
  date_fin date not null,
  created_at timestamptz not null default now(),
  primary key (chantier_id, technicien_id),
  constraint chantier_techniciens_dates_check check (date_fin >= date_debut),
  constraint chantier_techniciens_sans_chevauchement exclude using gist (
    technicien_id with =,
    daterange(date_debut, date_fin, '[]') with &&
  )
);
create index if not exists chantier_techniciens_artisan_idx on public.chantier_techniciens(artisan_id, date_debut);
alter table public.chantier_techniciens enable row level security;

-- ——— Photos (fichiers dans le stockage privé « photos/<entreprise>/<projet>/… ») ———
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  artisan_id text not null references public.artisans(id) on delete cascade,
  demande_id uuid not null references public.demandes(id) on delete cascade,
  chantier_id uuid references public.chantiers(id) on delete set null,
  categorie text not null default 'demande' check (categorie in ('demande', 'visite', 'fin_chantier')),
  chemin text not null unique,
  legende text,
  ajoutee_par uuid default auth.uid(),
  created_at timestamptz not null default now(),
  -- Un fichier est toujours rangé dans le dossier de son entreprise (ou parmi les images de démo de l'application)
  constraint photos_chemin_check check (chemin like artisan_id || '/%' or chemin like 'demo/%')
);
create index if not exists photos_demande_idx on public.photos(demande_id, created_at);
alter table public.photos enable row level security;

-- ——— Factures : acompte, solde, données structurées (préparé pour la facturation électronique) ———
alter table public.factures
  add column if not exists type text not null default 'facture',
  add column if not exists devis_id uuid references public.devis(id) on delete set null,
  add column if not exists chantier_id uuid references public.chantiers(id) on delete set null,
  add column if not exists ventilation_tva jsonb not null default '[]'::jsonb,
  add column if not exists vendeur jsonb,
  add column if not exists acheteur jsonb,
  add column if not exists date_echeance date,
  add column if not exists montant_deja_facture_ttc numeric(12, 2) not null default 0,
  add column if not exists paye_at timestamptz,
  add column if not exists transmission jsonb;
do $$ begin
  alter table public.factures add constraint factures_type_check check (type in ('facture', 'acompte', 'solde'));
exception when duplicate_object then null; end $$;
create unique index if not exists factures_acompte_par_devis on public.factures(devis_id) where type = 'acompte';
create unique index if not exists factures_solde_par_devis on public.factures(devis_id) where type = 'solde';

-- ——— Administrateurs de la plateforme (démo, création d'entreprises) ———
create table if not exists public.administrateurs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.administrateurs enable row level security;

create or replace function app.est_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.administrateurs a where a.user_id = auth.uid())
$$;
revoke execute on function app.est_admin() from public;
grant execute on function app.est_admin() to authenticated;

-- ——— Déclencheurs ———
create or replace trigger chantiers_updated_at before update on public.chantiers
  for each row execute function app.maj_updated_at();
create or replace trigger ouvrages_updated_at before update on public.ouvrages
  for each row execute function app.maj_updated_at();

-- Une facture émise reste figée, sauf le suivi du paiement et de la transmission (et l'email d'envoi)
create or replace function app.verrou_facture_emise() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.statut = 'emise' and coalesce(current_setting('app.purge_test', true), '') <> 'on' then
    if tg_op = 'DELETE' then
      raise exception 'Une facture émise ne peut plus être modifiée.' using errcode = 'P0001';
    end if;
    if (to_jsonb(new) - array['paye_at', 'transmission', 'email_envoye', 'email_destinataire'])
       is distinct from (to_jsonb(old) - array['paye_at', 'transmission', 'email_envoye', 'email_destinataire']) then
      raise exception 'Une facture émise ne peut plus être modifiée.' using errcode = 'P0001';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ——— Temps réel pour le planning ———
do $$ begin
  alter publication supabase_realtime add table public.chantiers;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.chantier_techniciens;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ——— Stockage privé des photos ———
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;
