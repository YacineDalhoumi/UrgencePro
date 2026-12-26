import { describe, expect, it } from "vitest";
import { arrondi, calculerDevis, sectionsDepuis } from "@/lib/devis-calcul";

// Même cas que celui vérifié en base avec app.calculer_devis (résultat de référence recopié ci-dessous)
const sections = sectionsDepuis([
  { titre: "Salle de bain", lignes: [
    { id: "a", designation: "Receveur", quantite: 1, prix_unitaire_ht: 640, tva: 10 },
    { id: "b", designation: "Mitigeur", quantite: 2, prix_unitaire_ht: 185, tva: 10 },
    { id: "c", designation: "Sèche-serviettes", quantite: 1, prix_unitaire_ht: 350, tva: 10, option: true },
  ] },
  { titre: "Électricité", lignes: [
    { id: "d", designation: "Diagnostic", quantite: 1, prix_unitaire_ht: 160, tva: 20 },
    { id: "e", designation: "PAC", quantite: 1, prix_unitaire_ht: 1000, tva: 5.5 },
  ] },
]);

describe("calcul d'un devis travaux (identique à la base)", () => {
  it("option cochée, remise répartie par taux, TVA par taux, acompte", () => {
    const r = calculerDevis(sections, 100, ["c"], 30);
    expect(r.total_ht_brut).toBe(2520);
    expect(r.total_ht).toBe(2420);
    expect(r.ventilation_tva).toEqual([
      { taux: 20, base_brute_ht: 160, remise_ht: 6.35, base_ht: 153.65, montant_tva: 30.73 },
      { taux: 10, base_brute_ht: 1360, remise_ht: 53.97, base_ht: 1306.03, montant_tva: 130.6 },
      { taux: 5.5, base_brute_ht: 1000, remise_ht: 39.68, base_ht: 960.32, montant_tva: 52.82 },
    ]);
    expect(r.montant_tva).toBe(214.15);
    expect(r.total_ttc).toBe(2634.15);
    expect(r.acompte).toEqual({ pct: 30, total_ht: 726.01, montant_tva: 64.25, total_ttc: 790.26 });
  });
  it("une option non cochée n'entre pas dans le total", () => {
    const r = calculerDevis(sections, 0, [], 0);
    expect(r.total_options_ht).toBe(350);
    expect(r.total_ht).toBe(2170);
  });
  it("la remise ne dépasse jamais le total", () => {
    expect(calculerDevis(sections, 99999, [], 0).total_ht).toBe(0);
  });
  it("arrondit au centime comme PostgreSQL", () => {
    expect(arrondi(2.5 * 19.99)).toBe(49.98);
    expect(arrondi(1306.03 * 0.1)).toBe(130.6);
    expect(arrondi(-0.005)).toBe(-0.01);
  });
});
