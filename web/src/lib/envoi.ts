import "server-only";
import { mockMode } from "./env";
import { appelerAgent, type PayloadN8n } from "./agent/n8n";
import { appelerAgentSimule } from "./agent/mock";
import { genererPdf, nomPdf, type Document } from "./pdf";
import { eur } from "./format";
import type { CodeErreur } from "./agent/types";

export type IssueEnvoi = { ok: true; destinataire: string | null } | { ok: false; code: CodeErreur; message: string };

const TYPE: Record<string, "devis" | "facture_acompte" | "facture_solde"> = { devis: "devis", acompte: "facture_acompte", solde: "facture_solde", facture: "facture_solde" };

function textes(doc: Document, lien: string | null): { objet: string; message: string } {
  const ent = doc.vendeur.raison_sociale ?? "";
  const bonjour = `Bonjour${doc.acheteur.nom ? ` ${doc.acheteur.nom}` : ""},`;
  if (doc.type === "devis") {
    return {
      objet: `Votre devis ${doc.numero} — ${ent}`,
      message: `${bonjour}\n\nVeuillez trouver ci-joint notre devis n° ${doc.numero}${doc.objet ? ` (${doc.objet})` : ""}, d'un montant de ${eur(doc.total_ttc)} TTC.\n\n${lien ? "Vous pouvez le consulter, choisir les options proposées et le signer en ligne avec le bouton ci-dessous." : ""}\n\nNous restons à votre disposition pour toute question.\n\nCordialement,\n${ent}`,
    };
  }
  if (doc.type_facture === "acompte") {
    return {
      objet: `Votre facture d'acompte ${doc.numero} — ${ent}`,
      message: `${bonjour}\n\nMerci pour la signature du devis ${doc.devis_numero ?? ""}. Veuillez trouver ci-joint la facture d'acompte n° ${doc.numero} d'un montant de ${eur(doc.total_ttc)} TTC.\n\nNous revenons vers vous très vite pour fixer les dates du chantier.\n\nCordialement,\n${ent}`,
    };
  }
  return {
    objet: `Votre facture ${doc.numero} — ${ent}`,
    message: `${bonjour}\n\nLe chantier est terminé : merci pour votre confiance. Veuillez trouver ci-joint la facture n° ${doc.numero}, d'un montant restant à régler de ${eur(doc.total_ttc)} TTC (acompte déjà déduit).\n\nCordialement,\n${ent}`,
  };
}

/**
 * Produit le PDF du document puis le confie à n8n (type « envoi_document ») qui l'envoie par email.
 * En mode démo de n8n, l'email part vers l'adresse de test.
 */
export async function envoyerDocument(
  doc: Document,
  p: { base: string; artisanId: string; demandeId: string; reference?: string | null; lienSignature?: string | null; lienAvis?: string | null },
): Promise<IssueEnvoi> {
  if (!doc.acheteur.email) return { ok: false, code: "validation", message: "Le client n'a pas d'adresse email." };
  const octets = await genererPdf(doc, p.base);
  const { objet, message } = textes(doc, p.lienSignature ?? null);
  const payload: PayloadN8n = {
    message: objet,
    type_demande: "envoi_document",
    artisan_id: p.artisanId,
    reference: p.reference ?? undefined,
    demande_id: p.demandeId,
    client: { nom: doc.acheteur.nom ?? "", email: doc.acheteur.email ?? "", telephone: doc.acheteur.telephone ?? "", adresse: doc.acheteur.adresse_intervention ?? "" },
    document: {
      type: doc.type === "devis" ? "devis" : TYPE[doc.type_facture ?? "facture"],
      numero: doc.numero,
      objet_email: objet,
      message,
      lien_signature: p.lienSignature ?? null,
      lien_avis: p.lienAvis ?? null,
      pdf_nom: nomPdf(doc),
      pdf_base64: Buffer.from(octets).toString("base64"),
    },
  };
  const res = mockMode() ? await appelerAgentSimule(payload) : await appelerAgent(payload);
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  const actions = (res.data.actions ?? {}) as { email_envoye?: boolean; email_destinataire?: string | null };
  if (!res.data.success || actions.email_envoye === false) return { ok: false, code: "erreur_workflow", message: "L'email n'a pas pu être envoyé par n8n." };
  return { ok: true, destinataire: actions.email_destinataire ?? doc.acheteur.email ?? null };
}
