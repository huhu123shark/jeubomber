'use strict';

// =========================================================================
// MOTEUR DE JEU BOMBERMAN (SIMULATION DÉTERMINISTE 60 HZ + SYNC MULTI)
// =========================================================================

function makeOdd(n) {
  const v = Math.max(5, Math.floor(n));
  return v % 2 === 0 ? v + 1 : v;
}

class BombermanEngine {
  constructor() {
    this.config = {
      playerCount: 4,
      setsToWin: 3,
      timeLimit: 120,
      aiDifficulty: 'normal',
      randomPositions: false,
      mapType: 'classic',
      chainMode: 'all',
      preset: 'classic',
      startBombs: 1,
      startRange: 1,
      startSpeed: 1,
      enableSkulls: true,
      enableRevenge: true,
      enableAirdrops: true,
      seed: Date.now() >>> 0
    };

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
    this.hurryTriggered = false;
    this.suddenDeathQueue = [];
    this.suddenDeathTimer = 0;
    this.airdropTimer = 20;
    this.fallingBlocks = [];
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

    this.bannerText = '';
    this.bannerSub = '';
    this.bannerTimer = 0;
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

  ensureStat(playerId) {
    let st = this.matchStats.get(playerId);
    if (!st) {
      st = {
        bombsPlaced: 0,
        kills: 0,
        selfKills: 0,
        itemsPicked: 0,
        revengeKills: 0,
        cursesPassed: 0,
        roundsWon: 0
      };
      this.matchStats.set(playerId, st);
    }
    return st;
  }

  pushKillFeed(text, color = '#f8fafc', fromRemote = false) {
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['kf', text, color]);
    }
    this.killFeed.unshift({ id: this.nextFeedId++, text, color, timer: 4.5, maxTimer: 4.5 });
    if (this.killFeed.length > 4) this.killFeed.length = 4;
  }

  triggerEmote(playerId, emoji, fromRemote = false) {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p) return;
    p.emote = emoji;
    p.emoteTimer = 2.3;
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['em', playerId, emoji]);
    }
  }

  triggerImpact(hitstop = 0.045, flash = 0.45, shakeAmp = 4.5, fromRemote = false) {
    this.hitstopTimer = Math.max(this.hitstopTimer, hitstop);
    this.flashAlpha = Math.max(this.flashAlpha, flash);
    this.shakeTimer = Math.max(this.shakeTimer, 0.18);
    this.shakeAmp = Math.max(this.shakeAmp, shakeAmp);
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['imp', +hitstop.toFixed(3), +flash.toFixed(2), +shakeAmp.toFixed(1)]);
    }
  }

  configureMatch(opts = {}) {
    const presetKey = opts.preset || this.config.preset || 'classic';
    const presetDef = GAME_PRESETS[presetKey] || GAME_PRESETS.classic;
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

  // La carte grandit selon la racine carrée du nombre de joueurs (aire proportionnelle, reste fluide).
  getMapSize(count) {
    const n = Math.max(2, Math.min(BM.MAX_MULTI_PLAYERS, Math.floor(count) || 2));
    return {
      cols: makeOdd(Math.max(11, Math.ceil(Math.sqrt(n) * 4.5) + 4)),
      rows: makeOdd(Math.max(9, Math.ceil(Math.sqrt(n) * 3.8) + 3))
    };
  }

  // Points de départ générés dynamiquement et répartis sur toute la carte (O(n * |cands|)).
  getSpawnPoints(count) {
    const cands = [];
    for (let x = 1; x <= this.cols - 2; x += 2) cands.push({ x, y: 1 });
    for (let y = 3; y <= this.rows - 2; y += 2) cands.push({ x: this.cols - 2, y });
    for (let x = this.cols - 4; x >= 1; x -= 2) cands.push({ x, y: this.rows - 2 });
    for (let y = this.rows - 4; y >= 3; y -= 2) cands.push({ x: 1, y });
    for (let y = 3; y <= this.rows - 4; y += 2) {
      for (let x = 3; x <= this.cols - 4; x += 2) cands.push({ x, y });
    }

    const n = Math.min(count, cands.length);
    const picks = [];
    const used = new Uint8Array(cands.length);
    const minDists = new Float64Array(cands.length);
    minDists.fill(Infinity);

    if (n > 0) {
      picks.push(cands[0]);
      used[0] = 1;
      for (let i = 1; i < cands.length; i++) {
        minDists[i] = Math.abs(cands[i].x - cands[0].x) + Math.abs(cands[i].y - cands[0].y);
      }
    }
    while (picks.length < n) {
      let bestIdx = -1;
      let bestDist = -1;
      for (let i = 0; i < cands.length; i++) {
        if (used[i]) continue;
        if (minDists[i] > bestDist) {
          bestDist = minDists[i];
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      used[bestIdx] = 1;
      const p = cands[bestIdx];
      picks.push(p);
      for (let i = 0; i < cands.length; i++) {
        if (used[i]) continue;
        const d = Math.abs(cands[i].x - p.x) + Math.abs(cands[i].y - p.y);
        if (d < minDists[i]) minDists[i] = d;
      }
    }

    const out = picks.map((p) => ({ ...p }));
    for (let i = picks.length; i < count; i++) {
      out.push({ ...cands[i % cands.length] });
    }
    return out;
  }

  buildItemDeck(softCount) {
    const total = Math.min(softCount, Math.max(6, Math.round(softCount * 0.58)));
    const deck = [];
    for (let i = 0; i < total; i++) {
      const r = this.rng();
      if (r < 0.30) deck.push('bomb_up');
      else if (r < 0.58) deck.push('range_up');
      else if (r < 0.78) deck.push('speed_up');
      else if (r < 0.87) deck.push('shield');
      else if (r < 0.94) deck.push('remote');
      else deck.push(this.config.enableSkulls ? 'skull' : 'speed_up');
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    return deck;
  }

  buildSuddenDeathSpiral() {
    const seq = [];
    let left = 1;
    let right = this.cols - 2;
    let top = 1;
    let bottom = this.rows - 2;
    while (left <= right && top <= bottom) {
      for (let x = left; x <= right; x++) seq.push({ x, y: top });
      top++;
      for (let y = top; y <= bottom; y++) seq.push({ x: right, y });
      right--;
      if (top <= bottom) {
        for (let x = right; x >= left; x--) seq.push({ x, y: bottom });
        bottom--;
      }
      if (left <= right) {
        for (let y = bottom; y >= top; y--) seq.push({ x: left, y });
        left++;
      }
    }
    return seq.map((c) => [c]);
  }

  startRound(roundSeed = null, startInCountdown = false) {
    const seed = roundSeed !== null ? roundSeed : ((this.config.seed + this.roundNumber * 7919) >>> 0);
    this.rng = createRNG(seed);
    this.tick = 0;
    this.phase = startInCountdown ? 'countdown' : 'intro';
    this.phaseTimer = 1.65;
    this.timeRemaining = this.config.timeLimit;
    this.hurryTriggered = false;
    this.suddenDeathTimer = 0;
    this.airdropTimer = this.config.timeLimit <= 45 ? 10 : 20;
    this.winDelayTimer = 0;
    this.lastDeathTick = -1;
    this.lastDeathCandidates = [];
    this.roundWinnerId = null;
    this.firstBloodDone = false;
    this.multiKillMap.clear();
    this.fallingBlocks = [];
    this.bombs = [];
    this.thrownBombs = [];
    this.flames = [];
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

    const count = this.roster ? this.roster.length : this.config.playerCount;
    const size = this.getMapSize(count);
    this.cols = size.cols;
    this.rows = size.rows;

    this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(TILE_EMPTY));
    this.hiddenItems = Array.from({ length: this.rows }, () => new Array(this.cols).fill(null));

    const mapType = this.config.mapType || 'classic';
    const cx = Math.floor(this.cols / 2);
    const cy = Math.floor(this.rows / 2);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const isOuter = (x === 0 || x === this.cols - 1 || y === 0 || y === this.rows - 1);
        if (isOuter) {
          this.grid[y][x] = TILE_HARD;
          continue;
        }
        if (mapType === 'classic' || mapType === 'ice') {
          if (x % 2 === 0 && y % 2 === 0) this.grid[y][x] = TILE_HARD;
        } else if (mapType === 'open') {
          if (x % 4 === 0 && y % 4 === 0) this.grid[y][x] = TILE_HARD;
        } else if (mapType === 'cross') {
          const onCross = (x === cx || y === cy) && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2;
          const cornerPillar = (x % 2 === 0 && y % 2 === 0) && (Math.abs(x - cx) > 2 || Math.abs(y - cy) > 2);
          if (onCross || cornerPillar) this.grid[y][x] = TILE_HARD;
        }
      }
    }

    const spawns = this.getSpawnPoints(count);
    if (this.config.randomPositions) {
      for (let i = spawns.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        const tmp = spawns[i]; spawns[i] = spawns[j]; spawns[j] = tmp;
      }
    }

    const safeSet = new Set();
    for (const sp of spawns) {
      safeSet.add(`${sp.x},${sp.y}`);
      const adj = [
        [sp.x + 1, sp.y], [sp.x - 1, sp.y],
        [sp.x, sp.y + 1], [sp.x, sp.y - 1]
      ];
      for (const [ax, ay] of adj) {
        if (ax > 0 && ax < this.cols - 1 && ay > 0 && ay < this.rows - 1) {
          if (this.grid[ay][ax] === TILE_EMPTY) safeSet.add(`${ax},${ay}`);
        }
      }
    }

    if (mapType === 'random') {
      for (let y = 1; y < this.rows - 1; y++) {
        for (let x = 1; x < this.cols - 1; x++) {
          if (this.grid[y][x] !== TILE_EMPTY) continue;
          if (safeSet.has(`${x},${y}`)) continue;
          if (this.rng() < 0.2) this.grid[y][x] = TILE_HARD;
        }
      }
    }

    const softDensity = mapType === 'ice' ? 0.68 : 0.78;
    const softCoords = [];
    for (let y = 1; y < this.rows - 1; y++) {
      for (let x = 1; x < this.cols - 1; x++) {
        if (this.grid[y][x] !== TILE_EMPTY) continue;
        if (safeSet.has(`${x},${y}`)) continue;
        if (this.rng() < softDensity) {
          this.grid[y][x] = TILE_SOFT;
          softCoords.push({ x, y });
        }
      }
    }

    const deck = this.buildItemDeck(softCoords.length);
    for (let i = softCoords.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = softCoords[i]; softCoords[i] = softCoords[j]; softCoords[j] = tmp;
    }
    for (let i = 0; i < deck.length; i++) {
      const { x, y } = softCoords[i];
      this.hiddenItems[y][x] = deck[i];
    }

    this.suddenDeathQueue = this.buildSuddenDeathSpiral();

    const startBombs = Math.max(1, Math.min(BM.MAX_BOMBS, this.config.startBombs || 1));
    const startRange = Math.max(1, this.config.startRange || 1);
    const startSpeed = Math.max(1, Math.min(BM.MAX_SPEED, this.config.startSpeed || 1));

    this.players = [];
    for (let i = 0; i < count; i++) {
      const r = this.roster ? this.roster[i] : null;
      const colorIndex = r ? (r.colorIndex % PLAYER_PALETTES.length) : (i % PLAYER_PALETTES.length);
      const sp = spawns[i];
      const isBot = r ? !!r.isBot : (!this.networkMode && i !== this.localPlayerId);
      const isRemote = r ? !!r.isRemote : (this.networkMode && i !== this.localPlayerId);
      const disconnected = !!(r && r.disconnected);
      const pid = r ? r.id : i;
      this.ensureStat(pid);

      this.players.push({
        id: pid,
        slot: i,
        name: r ? r.name : (i === this.localPlayerId ? `J${i + 1} (Vous)` : (isBot ? `CPU ${i + 1}` : `J${i + 1}`)),
        colorIndex,
        isBot,
        isRemote,
        disconnected,
        x: sp.x + 0.5,
        y: sp.y + 0.5,
        targetX: sp.x + 0.5,
        targetY: sp.y + 0.5,
        dir: sp.y < this.rows / 2 ? 1 : 0,
        alive: !disconnected,
        revenge: false,
        revengeCooldown: 0,
        invulnTimer: 0,
        stunTimer: 0,
        animTime: 0,
        moving: false,
        maxBombs: startBombs,
        fire: startRange,
        speedLevel: startSpeed,
        shield: false,
        hasRemote: false,
        curse: null,
        curseTimer: 0,
        curseTransferCd: 0,
        iceVx: 0,
        iceVy: 0,
        iceSlide: 0,
        emote: '',
        emoteTimer: 0,
        prevA: false,
        prevB: false,
        aiDecisionTimer: 0,
        aiGoal: null,
        aiWantBomb: false
      });
    }

    if (!startInCountdown) {
      this.showBanner(`MANCHE ${this.roundNumber}`, 'PRÊT...', 1.5);
    } else {
      this.bannerTimer = 0;
    }
    this.emitEvent('round_start', { round: this.roundNumber, seed });
  }

  setRemoteInput(playerId, packet) {
    const rawDx = Number(packet.dx) || 0;
    const rawDy = Number(packet.dy) || 0;
    const clean = {
      dx: Math.max(-1, Math.min(1, rawDx)),
      dy: Math.max(-1, Math.min(1, rawDy)),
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

  getPlayerSpeed(p) {
    if (!p) return 3.4;
    if (p.curse === 'turbo') return 6.2;
    if (p.curse === 'slow') return 1.85;
    const lvl = Math.max(1, Math.min(BM.MAX_SPEED, p.speedLevel || 1));
    return 3.4 + (lvl - 1) * 0.45;
  }

  getEffectiveRange(p) {
    if (p.curse === 'micro') return 1;
    return p.fire;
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
    for (const b of this.bombs) {
      if (b.tx === tx && b.ty === ty) return b;
    }
    return null;
  }

  countActiveBombs(playerId) {
    let c = 0;
    for (const b of this.bombs) {
      if (b.ownerId === playerId) c++;
    }
    return c;
  }

  hasRemoteBombsOut(playerId) {
    for (const b of this.bombs) {
      if (b.ownerId === playerId && b.isRemote) return true;
    }
    return false;
  }

  /* ----- BOUCLE FIXE 60 HZ ----- */
  step(localInput) {
    if (this.networkMode && !this.isHost) {
      this.stepGuestVisuals(FIXED_DT);
      return;
    }

    this.tick++;

    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - FIXED_DT);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - FIXED_DT);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - FIXED_DT * 2.6);
    this.updateKillFeed(FIXED_DT);

    // Hitstop (micro-gel d'impact sur K.O. / Nuke)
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
      this.phaseTimer -= FIXED_DT;
      if (this.phaseTimer <= 0.45 && this.bannerSub !== 'GO !') {
        this.showBanner('GO !', '', 0.65);
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'playing';
      }
      return;
    }

    if (this.phase === 'round_over') {
      this.phaseTimer -= FIXED_DT;
      this.updateFlames(FIXED_DT);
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

    const hurryThreshold = Math.min(45, this.config.timeLimit * 0.4);
    if (!this.hurryTriggered && this.timeRemaining <= hurryThreshold) {
      this.hurryTriggered = true;
      sfx.playHurry();
      this.showBanner('HURRY UP !', 'Chute des blocs de pression', 1.8);
      // En mort subite, les chariots Vengeance se retirent
      for (const p of this.players) {
        if (p.revenge) p.revenge = false;
      }
    }

    if (this.hurryTriggered) {
      this.updateSuddenDeath(FIXED_DT);
    } else if (this.config.enableAirdrops) {
      this.updateAirdrops(FIXED_DT);
    }

    // Décrémenter multi-kill timers
    for (const [kid, rec] of this.multiKillMap.entries()) {
      rec.timer -= FIXED_DT;
      if (rec.timer <= 0) this.multiKillMap.delete(kid);
    }

    for (const p of this.players) {
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - FIXED_DT);
        if (p.emoteTimer <= 0) p.emote = '';
      }
      if (p.disconnected) continue;
      if (!p.alive && !p.revenge) continue;

      let inp;
      if (p.id === this.localPlayerId && !p.isBot) {
        inp = localInput;
      } else if (p.isRemote) {
        inp = this.consumeRemoteInput(p.id);
      } else {
        inp = p.revenge ? this.computeRevengeBotInput(p) : BombermanAI.computeInput(this, p);
      }

      if (p.revenge) {
        this.updateRevengePlayer(p, inp, FIXED_DT);
      } else {
        this.updatePlayer(p, inp, FIXED_DT);
      }
    }

    this.updateCurseTransfers();
    this.updateThrownBombs(FIXED_DT);
    this.updateBombs(FIXED_DT);
    this.updateFlames(FIXED_DT);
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
            for (const c of this.lastDeathCandidates) {
              if (c.dist > maxDist) maxDist = c.dist;
            }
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

  /* ----- INTERPOLATION VISUELLE CÔTÉ INVITÉ ----- */
  stepGuestVisuals(dt) {
    this.tick++;
    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.6);
    if (this.hitstopTimer > 0) this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    if (this.phase === 'playing') {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    }

    const lerp = 1 - Math.exp(-dt * 24);
    for (const p of this.players) {
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - dt);
        if (p.emoteTimer <= 0) p.emote = '';
      }
      if (!p.alive && !p.revenge) continue;
      const dist = Math.hypot(p.targetX - p.x, p.targetY - p.y);
      if (dist > 1.8) {
        p.x = p.targetX;
        p.y = p.targetY;
      } else {
        p.x += (p.targetX - p.x) * lerp;
        p.y += (p.targetY - p.y) * lerp;
      }
      if (p.moving) p.animTime += dt * (this.getPlayerSpeed(p) * 2.1);
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    }

    for (const b of this.bombs) {
      b.fuse = Math.max(0.05, b.fuse - dt);
    }
    for (const tb of this.thrownBombs) {
      tb.progress = Math.min(1, tb.progress + dt / 0.45);
    }
    for (const ad of this.airdrops) {
      ad.progress = Math.min(1, ad.progress + dt / 1.1);
    }
    for (let i = this.flames.length - 1; i >= 0; i--) {
      this.flames[i].timer -= dt;
      if (this.flames[i].timer <= 0) this.flames.splice(i, 1);
    }
    for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
      this.fallingBlocks[i].progress = Math.min(1, this.fallingBlocks[i].progress + dt / 0.22);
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

  /* ----- DÉPLACEMENT FLUIDE, GLACE, MALÉDICTIONS & DÉTONATEUR ----- */
  updatePlayer(p, inp, dt) {
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.curseTransferCd > 0) p.curseTransferCd = Math.max(0, p.curseTransferCd - dt);

    if (p.curseTimer > 0) {
      p.curseTimer = Math.max(0, p.curseTimer - dt);
      if (p.curseTimer <= 0) {
        p.curse = null;
        this.addFloatingText(p.x, p.y - 0.5, 'Malédiction finie', '#c4b5fd');
      }
    }

    if (p.stunTimer > 0) {
      p.stunTimer = Math.max(0, p.stunTimer - dt);
      p.moving = false;
      this.syncPrevButtons(p, inp);
      return;
    }

    for (const b of this.bombs) {
      if (b.passThroughPlayers && b.passThroughPlayers.has(p.id)) {
        const distX = Math.abs(p.x - (b.tx + 0.5));
        const distY = Math.abs(p.y - (b.ty + 0.5));
        if (distX > 0.92 || distY > 0.92) {
          b.passThroughPlayers.delete(p.id);
        }
      }
    }

    const invSign = p.curse === 'invert' ? -1 : 1;
    const rawDx = (inp.dx || 0) * invSign;
    const rawDy = (inp.dy || 0) * invSign;
    const mag = Math.min(1, Math.hypot(rawDx, rawDy));
    let dx = Math.abs(rawDx) > 0.25 ? Math.sign(rawDx) : 0;
    let dy = Math.abs(rawDy) > 0.25 ? Math.sign(rawDy) : 0;
    if (mag > 0.02 && dx === 0 && dy === 0) {
      if (Math.abs(rawDx) >= Math.abs(rawDy)) dx = Math.sign(rawDx);
      else dy = Math.sign(rawDy);
    }

    const isIce = this.config.mapType === 'ice';
    p.moving = (mag > 0.02 && (dx !== 0 || dy !== 0));
    if (p.moving) {
      const step = this.getPlayerSpeed(p) * mag * dt;
      let moveX = 0;
      let moveY = 0;

      if (dx !== 0 && dy !== 0) {
        const preferY = inp.lastAxis === 'y';
        if (preferY) {
          if (this.canAdvance(p, 0, dy)) moveY = dy;
          else if (this.canAdvance(p, dx, 0)) moveX = dx;
          else moveY = dy;
        } else {
          if (this.canAdvance(p, dx, 0)) moveX = dx;
          else if (this.canAdvance(p, 0, dy)) moveY = dy;
          else moveX = dx;
        }
      } else {
        moveX = dx;
        moveY = dy;
      }

      if (moveX < 0) p.dir = 2;
      else if (moveX > 0) p.dir = 3;
      else if (moveY < 0) p.dir = 0;
      else if (moveY > 0) p.dir = 1;

      if (isIce) {
        p.iceVx = moveX;
        p.iceVy = moveY;
        p.iceSlide = 0.24;
      }

      p.animTime += dt * (this.getPlayerSpeed(p) * mag * 2.1);
      this.movePlayerAxis(p, moveX, moveY, step);
    } else if (isIce && p.iceSlide > 0) {
      p.iceSlide = Math.max(0, p.iceSlide - dt);
      const slideStep = this.getPlayerSpeed(p) * (p.iceSlide / 0.24) * 0.72 * dt;
      if (slideStep > 0.001) {
        this.movePlayerAxis(p, p.iceVx, p.iceVy, slideStep);
      }
    }

    const ptx = Math.floor(p.x);
    const pty = Math.floor(p.y);
    this.checkItemPickup(p, ptx, pty);

    // Pose de bombe (manuelle ou automatique si maudit 'auto')
    if ((inp.btnA && !p.prevA) || p.curse === 'auto') {
      this.tryPlaceBomb(p, ptx, pty);
    }

    // Détonateur à distance (btnB) : déclenche la plus vieille bombe télécommandée
    if (inp.btnB && !p.prevB && p.hasRemote) {
      this.detonateOldestRemote(p);
    }

    this.syncPrevButtons(p, inp);
  }

  syncPrevButtons(p, inp) {
    p.prevA = !!inp.btnA;
    p.prevB = !!inp.btnB;
  }

  detonateOldestRemote(p) {
    let oldest = null;
    for (const b of this.bombs) {
      if (b.ownerId === p.id && b.isRemote) {
        if (!oldest || b.id < oldest.id) oldest = b;
      }
    }
    if (oldest) {
      this.detonateBomb(oldest);
      return true;
    }
    return false;
  }

  canAdvance(p, dx, dy) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    if (dx !== 0) {
      const cx = tx + 0.5;
      if ((dx > 0 && p.x < cx - 0.02) || (dx < 0 && p.x > cx + 0.02)) return true;
      return !this.isTileSolidForWalk(tx + dx, ty, p);
    }
    if (dy !== 0) {
      const cy = ty + 0.5;
      if ((dy > 0 && p.y < cy - 0.02) || (dy < 0 && p.y > cy + 0.02)) return true;
      return !this.isTileSolidForWalk(tx, ty + dy, p);
    }
    return false;
  }

  movePlayerAxis(p, dx, dy, step) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    const cx = tx + 0.5;
    const cy = ty + 0.5;

    if (dx !== 0) {
      const nextTileSolid = this.isTileSolidForWalk(tx + dx, ty, p);
      const offsetY = p.y - cy;

      if (!nextTileSolid) {
        p.x += dx * step;
        const align = Math.min(Math.abs(offsetY), step * 0.85);
        if (align > 0) p.y -= Math.sign(offsetY) * align;
      } else {
        const nextX = p.x + dx * step;
        if (dx > 0 && p.x < cx) {
          p.x = Math.min(nextX, cx);
        } else if (dx < 0 && p.x > cx) {
          p.x = Math.max(nextX, cx);
        } else {
          const canUp = !this.isTileSolidForWalk(tx + dx, ty - 1, p) && !this.isTileSolidForWalk(tx, ty - 1, p);
          const canDown = !this.isTileSolidForWalk(tx + dx, ty + 1, p) && !this.isTileSolidForWalk(tx, ty + 1, p);
          if (offsetY < -0.02 && canUp) p.y -= step;
          else if (offsetY > 0.02 && canDown) p.y += step;
        }
      }
    } else if (dy !== 0) {
      const nextTileSolid = this.isTileSolidForWalk(tx, ty + dy, p);
      const offsetX = p.x - cx;

      if (!nextTileSolid) {
        p.y += dy * step;
        const align = Math.min(Math.abs(offsetX), step * 0.85);
        if (align > 0) p.x -= Math.sign(offsetX) * align;
      } else {
        const nextY = p.y + dy * step;
        if (dy > 0 && p.y < cy) {
          p.y = Math.min(nextY, cy);
        } else if (dy < 0 && p.y > cy) {
          p.y = Math.max(nextY, cy);
        } else {
          const canLeft = !this.isTileSolidForWalk(tx - 1, ty + dy, p) && !this.isTileSolidForWalk(tx - 1, ty, p);
          const canRight = !this.isTileSolidForWalk(tx + 1, ty + dy, p) && !this.isTileSolidForWalk(tx + 1, ty, p);
          if (offsetX < -0.02 && canLeft) p.x -= step;
          else if (offsetX > 0.02 && canRight) p.x += step;
        }
      }
    }
  }

  /* ----- MODE VENGEANCE (CHARIOT SUR LE PÉRIMÈTRE) ----- */
  enterRevengeMode(p) {
    const minX = 0.5;
    const maxX = this.cols - 0.5;
    const minY = 0.5;
    const maxY = this.rows - 0.5;
    const dTop = p.y - minY;
    const dBot = maxY - p.y;
    const dLeft = p.x - minX;
    const dRight = maxX - p.x;
    const m = Math.min(dTop, dBot, dLeft, dRight);
    if (m === dTop) { p.y = minY; p.dir = 1; }
    else if (m === dBot) { p.y = maxY; p.dir = 0; }
    else if (m === dLeft) { p.x = minX; p.dir = 3; }
    else { p.x = maxX; p.dir = 2; }
    p.x = Math.max(minX, Math.min(maxX, p.x));
    p.y = Math.max(minY, Math.min(maxY, p.y));
    p.revenge = true;
    p.revengeCooldown = 1.4;
    this.addFloatingText(p.x, p.y - 0.4, 'Mode Vengeance !', '#f97316');
  }

  updateRevengePlayer(p, inp, dt) {
    if (p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);
    const minX = 0.5;
    const maxX = this.cols - 0.5;
    const minY = 0.5;
    const maxY = this.rows - 0.5;
    const spd = 5.2 * dt;

    const dx = Math.abs(inp.dx || 0) > 0.2 ? Math.sign(inp.dx) : 0;
    const dy = Math.abs(inp.dy || 0) > 0.2 ? Math.sign(inp.dy) : 0;
    const onTop = p.y <= minY + 0.05;
    const onBot = p.y >= maxY - 0.05;
    const onLeft = p.x <= minX + 0.05;
    const onRight = p.x >= maxX - 0.05;

    let moved = false;
    if ((onTop || onBot) && dx !== 0) {
      p.x = Math.max(minX, Math.min(maxX, p.x + dx * spd));
      moved = true;
    } else if ((onLeft || onRight) && dy !== 0) {
      p.y = Math.max(minY, Math.min(maxY, p.y + dy * spd));
      moved = true;
    } else if (onTop && dy > 0 && (onLeft || onRight)) {
      p.y = Math.min(maxY, p.y + spd);
      moved = true;
    } else if (onBot && dy < 0 && (onLeft || onRight)) {
      p.y = Math.max(minY, p.y - spd);
      moved = true;
    } else if (onLeft && dx > 0 && (onTop || onBot)) {
      p.x = Math.min(maxX, p.x + spd);
      moved = true;
    } else if (onRight && dx < 0 && (onTop || onBot)) {
      p.x = Math.max(minX, p.x - spd);
      moved = true;
    }

    // Orienter vers l'intérieur de l'arène
    if (p.y <= minY + 0.05) p.dir = 1;
    else if (p.y >= maxY - 0.05) p.dir = 0;
    else if (p.x <= minX + 0.05) p.dir = 3;
    else p.dir = 2;

    p.moving = moved;
    if (moved) p.animTime += dt * 8;

    if (inp.btnA && !p.prevA && p.revengeCooldown <= 0) {
      this.throwRevengeBomb(p);
    }
    this.syncPrevButtons(p, inp);
  }

  throwRevengeBomb(p) {
    const face = DIRS[p.dir] || DIRS[1];
    let tx = Math.max(1, Math.min(this.cols - 2, Math.floor(p.x) + face.dx * 3));
    let ty = Math.max(1, Math.min(this.rows - 2, Math.floor(p.y) + face.dy * 3));
    // Trouver une case libre autour si pilier
    if (this.grid[ty][tx] !== TILE_EMPTY) {
      let found = false;
      for (let dist = 1; dist <= 4 && !found; dist++) {
        const cx = Math.max(1, Math.min(this.cols - 2, Math.floor(p.x) + face.dx * dist));
        const cy = Math.max(1, Math.min(this.rows - 2, Math.floor(p.y) + face.dy * dist));
        if (this.grid[cy][cx] === TILE_EMPTY && !this.getBombAt(cx, cy)) {
          tx = cx; ty = cy; found = true;
        }
      }
      if (!found) return;
    }
    p.revengeCooldown = 2.2;
    this.thrownBombs.push({
      id: this.nextBombId++,
      ownerId: p.id,
      sx: p.x,
      sy: p.y,
      tx,
      ty,
      progress: 0,
      range: 2
    });
    sfx.playThrow();
  }

  updateThrownBombs(dt) {
    for (let i = this.thrownBombs.length - 1; i >= 0; i--) {
      const tb = this.thrownBombs[i];
      tb.progress += dt / 0.45;
      if (tb.progress >= 1) {
        this.thrownBombs.splice(i, 1);
        if (this.grid[tb.ty][tb.tx] === TILE_EMPTY && !this.getBombAt(tb.tx, tb.ty)) {
          const passSet = new Set();
          for (const pl of this.players) {
            if (pl.alive && Math.floor(pl.x) === tb.tx && Math.floor(pl.y) === tb.ty) {
              passSet.add(pl.id);
            }
          }
          this.bombs.push({
            id: tb.id,
            ownerId: tb.ownerId,
            tx: tb.tx,
            ty: tb.ty,
            x: tb.tx + 0.5,
            y: tb.ty + 0.5,
            fuse: 1.55,
            maxFuse: 1.55,
            range: tb.range,
            isRemote: false,
            isRevenge: true,
            passThroughPlayers: passSet
          });
          sfx.playBounce();
        }
      }
    }
  }

  computeRevengeBotInput(p) {
    const out = emptyInput();
    const target = this.players.find((pl) => pl.alive);
    if (!target) return out;
    const minX = 0.5;
    const maxX = this.cols - 0.5;
    const minY = 0.5;
    const maxY = this.rows - 0.5;
    if (p.y <= minY + 0.05 || p.y >= maxY - 0.05) {
      if (Math.abs(target.x - p.x) > 0.6) out.dx = Math.sign(target.x - p.x);
      else if (p.revengeCooldown <= 0) out.btnA = true;
    } else {
      if (Math.abs(target.y - p.y) > 0.6) out.dy = Math.sign(target.y - p.y);
      else if (p.revengeCooldown <= 0) out.btnA = true;
    }
    return out;
  }

  /* ----- CONTAGION DES MALÉDICTIONS ----- */
  updateCurseTransfers() {
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive || !a.curse || a.curseTransferCd > 0) continue;
      for (let j = 0; j < this.players.length; j++) {
        if (i === j) continue;
        const b = this.players[j];
        if (!b.alive || b.curse || b.curseTransferCd > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.72) {
          b.curse = a.curse;
          b.curseTimer = Math.max(4.5, a.curseTimer);
          b.curseTransferCd = 1.0;
          a.curse = null;
          a.curseTimer = 0;
          a.curseTransferCd = 1.0;
          this.ensureStat(a.id).cursesPassed++;
          sfx.playPickup(false);
          this.addFloatingText(b.x, b.y - 0.55, 'Malédiction passée !', '#d8b4fe');
          this.pushKillFeed(`💀 ${a.name} refile sa malédiction à ${b.name}`, '#d8b4fe');
          break;
        }
      }
    }
  }

  /* ----- LARGAGES (CAISSES MYSTÈRES AU CENTRE) ----- */
  updateAirdrops(dt) {
    for (let i = this.airdrops.length - 1; i >= 0; i--) {
      const ad = this.airdrops[i];
      ad.progress += dt / 1.1;
      if (ad.progress >= 1) {
        this.airdrops.splice(i, 1);
        if (this.grid[ad.ty][ad.tx] === TILE_EMPTY) {
          this.items.push({
            id: this.nextItemId++,
            tx: ad.tx,
            ty: ad.ty,
            type: ad.itemType,
            graceTimer: 0.7,
            anim: 0
          });
          sfx.playBounce();
          this.spawnBurst(ad.tx + 0.5, ad.ty + 0.5, '#fbbf24', 16);
          this.addFloatingText(ad.tx + 0.5, ad.ty + 0.1, ITEM_DEFS[ad.itemType].label, '#fde047');
        }
      }
    }

    this.airdropTimer -= dt;
    if (this.airdropTimer <= 0) {
      this.airdropTimer = 22;
      this.spawnCenterAirdrop();
    }
  }

  spawnCenterAirdrop() {
    const cx = Math.floor(this.cols / 2);
    const cy = Math.floor(this.rows / 2);
    const cands = [];
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx <= 0 || ty <= 0 || tx >= this.cols - 1 || ty >= this.rows - 1) continue;
        if (this.grid[ty][tx] !== TILE_EMPTY) continue;
        if (this.getBombAt(tx, ty)) continue;
        if (this.items.some((it) => it.tx === tx && it.ty === ty)) continue;
        cands.push({ tx, ty });
      }
    }
    if (cands.length === 0) return;
    const pick = cands[Math.floor(this.rng() * cands.length)];
    const pool = ['shield', 'remote', 'speed_up', 'bomb_up', 'range_up'];
    const itemType = pool[Math.floor(this.rng() * pool.length)];
    this.airdrops.push({
      id: this.nextItemId++,
      tx: pick.tx,
      ty: pick.ty,
      progress: 0,
      itemType
    });
    sfx.playPickup(true);
    this.pushKillFeed('📦 Largage mystère au centre !', '#fbbf24');
  }

  tryPlaceBomb(p, tx, ty) {
    if (tx <= 0 || ty <= 0 || tx >= this.cols - 1 || ty >= this.rows - 1) return null;
    if (this.grid[ty][tx] !== TILE_EMPTY) return null;
    if (this.getBombAt(tx, ty)) return null;
    if (this.countActiveBombs(p.id) >= p.maxBombs) return null;

    const passSet = new Set();
    for (const pl of this.players) {
      if (pl.alive && Math.floor(pl.x) === tx && Math.floor(pl.y) === ty) {
        passSet.add(pl.id);
      }
    }

    const isRemote = !!p.hasRemote;
    const fuseDur = isRemote ? 8.0 : 2.4;
    const bomb = {
      id: this.nextBombId++,
      ownerId: p.id,
      tx, ty,
      x: tx + 0.5,
      y: ty + 0.5,
      fuse: fuseDur,
      maxFuse: fuseDur,
      range: this.getEffectiveRange(p),
      isRemote,
      isRevenge: false,
      passThroughPlayers: passSet
    };

    this.bombs.push(bomb);
    this.ensureStat(p.id).bombsPlaced++;
    sfx.playPlace();
    return bomb;
  }

  /* ----- BOMBES & EXPLOSIONS ----- */
  updateBombs(dt) {
    const toDetonate = [];
    for (const b of this.bombs) {
      b.fuse -= dt;
      if (b.fuse <= 0) toDetonate.push(b);
    }
    for (const b of toDetonate) {
      if (this.bombs.includes(b)) this.detonateBomb(b);
    }
  }

  detonateBomb(bomb) {
    const idx = this.bombs.indexOf(bomb);
    if (idx === -1) return;
    this.bombs.splice(idx, 1);

    const mapSpan = Math.min(this.cols, this.rows) - 2;
    const isNuke = bomb.range >= mapSpan;
    sfx.playExplode(isNuke);

    if (isNuke) {
      this.triggerImpact(0.055, 0.5, 6.0);
      this.pushKillFeed('☢️ EXPLOSION NUCLÉAIRE !', '#facc15');
    } else {
      this.shakeTimer = Math.max(this.shakeTimer, 0.12);
      this.shakeAmp = Math.max(this.shakeAmp, 2.5);
    }

    const blastCells = [{ tx: bomb.tx, ty: bomb.ty, dirX: 0, dirY: 0, isCenter: true }];
    for (const d of DIRS) {
      for (let step = 1; step <= bomb.range; step++) {
        const tx = bomb.tx + d.dx * step;
        const ty = bomb.ty + d.dy * step;
        if (tx < 0 || ty < 0 || tx >= this.cols || ty >= this.rows) break;
        const cell = this.grid[ty][tx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        blastCells.push({ tx, ty, dirX: d.dx, dirY: d.dy, isCenter: false });
        if (cell === TILE_SOFT) break;
      }
    }

    for (const c of blastCells) {
      if (this.grid[c.ty][c.tx] === TILE_SOFT) this.destroySoftBlock(c.tx, c.ty);

      const chainMode = this.config.chainMode || 'all';
      if (chainMode !== 'off') {
        for (const other of this.bombs) {
          if (other.tx === c.tx && other.ty === c.ty) {
            if (chainMode === 'enemies' && other.ownerId === bomb.ownerId) continue;
            other.fuse = Math.min(other.fuse, 0.07);
          }
        }
      }

      for (let k = this.items.length - 1; k >= 0; k--) {
        const it = this.items[k];
        if (it.tx === c.tx && it.ty === c.ty && it.graceTimer <= 0) {
          this.spawnBurst(it.tx + 0.5, it.ty + 0.5, '#fbbf24', 8);
          this.items.splice(k, 1);
        }
      }

      this.addScorch(c.tx, c.ty);

      this.flames.push({
        tx: c.tx,
        ty: c.ty,
        originX: bomb.tx + 0.5,
        originY: bomb.ty + 0.5,
        dirX: c.dirX,
        dirY: c.dirY,
        isCenter: c.isCenter,
        color: isNuke ? 'nuke' : (bomb.isRevenge ? 'revenge' : 'orange'),
        ownerId: bomb.ownerId,
        isRevenge: !!bomb.isRevenge,
        timer: 0.42,
        maxTimer: 0.42
      });
    }

    this.spawnBurst(bomb.tx + 0.5, bomb.ty + 0.5, isNuke ? '#a3e635' : '#fb923c', isNuke ? 22 : 12);
  }

  addScorch(tx, ty) {
    const existing = this.scorches.find((s) => s.tx === tx && s.ty === ty);
    if (existing) {
      existing.life = existing.maxLife;
      return;
    }
    this.scorches.push({ tx, ty, life: 14, maxLife: 14 });
    if (this.scorches.length > 90) this.scorches.shift();
  }

  updateScorches(dt) {
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      this.scorches[i].life -= dt;
      if (this.scorches[i].life <= 0) this.scorches.splice(i, 1);
    }
  }

  destroySoftBlock(tx, ty) {
    this.grid[ty][tx] = TILE_EMPTY;
    this.spawnBurst(tx + 0.5, ty + 0.5, '#b45309', 9);
    const hidden = this.hiddenItems[ty][tx];
    if (hidden) {
      this.hiddenItems[ty][tx] = null;
      this.items.push({
        id: this.nextItemId++,
        tx, ty,
        type: hidden,
        graceTimer: 0.48,
        anim: 0
      });
    }
  }

  updateFlames(dt) {
    for (let i = this.flames.length - 1; i >= 0; i--) {
      const f = this.flames[i];
      f.timer -= dt;
      if (f.timer <= 0) {
        this.flames.splice(i, 1);
        continue;
      }
      if (f.timer > 0.06) {
        for (const p of this.players) {
          if (!p.alive || p.invulnTimer > 0) continue;
          if (Math.abs(p.x - (f.tx + 0.5)) < 0.58 && Math.abs(p.y - (f.ty + 0.5)) < 0.58) {
            if (p.shield) {
              p.shield = false;
              p.invulnTimer = 1.1;
              sfx.playShield();
              this.spawnBurst(p.x, p.y, '#38bdf8', 18);
              this.addFloatingText(p.x, p.y - 0.55, '🛡️ BOUCLIER BRISÉ !', '#38bdf8');
              continue;
            }
            const ox = f.originX !== undefined ? f.originX : (f.tx + 0.5);
            const oy = f.originY !== undefined ? f.originY : (f.ty + 0.5);
            const deathDist = Math.hypot(p.x - ox, p.y - oy);
            this.killPlayer(p, f.ownerId, deathDist, !!f.isRevenge);
          }
        }
      }
    }
  }

  dropLootOnDeath(victim) {
    const drops = [];
    const baseB = this.config.startBombs || 1;
    const baseR = this.config.startRange || 1;
    const baseS = this.config.startSpeed || 1;
    for (let i = 0; i < Math.min(2, Math.max(0, victim.maxBombs - baseB)); i++) drops.push('bomb_up');
    for (let i = 0; i < Math.min(2, Math.max(0, victim.fire - baseR)); i++) drops.push('range_up');
    for (let i = 0; i < Math.min(1, Math.max(0, victim.speedLevel - baseS)); i++) drops.push('speed_up');
    if (victim.hasRemote) drops.push('remote');
    if (drops.length === 0) return;

    const vtx = Math.floor(victim.x);
    const vty = Math.floor(victim.y);
    const slots = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = vtx + dx;
        const ty = vty + dy;
        if (tx <= 0 || ty <= 0 || tx >= this.cols - 1 || ty >= this.rows - 1) continue;
        if (this.grid[ty][tx] !== TILE_EMPTY) continue;
        if (this.items.some((it) => it.tx === tx && it.ty === ty)) continue;
        slots.push({ tx, ty });
      }
    }
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp;
    }
    const count = Math.min(4, drops.length, slots.length);
    for (let i = 0; i < count; i++) {
      this.items.push({
        id: this.nextItemId++,
        tx: slots[i].tx,
        ty: slots[i].ty,
        type: drops[i],
        graceTimer: 0.9,
        anim: 0
      });
    }
  }

  killPlayer(victim, killerId, deathDist = 0, viaRevenge = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.curse = null;
    victim.curseTimer = 0;
    victim.shield = false;

    // Les bombes télécommandées du mort passent en mèche courte
    for (const b of this.bombs) {
      if (b.ownerId === victim.id && b.isRemote) {
        b.isRemote = false;
        b.fuse = Math.min(b.fuse, 0.8);
      }
    }

    if (this.tick > this.lastDeathTick) {
      this.lastDeathTick = this.tick;
      this.lastDeathCandidates = [{ player: victim, dist: deathDist }];
    } else if (this.tick === this.lastDeathTick) {
      this.lastDeathCandidates.push({ player: victim, dist: deathDist });
    }

    this.dropLootOnDeath(victim);

    const killer = this.players.find((pl) => pl.id === killerId);
    const vStat = this.ensureStat(victim.id);
    if (killerId === victim.id) {
      vStat.selfKills++;
      this.addFloatingText(victim.x, victim.y - 0.55, 'AUTO-FRAG 💀', '#f87171');
      this.pushKillFeed(`💀 ${victim.name} s'est auto-explosé !`, '#f87171');
    } else if (killer) {
      this.ensureStat(killer.id).kills++;
      if (!this.firstBloodDone) {
        this.firstBloodDone = true;
        this.pushKillFeed(`🩸 PREMIER SANG : ${killer.name} → ${victim.name}`, '#fbbf24');
      } else {
        this.pushKillFeed(`💥 ${killer.name} élimine ${victim.name}`, '#f8fafc');
      }
      // Multi-kill tracker
      const rec = this.multiKillMap.get(killer.id) || { count: 0, timer: 1.2 };
      rec.count++;
      rec.timer = 1.2;
      this.multiKillMap.set(killer.id, rec);
      if (rec.count === 2) {
        this.showBanner('DOUBLE K.O. !', killer.name, 1.3);
        this.pushKillFeed(`🔥 DOUBLE K.O. par ${killer.name} !`, '#fb923c');
      } else if (rec.count >= 3) {
        this.showBanner('MÉGA K.O. !', `${killer.name} (${rec.count}×)`, 1.5);
        this.pushKillFeed(`⚡ MÉGA K.O. (${rec.count}×) par ${killer.name} !`, '#facc15');
      }

      // Respawn du joueur en mode Vengeance !
      if (viaRevenge && killer.revenge && !this.hurryTriggered) {
        killer.revenge = false;
        killer.alive = true;
        killer.x = Math.floor(victim.x) + 0.5;
        killer.y = Math.floor(victim.y) + 0.5;
        killer.invulnTimer = 1.6;
        killer.maxBombs = Math.max(1, this.config.startBombs || 1);
        killer.fire = Math.max(1, this.config.startRange || 1);
        killer.speedLevel = Math.max(1, this.config.startSpeed || 1);
        this.ensureStat(killer.id).revengeKills++;
        this.showBanner('👻 VENGEANCE !', `${killer.name} revient dans l'arène !`, 1.5);
        this.pushKillFeed(`👻 ${killer.name} revient grâce à sa vengeance !`, '#f97316');
      }
    } else {
      this.pushKillFeed(`🪨 ${victim.name} écrasé par la mort subite`, '#94a3b8');
    }

    sfx.playDeath();
    this.triggerImpact(0.045, 0.35, 4.0);
    this.spawnBurst(victim.x, victim.y, PLAYER_PALETTES[victim.colorIndex].body, 22);
    this.addFloatingText(victim.x, victim.y - 0.45, 'K.O. !', '#ef4444');
    this.emitEvent('player_killed', { victimId: victim.id, killerId });

    // Entrée en mode Vengeance si activé et >= 2 survivants
    const aliveLeft = this.players.filter((pl) => pl.alive).length;
    if (this.config.enableRevenge && !this.hurryTriggered && aliveLeft >= 2) {
      this.enterRevengeMode(victim);
    }
  }

  /* ----- BONUS & MALÉDICTIONS ----- */
  updateItems(dt) {
    for (const it of this.items) {
      if (it.graceTimer > 0) it.graceTimer = Math.max(0, it.graceTimer - dt);
      it.anim += dt * 4;
    }
  }

  checkItemPickup(p, tx, ty) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.tx === tx && it.ty === ty) {
        this.items.splice(i, 1);
        this.applyItem(p, it.type);
        break;
      }
    }
  }

  applyItem(p, type) {
    const def = ITEM_DEFS[type];
    if (!def) return;
    this.ensureStat(p.id).itemsPicked++;

    if (type === 'bomb_up') {
      p.maxBombs = Math.min(BM.MAX_BOMBS, p.maxBombs + 1);
      sfx.playPickup(true);
      this.addFloatingText(p.x, p.y - 0.55, def.label, '#7dd3fc');
    } else if (type === 'range_up') {
      const mapMaxRange = Math.max(BM.MAX_RANGE, Math.max(this.cols, this.rows) - 2);
      p.fire = Math.min(mapMaxRange, p.fire + 1);
      sfx.playPickup(true);
      this.addFloatingText(p.x, p.y - 0.55, def.label, '#fb923c');
    } else if (type === 'speed_up') {
      p.speedLevel = Math.min(BM.MAX_SPEED, (p.speedLevel || 1) + 1);
      sfx.playPickup(true);
      this.addFloatingText(p.x, p.y - 0.55, '👟 Vitesse +', '#4ade80');
    } else if (type === 'shield') {
      p.shield = true;
      sfx.playShield();
      this.addFloatingText(p.x, p.y - 0.55, '🛡️ Bouclier !', '#38bdf8');
    } else if (type === 'remote') {
      p.hasRemote = true;
      sfx.playPickup(true);
      this.addFloatingText(p.x, p.y - 0.55, '⚡ Détonateur !', '#a3e635');
    } else if (type === 'skull') {
      const cKey = CURSE_KEYS[Math.floor(this.rng() * CURSE_KEYS.length)];
      p.curse = cKey;
      p.curseTimer = 9.0;
      p.curseTransferCd = 0.6;
      sfx.playPickup(false);
      this.addFloatingText(p.x, p.y - 0.55, `💀 ${CURSE_DEFS[cKey].label}`, '#d8b4fe');
    }

    this.emitEvent('powerup_pickup', { playerId: p.id, item: type });
  }

  /* ----- MORT SUBITE (BLOCS DE PRESSION) ----- */
  updateSuddenDeath(dt) {
    for (let i = this.fallingBlocks.length - 1; i >= 0; i--) {
      const fb = this.fallingBlocks[i];
      fb.progress += dt / 0.22;
      if (fb.progress >= 1) {
        this.fallingBlocks.splice(i, 1);
        this.placePressureBlock(fb.x, fb.y);
      }
    }

    if (this.suddenDeathQueue.length === 0) return;
    this.suddenDeathTimer -= dt;
    if (this.suddenDeathTimer <= 0) {
      this.suddenDeathTimer = this.timeRemaining <= 0 ? 0.12 : 0.28;
      const batch = this.suddenDeathQueue.shift();
      for (const c of batch) {
        if (this.grid[c.y][c.x] === TILE_HARD || this.grid[c.y][c.x] === TILE_PRESSURE) continue;
        this.fallingBlocks.push({ x: c.x, y: c.y, progress: 0 });
      }
    }
  }

  placePressureBlock(tx, ty) {
    this.grid[ty][tx] = TILE_PRESSURE;
    this.hiddenItems[ty][tx] = null;
    sfx.playPressure();
    this.shakeTimer = Math.max(this.shakeTimer, 0.06);
    this.shakeAmp = Math.max(this.shakeAmp, 1.8);

    this.items = this.items.filter((it) => !(it.tx === tx && it.ty === ty));
    this.bombs = this.bombs.filter((b) => !(b.tx === tx && b.ty === ty));

    for (const p of this.players) {
      if (p.alive && Math.floor(p.x) === tx && Math.floor(p.y) === ty) {
        const deathDist = Math.hypot(p.x - (tx + 0.5), p.y - (ty + 0.5));
        this.killPlayer(p, -1, deathDist);
      }
    }
  }

  /* ----- PARTICULES, CONFETTIS, KILLFEED & TEXTES FLOTTANTS ----- */
  spawnBurst(x, y, color, count, fromRemote = false) {
    if (!fromRemote && typeof this.onVisualEvent === 'function') {
      this.onVisualEvent(['fx', +x.toFixed(2), +y.toFixed(2), color, count]);
    }
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const spd = 1.2 + this.rng() * 3.8;
      this.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        size: 0.12 + this.rng() * 0.14,
        life: 0.25 + this.rng() * 0.28,
        maxLife: 0.53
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
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.2,
        rot: this.rng() * 6.28,
        vrot: (this.rng() - 0.5) * 14,
        color: colors[i % colors.length],
        life: 1.6 + this.rng() * 0.9,
        maxLife: 2.5
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
  }

  updateConfetti(dt) {
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 6.2 * dt;
      c.rot += c.vrot * dt;
      c.life -= dt;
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
    this.floatingTexts.push({ x, y, text, color, life: 1.15, maxLife: 1.15 });
  }

  updateFloatingTexts(dt) {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= dt * 0.9;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  /* ----- TITRES & STATS DE FIN DE PARTIE ----- */
  computeAwards() {
    const awards = [];
    const entries = this.players.map((p) => ({ p, s: this.ensureStat(p.id) }));
    const pickTop = (field, minVal, badge, label) => {
      let best = null;
      for (const e of entries) {
        if (e.s[field] >= minVal && (!best || e.s[field] > best.s[field])) best = e;
      }
      if (best) awards.push({ playerId: best.p.id, badge, label: `${badge} (${best.s[field]})` });
    };
    pickTop('kills', 1, '⚔️ Chasseur', 'Éliminations');
    pickTop('bombsPlaced', 3, '🔥 Pyromane', 'Bombes posées');
    pickTop('itemsPicked', 2, '💎 Pilleur', 'Bonus ramassés');
    pickTop('selfKills', 1, '💀 Kamikaze', 'Auto-frags');
    pickTop('revengeKills', 1, '👻 Vengeur', 'Vengeances');
    return awards;
  }

  /* ----- SYNCHRONISATION RÉSEAU COMPACTE (HÔTE -> INVITÉS) ----- */
  encodeCompactSnapshot(events = []) {
    let gridStr = '';
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        gridStr += String(this.grid[y][x]);
      }
    }
    return {
      type: 'st',
      t: this.tick,
      ph: this.phase,
      pt: +this.phaseTimer.toFixed(2),
      rn: this.roundNumber,
      tr: +this.timeRemaining.toFixed(2),
      hu: this.hurryTriggered ? 1 : 0,
      sc: this.scores,
      rw: this.roundWinnerId,
      bt: this.bannerTimer > 0 ? this.bannerText : '',
      bs: this.bannerTimer > 0 ? this.bannerSub : '',
      bm: +this.bannerTimer.toFixed(2),
      sh: this.shakeTimer > 0 ? +this.shakeAmp.toFixed(1) : 0,
      co: this.cols,
      ro: this.rows,
      g: gridStr,
      it: this.items.map((it) => [it.id, it.tx, it.ty, it.type]),
      pl: this.players.map((p) => [
        p.id, p.slot, +p.x.toFixed(2), +p.y.toFixed(2), p.dir,
        p.alive ? 1 : 0, +p.invulnTimer.toFixed(2), +p.stunTimer.toFixed(2),
        p.moving ? 1 : 0, p.maxBombs, p.fire, p.disconnected ? 1 : 0,
        p.speedLevel || 1, p.shield ? 1 : 0, p.hasRemote ? 1 : 0,
        p.curse || '', +p.curseTimer.toFixed(1), p.revenge ? 1 : 0
      ]),
      bo: this.bombs.map((b) => [
        b.id, b.ownerId, b.tx, b.ty, +b.x.toFixed(2), +b.y.toFixed(2),
        +b.fuse.toFixed(2), b.range, b.isRemote ? 1 : 0, b.isRevenge ? 1 : 0
      ]),
      tb: this.thrownBombs.map((tb) => [tb.id, tb.ownerId, +tb.sx.toFixed(2), +tb.sy.toFixed(2), tb.tx, tb.ty, +tb.progress.toFixed(2)]),
      ad: this.airdrops.map((ad) => [ad.id, ad.tx, ad.ty, +ad.progress.toFixed(2), ad.itemType]),
      fl: this.flames.map((f) => [
        f.tx, f.ty, f.dirX, f.dirY, f.isCenter ? 1 : 0,
        f.color, +f.timer.toFixed(2), +f.maxTimer.toFixed(2)
      ]),
      fb: this.fallingBlocks.map((fb) => [fb.x, fb.y, +fb.progress.toFixed(2)]),
      ev: events
    };
  }

  applyCompactSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    this.tick = snap.t | 0;
    this.phase = typeof snap.ph === 'string' ? snap.ph : this.phase;
    this.phaseTimer = Number(snap.pt) || 0;
    this.roundNumber = snap.rn | 0 || 1;
    this.timeRemaining = Number(snap.tr) || 0;
    this.hurryTriggered = !!snap.hu;
    this.roundWinnerId = snap.rw !== undefined ? snap.rw : null;
    if (Array.isArray(snap.sc)) this.scores = snap.sc.slice();

    if (snap.bm > 0) {
      this.bannerText = snap.bt || '';
      this.bannerSub = snap.bs || '';
      this.bannerTimer = Number(snap.bm) || 0;
    } else if (this.phase !== 'countdown') {
      this.bannerTimer = 0;
    }

    if (snap.sh > 0 && this.shakeTimer <= 0.02) {
      this.shakeTimer = 0.12;
      this.shakeAmp = Number(snap.sh) || 2;
    }

    if (typeof snap.g === 'string' && snap.g.length === this.rows * this.cols) {
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          this.grid[y][x] = snap.g.charCodeAt(y * this.cols + x) - 48;
        }
      }
    }

    if (Array.isArray(snap.it)) {
      const animById = new Map(this.items.map((it) => [it.id, it.anim]));
      this.items = snap.it.map((arr) => ({
        id: arr[0], tx: arr[1], ty: arr[2], type: arr[3],
        graceTimer: 0, anim: animById.get(arr[0]) || 0
      }));
    }

    if (Array.isArray(snap.bo)) {
      this.bombs = snap.bo.map((arr) => ({
        id: arr[0], ownerId: arr[1], tx: arr[2], ty: arr[3],
        x: arr[4], y: arr[5], fuse: arr[6], maxFuse: arr[8] ? 8.0 : 2.4,
        range: arr[7], isRemote: !!arr[8], isRevenge: !!arr[9],
        passThroughPlayers: new Set()
      }));
    }

    if (Array.isArray(snap.tb)) {
      this.thrownBombs = snap.tb.map((arr) => ({
        id: arr[0], ownerId: arr[1], sx: arr[2], sy: arr[3],
        tx: arr[4], ty: arr[5], progress: arr[6]
      }));
    }

    if (Array.isArray(snap.ad)) {
      this.airdrops = snap.ad.map((arr) => ({
        id: arr[0], tx: arr[1], ty: arr[2], progress: arr[3], itemType: arr[4]
      }));
    }

    if (Array.isArray(snap.pl)) {
      for (const arr of snap.pl) {
        const p = this.players.find((pl) => pl.id === arr[0]);
        if (!p) continue;
        p.slot = arr[1];
        p.targetX = arr[2];
        p.targetY = arr[3];
        if (Math.hypot(p.targetX - p.x, p.targetY - p.y) > 1.8) {
          p.x = p.targetX;
          p.y = p.targetY;
        }
        p.dir = arr[4];
        p.alive = !!arr[5];
        p.invulnTimer = arr[6];
        p.stunTimer = arr[7];
        p.moving = !!arr[8];
        p.maxBombs = arr[9];
        p.fire = arr[10];
        p.disconnected = !!arr[11];
        p.speedLevel = arr[12] || 1;
        p.shield = !!arr[13];
        p.hasRemote = !!arr[14];
        p.curse = arr[15] || null;
        p.curseTimer = arr[16] || 0;
        p.revenge = !!arr[17];
      }
    }

    if (Array.isArray(snap.fl)) {
      this.flames = snap.fl.map((arr) => {
        this.addScorch(arr[0], arr[1]);
        return {
          tx: arr[0], ty: arr[1], dirX: arr[2], dirY: arr[3],
          isCenter: !!arr[4], color: arr[5], timer: arr[6], maxTimer: arr[7]
        };
      });
    }

    if (Array.isArray(snap.fb)) {
      this.fallingBlocks = snap.fb.map((arr) => ({
        x: arr[0], y: arr[1], progress: arr[2]
      }));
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

  /* ----- EXPORT / IMPORT COMPLET POUR API EXTERNE ----- */
  exportSnapshot() {
    return JSON.parse(JSON.stringify({
      tick: this.tick,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      roundNumber: this.roundNumber,
      timeRemaining: this.timeRemaining,
      hurryTriggered: this.hurryTriggered,
      scores: this.scores,
      cols: this.cols,
      rows: this.rows,
      grid: this.grid,
      hiddenItems: this.hiddenItems,
      items: this.items,
      players: this.players.map((p) => ({ ...p })),
      bombs: this.bombs.map((b) => ({ ...b, passThroughPlayers: Array.from(b.passThroughPlayers || []) })),
      flames: this.flames,
      fallingBlocks: this.fallingBlocks
    }));
  }

  importSnapshot(snap) {
    if (!snap) return;
    this.tick = snap.tick;
    this.phase = snap.phase;
    this.phaseTimer = snap.phaseTimer;
    this.roundNumber = snap.roundNumber;
    this.timeRemaining = snap.timeRemaining;
    this.hurryTriggered = snap.hurryTriggered;
    this.scores = [...snap.scores];
    this.cols = snap.cols;
    this.rows = snap.rows;
    this.grid = snap.grid.map((r) => [...r]);
    this.hiddenItems = snap.hiddenItems.map((r) => [...r]);
    this.items = snap.items.map((it) => ({ ...it }));
    this.bombs = snap.bombs.map((b) => ({ ...b, passThroughPlayers: new Set(b.passThroughPlayers || []) }));
    this.players = snap.players.map((p) => ({ ...p, targetX: p.x, targetY: p.y }));
    this.flames = snap.flames.map((f) => ({ ...f }));
    this.fallingBlocks = snap.fallingBlocks.map((fb) => ({ ...fb }));
  }
}

const engine = new BombermanEngine();
