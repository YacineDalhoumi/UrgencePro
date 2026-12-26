import { getCurrentUser } from "@/lib/auth";
import { rateLimitPerMinute } from "@/lib/env";
import { verifierLimite } from "@/lib/agent/rate-limit";
import { qualifierProjet } from "@/lib/travaux";
import { erreurApi, reponseIssue } from "@/lib/api";

export const maxDuration = 70;

/** POST /api/projets/:id/qualifier — analyse de la demande par l'IA (informations manquantes, visite conseillée). */
export async function POST(_: Request, ctx: RouteContext<"/api/projets/[id]/qualifier">) {
  const user = await getCurrentUser();
  if (!user) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  if (user.role !== "gerant") return erreurApi("compte_non_active", "Action réservée au gérant.");
  if (!verifierLimite(user.id, rateLimitPerMinute()).autorise) return erreurApi("limite", "Trop de demandes envoyées. Réessayez dans une minute.");
  const { id } = await ctx.params;
  return reponseIssue(await qualifierProjet(id));
}
