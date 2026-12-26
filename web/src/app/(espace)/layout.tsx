import Link from "next/link";
import { LogOut } from "lucide-react";
import { requireArtisan } from "@/lib/auth";
import { lireEntreprise } from "@/lib/donnees";
import { NOM_PRODUIT, texteSur } from "@/lib/metier";
import { seDeconnecter } from "@/app/connexion/actions";
import { NavLiens } from "./nav";

export default async function EspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await requireArtisan();
  const entreprise = await lireEntreprise();
  const metier = entreprise?.metier ?? "urgence";
  const couleur = entreprise?.couleur_principale;
  // La couleur de l'entreprise remplace l'orange par défaut (boutons, liens, accents)
  const theme = couleur
    ? ({ "--accent": couleur, "--accent-fg": texteSur(couleur), "--accent-soft": `color-mix(in srgb, ${couleur} 14%, var(--surface))` } as React.CSSProperties)
    : undefined;
  return (
    <div className="min-h-dvh pb-16 md:pb-0" style={theme}>
      <header className="sticky top-0 z-30 bg-ink text-ink-fg" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link href={user.role === "gerant" ? "/tableau-de-bord" : "/agenda"} className="flex min-w-0 items-center gap-2">
            {entreprise?.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={entreprise.logo_url} alt="" className="size-8 shrink-0 rounded-md bg-white object-contain p-0.5" />
            ) : (
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-accent font-display font-extrabold text-accent-fg">{NOM_PRODUIT.charAt(0)}</span>
            )}
            <span className="truncate font-display font-bold">{entreprise?.entreprise ?? NOM_PRODUIT}</span>
          </Link>
          <NavLiens role={user.role} metier={metier} variante="haut" />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-48 truncate text-sm text-ink-fg/70 lg:inline">{user.email}</span>
            <form action={seDeconnecter}>
              <button type="submit" className="inline-flex size-9 items-center justify-center rounded-md text-ink-fg/80 hover:bg-white/10" aria-label="Se déconnecter" title="Se déconnecter">
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">{children}</main>
      <NavLiens role={user.role} metier={metier} variante="bas" />
    </div>
  );
}
