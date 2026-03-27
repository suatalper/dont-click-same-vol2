const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  // Generate 5-char code
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  // Ensure uniqueness
  if (rooms[code]) return generateRoomCode();
  return code;
}

function handleConnection(io, socket) {
  socket.on('create_room', (data, callback) => {
    const nickname = (data && data.nickname) || `Player${Math.floor(Math.random() * 999)}`;
    const code = generateRoomCode();
    rooms[code] = {
      id: code,
      players: [],
      host: socket.id,
      state: 'lobby', // lobby, playing, ended
    };
    joinRoom(io, socket, code, nickname, callback);
  });

  socket.on('join_room', (data, callback) => {
    // Support both old format (string code) and new format (object {code, nickname})
    let code, nickname;
    if (typeof data === 'string') {
      code = data;
      nickname = `Player${Math.floor(Math.random() * 999)}`;
    } else {
      code = data.code;
      nickname = data.nickname || `Player${Math.floor(Math.random() * 999)}`;
    }
    joinRoom(io, socket, code, nickname, callback);
  });

  socket.on('toggle_ready', (isReady) => {
    for (const code in rooms) {
      const room = rooms[code];
      const player = room.players.find(p => p.id === socket.id);
      if (player) {
        player.isReady = isReady;
        io.to(code).emit('room_state_update', sanitizeRoom(room));
        break;
      }
    }
  });

  socket.on('start_game', () => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.host === socket.id) {
        // Need at least 2 players, and all must be ready (host counts too)
        const nonHostPlayers = room.players.filter(p => p.id !== room.host);
        const allReady = nonHostPlayers.every(p => p.isReady) && nonHostPlayers.length >= 1;
        if (!allReady) {
          return; // Ignore if conditions not met
        }
        room.state = 'playing';
        io.to(code).emit('game_started');
        startRound(io, code, room);
        break;
      }
    }
  });
  
  socket.on('key_pressed', (key) => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.state !== 'playing') continue;
      const player = room.players.find(p => p.id === socket.id);
      if (player && !player.lockedKey && !player.eliminated) {
        player.lockedKey = key;
        io.to(code).emit('player_locked', { playerId: player.id });
      }
    }
  });
}

function joinRoom(io, socket, code, nickname, callback) {
  const room = rooms[code];
  if (!room) {
    if (callback) callback({ error: 'Oda bulunamadı! / Room not found!' });
    return;
  }

  if (room.players.length >= 10) {
    if (callback) callback({ error: 'Oda dolu! / Room is full! (Max 10)' });
    return;
  }

  if (room.state !== 'lobby') {
    if (callback) callback({ error: 'Oyun başlamış! / Game already in progress!' });
    return;
  }

  // Check if player is already in the room (reconnection)
  const existingPlayer = room.players.find(p => p.id === socket.id);
  if (existingPlayer) {
    existingPlayer.nickname = nickname;
    socket.join(code);
    if (callback) callback({ success: true, room: sanitizeRoom(room) });
    io.to(code).emit('room_state_update', sanitizeRoom(room));
    return;
  }

  socket.join(code);
  room.players.push({
    id: socket.id,
    nickname: nickname,
    isReady: false,
    lockedKey: null,
    eliminated: false,
  });

  if (callback) callback({ success: true, room: sanitizeRoom(room) });
  io.to(code).emit('room_state_update', sanitizeRoom(room));
}

// Sanitize room data before sending to clients 
// (don't leak locked keys during active play)
function sanitizeRoom(room) {
  return {
    id: room.id,
    host: room.host,
    state: room.state,
    players: room.players.map(p => ({
      id: p.id,
      nickname: p.nickname,
      isReady: p.isReady,
      lockedKey: room.state === 'playing' ? (p.lockedKey ? true : null) : p.lockedKey,
      eliminated: p.eliminated,
    })),
  };
}

function handleDisconnect(io, socket) {
  for (const code in rooms) {
    const room = rooms[code];
    const index = room.players.findIndex(p => p.id === socket.id);
    if (index !== -1) {
      room.players.splice(index, 1);
      if (room.players.length === 0) {
        delete rooms[code];
      } else {
        // If host left, transfer to next player
        if (room.host === socket.id) {
          room.host = room.players[0].id;
        }
        io.to(code).emit('room_state_update', sanitizeRoom(room));
      }
      break;
    }
  }
}

function startRound(io, code, room) {
  const duration = Math.floor(Math.random() * 5000) + 5000;
  
  const possibleKeys = ['Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F'];
  const activeKeys = possibleKeys.sort(() => 0.5 - Math.random()).slice(0, 4);

  room.players.forEach(p => { p.lockedKey = null; p.eliminated = false; });

  io.to(code).emit('round_started', { duration, activeKeys });

  setTimeout(() => {
    endRound(io, code, room);
  }, duration);
}

function endRound(io, code, room) {
   const keyCounts = {};
   room.players.forEach(p => {
     if (p.lockedKey) {
       keyCounts[p.lockedKey] = (keyCounts[p.lockedKey] || 0) + 1;
     }
   });

   room.players.forEach(p => {
     if (p.lockedKey && keyCounts[p.lockedKey] > 1) {
       p.eliminated = true; // Clash!
     }
   });

   io.to(code).emit('round_ended', { players: room.players });
}

module.exports = {
  handleConnection,
  handleDisconnect
};
