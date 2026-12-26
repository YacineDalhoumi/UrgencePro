import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { rateLimitPerMinute } from "@/lib/env";
import { verifierLimite } from "@/lib/agent/rate-limit";
import { preparerBrouillon } from "@/lib/travaux";
import { erreurApi } from "@/lib/api";
import type { ApiReponse } from "@/lib/agent/types";

export const maxDuration = 70;

/** POST /api/projets/:id/brouillon — brouillon de devis préparé par l'IA. Il n'est JAMAIS envoyé ici : l'artisan relit d'abord. */
export async function POST(_: Request, ctx: RouteContext<"/api/projets/[id]/brouillon">) {
  const user = await getCurrentUser();
  if (!user) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  if (user.role !== "gerant") return erreurApi("compte_non_active", "Action réservée au gérant.");
  if (!verifierLimite(user.id, rateLimitPerMinute()).autorise) return erreurApi("limite", "Trop de demandes envoyées. Réessayez dans une minute.");
  const { id } = await ctx.params;
  const r = await preparerBrouillon(id);
  if (!r.ok) return erreurApi(r.code, r.message, { demandeId: r.demandeId });
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: r.demandeId, devisId: r.devisId, avertissement: r.avertissement });
}
