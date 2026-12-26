import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

/**
 * PDF des devis et factures travaux, produit par l'application (montants calculés en base, jamais par l'IA).
 * Entrée : le document renvoyé par app.devis_document() ou app.facture_document().
 */

export interface DocVendeur {
  raison_sociale?: string | null;
  siret?: string | null;
  tva_intracom?: string | null;
  adresse?: string | null;
  telephone?: string | null;
  email?: string | null;
  logo_url?: string | null;
  couleur?: string | null;
  assurance?: { assureur?: string | null; numero?: string | null; zone?: string | null } | null;
  lien_avis_google?: string | null;
}
export interface DocAcheteur {
  nom?: string | null;
  type_client?: string | null;
  siren?: string | null;
  tva_intracom?: string | null;
  adresse_facturation?: string | null;
  adresse_intervention?: string | null;
  email?: string | null;
  telephone?: string | null;
}
interface LigneDoc {
  id?: string;
  section?: string;
  designation: string;
  unite?: string;
  quantite?: number;
  prix_unitaire_ht?: number;
  total_ht?: number;
  tva?: number;
  option?: boolean;
}
export interface Document {
  type: "devis" | "facture";
  type_facture?: "facture" | "acompte" | "solde";
  numero: string;
  statut?: string;
  objet?: string | null;
  reference?: string | null;
  devis_numero?: string | null;
  emis_le?: string | null;
  emise_le?: string | null;
  valide_jusqu?: string | null;
  date_echeance?: string | null;
  vendeur: DocVendeur;
  acheteur: DocAcheteur;
  sections?: { id: string; titre: string; lignes: LigneDoc[] }[];
  lignes?: LigneDoc[];
  options_choisies?: string[];
  remise_ht?: number | null;
  ventilation_tva?: { taux: number; base_ht: number; montant_tva: number; remise_ht?: number }[];
  total_ht?: number | null;
  montant_tva?: number | null;
  total_ttc?: number | null;
  acompte_pct?: number | null;
  montant_acompte_ttc?: number | null;
  montant_deja_facture_ttc?: number | null;
  conditions?: string | null;
  conditions_paiement?: string | null;
  signe_at?: string | null;
  signataire_nom?: string | null;
  signature_image?: string | null;
  empreinte?: string | null;
  chantier?: { date_debut: string; date_fin: string; reserves?: string | null } | null;
}

const UNITE: Record<string, string> = { u: "u", m: "m", m2: "m²", ml: "ml", forfait: "forfait", h: "h" };
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/** Texte compatible avec la police standard du PDF (WinAnsi). */
export function nettoyer(s: unknown): string {
  return String(s ?? "")
    .replace(/[\u202F\u2009\u2007]/g, " ")
    .replace(/[\u2192\u21D2]/g, "->")
    .replace(/[\u2264]/g, "<=")
    .replace(/[\u2265]/g, ">=")
    .replace(/\r?\n/g, " ")
    .split("")
    .map((c) => (c.charCodeAt(0) <= 0xff || WIN_ANSI_EXTRA.includes(c) ? c : "?"))
    .join("");
}
const eur = (n: unknown) => nettoyer(new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0));
const nombre = (n: unknown) => nettoyer(new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(Number(n) || 0));
const date = (iso?: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "");
const pct = (n: unknown) => `${String(Number(n) || 0).replace(".", ",")} %`;

function couleur(hex?: string | null) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0.76, 0.25, 0.05);
}

async function chargerImage(pdf: PDFDocument, src: string | null | undefined, base: string): Promise<PDFImage | null> {
  if (!src) return null;
  try {
    let octets: Uint8Array;
    if (src.startsWith("data:image/")) {
      octets = Uint8Array.from(Buffer.from(src.split(",")[1] ?? "", "base64"));
    } else {
      const url = src.startsWith("/") ? `${base}${src}` : src;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      octets = new Uint8Array(await r.arrayBuffer());
    }
    // PNG : signature 89 50 4E 47 ; JPEG : FF D8
    if (octets[0] === 0x89 && octets[1] === 0x50) return await pdf.embedPng(octets);
    if (octets[0] === 0xff && octets[1] === 0xd8) return await pdf.embedJpg(octets);
    return null;
  } catch {
    return null;
  }
}

class Mise {
  page!: PDFPage;
  y = 0;
  readonly marge = 42;
  readonly largeur = 595.28;
  readonly hauteur = 841.89;
  pages: PDFPage[] = [];
  constructor(readonly pdf: PDFDocument, readonly f: PDFFont, readonly fb: PDFFont, readonly accent: ReturnType<typeof rgb>) {
    this.nouvelle();
  }
  nouvelle() {
    this.page = this.pdf.addPage([this.largeur, this.hauteur]);
    this.pages.push(this.page);
    this.y = this.hauteur - this.marge;
  }
  place(h: number) {
    if (this.y - h < 70) this.nouvelle();
  }
  texte(t: string, x: number, taille = 9, gras = false, c = rgb(0.1, 0.1, 0.12)) {
    this.page.drawText(nettoyer(t), { x, y: this.y, size: taille, font: gras ? this.fb : this.f, color: c });
  }
  droite(t: string, xDroite: number, taille = 9, gras = false, c = rgb(0.1, 0.1, 0.12)) {
    const s = nettoyer(t);
    const w = (gras ? this.fb : this.f).widthOfTextAtSize(s, taille);
    this.page.drawText(s, { x: xDroite - w, y: this.y, size: taille, font: gras ? this.fb : this.f, color: c });
  }
  couper(t: string, taille: number, largeur: number, gras = false): string[] {
    const font = gras ? this.fb : this.f;
    const mots = nettoyer(t).split(" ");
    const lignes: string[] = [];
    let cur = "";
    for (const m of mots) {
      const essai = cur ? `${cur} ${m}` : m;
      if (font.widthOfTextAtSize(essai, taille) > largeur && cur) {
        lignes.push(cur);
        cur = m;
      } else cur = essai;
    }
    if (cur) lignes.push(cur);
    return lignes.length ? lignes : [""];
  }
  paragraphe(t: string, x: number, largeur: number, taille = 8.5, gras = false, c = rgb(0.3, 0.32, 0.36)) {
    for (const l of this.couper(t, taille, largeur, gras)) {
      this.place(taille + 3);
      this.texte(l, x, taille, gras, c);
      this.y -= taille + 3;
    }
  }
  trait(y = this.y, epaisseur = 0.5, c = rgb(0.85, 0.86, 0.88)) {
    this.page.drawLine({ start: { x: this.marge, y }, end: { x: this.largeur - this.marge, y }, thickness: epaisseur, color: c });
  }
}

export async function genererPdf(doc: Document, base: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const titreDoc = doc.type === "devis" ? "DEVIS" : doc.type_facture === "acompte" ? "FACTURE D'ACOMPTE" : "FACTURE";
  pdf.setTitle(`${titreDoc} ${doc.numero}`);
  pdf.setAuthor(nettoyer(doc.vendeur.raison_sociale));
  pdf.setProducer("Application artisans");
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = couleur(doc.vendeur.couleur);
  const gris = rgb(0.38, 0.4, 0.45);
  const m = new Mise(pdf, f, fb, accent);
  const xd = m.largeur - m.marge;
  const v = doc.vendeur;
  const a = doc.acheteur;

  // ——— En-tête : logo, entreprise, titre ———
  const logo = await chargerImage(pdf, v.logo_url, base);
  const yHaut = m.y;
  if (logo) {
    const d = logo.scaleToFit(70, 50);
    m.page.drawImage(logo, { x: m.marge, y: yHaut - d.height, width: d.width, height: d.height });
  }
  const xEnt = logo ? m.marge + 82 : m.marge;
  m.y = yHaut - 10;
  m.texte(v.raison_sociale ?? "", xEnt, 12, true);
  m.y -= 13;
  for (const l of [v.adresse, [v.telephone, v.email].filter(Boolean).join(" · "), v.siret && `SIRET ${v.siret}`, v.tva_intracom && `TVA ${v.tva_intracom}`]) {
    if (!l) continue;
    m.texte(l, xEnt, 8, false, gris);
    m.y -= 10.5;
  }
  const yBas = m.y;
  m.y = yHaut - 12;
  m.droite(titreDoc, xd, 18, true, accent);
  m.y -= 16;
  m.droite(`N° ${doc.numero}`, xd, 10, true);
  m.y -= 12;
  m.droite(`Date : ${date(doc.type === "devis" ? doc.emis_le : doc.emise_le)}`, xd, 8.5, false, gris);
  if (doc.type === "devis" && doc.valide_jusqu) {
    m.y -= 10.5;
    m.droite(`Valable jusqu'au ${date(doc.valide_jusqu)}`, xd, 8.5, false, gris);
  }
  if (doc.type === "facture" && doc.date_echeance) {
    m.y -= 10.5;
    m.droite(`Échéance : ${date(doc.date_echeance)}`, xd, 8.5, false, gris);
  }
  if (doc.devis_numero && doc.type === "facture") {
    m.y -= 10.5;
    m.droite(`Devis ${doc.devis_numero}`, xd, 8.5, false, gris);
  }
  m.y = Math.min(yBas, m.y) - 16;

  // ——— Client ———
  const yClient = m.y;
  m.page.drawRectangle({ x: m.largeur / 2, y: yClient - 62, width: m.largeur / 2 - m.marge, height: 70, color: rgb(0.96, 0.96, 0.97) });
  m.y = yClient - 4;
  const xc = m.largeur / 2 + 10;
  m.texte(a.type_client === "professionnel" ? "Client professionnel" : "Client", xc, 7.5, true, gris);
  m.y -= 12;
  m.texte(a.nom ?? "", xc, 10, true);
  m.y -= 11;
  for (const l of [a.adresse_facturation, a.type_client === "professionnel" && a.siren ? `SIREN ${a.siren}` : null, a.type_client === "professionnel" && a.tva_intracom ? `TVA ${a.tva_intracom}` : null, a.email]) {
    if (!l) continue;
    for (const x of m.couper(l, 8.5, m.largeur / 2 - m.marge - 20)) {
      m.texte(x, xc, 8.5, false, gris);
      m.y -= 10;
    }
  }
  m.y = Math.min(m.y, yClient - 66) - 8;
  if (a.adresse_intervention && a.adresse_intervention !== a.adresse_facturation) {
    m.texte(`Adresse des travaux : ${a.adresse_intervention}`, m.marge, 8.5, false, gris);
    m.y -= 12;
  }
  if (doc.objet) {
    m.paragraphe(`Objet : ${doc.objet}`, m.marge, m.largeur - 2 * m.marge, 9.5, true, rgb(0.1, 0.1, 0.12));
    m.y -= 4;
  }

  // ——— Tableau des lignes ———
  const cols = { des: m.marge + 6, qte: 360, pu: 440, tva: 478, tot: xd - 6 };
  const entete = () => {
    m.place(30);
    m.page.drawRectangle({ x: m.marge, y: m.y - 5, width: m.largeur - 2 * m.marge, height: 18, color: accent, opacity: 0.12 });
    m.texte("Désignation", cols.des, 8, true);
    m.droite("Qté", cols.qte, 8, true);
    m.droite("PU HT", cols.pu, 8, true);
    m.droite("TVA", cols.tva + 18, 8, true);
    m.droite("Total HT", cols.tot, 8, true);
    m.y -= 20;
  };
  const ligne = (l: LigneDoc, statutOption?: "propose" | "retenu") => {
    const desLignes = m.couper((statutOption ? `[Option${statutOption === "retenu" ? " retenue" : ""}] ` : "") + l.designation, 8.5, cols.qte - cols.des - 60);
    m.place(desLignes.length * 10.5 + 6);
    if (m.y > m.hauteur - m.marge - 5) entete();
    const yL = m.y;
    const c = statutOption === "propose" ? gris : rgb(0.1, 0.1, 0.12);
    desLignes.forEach((t, i) => {
      m.y = yL - i * 10.5;
      m.texte(t, cols.des, 8.5, false, c);
    });
    m.y = yL;
    m.droite(`${nombre(l.quantite)} ${UNITE[l.unite ?? "u"] ?? l.unite ?? ""}`, cols.qte, 8.5, false, c);
    m.droite(eur(l.prix_unitaire_ht), cols.pu, 8.5, false, c);
    m.droite(pct(l.tva), cols.tva + 18, 8.5, false, c);
    m.droite(eur(l.total_ht ?? (Number(l.quantite) || 0) * (Number(l.prix_unitaire_ht) || 0)), cols.tot, 8.5, statutOption !== "propose", c);
    m.y = yL - desLignes.length * 10.5 - 6;
    m.trait(m.y + 9, 0.3);
  };

  entete();
  const choisies = new Set(doc.options_choisies ?? []);
  if (doc.type === "devis" && doc.sections?.length) {
    for (const s of doc.sections) {
      m.place(28);
      m.texte(s.titre, m.marge + 2, 9.5, true, accent);
      m.y -= 14;
      for (const l of s.lignes) {
        const montant = Math.round((Number(l.quantite) || 0) * (Number(l.prix_unitaire_ht) || 0) * 100) / 100;
        ligne({ ...l, total_ht: montant }, l.option ? (choisies.has(l.id ?? "") ? "retenu" : doc.signe_at ? undefined : "propose") : undefined);
      }
      m.y -= 4;
    }
  } else {
    let section = "";
    for (const l of doc.lignes ?? []) {
      if (l.section && l.section !== section) {
        section = l.section;
        m.place(28);
        m.texte(section, m.marge + 2, 9.5, true, accent);
        m.y -= 14;
      }
      ligne(l);
    }
  }

  // ——— Totaux ———
  const blocTotaux: [string, string, boolean][] = [];
  const brut = (doc.ventilation_tva ?? []).reduce((s, x) => s + Number(x.base_ht) + Number(x.remise_ht ?? 0), 0);
  if (Number(doc.remise_ht) > 0) {
    blocTotaux.push(["Total HT avant remise", eur(brut), false]);
    blocTotaux.push(["Remise", `- ${eur(doc.remise_ht)}`, false]);
  }
  blocTotaux.push(["Total HT", eur(doc.total_ht), true]);
  for (const t of doc.ventilation_tva ?? []) blocTotaux.push([`TVA ${pct(t.taux)} sur ${eur(t.base_ht)}`, eur(t.montant_tva), false]);
  blocTotaux.push([doc.type_facture === "solde" ? "Reste à payer TTC" : "Total TTC", eur(doc.total_ttc), true]);
  if (doc.type === "devis" && Number(doc.acompte_pct) > 0) blocTotaux.push([`Acompte à la signature (${pct(doc.acompte_pct)})`, eur(doc.montant_acompte_ttc), false]);
  if (doc.type_facture === "solde" && Number(doc.montant_deja_facture_ttc) > 0) blocTotaux.push(["Acompte déjà facturé (TTC)", eur(doc.montant_deja_facture_ttc), false]);
  if (doc.type === "devis" && !doc.signe_at && (doc.sections ?? []).some((s) => s.lignes.some((l) => l.option))) {
    blocTotaux.push(["Options : ajoutées si vous les choisissez", "", false]);
  }
  m.place(blocTotaux.length * 14 + 16);
  m.y -= 6;
  for (const [l, val, gras] of blocTotaux) {
    if (gras) m.page.drawRectangle({ x: 330, y: m.y - 4, width: xd - 330, height: 16, color: accent, opacity: 0.1 });
    m.texte(l, 336, gras ? 10 : 8.5, gras);
    if (val) m.droite(val, cols.tot, gras ? 10 : 8.5, gras);
    m.y -= gras ? 17 : 13;
  }
  m.y -= 8;

  // ——— Conditions et mentions ———
  const mentions: string[] = [];
  if (doc.type === "devis") {
    if (doc.conditions) mentions.push(`Conditions : ${doc.conditions}`);
    mentions.push(`Devis gratuit, valable jusqu'au ${date(doc.valide_jusqu)}. Le taux de TVA réduit suppose un logement achevé depuis plus de 2 ans (attestation du client).`);
  } else {
    if (doc.conditions_paiement) mentions.push(`Conditions de paiement : ${doc.conditions_paiement}`);
    mentions.push("En cas de retard de paiement, pénalités au taux de 3 fois le taux d'intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement (clients professionnels).");
    if (doc.chantier) mentions.push(`Travaux réalisés du ${date(doc.chantier.date_debut)} au ${date(doc.chantier.date_fin)}.${doc.chantier.reserves ? ` Réserves : ${doc.chantier.reserves}` : ""}`);
  }
  if (v.assurance?.assureur || v.assurance?.numero) {
    mentions.push(`Assurance décennale : ${[v.assurance.assureur, v.assurance.numero && `contrat n° ${v.assurance.numero}`, v.assurance.zone && `zone couverte : ${v.assurance.zone}`].filter(Boolean).join(", ")}.`);
  }
  for (const t of mentions) m.paragraphe(t, m.marge, m.largeur - 2 * m.marge, 7.8);

  // ——— Signature (devis) ———
  if (doc.type === "devis") {
    m.place(110);
    m.y -= 10;
    const yS = m.y;
    m.page.drawRectangle({ x: 330, y: yS - 92, width: xd - 330, height: 100, borderColor: rgb(0.8, 0.8, 0.82), borderWidth: 0.8 });
    m.texte("Bon pour accord", 338, 9, true);
    m.y -= 12;
    if (doc.signe_at) {
      m.texte(`Signé électroniquement le ${date(doc.signe_at)}`, 338, 7.5, false, gris);
      m.y -= 10;
      m.texte(`par ${doc.signataire_nom ?? ""}`, 338, 7.5, false, gris);
      const sig = await chargerImage(pdf, doc.signature_image, base);
      if (sig) {
        const d = sig.scaleToFit(xd - 350, 50);
        m.page.drawImage(sig, { x: 338, y: yS - 88, width: d.width, height: d.height });
      }
    } else {
      m.texte("Date, nom et signature du client,", 338, 7.5, false, gris);
      m.y -= 10;
      m.texte("précédés de la mention « Bon pour accord »", 338, 7.5, false, gris);
    }
    m.y = yS - 100;
    if (doc.empreinte) {
      m.y -= 6;
      m.paragraphe(`Empreinte SHA-256 du devis signé : ${doc.empreinte}`, m.marge, m.largeur - 2 * m.marge, 6.5);
    }
  }

  // ——— Pied de page ———
  const total = m.pages.length;
  m.pages.forEach((p, i) => {
    const pied = nettoyer([v.raison_sociale, v.siret && `SIRET ${v.siret}`, v.adresse].filter(Boolean).join(" · "));
    p.drawText(pied, { x: m.marge, y: 30, size: 7, font: f, color: gris });
    const n = `Page ${i + 1}/${total}`;
    p.drawText(n, { x: xd - f.widthOfTextAtSize(n, 7), y: 30, size: 7, font: f, color: gris });
  });
  return pdf.save();
}

export const nomPdf = (doc: Pick<Document, "numero">) => `${doc.numero.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
