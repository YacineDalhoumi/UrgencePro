import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireGerant } from "@/lib/auth";
import { lireEntreprise } from "@/lib/donnees";
import { vocabulaire } from "@/lib/metier";
import { NouvelleDemandeForm } from "@/components/agent/NouvelleDemandeForm";
import { NouveauProjetForm } from "@/components/travaux/NouveauProjetForm";

export const metadata: Metadata = { title: "Nouveau" };

export default async function PageNouvelleDemande() {
  const user = await requireGerant("/demandes/nouvelle");
  const e = await lireEntreprise();
  const travaux = e?.metier === "travaux";
  const v = vocabulaire(e?.metier);
  return (
    <>
      <Link href="/demandes" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-fg">
        <ChevronLeft className="size-4" /> {v.Demandes}
      </Link>
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{v.nouvelle}</h1>
      <p className="mb-6 mt-1 text-sm text-muted">
        {travaux
          ? "L’IA analyse la demande et vous dit ce qu’il manque. Vous préparez ensuite le devis, toujours relu avant l’envoi."
          : "Le devis est préparé, numéroté et envoyé au client avec un lien pour le signer en ligne."}
      </p>
      {travaux ? <NouveauProjetForm artisanId={user.artisanId} corpsMetier={e?.corps_metier ?? null} /> : <NouvelleDemandeForm />}
    </>
  );
}
