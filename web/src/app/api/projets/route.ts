import { getCurrentUser } from "@/lib/auth";
import { NouveauProjetSchema } from "@/lib/agent/types";
import { createAuthClient } from "@/lib/supabase/server";
import { erreurApi, lireJson } from "@/lib/api";
import { NextResponse } from "next/server";
import type { ApiReponse } from "@/lib/agent/types";

/** POST /api/projets — nouveau projet (mode travaux) : fiche client + projet. Les photos sont envoyées ensuite. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return erreurApi("non_connecte", "Votre session a expiré. Reconnectez-vous.");
  if (user.role !== "gerant") return erreurApi("compte_non_active", "Seul le gérant peut créer un projet.");
  const parsed = NouveauProjetSchema.safeParse(await lireJson(request));
  if (!parsed.success) {
    const details: Record<string, string> = {};
    for (const issue of parsed.error.issues) details[issue.path.join(".")] ??= issue.message;
    return erreurApi("validation", "Certains champs sont à compléter.", { details });
  }
  const db = await createAuthClient();
  const { data, error } = await db.rpc("creer_projet", { p_message: parsed.data.message, p_client: parsed.data.client, p_details: parsed.data.details });
  if (error || !data) return erreurApi("base", error?.message ?? "Le projet n'a pas pu être créé.");
  return NextResponse.json<ApiReponse>({ ok: true, demandeId: (data as { demande_id: string }).demande_id });
}
