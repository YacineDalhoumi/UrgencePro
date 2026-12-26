import "server-only";
import { createAuthClient } from "./supabase/server";
import { envoyerDocument, type IssueEnvoi } from "./envoi";
import type { Document } from "./pdf";

/** Envoie (ou renvoie) une facture au client avec la session de l'utilisateur, puis l'enregistre comme émise. */
// Le technicien qui termine son chantier envoie la facture de solde : il n'a pas accès à la table des factures,
// tout passe par les fonctions facture_document et marquer_facture_envoyee (qui l'autorisent pour son chantier).
export async function envoyerFacture(factureId: string, base: string, ctx: { artisanId: string; demandeId: string }): Promise<IssueEnvoi & { demandeId?: string }> {
  const db = await createAuthClient();
  const { data, error } = await db.rpc("facture_document", { p_facture_id: factureId });
  if (error || !data) return { ok: false, code: "base", message: error?.message ?? "Facture introuvable." };
  const doc = data as Document;
  const r = await envoyerDocument(doc, {
    base,
    artisanId: ctx.artisanId,
    demandeId: ctx.demandeId,
    reference: doc.reference,
    lienAvis: doc.type_facture === "solde" ? (doc.vendeur.lien_avis_google ?? null) : null,
  });
  if (r.ok) {
    const { error: e } = await db.rpc("marquer_facture_envoyee", { p_facture_id: factureId, p_destinataire: r.destinataire ?? "", p_succes: true });
    if (e) return { ok: false, code: "base", message: `Email envoyé, mais la facture n’a pas pu être enregistrée comme émise : ${e.message}` };
  }
  return { ...r, demandeId: ctx.demandeId };
}
