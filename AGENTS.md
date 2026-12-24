# AGENTS.md — jeubomber

- **Projet** : `jeubomber` — jeu Bomberman arcade autonome (solo vs bots + arènes publiques 32j + salles privées)
- **Repo GitHub** : https://github.com/huhu123shark/jeubomber

## Structure modulaire

- `index.html` — Hub principal (Parties Publiques, Solo, Créer/Privé), Salon actif, Table de jeu et modales
- `styles/` — Feuilles de style séparées : `base.css`, `menus.css`, `game.css`
- `js/config.js` — Constantes, items, malédictions, cartes, préréglages, émotes
- `js/audio.js` — Synthétiseur Web Audio arcade
- `js/engine/` — Simulation 60 Hz découpée par domaine :
  - `map-gen.js` — Génération de cartes (`classic`, `ice`, `random`, `open`, `cross`), spawns, deck, spirale
  - `player-physics.js` — Déplacement fluide, glace, chariot Vengeance, contagion des malédictions
  - `combat.js` — Bombes, détonateur, explosions/nuke, flammes, largages, loot à la mort, kills
  - `engine.js` — Orchestrateur `BombermanEngine`, sync réseau compacte & titres de fin de match
- `js/ai.js` — IA bots (arène + chariot Vengeance + détonateur)
- `js/input.js` — Clavier + joystick analogique flottant + bouton Détonateur + raccourcis émotes
- `js/render/` — Rendu Canvas : `effects.js` (brûlures, largages, confettis, portées) et `renderer.js`
- `js/net/` — Réseau : `lobby-api.js` (annuaire `/api/bomberman/public`) et `multiplayer.js` (salles publiques/privées, groupe persistant)
- `js/ui/` — Interface : `hud.js` (HUD, killfeed, podium & titres) et `menus.js` (hub, navigateur public avec filtres, salon actif)
- `js/main.js` — Point d'entrée et boucle fixe 60 Hz
- `shared/` — Modules réseau et utilitaires : `utils.js`, `network.js`, `multiplayer-room.js`
- `worker.js` + `wrangler.jsonc` — Worker Cloudflare unifié (`ASSETS`, `GameRoom`, `LobbyDirectory`)

Toujours vérifier `git remote -v` dans ce dossier avant de pusher.
Toujours commit et push à la fin de chaque demande utilisateur.
