(function () {
  const socket = io();

  let catalog = { roles: {}, presets: {} };
  let state = null;
  let session = JSON.parse(localStorage.getItem('onuw_session') || 'null');
  let timerInterval = null;
  let lastNotifiedStepKey = null;
  let cardFlipped = false;

  // Ephemeral selection state for night actions
  let nightSelection = {
    mode: 'player', // for seer: 'player' | 'center'
    targetIds: [],
    centerIndices: []
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(msg, isInfo = false) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isInfo ? ' info' : '');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.classList.remove('show');
    }, 3200);
  }

  function showView(name) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = $(`view-${name}`);
    if (target) target.classList.add('active');
    $('topbar').hidden = (name === 'home');
  }

  function teamLabel(team) {
    if (team === 'werewolf') return 'Kurtadam Takımı';
    if (team === 'tanner') return 'Tek Başına (Tabakçı)';
    if (team === 'dynamic') return 'Kopyaladığı Takım';
    return 'Köy Takımı';
  }

  function teamClass(team) {
    if (team === 'werewolf') return 'team-wolf';
    if (team === 'tanner') return 'team-tanner';
    return 'team-village';
  }

  function formatTime(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function updateTimers() {
    if (!state || !state.phaseEndsAt) return;
    const rem = Math.max(0, state.phaseEndsAt - Date.now());
    if (state.phase === 'night') {
      $('night-timer').textContent = `${Math.ceil(rem / 1000)} sn`;
    } else if (state.phase === 'discussion') {
      const el = $('discussion-timer');
      el.textContent = formatTime(rem);
      el.classList.toggle('urgent', rem < 30000);
    } else if (state.phase === 'voting') {
      $('voting-timer').textContent = formatTime(rem);
    }
  }

  function startTimerLoop() {
    if (timerInterval) clearInterval(timerInterval);
    updateTimers();
    timerInterval = setInterval(updateTimers, 300);
  }

  // Build Rules Modal content
  function renderRulesModal() {
    const container = $('rules-list');
    container.innerHTML = '';
    const ordered = Object.values(catalog.roles).sort((a, b) => {
      const wa = a.wakeOrder ?? 99;
      const wb = b.wakeOrder ?? 99;
      return wa - wb;
    });
    for (const role of ordered) {
      const div = document.createElement('div');
      div.className = 'rule-item';
      const orderTag = role.wakeOrder ? `${role.wakeOrder}. Gece Sırası` : 'Gece uyanmaz';
      const thumb = role.image
        ? `<img src="${role.image}" alt="${escapeHtml(role.name)}" class="role-thumb role-thumb-lg">`
        : `<span style="font-size:1.9rem; width:44px; text-align:center; flex-shrink:0;">${role.emoji}</span>`;
      div.innerHTML = `
        <div class="rule-item-flex">
          ${thumb}
          <div class="rule-item-body">
            <strong>${role.name} <span class="muted" style="font-weight:400; font-size:0.78rem;">· ${orderTag} · ${teamLabel(role.team)}</span></strong>
            <p>${role.rules}</p>
          </div>
        </div>
      `;
      container.appendChild(div);
    }
  }

  // --- Render Views ---

  function renderLobby() {
    $('topbar-room').textContent = `ODA ${state.code}`;
    $('lobby-code').textContent = state.code;
    $('lobby-player-count').textContent = state.players.length;

    const playersEl = $('lobby-players');
    playersEl.innerHTML = '';
    for (const p of state.players) {
      const chip = document.createElement('div');
      chip.className = 'player-chip' + (p.connected ? '' : ' offline');
      chip.innerHTML = `
        <span class="player-chip-name">${escapeHtml(p.name)}</span>
        ${p.isHost ? '<span class="player-badge">★ Kurucu</span>' : ''}
      `;
      playersEl.appendChild(chip);
    }

    const isHost = state.me?.isHost;
    const required = state.players.length + 3;
    const selected = state.selectedRoles || [];
    const counts = {};
    for (const r of selected) counts[r] = (counts[r] || 0) + 1;

    const statusEl = $('role-count-status');
    const isCountOk = state.players.length >= 3 && selected.length === required;
    statusEl.innerHTML = `<strong class="${isCountOk ? 'ok' : 'warn'}">${selected.length} / ${required} kart</strong>`;

    const rolesEl = $('lobby-roles');
    rolesEl.innerHTML = '';
    const orderedRoles = Object.values(catalog.roles).sort((a, b) => (a.wakeOrder ?? 99) - (b.wakeOrder ?? 99));
    for (const role of orderedRoles) {
      const count = counts[role.id] || 0;
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `role-tile ${teamClass(role.team)}${count > 0 ? ' selected' : ''}`;
      tile.disabled = !isHost;
      const iconHtml = role.image
        ? `<img src="${role.image}" alt="${escapeHtml(role.name)}" class="role-thumb">`
        : `<span class="role-tile-emoji">${role.emoji}</span>`;
      tile.innerHTML = `
        <span class="role-tile-left">
          ${iconHtml}
          <span class="role-tile-name">${role.name}</span>
        </span>
        <span class="role-tile-count">${count > 0 ? count : '+'}</span>
      `;
      tile.onclick = () => {
        if (!isHost) return;
        const next = [...selected];
        if (count < role.maxCount) {
          next.push(role.id);
        } else {
          // Remove all instances of this role to cycle back to 0 cleanly
          const filtered = next.filter(x => x !== role.id);
          socket.emit('lobby:setRoles', { roles: filtered });
          return;
        }
        socket.emit('lobby:setRoles', { roles: next });
      };
      rolesEl.appendChild(tile);
    }

    $('host-role-controls').style.display = isHost ? 'grid' : 'none';
    document.querySelectorAll('#duration-picker .duration-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.sec) === state.discussionSeconds);
    });

    const startBtn = $('btn-start-game');
    const hintEl = $('lobby-hint');
    if (isHost) {
      startBtn.hidden = false;
      startBtn.disabled = !isCountOk;
      if (state.players.length < 3) {
        hintEl.textContent = 'Başlamak için en az 3 oyuncu gerekli.';
      } else if (selected.length !== required) {
        hintEl.textContent = `${state.players.length} oyuncu için tam ${required} kart seçmelisin.`;
      } else {
        hintEl.textContent = 'Herkes hazırsa oyunu başlatabilirsin.';
      }
    } else {
      startBtn.hidden = true;
      hintEl.textContent = 'Oda kurucusunun oyunu başlatması bekleniyor…';
    }
  }

  function renderRoleReveal() {
    $('topbar-room').textContent = `ODA ${state.code}`;
    const role = catalog.roles[state.me?.initialRole];
    if (role) {
      const back = $('reveal-card-back');
      const art = $('reveal-art');
      const fallback = $('reveal-fallback');
      const metaBelow = $('reveal-meta-below');

      if (role.image) {
        back.className = `flip-face flip-back has-art ${teamClass(role.team)}`;
        art.src = role.image;
        art.alt = role.name;
        art.hidden = false;
        fallback.hidden = true;
        $('reveal-below-name').textContent = role.name;
        $('reveal-below-team').textContent = teamLabel(role.team);
        $('reveal-below-desc').textContent = role.shortDesc;
        metaBelow.hidden = !cardFlipped;
      } else {
        back.className = `flip-face flip-back ${teamClass(role.team)}`;
        art.hidden = true;
        fallback.hidden = false;
        metaBelow.hidden = true;
        $('reveal-emoji').textContent = role.emoji;
        $('reveal-name').textContent = role.name;
        $('reveal-team').textContent = teamLabel(role.team);
        $('reveal-desc').textContent = role.shortDesc;
      }
    }
    const flipCard = $('flip-card');
    flipCard.classList.toggle('flipped', cardFlipped);

    const confirmBtn = $('btn-confirm-role');
    if (state.me?.hasSeenInitialRole) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Hazırsın — Diğerleri Bekleniyor';
    } else {
      confirmBtn.disabled = !cardFlipped;
      confirmBtn.textContent = 'Gördüm, Hazırım';
    }

    const readyCount = state.players.filter(p => p.hasSeenInitialRole).length;
    $('reveal-wait-text').textContent = `${readyCount} / ${state.players.length} oyuncu kartını gördü.`;
  }

  function renderNight() {
    $('topbar-room').textContent = `ODA ${state.code}`;
    const n = state.night;
    if (!n) return;
    $('night-step-label').textContent = `${n.currentRoleEmoji} ${n.currentRoleLabel} (${n.stepIndex + 1}/${n.totalSteps})`;
    const pct = n.totalSteps > 0 ? Math.round(((n.stepIndex + 1) / n.totalSteps) * 100) : 0;
    $('night-progress-fill').style.width = `${pct}%`;

    const content = $('night-content');
    const stepKey = `${n.stepIndex}:${n.prompt?.subRole || ''}`;

    if (n.isMyTurn && n.prompt) {
      if (lastNotifiedStepKey !== stepKey) {
        lastNotifiedStepKey = stepKey;
        nightSelection = { mode: 'player', targetIds: [], centerIndices: [] };
        window.soundFX.play('your_turn');
      }
      renderNightPrompt(content, n.prompt);
    } else {
      content.innerHTML = `
        <div class="night-sleep-box">
          <div class="night-moon">🌙</div>
          <h2 class="section-title">Gözlerin Kapalı…</h2>
          <p class="muted small" style="max-width:280px; line-height:1.5;">
            Şu an <strong>${escapeHtml(n.currentRoleLabel)}</strong> uyanıyor. Sıra sana geldiğinde telefonun titreyecek ve bilgi verecek.
          </p>
        </div>
      `;
    }

    // Show private info gathered so far
    const feed = $('night-info-feed');
    const notes = state.me?.nightInfo || [];
    if (notes.length > 0) {
      feed.innerHTML = `<h3 class="sub-title">Gece Edindiğin Bilgiler</h3>` +
        notes.map(item => `<div class="info-box">${escapeHtml(item.text)}</div>`).join('');
    } else {
      feed.innerHTML = '';
    }
  }

  function renderNightPrompt(container, p) {
    const submitAction = (payload) => {
      socket.emit('night:action', payload, (res) => {
        if (!res.ok) {
          showToast(res.error);
        } else if (res.revealMessage) {
          showToast(res.revealMessage, true);
        }
      });
    };

    const card = document.createElement('div');
    card.className = 'night-active-card';
    card.innerHTML = `
      <div style="text-align:center; margin-bottom:10px;">
        <div style="font-size:2.4rem; line-height:1.1;">${p.emoji}</div>
        <h2 class="section-title" style="margin:6px 0 4px;">${escapeHtml(p.title)}</h2>
        <p class="small muted" style="margin:0; line-height:1.45;">${escapeHtml(p.instruction)}</p>
      </div>
    `;

    // Acknowledge-only (Werewolf with partner, Minion, Mason, Insomniac)
    if (p.actionType === 'acknowledge') {
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary mt-3';
      btn.textContent = 'Tamam, Gördüm';
      btn.onclick = () => submitAction({});
      card.appendChild(btn);
    }

    // Lone Wolf (optional center peek)
    if (p.actionType === 'lone_wolf') {
      const grid = document.createElement('div');
      grid.className = 'target-grid center-grid';
      [0, 1, 2].forEach(i => {
        const b = document.createElement('button');
        b.className = 'target-btn';
        b.textContent = `Orta ${i + 1}`;
        b.onclick = () => submitAction({ centerIndex: i });
        grid.appendChild(b);
      });
      card.appendChild(grid);
      const skip = document.createElement('button');
      skip.className = 'btn btn-secondary mt-2';
      skip.textContent = 'Bakmadan Geç';
      skip.onclick = () => submitAction({});
      card.appendChild(skip);
    }

    // Doppelganger pick OR Robber
    if (p.actionType === 'doppelganger_pick' || p.actionType === 'robber') {
      const grid = document.createElement('div');
      grid.className = 'target-grid';
      p.otherPlayers.forEach(pl => {
        const b = document.createElement('button');
        b.className = 'target-btn';
        b.textContent = pl.name;
        b.onclick = () => submitAction({ targetPlayerId: pl.id });
        grid.appendChild(b);
      });
      card.appendChild(grid);
      if (p.actionType === 'robber') {
        const skip = document.createElement('button');
        skip.className = 'btn btn-secondary mt-2';
        skip.textContent = 'Kart Çalma (Pas)';
        skip.onclick = () => submitAction({ skip: true });
        card.appendChild(skip);
      }
    }

    // Drunk (center card swap without looking)
    if (p.actionType === 'drunk') {
      const grid = document.createElement('div');
      grid.className = 'target-grid center-grid';
      [0, 1, 2].forEach(i => {
        const b = document.createElement('button');
        b.className = 'target-btn';
        b.textContent = `Orta ${i + 1}`;
        b.onclick = () => submitAction({ centerIndex: i });
        grid.appendChild(b);
      });
      card.appendChild(grid);
    }

    // Seer (1 player OR 2 center cards)
    if (p.actionType === 'seer') {
      const modeRow = document.createElement('div');
      modeRow.className = 'duration-row mb-2 mt-2';
      modeRow.innerHTML = `
        <button type="button" class="duration-btn ${nightSelection.mode === 'player' ? 'active' : ''}" id="seer-mode-player">1 Oyuncu</button>
        <button type="button" class="duration-btn ${nightSelection.mode === 'center' ? 'active' : ''}" id="seer-mode-center">Ortadan 2 Kart</button>
      `;
      card.appendChild(modeRow);

      if (nightSelection.mode === 'player') {
        const grid = document.createElement('div');
        grid.className = 'target-grid';
        p.otherPlayers.forEach(pl => {
          const b = document.createElement('button');
          b.className = 'target-btn';
          b.textContent = pl.name;
          b.onclick = () => submitAction({ mode: 'player', targetPlayerId: pl.id });
          grid.appendChild(b);
        });
        card.appendChild(grid);
      } else {
        const grid = document.createElement('div');
        grid.className = 'target-grid center-grid';
        [0, 1, 2].forEach(i => {
          const b = document.createElement('button');
          const sel = nightSelection.centerIndices.includes(i);
          b.className = 'target-btn' + (sel ? ' selected' : '');
          b.textContent = `Orta ${i + 1}`;
          b.onclick = () => {
            if (sel) {
              nightSelection.centerIndices = nightSelection.centerIndices.filter(x => x !== i);
            } else if (nightSelection.centerIndices.length < 2) {
              nightSelection.centerIndices.push(i);
            }
            renderNightPrompt(container, p);
          };
          grid.appendChild(b);
        });
        card.appendChild(grid);

        const go = document.createElement('button');
        go.className = 'btn btn-primary';
        go.disabled = nightSelection.centerIndices.length !== 2;
        go.textContent = 'Seçili 2 Kartı Gör';
        go.onclick = () => submitAction({ mode: 'center', centerIndices: nightSelection.centerIndices });
        card.appendChild(go);
      }

      modeRow.querySelector('#seer-mode-player').onclick = () => {
        nightSelection.mode = 'player';
        nightSelection.centerIndices = [];
        renderNightPrompt(container, p);
      };
      modeRow.querySelector('#seer-mode-center').onclick = () => {
        nightSelection.mode = 'center';
        nightSelection.centerIndices = [];
        renderNightPrompt(container, p);
      };
    }

    // Troublemaker (pick 2 other players)
    if (p.actionType === 'troublemaker') {
      const grid = document.createElement('div');
      grid.className = 'target-grid';
      p.otherPlayers.forEach(pl => {
        const sel = nightSelection.targetIds.includes(pl.id);
        const b = document.createElement('button');
        b.className = 'target-btn' + (sel ? ' selected' : '');
        b.textContent = pl.name;
        b.onclick = () => {
          if (sel) {
            nightSelection.targetIds = nightSelection.targetIds.filter(x => x !== pl.id);
          } else if (nightSelection.targetIds.length < 2) {
            nightSelection.targetIds.push(pl.id);
          }
          renderNightPrompt(container, p);
        };
        grid.appendChild(b);
      });
      card.appendChild(grid);

      const go = document.createElement('button');
      go.className = 'btn btn-primary';
      go.disabled = nightSelection.targetIds.length !== 2;
      go.textContent = 'Seçili 2 Kartı Değiştir';
      go.onclick = () => submitAction({ targetPlayerIds: nightSelection.targetIds });
      card.appendChild(go);

      const skip = document.createElement('button');
      skip.className = 'btn btn-secondary mt-2';
      skip.textContent = 'Takas Yapma (Pas)';
      skip.onclick = () => submitAction({ skip: true });
      card.appendChild(skip);
    }

    container.innerHTML = '';
    container.appendChild(card);
  }

  function renderDiscussion() {
    $('topbar-room').textContent = `ODA ${state.code}`;

    // My private notes
    const notes = state.me?.nightInfo || [];
    const notesPanel = $('discussion-my-notes');
    if (notes.length > 0) {
      notesPanel.hidden = false;
      $('discussion-notes-list').innerHTML = notes
        .map(item => `<div class="info-box">${escapeHtml(item.text)}</div>`)
        .join('');
    } else {
      notesPanel.hidden = true;
    }

    // Roles in play
    const rolesEl = $('discussion-roles');
    rolesEl.innerHTML = '';
    state.selectedRoles.forEach(rId => {
      const r = catalog.roles[rId];
      if (!r) return;
      const chip = document.createElement('span');
      const cls = r.team === 'werewolf' ? 'wolf' : (r.team === 'tanner' ? 'tanner' : '');
      chip.className = `role-chip ${cls}`;
      chip.textContent = `${r.emoji} ${r.name}`;
      rolesEl.appendChild(chip);
    });

    // Players ready status
    const connected = state.players.filter(p => p.connected);
    const readyCount = connected.filter(p => p.readyToVote).length;
    $('ready-count').textContent = `${readyCount}/${connected.length}`;

    const playersEl = $('discussion-players');
    playersEl.innerHTML = '';
    state.players.forEach(p => {
      const chip = document.createElement('div');
      chip.className = 'player-chip' + (p.readyToVote ? ' ready' : '');
      chip.innerHTML = `
        <span class="player-chip-name">${escapeHtml(p.name)}</span>
        <span class="player-badge">${p.readyToVote ? '✓ Hazır' : ''}</span>
      `;
      playersEl.appendChild(chip);
    });

    const readyBtn = $('btn-ready-vote');
    readyBtn.textContent = state.me?.readyToVote ? 'Hazır İşaretini Kaldır' : 'Oy Kullanmaya Hazırım';
    readyBtn.className = state.me?.readyToVote ? 'btn btn-secondary' : 'btn btn-primary';

    $('btn-force-vote').hidden = !state.me?.isHost;
  }

  function renderVoting() {
    $('topbar-room').textContent = `ODA ${state.code}`;
    const votedCount = state.players.filter(p => p.hasVoted).length;
    $('voted-count').textContent = `${votedCount}/${state.players.length}`;

    const grid = $('voting-targets');
    grid.innerHTML = '';
    state.players
      .filter(p => p.id !== state.me?.id)
      .forEach(p => {
        const b = document.createElement('button');
        const isMine = state.me?.voteTargetId === p.id;
        b.className = 'target-btn' + (isMine ? ' vote-selected' : '');
        b.textContent = (isMine ? '🎯 ' : '') + p.name;
        b.onclick = () => {
          socket.emit('voting:cast', { targetId: p.id }, (res) => {
            if (!res.ok) showToast(res.error);
          });
        };
        grid.appendChild(b);
      });

    if (state.me?.voteTargetId) {
      const target = state.players.find(p => p.id === state.me.voteTargetId);
      $('voting-status').textContent = `${target?.name || ''} oyuncusuna oy verdin. Değiştirmek için başka birine dokunabilirsin.`;
    } else {
      $('voting-status').textContent = 'Henüz oy kullanmadın.';
    }
  }

  function renderResults() {
    $('topbar-room').textContent = `ODA ${state.code}`;
    const res = state.results;
    if (!res) return;

    const myRes = res.players.find(p => p.id === state.me?.id);
    const banner = $('result-banner');
    banner.className = 'result-banner ' + (myRes?.won ? 'win' : 'lose');
    $('result-headline').textContent = myRes?.won ? 'KAZANDIN!' : 'KAYBETTİN';
    $('result-summary').textContent = res.summary;

    const hunterAlert = $('result-hunter-alert');
    if (res.hunterKills?.length > 0) {
      hunterAlert.hidden = false;
      hunterAlert.textContent = res.hunterKills
        .map(k => `🏹 Avcı (${k.hunterName}) ölürken ${k.victimName} oyuncusunu da vurdu!`)
        .join(' ');
    } else {
      hunterAlert.hidden = true;
    }

    const listEl = $('result-players');
    listEl.innerHTML = '';
    res.players.forEach(p => {
      const initR = catalog.roles[p.initialRole];
      const currR = catalog.roles[p.currentRole];
      const changed = p.initialRole !== p.currentRole;
      const row = document.createElement('div');
      row.className = 'result-row' + (p.eliminated ? ' eliminated' : '') + (p.won ? ' won' : '');
      row.innerHTML = `
        <div style="min-width:0;">
          <div style="font-weight:600;">
            ${p.eliminated ? '💀 ' : ''}${escapeHtml(p.name)}
            ${p.won ? '<span style="color:#7bd1a8; font-size:0.75rem; margin-left:4px;">Kazandı</span>' : ''}
          </div>
          <div class="result-meta">
            ${changed
              ? `${initR?.emoji || ''} ${initR?.name || ''} → <strong>${currR?.emoji || ''} ${currR?.name || ''}</strong>`
              : `${currR?.emoji || ''} ${currR?.name || ''}`}
            · Oy verdiği: ${escapeHtml(p.voteTargetName || '—')}
          </div>
        </div>
        <div style="text-align:right; flex-shrink:0;">
          <strong style="font-size:1.05rem;">${p.votesReceived}</strong>
          <div class="result-meta">oy</div>
        </div>
      `;
      listEl.appendChild(row);
    });

    const centerEl = $('result-center');
    centerEl.innerHTML = '';
    res.centerCards.forEach((rId, idx) => {
      const r = catalog.roles[rId];
      const box = document.createElement('div');
      box.className = 'center-card-box';
      const visual = r?.image
        ? `<img src="${r.image}" alt="${escapeHtml(r.name)}" class="center-card-art">`
        : `<span class="emoji">${r?.emoji || '🃏'}</span>`;
      box.innerHTML = `
        ${visual}
        <strong>${r?.name || rId}</strong>
        <div class="result-meta">Orta ${idx + 1}</div>
      `;
      centerEl.appendChild(box);
    });

    const logEl = $('result-log');
    if (res.nightLog?.length > 0) {
      logEl.innerHTML = res.nightLog.map(line => `<li>${escapeHtml(line)}</li>`).join('');
    } else {
      logEl.innerHTML = '<li>Gece kayda değer bir kart değişimi olmadı.</li>';
    }

    $('btn-rematch').hidden = !state.me?.isHost;
    $('result-wait-host').hidden = !!state.me?.isHost;
  }

  function render() {
    if (!state) {
      showView('home');
      return;
    }
    showView(state.phase);
    if (state.phase !== 'role_reveal') cardFlipped = false;
    if (state.phase !== 'night') lastNotifiedStepKey = null;

    switch (state.phase) {
      case 'lobby': renderLobby(); break;
      case 'role_reveal': renderRoleReveal(); break;
      case 'night': renderNight(); break;
      case 'discussion': renderDiscussion(); break;
      case 'voting': renderVoting(); break;
      case 'results': renderResults(); break;
    }
    startTimerLoop();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function saveSession(code, playerId, name) {
    session = { code, playerId, name };
    localStorage.setItem('onuw_session', JSON.stringify(session));
  }

  function clearSession() {
    session = null;
    state = null;
    localStorage.removeItem('onuw_session');
  }

  // --- Event Listeners ---

  $('btn-create-room').onclick = () => {
    const name = $('input-name').value.trim();
    if (!name) return showToast('Lütfen önce adını gir.');
    window.soundFX.ensure();
    socket.emit('room:create', { name }, (res) => {
      if (!res.ok) return showToast(res.error);
      saveSession(res.code, res.playerId, name);
    });
  };

  $('btn-join-room').onclick = () => {
    const name = $('input-name').value.trim();
    const code = $('input-code').value.trim().toUpperCase();
    if (!name) return showToast('Lütfen önce adını gir.');
    if (code.length !== 4) return showToast('4 haneli oda kodunu gir.');
    window.soundFX.ensure();
    socket.emit('room:join', { code, name }, (res) => {
      if (!res.ok) return showToast(res.error);
      saveSession(res.code, res.playerId, name);
    });
  };

  $('input-code').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });

  $('btn-copy-link').onclick = async () => {
    const url = `${location.origin}/?room=${state.code}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Davet linki kopyalandı!', true);
    } catch (_) {
      showToast(`Oda kodu: ${state.code}`, true);
    }
  };

  $('btn-preset-roles').onclick = () => socket.emit('lobby:applyPreset');

  document.querySelectorAll('#duration-picker .duration-btn').forEach(btn => {
    btn.onclick = () => {
      if (!state?.me?.isHost) return;
      socket.emit('lobby:setDuration', { seconds: Number(btn.dataset.sec) });
    };
  });

  $('btn-start-game').onclick = () => {
    socket.emit('game:start', {}, (res) => {
      if (!res.ok) showToast(res.error);
    });
  };

  $('flip-card').onclick = () => {
    cardFlipped = !cardFlipped;
    window.soundFX.vibrate(25);
    renderRoleReveal();
  };

  $('btn-confirm-role').onclick = () => {
    socket.emit('game:confirmRole');
  };

  $('btn-ready-vote').onclick = () => {
    socket.emit('discussion:readyToVote');
  };

  $('btn-force-vote').onclick = () => {
    socket.emit('discussion:startVoting');
  };

  $('btn-rematch').onclick = () => {
    socket.emit('game:rematch');
  };

  $('btn-leave').onclick = () => {
    socket.emit('room:leave');
    clearSession();
    showView('home');
  };

  function updateVoiceBtn() {
    const active = window.soundFX.isVoiceActive(!!state?.me?.isHost);
    const btn = $('btn-voice');
    if (!btn) return;
    btn.textContent = active ? '🎙️' : '🔇';
    btn.style.opacity = active ? '1' : '0.55';
    btn.title = active ? 'Sesli Anlatıcı Açık (Kapatmak için dokun)' : 'Sesli Anlatıcı Kapalı (Açmak için dokun)';
  }

  $('btn-voice').onclick = () => {
    const enabled = window.soundFX.toggleVoice(!!state?.me?.isHost);
    updateVoiceBtn();
    showToast(enabled ? 'Türkçe sesli anlatıcı açıldı' : 'Sesli anlatıcı kapatıldı', true);
  };

  $('btn-sound').onclick = () => {
    const enabled = window.soundFX.toggle();
    $('btn-sound').textContent = enabled ? '🔊' : '🔇';
    showToast(enabled ? 'Sesler açıldı' : 'Sesler kapatıldı', true);
  };

  const openRules = () => $('rules-modal').classList.add('open');
  const closeRules = () => $('rules-modal').classList.remove('open');
  $('btn-rules').onclick = openRules;
  $('btn-home-rules').onclick = openRules;
  $('btn-close-rules').onclick = closeRules;
  $('rules-modal').onclick = (e) => {
    if (e.target === $('rules-modal')) closeRules();
  };

  // --- Socket Events ---

  socket.on('catalog', (data) => {
    catalog = data;
    renderRulesModal();
  });

  socket.on('room:state', (nextState) => {
    state = nextState;
    render();
    updateVoiceBtn();
  });

  socket.on('sfx', (payload) => {
    window.soundFX.play(payload.type, {
      role: payload.role,
      stepId: payload.stepId,
      isHost: !!state?.me?.isHost
    });
  });

  socket.on('connect', () => {
    // Check URL invite code
    const params = new URLSearchParams(location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      $('input-code').value = inviteCode.toUpperCase().slice(0, 4);
    }

    // Auto-rejoin previous active session if refreshing browser
    if (session?.code && session?.playerId) {
      $('input-name').value = session.name || '';
      socket.emit('room:join', {
        code: session.code,
        name: session.name,
        playerId: session.playerId
      }, (res) => {
        if (!res.ok) {
          clearSession();
          showView('home');
        }
      });
    }
  });

  // Update sound icon on load
  $('btn-sound').textContent = window.soundFX.enabled ? '🔊' : '🔇';

  // --- PWA Install Prompt (iOS Safari + Android Chrome) ---
  let deferredInstallPrompt = null;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const dismissedInstall = localStorage.getItem('onuw_install_dismissed') === '1';

  const installCard = $('pwa-install-card');
  const installText = $('pwa-install-text');
  const installBtn = $('btn-pwa-install');

  if (!isStandalone && !dismissedInstall && isIOS && installCard) {
    installText.textContent = "Safari'de Paylaş → Ana Ekrana Ekle diyerek tam ekran uygulama olarak kullan.";
    installCard.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandalone && !dismissedInstall && installCard) {
      installText.textContent = 'App Store gerekmeden telefonunun ana ekranına ekle.';
      installBtn.hidden = false;
      installCard.hidden = false;
    }
  });

  if (installBtn) {
    installBtn.onclick = async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (outcome === 'accepted') installCard.hidden = true;
    };
  }

  const dismissBtn = $('btn-dismiss-install');
  if (dismissBtn) {
    dismissBtn.onclick = () => {
      localStorage.setItem('onuw_install_dismissed', '1');
      installCard.hidden = true;
    };
  }

  // Register Service Worker for PWA installability
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
})();
