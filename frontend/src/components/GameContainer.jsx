import React, { useState, useEffect, useRef, useCallback } from 'react';
import { socket, connectSocket } from '../lib/socket.js';
import { useTranslation } from '../hooks/useTranslation';
import LobbyApp from './LobbyApp.jsx';
import ArenaApp from './ArenaApp.jsx';

/**
 * GameContainer - SPA wrapper that manages screen transitions WITHOUT page navigation
 * This prevents socket disconnection by keeping the JavaScript context alive
 * 
 * Screens: 'lobby' | 'arena' | 'connection-lost'
 */
export default function GameContainer() {
  const { t } = useTranslation();
  const [currentScreen, setCurrentScreen] = useState('lobby');
  const [initialRoom, setInitialRoom] = useState(null);
  const [connected, setConnected] = useState(socket.connected);
  const [interruptedRoomCode, setInterruptedRoomCode] = useState('');
  const latestRoom = useRef(null);
  const interrupted = useRef(false);

  const handleRoomEntered = useCallback((room) => {
    if (interrupted.current || !socket.connected) return;
    latestRoom.current = room;
    setInitialRoom(room);
  }, []);

  useEffect(() => {
    // Listen for game_started event to switch to arena
    const handleGameStarted = (data) => {
      if (interrupted.current || !socket.connected || latestRoom.current?.id !== data.room?.id) return;
      console.log('[GAME_CONTAINER] Game started event received!', data);
      console.log('[GAME_CONTAINER] Switching to Arena screen (NO PAGE NAVIGATION)');
      
      // CRITICAL: Just change state - NO window.location.href!
      latestRoom.current = data.room;
      setInitialRoom(data.room);
      setCurrentScreen('arena');
    };

    socket.on('game_started', handleGameStarted);

    const handleRoomStateUpdate = (room) => {
      if (interrupted.current || !socket.connected || latestRoom.current?.id !== room.id) return;
      latestRoom.current = room;
      if (room.state === 'lobby') {
        setInitialRoom(room);
        setCurrentScreen('lobby');
      }
    };
    socket.on('room_state_update', handleRoomStateUpdate);

    const handleDisconnect = () => {
      // The server removes the old socket's player; a new connection has no membership.
      interrupted.current = true;
      setInterruptedRoomCode(latestRoom.current?.id || new URLSearchParams(window.location.search).get('code') || '');
      latestRoom.current = null;
      setInitialRoom(null);
      setConnected(false);
      setCurrentScreen('connection-lost');
    };
    const handleConnect = () => setConnected(true);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect', handleConnect);
    connectSocket();

    // Cleanup
    return () => {
      console.log('[GAME_CONTAINER] Cleaning up game_started listener');
      socket.off('game_started', handleGameStarted);
      socket.off('room_state_update', handleRoomStateUpdate);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect', handleConnect);
    };
  }, []);

  // Render current screen based on state
  console.log('[GAME_CONTAINER] Rendering screen:', currentScreen);

  if (currentScreen === 'connection-lost') {
    return (
      <section role="alert" className="neo-container mx-auto max-w-xl p-8! flex flex-col items-center gap-6 text-center">
        <h1 className="font-display text-3xl text-neoError">{t('connectionLostTitle')}</h1>
        <p className="text-white/80">{t('connectionLostMessage')}</p>
        {interruptedRoomCode && <p className="font-display text-neoSecondary">{t('roomCodeTitle')}: {interruptedRoomCode}</p>}
        <p role="status" className="text-neoTertiary">{connected ? t('connectionRestored') : t('connectionReconnecting')}</p>
        <div className="flex flex-wrap justify-center gap-4">
          {connected && interruptedRoomCode && (
            <a href={`/lobby?code=${encodeURIComponent(interruptedRoomCode)}`} className="neo-button-primary text-base!">
              {t('rejoinRoom')}
            </a>
          )}
          {!connected && (
            <button type="button" onClick={connectSocket} className="neo-button-primary text-base!">{t('retryConnection')}</button>
          )}
          <a href="/" className="neo-button-secondary text-base!">{t('returnToMenu')}</a>
        </div>
      </section>
    );
  }

  return (
    <div className="game-container">
      {currentScreen === 'lobby' && <LobbyApp initialRoom={initialRoom} onRoomEntered={handleRoomEntered} />}
      {currentScreen === 'arena' && <ArenaApp initialRoom={initialRoom} />}
    </div>
  );
}
