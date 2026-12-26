#!/usr/bin/env node
// Parcours « travaux » complet dans un vrai navigateur, sur l'entreprise de démonstration :
// nouveau projet analysé → devis préparé, validé et envoyé → signature avec option et acompte →
// chantier posé sur le planning par glisser-déposer → vue technicien (sans prix) → fin de chantier et facture de solde.
//
// Prérequis :
//   1. démonstration fraîchement réinitialisée (page « Parcours démo » → « Réinitialiser la démo ») ;
//   2. application lancée en mode simulé : AGENT_MOCK=1 npm run build && npm start
//   3. DEMO_MDP='<mot de passe affiché sur la page Parcours démo>' npm run test:e2e:travaux
// Le parcours modifie les données de démo : réinitialisez la démo après.

import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const BASE = opt("--url", "http://localhost:3000");
const CAPTURES = opt("--captures", "");
const MDP = process.env.DEMO_MDP;
if (!MDP) {
  console.error("Indiquez le mot de passe des comptes démo : DEMO_MDP=… (page « Parcours démo »).");
  process.exit(2);
}

let etape = 0;
const ok = (m) => console.log(`  \x1b[32m✔\x1b[0m ${++etape}. ${m}`);
const jour = (n) => {
  const d = new Date(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
const navigateur = await chromium.launch({ proxy });
const nouveau = async (mobile = false) => {
  const ctx = await navigateur.newContext({ ignoreHTTPSErrors: true, viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("    [erreur page]", e.message));
  return { ctx, page };
};
const capture = async (page, nom) => CAPTURES && page.screenshot({ path: `${CAPTURES}/${nom}.png`, fullPage: true });

async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', MDP);
  await page.getByRole("button", { name: /se connecter/i }).click();
  await page.waitForURL((u) => /^\/(tableau-de-bord|agenda|bienvenue)/.test(u.pathname), { timeout: 20_000 });
}

try {
  console.log("\nParcours travaux (n8n simulé, base réelle, entreprise de démonstration)\n");

  // ——— Gérant : tableau de bord ———
  const { page: g } = await nouveau();
  await connexion(g, "gerant@plomberie-demo.example");
  if (!g.url().includes("/tableau-de-bord")) throw new Error(`le gérant arrive sur ${g.url()}`);
  await g.getByRole("heading", { name: "À traiter" }).waitFor();
  await g.getByText("Taux de signature").waitFor();
  await g.getByText("Charge de l’équipe sur 4 semaines").waitFor();
  await capture(g, "01-tableau-de-bord");
  ok("Gérant connecté : tableau de bord travaux (à traiter, indicateurs, charge de l’équipe)");

  // ——— Nouveau projet, analysé par l'IA ———
  await g.goto(`${BASE}/demandes/nouvelle`);
  await g.getByRole("button", { name: /remplir avec un exemple/i }).click();
  await g.getByRole("button", { name: /créer le projet/i }).click();
  await g.waitForURL(/\/demandes\/[0-9a-f-]{36}\?cree=1/, { timeout: 60_000 });
  await g.getByText(/analyse/i).first().waitFor();
  await capture(g, "02-projet-cree");
  ok("Nouveau projet créé avec l’exemple, analysé par l’IA");

  // ——— Brouillon de devis : relecture, validation, envoi ———
  await g.goto(`${BASE}/demandes`);
  await g.getByText("Nicolas Michel").first().click();
  await g.waitForURL(/\/demandes\/[0-9a-f-]{36}$/);
  const projetDevis = g.url();
  await g.goto(`${projetDevis}/devis`);
  await g.getByRole("button", { name: /valider et envoyer/i }).waitFor();
  await capture(g, "03-editeur-devis");
  await g.getByRole("button", { name: /valider et envoyer/i }).click();
  await g.waitForURL(/envoye=1/, { timeout: 60_000 });
  const lien = await g.getByRole("link", { name: /ouvrir le devis comme le client/i }).getAttribute("href");
  if (!lien?.startsWith("/devis/")) throw new Error("lien de signature de démonstration absent");
  ok("Brouillon relu puis « Valider et envoyer » : PDF et email partis (simulés)");

  // ——— Client : option cochée, signature sur téléphone ———
  const { page: c } = await nouveau(true);
  await c.goto(`${BASE}${lien}`);
  const totalAvant = await c.getByText(/total ttc/i).first().locator("..").innerText();
  const option = c.locator('input[type="checkbox"]').first();
  await option.check();
  await c.waitForTimeout(300);
  const totalApres = await c.getByText(/total ttc/i).first().locator("..").innerText();
  if (totalAvant === totalApres) throw new Error("le total ne change pas quand le client coche l’option");
  ok("Client : l’option cochée met à jour le total");
  await c.fill("#sig_nom", "Nicolas Michel");
  await c.locator('input[type="checkbox"]').last().check();
  await c.locator("canvas").scrollIntoViewIfNeeded();
  const zone = await c.locator("canvas").boundingBox();
  await c.mouse.move(zone.x + 30, zone.y + 60);
  await c.mouse.down();
  for (let i = 1; i <= 12; i++) await c.mouse.move(zone.x + 30 + i * 22, zone.y + 60 + (i % 2 ? -25 : 25), { steps: 3 });
  await c.mouse.up();
  await c.getByRole("button", { name: /^signer$/i }).click();
  await c.getByText(/signé/i).first().waitFor({ timeout: 30_000 });
  await capture(c, "04-devis-signe");
  ok("Client : devis signé au doigt sur téléphone");

  // L'acompte est créé et envoyé après la signature (en arrière-plan)
  let acompte = false;
  for (let i = 0; i < 15 && !acompte; i++) {
    await g.goto(projetDevis);
    acompte = (await g.getByText(/FAC-\d{4}-/).count()) > 0 && (await g.getByText(/envoyée le/).count()) > 0;
    if (!acompte) await g.waitForTimeout(1000);
  }
  if (!acompte) throw new Error("facture d’acompte absente après la signature");
  await g.getByText("Devis signé").first().waitFor();
  ok("Projet passé à « Devis signé », facture d’acompte créée et envoyée");

  // ——— Planning : glisser un projet « À planifier » sur un technicien ———
  await g.goto(`${BASE}/agenda?vue=semaine&date=${jour(7)}`);
  const puce = g.locator('a[draggable="true"]', { hasText: "Maxime Faure" });
  await puce.waitFor();
  const cellule = g.locator('[aria-label^="Inès Bernard, "]').nth(2);
  await puce.dragTo(cellule);
  await g.locator('[draggable="true"]', { hasText: /Maxime Faure/ }).filter({ hasNot: g.locator("svg.lucide-grip-vertical") }).first().waitFor({ timeout: 20_000 }).catch(() => {});
  await g.reload();
  if ((await g.locator('a[draggable="true"]', { hasText: "Maxime Faure" }).count()) !== 0) throw new Error("le projet est toujours « À planifier » après le glisser-déposer");
  await capture(g, "05-planning");
  ok("Planning : projet glissé sur Inès Bernard, chantier planifié");

  // ——— Technicien sur téléphone : chantiers du jour, sans prix ———
  const { page: t } = await nouveau(true);
  await connexion(t, "technicien@plomberie-demo.example");
  await t.getByRole("heading", { name: "Aujourd’hui" }).waitFor();
  await t.getByText("Rénovation électrique — Léa Henry").waitFor();
  await t.getByRole("link", { name: /google maps/i }).first().waitFor();
  const texte = await t.locator("main").innerText();
  if (/€/.test(texte)) throw new Error("un prix apparaît dans la vue technicien");
  await capture(t, "06-technicien");
  ok("Technicien : chantier du jour avec itinéraire, travaux sans aucun prix");

  // ——— Fin de chantier par le technicien : facture de solde ———
  await t.getByRole("button", { name: /chantier terminé/i }).first().click();
  await t.fill("#f_constat", "Tableau remplacé, prises et éclairages posés, essais réalisés.");
  const reponse = t.waitForResponse((r) => r.url().includes("/terminer") && r.request().method() === "POST", { timeout: 70_000 });
  await t.getByRole("button", { name: /valider et envoyer la facture/i }).click();
  const corps = await (await reponse).json();
  if (!corps.ok) throw new Error(`fin de chantier refusée : ${corps.message}`);
  await g.goto(`${BASE}/demandes`);
  await g.getByText("Léa Henry").first().click();
  await g.waitForURL(/\/demandes\/[0-9a-f-]{36}$/);
  await g.getByText("Terminé").first().waitFor();
  if ((await g.getByText(/pas encore envoyée/).count()) > 0) throw new Error("la facture de solde n’est pas partie");
  if ((await g.getByText(/envoyée le/).count()) < 2) throw new Error("facture de solde absente après la fin du chantier");
  await capture(g, "07-solde");
  ok("Fin de chantier : projet « Terminé », facture de solde émise et envoyée");

  console.log(`\n\x1b[32m${etape} étapes réussies.\x1b[0m Pensez à réinitialiser la démo.\n`);
} catch (e) {
  console.error(`\n\x1b[31m✘ Échec après l’étape ${etape} : ${e.message}\x1b[0m\n`);
  process.exitCode = 1;
} finally {
  await navigateur.close();
}
