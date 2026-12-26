import "server-only";
import { n8nConfig, ConfigError } from "@/lib/env";
import { ReponseAgentSchema, type CodeErreur, type ReponseAgent, type TypeAgent } from "./types";

/** Corps attendu par le webhook n8n (cf. nœud « Normaliser entree »). */
export interface PayloadN8n {
  message: string;
  type_demande?: TypeAgent;
  client?: { nom: string; telephone: string; email: string; adresse: string };
  intervention?: { date: string; technicien: string; constat: string; travaux: string[]; materiel: string[] };
  artisan_id: string;
  // ——— Cycle de vie d'une demande créée par l'application ———
  /** Référence de la demande (DEM-AAAA-NNNNN) */
  reference?: string;
  /** Demande existante : n8n journalise le traitement au lieu de créer une nouvelle demande */
  demande_id?: string;
  /** Numéros officiels attribués par la base (numérotation continue par entreprise) */
  numero_devis?: string;
  numero_facture?: string;
  /** Lien personnel de signature du devis, ajouté à l'email */
  lien_signature?: string;
  /** Canal d'envoi au client (« email » aujourd'hui, « sms » plus tard) */
  canal?: "email" | "sms";
  /** Interventions déjà planifiées (planning) */
  creneaux_occupes?: { technicien_id: string; debut: string; fin: string }[];
  /** Techniciens de l'entreprise (utilisé par le mode simulé ; n8n relit les siens en base) */
  techniciens?: { id: string; nom: string; disponible?: boolean }[];
  // ——— Mode travaux ———
  /** Détails du projet (qualification_projet, devis_travaux) */
  projet?: {
    type_travaux: string | null;
    type_logement: string | null;
    anciennete_logement: string | null;
    quantites: string | null;
    delai_souhaite: string | null;
    budget_indicatif: string | null;
    nb_photos: number;
    qualification?: unknown;
  };
  /** Bibliothèque d'ouvrages de l'entreprise : seuls prix autorisés pour le brouillon de devis */
  bibliotheque?: {
    id: string;
    code: string | null;
    categorie: string;
    designation: string;
    unite: string;
    prix_unitaire_ht: number;
    tva_defaut: number;
    part_fourniture_pct: number;
  }[];
  /** Document préparé par l'application, que n8n envoie par email (envoi_document) */
  document?: {
    type: "devis" | "facture_acompte" | "facture_solde";
    numero: string;
    objet_email: string;
    message: string;
    lien_signature?: string | null;
    lien_avis?: string | null;
    pdf_nom: string;
    pdf_base64: string;
  };
}

export type ResultatAppel =
  | { ok: true; data: ReponseAgent; dureeMs: number }
  | { ok: false; code: CodeErreur; message: string; httpStatus?: number; dureeMs: number };

/**
 * Appelle le workflow n8n. Exécuté uniquement sur le serveur : l'URL et le secret
 * ne sont jamais envoyés au navigateur.
 */
export async function appelerAgent(payload: PayloadN8n): Promise<ResultatAppel> {
  const debut = Date.now();
  const duree = () => Date.now() - debut;
  let cfg: ReturnType<typeof n8nConfig>;
  try {
    cfg = n8nConfig();
  } catch (e) {
    return { ok: false, code: "config", message: e instanceof ConfigError ? e.message : "Configuration n8n invalide.", dureeMs: 0 };
  }

  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-okto-key": cfg.secret },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(cfg.timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        ok: false,
        code: "timeout",
        message: `L'agent n'a pas répondu en ${Math.round(cfg.timeoutMs / 1000)} secondes. Le traitement continue peut-être dans n8n : vérifiez l'historique dans un instant avant de relancer.`,
        dureeMs: duree(),
      };
    }
    return { ok: false, code: "reseau", message: "Impossible de joindre le serveur n8n (réseau ou URL incorrecte).", dureeMs: duree() };
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, code: "secret_refuse", httpStatus: res.status, message: "n8n a refusé le secret : vérifiez N8N_WEBHOOK_SECRET (en-tête x-okto-key).", dureeMs: duree() };
  }
  if (res.status === 404) {
    return { ok: false, code: "webhook_introuvable", httpStatus: 404, message: "Webhook introuvable : le workflow est peut-être désactivé, ou l'URL N8N_WEBHOOK_URL est incorrecte.", dureeMs: duree() };
  }
  if (!res.ok) {
    return {
      ok: false,
      code: "erreur_workflow",
      httpStatus: res.status,
      message: `Le workflow a échoué (HTTP ${res.status}). Une étape a peut-être planté (email, agenda ou enregistrement) : consultez les exécutions dans n8n.`,
      dureeMs: duree(),
    };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { ok: false, code: "reponse_illisible", httpStatus: res.status, message: "La réponse de n8n n'est pas du JSON.", dureeMs: duree() };
  }
  const parsed = ReponseAgentSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, code: "reponse_illisible", httpStatus: res.status, message: "La réponse de n8n ne respecte pas le format attendu.", dureeMs: duree() };
  }
  // Mode travaux : un workflow n8n antérieur à la v3 ne connaît pas ces types et les confie à un agent urgence
  // (réponse « devis » de serrurerie). On refuse cette réponse plutôt que de l'afficher.
  const typesTravaux = ["qualification_projet", "devis_travaux", "envoi_document"];
  if (payload.type_demande && typesTravaux.includes(payload.type_demande) && parsed.data.type_demande !== payload.type_demande) {
    return {
      ok: false,
      code: "erreur_workflow",
      httpStatus: res.status,
      message:
        "Le workflow n8n en service ne connaît pas encore le mode travaux : importez docs/n8n/AgentMultiUrgence-v3.json dans n8n (procédure : docs/n8n/CONTRAT.md).",
      dureeMs: duree(),
    };
  }
  return { ok: true, data: parsed.data, dureeMs: duree() };
}

/** Code HTTP renvoyé par notre route pour chaque erreur. */
export const HTTP_STATUS: Record<CodeErreur, number> = {
  non_connecte: 401,
  compte_non_active: 403,
  validation: 400,
  limite: 429,
  config: 500,
  timeout: 504,
  secret_refuse: 502,
  webhook_introuvable: 502,
  erreur_workflow: 502,
  reponse_illisible: 502,
  reseau: 502,
  base: 422,
};
