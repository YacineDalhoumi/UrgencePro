import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireGerant } from "@/lib/auth";
import { listerOuvrages } from "@/lib/travaux";
import { eur } from "@/lib/format";
import { UNITE_LABEL, pctFr } from "@/lib/devis-calcul";
import { Badge, Card } from "@/components/ui";
import { BasculerOuvrage, ChargerExemples, ImportCsv, OuvrageForm } from "./formulaires";

export const metadata: Metadata = { title: "Bibliothèque d’ouvrages" };

export default async function PageOuvrages() {
  await requireGerant("/parametres/ouvrages");
  const ouvrages = await listerOuvrages(true);
  const categories = [...new Set(ouvrages.map((o) => o.categorie))];
  return (
    <>
      <Link href="/parametres" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-fg">
        <ChevronLeft className="size-4" /> Paramètres
      </Link>
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Bibliothèque d’ouvrages</h1>
      <p className="mb-5 mt-1 text-sm text-muted">Vos prix de référence. L’IA ne propose que ces ouvrages et ces prix dans les brouillons de devis.</p>

      <div className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <h2 className="mb-3 font-display font-bold">Ajouter un ouvrage</h2>
          <OuvrageForm />
        </Card>
        <div className="space-y-3">
          <Card className="p-4">
            <h2 className="mb-1 font-display font-bold">Importer un fichier</h2>
            <p className="mb-3 text-sm text-muted">
              CSV issu d’Excel.{" "}
              <a href="/modeles/bibliotheque-ouvrages.csv" download className="font-semibold text-accent hover:underline">
                Télécharger le modèle
              </a>
            </p>
            <ImportCsv />
          </Card>
          {ouvrages.length < 10 && (
            <Card className="p-4">
              <h2 className="mb-1 font-display font-bold">Démarrer avec des exemples</h2>
              <p className="mb-3 text-sm text-muted">35 ouvrages de plomberie, chauffage et électricité, avec des prix indicatifs à adapter.</p>
              <ChargerExemples />
            </Card>
          )}
        </div>
      </div>

      {ouvrages.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted">Votre bibliothèque est vide.</Card>
      ) : (
        <div className="space-y-4">
          {categories.map((c) => (
            <Card key={c} className="overflow-hidden">
              <h2 className="border-b border-border bg-sunken px-4 py-2 font-display font-bold">{c}</h2>
              <ul className="divide-y divide-border">
                {ouvrages
                  .filter((o) => o.categorie === c)
                  .map((o) => (
                    <li key={o.id} className={o.actif ? "" : "opacity-50"}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-sunken/60">
                          <span className="w-12 shrink-0 font-mono text-xs text-muted">{o.code}</span>
                          <span className="min-w-0 flex-1 text-sm">
                            {o.designation}
                            {o.exemple && (
                              <Badge tone="warn" className="ml-2">
                                Exemple
                              </Badge>
                            )}
                            {!o.actif && <Badge className="ml-2">Retiré</Badge>}
                          </span>
                          <span className="shrink-0 text-right text-sm tnum">
                            <b>{eur(o.prix_unitaire_ht)}</b>
                            <span className="text-muted"> / {UNITE_LABEL[o.unite]}</span>
                            <span className="block text-xs text-muted">TVA {pctFr(o.tva_defaut)}</span>
                          </span>
                        </summary>
                        <div className="space-y-3 border-t border-border bg-sunken/40 p-4">
                          <OuvrageForm o={o} />
                          <BasculerOuvrage id={o.id} actif={o.actif} />
                        </div>
                      </details>
                    </li>
                  ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
