"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { parisVersIso } from "@/lib/format";
import type { Etat } from "./actions";

const gerant = async () => {
  const u = await getCurrentUser();
  return u?.role === "gerant" ? u : null;
};

const RAISONS: Record<string, string> = {
  chevauchement: "ce technicien est déjà pris sur ces dates",
  technicien_inconnu: "technicien inconnu",
  horaires_invalides: "horaires invalides",
  dates_invalides: "la date de fin doit être après la date de début",
  aucun_technicien: "choisissez au moins un technicien",
  deja_affecte: "ce technicien est déjà sur ce chantier",
  dernier_technicien: "un chantier doit garder au moins un technicien",
  etape_devis_envoye: "le devis n’est pas encore signé",
  etape_planifiee: "le chantier est déjà planifié",
};
const raison = (r: { raison?: string; technicien?: string }) =>
  r.raison === "chevauchement" && r.technicien ? `${r.technicien} est déjà sur un autre chantier à ces dates` : (RAISONS[r.raison ?? ""] ?? r.raison ?? "action impossible");
const texteErreur = (e: { code?: string; message: string }) =>
  e.code === "23P01" ? "Ce technicien est déjà occupé sur ce créneau." : e.code === "42501" ? "Action non autorisée pour votre compte." : e.message;

// ——— Visite technique ———
export async function planifierVisite(_: Etat, f: FormData): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const date = String(f.get("date") ?? "");
  const debut = parisVersIso(date, String(f.get("debut") ?? ""));
  const fin = parisVersIso(date, String(f.get("fin") ?? ""));
  if (!debut || !fin || fin <= debut) return { ok: false, message: "Indiquez une date, une heure de début et une heure de fin." };
  const id = String(f.get("demande_id") ?? "");
  const db = await createAuthClient();
  const { data, error } = await db.rpc("planifier_visite", { p_demande_id: id, p_technicien_id: String(f.get("technicien_id") ?? ""), p_debut: debut, p_fin: fin });
  if (error) return { ok: false, message: texteErreur(error) };
  const r = data as { ok: boolean; raison?: string };
  if (!r.ok) return { ok: false, message: `Visite impossible : ${raison(r)}.` };
  revalidatePath(`/demandes/${id}`);
  revalidatePath("/agenda");
  return { ok: true, message: "Visite planifiée." };
}

export async function terminerVisite(_: Etat, f: FormData): Promise<Etat> {
  const db = await createAuthClient();
  const { error } = await db.rpc("terminer_visite", { p_intervention_id: String(f.get("intervention_id") ?? ""), p_compte_rendu: String(f.get("compte_rendu") ?? "") });
  if (error) return { ok: false, message: texteErreur(error) };
  revalidatePath(`/demandes/${String(f.get("demande_id") ?? "")}`);
  revalidatePath("/agenda");
  return { ok: true, message: "Compte rendu de visite enregistré." };
}

// ——— Chantiers ———
export async function planifierChantier(_: Etat, f: FormData): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const id = String(f.get("demande_id") ?? "");
  const techniciens = f.getAll("techniciens").map(String).filter(Boolean);
  const db = await createAuthClient();
  const { data, error } = await db.rpc("planifier_chantier", {
    p_demande_id: id,
    p_date_debut: String(f.get("date_debut") ?? "") || null,
    p_date_fin: String(f.get("date_fin") ?? "") || null,
    p_techniciens: techniciens,
    p_titre: String(f.get("titre") ?? "") || null,
  });
  if (error) return { ok: false, message: texteErreur(error) };
  const r = data as { ok: boolean; raison?: string; technicien?: string };
  if (!r.ok) return { ok: false, message: `Planification impossible : ${raison(r)}.` };
  revalidatePath(`/demandes/${id}`);
  revalidatePath("/agenda");
  return { ok: true, message: "Chantier planifié." };
}

/** Glisser-déposer du planning : déplace, étire ou réattribue l'affectation d'un technicien. */
export async function deplacerAffectation(p: { chantierId: string; technicienId: string; nouveauTechnicienId: string; debut: string; fin: string }): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Seul le gérant peut modifier le planning." };
  const db = await createAuthClient();
  const { data, error } = await db.rpc("deplacer_affectation", {
    p_chantier_id: p.chantierId, p_technicien_id: p.technicienId, p_nouveau_technicien_id: p.nouveauTechnicienId, p_date_debut: p.debut, p_date_fin: p.fin,
  });
  if (error) return { ok: false, message: texteErreur(error) };
  const r = data as { ok: boolean; raison?: string; technicien?: string };
  if (!r.ok) return { ok: false, message: `Déplacement impossible : ${raison(r)}.` };
  revalidatePath("/agenda");
  return { ok: true, message: "Planning mis à jour." };
}

export async function retirerAffectation(p: { chantierId: string; technicienId: string }): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const db = await createAuthClient();
  const { data, error } = await db.rpc("retirer_affectation", { p_chantier_id: p.chantierId, p_technicien_id: p.technicienId });
  if (error) return { ok: false, message: texteErreur(error) };
  const r = data as { ok: boolean; raison?: string };
  if (!r.ok) return { ok: false, message: raison(r) };
  revalidatePath("/agenda");
  return { ok: true, message: "Technicien retiré du chantier." };
}

/** Création d'un chantier depuis le planning (projet « À planifier » déposé sur un technicien). */
export async function creerChantierPlanning(p: { demandeId: string; technicienId: string; debut: string; fin: string }): Promise<Etat> {
  const f = new FormData();
  f.set("demande_id", p.demandeId);
  f.set("date_debut", p.debut);
  f.set("date_fin", p.fin);
  f.append("techniciens", p.technicienId);
  return planifierChantier(null, f);
}

export async function demarrerChantier(_: Etat, f: FormData): Promise<Etat> {
  const db = await createAuthClient();
  const { error } = await db.rpc("demarrer_chantier", { p_chantier_id: String(f.get("chantier_id") ?? "") });
  if (error) return { ok: false, message: texteErreur(error) };
  revalidatePath("/agenda");
  revalidatePath(`/demandes/${String(f.get("demande_id") ?? "")}`);
  return { ok: true, message: "Chantier démarré." };
}

// ——— Factures ———
export async function marquerPayee(_: Etat, f: FormData): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const db = await createAuthClient();
  const { error } = await db.rpc("marquer_facture_payee", { p_facture_id: String(f.get("facture_id") ?? ""), p_payee: f.get("payee") === "1" });
  if (error) return { ok: false, message: texteErreur(error) };
  revalidatePath(`/demandes/${String(f.get("demande_id") ?? "")}`);
  revalidatePath("/tableau-de-bord");
  return { ok: true, message: f.get("payee") === "1" ? "Paiement enregistré." : "Paiement annulé." };
}

// ——— Bibliothèque d'ouvrages ———
const OuvrageSchema = z.object({
  categorie: z.string().trim().min(1, "Indiquez une catégorie.").max(60),
  code: z.string().trim().max(20).default(""),
  designation: z.string().trim().min(2, "Indiquez la désignation.").max(300),
  unite: z.enum(["u", "m", "m2", "ml", "forfait", "h"]),
  prix_unitaire_ht: z.coerce.number().min(0, "Prix invalide."),
  part_fourniture_pct: z.coerce.number().min(0).max(100).default(0),
  tva_defaut: z.coerce.number().refine((t) => [20, 10, 5.5].includes(t), "TVA : 20, 10 ou 5,5 %."),
});

export async function enregistrerOuvrage(_: Etat, f: FormData): Promise<Etat> {
  const u = await gerant();
  if (!u) return { ok: false, message: "Action réservée au gérant." };
  const p = OuvrageSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return { ok: false, message: p.error.issues[0].message };
  const db = await createAuthClient();
  const id = String(f.get("id") ?? "");
  const valeurs = { ...p.data, code: p.data.code || null, exemple: false };
  const { error } = id ? await db.from("ouvrages").update(valeurs).eq("id", id) : await db.from("ouvrages").insert({ ...valeurs, artisan_id: u.artisanId });
  if (error) return { ok: false, message: error.code === "23505" ? "Ce code est déjà utilisé par un autre ouvrage." : texteErreur(error) };
  revalidatePath("/parametres/ouvrages");
  return { ok: true, message: id ? "Ouvrage mis à jour." : "Ouvrage ajouté." };
}

export async function basculerOuvrage(_: Etat, f: FormData): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const db = await createAuthClient();
  const { error } = await db.from("ouvrages").update({ actif: f.get("actif") === "1" }).eq("id", String(f.get("id") ?? ""));
  if (error) return { ok: false, message: texteErreur(error) };
  revalidatePath("/parametres/ouvrages");
  return { ok: true, message: f.get("actif") === "1" ? "Ouvrage réactivé." : "Ouvrage retiré des devis." };
}

export async function chargerOuvragesExemple(): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const db = await createAuthClient();
  const { data, error } = await db.rpc("charger_ouvrages_exemple");
  if (error) return { ok: false, message: texteErreur(error) };
  revalidatePath("/parametres/ouvrages");
  return { ok: true, message: `${data ?? 0} ouvrage(s) d’exemple ajouté(s). Leurs prix sont indicatifs : adaptez-les.` };
}

/**
 * Import CSV (séparateur « ; » ou « , ») : categorie;code;designation;unite;prix_ht;tva;part_fourniture.
 * Les lignes dont le code existe déjà mettent à jour l'ouvrage correspondant.
 */
export async function importerOuvrages(_: Etat, f: FormData): Promise<Etat> {
  const u = await gerant();
  if (!u) return { ok: false, message: "Action réservée au gérant." };
  const fichier = f.get("fichier");
  if (!(fichier instanceof File) || !fichier.size) return { ok: false, message: "Choisissez un fichier CSV." };
  if (fichier.size > 500_000) return { ok: false, message: "Fichier trop lourd (500 Ko maximum)." };
  const texte = (await fichier.text()).replace(/^\uFEFF/, "");
  const lignes = texte.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lignes.length) return { ok: false, message: "Le fichier est vide." };
  const sep = (lignes[0].match(/;/g)?.length ?? 0) >= (lignes[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const decouper = (l: string) => {
    const cols: string[] = [];
    let cur = "";
    let guillemets = false;
    for (const c of l) {
      if (c === '"') guillemets = !guillemets;
      else if (c === sep && !guillemets) {
        cols.push(cur.trim());
        cur = "";
      } else cur += c;
    }
    cols.push(cur.trim());
    return cols;
  };
  const entete = decouper(lignes[0]).map((h) => h.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  const aEntete = entete.includes("designation");
  const idx = (nom: string, defaut: number) => (aEntete ? entete.findIndex((h) => h.startsWith(nom)) : defaut);
  const iCat = idx("categ", 0), iCode = idx("code", 1), iDes = idx("designation", 2), iUnite = idx("unite", 3), iPrix = idx("prix", 4), iTva = idx("tva", 5), iFourn = idx("part", 6);
  const UNITES: Record<string, string> = { u: "u", unite: "u", m: "m", m2: "m2", "m²": "m2", ml: "ml", forfait: "forfait", ft: "forfait", h: "h", heure: "h" };
  const valides: Record<string, unknown>[] = [];
  const erreurs: string[] = [];
  for (const [n, l] of lignes.slice(aEntete ? 1 : 0).entries()) {
    const c = decouper(l);
    const nombre = (s?: string) => Number(String(s ?? "").replace(/\s|€|%/g, "").replace(",", "."));
    const p = OuvrageSchema.safeParse({
      categorie: c[iCat] || "Divers",
      code: iCode >= 0 ? (c[iCode] ?? "") : "",
      designation: c[iDes],
      unite: UNITES[(c[iUnite] ?? "u").toLowerCase()] ?? "u",
      prix_unitaire_ht: nombre(c[iPrix]),
      tva_defaut: iTva >= 0 && c[iTva] ? nombre(c[iTva]) : 10,
      part_fourniture_pct: iFourn >= 0 && c[iFourn] ? nombre(c[iFourn]) : 0,
    });
    if (p.success) valides.push({ ...p.data, code: p.data.code || null, artisan_id: u.artisanId, exemple: false, actif: true });
    else erreurs.push(`ligne ${n + (aEntete ? 2 : 1)} : ${p.error.issues[0].message}`);
  }
  if (!valides.length) return { ok: false, message: `Aucune ligne valide. ${erreurs.slice(0, 3).join(" ; ")}` };
  const db = await createAuthClient();
  const avecCode = valides.filter((v) => v.code);
  const sansCode = valides.filter((v) => !v.code);
  if (avecCode.length) {
    const { error } = await db.from("ouvrages").upsert(avecCode, { onConflict: "artisan_id,code" });
    if (error) return { ok: false, message: texteErreur(error) };
  }
  if (sansCode.length) {
    const { error } = await db.from("ouvrages").insert(sansCode);
    if (error) return { ok: false, message: texteErreur(error) };
  }
  revalidatePath("/parametres/ouvrages");
  return { ok: true, message: `${valides.length} ouvrage(s) importé(s).${erreurs.length ? ` ${erreurs.length} ligne(s) ignorée(s) : ${erreurs.slice(0, 3).join(" ; ")}` : ""}` };
}

// ——— Éditeur de devis ———
export async function enregistrerBrouillonDevis(devisId: string, contenu: { objet: string; sections: unknown; remise_ht: number; acompte_pct: number; conditions: string }): Promise<Etat> {
  if (!(await gerant())) return { ok: false, message: "Action réservée au gérant." };
  const db = await createAuthClient();
  const { error } = await db.rpc("enregistrer_brouillon", { p_devis_id: devisId, p_contenu: contenu });
  if (error) return { ok: false, message: texteErreur(error) };
  const { data } = await db.from("devis").select("demande_id").eq("id", devisId).maybeSingle();
  if (data) revalidatePath(`/demandes/${data.demande_id}`);
  return { ok: true, message: "Brouillon enregistré." };
}
