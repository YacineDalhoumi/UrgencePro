-- Mode « travaux » — 4. Règles d'accès des nouvelles tables et des photos.
-- Même principe que l'existant : une entreprise ne voit jamais les données d'une autre ;
-- un technicien ne voit que ce qui concerne ses chantiers et ses interventions.

-- Conversion sans erreur d'un nom de dossier en identifiant
create or replace function app.uuid_ou_null(p text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p ~ '^[0-9a-fA-F-]{36}$' then p::uuid end
$$;
revoke execute on function app.uuid_ou_null(text) from public;
grant execute on function app.uuid_ou_null(text) to authenticated;

-- Le technicien connecté est-il affecté à ce chantier ?
create or replace function app.technicien_sur_chantier(p_chantier_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chantier_techniciens ct
    where ct.chantier_id = p_chantier_id
      and ct.technicien_id = app.technicien_courant()
      and ct.artisan_id = app.entreprise_courante()
  )
$$;

-- Étendu : le technicien voit aussi les projets des chantiers auxquels il est affecté
create or replace function app.technicien_sur_demande(p_demande_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.interventions i
    where i.demande_id = p_demande_id
      and i.technicien_id = app.technicien_courant()
      and i.artisan_id = app.entreprise_courante()
  ) or exists (
    select 1 from public.chantiers c
    join public.chantier_techniciens ct on ct.chantier_id = c.id
    where c.demande_id = p_demande_id
      and ct.technicien_id = app.technicien_courant()
      and c.artisan_id = app.entreprise_courante()
  )
$$;
revoke execute on function app.technicien_sur_chantier(uuid) from public;
grant execute on function app.technicien_sur_chantier(uuid) to authenticated;

-- ——— ouvrages : lus par l'équipe, gérés par le gérant ———
create policy ouvrages_lecture on public.ouvrages for select to authenticated
  using (artisan_id = app.entreprise_courante());
create policy ouvrages_ajout on public.ouvrages for insert to authenticated
  with check (artisan_id = app.entreprise_courante() and app.est_gerant());
create policy ouvrages_modification on public.ouvrages for update to authenticated
  using (artisan_id = app.entreprise_courante() and app.est_gerant())
  with check (artisan_id = app.entreprise_courante());
create policy ouvrages_suppression on public.ouvrages for delete to authenticated
  using (artisan_id = app.entreprise_courante() and app.est_gerant());

-- ——— chantiers et affectations : écrits par des fonctions contrôlées, lus par le gérant et l'équipe affectée ———
create policy chantiers_lecture on public.chantiers for select to authenticated
  using (artisan_id = app.entreprise_courante() and (app.est_gerant() or app.technicien_sur_chantier(id)));
create policy chantier_techniciens_lecture on public.chantier_techniciens for select to authenticated
  using (artisan_id = app.entreprise_courante() and (app.est_gerant() or app.technicien_sur_chantier(chantier_id)));

-- ——— photos : l'entreprise seulement ; un technicien, celles des projets sur lesquels il intervient ———
create policy photos_lecture on public.photos for select to authenticated
  using (artisan_id = app.entreprise_courante() and (app.est_gerant() or app.technicien_sur_demande(demande_id)));
create policy photos_ajout on public.photos for insert to authenticated
  with check (
    artisan_id = app.entreprise_courante()
    and chemin like artisan_id || '/' || demande_id::text || '/%'
    and exists (select 1 from public.demandes d where d.id = demande_id and d.artisan_id = app.entreprise_courante())
    and (app.est_gerant() or app.technicien_sur_demande(demande_id))
  );
create policy photos_suppression on public.photos for delete to authenticated
  using (artisan_id = app.entreprise_courante() and app.est_gerant());

-- ——— administrateurs : chacun ne voit que sa propre ligne ———
create policy administrateurs_lecture on public.administrateurs for select to authenticated
  using (user_id = auth.uid());

-- Aucun accès anonyme direct aux nouvelles tables
revoke all on public.ouvrages, public.chantiers, public.chantier_techniciens, public.photos, public.administrateurs from anon;
-- Écritures directes réservées à ce que les règles autorisent ; chantiers et affectations : uniquement par fonctions
revoke insert, update, delete on public.chantiers, public.chantier_techniciens, public.administrateurs from authenticated;

-- ——— Fichiers des photos (stockage privé) : dossier de l'entreprise uniquement ———
-- Chemin : photos/<artisan_id>/<demande_id>/<fichier>
create policy photos_fichiers_lecture on storage.objects for select to authenticated
  using (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = app.entreprise_courante()
    and (app.est_gerant() or app.technicien_sur_demande(app.uuid_ou_null((storage.foldername(name))[2])))
  );
create policy photos_fichiers_ajout on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = app.entreprise_courante()
    and exists (select 1 from public.demandes d
                where d.id::text = (storage.foldername(name))[2] and d.artisan_id = app.entreprise_courante())
    and (app.est_gerant() or app.technicien_sur_demande(app.uuid_ou_null((storage.foldername(name))[2])))
  );
create policy photos_fichiers_suppression on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = app.entreprise_courante() and app.est_gerant());
