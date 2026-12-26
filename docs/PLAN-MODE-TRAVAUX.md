# Mode « travaux » — inventaire et plan (à valider)

Branche : `feature/mode-travaux` (partie de la version en production).
Principe : une seule application, un réglage **métier** par entreprise (`urgence` ou `travaux`).
Le mode urgence reste strictement identique. Migrations Supabase uniquement additives ; rien n'est supprimé ni renommé.

---

## 1. Inventaire de l'existant

### Application `web/` (Next.js 16, Tailwind 4, Vercel)

| Élément | Fichiers | Rôle aujourd'hui |
|---|---|---|
| Connexion, mot de passe, compte non activé | `app/connexion`, `app/auth/confirm`, `app/compte/*` | Supabase Auth |
| Rôles | `lib/auth.ts` + table `membres` | gérant (tout) / technicien (son agenda) |
| Menu (5 entrées) | `app/(espace)/nav.tsx`, `layout.tsx` | Tableau de bord · Demandes · Agenda · Techniciens · Paramètres |
| Demandes | `(espace)/demandes`, `/nouvelle`, `/[id]` | liste, création → devis IA envoyé, fiche (devis, preuve de signature, intervention, facture, historique) |
| Signature publique | `app/devis/[token]` | case, nom, signature au doigt, refus ; preuve en base |
| Planification après signature | `api/devis/planifier`, `lib/cycle.ts` | agent planning n8n → intervention, confirmation client |
| Agenda | `(espace)/agenda` | semaine (jour sur téléphone), couleur par technicien, Realtime, déplacement par formulaire |
| Intervention terminée | `api/interventions/[id]/terminer` | rapport + facture IA, avis Google |
| Tableau de bord | `(espace)/tableau-de-bord` | 6 indicateurs, 2 graphiques, « À traiter » (fonction SQL) |
| Techniciens, Paramètres | `(espace)/techniciens`, `/parametres` | couleur, compte technicien ; infos entreprise, lien d'avis, logo (URL), diagnostic |
| Route serveur vers n8n | `lib/agent/n8n.ts`, `api/agent/demandes` | `x-okto-key`, 60 s, limite 10/min, mode simulé |
| Nom du produit | `app/layout.tsx`, `(espace)/layout.tsx`, `connexion/page.tsx` | « UrgencePro » écrit en dur (3 endroits) |

### Base Supabase « AgentMultiUrgence »

| Table | Rôle |
|---|---|
| `artisans` | entreprise (dont SIRET, `logo_url`, `lien_avis_google`, `validite_devis_jours`, grille tarifaire, TVA) |
| `membres` | compte → entreprise + rôle |
| `techniciens`, `clients` | équipe (couleur), clients (nom, téléphone, email, adresse) |
| `demandes` | demande + `etape` (nouvelle → devis_envoye → devis_signe → planifiee → terminee, + refusee, annulee) |
| `demande_historique` | chaque changement d'étape, horodaté, avec l'auteur |
| `devis` | numéro continu, `lignes` (JSON), totaux, jeton de signature (empreinte), preuve, verrou après signature |
| `interventions` | un technicien, un créneau, sans chevauchement (contrainte en base) |
| `factures` | une par intervention (`intervention_id` obligatoire), numéro continu, verrou après émission |
| `compteurs`, `agent_traitements`, `app.secrets` | numérotation, journal n8n, empreinte de la clé serveur |

Règles RLS sur toutes les tables. Les écritures sensibles passent par des fonctions SQL contrôlées (14 fonctions).
Il y a 46 tests de sécurité en SQL. Aucun stockage de fichiers (Storage) n'est utilisé aujourd'hui.

### Workflow n8n (export fourni, 36 nœuds)

Webhook → lecture artisan / client / techniciens → routeur IA → 5 agents (`prise_en_charge`, `devis`,
`rapport_facture`, `communication`, `planning`) → mise en forme → PDF (nœud Code) → Gmail (mode démo :
tout vers l'adresse de test) → Google Agenda → journal Supabase → réponse JSON.
Modèle : Claude Sonnet 5 sur les 6 nœuds IA.

---

## 2. Ce que deviennent les fonctionnalités demandées

Légende : ♻️ réutilisé tel quel · ✏️ modifié · 🆕 nouveau

### Étape 2 — Réglage métier et personnalisation
| | Élément | Détail |
|---|---|---|
| ✏️ | `artisans` | **ajout** : `metier` (`urgence` par défaut, donc rien ne change pour l'existant), `corps_metier`, `couleur_principale`, `assurance_assureur`, `assurance_numero`, `assurance_zone`, `conditions_paiement`, `acompte_pct_defaut` |
| 🆕 | Logo | Envoi du fichier depuis Paramètres vers le stockage Supabase (dossier `logos`, lisible publiquement car affiché sur la page de signature, le PDF et l'email). `logo_url` est réutilisé. |
| 🆕 | `lib/metier.ts` | Vocabulaire par métier : demande ↔ projet, intervention ↔ chantier, agenda ↔ planning, étapes, champs. Toutes les pages lisent ce vocabulaire. |
| ✏️ | Couleur | La couleur d'accent de l'entreprise remplace l'orange par défaut (variable CSS). |
| 🆕 | Nom du produit | Variable `NEXT_PUBLIC_NOM_PRODUIT` (« UrgencePro » tant qu'il n'y a pas de nom définitif) ; plus aucun nom écrit en dur. |

### Étape 3 — Demande et qualification (travaux)
| | Élément | Détail |
|---|---|---|
| ✏️ | `demandes` | **ajout** : `type_travaux`, `type_logement`, `anciennete_logement` (pour la TVA), `quantites` (surface, nombre d'appareils…), `delai_souhaite`, `budget_indicatif`, `qualification` (réponse de l'IA) |
| ✏️ | Étapes | **ajout** de `visite_planifiee`, `devis_en_preparation`, `en_cours`. Les autres sont **réutilisées**, avec un libellé adapté : `planifiee` s'affiche « Chantier planifié » et `terminee` « Terminé ». L'historique existant est réutilisé tel quel. |
| 🆕 | Photos | Table `photos` + dossier privé `photos/<entreprise>/<projet>/…` dans le stockage, avec des règles d'accès limitant chaque photo à son entreprise (tests de sécurité inclus) |
| ✏️ | Formulaire de demande | Même composant, avec les champs du métier ; les photos se prennent directement depuis le téléphone |
| 🆕 | Visite technique | Réutilise `interventions` (**ajout** `nature` = `intervention` ou `visite`) : courte, un technicien, sans chevauchement |
| 🆕 | Agent `qualification_projet` | Analyse la demande, liste les informations manquantes, recommande ou non une visite |

### Étape 4 — Devis travaux
| | Élément | Détail |
|---|---|---|
| 🆕 | `ouvrages` | bibliothèque par entreprise : désignation, unité (u, m, m², ml, forfait, h), prix HT, part fourniture / main d'œuvre, TVA par défaut, catégorie ; **≈ 30 ouvrages de démo** (plomberie + électricité, marqués « exemple ») |
| ✏️ | `devis` | **ajout** : `sections` (sections → lignes, options), `remise`, `acompte_pct`, `options_choisies`, `brouillon_ia`, `valide_par`, `valide_at`, statut `brouillon`. Les totaux sont toujours recalculés en base, jamais repris du navigateur. |
| 🆕 | Éditeur de devis | Sections, lignes (recherche dans la bibliothèque), quantités, TVA par ligne (20 / 10 / 5,5 %), options, remise, acompte, totaux en direct ; sur téléphone, une ligne par carte |
| 🆕 | Agent `devis_travaux` | Produit un **brouillon** à partir de la bibliothèque envoyée par l'application : aucun prix hors bibliothèque, TVA justifiée par ligne, informations manquantes listées. **Aucun envoi sans validation de l'artisan.** |
| 🆕 | PDF | Produit par l'application : logo, mentions (SIRET, décennale), sections, options, conditions, zone de signature. Téléchargeable depuis la fiche et la page de signature. |
| ♻️ | Envoi + lien de signature | Le jeton, la page `/devis/[token]` et l'email avec bouton « Consulter et signer » sont réutilisés |

### Étape 5 — Signature et acompte
| | Élément | Détail |
|---|---|---|
| ✏️ | Page de signature | Le client coche les options, le total se met à jour, puis il signe. La preuve (empreinte SHA-256) porte sur le devis **avec les options choisies**. |
| ✏️ | `signer_devis` | En mode travaux : options enregistrées et facture d'acompte créée (numérotation continue). Le PDF et l'email partent en arrière-plan. Étape « Devis signé ». |
| ✏️ | Après signature | Mode urgence : planification automatique inchangée. Mode travaux : le projet passe dans « À planifier » pour le gérant. |

### Étape 6 — Planning des chantiers
| | Élément | Détail |
|---|---|---|
| 🆕 | `chantiers` + `chantier_techniciens` | Plusieurs jours, plusieurs techniciens. Un technicien ne peut pas être sur deux chantiers le même jour (contrainte en base, comme pour les interventions). |
| ✏️ | Page Agenda → « Planning » en mode travaux | Vue semaine et vue mois par technicien : chantiers en barres sur plusieurs jours, visites en blocs. Le gérant crée un chantier en glissant un projet « À planifier » sur un technicien, et déplace ou étire les barres par glisser-déposer. Sur téléphone, il passe par un formulaire. Temps réel réutilisé. |
| 🆕 | Vue « Aujourd'hui » du technicien | Ses chantiers du jour, l'adresse (Google Maps ou Waze), les photos et le détail du devis (désignations et quantités, **sans les prix**) |

### Étape 7 — Fin de chantier et facturation
| | Élément | Détail |
|---|---|---|
| ✏️ | « Chantier terminé » | Même principe que « Intervention terminée » : constat, photos de fin, réserves |
| 🆕 | Facture de solde | Calculée en base (total signé − acompte déjà facturé), sans IA, avec la même numérotation continue. PDF par l'application ; email avec remerciement et lien d'avis Google (existant). |
| ✏️ | `factures` | **ajout** : `type` (facture, acompte, solde), `devis_id`, `chantier_id`, ventilation de la TVA par taux, coordonnées figées du vendeur et de l'acheteur, échéance, `paye_at` (« marquer comme payée »), `transmission` (vide aujourd'hui, prévu pour une plateforme agréée). Voir le point à valider n° 2. |
| ✏️ | `clients` | **ajout** : `type_client` (particulier ou professionnel), `siren`, `tva_intracom`, `adresse_facturation`. L'interface dit seulement « préparé pour la facturation électronique ». |

### Étape 8 — Tableau de bord
✏️ Même page et même fonction SQL, enrichies en mode travaux :
- devis envoyés, taux de signature, montant moyen signé ;
- CA signé, CA facturé, acomptes encaissés, reste à facturer ;
- chantiers en cours et à venir, charge de chaque technicien sur 4 semaines ;
- « À traiter » : devis non signés depuis plus de 5 jours, visites à planifier, chantiers à facturer.

### Étape 9 — n8n
Nouveau fichier à importer : `docs/n8n/AgentMultiUrgence-v3.json`.
- Les 5 types existants et le mode démo sont gardés, et le routeur IA connaît les nouveaux types.
- 🆕 `qualification_projet` et 🆕 `devis_travaux` (IA, **aucun email envoyé**).
- 🆕 `envoi_document` (sans IA) : envoie l'email préparé par l'application (PDF joint, lien de signature ou d'avis), avec redirection vers l'adresse de test en mode démo. Voir le point à valider n° 3.
- Contrat JSON précis de chaque nouveau type : `docs/n8n/CONTRAT.md`. L'application et le mode simulé suivent ce contrat.

### Étape 10 — Mode démo
| | Élément | Détail |
|---|---|---|
| 🆕 | Entreprise « Plomberie Électricité Démo » | logo, 4 techniciens, 25 clients, 15 projets à tous les statuts, devis signés ou non, chantiers sur 3 semaines, factures, 6 mois d'historique pour le tableau de bord. Noms fictifs, adresses et emails en `.example`. |
| 🆕 | `reinitialiser_demo()` | Fonction SQL qui efface puis recrée toutes les données de démo (dates recalculées par rapport au jour même) |
| 🆕 | Comptes démo | un gérant et un technicien |
| 🆕 | Administrateur | table `administrateurs` (votre compte) : bouton « Réinitialiser la démo » et page « Parcours démo » (étapes dans l'ordre, liens directs, identifiants des comptes démo) |

### Étape 11 — Finitions
- ♻️ Toujours 5 entrées de menu : Tableau de bord · Projets · Planning · Équipe · Paramètres. La bibliothèque d'ouvrages et la démo sont rangées dans Paramètres.
- ♻️ Les attentes de l'IA sont déjà affichées en clair (« Préparation du devis, environ 20 secondes »).
- 🆕 Écran « Bienvenue » pour une nouvelle entreprise : logo, coordonnées, mentions, techniciens, import CSV des ouvrages (modèle CSV fourni), avec une barre d'avancement.
- 🆕 Création d'une entreprise cliente par l'administrateur (entreprise + compte gérant), au lieu du SQL.

### Étape 12 — Qualité
- Tests de sécurité SQL étendus : ouvrages, photos (stockage), chantiers, factures, entre deux entreprises.
- Tests unitaires : totaux, TVA par taux, options, remise, acompte, solde.
- Parcours complet dans un navigateur, en travaux **et** en urgence (non-régression).
- Livrables : liste réutilisé / modifié / créé, procédure d'import n8n, procédure de démo, reste à faire avant un client payant.

---

## 3. Migrations (toutes additives)

1. Métier et personnalisation : colonnes `artisans` ; dossier de stockage `logos`
2. Projets : colonnes `demandes`, nouvelles étapes, `interventions.nature`, table `photos`, dossier `photos` et ses règles
3. Devis travaux : table `ouvrages`, colonnes `devis`, fonctions de calcul des totaux et d'enregistrement du brouillon
4. Signature : `devis_public` et `signer_devis` étendues (options, acompte), facture d'acompte
5. Chantiers : `chantiers`, `chantier_techniciens` (sans chevauchement), règles, Realtime
6. Facturation : colonnes `factures` et `clients`, facture de solde, paiement
7. Tableau de bord travaux : extension de `tableau_de_bord`
8. Démo et administration : `administrateurs`, données de démo, `reinitialiser_demo()`, création d'entreprise

## 4. Ordre de réalisation (un commit ou plus par étape)

1. Migration 1, vocabulaire métier, nom du produit, Paramètres (logo, mentions)
2. Migrations 2 et 3, formulaire projet, photos, bibliothèque, éditeur de devis
3. n8n : nouveaux types, contrat, mode simulé ; brouillon IA de devis
4. PDF, envoi, signature avec options, acompte (migration 4)
5. Chantiers, planning glisser-déposer, vue technicien (migration 5)
6. Fin de chantier, facture de solde, champs B2B (migration 6)
7. Tableau de bord travaux (migration 7)
8. Démo : données, réinitialisation, comptes, Parcours démo, écran Bienvenue (migration 8)
9. Tests (sécurité, unitaires, deux parcours), documentation, livrables

---

## 5. Points à valider

1. **Étapes** : je réutilise les codes existants (`planifiee` affiché « Chantier planifié », `terminee` « Terminé ») et j'ajoute
   `visite_planifiee`, `devis_en_preparation` et `en_cours`. La liste des valeurs autorisées en base est **élargie** :
   techniquement, la contrainte est remplacée par une version qui accepte les anciennes valeurs et les nouvelles.
   Aucune donnée n'est touchée. D'accord ?
2. **Factures sans intervention** : une facture d'acompte n'est rattachée à aucune intervention. La colonne
   `factures.intervention_id` doit donc devenir **facultative** (rien n'est supprimé, et les factures existantes ne changent pas).
   L'alternative serait une seconde table de factures, ce qui ferait doublon. D'accord ?
3. **PDF et emails des devis et factures travaux** : je propose qu'ils soient **produits par l'application**. Les montants
   sont alors calculés de façon sûre (sans IA), et le PDF devient téléchargeable. n8n se contente d'envoyer l'email via un
   3ᵉ nouveau type, sans IA, `envoi_document` (mode démo conservé). L'alternative serait de faire le PDF dans n8n, comme
   aujourd'hui. Le mode urgence, lui, reste tel quel. D'accord ?
4. **Après la signature en mode travaux** : pas de planification automatique par l'IA (un chantier de plusieurs jours
   se décide à la main). Le projet arrive dans « À planifier » et le gérant le glisse sur le planning. D'accord ?
5. **Technicien** : il voit le détail du devis **sans les prix**. D'accord ?
6. **Comptes démo** : `gerant@plomberie-demo.example` et `technicien@plomberie-demo.example`, avec un mot de passe de démo
   affiché uniquement sur votre page « Parcours démo ». Ces comptes ne voient que l'entreprise de démo. D'accord ?
7. **Nom du produit** : « UrgencePro » reste affiché tant que vous n'avez pas choisi. Le changer se fera par une variable
   Vercel, sans toucher au code.
8. **Import du workflow n8n** : je fournis le fichier et la procédure d'import. Si vous reconnectez n8n à cette session
   (il demande une nouvelle autorisation), je peux aussi l'appliquer et le tester directement, comme la dernière fois.

### À savoir avant de commencer
- **Accès SQL** : l'outil Supabase échoue en ce moment (« password authentication failed »), alors que le projet est
  bien actif. Si vous avez changé le mot de passe de la base, l'outil doit être reconnecté. Sinon, je réessaierai :
  cela arrive parfois après une remise en route du projet.
- **Démo devant un prospect** : sur l'offre gratuite, Supabase met le projet en pause après environ une semaine sans
  activité. Pour une démo, prévoyez l'offre Pro, ou au minimum ouvrez l'application la veille.
