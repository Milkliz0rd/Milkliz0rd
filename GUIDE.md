# Profil GitHub de Milkliz0rd — mode d'emploi

Le README du profil est **généré** : on ne le modifie pas à la main.
Tout le contenu (textes, stack, projets, liens, couleurs) vit dans `profile.config.json`.
Le script `scripts/build.mjs` en tire des cartes SVG animées (`profile/generated/`) et réécrit `README.md`.
Une GitHub Action rafraîchit les statistiques chaque jour.

La direction artistique reprend la charte de ton portfolio : palette Lagune, Bricolage Grotesque / Hanken Grotesk / JetBrains Mono
(licence SIL OFL 1.1, sous-ensembles embarqués dans les SVG, licences dans `profile/fonts/`).

## Mise en ligne (une seule fois)

1. Sur GitHub, crée un dépôt **public** nommé exactement `Milkliz0rd` (le même nom que ton compte).
   GitHub affiche alors son README en haut de ton profil. Ne coche pas « Add a README ».
2. Dans ce dossier :

   ```sh
   git init
   git add .
   git commit -m "feat: profil GitHub"
   git branch -M main
   git remote add origin git@github.com:Milkliz0rd/Milkliz0rd.git
   git push -u origin main
   ```

3. Onglet **Actions** du dépôt → « Update profile » → **Run workflow**.
   Ce premier passage remplit les chiffres (contributions, séries, langages) et le mini-calendrier.
   Ensuite, l'Action tourne seule tous les jours à 04:17 UTC.

Si l'Action échoue au moment du `git push` : *Settings → Actions → General → Workflow permissions* → **Read and write permissions**.

## Modifier le profil

- Édite `profile.config.json`, puis pousse : l'Action régénère tout.
- Ou en local (Node.js 20+, aucune dépendance) : `node scripts/build.mjs`, puis commit.
- Pour tester les statistiques en local : `GITHUB_TOKEN=xxx node scripts/stats.mjs` (ne commit jamais un token).

Quelques repères dans la config :

| Clé | Ce que ça change |
| --- | --- |
| `identity` | Nom, sous-titre, statut « en ce moment », étiquettes du haut |
| `terminal.lines` | Les commandes tapées dans la fenêtre (`cmd`) et leurs sorties (`out`, `tone` : `accent`, `accent2`, `muted`) |
| `journey.steps` / `journey.current` | La frise du parcours ; `current` = l'étape en cours (index à partir de 0), `highlight` = l'étape mise en avant |
| `stack.rows` | Les lignes de pastilles ; `tone: "muted"` = contour pointillé |
| `projects.featured` / `projects.more` | Les deux cartes projets (cliquables) et la liste « Aussi sur mon GitHub » |
| `outside.cards` | Les cartes « hors du code » ; `id: "cards"` ou `"xp"` ajoute une petite animation |
| `links` | Les boutons du bas |
| `locale` / `labels` | Format des nombres et libellés fixes des cartes (pour repasser en français : `"locale": "fr-FR"` et traduire `labels`) |
| `theme` | Les couleurs |

Les textes trop longs passent à la ligne tout seuls (mesure réelle des polices) ; le nom se réduit s'il ne tient pas.

## Ce que les statistiques comptent

Les chiffres viennent de l'API GraphQL de GitHub avec le jeton automatique de l'Action :
contributions et commits sur un an, séries de jours actifs, langages des dépôts **publics** (hors forks).
Tes dépôts privés n'apparaissent pas ; pour que ton activité privée compte dans le calendrier,
active *Settings → Public profile → Contributions & activity → Include private contributions on my profile*.

## Pour aller avec

- **Épingle** Portfolio, le parking Clean Architecture et coffee-shop (bouton *Customize your pins*).
- Remplis le nom, la bio, le site (ton portfolio) et LinkedIn dans *Settings → Public profile*.
