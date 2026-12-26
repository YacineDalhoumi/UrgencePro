// Vocabulaire de l'interface selon le métier de l'entreprise (« urgence » ou « travaux »).
// Une seule application : les pages lisent ces libellés au lieu de les écrire en dur.

export type Metier = "urgence" | "travaux";

export const NOM_PRODUIT = process.env.NEXT_PUBLIC_NOM_PRODUIT?.trim() || "UrgencePro";

export const CORPS_METIER: Record<string, string> = {
  serrurerie: "Serrurerie",
  plomberie: "Plomberie",
  electricite: "Électricité",
  chauffage: "Chauffage",
  multi_services: "Multi-services",
};

export interface Vocabulaire {
  demande: string;
  Demande: string;
  demandes: string;
  Demandes: string;
  nouvelle: string;
  intervention: string;
  Intervention: string;
  agenda: string;
  equipe: string;
  termine: string;
  descriptionDemandes: string;
}

const V: Record<Metier, Vocabulaire> = {
  urgence: {
    demande: "demande",
    Demande: "Demande",
    demandes: "demandes",
    Demandes: "Demandes",
    nouvelle: "Nouvelle demande",
    intervention: "intervention",
    Intervention: "Intervention",
    agenda: "Agenda",
    equipe: "Techniciens",
    termine: "Intervention terminée",
    descriptionDemandes: "Chaque demande suit son parcours : devis, signature, intervention, facture.",
  },
  travaux: {
    demande: "projet",
    Demande: "Projet",
    demandes: "projets",
    Demandes: "Projets",
    nouvelle: "Nouveau projet",
    intervention: "chantier",
    Intervention: "Chantier",
    agenda: "Planning",
    equipe: "Équipe",
    termine: "Chantier terminé",
    descriptionDemandes: "Chaque projet suit son parcours : visite, devis, signature, chantier, factures.",
  },
};

export const vocabulaire = (m: Metier | null | undefined): Vocabulaire => V[m === "travaux" ? "travaux" : "urgence"];

/** Parcours affiché sur la fiche (barre d'avancement). */
export const PARCOURS: Record<Metier, { etape: string; label: string }[]> = {
  urgence: [
    { etape: "nouvelle", label: "Demande" },
    { etape: "devis_envoye", label: "Devis envoyé" },
    { etape: "devis_signe", label: "Signé" },
    { etape: "planifiee", label: "Planifiée" },
    { etape: "terminee", label: "Terminée" },
  ],
  travaux: [
    { etape: "nouvelle", label: "Projet" },
    { etape: "devis_en_preparation", label: "Devis" },
    { etape: "devis_envoye", label: "Envoyé" },
    { etape: "devis_signe", label: "Signé" },
    { etape: "planifiee", label: "Planifié" },
    { etape: "en_cours", label: "En cours" },
    { etape: "terminee", label: "Terminé" },
  ],
};

/** Rang d'une étape dans le parcours (la visite compte comme « Projet »). */
export function rangParcours(metier: Metier, etape: string) {
  const e = metier === "travaux" && etape === "visite_planifiee" ? "nouvelle" : etape;
  return PARCOURS[metier].findIndex((p) => p.etape === e);
}

/** Couleur de texte lisible sur la couleur d'accent choisie. */
export function texteSur(hex: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "#ffffff";
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => {
    const c = parseInt(x, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111827" : "#ffffff";
}
