// Verifies fixed defects and reproduces remaining defects using fake timers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const timers = [];
  const events = [];
  const context = {
    module: { exports: {} }, console: { log() {}, error() {} },
    setTimeout(fn, delay) { timers.push({ fn, delay }); },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../backend/gameLogic.js'), 'utf8'), context);
  const game = context.module.exports;
  const io = { to(code) { return { emit(name, data) { events.push({ code, name, data }); } }; } };
  function player(id) {
    const handlers = {};
    const socket = { id, on(name, fn) { handlers[name] = fn; }, join() {}, emit() {} };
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
  return { game, io, events, timers, host, guest, code, run,
    latest() { return events.filter(e => e.code === code && e.name === 'room_state_update').at(-1).data; } };
}

function check(name, fn) { fn(); console.log(`REPRODUCED: ${name}`); }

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
    for (let i = 0; i < 10; i++) s.host.handlers.start_game({ totalRounds: 11 });
    assert.equal(s.timers.length, timersBefore);
    assert.equal(s.events.length, eventsBefore);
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

check('disconnect resets lobby but an old timer starts a round anyway', () => {
  const s = setup(); s.host.handlers.start_game({ totalRounds: 7 }); s.run(1500);
  s.game.handleDisconnect(s.io, s.guest.socket);
  assert.equal(s.latest().state, 'lobby');
  s.run(3000);
  assert.equal(s.events.at(-1).name, 'round_started');
});

check('joining a second room leaves a ghost in the first room', () => {
  const s = setup();
  s.host.handlers.create_room({ nickname: 'Host again' }, () => {});
  s.game.handleDisconnect(s.io, s.host.socket);
  s.guest.handlers.toggle_ready(false);
  assert.equal(s.latest().players.some(p => p.id === 'host'), true);
});

check('unvalidated negative totalRounds ends a game after one round', () => {
  const s = setup(); s.host.handlers.start_game({ totalRounds: -1 });
  s.run(1500); s.run(3000);
  const roundTimer = s.timers.find(t => t.delay >= 5000 && t.delay < 10000);
  assert.ok(roundTimer); s.run(roundTimer.delay);
  assert.equal(s.events.at(-1).name, 'game_over');
});

check('previous game cleanup deletes a restarted room', () => {
  const s = setup(); s.host.handlers.start_game({ totalRounds: 1 });
  s.run(1500); s.run(3000);
  s.run(s.timers.find(t => t.delay >= 5000 && t.delay < 10000).delay);
  s.host.handlers.start_game({ totalRounds: 7 }); s.run(1500);
  s.run(30000);
  let response;
  s.guest.handlers.join_room({ code: s.code }, res => { response = res; });
  assert.ok(response.error);
});
