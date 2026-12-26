"use client";

import { useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { Card, cn } from "@/components/ui";
import { calculerDevis, pctFr, sectionsDepuis, UNITE_LABEL } from "@/lib/devis-calcul";
import { eur } from "@/lib/format";
import { Signature } from "./signature";

/** Devis travaux côté client : sections, options à cocher, totaux mis à jour, puis signature. */
export function DevisTravauxPublic({ token, sections: brutes, remise, acomptePct, choisiesInitiales, signable }: { token: string; sections: unknown; remise: number; acomptePct: number; choisiesInitiales: string[]; signable: boolean }) {
  const sections = useMemo(() => sectionsDepuis(brutes), [brutes]);
  const [choisies, setChoisies] = useState<string[]>(choisiesInitiales);
  const calcul = useMemo(() => calculerDevis(sections, remise, choisies, acomptePct), [sections, remise, choisies, acomptePct]);
  const aOptions = sections.some((s) => s.lignes.some((l) => l.option));

  return (
    <>
      {sections.map((s) => (
        <Card key={s.id} className="mb-3 overflow-hidden">
          <h2 className="border-b border-border bg-sunken px-4 py-2 font-display font-bold">{s.titre}</h2>
          <ul className="divide-y divide-border">
            {s.lignes.map((l) => {
              const montant = Math.round(l.quantite * l.prix_unitaire_ht * 100) / 100;
              const coche = choisies.includes(l.id);
              return (
                <li key={l.id} className={cn("px-4 py-2.5 text-sm", l.option && !coche && "bg-sunken/40")}>
                  {l.option ? (
                    <label className={cn("flex items-start gap-3", signable ? "cursor-pointer" : "")}>
                      <input
                        type="checkbox"
                        checked={coche}
                        disabled={!signable}
                        onChange={(e) => setChoisies(e.target.checked ? [...choisies, l.id] : choisies.filter((x) => x !== l.id))}
                        className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="mr-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent">Option</span>
                        {l.designation}
                        <span className="block text-xs text-muted tnum">
                          {String(l.quantite).replace(".", ",")} {UNITE_LABEL[l.unite]} × {eur(l.prix_unitaire_ht)} HT · TVA {pctFr(l.tva)}
                        </span>
                      </span>
                      <span className={cn("shrink-0 font-semibold tnum", !coche && "text-muted")}>{eur(montant)}</span>
                    </label>
                  ) : (
                    <div className="flex items-start gap-3">
                      <span className="min-w-0 flex-1">
                        {l.designation}
                        <span className="block text-xs text-muted tnum">
                          {String(l.quantite).replace(".", ",")} {UNITE_LABEL[l.unite]} × {eur(l.prix_unitaire_ht)} HT · TVA {pctFr(l.tva)}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tnum">{eur(montant)}</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      <Card className="mb-5 p-4">
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-x-6 gap-y-1 text-sm tnum">
          <dt className="text-muted">Total HT</dt>
          <dd className="text-right">{eur(calcul.total_ht_brut)}</dd>
          {calcul.remise_ht > 0 && (
            <>
              <dt className="text-muted">Remise</dt>
              <dd className="text-right">− {eur(calcul.remise_ht)}</dd>
            </>
          )}
          {calcul.ventilation_tva.map((v) => (
            <div key={v.taux} className="contents">
              <dt className="text-muted">TVA {pctFr(v.taux)}</dt>
              <dd className="text-right">{eur(v.montant_tva)}</dd>
            </div>
          ))}
          <dt className="font-display text-base font-bold">Total TTC</dt>
          <dd className="text-right font-display text-base font-bold">{eur(calcul.total_ttc)}</dd>
          {calcul.acompte.pct > 0 && (
            <>
              <dt className="text-muted">Acompte à la signature ({pctFr(calcul.acompte.pct)})</dt>
              <dd className="text-right">{eur(calcul.acompte.total_ttc)}</dd>
            </>
          )}
        </dl>
        {aOptions && signable && <p className="mt-2 text-xs text-muted">Cochez les options que vous souhaitez : le total se met à jour.</p>}
        <a href={`/devis/${token}/pdf`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline">
          <FileText className="size-4" /> Télécharger le devis (PDF)
        </a>
      </Card>

      {signable && <Signature token={token} totalTtc={calcul.total_ttc} options={choisies} />}
    </>
  );
}
