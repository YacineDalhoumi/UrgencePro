import { after, NextResponse } from "next/server";
import { jetonValide } from "@/lib/jeton";
import { planifierApresSignature } from "@/lib/cycle";
import { lireJson, origine } from "@/lib/api";
import { createAnonClient } from "@/lib/supabase/server";
import { cleServeur } from "@/lib/env";
import { envoyerDocument } from "@/lib/envoi";
import type { Document } from "@/lib/pdf";
import { verifierLimite } from "@/lib/agent/rate-limit";

// La planification (agent planning puis confirmation au client) se poursuit après la réponse.
export const maxDuration = 120;

/**
 * POST /api/devis/planifier — appelé par la page publique juste après la signature.
 * Le client n'attend pas : la réponse part tout de suite, la suite continue en arrière-plan :
 * planification automatique (urgence) ou envoi de la facture d'acompte (travaux).
 * Sans effet si le devis n'est pas signé ou si la demande est déjà planifiée (contrôlé en base).
 */
export async function POST(request: Request) {
  const corps = (await lireJson(request)) as { jeton?: unknown } | null;
  const jeton = typeof corps?.jeton === "string" ? corps.jeton : "";
  if (!jetonValide(jeton)) return NextResponse.json({ ok: false }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
  if (!verifierLimite(`planifier:${ip}`, 5).autorise) return NextResponse.json({ ok: false }, { status: 429 });

  const base = origine(request);
  after(async () => {
    try {
      // Mode travaux : la facture d'acompte part au client ; le chantier sera planifié par le gérant
      const db = createAnonClient();
      const cle = cleServeur();
      const { data: acompte } = await db.rpc("acompte_a_envoyer", { p_token: jeton, p_cle: cle });
      const a = acompte as { metier: string; artisan_id: string; demande_id: string; facture_statut: string | null; document: Document | null } | null;
      if (a?.metier === "travaux") {
        if (a.document && a.facture_statut !== "emise") {
          const r = await envoyerDocument(a.document, { base, artisanId: a.artisan_id, demandeId: a.demande_id, reference: a.document.reference });
          if (r.ok) await db.rpc("marquer_acompte_envoye", { p_token: jeton, p_cle: cle, p_destinataire: r.destinataire ?? "" });
          console.log(`[signature] facture d'acompte ${r.ok ? "envoyée" : `non envoyée : ${r.message}`}`);
        }
        return;
      }
      const issue = await planifierApresSignature(jeton);
      console.log(`[planification] ${issue.statut}${"raison" in issue ? ` : ${issue.raison}` : ""}`);
    } catch (e) {
      console.error("[planification] échec :", (e as Error).message);
    }
  });
  return NextResponse.json({ ok: true }, { status: 202 });
}
