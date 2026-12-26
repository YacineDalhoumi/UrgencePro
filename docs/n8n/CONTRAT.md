# Workflow n8n « AgentMultiUrgence v3 » : contrat et import

Fichier à importer : [`AgentMultiUrgence-v3.json`](./AgentMultiUrgence-v3.json) (42 nœuds).
Construit à partir de votre export du workflow actuel, il en garde tout le fonctionnement.

| Type (`type_demande`) | Rôle | IA | Inchangé ? |
|---|---|---|---|
| `prise_en_charge`, `devis`, `rapport_facture`, `communication`, `planning` | Mode urgence | oui | **oui, à l'identique** |
| `qualification_projet` | Analyse d'un projet de travaux avant devis | oui (nouvel agent) | nouveau |
| `devis_travaux` | Brouillon de devis à partir de la bibliothèque de prix | oui (nouvel agent) | nouveau |
| `envoi_document` | Envoi par email d'un PDF préparé par l'application | **non** | nouveau |

Les agents urgence ne sont plus réservés à la serrurerie. La première ligne de leur consigne reprend le corps de métier de l'entreprise (Paramètres → métier) :
- plomberie, électricité, chauffage ou multi-services selon le réglage ;
- serrurerie par défaut, à l'identique d'avant.

Si l'application reçoit, pour un type travaux, la réponse d'un autre agent (signe que l'ancien workflow est encore en service), elle l'écarte. Elle affiche alors « Le workflow n8n en service ne connaît pas encore le mode travaux ».

Le mode démo est conservé. Avec `mode_demo: true` dans le nœud « Normaliser entree », tous les emails partent vers `email_test`. L'objet est alors préfixé « [DÉMO – destinataire réel : …] ».

---

## 1. Importer (10 minutes)

1. **Sauvegarde.** Dans n8n, ouvrez le workflow actuel, puis menu ⋯ → *Download*. Gardez ce fichier : c'est votre retour arrière.
2. **Dépublier l'ancien workflow** (bouton *Unpublish*, ou interrupteur *Active* sur off selon la version de n8n). Ne le supprimez pas : c'est votre retour arrière immédiat.
3. **Importer dans un workflow NEUF** : *Workflows → Create Workflow*, puis menu ⋯ → *Import from File…* → `AgentMultiUrgence-v3.json`.
   N'importez pas dans l'ancien workflow : n8n y **ajoute** les nœuds à côté des anciens (« Normaliser entree1 »…) au lieu de les remplacer, et ce sont les anciens qui continuent de répondre.
   Le nœud Webhook du fichier garde le même chemin : l'URL de production (`N8N_WEBHOOK_URL`) ne change pas.
4. **Adresse de test.** Ouvrez le nœud « Normaliser entree ». À la ligne `email_test: 'adresse-de-test@exemple.fr'`, remettez votre adresse de réception des emails de démo. Le fichier du dépôt ne contient volontairement aucune adresse personnelle.
5. **Identifiants.** Ouvrez une fois chaque nœud marqué d'un triangle rouge et choisissez le compte déjà existant :
   - « Envoyer document client » : Gmail ;
   - « Anthropic Chat Model6 » et « Anthropic Chat Model7 » : Anthropic.

   Les autres nœuds gardent leurs identifiants habituels (Header Auth, Supabase, Google Calendar) ; vérifiez qu'aucun n'a de triangle rouge.
6. **Enregistrer puis Publier** (*Save*, puis *Publish* ; ou *Active* sur on selon la version).
7. **Vérifier** dans *Executions* après une nouvelle demande travaux : l'exécution doit passer par « AgentQualificationProjet », et non par « Router ».
8. **Tester.**
   1. Dans l'application, ouvrez Paramètres → Diagnostic (aucun envoi).
   2. Retirez `AGENT_MOCK=1` (sur Vercel ou en local).
   3. Créez un projet travaux : l'analyse doit apparaître.
   4. Cliquez sur « Préparer le devis » : le brouillon arrive.
   5. Validez et envoyez : l'email de démo arrive avec le PDF joint.

En cas de souci : dépubliez le nouveau workflow et republiez l'ancien.

---

## 2. Appel commun (application → n8n)

`POST <N8N_WEBHOOK_URL>`, en-tête `x-okto-key: <N8N_WEBHOOK_SECRET>`, corps JSON :

```jsonc
{
  "type_demande": "qualification_projet | devis_travaux | envoi_document | …",
  "message": "texte de la demande (ou objet de l'email pour envoi_document)",
  "artisan_id": "ART-…",
  "reference": "DEM-2026-00042",
  "demande_id": "uuid",          // présent : n8n journalise dans agent_traitements au lieu de créer une demande
  "client": { "nom": "", "telephone": "", "email": "", "adresse": "" },
  "projet": { … },               // qualification_projet, devis_travaux
  "bibliotheque": [ … ],         // devis_travaux
  "document": { … }              // envoi_document
}
```

Réponse (nœud « Respond to Webhook », format inchangé) :

```jsonc
{
  "success": true,
  "id": null,
  "reference": "DEM-2026-00042",
  "type_demande": "…",
  "resultat": { … },             // dépend du type, voir plus bas
  "actions": { "pdf": "DEV-2026-00022.pdf", "email_envoye": true, "email_destinataire": "…", "evenement_agenda": null },
  "donnees_fictives": true
}
```

Délai : l'application attend au plus `N8N_TIMEOUT_MS`. Codes d'erreur traités côté application :
- 401 ou 403 : secret refusé ;
- 404 : webhook désactivé ;
- 5xx : une étape a échoué ;
- JSON illisible.

---

## 3. `qualification_projet`

**Entrée** : `message`, `client`, et :

```jsonc
"projet": {
  "type_travaux": "Rénovation de salle de bain",
  "type_logement": "maison | appartement | local_professionnel | autre",
  "anciennete_logement": "moins_2_ans | plus_2_ans | inconnue",
  "quantites": "Salle de bain 6 m²",
  "delai_souhaite": "Avant l'été",
  "budget_indicatif": "8 000 €",
  "nb_photos": 2
}
```

**`resultat`**, lu avec `QualificationSchema` dans `web/src/lib/agent/types.ts` :

```jsonc
{
  "agent": "qualification_projet",
  "resume": "",
  "type_travaux": "",
  "complexite": "simple | moyenne | complexe",
  "visite_recommandee": true,
  "raison_visite": "",
  "infos_manquantes": [""],
  "questions_client": [""],
  "tva_probable": { "taux": 10, "justification": "" },
  "points_attention": [""]
}
```

Règles du prompt :
- aucun prix ;
- visite conseillée dès que des métrés ou l'état de l'existant sont à vérifier ;
- TVA probable justifiée.

---

## 4. `devis_travaux`

**Entrée** : `message`, `client`, `projet` (avec `qualification` si l'analyse a été faite) et la bibliothèque **active** de l'entreprise :

```jsonc
"bibliotheque": [
  { "id": "uuid", "code": "P08", "categorie": "Plomberie", "designation": "Receveur de douche extra-plat 90 × 90",
    "unite": "u | m | m2 | ml | forfait | h", "prix_unitaire_ht": 640, "tva_defaut": 10, "part_fourniture_pct": 60 }
]
```

**`resultat`**, lu avec `DevisTravauxSchema` :

```jsonc
{
  "agent": "devis_travaux",
  "objet": "",
  "sections": [ { "titre": "Plomberie", "lignes": [ {
      "ouvrage_id": "uuid ou null", "code": "P08", "designation": "", "unite": "u",
      "quantite": 1, "prix_unitaire_ht": 640, "tva": 10, "option": false,
      "justification_tva": "", "hypothese": "" } ] } ],
  "infos_manquantes": [], "avertissements": [], "hypotheses": [],
  "message_artisan": ""
}
```

**Garanties, en double couche.**
1. Le prompt interdit tout prix hors bibliothèque et impose une TVA justifiée par ligne. Il demande de lister les informations manquantes.
2. L'application ne fait pas confiance à l'IA : elle **reprend toujours prix, unité et désignation dans la bibliothèque** à partir de `ouvrage_id` ou `code`. Voir `convertirBrouillon` dans `web/src/lib/travaux.ts`.
   - Une ligne inconnue devient « À chiffrer — … » à 0 €, avec un avertissement.
   - Le résultat est un **brouillon** : aucun devis ne part sans le bouton « Valider et envoyer » du gérant.

---

## 5. `envoi_document` (sans IA)

L'application produit elle-même le PDF : logo, mentions, sections, options, conditions, zone de signature. Elle le transmet en base64. n8n se contente de l'envoyer par Gmail :

```jsonc
"document": {
  "type": "devis | facture_acompte | facture_solde",
  "numero": "DEV-2026-00022",
  "objet_email": "Votre devis DEV-2026-00022 — Plomberie Électricité Démo",
  "message": "Bonjour …",
  "lien_signature": "https://…/devis/<jeton>",   // devis : bouton « Consulter et signer le devis »
  "lien_avis": "https://g.page/…",                // facture de solde : bouton « Laisser un avis »
  "pdf_nom": "DEV-2026-00022.pdf",
  "pdf_base64": "JVBERi0…"
}
```

Chemin dans n8n : « Aiguillage agents » (sortie `envoi_document`), puis « Preparer envoi document », puis « Envoyer document client » (Gmail, PDF en pièce jointe), puis « Preparer enregistrement » et enfin le journal.

- **`resultat`** : `{ "agent": "envoi_document", "document": { "type", "numero", "pdf_nom" } }`. Le PDF n'est pas stocké dans le journal.
- **`actions.email_envoye`** : `true` si Gmail a réussi. Sinon le workflow échoue (HTTP 500) et l'application affiche « l'email n'est pas parti », avec un bouton pour renvoyer.

---

## 6. Mode simulé (sans n8n)

Avec `AGENT_MOCK=1`, l'application imite ces trois types sans appeler n8n. Voir `web/src/lib/agent/mock-travaux.ts`.
- La qualification est simulée.
- Le brouillon de devis est construit par mots-clés dans la bibliothèque.
- L'envoi est écrit dans le journal du serveur : `[simulation] email « … » → destinataire`.

Le parcours de démonstration fonctionne entièrement dans ce mode.
