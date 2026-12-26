-- Mode « travaux » — 5. Fonctions métier. Mêmes principes que l'existant : security definer + contrôles explicites,
-- montants toujours recalculés en base (jamais repris du navigateur ni de l'IA).

-- ═════════════════════════ Calculs ═════════════════════════

-- Sections nettoyées : identifiants stables, unités et nombres normalisés
create or replace function app.normaliser_sections(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  s jsonb; l jsonb; v_out jsonb := '[]'::jsonb; v_l jsonb; i int := 0; j int;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '[]'::jsonb; end if;
  for s in select * from jsonb_array_elements(p) loop
    i := i + 1; j := 0; v_l := '[]'::jsonb;
    for l in select * from jsonb_array_elements(case when jsonb_typeof(s -> 'lignes') = 'array' then s -> 'lignes' else '[]'::jsonb end) loop
      j := j + 1;
      v_l := v_l || jsonb_build_object(
        'id', coalesce(nullif(left(l ->> 'id', 40), ''), 's' || i || 'l' || j),
        'ouvrage_id', case when (l ->> 'ouvrage_id') ~ '^[0-9a-fA-F-]{36}$' then l ->> 'ouvrage_id' end,
        'designation', left(trim(coalesce(l ->> 'designation', '')), 300),
        'unite', case when l ->> 'unite' in ('u', 'm', 'm2', 'ml', 'forfait', 'h') then l ->> 'unite' else 'u' end,
        'quantite', app.num(l -> 'quantite'),
        'prix_unitaire_ht', app.num(l -> 'prix_unitaire_ht'),
        'tva', trim_scale(round(app.num(l -> 'tva'), 1)),
        'option', coalesce(l ->> 'option', 'false') in ('true', 't', '1'),
        'part_fourniture_pct', app.num(l -> 'part_fourniture_pct'),
        'justification_tva', nullif(left(coalesce(l ->> 'justification_tva', ''), 300), ''));
    end loop;
    v_out := v_out || jsonb_build_object(
      'id', coalesce(nullif(left(s ->> 'id', 40), ''), 's' || i),
      'titre', left(coalesce(nullif(trim(s ->> 'titre'), ''), 'Travaux'), 120),
      'lignes', v_l);
  end loop;
  return v_out;
end $$;

-- Totaux d'un devis : lignes retenues (options cochées comprises), remise répartie par taux de TVA,
-- ventilation de la TVA, total TTC et acompte. Lève une erreur claire sur toute ligne invalide.
create or replace function app.calculer_devis(p_sections jsonb, p_remise numeric, p_options jsonb, p_acompte_pct numeric)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  s jsonb; l jsonb;
  v_choisies jsonb := case when jsonb_typeof(p_options) = 'array' then p_options else '[]'::jsonb end;
  q numeric; pu numeric; t numeric; m numeric; v_cle text;
  v_lignes jsonb := '[]'::jsonb; v_non_retenues jsonb := '[]'::jsonb; v_bases jsonb := '{}'::jsonb;
  v_brut numeric := 0; v_options_ht numeric := 0; v_remise numeric; v_cumul numeric := 0;
  v_vent jsonb := '[]'::jsonb; v_vent_acompte jsonb := '[]'::jsonb;
  v_tva numeric := 0; v_acompte_ht numeric := 0; v_acompte_tva numeric := 0;
  v_pct numeric := least(greatest(coalesce(p_acompte_pct, 0), 0), 100);
  v_n int; v_i int := 0; v_r numeric; v_base numeric; v_net numeric; v_mt numeric; v_ba numeric; v_ta numeric;
  v_principal numeric; v_max numeric := -1;
begin
  for s in select * from jsonb_array_elements(coalesce(p_sections, '[]'::jsonb)) loop
    for l in select * from jsonb_array_elements(coalesce(s -> 'lignes', '[]'::jsonb)) loop
      q := app.num(l -> 'quantite'); pu := app.num(l -> 'prix_unitaire_ht'); t := app.num(l -> 'tva');
      if length(trim(coalesce(l ->> 'designation', ''))) = 0 then
        raise exception 'Chaque ligne du devis doit avoir une désignation.' using errcode = '22023';
      end if;
      if q is null or q < 0 or pu is null or pu < 0 then
        raise exception 'Quantité ou prix invalide sur la ligne « % ».', l ->> 'designation' using errcode = '22023';
      end if;
      if t is null or t not in (20, 10, 5.5) then
        raise exception 'TVA invalide sur la ligne « % » : 20 %%, 10 %% ou 5,5 %%.', l ->> 'designation' using errcode = '22023';
      end if;
      t := trim_scale(round(t, 1));
      m := round(q * pu, 2);
      if (l ->> 'option') in ('true', 't', '1') and not (v_choisies ? (l ->> 'id')) then
        v_options_ht := v_options_ht + m;
        v_non_retenues := v_non_retenues || jsonb_build_object('id', l ->> 'id', 'section', s ->> 'titre', 'designation', l ->> 'designation', 'total_ht', m, 'tva', t);
        continue;
      end if;
      v_lignes := v_lignes || jsonb_build_object(
        'id', l ->> 'id', 'section', s ->> 'titre', 'designation', l ->> 'designation',
        'unite', coalesce(l ->> 'unite', 'u'), 'quantite', q, 'prix_unitaire_ht', pu, 'total_ht', m, 'tva', t,
        'option', (l ->> 'option') in ('true', 't', '1'));
      v_cle := t::text;
      v_bases := jsonb_set(v_bases, array[v_cle], to_jsonb(coalesce((v_bases ->> v_cle)::numeric, 0) + m));
      v_brut := v_brut + m;
    end loop;
  end loop;

  v_remise := least(greatest(round(coalesce(p_remise, 0), 2), 0), v_brut);
  select count(*) into v_n from jsonb_object_keys(v_bases);
  for v_cle in select k from jsonb_object_keys(v_bases) k order by k::numeric desc loop
    v_i := v_i + 1;
    v_base := (v_bases ->> v_cle)::numeric;
    v_r := case when v_brut = 0 then 0 when v_i = v_n then v_remise - v_cumul else round(v_remise * v_base / v_brut, 2) end;
    v_cumul := v_cumul + v_r;
    v_net := v_base - v_r;
    v_mt := round(v_net * v_cle::numeric / 100, 2);
    v_tva := v_tva + v_mt;
    v_vent := v_vent || jsonb_build_object('taux', v_cle::numeric, 'base_brute_ht', v_base, 'remise_ht', v_r, 'base_ht', v_net, 'montant_tva', v_mt);
    v_ba := round(v_net * v_pct / 100, 2);
    v_ta := round(v_ba * v_cle::numeric / 100, 2);
    v_acompte_ht := v_acompte_ht + v_ba; v_acompte_tva := v_acompte_tva + v_ta;
    v_vent_acompte := v_vent_acompte || jsonb_build_object('taux', v_cle::numeric, 'base_ht', v_ba, 'montant_tva', v_ta);
    if v_net > v_max then v_max := v_net; v_principal := v_cle::numeric; end if;
  end loop;

  return jsonb_build_object(
    'lignes', v_lignes, 'options_non_retenues', v_non_retenues, 'total_options_ht', v_options_ht,
    'total_ht_brut', v_brut, 'remise_ht', v_remise, 'total_ht', v_brut - v_remise,
    'ventilation_tva', v_vent, 'montant_tva', v_tva, 'total_ttc', v_brut - v_remise + v_tva,
    'tva_taux_principal', coalesce(v_principal, 10),
    'acompte', jsonb_build_object('pct', v_pct, 'ventilation_tva', v_vent_acompte, 'total_ht', v_acompte_ht,
                                  'montant_tva', v_acompte_tva, 'total_ttc', v_acompte_ht + v_acompte_tva));
end $$;

-- ═════════════════════════ Documents (PDF) ═════════════════════════

create or replace function app.vendeur(p_artisan text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'raison_sociale', a.entreprise, 'siret', a.siret, 'tva_intracom', a.tva_intracom, 'adresse', a.adresse,
    'telephone', a.telephone, 'email', a.email, 'logo_url', a.logo_url, 'couleur', a.couleur_principale,
    'assurance', jsonb_build_object('assureur', a.assurance_assureur, 'numero', a.assurance_numero, 'zone', a.assurance_zone),
    'conditions_paiement', a.conditions_paiement, 'lien_avis_google', a.lien_avis_google)
  from public.artisans a where a.id = p_artisan
$$;

create or replace function app.acheteur(p_demande_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'nom', coalesce(c.nom, d.client_nom), 'type_client', coalesce(c.type_client, 'particulier'),
    'siren', c.siren, 'tva_intracom', c.tva_intracom,
    'adresse_facturation', coalesce(nullif(c.adresse_facturation, ''), c.adresse, d.client_adresse),
    'adresse_intervention', d.client_adresse, 'email', d.client_email, 'telephone', d.client_telephone)
  from public.demandes d left join public.clients c on c.id = d.client_id where d.id = p_demande_id
$$;

-- Tout ce qu'il faut pour le PDF d'un devis (sans les données techniques de la preuve de signature)
create or replace function app.devis_document(p_devis_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'type', 'devis', 'metier', d.metier, 'numero', d.numero, 'statut', d.statut, 'objet', coalesce(d.objet, dem.message),
    'reference', dem.reference, 'emis_le', coalesce(d.envoye_at, d.created_at), 'valide_jusqu', d.valide_jusqu,
    'vendeur', app.vendeur(d.artisan_id), 'acheteur', app.acheteur(d.demande_id),
    'sections', d.sections, 'lignes', d.lignes, 'options_choisies', d.options_choisies,
    'remise_ht', d.remise_ht, 'ventilation_tva', d.ventilation_tva,
    'total_ht', d.total_ht, 'montant_tva', d.montant_tva, 'total_ttc', d.total_ttc, 'tva_taux', d.tva_taux,
    'acompte_pct', d.acompte_pct, 'montant_acompte_ttc', d.montant_acompte_ttc, 'conditions', d.conditions,
    'signe_at', d.signe_at, 'signataire_nom', d.signataire_nom, 'signature_image', d.signature_image,
    'empreinte', d.empreinte_sha256)
  from public.devis d join public.demandes dem on dem.id = d.demande_id where d.id = p_devis_id
$$;

create or replace function app.facture_document(p_facture_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'type', 'facture', 'type_facture', f.type, 'numero', f.numero, 'statut', f.statut,
    'emise_le', coalesce(f.emise_at, f.created_at), 'date_echeance', f.date_echeance,
    'reference', dem.reference, 'devis_numero', dv.numero, 'objet', coalesce(dv.objet, dem.message),
    'vendeur', coalesce(f.vendeur, app.vendeur(f.artisan_id)), 'acheteur', coalesce(f.acheteur, app.acheteur(f.demande_id)),
    'lignes', f.lignes, 'ventilation_tva', f.ventilation_tva,
    'total_ht', f.total_ht, 'montant_tva', f.montant_tva, 'total_ttc', f.total_ttc,
    'montant_deja_facture_ttc', f.montant_deja_facture_ttc, 'conditions_paiement', f.conditions_paiement,
    'paye_at', f.paye_at,
    'chantier', case when ch.id is null then null else jsonb_build_object('date_debut', ch.date_debut, 'date_fin', ch.date_fin, 'reserves', ch.reserves) end)
  from public.factures f
  join public.demandes dem on dem.id = f.demande_id
  left join public.devis dv on dv.id = f.devis_id
  left join public.chantiers ch on ch.id = f.chantier_id
  where f.id = p_facture_id
$$;

-- Contenu exact signé : pour un devis travaux, il comprend sections, options choisies, remise et acompte
create or replace function app.contenu_devis(p_devis_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', d.numero, 'entreprise', a.entreprise, 'siret', a.siret,
    'client', dem.client_nom, 'adresse_intervention', dem.client_adresse,
    'lignes', d.lignes, 'total_ht', d.total_ht, 'tva_taux', d.tva_taux, 'montant_tva', d.montant_tva,
    'total_ttc', d.total_ttc, 'emis_le', d.envoye_at, 'valide_jusqu', d.valide_jusqu)
  || case when d.metier = 'travaux' then jsonb_build_object(
       'sections', d.sections, 'options_choisies', d.options_choisies, 'remise_ht', d.remise_ht,
       'ventilation_tva', d.ventilation_tva, 'acompte_pct', d.acompte_pct, 'montant_acompte_ttc', d.montant_acompte_ttc,
       'conditions', d.conditions,
       'assurance', jsonb_build_object('assureur', a.assurance_assureur, 'numero', a.assurance_numero, 'zone', a.assurance_zone))
     else '{}'::jsonb end
  from public.devis d
  join public.artisans a on a.id = d.artisan_id
  join public.demandes dem on dem.id = d.demande_id
  where d.id = p_devis_id
$$;

-- ═════════════════════════ Projet ═════════════════════════

create or replace function public.creer_projet(p_message text, p_client jsonb, p_details jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_email text := lower(nullif(trim(p_client ->> 'email'), ''));
  v_tel text := nullif(regexp_replace(coalesce(p_client ->> 'telephone', ''), '\D', '', 'g'), '');
  v_type text := case when p_client ->> 'type_client' = 'professionnel' then 'professionnel' else 'particulier' end;
  v_siren text := nullif(regexp_replace(coalesce(p_client ->> 'siren', ''), '\s', '', 'g'), '');
  v_client_id text; v_demande_id uuid; v_reference text;
  v_logement text := p_details ->> 'type_logement';
  v_anciennete text := p_details ->> 'anciennete_logement';
begin
  if length(trim(coalesce(p_message, ''))) < 5 then raise exception 'Décrivez les travaux demandés.' using errcode = '22023'; end if;
  if length(trim(coalesce(p_client ->> 'nom', ''))) < 2 then raise exception 'Indiquez le nom du client.' using errcode = '22023'; end if;
  if v_email is null and v_tel is null then raise exception 'Indiquez au moins l''email ou le téléphone du client.' using errcode = '22023'; end if;
  if v_siren is not null and v_siren !~ '^[0-9]{9}$' then raise exception 'Le SIREN doit comporter 9 chiffres.' using errcode = '22023'; end if;

  select c.id into v_client_id from public.clients c
  where c.artisan_id = v_art
    and ((v_email is not null and lower(c.email) = v_email)
         or (v_tel is not null and regexp_replace(coalesce(c.telephone, ''), '\D', '', 'g') = v_tel))
  order by c.created_at limit 1;

  if v_client_id is null then
    v_client_id := 'CLI-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    insert into public.clients (id, artisan_id, nom, telephone, email, adresse, type_client, siren, tva_intracom, adresse_facturation)
    values (v_client_id, v_art, trim(p_client ->> 'nom'), nullif(trim(p_client ->> 'telephone'), ''), v_email,
            nullif(trim(p_client ->> 'adresse'), ''), v_type, v_siren, nullif(trim(p_client ->> 'tva_intracom'), ''),
            nullif(trim(p_client ->> 'adresse_facturation'), ''));
  else
    update public.clients set
      nom = coalesce(nullif(trim(p_client ->> 'nom'), ''), nom),
      telephone = coalesce(nullif(trim(p_client ->> 'telephone'), ''), telephone),
      email = coalesce(v_email, email),
      adresse = coalesce(nullif(trim(p_client ->> 'adresse'), ''), adresse),
      type_client = v_type,
      siren = coalesce(v_siren, siren),
      tva_intracom = coalesce(nullif(trim(p_client ->> 'tva_intracom'), ''), tva_intracom),
      adresse_facturation = coalesce(nullif(trim(p_client ->> 'adresse_facturation'), ''), adresse_facturation)
    where id = v_client_id;
  end if;

  v_reference := app.prochain_numero(v_art, 'demande');
  perform set_config('app.auteur', 'gerant', true);
  insert into public.demandes (reference, artisan_id, client_id, client_nom, client_telephone, client_email, client_adresse,
    message, type_demande, canal, etape, statut, type_travaux, type_logement, anciennete_logement, quantites,
    delai_souhaite, budget_indicatif)
  values (v_reference, v_art, v_client_id, trim(p_client ->> 'nom'), nullif(trim(p_client ->> 'telephone'), ''), v_email,
    nullif(trim(p_client ->> 'adresse'), ''), trim(p_message), 'travaux', 'email', 'nouvelle', 'traite',
    nullif(left(trim(p_details ->> 'type_travaux'), 120), ''),
    case when v_logement in ('maison', 'appartement', 'local_professionnel', 'autre') then v_logement end,
    case when v_anciennete in ('moins_2_ans', 'plus_2_ans', 'inconnue') then v_anciennete end,
    nullif(left(trim(p_details ->> 'quantites'), 500), ''), nullif(left(trim(p_details ->> 'delai_souhaite'), 120), ''),
    nullif(left(trim(p_details ->> 'budget_indicatif'), 120), ''))
  returning id into v_demande_id;
  perform set_config('app.auteur', '', true);
  return jsonb_build_object('demande_id', v_demande_id, 'reference', v_reference, 'client_id', v_client_id, 'artisan_id', v_art);
end $$;

create or replace function public.enregistrer_qualification(p_demande_id uuid, p_qualification jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  update public.demandes set qualification = p_qualification where id = p_demande_id and artisan_id = v_art;
  if not found then raise exception 'Projet introuvable.' using errcode = 'P0002'; end if;
end $$;

-- Visite technique avant le devis
create or replace function public.planifier_visite(p_demande_id uuid, p_technicien_id text, p_debut timestamptz, p_fin timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_dem record; v_tech record; v_id uuid;
begin
  select * into v_dem from public.demandes where id = p_demande_id and artisan_id = v_art;
  if not found then raise exception 'Projet introuvable.' using errcode = 'P0002'; end if;
  if v_dem.etape not in ('nouvelle', 'visite_planifiee', 'devis_en_preparation') then
    return jsonb_build_object('ok', false, 'raison', 'etape_' || v_dem.etape);
  end if;
  select * into v_tech from public.techniciens where id = p_technicien_id and artisan_id = v_art;
  if not found then return jsonb_build_object('ok', false, 'raison', 'technicien_inconnu'); end if;
  if p_debut is null or p_fin is null or p_fin <= p_debut then return jsonb_build_object('ok', false, 'raison', 'horaires_invalides'); end if;
  begin
    insert into public.interventions (artisan_id, demande_id, technicien_id, debut, fin, adresse, nature)
    values (v_art, p_demande_id, p_technicien_id, p_debut, p_fin, v_dem.client_adresse, 'visite')
    returning id into v_id;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'raison', 'chevauchement');
  end;
  if v_dem.etape = 'nouvelle' then
    perform app.changer_etape(p_demande_id, 'visite_planifiee', 'gerant', 'Visite avec ' || v_tech.nom);
  end if;
  return jsonb_build_object('ok', true, 'intervention_id', v_id, 'technicien_nom', v_tech.nom);
end $$;

create or replace function public.terminer_visite(p_intervention_id uuid, p_compte_rendu text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.entreprise_courante(); v_iv record;
begin
  select * into v_iv from public.interventions where id = p_intervention_id and artisan_id = v_art and nature = 'visite' for update;
  if not found or not (app.est_gerant() or v_iv.technicien_id = app.technicien_courant()) then
    raise exception 'Visite introuvable.' using errcode = 'P0002';
  end if;
  update public.interventions set statut = 'terminee', terminee_at = now(), constat = nullif(left(trim(coalesce(p_compte_rendu, '')), 4000), '')
  where id = p_intervention_id and statut = 'planifiee';
end $$;

-- ═════════════════════════ Devis travaux ═════════════════════════

create or replace function public.creer_brouillon_devis(p_demande_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_dem record; v_a record; v_dv record; v_id uuid; v_numero text;
begin
  select * into v_dem from public.demandes where id = p_demande_id and artisan_id = v_art;
  if not found then raise exception 'Projet introuvable.' using errcode = 'P0002'; end if;
  if v_dem.etape in ('annulee', 'refusee', 'terminee') then raise exception 'Ce projet est clos.' using errcode = 'P0001'; end if;
  select * into v_dv from public.devis where demande_id = p_demande_id order by created_at desc limit 1;
  if found and v_dv.statut = 'brouillon' then
    return jsonb_build_object('devis_id', v_dv.id, 'numero', v_dv.numero, 'cree', false);
  end if;
  if found and v_dv.statut in ('envoye', 'signe') then
    raise exception 'Un devis a déjà été envoyé pour ce projet.' using errcode = 'P0001';
  end if;
  select * into v_a from public.artisans where id = v_art;
  v_numero := app.prochain_numero(v_art, 'devis');
  insert into public.devis (artisan_id, demande_id, numero, statut, metier, token_hash, validite_jours, valide_jusqu,
    acompte_pct, conditions, objet)
  values (v_art, p_demande_id, v_numero, 'brouillon', 'travaux',
    app.empreinte(gen_random_uuid()::text || clock_timestamp()::text),
    coalesce(v_a.validite_devis_jours, 30), now() + make_interval(days => coalesce(v_a.validite_devis_jours, 30)),
    v_a.acompte_pct_defaut, v_a.conditions_paiement,
    left(coalesce(nullif(v_dem.type_travaux, '') || ' — ', '') || v_dem.message, 300))
  returning id into v_id;
  if v_dem.etape in ('nouvelle', 'visite_planifiee') then
    perform app.changer_etape(p_demande_id, 'devis_en_preparation', 'gerant');
  end if;
  return jsonb_build_object('devis_id', v_id, 'numero', v_numero, 'cree', true);
end $$;

-- Enregistre le brouillon relu (ou proposé par l'IA) ; les totaux sont recalculés ici
create or replace function public.enregistrer_brouillon(p_devis_id uuid, p_contenu jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_dv record; v_sections jsonb; v_calc jsonb; v_pct numeric;
begin
  select * into v_dv from public.devis where id = p_devis_id and artisan_id = v_art for update;
  if not found then raise exception 'Devis introuvable.' using errcode = 'P0002'; end if;
  if v_dv.statut <> 'brouillon' then raise exception 'Ce devis a déjà été envoyé : il ne peut plus être modifié.' using errcode = 'P0001'; end if;
  v_sections := app.normaliser_sections(p_contenu -> 'sections');
  v_pct := coalesce(app.num(p_contenu -> 'acompte_pct'), v_dv.acompte_pct);
  if v_pct < 0 or v_pct > 100 then raise exception 'L''acompte doit être entre 0 et 100 %%.' using errcode = '22023'; end if;
  v_calc := app.calculer_devis(v_sections, coalesce(app.num(p_contenu -> 'remise_ht'), 0), '[]'::jsonb, v_pct);
  update public.devis set
    objet = coalesce(nullif(left(trim(p_contenu ->> 'objet'), 300), ''), objet),
    sections = v_sections,
    remise_ht = (v_calc ->> 'remise_ht')::numeric,
    acompte_pct = v_pct,
    conditions = case when p_contenu ? 'conditions' then nullif(left(trim(p_contenu ->> 'conditions'), 2000), '') else conditions end,
    lignes = v_calc -> 'lignes',
    total_ht = (v_calc ->> 'total_ht')::numeric,
    montant_tva = (v_calc ->> 'montant_tva')::numeric,
    total_ttc = (v_calc ->> 'total_ttc')::numeric,
    tva_taux = (v_calc ->> 'tva_taux_principal')::numeric,
    ventilation_tva = v_calc -> 'ventilation_tva',
    montant_acompte_ttc = (v_calc -> 'acompte' ->> 'total_ttc')::numeric,
    avertissements = case when p_contenu ? 'avertissements' then coalesce(p_contenu -> 'avertissements', '[]'::jsonb) else avertissements end,
    infos_manquantes = case when p_contenu ? 'infos_manquantes' then coalesce(p_contenu -> 'infos_manquantes', '[]'::jsonb) else infos_manquantes end,
    brouillon_ia = coalesce(p_contenu -> 'brouillon_ia', brouillon_ia)
  where id = p_devis_id;
  return v_calc;
end $$;

-- Validation humaine obligatoire : seul le gérant envoie, après relecture. Renvoi possible (nouveau lien).
create or replace function public.envoyer_devis_travaux(p_devis_id uuid, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_dv record; v_dem record;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Jeton invalide.' using errcode = '22023'; end if;
  select * into v_dv from public.devis where id = p_devis_id and artisan_id = v_art and metier = 'travaux' for update;
  if not found then raise exception 'Devis introuvable.' using errcode = 'P0002'; end if;
  if v_dv.statut not in ('brouillon', 'envoye') then raise exception 'Ce devis ne peut plus être envoyé.' using errcode = 'P0001'; end if;
  if jsonb_array_length(v_dv.lignes) = 0 or coalesce(v_dv.total_ttc, 0) <= 0 then
    raise exception 'Le devis est vide : ajoutez au moins une ligne.' using errcode = '22023';
  end if;
  select * into v_dem from public.demandes where id = v_dv.demande_id;
  if v_dem.client_email is null then raise exception 'Ajoutez l''email du client avant d''envoyer le devis.' using errcode = '22023'; end if;
  update public.devis set
    token_hash = p_token_hash, statut = 'envoye', envoye_at = now(),
    valide_jusqu = now() + make_interval(days => validite_jours),
    valide_par = auth.uid(), valide_at = now(), email_envoye = false
  where id = p_devis_id;
  if v_dem.etape in ('nouvelle', 'visite_planifiee', 'devis_en_preparation') then
    perform app.changer_etape(v_dem.id, 'devis_envoye', 'gerant', 'Devis relu et envoyé');
  end if;
  return jsonb_build_object('devis_id', p_devis_id, 'numero', v_dv.numero, 'demande_id', v_dem.id, 'reference', v_dem.reference,
    'artisan_id', v_art, 'client', jsonb_build_object('nom', v_dem.client_nom, 'email', v_dem.client_email,
    'telephone', v_dem.client_telephone, 'adresse', v_dem.client_adresse));
end $$;

create or replace function public.marquer_devis_email(p_devis_id uuid, p_destinataire text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  update public.devis set email_envoye = true, email_destinataire = left(p_destinataire, 200)
  where id = p_devis_id and artisan_id = v_art and statut <> 'signe';
end $$;

create or replace function public.devis_document(p_devis_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  if not exists (select 1 from public.devis where id = p_devis_id and artisan_id = v_art) then
    raise exception 'Devis introuvable.' using errcode = 'P0002';
  end if;
  return app.devis_document(p_devis_id);
end $$;

-- Page publique : ajoute au contenu existant tout ce qu'il faut pour un devis travaux (sections, options, mentions)
create or replace function public.devis_public(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_devis record;
begin
  select d.* into v_devis from public.devis d where d.token_hash = app.empreinte(p_token);
  if not found or v_devis.statut in ('en_preparation', 'erreur', 'brouillon') then return null; end if;
  if v_devis.statut = 'envoye' and v_devis.valide_jusqu < now() then
    update public.devis set statut = 'expire' where id = v_devis.id;
    v_devis.statut := 'expire';
  end if;
  return (
    select jsonb_build_object(
      'numero', v_devis.numero, 'statut', v_devis.statut,
      'entreprise', jsonb_build_object('nom', a.entreprise, 'logo_url', a.logo_url, 'telephone', a.telephone,
                                        'email', a.email, 'adresse', a.adresse, 'siret', a.siret,
                                        'couleur', a.couleur_principale, 'tva_intracom', a.tva_intracom,
                                        'assurance_assureur', a.assurance_assureur, 'assurance_numero', a.assurance_numero,
                                        'assurance_zone', a.assurance_zone),
      'client', jsonb_build_object('nom', dem.client_nom, 'adresse', dem.client_adresse),
      'objet', coalesce(v_devis.objet, dem.message),
      'lignes', v_devis.lignes, 'total_ht', v_devis.total_ht, 'tva_taux', v_devis.tva_taux,
      'montant_tva', v_devis.montant_tva, 'total_ttc', v_devis.total_ttc,
      'emis_le', v_devis.envoye_at, 'valide_jusqu', v_devis.valide_jusqu,
      'signe_at', v_devis.signe_at, 'signataire_nom', v_devis.signataire_nom,
      'empreinte', v_devis.empreinte_sha256, 'refuse_at', v_devis.refuse_at,
      'metier', v_devis.metier, 'sections', v_devis.sections, 'remise_ht', v_devis.remise_ht,
      'acompte_pct', v_devis.acompte_pct, 'montant_acompte_ttc', v_devis.montant_acompte_ttc,
      'options_choisies', v_devis.options_choisies, 'ventilation_tva', v_devis.ventilation_tva,
      'conditions', v_devis.conditions)
    from public.artisans a, public.demandes dem
    where a.id = v_devis.artisan_id and dem.id = v_devis.demande_id
  );
end $$;

-- Facture d'acompte (créée à la signature ; envoyée ensuite par le serveur)
create or replace function app.creer_facture_acompte(p_devis_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_dv record; v_calc jsonb; v_lignes jsonb := '[]'::jsonb; v record; v_id uuid;
begin
  select * into v_dv from public.devis where id = p_devis_id;
  select id into v_id from public.factures where devis_id = p_devis_id and type = 'acompte';
  if v_id is not null then return v_id; end if;
  if coalesce(v_dv.acompte_pct, 0) <= 0 then return null; end if;
  v_calc := app.calculer_devis(v_dv.sections, v_dv.remise_ht, v_dv.options_choisies, v_dv.acompte_pct);
  for v in select x.value as e from jsonb_array_elements(v_calc -> 'acompte' -> 'ventilation_tva') x loop
    v_lignes := v_lignes || jsonb_build_object(
      'designation', 'Acompte de ' || trim_scale(v_dv.acompte_pct) || ' % sur le devis ' || v_dv.numero
                     || case when jsonb_array_length(v_calc -> 'acompte' -> 'ventilation_tva') > 1 then ' (travaux à TVA ' || (v.e ->> 'taux') || ' %)' else '' end,
      'unite', 'forfait', 'quantite', 1, 'prix_unitaire_ht', (v.e ->> 'base_ht')::numeric,
      'total_ht', (v.e ->> 'base_ht')::numeric, 'tva', (v.e ->> 'taux')::numeric);
  end loop;
  insert into public.factures (artisan_id, demande_id, devis_id, numero, type, statut, lignes, ventilation_tva,
    total_ht, tva_taux, montant_tva, total_ttc, conditions_paiement, vendeur, acheteur, date_echeance)
  values (v_dv.artisan_id, v_dv.demande_id, p_devis_id, app.prochain_numero(v_dv.artisan_id, 'facture'), 'acompte', 'en_preparation',
    v_lignes, v_calc -> 'acompte' -> 'ventilation_tva',
    (v_calc -> 'acompte' ->> 'total_ht')::numeric, v_dv.tva_taux, (v_calc -> 'acompte' ->> 'montant_tva')::numeric,
    (v_calc -> 'acompte' ->> 'total_ttc')::numeric,
    coalesce(v_dv.conditions, 'Acompte payable à la signature du devis.'),
    app.vendeur(v_dv.artisan_id), app.acheteur(v_dv.demande_id), current_date)
  returning id into v_id;
  return v_id;
end $$;

-- Signature avec choix des options : totaux recalculés, preuve sur le contenu exact, facture d'acompte créée
create or replace function public.signer_devis_travaux(p_token text, p_nom text, p_signature text, p_options jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_devis record; v_contenu jsonb; v_empreinte text; v_calc jsonb; v_options jsonb := '[]'::jsonb; v_id text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text; v_facture uuid;
begin
  select * into v_devis from public.devis where token_hash = app.empreinte(p_token) for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_devis.metier <> 'travaux' then return jsonb_build_object('ok', false, 'raison', 'introuvable'); end if;
  if v_devis.statut = 'signe' then return jsonb_build_object('ok', false, 'raison', 'deja_signe'); end if;
  if v_devis.statut <> 'envoye' then return jsonb_build_object('ok', false, 'raison', v_devis.statut); end if;
  if v_devis.valide_jusqu < now() then
    update public.devis set statut = 'expire' where id = v_devis.id;
    return jsonb_build_object('ok', false, 'raison', 'expire');
  end if;
  if length(trim(coalesce(p_nom, ''))) < 2 then return jsonb_build_object('ok', false, 'raison', 'nom_requis'); end if;
  if p_signature !~ '^data:image/png;base64,' or length(p_signature) > 500000 then
    return jsonb_build_object('ok', false, 'raison', 'signature_invalide');
  end if;
  -- Seules les lignes marquées « option » du devis peuvent être choisies
  for v_id in select jsonb_array_elements_text(case when jsonb_typeof(p_options) = 'array' then p_options else '[]'::jsonb end) loop
    if exists (select 1 from jsonb_array_elements(v_devis.sections) s, jsonb_array_elements(s -> 'lignes') l
               where l ->> 'id' = v_id and (l ->> 'option')::boolean) and not (v_options ? v_id) then
      v_options := v_options || to_jsonb(v_id);
    end if;
  end loop;

  v_calc := app.calculer_devis(v_devis.sections, v_devis.remise_ht, v_options, v_devis.acompte_pct);
  update public.devis set
    options_choisies = v_options, lignes = v_calc -> 'lignes',
    total_ht = (v_calc ->> 'total_ht')::numeric, montant_tva = (v_calc ->> 'montant_tva')::numeric,
    total_ttc = (v_calc ->> 'total_ttc')::numeric, tva_taux = (v_calc ->> 'tva_taux_principal')::numeric,
    ventilation_tva = v_calc -> 'ventilation_tva', montant_acompte_ttc = (v_calc -> 'acompte' ->> 'total_ttc')::numeric
  where id = v_devis.id;

  v_contenu := app.contenu_devis(v_devis.id);
  v_empreinte := app.empreinte(v_contenu::text);
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', trim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)));
  update public.devis set statut = 'signe', signe_at = now(), signataire_nom = trim(p_nom), signature_image = p_signature,
    signature_ip = nullif(v_ip, ''), signature_user_agent = left(v_headers ->> 'user-agent', 500),
    empreinte_sha256 = v_empreinte, contenu_signe = v_contenu
  where id = v_devis.id;
  perform app.changer_etape(v_devis.demande_id, 'devis_signe', 'client', 'Signé par ' || trim(p_nom));
  v_facture := app.creer_facture_acompte(v_devis.id);
  return jsonb_build_object('ok', true, 'empreinte', v_empreinte, 'signe_at', now(), 'total_ttc', v_calc ->> 'total_ttc',
                            'facture_acompte', v_facture is not null);
end $$;

-- Après signature (serveur, jeton + clé serveur) : facture d'acompte à envoyer, s'il y en a une
create or replace function public.acompte_a_envoyer(p_token text, p_cle text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_devis record; v_f record;
begin
  if not app.cle_serveur_valide(p_cle) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into v_devis from public.devis where token_hash = app.empreinte(p_token);
  if not found or v_devis.statut <> 'signe' then return null; end if;
  select * into v_f from public.factures where devis_id = v_devis.id and type = 'acompte';
  return jsonb_build_object('metier', v_devis.metier, 'artisan_id', v_devis.artisan_id, 'demande_id', v_devis.demande_id,
    'facture_id', v_f.id, 'facture_statut', v_f.statut,
    'document', case when v_f.id is null then null else app.facture_document(v_f.id) end);
end $$;

create or replace function public.marquer_acompte_envoye(p_token text, p_cle text, p_destinataire text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_devis record;
begin
  if not app.cle_serveur_valide(p_cle) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into v_devis from public.devis where token_hash = app.empreinte(p_token) and statut = 'signe';
  if not found then return; end if;
  update public.factures set statut = 'emise', emise_at = coalesce(emise_at, now()), email_envoye = true,
    email_destinataire = left(p_destinataire, 200)
  where devis_id = v_devis.id and type = 'acompte' and statut <> 'emise';
end $$;

-- ═════════════════════════ Chantiers ═════════════════════════

create or replace function app.affecter(p_chantier_id uuid, p_art text, p_techniciens text[], p_debut date, p_fin date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_t text; v_nom text;
begin
  foreach v_t in array coalesce(p_techniciens, array[]::text[]) loop
    select nom into v_nom from public.techniciens where id = v_t and artisan_id = p_art;
    if not found then return jsonb_build_object('ok', false, 'raison', 'technicien_inconnu'); end if;
    begin
      insert into public.chantier_techniciens (chantier_id, technicien_id, artisan_id, date_debut, date_fin)
      values (p_chantier_id, v_t, p_art, p_debut, p_fin);
    exception when exclusion_violation then
      return jsonb_build_object('ok', false, 'raison', 'chevauchement', 'technicien', v_nom);
    when unique_violation then null;
    end;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.planifier_chantier(p_demande_id uuid, p_date_debut date, p_date_fin date, p_techniciens text[], p_titre text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_dem record; v_devis_id uuid; v_id uuid; v_r jsonb;
begin
  select * into v_dem from public.demandes where id = p_demande_id and artisan_id = v_art;
  if not found then raise exception 'Projet introuvable.' using errcode = 'P0002'; end if;
  if v_dem.etape <> 'devis_signe' then return jsonb_build_object('ok', false, 'raison', 'etape_' || v_dem.etape); end if;
  if p_date_debut is null or p_date_fin is null or p_date_fin < p_date_debut then return jsonb_build_object('ok', false, 'raison', 'dates_invalides'); end if;
  if coalesce(array_length(p_techniciens, 1), 0) = 0 then return jsonb_build_object('ok', false, 'raison', 'aucun_technicien'); end if;
  select id into v_devis_id from public.devis where demande_id = p_demande_id and statut = 'signe' order by signe_at desc limit 1;
  insert into public.chantiers (artisan_id, demande_id, devis_id, titre, adresse, date_debut, date_fin)
  values (v_art, p_demande_id, v_devis_id,
          coalesce(nullif(trim(p_titre), ''), left(coalesce(v_dem.type_travaux, 'Chantier') || ' — ' || coalesce(v_dem.client_nom, ''), 160)),
          v_dem.client_adresse, p_date_debut, p_date_fin)
  returning id into v_id;
  v_r := app.affecter(v_id, v_art, p_techniciens, p_date_debut, p_date_fin);
  if not (v_r ->> 'ok')::boolean then
    delete from public.chantiers where id = v_id;
    return v_r;
  end if;
  perform app.changer_etape(p_demande_id, 'planifiee', 'gerant', 'Chantier du ' || to_char(p_date_debut, 'DD/MM') || ' au ' || to_char(p_date_fin, 'DD/MM'));
  return jsonb_build_object('ok', true, 'chantier_id', v_id);
end $$;

-- Déplacer, étirer ou réattribuer l'affectation d'un technicien (glisser-déposer du planning)
create or replace function public.deplacer_affectation(p_chantier_id uuid, p_technicien_id text, p_nouveau_technicien_id text, p_date_debut date, p_date_fin date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_ch record;
begin
  select * into v_ch from public.chantiers where id = p_chantier_id and artisan_id = v_art for update;
  if not found then raise exception 'Chantier introuvable.' using errcode = 'P0002'; end if;
  if v_ch.statut not in ('planifie', 'en_cours') then return jsonb_build_object('ok', false, 'raison', 'chantier_' || v_ch.statut); end if;
  if p_date_debut is null or p_date_fin is null or p_date_fin < p_date_debut then return jsonb_build_object('ok', false, 'raison', 'dates_invalides'); end if;
  if not exists (select 1 from public.techniciens where id = p_nouveau_technicien_id and artisan_id = v_art) then
    return jsonb_build_object('ok', false, 'raison', 'technicien_inconnu');
  end if;
  begin
    if p_nouveau_technicien_id <> p_technicien_id
       and exists (select 1 from public.chantier_techniciens where chantier_id = p_chantier_id and technicien_id = p_nouveau_technicien_id) then
      return jsonb_build_object('ok', false, 'raison', 'deja_affecte');
    end if;
    update public.chantier_techniciens set technicien_id = p_nouveau_technicien_id, date_debut = p_date_debut, date_fin = p_date_fin
    where chantier_id = p_chantier_id and technicien_id = p_technicien_id;
    if not found then
      insert into public.chantier_techniciens (chantier_id, technicien_id, artisan_id, date_debut, date_fin)
      values (p_chantier_id, p_nouveau_technicien_id, v_art, p_date_debut, p_date_fin);
    end if;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'raison', 'chevauchement',
      'technicien', (select nom from public.techniciens where id = p_nouveau_technicien_id));
  end;
  update public.chantiers c set
    date_debut = (select min(date_debut) from public.chantier_techniciens where chantier_id = c.id),
    date_fin = (select max(date_fin) from public.chantier_techniciens where chantier_id = c.id)
  where c.id = p_chantier_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.retirer_affectation(p_chantier_id uuid, p_technicien_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  if (select count(*) from public.chantier_techniciens where chantier_id = p_chantier_id and artisan_id = v_art) <= 1 then
    return jsonb_build_object('ok', false, 'raison', 'dernier_technicien');
  end if;
  delete from public.chantier_techniciens where chantier_id = p_chantier_id and technicien_id = p_technicien_id and artisan_id = v_art;
  update public.chantiers c set
    date_debut = (select min(date_debut) from public.chantier_techniciens where chantier_id = c.id),
    date_fin = (select max(date_fin) from public.chantier_techniciens where chantier_id = c.id)
  where c.id = p_chantier_id and c.artisan_id = v_art;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.demarrer_chantier(p_chantier_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.entreprise_courante(); v_ch record;
begin
  select * into v_ch from public.chantiers where id = p_chantier_id and artisan_id = v_art for update;
  if not found or not (app.est_gerant() or app.technicien_sur_chantier(p_chantier_id)) then
    raise exception 'Chantier introuvable.' using errcode = 'P0002';
  end if;
  if v_ch.statut <> 'planifie' then return; end if;
  update public.chantiers set statut = 'en_cours', demarre_at = now() where id = p_chantier_id;
  perform app.changer_etape(v_ch.demande_id, 'en_cours', coalesce(app.role_courant(), 'systeme'));
end $$;

-- Chantier terminé : compte rendu, puis facture de solde (total signé − acompte déjà facturé), numérotation continue
create or replace function public.terminer_chantier(p_chantier_id uuid, p_constat text, p_reserves text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.entreprise_courante();
  v_ch record; v_dv record; v_ac record; v_calc jsonb; v_lignes jsonb; v_vent jsonb := '[]'::jsonb;
  v record; v_base numeric; v_tva numeric; v_ab numeric; v_at numeric; v_id uuid; v_f record;
begin
  select * into v_ch from public.chantiers where id = p_chantier_id and artisan_id = v_art for update;
  if not found or not (app.est_gerant() or app.technicien_sur_chantier(p_chantier_id)) then
    raise exception 'Chantier introuvable.' using errcode = 'P0002';
  end if;
  if v_ch.statut = 'annule' then raise exception 'Ce chantier a été annulé.' using errcode = 'P0001'; end if;

  if v_ch.statut in ('planifie', 'en_cours') then
    if length(trim(coalesce(p_constat, ''))) < 3 then raise exception 'Décrivez le constat de fin de chantier.' using errcode = '22023'; end if;
    update public.chantiers set statut = 'termine', termine_at = now(), constat = trim(p_constat),
      reserves = nullif(trim(coalesce(p_reserves, '')), ''), demarre_at = coalesce(demarre_at, now())
    where id = p_chantier_id returning * into v_ch;
  end if;

  select * into v_f from public.factures where devis_id = v_ch.devis_id and type = 'solde';
  if not found then
    select * into v_dv from public.devis where id = v_ch.devis_id;
    if not found then raise exception 'Aucun devis signé pour ce chantier.' using errcode = 'P0001'; end if;
    v_calc := app.calculer_devis(v_dv.sections, v_dv.remise_ht, v_dv.options_choisies, 0);
    select * into v_ac from public.factures where devis_id = v_dv.id and type = 'acompte';
    v_lignes := v_calc -> 'lignes';
    -- Remise (répartie par taux) puis acompte déjà facturé, en lignes négatives
    for v in select x.value as e from jsonb_array_elements(v_calc -> 'ventilation_tva') x loop
      v_base := (v.e ->> 'base_ht')::numeric; v_tva := (v.e ->> 'montant_tva')::numeric;
      if (v.e ->> 'remise_ht')::numeric > 0 then
        v_lignes := v_lignes || jsonb_build_object('designation', 'Remise', 'unite', 'forfait', 'quantite', 1,
          'prix_unitaire_ht', -(v.e ->> 'remise_ht')::numeric, 'total_ht', -(v.e ->> 'remise_ht')::numeric, 'tva', (v.e ->> 'taux')::numeric);
      end if;
      v_ab := 0; v_at := 0;
      if v_ac.id is not null then
        select coalesce((a ->> 'base_ht')::numeric, 0), coalesce((a ->> 'montant_tva')::numeric, 0) into v_ab, v_at
        from jsonb_array_elements(v_ac.ventilation_tva) a where (a ->> 'taux')::numeric = (v.e ->> 'taux')::numeric;
        v_ab := coalesce(v_ab, 0); v_at := coalesce(v_at, 0);
        if v_ab > 0 then
          v_lignes := v_lignes || jsonb_build_object('designation', 'Acompte déjà facturé (facture ' || v_ac.numero || ')',
            'unite', 'forfait', 'quantite', 1, 'prix_unitaire_ht', -v_ab, 'total_ht', -v_ab, 'tva', (v.e ->> 'taux')::numeric);
        end if;
      end if;
      v_vent := v_vent || jsonb_build_object('taux', (v.e ->> 'taux')::numeric, 'base_ht', v_base - v_ab, 'montant_tva', v_tva - v_at);
    end loop;
    insert into public.factures (artisan_id, demande_id, devis_id, chantier_id, numero, type, statut, lignes, ventilation_tva,
      total_ht, tva_taux, montant_tva, total_ttc, montant_deja_facture_ttc, conditions_paiement, vendeur, acheteur, date_echeance)
    values (v_art, v_ch.demande_id, v_dv.id, v_ch.id, app.prochain_numero(v_art, 'facture'), 'solde', 'en_preparation',
      v_lignes, v_vent,
      (select sum((x ->> 'base_ht')::numeric) from jsonb_array_elements(v_vent) x), v_dv.tva_taux,
      (select sum((x ->> 'montant_tva')::numeric) from jsonb_array_elements(v_vent) x),
      (select sum((x ->> 'base_ht')::numeric + (x ->> 'montant_tva')::numeric) from jsonb_array_elements(v_vent) x),
      coalesce(v_ac.total_ttc, 0), coalesce(v_dv.conditions, 'Paiement à réception de facture.'),
      app.vendeur(v_art), app.acheteur(v_ch.demande_id), current_date + 30)
    returning * into v_f;
  end if;

  if v_ch.statut = 'termine' then
    perform app.changer_etape(v_ch.demande_id, 'terminee', coalesce(app.role_courant(), 'systeme'));
  end if;
  return jsonb_build_object('facture_id', v_f.id, 'numero_facture', v_f.numero, 'facture_statut', v_f.statut,
    'demande_id', v_ch.demande_id, 'document', app.facture_document(v_f.id));
end $$;

-- Facture à envoyer (gérant, ou technicien du chantier) et confirmation d'envoi
create or replace function public.facture_document(p_facture_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_f record;
begin
  select * into v_f from public.factures where id = p_facture_id and artisan_id = app.entreprise_courante();
  if not found or not (app.est_gerant() or (v_f.chantier_id is not null and app.technicien_sur_chantier(v_f.chantier_id))) then
    raise exception 'Facture introuvable.' using errcode = 'P0002';
  end if;
  return app.facture_document(p_facture_id);
end $$;

create or replace function public.marquer_facture_envoyee(p_facture_id uuid, p_destinataire text, p_succes boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_f record;
begin
  select * into v_f from public.factures where id = p_facture_id and artisan_id = app.entreprise_courante() for update;
  if not found or not (app.est_gerant() or (v_f.chantier_id is not null and app.technicien_sur_chantier(v_f.chantier_id))) then
    raise exception 'Facture introuvable.' using errcode = 'P0002';
  end if;
  if v_f.statut = 'emise' then
    if p_succes then update public.factures set email_envoye = true, email_destinataire = left(p_destinataire, 200) where id = p_facture_id; end if;
    return;
  end if;
  if p_succes then
    update public.factures set statut = 'emise', emise_at = now(), email_envoye = true, email_destinataire = left(p_destinataire, 200)
    where id = p_facture_id;
  end if;
end $$;

-- Paiement reçu (gérant)
create or replace function public.marquer_facture_payee(p_facture_id uuid, p_payee boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  update public.factures set paye_at = case when p_payee then coalesce(paye_at, now()) end
  where id = p_facture_id and artisan_id = v_art;
end $$;

-- Détail d'un chantier pour le technicien (sans aucun prix) ou le gérant
create or replace function public.chantier_detail(p_chantier_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_ch record; v_dem record;
begin
  select * into v_ch from public.chantiers where id = p_chantier_id and artisan_id = app.entreprise_courante();
  if not found or not (app.est_gerant() or app.technicien_sur_chantier(p_chantier_id)) then
    raise exception 'Chantier introuvable.' using errcode = 'P0002';
  end if;
  select * into v_dem from public.demandes where id = v_ch.demande_id;
  return jsonb_build_object(
    'chantier', jsonb_build_object('id', v_ch.id, 'titre', v_ch.titre, 'adresse', coalesce(v_ch.adresse, v_dem.client_adresse),
      'date_debut', v_ch.date_debut, 'date_fin', v_ch.date_fin, 'statut', v_ch.statut, 'notes', v_ch.notes,
      'constat', v_ch.constat, 'reserves', v_ch.reserves),
    'projet', jsonb_build_object('id', v_dem.id, 'reference', v_dem.reference, 'message', v_dem.message,
      'type_travaux', v_dem.type_travaux, 'client_nom', v_dem.client_nom, 'client_telephone', v_dem.client_telephone),
    'equipe', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nom', t.nom, 'couleur', t.couleur,
                 'date_debut', ct.date_debut, 'date_fin', ct.date_fin) order by t.nom)
               from public.chantier_techniciens ct join public.techniciens t on t.id = ct.technicien_id
               where ct.chantier_id = v_ch.id), '[]'::jsonb),
    'travaux', coalesce((select jsonb_agg(jsonb_build_object('section', l ->> 'section', 'designation', l ->> 'designation',
                 'quantite', l -> 'quantite', 'unite', l ->> 'unite'))
               from public.devis d, jsonb_array_elements(d.lignes) l where d.id = v_ch.devis_id), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'chemin', p.chemin, 'categorie', p.categorie, 'legende', p.legende) order by p.created_at)
               from public.photos p where p.demande_id = v_ch.demande_id), '[]'::jsonb));
end $$;

-- Annulation : étendue aux chantiers (le comportement urgence est inchangé)
create or replace function public.annuler_demande(p_demande_id uuid, p_motif text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant();
begin
  if not exists (select 1 from public.demandes where id = p_demande_id and artisan_id = v_art and etape not in ('terminee', 'annulee')) then
    raise exception 'Cette demande ne peut pas être annulée.' using errcode = 'P0001';
  end if;
  update public.interventions set statut = 'annulee' where demande_id = p_demande_id and statut = 'planifiee';
  delete from public.chantier_techniciens where chantier_id in
    (select id from public.chantiers where demande_id = p_demande_id and statut in ('planifie', 'en_cours'));
  update public.chantiers set statut = 'annule' where demande_id = p_demande_id and statut in ('planifie', 'en_cours');
  perform app.changer_etape(p_demande_id, 'annulee', 'gerant', nullif(trim(coalesce(p_motif, '')), ''));
end $$;

-- ═════════════════════════ Bibliothèque d'ouvrages de démonstration ═════════════════════════
-- Prix réalistes mais donnés à titre d'EXEMPLE (marqués « exemple ») : à adapter par chaque entreprise.
create or replace function app.ouvrages_exemple()
returns table (categorie text, code text, designation text, unite text, prix numeric, fourniture numeric, tva numeric)
language sql immutable set search_path = '' as $$
  values
  ('Plomberie', 'P01', 'Déplacement et diagnostic', 'forfait', 59, 0, 10),
  ('Plomberie', 'P02', 'Mitigeur lavabo (fourni-posé)', 'u', 185, 55, 10),
  ('Plomberie', 'P03', 'Mitigeur évier (fourni-posé)', 'u', 195, 55, 10),
  ('Plomberie', 'P04', 'WC complet avec abattant (fourni-posé)', 'u', 520, 60, 10),
  ('Plomberie', 'P05', 'Mécanisme de chasse d''eau', 'u', 125, 40, 10),
  ('Plomberie', 'P06', 'Chauffe-eau électrique 200 L (fourni-posé)', 'u', 1150, 60, 10),
  ('Plomberie', 'P07', 'Dépose et évacuation de l''ancien chauffe-eau', 'forfait', 120, 0, 10),
  ('Plomberie', 'P08', 'Receveur de douche extra-plat 90 × 90', 'u', 640, 55, 10),
  ('Plomberie', 'P09', 'Paroi de douche fixe en verre', 'u', 480, 65, 10),
  ('Plomberie', 'P10', 'Meuble vasque 80 cm avec robinetterie', 'u', 890, 65, 10),
  ('Plomberie', 'P11', 'Alimentation eau en multicouche', 'ml', 38, 45, 10),
  ('Plomberie', 'P12', 'Évacuation PVC Ø 40 à Ø 100', 'ml', 32, 35, 10),
  ('Plomberie', 'P13', 'Débouchage de canalisation', 'forfait', 140, 5, 10),
  ('Plomberie', 'P14', 'Recherche de fuite non destructive', 'forfait', 290, 0, 10),
  ('Plomberie', 'P15', 'Main d''œuvre plombier', 'h', 55, 0, 10),
  ('Chauffage', 'C01', 'Entretien annuel de chaudière gaz', 'forfait', 150, 10, 10),
  ('Chauffage', 'C02', 'Radiateur acier 1 500 W (fourni-posé)', 'u', 420, 60, 10),
  ('Chauffage', 'C03', 'Robinet thermostatique', 'u', 75, 50, 10),
  ('Chauffage', 'C04', 'Désembouage du circuit de chauffage', 'forfait', 590, 20, 10),
  ('Chauffage', 'C05', 'Pompe à chaleur air/eau 8 kW (fournie-posée)', 'forfait', 11500, 70, 5.5),
  ('Électricité', 'E01', 'Mise en sécurité du tableau électrique', 'forfait', 450, 30, 10),
  ('Électricité', 'E02', 'Tableau électrique 2 rangées équipé (fourni-posé)', 'u', 1250, 55, 10),
  ('Électricité', 'E03', 'Interrupteur différentiel 30 mA type A', 'u', 135, 60, 10),
  ('Électricité', 'E04', 'Disjoncteur divisionnaire', 'u', 38, 60, 10),
  ('Électricité', 'E05', 'Point lumineux (fourni-posé)', 'u', 95, 40, 10),
  ('Électricité', 'E06', 'Prise de courant 16 A (fournie-posée)', 'u', 75, 40, 10),
  ('Électricité', 'E07', 'Câble 3G2,5 sous gaine encastrée', 'ml', 22, 40, 10),
  ('Électricité', 'E08', 'Prise RJ45 (fournie-posée)', 'u', 85, 45, 10),
  ('Électricité', 'E09', 'Radiateur électrique à inertie 1 500 W', 'u', 690, 70, 10),
  ('Électricité', 'E10', 'VMC simple flux hygroréglable', 'u', 780, 60, 10),
  ('Électricité', 'E11', 'Mise à la terre (piquet et liaison)', 'forfait', 380, 35, 10),
  ('Électricité', 'E12', 'Diagnostic de l''installation électrique', 'forfait', 160, 0, 20),
  ('Électricité', 'E13', 'Interphone audio (fourni-posé)', 'u', 320, 60, 10),
  ('Électricité', 'E14', 'Main d''œuvre électricien', 'h', 58, 0, 10),
  ('Divers', 'D01', 'Évacuation des gravats et nettoyage', 'forfait', 95, 0, 10)
$$;

create or replace function public.charger_ouvrages_exemple()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_art text := app.exiger_gerant(); v_n integer;
begin
  insert into public.ouvrages (artisan_id, categorie, code, designation, unite, prix_unitaire_ht, part_fourniture_pct, tva_defaut, exemple)
  select v_art, e.categorie, e.code, e.designation, e.unite, e.prix, e.fourniture, e.tva, true from app.ouvrages_exemple() e
  on conflict (artisan_id, code) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ═════════════════════════ Droits d'exécution ═════════════════════════
revoke execute on function
  app.normaliser_sections(jsonb), app.calculer_devis(jsonb, numeric, jsonb, numeric), app.vendeur(text), app.acheteur(uuid),
  app.devis_document(uuid), app.facture_document(uuid), app.creer_facture_acompte(uuid),
  app.affecter(uuid, text, text[], date, date), app.ouvrages_exemple()
from public;

revoke execute on function
  public.creer_projet(text, jsonb, jsonb), public.enregistrer_qualification(uuid, jsonb),
  public.planifier_visite(uuid, text, timestamptz, timestamptz), public.terminer_visite(uuid, text),
  public.creer_brouillon_devis(uuid), public.enregistrer_brouillon(uuid, jsonb), public.envoyer_devis_travaux(uuid, text),
  public.marquer_devis_email(uuid, text), public.devis_document(uuid),
  public.signer_devis_travaux(text, text, text, jsonb), public.acompte_a_envoyer(text, text), public.marquer_acompte_envoye(text, text, text),
  public.planifier_chantier(uuid, date, date, text[], text), public.deplacer_affectation(uuid, text, text, date, date),
  public.retirer_affectation(uuid, text), public.demarrer_chantier(uuid), public.terminer_chantier(uuid, text, text),
  public.facture_document(uuid), public.marquer_facture_envoyee(uuid, text, boolean), public.marquer_facture_payee(uuid, boolean),
  public.chantier_detail(uuid), public.charger_ouvrages_exemple()
from public, anon;

grant execute on function
  public.creer_projet(text, jsonb, jsonb), public.enregistrer_qualification(uuid, jsonb),
  public.planifier_visite(uuid, text, timestamptz, timestamptz), public.terminer_visite(uuid, text),
  public.creer_brouillon_devis(uuid), public.enregistrer_brouillon(uuid, jsonb), public.envoyer_devis_travaux(uuid, text),
  public.marquer_devis_email(uuid, text), public.devis_document(uuid),
  public.planifier_chantier(uuid, date, date, text[], text), public.deplacer_affectation(uuid, text, text, date, date),
  public.retirer_affectation(uuid, text), public.demarrer_chantier(uuid), public.terminer_chantier(uuid, text, text),
  public.facture_document(uuid), public.marquer_facture_envoyee(uuid, text, boolean), public.marquer_facture_payee(uuid, boolean),
  public.chantier_detail(uuid), public.charger_ouvrages_exemple()
to authenticated;

-- Page publique (jeton) et serveur sans session (jeton + clé serveur)
grant execute on function
  public.signer_devis_travaux(text, text, text, jsonb), public.acompte_a_envoyer(text, text), public.marquer_acompte_envoye(text, text, text)
to anon, authenticated;
