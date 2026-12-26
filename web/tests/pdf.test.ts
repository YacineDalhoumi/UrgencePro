import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { genererPdf, nettoyer, type Document } from "@/lib/pdf";

const doc: Document = {
  type: "devis", numero: "DEV-2026-00042", objet: "Rénovation de salle de bain — 6 m²", emis_le: "2026-12-26T10:00:00Z", valide_jusqu: "2027-01-25T10:00:00Z",
  vendeur: { raison_sociale: "Plomberie Électricité Démo", siret: "000 000 000 00000", adresse: "3 rue de l’Exemple, 69003 Lyon", telephone: "04 00 00 00 00", email: "contact@pe-demo.example", couleur: "#1d4ed8",
    assurance: { assureur: "Assureur Démo", numero: "DEC-000123", zone: "France métropolitaine" } },
  acheteur: { nom: "Sophie Laurent", type_client: "particulier", adresse_facturation: "14 rue des Lilas, 69003 Lyon", email: "sophie@client.example" },
  sections: Array.from({ length: 4 }, (_, i) => ({
    id: `s${i}`, titre: `Section ${i + 1} — œuvre à 5,5 %`,
    lignes: Array.from({ length: 8 }, (_, j) => ({ id: `l${i}${j}`, designation: `Receveur de douche extra-plat 90 × 90 Ø 40 n°${j} avec une désignation assez longue pour passer à la ligne`, unite: "m2", quantite: 2.5, prix_unitaire_ht: 1234.56, tva: j % 3 === 0 ? 5.5 : 10, option: j === 7 })),
  })),
  options_choisies: [], remise_ht: 100,
  ventilation_tva: [{ taux: 10, base_ht: 1000, montant_tva: 100, remise_ht: 50 }, { taux: 5.5, base_ht: 500, montant_tva: 27.5, remise_ht: 50 }],
  total_ht: 1500, montant_tva: 127.5, total_ttc: 1627.5, acompte_pct: 30, montant_acompte_ttc: 488.25, conditions: "Acompte à la signature, solde à réception.",
};

describe("PDF des devis et factures", () => {
  it("produit un PDF lisible (accents, €, plusieurs pages)", async () => {
    const octets = await genererPdf(doc, "http://localhost");
    expect(Buffer.from(octets.slice(0, 5)).toString()).toBe("%PDF-");
    if (process.env.PDF_SORTIE) writeFileSync(process.env.PDF_SORTIE, octets);
  });
  it("remplace les caractères non imprimables par la police standard", () => {
    expect(nettoyer("1\u202F234,56 €")).toBe("1 234,56 €");
    expect(nettoyer("a → b")).toBe("a -> b");
    expect(nettoyer("œuvre ²")).toBe("œuvre ²");
  });
});
