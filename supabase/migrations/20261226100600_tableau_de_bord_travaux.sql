-- Mode « travaux » — 7. Indicateurs du tableau de bord (même page que l'existant, blocs propres au métier).

create or replace function app.indicateurs_travaux(p_art text, p_debut timestamptz, p_fin timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  with env as (
    select count(*) as nb, count(*) filter (where statut = 'signe') as signes
    from public.devis where artisan_id = p_art and metier = 'travaux' and envoye_at >= p_debut and envoye_at < p_fin
  ), sig as (
    select count(*) as nb, coalesce(sum(total_ttc), 0) as ca, avg(total_ttc) as moyen
    from public.devis where artisan_id = p_art and metier = 'travaux' and statut = 'signe' and signe_at >= p_debut and signe_at < p_fin
  ), fac as (
    select coalesce(sum(total_ttc), 0) as ca from public.factures
    where artisan_id = p_art and statut = 'emise' and emise_at >= p_debut and emise_at < p_fin
  ), aco as (
    select coalesce(sum(total_ttc), 0) as montant from public.factures
    where artisan_id = p_art and type = 'acompte' and paye_at >= p_debut and paye_at < p_fin
  )
  select jsonb_build_object(
    'devis_envoyes', env.nb, 'devis_signes', sig.nb,
    'taux_signature', case when env.nb > 0 then round(100.0 * env.signes / env.nb, 1) end,
    'montant_moyen_signe', round(sig.moyen, 2), 'ca_signe', sig.ca, 'ca_facture', fac.ca, 'acomptes_encaisses', aco.montant)
  from env, sig, fac, aco
$$;

create or replace function public.tableau_de_bord_travaux(p_debut date, p_fin date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_art text := app.exiger_gerant();
  v_debut timestamptz := p_debut::timestamp at time zone 'Europe/Paris';
  v_fin timestamptz := p_fin::timestamp at time zone 'Europe/Paris';
  v_prec timestamptz := (p_debut - (p_fin - p_debut))::timestamp at time zone 'Europe/Paris';
  v_jour date := (now() at time zone 'Europe/Paris')::date;
  v_lundi date := (now() at time zone 'Europe/Paris')::date - (extract(isodow from (now() at time zone 'Europe/Paris'))::int - 1);
begin
  if p_debut is null or p_fin is null or p_fin <= p_debut or p_fin - p_debut > 400 then
    raise exception 'Période invalide.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'actuel', app.indicateurs_travaux(v_art, v_debut, v_fin),
    'precedent', app.indicateurs_travaux(v_art, v_prec, v_debut),

    -- Reste à facturer : devis signés dont la facture de solde n'est pas encore émise
    'reste_a_facturer', (
      select coalesce(sum(d.total_ttc - coalesce((select sum(f.total_ttc) from public.factures f
                                                   where f.devis_id = d.id and f.statut = 'emise'), 0)), 0)
      from public.devis d
      where d.artisan_id = v_art and d.metier = 'travaux' and d.statut = 'signe'
        and not exists (select 1 from public.factures f where f.devis_id = d.id and f.type = 'solde' and f.statut = 'emise')
    ),
    'chantiers_en_cours', (select count(*) from public.chantiers c where c.artisan_id = v_art
                           and (c.statut = 'en_cours' or (c.statut = 'planifie' and v_jour between c.date_debut and c.date_fin))),
    'chantiers_a_venir', (select count(*) from public.chantiers c where c.artisan_id = v_art and c.statut = 'planifie' and c.date_debut > v_jour),

    -- Charge de chaque technicien sur 4 semaines (jours de chantier affectés, lundi → dimanche)
    'charge', (
      select coalesce(jsonb_agg(jsonb_build_object('technicien_id', t.id, 'nom', t.nom, 'couleur', t.couleur,
               'semaines', (select jsonb_agg(jsonb_build_object('debut', s.debut,
                  'jours', coalesce((select sum(greatest(0, least(ct.date_fin, s.debut + 6) - greatest(ct.date_debut, s.debut) + 1))
                                     from public.chantier_techniciens ct join public.chantiers c on c.id = ct.chantier_id
                                     where ct.technicien_id = t.id and c.statut <> 'annule'
                                       and ct.date_debut <= s.debut + 6 and ct.date_fin >= s.debut), 0)) order by s.debut)
                            from (select v_lundi + 7 * g as debut from generate_series(0, 3) g) s))
             order by t.nom), '[]'::jsonb)
      from public.techniciens t where t.artisan_id = v_art
    ),

    'a_traiter', jsonb_build_object(
      'devis_sans_reponse', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', d.demande_id, 'numero', d.numero, 'client', dem.client_nom,
                 'total_ttc', d.total_ttc, 'envoye_at', d.envoye_at) order by d.envoye_at), '[]'::jsonb)
        from public.devis d join public.demandes dem on dem.id = d.demande_id
        where d.artisan_id = v_art and d.metier = 'travaux' and d.statut = 'envoye'
          and d.envoye_at < now() - interval '5 days' and d.valide_jusqu > now()),
      'visites_a_planifier', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', dem.id, 'reference', dem.reference, 'client', dem.client_nom,
                 'type_travaux', dem.type_travaux) order by dem.created_at), '[]'::jsonb)
        from public.demandes dem
        where dem.artisan_id = v_art and dem.type_demande = 'travaux' and dem.etape = 'nouvelle'
          and coalesce((dem.qualification ->> 'visite_recommandee')::boolean, false)
          and not exists (select 1 from public.interventions i where i.demande_id = dem.id and i.nature = 'visite' and i.statut <> 'annulee')),
      'devis_a_envoyer', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', dem.id, 'reference', dem.reference, 'client', dem.client_nom,
                 'type_travaux', dem.type_travaux) order by dem.updated_at), '[]'::jsonb)
        from public.demandes dem where dem.artisan_id = v_art and dem.etape = 'devis_en_preparation'),
      'chantiers_a_planifier', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', dem.id, 'reference', dem.reference, 'client', dem.client_nom,
                 'type_travaux', dem.type_travaux) order by dem.updated_at), '[]'::jsonb)
        from public.demandes dem where dem.artisan_id = v_art and dem.type_demande = 'travaux' and dem.etape = 'devis_signe'),
      'chantiers_a_facturer', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', c.demande_id, 'titre', c.titre, 'termine_at', c.termine_at) order by c.termine_at), '[]'::jsonb)
        from public.chantiers c
        where c.artisan_id = v_art and c.statut = 'termine'
          and not exists (select 1 from public.factures f where f.chantier_id = c.id and f.type = 'solde' and f.statut = 'emise')),
      'chantiers_du_jour', (
        select coalesce(jsonb_agg(jsonb_build_object('demande_id', c.demande_id, 'titre', c.titre, 'adresse', c.adresse,
                 'equipe', (select string_agg(t.nom, ', ' order by t.nom) from public.chantier_techniciens ct
                            join public.techniciens t on t.id = ct.technicien_id
                            where ct.chantier_id = c.id and v_jour between ct.date_debut and ct.date_fin)) order by c.titre), '[]'::jsonb)
        from public.chantiers c
        where c.artisan_id = v_art and c.statut in ('planifie', 'en_cours') and v_jour between c.date_debut and c.date_fin)
    )
  );
end $$;

revoke execute on function app.indicateurs_travaux(text, timestamptz, timestamptz) from public;
revoke execute on function public.tableau_de_bord_travaux(date, date) from public, anon;
grant execute on function public.tableau_de_bord_travaux(date, date) to authenticated;
