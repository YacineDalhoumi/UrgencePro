import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { nouveauJeton } from "@/lib/jeton";
import { envoyerDocument } from "@/lib/envoi";
import { erreurApi, origine } from "@/lib/api";
import type { Document } from "@/lib/pdf";
import type { ApiReponse } from "@/lib/agent/types";

export const maxDuration = 70;

/**
 * POST /api/devis/:id/envoyer — validation humaine du devis travaux puis envoi au client :
 * nouveau lien de signature, PDF produit par l'application, email envoyé par n8n.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/devis/[id]/envoyer">) {
  const user = await getCurrentUser();
  if (!user) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  if (user.role !== "gerant") return erreurApi("compte_non_active", "Seul le gérant envoie un devis.");
  const { id } = await ctx.params;
  const db = await createAuthClient();
  const { jeton, empreinte } = nouveauJeton();
  const { data: envoi, error } = await db.rpc("envoyer_devis_travaux", { p_devis_id: id, p_token_hash: empreinte });
  if (error || !envoi) return erreurApi("base", error?.message ?? "Envoi impossible.");
  const e = envoi as { demande_id: string; reference: string; artisan_id: string };
  const { data: doc } = await db.rpc("devis_document", { p_devis_id: id });
  const base = origine(request);
  const r = await envoyerDocument(doc as Document, { base, artisanId: e.artisan_id, demandeId: e.demande_id, reference: e.reference, lienSignature: `${base}/devis/${jeton}` });
  if (!r.ok) {
    console.error(`[devis] email non envoyé pour ${id} : ${r.message}`);
    return erreurApi(r.code, `Le devis est validé, mais l’email n’est pas parti : ${r.message} Vous pouvez le renvoyer depuis le devis.`, { demandeId: e.demande_id });
  }
  await db.rpc("marquer_devis_email", { p_devis_id: id, p_destinataire: r.destinataire ?? "" });
  // Entreprise de démonstration : le présentateur ouvre lui-même le devis comme le client
  const demo = e.artisan_id.startsWith("ART-DEMO");
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: e.demande_id, ...(demo ? { jetonDemo: jeton } : {}) });
}
