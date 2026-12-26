# Mode travaux — livrables

Branche `feature/mode-travaux`. Une seule application, une seule base : chaque entreprise a un réglage
**métier** (`urgence` ou `travaux`). Le mode urgence n'a pas changé : ses 46 tests de sécurité et son parcours
complet en navigateur passent à l'identique.

Sommaire :
1. Ce qui a été réutilisé, modifié, créé
2. Mettre en ligne
3. Importer le workflow n8n
4. Faire la démonstration (10 minutes)
5. Tests
6. Ce qui reste à faire avant un premier client payant

---

## 1. Ce qui a été réutilisé, modifié, créé

Aucun fichier, aucune table, aucune colonne et aucune route n'a été supprimé ni renommé. Les migrations sont uniquement additives :
- nouvelles tables et colonnes ;
- contraintes élargies, jamais restreintes ;
- fonctions ajoutées, ou étendues sans changer leur comportement en mode urgence.

### Réutilisé tel quel

| Élément | Usage en mode travaux |
|---|---|
| Next.js, Supabase, Tailwind, styles, composants d'interface | identiques |
| Connexion, rôles gérant / technicien (`membres`), règles RLS | étendus aux nouvelles tables |
| Tables `artisans`, `clients`, `demandes` (= projets), `devis`, `factures`, `techniciens`, `demande_historique` | complétées par des colonnes |
| Codes d'étape existants | + 3 nouveaux : `visite_planifiee`, `devis_en_preparation`, `en_cours` |
| Lien de signature par jeton, preuve de signature (IP, navigateur, empreinte SHA-256), verrou des devis signés et des factures émises | identiques |
| Numérotation continue `DEV-AAAA-NNNNN` / `FAC-AAAA-NNNNNN` | partagée avec les factures d'acompte et de solde |
| Route serveur vers n8n (`lib/agent/n8n.ts`), secret, limite d'appels, mode simulé `AGENT_MOCK` | 3 types de demande en plus |
| Envoi d'emails par n8n (Gmail) | réutilisé, sans IA, pour les PDF produits par l'application |

### Modifié (24 fichiers ; chaque changement est conditionné à `metier === "travaux"`)

- **Pages.**
  - Tableau de bord : blocs travaux.
  - Agenda : planning des chantiers, vue technicien.
  - Liste, fiche et création de demande : vocabulaire « projet » et formulaire travaux.
  - Paramètres : logo, couleur, SIRET, décennale, métier, lien vers l'administration.
  - Menu : au plus 5 entrées.
  - Page de signature : options cochables et acompte.
  - Connexion et layout : nom du produit configurable.
- **Bibliothèques.**
  - `lib/agent/n8n.ts` et `types.ts` : nouveaux types et schémas.
  - `mock.ts` : simulation.
  - `donnees.ts`, `format.ts` : vocabulaire par métier.
- **Route `api/devis/planifier`.** Ignore les devis travaux, qui ne passent pas par la planification automatique.

### Créé

- **Base de données** : 10 migrations, `supabase/migrations/20261226100000` → `…100900`.
  - Tables `ouvrages`, `chantiers`, `chantier_techniciens`, `photos`, `administrateurs`, `demo_acces`.
  - Espaces de stockage `logos` (public) et `photos` (privé).
  - Fonctions :
    - projet, brouillon et envoi de devis, signature avec options ;
    - factures d'acompte et de solde ;
    - planification et déplacement de chantier, démarrage et fin ;
    - tableau de bord travaux ;
    - démo et administration.
- **Interface.**
  - `components/travaux/*` : formulaire de projet, photos, fiche projet, éditeur de devis, planning en glisser-déposer, vue technicien.
  - Bibliothèque d'ouvrages (`parametres/ouvrages`) avec import CSV (modèle : `public/modeles/bibliotheque-ouvrages.csv`).
  - Page `bienvenue` (premiers pas).
  - Page `admin` (parcours démo, réinitialisation, création d'entreprise).
- **Routes serveur.**
  - Projet, qualification et brouillon IA.
  - PDF et envoi du devis.
  - PDF et envoi des factures.
  - Fin de chantier.
  - PDF public du devis signé.
- **Bibliothèques.**
  - `lib/pdf.ts` : PDF avec logo, mentions, sections, options, TVA ventilée, zone de signature.
  - `lib/devis-calcul.ts` : totaux, remise, acompte, TVA par ligne.
  - `lib/travaux.ts` : le brouillon IA est recalé sur la bibliothèque de prix.
  - `lib/envoi.ts`, `lib/factures-envoi.ts`, `lib/metier.ts`, `lib/admin.ts`, `lib/agent/mock-travaux.ts`.
- **n8n** : `docs/n8n/AgentMultiUrgence-v3.json` et `docs/n8n/CONTRAT.md`.
- **Tests.**
  - `supabase/tests/rls_travaux.sql` (41 vérifications).
  - `web/scripts/e2e-travaux.mjs` (9 étapes en navigateur).
  - `web/tests/devis-calcul.test.ts`, `pdf.test.ts`.
- **Démo** : logo et 5 illustrations dans `web/public/demo/`.

---

## 2. Mettre en ligne

Les migrations sont **déjà appliquées** sur le projet Supabase. Elles n'ont aucun effet sur les entreprises en mode urgence.

1. Fusionner `feature/mode-travaux` dans la branche déployée par Vercel, `claude/urgencepro-saas-app-qc2esb`.
2. Facultatif : dans Vercel, ajouter `NEXT_PUBLIC_NOM_PRODUIT` pour changer le nom affiché. Par défaut : « UrgencePro ».
3. Importer le workflow n8n v3 (section 3). Tant que ce n'est pas fait, gardez `AGENT_MOCK=1` pour une démo travaux. Le mode urgence fonctionne avec l'ancien workflow comme avec le nouveau.

---

## 3. Importer le workflow n8n

La procédure complète, avec le retour arrière, est dans [`n8n/CONTRAT.md`](./n8n/CONTRAT.md#1-importer-10-minutes). En bref :

1. Téléchargez le workflow actuel (sauvegarde), puis dépubliez-le.
2. Créez un workflow **neuf** et importez-y `AgentMultiUrgence-v3.json`. Importé dans l'ancien, n8n ajouterait les nœuds à côté des anciens au lieu de les remplacer. L'URL du webhook ne change pas.
3. Dans « Normaliser entree », remplacez `adresse-de-test@exemple.fr` par votre adresse de démo.
4. Choisissez vos comptes Gmail et Anthropic sur les 3 nœuds nouveaux.
5. Enregistrez, publiez, et vérifiez dans *Executions* qu'une demande travaux passe par « AgentQualificationProjet ».

Les deux nouveaux agents IA :
- `qualification_projet` : analyse sans prix, visite conseillée ou non, questions à poser, TVA probable.
- `devis_travaux` : uniquement des prix de la bibliothèque, TVA justifiée ligne par ligne, informations manquantes listées.

L'application recale de toute façon chaque ligne sur la bibliothèque et ne fait que préparer un **brouillon** : le gérant valide avant tout envoi.

---

## 4. Faire la démonstration (10 minutes)

### Préparer (5 minutes avant)

1. Connectez-vous avec votre compte administrateur.
2. Ouvrez **Paramètres → Administration** (page « Parcours démo »).
3. Cliquez sur **« Passer sur l'entreprise de démo »**. Vous voyez maintenant « Plomberie Électricité Démo ».
4. Cliquez sur **« Réinitialiser la démo »**. Cela recrée :
   - 25 clients, 4 techniciens, 35 ouvrages ;
   - des projets à toutes les étapes ;
   - 6 mois d'historique ;
   - un nouveau mot de passe pour les comptes de démo.
5. Notez les comptes affichés :
   - `gerant@plomberie-demo.example`
   - `technicien@plomberie-demo.example` (Lucas Martin)

   Le mot de passe s'affiche avec le bouton « Afficher ».
6. Ouvrez le compte technicien sur un téléphone, ou dans une fenêtre de navigation privée.
7. Gardez la page « Parcours démo » dans un onglet : chaque étape a un bouton qui ouvre directement le bon écran.

### Présenter

| # | Durée | Écran | À montrer |
|---|---|---|---|
| 1 | 1 min | Tableau de bord | « À traiter » : chantier du jour, projets à planifier, devis sans réponse depuis 5 jours. CA signé, taux de signature, acomptes, reste à facturer. Charge de l'équipe sur 4 semaines. |
| 2 | 2 min | Nouveau projet | « Remplir avec un exemple », ajouter une photo. À la création, l'IA résume, liste ce qui manque et dit si une visite est utile. |
| 3 | 1 min | Projet de Thomas Moreau | Analyse IA : complexité, questions, TVA probable. Planifier la visite technique. |
| 4 | 2 min | Brouillon de devis | Lignes issues de la bibliothèque, TVA justifiée. Option sèche-serviettes, remise, acompte 30 %. **« Valider et envoyer »**, puis « ouvrir le devis comme le client ». |
| 5 | 1 min | Page du client | Il coche l'option, le total change, il signe au doigt. La facture d'acompte part toute seule. |
| 6 | 1 min | Planning | Glisser un projet « À planifier » sur un technicien, étirer sur plusieurs jours. Un chevauchement est refusé. Le planning se met à jour en temps réel sur les autres écrans ouverts. |
| 7 | 1 min | Téléphone du technicien | « Aujourd'hui » : adresse avec Maps ou Waze, photos, travaux à faire, **aucun prix**. |
| 8 | 1 min | Chantier en cours | « Chantier terminé » : la facture de solde part avec le lien d'avis Google. |
| 9 | 30 s | Projet terminé | Acompte et solde, numérotation continue, PDF. Marquer payée : le tableau de bord se met à jour. |

### Après la démo

Cliquez sur **« Réinitialiser la démo »** (cela change aussi le mot de passe donné au prospect), puis **« Revenir à mon entreprise »**.

En mode démo n8n, tous les emails partent vers l'adresse de test et non vers les clients fictifs. Sans n8n (`AGENT_MOCK=1`), rien n'est envoyé : l'envoi est seulement écrit dans le journal.

---

## 5. Tests

| Test | Résultat | Commande |
|---|---|---|
| Sécurité et parcours urgence en base | **46/46** | `supabase/tests/rls_et_parcours.sql` dans l'éditeur SQL |
| Sécurité travaux en base (photos et fichiers inclus) | **41/41** | `supabase/tests/rls_travaux.sql` |
| Parcours urgence en navigateur | **9/9** | voir `web/README.md`, section Tests |
| Parcours travaux en navigateur | **9/9** | `DEMO_MDP=… npm run test:e2e:travaux -- --url …` |
| Tests unitaires | 17/17 | `npm test` |
| Types, lint, build | OK | `npm run typecheck && npm run lint && npm run build` |
| Nœuds de code du workflow n8n v3 (exécutés hors n8n) | OK | 4 cas : envoi de document, qualification, devis travaux, devis urgence inchangé |

Les tests de sécurité travaux vérifient notamment :
- Une entreprise ne voit ni la bibliothèque, ni les chantiers, ni les photos, ni les fichiers photo d'une autre, et ne peut pas y déposer de fichier.
- Un technicien voit uniquement les chantiers où il est affecté, avec leurs photos et fichiers. Il ne lit jamais la table des devis, et le détail de chantier ne contient aucun prix.
- Un technicien ne peut ni modifier la bibliothèque, ni planifier, ni supprimer des photos.
- Seul un administrateur peut réinitialiser la démo, lire son mot de passe ou créer une entreprise.

---

## 6. Ce qui reste à faire avant un premier client payant

**Indispensable**
1. **Valider le workflow n8n v3 en réel.** Il a été construit à partir de votre export et ses nœuds de code ont été testés, mais il n'a pas encore tourné dans n8n : votre connexion n8n doit être renouvelée de votre côté pour que je puisse l'appliquer et le tester.
   - Testez une qualification, un brouillon et un envoi de devis vers votre adresse de test.
   - Passez ensuite `mode_demo` à `false` seulement pour les vrais clients.
2. **Faire relire par un expert-comptable :**
   - les mentions des devis et factures : décennale, conditions de paiement, pénalités de retard, indemnité forfaitaire de 40 € entre professionnels ;
   - les règles de TVA réduite, y compris l'attestation du client pour 10 % et 5,5 %.

   L'application dit seulement « préparé pour » la facturation électronique. Elle n'est raccordée à aucune plateforme agréée : il faudra une plateforme (PA) avant les échéances de la réforme.
3. **Paiement de l'abonnement** (Stripe ou autre) et **conditions générales / RGPD** :
   - registre des traitements, durée de conservation des photos ;
   - contrat de sous-traitance avec Supabase, Vercel, n8n et Anthropic.
4. **Supabase en offre payante.** L'offre gratuite met la base en pause après une semaine sans activité : c'était la cause du « fetch failed ». Activez aussi les sauvegardes quotidiennes.
5. **Domaine et email d'envoi au nom du client** (SPF/DKIM). Un compte Gmail personnel ne convient pas pour envoyer les factures de plusieurs entreprises.

**Recommandé**
- Limite d'appels à l'IA partagée entre instances (Postgres ou Redis) : elle est aujourd'hui en mémoire.
- Relance automatique des devis sans réponse et des factures impayées (n8n planifié).
- Export comptable (CSV ou FEC) des factures.
- Photos : compression côté téléphone avant envoi, limite de taille par entreprise.

**Confort**
- Signature du devis par SMS.
- Import de la bibliothèque depuis les tarifs fournisseurs.
- Application installable sur téléphone (PWA) pour les techniciens.
