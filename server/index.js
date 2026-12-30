const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const { ROLES, DEFAULT_PRESETS, getPresetForCount } = require('./roles');
const engine = require('./gameEngine');

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/roles', (_req, res) => {
  res.json({ roles: ROLES, presets: DEFAULT_PRESETS });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, time: Date.now() });
});

// Active rooms indexed by uppercase 4-char code
const rooms = new Map();
// Active timers indexed by room code
const roomTimers = new Map();
// Map socket.id -> { roomCode, playerId }
const socketIndex = new Map();

function clearRoomTimer(code) {
  const existing = roomTimers.get(code);
  if (existing) {
    clearTimeout(existing);
    roomTimers.delete(code);
  }
}

function scheduleRoomTimer(code, delayMs, fn) {
  clearRoomTimer(code);
  const timer = setTimeout(() => {
    roomTimers.delete(code);
    const room = rooms.get(code);
    if (room) fn(room);
  }, delayMs);
  roomTimers.set(code, timer);
}

function broadcastState(room) {
  room.players.forEach(p => {
    if (p.socketId) {
      io.to(p.socketId).emit('room:state', engine.getClientState(room, p.id));
    }
  });
}

function runNextNightStep(room) {
  const { done, step, activePlayers } = engine.advanceNightStep(room);
  broadcastState(room);

  if (done) {
    io.to(room.code).emit('sfx', { type: 'morning' });
    // Schedule discussion end -> auto voting
    scheduleRoomTimer(room.code, room.discussionSeconds * 1000, (r) => {
      if (r.phase === 'discussion') {
        startVoting(r);
      }
    });
    return;
  }

  io.to(room.code).emit('sfx', { type: 'night_step', role: step.label, stepId: step.stepId });
  const delayMs = activePlayers.length > 0
    ? room.nightActionTimeoutSeconds * 1000
    : 3200; // believable pause when role is in center

  scheduleRoomTimer(room.code, delayMs, (r) => {
    if (r.phase === 'night' && r.nightQueue[r.nightStepIndex]?.stepId === step.stepId) {
      runNextNightStep(r);
    }
  });
}

function beginNightPhase(room) {
  room.phase = 'night';
  room.nightStepIndex = -1;
  io.to(room.code).emit('sfx', { type: 'night_start' });
  runNextNightStep(room);
}

function startVoting(room) {
  clearRoomTimer(room.code);
  room.phase = 'voting';
  room.phaseEndsAt = Date.now() + 60000;
  io.to(room.code).emit('sfx', { type: 'voting' });
  broadcastState(room);

  scheduleRoomTimer(room.code, 60000, (r) => {
    if (r.phase === 'voting') {
      finishGame(r);
    }
  });
}

function finishGame(room) {
  clearRoomTimer(room.code);
  engine.resolveResults(room);
  io.to(room.code).emit('sfx', { type: 'results' });
  broadcastState(room);
}

// Cleanup abandoned rooms periodically (older than 4 hours with no connected players)
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyConnected = room.players.some(p => p.connected);
    if (!anyConnected && now - room.createdAt > 1000 * 60 * 60 * 4) {
      clearRoomTimer(code);
      rooms.delete(code);
    }
  }
}, 1000 * 60 * 10);

io.on('connection', (socket) => {
  // Send role catalog immediately on connect
  socket.emit('catalog', { roles: ROLES, presets: DEFAULT_PRESETS });

  socket.on('room:create', ({ name }, cb) => {
    try {
      const cleanName = (name || '').trim();
      if (!cleanName) throw new Error('Lütfen adını gir.');
      let created = engine.createRoom(cleanName);
      while (rooms.has(created.room.code)) {
        created = engine.createRoom(cleanName);
      }
      const { room, hostId } = created;
      const host = room.players[0];
      host.socketId = socket.id;
      rooms.set(room.code, room);
      socketIndex.set(socket.id, { roomCode: room.code, playerId: hostId });
      socket.join(room.code);
      if (cb) cb({ ok: true, code: room.code, playerId: hostId });
      broadcastState(room);
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('room:join', ({ code, name, playerId }, cb) => {
    try {
      const upper = (code || '').trim().toUpperCase();
      const room = rooms.get(upper);
      if (!room) throw new Error('Oda bulunamadı. Kodu kontrol et.');
      const { player, reconnected } = engine.addOrReconnectPlayer(room, name, playerId);
      player.socketId = socket.id;
      socketIndex.set(socket.id, { roomCode: room.code, playerId: player.id });
      socket.join(room.code);
      if (cb) cb({ ok: true, code: room.code, playerId: player.id, reconnected });
      broadcastState(room);
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('room:leave', () => {
    const meta = socketIndex.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    socket.leave(meta.roomCode);
    socketIndex.delete(socket.id);
    if (!room) return;
    engine.removePlayer(room, meta.playerId);
    if (room.players.length === 0) {
      clearRoomTimer(room.code);
      rooms.delete(room.code);
    } else {
      broadcastState(room);
    }
  });

  socket.on('lobby:setRoles', ({ roles }, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      if (room.hostId !== meta.playerId) throw new Error('Yalnızca oda kurucusu rolleri değiştirebilir.');
      if (room.phase !== 'lobby') throw new Error('Roller yalnızca lobide değiştirilebilir.');
      const validIds = (Array.isArray(roles) ? roles : []).filter(r => ROLES[r]);
      room.selectedRoles = validIds;
      broadcastState(room);
      if (cb) cb({ ok: true });
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:applyPreset', (_payload, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      if (room.hostId !== meta.playerId) throw new Error('Yalnızca oda kurucusu değiştirebilir.');
      room.selectedRoles = getPresetForCount(Math.max(3, room.players.length));
      broadcastState(room);
      if (cb) cb({ ok: true });
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('lobby:setDuration', ({ seconds }, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      if (room.hostId !== meta.playerId) throw new Error('Yalnızca oda kurucusu değiştirebilir.');
      const clamped = Math.max(60, Math.min(600, Number(seconds) || 240));
      room.discussionSeconds = clamped;
      broadcastState(room);
      if (cb) cb({ ok: true });
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('game:start', (_payload, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      if (room.hostId !== meta.playerId) throw new Error('Oyunu yalnızca oda kurucusu başlatabilir.');
      engine.startGame(room);
      io.to(room.code).emit('sfx', { type: 'deal' });
      broadcastState(room);
      if (cb) cb({ ok: true });

      // Auto-advance to night after 20s if someone forgets to tap "Hazırım"
      scheduleRoomTimer(room.code, 20000, (r) => {
        if (r.phase === 'role_reveal') {
          beginNightPhase(r);
        }
      });
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('game:confirmRole', (_payload, cb) => {
    const meta = socketIndex.get(socket.id);
    const room = meta && rooms.get(meta.roomCode);
    if (!room || room.phase !== 'role_reveal') return;
    const player = room.players.find(p => p.id === meta.playerId);
    if (!player) return;
    player.hasSeenInitialRole = true;
    const allReady = room.players.every(p => p.hasSeenInitialRole || !p.connected);
    if (allReady) {
      clearRoomTimer(room.code);
      beginNightPhase(room);
    } else {
      broadcastState(room);
    }
    if (cb) cb({ ok: true });
  });

  socket.on('night:action', (payload, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      const res = engine.performNightAction(room, meta.playerId, payload);
      if (cb) cb({ ok: true, revealMessage: res.revealMessage, needsSubAction: res.needsSubAction });

      // Check if every player assigned to the current step has finished
      const step = room.nightQueue[room.nightStepIndex];
      const activePlayers = step ? engine.getPlayersForStep(room, step.stepId) : [];
      const everyoneDone = activePlayers.every(p => p.nightActionDone || !p.connected);

      if (everyoneDone && !res.needsSubAction) {
        broadcastState(room);
        // Short natural pause so player can read their private reveal before moving on
        scheduleRoomTimer(room.code, 2600, (r) => {
          if (r.phase === 'night' && r.nightQueue[r.nightStepIndex]?.stepId === step.stepId) {
            runNextNightStep(r);
          }
        });
      } else {
        broadcastState(room);
      }
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('discussion:readyToVote', (_payload, cb) => {
    const meta = socketIndex.get(socket.id);
    const room = meta && rooms.get(meta.roomCode);
    if (!room || room.phase !== 'discussion') return;
    const player = room.players.find(p => p.id === meta.playerId);
    if (!player) return;
    player.readyToVote = !player.readyToVote;
    const connected = room.players.filter(p => p.connected);
    const readyCount = connected.filter(p => p.readyToVote).length;
    if (readyCount >= connected.length) {
      startVoting(room);
    } else {
      broadcastState(room);
    }
    if (cb) cb({ ok: true });
  });

  socket.on('discussion:startVoting', (_payload, cb) => {
    const meta = socketIndex.get(socket.id);
    const room = meta && rooms.get(meta.roomCode);
    if (!room || room.phase !== 'discussion') return;
    if (room.hostId !== meta.playerId) return;
    startVoting(room);
    if (cb) cb({ ok: true });
  });

  socket.on('voting:cast', ({ targetId }, cb) => {
    try {
      const meta = socketIndex.get(socket.id);
      const room = meta && rooms.get(meta.roomCode);
      if (!room) throw new Error('Oda bulunamadı.');
      const allVoted = engine.castVote(room, meta.playerId, targetId);
      broadcastState(room);
      if (allVoted) {
        scheduleRoomTimer(room.code, 900, (r) => {
          if (r.phase === 'voting') finishGame(r);
        });
      }
      if (cb) cb({ ok: true });
    } catch (err) {
      if (cb) cb({ ok: false, error: err.message });
    }
  });

  socket.on('game:rematch', (_payload, cb) => {
    const meta = socketIndex.get(socket.id);
    const room = meta && rooms.get(meta.roomCode);
    if (!room) return;
    if (room.hostId !== meta.playerId) return;
    clearRoomTimer(room.code);
    engine.resetToLobby(room);
    broadcastState(room);
    if (cb) cb({ ok: true });
  });

  socket.on('disconnect', () => {
    const meta = socketIndex.get(socket.id);
    if (!meta) return;
    socketIndex.delete(socket.id);
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    const player = room.players.find(p => p.id === meta.playerId);
    if (player && player.socketId === socket.id) {
      player.connected = false;
      player.socketId = null;
      broadcastState(room);
    }
  });
});

// Fallback to index.html for deep links like /?room=ABCD
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Tek Gece Kurtadam sunucusu http://localhost:${PORT} adresinde çalışıyor.`);
});
