'use strict';

// =========================================================================
// CONFIGURATION, CONSTANTES, MUTATEURS, MALÉDICTIONS & ALÉATOIRE — JEUBOMBER
// =========================================================================

const BM = {
  NAME_KEY: 'bombermanPlayerName_v1',
  MIN_MULTI_PLAYERS: 2,
  MAX_MULTI_PLAYERS: 32,
  MAX_BOMBS: 8,
  MAX_RANGE: 12,
  MAX_SPEED: 6,
  REMOTE_PICKUP_CHARGES: 3,
  MAX_REMOTE_CHARGES: 6,
  NAPALM_PICKUP_CHARGES: 1,
  MAX_NAPALM_CHARGES: 2,
  HIT_INVULN_DURATION: 1.1
};

const FIXED_DT = 1 / 60;
const TILE_EMPTY = 0;
const TILE_HARD = 1;
const TILE_SOFT = 2;
const TILE_PRESSURE = 3;

const PLAYER_PALETTES = [
  { name: 'Glace',    body: '#f1f5f9', shade: '#94a3b8', visor: '#0f172a', belt: '#334155', gem: '#38bdf8' },
  { name: 'Obsidian', body: '#334155', shade: '#0f172a', visor: '#fde68a', belt: '#64748b', gem: '#f97316' },
  { name: 'Corail',   body: '#f43f5e', shade: '#9f1239', visor: '#fef3c7', belt: '#1e293b', gem: '#fde047' },
  { name: 'Azur',     body: '#3b82f6', shade: '#1d4ed8', visor: '#fef9c3', belt: '#0f172a', gem: '#67e8f9' },
  { name: 'Émeraude', body: '#10b981', shade: '#047857', visor: '#fef9c3', belt: '#0f172a', gem: '#fde047' },
  { name: 'Ambre',    body: '#f59e0b', shade: '#b45309', visor: '#fffbeb', belt: '#1e293b', gem: '#ef4444' },
  { name: 'Iris',     body: '#a855f7', shade: '#6b21a8', visor: '#fdf4ff', belt: '#1e293b', gem: '#f472b6' },
  { name: 'Turquoise',body: '#06b6d4', shade: '#0e7490', visor: '#ecfeff', belt: '#0f172a', gem: '#a3e635' }
];

const ITEM_DEFS = {
  bomb_up:  { label: 'Bombe +',     short: '💣', desc: '+1 bombe posable en simultané.', category: 'stat',    color: '#60a5fa' },
  range_up: { label: 'Portée +',    short: '🔥', desc: '+1 case de portée d\'explosion.', category: 'stat',    color: '#fb923c' },
  speed_up: { label: 'Vitesse +',   short: '⚡', desc: 'Déplacement plus rapide (niv. 6 max).', category: 'stat', color: '#34d399' },
  shield:   { label: 'Bouclier',    short: '🛡️', desc: 'Encaisse 1 explosion + courte invulnérabilité.', category: 'special', color: '#38bdf8' },
  remote:   { label: 'Détonateur',  short: '📡', desc: '+3 charges de bombes télécommandées (E / K / bouton).', category: 'special', color: '#a3e635' },
  napalm:   { label: 'Napalm',      short: '🌋', desc: '+1 bombe Napalm laissant des traînées de feu mortelles (2,6 s).', category: 'special', color: '#ff4d2e' },
  skull:    { label: 'Malédiction', short: '💀', desc: 'Malus contagieux & cumulable (8 s) : touche un rival pour le refiler !', category: 'curse', color: '#c084fc' }
};

const CURSE_DEFS = {
  turbo:  { label: 'Hyper Turbo',  icon: '🚀', desc: 'Vitesse démentielle !' },
  slow:   { label: 'Lenteur',      icon: '🐌', desc: 'Déplacement très lent' },
  auto:   { label: 'Auto-bombe',   icon: '💣', desc: 'Pose une bombe toutes les 1,65 s' },
  invert: { label: 'Inversé',      icon: '🔄', desc: 'Commandes inversées' },
  micro:  { label: 'Mini-portée',  icon: '🤏', desc: 'Portée réduite à 1' },
  blind:  { label: 'Cécité',       icon: '🕶️', desc: 'Noir total, seul ton perso est visible' }
};
const CURSE_KEYS = Object.keys(CURSE_DEFS);

// Cartes réelles + entrée 'random_pick' (nouvelle carte tirée à chaque manche)
const MAP_DEFS = {
  random_pick: { label: 'Aléatoire',   icon: '🎲', desc: 'Une arène différente à chaque manche.', swatch: ['#6366f1', '#ec4899'] },
  classic:     { label: 'Classique',   icon: '🧱', desc: 'Piliers symétriques façon arcade.', swatch: ['#3b4958', '#64748b'] },
  ice:         { label: 'Patinoire',   icon: '❄️', desc: 'Sol glacé avec inertie légère.', swatch: ['#0ea5e9', '#bae6fd'] },
  random:      { label: 'Volcanique',  icon: '🌋', desc: 'Blocs indestructibles imprévisibles.', swatch: ['#44403c', '#a8a29e'] },
  open:        { label: 'Stade',       icon: '🏟️', desc: 'Peu de piliers, duel ultra rapide.', swatch: ['#334155', '#475569'] },
  cross:       { label: 'Citadelle',   icon: '🏰', desc: 'Croix centrale et couloirs tactiques.', swatch: ['#57534e', '#d6d3d1'] },
  blackout:    { label: 'Brouillard',  icon: '🌑', desc: 'Brouillard de guerre : vision raycast + mémoire des zones visitées.', swatch: ['#0b101d', '#38bdf8'] }
};
const REAL_MAP_KEYS = ['classic', 'ice', 'random', 'open', 'cross', 'blackout'];

// Modes prédéfinis + entrée 'random'
const GAME_PRESETS = {
  random: {
    label: 'Aléatoire',
    icon: '🎲',
    desc: 'Règles surprises à chaque manche',
    timeLimit: 105,
    startBombs: 1,
    startRange: 2,
    startSpeed: 1,
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true,
    enableMutators: true,
    chainMode: 'all'
  },
  classic: {
    label: 'Classique',
    icon: '⚔️',
    desc: 'Équilibré • 1 bombe • Portée 1 • 2 min',
    timeLimit: 120,
    startBombs: 1,
    startRange: 1,
    startSpeed: 1,
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true,
    enableMutators: false,
    chainMode: 'all'
  },
  chaos: {
    label: 'Chaos',
    icon: '💥',
    desc: '3 bombes • Portée 4 • Vitesse 2',
    timeLimit: 90,
    startBombs: 3,
    startRange: 4,
    startSpeed: 2,
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true,
    enableMutators: true,
    chainMode: 'all'
  },
  express: {
    label: 'Express',
    icon: '⚡',
    desc: '35 s • Rythme éclair • Fermeture rapide',
    timeLimit: 35,
    startBombs: 2,
    startRange: 2,
    startSpeed: 2,
    enableSkulls: false,
    enableRevenge: false,
    enableAirdrops: true,
    enableMutators: true,
    chainMode: 'all'
  },
  tactical: {
    label: 'Tactique',
    icon: '🛡️',
    desc: 'Bouclier départ • Sans malédictions',
    timeLimit: 120,
    startBombs: 2,
    startRange: 2,
    startSpeed: 1,
    startShield: true,
    enableSkulls: false,
    enableRevenge: true,
    enableAirdrops: true,
    enableMutators: false,
    chainMode: 'enemies'
  }
};
const REAL_PRESET_KEYS = ['classic', 'chaos', 'express', 'tactical'];

// Mutateurs de manche : inclut désormais Brouillard (zones de smoke temporaires)
const MUTATOR_DEFS = {
  none:          { label: 'Standard',         icon: '🎮', desc: 'Règles normales', color: '#94a3b8' },
  hyper_speed:   { label: 'Turbos',           icon: '⚡', desc: '+1 vitesse pour tous', color: '#34d399' },
  long_blast:    { label: 'Longue portée',    icon: '🔥', desc: '+2 portée de flammes', color: '#fb923c' },
  extra_bombs:   { label: 'Arsenal',          icon: '💣', desc: '+2 bombes dès le départ', color: '#60a5fa' },
  ice_surface:   { label: 'Verglas',          icon: '❄️', desc: 'Sol glissant sur cette manche', color: '#38bdf8' },
  shield_start:  { label: 'Boucliers',        icon: '🛡️', desc: 'Tout le monde démarre protégé', color: '#06b6d4' },
  loot_rain:     { label: 'Pluie de bonus',   icon: '📦', desc: 'Largages fréquents', color: '#fbbf24' },
  quick_fuse:    { label: 'Mèches courtes',   icon: '⏱️', desc: 'Les bombes explosent plus vite', color: '#f43f5e' },
  smoke_zones:   { label: 'Zones de Smoke',   icon: '🌫️', desc: 'Nuages opaques : invisibles de dehors, visibles dedans !', color: '#cbd5e1' }
};
const RANDOM_MUTATOR_POOL = [
  'hyper_speed', 'long_blast', 'extra_bombs', 'ice_surface',
  'shield_start', 'loot_rain', 'quick_fuse', 'smoke_zones', 'smoke_zones', 'none'
];

const EMOTES = ['😂', '😱', '🔥', '💀'];

const DIRS = [
  { dx: 0, dy: -1, name: 'up' },
  { dx: 0, dy: 1,  name: 'down' },
  { dx: -1, dy: 0, name: 'left' },
  { dx: 1, dy: 0,  name: 'right' }
];

function createRNG(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRandom(list, rng = Math.random) {
  return list[Math.floor(rng() * list.length)];
}

function rollRandomMap(rng = Math.random) {
  return pickRandom(REAL_MAP_KEYS, rng);
}

function rollRandomPreset(rng = Math.random) {
  return pickRandom(REAL_PRESET_KEYS, rng);
}

function rollRandomMutator(rng = Math.random, effectiveMap = 'classic') {
  let pool = RANDOM_MUTATOR_POOL;
  if (effectiveMap === 'ice') pool = pool.filter((m) => m !== 'ice_surface');
  if (effectiveMap === 'blackout') pool = pool.filter((m) => m !== 'smoke_zones');
  return pickRandom(pool, rng);
}

function emptyInput() {
  return { dx: 0, dy: 0, lastAxis: 'x', btnA: false, btnB: false };
}
