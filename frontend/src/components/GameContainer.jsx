import React, { useState, useEffect } from 'react';
import { socket, connectSocket } from '../lib/socket.js';
import LobbyApp from './LobbyApp.jsx';
import ArenaApp from './ArenaApp.jsx';

/**
 * GameContainer - SPA wrapper that manages screen transitions WITHOUT page navigation
 * This prevents socket disconnection by keeping the JavaScript context alive
 * 
 * Screens: 'lobby' | 'arena'
 */
export default function GameContainer() {
  const [currentScreen, setCurrentScreen] = useState('lobby');
  const [roomCode, setRoomCode] = useState(null);

  useEffect(() => {
    // Connect socket once for the entire game session
    connectSocket();

    // Get room code from URL
    const searchParams = new URLSearchParams(window.location.search);
    const code = searchParams.get('code');
    if (code) {
      setRoomCode(code);
    }

    // Listen for game_started event to switch to arena
    const handleGameStarted = (data) => {
      console.log('[GAME_CONTAINER] Game started event received!', data);
      console.log('[GAME_CONTAINER] Switching to Arena screen (NO PAGE NAVIGATION)');
      
      // CRITICAL: Just change state - NO window.location.href!
      setCurrentScreen('arena');
    };

    socket.on('game_started', handleGameStarted);

    // Cleanup
    return () => {
      console.log('[GAME_CONTAINER] Cleaning up game_started listener');
      socket.off('game_started', handleGameStarted);
    };
  }, []);

  // Render current screen based on state
  console.log('[GAME_CONTAINER] Rendering screen:', currentScreen);

  return (
    <div className="game-container">
      {currentScreen === 'lobby' && <LobbyApp />}
      {currentScreen === 'arena' && <ArenaApp />}
    </div>
  );
}
