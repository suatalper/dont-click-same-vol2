const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function handleConnection(io, socket) {
  socket.on('create_room', (callback) => {
    const code = generateRoomCode();
    rooms[code] = {
      id: code,
      players: [],
      host: socket.id,
      state: 'lobby', // lobby, playing, ended
    };
    joinRoom(io, socket, code, callback);
  });

  socket.on('join_room', (code, callback) => {
    joinRoom(io, socket, code, callback);
  });

  socket.on('toggle_ready', (isReady) => {
    for (const code in rooms) {
      const room = rooms[code];
      const player = room.players.find(p => p.id === socket.id);
      if (player) {
        player.isReady = isReady;
        io.to(code).emit('room_state_update', room);
        break;
      }
    }
  });

  socket.on('start_game', () => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.host === socket.id) {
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

function joinRoom(io, socket, code, callback) {
  const room = rooms[code];
  if (!room) {
    if (callback) callback({ error: 'Room not found' });
    return;
  }

  if (room.players.length >= 10) {
    if (callback) callback({ error: 'Room is full' });
    return;
  }

  socket.join(code);
  room.players.push({
    id: socket.id,
    isReady: false,
    lockedKey: null,
    eliminated: false,
  });

  if (callback) callback({ success: true, room });
  io.to(code).emit('room_state_update', room);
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
        if (room.host === socket.id) {
          room.host = room.players[0].id;
        }
        io.to(code).emit('room_state_update', room);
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
