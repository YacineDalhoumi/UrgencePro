import "server-only";
import { createAuthClient } from "./supabase/server";
import { envoyerDocument, type IssueEnvoi } from "./envoi";
import type { Document } from "./pdf";

/** Envoie (ou renvoie) une facture au client avec la session de l'utilisateur, puis l'enregistre comme émise. */
export async function envoyerFacture(factureId: string, base: string): Promise<IssueEnvoi & { demandeId?: string }> {
  const db = await createAuthClient();
  const { data, error } = await db.rpc("facture_document", { p_facture_id: factureId });
  if (error || !data) return { ok: false, code: "base", message: error?.message ?? "Facture introuvable." };
  const doc = data as Document;
  const { data: f } = await db.from("factures").select("artisan_id, demande_id, type").eq("id", factureId).maybeSingle();
  if (!f) return { ok: false, code: "base", message: "Facture introuvable." };
  const r = await envoyerDocument(doc, {
    base,
    artisanId: f.artisan_id,
    demandeId: f.demande_id,
    reference: doc.reference,
    lienAvis: f.type === "solde" ? (doc.vendeur.lien_avis_google ?? null) : null,
  });
  if (r.ok) await db.rpc("marquer_facture_envoyee", { p_facture_id: factureId, p_destinataire: r.destinataire ?? "", p_succes: true });
  return { ...r, demandeId: f.demande_id };
}
