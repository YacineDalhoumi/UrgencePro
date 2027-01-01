# Minuit Une : guide d'installation

Durée : environ 30 minutes. Aucune ligne de code à écrire.

**Dans ce dossier**
- `workflow-tiktok.json` : le workflow principal
- `workflow-erreurs.json` : les alertes par e-mail

**Il te faut**
- n8n (Cloud ou autre), dans une version récente qui propose les Data Tables avec création automatique. Testé avec la version 2.50.20.
- Un compte développeur xAI (Grok) avec des crédits
- Un compte Upload-Post, offre **Basic** au minimum : l'offre gratuite ne publie pas sur TikTok
- Ton compte TikTok, en compte **public** pour le mode AUTO

---

## 1. Clé xAI

1. Va sur <https://console.x.ai> et ajoute des crédits (10 $ suffisent pour plusieurs essais).
2. Menu **API Keys** > crée une clé. Copie-la.

## 2. Upload-Post et TikTok

1. Crée ton compte sur <https://app.upload-post.com> et prends l'offre **Basic**.
2. Menu **Manage Users** : crée un profil. **Note son identifiant exact** : si deux noms s'affichent, c'est celui écrit en petit dessous (par exemple `default`). Le grand nom n'est qu'une étiquette.
3. Sur ce profil, clique sur la connexion TikTok et autorise l'accès.
4. Menu **API Keys** : crée une clé. Copie-la.

## 3. Les deux clés dans n8n (avant l'import)

Crée-les **avant** d'importer et avec **exactement ces noms** : n8n les branchera tout seul.

n8n > **Credentials** > **Create credential** > **Header Auth**, deux fois :

| Nom du credential | Name | Value |
|---|---|---|
| `xAI` | `Authorization` | `Bearer TA_CLE_XAI` |
| `Upload-Post` | `Authorization` | `Apikey TA_CLE_UPLOAD_POST` |

Garde bien le mot `Bearer` ou `Apikey`, puis **un espace**, puis la clé.

## 4. Importer les workflows

1. Crée un workflow vide > menu **⋯** > **Import from file** > `workflow-erreurs.json`. Enregistre.
2. Recommence avec `workflow-tiktok.json`. Enregistre.
3. Dans le workflow principal, tout en bas, bloc **« Moteur d'appels »** : ouvre les 6 nœuds ci-dessous et vérifie que la clé est sélectionnée.
   - Clé `xAI` : « Lire chez xAI », « Créer chez xAI », « Transcrire chez xAI »
   - Clé `Upload-Post` : « Lire chez Upload-Post », « Envoyer à Upload-Post », « Envoyer des fichiers à Upload-Post »

## 5. Le nœud « Configuration »

Deux lignes à remplir :

| Réglage | Quoi mettre |
|---|---|
| `PROFIL_UPLOAD_POST` | l'identifiant du profil noté à l'étape 2 (déjà réglé sur `default`) |
| `EMAIL_ALERTE` | l'adresse qui reçoit les alertes |

Le reste est déjà réglé :

| Réglage | Valeur | À savoir |
|---|---|---|
| `MODE` | `TEST` | `TEST` = vidéo privée ; `AUTO` = vidéo publique |
| `PHRASE_INTRO` | vide | vide = la vidéo démarre tout de suite dans l'action (conseillé). Sinon, une phrase dite par un narrateur au début |
| `UNIVERS` | des gourmandises à visage humain (pop-corn, caramel, camembert…) vivent les mêmes histoires que nous : couple, famille, argent, travail | le monde de tes histoires, en français. Si tu le changes, adapte aussi `STYLE_VISUEL` (en anglais) |
| `APERCU` | `OUI` | `OUI` : Test manuel écrit une histoire sans la filmer. `NON` : il la filme |
| `HISTOIRES` | `BANQUE` | `BANQUE` : filme les histoires déjà écrites dans le nœud « Banque d'histoires », dans l'ordre et une seule fois chacune. Quand il n'y en a plus, tout s'arrête sans rien payer. `GROK` : l'IA invente les histoires, moins fiable |
| `REFLEXION_TEXTE` | `medium` | temps de réflexion pour écrire l'histoire. Si `[Écriture du scénario]` dépasse encore le délai, mets `low` |
| `VOIX` | `leo` | voix de `PHRASE_INTRO`, si tu en mets une |
| `SOUS_TITRES` | `OUI` | sous-titres mot par mot. `NON` pour les enlever |
| `MUSIQUE` | `OUI` | une petite musique composée pour toi est déjà dans le workflow, sans droits à payer. `NON` pour l'enlever |
| `MUSIQUE_URL` | vide | pour utiliser une autre musique : lien direct `https://….mp3` d'une musique que tu as le droit d'utiliser. Elle tourne en boucle : prends un extrait d'une minute au plus, car Upload-Post compte la durée du fichier le plus long |
| `VOLUME_MUSIQUE` | `0.3` | de 0.1 (discret) à 0.5 (fort) |
| `VITESSE_VIDEO` | `1.15` | rythme de la vidéo, de 1 (normal) à 1.3 (très rapide). Les personnages parlent trop vite ? Mets `1.08`. Encore trop lent ? Mets `1.25` |
| `MODELE_VIDEO` | `grok-imagine-video-1.5-lite` | voir la remarque ci-dessous |
| `MODELE_IMAGE` | `grok-imagine-image-2.0` | `grok-imagine-image` coûte moitié moins |
| `RESOLUTION` | `720p` | |
| `MAX_VIDEOS_PAR_JOUR` | `2` | compte les vidéos publiées en mode AUTO |
| `HASHTAGS` | `#viral #fyp #pourtoi #ia #trend` | ajoutés à toutes les publications. 5 maximum : TikTok limite le nombre de hashtags |
| `BUDGET_MAX_JOUR_USD` | `10` | compte aussi les tests et les échecs |
| `TARIFS` | tarifs xAI | à modifier seulement si xAI change ses prix |

> **Voix des personnages.** Avec `1.5-lite`, la voix est décrite dans la demande : elle peut varier un peu d'un plan à l'autre. Avec `grok-imagine-video-1.5`, chaque personnage garde une voix fixe, mais la vidéo coûte environ 12,50 $. Il faut alors mettre `BUDGET_MAX_JOUR_USD` à **25** pour deux vidéos par jour.

## 6. La Data Table

**Rien à faire.** La table `minuit_une_historique` est créée au premier lancement. Tu la retrouves dans l'onglet **Data tables**.

Si ta version de n8n ne sait pas la créer, fais-le à la main avec ce nom et ces colonnes, toutes en texte (**String**), sauf `cout_usd` en nombre (**Number**) :
`video_id`, `date_jour`, `date_heure`, `mode`, `serie`, `titre`, `resume`, `twist`, `lien`, `cout_usd`, `statut`, `details`

## 7. Les alertes par e-mail

1. Ouvre « Minuit Une - Alertes ».
2. Tu utilises **Outlook ou Hotmail** : ouvre « Envoyer avec Outlook » et connecte ton compte.
   Tu utilises **Gmail** : active « Envoyer avec Gmail », désactive celui d'Outlook, puis connecte ton compte.
3. Publie ce workflow.
4. Dans le workflow principal : menu **⋯** > **Settings** > **Error Workflow** > choisis « Minuit Une - Alertes ». Enregistre.

n8n n'envoie **aucune alerte pour un test manuel**. L'erreur s'affiche alors à l'écran et dans la table.

## 8. Tester

> **Lis l'histoire avant de payer la vidéo.** Dans « Configuration », `APERCU` vaut `OUI` : **Test manuel** prépare seulement une histoire, sans image ni vidéo (environ 0,05 $ avec la banque, 0,25 à 0,40 $ avec `GROK`). Lis-la dans le nœud « Histoire à lire », avec sa note de clarté et ce qui gêne. Elle ne te plaît pas ? Relance **Test manuel** pour en avoir une autre. Elle te plaît ? Mets `APERCU` à `NON` et relance **Test manuel** : il filme exactement celle-là. Remets ensuite `OUI`. Le lancement automatique ignore ce réglage et prend la première histoire de la banque pas encore filmée.

> Un test est **payant** : environ 4 $ chez xAI.

1. Vérifie que `MODE` vaut `TEST`.
2. Clique sur **Execute workflow** et choisis **Test manuel**.
3. Compte 5 à 20 minutes selon la vitesse de xAI.
4. Ouvre TikTok avec ton compte : la vidéo est dans tes vidéos **privées**.

Vérifie les visages d'une scène à l'autre, la voix, la chute de l'histoire et la mention « contenu généré par IA ».

## 9. Activer

1. Mets `MODE` sur `AUTO` et enregistre.
2. Active le workflow (**Publish**).

Il publiera chaque jour à 12h00 et 19h00, heure de Paris. Après **chaque** modification, publie de nouveau, sinon n8n garde l'ancienne version.

Pour tout arrêter : désactive le workflow.

---

## Combien ça coûte

Tarifs lus sur les fiches officielles des modèles le 28 décembre 2026. Calcul pour 23 plans : 75 secondes de clips filmées, accélérées pour donner une vidéo de 62 à 69 secondes, en 720p.

| Poste | Calcul | Coût par vidéo |
|---|---|---|
| Vidéo (`1.5-lite`) | 75 s × 0,03 $ + 23 images envoyées × 0,01 $ | 2,48 $ |
| Images (`image-2.0`) | 26 images créées × 0,04 $ + 46 envoyées × 0,01 $ | 1,50 $ |
| Images refaites après le contrôle visuel | 0,06 $ chacune, 6 au plus | 0 à 0,36 $ |
| Texte (`grok-4.7`) | banque : découpage et contrôle visuel. `GROK` : 7 à 9 étapes d'écriture en plus | 0,10 $ (banque) ou 0,40 à 0,90 $ (`GROK`) |
| Voix d'intro et calage des sous-titres | 15 $ / million de caractères, 0,10 $ / heure | 0,01 $ |
| **Total** | | **environ 4 $** |

| Par mois (60 vidéos) | `1.5-lite` | `1.5` (voix fixes) |
|---|---|---|
| xAI | environ 255 $ | environ 750 $ |
| Upload-Post Basic | 24 $ | 24 $ |
| **Total**, plus ton abonnement n8n | **environ 279 $** | **environ 774 $** |

- La page générale des prix affiche 0,02 $ et 0,08 $ par seconde : c'est le tarif 480p. En 720p, c'est 0,03 $ et 0,14 $.
- Le montage utilise environ 2,2 minutes FFmpeg par vidéo, soit 130 à 140 minutes par mois sur les 300 de l'offre Basic.
- La table note le montant réel renvoyé par xAI quand il est fourni, sinon l'estimation.

---

## Comprendre la table

| `statut` | Signification |
|---|---|
| `en_cours` | en fabrication, ou arrêtée par un plantage. Le coût maximal reste réservé dans le budget du jour |
| `test_prive` | publiée en privé (mode TEST) |
| `publie` | publiée en public (mode AUTO) |
| `echec` | arrêtée avant l'envoi à TikTok. La raison est dans `details`. L'histoire reste disponible |
| `a_verifier` | envoyée à TikTok, mais sans confirmation. Regarde sur TikTok si elle est en ligne. L'histoire ne sera jamais refilmée |

`lien` peut rester vide : TikTok met parfois des heures à donner l'adresse, et une vidéo privée peut ne pas en avoir.

## En cas de problème

| Message | Que faire |
|---|---|
| `[Configuration] …` | corrige le réglage indiqué |
| `[Vérification des comptes : xai] HTTP 401` ou `400` | la clé xAI est fausse, ou il manque `Bearer ` devant |
| `[Vérification des comptes : tiktok] …` | vérifie `PROFIL_UPLOAD_POST`, puis reconnecte TikTok dans Manage Users |
| `[Compte TikTok] Le niveau PUBLIC_TO_EVERYONE…` | ton compte TikTok est privé : passe-le en public |
| `[Essai du montage] …` | rien n'est payé. Si ça recommence, mets `SOUS_TITRES` à `NON` et relance |
| `[Cohérence de l'histoire] …` | deux histoires jugées trop confuses : rien n'est filmé, seulement 0,50 à 0,90 $ de texte. Relance |
| `[Banque d'histoires] …` | la banque est vide, ou une ligne est mal écrite : le message dit laquelle. Rien n'est payé |
| `[Budget] …` | normal, c'est la protection. Attends demain ou augmente le budget |
| `Coupure pendant une demande payante` | la demande n'a pas été renvoyée pour ne pas payer deux fois. Vérifie la console xAI, puis relance |
| `REPRISE POSSIBLE pendant 20 h` | corrige le problème, puis relance simplement le workflow principal : il termine la même vidéo avec les images et les clips déjà payés (3 reprises au plus). Fais-le vite : xAI n'indique pas combien de temps il garde les fichiers |
| `Solde xAI trop bas` | recharge ton compte sur console.x.ai, puis relance : la vidéo reprend où elle s'est arrêtée |
| Échec avec une **ancienne** version du workflow | `workflow-sauvetage.json` récupère les images et les clips déjà payés : les étapes sont dans sa note |
| `Répliques mal dites : plan …` (dans l'historique) | l'écoute automatique n'a pas reconnu la phrase : le modèle vidéo l'a sans doute mal prononcée |
| `[Suivi de publication] Pas de réponse finale` | regarde **d'abord** sur TikTok si la vidéo est en ligne |
| L'exécution s'arrête en plein milieu sans message | ton offre n8n Cloud limite peut-être la durée d'une exécution : regarde **Settings > Timeout Workflow** et demande la limite au support n8n |

## Bon à savoir

- **La banque contient 100 histoires**, soit 50 jours à 2 vidéos par jour. Tu peux les lire dans HISTOIRES.md.
- **Jamais deux fois la même histoire** : elle est réservée dans la table `minuit_une_historique` avant la première dépense. Ne supprime pas cette table et ne change pas `TABLE_HISTORIQUE`, sinon le workflow oublie ce qu'il a déjà filmé. Ne change pas non plus le titre d'une histoire déjà filmée. Une vidéo faite en mode TEST compte comme filmée.
- **Ajouter des histoires** : ouvre le nœud « Banque d'histoires » et colle les nouvelles juste avant la dernière ligne, au même format. Pour en retirer une, efface-la de son `#` jusqu'au `#` suivant. Le nombre d'histoires restantes est noté dans la colonne `details` de la table.
- **Avec `HISTOIRES` = `GROK`**, l'IA invente des histoires du quotidien sur 4 thèmes en alternance : Couple et tromperie, Famille, Argent entre amis, Travail et mensonges. Un « spectateur » relit chaque histoire et la fait corriger si elle est confuse. C'est moins fiable que la banque.
- **Contrôle visuel** : avant de payer la vidéo, chaque image est comparée à la fiche des personnages. Un personnage raté (mauvaise couleur, ornement oublié, visage coupé…) est refait une fois. Le contrôle regarde aussi si les plans se suivent : même lieu, même heure, objets qui ne disparaissent pas. Si le contrôle ne répond pas, la vidéo continue sans lui.
- **Personnages** : un vrai visage humain expressif, la peau couleur de la gourmandise et un morceau de celle-ci sur la tête. Un plan à deux ouvre chaque lieu pour situer la scène. Ensuite, un gros plan par réplique, et chacun garde son côté de l'image.
- **Si des phrases sont coupées**, baisse `MOTS_PAR_SECONDE` (3.2) dans le nœud « Contrôle des durées ».
- **Une histoire raccourcie** parce que la voix était trop lente peut descendre sous 70 mots. C'est voulu : la durée passe avant.
- **Un clip accepté puis raté par xAI** arrête la vidéo. À la relance suivante, seul ce clip est refait (et repayé).
- **Après un échec**, la relance automatique du créneau suivant termine d'abord la vidéo en attente.
- **Mention IA** : `is_aigc=true` est toujours envoyé. Ne le retire pas.
- **Rémunération TikTok** : le Creator Rewards Program demanderait 18 ans, 10 000 abonnés, 100 000 vues sur 30 jours et des vidéos originales de plus d'une minute. Selon un article tiers, TikTok en **exclurait les contenus entièrement générés par IA**. Je n'ai pas pu le confirmer sur le site de TikTok : vérifie-le dans l'application avant de compter sur ce revenu.
