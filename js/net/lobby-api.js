'use strict';

// =========================================================================
// CLIENT API ANNUAIRE DES PARTIES PUBLIQUES (/api/bomberman/public)
// =========================================================================

const LobbyAPI = (() => {
  function canUseApi() {
    try {
      return (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
        !String(window.location.hostname || '').endsWith('.github.io');
    } catch (e) {
      return false;
    }
  }

  async function fetchRooms() {
    if (!canUseApi()) {
      return {
        ok: false,
        offline: true,
        rooms: [{
          code: 'PUB001',
          name: 'Arène Publique #1',
          hostName: 'Ouverte à tous',
          isDefault: true,
          status: 'waiting',
          players: 0,
          maxPlayers: 32,
          mapType: 'random_pick',
          preset: 'random',
          setsToWin: 3,
          timeLimit: 105
        }]
      };
    }
    try {
      const res = await fetch('/api/bomberman/public', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { ok: true, offline: false, rooms: Array.isArray(data.rooms) ? data.rooms : [] };
    } catch (e) {
      return { ok: false, offline: true, rooms: [] };
    }
  }

  async function upsertRoom(payload) {
    if (!canUseApi() || !payload || !payload.code) return false;
    try {
      const res = await fetch('/api/bomberman/public/upsert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  async function removeRoom(code) {
    if (!canUseApi() || !code) return false;
    try {
      await fetch('/api/bomberman/public/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  return { fetchRooms, upsertRoom, removeRoom };
})();
