"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, CheckCheck, CircleCheck, Hammer, Play, Send, Sparkles, Wallet } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea, cn } from "@/components/ui";
import { Attente, TITRE_ERREUR, appelLong } from "@/components/Attente";
import { demarrerChantier, marquerPayee, planifierChantier, planifierVisite, terminerVisite } from "@/app/(espace)/actions-travaux";
import type { Etat } from "@/app/(espace)/actions";
import type { ApiReponse } from "@/lib/agent/types";
import { ChoixPhotos } from "./ChoixPhotos";
import { envoyerPhotos } from "./photos";

type Tech = { id: string; nom: string; disponible: boolean; couleur: string | null };

/** « Préparer le devis » : brouillon par l'IA à partir de la bibliothèque, puis ouverture de l'éditeur. */
export function PreparerDevis({ demandeId, libelle = "Préparer le devis avec l’IA" }: { demandeId: string; libelle?: string }) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();
  if (enCours) return <Attente titre="Préparation du devis" dureeHabituelle={20} detail="L’IA compose un brouillon à partir de votre bibliothèque d’ouvrages. Vous le relirez avant tout envoi." />;
  return (
    <div className="space-y-2">
      {erreur && <Alert tone="bad">{erreur}</Alert>}
      <Button
        variant="primary"
        className="h-12 w-full text-base sm:w-auto"
        onClick={async () => {
          setEnCours(true);
          setErreur(null);
          const r = (await appelLong<ApiReponse>(`/api/projets/${demandeId}/brouillon`)) as ApiReponse;
          if (r.ok) {
            router.push(`/demandes/${demandeId}/devis${r.avertissement ? `?avertissement=${encodeURIComponent(r.avertissement)}` : ""}`);
            return;
          }
          setEnCours(false);
          setErreur(`${TITRE_ERREUR[r.code] ?? "Erreur"} : ${r.message}`);
        }}
      >
        <Sparkles /> {libelle}
      </Button>
    </div>
  );
}

export function PlanifierVisiteForm({ demandeId, techniciens, jourDefaut }: { demandeId: string; techniciens: Tech[]; jourDefaut: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [etat, action, enCours] = useActionState<Etat, FormData>(planifierVisite, null);
  if (!ouvert)
    return (
      <Button onClick={() => setOuvert(true)} className="w-full sm:w-auto">
        <CalendarPlus /> Planifier une visite technique
      </Button>
    );
  const dispo = techniciens.filter((t) => t.disponible);
  return (
    <Card className="p-4">
      <form action={action} className="space-y-3">
        <h3 className="font-display font-bold">Visite technique</h3>
        <input type="hidden" name="demande_id" value={demandeId} />
        {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Technicien" htmlFor="v_tech" className="col-span-2 sm:col-span-1">
            <Select id="v_tech" name="technicien_id" defaultValue={dispo[0]?.id}>
              {dispo.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date" htmlFor="v_date" className="col-span-2 sm:col-span-1">
            <Input id="v_date" name="date" type="date" defaultValue={jourDefaut} required />
          </Field>
          <Field label="Début" htmlFor="v_debut">
            <Input id="v_debut" name="debut" type="time" step={900} defaultValue="09:00" required />
          </Field>
          <Field label="Fin" htmlFor="v_fin">
            <Input id="v_fin" name="fin" type="time" step={900} defaultValue="10:00" required />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={enCours || !dispo.length}>
            <CalendarPlus /> {enCours ? "Enregistrement…" : "Planifier la visite"}
          </Button>
          <Button variant="ghost" onClick={() => setOuvert(false)}>
            Annuler
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function VisiteFaite({ interventionId, demandeId }: { interventionId: string; demandeId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [etat, action, enCours] = useActionState<Etat, FormData>(terminerVisite, null);
  if (!ouvert)
    return (
      <button type="button" onClick={() => setOuvert(true)} className="text-sm font-semibold text-accent hover:underline">
        Saisir le compte rendu de visite
      </button>
    );
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="intervention_id" value={interventionId} />
      <input type="hidden" name="demande_id" value={demandeId} />
      {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
      <Textarea name="compte_rendu" rows={3} placeholder="Métrés, état de l’existant, contraintes d’accès…" aria-label="Compte rendu de visite" />
      <Button type="submit" disabled={enCours}>
        <CheckCheck /> Enregistrer
      </Button>
    </form>
  );
}

export function PlanifierChantierForm({ demandeId, techniciens, jourDefaut }: { demandeId: string; techniciens: Tech[]; jourDefaut: string }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(planifierChantier, null);
  const dispo = techniciens.filter((t) => t.disponible);
  const [choisis, setChoisis] = useState<string[]>(dispo.slice(0, 1).map((t) => t.id));
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="demande_id" value={demandeId} />
      {choisis.map((t) => (
        <input key={t} type="hidden" name="techniciens" value={t} />
      ))}
      {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Du" htmlFor="c_debut">
          <Input id="c_debut" name="date_debut" type="date" defaultValue={jourDefaut} required />
        </Field>
        <Field label="Au" htmlFor="c_fin">
          <Input id="c_fin" name="date_fin" type="date" defaultValue={jourDefaut} required />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">Équipe</legend>
        <div className="flex flex-wrap gap-2">
          {dispo.map((t) => {
            const actif = choisis.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={actif}
                onClick={() => setChoisis(actif ? choisis.filter((x) => x !== t.id) : [...choisis, t.id])}
                className={cn("inline-flex h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold", actif ? "border-ink bg-ink text-ink-fg" : "border-border bg-surface text-muted")}
              >
                <span className="size-2.5 rounded-full" style={{ background: t.couleur ?? "#64748b" }} /> {t.nom}
              </button>
            );
          })}
        </div>
      </fieldset>
      <Button type="submit" variant="primary" className="h-12 w-full text-base sm:w-auto" disabled={enCours || !choisis.length}>
        <Hammer /> {enCours ? "Enregistrement…" : "Planifier le chantier"}
      </Button>
    </form>
  );
}

export function DemarrerChantier({ chantierId, demandeId }: { chantierId: string; demandeId: string }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(demarrerChantier, null);
  return (
    <form action={action}>
      <input type="hidden" name="chantier_id" value={chantierId} />
      <input type="hidden" name="demande_id" value={demandeId} />
      {etat && !etat.ok && <Alert tone="bad">{etat.message}</Alert>}
      <Button type="submit" disabled={enCours} className="w-full sm:w-auto">
        <Play /> {enCours ? "…" : "Commencer le chantier"}
      </Button>
    </form>
  );
}

/** « Chantier terminé » : constat, réserves, photos de fin → facture de solde envoyée au client avec la demande d'avis. */
export function TerminerChantierForm({ chantierId, demandeId, artisanId }: { chantierId: string; demandeId: string; artisanId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [constat, setConstat] = useState("");
  const [reserves, setReserves] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [etape, setEtape] = useState<null | "photos" | "facture">(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();

  if (etape === "photos") return <Attente titre="Envoi des photos de fin de chantier" dureeHabituelle={10} />;
  if (etape === "facture") return <Attente titre="Facture de solde en cours d’envoi" dureeHabituelle={10} detail="Total signé moins l’acompte, avec un remerciement et le lien pour laisser un avis." />;
  if (!ouvert)
    return (
      <Button variant="primary" className="h-12 w-full text-base sm:w-auto" onClick={() => setOuvert(true)}>
        <CircleCheck /> Chantier terminé
      </Button>
    );
  return (
    <Card className="border-accent/40 p-4">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setErreur(null);
          if (photos.length) {
            setEtape("photos");
            await envoyerPhotos(photos, { artisanId, demandeId, categorie: "fin_chantier", chantierId });
          }
          setEtape("facture");
          const r = (await appelLong<ApiReponse>(`/api/chantiers/${chantierId}/terminer`, { constat, reserves })) as ApiReponse;
          setEtape(null);
          if (!r.ok) setErreur(`${TITRE_ERREUR[r.code] ?? "Erreur"} : ${r.message}`);
          router.refresh();
        }}
      >
        <h3 className="font-display font-bold">Fin de chantier</h3>
        {erreur && <Alert tone="bad">{erreur}</Alert>}
        <Field label="Constat" htmlFor="f_constat" hint="Travaux réalisés, état final.">
          <Textarea id="f_constat" rows={3} value={constat} onChange={(e) => setConstat(e.target.value)} required />
        </Field>
        <Field label="Réserves éventuelles" htmlFor="f_reserves" hint="Laissez vide s’il n’y en a pas.">
          <Textarea id="f_reserves" rows={2} value={reserves} onChange={(e) => setReserves(e.target.value)} />
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-semibold">Photos de fin</span>
          <ChoixPhotos fichiers={photos} onChange={setPhotos} />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" variant="primary" className="h-12 text-base" disabled={constat.trim().length < 3}>
            <Send /> Valider et envoyer la facture
          </Button>
          <Button variant="ghost" onClick={() => setOuvert(false)}>
            Annuler
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function RenvoyerFacture({ factureId }: { factureId: string }) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();
  if (enCours) return <Attente titre="Envoi de la facture" dureeHabituelle={10} />;
  return (
    <div className="space-y-1">
      {erreur && <p className="text-xs font-semibold text-bad">{erreur}</p>}
      <button
        type="button"
        className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
        onClick={async () => {
          setEnCours(true);
          const r = (await appelLong<ApiReponse>(`/api/factures/${factureId}/envoyer`)) as ApiReponse;
          setEnCours(false);
          if (!r.ok) setErreur(r.message);
          router.refresh();
        }}
      >
        <Send className="size-3.5" /> Envoyer au client
      </button>
    </div>
  );
}

export function PaiementFacture({ factureId, demandeId, payee }: { factureId: string; demandeId: string; payee: boolean }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(marquerPayee, null);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="facture_id" value={factureId} />
      <input type="hidden" name="demande_id" value={demandeId} />
      <input type="hidden" name="payee" value={payee ? "0" : "1"} />
      <button type="submit" disabled={enCours} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-fg hover:underline">
        <Wallet className="size-3.5" /> {payee ? "Annuler le paiement" : "Marquer payée"}
      </button>
      {etat && !etat.ok && <span className="ml-2 text-xs text-bad">{etat.message}</span>}
    </form>
  );
}
