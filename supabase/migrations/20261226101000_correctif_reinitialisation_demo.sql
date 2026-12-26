-- Correctif : « Réinitialiser la démo » échouait depuis l'application avec « DELETE requires a WHERE clause ».
-- Les requêtes de l'API Supabase chargent l'extension pg-safeupdate, qui refuse tout DELETE / UPDATE sans WHERE,
-- y compris sur une table temporaire. Seule instruction concernée dans toute la base : la renumérotation des
-- factures de démonstration. On ajoute « where true », sans rien changer d'autre.
do $$
declare v_def text;
begin
  select pg_get_functiondef('app.creer_donnees_demo()'::regprocedure) into v_def;
  if position('delete from pg_temp.demo_renum;' in v_def) > 0 then
    execute replace(v_def, 'delete from pg_temp.demo_renum;', 'delete from pg_temp.demo_renum where true;');
  end if;
end $$;
