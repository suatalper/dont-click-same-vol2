const rooms = {};

// Track socket to room mapping for efficient disconnect handling
const socketToRoom = new Map();

function cancelRoomTimers(room) {
  room.timerVersion += 1;
  for (const timer of room.roomTimers) clearTimeout(timer);
  room.roomTimers.clear();
}

function scheduleRoundTimer(code, room, state, delay, callback) {
  const version = room.timerVersion;
  const round = room.currentRound;
  const timer = setTimeout(() => {
    room.roomTimers.delete(timer);
    if (rooms[code] !== room || room.timerVersion !== version ||
        room.currentRound !== round || room.state !== state ||
        !room.isStarted || room.players.length < 2) return;
    callback();
  }, delay);
  room.roomTimers.add(timer);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  if (rooms[code]) return generateRoomCode();
  return code;
}

// Helper function to safely get room
function getRoom(code) {
  if (!code) {
    console.error('[ERROR] getRoom called with invalid code:', code);
    return null;
  }
  return rooms[code] || null;
}

// Helper function to safely delete empty rooms
function cleanupRoom(io, code) {
  const room = rooms[code];
  if (!room) return;

  if (room.players.length === 0) {
    console.log(`[CLEANUP] Deleting empty room: ${code}`);
    cancelRoomTimers(room);
    delete rooms[code];
  } else {
    console.log(`[CLEANUP] Room ${code} still has ${room.players.length} player(s)`);
  }
}

function handleConnection(io, socket) {
  console.log(`[CONNECT] Socket connected: ${socket.id}`);

  socket.on('create_room', (data, callback) => {
    try {
      const nickname = (data && data.nickname) || `Player${Math.floor(Math.random() * 999)}`;
      const code = generateRoomCode();
      
      // Explicitly and safely initialize room in memory BEFORE any operations
      rooms[code] = {
        id: code,
        players: [],
        host: socket.id,
        state: 'lobby', // lobby, starting, pre_round, playing, reveal, ended
        isStarted: false,
        totalRounds: 7,
        currentRound: 0,
        roundStartTime: 0,
        currentDuration: 0,
        activeKeys: [],
        roomTimers: new Set(),
        timerVersion: 0,
        createdAt: Date.now()
      };
      
      console.log(`[CREATE_ROOM] Room ${code} created by Host: ${socket.id}`);
      
      // Proceed to join - this will also set up socketToRoom mapping
      joinRoom(io, socket, code, nickname, callback);
    } catch (error) {
      console.error(`[ERROR] create_room failed for socket ${socket.id}:`, error);
      if (callback) callback({ error: 'Failed to create room. Please try again.' });
    }
  });

  socket.on('join_room', (data, callback) => {
    try {
      let code, nickname;
      if (typeof data === 'string') {
        code = data;
        nickname = `Player${Math.floor(Math.random() * 999)}`;
      } else if (data && typeof data === 'object') {
        code = data.code;
        nickname = data.nickname || `Player${Math.floor(Math.random() * 999)}`;
      }
      
      // Validate code
      if (!code) {
        console.error(`[ERROR] join_room called without code by socket ${socket.id}`);
        if (callback) callback({ error: 'Room code is required!' });
        return;
      }
      
      // Ensure code is string and uppercase
      code = code.toString().toUpperCase();
      
      console.log(`[JOIN_ROOM] Socket ${socket.id} attempting to join room ${code}`);
      joinRoom(io, socket, code, nickname, callback);
    } catch (error) {
      console.error(`[ERROR] join_room failed for socket ${socket.id}:`, error);
      if (callback) callback({ error: 'Failed to join room. Please try again.' });
    }
  });

  socket.on('toggle_ready', (isReady) => {
    try {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) {
        console.error(`[ERROR] toggle_ready: Socket ${socket.id} not in any room`);
        return;
      }

      const room = getRoom(roomCode);
      if (!room) {
        console.error(`[ERROR] toggle_ready: Room ${roomCode} not found`);
        socket.emit('room_error', { error: 'Room not found!' });
        return;
      }

      const player = room.players.find(p => p.id === socket.id);
      if (player) {
        player.isReady = isReady;
        console.log(`[TOGGLE_READY] Player ${socket.id} in room ${roomCode} is now ${isReady ? 'ready' : 'not ready'}`);
        io.to(roomCode).emit('room_state_update', sanitizeRoom(room));
      }
    } catch (error) {
      console.error(`[ERROR] toggle_ready failed for socket ${socket.id}:`, error);
    }
  });

  socket.on('start_game', (options) => {
    try {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) {
        console.error(`[ERROR] start_game: Socket ${socket.id} not in any room`);
        return;
      }

      const room = getRoom(roomCode);
      if (!room) {
        console.error(`[ERROR] start_game: Room ${roomCode} not found`);
        socket.emit('room_error', { error: 'Room not found!' });
        return;
      }

      if (room.host !== socket.id) {
        console.error(`[ERROR] start_game: Socket ${socket.id} is not the host of room ${roomCode}`);
        return;
      }

      // Ignore duplicate starts before resetting scores or scheduling any timers.
      if (room.isStarted || !['lobby', 'ended'].includes(room.state)) {
        return;
      }

      // Match the lobby's numeric choices before changing scores or timers.
      const totalRounds = options?.totalRounds;
      if (![7, 9, 11].includes(totalRounds)) {
        socket.emit('room_error', {
          code: 'INVALID_TOTAL_ROUNDS',
          error: 'Tur sayısı 7, 9 veya 11 olmalıdır. / Total rounds must be 7, 9 or 11.'
        });
        return;
      }

      const nonHostPlayers = room.players.filter(p => p.id !== room.host);
      const allReady = nonHostPlayers.every(p => p.isReady) && nonHostPlayers.length >= 1;
      if (!allReady) {
        console.log(`[START_GAME] Not all players ready in room ${roomCode}`);
        return;
      }
      
      // Reset player scores for a newly started game
      cancelRoomTimers(room);
      room.players.forEach(p => {
        p.score = 0;
        p.streak = 0;
        p.pointsDelta = 0;
      });

      room.totalRounds = totalRounds;
      room.currentRound = 0;
      room.isStarted = true;
      room.state = 'starting';
      
      // Broadcast game_started event to ALL players in the room
      console.log(`[START_GAME] Game starting in room ${roomCode} - Broadcasting to ${room.players.length} players`);
      io.to(roomCode).emit('game_started', { roomCode, room: sanitizeRoom(room) });
      
      // CRITICAL FIX: 1500ms delay to prevent race condition (clients need time to unmount Lobby and mount Arena)
      scheduleRoundTimer(roomCode, room, 'starting', 1500, () => {
        startPreRound(io, roomCode, room);
      });
    } catch (error) {
      console.error(`[ERROR] start_game failed for socket ${socket.id}:`, error);
    }
  });

  socket.on('start_next_round', () => {
    try {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) {
        console.error(`[ERROR] start_next_round: Socket ${socket.id} not in any room`);
        return;
      }

      const room = getRoom(roomCode);
      if (!room) {
        console.error(`[ERROR] start_next_round: Room ${roomCode} not found`);
        return;
      }

      if (room.host === socket.id && room.state === 'reveal' && room.currentRound < room.totalRounds) {
        console.log(`[START_NEXT_ROUND] Starting round ${room.currentRound + 1} in room ${roomCode}`);
        startPreRound(io, roomCode, room);
      }
    } catch (error) {
      console.error(`[ERROR] start_next_round failed for socket ${socket.id}:`, error);
    }
  });
  
  socket.on('key_pressed', (key) => {
    try {
      const roomCode = socketToRoom.get(socket.id);
      if (!roomCode) return;

      const room = getRoom(roomCode);
      if (!room || room.state !== 'playing') return;

      const player = room.players.find(p => p.id === socket.id);
      
      // Allow key press only if it's one of the valid activeKeys
      if (player && !player.lockedKey && !player.eliminated && room.activeKeys.includes(key)) {
        player.lockedKey = key;
        player.timeSpent = Date.now() - room.roundStartTime;
        console.log(`[KEY_PRESSED] Player ${socket.id} locked key ${key} in room ${roomCode}`);
        io.to(roomCode).emit('player_locked', { playerId: player.id });
      }
    } catch (error) {
      console.error(`[ERROR] key_pressed failed for socket ${socket.id}:`, error);
    }
  });
}

function joinRoom(io, socket, code, nickname, callback) {
  try {
    // Validate room exists
    const room = getRoom(code);
    if (!room) {
      console.error(`[JOIN_ROOM] Room ${code} not found for socket ${socket.id}`);
      if (callback) callback({ error: 'Oda bulunamadı! / Room not found!' });
      return;
    }

    const existingPlayer = room.players.find(p => p.id === socket.id);

    // Repeated joins must not count an existing member as a new player.
    if (!existingPlayer && room.players.length >= 10) {
      console.log(`[JOIN_ROOM] Room ${code} is full (${room.players.length}/10)`);
      if (callback) callback({ error: 'Oda dolu! / Room is full! (Max 10)' });
      return;
    }

    // Check if game already started (except for host reconnection)
    if (!existingPlayer && room.isStarted && socket.id !== room.host) {
      console.log(`[JOIN_ROOM] Game already started in room ${code}, rejecting socket ${socket.id}`);
      if (callback) callback({ error: 'Oyun başlamış! / Game already in progress!' });
      return;
    }

    // Only leave the current room after the destination has accepted the player.
    const previousRoomCode = socketToRoom.get(socket.id);
    if (previousRoomCode && previousRoomCode !== code) {
      leaveRoom(io, socket);
    }

    // Keep repeated joins to the same room idempotent.
    if (existingPlayer) {
      console.log(`[JOIN_ROOM] Socket ${socket.id} reconnecting to room ${code}`);
      existingPlayer.nickname = nickname;
      socket.join(code);
      socketToRoom.set(socket.id, code);
      if (callback) callback({ success: true, room: sanitizeRoom(room) });
      io.to(code).emit('room_state_update', sanitizeRoom(room));
      return;
    }

    // Add new player to room
    socket.join(code);
    socketToRoom.set(socket.id, code);
    
    room.players.push({
      id: socket.id,
      nickname: nickname,
      isReady: false,
      lockedKey: null,
      timeSpent: 0,
      score: 0,
      streak: 0,
      pointsDelta: 0,
      eliminated: false,
      joinedAt: Date.now()
    });

    console.log(`[JOIN_ROOM] Socket ${socket.id} (${nickname}) joined room ${code} - Total players: ${room.players.length}`);

    if (callback) callback({ success: true, room: sanitizeRoom(room) });
    io.to(code).emit('room_state_update', sanitizeRoom(room));
  } catch (error) {
    console.error(`[ERROR] joinRoom failed for socket ${socket.id} in room ${code}:`, error);
    if (callback) callback({ error: 'Failed to join room. Please try again.' });
  }
}

function sanitizeRoom(room) {
  return {
    id: room.id,
    host: room.host,
    state: room.state,
    isStarted: room.isStarted,
    totalRounds: room.totalRounds,
    currentRound: room.currentRound,
    players: room.players.map(p => ({
      id: p.id,
      nickname: p.nickname,
      isReady: p.isReady,
      score: p.score,
      streak: p.streak,
      pointsDelta: room.state === 'reveal' || room.state === 'ended' ? p.pointsDelta : 0,
      lockedKey: room.state === 'playing' ? (p.lockedKey ? true : null) : p.lockedKey,
      eliminated: p.eliminated,
    })),
  };
}

// Share departure rules between room switches and disconnects.
function leaveRoom(io, socket) {
  const roomCode = socketToRoom.get(socket.id);
  if (!roomCode) return;

  // Stop old-room events before broadcasting the updated player list.
  socket.leave(roomCode);
  socketToRoom.delete(socket.id);

  const room = getRoom(roomCode);
  if (!room) return;

  const playerIndex = room.players.findIndex(p => p.id === socket.id);
  if (playerIndex === -1) return;

  const [leavingPlayer] = room.players.splice(playerIndex, 1);
  console.log(`[LEAVE_ROOM] Removed ${leavingPlayer.nickname} (${socket.id}) from room ${roomCode}`);

  if (room.players.length === 0) {
    cancelRoomTimers(room);
    delete rooms[roomCode];
    return;
  }

  if (room.host === socket.id) {
    room.host = room.players[0].id;
  }

  // Keep the existing game running if at least two players remain.
  if (room.players.length <= 1) {
    cancelRoomTimers(room);
    room.isStarted = false;
    room.state = 'lobby';
    room.currentRound = 0;
    room.roundStartTime = 0;
    room.currentDuration = 0;
    room.activeKeys = [];
    room.players.forEach(p => {
      p.isReady = false;
      p.lockedKey = null;
      p.timeSpent = 0;
      p.eliminated = false;
      p.pointsDelta = 0;
    });
  }

  io.to(roomCode).emit('room_state_update', sanitizeRoom(room));
}

function handleDisconnect(io, socket) {
  try {
    console.log(`[DISCONNECT] Socket disconnecting: ${socket.id}`);
    leaveRoom(io, socket);
  } catch (error) {
    console.error(`[ERROR] handleDisconnect failed for socket ${socket.id}:`, error);
    // Clean up socketToRoom mapping even if there's an error
    socketToRoom.delete(socket.id);
  }
}

function startPreRound(io, code, room) {
  cancelRoomTimers(room);
  room.currentRound += 1;
  room.state = 'pre_round';
  
  const possibleKeys = 'QWERTYUIOPASDFGHJKLZXCVBNM1234567890'.split('');
  // Dynamic Pool size relative to player count
  const poolSize = Math.min(possibleKeys.length, room.players.length * 2);
  const activeKeys = possibleKeys.sort(() => 0.5 - Math.random()).slice(0, poolSize);
  
  room.activeKeys = activeKeys;
  room.currentDuration = Math.floor(Math.random() * 5000) + 5000;

  room.players.forEach(p => {
    p.lockedKey = null;
    p.timeSpent = 0;
    p.eliminated = false;
    p.pointsDelta = 0;
  });

  const PRE_ROUND_DURATION = 3000;
  // CRITICAL FIX: Ensure endTime is a strict integer timestamp
  const preRoundEndTime = Math.floor(Date.now() + PRE_ROUND_DURATION);

  console.log(`[PRE_ROUND] Starting pre-round ${room.currentRound} in room ${code} - endTime: ${preRoundEndTime}`);

  io.to(code).emit('pre_round_started', {
    round: room.currentRound,
    totalRounds: room.totalRounds,
    activeKeys: room.activeKeys,
    endTime: preRoundEndTime
  });

  scheduleRoundTimer(code, room, 'pre_round', PRE_ROUND_DURATION, () => {
    startActiveRound(io, code, room);
  });
}

function startActiveRound(io, code, room) {
  room.state = 'playing';
  room.roundStartTime = Date.now();
  // CRITICAL FIX: Ensure endTime is a strict integer timestamp
  const roundEndTime = Math.floor(room.roundStartTime + room.currentDuration);
  
  console.log(`[ACTIVE_ROUND] Starting active round in room ${code} - endTime: ${roundEndTime}, duration: ${room.currentDuration}ms`);
  
  io.to(code).emit('round_started', {
    activeKeys: room.activeKeys,
    endTime: roundEndTime
  });

  scheduleRoundTimer(code, room, 'playing', room.currentDuration, () => {
    endRound(io, code, room);
  });
}

function endRound(io, code, room) {
   room.state = 'reveal';
   const keyCounts = {};
   room.players.forEach(p => {
     if (p.lockedKey) {
       keyCounts[p.lockedKey] = (keyCounts[p.lockedKey] || 0) + 1;
     }
   });

   const MAX_TIME = room.currentDuration;
   const BASE_REWARD = 500;
   const SPEED_MULT = 0.1;
   const BASE_PENALTY = 200;
   const PENALTY_MULT = 0.05;

   room.players.forEach(p => {
     if (!p.lockedKey) {
       // Idle Player Penalty
       const penalty = Math.floor(BASE_PENALTY + (MAX_TIME * PENALTY_MULT));
       p.eliminated = true;
       p.pointsDelta = -penalty;
       p.score -= penalty;
       p.streak = 0;
     } else if (keyCounts[p.lockedKey] > 1) {
       // Clash Penalty
       const penalty = Math.floor(BASE_PENALTY + ((p.timeSpent || MAX_TIME) * PENALTY_MULT));
       p.eliminated = true;
       p.pointsDelta = -penalty;
       p.score -= penalty;
       p.streak = 0;
     } else {
       // Survival Reward
       const reward = Math.floor((BASE_REWARD + (MAX_TIME - (p.timeSpent || 0)) * SPEED_MULT) * (p.streak + 1));
       p.pointsDelta = reward;
       p.score += reward;
       p.streak += 1;
     }
   });

   const isGameOver = room.currentRound >= room.totalRounds;

   console.log(`[END_ROUND] Round ${room.currentRound} ended in room ${code}. isGameOver: ${isGameOver}`);

   if (isGameOver) {
      room.state = 'ended';
      room.isStarted = false;
      console.log(`[GAME_OVER] Game finished in room ${code}. Broadcasting game_over event.`);
      io.to(code).emit('game_over', { players: sanitizeRoom(room).players });
      
      // Track cleanup with the other room timers so restarts and resets cancel it.
      const version = room.timerVersion;
      const timer = setTimeout(() => {
        room.roomTimers.delete(timer);
        // A queued callback must still belong to this room and completed game.
        if (rooms[code] !== room || room.timerVersion !== version ||
            room.state !== 'ended' || room.isStarted) return;
        console.log(`[CLEANUP] Deleting room ${code} after game over`);
        delete rooms[code];
      }, 30000);
      room.roomTimers.add(timer);
   } else {
      io.to(code).emit('round_ended', { players: sanitizeRoom(room).players, isGameOver });
      
      // Automatically start next round after 5 seconds
      console.log(`[AUTO_NEXT] Scheduling next round in 5 seconds for room ${code}`);
      scheduleRoundTimer(code, room, 'reveal', 5000, () => {
        startPreRound(io, code, room);
      });
   }
}

module.exports = {
  handleConnection,
  handleDisconnect
};
