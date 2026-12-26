import "server-only";
import type { PayloadN8n } from "./n8n";

/**
 * Mode simulé (AGENT_MOCK=1) pour les types du mode travaux, au format exact du contrat n8n
 * (docs/n8n/CONTRAT.md). Aucun email n'est envoyé : les envois sont écrits dans le journal du serveur.
 */

const MOTS: Record<string, string[]> = {
  salle: ["receveur", "paroi", "vasque", "mitigeur lavabo", "évacuation", "alimentation"],
  douche: ["receveur", "paroi", "évacuation"],
  "chauffe-eau": ["chauffe-eau", "dépose"],
  ballon: ["chauffe-eau", "dépose"],
  wc: ["wc", "mécanisme"],
  tableau: ["tableau électrique", "différentiel", "disjoncteur", "mise à la terre"],
  electri: ["tableau électrique", "prise de courant", "point lumineux", "câble"],
  prise: ["prise de courant", "câble"],
  radiateur: ["radiateur", "robinet thermostatique"],
  chauffage: ["radiateur", "désembouage"],
  fuite: ["recherche de fuite"],
  vmc: ["vmc"],
};

function choisirOuvrages(p: PayloadN8n) {
  const lib = p.bibliotheque ?? [];
  const texte = `${p.message} ${p.projet?.type_travaux ?? ""}`.toLowerCase();
  const voulus = new Set<string>();
  for (const [cle, mots] of Object.entries(MOTS)) if (texte.includes(cle)) mots.forEach((m) => voulus.add(m));
  let choix = lib.filter((o) => [...voulus].some((m) => o.designation.toLowerCase().includes(m)));
  if (!choix.length) choix = lib.slice(0, 3);
  return choix.slice(0, 8);
}

function tvaPour(defaut: number, p: PayloadN8n): { tva: number; justification: string } {
  if (defaut === 5.5) return { tva: 5.5, justification: "Travaux d'amélioration de la performance énergétique (taux réduit, sous conditions)." };
  if (defaut === 20) return { tva: 20, justification: "Prestation hors travaux sur logement : taux normal." };
  if (p.projet?.anciennete_logement === "moins_2_ans") return { tva: 20, justification: "Logement de moins de 2 ans : taux normal." };
  if (p.projet?.type_logement === "local_professionnel") return { tva: 20, justification: "Local professionnel : taux normal." };
  return { tva: 10, justification: "Logement de plus de 2 ans : taux intermédiaire (attestation du client)." };
}

export function resultatTravaux(p: PayloadN8n): { resultat: Record<string, unknown>; actions: Record<string, unknown> } | null {
  if (p.type_demande === "qualification_projet") {
    const t = p.message.toLowerCase();
    const manquantes = [
      !p.projet?.quantites && "surfaces ou quantités",
      (!p.projet?.anciennete_logement || p.projet.anciennete_logement === "inconnue") && "ancienneté du logement (pour la TVA)",
      !p.projet?.budget_indicatif && "budget indicatif",
      !p.projet?.nb_photos && "photos de l'existant",
    ].filter(Boolean);
    const visite = /salle de bain|rénov|renov|tableau|chauffage|pompe/.test(t) || manquantes.length >= 3;
    return {
      resultat: {
        agent: "qualification_projet",
        resume: `Projet de ${p.projet?.type_travaux || "travaux"} : ${p.message.slice(0, 140)}`,
        type_travaux: p.projet?.type_travaux || "Travaux",
        complexite: visite ? "moyenne" : "simple",
        visite_recommandee: visite,
        raison_visite: visite ? "Les métrés et l'état de l'existant sont à vérifier sur place avant de chiffrer." : "",
        infos_manquantes: manquantes,
        questions_client: ["Quelles sont vos disponibilités pour une visite ?", "Avez-vous des contraintes d'accès (étage, parking) ?"],
        tva_probable: p.projet?.anciennete_logement === "moins_2_ans"
          ? { taux: 20, justification: "Logement de moins de 2 ans." }
          : { taux: 10, justification: "Logement de plus de 2 ans (à confirmer par attestation)." },
        points_attention: ["Données de démonstration (mode simulé)."],
      },
      actions: { pdf: null, email_envoye: false, email_destinataire: null, evenement_agenda: null },
    };
  }
  if (p.type_demande === "devis_travaux") {
    const choix = choisirOuvrages(p);
    const parCategorie = new Map<string, typeof choix>();
    for (const o of choix) parCategorie.set(o.categorie, [...(parCategorie.get(o.categorie) ?? []), o]);
    const sections = [...parCategorie.entries()].map(([titre, liste], i) => ({
      titre,
      lignes: liste.map((o, j) => {
        const { tva, justification } = tvaPour(Number(o.tva_defaut), p);
        return {
          ouvrage_id: o.id,
          code: o.code,
          designation: o.designation,
          unite: o.unite,
          quantite: o.unite === "ml" || o.unite === "m2" ? 6 : 1,
          prix_unitaire_ht: o.prix_unitaire_ht,
          tva,
          option: i === 0 && j === liste.length - 1 && liste.length > 2,
          justification_tva: justification,
          hypothese: o.unite === "ml" || o.unite === "m2" ? "Quantité estimée, à confirmer lors de la visite." : "",
        };
      }),
    }));
    return {
      resultat: {
        agent: "devis_travaux",
        objet: `${p.projet?.type_travaux || "Travaux"} — ${p.client?.nom ?? ""}`.trim(),
        sections,
        infos_manquantes: p.projet?.quantites ? [] : ["métrés exacts"],
        avertissements: ["Brouillon préparé à partir de votre bibliothèque : relisez les quantités avant l'envoi."],
        hypotheses: ["Accès au chantier sans contrainte particulière."],
        message_artisan: "Brouillon simulé : vérifiez les quantités estimées.",
      },
      actions: { pdf: null, email_envoye: false, email_destinataire: null, evenement_agenda: null },
    };
  }
  if (p.type_demande === "envoi_document" && p.document) {
    const d = p.document;
    if (d.lien_signature) console.log(`[simulation] lien de signature ${d.numero} : ${d.lien_signature}`);
    console.log(`[simulation] email « ${d.objet_email} » (${d.type} ${d.numero}, PDF ${Math.round((d.pdf_base64.length * 3) / 4 / 1024)} Ko) → ${p.client?.email ?? "?"}`);
    return {
      resultat: { agent: "envoi_document", envoye: true, type: d.type, numero: d.numero },
      actions: { pdf: d.pdf_nom, email_envoye: true, email_destinataire: "adresse-de-test@example.com", evenement_agenda: null },
    };
  }
  return null;
}
