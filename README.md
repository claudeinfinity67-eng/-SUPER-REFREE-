# Briefly

Briefly est un projet multiplateforme composé d’une application Expo pour Android et iOS, et d’un site statique responsive pour orienter les visiteurs vers les distributions mobiles. L’application affiche une courte introduction animée « Bonjour », puis une édition du jour. Le chargement des articles attend la configuration de l’API d’actualité.

Le dépôt contenait déjà un jeu à la racine (`index.html`, `game.js`, `style.css`, etc.). Ces fichiers restent intacts ; le site Briefly se trouve sous `website/`.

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
├── website/                 Site HTML/CSS/JavaScript sans dépendance d’exécution
│   ├── assets/              Visuels du site
│   ├── config.js            URLs de distribution (vides par défaut)
│   └── config.example.js    Exemple avec URLs fictives à remplacer
└── package.json             Commandes racine
```

Le logo fourni est utilisé comme icône, visuel de démarrage et image de secours. L’animation MP4 est utilisée sur le site et dans l’app ; l’image fixe la remplace en cas d’erreur de lecture ou si l’utilisateur préfère réduire les animations. Les originaux et leurs copies de distribution sont sous `assets/`, `mobile/assets/` et `website/assets/`.

Le spécimen fourni est une image, pas une police installable : le projet utilise les polices système (Avenir Next si disponible, puis les polices de repli). Pour reproduire exactement la typographie, il faudra fournir un fichier `.ttf` ou `.otf` avec les droits d’utilisation appropriés.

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

Ouvrez `http://localhost:8000`. Le site ne requiert ni installation ni compilation. Les boutons signalent explicitement qu’un lien manque tant que `website/config.js` contient ses chaînes vides.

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

Le site est déjà relié à l’APK Android Briefly v1.2.2 publié dans la Release GitHub. Cette version installable ne comprend pas encore la nouvelle catégorie « Aujourd’hui » ; la source mobile est passée en 1.2.3 (code Android 11) et devra être construite et publiée pour inclure cette fonctionnalité. Les liens TestFlight/App Store restent vides tant qu’une URL iOS réelle n’est pas disponible. Pour modifier ces liens, éditez `website/config.js` :

```js
window.BRIEFLY_CONFIG = {
  androidApkUrl: "https://github.com/claudeinfinity67-eng/briefly/releases/download/briefly-v1.2.2/briefly.apk",
  iosStoreUrl: "https://testflight.apple.com/join/VOTRE-CODE"
};
```

Remplacez les deux exemples par des URLs HTTPS réelles. Une URL absente ou invalide désactive son téléchargement et affiche une explication ; le site ne fabrique pas d’adresse. Les visiteurs sur ordinateur ont deux choix distincts. Si la détection de plateforme échoue, le bouton principal les conduit vers le choix manuel Android/iOS.

Pour remplacer les visuels, conservez leurs noms ou mettez à jour les références dans les trois copies de ressources. L’image de police (`assets/briefly-font-specimen.png`) reste un document de référence uniquement.

## GitHub Pages et Release Android

Le dépôt GitHub configuré sert déjà le jeu « Super Referee » depuis la racine de Pages (`main:/`). Pour ne pas remplacer ce site, Briefly est placé sous `website/` et sera accessible à l’adresse `https://claudeinfinity67-eng.github.io/-SUPER-REFREE-/website/` après fusion des changements dans `main`. Aucun workflow Pages ne remplace le contenu existant à la racine.

Les workflows se trouvent dans `.github/workflows/` :

- `checks.yml` exécute les tests web et vérifie les configurations et ressources.
- `android-release.yml` construit un APK EAS sur un tag `briefly-v*` ou via lancement manuel, puis l’attache à une GitHub Release. Ajoutez `EXPO_TOKEN` aux secrets Actions et terminez `eas build:configure` avant de lancer ce workflow. Le jeton reste dans les secrets GitHub, jamais dans le dépôt.

La prochaine APK doit être publiée sous `briefly-v1.2.3` après avoir relié l’app à un projet EAS et configuré le secret GitHub `EXPO_TOKEN` ainsi que la variable `EXPO_PUBLIC_ACCOUNT_API_URL`. Le tag v1.2.2 existe déjà et ne doit pas être réutilisé.

```sh
git tag briefly-v1.2.3
git push origin briefly-v1.2.3
```

## Dépôt GitHub

Le projet Briefly est intégré à `claudeinfinity67-eng/-SUPER-REFREE-` sans déplacer ni remplacer le jeu existant. La publication sur GitHub Pages se fera sous `/website/`. L’APK Android reste hébergé dans la Release v1.2.2 de `claudeinfinity67-eng/briefly`.

## À fournir avant une vraie publication

1. Une URL TestFlight/App Store réelle pour activer le téléchargement iOS.
2. Le compte/projet Expo EAS et ses identifiants, pour construire l’APK v1.2.3 avec la nouvelle catégorie.
3. Le compte Apple Developer, la signature/provisionnement et App Store Connect pour iOS.
4. Le secret Actions `EXPO_TOKEN`, puis l’activation GitHub Pages si vous souhaitez les publications automatisées.
5. Si nécessaire, un fichier de police `.ttf`/`.otf` licencié pour correspondre précisément au spécimen.

Un APK n’est pas inclus dans le dépôt : sa génération via EAS nécessite un compte Expo authentifié et un projet EAS configuré. Après `eas build:configure`, lancez `eas build --platform android --profile preview`. Pour une publication iOS, le compte Apple Developer, la signature/provisionnement et App Store Connect restent obligatoires.
