import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, LogIn, LogOut } from "lucide-react";
import { requireArtisan } from "@/lib/auth";
import { accesDemo, ENTREPRISE_DEMO, estAdmin, projetsDemo } from "@/lib/admin";
import { dateHeure } from "@/lib/format";
import { NOM_PRODUIT } from "@/lib/metier";
import { Alert, Badge, Button, Card, CardTitle } from "@/components/ui";
import { basculer } from "./actions";
import { BoutonReinitialiser, CreerEntrepriseForm, MotDePasse } from "./formulaires";

export const metadata: Metadata = { title: "Parcours démo" };

interface Etape {
  titre: string;
  duree: string;
  lien?: string;
  libelle?: string;
  montrer: string[];
}

function etapes(p: Record<string, string>): Etape[] {
  const fiche = (client: string, suffixe = "") => (p[client] ? `/demandes/${p[client]}${suffixe}` : undefined);
  return [
    {
      titre: "Le tableau de bord du matin",
      duree: "1 min",
      lien: "/tableau-de-bord",
      libelle: "Ouvrir le tableau de bord",
      montrer: ["« À traiter » : le chantier du jour, les projets à planifier, le devis sans réponse depuis 5 jours.", "CA signé, taux de signature, acomptes encaissés, reste à facturer.", "La charge de l’équipe sur 4 semaines."],
    },
    {
      titre: "Un nouveau projet arrive",
      duree: "2 min",
      lien: "/demandes/nouvelle",
      libelle: "Créer un projet",
      montrer: ["« Remplir avec un exemple », ajouter une photo prise au téléphone.", "Créer : l’IA résume la demande, liste ce qui manque et dit si une visite technique est utile."],
    },
    {
      titre: "Visite technique conseillée",
      duree: "1 min",
      lien: fiche("DEMO-CLI-02"),
      libelle: "Ouvrir le projet de Thomas Moreau",
      montrer: ["L’analyse de l’IA : complexité, informations manquantes, questions à poser, TVA probable.", "Planifier la visite avec un technicien."],
    },
    {
      titre: "Le devis préparé par l’IA",
      duree: "2 min",
      lien: fiche("DEMO-CLI-04", "/devis"),
      libelle: "Ouvrir le brouillon de devis",
      montrer: [
        "Toutes les lignes viennent de la bibliothèque de prix de l’entreprise ; TVA justifiée ligne par ligne.",
        "Le sèche-serviettes est en option ; ajouter une remise ; acompte 30 %.",
        "« Valider et envoyer » : aucun devis ne part sans cette validation. Puis « ouvrir le devis comme le client ».",
      ],
    },
    {
      titre: "La signature du client",
      duree: "1 min",
      montrer: ["Sur la page du client : il coche l’option, le total se met à jour, il signe au doigt.", "La facture d’acompte est créée et envoyée automatiquement ; le projet passe à « Devis signé »."],
    },
    {
      titre: "Planifier le chantier",
      duree: "1 min",
      lien: "/agenda",
      libelle: "Ouvrir le planning",
      montrer: ["Glisser un projet « À planifier » sur la ligne d’un technicien, étirer la barre sur plusieurs jours.", "Déplacer une barre vers un autre technicien : les chevauchements sont refusés."],
    },
    {
      titre: "Côté technicien, sur téléphone",
      duree: "1 min",
      montrer: ["Se connecter avec le compte technicien (Lucas Martin) dans un autre navigateur ou sur un téléphone.", "« Aujourd’hui » : adresse avec Google Maps ou Waze, photos, travaux à faire, sans aucun prix."],
    },
    {
      titre: "Fin de chantier et facture de solde",
      duree: "1 min",
      lien: fiche("DEMO-CLI-13"),
      libelle: "Ouvrir le chantier en cours",
      montrer: ["« Chantier terminé » : constat, photos de fin, réserves.", "La facture de solde (total signé moins l’acompte) part avec un remerciement et le lien d’avis Google."],
    },
    {
      titre: "Suivi des factures",
      duree: "30 s",
      lien: fiche("DEMO-CLI-14"),
      libelle: "Ouvrir un projet terminé",
      montrer: ["Factures d’acompte et de solde, numérotation continue, PDF.", "Marquer la facture payée : le tableau de bord se met à jour."],
    },
  ];
}

export default async function PageAdmin() {
  const user = await requireArtisan("/admin");
  if (!(await estAdmin())) redirect("/tableau-de-bord");
  const surDemo = user.artisanId === ENTREPRISE_DEMO;
  const [acces, projets] = await Promise.all([accesDemo(), surDemo ? projetsDemo() : Promise.resolve({} as Record<string, string>)]);

  return (
    <div className="max-w-3xl">
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Parcours démo</h1>
      <p className="mb-6 mt-1 text-sm text-muted">
        Présentation de {NOM_PRODUIT} en 10 minutes avec l’entreprise fictive « Plomberie Électricité Démo ». Page visible par l’administrateur seulement.
      </p>

      <Card className="mb-4 p-4">
        <h2 className="mb-2 font-display text-lg font-bold">1. Préparer</h2>
        <div className="flex flex-wrap items-center gap-3">
          {surDemo ? <Badge tone="ok">Vous êtes sur l’entreprise de démo</Badge> : <Badge tone="warn">Vous êtes sur votre entreprise</Badge>}
          <form action={basculer}>
            <input type="hidden" name="vers" value={surDemo ? "origine" : "demo"} />
            <Button type="submit">
              {surDemo ? <><LogOut /> Revenir à mon entreprise</> : <><LogIn /> Passer sur l’entreprise de démo</>}
            </Button>
          </form>
        </div>
        <div className="mt-4 border-t border-border pt-4">
          <p className="mb-3 text-sm text-muted">
            Avant chaque présentation : toutes les données de démo sont effacées puis recréées autour de la date du jour (chantier en cours aujourd’hui, devis en attente, 6 mois d’historique).
          </p>
          <BoutonReinitialiser />
        </div>
        <div className="mt-4 border-t border-border pt-4 text-sm">
          <p className="mb-2 font-semibold">Comptes de démonstration</p>
          {acces ? (
            <ul className="space-y-1.5">
              <li>Gérant : <code>gerant@plomberie-demo.example</code></li>
              <li>Technicien (Lucas Martin) : <code>technicien@plomberie-demo.example</code></li>
              <li>Mot de passe (les deux comptes) : <MotDePasse valeur={acces.mot_de_passe} /></li>
              <li className="text-xs text-muted">Renouvelé à chaque réinitialisation, dernière le {dateHeure(acces.maj_at)}.</li>
            </ul>
          ) : (
            <p className="text-muted">Cliquez sur « Réinitialiser la démo » pour créer les comptes.</p>
          )}
        </div>
      </Card>

      <Card className="mb-4">
        <CardTitle>2. Présenter</CardTitle>
        {!surDemo && (
          <div className="px-4 pb-2">
            <Alert tone="info">Passez sur l’entreprise de démo pour activer les liens directs.</Alert>
          </div>
        )}
        <ol className="divide-y divide-border">
          {etapes(projets).map((e, i) => (
            <li key={e.titre} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-fg">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {e.titre} <span className="text-xs font-normal text-muted">· {e.duree}</span>
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted">
                  {e.montrer.map((m) => <li key={m}>{m}</li>)}
                </ul>
              </div>
              {e.lien && surDemo && (
                <Link href={e.lien} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border px-3 text-sm font-semibold hover:bg-sunken">
                  {e.libelle} <ArrowRight className="size-4" />
                </Link>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 font-display text-lg font-bold">Nouvelle entreprise cliente</h2>
        <p className="mb-4 text-sm text-muted">Crée l’entreprise et le compte de son gérant. À sa première connexion, l’écran « Bienvenue » le guide (logo, mentions, techniciens, prix).</p>
        <CreerEntrepriseForm />
      </Card>
    </div>
  );
}
