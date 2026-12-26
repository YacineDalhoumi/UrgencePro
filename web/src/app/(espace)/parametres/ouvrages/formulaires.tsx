"use client";

import { useActionState, useTransition, useState } from "react";
import { FileUp, Library, Plus, Save } from "lucide-react";
import { Alert, Button, Field, Input, Select } from "@/components/ui";
import { basculerOuvrage, chargerOuvragesExemple, enregistrerOuvrage, importerOuvrages } from "../../actions-travaux";
import type { Etat } from "../../actions";
import type { Ouvrage } from "@/lib/travaux";
import { UNITE_LABEL, UNITES } from "@/lib/devis-calcul";

export function OuvrageForm({ o }: { o?: Ouvrage }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(enregistrerOuvrage, null);
  const p = o?.id ?? "nouvel";
  return (
    <form action={action} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
      {o && <input type="hidden" name="id" value={o.id} />}
      {etat && (
        <Alert tone={etat.ok ? "ok" : "bad"} className="col-span-2 sm:col-span-6">
          {etat.message}
        </Alert>
      )}
      <Field label="Désignation" htmlFor={`${p}_des`} className="col-span-2 sm:col-span-4">
        <Input id={`${p}_des`} name="designation" defaultValue={o?.designation} required />
      </Field>
      <Field label="Catégorie" htmlFor={`${p}_cat`} className="col-span-1 sm:col-span-1">
        <Input id={`${p}_cat`} name="categorie" defaultValue={o?.categorie ?? "Plomberie"} required />
      </Field>
      <Field label="Code" htmlFor={`${p}_code`}>
        <Input id={`${p}_code`} name="code" defaultValue={o?.code ?? ""} />
      </Field>
      <Field label="Prix HT (€)" htmlFor={`${p}_prix`}>
        <Input id={`${p}_prix`} name="prix_unitaire_ht" type="number" step="0.01" min={0} defaultValue={o?.prix_unitaire_ht} required />
      </Field>
      <Field label="Unité" htmlFor={`${p}_unite`}>
        <Select id={`${p}_unite`} name="unite" defaultValue={o?.unite ?? "u"}>
          {UNITES.map((u) => (
            <option key={u} value={u}>
              {UNITE_LABEL[u]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="TVA par défaut" htmlFor={`${p}_tva`}>
        <Select id={`${p}_tva`} name="tva_defaut" defaultValue={String(o?.tva_defaut ?? 10)}>
          <option value="20">20 %</option>
          <option value="10">10 %</option>
          <option value="5.5">5,5 %</option>
        </Select>
      </Field>
      <Field label="Part fourniture (%)" htmlFor={`${p}_fourn`} hint="Le reste est de la main d’œuvre." className="col-span-2 sm:col-span-2">
        <Input id={`${p}_fourn`} name="part_fourniture_pct" type="number" min={0} max={100} defaultValue={o?.part_fourniture_pct ?? 0} />
      </Field>
      <div className="col-span-2 flex items-end sm:col-span-2">
        <Button type="submit" variant={o ? "secondary" : "primary"} disabled={enCours} className="w-full">
          {o ? <Save /> : <Plus />} {enCours ? "Enregistrement…" : o ? "Enregistrer" : "Ajouter"}
        </Button>
      </div>
    </form>
  );
}

export function BasculerOuvrage({ id, actif }: { id: string; actif: boolean }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(basculerOuvrage, null);
  return (
    <form action={action} className="flex items-center gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="actif" value={actif ? "0" : "1"} />
      <button type="submit" disabled={enCours} className="text-sm font-semibold text-muted underline-offset-2 hover:underline">
        {actif ? "Ne plus proposer cet ouvrage" : "Proposer à nouveau cet ouvrage"}
      </button>
      {etat && !etat.ok && <span className="text-sm text-bad">{etat.message}</span>}
    </form>
  );
}

export function ImportCsv() {
  const [etat, action, enCours] = useActionState<Etat, FormData>(importerOuvrages, null);
  return (
    <form action={action} className="space-y-2">
      {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
      <input name="fichier" type="file" accept=".csv,text/csv" required className="block w-full text-sm file:mr-3 file:h-10 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:font-semibold" />
      <Button type="submit" disabled={enCours} className="w-full">
        <FileUp /> {enCours ? "Import…" : "Importer"}
      </Button>
    </form>
  );
}

export function ChargerExemples() {
  const [etat, setEtat] = useState<Etat>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <div className="space-y-2">
      {etat && <Alert tone={etat.ok ? "ok" : "bad"}>{etat.message}</Alert>}
      <Button onClick={() => demarrer(async () => setEtat(await chargerOuvragesExemple()))} disabled={enCours} className="w-full">
        <Library /> {enCours ? "Chargement…" : "Charger les exemples"}
      </Button>
    </div>
  );
}
