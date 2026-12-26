"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CircleHelp, FileText, Library, Plus, Save, Search, Send, Trash2, TriangleAlert } from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea, cn } from "@/components/ui";
import { Attente, TITRE_ERREUR, appelLong } from "@/components/Attente";
import { enregistrerBrouillonDevis } from "@/app/(espace)/actions-travaux";
import { calculerDevis, pctFr, UNITE_LABEL, UNITES, type LigneDevis, type SectionDevis, type Unite } from "@/lib/devis-calcul";
import { eur } from "@/lib/format";
import type { Ouvrage } from "@/lib/travaux";
import type { ApiReponse } from "@/lib/agent/types";

interface Contenu {
  objet: string;
  sections: SectionDevis[];
  remise_ht: number;
  acompte_pct: number;
  conditions: string;
  avertissements: string[];
  infos_manquantes: string[];
}

const idAleatoire = (p: string) => `${p}${Math.random().toString(36).slice(2, 9)}`;

function ligneDepuisOuvrage(o: Ouvrage): LigneDevis {
  return {
    id: idAleatoire("l"), ouvrage_id: o.id, designation: o.designation, unite: o.unite, quantite: 1,
    prix_unitaire_ht: o.prix_unitaire_ht, tva: o.tva_defaut, option: false, part_fourniture_pct: o.part_fourniture_pct,
  };
}

/** Recherche dans la bibliothèque d'ouvrages (désignation, code ou catégorie). */
function Recherche({ ouvrages, onChoix }: { ouvrages: Ouvrage[]; onChoix: (o: Ouvrage) => void }) {
  const [q, setQ] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const r = q.trim().toLowerCase();
  const resultats = (r ? ouvrages.filter((o) => `${o.code ?? ""} ${o.designation} ${o.categorie}`.toLowerCase().includes(r)) : ouvrages).slice(0, 30);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted" />
      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOuvert(true);
        }}
        onFocus={() => setOuvert(true)}
        onBlur={() => setTimeout(() => setOuvert(false), 150)}
        placeholder="Ajouter un ouvrage de la bibliothèque…"
        className="pl-9"
        aria-label="Rechercher un ouvrage"
      />
      {ouvert && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-border bg-surface shadow-lg" role="listbox">
          {resultats.length === 0 && <li className="px-3 py-2 text-sm text-muted">Aucun ouvrage trouvé.</li>}
          {resultats.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-sunken"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChoix(o);
                  setQ("");
                  setOuvert(false);
                }}
              >
                <span className="min-w-0">
                  <span className="font-mono text-xs text-muted">{o.code} </span>
                  {o.designation}
                </span>
                <span className="shrink-0 tnum text-muted">
                  {eur(o.prix_unitaire_ht)} / {UNITE_LABEL[o.unite]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LigneEdition({ l, modifiable, onChange, onSupprimer, onMonter, onDescendre }: { l: LigneDevis; modifiable: boolean; onChange: (l: LigneDevis) => void; onSupprimer: () => void; onMonter?: () => void; onDescendre?: () => void }) {
  const aChiffrer = l.prix_unitaire_ht === 0 || l.designation.startsWith("À chiffrer");
  const total = Math.round((l.quantite || 0) * (l.prix_unitaire_ht || 0) * 100) / 100;
  return (
    <div className={cn("grid grid-cols-6 gap-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_4.5rem_5.75rem_6.5rem_6.25rem_auto] sm:items-end", aChiffrer ? "border-warn/50 bg-warn-soft/40" : "border-border", l.option && "border-dashed")}>
      <Field label="Désignation" htmlFor={`${l.id}_d`} className="col-span-6 sm:col-span-1">
        <Input id={`${l.id}_d`} value={l.designation} disabled={!modifiable} onChange={(e) => onChange({ ...l, designation: e.target.value })} />
      </Field>
      <Field label="Qté" htmlFor={`${l.id}_q`} className="col-span-2 sm:col-span-1">
        <Input id={`${l.id}_q`} type="number" inputMode="decimal" min={0} step="any" value={l.quantite} disabled={!modifiable} onChange={(e) => onChange({ ...l, quantite: Number(e.target.value) })} />
      </Field>
      <Field label="Unité" htmlFor={`${l.id}_u`} className="col-span-2 sm:col-span-1">
        <Select id={`${l.id}_u`} value={l.unite} disabled={!modifiable} onChange={(e) => onChange({ ...l, unite: e.target.value as Unite })}>
          {UNITES.map((u) => (
            <option key={u} value={u}>
              {UNITE_LABEL[u]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="PU HT" htmlFor={`${l.id}_p`} className="col-span-2 sm:col-span-1">
        <Input id={`${l.id}_p`} type="number" inputMode="decimal" min={0} step="0.01" value={l.prix_unitaire_ht} disabled={!modifiable} onChange={(e) => onChange({ ...l, prix_unitaire_ht: Number(e.target.value) })} />
      </Field>
      <Field label="TVA" htmlFor={`${l.id}_t`} className="col-span-2 sm:col-span-1">
        <Select id={`${l.id}_t`} value={String(l.tva)} disabled={!modifiable} onChange={(e) => onChange({ ...l, tva: Number(e.target.value) })}>
          <option value="20">20 %</option>
          <option value="10">10 %</option>
          <option value="5.5">5,5 %</option>
        </Select>
      </Field>
      <div className="col-span-4 flex items-center justify-between gap-2 sm:col-span-1 sm:min-w-[5.5rem] sm:flex-col sm:items-end">
        <span className="font-semibold tnum">{eur(total)}</span>
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
          <input type="checkbox" checked={l.option} disabled={!modifiable} onChange={(e) => onChange({ ...l, option: e.target.checked })} className="size-4 accent-[var(--accent)]" /> Option
        </label>
      </div>
      {(l.justification_tva || modifiable) && (
        <div className="col-span-6 flex items-center justify-between gap-2 text-xs text-muted">
          <span className="min-w-0 truncate" title={l.justification_tva ?? ""}>
            {l.justification_tva ? `TVA ${pctFr(l.tva)} : ${l.justification_tva}` : ""}
          </span>
          {modifiable && (
            <span className="flex shrink-0 gap-1">
              {onMonter && (
                <button type="button" onClick={onMonter} className="inline-flex size-8 items-center justify-center rounded hover:bg-sunken" aria-label="Monter la ligne">
                  <ArrowUp className="size-4" />
                </button>
              )}
              {onDescendre && (
                <button type="button" onClick={onDescendre} className="inline-flex size-8 items-center justify-center rounded hover:bg-sunken" aria-label="Descendre la ligne">
                  <ArrowDown className="size-4" />
                </button>
              )}
              <button type="button" onClick={onSupprimer} className="inline-flex size-8 items-center justify-center rounded text-bad hover:bg-bad-soft" aria-label="Supprimer la ligne">
                <Trash2 className="size-4" />
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function EditeurDevis(p: { devisId: string; demandeId: string; modifiable: boolean; emailClient: string | null; avertissementInitial: string | null; initial: Contenu; ouvrages: Ouvrage[] }) {
  const [c, setC] = useState<Contenu>(p.initial);
  const [modifie, setModifie] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(p.avertissementInitial ? { ok: false, texte: p.avertissementInitial } : null);
  const [enregistrement, demarrer] = useTransition();
  const [envoi, setEnvoi] = useState(false);
  const router = useRouter();
  const calcul = useMemo(() => calculerDevis(c.sections, c.remise_ht, [], c.acompte_pct), [c]);
  const vide = !c.sections.some((s) => s.lignes.length);
  const aChiffrer = c.sections.flatMap((s) => s.lignes).filter((l) => l.prix_unitaire_ht === 0 || l.designation.startsWith("À chiffrer")).length;

  const maj = (x: Partial<Contenu>) => {
    setC({ ...c, ...x });
    setModifie(true);
  };
  const majSection = (i: number, s: SectionDevis) => maj({ sections: c.sections.map((x, j) => (j === i ? s : x)) });
  const deplacer = (si: number, li: number, d: -1 | 1) => {
    const s = c.sections[si];
    const lignes = [...s.lignes];
    [lignes[li], lignes[li + d]] = [lignes[li + d], lignes[li]];
    majSection(si, { ...s, lignes });
  };
  const contenu = () => ({ objet: c.objet, sections: c.sections, remise_ht: c.remise_ht, acompte_pct: c.acompte_pct, conditions: c.conditions });

  const enregistrer = () =>
    demarrer(async () => {
      const r = await enregistrerBrouillonDevis(p.devisId, contenu());
      setMessage(r ? { ok: r.ok, texte: r.message } : null);
      if (r?.ok) {
        setModifie(false);
        router.refresh();
      }
    });

  async function envoyer() {
    setMessage(null);
    if (!p.emailClient) return setMessage({ ok: false, texte: "Ajoutez l’email du client sur la fiche du projet avant d’envoyer le devis." });
    setEnvoi(true);
    const s = await enregistrerBrouillonDevis(p.devisId, contenu());
    if (!s?.ok) {
      setEnvoi(false);
      return setMessage({ ok: false, texte: s?.message ?? "Enregistrement impossible." });
    }
    const r = (await appelLong<ApiReponse>(`/api/devis/${p.devisId}/envoyer`)) as ApiReponse;
    if (r.ok) return router.push(`/demandes/${p.demandeId}?envoye=1${r.jetonDemo ? `&apercu=${encodeURIComponent(r.jetonDemo)}` : ""}`);
    setEnvoi(false);
    setMessage({ ok: false, texte: `${TITRE_ERREUR[r.code] ?? "Erreur"} : ${r.message}` });
  }

  if (envoi) return <Attente titre="Envoi du devis au client" dureeHabituelle={10} detail="PDF avec votre logo et vos mentions, email avec le lien de signature." />;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {message && <Alert tone={message.ok ? "ok" : "warn"}>{message.texte}</Alert>}
        {(c.avertissements.length > 0 || c.infos_manquantes.length > 0) && (
          <Card className="space-y-2 p-4 text-sm">
            {c.avertissements.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-warn">
                  <TriangleAlert className="size-4" /> À vérifier avant l’envoi
                </p>
                <ul className="list-disc space-y-0.5 pl-5 text-muted">
                  {c.avertissements.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
            {c.infos_manquantes.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-info">
                  <CircleHelp className="size-4" /> Informations manquantes
                </p>
                <ul className="list-disc space-y-0.5 pl-5 text-muted">
                  {c.infos_manquantes.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}

        <Field label="Objet du devis" htmlFor="objet">
          <Input id="objet" value={c.objet} disabled={!p.modifiable} onChange={(e) => maj({ objet: e.target.value })} />
        </Field>

        {c.sections.map((s, si) => (
          <Card key={s.id} className="space-y-3 p-3 sm:p-4">
            <div className="flex items-center gap-2">
              <Input value={s.titre} disabled={!p.modifiable} onChange={(e) => majSection(si, { ...s, titre: e.target.value })} className="font-display font-bold" aria-label="Titre de la section" />
              {p.modifiable && (
                <button type="button" onClick={() => maj({ sections: c.sections.filter((_, j) => j !== si) })} className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-bad hover:bg-bad-soft" aria-label={`Supprimer la section ${s.titre}`}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
            {s.lignes.map((l, li) => (
              <LigneEdition
                key={l.id}
                l={l}
                modifiable={p.modifiable}
                onChange={(n) => majSection(si, { ...s, lignes: s.lignes.map((x) => (x.id === l.id ? n : x)) })}
                onSupprimer={() => majSection(si, { ...s, lignes: s.lignes.filter((x) => x.id !== l.id) })}
                onMonter={li > 0 ? () => deplacer(si, li, -1) : undefined}
                onDescendre={li < s.lignes.length - 1 ? () => deplacer(si, li, 1) : undefined}
              />
            ))}
            {p.modifiable && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                <Recherche ouvrages={p.ouvrages} onChoix={(o) => majSection(si, { ...s, lignes: [...s.lignes, ligneDepuisOuvrage(o)] })} />
                <Button
                  onClick={() => majSection(si, { ...s, lignes: [...s.lignes, { id: idAleatoire("l"), designation: "", unite: "u", quantite: 1, prix_unitaire_ht: 0, tva: 10, option: false }] })}
                >
                  <Plus /> Ligne libre
                </Button>
              </div>
            )}
          </Card>
        ))}
        {p.modifiable && (
          <Button onClick={() => maj({ sections: [...c.sections, { id: idAleatoire("s"), titre: "Nouvelle section", lignes: [] }] })}>
            <Library /> Ajouter une section
          </Button>
        )}

        <Card className="grid grid-cols-2 gap-3 p-4">
          <Field label="Remise HT (€)" htmlFor="remise">
            <Input id="remise" type="number" min={0} step="0.01" value={c.remise_ht} disabled={!p.modifiable} onChange={(e) => maj({ remise_ht: Number(e.target.value) })} />
          </Field>
          <Field label="Acompte à la signature (%)" htmlFor="acompte">
            <Input id="acompte" type="number" min={0} max={100} step="1" value={c.acompte_pct} disabled={!p.modifiable} onChange={(e) => maj({ acompte_pct: Number(e.target.value) })} />
          </Field>
          <Field label="Conditions" htmlFor="conditions" className="col-span-2">
            <Textarea id="conditions" rows={2} value={c.conditions} disabled={!p.modifiable} onChange={(e) => maj({ conditions: e.target.value })} />
          </Field>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Card className="space-y-3 p-4">
          <h2 className="font-display font-bold">Totaux</h2>
          <dl className="grid grid-cols-2 gap-y-1 text-sm tnum">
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
                <dt className="text-muted">Acompte {pctFr(calcul.acompte.pct)}</dt>
                <dd className="text-right">{eur(calcul.acompte.total_ttc)}</dd>
              </>
            )}
          </dl>
          {calcul.total_options_ht > 0 && <p className="text-xs text-muted">Options proposées au client : {eur(calcul.total_options_ht)} HT (ajoutées s’il les coche).</p>}
          {aChiffrer > 0 && p.modifiable && <Alert tone="warn">{aChiffrer} ligne(s) à chiffrer avant l’envoi.</Alert>}
          {p.modifiable ? (
            <div className="space-y-2">
              <Button variant="primary" className="h-12 w-full text-base" disabled={vide || calcul.total_ttc <= 0 || enregistrement} onClick={envoyer}>
                <Send /> Valider et envoyer
              </Button>
              <Button className="w-full" disabled={!modifie || enregistrement} onClick={enregistrer}>
                <Save /> {enregistrement ? "Enregistrement…" : modifie ? "Enregistrer le brouillon" : "Brouillon enregistré"}
              </Button>
              <a href={`/api/devis/${p.devisId}/pdf`} target="_blank" rel="noreferrer" className={cn("inline-flex h-11 w-full items-center justify-center gap-2 rounded-md text-sm font-semibold text-accent hover:underline", modifie && "pointer-events-none opacity-50")}>
                <FileText className="size-4" /> Aperçu du PDF {modifie ? "(enregistrez d’abord)" : ""}
              </a>
            </div>
          ) : (
            <a href={`/api/devis/${p.devisId}/pdf`} target="_blank" rel="noreferrer" className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border border-border text-sm font-semibold hover:bg-sunken">
              <FileText className="size-4" /> Voir le PDF
            </a>
          )}
        </Card>
      </aside>
    </div>
  );
}
