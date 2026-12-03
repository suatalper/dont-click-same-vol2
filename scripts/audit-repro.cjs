// Regression checks for fixed backend defects using fake sockets and timers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup({ random } = {}) {
  const timers = [];
  const events = [];
  const sockets = new Map();
  const context = {
    module: { exports: {} }, console: { log() {}, error() {} },
    setTimeout(fn, delay) {
      const timer = { fn, delay };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) {
      const index = timers.indexOf(timer);
      if (index !== -1) timers.splice(index, 1);
    },
  };
  if (random) context.Math = Object.assign(Object.create(Math), { random });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../backend/gameLogic.js'), 'utf8'), context);
  const game = context.module.exports;
  const io = { to(code) { return { emit(name, data) {
    const event = { code, name, data };
    events.push(event);
    for (const socket of sockets.values()) {
      if (socket.rooms.has(code)) socket.received.push(event);
    }
  } }; } };
  function player(id) {
    const handlers = {};
    const socket = {
      id, rooms: new Set([id]), received: [],
      on(name, fn) { handlers[name] = fn; },
      join(code) { this.rooms.add(code); },
      leave(code) { this.rooms.delete(code); },
      emit(name, data) { this.received.push({ name, data }); },
    };
    sockets.set(id, socket);
    game.handleConnection(io, socket);
    return { socket, handlers };
  }
  const host = player('host');
  let code;
  host.handlers.create_room({ nickname: 'Host' }, res => { code = res.room.id; });
  const guest = player('guest');
  guest.handlers.join_room({ code, nickname: 'Guest' }, () => {});
  guest.handlers.toggle_ready(true);
  function run(delay) {
    const index = timers.findIndex(t => t.delay === delay);
    assert.notEqual(index, -1, `Missing timer ${delay}`);
    timers.splice(index, 1)[0].fn();
  }
  return { game, io, events, timers, host, guest, code, run, player,
    latest(roomCode = code) { return events.filter(e => e.code === roomCode && e.name === 'room_state_update').at(-1).data; } };
}

function switchRoom(s, client, action) {
  let destination;
  if (action === 'join_room') {
    const owner = s.player('destination-owner');
    owner.handlers.create_room({ nickname: 'Destination owner' }, res => { destination = res.room.id; });
  }
  let response;
  client.handlers[action]({ code: destination, nickname: 'Moved' }, res => { response = res; });
  assert.ok(response.success);
  return response.room.id;
}

function finishGame(s, totalRounds) {
  s.host.handlers.start_game({ totalRounds });
  s.run(1500);
  for (let round = 1; round <= totalRounds; round++) {
    assert.equal(s.events.at(-1).name, 'pre_round_started');
    assert.equal(s.events.at(-1).data.round, round);
    assert.equal(s.events.at(-1).data.totalRounds, totalRounds);
    s.run(3000);
    const activeRound = s.events.at(-1);
    assert.equal(activeRound.name, 'round_started');
    s.host.handlers.key_pressed(activeRound.data.activeKeys[0]);
    s.guest.handlers.key_pressed(activeRound.data.activeKeys[1]);
    s.run(s.timers.find(t => t.delay >= 5000 && t.delay < 10000).delay);
    assert.equal(s.events.at(-1).name, round === totalRounds ? 'game_over' : 'round_ended');
    if (round < totalRounds) s.run(5000);
  }
}

{
  const s = setup(); s.events.length = 0;
  s.host.handlers.start_game({ totalRounds: 9 });
  const started = s.events.find(e => e.name === 'game_started');
  assert.ok(started);
  assert.equal(started.data.roomCode, s.code);
  assert.equal(started.data.room.id, s.code);
  assert.equal(started.data.room.host, 'host');
  assert.equal(started.data.room.state, 'starting');
  assert.equal(started.data.room.isStarted, true);
  assert.equal(started.data.room.totalRounds, 9);
  assert.equal(started.data.room.currentRound, 0);
  assert.equal(started.data.room.players.length, 2);
  assert.equal(started.data.room.players[0].id, 'host');
  assert.equal(started.data.room.players[1].id, 'guest');
  assert.equal(started.data.room.players[0].score, 0);
  assert.equal('timeSpent' in started.data.room.players[0], false);
  s.run(1500); s.run(3000);
  assert.equal(s.events.some(e => e.name === 'room_state_update'), false);
  assert.equal(s.events.some(e => e.name === 'round_started'), true);
  console.log('PASS: game_started supplies a sanitized room before arena timers begin');
}

{
  const s = setup();
  s.host.handlers.start_game({ totalRounds: 7 });
  function assertDuplicateIgnored(state) {
    s.guest.handlers.toggle_ready(true);
    const before = JSON.stringify(s.latest());
    assert.equal(s.latest().state, state);
    const timersBefore = s.timers.length;
    const eventsBefore = s.events.length;
    const receivedBefore = s.host.socket.received.length;
    for (let i = 0; i < 10; i++) {
      for (const options of [{ totalRounds: 11 }, { totalRounds: -1 }, {}, null]) {
        s.host.handlers.start_game(options);
      }
    }
    assert.equal(s.timers.length, timersBefore);
    assert.equal(s.events.length, eventsBefore);
    assert.equal(s.host.socket.received.length, receivedBefore);
    s.guest.handlers.toggle_ready(true);
    assert.equal(JSON.stringify(s.latest()), before);
  }
  assertDuplicateIgnored('starting');
  s.run(1500);
  assertDuplicateIgnored('pre_round');
  s.run(3000);
  assertDuplicateIgnored('playing');
  const activeRound = s.events.find(e => e.name === 'round_started');
  s.host.handlers.key_pressed(activeRound.data.activeKeys[0]);
  s.guest.handlers.key_pressed(activeRound.data.activeKeys[1]);
  s.run(s.timers.find(t => t.delay >= 5000 && t.delay < 10000).delay);
  assertDuplicateIgnored('reveal');
  assert.ok(s.latest().players.every(p => p.score > 0));
  assert.equal(s.events.filter(e => e.name === 'game_started').length, 1);
  assert.equal(s.events.filter(e => e.name === 'pre_round_started').length, 1);
  assert.equal(s.events.filter(e => e.name === 'round_ended').length, 1);
  s.run(5000);
  assert.equal(s.events.filter(e => e.name === 'pre_round_started').at(-1).data.round, 2);
  console.log('PASS: duplicate starts preserve timers, scores and rounds in every active phase');
}

for (const phase of ['starting', 'pre_round', 'playing', 'reveal']) {
  for (const leaving of ['host', 'guest']) {
    const s = setup(); s.host.handlers.start_game({ totalRounds: 7 });
    if (phase !== 'starting') s.run(1500);
    if (phase === 'playing' || phase === 'reveal') s.run(3000);
    if (phase === 'reveal') s.run(s.timers[0].delay);
    const staleTimers = [...s.timers];
    assert.equal(staleTimers.length, 1);
    s.game.handleDisconnect(s.io, s[leaving].socket);
    const remaining = leaving === 'host' ? s.guest : s.host;
    const reset = s.latest();
    assert.equal(reset.state, 'lobby');
    assert.equal(reset.isStarted, false);
    assert.equal(reset.currentRound, 0);
    assert.equal(reset.host, remaining.socket.id);
    assert.equal(reset.players.length, 1);
    assert.equal(reset.players[0].isReady, false);
    assert.equal(reset.players[0].lockedKey, null);
    assert.equal(reset.players[0].eliminated, false);
    assert.equal(s.timers.length, 0);
    const eventCount = s.events.length;
    // Even an already queued callback cannot resurrect an interrupted game.
    staleTimers.forEach(t => t.fn());
    assert.equal(s.events.length, eventCount);
    const newcomer = s.player('newcomer');
    newcomer.handlers.join_room({ code: s.code, nickname: 'New' }, res => assert.ok(res.success));
    newcomer.handlers.toggle_ready(true);
    remaining.handlers.start_game({ totalRounds: 7 });
    const restartEvents = s.events.length;
    staleTimers.forEach(t => t.fn());
    assert.equal(s.events.length, restartEvents);
    assert.equal(s.timers.length, 1);
    s.run(1500);
    assert.equal(s.events.at(-1).name, 'pre_round_started');
    assert.equal(s.events.at(-1).data.round, 1);
    console.log(`PASS: ${leaving} disconnect in ${phase} cancels timers and allows a clean restart`);
  }
}

{
  const s = setup();
  const third = s.player('third');
  third.handlers.join_room({ code: s.code, nickname: 'Third' }, () => {});
  third.handlers.toggle_ready(true);
  s.host.handlers.start_game({ totalRounds: 7 }); s.run(1500);
  s.game.handleDisconnect(s.io, s.host.socket);
  assert.equal(s.latest().host, 'guest');
  assert.equal(s.latest().state, 'pre_round');
  assert.equal(s.timers.length, 1);
  s.run(3000);
  assert.equal(s.events.at(-1).name, 'round_started');
  s.game.handleDisconnect(s.io, s.guest.socket);
  s.game.handleDisconnect(s.io, third.socket);
  assert.equal(s.timers.length, 0);
  let result;
  s.host.handlers.join_room({ code: s.code }, res => { result = res; });
  assert.ok(result.error);
  console.log('PASS: two remaining players continue; empty rooms cancel timers and disappear');
}

for (const action of ['create_room', 'join_room']) {
  for (const phase of ['lobby', 'starting', 'pre_round', 'playing', 'reveal']) {
    for (const leaving of ['host', 'guest']) {
      const s = setup();
      if (phase !== 'lobby') s.host.handlers.start_game({ totalRounds: 7 });
      if (['pre_round', 'playing', 'reveal'].includes(phase)) s.run(1500);
      if (['playing', 'reveal'].includes(phase)) s.run(3000);
      if (phase === 'reveal') s.run(s.timers[0].delay);
      const staleTimers = [...s.timers];
      const moving = s[leaving];
      const remaining = leaving === 'host' ? s.guest : s.host;
      const receivedBefore = moving.socket.received.length;
      const destination = switchRoom(s, moving, action);
      assert.notEqual(destination, s.code);
      assert.equal(moving.socket.rooms.has(s.code), false);
      assert.equal(moving.socket.rooms.has(destination), true);
      const oldRoom = s.latest();
      assert.deepEqual(Array.from(oldRoom.players, p => p.id), [remaining.socket.id]);
      assert.equal(oldRoom.host, remaining.socket.id);
      assert.equal(oldRoom.state, 'lobby');
      assert.equal(oldRoom.isStarted, false);
      assert.equal(oldRoom.currentRound, 0);
      assert.equal(oldRoom.players[0].isReady, false);
      assert.equal(oldRoom.players[0].lockedKey, null);
      assert.equal(s.timers.length, 0);
      const eventCount = s.events.length;
      staleTimers.forEach(t => t.fn());
      assert.equal(s.events.length, eventCount);
      moving.handlers.toggle_ready(true);
      assert.equal(s.events.at(-1).code, destination);
      assert.equal(s.latest(destination).players.find(p => p.id === moving.socket.id).isReady, true);
      remaining.handlers.toggle_ready(true);
      assert.equal(moving.socket.received.slice(receivedBefore).some(e => e.code === s.code), false);
      const oldRoomBeforeDisconnect = JSON.stringify(s.latest());
      s.game.handleDisconnect(s.io, moving.socket);
      assert.equal(JSON.stringify(s.latest()), oldRoomBeforeDisconnect);
      assert.equal(moving.socket.rooms.has(destination), false);
      let response;
      const probe = s.player('probe');
      probe.handlers.join_room({ code: destination }, res => { response = res; });
      if (action === 'create_room') assert.ok(response.error);
      else assert.deepEqual(Array.from(response.room.players, p => p.id), ['destination-owner', 'probe']);
      console.log(`PASS: ${leaving} ${action} from ${phase} cleans membership, timers and later disconnect`);
    }
  }

  {
    const s = setup();
    s.game.handleDisconnect(s.io, s.guest.socket);
    switchRoom(s, s.host, action);
    let response;
    const probe = s.player('probe');
    probe.handlers.join_room({ code: s.code }, res => { response = res; });
    assert.ok(response.error);
    console.log(`PASS: ${action} deletes an emptied previous room`);
  }

  {
    const s = setup();
    const third = s.player('third');
    third.handlers.join_room({ code: s.code }, res => assert.ok(res.success));
    third.handlers.toggle_ready(true);
    s.host.handlers.start_game({ totalRounds: 7 }); s.run(1500);
    const destination = switchRoom(s, s.host, action);
    assert.equal(s.latest().host, 'guest');
    assert.equal(s.latest().players.length, 2);
    assert.equal(s.latest().state, 'pre_round');
    assert.equal(s.timers.length, 1);
    s.host.socket.received.length = 0;
    s.run(3000);
    assert.equal(s.events.at(-1).name, 'round_started');
    assert.equal(s.events.at(-1).code, s.code);
    assert.equal(s.host.socket.rooms.has(destination), true);
    assert.equal(s.host.socket.received.length, 0);
    console.log(`PASS: ${action} transfers host and lets two remaining players continue without leaking events`);
  }
}

for (const rejection of ['missing', 'full', 'started']) {
  const s = setup();
  const owner = s.player('destination-owner');
  let destination = 'MISSING';
  if (rejection !== 'missing') {
    owner.handlers.create_room({}, res => { destination = res.room.id; });
    const guests = rejection === 'full' ? 9 : 1;
    for (let i = 0; i < guests; i++) {
      const guest = s.player(`destination-guest-${i}`);
      guest.handlers.join_room({ code: destination }, res => assert.ok(res.success));
      guest.handlers.toggle_ready(true);
    }
    if (rejection === 'started') owner.handlers.start_game({ totalRounds: 7 });
  }
  const before = JSON.stringify(s.latest());
  let response;
  s.host.handlers.join_room({ code: destination }, res => { response = res; });
  assert.ok(response.error);
  assert.equal(JSON.stringify(s.latest()), before);
  assert.equal(s.host.socket.rooms.has(s.code), true);
  assert.equal(s.host.socket.rooms.has(destination), false);
  s.host.handlers.toggle_ready(true);
  assert.equal(s.events.at(-1).code, s.code);
  console.log(`PASS: rejected ${rejection} destination preserves the previous room and mapping`);
}

for (const phase of ['lobby', 'playing']) {
  const s = setup();
  for (let i = 0; i < 8; i++) {
    const extra = s.player(`extra-${i}`);
    extra.handlers.join_room({ code: s.code }, res => assert.ok(res.success));
    extra.handlers.toggle_ready(true);
  }
  if (phase === 'playing') {
    s.host.handlers.start_game({ totalRounds: 7 }); s.run(1500); s.run(3000);
    const activeRound = s.events.find(e => e.name === 'round_started');
    s.guest.handlers.key_pressed(activeRound.data.activeKeys[0]);
  }
  s.guest.handlers.toggle_ready(true);
  const timersBefore = [...s.timers];
  const before = JSON.stringify(s.latest());
  let response;
  s.guest.handlers.join_room({ code: s.code, nickname: 'Guest' }, res => { response = res; });
  assert.ok(response.success);
  assert.equal(JSON.stringify(response.room), before);
  assert.equal(response.room.players.length, 10);
  assert.deepEqual(s.timers, timersBefore);
  assert.deepEqual([...s.guest.socket.rooms], ['guest', s.code]);
  console.log(`PASS: repeated join to the same full ${phase} room preserves players and timers`);
}

const invalidRoundRequests = [
  ...[-1, 0, 1, 6, 8, 10, 12, 1000000, 7.5, '7', '9', '11', 'abc', '',
    null, undefined, true, false, {}, [], [7], NaN, Infinity, -Infinity].map(totalRounds => ({
      label: `totalRounds=${String(totalRounds)} (${typeof totalRounds})`,
      options: { totalRounds },
    })),
  ...[undefined, null, {}, 7, '7', []].map(options => ({
    label: `payload=${JSON.stringify(options)}`, options,
  })),
];

for (const phase of ['lobby', 'ended']) {
  for (const { label, options } of invalidRoundRequests) {
    const s = setup();
    if (phase === 'ended') finishGame(s, 7);
    s.guest.handlers.toggle_ready(true);
    const before = JSON.stringify(s.latest());
    assert.equal(s.latest().state, phase);
    const timersBefore = [...s.timers];
    const eventsBefore = s.events.length;
    const hostReceivedBefore = s.host.socket.received.length;
    const guestReceivedBefore = s.guest.socket.received.length;
    s.host.handlers.start_game(options);
    const errors = s.host.socket.received.slice(hostReceivedBefore);
    assert.equal(errors.length, 1, label);
    assert.equal(errors[0].name, 'room_error');
    assert.equal(errors[0].data.code, 'INVALID_TOTAL_ROUNDS');
    assert.equal(typeof errors[0].data.error, 'string');
    assert.ok(errors[0].data.error.length > 0);
    assert.equal(s.guest.socket.received.length, guestReceivedBefore);
    assert.equal(s.events.length, eventsBefore);
    assert.deepEqual(s.timers, timersBefore);
    // Refresh the snapshot to verify actual state, rather than an old broadcast.
    s.guest.handlers.toggle_ready(true);
    assert.equal(JSON.stringify(s.latest()), before);
    s.host.handlers.start_game({ totalRounds: 9 });
    assert.equal(s.events.at(-1).name, 'game_started');
    assert.equal(s.events.at(-1).data.room.totalRounds, 9);
    assert.equal(s.events.at(-1).data.room.currentRound, 0);
    assert.ok(s.events.at(-1).data.room.players.every(p => p.score === 0));
    console.log(`PASS: ${label} in ${phase} returns a private error without changing state, scores or timers`);
  }
}

for (const totalRounds of [7, 9, 11]) {
  const s = setup();
  finishGame(s, totalRounds);
  assert.equal(s.events.filter(e => e.name === 'game_started').length, 1);
  assert.equal(s.events.filter(e => e.name === 'pre_round_started').length, totalRounds);
  assert.equal(s.events.filter(e => e.name === 'round_started').length, totalRounds);
  assert.equal(s.events.filter(e => e.name === 'round_ended').length, totalRounds - 1);
  assert.equal(s.events.filter(e => e.name === 'game_over').length, 1);
  s.guest.handlers.toggle_ready(true);
  assert.equal(s.latest().state, 'ended');
  assert.equal(s.latest().currentRound, totalRounds);
  assert.equal(s.latest().totalRounds, totalRounds);
  assert.ok(s.latest().players.every(p => p.score > 0));
  console.log(`PASS: allowed totalRounds=${totalRounds} completes exactly ${totalRounds} rounds`);
}

for (const phase of ['starting', 'pre_round', 'playing', 'reveal', 'ended']) {
  const s = setup(); finishGame(s, 7);
  const oldCleanup = s.timers.find(t => t.delay === 30000);
  assert.ok(oldCleanup);
  if (phase === 'ended') finishGame(s, 9);
  else {
    s.host.handlers.start_game({ totalRounds: 9 });
    if (phase !== 'starting') s.run(1500);
    if (['playing', 'reveal'].includes(phase)) s.run(3000);
    if (phase === 'reveal') s.run(s.timers.find(t => t.delay >= 5000 && t.delay < 10000).delay);
  }
  assert.equal(s.timers.includes(oldCleanup), false);
  assert.equal(s.timers.length, 1);
  s.guest.handlers.toggle_ready(true);
  const before = JSON.stringify(s.latest());
  assert.equal(s.latest().state, phase);
  const timersBefore = [...s.timers];
  const eventsBefore = s.events.length;
  // A timeout already queued before clearTimeout must also be harmless.
  oldCleanup.fn();
  assert.deepEqual(s.timers, timersBefore);
  assert.equal(s.events.length, eventsBefore);
  s.guest.handlers.toggle_ready(true);
  assert.equal(JSON.stringify(s.latest()), before);
  s.run(s.timers[0].delay);
  if (phase === 'ended') {
    let response;
    s.guest.handlers.join_room({ code: s.code }, res => { response = res; });
    assert.ok(response.error);
  } else {
    const expectedEvent = {
      starting: 'pre_round_started', pre_round: 'round_started',
      playing: 'round_ended', reveal: 'pre_round_started',
    }[phase];
    assert.equal(s.events.at(-1).name, expectedEvent);
    assert.equal(s.events.at(-1).code, s.code);
  }
  console.log(`PASS: old game cleanup cannot delete a restarted ${phase} room or cancel its current timer`);
}

{
  const s = setup();
  const oldCleanups = [];
  for (const totalRounds of [7, 9, 11]) {
    finishGame(s, totalRounds);
    assert.equal(s.timers.length, 1);
    assert.equal(s.timers[0].delay, 30000);
    oldCleanups.push(s.timers[0]);
  }
  const currentCleanup = oldCleanups.pop();
  oldCleanups.forEach(t => t.fn());
  assert.deepEqual(s.timers, [currentCleanup]);
  s.guest.handlers.toggle_ready(true);
  assert.equal(s.latest().state, 'ended');
  assert.equal(s.latest().totalRounds, 11);
  s.run(30000);
  let response;
  s.guest.handlers.join_room({ code: s.code }, res => { response = res; });
  assert.ok(response.error);
  assert.equal(s.timers.length, 0);
  console.log('PASS: repeated completed games replace old cleanup timers and only the latest cleanup deletes the room');
}

for (const attempt of ['none', 'invalid_rounds', 'not_ready', 'non_host']) {
  const s = setup(); finishGame(s, 7);
  const cleanup = s.timers[0];
  assert.equal(cleanup.delay, 30000);
  if (attempt === 'invalid_rounds') s.host.handlers.start_game({ totalRounds: -1 });
  if (attempt === 'not_ready') {
    s.guest.handlers.toggle_ready(false);
    s.host.handlers.start_game({ totalRounds: 7 });
  }
  if (attempt === 'non_host') s.guest.handlers.start_game({ totalRounds: 7 });
  assert.deepEqual(s.timers, [cleanup]);
  s.run(30000);
  const probe = s.player('probe');
  let response;
  probe.handlers.join_room({ code: s.code }, res => { response = res; });
  assert.ok(response.error);
  assert.equal(s.timers.length, 0);
  console.log(`PASS: ended room still expires after 30 seconds with restart attempt=${attempt}`);
}

for (const action of ['disconnect', 'create_room', 'join_room']) {
  for (const leaving of ['host', 'guest']) {
    const s = setup(); finishGame(s, 7);
    const oldCleanup = s.timers[0];
    const remaining = leaving === 'host' ? s.guest : s.host;
    if (action === 'disconnect') s.game.handleDisconnect(s.io, s[leaving].socket);
    else switchRoom(s, s[leaving], action);
    assert.equal(s.timers.includes(oldCleanup), false);
    assert.equal(s.timers.length, 0);
    assert.equal(s.latest().state, 'lobby');
    assert.equal(s.latest().host, remaining.socket.id);
    oldCleanup.fn();
    const newcomer = s.player('newcomer');
    newcomer.handlers.join_room({ code: s.code }, res => assert.ok(res.success));
    newcomer.handlers.toggle_ready(true);
    remaining.handlers.start_game({ totalRounds: 9 });
    const currentTimers = [...s.timers];
    oldCleanup.fn();
    assert.deepEqual(s.timers, currentTimers);
    s.run(1500);
    assert.equal(s.events.at(-1).name, 'pre_round_started');
    assert.equal(s.events.at(-1).data.totalRounds, 9);
    console.log(`PASS: ${leaving} ${action} cancels ended-game cleanup and protects a new game after lobby reset`);
  }
}

{
  const s = setup({ random: () => 0 }); finishGame(s, 7);
  const oldCleanup = s.timers[0];
  s.game.handleDisconnect(s.io, s.host.socket);
  s.game.handleDisconnect(s.io, s.guest.socket);
  assert.equal(s.timers.length, 0);
  s.host.handlers.create_room({}, res => assert.equal(res.room.id, s.code));
  s.guest.handlers.join_room({ code: s.code }, res => assert.ok(res.success));
  s.guest.handlers.toggle_ready(true);
  finishGame(s, 7);
  const newCleanup = s.timers[0];
  assert.notEqual(newCleanup, oldCleanup);
  oldCleanup.fn();
  assert.deepEqual(s.timers, [newCleanup]);
  s.guest.handlers.toggle_ready(true);
  assert.equal(s.latest().state, 'ended');
  assert.equal(s.latest().currentRound, 7);
  s.run(30000);
  let response;
  s.guest.handlers.join_room({ code: s.code }, res => { response = res; });
  assert.ok(response.error);
  console.log('PASS: stale cleanup cannot delete a different ended room reusing the same code');
}
