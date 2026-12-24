'use strict';

// =========================================================================
// UTILITAIRES COMMUNS PARTAGÉS ENTRE TOUS LES MINI-JEUX
// =========================================================================

const $ = (id) => document.getElementById(id);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function avalanche32(x) {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) || 0x9e3779b9;
}

function hashSeed(a, b) {
  let h = (2166136261 ^ a) >>> 0;
  h = Math.imul(h ^ b, 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return h >>> 0;
}

let _utcSeedNonce = 0;

function utcSeed(date = new Date(), customNonce = null) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  const second = date.getUTCSeconds();
  const nonce = customNonce !== null ? (customNonce >>> 0) : ((++_utcSeedNonce) >>> 0);

  const dayNumber = year * 372 + month * 31 + day;
  const secOfDay = hour * 3600 + minute * 60 + second;

  let h = Math.imul(dayNumber ^ 0x5bd1e995, 2654435761) >>> 0;
  h = (h ^ Math.imul(secOfDay + 1, 2246822519)) >>> 0;
  h = (h + Math.imul(second + 7, 3266489917)) >>> 0;
  h = (h ^ Math.imul(minute * 61 + hour + 13, 668265263)) >>> 0;
  h = (h + Math.imul(day * 17 + month * 31 + year, 374761393)) >>> 0;
  h = (h ^ Math.imul(nonce + 1, 0x9e3779b9)) >>> 0;

  return avalanche32(h);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatTime(sec) {
  if (!Number.isFinite(sec)) return '0:00';
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function sanitizeName(raw, fallback = 'Joueur', maxLen = 14) {
  const clean = String(raw == null ? fallback : raw)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
  return clean || fallback;
}

function sanitizeInt(raw, min, max, fallback = 0) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.trunc(n), min, max);
}

function loadStoredName(key, fallbackPrefix = 'Joueur-', maxLen = 14) {
  try {
    const s = localStorage.getItem(key);
    if (s && s.trim()) return sanitizeName(s, fallbackPrefix + '100', maxLen);
  } catch (e) {}
  return fallbackPrefix + Math.floor(100 + Math.random() * 900);
}

function saveStoredName(key, name) {
  try { localStorage.setItem(key, name); } catch (e) {}
}
