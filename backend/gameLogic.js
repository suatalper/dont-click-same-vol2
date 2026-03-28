const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  if (rooms[code]) return generateRoomCode();
  return code;
}

function handleConnection(io, socket) {
  socket.on('create_room', (data, callback) => {
    const nickname = (data && data.nickname) || `Player${Math.floor(Math.random() * 999)}`;
    const code = generateRoomCode();
    
    // Explicitly initialize room in memory
    rooms[code] = {
      id: code,
      players: [],
      host: socket.id,
      state: 'lobby', // lobby, pre_round, playing, reveal, ended
      isStarted: false,
      totalRounds: 7,
      currentRound: 0,
      roundStartTime: 0,
      currentDuration: 0,
      activeKeys: []
    };
    
    console.log(`Room Created: ${code} by Host: ${socket.id}`);
    
    // Proceed to join
    joinRoom(io, socket, code, nickname, callback);
  });

  socket.on('join_room', (data, callback) => {
    let code, nickname;
    if (typeof data === 'string') {
      code = data;
      nickname = `Player${Math.floor(Math.random() * 999)}`;
    } else if (data && typeof data === 'object') {
      code = data.code;
      nickname = data.nickname || `Player${Math.floor(Math.random() * 999)}`;
    }
    
    // Ensure code is string and uppercase
    if (code) code = code.toUpperCase();
    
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

  socket.on('start_game', (options) => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.host === socket.id) {
        const nonHostPlayers = room.players.filter(p => p.id !== room.host);
        const allReady = nonHostPlayers.every(p => p.isReady) && nonHostPlayers.length >= 1;
        if (!allReady) {
          return;
        }
        
        // Reset player scores for a newly started game
        room.players.forEach(p => {
          p.score = 0;
          p.streak = 0;
          p.pointsDelta = 0;
        });

        room.totalRounds = options?.totalRounds || 7;
        room.currentRound = 0;
        room.isStarted = true;
        room.state = 'starting';
        
        // Broadcast game_started event to ALL players in the room
        console.log(`Game starting in room ${code} - Broadcasting to all players`);
        io.to(code).emit('game_started', { roomCode: code });
        
        // Small delay to ensure clients receive the event before pre_round starts
        setTimeout(() => {
          if (rooms[code]) {
            startPreRound(io, code, room);
          }
        }, 500);
        break;
      }
    }
  });

  socket.on('start_next_round', () => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.host === socket.id && room.state === 'reveal' && room.currentRound < room.totalRounds) {
        startPreRound(io, code, room);
        break;
      }
    }
  });
  
  socket.on('key_pressed', (key) => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.state !== 'playing') continue;
      const player = room.players.find(p => p.id === socket.id);
      
      // Allow key press only if it's one of the valid activeKeys
      if (player && !player.lockedKey && !player.eliminated && room.activeKeys.includes(key)) {
        player.lockedKey = key;
        player.timeSpent = Date.now() - room.roundStartTime;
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

  if (room.isStarted && socket.id !== room.host) {
    if (callback) callback({ error: 'Oyun başlamış! / Game already in progress!' });
    return;
  }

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
    timeSpent: 0,
    score: 0,
    streak: 0,
    pointsDelta: 0,
    eliminated: false,
  });

  console.log(`User joined: ${code} - Socket: ${socket.id} - Nick: ${nickname}`);

  if (callback) callback({ success: true, room: sanitizeRoom(room) });
  io.to(code).emit('room_state_update', sanitizeRoom(room));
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
        if (room.players.length <= 1) {
          room.isStarted = false; // Reset if everyone left or 1 player left
        }
        io.to(code).emit('room_state_update', sanitizeRoom(room));
      }
      break;
    }
  }
}

function startPreRound(io, code, room) {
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

  io.to(code).emit('pre_round_started', { 
    round: room.currentRound, 
    totalRounds: room.totalRounds,
    activeKeys: room.activeKeys,
    startTime: Date.now(),
    endTime: Date.now() + 3000
  });

  setTimeout(() => {
    // Make sure room still exists
    if(rooms[code]) startActiveRound(io, code, rooms[code]);
  }, 3000);
}

function startActiveRound(io, code, room) {
  room.state = 'playing';
  room.roundStartTime = Date.now();
  
  io.to(code).emit('round_started', { 
    duration: room.currentDuration, 
    activeKeys: room.activeKeys,
    startTime: room.roundStartTime,
    endTime: room.roundStartTime + room.currentDuration
  });

  setTimeout(() => {
    if(rooms[code]) endRound(io, code, rooms[code]);
  }, room.currentDuration);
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

   if (isGameOver) {
      room.state = 'ended';
      room.isStarted = false;
      io.to(code).emit('game_over', { players: sanitizeRoom(room).players });
   } else {
      io.to(code).emit('round_ended', { players: sanitizeRoom(room).players, isGameOver });
   }
}

module.exports = {
  handleConnection,
  handleDisconnect
};
