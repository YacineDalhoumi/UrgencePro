import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireGerant } from "@/lib/auth";
import { createAuthClient } from "@/lib/supabase/server";
import { listerOuvrages } from "@/lib/travaux";
import { sectionsDepuis } from "@/lib/devis-calcul";
import { EditeurDevis } from "@/components/travaux/EditeurDevis";

export const metadata: Metadata = { title: "Devis" };

export default async function PageEditeurDevis({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ avertissement?: string }> }) {
  const { id } = await params;
  const { avertissement } = await searchParams;
  await requireGerant(`/demandes/${id}/devis`);
  const db = await createAuthClient();
  const { data: demande } = await db.from("demandes").select("id, reference, client_nom, client_email, type_travaux, message").eq("id", id).maybeSingle();
  if (!demande) notFound();
  const { data: devis } = await db.from("devis").select("*").eq("demande_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!devis || devis.metier !== "travaux") redirect(`/demandes/${id}`);
  const ouvrages = await listerOuvrages();
  const modifiable = devis.statut === "brouillon";
  return (
    <>
      <Link href={`/demandes/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-fg">
        <ChevronLeft className="size-4" /> {demande.client_nom ?? "Projet"}
      </Link>
      <h1 className="font-display text-2xl font-extrabold sm:text-3xl">
        Devis {devis.numero} {modifiable ? "— brouillon" : ""}
      </h1>
      <p className="mb-5 mt-1 text-sm text-muted">
        {modifiable ? "Relisez et corrigez le brouillon : rien n’est envoyé au client sans votre validation." : "Ce devis a été envoyé : il ne peut plus être modifié."}
      </p>
      <EditeurDevis
        devisId={devis.id}
        demandeId={id}
        modifiable={modifiable}
        emailClient={demande.client_email}
        avertissementInitial={avertissement ?? null}
        initial={{
          objet: devis.objet ?? "",
          sections: sectionsDepuis(devis.sections),
          remise_ht: Number(devis.remise_ht) || 0,
          acompte_pct: Number(devis.acompte_pct) || 0,
          conditions: devis.conditions ?? "",
          avertissements: Array.isArray(devis.avertissements) ? devis.avertissements.map(String) : [],
          infos_manquantes: Array.isArray(devis.infos_manquantes) ? devis.infos_manquantes.map(String) : [],
        }}
        ouvrages={ouvrages}
      />
    </>
  );
}
