import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { envoyerFacture } from "@/lib/factures-envoi";
import { erreurApi, lireJson, origine } from "@/lib/api";
import type { ApiReponse } from "@/lib/agent/types";

export const maxDuration = 70;

const Schema = z.object({ constat: z.string().trim().min(3, "Décrivez le constat.").max(4000), reserves: z.string().trim().max(2000).default("") });

/**
 * POST /api/chantiers/:id/terminer — « Chantier terminé » (technicien du chantier ou gérant) :
 * compte rendu, facture de solde calculée en base (total signé − acompte), envoyée avec la demande d'avis.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/chantiers/[id]/terminer">) {
  const user = await getCurrentUser();
  if (!user?.role) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  const p = Schema.safeParse(await lireJson(request));
  if (!p.success) return erreurApi("validation", p.error.issues[0].message);
  const { id } = await ctx.params;
  const db = await createAuthClient();
  const { data, error } = await db.rpc("terminer_chantier", { p_chantier_id: id, p_constat: p.data.constat, p_reserves: p.data.reserves });
  if (error || !data) return erreurApi("base", error?.message ?? "Clôture impossible.");
  const t = data as { facture_id: string; facture_statut: string; demande_id: string };
  if (t.facture_statut !== "emise") {
    const r = await envoyerFacture(t.facture_id, origine(request), { artisanId: user.artisanId ?? "", demandeId: t.demande_id });
    if (!r.ok) return erreurApi(r.code, `Chantier terminé et facture créée, mais l’email n’est pas parti : ${r.message}`, { demandeId: t.demande_id });
  }
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: t.demande_id });
}
