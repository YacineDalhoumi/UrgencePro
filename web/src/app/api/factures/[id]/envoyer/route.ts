import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { envoyerFacture } from "@/lib/factures-envoi";
import { erreurApi, origine } from "@/lib/api";
import type { ApiReponse } from "@/lib/agent/types";

export const maxDuration = 70;

/** POST /api/factures/:id/envoyer — (r)envoi d'une facture au client (PDF + email). */
export async function POST(request: Request, ctx: RouteContext<"/api/factures/[id]/envoyer">) {
  const user = await getCurrentUser();
  if (!user?.role) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  const { id } = await ctx.params;
  const r = await envoyerFacture(id, origine(request));
  if (!r.ok) return erreurApi(r.code, r.message);
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: r.demandeId ?? "" });
}
