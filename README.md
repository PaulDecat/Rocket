# Rocket

Votre page de tous les jours : bourse, dividendes, tech et IA, politique, cuisine et recherche IA. Chaque rubrique se déplie d'un clic et se met à jour toute seule.

## Installer (une seule fois, Windows)

1. Téléchargez le projet : bouton vert **Code**, puis **Download ZIP**.
2. Clic droit sur le ZIP, **Extraire tout**. Choisissez un dossier que vous garderez, par exemple Documents.
3. Dans le dossier extrait, double-cliquez sur **`Installer Rocket.bat`**. Si Windows affiche un avertissement, cliquez sur **Informations complémentaires**, puis **Exécuter quand même**.

L'icône **Rocket** apparaît sur le bureau et la page s'ouvre. Ensuite, un double-clic sur l'icône suffit.
Si vous déplacez le dossier, relancez `Installer Rocket.bat`.

Sur Mac ou Linux : installez [Node.js](https://nodejs.org), puis tapez `npm start` dans le dossier.

## Ce qu'il y a dedans

| Rubrique | Contenu | Mise à jour |
|---|---|---|
| Recherche IA | Réponses de Gemini avec sources, ou Mode IA de Google | à la demande |
| Briefing du jour | L'essentiel résumé en une minute (clé Gemini) | à la demande |
| Bourse | 13 indices, devises et matières premières, plus vos valeurs, avec graphiques | chaque minute |
| Dividendes | Revenus année par année, remplissage depuis une action | à la demande |
| Tech et IA | Les 15 dernières actualités | toutes les 10 minutes |
| Politique | Les 15 dernières actualités, France ou international | toutes les 10 minutes |
| Cuisine | Une recette par jour, quantités ajustables, recettes inventées avec votre frigo (clé Gemini) | chaque jour |
| Ma liste | Choses à faire et courses | |

## Activer les réponses IA dans la page

Sans clé, le bouton **Mode IA** ouvre celui de Google dans un onglet. Pour avoir les réponses dans Rocket, créez une clé sur [aistudio.google.com](https://aistudio.google.com/apikey) et collez-la dans **Réglages**. Les conditions et quotas gratuits dépendent de Google.

## Vos données

La clé, la liste et les valeurs suivies restent sur l'ordinateur, dans le dossier `.rocket` de votre session. Elles survivent aux mises à jour. Rocket n'est accessible que depuis cet ordinateur et s'arrête seul une demi-heure après la fermeture de la page.

## Pour les développeurs

Aucune dépendance. `npm test` lance les tests, `node tests/page.js` le parcours dans Chromium (Playwright requis).
