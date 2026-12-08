import { io } from 'socket.io-client';

const URL = import.meta.env.PUBLIC_SOCKET_URL || (import.meta.env.PROD ? 'https://dont-click-same.onrender.com' : 'http://localhost:3001');

// Create a SINGLETON socket instance that persists across component transitions
// This socket will NOT be disconnected when navigating between Lobby and Arena
export const socket = io(URL, {
  autoConnect: false,
  timeout: 10000,
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: 5
});

// Track connection state
let isConnecting = false;
let isConnected = false;

// Connection manager - ensures only ONE connection attempt at a time
export function connectSocket() {
  if (isConnected || isConnecting) {
    console.log('[SOCKET] Already connected or connecting, skipping...');
    return;
  }

  console.log('[SOCKET] Initiating connection...');
  isConnecting = true;
  socket.connect();
}

// Listen to connection events
socket.on('connect', () => {
  console.log('[SOCKET] Connected successfully:', socket.id);
  isConnected = true;
  isConnecting = false;
});

socket.on('disconnect', (reason) => {
  console.log('[SOCKET] Disconnected:', reason);
  isConnected = false;
  isConnecting = false;
  
  // Auto-reconnect if server disconnected us (not manual disconnect)
  if (reason === 'io server disconnect') {
    console.log('[SOCKET] Server disconnected, attempting reconnect...');
    setTimeout(() => connectSocket(), 1000);
  }
});

socket.on('connect_error', (error) => {
  console.error('[SOCKET] Connection error:', error);
  isConnecting = false;
});

// IMPORTANT: Only disconnect when user closes tab/browser
// DO NOT call this during component unmount or page navigation
export function disconnectSocket() {
  console.log('[SOCKET] Manual disconnect requested');
  isConnected = false;
  isConnecting = false;
  socket.disconnect();
}

// Cleanup on browser close/refresh
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    console.log('[SOCKET] Browser closing, disconnecting socket');
    disconnectSocket();
  });
}
