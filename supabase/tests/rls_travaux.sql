-- Tests de sécurité (RLS) du mode travaux : bibliothèque, chantiers, affectations, photos (table et fichiers),
-- devis sans prix pour le technicien, administration de la démo.
-- Tout se passe dans un seul bloc qui se termine TOUJOURS par une exception : rien n'est conservé.
-- Résultat attendu : « TESTS TRAVAUX OK (n vérifications) ». Toute autre erreur indique la vérification en échec.
--
-- Lancer : coller ce fichier dans l'éditeur SQL Supabase (ou via l'outil execute_sql).

do $$
declare
  ua uuid := gen_random_uuid();  -- gérant entreprise A
  ub uuid := gen_random_uuid();  -- gérant entreprise B
  ut1 uuid := gen_random_uuid(); -- technicien 1 de A, affecté au chantier
  ut2 uuid := gen_random_uuid(); -- technicien 2 de A, non affecté
  v_dem uuid; v_dem2 uuid; v_ch uuid; v_ouv uuid;
  r jsonb;
  n integer;
  ok boolean;
  nb integer := 0;
begin
  -- ——— Données de test (en tant que propriétaire) ———
  insert into auth.users (instance_id, id, aud, role, email) values
    ('00000000-0000-0000-0000-000000000000', ua, 'authenticated', 'authenticated', 'tr-gerant-a@test.invalid'),
    ('00000000-0000-0000-0000-000000000000', ub, 'authenticated', 'authenticated', 'tr-gerant-b@test.invalid'),
    ('00000000-0000-0000-0000-000000000000', ut1, 'authenticated', 'authenticated', 'tr-tech-1@test.invalid'),
    ('00000000-0000-0000-0000-000000000000', ut2, 'authenticated', 'authenticated', 'tr-tech-2@test.invalid');
  insert into public.artisans (id, entreprise, metier) values
    ('ART-TTR-A', 'Travaux A (test)', 'travaux'), ('ART-TTR-B', 'Travaux B (test)', 'travaux');
  insert into public.techniciens (id, artisan_id, nom) values
    ('TTR-A-T1', 'ART-TTR-A', 'Tech Un'), ('TTR-A-T2', 'ART-TTR-A', 'Tech Deux'), ('TTR-B-T1', 'ART-TTR-B', 'Tech B');
  insert into public.membres (user_id, artisan_id, role, technicien_id) values
    (ua, 'ART-TTR-A', 'gerant', null), (ub, 'ART-TTR-B', 'gerant', null),
    (ut1, 'ART-TTR-A', 'technicien', 'TTR-A-T1'), (ut2, 'ART-TTR-A', 'technicien', 'TTR-A-T2');
  insert into public.ouvrages (artisan_id, code, designation, unite, prix_unitaire_ht, tva_defaut)
  values ('ART-TTR-A', 'P01', 'Mitigeur (A)', 'u', 180, 10) returning id into v_ouv;
  insert into public.ouvrages (artisan_id, code, designation, unite, prix_unitaire_ht, tva_defaut)
  values ('ART-TTR-B', 'P01', 'Mitigeur (B)', 'u', 999, 10);
  insert into public.demandes (reference, artisan_id, client_nom, message, type_demande, etape)
  values ('TTR-A-DEM1', 'ART-TTR-A', 'Client A', 'Rénovation salle de bain', 'devis', 'devis_signe') returning id into v_dem;
  insert into public.demandes (reference, artisan_id, client_nom, message, type_demande, etape)
  values ('TTR-A-DEM2', 'ART-TTR-A', 'Client A2', 'Autre projet', 'devis', 'devis_signe') returning id into v_dem2;
  insert into public.devis (artisan_id, demande_id, numero, statut, valide_jusqu, token_hash, metier, sections, lignes, total_ht, total_ttc)
  values ('ART-TTR-A', v_dem, 'DEV-TTR-1', 'signe', current_date + 30, 'hash-ttr-1', 'travaux',
          jsonb_build_array(jsonb_build_object('titre', 'Plomberie', 'lignes', jsonb_build_array(
            jsonb_build_object('designation', 'Mitigeur thermostatique', 'unite', 'u', 'quantite', 1, 'prix_unitaire_ht', 4321.5, 'tva', 10)))),
          jsonb_build_array(jsonb_build_object('section', 'Plomberie', 'designation', 'Mitigeur thermostatique', 'unite', 'u',
            'quantite', 1, 'prix_unitaire_ht', 4321.5, 'tva', 10, 'total_ht', 4321.5)),
          4321.5, 4753.65);
  insert into public.chantiers (artisan_id, demande_id, devis_id, titre, date_debut, date_fin)
  values ('ART-TTR-A', v_dem, (select id from public.devis where numero = 'DEV-TTR-1'), 'Chantier A', current_date, current_date + 2)
  returning id into v_ch;
  insert into public.chantier_techniciens (chantier_id, technicien_id, artisan_id, date_debut, date_fin)
  values (v_ch, 'TTR-A-T1', 'ART-TTR-A', current_date, current_date + 2);
  insert into public.photos (artisan_id, demande_id, chemin, categorie)
  values ('ART-TTR-A', v_dem, 'ART-TTR-A/' || v_dem || '/avant.jpg', 'demande'),
         ('ART-TTR-A', v_dem2, 'ART-TTR-A/' || v_dem2 || '/autre.jpg', 'demande');
  insert into storage.objects (bucket_id, name) values
    ('photos', 'ART-TTR-A/' || v_dem || '/avant.jpg'), ('photos', 'ART-TTR-A/' || v_dem2 || '/autre.jpg');

  -- ═════════ Gérant B : ne voit rien de A ═════════
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.ouvrages where artisan_id = 'ART-TTR-A';
  if n <> 0 then raise exception 'ÉCHEC B1 : B voit % ouvrages de A', n; end if; nb := nb + 1;
  select count(*) into n from public.chantiers where artisan_id = 'ART-TTR-A';
  if n <> 0 then raise exception 'ÉCHEC B2 : B voit les chantiers de A'; end if; nb := nb + 1;
  select count(*) into n from public.chantier_techniciens where artisan_id = 'ART-TTR-A';
  if n <> 0 then raise exception 'ÉCHEC B3 : B voit les affectations de A'; end if; nb := nb + 1;
  select count(*) into n from public.photos where artisan_id = 'ART-TTR-A';
  if n <> 0 then raise exception 'ÉCHEC B4 : B voit les photos de A'; end if; nb := nb + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos' and name like 'ART-TTR-A/%';
  if n <> 0 then raise exception 'ÉCHEC B5 : B lit les fichiers photo de A'; end if; nb := nb + 1;
  begin
    insert into storage.objects (bucket_id, name) values ('photos', 'ART-TTR-A/' || v_dem || '/intrus.jpg');
    raise exception 'ÉCHEC B6 : B dépose un fichier dans le dossier de A';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  begin
    insert into public.ouvrages (artisan_id, designation, prix_unitaire_ht) values ('ART-TTR-A', 'Intrus', 1);
    raise exception 'ÉCHEC B7 : B ajoute un ouvrage chez A';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  update public.ouvrages set prix_unitaire_ht = 1 where id = v_ouv;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC B8 : B modifie un prix de A'; end if; nb := nb + 1;
  begin
    perform public.planifier_chantier(v_dem2, current_date, current_date, array['TTR-B-T1']);
    raise exception 'ÉCHEC B9 : B planifie un projet de A';
  exception when no_data_found then nb := nb + 1;
  end;
  begin
    r := public.chantier_detail(v_ch);
    raise exception 'ÉCHEC B10 : B lit le détail d''un chantier de A';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;
  select count(*) into n from public.devis where artisan_id = 'ART-TTR-A';
  if n <> 0 then raise exception 'ÉCHEC B11 : B voit les devis de A'; end if; nb := nb + 1;

  -- ═════════ Technicien 1 (affecté) : voit son chantier, sans aucun prix ═════════
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.chantiers where id = v_ch;
  if n <> 1 then raise exception 'ÉCHEC T1 : le technicien affecté ne voit pas son chantier'; end if; nb := nb + 1;
  select count(*) into n from public.photos where demande_id = v_dem;
  if n <> 1 then raise exception 'ÉCHEC T2 : le technicien affecté ne voit pas les photos du projet'; end if; nb := nb + 1;
  select count(*) into n from public.photos where demande_id = v_dem2;
  if n <> 0 then raise exception 'ÉCHEC T3 : le technicien voit les photos d''un projet où il n''intervient pas'; end if; nb := nb + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos' and name like 'ART-TTR-A/' || v_dem || '/%';
  if n <> 1 then raise exception 'ÉCHEC T4 : le technicien affecté ne lit pas le fichier photo'; end if; nb := nb + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos' and name like 'ART-TTR-A/' || v_dem2 || '/%';
  if n <> 0 then raise exception 'ÉCHEC T5 : le technicien lit le fichier d''un autre projet'; end if; nb := nb + 1;
  select count(*) into n from public.devis;
  if n <> 0 then raise exception 'ÉCHEC T6 : le technicien lit la table des devis (prix)'; end if; nb := nb + 1;
  r := public.chantier_detail(v_ch);
  if r::text not like '%Mitigeur thermostatique%' then raise exception 'ÉCHEC T7 : prestations absentes du détail : %', left(r::text, 300); end if; nb := nb + 1;
  if r::text ~ '4321|4753|prix_unitaire|total_ht|total_ttc' then raise exception 'ÉCHEC T8 : un prix apparaît dans la vue technicien : %', left(r::text, 300); end if; nb := nb + 1;
  select count(*) into n from public.ouvrages where artisan_id = 'ART-TTR-A';
  if n <> 1 then raise exception 'ÉCHEC T9 : la bibliothèque devrait être lisible par l''équipe'; end if; nb := nb + 1;
  begin
    insert into public.ouvrages (artisan_id, designation, prix_unitaire_ht) values ('ART-TTR-A', 'Par le technicien', 1);
    raise exception 'ÉCHEC T10 : un technicien ajoute un ouvrage';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  begin
    insert into public.chantiers (artisan_id, demande_id, titre, date_debut, date_fin) values ('ART-TTR-A', v_dem2, 'x', current_date, current_date);
    raise exception 'ÉCHEC T11 : écriture directe dans chantiers';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  begin
    perform public.planifier_chantier(v_dem2, current_date, current_date, array['TTR-A-T1']);
    raise exception 'ÉCHEC T12 : un technicien planifie un chantier';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;
  insert into public.photos (artisan_id, demande_id, chemin, categorie)
  values ('ART-TTR-A', v_dem, 'ART-TTR-A/' || v_dem || '/pendant.jpg', 'fin_chantier');
  nb := nb + 1;  -- T13 : le technicien affecté ajoute une photo à son chantier
  begin
    insert into public.photos (artisan_id, demande_id, chemin, categorie)
    values ('ART-TTR-A', v_dem2, 'ART-TTR-A/' || v_dem2 || '/x.jpg', 'fin_chantier');
    raise exception 'ÉCHEC T14 : photo ajoutée sur un projet où il n''intervient pas';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  delete from public.photos where demande_id = v_dem;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ÉCHEC T15 : un technicien supprime des photos'; end if; nb := nb + 1;

  -- ═════════ Technicien 2 (non affecté) : ne voit rien ═════════
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.chantiers;
  if n <> 0 then raise exception 'ÉCHEC U1 : un technicien non affecté voit des chantiers'; end if; nb := nb + 1;
  select count(*) into n from public.photos;
  if n <> 0 then raise exception 'ÉCHEC U2 : un technicien non affecté voit des photos'; end if; nb := nb + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos';
  if n <> 0 then raise exception 'ÉCHEC U3 : un technicien non affecté lit des fichiers photo'; end if; nb := nb + 1;
  begin
    r := public.chantier_detail(v_ch);
    raise exception 'ÉCHEC U4 : un technicien non affecté lit le détail du chantier';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;

  -- ═════════ Gérant A : voit tout chez lui ; administration de la démo refusée ═════════
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.photos where artisan_id = 'ART-TTR-A';
  if n <> 3 then raise exception 'ÉCHEC G1 : le gérant voit % photos au lieu de 3', n; end if; nb := nb + 1;
  select count(*) into n from storage.objects where bucket_id = 'photos' and name like 'ART-TTR-A/%';
  if n <> 2 then raise exception 'ÉCHEC G2 : le gérant lit % fichiers au lieu de 2', n; end if; nb := nb + 1;
  select count(*) into n from public.ouvrages;
  if n <> 1 then raise exception 'ÉCHEC G3 : le gérant voit % ouvrages (seulement les siens attendus)', n; end if; nb := nb + 1;
  select count(*) into n from public.demo_acces;
  if n <> 0 then raise exception 'ÉCHEC G4 : un non-administrateur lit le mot de passe de démo'; end if; nb := nb + 1;
  select count(*) into n from public.administrateurs;
  if n <> 0 then raise exception 'ÉCHEC G5 : un non-administrateur lit la liste des administrateurs'; end if; nb := nb + 1;
  begin
    perform public.reinitialiser_demo('Mot-de-passe-test-123');
    raise exception 'ÉCHEC G6 : un non-administrateur réinitialise la démo';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;
  begin
    perform public.admin_basculer('demo');
    raise exception 'ÉCHEC G7 : un non-administrateur bascule sur la démo';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;
  begin
    perform public.creer_entreprise('Intrus', 'travaux', 'plomberie', 'intrus@test.invalid', 'Mot-de-passe-123');
    raise exception 'ÉCHEC G8 : un non-administrateur crée une entreprise';
  exception when others then
    if sqlerrm like 'ÉCHEC%' then raise; end if; nb := nb + 1;
  end;

  -- ═════════ Visiteur anonyme : aucun accès direct ═════════
  reset role;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  begin
    select count(*) into n from public.ouvrages;
    raise exception 'ÉCHEC V1 : un anonyme lit la bibliothèque';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  begin
    select count(*) into n from public.photos;
    raise exception 'ÉCHEC V2 : un anonyme lit les photos';
  exception when insufficient_privilege then nb := nb + 1;
  end;
  select count(*) into n from storage.objects where bucket_id = 'photos';
  if n <> 0 then raise exception 'ÉCHEC V3 : un anonyme lit des fichiers photo'; end if; nb := nb + 1;

  reset role;
  raise exception 'TESTS TRAVAUX OK (% vérifications)', nb;
end $$;
