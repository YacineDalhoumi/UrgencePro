"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, GripVertical, Radio, X } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, cn } from "@/components/ui";
import { createNavigateurClient } from "@/lib/supabase/client";
import { couleurTech, heureFr } from "@/lib/format";
import { creerChantierPlanning, deplacerAffectation, retirerAffectation } from "@/app/(espace)/actions-travaux";
import type { AffectationPlanning, AFixer, VisitePlanning } from "@/lib/travaux";

type Tech = { id: string; nom: string; couleur: string | null; disponible: boolean };

const ajouter = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const ecart = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const jourCourt = (d: string, mois: boolean) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", mois ? { day: "numeric", timeZone: "UTC" } : { weekday: "short", day: "numeric", timeZone: "UTC" });
const libelleDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type Glisse =
  | { type: "barre"; chantierId: string; technicienId: string; debut: string; fin: string; prise: number }
  | { type: "fin"; chantierId: string; technicienId: string; debut: string }
  | { type: "projet"; demandeId: string };

export function PlanningTravaux(p: {
  vue: "semaine" | "mois";
  jours: string[];
  aujourdhui: string;
  precedente: string;
  suivante: string;
  techniciens: Tech[];
  affectations: AffectationPlanning[];
  visites: VisitePlanning[];
  aPlanifier: AFixer[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [enCours, demarrer] = useTransition();
  const [direct, setDirect] = useState(false);
  const [selection, setSelection] = useState<AffectationPlanning | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);
  const glisse = useRef<Glisse | null>(null);
  const mois = p.vue === "mois";
  const premier = p.jours[0];
  const dernier = p.jours[p.jours.length - 1];
  const couleurs = useMemo(() => Object.fromEntries(p.techniciens.map((t, i) => [t.id, couleurTech(t.couleur, i)])), [p.techniciens]);

  // Temps réel : toute modification de chantier, d'affectation ou de visite recharge le planning
  const attente = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const db = createNavigateurClient();
    const recharger = () => {
      if (attente.current) clearTimeout(attente.current);
      attente.current = setTimeout(() => router.refresh(), 400);
    };
    const canal = db
      .channel("planning-chantiers")
      .on("postgres_changes", { event: "*", schema: "public", table: "chantier_techniciens" }, recharger)
      .on("postgres_changes", { event: "*", schema: "public", table: "chantiers" }, recharger)
      .on("postgres_changes", { event: "*", schema: "public", table: "interventions" }, recharger)
      .subscribe((s) => setDirect(s === "SUBSCRIBED"));
    return () => {
      if (attente.current) clearTimeout(attente.current);
      db.removeChannel(canal);
    };
  }, [router]);

  const agir = (f: () => Promise<{ ok: boolean; message: string } | null>) =>
    demarrer(async () => {
      const r = await f();
      if (r) setMessage({ ok: r.ok, texte: r.message });
      router.refresh();
    });

  function deposer(technicienId: string, jour: string) {
    const g = glisse.current;
    glisse.current = null;
    setSurvol(null);
    if (!g) return;
    if (g.type === "projet") return agir(() => creerChantierPlanning({ demandeId: g.demandeId, technicienId, debut: jour, fin: jour }));
    if (g.type === "fin") {
      const fin = jour < g.debut ? g.debut : jour;
      return agir(() => deplacerAffectation({ chantierId: g.chantierId, technicienId: g.technicienId, nouveauTechnicienId: g.technicienId, debut: g.debut, fin }));
    }
    const duree = ecart(g.debut, g.fin);
    const debut = ajouter(jour, -g.prise);
    return agir(() => deplacerAffectation({ chantierId: g.chantierId, technicienId: g.technicienId, nouveauTechnicienId: technicienId, debut, fin: ajouter(debut, duree) }));
  }

  const colonnes = `minmax(7rem, 9rem) repeat(${p.jours.length}, minmax(${mois ? "1.6rem" : "4.5rem"}, 1fr))`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Planning</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            {mois ? `Du ${libelleDate(premier)} au ${libelleDate(dernier)}` : `Semaine du ${libelleDate(premier)}`}
            {direct && (
              <span className="inline-flex items-center gap-1 text-ok" title="Mise à jour automatique">
                <Radio className="size-3.5" /> en direct
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <div className="mr-2 inline-flex rounded-md border border-border p-0.5 text-sm font-semibold">
            <Link href={`/agenda?vue=semaine&date=${premier}`} className={cn("rounded px-3 py-1.5", !mois ? "bg-ink text-ink-fg" : "text-muted")}>
              Semaine
            </Link>
            <Link href={`/agenda?vue=mois&date=${premier}`} className={cn("rounded px-3 py-1.5", mois ? "bg-ink text-ink-fg" : "text-muted")}>
              Mois
            </Link>
          </div>
          <Link href={`/agenda?vue=${p.vue}&date=${p.precedente}`} className="inline-flex size-10 items-center justify-center rounded-md border border-border bg-surface hover:bg-sunken" aria-label="Période précédente">
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={`/agenda?vue=${p.vue}`} className="inline-flex h-10 items-center rounded-md border border-border bg-surface px-3 text-sm font-semibold hover:bg-sunken">
            Aujourd’hui
          </Link>
          <Link href={`/agenda?vue=${p.vue}&date=${p.suivante}`} className="inline-flex size-10 items-center justify-center rounded-md border border-border bg-surface hover:bg-sunken" aria-label="Période suivante">
            <ChevronRight className="size-4" />
          </Link>
        </div>
      </div>

      {message && (
        <Alert tone={message.ok ? "ok" : "bad"} className="mb-3">
          {message.texte}
        </Alert>
      )}

      {p.aPlanifier.length > 0 && (
        <Card className="mb-4 p-3">
          <p className="mb-2 text-sm font-semibold">
            À planifier <span className="font-normal text-muted">— glissez un projet sur un technicien et un jour (ou ouvrez-le)</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {p.aPlanifier.map((a) => (
              <Link
                key={a.id}
                href={`/demandes/${a.id}`}
                draggable
                onDragStart={(e) => {
                  glisse.current = { type: "projet", demandeId: a.id };
                  e.dataTransfer.effectAllowed = "move";
                }}
                className="inline-flex cursor-grab items-center gap-1.5 rounded-full border border-warn/40 bg-warn-soft px-3 py-1.5 text-xs font-semibold text-warn active:cursor-grabbing"
              >
                <GripVertical className="size-3.5" /> {a.client_nom ?? a.reference}
                {a.type_travaux ? <span className="font-normal text-fg/70">· {a.type_travaux}</span> : null}
              </Link>
            ))}
          </div>
        </Card>
      )}

      <Card className={cn("overflow-x-auto", enCours && "opacity-70")}>
        <div className="w-full" style={{ display: "grid", gridTemplateColumns: colonnes, minWidth: `${7 + p.jours.length * (mois ? 1.6 : 4.5)}rem` }} role="grid" aria-label="Planning des chantiers par technicien">
          <div className="sticky left-0 z-10 border-b border-border bg-sunken" />
          {p.jours.map((j) => {
            const we = [0, 6].includes(new Date(`${j}T12:00:00Z`).getUTCDay());
            return (
              <div key={j} className={cn("border-b border-l border-border bg-sunken px-1 py-2 text-center text-[11px] font-semibold capitalize", j === p.aujourdhui && "text-accent", we && "text-muted")}>
                {jourCourt(j, mois)}
              </div>
            );
          })}

          {p.techniciens.map((t) => {
            const affs = p.affectations.filter((a) => a.technicien_id === t.id);
            const vis = p.visites.filter((v) => v.technicien_id === t.id);
            return (
              <div key={t.id} className="contents" role="row">
                <div className="sticky left-0 z-10 flex items-center gap-2 border-b border-border bg-surface px-3 py-2 text-sm font-semibold">
                  <span className="size-3 shrink-0 rounded-full" style={{ background: couleurs[t.id] }} />
                  <span className="truncate">{t.nom}</span>
                </div>
                <div className="relative border-b border-border" style={{ gridColumn: `2 / span ${p.jours.length}`, display: "grid", gridTemplateColumns: `repeat(${p.jours.length}, 1fr)`, gridTemplateRows: "2.6rem 1.6rem" }}>
                  {p.jours.map((j, i) => (
                    <div
                      key={j}
                      className={cn("border-l border-border", j === p.aujourdhui && "bg-accent-soft/40", survol === `${t.id}|${j}` && "bg-info-soft")}
                      style={{ gridColumn: i + 1, gridRow: "1 / span 2" }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setSurvol(`${t.id}|${j}`);
                      }}
                      onDragLeave={() => setSurvol(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        deposer(t.id, j);
                      }}
                      aria-label={`${t.nom}, ${libelleDate(j)}`}
                    />
                  ))}
                  {affs.map((a) => {
                    const debut = a.date_debut < premier ? premier : a.date_debut;
                    const fin = a.date_fin > dernier ? dernier : a.date_fin;
                    const col = ecart(premier, debut) + 1;
                    const span = ecart(debut, fin) + 1;
                    const termine = a.chantier?.statut === "termine";
                    return (
                      <div
                        key={`${a.chantier_id}-${a.technicien_id}`}
                        draggable={!termine}
                        onDragStart={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const prise = Math.floor(((e.clientX - rect.left) / rect.width) * span) + ecart(a.date_debut, debut);
                          glisse.current = { type: "barre", chantierId: a.chantier_id, technicienId: a.technicien_id, debut: a.date_debut, fin: a.date_fin, prise };
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={() => setSelection(a)}
                        className={cn(
                          "relative z-[1] m-0.5 flex cursor-pointer items-center overflow-hidden rounded-md border-l-4 px-2 text-xs font-semibold shadow-sm",
                          !termine && "cursor-grab active:cursor-grabbing",
                          termine && "opacity-60",
                        )}
                        style={{ gridColumn: `${col} / span ${span}`, gridRow: 1, borderLeftColor: couleurs[t.id], background: `color-mix(in srgb, ${couleurs[t.id]} 18%, var(--surface))` }}
                        title={`${a.chantier?.titre ?? "Chantier"} — du ${libelleDate(a.date_debut)} au ${libelleDate(a.date_fin)}`}
                      >
                        <span className="truncate">{a.chantier?.titre ?? "Chantier"}</span>
                        {!termine && a.date_fin <= dernier && (
                          <span
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              glisse.current = { type: "fin", chantierId: a.chantier_id, technicienId: a.technicien_id, debut: a.date_debut };
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize bg-black/10"
                            title="Glisser pour changer la date de fin"
                            aria-label="Changer la date de fin"
                          />
                        )}
                      </div>
                    );
                  })}
                  {vis.map((v) => {
                    const jour = new Date(v.debut).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
                    if (jour < premier || jour > dernier) return null;
                    return (
                      <Link
                        key={v.id}
                        href={`/demandes/${v.demande_id}`}
                        className="relative z-[1] mx-0.5 mb-0.5 flex items-center overflow-hidden rounded border border-dashed px-1 text-[10px] font-semibold"
                        style={{ gridColumn: ecart(premier, jour) + 1, gridRow: 2, borderColor: couleurs[t.id] }}
                        title={`Visite technique ${heureFr(v.debut)} — ${v.demande?.client_nom ?? ""}`}
                      >
                        <span className="truncate">
                          {mois ? "V" : `Visite ${heureFr(v.debut)}`}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
      <p className="mt-2 text-xs text-muted">
        Sur ordinateur : glissez une barre pour la déplacer ou la donner à un autre technicien, tirez son bord droit pour changer la date de fin. Sur téléphone : touchez un chantier pour le modifier.
      </p>

      {selection && <DetailAffectation a={selection} techniciens={p.techniciens} fermer={() => setSelection(null)} onResultat={(r) => { setMessage(r); setSelection(null); router.refresh(); }} />}
    </>
  );
}

function DetailAffectation({ a, techniciens, fermer, onResultat }: { a: AffectationPlanning; techniciens: Tech[]; fermer: () => void; onResultat: (r: { ok: boolean; texte: string }) => void }) {
  const [tech, setTech] = useState(a.technicien_id);
  const [debut, setDebut] = useState(a.date_debut);
  const [fin, setFin] = useState(a.date_fin);
  const [enCours, demarrer] = useTransition();
  const termine = a.chantier?.statut === "termine";
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="titre-ch" onClick={fermer}>
      <div className="w-full max-w-lg rounded-t-xl bg-surface p-5 shadow-xl sm:rounded-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="titre-ch" className="font-display text-xl font-bold">
              {a.chantier?.titre ?? "Chantier"}
            </h2>
            <p className="text-sm text-muted">{a.chantier?.adresse}</p>
          </div>
          <button type="button" onClick={fermer} className="inline-flex size-9 items-center justify-center rounded-md hover:bg-sunken" aria-label="Fermer">
            <X className="size-4" />
          </button>
        </div>
        {termine ? (
          <Alert tone="ok">Chantier terminé.</Alert>
        ) : (
          <div className="space-y-3">
            <Field label="Technicien" htmlFor="pl_t">
              <Select id="pl_t" value={tech} onChange={(e) => setTech(e.target.value)}>
                {techniciens.filter((t) => t.disponible || t.id === a.technicien_id).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nom}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Du" htmlFor="pl_d">
                <Input id="pl_d" type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
              </Field>
              <Field label="Au" htmlFor="pl_f">
                <Input id="pl_f" type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={enCours}
                onClick={() =>
                  demarrer(async () => {
                    const r = await deplacerAffectation({ chantierId: a.chantier_id, technicienId: a.technicien_id, nouveauTechnicienId: tech, debut, fin });
                    if (r) onResultat({ ok: r.ok, texte: r.message });
                  })
                }
              >
                {enCours ? "Enregistrement…" : "Enregistrer"}
              </Button>
              <Button
                variant="ghost"
                disabled={enCours}
                onClick={() =>
                  demarrer(async () => {
                    const r = await retirerAffectation({ chantierId: a.chantier_id, technicienId: a.technicien_id });
                    if (r) onResultat({ ok: r.ok, texte: r.message });
                  })
                }
              >
                Retirer ce technicien
              </Button>
            </div>
          </div>
        )}
        {a.chantier && (
          <Link href={`/demandes/${a.chantier.demande_id}`} className="mt-4 block text-sm font-semibold text-accent hover:underline">
            Ouvrir le projet
          </Link>
        )}
      </div>
    </div>
  );
}
