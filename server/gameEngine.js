const crypto = require('crypto');
const {
  ROLES,
  NIGHT_SEQUENCE,
  getPresetForCount,
  getEffectiveTeam,
  getRoleDisplayName
} = require('./roles');

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function generateId() {
  return crypto.randomBytes(8).toString('hex');
}

function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createRoom(hostName) {
  const hostId = generateId();
  const room = {
    code: generateRoomCode(),
    hostId,
    phase: 'lobby', // lobby | role_reveal | night | discussion | voting | results
    players: [
      {
        id: hostId,
        name: hostName.trim().slice(0, 18),
        connected: true,
        socketId: null,
        initialRole: null,
        currentRole: null,
        doppelgangerCopiedRole: null,
        hasSeenInitialRole: false,
        readyToVote: false,
        voteTargetId: null,
        nightInfo: [], // array of private messages/reveals shown to this player
        nightActionDone: false
      }
    ],
    selectedRoles: getPresetForCount(5),
    discussionSeconds: 240, // 4 min default
    nightActionTimeoutSeconds: 25,
    centerCards: [], // [roleId, roleId, roleId]
    nightQueue: [], // array of step objects
    nightStepIndex: -1,
    nightLog: [], // revealed only in results phase
    phaseEndsAt: null,
    results: null,
    createdAt: Date.now()
  };
  return { room, hostId };
}

function addOrReconnectPlayer(room, name, existingPlayerId = null) {
  const cleanName = (name || '').trim().slice(0, 18);
  if (existingPlayerId) {
    const existing = room.players.find(p => p.id === existingPlayerId);
    if (existing) {
      existing.connected = true;
      if (cleanName) existing.name = cleanName;
      return { player: existing, reconnected: true };
    }
  }
  if (room.phase !== 'lobby') {
    throw new Error('Oyun devam ediyor. Yeni oyuncu katılamaz.');
  }
  if (room.players.length >= 10) {
    throw new Error('Oda dolu (en fazla 10 oyuncu).');
  }
  if (!cleanName) {
    throw new Error('Lütfen bir isim gir.');
  }
  if (room.players.some(p => p.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error('Bu isim odada zaten kullanılıyor.');
  }
  const player = {
    id: generateId(),
    name: cleanName,
    connected: true,
    socketId: null,
    initialRole: null,
    currentRole: null,
    doppelgangerCopiedRole: null,
    hasSeenInitialRole: false,
    readyToVote: false,
    voteTargetId: null,
    nightInfo: [],
    nightActionDone: false
  };
  room.players.push(player);
  // Keep selected roles synced with player count when appropriate
  const targetLen = room.players.length + 3;
  if (room.players.length >= 3 && room.selectedRoles.length !== targetLen) {
    room.selectedRoles = getPresetForCount(room.players.length);
  }
  return { player, reconnected: false };
}

function removePlayer(room, playerId) {
  const idx = room.players.findIndex(p => p.id === playerId);
  if (idx === -1) return;
  if (room.phase === 'lobby') {
    room.players.splice(idx, 1);
    if (room.hostId === playerId && room.players.length > 0) {
      room.hostId = room.players[0].id;
    }
    if (room.players.length >= 3) {
      room.selectedRoles = getPresetForCount(room.players.length);
    }
  } else {
    room.players[idx].connected = false;
    if (room.hostId === playerId) {
      const nextConnected = room.players.find(p => p.connected);
      if (nextConnected) room.hostId = nextConnected.id;
    }
  }
}

function validateRoleSelection(roles, playerCount) {
  if (playerCount < 3 || playerCount > 10) {
    return 'Oyun 3 ile 10 oyuncu arasında oynanır.';
  }
  const required = playerCount + 3;
  if (!Array.isArray(roles) || roles.length !== required) {
    return `${playerCount} oyuncu için tam ${required} kart seçilmelidir (şu an: ${roles?.length || 0}).`;
  }
  const counts = {};
  for (const r of roles) {
    if (!ROLES[r]) return `Geçersiz rol: ${r}`;
    counts[r] = (counts[r] || 0) + 1;
    if (counts[r] > ROLES[r].maxCount) {
      return `${ROLES[r].name} rolünden en fazla ${ROLES[r].maxCount} adet seçilebilir.`;
    }
  }
  return null;
}

function startGame(room) {
  const err = validateRoleSelection(room.selectedRoles, room.players.length);
  if (err) throw new Error(err);

  const deck = shuffle(room.selectedRoles);
  room.players.forEach((p, idx) => {
    p.initialRole = deck[idx];
    p.currentRole = deck[idx];
    p.doppelgangerCopiedRole = null;
    p.hasSeenInitialRole = false;
    p.readyToVote = false;
    p.voteTargetId = null;
    p.nightInfo = [];
    p.nightActionDone = false;
  });
  room.centerCards = deck.slice(room.players.length, room.players.length + 3);
  room.nightLog = [];
  room.results = null;
  room.nightStepIndex = -1;
  room.nightQueue = buildNightQueue(room.selectedRoles);
  room.phase = 'role_reveal';
  room.phaseEndsAt = Date.now() + 20000;
}

function buildNightQueue(selectedRoles) {
  const inDeck = new Set(selectedRoles);
  const queue = [];
  for (const roleId of NIGHT_SEQUENCE) {
    if (inDeck.has(roleId)) {
      queue.push({
        stepId: roleId,
        roleId,
        label: ROLES[roleId].name,
        emoji: ROLES[roleId].emoji,
        prompt: ROLES[roleId].nightPrompt,
        isDoppelgangerInsomniac: false
      });
      if (roleId === 'insomniac' && inDeck.has('doppelganger')) {
        queue.push({
          stepId: 'doppelganger_insomniac',
          roleId: 'doppelganger_insomniac',
          label: 'Kopyacı (Uykusuz)',
          emoji: '🎭',
          prompt: 'Eğer Kopyacı olarak Uykusuz\'u kopyaladıysan kendi kartını kontrol et.',
          isDoppelgangerInsomniac: true
        });
      }
    }
  }
  return queue;
}

function getPlayersForStep(room, stepId) {
  if (stepId === 'doppelganger') {
    return room.players.filter(p => p.initialRole === 'doppelganger');
  }
  if (stepId === 'doppelganger_insomniac') {
    return room.players.filter(
      p => p.initialRole === 'doppelganger' && p.doppelgangerCopiedRole === 'insomniac'
    );
  }
  if (stepId === 'werewolf') {
    return room.players.filter(
      p => p.initialRole === 'werewolf' ||
        (p.initialRole === 'doppelganger' && p.doppelgangerCopiedRole === 'werewolf')
    );
  }
  if (stepId === 'mason') {
    return room.players.filter(
      p => p.initialRole === 'mason' ||
        (p.initialRole === 'doppelganger' && p.doppelgangerCopiedRole === 'mason')
    );
  }
  return room.players.filter(p => p.initialRole === stepId);
}

function getWerewolfPlayers(room) {
  return room.players.filter(
    p => p.initialRole === 'werewolf' ||
      (p.initialRole === 'doppelganger' && p.doppelgangerCopiedRole === 'werewolf')
  );
}

function getMasonPlayers(room) {
  return room.players.filter(
    p => p.initialRole === 'mason' ||
      (p.initialRole === 'doppelganger' && p.doppelgangerCopiedRole === 'mason')
  );
}

function buildStepPromptForPlayer(room, step, player) {
  const otherPlayers = room.players
    .filter(p => p.id !== player.id)
    .map(p => ({ id: p.id, name: p.name }));
  const centerOptions = [0, 1, 2];

  // Doppelganger sub-action mode (after copying seer/robber/troublemaker/drunk)
  if (step.stepId === 'doppelganger' && player.doppelgangerCopiedRole) {
    const copied = player.doppelgangerCopiedRole;
    if (['seer', 'robber', 'troublemaker', 'drunk'].includes(copied)) {
      return {
        stepId: 'doppelganger',
        subRole: copied,
        title: `Kopyacı → ${ROLES[copied].name}`,
        emoji: ROLES[copied].emoji,
        instruction: ROLES[copied].nightPrompt,
        otherPlayers,
        centerOptions,
        actionType: copied
      };
    }
    return null; // already resolved (villager/tanner/hunter/werewolf/mason/minion/insomniac)
  }

  switch (step.stepId) {
    case 'doppelganger':
      return {
        stepId: 'doppelganger',
        subRole: null,
        title: 'Kopyacı',
        emoji: '🎭',
        instruction: 'Kartına bakıp rolünü kopyalamak istediğin bir oyuncuyu seç.',
        otherPlayers,
        centerOptions: [],
        actionType: 'doppelganger_pick'
      };
    case 'werewolf': {
      const wolves = getWerewolfPlayers(room);
      const otherWolves = wolves.filter(w => w.id !== player.id).map(w => w.name);
      const isLone = otherWolves.length === 0;
      return {
        stepId: 'werewolf',
        title: 'Kurtadam',
        emoji: '🐺',
        instruction: isLone
          ? 'Yalnız Kurtsun! Diğer kurtadam yok. İstersen ortadaki 1 karta bakabilirsin.'
          : `Diğer kurtadam: ${otherWolves.join(', ')}. Devam etmek için Tamam'a bas.`,
        otherWolves,
        isLoneWolf: isLone,
        otherPlayers: [],
        centerOptions: isLone ? centerOptions : [],
        actionType: isLone ? 'lone_wolf' : 'acknowledge'
      };
    }
    case 'minion': {
      const wolves = getWerewolfPlayers(room).map(w => w.name);
      return {
        stepId: 'minion',
        title: 'Hizmetkâr',
        emoji: '🗡️',
        instruction: wolves.length > 0
          ? `Kurtadamlar: ${wolves.join(', ')}. Onları koru!`
          : 'Oyunda kurtadam yok (hepsi ortada)! Kendin dışındaki birinin ölmesini sağla.',
        wolves,
        actionType: 'acknowledge'
      };
    }
    case 'mason': {
      const masons = getMasonPlayers(room);
      const otherMasons = masons.filter(m => m.id !== player.id).map(m => m.name);
      return {
        stepId: 'mason',
        title: 'Mason',
        emoji: '🛡️',
        instruction: otherMasons.length > 0
          ? `Diğer Mason: ${otherMasons.join(', ')}. İkiniz de güvenilir köylüsünüz.`
          : 'Diğer Mason kartı ortada. Yalnız Mason sensin.',
        otherMasons,
        actionType: 'acknowledge'
      };
    }
    case 'seer':
      return {
        stepId: 'seer',
        title: 'Kâhin',
        emoji: '🔮',
        instruction: 'Ya 1 oyuncunun kartına ya da ortadaki 2 karta bak.',
        otherPlayers,
        centerOptions,
        actionType: 'seer'
      };
    case 'robber':
      return {
        stepId: 'robber',
        title: 'Hırsız',
        emoji: '🦹',
        instruction: 'Kartını değiştirmek istediğin bir oyuncuyu seç ve yeni kartını gör.',
        otherPlayers,
        centerOptions: [],
        actionType: 'robber'
      };
    case 'troublemaker':
      return {
        stepId: 'troublemaker',
        title: 'Belalı',
        emoji: '🃏',
        instruction: 'Yer değiştirmek istediğin 2 farklı oyuncu seç (bakmadan takas edilir).',
        otherPlayers,
        centerOptions: [],
        actionType: 'troublemaker'
      };
    case 'drunk':
      return {
        stepId: 'drunk',
        title: 'Sarhoş',
        emoji: '🍺',
        instruction: 'Kartını değiştirmek istediğin bir orta kart seç (yeni rolünü göremezsin).',
        otherPlayers: [],
        centerOptions,
        actionType: 'drunk'
      };
    case 'insomniac':
    case 'doppelganger_insomniac': {
      const finalName = getRoleDisplayName(player.currentRole, player.doppelgangerCopiedRole);
      const finalEmoji = ROLES[player.currentRole]?.emoji || '🃏';
      const changed = player.currentRole !== player.initialRole;
      return {
        stepId: step.stepId,
        title: step.label,
        emoji: step.emoji,
        instruction: changed
          ? `Dikkat! Kartın değişmiş. Şu anki rolün: ${finalEmoji} ${finalName}`
          : `Kartın değişmemiş. Hâlâ ${finalEmoji} ${finalName} rolündesin.`,
        seenRole: player.currentRole,
        changed,
        actionType: 'acknowledge'
      };
    }
    default:
      return null;
  }
}

function recordInfo(player, text) {
  player.nightInfo.push({ text, ts: Date.now() });
}

function performNightAction(room, playerId, payload = {}) {
  if (room.phase !== 'night') throw new Error('Şu an gece aşaması değil.');
  const step = room.nightQueue[room.nightStepIndex];
  if (!step) throw new Error('Aktif gece adımı bulunamadı.');
  const player = room.players.find(p => p.id === playerId);
  if (!player) throw new Error('Oyuncu bulunamadı.');

  const activePlayers = getPlayersForStep(room, step.stepId);
  if (!activePlayers.some(p => p.id === playerId)) {
    throw new Error('Şu an senin sıran değil.');
  }
  if (player.nightActionDone) {
    return { alreadyDone: true };
  }

  const effectiveActionRole = (step.stepId === 'doppelganger' && player.doppelgangerCopiedRole)
    ? player.doppelgangerCopiedRole
    : step.stepId;

  let revealMessage = null;
  let needsSubAction = false;

  if (step.stepId === 'doppelganger' && !player.doppelgangerCopiedRole) {
    const target = room.players.find(p => p.id === payload.targetPlayerId && p.id !== player.id);
    if (!target) throw new Error('Geçerli bir oyuncu seçmelisin.');
    const copiedRole = target.currentRole;
    player.doppelgangerCopiedRole = copiedRole;
    const roleMeta = ROLES[copiedRole];
    revealMessage = `${target.name} oyuncusunun kartını kopyaladın: ${roleMeta.emoji} ${roleMeta.name}.`;
    recordInfo(player, revealMessage);
    room.nightLog.push(`Kopyacı (${player.name}), ${target.name} oyuncusunun kartını (${roleMeta.name}) kopyaladı.`);

    if (['seer', 'robber', 'troublemaker', 'drunk'].includes(copiedRole)) {
      needsSubAction = true;
      player.nightActionDone = false;
    } else if (copiedRole === 'minion') {
      const wolves = getWerewolfPlayers(room).map(w => w.name);
      const minionMsg = wolves.length > 0
        ? `Kopyacı-Hizmetkâr olarak kurtadamları görüyorsun: ${wolves.join(', ')}.`
        : 'Kopyacı-Hizmetkâr olarak kurtadam olmadığını görüyorsun (hepsi ortada).';
      revealMessage += ` ${minionMsg}`;
      recordInfo(player, minionMsg);
      player.nightActionDone = true;
    } else if (copiedRole === 'werewolf' || copiedRole === 'mason') {
      revealMessage += ` ${roleMeta.name} turunda tekrar uyanacaksın.`;
      player.nightActionDone = true;
    } else if (copiedRole === 'insomniac') {
      revealMessage += ' Uykusuz turundan sonra kartını kontrol etmek için tekrar uyanacaksın.';
      player.nightActionDone = true;
    } else {
      player.nightActionDone = true;
    }
    return { revealMessage, needsSubAction, player };
  }

  // Standard or Doppelganger sub-action
  switch (effectiveActionRole) {
    case 'werewolf': {
      const wolves = getWerewolfPlayers(room).filter(w => w.id !== player.id);
      if (wolves.length === 0 && typeof payload.centerIndex === 'number' && payload.centerIndex >= 0 && payload.centerIndex <= 2) {
        const seen = room.centerCards[payload.centerIndex];
        revealMessage = `Ortadaki ${payload.centerIndex + 1}. kart: ${ROLES[seen].emoji} ${ROLES[seen].name}.`;
        recordInfo(player, revealMessage);
        room.nightLog.push(`Yalnız Kurt (${player.name}), ortadaki ${payload.centerIndex + 1}. karta (${ROLES[seen].name}) baktı.`);
      } else if (wolves.length > 0) {
        const names = wolves.map(w => w.name).join(', ');
        revealMessage = `Diğer kurtadam: ${names}.`;
        recordInfo(player, revealMessage);
      } else {
        revealMessage = 'Ortadaki kartlara bakmadan uyumaya devam ettin.';
      }
      player.nightActionDone = true;
      break;
    }
    case 'minion': {
      const wolves = getWerewolfPlayers(room).map(w => w.name);
      revealMessage = wolves.length > 0
        ? `Kurtadamlar: ${wolves.join(', ')}.`
        : 'Oyunda kurtadam yok (hepsi ortada).';
      recordInfo(player, revealMessage);
      room.nightLog.push(`Hizmetkâr (${player.name}) kurtadamları gördü.`);
      player.nightActionDone = true;
      break;
    }
    case 'mason': {
      const otherMasons = getMasonPlayers(room).filter(m => m.id !== player.id).map(m => m.name);
      revealMessage = otherMasons.length > 0
        ? `Diğer Mason: ${otherMasons.join(', ')}.`
        : 'Diğer Mason ortada.';
      recordInfo(player, revealMessage);
      room.nightActionDone = true;
      break;
    }
    case 'seer': {
      const prefix = step.stepId === 'doppelganger' ? `Kopyacı-Kâhin (${player.name})` : `Kâhin (${player.name})`;
      if (payload.mode === 'player') {
        const target = room.players.find(p => p.id === payload.targetPlayerId && p.id !== player.id);
        if (!target) throw new Error('Geçerli bir oyuncu seçmelisin.');
        const seen = target.currentRole;
        revealMessage = `${target.name} oyuncusunun kartı: ${ROLES[seen].emoji} ${ROLES[seen].name}.`;
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix}, ${target.name} oyuncusunun kartına (${ROLES[seen].name}) baktı.`);
      } else if (payload.mode === 'center' && Array.isArray(payload.centerIndices) && payload.centerIndices.length === 2) {
        const [a, b] = payload.centerIndices;
        if (a === b || a < 0 || a > 2 || b < 0 || b > 2) throw new Error('Ortadan 2 farklı kart seçmelisin.');
        const rA = ROLES[room.centerCards[a]];
        const rB = ROLES[room.centerCards[b]];
        revealMessage = `Orta ${a + 1}: ${rA.emoji} ${rA.name} · Orta ${b + 1}: ${rB.emoji} ${rB.name}.`;
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix}, orta ${a + 1} (${rA.name}) ve orta ${b + 1} (${rB.name}) kartlarına baktı.`);
      } else {
        throw new Error('Bir oyuncu veya ortadan 2 kart seçmelisin.');
      }
      player.nightActionDone = true;
      break;
    }
    case 'robber': {
      const prefix = step.stepId === 'doppelganger' ? `Kopyacı-Hırsız (${player.name})` : `Hırsız (${player.name})`;
      if (payload.skip) {
        revealMessage = 'Kart değiştirmedin.';
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix} kart değiştirmeyi pas geçti.`);
      } else {
        const target = room.players.find(p => p.id === payload.targetPlayerId && p.id !== player.id);
        if (!target) throw new Error('Geçerli bir oyuncu seçmelisin.');
        const stolen = target.currentRole;
        const given = player.currentRole;
        player.currentRole = stolen;
        target.currentRole = given;
        revealMessage = `${target.name} oyuncusunun kartını aldın. Yeni rolün: ${ROLES[stolen].emoji} ${ROLES[stolen].name}!`;
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix}, ${target.name} ile kartını değiştirdi (${ROLES[given].name} ⇄ ${ROLES[stolen].name}).`);
      }
      player.nightActionDone = true;
      break;
    }
    case 'troublemaker': {
      const prefix = step.stepId === 'doppelganger' ? `Kopyacı-Belalı (${player.name})` : `Belalı (${player.name})`;
      if (payload.skip) {
        revealMessage = 'Kimsenin kartını değiştirmedin.';
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix} takas yapmayı pas geçti.`);
      } else {
        const ids = payload.targetPlayerIds;
        if (!Array.isArray(ids) || ids.length !== 2 || ids[0] === ids[1]) {
          throw new Error('2 farklı oyuncu seçmelisin.');
        }
        if (ids.includes(player.id)) {
          throw new Error('Kendi kartına dokunamazsın.');
        }
        const p1 = room.players.find(p => p.id === ids[0]);
        const p2 = room.players.find(p => p.id === ids[1]);
        if (!p1 || !p2) throw new Error('Geçersiz oyuncu seçimi.');
        const tmp = p1.currentRole;
        p1.currentRole = p2.currentRole;
        p2.currentRole = tmp;
        revealMessage = `${p1.name} ve ${p2.name} oyuncularının kartlarını yer değiştirdin.`;
        recordInfo(player, revealMessage);
        room.nightLog.push(`${prefix}, ${p1.name} ve ${p2.name} oyuncularının kartlarını yer değiştirdi.`);
      }
      player.nightActionDone = true;
      break;
    }
    case 'drunk': {
      const prefix = step.stepId === 'doppelganger' ? `Kopyacı-Sarhoş (${player.name})` : `Sarhoş (${player.name})`;
      const idx = payload.centerIndex;
      if (typeof idx !== 'number' || idx < 0 || idx > 2) {
        throw new Error('Ortadan bir kart seçmelisin.');
      }
      const oldPlayerRole = player.currentRole;
      const oldCenterRole = room.centerCards[idx];
      player.currentRole = oldCenterRole;
      room.centerCards[idx] = oldPlayerRole;
      revealMessage = `Kartını ortadaki ${idx + 1}. kart ile bakmadan değiştirdin.`;
      recordInfo(player, revealMessage);
      room.nightLog.push(`${prefix}, kartını orta ${idx + 1} ile değiştirdi (${ROLES[oldPlayerRole].name} ⇄ ${ROLES[oldCenterRole].name}).`);
      player.nightActionDone = true;
      break;
    }
    case 'insomniac':
    case 'doppelganger_insomniac': {
      const finalRole = player.currentRole;
      const label = step.stepId === 'doppelganger_insomniac' ? `Kopyacı-Uykusuz (${player.name})` : `Uykusuz (${player.name})`;
      revealMessage = `Kartını kontrol ettin: ${ROLES[finalRole].emoji} ${ROLES[finalRole].name}.`;
      recordInfo(player, revealMessage);
      room.nightLog.push(`${label} gece sonunda kartına baktı: ${ROLES[finalRole].name}.`);
      player.nightActionDone = true;
      break;
    }
    default:
      player.nightActionDone = true;
  }

  return { revealMessage, needsSubAction, player };
}

function advanceNightStep(room) {
  room.nightStepIndex += 1;
  room.players.forEach(p => { p.nightActionDone = false; });

  if (room.nightStepIndex >= room.nightQueue.length) {
    room.phase = 'discussion';
    room.phaseEndsAt = Date.now() + room.discussionSeconds * 1000;
    return { done: true, step: null };
  }

  const step = room.nightQueue[room.nightStepIndex];
  const activePlayers = getPlayersForStep(room, step.stepId);
  const timeoutMs = activePlayers.length > 0
    ? room.nightActionTimeoutSeconds * 1000
    : 3200; // realistic pause when role is in center so players can't metagame timing!

  room.phaseEndsAt = Date.now() + timeoutMs;
  return { done: false, step, activePlayers };
}

function castVote(room, voterId, targetId) {
  if (room.phase !== 'voting') throw new Error('Oylama aşamasında değilsin.');
  const voter = room.players.find(p => p.id === voterId);
  if (!voter) throw new Error('Oyuncu bulunamadı.');
  if (voterId === targetId) throw new Error('Kendine oy veremezsin.');
  const target = room.players.find(p => p.id === targetId);
  if (!target) throw new Error('Hedef oyuncu bulunamadı.');
  voter.voteTargetId = targetId;
  return room.players.every(p => p.voteTargetId !== null);
}

function resolveResults(room) {
  // Count votes
  const voteCounts = {};
  room.players.forEach(p => { voteCounts[p.id] = 0; });
  room.players.forEach(p => {
    if (p.voteTargetId && voteCounts[p.voteTargetId] !== undefined) {
      voteCounts[p.voteTargetId] += 1;
    }
  });

  const maxVotes = Math.max(0, ...Object.values(voteCounts));
  let eliminatedIds = [];
  let noOneDiedRule = false;

  if (maxVotes <= 1) {
    // Official ONUW rule: if nobody gets more than 1 vote, nobody dies
    eliminatedIds = [];
    noOneDiedRule = true;
  } else {
    eliminatedIds = room.players
      .filter(p => voteCounts[p.id] === maxVotes)
      .map(p => p.id);
  }

  // Hunter chain rule: if a Hunter dies, whoever the Hunter voted for also dies
  const hunterKills = [];
  const checkedHunters = new Set();
  let added = true;
  while (added) {
    added = false;
    for (const id of [...eliminatedIds]) {
      if (checkedHunters.has(id)) continue;
      checkedHunters.add(id);
      const player = room.players.find(p => p.id === id);
      const isHunter = player.currentRole === 'hunter' ||
        (player.currentRole === 'doppelganger' && player.doppelgangerCopiedRole === 'hunter');
      if (isHunter && player.voteTargetId && !eliminatedIds.includes(player.voteTargetId)) {
        eliminatedIds.push(player.voteTargetId);
        const victim = room.players.find(p => p.id === player.voteTargetId);
        hunterKills.push({ hunterName: player.name, victimName: victim?.name || '?' });
        added = true;
      }
    }
  }

  const eliminatedPlayers = eliminatedIds.map(id => room.players.find(p => p.id === id));
  const getTeam = (p) => getEffectiveTeam(p.currentRole, p.doppelgangerCopiedRole);

  const wolvesInPlay = room.players.filter(p => {
    const r = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    return r === 'werewolf';
  });
  const anyWolfExists = wolvesInPlay.length > 0;
  const wolfDied = eliminatedPlayers.some(p => {
    const r = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    return r === 'werewolf';
  });
  const tannerDied = eliminatedPlayers.some(p => {
    const r = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    return r === 'tanner';
  });
  const minionExists = room.players.some(p => {
    const r = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    return r === 'minion';
  });
  const nonMinionDied = eliminatedPlayers.some(p => {
    const r = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    return r !== 'minion';
  });

  // Determine winning teams according to official ONUW rules
  const winners = [];
  let winningTeams = [];
  let summary = '';

  const tannerWins = tannerDied;
  const villageWins = anyWolfExists
    ? wolfDied
    : (!tannerDied && eliminatedIds.length === 0);
  const werewolfTeamWins = anyWolfExists
    ? (!wolfDied && !tannerDied)
    : false;
  const minionSoloWins = !anyWolfExists && minionExists && nonMinionDied && !tannerDied;

  if (tannerWins) winningTeams.push('tanner');
  if (villageWins) winningTeams.push('village');
  if (werewolfTeamWins) winningTeams.push('werewolf');
  if (minionSoloWins) winningTeams.push('minion');

  for (const p of room.players) {
    const effRole = p.currentRole === 'doppelganger' ? p.doppelgangerCopiedRole : p.currentRole;
    const team = getTeam(p);
    let won = false;
    if (effRole === 'tanner') won = tannerWins;
    else if (effRole === 'werewolf') won = werewolfTeamWins;
    else if (effRole === 'minion') won = anyWolfExists ? werewolfTeamWins : minionSoloWins;
    else if (team === 'village') won = villageWins;
    if (won) winners.push(p.id);
  }

  if (tannerWins && wolfDied) {
    summary = 'Tabakçı ve Köy birlikte kazandı! Kurtadamlar kaybetti.';
  } else if (tannerWins) {
    summary = 'Tabakçı kendini öldürtmeyi başardı ve tek başına kazandı!';
  } else if (villageWins) {
    summary = anyWolfExists
      ? 'Köy kazandı! En az bir kurtadam yakalandı.'
      : 'Köy kazandı! Ortada kurtadam yoktu ve kimse ölmedi.';
  } else if (werewolfTeamWins) {
    summary = 'Kurtadam takımı kazandı! Hiçbir kurtadam ölmedi.';
  } else if (minionSoloWins) {
    summary = 'Kurtadam yoktu ama Hizmetkâr bir masumu öldürterek kazandı!';
  } else {
    summary = 'Beklenmedik bir sonuç oluştu; herkes kaybetti!';
  }

  room.phase = 'results';
  room.phaseEndsAt = null;
  room.results = {
    voteCounts,
    eliminatedIds,
    noOneDiedRule,
    hunterKills,
    winningTeams,
    winners,
    summary,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      initialRole: p.initialRole,
      currentRole: p.currentRole,
      doppelgangerCopiedRole: p.doppelgangerCopiedRole,
      effectiveTeam: getTeam(p),
      voteTargetId: p.voteTargetId,
      voteTargetName: room.players.find(t => t.id === p.voteTargetId)?.name || null,
      votesReceived: voteCounts[p.id] || 0,
      eliminated: eliminatedIds.includes(p.id),
      won: winners.includes(p.id)
    })),
    centerCards: [...room.centerCards],
    nightLog: [...room.nightLog]
  };
  return room.results;
}

function resetToLobby(room) {
  room.phase = 'lobby';
  room.centerCards = [];
  room.nightQueue = [];
  room.nightStepIndex = -1;
  room.nightLog = [];
  room.phaseEndsAt = null;
  room.results = null;
  room.players.forEach(p => {
    p.initialRole = null;
    p.currentRole = null;
    p.doppelgangerCopiedRole = null;
    p.hasSeenInitialRole = false;
    p.readyToVote = false;
    p.voteTargetId = null;
    p.nightInfo = [];
    p.nightActionDone = false;
  });
}

function getClientState(room, playerId) {
  const me = room.players.find(p => p.id === playerId);
  const currentStep = room.phase === 'night' ? room.nightQueue[room.nightStepIndex] : null;
  const activeStepPlayers = currentStep ? getPlayersForStep(room, currentStep.stepId) : [];
  const isMyTurn = !!(currentStep && me && activeStepPlayers.some(p => p.id === me.id) && !me.nightActionDone);

  let nightPrompt = null;
  if (isMyTurn && currentStep && me) {
    nightPrompt = buildStepPromptForPlayer(room, currentStep, me);
  }

  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    phaseEndsAt: room.phaseEndsAt,
    discussionSeconds: room.discussionSeconds,
    selectedRoles: room.selectedRoles,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      isHost: p.id === room.hostId,
      hasSeenInitialRole: p.hasSeenInitialRole,
      readyToVote: p.readyToVote,
      hasVoted: p.voteTargetId !== null
    })),
    me: me ? {
      id: me.id,
      name: me.name,
      isHost: me.id === room.hostId,
      initialRole: me.initialRole,
      doppelgangerCopiedRole: me.doppelgangerCopiedRole,
      hasSeenInitialRole: me.hasSeenInitialRole,
      readyToVote: me.readyToVote,
      voteTargetId: me.voteTargetId,
      nightInfo: me.nightInfo,
      nightActionDone: me.nightActionDone
    } : null,
    night: room.phase === 'night' ? {
      stepIndex: room.nightStepIndex,
      totalSteps: room.nightQueue.length,
      currentRoleLabel: currentStep?.label || '',
      currentRoleEmoji: currentStep?.emoji || '🌙',
      isMyTurn,
      prompt: nightPrompt
    } : null,
    results: room.phase === 'results' ? room.results : null
  };
}

module.exports = {
  createRoom,
  addOrReconnectPlayer,
  removePlayer,
  validateRoleSelection,
  startGame,
  getPlayersForStep,
  performNightAction,
  advanceNightStep,
  castVote,
  resolveResults,
  resetToLobby,
  getClientState
};
