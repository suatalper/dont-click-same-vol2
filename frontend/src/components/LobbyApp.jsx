import React, { useEffect, useState, useCallback } from 'react';
import { socket, connectSocket } from '../lib/socket.js';
import { useTranslation } from '../hooks/useTranslation';

export default function LobbyApp({ initialRoom = null }) {
  const { t } = useTranslation();
  const [room, setRoom] = useState(initialRoom);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [copied, setCopied] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [rounds, setRounds] = useState(7);
  
  const showToast = useCallback((message, type = 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    let active = true;
    let connectionTimer;
    // Use the singleton connection manager
    connectSocket();

    const searchParams = new URLSearchParams(window.location.search);
    const code = searchParams.get('code');
    const nickname = sessionStorage.getItem('dcs_nickname') || `Player${Math.floor(Math.random() * 999)}`;
    const action = sessionStorage.getItem('dcs_action') || (code ? 'join' : 'create');

    // Clear action so refresh doesn't duplicate
    sessionStorage.removeItem('dcs_action');

    // Set up socket event listeners FIRST before any emissions
    const handleRoomStateUpdate = (updatedRoom) => {
      console.log('[LOBBY] Room state updated:', updatedRoom);
      setRoom(updatedRoom);
    };

    const handleGameStarted = (data) => {
      console.log('[LOBBY] Game started event received!', data);
      // NOTE: GameContainer handles the screen transition
      // We don't navigate here - just let the event bubble up to GameContainer
    };

    const handleRoomError = (data) => {
      console.error('[LOBBY] Room error received:', data);
      setError(data.error || 'An error occurred');
      showToast(data.error || 'Room error occurred', 'error');
    };

    // Attach listeners before emitting any events
    socket.on('room_state_update', handleRoomStateUpdate);
    socket.on('game_started', handleGameStarted);
    socket.on('room_error', handleRoomError);

    // Wait for connection before emitting
    const emitWhenReady = () => {
      if (!active) return;
      if (!socket.connected) {
        console.log('[LOBBY] Waiting for socket connection...');
        connectionTimer = setTimeout(emitWhenReady, 100);
        return;
      }

      const connectionId = socket.id;
      if (action === 'create' && !code) {
        // Create a new room
        console.log('[LOBBY] Creating room...');
        socket.emit('create_room', { nickname }, (res) => {
          if (!active || !socket.connected || socket.id !== connectionId) return;
          if (res.error) {
            console.error('[LOBBY] Create room error:', res.error);
            setError(res.error);
          } else {
            console.log('[LOBBY] Room created successfully:', res.room.id);
            setRoom(res.room);
            // Update URL with the room code
            window.history.replaceState(null, '', `?code=${res.room.id}`);
          }
        });
      } else if (code) {
        // Join an existing room
        console.log('[LOBBY] Joining room:', code);
        socket.emit('join_room', { code, nickname }, (res) => {
          if (!active || !socket.connected || socket.id !== connectionId) return;
          if (res.error) {
            console.error('[LOBBY] Join room error:', res.error);
            setError(res.error);
          } else {
            console.log('[LOBBY] Joined room successfully:', code);
            setRoom(res.room);
          }
        });
      } else {
        setError('No room code provided. Please go back and create or join a game.');
      }
    };

    // Returning from an interrupted game keeps the existing socket membership.
    if (initialRoom) {
      setRoom(initialRoom);
    } else {
      emitWhenReady();
    }

    // Cleanup function - Remove listeners but DO NOT disconnect socket
    return () => {
      active = false;
      clearTimeout(connectionTimer);
      console.log('[LOBBY] Component unmounting - removing listeners only (socket stays connected)');
      socket.off('room_state_update', handleRoomStateUpdate);
      socket.off('game_started', handleGameStarted);
      socket.off('room_error', handleRoomError);
      
      // CRITICAL: DO NOT call socket.disconnect() here!
      // The socket must persist during Lobby → Arena transition
      // It will only disconnect when the browser tab/window closes
    };
  }, [showToast, initialRoom]);

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      showToast('Link copied / Link kopyalandı', 'success');
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const copyCode = () => {
    if (room?.id) {
      navigator.clipboard.writeText(room.id).then(() => {
        setCopied(true);
        showToast('Code copied / Kod kopyalandı', 'success');
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  const toggleReady = () => {
    if (!socket.connected) return;
    const me = room?.players.find(p => p.id === socket.id);
    socket.emit('toggle_ready', !me?.isReady);
  };

  const startGame = () => {
    if (!socket.connected) return;
    const nonHostPlayers = room?.players.filter(p => p.id !== room.host) || [];
    const allReady = nonHostPlayers.every(p => p.isReady) && nonHostPlayers.length >= 1;
    if (!allReady) {
      showToast(t('waitingForOthersToReady'), 'error');
      return;
    }
    socket.emit('start_game', { totalRounds: rounds });
  };

  // Error Page
  if (error) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6">
      <div className="neo-container p-8! text-center max-w-md border-2 border-neoError/30">
        <div className="text-5xl mb-4">💀</div>
        <h2 className="text-neoError text-2xl font-display font-bold mb-2">{t('errorTitle')}</h2>
        <p className="text-neoError/80 font-body text-lg mb-6">{error}</p>
        <a href="/" className="neo-button-primary text-base! px-8! py-3! inline-block">
          {t('returnToMenu')}
        </a>
      </div>

      {/* Join Another Game from Error Page */}
      <div className="neo-container p-6! flex flex-col gap-4 border-2 border-neoSecondary/20 max-w-md w-full">
        <div className="flex items-center gap-2 justify-center">
            <svg className="w-5 h-5 text-neoSecondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="text-neoSecondary font-display text-sm tracking-widest uppercase">{t('joinGameTitle')}</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
            <input 
              type="text" 
              maxLength={6}
              placeholder={t('roomCodePlaceholder')}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              onKeyDown={(e) => { if (e.key === 'Enter' && joinCode.length >= 4) window.location.href = `/lobby?code=${joinCode}`; }}
              className="flex-1 bg-neoBg/80 border-2 border-neoSecondary/30 rounded-2xl px-4 py-3 text-center text-xl font-display font-bold tracking-widest text-neoSecondary placeholder-neoSecondary/30 uppercase outline-none focus:border-neoSecondary"
            />
            <button 
              onClick={() => {
                if (joinCode.length >= 4) window.location.href = `/lobby?code=${joinCode}`;
              }}
              className="neo-button-secondary w-full sm:w-auto px-6! py-3! text-base! flex items-center justify-center gap-2"
            >
              {t('joinBtn')}
            </button>
        </div>
      </div>
    </div>
  );

  // Loading
  if (!room) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <div className="w-16 h-16 border-4 border-neoSecondary/30 border-t-neoSecondary rounded-full animate-spin"></div>
      <span className="text-neoSecondary text-2xl font-display text-center animate-pulse">{t('connecting')}</span>
    </div>
  );

  const me = room.players.find(p => p.id === socket.id);
  const isHost = room.host === socket.id;
  const nonHostPlayers = room.players.filter(p => p.id !== room.host);
  const allReady = nonHostPlayers.every(p => p.isReady) && nonHostPlayers.length >= 1;
  const slots = Array.from({ length: 10 }).map((_, i) => room.players[i] || null);

  return (
    <div className="flex flex-col gap-8 w-full mx-auto pb-10">
      
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed top-6 left-1/2 -translate-x-1/2 z-50 animate-[slideDown_0.4s_ease-out]`}>
          <div className={`${toast.type === 'error' 
            ? 'bg-neoError/20 border-neoError shadow-[0_0_30px_rgba(255,110,132,0.4)]' 
            : 'bg-[#00ff9d]/20 border-[#00ff9d] shadow-[0_0_30px_rgba(0,255,157,0.4)]'
          } border-2 rounded-2xl px-6 py-4 backdrop-blur-xl flex items-center gap-3`}>
            <span className={`text-sm font-display font-bold ${toast.type === 'error' ? 'text-neoError' : 'text-[#00ff9d]'}`}>
              {toast.type === 'error' ? '⚠️' : '✅'} {toast.message}
            </span>
          </div>
        </div>
      )}

      {/* Header Info - Room Code & Invite */}
      <div className="neo-container flex flex-col gap-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 w-full">
          <div className="text-neoSecondary font-display text-center md:text-left">
            <h2 className="text-sm md:text-xl uppercase tracking-widest opacity-80">{t('roomCodeTitle')}</h2>
            <div 
              className="text-5xl md:text-7xl font-extrabold tracking-[0.3em] drop-shadow-[0_0_15px_rgba(0,251,251,0.5)] cursor-pointer hover:scale-105 transition-transform"
              onClick={copyCode}
              title="Click to copy"
            >
              {room.id}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            {/* Player Count Badge */}
            <div className="bg-neoPrimary/20 border border-neoPrimary/40 rounded-full px-4 py-2 font-display text-neoPrimary font-bold text-sm flex items-center gap-2">
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5z" />
              </svg>
              {room.players.length}/10
            </div>
            
            {/* Copy Link */}
            <button onClick={copyLink} className="neo-button-secondary py-3! px-5! text-sm! flex items-center gap-2">
              {copied ? (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="hidden sm:inline">{t('copied')}</span>
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span className="hidden sm:inline">{t('copyLink')}</span>
                </>
              )}
            </button>

            {/* Back Button */}
            <a href="/" className="text-neoTertiary/50 hover:text-neoTertiary text-sm font-display transition-colors">
              {t('backToMenu')}
            </a>
          </div>
        </div>

        {/* Your Role Badge */}
        <div className="flex justify-center border-t border-white/5 pt-5 -mt-2">
          <div className={`inline-flex items-center gap-2 px-6 py-2 rounded-full font-display font-bold text-sm tracking-widest uppercase border-2 ${
            isHost 
              ? 'bg-neoPrimary/20 border-neoPrimary text-neoPrimary shadow-[0_0_20px_rgba(255,124,245,0.3)]' 
              : 'bg-neoSecondary/20 border-neoSecondary text-neoSecondary shadow-[0_0_20px_rgba(0,251,251,0.3)]'
          }`}>
            {isHost ? t('hostBadge') : t('guestBadge')}
            <span className="opacity-60">•</span>
            <span className="normal-case">{me?.nickname || t('you')}</span>
          </div>
        </div>
      </div>

      {/* Join Another Game Quick Action */}
      <div className="neo-container flex flex-col items-center justify-center w-full max-w-xl mx-auto p-6! border-2 border-neoSecondary/20">
        <div className="flex items-center gap-2 justify-center mb-4">
            <span className="text-white/60 font-display text-xs tracking-widest uppercase text-center w-full block">{t('joinAnotherPrompt')}</span>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full relative">
            <input 
              type="text" 
              maxLength={6}
              placeholder={t('roomCodePlaceholder')}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              onKeyDown={(e) => { if (e.key === 'Enter' && joinCode.length >= 4) window.location.href = `/lobby?code=${joinCode}`; }}
              className="w-full bg-neoBg/50 backdrop-blur-md border border-neoSecondary/30 rounded-2xl px-5 py-3 text-center text-lg font-display font-bold tracking-widest text-neoSecondary placeholder-neoSecondary/30 uppercase outline-none focus:border-neoSecondary focus:bg-neoBg transition-all"
            />
            <button 
              onClick={() => {
                if (joinCode.length >= 4) window.location.href = `/lobby?code=${joinCode}`;
              }}
              className="w-full sm:w-auto neo-button-secondary py-3! px-6! rounded-2xl! text-sm! font-bold shrink-0"
            >
              {t('jumpBtn')}
            </button>
        </div>
      </div>

      {/* Marquee Rules */}
      <div className="bg-[#ff5af9]/20 border border-neoPrimary/30 rounded-2xl overflow-hidden py-4 text-neoTertiary font-display italic text-2xl whitespace-nowrap shadow-[0_0_20px_rgba(255,254,172,0.1)]">
        <div className="animate-marquee inline-block whitespace-nowrap">
          {Array(10).fill(` ${t('marqueeRules')} • `).join('')}
        </div>
      </div>

      {/* Game Modes Placeholder */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[{title: t('classicMode'), desc: t('classicModeDesc')}, {title: t('quickMode'), desc: t('quickModeDesc')}, {title: 'Memory Wipe', desc: 'Hidden keys... coming soon'}].map((mode, idx) => (
          <div key={mode.title} className={`neo-container p-5! border-2 ${idx === 0 ? 'border-neoPrimary shadow-[0_0_20px_rgba(255,124,245,0.3)]' : 'border-transparent cursor-not-allowed opacity-50'} transition-all group relative`}>
            <h3 className={`text-xl font-bold font-display ${idx === 0 ? 'text-neoPrimary' : 'text-white'}`}>{mode.title}</h3>
            {idx === 0 && <span className="text-xs uppercase bg-neoPrimary text-neoBg px-2 py-1 rounded-full absolute -top-3 right-3 font-bold">Selected</span>}
            <div className="absolute -top-12 left-0 w-full bg-neoBg p-2 text-sm text-neoTertiary opacity-0 group-hover:opacity-100 transition-opacity rounded-lg z-20 shadow-lg pointer-events-none text-center">
              {mode.desc}
            </div>
          </div>
        ))}
      </div>

      {/* Player Slots */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
        {slots.map((p, i) => (
          <div key={i} className={`h-36 rounded-4xl flex flex-col items-center justify-center border-4 transition-all duration-300 ${p ? (p.isReady ? 'border-[#00ff9d] bg-[#00ff9d]/10 scale-105' : 'border-neoTertiary bg-neoTertiary/10') : 'border-neoSurface border-dashed bg-black/30'}`}>
            {p ? (
              <>
                 <div className="w-14 h-14 bg-white/10 rounded-full mb-2 flex items-center justify-center border border-white/20 relative">
                  <span className="font-display font-bold text-lg">{p.nickname ? p.nickname.slice(0,3).toUpperCase() : p.id.slice(0,3)}</span>
                  {room.host === p.id && (
                    <span className="absolute -top-1 -right-1 text-sm">👑</span>
                  )}
                </div>
                <span className="font-body text-xs text-white/70 mb-1 max-w-[80%] truncate text-center">
                  {p.nickname || p.id.slice(0,6)}
                </span>
                <span className={`font-bold font-display text-[10px] md:text-sm uppercase tracking-widest ${p.isReady ? 'text-[#00ff9d] drop-shadow-[0_0_10px_rgba(0,255,157,0.8)] animate-pulse-fast' : 'text-neoTertiary'}`}>
                  {p.isReady ? t('readyStatus') : t('waitingStatus')}
                </span>
              </>
            ) : (
              <span className="text-neoSurface opacity-50 font-display text-xs md:text-sm tracking-widest uppercase">Empty Slot</span>
            )}
          </div>
        ))}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-col md:flex-row justify-center mt-6 gap-6 items-center">
        {/* Guests see Ready button */}
        {!isHost && (
          <button onClick={toggleReady} className={`neo-button-secondary bg-neoBg hover:bg-neoSecondary ${me?.isReady ? 'border-[#00ff9d] text-[#00ff9d] hover:bg-[#00ff9d] hover:text-neoBg' : ''}`}>
             {me?.isReady ? t('waitingStatus').toUpperCase() : t('getReadyBtn')}
          </button>
        )}

        {/* Host sees Start Game button & Settings */}
        {isHost && (
          <div className="flex flex-col items-center gap-6 w-full max-w-sm">
            {/* Game Settings */}
            <div className="bg-neoSurface/80 backdrop-blur-md rounded-3xl p-4 border border-neoSecondary/30 shadow-[0_0_20px_rgba(0,251,251,0.1)] w-full flex flex-col items-center gap-3">
              <span className="text-neoSecondary/80 font-display font-bold text-xs tracking-widest uppercase">{t('gameSettings')}</span>
              <div className="flex flex-col items-center w-full">
                <span className="text-white mb-2 font-body text-sm">{t('totalRounds')}</span>
                <div className="flex bg-neoBg/50 p-1 rounded-full border border-neoSecondary/20 gap-1">
                  {[7, 9, 11].map(r => (
                    <button 
                      key={r}
                      onClick={() => setRounds(r)}
                      className={`px-5 py-2 rounded-full font-display font-bold text-sm transition-all duration-300 ${rounds === r ? 'bg-neoSecondary text-neoBg shadow-[0_0_15px_rgba(0,251,251,0.5)]' : 'text-white/50 hover:text-white hover:bg-white/5'}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Start Button */}
            <div className="flex flex-col items-center gap-2">
              <button 
                onClick={startGame} 
                className={`neo-button-primary text-base md:text-xl px-8 md:px-12 py-5 ${!allReady && 'opacity-50 grayscale hover:scale-100 hover:shadow-none cursor-not-allowed'}`} 
                disabled={!allReady}
              >
                🚀 {t('startGameBtn')}
              </button>
              {!allReady && (
                 <span className="text-neoTertiary/60 font-body text-xs md:text-sm animate-pulse text-center">
                  {nonHostPlayers.length === 0 
                    ? t('waitingForPlayers') 
                    : t('waitingForOthersToReady')}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Social Links */}
      <div className="neo-container p-4! border border-neoSecondary/10 flex flex-col sm:flex-row flex-wrap items-center justify-center gap-3 bg-neoBg/50 max-w-2xl mx-auto mt-4">
        <span className="text-white/40 font-display text-xs uppercase tracking-widest hidden md:block mr-2">{t('supportCreator')}</span>
        <a href="https://github.com" target="_blank" rel="noopener noreferrer" className="neo-button-secondary py-2! px-4! text-sm! flex items-center gap-2 border-white/10 hover:bg-[#333] hover:text-white hover:border-[#333] hover:shadow-[0_0_15px_rgba(255,255,255,0.2)]! transition-all">
          <span>🐙 GitHub</span>
        </a>
        <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" className="neo-button-secondary py-2! px-4! text-sm! flex items-center gap-2 border-neoPrimary/10 hover:bg-[#E1306C] hover:text-white hover:border-[#E1306C] hover:shadow-[0_0_15px_rgba(225,48,108,0.4)]! transition-all">
          <span>📸 Instagram</span>
        </a>
        <a href="https://buymeacoffee.com" target="_blank" rel="noopener noreferrer" className="neo-button-secondary py-2! px-4! text-sm! flex items-center gap-2 border-[#FF813F]/10 hover:bg-[#FF813F] hover:text-white hover:border-[#FF813F] hover:shadow-[0_0_15px_rgba(255,129,63,0.4)]! transition-all">
          <span>☕ Buy Me a Coffee</span>
        </a>
      </div>
    </div>
  );
}
