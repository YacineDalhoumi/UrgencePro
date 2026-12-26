"use client";

import { createNavigateurClient } from "@/lib/supabase/client";

/** Réduit une photo de téléphone (souvent 4 à 8 Mo) à 1600 px de large en JPEG avant l'envoi. */
export async function compresser(fichier: File, max = 1600): Promise<Blob> {
  if (!fichier.type.startsWith("image/") || fichier.type === "image/heic" || fichier.type === "image/heif") return fichier;
  try {
    const bitmap = await createImageBitmap(fichier);
    const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b ?? fichier), "image/jpeg", 0.82));
  } catch {
    return fichier;
  }
}

/**
 * Envoie les photos dans le stockage privé de l'entreprise (photos/<entreprise>/<projet>/…) puis les enregistre.
 * Les règles d'accès en base refusent tout autre dossier que celui de l'entreprise du compte.
 */
export async function envoyerPhotos(
  fichiers: File[],
  cible: { artisanId: string; demandeId: string; categorie: "demande" | "visite" | "fin_chantier"; chantierId?: string },
  progression?: (fait: number, total: number) => void,
): Promise<{ envoyees: number; erreurs: string[] }> {
  const db = createNavigateurClient();
  const erreurs: string[] = [];
  let envoyees = 0;
  for (const [i, f] of fichiers.entries()) {
    const blob = await compresser(f);
    const ext = blob.type === "image/jpeg" ? "jpg" : (f.name.split(".").pop() ?? "jpg").toLowerCase();
    const chemin = `${cible.artisanId}/${cible.demandeId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await db.storage.from("photos").upload(chemin, blob, { contentType: blob.type || f.type });
    if (error) {
      erreurs.push(`${f.name} : ${error.message}`);
    } else {
      const { error: e } = await db.from("photos").insert({
        artisan_id: cible.artisanId,
        demande_id: cible.demandeId,
        chantier_id: cible.chantierId ?? null,
        categorie: cible.categorie,
        chemin,
      });
      if (e) erreurs.push(`${f.name} : ${e.message}`);
      else envoyees++;
    }
    progression?.(i + 1, fichiers.length);
  }
  return { envoyees, erreurs };
}
