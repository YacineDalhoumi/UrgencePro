import Link from "next/link";
import { Building2, CalendarClock, Check, ChevronLeft, CircleHelp, FileText, FileSignature, Mail, MapPin, Phone, Receipt, TriangleAlert, UserRound } from "lucide-react";
import type { Projet } from "@/lib/travaux";
import type { Technicien } from "@/lib/donnees";
import { AUTEUR, dateHeure, dateLongue, eur, etapeInfo, heureFr, jourLong, jourParis } from "@/lib/format";
import { PARCOURS, rangParcours } from "@/lib/metier";
import { QualificationSchema } from "@/lib/agent/types";
import { pctFr } from "@/lib/devis-calcul";
import { Alert, Badge, Card, CardTitle, cn } from "@/components/ui";
import { AnnulerForm } from "@/components/cycle/AnnulerForm";
import {
  DemarrerChantier, PaiementFacture, PlanifierChantierForm, PlanifierVisiteForm, PreparerDevis, RenvoyerFacture, TerminerChantierForm, VisiteFaite,
} from "./actions-projet";

const LOGEMENT: Record<string, string> = { maison: "Maison", appartement: "Appartement", local_professionnel: "Local professionnel", autre: "Autre" };
const ANCIENNETE: Record<string, string> = { plus_2_ans: "Plus de 2 ans", moins_2_ans: "Moins de 2 ans", inconnue: "Inconnue" };
const TYPE_FACTURE: Record<string, string> = { acompte: "Facture d’acompte", solde: "Facture de solde", facture: "Facture" };

function Parcours({ etape }: { etape: string }) {
  const rang = rangParcours("travaux", etape);
  const arrete = etape === "refusee" || etape === "annulee";
  return (
    <ol className="mb-6 grid grid-cols-7 gap-1" aria-label="Avancement">
      {PARCOURS.travaux.map((p, i) => {
        const fait = !arrete && i <= rang;
        return (
          <li key={p.etape} className="min-w-0">
            <div className={cn("h-1.5 rounded-full", fait ? "bg-accent" : "bg-sunken")} />
            <p className={cn("mt-1 truncate text-[10px] font-semibold sm:text-xs", fait ? "text-fg" : "text-muted")} aria-current={i === rang ? "step" : undefined}>
              {p.label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function Qualification({ q }: { q: unknown }) {
  const r = QualificationSchema.safeParse(q ?? {});
  if (!q || !r.success) return null;
  const x = r.data;
  return (
    <Card className="p-4 text-sm">
      <p className="mb-2 font-display font-bold">Analyse de la demande</p>
      {x.resume && <p className="mb-2">{x.resume}</p>}
      <div className="flex flex-wrap gap-2">
        <Badge tone={x.visite_recommandee ? "warn" : "ok"}>{x.visite_recommandee ? "Visite technique conseillée" : "Devis possible sans visite"}</Badge>
        {x.tva_probable && <Badge tone="info">TVA probable {pctFr(x.tva_probable.taux)}</Badge>}
        <Badge>Complexité {x.complexite}</Badge>
      </div>
      {x.raison_visite && <p className="mt-2 text-muted">{x.raison_visite}</p>}
      {x.infos_manquantes.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 font-semibold text-info">
            <CircleHelp className="size-4" /> À demander au client
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
            {x.infos_manquantes.map((i, n) => (
              <li key={n}>{i}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** L'action principale de l'écran, selon l'étape du projet. */
function ActionPrincipale({ p, techniciens, artisanId }: { p: Projet; techniciens: Technicien[]; artisanId: string }) {
  const d = p.demande;
  const devis = p.devis;
  const demain = jourParis(1);
  const visitePrevue = p.visites.find((v) => v.statut === "planifiee");

  switch (d.etape) {
    case "nouvelle":
    case "visite_planifiee":
      return (
        <div className="space-y-3">
          <Qualification q={d.qualification} />
          {visitePrevue && (
            <Alert tone="info" title={`Visite prévue ${jourLong(visitePrevue.debut).toLowerCase()} à ${heureFr(visitePrevue.debut)}`}>
              Avec {(visitePrevue.technicien as unknown as { nom: string } | null)?.nom ?? "le technicien"}.
              <VisiteFaite interventionId={visitePrevue.id} demandeId={d.id} />
            </Alert>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <PreparerDevis demandeId={d.id} />
            {!visitePrevue && <PlanifierVisiteForm demandeId={d.id} techniciens={techniciens} jourDefaut={demain} />}
          </div>
        </div>
      );
    case "devis_en_preparation":
      return (
        <div className="space-y-3">
          <Alert tone="warn" title="Devis en préparation">
            Le brouillon {devis?.numero} attend votre relecture. Rien n’est envoyé au client sans votre validation.
          </Alert>
          <Link href={`/demandes/${d.id}/devis`} className="inline-flex h-12 items-center gap-2 rounded-md bg-accent px-5 text-base font-semibold text-accent-fg hover:opacity-90">
            <FileText className="size-4" /> Relire et envoyer le devis
          </Link>
        </div>
      );
    case "devis_envoye":
      return (
        <Alert tone="accent" title="En attente de la signature du client">
          Devis {devis?.numero} envoyé le {devis?.envoye_at ? dateHeure(devis.envoye_at) : "—"}, valable jusqu’au {devis ? dateLongue(devis.valide_jusqu) : "—"}.
          {devis && !devis.email_envoye && <p className="mt-1 font-semibold text-warn">L’email n’est pas parti : ouvrez le devis pour le renvoyer.</p>}
        </Alert>
      );
    case "devis_signe":
      return (
        <div className="space-y-3">
          <Alert tone="ok" title="Devis signé : chantier à planifier">
            Signé par {devis?.signataire_nom} le {devis?.signe_at ? dateHeure(devis.signe_at) : "—"}. Choisissez les dates et l’équipe, ou glissez le projet sur le planning.
          </Alert>
          <Card className="p-4">
            <PlanifierChantierForm demandeId={d.id} techniciens={techniciens} jourDefaut={demain} />
          </Card>
        </div>
      );
    case "planifiee":
    case "en_cours":
      return p.chantier ? (
        <div className="space-y-3">
          <Alert tone="info" title={d.etape === "en_cours" ? "Chantier en cours" : `Chantier du ${dateLongue(p.chantier.date_debut)} au ${dateLongue(p.chantier.date_fin)}`}>
            Équipe : {(p.chantier.equipe as { technicien: { nom: string } | null }[]).map((e) => e.technicien?.nom).filter(Boolean).join(", ")}.
          </Alert>
          <div className="flex flex-col gap-2 sm:flex-row">
            <TerminerChantierForm chantierId={p.chantier.id} demandeId={d.id} artisanId={artisanId} />
            {d.etape === "planifiee" && <DemarrerChantier chantierId={p.chantier.id} demandeId={d.id} />}
          </div>
        </div>
      ) : null;
    case "terminee": {
      const solde = p.factures.find((f) => f.type === "solde");
      return solde?.statut === "emise" ? (
        <Alert tone="ok" title="Projet terminé">
          Facture de solde {solde.numero} envoyée, avec le remerciement et la demande d’avis.
        </Alert>
      ) : (
        <Alert tone="warn" title="Facture de solde à envoyer">
          Le chantier est terminé, mais la facture n’est pas encore partie. Utilisez « Envoyer au client » dans la liste des factures.
        </Alert>
      );
    }
    default:
      return (
        <Alert tone="neutral" title={d.etape === "refusee" ? "Devis refusé par le client" : "Projet annulé"}>
          {devis?.refus_motif ? `Motif : ${devis.refus_motif}` : "Aucune action n’est attendue."}
        </Alert>
      );
  }
}

export function FicheProjet({ p, techniciens, artisanId, cree, envoye, apercu }: { p: Projet; techniciens: Technicien[]; artisanId: string; cree: boolean; envoye: boolean; apercu?: string }) {
  const d = p.demande;
  const c = d.client as { type_client?: string; siren?: string | null; tva_intracom?: string | null; adresse_facturation?: string | null } | null;
  const e = etapeInfo(d.etape, "travaux");
  const devis = p.devis;
  return (
    <>
      <Link href="/demandes" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-fg">
        <ChevronLeft className="size-4" /> Projets
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="font-display text-2xl font-extrabold">{d.client_nom || "Client sans nom"}</h1>
        <Badge tone={e.tone}>{e.label}</Badge>
        {d.donnees_fictives && <Badge tone="warn">Démo</Badge>}
      </div>
      <p className="-mt-3 mb-5 text-sm text-muted tnum">
        {d.type_travaux ? `${d.type_travaux} · ` : ""}
        {d.reference} · reçu le {dateHeure(d.created_at)}
      </p>
      {cree && <Alert tone="ok" className="mb-4" title="Projet créé">Préparez le devis, ou planifiez d’abord une visite technique.</Alert>}
      {envoye && devis?.statut === "envoye" && (
        <Alert tone="ok" className="mb-4" title="Devis envoyé">
          Le client a reçu le devis {devis.numero} par email, avec son lien de signature.
          {apercu && /^[A-Za-z0-9_-]{20,}$/.test(apercu) && (
            <a href={`/devis/${apercu}`} target="_blank" rel="noreferrer" className="mt-2 block font-semibold underline">
              Démonstration : ouvrir le devis comme le client
            </a>
          )}
        </Alert>
      )}

      <Parcours etape={d.etape} />
      <section className="mb-6" aria-label="Action à faire">
        <ActionPrincipale p={p} techniciens={techniciens} artisanId={artisanId} />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="min-w-0 space-y-4">
          {devis && (
            <Card>
              <CardTitle action={<span className="text-sm font-semibold text-muted tnum">{devis.numero}</span>}>Devis</CardTitle>
              <div className="space-y-2 px-4 pb-4 text-sm">
                <dl className="grid grid-cols-2 gap-y-1 tnum">
                  <dt className="text-muted">Total HT</dt>
                  <dd className="text-right">{eur(devis.total_ht)}</dd>
                  <dt className="text-muted">TVA</dt>
                  <dd className="text-right">{eur(devis.montant_tva)}</dd>
                  <dt className="font-semibold">Total TTC</dt>
                  <dd className="text-right font-semibold">{eur(devis.total_ttc)}</dd>
                  {Number(devis.acompte_pct) > 0 && (
                    <>
                      <dt className="text-muted">Acompte {pctFr(Number(devis.acompte_pct))}</dt>
                      <dd className="text-right">{eur(devis.montant_acompte_ttc)}</dd>
                    </>
                  )}
                </dl>
                {devis.statut === "signe" && (
                  <p className="flex items-center gap-1.5 font-semibold text-ok">
                    <FileSignature className="size-4" /> Signé par {devis.signataire_nom} le {dateHeure(devis.signe_at)}
                    {Array.isArray(devis.options_choisies) && devis.options_choisies.length > 0 ? ` · ${devis.options_choisies.length} option(s) choisie(s)` : ""}
                  </p>
                )}
                <div className="flex flex-wrap gap-4 pt-1">
                  <Link href={`/demandes/${d.id}/devis`} className="font-semibold text-accent hover:underline">
                    {devis.statut === "brouillon" ? "Modifier" : "Voir le détail"}
                  </Link>
                  {devis.statut !== "brouillon" && (
                    <a href={`/api/devis/${devis.id}/pdf`} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
                      PDF
                    </a>
                  )}
                </div>
              </div>
            </Card>
          )}

          {p.factures.length > 0 && (
            <Card>
              <CardTitle>Factures</CardTitle>
              <ul className="divide-y divide-border border-t border-border text-sm">
                {p.factures.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div>
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Receipt className="size-4 text-muted" /> {TYPE_FACTURE[f.type]} {f.numero}
                      </p>
                      <p className="text-xs text-muted">
                        {eur(f.total_ttc)} TTC · {f.statut === "emise" ? `envoyée le ${dateHeure(f.emise_at!)}` : "pas encore envoyée"}
                        {f.paye_at ? ` · payée le ${dateLongue(f.paye_at)}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {f.paye_at ? <Badge tone="ok">Payée</Badge> : f.statut === "emise" ? <Badge tone="warn">À encaisser</Badge> : null}
                      <a href={`/api/factures/${f.id}/pdf`} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">
                        PDF
                      </a>
                      {f.statut !== "emise" ? <RenvoyerFacture factureId={f.id} /> : <PaiementFacture factureId={f.id} demandeId={d.id} payee={!!f.paye_at} />}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="border-t border-border px-4 py-2 text-xs text-muted">Factures numérotées en continu, données structurées préparées pour la facturation électronique.</p>
            </Card>
          )}

          {p.chantier && (
            <Card>
              <CardTitle>Chantier</CardTitle>
              <div className="space-y-1.5 px-4 pb-4 text-sm">
                <p className="flex items-center gap-2">
                  <CalendarClock className="size-4 text-muted" /> Du {dateLongue(p.chantier.date_debut)} au {dateLongue(p.chantier.date_fin)}
                </p>
                {(p.chantier.equipe as { technicien_id: string; date_debut: string; date_fin: string; technicien: { nom: string; couleur: string | null } | null }[]).map((m) => (
                  <p key={m.technicien_id} className="flex items-center gap-2">
                    <span className="inline-block size-3 rounded-full" style={{ background: m.technicien?.couleur ?? "var(--muted)" }} />
                    {m.technicien?.nom}
                    <span className="text-xs text-muted">
                      ({dateLongue(m.date_debut)} → {dateLongue(m.date_fin)})
                    </span>
                  </p>
                ))}
                {p.chantier.constat && (
                  <div className="mt-2 rounded-md bg-sunken p-3">
                    <p className="font-semibold">Fin de chantier</p>
                    <p className="whitespace-pre-line">{p.chantier.constat}</p>
                    {p.chantier.reserves && (
                      <p className="mt-1 flex items-start gap-1.5 text-warn">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0" /> Réserves : {p.chantier.reserves}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </Card>
          )}

          {p.photos.length > 0 && (
            <Card>
              <CardTitle>Photos</CardTitle>
              <div className="grid grid-cols-3 gap-2 px-4 pb-4 sm:grid-cols-4">
                {p.photos.map((ph) => (
                  <a key={ph.id} href={ph.url} target="_blank" rel="noreferrer" className="relative block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt={ph.legende ?? "Photo du projet"} className="aspect-square w-full rounded-md border border-border object-cover" loading="lazy" />
                    {ph.categorie === "fin_chantier" && <span className="absolute bottom-1 left-1 rounded bg-ink/80 px-1.5 text-[10px] font-semibold text-ink-fg">Fin</span>}
                  </a>
                ))}
              </div>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardTitle>Client</CardTitle>
            <ul className="space-y-1.5 px-4 pb-4 text-sm">
              <li className="flex items-center gap-2">
                {c?.type_client === "professionnel" ? <Building2 className="size-4 shrink-0 text-muted" /> : <UserRound className="size-4 shrink-0 text-muted" />} {d.client_nom}
              </li>
              {d.client_telephone && (
                <li className="flex items-center gap-2">
                  <Phone className="size-4 shrink-0 text-muted" />
                  <a href={`tel:${d.client_telephone.replace(/\s/g, "")}`} className="tnum hover:underline">
                    {d.client_telephone}
                  </a>
                </li>
              )}
              {d.client_email && (
                <li className="flex items-center gap-2 break-all">
                  <Mail className="size-4 shrink-0 text-muted" /> {d.client_email}
                </li>
              )}
              {d.client_adresse && (
                <li className="flex items-center gap-2">
                  <MapPin className="size-4 shrink-0 text-muted" /> {d.client_adresse}
                </li>
              )}
              {c?.type_client === "professionnel" && (
                <li className="rounded-md bg-sunken p-2 text-xs text-muted">
                  SIREN {c.siren ?? "—"} · TVA {c.tva_intracom ?? "—"}
                  {c.adresse_facturation ? <span className="block">Facturation : {c.adresse_facturation}</span> : null}
                </li>
              )}
            </ul>
          </Card>
          <Card>
            <CardTitle>Projet</CardTitle>
            <div className="space-y-2 px-4 pb-4 text-sm">
              <p className="whitespace-pre-line">{d.message}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                {d.type_logement && (
                  <>
                    <dt className="text-muted">Logement</dt>
                    <dd>{LOGEMENT[d.type_logement] ?? d.type_logement}</dd>
                  </>
                )}
                {d.anciennete_logement && (
                  <>
                    <dt className="text-muted">Ancienneté</dt>
                    <dd>{ANCIENNETE[d.anciennete_logement] ?? d.anciennete_logement}</dd>
                  </>
                )}
                {d.quantites && (
                  <>
                    <dt className="text-muted">Quantités</dt>
                    <dd>{d.quantites}</dd>
                  </>
                )}
                {d.delai_souhaite && (
                  <>
                    <dt className="text-muted">Délai</dt>
                    <dd>{d.delai_souhaite}</dd>
                  </>
                )}
                {d.budget_indicatif && (
                  <>
                    <dt className="text-muted">Budget</dt>
                    <dd>{d.budget_indicatif}</dd>
                  </>
                )}
              </dl>
            </div>
          </Card>
          {p.historique.length > 0 && (
            <Card>
              <CardTitle>Historique</CardTitle>
              <ol className="space-y-2.5 px-4 pb-4 text-sm">
                {p.historique.map((h) => (
                  <li key={h.id} className="flex gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-ok" />
                    <div className="min-w-0">
                      <p className="font-semibold">{etapeInfo(h.etape_apres, "travaux").label}</p>
                      <p className="text-xs text-muted tnum">
                        {dateHeure(h.created_at)} · {AUTEUR[h.auteur_type] ?? h.auteur_type}
                        {h.commentaire ? ` · ${h.commentaire}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
          {!["terminee", "annulee", "refusee"].includes(d.etape) && <AnnulerForm demandeId={d.id} />}
        </div>
      </div>
    </>
  );
}
