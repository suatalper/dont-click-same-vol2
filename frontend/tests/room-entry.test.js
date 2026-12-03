import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { requestRoomEntry, ROOM_ENTRY_TIMEOUT_MS } from '../src/lib/roomEntry.js';

function setup(t, { connected = false, code } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = new EventEmitter();
  const requests = [];
  const successes = [];
  const errors = [];
  let connects = 0;
  const socket = {
    connected, id: 'connection-1', io: new EventEmitter(),
    on: (...args) => events.on(...args),
    off: (...args) => events.off(...args),
    emit: (event, payload, ack) => requests.push({ event, payload, ack }),
  };
  const start = () => requestRoomEntry({
    socket, code, nickname: 'Player', connect: () => { connects++; },
    onSuccess: room => successes.push(room), onError: error => errors.push(error),
  });
  const cancel = start();
  return {
    socket, requests, successes, errors, cancel, start,
    dispatch: (...args) => events.emit(...args),
    get connects() { return connects; },
    assertClean() {
      for (const event of ['connect', 'connect_error', 'disconnect']) assert.equal(events.listenerCount(event), 0);
      assert.equal(socket.io.listenerCount('reconnect_failed'), 0);
    },
  };
}

for (const code of [undefined, 'ABCDE']) {
  test(`already connected: ${code ? 'join' : 'create'} succeeds once and cancels its deadline`, t => {
    const s = setup(t, { connected: true, code });
    assert.equal(s.connects, 0);
    assert.equal(s.requests.length, 1);
    assert.equal(s.requests[0].event, code ? 'join_room' : 'create_room');
    assert.equal(s.requests[0].payload.nickname, 'Player');
    if (code) assert.equal(s.requests[0].payload.code, code);
    const room = { id: code || 'CREAT' };
    s.requests[0].ack({ success: true, room });
    t.mock.timers.tick(60000);
    assert.deepEqual(s.successes, [room]);
    assert.deepEqual(s.errors, []);
    s.assertClean();
  });
}

test('waits for connect and repeated connect events never duplicate room entry', t => {
  const s = setup(t);
  assert.equal(s.connects, 1);
  assert.equal(s.requests.length, 0);
  s.socket.connected = true;
  s.dispatch('connect'); s.dispatch('connect');
  assert.equal(s.requests.length, 1);
  s.requests[0].ack({ success: true, room: { id: 'ABCDE' } });
  assert.equal(s.successes.length, 1);
  s.assertClean();
});

test('no transport response fails at 15 seconds and a late connect cannot start a room', t => {
  const s = setup(t);
  assert.equal(ROOM_ENTRY_TIMEOUT_MS, 15000);
  t.mock.timers.tick(14999);
  assert.deepEqual(s.errors, []);
  t.mock.timers.tick(1);
  assert.deepEqual(s.errors, [{ key: 'roomEntryTimedOut' }]);
  s.socket.connected = true;
  s.dispatch('connect');
  assert.equal(s.requests.length, 0);
  s.assertClean();
});

test('a missing room acknowledgement times out and a late success is ignored', t => {
  const s = setup(t, { connected: true });
  t.mock.timers.tick(15000);
  s.requests[0].ack({ success: true, room: { id: 'STALE' } });
  assert.deepEqual(s.successes, []);
  assert.deepEqual(s.errors, [{ key: 'roomEntryTimedOut' }]);
  s.assertClean();
});

test('connect_error fails once and transport recovery does not revive the attempt', t => {
  const s = setup(t);
  s.dispatch('connect_error', new Error('unavailable'));
  s.dispatch('connect_error', new Error('unavailable'));
  s.socket.connected = true;
  s.dispatch('connect');
  t.mock.timers.tick(60000);
  assert.deepEqual(s.errors, [{ key: 'initialConnectionFailed' }]);
  assert.equal(s.requests.length, 0);
  s.assertClean();
});

test('reconnect_failed ends a pending attempt without a second timeout error', t => {
  const s = setup(t);
  s.socket.io.emit('reconnect_failed');
  t.mock.timers.tick(60000);
  assert.deepEqual(s.errors, [{ key: 'initialConnectionFailed' }]);
  s.assertClean();
});

test('unmount while connecting cancels listeners, entry and timeout', t => {
  const s = setup(t);
  s.cancel();
  s.socket.connected = true;
  s.dispatch('connect');
  t.mock.timers.tick(60000);
  assert.equal(s.requests.length, 0);
  assert.deepEqual(s.errors, []);
  s.assertClean();
});

test('unmount after sending entry ignores a late room acknowledgement', t => {
  const s = setup(t, { connected: true });
  s.cancel();
  s.requests[0].ack({ success: true, room: { id: 'STALE' } });
  t.mock.timers.tick(60000);
  assert.deepEqual(s.successes, []);
  assert.deepEqual(s.errors, []);
  s.assertClean();
});

test('an acknowledgement from an older socket id cannot accept membership', t => {
  const s = setup(t, { connected: true });
  s.socket.id = 'connection-2';
  s.requests[0].ack({ success: true, room: { id: 'STALE' } });
  assert.deepEqual(s.successes, []);
  t.mock.timers.tick(15000);
  assert.deepEqual(s.errors, [{ key: 'roomEntryTimedOut' }]);
  s.assertClean();
});

test('server rejection preserves its message and cancels the deadline', t => {
  const s = setup(t, { connected: true, code: 'FULL1' });
  s.requests[0].ack({ error: 'Room is full' });
  t.mock.timers.tick(60000);
  assert.deepEqual(s.errors, [{ message: 'Room is full' }]);
  assert.deepEqual(s.successes, []);
  s.assertClean();
});

test('malformed acknowledgement becomes a recoverable entry error', t => {
  const s = setup(t, { connected: true });
  s.requests[0].ack(undefined);
  assert.deepEqual(s.errors, [{ key: 'roomEntryFailed' }]);
  s.assertClean();
});

test('retry starts a fresh attempt and ignores the previous attempt acknowledgement', t => {
  const s = setup(t, { connected: true });
  t.mock.timers.tick(15000);
  s.start();
  assert.equal(s.requests.length, 2);
  s.requests[0].ack({ success: true, room: { id: 'STALE' } });
  s.requests[1].ack({ success: true, room: { id: 'FRESH' } });
  t.mock.timers.tick(60000);
  assert.deepEqual(s.successes, [{ id: 'FRESH' }]);
  assert.deepEqual(s.errors, [{ key: 'roomEntryTimedOut' }]);
  s.assertClean();
});

test('disconnect cancels pending entry before the recovery screen takes over', t => {
  const s = setup(t, { connected: true });
  s.socket.connected = false;
  s.dispatch('disconnect');
  s.socket.connected = true;
  s.socket.id = 'connection-2';
  s.dispatch('connect');
  s.requests[0].ack({ success: true, room: { id: 'STALE' } });
  t.mock.timers.tick(60000);
  assert.equal(s.requests.length, 1);
  assert.deepEqual(s.successes, []);
  assert.deepEqual(s.errors, []);
  s.assertClean();
});
