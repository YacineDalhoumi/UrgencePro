// Calcul d'un devis travaux — même algorithme que app.calculer_devis en base (qui reste la référence).
// Utilisé pour afficher les totaux en direct dans l'éditeur et sur la page de signature.

export const UNITES = ["u", "m", "m2", "ml", "forfait", "h"] as const;
export type Unite = (typeof UNITES)[number];
export const UNITE_LABEL: Record<Unite, string> = { u: "u", m: "m", m2: "m²", ml: "ml", forfait: "forfait", h: "h" };
export const TAUX_TVA = [20, 10, 5.5] as const;

export interface LigneDevis {
  id: string;
  ouvrage_id?: string | null;
  designation: string;
  unite: Unite;
  quantite: number;
  prix_unitaire_ht: number;
  tva: number;
  option: boolean;
  part_fourniture_pct?: number | null;
  justification_tva?: string | null;
}
export interface SectionDevis {
  id: string;
  titre: string;
  lignes: LigneDevis[];
}

export interface Ventilation {
  taux: number;
  base_brute_ht: number;
  remise_ht: number;
  base_ht: number;
  montant_tva: number;
}
export interface CalculDevis {
  total_options_ht: number;
  total_ht_brut: number;
  remise_ht: number;
  total_ht: number;
  ventilation_tva: Ventilation[];
  montant_tva: number;
  total_ttc: number;
  acompte: { pct: number; total_ht: number; montant_tva: number; total_ttc: number };
}

/** Arrondi au centime, demi vers le haut (comme round() de PostgreSQL sur un numeric). */
export const arrondi = (x: number) => (Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-7)) / 100;

export function calculerDevis(sections: SectionDevis[], remiseHt: number, optionsChoisies: string[], acomptePct: number): CalculDevis {
  const bases = new Map<number, number>();
  let brut = 0;
  let optionsHt = 0;
  for (const s of sections) {
    for (const l of s.lignes) {
      const m = arrondi((Number(l.quantite) || 0) * (Number(l.prix_unitaire_ht) || 0));
      if (l.option && !optionsChoisies.includes(l.id)) {
        optionsHt = arrondi(optionsHt + m);
        continue;
      }
      const t = Number(l.tva);
      bases.set(t, arrondi((bases.get(t) ?? 0) + m));
      brut = arrondi(brut + m);
    }
  }
  const remise = Math.min(Math.max(arrondi(remiseHt || 0), 0), brut);
  const pct = Math.min(Math.max(acomptePct || 0, 0), 100);
  const taux = [...bases.keys()].sort((a, b) => b - a);
  let cumul = 0;
  let tva = 0;
  let acHt = 0;
  let acTva = 0;
  const ventilation: Ventilation[] = taux.map((t, i) => {
    const base = bases.get(t)!;
    const r = brut === 0 ? 0 : i === taux.length - 1 ? arrondi(remise - cumul) : arrondi((remise * base) / brut);
    cumul = arrondi(cumul + r);
    const net = arrondi(base - r);
    const mt = arrondi((net * t) / 100);
    tva = arrondi(tva + mt);
    const ba = arrondi((net * pct) / 100);
    acHt = arrondi(acHt + ba);
    acTva = arrondi(acTva + arrondi((ba * t) / 100));
    return { taux: t, base_brute_ht: base, remise_ht: r, base_ht: net, montant_tva: mt };
  });
  const totalHt = arrondi(brut - remise);
  return {
    total_options_ht: optionsHt,
    total_ht_brut: brut,
    remise_ht: remise,
    total_ht: totalHt,
    ventilation_tva: ventilation,
    montant_tva: tva,
    total_ttc: arrondi(totalHt + tva),
    acompte: { pct, total_ht: acHt, montant_tva: acTva, total_ttc: arrondi(acHt + acTva) },
  };
}

/** Lecture tolérante des sections stockées en base (nombres parfois en texte). */
export function sectionsDepuis(x: unknown): SectionDevis[] {
  if (!Array.isArray(x)) return [];
  return x.map((s, i) => ({
    id: String(s?.id ?? `s${i + 1}`),
    titre: String(s?.titre ?? "Travaux"),
    lignes: (Array.isArray(s?.lignes) ? s.lignes : []).map((l: Record<string, unknown>, j: number) => ({
      id: String(l?.id ?? `s${i + 1}l${j + 1}`),
      ouvrage_id: (l?.ouvrage_id as string) ?? null,
      designation: String(l?.designation ?? ""),
      unite: (UNITES as readonly string[]).includes(String(l?.unite)) ? (l.unite as Unite) : "u",
      quantite: Number(l?.quantite) || 0,
      prix_unitaire_ht: Number(l?.prix_unitaire_ht) || 0,
      tva: [20, 10, 5.5].includes(Number(l?.tva)) ? Number(l?.tva) : 10,
      option: l?.option === true || l?.option === "true",
      part_fourniture_pct: l?.part_fourniture_pct == null ? null : Number(l.part_fourniture_pct),
      justification_tva: (l?.justification_tva as string) ?? null,
    })),
  }));
}

export const pctFr = (n: number) => `${String(n).replace(".", ",")} %`;
