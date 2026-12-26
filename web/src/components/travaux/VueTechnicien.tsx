import { CalendarDays, MapPin, Navigation, Phone, Users } from "lucide-react";
import type { ChantierDetail, VisitePlanning } from "@/lib/travaux";
import { dateLongue, heureFr } from "@/lib/format";
import { UNITE_LABEL, type Unite } from "@/lib/devis-calcul";
import { Badge, Card, CardTitle } from "@/components/ui";
import { DemarrerChantier, TerminerChantierForm } from "./actions-projet";

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const gps = (adresse: string) => ({
  maps: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(adresse)}`,
  waze: `https://waze.com/ul?q=${encodeURIComponent(adresse)}&navigate=yes`,
});

function CarteChantier({ c, artisanId, aujourdhui }: { c: ChantierDetail; artisanId: string; aujourdhui: boolean }) {
  const adresse = c.chantier.adresse;
  const sections = [...new Set(c.travaux.map((t) => t.section ?? ""))];
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="font-display text-lg font-bold">{c.chantier.titre}</h2>
          <Badge tone={c.chantier.statut === "en_cours" ? "accent" : "info"}>{c.chantier.statut === "en_cours" ? "En cours" : "Planifié"}</Badge>
        </div>
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <CalendarDays className="size-4" /> Du {dateLongue(c.chantier.date_debut)} au {dateLongue(c.chantier.date_fin)}
        </p>
      </div>
      <div className="space-y-3 p-4 text-sm">
        {adresse && (
          <div>
            <p className="flex items-start gap-1.5 font-semibold">
              <MapPin className="mt-0.5 size-4 shrink-0 text-muted" /> {adresse}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <a href={gps(adresse).maps} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-3 font-semibold text-accent-fg">
                <Navigation className="size-4" /> Google Maps
              </a>
              <a href={gps(adresse).waze} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border font-semibold hover:bg-sunken">
                <Navigation className="size-4" /> Waze
              </a>
            </div>
          </div>
        )}
        <p className="flex items-center gap-1.5">
          <span className="font-semibold">{c.projet.client_nom}</span>
          {c.projet.client_telephone && (
            <a href={`tel:${c.projet.client_telephone.replace(/\s/g, "")}`} className="ml-auto inline-flex items-center gap-1 font-semibold text-accent">
              <Phone className="size-4" /> Appeler
            </a>
          )}
        </p>
        {c.equipe.length > 1 && (
          <p className="flex items-center gap-1.5 text-muted">
            <Users className="size-4" /> {c.equipe.map((e) => e.nom).join(", ")}
          </p>
        )}
        {c.projet.message && <p className="rounded-md bg-sunken p-2 text-muted">{c.projet.message}</p>}
        {c.travaux.length > 0 && (
          <details className="rounded-md border border-border" open={aujourdhui}>
            <summary className="cursor-pointer px-3 py-2 font-semibold">Travaux prévus ({c.travaux.length})</summary>
            <div className="space-y-2 border-t border-border px-3 py-2">
              {sections.map((s) => (
                <div key={s}>
                  {s && <p className="text-xs font-semibold uppercase text-muted">{s}</p>}
                  <ul className="space-y-1">
                    {c.travaux
                      .filter((t) => (t.section ?? "") === s)
                      .map((t, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span>{t.designation}</span>
                          <span className="shrink-0 text-muted tnum">
                            {String(t.quantite).replace(".", ",")} {UNITE_LABEL[t.unite as Unite] ?? t.unite}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}
        {c.photos.length > 0 && (
          <div className="grid grid-cols-4 gap-1.5">
            {c.photos.map((ph) => (
              <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ph.url} alt={ph.legende ?? "Photo du chantier"} className="aspect-square w-full rounded border border-border object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}
        {aujourdhui && (
          <div className="flex flex-col gap-2 pt-1">
            {c.chantier.statut === "planifie" && <DemarrerChantier chantierId={c.chantier.id} demandeId={c.projet.id} />}
            <TerminerChantierForm chantierId={c.chantier.id} demandeId={c.projet.id} artisanId={artisanId} />
          </div>
        )}
      </div>
    </Card>
  );
}

/** Vue du technicien sur téléphone : ses chantiers du jour, puis ceux des prochains jours. */
export function VueTechnicien({ duJour, aVenir, visites, artisanId, jour }: { duJour: ChantierDetail[]; aVenir: ChantierDetail[]; visites: VisitePlanning[]; artisanId: string; jour: string }) {
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="font-display text-2xl font-extrabold">Aujourd’hui</h1>
      <p className="mb-4 mt-1 text-sm text-muted">{majuscule(new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }))}</p>
      <div className="space-y-4">
        {duJour.length === 0 && visites.length === 0 && <Card className="p-6 text-center text-sm text-muted">Aucun chantier ni visite aujourd’hui.</Card>}
        {visites.map((v) => (
          <Card key={v.id} className="p-4 text-sm">
            <p className="font-semibold">
              Visite technique à {heureFr(v.debut)} — {v.demande?.client_nom}
            </p>
          </Card>
        ))}
        {duJour.map((c) => (
          <CarteChantier key={c.chantier.id} c={c} artisanId={artisanId} aujourdhui />
        ))}
      </div>
      {aVenir.length > 0 && (
        <>
          <Card className="mt-6">
            <CardTitle>Prochains chantiers</CardTitle>
          </Card>
          <div className="mt-3 space-y-4">
            {aVenir.map((c) => (
              <CarteChantier key={c.chantier.id} c={c} artisanId={artisanId} aujourdhui={false} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
