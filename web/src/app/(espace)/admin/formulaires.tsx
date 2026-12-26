"use client";

import { useActionState, useState } from "react";
import { Building2, Copy, RotateCcw } from "lucide-react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { CORPS_METIER } from "@/lib/metier";
import { creerEntreprise, reinitialiserDemo, type EtatAdmin } from "./actions";

export function BoutonReinitialiser() {
  const [etat, action, enCours] = useActionState<EtatAdmin>(reinitialiserDemo, null);
  return (
    <form action={action} className="space-y-3">
      <Button type="submit" variant="primary" className="h-12" disabled={enCours}
        onClick={(e) => { if (!confirm("Effacer toutes les données de l’entreprise de démo et les recréer ? Les comptes démo reçoivent un nouveau mot de passe.")) e.preventDefault(); }}>
        <RotateCcw /> {enCours ? "Réinitialisation… (environ 10 secondes)" : "Réinitialiser la démo"}
      </Button>
      {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
    </form>
  );
}

export function MotDePasse({ valeur }: { valeur: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <code className="rounded bg-sunken px-2 py-1 font-mono text-sm">{visible ? valeur : "••••••••••••"}</code>
      <button type="button" className="text-sm font-semibold text-accent underline" onClick={() => setVisible((v) => !v)}>
        {visible ? "Masquer" : "Afficher"}
      </button>
      <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-accent underline" onClick={() => navigator.clipboard?.writeText(valeur)}>
        <Copy className="size-3.5" /> Copier
      </button>
    </span>
  );
}

export function CreerEntrepriseForm() {
  const [etat, action, enCours] = useActionState<EtatAdmin, FormData>(creerEntreprise, null);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Nom de l’entreprise" htmlFor="ce-nom">
        <Input id="ce-nom" name="nom" required maxLength={160} />
      </Field>
      <Field label="Email du gérant" htmlFor="ce-email" hint="Ce sera son identifiant de connexion.">
        <Input id="ce-email" name="email" type="email" required />
      </Field>
      <Field label="Activité" htmlFor="ce-metier">
        <Select id="ce-metier" name="metier" defaultValue="travaux">
          <option value="travaux">Travaux (projets, devis, chantiers)</option>
          <option value="urgence">Dépannage d’urgence</option>
        </Select>
      </Field>
      <Field label="Corps de métier" htmlFor="ce-corps">
        <Select id="ce-corps" name="corps_metier" defaultValue="plomberie">
          <option value="">—</option>
          {Object.entries(CORPS_METIER).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </Select>
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={enCours}>
          <Building2 /> {enCours ? "Création…" : "Créer l’entreprise et le compte gérant"}
        </Button>
      </div>
      {etat && (
        <Alert tone={etat.ok ? "ok" : "bad"} className="sm:col-span-2">
          {etat.message}
          {etat.motDePasse && <p className="mt-2"><MotDePasse valeur={etat.motDePasse} /></p>}
        </Alert>
      )}
    </form>
  );
}
