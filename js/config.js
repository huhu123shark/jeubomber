'use strict';

// =========================================================================
// CONFIGURATION & CONSTANTES BOMBERMAN — BATAILLE ARCADE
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

// Palette des joueurs (cyclique au-delà de 8 joueurs)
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

// Bonus & Malédiction
const ITEM_DEFS = {
  bomb_up:  { label: 'Bombe +',      short: 'B+', desc: '+1 bombe posable en même temps.', category: 'stat' },
  range_up: { label: 'Portée +',     short: 'F+', desc: '+1 case de portée pour les explosions.', category: 'stat' },
  speed_up: { label: 'Vitesse +',    short: 'V+', desc: 'Déplacement plus rapide (cumulable jusqu\'au niv. 6).', category: 'stat' },
  shield:   { label: 'Bouclier',     short: '🛡️', desc: 'Encaisse 1 explosion puis octroie 1,1 s d\'invulnérabilité.', category: 'special' },
  remote:   { label: 'Détonateur',   short: '⚡', desc: 'Tes bombes attendent ton signal (E / K / bouton ⚡) ou explosent après 8 s.', category: 'special' },
  skull:    { label: 'Malédiction',  short: '💀', desc: 'Malus temporaire (9 s) contagieux : touche un adversaire pour lui refiler !', category: 'curse' }
};

const CURSE_DEFS = {
  turbo:  { label: 'Turbo incontrôlable', icon: '⚡' },
  slow:   { label: 'Escargot',            icon: '🐌' },
  auto:   { label: 'Pose automatique',    icon: '💣' },
  invert: { label: 'Contrôles inversés',  icon: '🔄' },
  micro:  { label: 'Mini-portée (1)',     icon: '🤏' }
};

const CURSE_KEYS = Object.keys(CURSE_DEFS);

const EMOTES = ['😂', '😱', '🔥', '💀'];

// Préréglages de modes rapides
const GAME_PRESETS = {
  classic: {
    label: 'Classique',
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
  return {
    dx: 0,
    dy: 0,
    lastAxis: 'x',
    btnA: false,
    btnB: false
  };
}
