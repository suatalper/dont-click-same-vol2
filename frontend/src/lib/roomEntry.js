export const ROOM_ENTRY_TIMEOUT_MS = 15000;

// One bounded attempt to connect and enter a room. Transport recovery alone must
// not revive an attempt that already failed or whose screen was unmounted.
export function requestRoomEntry({ socket, connect, code, nickname, onSuccess, onError }) {
  let active = true;
  let requested = false;
  const timer = setTimeout(() => finish(onError, { key: 'roomEntryTimedOut' }), ROOM_ENTRY_TIMEOUT_MS);

  function cancel() {
    active = false;
    clearTimeout(timer);
    socket.off('connect', handleConnect);
    socket.off('connect_error', handleConnectionError);
    socket.off('disconnect', cancel);
    socket.io.off('reconnect_failed', handleConnectionError);
  }

  function finish(callback, value) {
    if (!active) return;
    cancel();
    callback(value);
  }

  function handleConnectionError() {
    finish(onError, { key: 'initialConnectionFailed' });
  }

  function handleConnect() {
    if (!active || requested || !socket.connected) return;
    requested = true;
    const connectionId = socket.id;
    socket.emit(code ? 'join_room' : 'create_room', { code, nickname }, response => {
      if (!active || !socket.connected || socket.id !== connectionId) return;
      if (response?.error) finish(onError, { message: response.error });
      else if (response?.success && response.room) finish(onSuccess, response.room);
      else finish(onError, { key: 'roomEntryFailed' });
    });
  }

  socket.on('connect', handleConnect);
  socket.on('connect_error', handleConnectionError);
  socket.on('disconnect', cancel);
  socket.io.on('reconnect_failed', handleConnectionError);
  if (socket.connected) handleConnect();
  else connect();
  return cancel;
}
