"use client";

import { useEffect, useMemo } from "react";
import { Camera, X } from "lucide-react";

/** Sélection de photos (appareil photo sur téléphone) avec aperçus. */
export function ChoixPhotos({ fichiers, onChange, libelle = "Ajouter des photos" }: { fichiers: File[]; onChange: (f: File[]) => void; libelle?: string }) {
  const apercus = useMemo(() => fichiers.map((f) => URL.createObjectURL(f)), [fichiers]);
  useEffect(() => () => apercus.forEach((u) => URL.revokeObjectURL(u)), [apercus]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {apercus.map((u, i) => (
          <div key={u} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt={`Photo ${i + 1}`} className="size-20 rounded-md border border-border object-cover" />
            <button
              type="button"
              onClick={() => onChange(fichiers.filter((_, j) => j !== i))}
              className="absolute -right-2 -top-2 inline-flex size-6 items-center justify-center rounded-full bg-ink text-ink-fg"
              aria-label={`Retirer la photo ${i + 1}`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        <label className="inline-flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-border text-center text-[11px] font-semibold text-muted hover:border-accent hover:text-fg">
          <Camera className="size-5" />
          {libelle}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              const nouveaux = Array.from(e.target.files ?? []).slice(0, 12 - fichiers.length);
              onChange([...fichiers, ...nouveaux]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {fichiers.length > 0 && <p className="mt-1 text-xs text-muted">{fichiers.length} photo{fichiers.length > 1 ? "s" : ""} · 12 au maximum</p>}
    </div>
  );
}
