import type { Metadata } from "next";
import { requireArtisan } from "@/lib/auth";
import { interventionsEntre, listerTechniciens } from "@/lib/donnees";
import { FUSEAU, parisVersIso } from "@/lib/format";
import { Alert } from "@/components/ui";
import { AgendaVue } from "./vue";
import { lireEntreprise } from "@/lib/donnees";
import { mesChantiers, planning } from "@/lib/travaux";
import { PlanningTravaux } from "@/components/travaux/PlanningTravaux";
import { VueTechnicien } from "@/components/travaux/VueTechnicien";

export const metadata: Metadata = { title: "Agenda" };

/** Lundi (AAAA-MM-JJ) de la semaine contenant la date donnée. */
function lundi(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const jour = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - jour);
  return d.toISOString().slice(0, 10);
}
const plusJours = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default async function PageAgenda({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; vue?: string; date?: string }>;
}) {
  const user = await requireArtisan("/agenda");
  const { semaine, vue, date } = await searchParams;
  const entreprise = await lireEntreprise();
  if (entreprise?.metier === "travaux") return pageTravaux(user, vue === "mois" ? "mois" : "semaine", date);
  const aujourdhui = new Date().toLocaleDateString("sv-SE", {
    timeZone: FUSEAU,
  });
  const debutSemaine = lundi(
    /^\d{4}-\d{2}-\d{2}$/.test(semaine ?? "") ? semaine! : aujourdhui,
  );
  const jours = Array.from({ length: 7 }, (_, i) => plusJours(debutSemaine, i));

  let donnees: [
    Awaited<ReturnType<typeof interventionsEntre>>,
    Awaited<ReturnType<typeof listerTechniciens>>,
  ];
  try {
    donnees = await Promise.all([
      interventionsEntre(
        parisVersIso(debutSemaine, "00:00")!,
        parisVersIso(plusJours(debutSemaine, 7), "00:00")!,
      ),
      listerTechniciens(),
    ]);
  } catch (e) {
    return (
      <Alert tone="bad" title="Agenda indisponible">
        {(e as Error).message}
      </Alert>
    );
  }
  const [interventions, techniciens] = donnees;
  return (
    <AgendaVue
      role={user.role}
      technicienCourant={user.technicienId}
      jours={jours}
      aujourdhui={aujourdhui}
      precedente={plusJours(debutSemaine, -7)}
      suivante={plusJours(debutSemaine, 7)}
      interventions={interventions}
      techniciens={techniciens.map((t) => ({
        id: t.id,
        nom: t.nom,
        couleur: t.couleur,
        disponible: t.disponible,
      }))}
    />
  );
}

/** Mode travaux : planning des chantiers (gérant) ou chantiers du jour (technicien). */
async function pageTravaux(user: Awaited<ReturnType<typeof requireArtisan>>, vue: "semaine" | "mois", date?: string) {
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: FUSEAU });
  try {
    if (user.role === "technicien") {
      const [duJour, semaine, p] = await Promise.all([
        mesChantiers(aujourdhui, aujourdhui),
        mesChantiers(plusJours(aujourdhui, 1), plusJours(aujourdhui, 14)),
        planning(aujourdhui, aujourdhui, false),
      ]);
      const idsDuJour = new Set(duJour.map((c) => c.chantier.id));
      return (
        <VueTechnicien
          duJour={duJour}
          aVenir={semaine.filter((c) => !idsDuJour.has(c.chantier.id))}
          visites={p.visites.filter((v) => v.statut === "planifiee")}
          artisanId={user.artisanId}
          jour={aujourdhui}
        />
      );
    }
    const base = /^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ? date! : aujourdhui;
    let jours: string[];
    if (vue === "mois") {
      const debutMois = `${base.slice(0, 7)}-01`;
      const debut = lundi(debutMois);
      const finMois = plusJours(`${(Number(base.slice(5, 7)) === 12 ? `${Number(base.slice(0, 4)) + 1}-01` : `${base.slice(0, 4)}-${String(Number(base.slice(5, 7)) + 1).padStart(2, "0")}`)}-01`, -1);
      const nb = Math.ceil((Math.round((Date.parse(`${finMois}T12:00:00Z`) - Date.parse(`${debut}T12:00:00Z`)) / 86_400_000) + 1) / 7) * 7;
      jours = Array.from({ length: Math.min(nb, 42) }, (_, i) => plusJours(debut, i));
    } else {
      const debut = lundi(base);
      jours = Array.from({ length: 7 }, (_, i) => plusJours(debut, i));
    }
    const [donnees, techniciens] = await Promise.all([planning(jours[0], jours[jours.length - 1], true), listerTechniciens()]);
    const pas = vue === "mois" ? 28 : 7;
    return (
      <PlanningTravaux
        vue={vue}
        jours={jours}
        aujourdhui={aujourdhui}
        precedente={plusJours(vue === "mois" ? `${base.slice(0, 7)}-15` : jours[0], -pas)}
        suivante={plusJours(vue === "mois" ? `${base.slice(0, 7)}-15` : jours[0], pas + (vue === "mois" ? 3 : 0))}
        techniciens={techniciens.map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, disponible: t.disponible }))}
        affectations={donnees.affectations}
        visites={donnees.visites}
        aPlanifier={donnees.aPlanifier}
      />
    );
  } catch (e) {
    return (
      <Alert tone="bad" title="Planning indisponible">
        {(e as Error).message}
      </Alert>
    );
  }
}
