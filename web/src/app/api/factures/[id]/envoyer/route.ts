import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { envoyerFacture } from "@/lib/factures-envoi";
import { createAuthClient } from "@/lib/supabase/server";
import { erreurApi, origine } from "@/lib/api";
import type { ApiReponse } from "@/lib/agent/types";

export const maxDuration = 70;

/** POST /api/factures/:id/envoyer — (r)envoi d'une facture au client (PDF + email). */
export async function POST(request: Request, ctx: RouteContext<"/api/factures/[id]/envoyer">) {
  const user = await getCurrentUser();
  if (!user?.role) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  const { id } = await ctx.params;
  const db = await createAuthClient();
  const { data: f } = await db.from("factures").select("artisan_id, demande_id").eq("id", id).maybeSingle<{ artisan_id: string; demande_id: string }>();
  if (!f) return erreurApi("base", "Facture introuvable.");
  const r = await envoyerFacture(id, origine(request), { artisanId: f.artisan_id, demandeId: f.demande_id });
  if (!r.ok) return erreurApi(r.code, r.message);
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: r.demandeId ?? "" });
}
