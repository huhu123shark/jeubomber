# JeuBomber — Bomberman Bataille

Bomberman arcade multijoueur : pose des bombes, casse les blocs pour trouver les bonus **Bombe +** et **Portée +**, et reste le dernier survivant. La carte s'agrandit automatiquement en fonction du nombre de joueurs présents dans la salle.

## Modes de jeu

- **Solo vs Bots** — 2 à 32 joueurs sur la même machine/écran (bots de difficulté réglable)
- **Multijoueur en ligne** — salle privée par code, nombre de joueurs libre, simulation autoritaire 60 Hz chez l'hôte et snapshots compacts 20 Hz

## Structure

- `index.html` — Structure DOM, HUD, contrôles tactiles, modales de configuration et lobby multijoueur
- `style.css` — Mise en page responsive PC / mobile
- `worker.js` + `wrangler.jsonc` — Worker Cloudflare autonome (assets statiques + Durable Object `GameRoom` pour les salles WebSocket `/api/bomberman/room/:code`)
- `shared/utils.js` — Utilitaires communs (PRNG déterministe, formatage, sanitisation des noms)
- `shared/network.js` — Transport réseau `DuelNetwork` (relais WebSocket Cloudflare, repli MQTT-over-WSS et PeerJS)
- `shared/multiplayer-room.js` — Outils de salle `SharedRoom` (lobby, décompte synchronisé, revanche)
- `js/config.js` — Constantes, palettes, définitions des bonus et PRNG
- `js/audio.js` — Synthétiseur Web Audio et relais d'effets sonores multijoueur
- `js/ai.js` — IA (carte de danger, esquive, collecte des bonus)
- `js/engine.js` — Moteur déterministe 60 Hz (carte adaptative, explosion en croix, mort subite, sync compacte)
- `js/input.js` — Clavier AZERTY/QWERTY + pad tactile
- `js/render.js` — Rendu Canvas (vue complète ou caméra suivie sur les grandes cartes)
- `js/multiplayer.js` — Gestion de salle en ligne via `DuelNetwork` et `SharedRoom`
- `js/ui.js` — HUD, modales et guide des bonus
- `js/main.js` — Boucle fixe 60 Hz et API multijoueur

## Lancer le jeu

Le jeu est 100 % statique. Un simple serveur local suffit pour le solo :

```powershell
npx serve .
# ou
python -m http.server 8080
```

Puis ouvrir `http://localhost:8080/`. Le multijoueur en ligne nécessite le Worker Cloudflare (le relais WebSocket passe par `/api/bomberman/room/:code`).

## Déployer le Worker Cloudflare

```powershell
npx wrangler deploy
```

## Contrôles

| Action | Clavier |
| --- | --- |
| Déplacement | Flèches / ZQSD |
| Poser une bombe | Espace / J |
