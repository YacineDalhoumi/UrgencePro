"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { estAdmin } from "@/lib/admin";
import { createAuthClient } from "@/lib/supabase/server";

export type EtatAdmin = { ok: boolean; message: string; motDePasse?: string } | null;

/** Mot de passe lisible (sans caractères ambigus), généré côté serveur. */
function motDePasse(prefixe: string): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const brut = Array.from(randomBytes(12), (o) => alphabet[o % alphabet.length]).join("");
  return `${prefixe}-${brut.slice(0, 4)}-${brut.slice(4, 8)}-${brut.slice(8, 12)}`;
}

/** Remet la démonstration à zéro : données recréées autour de la date du jour, mot de passe des comptes démo renouvelé. */
export async function reinitialiserDemo(): Promise<EtatAdmin> {
  if (!(await estAdmin())) return { ok: false, message: "Action réservée à l’administrateur." };
  const db = await createAuthClient();
  const { data, error } = await db.rpc("reinitialiser_demo", { p_mot_de_passe: motDePasse("Demo") });
  if (error) return { ok: false, message: error.message };
  const r = data as { projets: number; clients: number; factures: number; chantiers: number };
  revalidatePath("/", "layout");
  return { ok: true, message: `Démonstration prête : ${r.projets} projets, ${r.clients} clients, ${r.chantiers} chantiers, ${r.factures} factures.` };
}

/** L'administrateur passe sur l'entreprise de démonstration, ou revient sur la sienne. */
export async function basculer(f: FormData): Promise<void> {
  if (!(await estAdmin())) return;
  const vers = f.get("vers") === "demo" ? "demo" : "origine";
  const db = await createAuthClient();
  await db.rpc("admin_basculer", { p_vers: vers });
  revalidatePath("/", "layout");
  redirect(vers === "demo" ? "/admin" : "/tableau-de-bord");
}

const EntrepriseSchema = z.object({
  nom: z.string().trim().min(2, "Indiquez le nom de l’entreprise.").max(160),
  email: z.string().trim().email("Adresse email invalide."),
  metier: z.enum(["urgence", "travaux"]),
  corps_metier: z.union([z.literal(""), z.enum(["serrurerie", "plomberie", "electricite", "chauffage", "multi_services"])]).default(""),
});

/** Crée une entreprise cliente et le compte de son gérant ; il complète ensuite l'écran « Bienvenue ». */
export async function creerEntreprise(_: EtatAdmin, f: FormData): Promise<EtatAdmin> {
  if (!(await estAdmin())) return { ok: false, message: "Action réservée à l’administrateur." };
  const v = EntrepriseSchema.safeParse(Object.fromEntries(f));
  if (!v.success) return { ok: false, message: v.error.issues[0]?.message ?? "Formulaire incomplet." };
  const mdp = motDePasse("Bienvenue");
  const db = await createAuthClient();
  const { error } = await db.rpc("creer_entreprise", { p_nom: v.data.nom, p_metier: v.data.metier, p_corps: v.data.corps_metier, p_email: v.data.email, p_mot_de_passe: mdp });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: `Entreprise « ${v.data.nom} » créée. Transmettez au gérant (${v.data.email}) ce mot de passe provisoire ; il le changera dans Paramètres.`, motDePasse: mdp };
}
