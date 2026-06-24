(function () {
  "use strict";

  const CATEGORIES = [
    { key: "ones",     label: "1",      section: "upper" },
    { key: "twos",     label: "2",      section: "upper" },
    { key: "threes",   label: "3",      section: "upper" },
    { key: "fours",    label: "4",      section: "upper" },
    { key: "fives",    label: "5",      section: "upper" },
    { key: "sixes",    label: "6",      section: "upper" },
    { key: "max",      label: "Max",    section: "middle" },
    { key: "min",      label: "Min",    section: "middle" },
    { key: "straight", label: "Kenta",  section: "lower" },
    { key: "triling",  label: "Tril",   section: "lower" },
    { key: "full",     label: "Full",   section: "lower" },
    { key: "poker",    label: "Poker",  section: "lower" },
    { key: "yamb",     label: "Yamb",   section: "lower" },
  ];

  const COLUMNS = ["down", "up", "free", "announce", "first"];
  const MAX_REGULAR_ROLLS = 3;
  const MAX_JOKERS_PER_GAME = 3;
  const LEADERBOARD_KEY = "yamb_sys_top10";

  function emptyScoreSet() {
    const s = {};
    CATEGORIES.forEach((c) => (s[c.key] = null));
    return s;
  }

  function createPlayerState(name) {
    return {
      name: name,
      scores: { down: emptyScoreSet(), up: emptyScoreSet(), free: emptyScoreSet(), announce: emptyScoreSet(), first: emptyScoreSet() },
      jokersRemaining: MAX_JOKERS_PER_GAME,
      jokerUsedThisTurn: false,
      announceTarget: null
    };
  }

  let state = {
    mode: 'single',
    players: [],
    currPIdx: 0,
    dice: [1, 1, 1, 1, 1, 1],
    locked: [false, false, false, false, false, false],
    rollCount: 0,
    isAnimating: false,
    isGameOver: false
  };

  // ----- BODOVANJE (Tvoja nova pravila) -----
  function countDice(dice) {
    const c = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    dice.forEach((d) => c[d]++);
    return c;
  }

  function scoreCategory(catKey, dice) {
    const counts = countDice(dice);
    const sumAll = dice.reduce((a, b) => a + b, 0);

    switch (catKey) {
      case "ones":   return Math.min(5, counts[1]) * 1;
      case "twos":   return Math.min(5, counts[2]) * 2;
      case "threes": return Math.min(5, counts[3]) * 3;
      case "fours":  return Math.min(5, counts[4]) * 4;
      case "fives":  return Math.min(5, counts[5]) * 5;
      case "sixes":  return Math.min(5, counts[6]) * 6;
      case "max":    return sumAll;
      case "min":    return sumAll;
      
      case "straight":
        if ([2,3,4,5,6].every(v => counts[v] > 0) || [1,2,3,4,5].every(v => counts[v] > 0)) {
           if (state.rollCount === 1) return 66;
           if (state.rollCount === 2) return 56;
           return 46;
        }
        return 0;

      case "triling": 
        if (Object.values(counts).some(c => c >= 3)) {
          const val = Object.keys(counts).find(k => counts[k] >= 3);
          return (val * 3) + 20; 
        }
        return 0;

      case "full": {
        const has3 = Object.keys(counts).find(k => counts[k] >= 3);
        const has2 = Object.keys(counts).find(k => counts[k] >= 2 && k !== has3);
        if (has3 && has2) return (has3 * 3 + has2 * 2) + 30;
        return 0;
      }

      case "poker": 
        if (Object.values(counts).some(c => c >= 4)) {
          const val = Object.keys(counts).find(k => counts[k] >= 4);
          return (val * 4) + 40;
        }
        return 0;

      case "yamb": 
        if (Object.values(counts).some(c => c >= 5)) {
          const val = Object.keys(counts).find(k => counts[k] >= 5);
          return (val * 5) + 50;
        }
        return 0;

      default: return 0;
    }
  }

  // --- ZVUKOVI ---
  let audioCtx = null;
  function getAudioCtx() {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function playDiceSound() {
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    for (let i = 0; i < 8; i++) {
      const start = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(180 + Math.random() * 260, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.07);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(start); osc.stop(start + 0.08);
    }
  }

  function playWriteSound() {
    const ctx = getAudioCtx();
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const start = now + i * 0.035;
      const gain = ctx.createGain();
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(400, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.4, start + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.045);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(start); osc.stop(start + 0.05);
    }
  }

  let musicTimer = null;
  let musicGain = null;
  let nextMusicNoteTime = 0;
  const MUSIC_NOTES = [262, 330, 392, 330, 294, 349, 440, 349, 262, 330, 392, 494, 440, 392, 330, 294];
  const MUSIC_BASS = [65, 65, 82, 82, 73, 73, 98, 98];

  function playMusicNote(ctx, time, frequency) {
    if (!musicGain) return;
    const step = Math.floor(time / 0.7);

    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = "sine";
    bass.frequency.setValueAtTime(MUSIC_BASS[step % MUSIC_BASS.length], time);
    bassGain.gain.setValueAtTime(0.0001, time);
    bassGain.gain.exponentialRampToValueAtTime(0.055, time + 0.03);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    bass.connect(bassGain); bassGain.connect(musicGain);
    bass.start(time); bass.stop(time + 0.7);

    const lead = ctx.createOscillator();
    const leadGain = ctx.createGain();
    lead.type = "triangle";
    lead.frequency.setValueAtTime(frequency, time + 0.08);
    lead.detune.setValueAtTime(-8, time + 0.08);
    leadGain.gain.setValueAtTime(0.0001, time + 0.08);
    leadGain.gain.exponentialRampToValueAtTime(0.035, time + 0.13);
    leadGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    lead.connect(leadGain); leadGain.connect(musicGain);
    lead.start(time + 0.08); lead.stop(time + 0.68);
  }

  function scheduleMusic() {
    if (!musicGain) return;

    const ctx = getAudioCtx();
    while (nextMusicNoteTime < ctx.currentTime + 1.2) {
      const step = Math.floor(nextMusicNoteTime / 0.7) % MUSIC_NOTES.length;
      playMusicNote(ctx, nextMusicNoteTime, MUSIC_NOTES[step]);
      nextMusicNoteTime += 0.7;
    }
  }

  function startBackgroundMusic() {
    const ctx = getAudioCtx();
    if (musicGain) return;

    musicGain = ctx.createGain();
    musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    musicGain.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 1.2);
    musicGain.connect(ctx.destination);
    nextMusicNoteTime = ctx.currentTime;
    scheduleMusic();
    musicTimer = setInterval(scheduleMusic, 250);
  }

  function stopBackgroundMusic() {
    if (!musicGain) return;

    const ctx = getAudioCtx();
    const gain = musicGain;
    clearInterval(musicTimer);
    musicTimer = null;
    musicGain = null;
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    setTimeout(() => gain.disconnect(), 450);
  }

  function nextSequentialCategory(pIdx, col) {
    const order = col === "up" ? [...CATEGORIES].slice().reverse() : CATEGORIES;
    for (const cat of order) {
      if (state.players[pIdx].scores[col][cat.key] == null) return cat.key;
    }
    return null;
  }

  function isCellClickable(pIdx, col, catKey) {
    if (state.isAnimating || state.isGameOver || state.rollCount === 0 || pIdx !== state.currPIdx) return false;
    const pState = state.players[pIdx];
    if (pState.scores[col][catKey] != null) return false;
    if (pState.announceTarget && col !== "announce") return false;

    switch (col) {
      case "down": return nextSequentialCategory(pIdx, "down") === catKey;
      case "up": return nextSequentialCategory(pIdx, "up") === catKey;
      case "free": return true;
      case "first": return state.rollCount === 1;
      case "announce":
        if (pState.announceTarget) return pState.announceTarget.cat === catKey;
        return state.rollCount === 1;
      default: return false;
    }
  }

  // ----- UI DOM Reference -----
  const els = {};
  function cacheEls() {
    els.mainMenuScreen = document.getElementById("mainMenuScreen");
    els.gameScreen = document.getElementById("gameScreen");
    els.modeSingleBtn = document.getElementById("modeSingleBtn");
    els.modeMultiBtn = document.getElementById("modeMultiBtn");
    els.p1Name = document.getElementById("p1Name");
    els.p2InputGroup = document.getElementById("p2InputGroup");
    els.p2Name = document.getElementById("p2Name");
    els.startGameBtn = document.getElementById("startGameBtn");
    els.leaderboardList = document.getElementById("leaderboardList");

    els.p1Wrapper = document.getElementById("p1Wrapper");
    els.p2Wrapper = document.getElementById("p2Wrapper");
    els.p1ScoreBody = document.getElementById("p1ScoreBody");
    els.p2ScoreBody = document.getElementById("p2ScoreBody");
    els.p1NameLabel = document.getElementById("p1NameLabel");
    els.p2NameLabel = document.getElementById("p2NameLabel");
    
    els.activeZone = document.getElementById("activeZone");
    els.lockedZone = document.getElementById("lockedZone");
    els.dice = Array.from(document.querySelectorAll(".die"));
    els.rollBtn = document.getElementById("rollBtn");
    els.jokerBtn = document.getElementById("jokerBtn");
    els.jokerCount = document.getElementById("jokerCount");
    els.throwPips = Array.from(document.querySelectorAll(".throw-pip"));
    els.statusLine = document.getElementById("statusLine");
    
    els.gameOverBackdrop = document.getElementById("gameOverBackdrop");
    els.modalTitle = document.getElementById("modalTitle");
    els.finalScoreValue = document.getElementById("finalScoreValue");
    els.returnToMenuBtn = document.getElementById("returnToMenuBtn");
    els.backToMenuBtn = document.getElementById("backToMenuBtn");
  }

  // ----- TABELE -----
  function buildTable(tbodyEl, pIdx) {
    tbodyEl.innerHTML = "";
    CATEGORIES.forEach((cat) => {
      const tr = document.createElement("tr");
      const labelTd = document.createElement("td");
      labelTd.className = "cat-label"; labelTd.textContent = cat.label;
      tr.appendChild(labelTd);

      COLUMNS.forEach((col) => {
        const td = document.createElement("td");
        td.className = "cell"; td.dataset.col = col; td.dataset.cat = cat.key;
        td.addEventListener("click", () => handleCellClick(pIdx, col, cat.key));
        tr.appendChild(td);
      });
      tbodyEl.appendChild(tr);

      if (cat.key === "sixes") tbodyEl.appendChild(buildSummaryRow("upperSum", "Σ", pIdx));
      if (cat.key === "min") tbodyEl.appendChild(buildSummaryRow("midSum", "Sred", pIdx));
    });
    tbodyEl.appendChild(buildSummaryRow("lowerSum", "Σ", pIdx));
    tbodyEl.appendChild(buildSummaryRow("total", "TOTAL", pIdx));
  }

  function buildSummaryRow(key, label, pIdx) {
    const tr = document.createElement("tr");
    tr.className = "summary-row";
    const labelTd = document.createElement("td");
    labelTd.textContent = label; tr.appendChild(labelTd);

    COLUMNS.forEach((col) => {
      const td = document.createElement("td");
      td.className = "summary-cell"; td.dataset.col = col; td.dataset.summary = key;
      tr.appendChild(td);
    });
    return tr;
  }

  function computeTotals(pIdx, col) {
    const scores = state.players[pIdx].scores;
    let upperSum = 0; CATEGORIES.filter(c => c.section === "upper").forEach(c => upperSum += scores[col][c.key] || 0);
    const bonus = upperSum >= 60 ? 30 : 0;

    let midSum = 0;
    if (scores[col].ones != null && scores[col].max != null && scores[col].min != null) {
      midSum = (scores[col].max - scores[col].min) * scores[col].ones;
    }

    let lowerSum = 0; CATEGORIES.filter(c => c.section === "lower").forEach(c => lowerSum += scores[col][c.key] || 0);
    return { upperSum, bonus, midSum, lowerSum, total: upperSum + bonus + midSum + lowerSum };
  }

  function getGrandTotal(pIdx) {
    return COLUMNS.reduce((sum, col) => sum + computeTotals(pIdx, col).total, 0);
  }

  // ----- RENDER -----
  function updateUI() {
    renderPlayerBoard(0, els.p1ScoreBody);
    if (state.mode === 'multi') renderPlayerBoard(1, els.p2ScoreBody);
    
    // Highlight aktivne tabele
    els.p1Wrapper.classList.toggle('inactive', state.currPIdx !== 0);
    if (state.mode === 'multi') els.p2Wrapper.classList.toggle('inactive', state.currPIdx !== 1);
    
    // Tema za kockice i counter (roze za P2)
    els.gameScreen.classList.toggle('player2-turn', state.currPIdx === 1);

    renderDice();
    els.throwPips.forEach((pip) => pip.classList.toggle("used", Number(pip.dataset.n) <= state.rollCount));
    
    const currP = state.players[state.currPIdx];
    els.rollBtn.disabled = state.isAnimating || state.isGameOver || state.rollCount >= MAX_REGULAR_ROLLS;
    els.jokerBtn.disabled = state.isAnimating || state.isGameOver || state.rollCount < MAX_REGULAR_ROLLS || currP.jokerUsedThisTurn || currP.jokersRemaining <= 0;
    els.jokerCount.textContent = `${currP.jokersRemaining}/${MAX_JOKERS_PER_GAME}`;
    
    els.statusLine.textContent = `TURN: ${currP.name.toUpperCase()} | ROLL: ${state.rollCount}/3`;
  }

  function renderPlayerBoard(pIdx, tbodyEl) {
    const scores = state.players[pIdx].scores;
    const isCurrP = (pIdx === state.currPIdx);

    CATEGORIES.forEach((cat) => {
      COLUMNS.forEach((col) => {
        const td = tbodyEl.querySelector(`td.cell[data-col="${col}"][data-cat="${cat.key}"]`);
        if (!td) return;
        
        td.className = "cell";
        td.textContent = "";

        if (scores[col][cat.key] != null) {
          td.textContent = scores[col][cat.key]; 
          td.classList.add("filled"); 
          return;
        }

        if (state.players[pIdx].announceTarget && col === "announce" && state.players[pIdx].announceTarget.cat === cat.key) {
          td.classList.add("announce-target");
        }

        if (isCellClickable(pIdx, col, cat.key)) {
          td.classList.add("clickable");
          if (state.rollCount > 0) {
            const potential = scoreCategory(cat.key, state.dice);
            const isStrict = (col === "down" || col === "up" || (col === "announce" && state.players[pIdx].announceTarget?.cat === cat.key));
            if (potential > 0 || isStrict) {
              td.textContent = potential;
              td.classList.add("preview");
            }
          }
        } else if (state.rollCount > 0 && isCurrP) {
          td.classList.add("col-locked");
        }
      });
    });

    COLUMNS.forEach((col) => {
      const t = computeTotals(pIdx, col);
      tbodyEl.querySelector(`td.summary-cell[data-col="${col}"][data-summary="upperSum"]`).textContent = t.upperSum + (t.bonus ? " +30" : "");
      tbodyEl.querySelector(`td.summary-cell[data-col="${col}"][data-summary="midSum"]`).textContent = (scores[col].ones != null && scores[col].max != null && scores[col].min != null) ? t.midSum : "";
      tbodyEl.querySelector(`td.summary-cell[data-col="${col}"][data-summary="lowerSum"]`).textContent = t.lowerSum || "";
      tbodyEl.querySelector(`td.summary-cell[data-col="${col}"][data-summary="total"]`).textContent = t.total || 0;
    });
  }

  function renderDice() {
    els.dice.forEach((el, i) => {
      el.dataset.value = state.dice[i];
      el.classList.toggle("idle", state.rollCount === 0 && !state.isAnimating);
      if (state.locked[i]) els.lockedZone.appendChild(el);
      else els.activeZone.appendChild(el);
    });
  }

  // ----- AKCIJE -----
  function rollDice(isJoker = false) {
    if (state.isAnimating || state.isGameOver) return;
    if (!isJoker && state.rollCount >= MAX_REGULAR_ROLLS) return;

    playDiceSound();
    state.isAnimating = true; updateUI();
    const indicesToRoll = [0, 1, 2, 3, 4, 5].filter(i => !state.locked[i]);
    
    if (indicesToRoll.length === 0) {
      state.rollCount++; state.isAnimating = false; updateUI(); return;
    }

    let remaining = indicesToRoll.length;
    indicesToRoll.forEach(i => {
      const el = els.dice[i];
      const flicker = setInterval(() => el.dataset.value = 1 + Math.floor(Math.random() * 6), 50);
      setTimeout(() => {
        clearInterval(flicker);
        state.dice[i] = 1 + Math.floor(Math.random() * 6);
        remaining--;
        if (remaining === 0) { state.rollCount++; state.isAnimating = false; updateUI(); }
      }, 300 + Math.random() * 200);
    });
  }

  function toggleLock(i) {
    if (state.isAnimating || state.isGameOver || state.rollCount === 0) return;
    state.locked[i] = !state.locked[i];
    updateUI();
  }

  function handleCellClick(pIdx, col, catKey) {
    if (!isCellClickable(pIdx, col, catKey)) return;
    
    const currP = state.players[pIdx];
    if (col === "announce" && !currP.announceTarget) {
      currP.announceTarget = { cat: catKey }; 
      updateUI(); 
      return;
    }
    
    currP.scores[col][catKey] = scoreCategory(catKey, state.dice);
    playWriteSound();
    endTurn(); 
    checkGameOver();
  }

  function endTurn() {
    state.locked = [false, false, false, false, false, false];
    state.rollCount = 0; 
    state.players[state.currPIdx].jokerUsedThisTurn = false; 
    state.players[state.currPIdx].announceTarget = null;
    
    if (state.mode === 'multi') {
      state.currPIdx = state.currPIdx === 0 ? 1 : 0;
    }
    updateUI();
  }

  function checkGameOver() {
    const p = state.currPIdx; // Trenutni igrac (onaj koji je upravo završio potez je onaj PRIJE endTurn, ali smo vec switchovali!)
    // Provjerićemo prosto da li su svi puni
    const isP1Full = isBoardFull(0);
    
    if (state.mode === 'single' && isP1Full) {
      endGame();
    } else if (state.mode === 'multi' && isP1Full && isBoardFull(1)) {
      endGame();
    }
  }

  function isBoardFull(pIdx) {
    let filled = 0;
    COLUMNS.forEach(col => CATEGORIES.forEach(cat => { if (state.players[pIdx].scores[col][cat.key] != null) filled++; }));
    return filled === COLUMNS.length * CATEGORIES.length;
  }

  function endGame() {
    state.isGameOver = true;
    if (state.mode === 'single') {
      const score = getGrandTotal(0);
      els.modalTitle.textContent = "SIMULACIJA ZAVRŠENA";
      els.finalScoreValue.textContent = score;
      addLeaderboardEntry(state.players[0].name, score);
    } else {
      const p1S = getGrandTotal(0);
      const p2S = getGrandTotal(1);
      if (p1S > p2S) els.modalTitle.textContent = `${state.players[0].name} POBJEĐUJE!`;
      else if (p2S > p1S) els.modalTitle.textContent = `${state.players[1].name} POBJEĐUJE!`;
      else els.modalTitle.textContent = "NERIJEŠENO!";
      els.finalScoreValue.textContent = `${p1S} - ${p2S}`;
    }
    els.gameOverBackdrop.classList.add("open");
  }

  // ----- MENU & LEADERBOARD -----
  function initGameMode(mode) {
    state.mode = mode;
    state.players = [createPlayerState(els.p1Name.value.trim() || "PLAYER 1")];
    if (mode === 'multi') state.players.push(createPlayerState(els.p2Name.value.trim() || "PLAYER 2"));
    
    state.currPIdx = 0;
    state.dice = [1, 1, 1, 1, 1, 1];
    state.locked = [false, false, false, false, false, false];
    state.rollCount = 0;
    state.isGameOver = false;

    els.p1NameLabel.textContent = state.players[0].name.toUpperCase();
    buildTable(els.p1ScoreBody, 0);

    if (mode === 'multi') {
      els.p2NameLabel.textContent = state.players[1].name.toUpperCase();
      els.p2Wrapper.style.display = 'block';
      buildTable(els.p2ScoreBody, 1);
    } else {
      els.p2Wrapper.style.display = 'none';
    }

    els.mainMenuScreen.classList.remove('active');
    els.gameScreen.classList.add('active');
    updateUI();
  }

  function loadLeaderboard() {
    try { const raw = localStorage.getItem(LEADERBOARD_KEY); return raw ? JSON.parse(raw) : []; } catch(e) { return []; }
  }
  function addLeaderboardEntry(name, score) {
    const list = loadLeaderboard();
    list.push({ name: name.slice(0, 15), score });
    list.sort((a, b) => b.score - a.score);
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(list.slice(0, 10)));
    renderLeaderboard();
  }
  function renderLeaderboard() {
    const list = loadLeaderboard();
    els.leaderboardList.innerHTML = list.length ? "" : `<li class="leaderboard-empty">No records found.</li>`;
    list.forEach((entry, i) => {
      els.leaderboardList.innerHTML += `<li><span>${i+1}. ${entry.name}</span> <span class="lb-score">${entry.score}</span></li>`;
    });
  }

  // ----- INIT -----
  function init() {
    cacheEls(); renderLeaderboard();

    // Dodaj ovo: Muzika kreće na prvi klik bilo gdje na ekranu
    document.body.addEventListener('click', () => {
      startBackgroundMusic();
    }, { once: true }); // { once: true } znači da će se ovo desiti samo jednom
    
    els.modeSingleBtn.addEventListener('click', () => {
      els.modeSingleBtn.classList.add('active'); els.modeMultiBtn.classList.remove('active');
      els.p2InputGroup.style.display = 'none'; state.mode = 'single';
    });
    els.modeMultiBtn.addEventListener('click', () => {
      els.modeMultiBtn.classList.add('active'); els.modeSingleBtn.classList.remove('active');
      els.p2InputGroup.style.display = 'block'; state.mode = 'multi';
    });

    els.startGameBtn.addEventListener('click', () => initGameMode(state.mode));
    
    els.rollBtn.addEventListener("click", () => rollDice(false));
    els.jokerBtn.addEventListener("click", () => { state.players[state.currPIdx].jokerUsedThisTurn = true; state.players[state.currPIdx].jokersRemaining--; rollDice(true); });
    els.dice.forEach((el, i) => el.addEventListener("click", () => toggleLock(i)));
    
    const goHome = () => {
      stopBackgroundMusic();
      els.gameOverBackdrop.classList.remove("open");
      els.gameScreen.classList.remove('active');
      els.mainMenuScreen.classList.add('active');
      renderLeaderboard();
    };
    els.returnToMenuBtn.addEventListener('click', goHome);
    els.backToMenuBtn.addEventListener('click', () => { if(confirm("Abort current simulation?")) goHome(); });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
