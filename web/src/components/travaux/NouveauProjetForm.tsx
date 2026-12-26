"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Send, Sparkles } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea, cn } from "@/components/ui";
import { Attente, TITRE_ERREUR, appelLong } from "@/components/Attente";
import { ChoixPhotos } from "./ChoixPhotos";
import { envoyerPhotos } from "./photos";
import type { ApiReponse } from "@/lib/agent/types";

const TYPES: Record<string, string[]> = {
  plomberie: ["Rénovation de salle de bain", "Remplacement de chauffe-eau", "Remplacement de WC", "Recherche de fuite", "Création d'un point d'eau"],
  electricite: ["Mise aux normes du tableau électrique", "Rénovation électrique complète", "Ajout de prises et éclairages", "Installation de radiateurs électriques", "VMC"],
  chauffage: ["Remplacement de radiateurs", "Pompe à chaleur", "Désembouage", "Entretien de chaudière"],
};

const EXEMPLE = {
  client: { nom: "Sophie Laurent (fictive)", telephone: "06 12 34 56 78", email: "sophie.laurent@client.example", adresse: "14 rue des Lilas, 69003 Lyon", type_client: "particulier" as const, siren: "", tva_intracom: "", adresse_facturation: "" },
  details: { type_travaux: "Rénovation de salle de bain", type_logement: "appartement", anciennete_logement: "plus_2_ans", quantites: "Salle de bain de 6 m², douche 90 × 90", delai_souhaite: "Avant fin février", budget_indicatif: "6 000 à 8 000 €" },
  message: "Remplacer la baignoire par une douche à l'italienne, changer le meuble vasque et le mitigeur, refaire les évacuations. Prévoir aussi un sèche-serviettes si possible.",
};

const videClient = { nom: "", telephone: "", email: "", adresse: "", type_client: "particulier" as "particulier" | "professionnel", siren: "", tva_intracom: "", adresse_facturation: "" };
const videDetails = { type_travaux: "", type_logement: "", anciennete_logement: "", quantites: "", delai_souhaite: "", budget_indicatif: "" };

/** Nouveau projet (mode travaux) : client, détails utiles au devis (dont la TVA), photos, puis analyse par l'IA. */
export function NouveauProjetForm({ artisanId, corpsMetier }: { artisanId: string; corpsMetier: string | null }) {
  const [client, setClient] = useState(videClient);
  const [details, setDetails] = useState(videDetails);
  const [message, setMessage] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [etape, setEtape] = useState<null | "creation" | "photos" | "analyse">(null);
  const [progression, setProgression] = useState("");
  const [reponse, setReponse] = useState<ApiReponse | null>(null);
  const router = useRouter();

  const erreurs = reponse && !reponse.ok && reponse.code === "validation" ? (reponse.details ?? {}) : {};
  const suggestions = TYPES[corpsMetier ?? ""] ?? [...TYPES.plomberie, ...TYPES.electricite];

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setReponse(null);
    setEtape("creation");
    const r = (await appelLong<ApiReponse>("/api/projets", { message, client, details })) as ApiReponse;
    if (!r.ok) {
      if (r.code === "non_connecte") router.push("/connexion?suivant=/demandes/nouvelle");
      setReponse(r);
      setEtape(null);
      return;
    }
    if (photos.length) {
      setEtape("photos");
      const { erreurs } = await envoyerPhotos(photos, { artisanId, demandeId: r.demandeId, categorie: "demande" }, (f, t) => setProgression(`${f} / ${t}`));
      if (erreurs.length) console.warn("Photos non envoyées :", erreurs);
    }
    setEtape("analyse");
    await appelLong<ApiReponse>(`/api/projets/${r.demandeId}/qualifier`);
    router.push(`/demandes/${r.demandeId}?cree=1`);
  }

  if (etape) {
    return (
      <div className="max-w-2xl">
        {etape === "creation" && <Attente titre="Création du projet" dureeHabituelle={3} />}
        {etape === "photos" && <Attente titre={`Envoi des photos (${progression})`} dureeHabituelle={10} />}
        {etape === "analyse" && <Attente titre="Analyse de la demande par l’IA" dureeHabituelle={15} detail="Informations manquantes, visite technique conseillée ou non, taux de TVA probable." />}
      </div>
    );
  }

  const pro = client.type_client === "professionnel";
  return (
    <form onSubmit={envoyer} className="max-w-2xl space-y-4" noValidate>
      {reponse && !reponse.ok && (
        <Alert tone={reponse.code === "validation" ? "warn" : "bad"} title={TITRE_ERREUR[reponse.code] ?? "Erreur"}>
          <p>{reponse.message}</p>
          {reponse.demandeId && (
            <Link href={`/demandes/${reponse.demandeId}`} className="mt-1 inline-block font-semibold underline">
              Ouvrir le projet
            </Link>
          )}
        </Alert>
      )}

      <button
        type="button"
        onClick={() => {
          setClient(EXEMPLE.client);
          setDetails(EXEMPLE.details);
          setMessage(EXEMPLE.message);
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted hover:border-accent hover:text-fg"
      >
        <Sparkles className="size-3.5" /> Remplir avec un exemple
      </button>

      <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <div className="flex items-center justify-between sm:col-span-2">
          <h2 className="font-display font-bold">Client</h2>
          <div className="inline-flex rounded-md border border-border p-0.5 text-xs font-semibold" role="group" aria-label="Type de client">
            {(["particulier", "professionnel"] as const).map((t) => (
              <button key={t} type="button" onClick={() => setClient({ ...client, type_client: t })} className={cn("rounded px-2.5 py-1.5", client.type_client === t ? "bg-ink text-ink-fg" : "text-muted")} aria-pressed={client.type_client === t}>
                {t === "particulier" ? "Particulier" : "Professionnel"}
              </button>
            ))}
          </div>
        </div>
        <Field label={pro ? "Raison sociale" : "Nom"} htmlFor="client_nom" error={erreurs["client.nom"]}>
          <Input id="client_nom" value={client.nom} onChange={(e) => setClient({ ...client, nom: e.target.value })} autoComplete="off" required />
        </Field>
        <Field label="Téléphone" htmlFor="client_tel" error={erreurs["client.telephone"]}>
          <Input id="client_tel" type="tel" inputMode="tel" value={client.telephone} onChange={(e) => setClient({ ...client, telephone: e.target.value })} autoComplete="off" />
        </Field>
        <Field label="Email" htmlFor="client_email" error={erreurs["client.email"]} hint="Nécessaire pour envoyer le devis." className="sm:col-span-2">
          <Input id="client_email" type="email" value={client.email} onChange={(e) => setClient({ ...client, email: e.target.value })} autoComplete="off" />
        </Field>
        <Field label="Adresse du chantier" htmlFor="client_adresse" error={erreurs["client.adresse"]} className="sm:col-span-2">
          <Input id="client_adresse" value={client.adresse} onChange={(e) => setClient({ ...client, adresse: e.target.value })} autoComplete="off" required />
        </Field>
        {pro && (
          <>
            <Field label="SIREN" htmlFor="client_siren" error={erreurs["client.siren"]}>
              <Input id="client_siren" inputMode="numeric" value={client.siren} onChange={(e) => setClient({ ...client, siren: e.target.value })} />
            </Field>
            <Field label="N° de TVA intracommunautaire" htmlFor="client_tva">
              <Input id="client_tva" value={client.tva_intracom} onChange={(e) => setClient({ ...client, tva_intracom: e.target.value })} />
            </Field>
            <Field label="Adresse de facturation" htmlFor="client_fact" hint="Si différente de l’adresse du chantier." className="sm:col-span-2">
              <Input id="client_fact" value={client.adresse_facturation} onChange={(e) => setClient({ ...client, adresse_facturation: e.target.value })} />
            </Field>
          </>
        )}
      </Card>

      <Card className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
        <h2 className="font-display font-bold sm:col-span-2">Projet</h2>
        <Field label="Type de travaux" htmlFor="type_travaux" className="sm:col-span-2">
          <Input id="type_travaux" list="types_travaux" value={details.type_travaux} onChange={(e) => setDetails({ ...details, type_travaux: e.target.value })} placeholder="Ex. : rénovation de salle de bain" />
          <datalist id="types_travaux">
            {suggestions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </Field>
        <Field label="Description" htmlFor="message" error={erreurs.message} hint="Ce que souhaite le client, l’existant, les contraintes." className="sm:col-span-2">
          <Textarea id="message" value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={4000} required />
        </Field>
        <Field label="Type de logement" htmlFor="type_logement">
          <Select id="type_logement" value={details.type_logement} onChange={(e) => setDetails({ ...details, type_logement: e.target.value })}>
            <option value="">Non précisé</option>
            <option value="maison">Maison</option>
            <option value="appartement">Appartement</option>
            <option value="local_professionnel">Local professionnel</option>
            <option value="autre">Autre</option>
          </Select>
        </Field>
        <Field label="Ancienneté du logement" htmlFor="anciennete" hint="Détermine le taux de TVA (10 % au-delà de 2 ans).">
          <Select id="anciennete" value={details.anciennete_logement} onChange={(e) => setDetails({ ...details, anciennete_logement: e.target.value })}>
            <option value="">Non précisée</option>
            <option value="plus_2_ans">Plus de 2 ans</option>
            <option value="moins_2_ans">Moins de 2 ans</option>
            <option value="inconnue">Le client ne sait pas</option>
          </Select>
        </Field>
        <Field label="Surfaces ou quantités" htmlFor="quantites" hint="Si elles sont connues." className="sm:col-span-2">
          <Input id="quantites" value={details.quantites} onChange={(e) => setDetails({ ...details, quantites: e.target.value })} placeholder="Ex. : 6 m², 3 radiateurs" />
        </Field>
        <Field label="Délai souhaité" htmlFor="delai">
          <Input id="delai" value={details.delai_souhaite} onChange={(e) => setDetails({ ...details, delai_souhaite: e.target.value })} placeholder="Ex. : avant l’été" />
        </Field>
        <Field label="Budget indicatif" htmlFor="budget">
          <Input id="budget" value={details.budget_indicatif} onChange={(e) => setDetails({ ...details, budget_indicatif: e.target.value })} placeholder="Ex. : 5 000 €" />
        </Field>
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-sm font-semibold">Photos</span>
          <ChoixPhotos fichiers={photos} onChange={setPhotos} />
        </div>
      </Card>

      <div className="sticky bottom-16 -mx-4 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <Button type="submit" variant="primary" className="h-12 w-full text-base" disabled={message.trim().length < 5 || client.nom.trim().length < 2}>
          <Send /> Créer le projet
        </Button>
      </div>
    </form>
  );
}
