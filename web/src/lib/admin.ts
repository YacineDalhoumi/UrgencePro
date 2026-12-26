import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { createAuthClient } from "./supabase/server";

export const ENTREPRISE_DEMO = "ART-DEMO-TRAVAUX";

/** Administrateur de la plateforme (table « administrateurs », chacun ne lit que sa propre ligne). */
export const estAdmin = cache(async (): Promise<boolean> => {
  const user = await getCurrentUser();
  if (!user || user.id === "dev-local") return false;
  const db = await createAuthClient();
  const { data } = await db.from("administrateurs").select("user_id").eq("user_id", user.id).maybeSingle();
  return !!data;
});

/** Mot de passe actuel des comptes de démonstration (lisible par l'administrateur seulement). */
export async function accesDemo(): Promise<{ mot_de_passe: string; maj_at: string } | null> {
  const db = await createAuthClient();
  const { data } = await db.from("demo_acces").select("mot_de_passe, maj_at").maybeSingle<{ mot_de_passe: string; maj_at: string }>();
  return data ?? null;
}

/** Projets repères de la démonstration (fiches ouvertes pendant le parcours). */
export async function projetsDemo(): Promise<Record<string, string>> {
  const db = await createAuthClient();
  const { data } = await db
    .from("demandes")
    .select("id, client_id, created_at")
    .eq("artisan_id", ENTREPRISE_DEMO)
    .in("client_id", ["DEMO-CLI-02", "DEMO-CLI-04", "DEMO-CLI-07", "DEMO-CLI-08", "DEMO-CLI-13", "DEMO-CLI-14"])
    .order("created_at", { ascending: false });
  const res: Record<string, string> = {};
  // Le plus récent projet de chaque client repère (les plus anciens sont l'historique) ; l'étape a pu avancer pendant la démo
  for (const d of (data ?? []) as { id: string; client_id: string }[]) if (!res[d.client_id]) res[d.client_id] = d.id;
  return res;
}
