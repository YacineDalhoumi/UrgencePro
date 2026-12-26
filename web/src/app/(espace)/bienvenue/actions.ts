"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";

/** Fin de l'écran « Bienvenue » : le gérant arrive ensuite sur son tableau de bord. */
export async function terminerBienvenue(): Promise<void> {
  const u = await getCurrentUser();
  if (u?.role !== "gerant") return;
  const db = await createAuthClient();
  await db.rpc("terminer_onboarding");
  revalidatePath("/", "layout");
  redirect("/tableau-de-bord");
}
