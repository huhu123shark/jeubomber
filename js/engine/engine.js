'use strict';

// =========================================================================
// MOTEUR PRINCIPAL BOMBERMAN (BOUCLE 60 HZ, ÉTAT & SYNC COMPACTE)
// =========================================================================

class BombermanEngine {
  constructor() {
    this.config = {
      playerCount: 4,
      setsToWin: 3,
      timeLimit: 105,
      aiDifficulty: 'normal',
      randomPositions: true,
      mapType: 'random_pick',
      chainMode: 'all',
      preset: 'random',
      startBombs: 1,
      startRange: 2,
      startSpeed: 1,
      enableSkulls: true,
      enableRevenge: true,
      enableAirdrops: true,
      enableMutators: true,
      seed: Date.now() >>> 0
    };

    // Valeurs tirées aléatoirement pour la manche en cours
    this.effectiveMap = 'classic';
    this.effectivePreset = 'classic';
    this.roundMutator = 'none';
    this.roundStartBombs = 1;
    this.roundStartRange = 1;
    this.roundStartSpeed = 1;

    this.networkMode = false;
    this.isHost = true;
    this.localPlayerId = 0;
    this.inputListeners = [];
    this.eventListeners = [];
    this.remoteInputState = new Map();
    this.onMatchEnd = null;
    this.onVisualEvent = null;

    this.rng = createRNG(this.config.seed);
    this.tick = 0;
    this.phase = 'menu';
    this.phaseTimer = 0;
    this.roundNumber = 1;

    this.cols = 13;
    this.rows = 11;
    this.grid = [];
    this.hiddenItems = [];
    this.items = [];
    this.players = [];
    this.bombs = [];
    this.thrownBombs = [];
    this.flames = [];
    this.fireTrails = [];
    this.smokeZones = [];
    this.scorches = [];
    this.airdrops = [];
    this.particles = [];
    this.confetti = [];
    this.floatingTexts = [];
    this.killFeed = [];
    this.scores = [];
    this.matchStats = new Map();
    this.roster = null;

    this.timeRemaining = 120;
    this.hurryWarningTriggered = false;
    this.hurryTriggered = false;
    this.suddenDeathAccelAnnounced = false;
    this.zoneClosedAnnounced = false;
    this.suddenDeathQueue = [];
    this.suddenDeathTimer = 0;
    this.airdropTimer = 20;
    this.smokeSpawnTimer = 2.5;
    this.fallingBlocks = [];
    this.crumblingBlocks = [];
    this.shakeTimer = 0;
    this.shakeAmp = 0;
    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.winDelayTimer = 0;
    this.lastDeathTick = -1;
    this.lastDeathCandidates = [];
    this.roundWinnerId = null;
    this.firstBloodDone = false;
    this.multiKillMap = new Map();
    this.nextBombId = 1;
    this.nextItemId = 1;
    this.nextFeedId = 1;
    this.nextZoneId = 1;

    this.bannerText = '';
    this.bannerSub = '';
    this.bannerTimer = 0;
    this.localBannerText = '';
    this.localBannerSub = '';
    this.localBannerTimer = 0;
    this._snapSeq = 0;
    this._lastSnapSeq = 0;
    this._lastSnapAtMs = 0;
    this._lastSentGrid = null;
    this._lastSentItemsSig = '';
    this._lastSentScoresSig = '';
    this._lastSentBannerActive = false;
    this._sentDeadIds = new Set();
    this._hadNonEmpty = { bo: false, tb: false, ad: false, fl: false, ft: false, sz: false, fb: false, cb: false };
    this._snapCounter = 0;
  }

  emitEvent(type, payload) {
    for (const fn of this.eventListeners) {
      try { fn({ type, tick: this.tick, ...payload }); } catch (err) { console.error(err); }
    }
  }

  showBanner(main, sub = '', duration = 1.6) {
    this.bannerText = main;
    this.bannerSub = sub;
    this.bannerTimer = duration;
  }

  // Bannière strictement locale (ex: passage Fantôme, Résurrection, Éliminé) — JAMAIS envoyée aux autres joueurs !
  showLocalBanner(main, sub = '', duration = 2.0) {
    this.localBannerText = main;
    this.localBannerSub = sub;
    this.localBannerTimer = duration;
  }

  ensureStat(playerId) {
    let st = this.matchStats.get(playerId);
    if (!st) {
      st = { bombsPlaced: 0, kills: 0, selfKills: 0, itemsPicked: 0, revengeKills: 0, cursesPassed: 0, roundsWon: 0 };
      this.matchStats.set(playerId, st);
    }
    return st;
  }

  pushKillFeed(text, color = '#f8fafc', fromRemote = false) {
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['kf', text, color]);
    }
    this.killFeed.unshift({ id: this.nextFeedId++, text, color, timer: 2.6, maxTimer: 2.6 });
    if (this.killFeed.length > 2) this.killFeed.length = 2;
  }

  triggerEmote(playerId, emoji, fromRemote = false) {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p) return;
    p.emote = emoji;
    p.emoteTimer = 2.0;
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['em', playerId, emoji]);
    }
  }

  triggerImpact(hitstop = 0.03, flash = 0.12, shakeAmp = 3.0, fromRemote = false) {
    this.hitstopTimer = Math.max(this.hitstopTimer, Math.min(0.05, hitstop));
    this.flashAlpha = Math.max(this.flashAlpha, Math.min(0.16, flash));
    this.shakeTimer = Math.max(this.shakeTimer, 0.14);
    this.shakeAmp = Math.max(this.shakeAmp, Math.min(4.5, shakeAmp));
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['imp', +hitstop.toFixed(3), +flash.toFixed(2), +shakeAmp.toFixed(1)]);
    }
  }

  configureMatch(opts = {}) {
    const presetKey = opts.preset || this.config.preset || 'random';
    const presetDef = GAME_PRESETS[presetKey] || GAME_PRESETS.random;
    Object.assign(this.config, {
      startBombs: presetDef.startBombs,
      startRange: presetDef.startRange,
      startSpeed: presetDef.startSpeed
    }, opts);
    this.roster = Array.isArray(opts.roster) ? opts.roster : null;
    this.roundNumber = 1;
    const count = this.roster ? this.roster.length : this.config.playerCount;
    this.scores = new Array(count).fill(0);
    this.matchStats.clear();
    this.remoteInputState.clear();
    this.startRound(this.config.seed, !!opts.startInCountdown);
  }

  startRound(roundSeed = null, startInCountdown = false) {
    const seed = roundSeed !== null ? roundSeed : ((this.config.seed + this.roundNumber * 7919) >>> 0);
    this.rng = createRNG(seed);
    this.tick = 0;
    this.phase = startInCountdown ? 'countdown' : 'intro';
    // Intro fluide (~4.2 s, skippable en solo)
    this.phaseTimer = startInCountdown ? 1.65 : 4.2;
    this.introDuration = this.phaseTimer;
    this.skipIntroRequested = false;

    // Résoudre le mode, la carte et le mutateur de manche (aléatoire ou fixe)
    const count = this.roster ? this.roster.length : this.config.playerCount;
    this.effectivePreset = this.config.preset === 'random'
      ? rollRandomPreset(this.rng)
      : (GAME_PRESETS[this.config.preset] ? this.config.preset : 'classic');
    const presetDef = GAME_PRESETS[this.effectivePreset] || GAME_PRESETS.classic;

    this.effectiveMap = this.config.mapType === 'random_pick'
      ? rollRandomMap(this.rng)
      : (REAL_MAP_KEYS.includes(this.config.mapType) ? this.config.mapType : 'classic');

    const wantMutator = this.config.enableMutators !== false && (this.config.preset === 'random' || this.config.enableMutators === true);
    this.roundMutator = wantMutator ? rollRandomMutator(this.rng, this.effectiveMap) : 'none';

    const roundTime = this.config.preset === 'random' ? presetDef.timeLimit : this.config.timeLimit;
    this.roundTimeLimit = Math.max(30, roundTime);
    this.timeRemaining = this.roundTimeLimit;
    this.hurryWarningTriggered = false;
    this.hurryTriggered = false;
    this.suddenDeathAccelAnnounced = false;
    this.zoneClosedAnnounced = false;
    this.suddenDeathTimer = 0;
    this.airdropTimer = this.roundMutator === 'loot_rain' ? 7 : (this.timeRemaining <= 45 ? 10 : 18);
    this.smokeSpawnTimer = 2.0;
    this.winDelayTimer = 0;
    this.lastDeathTick = -1;
    this.lastDeathCandidates = [];
    this.roundWinnerId = null;
    this.firstBloodDone = false;
    this.multiKillMap.clear();
    this.fallingBlocks = [];
    this.crumblingBlocks = [];
    this.bombs = [];
    this.thrownBombs = [];
    this.flames = [];
    this.fireTrails = [];
    this.smokeZones = [];
    this.scorches = [];
    this.airdrops = [];
    this.items = [];
    this.particles = [];
    this.confetti = [];
    this.floatingTexts = [];
    this.killFeed = [];
    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.nextBombId = 1;
    this.nextItemId = 1;
    this.nextZoneId = 1;

    const size = MapGen.getMapSize(count);
    this.cols = size.cols;
    this.rows = size.rows;

    const arena = MapGen.generateArena(this.cols, this.rows, count, this.config, this.rng, this.effectiveMap, this.roundMutator);
    this.grid = arena.grid;
    this.hiddenItems = arena.hiddenItems;
    this.suddenDeathQueue = arena.suddenDeathQueue;

    const baseBombs = this.config.preset === 'random' ? presetDef.startBombs : (this.config.startBombs || presetDef.startBombs || 1);
    const baseRange = this.config.preset === 'random' ? presetDef.startRange : (this.config.startRange || presetDef.startRange || 1);
    const baseSpeed = this.config.preset === 'random' ? presetDef.startSpeed : (this.config.startSpeed || presetDef.startSpeed || 1);

    const startBombs = Math.max(1, Math.min(BM.MAX_BOMBS, baseBombs + (this.roundMutator === 'extra_bombs' ? 2 : 0)));
    const startRange = Math.max(1, Math.min(BM.MAX_RANGE, baseRange + (this.roundMutator === 'long_blast' ? 2 : 0)));
    const startSpeed = Math.max(1, Math.min(BM.MAX_SPEED, baseSpeed + (this.roundMutator === 'hyper_speed' ? 1 : 0)));
    const startShield = !!(presetDef.startShield || this.roundMutator === 'shield_start');

    this.roundStartBombs = startBombs;
    this.roundStartRange = startRange;
    this.roundStartSpeed = startSpeed;

    this.players = [];
    for (let i = 0; i < count; i++) {
      const r = this.roster ? this.roster[i] : null;
      const colorIndex = r ? (r.colorIndex % PLAYER_PALETTES.length) : (i % PLAYER_PALETTES.length);
      const sp = arena.spawns[i];
      const isBot = r ? !!r.isBot : (!this.networkMode && i !== this.localPlayerId);
      const isRemote = r ? !!r.isRemote : (this.networkMode && i !== this.localPlayerId);
      const disconnected = !!(r && r.disconnected);
      const pid = r ? r.id : i;
      this.ensureStat(pid);

      this.players.push({
        id: pid, slot: i,
        name: r ? r.name : (i === this.localPlayerId ? `J${i + 1} (Vous)` : (isBot ? `CPU ${i + 1}` : `J${i + 1}`)),
        colorIndex, isBot, isRemote, disconnected,
        x: sp.x + 0.5, y: sp.y + 0.5, targetX: sp.x + 0.5, targetY: sp.y + 0.5,
        dir: sp.y < this.rows / 2 ? 1 : 0,
        alive: !disconnected, revenge: false, revengeUsed: false, revengeCooldown: 0, revengeMaxCd: 2.6,
        invulnTimer: 0, stunTimer: 0, animTime: 0, moving: false,
        maxBombs: startBombs, fire: startRange, speedLevel: startSpeed,
        shield: startShield, remoteCharges: 0, napalmCharges: 0,
        curses: [], curseTransferCd: 0, autoBombCd: 0,
        iceVx: 0, iceVy: 0, iceSlide: 0,
        emote: '', emoteTimer: 0,
        prevA: false, prevB: false,
        aiDecisionTimer: 0, aiGoal: null, aiWantBomb: false
      });
    }

    this.bannerTimer = 0;
    this.localBannerTimer = 0;
    this._lastSnapSeq = 0;
    this._lastSentGrid = null;
    this._lastSentItemsSig = '';
    this._lastSentScoresSig = '';
    this._lastSentBannerActive = false;
    this._sentDeadIds.clear();
    this._hadNonEmpty = { bo: false, tb: false, ad: false, fl: false, ft: false, sz: false, fb: false, cb: false };
    this._snapCounter = 0;
    this.emitEvent('round_start', {
      round: this.roundNumber, seed,
      map: this.effectiveMap, preset: this.effectivePreset, mutator: this.roundMutator,
      cols: this.cols, rows: this.rows,
      startBombs: this.roundStartBombs, startRange: this.roundStartRange, startSpeed: this.roundStartSpeed,
      timeLimit: this.roundTimeLimit,
      randomMap: this.config.mapType === 'random_pick',
      randomPreset: this.config.preset === 'random',
      randomMutator: this.config.enableMutators !== false
    });
  }

  requestSkipIntro() {
    if (this.phase === 'intro' && !this.networkMode) {
      this.skipIntroRequested = true;
    }
  }

  setRemoteInput(playerId, packet) {
    const clean = {
      dx: Math.max(-1, Math.min(1, Number(packet.dx) || 0)),
      dy: Math.max(-1, Math.min(1, Number(packet.dy) || 0)),
      lastAxis: packet.lastAxis === 'y' ? 'y' : 'x',
      btnA: !!packet.btnA,
      btnB: !!packet.btnB
    };
    let entry = this.remoteInputState.get(playerId);
    if (!entry) {
      entry = { current: emptyInput(), latched: { btnA: false, btnB: false } };
      this.remoteInputState.set(playerId, entry);
    }
    if (clean.btnA && !entry.current.btnA) entry.latched.btnA = true;
    if (clean.btnB && !entry.current.btnB) entry.latched.btnB = true;
    entry.current = clean;
  }

  consumeRemoteInput(playerId) {
    const entry = this.remoteInputState.get(playerId);
    if (!entry) return emptyInput();
    const out = {
      ...entry.current,
      btnA: entry.current.btnA || entry.latched.btnA,
      btnB: entry.current.btnB || entry.latched.btnB
    };
    entry.latched.btnA = false;
    entry.latched.btnB = false;
    return out;
  }

  hasCurse(p, type) {
    return !!(p && Array.isArray(p.curses) && p.curses.some((c) => c.type === type && c.timer > 0));
  }

  addCurse(p, type, duration = 8.0) {
    if (!p || !CURSE_DEFS[type]) return;
    if (!Array.isArray(p.curses)) p.curses = [];
    const existing = p.curses.find((c) => c.type === type);
    if (existing) {
      existing.timer = Math.max(existing.timer, duration);
    } else {
      p.curses.push({ type, timer: duration });
      if (type === 'auto') p.autoBombCd = 0.85;
    }
  }

  getPlayerSpeed(p) {
    if (!p) return 3.4;
    const lvl = Math.max(1, Math.min(BM.MAX_SPEED, p.speedLevel || 1));
    let spd = 3.4 + (lvl - 1) * 0.45;
    // Malédictions cumulables : Hyper Turbo est BEAUCOUP plus rapide (~9.0+), Lenteur coupe fort (~1.45)
    if (this.hasCurse(p, 'turbo')) spd = Math.min(10.2, Math.max(8.8, spd * 2.25));
    if (this.hasCurse(p, 'slow')) spd = Math.max(1.35, spd * 0.42);
    return spd;
  }

  getEffectiveRange(p) {
    return this.hasCurse(p, 'micro') ? 1 : p.fire;
  }

  // Zones de smoke temporaires (mutateur smoke_zones)
  updateSmokeZones(dt) {
    for (let i = this.smokeZones.length - 1; i >= 0; i--) {
      this.smokeZones[i].life -= dt;
      if (this.smokeZones[i].life <= 0) this.smokeZones.splice(i, 1);
    }
    if (this.roundMutator !== 'smoke_zones' || this.hurryTriggered) return;
    this.smokeSpawnTimer -= dt;
    if (this.smokeSpawnTimer <= 0 && this.smokeZones.length < 4) {
      const margin = 2.2;
      const sx = margin + this.rng() * Math.max(1, this.cols - margin * 2);
      const sy = margin + this.rng() * Math.max(1, this.rows - margin * 2);
      // Taille variable : petit nuage tactique (1.9) à gros banc de brouillard (3.6)
      const radius = +(1.9 + this.rng() * 1.7).toFixed(2);
      const maxLife = +(7.5 + this.rng() * 4.5).toFixed(1);
      this.smokeZones.push({ id: this.nextZoneId++, x: +sx.toFixed(2), y: +sy.toFixed(2), radius, life: maxLife, maxLife });
      this.smokeSpawnTimer = 4.2 + this.rng() * 3.5;
    }
  }

  // Scaling dynamique des fantômes :
  // - Buff quand il y a peu de joueurs (petites parties <= 6j)
  // - Nerf progressif à mesure que le nombre de fantômes actifs augmente
  // - Progression légère au fil de la manche
  getGhostStats() {
    const total = Math.max(30, this.roundTimeLimit || this.config.timeLimit || 105);
    const elapsedFrac = Math.max(0, Math.min(1, 1 - (this.timeRemaining / total)));

    const totalPlayers = Math.max(2, this.players.length || this.config.playerCount || 4);
    const ghostCount = Math.max(1, this.players.filter((p) => !p.alive && p.revenge).length);

    // Buff petites parties : 1.0 à <=4 joueurs, 0.5 à 6 joueurs, 0.0 à >=8 joueurs
    const smallLobbyBuff = Math.max(0, Math.min(1, (8 - totalPlayers) / 4));
    // Nerf de foule : 0 pour 1 fantôme, puis augmente à chaque fantôme supplémentaire
    const extraGhosts = Math.max(0, ghostCount - 1);
    const crowdCdMult = Math.min(2.8, 1 + extraGhosts * 0.22);

    const baseCd = 4.8 - elapsedFrac * 2.1;
    const cooldown = +Math.max(1.8, Math.min(12.0, baseCd * (1 - 0.28 * smallLobbyBuff) * crowdCdMult)).toFixed(2);

    const baseDrop = 0.86 - elapsedFrac * 0.28;
    const dropDuration = +Math.max(0.45, Math.min(1.25, baseDrop * (1 - 0.18 * smallLobbyBuff) + Math.min(0.45, extraGhosts * 0.055))).toFixed(2);

    const baseFuse = 1.55 - elapsedFrac * 0.55;
    const fuse = +Math.max(0.85, Math.min(1.95, baseFuse * (1 - 0.15 * smallLobbyBuff) + Math.min(0.55, extraGhosts * 0.065))).toFixed(2);

    const speed = +Math.max(3.8, Math.min(7.0, 5.5 + 1.3 * smallLobbyBuff - Math.min(1.8, extraGhosts * 0.20))).toFixed(2);

    let range = elapsedFrac < 0.35 ? 1 : (elapsedFrac < 0.80 ? 2 : 3);
    if (smallLobbyBuff >= 0.5 && ghostCount <= 2) range = Math.min(3, range + 1);
    if (ghostCount >= 6) range = Math.max(1, range - 1);
    if (ghostCount >= 12) range = 1;

    return { cooldown, dropDuration, fuse, range, speed, elapsedFrac, ghostCount };
  }

  getHurryThreshold() {
    const totalT = this.roundTimeLimit || this.config.timeLimit || 120;
    return Math.min(35, totalT * 0.35);
  }

  isTileSolidForWalk(tx, ty, player) {
    if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) return true;
    const cell = this.grid[ty][tx];
    if (cell === TILE_HARD || cell === TILE_SOFT || cell === TILE_PRESSURE) return true;
    for (const b of this.bombs) {
      if (b.tx === tx && b.ty === ty) {
        if (b.passThroughPlayers && b.passThroughPlayers.has(player.id)) continue;
        return true;
      }
    }
    return false;
  }

  getBombAt(tx, ty) {
    for (const b of this.bombs) if (b.tx === tx && b.ty === ty) return b;
    return null;
  }

  countActiveBombs(playerId) {
    let c = 0;
    for (const b of this.bombs) if (b.ownerId === playerId) c++;
    return c;
  }

  hasRemoteBombsOut(playerId) {
    return this.bombs.some((b) => b.ownerId === playerId && b.isRemote);
  }

  step(localInput) {
    if (this.networkMode && !this.isHost) {
      this.stepGuestVisuals(FIXED_DT);
      return;
    }
    this.tick++;

    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - FIXED_DT);
    if (this.localBannerTimer > 0) this.localBannerTimer = Math.max(0, this.localBannerTimer - FIXED_DT);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - FIXED_DT);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - FIXED_DT * 2.6);
    this.updateKillFeed(FIXED_DT);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - FIXED_DT);
      this.updateParticles(FIXED_DT * 0.25);
      return;
    }

    if (this.phase === 'menu' || this.phase === 'match_over' || this.phase === 'countdown') {
      this.updateParticles(FIXED_DT);
      this.updateConfetti(FIXED_DT);
      return;
    }

    if (this.phase === 'intro') {
      if (this.skipIntroRequested) {
        this.skipIntroRequested = false;
        this.phase = 'playing';
        this.showBanner('GO !', '', 0.6);
        return;
      }
      this.phaseTimer -= FIXED_DT;
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
        this.showBanner('GO !', '', 0.65);
      }
      return;
    }

    if (this.phase === 'round_over') {
      this.phaseTimer -= FIXED_DT;
      Combat.updateFlames(this, FIXED_DT);
      Combat.updateFireTrails(this, FIXED_DT);
      Combat.updateCrumblingBlocks(this, FIXED_DT);
      this.updateSmokeZones(FIXED_DT);
      this.updateParticles(FIXED_DT);
      this.updateConfetti(FIXED_DT);
      this.updateFloatingTexts(FIXED_DT);
      if (this.phaseTimer <= 0) {
        const maxScore = Math.max(...this.scores);
        if (maxScore >= this.config.setsToWin) {
          this.phase = 'match_over';
          const winnerIdx = this.scores.indexOf(maxScore);
          this.emitEvent('match_end', { winnerId: this.players[winnerIdx].id, winnerIdx, scores: [...this.scores] });
          if (typeof this.onMatchEnd === 'function') this.onMatchEnd(winnerIdx);
        } else {
          this.roundNumber++;
          this.startRound();
        }
      }
      return;
    }

    this.timeRemaining = Math.max(0, this.timeRemaining - FIXED_DT);
    const hurryThreshold = this.getHurryThreshold();
    if (!this.hurryWarningTriggered && !this.hurryTriggered && this.timeRemaining <= hurryThreshold + 5) {
      this.hurryWarningTriggered = true;
      sfx.playBounce();
      this.showBanner('ZONE DANS 5s', 'Rejoignez le centre', 1.8);
      this.pushKillFeed('⚠️ Fermeture dans 5 s', '#fbbf24');
    }
    if (!this.hurryTriggered && this.timeRemaining <= hurryThreshold) {
      this.hurryTriggered = true;
      sfx.playHurry();
      this.showBanner('FERMETURE DE LA ZONE', 'Effondrement des blocs', 2.0);
      this.pushKillFeed('🚨 Fermeture de la zone', '#f43f5e');
      for (const p of this.players) if (p.revenge) p.revenge = false;
      Combat.triggerZoneCrumble(this);
      this.suddenDeathTimer = 1.05;
    }

    Combat.updateCrumblingBlocks(this, FIXED_DT);
    if (this.hurryTriggered) Combat.updateSuddenDeath(this, FIXED_DT);
    else if (this.config.enableAirdrops) Combat.updateAirdrops(this, FIXED_DT);

    for (const [kid, rec] of this.multiKillMap.entries()) {
      rec.timer -= FIXED_DT;
      if (rec.timer <= 0) this.multiKillMap.delete(kid);
    }

    for (const p of this.players) {
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - FIXED_DT);
        if (p.emoteTimer <= 0) p.emote = '';
      }
      if (p.disconnected || (!p.alive && !p.revenge)) continue;

      let inp;
      if (p.id === this.localPlayerId && !p.isBot) inp = localInput;
      else if (p.isRemote) inp = this.consumeRemoteInput(p.id);
      else inp = p.revenge ? BombermanAI.computeRevengeInput(this, p) : BombermanAI.computeInput(this, p);

      if (p.revenge) PlayerPhysics.updateRevengePlayer(this, p, inp, FIXED_DT);
      else PlayerPhysics.updateAlivePlayer(this, p, inp, FIXED_DT);
    }

    PlayerPhysics.updateCurseTransfers(this);
    Combat.updateThrownBombs(this, FIXED_DT);
    Combat.updateBombs(this, FIXED_DT);
    Combat.updateFlames(this, FIXED_DT);
    Combat.updateFireTrails(this, FIXED_DT);
    this.updateSmokeZones(FIXED_DT);
    this.updateScorches(FIXED_DT);
    this.updateItems(FIXED_DT);
    this.updateParticles(FIXED_DT);
    this.updateFloatingTexts(FIXED_DT);

    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length <= 1) {
      for (const p of this.players) p.revenge = false;
      if (!this.winDelayTimer) {
        this.winDelayTimer = 0.85;
      } else {
        this.winDelayTimer -= FIXED_DT;
        if (this.winDelayTimer <= 0) {
          this.winDelayTimer = 0;
          const survivors = this.players.filter((p) => p.alive);
          let winner = null;
          if (survivors.length >= 1) {
            winner = survivors[0];
          } else if (this.lastDeathCandidates.length > 0) {
            let maxDist = -Infinity;
            for (const c of this.lastDeathCandidates) if (c.dist > maxDist) maxDist = c.dist;
            const farthest = this.lastDeathCandidates.filter((c) => Math.abs(c.dist - maxDist) <= 1e-12);
            winner = farthest.length === 1 ? farthest[0].player : null;
          }
          this.finishRound(winner);
        }
      }
    } else {
      this.winDelayTimer = 0;
    }
  }

  stepGuestVisuals(dt) {
    this.tick++;
    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    if (this.localBannerTimer > 0) this.localBannerTimer = Math.max(0, this.localBannerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.6);
    if (this.hitstopTimer > 0) this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    if (this.phase === 'playing') this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    // Extrapolation légère + lissage adaptatif : fluide même sur mauvaise connexion / 4G instable
    const sinceSnap = this._lastSnapAtMs > 0 ? Math.min(0.14, (performance.now() - this._lastSnapAtMs) * 0.001) : 0;
    const lerp = 1 - Math.exp(-dt * 18);
    for (const p of this.players) {
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - dt);
        if (p.emoteTimer <= 0) p.emote = '';
      }
      if (!p.alive && !p.revenge) continue;

      let goalX = p.targetX;
      let goalY = p.targetY;
      if (p.moving && sinceSnap > 0 && (p.netVx || p.netVy)) {
        const predX = p.targetX + (p.netVx || 0) * sinceSnap;
        const predY = p.targetY + (p.netVy || 0) * sinceSnap;
        if (p.revenge) {
          goalX = Math.max(1.5, Math.min(this.cols - 1.5, predX));
          goalY = Math.max(1.5, Math.min(this.rows - 1.5, predY));
        } else {
          const ptx = Math.floor(predX);
          const pty = Math.floor(predY);
          if (!this.isTileSolidForWalk(ptx, pty, p)) {
            goalX = predX;
            goalY = predY;
          }
        }
      }

      if (Math.hypot(goalX - p.x, goalY - p.y) > 2.1) { p.x = goalX; p.y = goalY; }
      else { p.x += (goalX - p.x) * lerp; p.y += (goalY - p.y) * lerp; }
      if (p.moving) p.animTime += dt * (this.getPlayerSpeed(p) * 2.1);
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      if (p.revenge && p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);
    }

    for (const b of this.bombs) b.fuse = Math.max(0.05, b.fuse - dt);
    for (const tb of this.thrownBombs) {
      const dur = tb.dropDuration || this.getGhostStats().dropDuration || 0.75;
      tb.progress = Math.min(1, tb.progress + dt / dur);
    }
    for (const ad of this.airdrops) ad.progress = Math.min(1, ad.progress + dt / 1.1);
    for (let i = this.flames.length - 1; i >= 0; i--) {
      this.flames[i].timer -= dt;
      if (this.flames[i].timer <= 0) this.flames.splice(i, 1);
    }
    for (let i = this.fireTrails.length - 1; i >= 0; i--) {
      this.fireTrails[i].timer -= dt;
      if (this.fireTrails[i].timer <= 0) this.fireTrails.splice(i, 1);
    }
    for (let i = this.smokeZones.length - 1; i >= 0; i--) {
      this.smokeZones[i].life -= dt;
      if (this.smokeZones[i].life <= 0) this.smokeZones.splice(i, 1);
    }
    for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
      this.fallingBlocks[i].progress = Math.min(1, this.fallingBlocks[i].progress + dt / 0.22);
    }
    for (let i = this.crumblingBlocks.length - 1; i >= 0; i--) {
      this.crumblingBlocks[i].progress += dt / 0.34;
      if (this.crumblingBlocks[i].progress >= 1) this.crumblingBlocks.splice(i, 1);
    }

    this.updateScorches(dt);
    this.updateKillFeed(dt);
    this.updateItems(dt);
    this.updateParticles(dt);
    this.updateConfetti(dt);
    this.updateFloatingTexts(dt);
  }

  finishRound(winner) {
    this.phase = 'round_over';
    this.phaseTimer = 2.8;
    this.roundWinnerId = winner ? winner.id : null;
    if (winner) {
      this.scores[winner.slot]++;
      this.ensureStat(winner.id).roundsWon++;
      sfx.playWin();
      this.spawnConfetti(winner.x, winner.y);
      this.showBanner(`${winner.name} GAGNE`, `Trophées : ${this.scores[winner.slot]} / ${this.config.setsToWin}`, 2.6);
      this.emitEvent('round_end', { winnerId: winner.id, draw: false, scores: [...this.scores] });
    } else {
      this.showBanner('ÉGALITÉ PARFAITE', 'Même tick et même distance !', 2.6);
      this.emitEvent('round_end', { winnerId: null, draw: true, scores: [...this.scores] });
    }
  }

  addScorch(tx, ty) {
    const existing = this.scorches.find((s) => s.tx === tx && s.ty === ty);
    if (existing) { existing.life = existing.maxLife; return; }
    this.scorches.push({ tx, ty, life: 4.5, maxLife: 4.5 });
    if (this.scorches.length > 40) this.scorches.shift();
  }

  updateScorches(dt) {
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      this.scorches[i].life -= dt;
      if (this.scorches[i].life <= 0) this.scorches.splice(i, 1);
    }
  }

  updateItems(dt) {
    for (const it of this.items) {
      if (it.graceTimer > 0) it.graceTimer = Math.max(0, it.graceTimer - dt);
      it.anim += dt * 4;
    }
  }

  spawnBurst(x, y, color, count, fromRemote = false) {
    // Les particules décoratives ne sont plus relayées sur le réseau (économise énormément de bande passante) :
    // les invités les génèrent localement lors des destructions de blocs / explosions !
    const maxCount = Math.min(count, 14);
    for (let i = 0; i < maxCount; i++) {
      if (this.particles.length >= 120) this.particles.shift();
      const ang = this.rng() * Math.PI * 2;
      const spd = 1.2 + this.rng() * 3.4;
      this.particles.push({
        x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        color, size: 0.1 + this.rng() * 0.1, life: 0.22 + this.rng() * 0.22, maxLife: 0.44
      });
    }
  }

  spawnConfetti(x, y, fromRemote = false) {
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['cf', +x.toFixed(2), +y.toFixed(2)]);
    }
    const colors = ['#fbbf24', '#38bdf8', '#f472b6', '#4ade80', '#ef4444', '#a855f7'];
    for (let i = 0; i < 42; i++) {
      const ang = this.rng() * Math.PI * 2;
      const spd = 1.8 + this.rng() * 5.2;
      this.confetti.push({
        x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 2.2,
        rot: this.rng() * 6.28, vrot: (this.rng() - 0.5) * 14,
        color: colors[i % colors.length], life: 1.6 + this.rng() * 0.9, maxLife: 2.5
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
  }

  updateConfetti(dt) {
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 6.2 * dt; c.rot += c.vrot * dt; c.life -= dt;
      if (c.life <= 0) this.confetti.splice(i, 1);
    }
  }

  updateKillFeed(dt) {
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].timer -= dt;
      if (this.killFeed[i].timer <= 0) this.killFeed.splice(i, 1);
    }
  }

  addFloatingText(x, y, text, color, fromRemote = false) {
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['ft', +x.toFixed(2), +y.toFixed(2), text, color]);
    }
    if (this.floatingTexts.length >= 8) this.floatingTexts.shift();
    this.floatingTexts.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  updateFloatingTexts(dt) {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= dt * 0.9; ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  computeAwards() {
    const awards = [];
    const entries = this.players.map((p) => ({ p, s: this.ensureStat(p.id) }));
    const pickTop = (field, minVal, badge) => {
      let best = null;
      for (const e of entries) {
        if (e.s[field] >= minVal && (!best || e.s[field] > best.s[field])) best = e;
      }
      if (best) awards.push({ playerId: best.p.id, name: best.p.name, badge, value: best.s[field] });
    };
    pickTop('kills', 1, '⚔️ Chasseur');
    pickTop('bombsPlaced', 3, '🔥 Pyromane');
    pickTop('itemsPicked', 2, '💎 Pilleur');
    pickTop('selfKills', 1, '💀 Kamikaze');
    pickTop('revengeKills', 1, '👻 Vengeur');
    return awards;
  }

  _encodeGridRLE() {
    const total = this.rows * this.cols;
    let out = '';
    let i = 0;
    while (i < total) {
      const y = Math.floor(i / this.cols);
      const x = i - y * this.cols;
      const v = this.grid[y][x];
      let run = 1;
      while (i + run < total) {
        const ny = Math.floor((i + run) / this.cols);
        const nx = (i + run) - ny * this.cols;
        if (this.grid[ny][nx] !== v) break;
        run++;
      }
      if (run >= 3) out += `${v}(${run})`;
      else if (run === 2) out += `${v}${v}`;
      else out += `${v}`;
      i += run;
    }
    return out;
  }

  _decodeGridRLE(rle) {
    const total = this.rows * this.cols;
    let idx = 0;
    let pos = 0;
    while (pos < rle.length && idx < total) {
      const v = rle.charCodeAt(pos++) - 48;
      if (v < 0 || v > 9) break;
      let run = 1;
      if (rle[pos] === '(') {
        const close = rle.indexOf(')', pos + 1);
        if (close === -1) break;
        run = parseInt(rle.slice(pos + 1, close), 10) || 1;
        pos = close + 1;
      }
      const end = Math.min(total, idx + run);
      while (idx < end) {
        const y = Math.floor(idx / this.cols);
        const x = idx - y * this.cols;
        this.grid[y][x] = v;
        idx++;
      }
    }
  }

  encodeCompactSnapshot(events = [], forceFull = false) {
    const ITEM_KEYS = Object.keys(ITEM_DEFS);
    const FLAME_COLORS = ['orange', 'napalm', 'revenge', 'nuke'];

    const totalCells = this.rows * this.cols;
    const isFull = !!forceFull || !this._lastSentGrid || this._lastSentGrid.length !== totalCells || (this._snapCounter % 45 === 0);
    this._snapCounter++;
    const seq = ++this._snapSeq;

    const snap = {
      type: 'st',
      q: seq,
      t: this.tick,
      ph: this.phase,
      rn: this.roundNumber,
      tr: Math.round(this.timeRemaining * 10) / 10
    };

    if (this.phase !== 'playing') snap.pt = +this.phaseTimer.toFixed(2);
    if (this.hurryTriggered) snap.hu = 1;
    if (this.roundWinnerId !== null) snap.rw = this.roundWinnerId;
    if (this.shakeTimer > 0) snap.sh = +this.shakeAmp.toFixed(1);

    // Métadonnées statiques de manche : envoyées uniquement sur les keyframes !
    if (isFull) {
      snap.f = 1;
      snap.tl = this.roundTimeLimit || this.config.timeLimit || 105;
      snap.em = this.effectiveMap;
      snap.mu = this.roundMutator;
      snap.ep = this.effectivePreset;
      snap.sb = this.roundStartBombs;
      snap.sr = this.roundStartRange;
      snap.ss = this.roundStartSpeed;
      snap.co = this.cols;
      snap.ro = this.rows;
    }

    // Scores : envoyés seulement s'ils ont changé ou sur keyframe
    const scoresSig = this.scores.join(',');
    if (isFull || scoresSig !== this._lastSentScoresSig) {
      snap.sc = this.scores;
      this._lastSentScoresSig = scoresSig;
    }

    // Bannière globale : envoyée uniquement si active ou tout juste expirée
    if (this.bannerTimer > 0) {
      snap.bt = this.bannerText;
      if (this.bannerSub) snap.bs = this.bannerSub;
      snap.bm = Math.round(this.bannerTimer * 10) / 10;
      this._lastSentBannerActive = true;
    } else if (this._lastSentBannerActive) {
      snap.bm = 0;
      this._lastSentBannerActive = false;
    }

    // Grille : RLE complet sur keyframe, sinon DELTA uniquement des cases modifiées (0 octet si inchangée !)
    if (isFull) {
      snap.gr = this._encodeGridRLE();
      if (!this._lastSentGrid || this._lastSentGrid.length !== totalCells) {
        this._lastSentGrid = new Uint8Array(totalCells);
      }
      for (let y = 0; y < this.rows; y++) {
        const off = y * this.cols;
        for (let x = 0; x < this.cols; x++) this._lastSentGrid[off + x] = this.grid[y][x];
      }
    } else {
      const gd = [];
      for (let y = 0; y < this.rows; y++) {
        const off = y * this.cols;
        for (let x = 0; x < this.cols; x++) {
          const val = this.grid[y][x];
          if (this._lastSentGrid[off + x] !== val) {
            this._lastSentGrid[off + x] = val;
            gd.push(off + x, val);
          }
        }
      }
      if (gd.length > 0) snap.gd = gd;
    }

    // Items : envoyés seulement si la liste a changé ou sur keyframe
    const itemsSig = this.items.map((it) => it.id).join(',');
    if (isFull || itemsSig !== this._lastSentItemsSig) {
      snap.it = this.items.map((it) => [it.id, it.tx, it.ty, Math.max(0, ITEM_KEYS.indexOf(it.type))]);
      this._lastSentItemsSig = itemsSig;
    }

    // Joueurs : bitmask compact + coordonnées quantifiées + omission des morts définitifs sur les deltas
    const plOut = [];
    for (const p of this.players) {
      const isPermDead = !p.alive && !p.revenge;
      if (!isFull && isPermDead && this._sentDeadIds.has(p.id)) continue;
      if (isPermDead) this._sentDeadIds.add(p.id);
      else this._sentDeadIds.delete(p.id);

      const flags =
        (p.alive ? 1 : 0) |
        (p.moving ? 2 : 0) |
        (p.shield ? 4 : 0) |
        (p.revenge ? 8 : 0) |
        (p.disconnected ? 16 : 0);

      const row = [
        p.id,
        Math.round(p.x * 50),
        Math.round(p.y * 50),
        p.dir,
        flags,
        p.maxBombs,
        p.fire,
        p.speedLevel || 1
      ];

      const hasExtra =
        p.invulnTimer > 0.02 ||
        p.stunTimer > 0.02 ||
        (p.remoteCharges || 0) > 0 ||
        (p.napalmCharges || 0) > 0 ||
        (p.revenge && (p.revengeCooldown || 0) > 0.02) ||
        (p.curses && p.curses.length > 0);

      if (hasExtra) {
        row.push([
          Math.round((p.invulnTimer || 0) * 20),
          Math.round((p.stunTimer || 0) * 20),
          p.remoteCharges || 0,
          p.napalmCharges || 0,
          p.revenge ? Math.round((p.revengeCooldown || 0) * 10) : 0,
          (p.curses && p.curses.length > 0) ? p.curses.map((c) => `${c.type}:${c.timer.toFixed(1)}`).join(',') : ''
        ]);
      }
      plOut.push(row);
    }
    if (plOut.length > 0) snap.pl = plOut;

    // Entités dynamiques : omises si vides (0 octet), `0` envoyé une seule fois pour vider côté invité
    const packList = (key, arr, mapper) => {
      if (arr.length > 0) {
        snap[key] = arr.map(mapper);
        this._hadNonEmpty[key] = true;
      } else if (this._hadNonEmpty[key] || isFull) {
        if (this._hadNonEmpty[key]) snap[key] = 0;
        this._hadNonEmpty[key] = false;
      }
    };

    packList('bo', this.bombs, (b) => [
      b.id, b.ownerId, b.tx, b.ty, Math.round(b.fuse * 20), b.range,
      (b.isRemote ? 1 : 0) | (b.isRevenge ? 2 : 0) | (b.isNapalm ? 4 : 0)
    ]);
    packList('tb', this.thrownBombs, (tb) => [tb.id, tb.ownerId, tb.tx, tb.ty, Math.round(tb.progress * 100), tb.range || 1]);
    packList('ad', this.airdrops, (ad) => [ad.id, ad.tx, ad.ty, Math.round(ad.progress * 100), Math.max(0, ITEM_KEYS.indexOf(ad.itemType))]);
    packList('fl', this.flames, (f) => [f.tx, f.ty, Math.max(0, FLAME_COLORS.indexOf(f.color)), Math.round(f.timer * 100)]);
    packList('ft', this.fireTrails, (tr) => [tr.tx, tr.ty, Math.round(tr.timer * 10)]);
    packList('sz', this.smokeZones, (z) => [z.id, Math.round(z.x * 20), Math.round(z.y * 20), Math.round(z.radius * 20), Math.round(z.life * 10), Math.round(z.maxLife * 10)]);
    packList('fb', this.fallingBlocks, (fb) => [fb.x, fb.y, Math.round(fb.progress * 100)]);
    const activeCrumbles = this.crumblingBlocks.filter((cb) => cb.started);
    packList('cb', activeCrumbles, (cb) => [cb.x, cb.y, cb.kind, Math.round(cb.progress * 100)]);

    // Déduplication des SFX identiques dans le même snapshot (ex: 4 bombes qui explosent au même tick)
    if (events.length > 0) {
      const seenSfx = new Set();
      const cleanEv = [];
      for (const ev of events) {
        if (!Array.isArray(ev)) continue;
        if (ev[0] === 'sfx') {
          const k = `${ev[1]}:${ev[2] ? 1 : 0}`;
          if (seenSfx.has(k)) continue;
          seenSfx.add(k);
        }
        cleanEv.push(ev);
      }
      if (cleanEv.length > 0) snap.ev = cleanEv;
    }

    return snap;
  }

  applyCompactSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    // Ignorer tout paquet obsolète / arrivé dans le désordre
    if (typeof snap.q === 'number') {
      if (snap.q <= this._lastSnapSeq && !(snap.f && snap.rn !== this.roundNumber)) return;
      this._lastSnapSeq = snap.q;
    }

    const nowMs = performance.now();
    const snapDt = this._lastSnapAtMs > 0 ? Math.max(0.03, Math.min(0.25, (nowMs - this._lastSnapAtMs) * 0.001)) : 0.05;
    this._lastSnapAtMs = nowMs;

    const ITEM_KEYS = Object.keys(ITEM_DEFS);
    const FLAME_COLORS = ['orange', 'napalm', 'revenge', 'nuke'];

    const prevRound = this.roundNumber;
    const prevPhase = this.phase;
    this.tick = snap.t | 0;
    this.phase = typeof snap.ph === 'string' ? snap.ph : this.phase;
    if (snap.pt !== undefined) this.phaseTimer = Number(snap.pt) || 0;
    this.roundNumber = snap.rn | 0 || 1;
    this.timeRemaining = Number(snap.tr) || 0;
    if (snap.tl) this.roundTimeLimit = Number(snap.tl);
    this.hurryTriggered = !!snap.hu;
    if (typeof snap.em === 'string') this.effectiveMap = snap.em;
    if (typeof snap.mu === 'string') this.roundMutator = snap.mu;
    if (typeof snap.ep === 'string') this.effectivePreset = snap.ep;
    if (snap.sb) this.roundStartBombs = snap.sb;
    if (snap.sr) this.roundStartRange = snap.sr;
    if (snap.ss) this.roundStartSpeed = snap.ss;
    if (snap.co && snap.ro && (snap.co !== this.cols || snap.ro !== this.rows)) {
      this.cols = snap.co;
      this.rows = snap.ro;
      this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(TILE_EMPTY));
    }
    this.roundWinnerId = snap.rw !== undefined ? snap.rw : null;
    if (Array.isArray(snap.sc)) this.scores = snap.sc.slice();

    // Nouvelle manche en intro côté invité -> déclencher la roulette !
    if (this.phase === 'intro' && (this.roundNumber !== prevRound || prevPhase !== 'intro')) {
      this.localBannerTimer = 0;
      this.emitEvent('round_start', {
        round: this.roundNumber,
        map: this.effectiveMap,
        preset: this.effectivePreset,
        mutator: this.roundMutator,
        cols: snap.co || this.cols,
        rows: snap.ro || this.rows,
        startBombs: this.roundStartBombs,
        startRange: this.roundStartRange,
        startSpeed: this.roundStartSpeed,
        timeLimit: this.roundTimeLimit,
        randomMap: this.config.mapType === 'random_pick',
        randomPreset: this.config.preset === 'random',
        randomMutator: this.config.enableMutators !== false,
        durationMs: Math.max(2400, Math.round(this.phaseTimer * 1000))
      });
    }

    if (snap.bm !== undefined) {
      if (snap.bm > 0) {
        this.bannerText = snap.bt || '';
        this.bannerSub = snap.bs || '';
        this.bannerTimer = Number(snap.bm) || 0;
      } else if (this.phase !== 'countdown') {
        this.bannerTimer = 0;
      }
    }

    if (snap.sh > 0 && this.shakeTimer <= 0.02) { this.shakeTimer = 0.12; this.shakeAmp = Number(snap.sh) || 2; }

    // Grille RLE (keyframe) ou Delta (cases modifiées uniquement) + particules locales sur destruction
    if (typeof snap.gr === 'string') {
      this._decodeGridRLE(snap.gr);
    } else if (typeof snap.g === 'string' && snap.g.length === this.rows * this.cols) {
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) this.grid[y][x] = snap.g.charCodeAt(y * this.cols + x) - 48;
      }
    }
    if (Array.isArray(snap.gd)) {
      for (let i = 0; i + 1 < snap.gd.length; i += 2) {
        const flat = snap.gd[i];
        const val = snap.gd[i + 1];
        const y = Math.floor(flat / this.cols);
        const x = flat - y * this.cols;
        if (this.grid[y] && x >= 0 && x < this.cols) {
          const prev = this.grid[y][x];
          this.grid[y][x] = val;
          if (prev === TILE_SOFT && val === TILE_EMPTY) {
            this.spawnBurst(x + 0.5, y + 0.5, '#b45309', 6, true);
          }
        }
      }
    }

    // Sur keyframe (f=1) ou changement de manche, tout champ dynamique omis est garanti vide
    if (snap.f || this.roundNumber !== prevRound) {
      if (snap.bo === undefined) this.bombs = [];
      if (snap.tb === undefined) this.thrownBombs = [];
      if (snap.ad === undefined) this.airdrops = [];
      if (snap.fl === undefined) this.flames = [];
      if (snap.ft === undefined) this.fireTrails = [];
      if (snap.sz === undefined) this.smokeZones = [];
      if (snap.fb === undefined) this.fallingBlocks = [];
      if (snap.cb === undefined) this.crumblingBlocks = [];
      if (this.roundNumber !== prevRound) {
        this.scorches = [];
        this.particles = [];
        this.confetti = [];
        this.floatingTexts = [];
        this.killFeed = [];
      }
    }

    if (Array.isArray(snap.it)) {
      const animById = new Map(this.items.map((it) => [it.id, it.anim]));
      this.items = snap.it.map((arr) => ({
        id: arr[0], tx: arr[1], ty: arr[2],
        type: typeof arr[3] === 'number' ? (ITEM_KEYS[arr[3]] || 'bomb_up') : arr[3],
        graceTimer: 0, anim: animById.get(arr[0]) || 0
      }));
    }

    if (snap.bo === 0) this.bombs = [];
    else if (Array.isArray(snap.bo)) {
      const baseFuse = this.roundMutator === 'quick_fuse' ? 1.65 : 2.35;
      this.bombs = snap.bo.map((arr) => {
        const bf = arr[6] | 0;
        const isRemote = !!(bf & 1);
        const isRevenge = !!(bf & 2);
        const isNapalm = !!(bf & 4);
        return {
          id: arr[0], ownerId: arr[1], tx: arr[2], ty: arr[3],
          x: arr[2] + 0.5, y: arr[3] + 0.5,
          fuse: arr[4] / 20, maxFuse: isRemote ? 8.0 : baseFuse, range: arr[5],
          isRemote, isRevenge, isNapalm,
          passThroughPlayers: new Set()
        };
      });
    }

    if (snap.tb === 0) this.thrownBombs = [];
    else if (Array.isArray(snap.tb)) {
      const dur = this.getGhostStats().dropDuration;
      this.thrownBombs = snap.tb.map((arr) => ({
        id: arr[0], ownerId: arr[1], tx: arr[2], ty: arr[3],
        progress: arr[4] / 100, range: arr[5] || 1, dropDuration: dur
      }));
    }

    if (snap.ad === 0) this.airdrops = [];
    else if (Array.isArray(snap.ad)) {
      this.airdrops = snap.ad.map((arr) => ({
        id: arr[0], tx: arr[1], ty: arr[2], progress: arr[3] / 100,
        itemType: typeof arr[4] === 'number' ? (ITEM_KEYS[arr[4]] || 'bomb_up') : arr[4]
      }));
    }

    if (Array.isArray(snap.pl)) {
      const ghostMaxCd = this.getGhostStats().cooldown;
      for (const arr of snap.pl) {
        const p = this.players.find((pl) => pl.id === arr[0]);
        if (!p) continue;
        const nx = arr[1] / 50;
        const ny = arr[2] / 50;
        const flags = arr[4] | 0;
        const prevTx = p.targetX !== undefined ? p.targetX : nx;
        const prevTy = p.targetY !== undefined ? p.targetY : ny;
        const wasAlive = p.alive;
        const newAlive = !!(flags & 1);
        const newMoving = !!(flags & 2);

        // Vitesse estimée pour extrapolation douce (bornée à la vitesse max)
        if (newMoving && Math.hypot(nx - prevTx, ny - prevTy) < 1.8) {
          const maxV = Math.max(7.5, this.getPlayerSpeed(p) * 1.15);
          const vx = (nx - prevTx) / snapDt;
          const vy = (ny - prevTy) / snapDt;
          const mag = Math.hypot(vx, vy);
          if (mag > maxV && mag > 0) {
            p.netVx = (vx / mag) * maxV;
            p.netVy = (vy / mag) * maxV;
          } else {
            p.netVx = vx;
            p.netVy = vy;
          }
        } else {
          p.netVx = 0;
          p.netVy = 0;
        }

        p.targetX = nx;
        p.targetY = ny;
        if (Math.hypot(p.targetX - p.x, p.targetY - p.y) > 2.0) { p.x = p.targetX; p.y = p.targetY; }

        p.dir = arr[3];
        p.alive = newAlive;
        p.moving = newMoving;
        p.shield = !!(flags & 4);
        p.revenge = !!(flags & 8);
        p.disconnected = !!(flags & 16);
        p.maxBombs = arr[5];
        p.fire = arr[6];
        p.speedLevel = arr[7] || 1;

        if (wasAlive && !newAlive) {
          this.spawnBurst(nx, ny, PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length].body, 12, true);
        }

        const extra = arr[8];
        if (Array.isArray(extra)) {
          p.invulnTimer = (extra[0] || 0) / 20;
          p.stunTimer = (extra[1] || 0) / 20;
          p.remoteCharges = extra[2] || 0;
          p.napalmCharges = extra[3] || 0;
          p.revengeCooldown = (extra[4] || 0) / 10;
          const rawCurses = typeof extra[5] === 'string' && extra[5] ? extra[5].split(',') : [];
          p.curses = rawCurses.map((tok) => {
            const [tp, tm] = tok.split(':');
            return { type: tp, timer: parseFloat(tm) || 0 };
          }).filter((c) => CURSE_DEFS[c.type] && c.timer > 0);
        } else {
          p.invulnTimer = 0;
          p.stunTimer = 0;
          p.remoteCharges = 0;
          p.napalmCharges = 0;
          p.revengeCooldown = 0;
          p.curses = [];
        }
        p.revengeMaxCd = ghostMaxCd;
      }
    }

    if (snap.fl === 0) this.flames = [];
    else if (Array.isArray(snap.fl)) {
      const prevKeys = new Set(this.flames.map((f) => `${f.tx},${f.ty}`));
      this.flames = snap.fl.map((arr) => {
        const tx = arr[0];
        const ty = arr[1];
        const color = typeof arr[2] === 'number' ? (FLAME_COLORS[arr[2]] || 'orange') : arr[2];
        const timer = arr[3] / 100;
        this.addScorch(tx, ty);
        if (!prevKeys.has(`${tx},${ty}`) && this.particles.length < 95) {
          this.spawnBurst(tx + 0.5, ty + 0.5, color === 'nuke' ? '#a3e635' : (color === 'napalm' ? '#ff4d2e' : '#fb923c'), 3, true);
        }
        return { tx, ty, color, timer, maxTimer: 0.28 };
      });
    }

    if (snap.ft === 0) this.fireTrails = [];
    else if (Array.isArray(snap.ft)) {
      this.fireTrails = snap.ft.map((arr) => ({ tx: arr[0], ty: arr[1], timer: arr[2] / 10, maxTimer: 2.6 }));
    }

    if (snap.sz === 0) this.smokeZones = [];
    else if (Array.isArray(snap.sz)) {
      this.smokeZones = snap.sz.map((arr) => ({
        id: arr[0], x: arr[1] / 20, y: arr[2] / 20, radius: arr[3] / 20, life: arr[4] / 10, maxLife: arr[5] / 10
      }));
    }

    if (snap.fb === 0) this.fallingBlocks = [];
    else if (Array.isArray(snap.fb)) {
      this.fallingBlocks = snap.fb.map((arr) => ({ x: arr[0], y: arr[1], progress: arr[2] / 100 }));
    }

    if (snap.cb === 0) this.crumblingBlocks = [];
    else if (Array.isArray(snap.cb)) {
      this.crumblingBlocks = snap.cb.map((arr) => ({ x: arr[0], y: arr[1], kind: arr[2], delay: 0, started: true, progress: arr[3] / 100 }));
    }

    if (Array.isArray(snap.ev)) {
      for (const ev of snap.ev) {
        if (!Array.isArray(ev)) continue;
        if (ev[0] === 'sfx') sfx.playRemoteSfx(ev[1], ev[2]);
        else if (ev[0] === 'ft') this.addFloatingText(ev[1], ev[2], ev[3], ev[4], true);
        else if (ev[0] === 'fx') this.spawnBurst(ev[1], ev[2], ev[3], ev[4], true);
        else if (ev[0] === 'cf') this.spawnConfetti(ev[1], ev[2], true);
        else if (ev[0] === 'kf') this.pushKillFeed(ev[1], ev[2], true);
        else if (ev[0] === 'em') this.triggerEmote(ev[1], ev[2], true);
        else if (ev[0] === 'imp') this.triggerImpact(ev[1], ev[2], ev[3], true);
      }
    }
  }
}

const engine = new BombermanEngine();
