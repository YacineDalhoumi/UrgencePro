-- Mode « travaux » — 6. PDF du devis pour le client, autorisé par son lien personnel (jeton).
create or replace function public.devis_document_public(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from public.devis
  where token_hash = app.empreinte(p_token) and statut in ('envoye', 'signe', 'refuse', 'expire');
  if v_id is null then return null; end if;
  return app.devis_document(v_id);
end $$;
revoke execute on function public.devis_document_public(text) from public;
grant execute on function public.devis_document_public(text) to anon, authenticated;
