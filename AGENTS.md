# AGENTS.md — jeubomber

- **Projet** : `jeubomber` — jeu Bomberman arcade autonome (solo vs bots + multijoueur en ligne)
- **Repo GitHub** : à renseigner après création du dépôt distant (`git remote -v`)

## Structure

- `/` (`index.html`) — Jeu complet (HUD, modales, lobby) ; `style.css` pour le style
- `/js/` — Code du jeu : `config.js`, `audio.js`, `ai.js`, `engine.js`, `input.js`, `render.js`, `multiplayer.js`, `ui.js`, `main.js`
- `/shared/` — Modules réseau et utilitaires : `utils.js`, `network.js` (`DuelNetwork`), `multiplayer-room.js` (`SharedRoom`)
- `worker.js` + `wrangler.jsonc` — Worker Cloudflare unifié (assets statiques + Durable Object `GameRoom`, route `/api/bomberman/room/:code`)

## Conventions

- JavaScript vanilla, scripts classiques chargés dans l'ordre par `index.html` (pas de bundler, pas de modules ES côté client)
- `'use strict';` en tête de chaque fichier JS, code commenté en français
- Le multijoueur passe par `DuelNetwork` avec `game: 'bomberman'` et le relais `/api/bomberman/room/:code`
- Limites de salle : 2 à 32 joueurs (aligné entre `worker.js` et `js/config.js`)

Toujours vérifier `git remote -v` dans ce dossier avant de pusher.
