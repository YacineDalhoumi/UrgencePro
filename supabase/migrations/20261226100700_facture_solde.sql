-- Mode « travaux » — 8. La facture de solde devient une fonction interne réutilisable
-- (fin de chantier et données de démonstration calculent exactement de la même façon).

create or replace function app.creer_facture_solde(p_chantier_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ch record; v_dv record; v_ac record; v_calc jsonb; v_lignes jsonb; v_vent jsonb := '[]'::jsonb;
  v record; v_base numeric; v_tva numeric; v_ab numeric; v_at numeric; v_id uuid;
begin
  select * into v_ch from public.chantiers where id = p_chantier_id;
  select id into v_id from public.factures where devis_id = v_ch.devis_id and type = 'solde';
  if v_id is not null then return v_id; end if;
  select * into v_dv from public.devis where id = v_ch.devis_id;
  if not found then raise exception 'Aucun devis signé pour ce chantier.' using errcode = 'P0001'; end if;
  v_calc := app.calculer_devis(v_dv.sections, v_dv.remise_ht, v_dv.options_choisies, 0);
  select * into v_ac from public.factures where devis_id = v_dv.id and type = 'acompte';
  v_lignes := v_calc -> 'lignes';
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
  values (v_ch.artisan_id, v_ch.demande_id, v_dv.id, v_ch.id, app.prochain_numero(v_ch.artisan_id, 'facture'), 'solde', 'en_preparation',
    v_lignes, v_vent,
    (select sum((x ->> 'base_ht')::numeric) from jsonb_array_elements(v_vent) x), v_dv.tva_taux,
    (select sum((x ->> 'montant_tva')::numeric) from jsonb_array_elements(v_vent) x),
    (select sum((x ->> 'base_ht')::numeric + (x ->> 'montant_tva')::numeric) from jsonb_array_elements(v_vent) x),
    coalesce(v_ac.total_ttc, 0), coalesce(v_dv.conditions, 'Paiement à réception de facture.'),
    app.vendeur(v_ch.artisan_id), app.acheteur(v_ch.demande_id), current_date + 30)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function app.creer_facture_solde(uuid) from public;

create or replace function public.terminer_chantier(p_chantier_id uuid, p_constat text, p_reserves text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_art text := app.entreprise_courante();
  v_ch record; v_id uuid; v_f record;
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
  v_id := app.creer_facture_solde(p_chantier_id);
  select * into v_f from public.factures where id = v_id;
  perform app.changer_etape(v_ch.demande_id, 'terminee', coalesce(app.role_courant(), 'systeme'));
  return jsonb_build_object('facture_id', v_f.id, 'numero_facture', v_f.numero, 'facture_statut', v_f.statut,
    'demande_id', v_ch.demande_id, 'document', app.facture_document(v_f.id));
end $$;
