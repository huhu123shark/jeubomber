'use strict';

// =========================================================================
// CONFIGURATION & CONSTANTES — JEUBOMBER
// =========================================================================

const BM = {
  NAME_KEY: 'bombermanPlayerName_v1',
  MIN_MULTI_PLAYERS: 2,
  MAX_MULTI_PLAYERS: 32,
  MAX_BOMBS: 8,
  MAX_RANGE: 12,
  MAX_SPEED: 6
};

const FIXED_DT = 1 / 60;
const TILE_EMPTY = 0;
const TILE_HARD = 1;
const TILE_SOFT = 2;
const TILE_PRESSURE = 3;

const PLAYER_PALETTES = [
  { name: 'Blanc',  body: '#f8fafc', shade: '#cbd5e1', visor: '#fde68a', belt: '#1e293b', gem: '#ef4444' },
  { name: 'Noir',   body: '#334155', shade: '#0f172a', visor: '#fde68a', belt: '#94a3b8', gem: '#f97316' },
  { name: 'Rouge',  body: '#ef4444', shade: '#991b1b', visor: '#fde68a', belt: '#1e293b', gem: '#fbbf24' },
  { name: 'Bleu',   body: '#3b82f6', shade: '#1d4ed8', visor: '#fde68a', belt: '#1e293b', gem: '#38bdf8' },
  { name: 'Vert',   body: '#22c55e', shade: '#15803d', visor: '#fde68a', belt: '#1e293b', gem: '#fde047' },
  { name: 'Jaune',  body: '#eab308', shade: '#a16207', visor: '#fef9c3', belt: '#1e293b', gem: '#ef4444' },
  { name: 'Violet', body: '#a855f7', shade: '#6b21a8', visor: '#fde68a', belt: '#1e293b', gem: '#f472b6' },
  { name: 'Cyan',   body: '#06b6d4', shade: '#0e7490', visor: '#fde68a', belt: '#1e293b', gem: '#fde047' }
];

const ITEM_DEFS = {
  bomb_up:  { label: 'Bombe +',     short: '💣', desc: '+1 bombe posable en même temps.', category: 'stat' },
  range_up: { label: 'Portée +',    short: '🔥', desc: '+1 case de portée pour les explosions.', category: 'stat' },
  speed_up: { label: 'Vitesse +',   short: '👟', desc: 'Déplacement plus rapide (jusqu\'au niv. 6).', category: 'stat' },
  shield:   { label: 'Bouclier',    short: '🛡️', desc: 'Encaisse 1 explosion + 1,1 s d\'invulnérabilité.', category: 'special' },
  remote:   { label: 'Détonateur',  short: '⚡', desc: 'Fais exploser tes bombes à distance (E / K / bouton ⚡).', category: 'special' },
  skull:    { label: 'Malédiction', short: '💀', desc: 'Malus contagieux (9 s) : touche un adversaire pour lui refiler !', category: 'curse' }
};

const CURSE_DEFS = {
  turbo:  { label: 'Turbo incontrôlable', icon: '⚡' },
  slow:   { label: 'Escargot',            icon: '🐌' },
  auto:   { label: 'Pose automatique',    icon: '💣' },
  invert: { label: 'Contrôles inversés',  icon: '🔄' },
  micro:  { label: 'Mini-portée (1)',     icon: '🤏' }
};
const CURSE_KEYS = Object.keys(CURSE_DEFS);

const MAP_DEFS = {
  classic: { label: 'Classique',   icon: '🧱', desc: 'Piliers réguliers façon Bomberman arcade.' },
  ice:     { label: 'Patinoire',   icon: '❄️', desc: 'Sol glacé glissant avec légère inertie.' },
  random:  { label: 'Aléatoire',   icon: '🎲', desc: 'Blocs indestructibles placés au hasard.' },
  open:    { label: 'Ouverte',     icon: '🏟️', desc: 'Peu de piliers, action ultra rapide.' },
  cross:   { label: 'Forteresse',  icon: '🏰', desc: 'Croix centrale protégée + coins ouverts.' }
};

const GAME_PRESETS = {
  classic: {
    label: 'Classique',
    icon: '⚔️',
    desc: 'Équilibré (1 bombe, portée 1, 2 min)',
    timeLimit: 120,
    startBombs: 1,
    startRange: 1,
    startSpeed: 1,
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true,
    chainMode: 'all'
  },
  chaos: {
    label: 'Chaos Total',
    icon: '💥',
    desc: '4 bombes, portée 5, vitesse 2 dès le départ',
    timeLimit: 90,
    startBombs: 4,
    startRange: 5,
    startSpeed: 2,
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true,
    chainMode: 'all'
  },
  express: {
    label: 'Mort Subite Express',
    icon: '⚡',
    desc: '30 s avant la fermeture totale, rythme éclair',
    timeLimit: 30,
    startBombs: 2,
    startRange: 2,
    startSpeed: 2,
    enableSkulls: false,
    enableRevenge: false,
    enableAirdrops: true,
    chainMode: 'all'
  }
};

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

function emptyInput() {
  return { dx: 0, dy: 0, lastAxis: 'x', btnA: false, btnB: false };
}
