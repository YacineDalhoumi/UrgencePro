"use client";

import { useActionState, useState } from "react";
import { ImageUp, Save } from "lucide-react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { enregistrerEntreprise, type Etat } from "../actions";
import type { Entreprise } from "@/lib/donnees";
import { CORPS_METIER } from "@/lib/metier";
import { createNavigateurClient } from "@/lib/supabase/client";

/** Logo envoyé dans le stockage de l'entreprise (dossier logos/<entreprise>/), puis son adresse publique est enregistrée. */
function LogoChoix({ artisanId, valeur, onChange }: { artisanId: string; valeur: string; onChange: (url: string) => void }) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3">
      {valeur ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={valeur} alt="Logo actuel" className="size-16 rounded-md border border-border bg-white object-contain p-1" />
      ) : (
        <span className="inline-flex size-16 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted">Aucun</span>
      )}
      <div className="min-w-0">
        <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold hover:bg-sunken">
          <ImageUp className="size-4" /> {enCours ? "Envoi…" : "Choisir une image"}
          <input
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            disabled={enCours}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setErreur(null);
              if (f.size > 2 * 1024 * 1024) return setErreur("Image trop lourde (2 Mo maximum).");
              setEnCours(true);
              const db = createNavigateurClient();
              const chemin = `${artisanId}/logo-${Date.now()}.${f.type === "image/png" ? "png" : "jpg"}`;
              const { error } = await db.storage.from("logos").upload(chemin, f, { upsert: true, contentType: f.type });
              setEnCours(false);
              if (error) return setErreur("Envoi impossible : " + error.message);
              onChange(db.storage.from("logos").getPublicUrl(chemin).data.publicUrl);
            }}
          />
        </label>
        <p className="mt-1 text-xs text-muted">PNG ou JPEG, carré de préférence. Affiché sur les devis, factures et la page de signature.</p>
        {erreur && <p className="text-xs font-semibold text-bad">{erreur}</p>}
      </div>
    </div>
  );
}

export function EntrepriseForm({ e }: { e: Entreprise }) {
  const [etat, action, enCours] = useActionState<Etat, FormData>(enregistrerEntreprise, null);
  const [logo, setLogo] = useState(e.logo_url ?? "");
  const [metier, setMetier] = useState(e.metier);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {etat && (
        <Alert tone={etat.ok ? "ok" : "bad"} className="sm:col-span-2">
          {etat.message}
        </Alert>
      )}
      <input type="hidden" name="logo_url" value={logo} />

      <h3 className="font-display font-bold sm:col-span-2">Identité</h3>
      <Field label="Nom de l’entreprise" htmlFor="ent_nom" className="sm:col-span-2">
        <Input id="ent_nom" name="entreprise" defaultValue={e.entreprise} required />
      </Field>
      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-sm font-semibold">Logo</span>
        <LogoChoix artisanId={e.id} valeur={logo} onChange={setLogo} />
      </div>
      <Field label="Métier" htmlFor="ent_metier" hint={metier === "travaux" ? "Projets, devis détaillés, chantiers sur plusieurs jours." : "Interventions rapides, devis automatique, planification immédiate."}>
        <Select id="ent_metier" name="metier" value={metier} onChange={(x) => setMetier(x.target.value as Entreprise["metier"])}>
          <option value="urgence">Dépannage d’urgence</option>
          <option value="travaux">Travaux du bâtiment</option>
        </Select>
      </Field>
      <Field label="Corps de métier" htmlFor="ent_corps">
        <Select id="ent_corps" name="corps_metier" defaultValue={e.corps_metier ?? ""}>
          <option value="">Non précisé</option>
          {Object.entries(CORPS_METIER).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Couleur principale" htmlFor="ent_couleur" hint="Boutons et accents de l’application, du PDF et de la page de signature.">
        <input id="ent_couleur" name="couleur_principale" type="color" defaultValue={e.couleur_principale ?? "#c2410c"} className="h-11 w-20 cursor-pointer rounded-md border border-border bg-surface p-1" />
      </Field>

      <h3 className="mt-2 font-display font-bold sm:col-span-2">Coordonnées</h3>
      <Field label="Téléphone" htmlFor="ent_tel">
        <Input id="ent_tel" name="telephone" type="tel" defaultValue={e.telephone ?? ""} />
      </Field>
      <Field label="Email" htmlFor="ent_email">
        <Input id="ent_email" name="email" type="email" defaultValue={e.email ?? ""} />
      </Field>
      <Field label="Adresse" htmlFor="ent_adresse" className="sm:col-span-2">
        <Input id="ent_adresse" name="adresse" defaultValue={e.adresse ?? ""} />
      </Field>

      <h3 className="mt-2 font-display font-bold sm:col-span-2">Mentions des devis et factures</h3>
      <Field label="SIRET" htmlFor="ent_siret">
        <Input id="ent_siret" name="siret" defaultValue={e.siret ?? ""} />
      </Field>
      <Field label="N° de TVA intracommunautaire" htmlFor="ent_tva">
        <Input id="ent_tva" name="tva_intracom" defaultValue={e.tva_intracom ?? ""} />
      </Field>
      <Field label="Assurance décennale : assureur" htmlFor="ent_assureur">
        <Input id="ent_assureur" name="assurance_assureur" defaultValue={e.assurance_assureur ?? ""} />
      </Field>
      <Field label="Numéro de contrat" htmlFor="ent_contrat">
        <Input id="ent_contrat" name="assurance_numero" defaultValue={e.assurance_numero ?? ""} />
      </Field>
      <Field label="Zone couverte" htmlFor="ent_zone" className="sm:col-span-2">
        <Input id="ent_zone" name="assurance_zone" defaultValue={e.assurance_zone ?? ""} placeholder="France métropolitaine" />
      </Field>
      <Field label="Conditions de paiement" htmlFor="ent_conditions" className="sm:col-span-2">
        <Textarea id="ent_conditions" name="conditions_paiement" rows={2} defaultValue={e.conditions_paiement ?? ""} placeholder="Acompte à la signature, solde à réception de facture. Pénalités de retard : 3 fois le taux d’intérêt légal." />
      </Field>
      <Field label="Validité des devis (jours)" htmlFor="ent_validite">
        <Input id="ent_validite" name="validite_devis_jours" type="number" min={1} max={365} defaultValue={e.validite_devis_jours ?? 30} required />
      </Field>
      <Field label="Acompte à la signature (%)" htmlFor="ent_acompte" hint="Proposé par défaut sur chaque devis travaux.">
        <Input id="ent_acompte" name="acompte_pct_defaut" type="number" min={0} max={100} step="1" defaultValue={e.acompte_pct_defaut ?? 30} required />
      </Field>
      <Field label="Lien pour laisser un avis Google" htmlFor="ent_avis" hint="Envoyé au client avec la facture." className="sm:col-span-2">
        <Input id="ent_avis" name="lien_avis_google" type="url" defaultValue={e.lien_avis_google ?? ""} placeholder="https://g.page/r/…/review" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" variant="primary" disabled={enCours}>
          <Save /> {enCours ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}
