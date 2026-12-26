import "server-only";
import { randomBytes } from "node:crypto";
import { createAuthClient } from "./supabase/server";
import { mockMode } from "./env";
import { appelerAgent, type PayloadN8n, type ResultatAppel } from "./agent/n8n";
import { appelerAgentSimule } from "./agent/mock";
import { DevisTravauxSchema, QualificationSchema, erreurAgent, type DevisTravauxIa, type Qualification } from "./agent/types";
import { sectionsDepuis, UNITES, type SectionDevis, type Unite } from "./devis-calcul";
import type { Issue } from "./cycle";

/** Mode « travaux » : lectures (avec la session, donc les règles RLS) et appels aux agents IA. */

const agent = (p: PayloadN8n): Promise<ResultatAppel> => (mockMode() ? appelerAgentSimule(p) : appelerAgent(p));

export interface Ouvrage {
  id: string;
  categorie: string;
  code: string | null;
  designation: string;
  description: string | null;
  unite: Unite;
  prix_unitaire_ht: number;
  part_fourniture_pct: number;
  tva_defaut: number;
  exemple: boolean;
  actif: boolean;
}

export async function listerOuvrages(tous = false): Promise<Ouvrage[]> {
  const db = await createAuthClient();
  let q = db.from("ouvrages").select("id, categorie, code, designation, description, unite, prix_unitaire_ht, part_fourniture_pct, tva_defaut, exemple, actif").order("categorie").order("code").order("designation");
  if (!tous) q = q.eq("actif", true);
  const { data, error } = await q;
  if (error) throw new Error(`Lecture de la bibliothèque impossible : ${error.message}`);
  return (data ?? []).map((o) => ({ ...o, prix_unitaire_ht: Number(o.prix_unitaire_ht), part_fourniture_pct: Number(o.part_fourniture_pct), tva_defaut: Number(o.tva_defaut) })) as Ouvrage[];
}

export interface PhotoProjet {
  id: string;
  chemin: string;
  categorie: "demande" | "visite" | "fin_chantier";
  legende: string | null;
  url: string;
}

/** Adresses d'affichage des photos : lien signé d'une heure (stockage privé) ou image de démo de l'application. */
export async function photosAvecUrl(photos: Omit<PhotoProjet, "url">[]): Promise<PhotoProjet[]> {
  if (!photos.length) return [];
  const db = await createAuthClient();
  const privees = photos.filter((p) => !p.chemin.startsWith("demo/")).map((p) => p.chemin);
  const signees = new Map<string, string>();
  if (privees.length) {
    const { data } = await db.storage.from("photos").createSignedUrls(privees, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signees.set(s.path, s.signedUrl);
  }
  return photos.map((p) => ({ ...p, url: p.chemin.startsWith("demo/") ? `/${p.chemin}` : (signees.get(p.chemin) ?? "") })).filter((p) => p.url);
}

export interface FactureLigne {
  id: string;
  numero: string;
  type: "facture" | "acompte" | "solde";
  statut: "en_preparation" | "emise" | "erreur";
  total_ttc: number | null;
  emise_at: string | null;
  paye_at: string | null;
  email_envoye: boolean;
  created_at: string;
}

export async function lireProjet(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await createAuthClient();
  const { data: demande, error } = await db.from("demandes").select("*, client:clients(*)").eq("id", id).maybeSingle();
  if (error) throw new Error(`Lecture du projet impossible : ${error.message}`);
  if (!demande) return null;
  const [devis, visites, chantier, factures, photos, historique] = await Promise.all([
    db.from("devis").select("*").eq("demande_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("interventions").select("id, technicien_id, debut, fin, statut, constat, technicien:techniciens(nom, couleur)").eq("demande_id", id).eq("nature", "visite").neq("statut", "annulee").order("debut"),
    db.from("chantiers").select("*, equipe:chantier_techniciens(technicien_id, date_debut, date_fin, technicien:techniciens(nom, couleur))").eq("demande_id", id).neq("statut", "annule").maybeSingle(),
    db.from("factures").select("id, numero, type, statut, total_ttc, emise_at, paye_at, email_envoye, created_at").eq("demande_id", id).order("created_at"),
    db.from("photos").select("id, chemin, categorie, legende").eq("demande_id", id).order("created_at"),
    db.from("demande_historique").select("id, etape_avant, etape_apres, auteur_type, commentaire, created_at").eq("demande_id", id).order("id"),
  ]);
  return {
    demande,
    devis: devis.data,
    visites: visites.data ?? [],
    chantier: chantier.data,
    factures: (factures.data ?? []) as FactureLigne[],
    photos: await photosAvecUrl((photos.data ?? []) as Omit<PhotoProjet, "url">[]),
    historique: historique.data ?? [],
  };
}
export type Projet = NonNullable<Awaited<ReturnType<typeof lireProjet>>>;

/** Données du projet transmises aux agents (jamais d'identifiant technique inutile). */
async function contexteProjet(demandeId: string) {
  const db = await createAuthClient();
  const { data: d } = await db.from("demandes").select("*").eq("id", demandeId).maybeSingle();
  if (!d) return null;
  const { count } = await db.from("photos").select("id", { count: "exact", head: true }).eq("demande_id", demandeId);
  return {
    d,
    projet: {
      type_travaux: d.type_travaux, type_logement: d.type_logement, anciennete_logement: d.anciennete_logement,
      quantites: d.quantites, delai_souhaite: d.delai_souhaite, budget_indicatif: d.budget_indicatif, nb_photos: count ?? 0,
      qualification: d.qualification ?? undefined,
    },
    client: { nom: d.client_nom ?? "", telephone: d.client_telephone ?? "", email: d.client_email ?? "", adresse: d.client_adresse ?? "" },
  };
}

/** Analyse de la demande par l'agent « qualification_projet » (informations manquantes, visite conseillée). */
export async function qualifierProjet(demandeId: string): Promise<Issue & { qualification?: Qualification }> {
  const ctx = await contexteProjet(demandeId);
  if (!ctx) return { ok: false, code: "base", message: "Projet introuvable." };
  const res = await agent({
    message: ctx.d.message ?? "",
    type_demande: "qualification_projet",
    artisan_id: ctx.d.artisan_id,
    reference: ctx.d.reference,
    demande_id: demandeId,
    client: ctx.client,
    projet: ctx.projet,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message, demandeId };
  if (!res.data.success || erreurAgent(res.data.resultat)) return { ok: false, code: "reponse_illisible", message: "L'analyse n'a pas abouti. Vous pouvez continuer sans elle.", demandeId };
  const qualification = QualificationSchema.parse(res.data.resultat ?? {});
  const db = await createAuthClient();
  const { error } = await db.rpc("enregistrer_qualification", { p_demande_id: demandeId, p_qualification: qualification });
  if (error) return { ok: false, code: "base", message: error.message, demandeId };
  return { ok: true, demandeId, qualification };
}

const nouvelId = () => `l${randomBytes(4).toString("hex")}`;

/**
 * Convertit le brouillon de l'IA en sections de devis. Règle stricte : prix et unité viennent TOUJOURS de la bibliothèque.
 * Une ligne sans ouvrage correspondant est gardée à 0 € et signalée « à chiffrer » (jamais de prix inventé).
 */
export function convertirBrouillon(ia: DevisTravauxIa, bibliotheque: Ouvrage[]): { sections: SectionDevis[]; avertissements: string[] } {
  const parId = new Map(bibliotheque.map((o) => [o.id, o]));
  const parCode = new Map(bibliotheque.filter((o) => o.code).map((o) => [o.code!.toUpperCase(), o]));
  let aChiffrer = 0;
  const sections = ia.sections
    .map((s, i) => ({
      id: `s${i + 1}`,
      titre: s.titre || "Travaux",
      lignes: s.lignes
        .filter((l) => l.designation || l.ouvrage_id || l.code)
        .map((l) => {
          const o = (l.ouvrage_id && parId.get(l.ouvrage_id)) || (l.code && parCode.get(l.code.toUpperCase())) || null;
          const tva = [20, 10, 5.5].includes(l.tva) ? l.tva : (o?.tva_defaut ?? 10);
          if (!o) aChiffrer++;
          return {
            id: nouvelId(),
            ouvrage_id: o?.id ?? null,
            designation: o ? o.designation : `À chiffrer — ${l.designation}`.slice(0, 300),
            unite: (o?.unite ?? ((UNITES as readonly string[]).includes(l.unite) ? l.unite : "u")) as Unite,
            quantite: Math.max(0, Number(l.quantite) || 0),
            prix_unitaire_ht: o ? o.prix_unitaire_ht : 0,
            tva,
            option: !!l.option,
            part_fourniture_pct: o?.part_fourniture_pct ?? null,
            justification_tva: l.justification_tva || null,
          };
        }),
    }))
    .filter((s) => s.lignes.length);
  const avertissements = [...ia.avertissements];
  if (aChiffrer) avertissements.unshift(`${aChiffrer} ligne(s) sans ouvrage correspondant dans votre bibliothèque : prix à saisir (marquées « À chiffrer »).`);
  return { sections: sectionsDepuis(sections), avertissements };
}

/** Brouillon de devis : création (numéro réservé) puis proposition de l'IA à partir de la bibliothèque. Jamais envoyé ici. */
export async function preparerBrouillon(demandeId: string): Promise<Issue & { devisId?: string }> {
  const db = await createAuthClient();
  const { data: b, error } = await db.rpc("creer_brouillon_devis", { p_demande_id: demandeId });
  if (error || !b) return { ok: false, code: "base", message: error?.message ?? "Brouillon impossible.", demandeId };
  const { devis_id: devisId } = b as { devis_id: string; cree: boolean };

  const { data: existant } = await db.from("devis").select("sections").eq("id", devisId).maybeSingle();
  if (Array.isArray(existant?.sections) && existant.sections.length) return { ok: true, demandeId, devisId };

  const ctx = await contexteProjet(demandeId);
  const bibliotheque = await listerOuvrages();
  if (!ctx) return { ok: false, code: "base", message: "Projet introuvable.", demandeId };
  if (!bibliotheque.length) {
    return { ok: true, demandeId, devisId, avertissement: "Votre bibliothèque d'ouvrages est vide : le devis est à remplir à la main (Paramètres → Bibliothèque)." };
  }
  const res = await agent({
    message: ctx.d.message ?? "",
    type_demande: "devis_travaux",
    artisan_id: ctx.d.artisan_id,
    reference: ctx.d.reference,
    demande_id: demandeId,
    client: ctx.client,
    projet: ctx.projet,
    bibliotheque: bibliotheque.map((o) => ({
      id: o.id, code: o.code, categorie: o.categorie, designation: o.designation, unite: o.unite,
      prix_unitaire_ht: o.prix_unitaire_ht, tva_defaut: o.tva_defaut, part_fourniture_pct: o.part_fourniture_pct,
    })),
  });
  if (!res.ok || !res.data.success || erreurAgent(res.data.resultat)) {
    const message = res.ok ? "L'IA n'a pas produit de brouillon exploitable." : res.message;
    return { ok: true, demandeId, devisId, avertissement: `${message} Le devis est à remplir à la main.` };
  }
  const ia = DevisTravauxSchema.parse(res.data.resultat ?? {});
  const { sections, avertissements } = convertirBrouillon(ia, bibliotheque);
  const { error: e } = await db.rpc("enregistrer_brouillon", {
    p_devis_id: devisId,
    p_contenu: {
      objet: ia.objet || undefined,
      sections,
      avertissements,
      infos_manquantes: ia.infos_manquantes,
      brouillon_ia: { ...ia, recu_le: new Date().toISOString() },
    },
  });
  if (e) return { ok: true, demandeId, devisId, avertissement: `Brouillon de l'IA non enregistré (${e.message}). Le devis est à remplir à la main.` };
  return { ok: true, demandeId, devisId };
}

// ——— Planning des chantiers ———

export interface AffectationPlanning {
  chantier_id: string;
  technicien_id: string;
  date_debut: string;
  date_fin: string;
  chantier: { id: string; titre: string; statut: string; demande_id: string; adresse: string | null; date_debut: string; date_fin: string } | null;
}
export interface VisitePlanning {
  id: string;
  technicien_id: string;
  debut: string;
  fin: string;
  statut: string;
  demande_id: string;
  demande: { client_nom: string | null; reference: string | null } | null;
}
export interface AFixer {
  id: string;
  reference: string | null;
  client_nom: string | null;
  type_travaux: string | null;
  updated_at: string;
}

/** Affectations et visites qui touchent la période [debut, fin] (dates AAAA-MM-JJ), et projets signés à planifier. */
export async function planning(debut: string, fin: string, avecAPlanifier: boolean) {
  const db = await createAuthClient();
  const [aff, vis, ap] = await Promise.all([
    db
      .from("chantier_techniciens")
      .select("chantier_id, technicien_id, date_debut, date_fin, chantier:chantiers!inner(id, titre, statut, demande_id, adresse, date_debut, date_fin)")
      .lte("date_debut", fin)
      .gte("date_fin", debut)
      .neq("chantier.statut", "annule"),
    db
      .from("interventions")
      .select("id, technicien_id, debut, fin, statut, demande_id, demande:demandes(client_nom, reference)")
      .eq("nature", "visite")
      .neq("statut", "annulee")
      .lte("debut", `${fin}T23:59:59Z`)
      .gte("fin", `${debut}T00:00:00Z`),
    avecAPlanifier
      ? db.from("demandes").select("id, reference, client_nom, type_travaux, updated_at").eq("etape", "devis_signe").eq("type_demande", "travaux").order("updated_at")
      : Promise.resolve({ data: [] as AFixer[] }),
  ]);
  if (aff.error) throw new Error(`Lecture du planning impossible : ${aff.error.message}`);
  return {
    affectations: (aff.data ?? []) as unknown as AffectationPlanning[],
    visites: (vis.data ?? []) as unknown as VisitePlanning[],
    aPlanifier: (ap.data ?? []) as AFixer[],
  };
}

export interface ChantierDetail {
  chantier: { id: string; titre: string; adresse: string | null; date_debut: string; date_fin: string; statut: string; notes: string | null; constat: string | null; reserves: string | null };
  projet: { id: string; reference: string; message: string | null; type_travaux: string | null; client_nom: string | null; client_telephone: string | null };
  equipe: { id: string; nom: string; couleur: string | null; date_debut: string; date_fin: string }[];
  travaux: { section: string | null; designation: string; quantite: number; unite: string }[];
  photos: PhotoProjet[];
}

/** Détail d'un chantier pour le technicien affecté (sans aucun prix) ou le gérant. */
export async function chantierDetail(id: string): Promise<ChantierDetail | null> {
  const db = await createAuthClient();
  const { data, error } = await db.rpc("chantier_detail", { p_chantier_id: id });
  if (error || !data) return null;
  const d = data as Omit<ChantierDetail, "photos"> & { photos: Omit<PhotoProjet, "url">[] };
  return { ...d, photos: await photosAvecUrl(d.photos) };
}

/** Chantiers du technicien connecté (RLS : uniquement les siens) entre deux dates. */
export async function mesChantiers(debut: string, fin: string): Promise<ChantierDetail[]> {
  const db = await createAuthClient();
  const { data } = await db.from("chantiers").select("id").in("statut", ["planifie", "en_cours"]).lte("date_debut", fin).gte("date_fin", debut).order("date_debut");
  const details = await Promise.all((data ?? []).map((c) => chantierDetail(c.id)));
  return details.filter((d): d is ChantierDetail => !!d);
}
