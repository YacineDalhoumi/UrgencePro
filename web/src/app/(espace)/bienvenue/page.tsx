import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle, Library, Users } from "lucide-react";
import { requireGerant } from "@/lib/auth";
import { lireEntreprise, listerTechniciens } from "@/lib/donnees";
import { listerOuvrages } from "@/lib/travaux";
import { NOM_PRODUIT } from "@/lib/metier";
import { Button, Card, cn } from "@/components/ui";
import { EntrepriseForm } from "../parametres/formulaire";
import { terminerBienvenue } from "./actions";

export const metadata: Metadata = { title: "Bienvenue" };

function Etape({ n, titre, fait, detail, children }: { n: number; titre: string; fait: boolean; detail: string; children?: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        {fait ? <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-ok" aria-label="Fait" /> : <Circle className="mt-0.5 size-6 shrink-0 text-muted" aria-label="À faire" />}
        <div className="min-w-0 flex-1">
          <h2 className={cn("font-display text-lg font-bold", fait && "text-muted")}>
            {n}. {titre}
          </h2>
          <p className="mb-3 text-sm text-muted">{detail}</p>
          {children}
        </div>
      </div>
    </Card>
  );
}

export default async function PageBienvenue() {
  await requireGerant("/bienvenue");
  const [e, techniciens, ouvrages] = await Promise.all([lireEntreprise(), listerTechniciens(), listerOuvrages(true)]);
  if (!e) return null;
  const travaux = e.metier === "travaux";
  const identite = !!(e.logo_url && e.telephone && e.adresse);
  const mentions = !!(e.siret && (!travaux || (e.assurance_assureur && e.assurance_numero)));
  const nbFait = [identite && mentions, techniciens.length > 0, !travaux || ouvrages.length > 0].filter(Boolean).length;
  const total = travaux ? 3 : 2;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Bienvenue sur {NOM_PRODUIT}</h1>
      <p className="mb-2 mt-1 text-muted">Trois étapes, environ 15 minutes, et vos premiers devis partent avec votre logo et vos mentions.</p>
      <div className="mb-6 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={nbFait} aria-valuemin={0} aria-valuemax={total} aria-label="Progression">
        <div className="h-full bg-accent transition-all" style={{ width: `${(nbFait / total) * 100}%` }} />
      </div>
      <div className="space-y-4">
        <Etape n={1} titre="Votre entreprise" fait={identite && mentions}
          detail={`Logo, coordonnées, SIRET${travaux ? ", assurance décennale, conditions de paiement" : ""} : tout ce qui apparaît sur vos devis et factures.`}>
          <details open={!(identite && mentions)}>
            <summary className="mb-3 cursor-pointer text-sm font-semibold text-accent">{identite && mentions ? "Modifier" : "Remplir"}</summary>
            <EntrepriseForm e={e} />
          </details>
        </Etape>
        <Etape n={2} titre="Vos techniciens" fait={techniciens.length > 0}
          detail={techniciens.length ? `${techniciens.length} technicien(s) : ${techniciens.map((t) => t.nom).join(", ")}.` : "Ajoutez votre équipe : chacun aura son planning et, s’il le souhaite, son accès sur téléphone."}>
          <Link href="/techniciens" className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold hover:bg-sunken">
            <Users className="size-4" /> {techniciens.length ? "Gérer l’équipe" : "Ajouter un technicien"}
          </Link>
        </Etape>
        {travaux && (
          <Etape n={3} titre="Vos prix" fait={ouvrages.length > 0}
            detail={ouvrages.length ? `${ouvrages.length} ouvrage(s) dans votre bibliothèque. L’IA ne propose que ces prix.` : "Importez votre bibliothèque de prix (fichier CSV, modèle fourni) ou partez de 35 exemples à adapter."}>
            <Link href="/parametres/ouvrages" className="inline-flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold hover:bg-sunken">
              <Library className="size-4" /> {ouvrages.length ? "Voir la bibliothèque" : "Importer mes prix"}
            </Link>
          </Etape>
        )}
      </div>
      <form action={terminerBienvenue} className="mt-6">
        <Button type="submit" variant="primary" className="h-12 w-full text-base sm:w-auto">
          {nbFait === total ? "C’est prêt, commencer" : "Terminer plus tard"}
        </Button>
      </form>
    </div>
  );
}
