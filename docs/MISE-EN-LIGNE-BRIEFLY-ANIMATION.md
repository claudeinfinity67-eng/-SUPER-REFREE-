# Mise en ligne de Briefly ANIMATION

## Ce que vous allez mettre en ligne

Le projet a **deux parties** :

| Partie | Où elle tourne | Ce qu’elle fait |
|---|---|---|
| Pages web | GitHub Pages | Panel admin, page du quiz et podium |
| Bot et API | Un hébergeur Node.js séparé | Connexion Discord, inscriptions, codes, questions IA et scores |

> **Important :** GitHub Pages ne peut pas faire tourner un bot, une API ou garder des clés secrètes. Il faut d’abord une adresse HTTPS pour le serveur Node, puis la renseigner dans GitHub.

## À préparer

- [ ] Un serveur Discord où vous pouvez inviter un bot et choisir des salons/rôles.
- [ ] Un compte Discord Developer Portal pour créer l’application du bot.
- [ ] Une clé API OpenAI autorisée à utiliser le modèle `gpt-4.1-mini`, la recherche Web et la facturation API.
- [ ] Un hébergeur Node.js (Node 20 ou plus récent), avec **disque persistant**, qui fournit une URL HTTPS publique.
- [ ] L’accès au fork `IA-Agents-free/-SUPER-REFREE-`.

Le fournisseur d’hébergement du backend n’est pas encore choisi ni configuré. Choisissez un service qui garde les fichiers d’un volume persistant entre deux redémarrages et déploiements. Ne choisissez pas une offre « serverless » ou un disque temporaire pour cette version du serveur.

## Étape 1 — Créer le bot Discord

1. Ouvrez le [Discord Developer Portal](https://discord.com/developers/applications) et créez une **New Application**.
2. Dans **Bot**, créez le bot et copiez son **Token**. Gardez-le privé. Vous le saisirez plus tard dans le formulaire du panel ; ne le mettez ni dans GitHub ni dans un fichier du dépôt.
3. Dans **OAuth2 → URL Generator**, choisissez le scope `bot`, puis invitez le bot sur le serveur voulu.
4. Donnez-lui au minimum les permissions nécessaires pour voir les salons, envoyer et lire des messages, intégrer des liens et gérer les rôles.
5. Dans Discord, déplacez le rôle du bot **au-dessus du rôle quiz** dans les paramètres de rôles.
6. Vérifiez que le serveur autorise les messages privés entre membres et le bot.

Le bot n’a pas besoin d’activer d’intent privilégié pour le fonctionnement actuel.

## Étape 2 — Déployer l’API et le bot

Dans le panneau de votre hébergeur Node :

1. Connectez le dépôt et déployez-le depuis sa **racine** (le dossier qui contient `package.json`).
2. Utilisez Node.js 20 ou plus récent. La commande de démarrage est :

   ```sh
   npm run start:quiz
   ```

3. Ajoutez ces variables d’environnement au service :

   | Nom | Valeur |
   |---|---|
   | `HOST` | `0.0.0.0` |
   | `NODE_ENV` | `production` |
   | `WEB_ORIGINS` | `https://ia-agents-free.github.io` |
   | `QUIZ_DATA_DIR` | Le chemin du volume persistant monté par l’hébergeur |
   | `PORT` | La valeur de port fournie par l’hébergeur, s’il en exige une |

   Si vous ajoutez ensuite un domaine personnalisé à GitHub Pages, remplacez `WEB_ORIGINS` par **son origine exacte** (par exemple `https://quiz.mondomaine.fr`, sans chemin ni slash final).

4. Attachez un **volume persistant** au service. `QUIZ_DATA_DIR` doit désigner son chemin monté. Le serveur y créera ses fichiers privés (`secrets.json`, `settings.json`, `quiz-state.json`). Ne publiez pas ce dossier et ne le mettez pas dans Git.
5. Activez le HTTPS fourni par l’hébergeur ou son proxy. Notez l’adresse publique de l’API, par exemple `https://briefly-api.example.com`. Elle doit être HTTPS, sans chemin après le nom de domaine.
6. Vérifiez que l’API répond à `https://VOTRE-API/api/status`. Au premier démarrage, le terminal de l’hébergeur affiche un **code de première configuration**. Copiez-le et gardez-le privé : il autorise une seule configuration initiale.

**Où saisir le token Discord et la clé OpenAI ?** Plus tard, dans le formulaire initial du panel publié à l’étape 5. Ils seront stockés dans `QUIZ_DATA_DIR` sur l’hébergeur. **Ne les saisissez pas dans GitHub Actions, `QUIZ_API_URL`, un fichier JavaScript ou le dépôt Git.**

## Étape 3 — Configurer GitHub Pages

Dans le dépôt GitHub :

1. Ouvrez **Settings → Secrets and variables → Actions → Variables**.
2. Créez une variable de dépôt nommée `QUIZ_API_URL` et donnez-lui seulement l’origine publique HTTPS de l’API, par exemple :

   ```text
   https://briefly-api.example.com
   ```

   Pas de `/api`, pas de clé et pas de chemin de page dans cette valeur.

3. Ouvrez **Settings → Pages → Build and deployment**.
4. Choisissez **GitHub Actions** comme source.
5. Publiez depuis la branche **`claudeinfinity67-eng-briefly-animation-quiz`** (la version qui contient Briefly seul), puis ouvrez **Actions → Publish GitHub Pages**. Vérifiez que ses étapes de build et de déploiement sont vertes.

Le workflow publie le site Briefly directement à la racine Pages. Il injecte `QUIZ_API_URL` dans le fichier de configuration construit ; cette adresse est publique et **ne doit donc contenir aucun secret**.

## Étape 4 — Configurer le bot dans le panel

Ouvrez :

```text
https://ia-agents-free.github.io/-SUPER-REFREE-/animation.html
```

Au premier écran, saisissez :

1. Le code de première configuration copié depuis les logs du serveur Node.
2. Le token du bot Discord.
3. La clé API OpenAI.
4. Un mot de passe admin d’au moins 12 caractères.

Ensuite, sélectionnez le serveur Discord, puis les quatre salons (inscriptions, règles, lien du quiz, podium) et le rôle à donner aux joueurs. Pour **Adresse publique du site du quiz**, saisissez :

```text
https://ia-agents-free.github.io/-SUPER-REFREE-
```

Ne mettez pas de slash final. Enregistrez, puis gardez le mot de passe admin en lieu sûr. Les connexions ultérieures se font avec ce mot de passe.

## Étape 5 — Faire un essai avant le vrai quiz

- [ ] Le panel affiche **Bot configuré** et charge le serveur Discord.
- [ ] La configuration des salons et du rôle s’enregistre sans erreur.
- [ ] **Lancer les inscriptions** publie le bouton dans le bon salon.
- [ ] Un compte de test peut s’inscrire et reçoit une confirmation Discord.
- [ ] **Fermer les inscriptions** désactive le bouton.
- [ ] Au lancement, le bot peut attribuer le rôle ; son rôle est au-dessus du rôle quiz.
- [ ] Le message privé arrive au compte de test avec son code et son lien.
- [ ] Le lien ouvre la page GitHub Pages, le code fonctionne et les questions sont visibles.
- [ ] Après une soumission, le panel compte la réponse et **Fin du quiz** publie le lien du podium.
- [ ] Le podium public affiche le score du compte de test.

Si l’inscription ou les messages échouent, vérifiez les permissions du salon, les MP Discord et les logs du backend. Si les questions échouent, vérifiez les droits, la facturation API OpenAI et l’accès à `gpt-4.1-mini` et `web_search`.

## À ne jamais mettre dans GitHub

| Valeur | Où la mettre | Où ne pas la mettre |
|---|---|---|
| Token Discord | Formulaire initial du panel, enregistré sur le volume backend | Git, Pages, fichier `.js`, variable GitHub |
| Clé API OpenAI | Formulaire initial du panel, enregistrée sur le volume backend | Git, Pages, fichier `.js`, variable GitHub |
| Mot de passe admin | Gestionnaire de mots de passe | Git ou message Discord |
| Code de première configuration | Formulaire initial, une seule fois | Dépôt, capture ou canal public |
| `QUIZ_API_URL` | Variable GitHub Actions **Repository variable** | Pas besoin d’en faire un secret ; ne lui ajoutez aucune clé |
| `WEB_ORIGINS` | Variable d’environnement du service Node | Pas dans GitHub Pages |
| `QUIZ_DATA_DIR` | Variable du service Node, chemin du disque persistant | Ne pas publier ni commiter le dossier |

## Repères utiles

- Site Briefly : `/`
- Panel : `/animation.html`
- Page joueur envoyée par le bot : `/quiz.html`
- Podium envoyé par le panel : `/podium.html`
- Variables GitHub Pages : **Settings → Secrets and variables → Actions → Variables**
- Source Pages : **Settings → Pages → Build and deployment → GitHub Actions**
- Fichier du workflow Pages : `.github/workflows/pages.yml`
- Guide technique et commandes locales : [`README.md`](../README.md#briefly-animation--quiz-dactualité-discord)
