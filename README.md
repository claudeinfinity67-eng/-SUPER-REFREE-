# Briefly

Briefly est un projet multiplateforme composé d’une application Expo pour Android et iOS, d’un site responsive et d’un quiz Discord interactif sur l’actualité. L’application affiche une courte introduction animée « Bonjour », puis une édition du jour. Le site et les pages du quiz sont à la racine du dépôt.

## Architecture

```text
.
├── .github/workflows/       Vérifications et APK en Release
├── assets/                  Logo, animation MP4 et spécimen typographique source
├── mobile/                  Application Expo / React Native
│   ├── assets/              Copies locales Metro des visuels
│   ├── App.js
│   ├── app.json
│   ├── news.mjs              Adaptation et validation des réponses API
│   └── eas.json
├── index.html               Site Briefly publié à la racine
├── animation.html           Panel administrateur du quiz
├── quiz.html / podium.html  Pages joueur et résultats
├── tests/                   Tests du site
├── backend/                 Serveur privé Briefly ANIMATION et quiz
│   ├── quiz-server.mjs       API, bot Discord, panel admin et stockage
│   └── quiz.mjs              Génération des codes et validation des scores
├── scripts/                 Construction du site GitHub Pages
└── package.json             Commandes racine
```

Le logo fourni est utilisé comme icône, visuel de démarrage et image de secours. L’animation MP4 est utilisée sur le site et dans l’app ; l’image fixe la remplace en cas d’erreur de lecture ou si l’utilisateur préfère réduire les animations. Les visuels du site sont dans `assets/` et leurs copies Expo dans `mobile/assets/`.

Le spécimen fourni est une image, pas une police installable : le projet utilise les polices système (Avenir Next si disponible, puis les polices de repli). Pour reproduire exactement la typographie, il faudra fournir un fichier `.ttf` ou `.otf` avec les droits d’utilisation appropriés.

## Briefly ANIMATION — quiz d’actualité Discord

Le quiz est un service Node séparé du site statique Briefly : il fournit l’API et le bot Discord. GitHub Pages publie le site, le panel, la page joueur et le podium à la racine ; le navigateur appelle l’API hébergée séparément. Pour le lancer localement :

```sh
npm install
npm run start:quiz
```

Ouvrez `http://localhost:8000/animation.html`. À la première visite, entrez le code de bootstrap à usage unique affiché dans le terminal au démarrage, le token du bot Discord, une clé API OpenAI et un mot de passe admin d’au moins 12 caractères. Gardez les journaux de démarrage privés : le code de bootstrap autorise la première configuration. Le panel liste les serveurs, salons texte et rôles accessibles au bot. Choisissez un salon pour les inscriptions, les règles, le lien du quiz et le podium, puis le rôle à donner aux joueurs. Vérifiez le nom du serveur dans le panneau avant d’enregistrer la configuration.

Le compte bot doit être invité sur le serveur avec les permissions **Voir les salons**, **Envoyer des messages**, **Lire l’historique des messages**, **Intégrer des liens** et **Gérer les rôles**. Placez le rôle du bot au-dessus du rôle quiz dans la hiérarchie Discord. Aucun intent privilégié n’est nécessaire. Activez aussi les messages privés entre membres et le bot pour la remise des codes ; les joueurs qui bloquent leurs MP seront signalés dans le panel après le lancement.

Parcours admin : ouvrez les inscriptions, fermez-les (le bouton du message Discord est désactivé), lancez le quiz, puis terminez-le pour publier le podium. Le lancement génère cinq questions en français sur l’actualité de la veille en heure de Paris via l’API OpenAI Responses et son outil de recherche Web. La clé doit être autorisée à utiliser le modèle `gpt-4.1-mini`, l’outil `web_search` et la facturation API correspondante. Le navigateur ne reçoit jamais les réponses correctes : elles sont conservées sur le serveur et le score est calculé à la soumission.

GitHub Pages sert les fichiers statiques, mais pas le bot, l’API ni les secrets. Déployez le serveur Node sur un hôte séparé accessible en HTTPS, derrière un proxy TLS, avec `HOST=0.0.0.0`, `NODE_ENV=production`, `WEB_ORIGINS=https://ia-agents-free.github.io`, et le port `PORT` fourni par cet hôte. Montez un disque persistant et définissez `QUIZ_DATA_DIR` sur son chemin. Gardez le processus et ses données sur ce même hôte ; plusieurs instances en parallèle ne sont pas prises en charge. Le serveur requiert Node.js 20 ou ultérieur. N’exposez jamais le port Node en HTTP public sans HTTPS.

Les secrets saisis dans le formulaire initial sont stockés côté serveur dans `QUIZ_DATA_DIR/secrets.json` (droits de fichier `0600`) ; les réglages et l’état du quiz y sont également enregistrés avec des droits privés. Le dossier de données est exclu de Git. Ne mettez pas le token Discord ni la clé OpenAI dans GitHub Pages, un fichier du dépôt, un artefact Pages, une variable Actions ou du JavaScript. Les pages Pages contiennent seulement l’URL publique de l’API. Les sessions admin expirent après huit heures et les tentatives de connexion sont limitées. Les résultats restent sur le serveur pour assurer le podium ; définissez une durée de conservation et supprimez `quiz-state.json` lorsque ces résultats ne sont plus nécessaires.

Le service dépend d’un bot et d’une application API OpenAI créés par l’administrateur. GitHub Pages ne peut pas exécuter ce backend. Les appels API cross-origin sont limités à `WEB_ORIGINS`; les sessions admin utilisent un jeton temporaire gardé dans le stockage de session du navigateur.

## Prérequis

- Node.js 20 LTS ou ultérieur et npm (recommandé : Node 20 pour EAS, Node 22 pour le site).
- Python 3 pour le serveur local du site.
- Un téléphone Android/iOS ou un émulateur pour exécuter l’app avec Expo Go.
- Pour les builds cloud : un compte Expo/EAS et une connexion réseau.
- Pour un build Android local : Android Studio, Android SDK et JDK compatibles avec Expo.
- Pour iOS local : macOS et Xcode. EAS peut aussi construire iOS dans le cloud.

## Démarrer depuis un clone frais

À la racine du dépôt :

```sh
npm run install:mobile
npm run dev:mobile
```

Scannez le QR code avec Expo Go ou choisissez un simulateur depuis le terminal Expo. Pour le site :

```sh
npm run dev:website
```

Cette commande sert le site Briefly statique. Pour faire fonctionner aussi les pages du quiz et l’API, lancez plutôt `npm run start:quiz` puis ouvrez `http://localhost:8000`. Le site statique seul ne peut ni démarrer le bot ni communiquer avec Discord.

Vérifier la logique des plateformes et les URL :

```sh
npm test
```

Les tests utilisent le runner natif `node:test` et couvrent la détection Android/iOS/iPad, le choix manuel, les URLs absentes et le rejet d’URL HTTP ou invalide. Les workflows vérifient également les ressources et les fichiers JSON Expo.

## Animation d’accueil et API d’actualité

Au lancement, le logo apparaît avec une animation de mise à l’échelle et de fondu, suivi de « Bonjour ». L’app ouvre automatiquement l’édition du jour ; le bouton « Passer » permet d’y accéder immédiatement. Les réglages d’accessibilité « Réduire les animations » sautent l’introduction. La catégorie « Aujourd’hui » rassemble les dépêches publiées à la date locale ; les autres catégories restent accessibles dans la barre défilante. À minuit local, la liste du jour est vidée puis rechargée ; si l’app était en arrière-plan, elle est actualisée à son retour. La première dépêche est affichée dans une carte « À la une », avec son image si disponible.

Par défaut, l’application lit le flux RSS public Euronews `https://fr.euronews.com/rss?format=mrss&level=theme&name=news`, associé à la page [En continu](https://fr.euronews.com/en-continu). La première dépêche reçue est affichée dans « À la une » ; ses titres et courts résumés apparaissent directement dans l’application avec l’attribution Euronews, sans bouton de lien vers les articles. L’ordre et le contenu du flux sont fournis par Euronews et peuvent changer.

Pour utiliser une autre source, configurez l’URL HTTPS dans `EXPO_PUBLIC_NEWS_API_URL` de `mobile/.env` en partant de `mobile/.env.example`. La réponse peut être du RSS Euronews ou du JSON sous forme de tableau ou d’objet avec une propriété `articles` qui contient un tableau. Chaque article JSON doit avoir `title` et une URL `url`; `description`/`summary`, `source`, `publishedAt` et `image`/`imageUrl` sont facultatifs. Les articles sans titre ou lien http(s) sont ignorés.

Expo embarque les variables `EXPO_PUBLIC_*` directement dans l’application. Elles ne sont jamais secrètes : **ne mettez pas de clé privée, jeton ou mot de passe dans le mobile, un fichier `.env` commité, ou une variable `EXPO_PUBLIC_*`**. Si votre fournisseur demande une clé privée, créez un petit proxy backend qui conserve cette clé côté serveur et expose uniquement les actualités au téléphone. Les détails d’authentification et les paramètres de date devront être adaptés à la documentation du fournisseur.

## Compte et Google Sheets

À la création du compte, Briefly demande le nom et l’adresse e-mail, envoie un code à usage unique de 6 chiffres, puis invite à choisir un nom d’utilisateur et un mot de passe d’au moins 10 caractères. Les connexions suivantes utilisent uniquement le nom d’utilisateur et le mot de passe. L’e-mail sert à vérifier l’adresse lors de l’inscription ; aucun parcours de récupération de mot de passe n’est actuellement proposé.

L’onglet `Comptes` contient l’identifiant, le nom, l’e-mail vérifié, la date de création, le nom d’utilisateur et un sel avec une empreinte HMAC-SHA-256 itérée 20 000 fois. Le mot de passe en clair n’est jamais écrit dans Sheets. Le jeton de session est conservé dans le stockage sécurisé iOS/Android ; la déconnexion le supprime de l’appareil.

Les comptes créés avec l’ancienne version sans mot de passe peuvent être convertis : après mise à jour de l’application et du script, l’appareil propose de vérifier à nouveau la même adresse e-mail et de définir les nouveaux identifiants. La ligne existante est complétée dans Sheets, sans créer un doublon.

**Configuration administrateur à faire une fois avant de créer l’APK distribuable :**

1. Créez un Google Sheet vide. Copiez l’identifiant entre `/d/` et `/edit` dans son URL.
2. Ouvrez [script.google.com](https://script.google.com), créez un projet Apps Script, puis remplacez le contenu de `Code.gs` par `backend/google-apps-script/Code.gs`. Remplacez `REMPLACER_PAR_ID_DU_GOOGLE_SHEET` par l’identifiant copié. Ne rendez pas le Sheet public.
3. Dans Apps Script, exécutez une fois `autoriserAppelExterne` depuis l’éditeur et acceptez l’autorisation Google pour les requêtes sortantes. Puis choisissez **Déployer → Nouveau déploiement → Application Web**. Exécuter en tant que : **vous** ; accès : **Tout le monde**. Déployez et autorisez l’accès à Sheets et l’envoi d’e-mails lorsque Google le demande. Copiez l’URL terminant par `/exec`.
4. Pour tester localement, copiez `mobile/.env.example` vers `mobile/.env`, collez l’URL dans `EXPO_PUBLIC_ACCOUNT_API_URL`, puis relancez Expo. Ne commitez jamais `mobile/.env`.
5. Pour les APK GitHub Actions, dans **Settings → Secrets and variables → Actions → Variables**, créez `EXPO_PUBLIC_ACCOUNT_API_URL` avec la même URL `/exec`. Le workflow refusera de construire un APK si cette variable manque.
6. Après avoir déployé le script et configuré la variable, ajoutez aussi `EXPO_TOKEN` dans les secrets Actions, puis poussez un tag `briefly-v*` pour déclencher **Construire l’APK Briefly**.

Le code temporaire expire après 10 minutes ; le script limite les renvois à un par minute, les essais à cinq par code et les connexions échouées à cinq par période de 10 minutes pour chaque nom d’utilisateur. Google Apps Script applique des quotas d’envoi de courriels et convient à un prototype ou à un petit lancement, pas à une authentification à grande échelle. Restreignez l’accès au Sheet aux seules personnes administratrices et définissez une durée de conservation/suppression des données conforme à votre politique de confidentialité. Pour un service plus important, migrez l’authentification et le stockage vers un fournisseur dédié.

## Distribution Android et iOS

### APK Android de test

Installez EAS CLI (ou utilisez `npx`), authentifiez-vous, puis configurez le projet EAS une seule fois :

```sh
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build:configure
npx eas-cli@latest build --platform android --profile preview
```

Le profil `preview` produit un APK installable, destiné aux tests et à la distribution directe. EAS fournit le lien de téléchargement du build. Pour le Google Play Store, utilisez plutôt le profil `production`, qui produit un Android App Bundle (`.aab`) :

```sh
npx eas-cli@latest build --platform android --profile production
```

### TestFlight / App Store

```sh
cd mobile
npx eas-cli@latest build --platform ios --profile production
```

Une distribution iOS demande un compte Apple Developer actif, un identifiant Bundle unique, la signature et le profil de provisionnement (gérés par EAS ou configurés manuellement), ainsi qu’un accès App Store Connect. Après le build signé, soumettez-le avec EAS Submit ou depuis App Store Connect, puis distribuez-le via TestFlight ou l’App Store. Un simulateur iOS n’est pas une distribution pour iPhone.

**Un APK fonctionne uniquement sur Android.** Un iPhone ou iPad ne peut pas installer un APK ; pour iOS, le bouton du site doit pointer vers TestFlight ou une fiche App Store.

Les identifiants `com.example.briefly` (Android) et `com.example.briefly` (iOS) sont des valeurs temporaires de démonstration. Remplacez-les par vos identifiants reverse-DNS définitifs dans `mobile/app.json` avant toute publication. La configuration EAS associe ensuite le projet à votre compte et ajoute son identifiant `projectId` ; ne remplacez pas ce champ par une valeur inventée.

## Configurer les liens du site

Le site est déjà relié à l’APK Android Briefly v1.2.2 publié dans la Release GitHub. Cette version installable ne comprend pas encore la nouvelle catégorie « Aujourd’hui » ; la source mobile est passée en 1.2.3 (code Android 11) et devra être construite et publiée pour inclure cette fonctionnalité. Les liens TestFlight/App Store restent vides tant qu’une URL iOS réelle n’est pas disponible. Pour modifier ces liens, éditez `config.js` :

```js
window.BRIEFLY_CONFIG = {
  androidApkUrl: "https://github.com/claudeinfinity67-eng/briefly/releases/download/briefly-v1.2.2/briefly.apk",
  iosStoreUrl: "https://testflight.apple.com/join/VOTRE-CODE"
};
```

Remplacez les deux exemples par des URLs HTTPS réelles. Une URL absente ou invalide désactive son téléchargement et affiche une explication ; le site ne fabrique pas d’adresse. Les visiteurs sur ordinateur ont deux choix distincts. Si la détection de plateforme échoue, le bouton principal les conduit vers le choix manuel Android/iOS.

Pour remplacer les visuels, conservez leurs noms ou mettez à jour les références dans `assets/` et `mobile/assets/`. L’image de police (`assets/briefly-font-specimen.png`) reste un document de référence uniquement.

## GitHub Pages et Release Android

Le workflow `.github/workflows/pages.yml` publie Briefly à la racine du site Pages. Après avoir déployé le serveur API HTTPS, configurez le dépôt comme suit :

Pour une liste détaillée à cocher, avec les écrans exacts, les valeurs à saisir et un essai de bout en bout, suivez le [guide de mise en ligne Briefly ANIMATION](docs/MISE-EN-LIGNE-BRIEFLY-ANIMATION.md).

1. Dans **Settings → Secrets and variables → Actions → Variables**, ajoutez la variable de dépôt `QUIZ_API_URL`, par exemple `https://briefly-api.example.com` (origine HTTPS uniquement, sans chemin). Ce n’est pas un secret ; c’est l’adresse publique de l’API.
2. Dans **Settings → Pages → Build and deployment**, choisissez **GitHub Actions** comme source.
3. Dans les variables d’environnement de l’hébergeur Node, ajoutez `WEB_ORIGINS=https://ia-agents-free.github.io`, `HOST=0.0.0.0`, `NODE_ENV=production`, `QUIZ_DATA_DIR=<chemin du disque persistant>` et le `PORT` requis par l’hébergeur. `WEB_ORIGINS` est une origine seule, sans chemin de dépôt. Si vous configurez un domaine personnalisé pour Pages, utilisez son origine à la place.
4. Utilisez la branche **`claudeinfinity67-eng-briefly-animation-quiz`** (la branche où se trouve cette version Briefly), puis vérifiez l’exécution **Publish GitHub Pages**. L’adresse du panel sera `https://ia-agents-free.github.io/-SUPER-REFREE-/animation.html` et celle du quiz sera `https://ia-agents-free.github.io/-SUPER-REFREE-/quiz.html`.
5. Ouvrez le panel publié. Dans la première configuration, utilisez le code imprimé dans les journaux de démarrage du serveur Node, le token du bot, la clé OpenAI, puis choisissez les salons et le rôle. Dans « Adresse publique du site du quiz », gardez l’URL Pages `https://ia-agents-free.github.io/-SUPER-REFREE-` (sans slash final). Après l’installation initiale, gardez le mot de passe admin ; les secrets restent sur le disque du backend.

Le build Pages échoue volontairement avec un message clair si `QUIZ_API_URL` n’est pas configurée. Le workflow publie aussi l’API URL dans `animation-config.js` généré dans l’artefact : cette valeur est publique et ne doit contenir aucune clé. Vérifiez que le disque persistant de l’hébergeur reste monté après les redéploiements.

Les workflows se trouvent dans `.github/workflows/` :

- `checks.yml` exécute les tests web et vérifie les configurations et ressources.
- `android-release.yml` construit un APK EAS sur un tag `briefly-v*` ou via lancement manuel, puis l’attache à une GitHub Release. Ajoutez `EXPO_TOKEN` aux secrets Actions et terminez `eas build:configure` avant de lancer ce workflow. Le jeton reste dans les secrets GitHub, jamais dans le dépôt.

La prochaine APK doit être publiée sous `briefly-v1.2.3` après avoir relié l’app à un projet EAS et configuré le secret GitHub `EXPO_TOKEN` ainsi que la variable `EXPO_PUBLIC_ACCOUNT_API_URL`. Le tag v1.2.2 existe déjà et ne doit pas être réutilisé.

```sh
git tag briefly-v1.2.3
git push origin briefly-v1.2.3
```

## Dépôt GitHub

Cette branche du fork `IA-Agents-free/-SUPER-REFREE-` contient uniquement le projet Briefly (site, app mobile et quiz). La racine du dépôt correspond au site publié. L’APK Android reste hébergé dans la Release v1.2.2 de `claudeinfinity67-eng/briefly`.

## À fournir avant une vraie publication

1. Une URL TestFlight/App Store réelle pour activer le téléchargement iOS.
2. Le compte/projet Expo EAS et ses identifiants, pour construire l’APK v1.2.3 avec la nouvelle catégorie.
3. Le compte Apple Developer, la signature/provisionnement et App Store Connect pour iOS.
4. Le secret Actions `EXPO_TOKEN`, puis l’activation GitHub Pages si vous souhaitez publier l’application mobile.
5. Si nécessaire, un fichier de police `.ttf`/`.otf` licencié pour correspondre précisément au spécimen.

Un APK n’est pas inclus dans le dépôt : sa génération via EAS nécessite un compte Expo authentifié et un projet EAS configuré. Après `eas build:configure`, lancez `eas build --platform android --profile preview`. Pour une publication iOS, le compte Apple Developer, la signature/provisionnement et App Store Connect restent obligatoires.
