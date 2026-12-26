-- Mode « travaux » — 9. Démonstration et administration de la plateforme.
-- Entreprise fictive ART-DEMO-TRAVAUX « Plomberie Électricité Démo » : 4 techniciens, 25 clients, 15 projets à tous
-- les statuts et 6 mois d'historique. Noms fictifs, adresses fictives, emails en .example.
-- Réinitialisation en un clic (administrateur) : tout est effacé puis recréé, dates recalculées par rapport au jour même.

alter table public.administrateurs add column if not exists entreprise_origine text references public.artisans(id) on delete set null;

-- Accès des comptes de démonstration (comptes fictifs) : lisible par l'administrateur seulement
create table if not exists public.demo_acces (
  id int primary key default 1 check (id = 1),
  mot_de_passe text not null,
  maj_at timestamptz not null default now()
);
alter table public.demo_acces enable row level security;
revoke all on public.demo_acces from anon, authenticated;
grant select on public.demo_acces to authenticated;
create policy demo_acces_admin on public.demo_acces for select to authenticated using (app.est_admin());

-- ═════════ Briques de génération ═════════

create or replace function app.demo_etape(p_demande uuid, p_etape text, p_at timestamptz, p_auteur text, p_commentaire text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.changer_etape(p_demande, p_etape, p_auteur, p_commentaire);
  update public.demande_historique set created_at = p_at
  where id = (select max(id) from public.demande_historique where demande_id = p_demande);
  update public.demandes set updated_at = p_at where id = p_demande;
end $$;

create or replace function app.demo_projet(p_art text, p_client text, p_type text, p_message text, p_logement text, p_anciennete text,
  p_quantites text, p_delai text, p_budget text, p_cree timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_c record; v_id uuid;
begin
  select * into v_c from public.clients where id = p_client;
  perform set_config('app.auteur', 'gerant', true);
  insert into public.demandes (reference, artisan_id, client_id, client_nom, client_telephone, client_email, client_adresse, message,
    type_demande, etape, statut, donnees_fictives, type_travaux, type_logement, anciennete_logement, quantites, delai_souhaite, budget_indicatif, created_at)
  values (app.prochain_numero(p_art, 'demande'), p_art, p_client, v_c.nom, v_c.telephone, v_c.email, v_c.adresse, p_message,
    'travaux', 'nouvelle', 'traite', true, p_type, p_logement, p_anciennete, p_quantites, p_delai, p_budget, p_cree)
  returning id into v_id;
  perform set_config('app.auteur', '', true);
  update public.demande_historique set created_at = p_cree where demande_id = v_id;
  return v_id;
end $$;

-- Devis construit à partir de la bibliothèque de l'entreprise (codes d'ouvrages), totaux calculés en base
create or replace function app.demo_devis(p_art text, p_demande uuid, p_codes text[], p_qtes numeric[], p_options text[],
  p_statut text, p_cree timestamptz, p_envoye timestamptz, p_signe timestamptz, p_options_retenues boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sections jsonb := '[]'::jsonb; v_cat text; v_lignes jsonb; i int; o record; v_calc jsonb; v_id uuid; v_choisies jsonb := '[]'::jsonb;
  v_dem record; v_a record;
begin
  select * into v_dem from public.demandes where id = p_demande;
  select * into v_a from public.artisans where id = p_art;
  for v_cat in select ov.categorie from public.ouvrages ov where ov.artisan_id = p_art and ov.code = any(p_codes)
               group by ov.categorie order by min(array_position(p_codes, ov.code)) loop
    v_lignes := '[]'::jsonb;
    for i in 1 .. array_length(p_codes, 1) loop
      select * into o from public.ouvrages where artisan_id = p_art and code = p_codes[i] and categorie = v_cat;
      if found then
        v_lignes := v_lignes || jsonb_build_object('id', 'l' || o.code, 'ouvrage_id', o.id, 'designation', o.designation, 'unite', o.unite,
          'quantite', coalesce(p_qtes[i], 1), 'prix_unitaire_ht', o.prix_unitaire_ht,
          'tva', case when v_dem.anciennete_logement = 'moins_2_ans' or v_dem.type_logement = 'local_professionnel' then 20 else o.tva_defaut end,
          'option', o.code = any(coalesce(p_options, array[]::text[])), 'part_fourniture_pct', o.part_fourniture_pct,
          'justification_tva', case when v_dem.type_logement = 'local_professionnel' then 'Local professionnel : taux normal.'
                                    when o.tva_defaut = 5.5 then 'Amélioration de la performance énergétique (taux réduit).'
                                    when o.tva_defaut = 20 then 'Prestation hors travaux : taux normal.'
                                    else 'Logement de plus de 2 ans : taux intermédiaire.' end);
        if o.code = any(coalesce(p_options, array[]::text[])) and p_options_retenues then v_choisies := v_choisies || to_jsonb('l' || o.code); end if;
      end if;
    end loop;
    v_sections := v_sections || jsonb_build_object('id', 's' || md5(v_cat), 'titre', v_cat, 'lignes', v_lignes);
  end loop;
  v_calc := app.calculer_devis(v_sections, 0, v_choisies, 30);
  insert into public.devis (artisan_id, demande_id, numero, statut, metier, token_hash, validite_jours, valide_jusqu, acompte_pct,
    conditions, objet, sections, lignes, total_ht, montant_tva, total_ttc, tva_taux, ventilation_tva, montant_acompte_ttc,
    options_choisies, envoye_at, email_envoye, email_destinataire, signe_at, signataire_nom, signature_image, created_at, valide_at)
  values (p_art, p_demande, app.prochain_numero(p_art, 'devis'), p_statut, 'travaux',
    app.empreinte(gen_random_uuid()::text), 30, coalesce(p_envoye, p_cree) + interval '30 days', 30,
    v_a.conditions_paiement, v_dem.type_travaux || ' — ' || v_dem.client_nom, v_sections, v_calc -> 'lignes',
    (v_calc ->> 'total_ht')::numeric, (v_calc ->> 'montant_tva')::numeric, (v_calc ->> 'total_ttc')::numeric,
    (v_calc ->> 'tva_taux_principal')::numeric, v_calc -> 'ventilation_tva', (v_calc -> 'acompte' ->> 'total_ttc')::numeric,
    v_choisies, p_envoye, p_envoye is not null, case when p_envoye is not null then v_dem.client_email end,
    p_signe, case when p_signe is not null then v_dem.client_nom end,
    case when p_signe is not null then 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' end,
    p_cree, p_envoye)
  returning id into v_id;
  if p_signe is not null then
    update public.devis set contenu_signe = app.contenu_devis(v_id), empreinte_sha256 = app.empreinte(app.contenu_devis(v_id)::text),
      signature_ip = '203.0.113.10', signature_user_agent = 'Navigateur de démonstration' where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function app.demo_chantier(p_art text, p_demande uuid, p_devis uuid, p_debut date, p_fin date, p_techs text[], p_statut text, p_constat text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_dem record; v_id uuid; v_t text;
begin
  select * into v_dem from public.demandes where id = p_demande;
  insert into public.chantiers (artisan_id, demande_id, devis_id, titre, adresse, date_debut, date_fin, statut, constat, demarre_at, termine_at)
  values (p_art, p_demande, p_devis, v_dem.type_travaux || ' — ' || v_dem.client_nom, v_dem.client_adresse, p_debut, p_fin, p_statut,
    p_constat, case when p_statut in ('en_cours', 'termine') then p_debut::timestamp at time zone 'Europe/Paris' + interval '8 hours' end,
    case when p_statut = 'termine' then p_fin::timestamp at time zone 'Europe/Paris' + interval '17 hours' end)
  returning id into v_id;
  foreach v_t in array p_techs loop
    insert into public.chantier_techniciens (chantier_id, technicien_id, artisan_id, date_debut, date_fin) values (v_id, v_t, p_art, p_debut, p_fin);
  end loop;
  return v_id;
end $$;

-- Facture émise à une date donnée (et payée ou non)
create or replace function app.demo_emettre(p_facture uuid, p_emise timestamptz, p_payee timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.factures set statut = 'emise', emise_at = p_emise, created_at = p_emise, paye_at = p_payee,
    email_envoye = true, email_destinataire = (select client_email from public.demandes where id = factures.demande_id),
    date_echeance = case when type = 'acompte' then p_emise::date else p_emise::date + 30 end
  where id = p_facture;
end $$;

-- ═════════ Données de démonstration ═════════

create or replace function app.creer_donnees_demo() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a constant text := 'ART-DEMO-TRAVAUX';
  j date := (now() at time zone 'Europe/Paris')::date;
  maintenant timestamptz := now();
  prenoms text[] := array['Sophie','Thomas','Julie','Nicolas','Camille','Antoine','Laura','Maxime','Emma','Julien','Chloé','Romain','Léa',
                          'Pierre','Manon','Alexandre','Sarah','Hugo','Clara','Louis','Marine','Paul','Lucie','Quentin','Élise'];
  noms text[] := array['Laurent','Moreau','Simon','Michel','Lefebvre','Leroy','Garnier','Faure','Rousseau','Blanc','Guérin','Muller','Henry',
                       'Roussel','Nicolas','Perrin','Morin','Mathieu','Clément','Gauthier','Dumont','Lopez','Fontaine','Chevalier','Robin'];
  rues text[] := array['rue de l''Exemple','avenue Fictive','place de la Démo','impasse des Essais','boulevard Imaginaire'];
  c text[] := array[]::text[];
  i int; v_id text; d uuid; dv uuid; ch uuid; f uuid; v_cree timestamptz; v_t text;
  techs text[] := array['DEMO-T1','DEMO-T2','DEMO-T3','DEMO-T4'];
  hist record;
begin
  perform set_config('app.purge_test', 'on', true);

  -- Entreprise
  insert into public.artisans (id, entreprise, gerant, telephone, email, siret, adresse, zone_intervention, metier, corps_metier,
    couleur_principale, logo_url, tva_intracom, assurance_assureur, assurance_numero, assurance_zone, conditions_paiement,
    acompte_pct_defaut, validite_devis_jours, lien_avis_google, onboarding_termine)
  values (a, 'Plomberie Électricité Démo', 'Gérant de démonstration', '04 00 00 00 00', 'contact@plomberie-demo.example', '000 000 000 00000',
    '12 rue de l''Exemple, 69003 Lyon', array['Lyon', 'Villeurbanne', 'Vénissieux'], 'travaux', 'multi_services', '#1d4ed8',
    '/demo/logo-plomberie-electricite-demo.png', 'FR00 000000000', 'Assurances Exemple (fictive)', 'DEMO-DEC-2026-001',
    'France métropolitaine', 'Acompte de 30 % à la signature, solde à réception de facture. Paiement par virement.', 30, 30,
    'https://g.page/r/DEMO-FICTIF/review', true)
  on conflict (id) do update set entreprise = excluded.entreprise, metier = 'travaux', corps_metier = excluded.corps_metier,
    couleur_principale = excluded.couleur_principale, logo_url = excluded.logo_url, tva_intracom = excluded.tva_intracom,
    assurance_assureur = excluded.assurance_assureur, assurance_numero = excluded.assurance_numero, assurance_zone = excluded.assurance_zone,
    conditions_paiement = excluded.conditions_paiement, acompte_pct_defaut = 30, validite_devis_jours = 30,
    lien_avis_google = excluded.lien_avis_google, telephone = excluded.telephone, email = excluded.email, siret = excluded.siret,
    adresse = excluded.adresse, onboarding_termine = true;

  -- Techniciens
  insert into public.techniciens (id, artisan_id, nom, competences, zone, disponible, couleur, telephone) values
    ('DEMO-T1', a, 'Lucas Martin', array['plomberie','salle de bain'], array['Lyon'], true, '#2563eb', '06 00 00 00 01'),
    ('DEMO-T2', a, 'Inès Bernard', array['électricité','tableau électrique'], array['Lyon','Villeurbanne'], true, '#16a34a', '06 00 00 00 02'),
    ('DEMO-T3', a, 'Hugo Petit', array['plomberie','chauffage'], array['Lyon','Vénissieux'], true, '#9333ea', '06 00 00 00 03'),
    ('DEMO-T4', a, 'Camille Roux', array['électricité'], array['Lyon'], true, '#db2777', '06 00 00 00 04')
  on conflict (id) do update set nom = excluded.nom, couleur = excluded.couleur, disponible = true;

  -- Bibliothèque d'ouvrages (exemples)
  insert into public.ouvrages (artisan_id, categorie, code, designation, unite, prix_unitaire_ht, part_fourniture_pct, tva_defaut, exemple)
  select a, e.categorie, e.code, e.designation, e.unite, e.prix, e.fourniture, e.tva, true from app.ouvrages_exemple() e
  on conflict (artisan_id, code) do nothing;

  -- 25 clients (2 professionnels)
  for i in 1 .. 25 loop
    v_id := 'DEMO-CLI-' || lpad(i::text, 2, '0');
    insert into public.clients (id, artisan_id, nom, telephone, email, adresse, type_client, siren, tva_intracom, adresse_facturation, created_at)
    values (v_id, a,
      case i when 5 then 'SCI Les Tilleuls (fictive)' when 12 then 'Boulangerie du Coin (fictive)' else prenoms[i] || ' ' || noms[i] end,
      '06 10 00 00 ' || lpad(i::text, 2, '0'),
      case i when 5 then 'gestion@sci-tilleuls.example' when 12 then 'contact@boulangerie-coin.example'
             else lower(translate(prenoms[i], 'éÉè', 'eEe')) || '.' || lower(translate(noms[i], 'éè', 'ee')) || '@client.example' end,
      (i * 7 % 90 + 2) || ' ' || rues[(i % 5) + 1] || ', 6900' || ((i % 9) + 1) || ' Lyon',
      case when i in (5, 12) then 'professionnel' else 'particulier' end,
      case i when 5 then '000000001' when 12 then '000000002' end,
      case i when 5 then 'FR00000000001' when 12 then 'FR00000000002' end,
      case i when 5 then '1 place de la Démo, 69002 Lyon' end,
      maintenant - make_interval(days => 200 - i))
    on conflict (id) do nothing;
    c := c || v_id;
  end loop;

  -- ——— 6 mois d'historique : 18 chantiers terminés et facturés, 3 devis refusés ———
  for hist in
    select g, (array['Remplacement de chauffe-eau','Rénovation de salle de bain','Mise aux normes du tableau électrique','Remplacement de radiateurs',
                     'Ajout de prises et éclairages','Remplacement de WC'])[(g % 6) + 1] as type,
           case g % 6 when 0 then array['P06','P07','P11'] when 1 then array['P08','P09','P10','P02','P12']
                      when 2 then array['E01','E02','E03','E04'] when 3 then array['C02','C03','C04']
                      when 4 then array['E05','E06','E07'] else array['P04','P05','P01'] end as codes
    from generate_series(0, 17) g
  loop
    v_cree := maintenant - make_interval(days => 185 - hist.g * 9);
    d := app.demo_projet(a, c[(hist.g % 20) + 1], hist.type, 'Projet terminé (historique de démonstration).', 'maison', 'plus_2_ans', null, null, null, v_cree);
    dv := app.demo_devis(a, d, hist.codes, array[1, 1, 4, 1, 6]::numeric[], null, 'signe',
                         v_cree + interval '1 day', v_cree + interval '1 day', v_cree + interval '4 days', false);
    perform app.demo_etape(d, 'devis_en_preparation', v_cree + interval '1 hour', 'gerant');
    perform app.demo_etape(d, 'devis_envoye', v_cree + interval '1 day', 'gerant');
    perform app.demo_etape(d, 'devis_signe', v_cree + interval '4 days', 'client');
    f := app.creer_facture_acompte(dv);
    perform app.demo_emettre(f, v_cree + interval '4 days', v_cree + interval '6 days');
    ch := app.demo_chantier(a, d, dv, (v_cree + interval '12 days')::date, (v_cree + interval '13 days')::date,
                            array[techs[(hist.g % 4) + 1]], 'termine', 'Travaux réalisés conformément au devis.');
    perform app.demo_etape(d, 'planifiee', v_cree + interval '5 days', 'gerant');
    perform app.demo_etape(d, 'en_cours', v_cree + interval '12 days', 'technicien');
    f := app.creer_facture_solde(ch);
    perform app.demo_emettre(f, v_cree + interval '13 days 17 hours',
                             case when hist.g < 16 then v_cree + interval '25 days' end);
    perform app.demo_etape(d, 'terminee', v_cree + interval '13 days 17 hours', 'technicien');
  end loop;
  for i in 0 .. 2 loop
    v_cree := maintenant - make_interval(days => 150 - i * 40);
    d := app.demo_projet(a, c[21 + i], 'Rénovation de salle de bain', 'Devis refusé (historique de démonstration).', 'appartement', 'plus_2_ans', null, null, null, v_cree);
    dv := app.demo_devis(a, d, array['P08','P09','P10'], array[1,1,1]::numeric[], null, 'refuse', v_cree, v_cree + interval '1 day', null, false);
    update public.devis set refuse_at = v_cree + interval '6 days', refus_motif = 'Budget trop élevé' where id = dv;
    perform app.demo_etape(d, 'devis_envoye', v_cree + interval '1 day', 'gerant');
    perform app.demo_etape(d, 'refusee', v_cree + interval '6 days', 'client', 'Budget trop élevé');
  end loop;

  -- ——— 15 projets en cours, à tous les statuts ———
  -- 1. Nouveau, analysé, sans visite nécessaire
  d := app.demo_projet(a, c[1], 'Remplacement de chauffe-eau', 'Le chauffe-eau électrique de 200 L fuit par le bas, il a 14 ans. Le client souhaite le remplacer à l''identique.',
                       'maison', 'plus_2_ans', 'Chauffe-eau 200 L au sous-sol', 'Dès que possible', 'Environ 1 500 €', maintenant - interval '3 hours');
  update public.demandes set qualification = jsonb_build_object('resume', 'Remplacement d''un chauffe-eau électrique 200 L qui fuit.', 'type_travaux', 'Remplacement de chauffe-eau',
    'complexite', 'simple', 'visite_recommandee', false, 'raison_visite', '', 'infos_manquantes', jsonb_build_array('accès au sous-sol (escalier, largeur de porte)'),
    'questions_client', jsonb_build_array('Le groupe de sécurité est-il à remplacer ?'), 'tva_probable', jsonb_build_object('taux', 10, 'justification', 'Logement de plus de 2 ans.'),
    'points_attention', jsonb_build_array()) where id = d;
  -- 2. Nouveau, visite technique conseillée
  d := app.demo_projet(a, c[2], 'Rénovation de salle de bain', 'Remplacer la baignoire par une douche à l''italienne, changer le meuble vasque. Salle de bain des années 90.',
                       'appartement', 'plus_2_ans', null, 'Avant l''été', '8 000 à 10 000 €', maintenant - interval '1 day');
  update public.demandes set qualification = jsonb_build_object('resume', 'Rénovation complète de salle de bain : douche à l''italienne et meuble vasque.', 'type_travaux', 'Rénovation de salle de bain',
    'complexite', 'complexe', 'visite_recommandee', true, 'raison_visite', 'Les métrés, l''état des évacuations et la pente pour la douche à l''italienne sont à vérifier sur place.',
    'infos_manquantes', jsonb_build_array('surface de la salle de bain', 'étage et accès'), 'questions_client', jsonb_build_array('Souhaitez-vous conserver le carrelage mural ?'),
    'tva_probable', jsonb_build_object('taux', 10, 'justification', 'Logement de plus de 2 ans.'), 'points_attention', jsonb_build_array('Copropriété : vérifier les règles pour les évacuations.')) where id = d;
  insert into public.photos (artisan_id, demande_id, categorie, chemin, legende) values
    (a, d, 'demande', 'demo/photos/salle-de-bain-avant.svg', 'Salle de bain actuelle (photo d''exemple)');
  -- 3. Visite technique planifiée dans 2 jours
  d := app.demo_projet(a, c[3], 'Mise aux normes du tableau électrique', 'Tableau ancien avec fusibles, disjoncte souvent. Le client vend sa maison et veut une mise aux normes.',
                       'maison', 'plus_2_ans', 'Maison de 110 m²', 'Sous 1 mois', null, maintenant - interval '2 days');
  insert into public.interventions (artisan_id, demande_id, technicien_id, debut, fin, adresse, nature, statut)
  select a, d, 'DEMO-T2', ((j + 2)::timestamp + interval '10 hours') at time zone 'Europe/Paris', ((j + 2)::timestamp + interval '11 hours') at time zone 'Europe/Paris',
         client_adresse, 'visite', 'planifiee' from public.demandes where id = d;
  perform app.demo_etape(d, 'visite_planifiee', maintenant - interval '1 day', 'gerant', 'Visite avec Inès Bernard');
  -- 4. Devis en préparation (brouillon préparé par l'IA, à relire)
  d := app.demo_projet(a, c[4], 'Rénovation de salle de bain', 'Douche à la place de la baignoire, nouveau meuble vasque, robinetterie. Sèche-serviettes en option.',
                       'appartement', 'plus_2_ans', 'Salle de bain 6 m², douche 90 × 90', 'Février', '7 000 €', maintenant - interval '4 days');
  dv := app.demo_devis(a, d, array['P08','P09','P10','P02','P12','P11','D01','C02'], array[1,1,1,1,4,6,1,1]::numeric[], array['C02'], 'brouillon',
                       maintenant - interval '1 day', null, null, false);
  update public.devis set brouillon_ia = jsonb_build_object('source', 'démonstration'), avertissements = jsonb_build_array('Quantités d''évacuation et d''alimentation estimées : à confirmer.') where id = dv;
  perform app.demo_etape(d, 'devis_en_preparation', maintenant - interval '1 day', 'gerant');
  insert into public.photos (artisan_id, demande_id, categorie, chemin, legende) values
    (a, d, 'demande', 'demo/photos/baignoire.svg', 'Baignoire à remplacer (photo d''exemple)');
  -- 5. Devis en préparation pour un client professionnel (local)
  d := app.demo_projet(a, c[5], 'Rénovation électrique d''un local', 'Local commercial à réaménager : nouveau tableau, éclairage et prises pour 4 postes de travail.',
                       'local_professionnel', 'plus_2_ans', 'Local de 80 m²', 'Mars', '6 000 €', maintenant - interval '3 days');
  dv := app.demo_devis(a, d, array['E02','E03','E04','E05','E06','E07','E08','E12'], array[1,2,8,10,16,60,4,1]::numeric[], array['E08'], 'brouillon',
                       maintenant - interval '2 days', null, null, false);
  perform app.demo_etape(d, 'devis_en_preparation', maintenant - interval '2 days', 'gerant');
  -- 6. Devis envoyé il y a 8 jours, non signé (à relancer)
  d := app.demo_projet(a, c[6], 'Remplacement de WC', 'Remplacer les WC et les deux mitigeurs (lavabo et évier).', 'maison', 'plus_2_ans', null, null, null, maintenant - interval '10 days');
  dv := app.demo_devis(a, d, array['P04','P02','P03','P01'], array[1,1,1,1]::numeric[], null, 'envoye', maintenant - interval '9 days', maintenant - interval '8 days', null, false);
  perform app.demo_etape(d, 'devis_en_preparation', maintenant - interval '9 days', 'gerant');
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '8 days', 'gerant');
  -- 7. Devis envoyé hier
  d := app.demo_projet(a, c[7], 'Installation de radiateurs électriques', 'Remplacer 4 convecteurs par des radiateurs à inertie, interphone en option.',
                       'appartement', 'plus_2_ans', '4 pièces', 'Avant l''hiver', null, maintenant - interval '3 days');
  dv := app.demo_devis(a, d, array['E09','E07','E06','E13'], array[4,20,2,1]::numeric[], array['E13'], 'envoye', maintenant - interval '2 days', maintenant - interval '1 day', null, false);
  perform app.demo_etape(d, 'devis_en_preparation', maintenant - interval '2 days', 'gerant');
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '1 day', 'gerant');
  -- 8. Devis signé il y a 2 jours, acompte payé, chantier à planifier
  d := app.demo_projet(a, c[8], 'Remplacement de chauffe-eau', 'Chauffe-eau 200 L à remplacer, prévoir le groupe de sécurité.', 'maison', 'plus_2_ans', null, null, null, maintenant - interval '7 days');
  dv := app.demo_devis(a, d, array['P06','P07','P11'], array[1,1,4]::numeric[], null, 'signe', maintenant - interval '6 days', maintenant - interval '6 days', maintenant - interval '2 days', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '6 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '2 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '2 days', maintenant - interval '1 day');
  -- 9. Devis signé aujourd'hui, acompte envoyé mais pas encore payé
  d := app.demo_projet(a, c[9], 'Remplacement de radiateurs', 'Désembouage du circuit et robinets thermostatiques sur 6 radiateurs.', 'maison', 'plus_2_ans', null, null, null, maintenant - interval '6 days');
  dv := app.demo_devis(a, d, array['C04','C03'], array[1,6]::numeric[], null, 'signe', maintenant - interval '5 days', maintenant - interval '5 days', maintenant - interval '2 hours', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '5 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '2 hours', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '2 hours', null);
  -- 10. Chantier planifié dans 5 à 7 jours (2 techniciens)
  d := app.demo_projet(a, c[10], 'Rénovation de salle de bain', 'Salle de bain complète avec douche extra-plate, paroi, meuble vasque et sèche-serviettes.',
                       'maison', 'plus_2_ans', 'Salle de bain 7 m²', null, null, maintenant - interval '20 days');
  dv := app.demo_devis(a, d, array['P08','P09','P10','P02','P12','P11','C02','D01'], array[1,1,1,1,5,8,1,1]::numeric[], array['C02'], 'signe',
                       maintenant - interval '18 days', maintenant - interval '18 days', maintenant - interval '12 days', true);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '18 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '12 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '12 days', maintenant - interval '10 days');
  perform app.demo_chantier(a, d, dv, j + 5, j + 7, array['DEMO-T1','DEMO-T3'], 'planifie');
  perform app.demo_etape(d, 'planifiee', maintenant - interval '9 days', 'gerant');
  insert into public.photos (artisan_id, demande_id, categorie, chemin, legende) values
    (a, d, 'demande', 'demo/photos/salle-de-bain-etat.svg', 'État actuel (photo d''exemple)');
  -- 11. Chantier planifié dans 12 à 13 jours
  d := app.demo_projet(a, c[11], 'Mise aux normes du tableau électrique', 'Remplacement du tableau et mise à la terre.', 'maison', 'plus_2_ans', null, null, null, maintenant - interval '15 days');
  dv := app.demo_devis(a, d, array['E02','E03','E04','E11'], array[1,2,10,1]::numeric[], null, 'signe', maintenant - interval '14 days', maintenant - interval '14 days', maintenant - interval '8 days', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '14 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '8 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '8 days', maintenant - interval '7 days');
  perform app.demo_chantier(a, d, dv, j + 12, j + 13, array['DEMO-T2','DEMO-T4'], 'planifie');
  perform app.demo_etape(d, 'planifiee', maintenant - interval '6 days', 'gerant');
  -- 12. Chantier planifié dans 18 à 20 jours (client professionnel, pompe à chaleur à 5,5 %)
  d := app.demo_projet(a, c[12], 'Pompe à chaleur', 'Remplacement de la chaudière fioul par une pompe à chaleur air/eau, 3 radiateurs à ajouter.',
                       'maison', 'plus_2_ans', 'Maison de 120 m²', null, '15 000 €', maintenant - interval '25 days');
  dv := app.demo_devis(a, d, array['C05','C02','D01'], array[1,3,1]::numeric[], null, 'signe', maintenant - interval '22 days', maintenant - interval '22 days', maintenant - interval '15 days', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '22 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '15 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '15 days', maintenant - interval '13 days');
  perform app.demo_chantier(a, d, dv, j + 18, j + 20, array['DEMO-T3'], 'planifie');
  perform app.demo_etape(d, 'planifiee', maintenant - interval '12 days', 'gerant');
  -- 13. Chantier en cours (aujourd'hui → +2 jours) : visible par le technicien de démo
  d := app.demo_projet(a, c[13], 'Rénovation électrique', 'Rénovation électrique complète d''un appartement : tableau, prises, éclairages.',
                       'appartement', 'plus_2_ans', 'T3 de 65 m²', null, null, maintenant - interval '30 days');
  dv := app.demo_devis(a, d, array['E02','E03','E05','E06','E07'], array[1,2,10,15,80]::numeric[], null, 'signe',
                       maintenant - interval '28 days', maintenant - interval '28 days', maintenant - interval '20 days', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '28 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '20 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '20 days', maintenant - interval '18 days');
  perform app.demo_chantier(a, d, dv, j, j + 2, array['DEMO-T1','DEMO-T4'], 'en_cours');
  perform app.demo_etape(d, 'planifiee', maintenant - interval '15 days', 'gerant');
  perform app.demo_etape(d, 'en_cours', maintenant - interval '2 hours', 'technicien');
  insert into public.photos (artisan_id, demande_id, categorie, chemin, legende) values
    (a, d, 'demande', 'demo/photos/tableau-avant.svg', 'Ancien tableau (photo d''exemple)');
  -- 14. Terminé il y a 9 jours, facture de solde envoyée, pas encore payée
  d := app.demo_projet(a, c[14], 'Remplacement de WC', 'WC suspendu à remplacer par un WC au sol.', 'appartement', 'plus_2_ans', null, null, null, maintenant - interval '30 days');
  dv := app.demo_devis(a, d, array['P04','P05','P01'], array[1,1,1]::numeric[], null, 'signe', maintenant - interval '27 days', maintenant - interval '27 days', maintenant - interval '21 days', false);
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '27 days', 'gerant');
  perform app.demo_etape(d, 'devis_signe', maintenant - interval '21 days', 'client');
  perform app.demo_emettre(app.creer_facture_acompte(dv), maintenant - interval '21 days', maintenant - interval '20 days');
  ch := app.demo_chantier(a, d, dv, j - 10, j - 9, array['DEMO-T3'], 'termine', 'WC posé, essais d''étanchéité réalisés.');
  perform app.demo_etape(d, 'planifiee', maintenant - interval '18 days', 'gerant');
  perform app.demo_etape(d, 'en_cours', maintenant - interval '10 days', 'technicien');
  perform app.demo_emettre(app.creer_facture_solde(ch), maintenant - interval '9 days', null);
  perform app.demo_etape(d, 'terminee', maintenant - interval '9 days', 'technicien');
  insert into public.photos (artisan_id, demande_id, chantier_id, categorie, chemin, legende) values
    (a, d, ch, 'fin_chantier', 'demo/photos/wc-apres.svg', 'Après travaux (photo d''exemple)');
  -- 15. Devis refusé
  d := app.demo_projet(a, c[15], 'Création d''un point d''eau', 'Créer un point d''eau dans le garage.', 'maison', 'plus_2_ans', null, null, null, maintenant - interval '14 days');
  dv := app.demo_devis(a, d, array['P11','P12','P03'], array[12,8,1]::numeric[], null, 'refuse', maintenant - interval '13 days', maintenant - interval '12 days', null, false);
  update public.devis set refuse_at = maintenant - interval '6 days', refus_motif = 'Projet reporté à l''année prochaine' where id = dv;
  perform app.demo_etape(d, 'devis_envoye', maintenant - interval '12 days', 'gerant');
  perform app.demo_etape(d, 'refusee', maintenant - interval '6 days', 'client', 'Projet reporté à l''année prochaine');

  -- Numérotation des factures dans l'ordre chronologique d'émission (comme dans la réalité)
  create temp table if not exists demo_renum (id uuid, ancien text, nouveau text) on commit drop;
  delete from pg_temp.demo_renum;
  insert into pg_temp.demo_renum
  select f.id, f.numero, n.numero from
    (select id, numero, row_number() over (order by emise_at, numero) rang from public.factures where artisan_id = a) f
    join (select numero, row_number() over (order by numero) rang from public.factures where artisan_id = a) n on n.rang = f.rang;
  update public.factures f set numero = r.nouveau || '~' from pg_temp.demo_renum r where r.id = f.id;
  update public.factures f set numero = replace(f.numero, '~', '') where f.artisan_id = a;
  update public.factures s set lignes = replace(s.lignes::text, '(facture ' || r.ancien || ')', '(facture ' || r.nouveau || ')')::jsonb
  from public.factures ac join pg_temp.demo_renum r on r.id = ac.id
  where s.artisan_id = a and s.type = 'solde' and ac.devis_id = s.devis_id and ac.type = 'acompte';

  return jsonb_build_object('projets', (select count(*) from public.demandes where artisan_id = a),
    'clients', (select count(*) from public.clients where artisan_id = a),
    'factures', (select count(*) from public.factures where artisan_id = a),
    'chantiers', (select count(*) from public.chantiers where artisan_id = a));
end $$;

-- Efface toutes les données de l'entreprise de démo (les comptes et les techniciens sont conservés)
create or replace function app.effacer_donnees_demo() returns void
language plpgsql security definer set search_path = '' as $$
declare a constant text := 'ART-DEMO-TRAVAUX';
begin
  perform set_config('app.purge_test', 'on', true);
  delete from public.demandes where artisan_id = a;
  delete from public.clients where artisan_id = a;
  delete from public.ouvrages where artisan_id = a;
  delete from public.compteurs where artisan_id = a;
end $$;

-- ═════════ Administration ═════════

create or replace function app.exiger_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.est_admin() then raise exception 'Action réservée à l''administrateur.' using errcode = '42501'; end if;
end $$;

-- Comptes de démonstration (gérant et technicien) : créés au besoin, mot de passe renouvelé à chaque réinitialisation.
-- Le mot de passe n'est jamais écrit dans le dépôt : il est généré par l'application et affiché à l'administrateur.
create or replace function app.comptes_demo(p_mot_de_passe text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v record; v_uid uuid;
begin
  for v in select * from (values ('gerant@plomberie-demo.example', 'gerant', null::text),
                                 ('technicien@plomberie-demo.example', 'technicien', 'DEMO-T1')) x(email, role, tech) loop
    select id into v_uid from auth.users where email = v.email;
    if v_uid is null then
      v_uid := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
        email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
        reauthentication_token, is_sso_user, is_anonymous)
      values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v.email,
        extensions.crypt(p_mot_de_passe, extensions.gen_salt('bf', 10)), now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')), '{}'::jsonb, now(), now(),
        '', '', '', '', '', '', '', '', false, false);
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
      values (gen_random_uuid(), v_uid, v_uid::text,
        jsonb_build_object('sub', v_uid::text, 'email', v.email, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
    else
      update auth.users set encrypted_password = extensions.crypt(p_mot_de_passe, extensions.gen_salt('bf', 10)), updated_at = now() where id = v_uid;
    end if;
    insert into public.membres (user_id, artisan_id, role, technicien_id) values (v_uid, 'ART-DEMO-TRAVAUX', v.role, v.tech)
    on conflict (user_id) do update set artisan_id = excluded.artisan_id, role = excluded.role, technicien_id = excluded.technicien_id;
  end loop;
  insert into public.demo_acces (id, mot_de_passe) values (1, p_mot_de_passe)
  on conflict (id) do update set mot_de_passe = excluded.mot_de_passe, maj_at = now();
  return jsonb_build_array('gerant@plomberie-demo.example', 'technicien@plomberie-demo.example');
end $$;

-- Remet la démo à zéro avant une présentation (données recréées, mot de passe des comptes démo renouvelé)
create or replace function public.reinitialiser_demo(p_mot_de_passe text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_res jsonb;
begin
  perform app.exiger_admin();
  if length(coalesce(p_mot_de_passe, '')) < 12 then raise exception 'Mot de passe de démonstration trop court.' using errcode = '22023'; end if;
  perform app.effacer_donnees_demo();
  v_res := app.creer_donnees_demo();
  return v_res || jsonb_build_object('comptes', app.comptes_demo(p_mot_de_passe));
end $$;

-- L'administrateur passe sur l'entreprise de démo (pour présenter) puis revient à la sienne
create or replace function public.admin_basculer(p_vers text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_adm record; v_cible text;
begin
  perform app.exiger_admin();
  select * into v_adm from public.administrateurs where user_id = auth.uid();
  if p_vers = 'demo' then
    if v_adm.entreprise_origine is null then
      update public.administrateurs set entreprise_origine = app.entreprise_courante() where user_id = auth.uid();
    end if;
    v_cible := 'ART-DEMO-TRAVAUX';
  else
    v_cible := coalesce(v_adm.entreprise_origine, app.entreprise_courante());
    update public.administrateurs set entreprise_origine = null where user_id = auth.uid();
  end if;
  update public.membres set artisan_id = v_cible, role = 'gerant', technicien_id = null where user_id = auth.uid();
  return v_cible;
end $$;

-- Création d'une entreprise cliente et de son compte gérant (mot de passe provisoire fourni par l'application)
create or replace function public.creer_entreprise(p_nom text, p_metier text, p_corps text, p_email text, p_mot_de_passe text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_art text := 'ART-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_uid uuid := gen_random_uuid();
begin
  perform app.exiger_admin();
  if length(trim(coalesce(p_nom, ''))) < 2 then raise exception 'Indiquez le nom de l''entreprise.' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse email invalide.' using errcode = '22023'; end if;
  if length(coalesce(p_mot_de_passe, '')) < 10 then raise exception 'Mot de passe provisoire trop court.' using errcode = '22023'; end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'Un compte existe déjà avec cette adresse email.' using errcode = '23505';
  end if;
  insert into public.artisans (id, entreprise, metier, corps_metier, email, onboarding_termine)
  values (v_art, trim(p_nom), case when p_metier = 'travaux' then 'travaux' else 'urgence' end,
          case when p_corps in ('serrurerie', 'plomberie', 'electricite', 'chauffage', 'multi_services') then p_corps end, v_email, false);
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
    reauthentication_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_mot_de_passe, extensions.gen_salt('bf', 10)), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')), '{}'::jsonb, now(), now(),
    '', '', '', '', '', '', '', '', false, false);
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
  values (gen_random_uuid(), v_uid, v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
  insert into public.membres (user_id, artisan_id, role) values (v_uid, v_art, 'gerant');
  return jsonb_build_object('artisan_id', v_art, 'email', v_email);
end $$;

-- Fin de l'écran « Bienvenue » (gérant)
create or replace function public.terminer_onboarding() returns void
language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  update public.artisans set onboarding_termine = true where id = v_art;
end $$;

revoke execute on function app.demo_etape(uuid, text, timestamptz, text, text), app.demo_projet(text, text, text, text, text, text, text, text, text, timestamptz),
  app.demo_devis(text, uuid, text[], numeric[], text[], text, timestamptz, timestamptz, timestamptz, boolean),
  app.demo_chantier(text, uuid, uuid, date, date, text[], text, text), app.demo_emettre(uuid, timestamptz, timestamptz),
  app.creer_donnees_demo(), app.effacer_donnees_demo(), app.exiger_admin(), app.comptes_demo(text) from public;
revoke execute on function public.reinitialiser_demo(text), public.admin_basculer(text), public.creer_entreprise(text, text, text, text, text),
  public.terminer_onboarding() from public, anon;
grant execute on function public.reinitialiser_demo(text), public.admin_basculer(text), public.creer_entreprise(text, text, text, text, text),
  public.terminer_onboarding() to authenticated;
