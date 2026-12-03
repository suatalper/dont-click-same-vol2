import React, { useEffect, useState, useRef, useMemo } from 'react';
import { socket, connectSocket } from '../lib/socket.js';
import { useTranslation } from '../hooks/useTranslation';

// Hook to detect mobile view
function useWindowSize() {
  const [windowSize, setWindowSize] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 1200,
  });

  useEffect(() => {
    function handleResize() {
      setWindowSize({ width: window.innerWidth });
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return windowSize;
}

export default function ArenaApp({ initialRoom = null }) {
  const { t } = useTranslation();
  const { width } = useWindowSize();
  const isMobile = width < 768;

  // CRITICAL FIX: Prevent hydration mismatch by tracking client-side mount
  const [isMounted, setIsMounted] = useState(false);

  const [room, setRoom] = useState(initialRoom);
  const [roundState, setRoundState] = useState('waiting'); // waiting, pre_round, active, reveal, ended
  const [activeKeys, setActiveKeys] = useState([]);
  const [timeLeft, setTimeLeft] = useState(0);
  const [maxTime, setMaxTime] = useState(100);
  const [error, setError] = useState('');
  
  const [currentRoundNum, setCurrentRoundNum] = useState(initialRoom?.currentRound ?? 0);
  const [totalRoundsNum, setTotalRoundsNum] = useState(initialRoom?.totalRounds ?? 7);

  const timerInterval = useRef(null);
  const preRoundInterval = useRef(null);

  // CRITICAL FIX: Set isMounted to true on client-side mount
  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    // Socket is already connected and player is already in the room
    // We just need to set up event listeners for game events
    console.log('[ARENA] Arena component mounted - setting up game event listeners');

    // Define all event handlers
    const handleRoomStateUpdate = (updatedRoom) => {
      console.log('[ARENA] Room state updated:', updatedRoom);
      setRoom(prev => ({ ...updatedRoom, players: updatedRoom.players }));
      setCurrentRoundNum(updatedRoom.currentRound);
      setTotalRoundsNum(updatedRoom.totalRounds);
    };

    const handlePreRoundStarted = ({ round, totalRounds, activeKeys, endTime }) => {
      console.log('[ARENA] Pre-round started:', round, 'endTime:', endTime);
      setRoundState('pre_round');
      setCurrentRoundNum(round);
      setTotalRoundsNum(totalRounds);
      setActiveKeys(activeKeys);
      setMaxTime(3000);

      setRoom(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          players: prev.players.map(p => ({ ...p, lockedKey: null, eliminated: false, pointsDelta: 0 }))
        };
      });

      // Cancel any existing animation
      if (preRoundInterval.current) {
        cancelAnimationFrame(preRoundInterval.current);
      }
      
      // CRITICAL FIX: Only run requestAnimationFrame on client-side after mount
      if (typeof window !== 'undefined') {
        // Start smooth requestAnimationFrame timer with safety checks
        const animate = () => {
          // CRITICAL FIX: Parse endTime safely and prevent NaN
          const safeEndTime = typeof endTime === 'number' && !isNaN(endTime) ? endTime : Date.now() + 3000;
          const remaining = Math.max(0, safeEndTime - Date.now());
          setTimeLeft(remaining);
          if (remaining > 0) {
            preRoundInterval.current = requestAnimationFrame(animate);
          }
        };
        preRoundInterval.current = requestAnimationFrame(animate);
      }
    };

    const handleRoundStarted = ({ activeKeys, endTime }) => {
      console.log('[ARENA] Round started - endTime:', endTime);
      
      // Cancel pre-round animation
      if (preRoundInterval.current) {
        cancelAnimationFrame(preRoundInterval.current);
      }
      
      setRoundState('active');
      setActiveKeys(activeKeys);
      
      // Calculate duration from endTime for maxTime display
      const duration = endTime - Date.now();
      setMaxTime(duration);

      // Cancel any existing animation
      if (timerInterval.current) {
        cancelAnimationFrame(timerInterval.current);
      }
      
      // CRITICAL FIX: Only run requestAnimationFrame on client-side after mount
      if (typeof window !== 'undefined') {
        // Start smooth requestAnimationFrame timer synced to server master clock with safety checks
        const animate = () => {
          // CRITICAL FIX: Parse endTime safely and prevent NaN
          const safeEndTime = typeof endTime === 'number' && !isNaN(endTime) ? endTime : Date.now() + 5000;
          const remaining = Math.max(0, safeEndTime - Date.now());
          setTimeLeft(remaining);
          if (remaining > 0) {
            timerInterval.current = requestAnimationFrame(animate);
          }
        };
        timerInterval.current = requestAnimationFrame(animate);
      }
    };

    const handleRoundEnded = ({ players, isGameOver }) => {
      console.log('[ARENA] Round ended');
      if (timerInterval.current) {
        cancelAnimationFrame(timerInterval.current);
      }
      if (preRoundInterval.current) {
        cancelAnimationFrame(preRoundInterval.current);
      }
      setRoom(prev => ({ ...prev, players }));
      setRoundState('reveal');
    };

    const handleGameOver = ({ players }) => {
      console.log('[ARENA] Game over - transitioning to leaderboard');
      if (timerInterval.current) {
        cancelAnimationFrame(timerInterval.current);
      }
      if (preRoundInterval.current) {
        cancelAnimationFrame(preRoundInterval.current);
      }
      setRoom(prev => ({ ...prev, players }));
      setRoundState('ended');
    };

    const handlePlayerLocked = ({ playerId }) => {
      setRoom(prev => prev ? ({
        ...prev,
        players: prev.players.map(p => p.id === playerId ? { ...p, lockedKey: true } : p)
      }) : prev);
    };

    const handleRoomError = (data) => {
      console.error('[ARENA] Room error:', data);
      setError(data.error || 'Room error occurred');
    };

    const handleKeyDown = (e) => {
      if (!socket.connected || roundState !== 'active') return;
      const key = e.key.toUpperCase();
      if (activeKeys.includes(key)) {
        socket.emit('key_pressed', key);
      }
    };

    // Attach all socket listeners
    socket.on('room_state_update', handleRoomStateUpdate);
    socket.on('pre_round_started', handlePreRoundStarted);
    socket.on('round_started', handleRoundStarted);
    socket.on('round_ended', handleRoundEnded);
    socket.on('game_over', handleGameOver);
    socket.on('player_locked', handlePlayerLocked);
    socket.on('room_error', handleRoomError);

    window.addEventListener('keydown', handleKeyDown);

    // CRITICAL: DO NOT emit join_room here!
    // The player is already in the room from LobbyApp
    // We just wait for pre_round_started event from the backend
    console.log('[ARENA] Waiting for pre_round_started event...');

    // Cleanup function - Remove listeners but DO NOT disconnect socket
    return () => {
      console.log('[ARENA] Component unmounting - removing listeners only (socket stays connected)');
      socket.off('room_state_update', handleRoomStateUpdate);
      socket.off('pre_round_started', handlePreRoundStarted);
      socket.off('round_started', handleRoundStarted);
      socket.off('round_ended', handleRoundEnded);
      socket.off('game_over', handleGameOver);
      socket.off('player_locked', handlePlayerLocked);
      socket.off('room_error', handleRoomError);
      window.removeEventListener('keydown', handleKeyDown);
      cancelAnimationFrame(timerInterval.current);
      cancelAnimationFrame(preRoundInterval.current);
      
      // CRITICAL: DO NOT call socket.disconnect() here!
      // The socket must persist across all game states
      // It will only disconnect when the browser tab/window closes
    };
  }, [roundState, activeKeys, t]);

  if (error) return <div className="text-neoError text-3xl font-display text-center m-auto drop-shadow-lg p-10">{error}</div>;
  if (!room) return <div className="text-neoSecondary text-2xl font-display text-center animate-pulse m-auto">{t('warmingUp')}</div>;

  // CRITICAL FIX: Prevent NaN in progress calculation and hydration mismatch
  // During SSR or before mount, use safe default values
  const progressPercent = isMounted
    ? Math.max(0, Math.min(100, (timeLeft / Math.max(1, maxTime)) * 100))
    : 100; // Default to full bar during SSR
  const isHost = room.host === socket.id;
  const me = room.players.find(p => p.id === socket.id);

  let barColorClass = "bg-[#00ff9d]"; // Green
  let panicClass = "";
  
  if (roundState === 'active') {
    if (progressPercent <= 30) {
      barColorClass = "bg-neoError";
      panicClass = "animate-pulse shadow-[0_0_30px_rgba(255,110,132,0.8)] text-neoError";
    } else if (progressPercent <= 70) {
      barColorClass = "bg-[#fffeac]"; // Yellow
    }
  }

  const isShakingContainer = roundState === 'active' && timeLeft > 0 && timeLeft <= 2000;

  const playHoverSound = () => {
    if (roundState !== 'active' || (me && me.lockedKey)) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.1);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    } catch(e) {}
  };

  const getAvatarFace = (isLocked, pState) => {
    if (pState !== 'active') return "😎"; // Calm outside round
    if (isLocked) return "🔒"; // Locked in
    
    if (progressPercent <= 30) return "😱"; // Panic
    if (progressPercent <= 70) return "😰"; // Sweating
    return "😐"; // Calm
  };

  // Sorting for leaderboard
  const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);

  // Visual Keyboard Generation logic
  const renderVisualKeyboard = () => {
    // If mobile, render a tight grid of only active keys to save space.
    // If PC, render a QWERTY replica highlighting only the target keys.
    if (isMobile) {
      return (
        <div className="flex flex-col items-center gap-y-4 mb-4">
          <div className="text-neoTertiary text-sm uppercase tracking-widest animate-pulse font-display drop-shadow-md">Target Keys</div>
          <div className="glass-hud p-4 sm:p-6 rounded-3xl border border-neoSecondary/30 shadow-[0_0_40px_rgba(0,251,251,0.2)] flex flex-wrap justify-center w-[90vw] max-w-sm gap-2 sm:gap-3">
             {activeKeys.map(k => (
                <div key={k} className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-neoSecondary text-neoBg border-2 border-white flex items-center justify-center font-display font-extrabold text-xl sm:text-2xl drop-shadow-[0_0_10px_rgba(0,251,251,0.8)] animate-pulse-fast">
                   {k}
                </div>
             ))}
          </div>
        </div>
      );
    }

    // Wide PC Layout
    const rows = [
      ['1','2','3','4','5','6','7','8','9','0'],
      ['Q','W','E','R','T','Y','U','I','O','P'],
      ['A','S','D','F','G','H','J','K','L'],
      ['Z','X','C','V','B','N','M']
    ];

    return (
      <div className="flex flex-col items-center gap-6">
         <div className="text-neoTertiary text-xl uppercase tracking-widest animate-pulse font-display drop-shadow-[0_0_10px_rgba(255,254,172,0.6)]">Target Pool: {activeKeys.length} Keys</div>
         <div className="glass-hud p-10 rounded-[3rem] border justify-center border-neoSecondary/20 shadow-[0_0_50px_rgba(0,251,251,0.1)] flex flex-col items-center gap-3 transform rotate-x-12 perspective-1000">
            {rows.map((row, rIdx) => (
              <div key={rIdx} className="flex flex-row justify-center gap-2" style={{ marginLeft: `${rIdx * 1.5}rem` }}>
                {row.map(k => {
                  const isActive = activeKeys.includes(k);
                  const styleClass = isActive 
                    ? "bg-neoSecondary text-neoBg border-neoSecondary scale-110 z-10 animate-pulse-fast drop-shadow-[0_0_15px_rgba(0,251,251,0.9)]" 
                    : "bg-neoSurface text-white/20 border-neoSurface/50 opacity-40 scale-95";
                  return (
                    <div key={k} className={`w-14 h-14 rounded-2xl flex items-center justify-center text-2xl font-display font-bold border-2 transition-all duration-300 ${styleClass}`}>
                      {k}
                    </div>
                  );
                })}
              </div>
            ))}
         </div>
      </div>
    );
  };

  // ----- MAIN VIEW -----

  if (roundState === 'ended') {
    return (
      <div className="flex flex-col h-full items-center justify-start w-full py-10">
        <h1 className="text-5xl md:text-7xl font-display font-extrabold italic text-center drop-shadow-[0_0_20px_rgba(255,124,245,0.8)] text-neoPrimary mb-8 md:mb-12 px-2">
          {t('leaderboardTitle')}
        </h1>

        {/* Desktop / Tablet Podium Layout */}
        <div className="hidden md:flex flex-row items-end justify-center w-full max-w-4xl px-4 mt-8">
           {[sortedPlayers[1], sortedPlayers[0], sortedPlayers[2]].map((p, idx) => {
             if (!p) return <div key={idx} className="w-1/3" />;
             const isFirst = idx === 1;
             const isSecond = idx === 0;

             let height = "h-40";
             let color = "from-[#cd7f32] to-[#8b5a2b]"; 
             let delay = "delay-300";
             let rankStr = "3RD";
             
             if (isFirst) { height = "h-64"; color = "from-[#FFD700] to-[#B8860B]"; delay = "delay-100"; rankStr = "1ST"; }
             if (isSecond) { height = "h-48"; color = "from-[#E6E8FA] to-[#8a919e]"; delay = "delay-200"; rankStr = "2ND"; }

             return (
                <div key={p.id} className={`flex flex-col items-center w-48 animate-[slideDown_1s_ease-out] ${delay}`}>
                  <div className="flex flex-col items-center justify-end h-24 mb-2">
                     {isFirst && <div className="text-5xl mb-2 animate-[float_3s_ease-in-out_infinite]">👑</div>}
                     <div className="text-2xl font-display font-bold text-white text-center truncate w-[90%]">{p.nickname}</div>
                  </div>
                  <div className="text-neoSecondary font-body font-bold text-xl mb-4 drop-shadow-[0_0_10px_rgba(0,251,251,0.5)]">{p.score} PT</div>
                  <div className={`w-full ${height} bg-linear-to-b ${color} rounded-t-2xl border-t-4 border-white/50 shadow-[0_0_30px_rgba(0,0,0,0.5)] flex items-start justify-center pt-4`}>
                     <span className="font-display font-extrabold text-white/50 text-3xl">{rankStr}</span>
                  </div>
                </div>
             );
           })}
        </div>

        {/* Mobile Vertical List Layout */}
        <div className="flex md:hidden flex-col gap-y-4 px-4 w-full max-w-sm mx-auto pb-10">
           {sortedPlayers.map((p, idx) => {
              const isFirst = idx === 0;
              return (
                 <div key={p.id} className={`neo-container w-full p-4! flex items-center justify-between animate-[slideDown_1s_ease-out] border-2 ${isFirst ? 'border-[#FFD700] shadow-[0_0_20px_rgba(255,215,0,0.5)] bg-[#FFD700]/10' : 'border-neoSurface'} ${idx > 2 ? 'bg-neoSurface/30 border-neoSurface/50' : ''}`} style={{ animationDelay: `${100 + (idx*100)}ms` }}>
                    <div className="flex items-center gap-4">
                       <span className={`font-display font-bold text-xl ${isFirst ? 'text-[#FFD700]' : 'text-white/40'}`}>#{idx + 1}</span>
                       <div className="flex flex-col items-start">
                         {isFirst && <span className="text-2xl -mt-2 animate-[float_3s_ease-in-out_infinite] drop-shadow-md">👑</span>}
                         <span className="text-lg font-display font-bold w-32 truncate text-left">{p.nickname}</span>
                       </div>
                    </div>
                    <span className="text-neoSecondary font-bold text-lg drop-shadow-md">{p.score} PT</span>
                 </div>
              );
           })}
        </div>

        {/* Desktop Supplemental Players (Below Podium) */}
        {sortedPlayers.length > 3 && (
          <div className="hidden md:flex w-full max-w-2xl mt-8 flex-col gap-3 px-4">
             {sortedPlayers.slice(3).map((p, idx) => (
               <div key={p.id} className="neo-container p-4! flex items-center justify-between animate-[slideDown_1s_ease-out]" style={{ animationDelay: `${400 + (idx*100)}ms` }}>
                  <div className="flex items-center gap-4">
                    <span className="text-white/40 font-display font-bold text-xl">#{idx + 4}</span>
                    <span className="text-lg font-display font-bold">{p.nickname}</span>
                  </div>
                  <span className="text-neoPrimary font-bold">{p.score} PT</span>
               </div>
             ))}
          </div>
        )}

        <div className="mt-16 text-center">
            <a href="/" className="neo-button-secondary py-4! px-10!">
               ← {t('returnToMenu')}
            </a>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col h-[90vh] md:h-full items-center justify-between w-full py-2 md:py-8 max-w-[100vw] overflow-x-hidden ${isShakingContainer ? 'animate-shake-infinite' : ''} transition-colors duration-500`}>
      
      {/* Top Header / Timer */}
      <div className="w-full flex justify-between items-center px-6 md:px-12 mb-4 md:mb-0 relative mt-8 md:mt-0">
        <div className="flex flex-col">
           <span className="text-neoSecondary font-display font-bold text-sm md:text-xl">ROUND {currentRoundNum}/{totalRoundsNum}</span>
           <span className="text-white/50 text-xs uppercase tracking-widest">{t('totalRounds')} {totalRoundsNum}</span>
        </div>

        <div className="absolute left-1/2 transform -translate-x-1/2 top-0 text-center flex flex-col items-center">
          <h2 className="text-neoTertiary font-display text-base md:text-3xl tracking-widest uppercase mb-2 drop-shadow-[0_0_10px_rgba(255,254,172,0.8)]">
            {roundState === 'waiting' && t('waitingForHost')}
            {roundState === 'pre_round' && 'GET READY!'}
            {roundState === 'active' && t('survive')}
            {roundState === 'reveal' && t('clashReveal')}
          </h2>
        </div>
      </div>

      {/* CRITICAL FIX: Timer bar visible on ALL screen sizes - no hidden classes */}
      {/* HYDRATION FIX: Only render dynamic timer values after client mount */}
      {roundState !== 'waiting' && (
        <div className="w-full flex items-center justify-center gap-4 mb-4 px-4 md:px-12">
          <div className="flex-1 max-w-4xl h-4 md:h-8 bg-neoSurface rounded-full overflow-hidden border-2 border-neoPrimary/30 shadow-[0_0_20px_rgba(255,124,245,0.2)]">
            <div
              className={`h-full transition-all duration-75 ease-linear ${roundState === 'pre_round' ? 'bg-neoTertiary' : barColorClass}`}
              style={{ width: `${(roundState === 'active' || roundState === 'pre_round') ? progressPercent : (roundState === 'reveal' ? 0 : 100)}%` }}
            />
          </div>
          {(roundState === 'active' || roundState === 'pre_round') && (
            <div className={`font-display font-black text-2xl md:text-4xl tabular-nums w-20 text-right ${panicClass ? panicClass : 'text-white'}`}>
              {isMounted ? `${(timeLeft / 1000).toFixed(1)}s` : '0.0s'}
            </div>
          )}
        </div>
      )}

      {/* Center Interactive Area */}
      <div className="flex flex-col w-full items-center justify-center mb-8 md:mb-12">
        {roundState === 'pre_round' ? (
           renderVisualKeyboard()
        ) : (
          <div className="relative w-full max-w-[95vw] md:max-w-2xl flex justify-center px-2 sm:px-4">
            {roundState === 'active' && me?.lockedKey && typeof me.lockedKey === 'boolean' && (
               <div className="absolute inset-0 z-50 flex items-center justify-center bg-neoBg/60 backdrop-blur-md rounded-[2rem] md:rounded-[3rem] animate-[slideDown_0.3s_ease-out]">
                 <div className="text-7xl md:text-9xl animate-[float_3s_ease-in-out_infinite] drop-shadow-[0_0_40px_rgba(255,254,172,0.8)] filter brightness-125">
                   🔒
                 </div>
               </div>
            )}
            <div className={`glass-hud w-full p-4 sm:p-8 md:p-16 rounded-[2rem] md:rounded-[3rem] border justify-center shadow-[0_0_50px_rgba(0,251,251,0.1)] flex flex-wrap gap-2 sm:gap-4 transform md:rotate-x-12 perspective-1000 ${panicClass ? 'border-neoError' : 'border-neoSecondary/20'}`}>
              {roundState !== 'waiting' && activeKeys.map(k => {
                let stateClasses = "bg-neoSurface text-neoTertiary/50 border-neoSurface border-2 opacity-50"; // default dead
                
                if (roundState === 'active') {
                   stateClasses = "bg-neoBg text-neoSecondary border-neoSecondary border-2 drop-shadow-[0_0_15px_rgba(0,251,251,0.8)] animate-pulse-fast font-bold scale-[1.05] sm:scale-110";
                } else if (roundState === 'reveal') {
                   stateClasses = "bg-neoBg text-white border-neoPrimary border-2";
                }
                
                return (
                  <div 
                    key={k} 
                    onMouseEnter={playHoverSound}
                    onClick={() => { if(socket.connected && roundState === 'active' && !me?.lockedKey) socket.emit('key_pressed', k); }}
                    className={`w-12 h-12 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-xl md:rounded-2xl flex items-center justify-center text-xl sm:text-2xl md:text-3xl font-display transition-all duration-300 ${stateClasses} ${roundState === 'active' && !me?.lockedKey ? 'cursor-pointer hover:bg-white hover:text-black hover:scale-110 md:hover:scale-125 hover:shadow-[0_0_20px_rgba(255,255,255,0.8)] z-10' : ''}`}
                  >
                    {k}
                  </div>
                );
              })}
              {roundState === 'waiting' && <span className="text-neoTertiary font-body animate-pulse">{t('waitingForHost')}</span>}
            </div>
          </div>
        )}
      </div>

      {/* Players Layout */}
      <div className="w-full flex flex-wrap justify-center gap-4 px-2">
        {room.players.map(p => {
          let cardStyle = "border-neoSurface bg-neoSurface/50 text-white"; // default
          
          if (roundState === 'active' && p.lockedKey) cardStyle = "border-neoSecondary bg-neoSecondary/20 text-neoSecondary drop-shadow-[0_0_15px_rgba(0,251,251,0.5)]";
          
          if (roundState === 'reveal') {
            if (p.eliminated) {
              cardStyle = "border-neoError bg-neoError/30 text-neoError line-through animate-shake drop-shadow-[0_0_20px_rgba(255,110,132,0.8)] rotate-[-3deg]";
            } else if (p.lockedKey) {
              cardStyle = "border-[#00ff9d] bg-[#00ff9d]/20 text-[#00ff9d] drop-shadow-[0_0_15px_rgba(0,255,157,0.5)] scale-110";
            } else {
              cardStyle = "border-neoSurface bg-neoSurface/50 text-white/50"; // idle fail
            }
          }

          const showPointsAnim = roundState === 'reveal' && p.pointsDelta !== 0;

          return (
            <div key={p.id} className={`w-28 h-36 md:w-32 md:h-44 rounded-4xl border-[3px] flex flex-col items-center justify-start py-3 transition-all duration-500 relative ${cardStyle}`}>
              
              {/* Floating Reveal Points Animation */}
              {showPointsAnim && (
                 <div className={`absolute -top-12 font-display font-black text-2xl md:text-3xl animate-[floatUpFade_2s_ease-out_forwards] z-50 ${p.pointsDelta > 0 ? 'text-[#00ff9d] drop-shadow-[0_0_10px_rgba(0,255,157,0.8)]' : 'text-neoError drop-shadow-[0_0_10px_rgba(255,110,132,0.8)]'}`}>
                   {p.pointsDelta > 0 ? '+' : ''}{p.pointsDelta}
                 </div>
              )}

              <div className="text-3xl mb-1 mt-1 transform group-hover:scale-110 transition-transform">
                 {getAvatarFace(p.lockedKey, roundState)}
              </div>

              <div className="text-sm md:text-base font-display font-bold z-10 w-[90%] truncate text-center mb-1">{p.nickname || p.id.slice(0,3)}</div>
              
              <div className="flex flex-col items-center gap-1 w-full bg-black/20 py-1">
                 <span className="text-[10px] uppercase font-body opacity-80">{t('score')} <strong className="text-neoSecondary">{p.score}</strong></span>
                 <span className="text-[10px] uppercase font-body opacity-80 flex items-center gap-1">
                    {t('streak')}
                    <div className="flex gap-0.5">
                       {Array.from({length: Math.min(3, p.streak)}).map((_, i) => <span key={i} className="text-[#00ff9d] text-[10px]">★</span>)}
                       {p.streak > 3 && <span className="text-[#00ff9d] text-[10px]">+{p.streak-3}</span>}
                    </div>
                 </span>
              </div>

              {p.lockedKey !== null && typeof p.lockedKey === 'boolean' && roundState === 'active' && (
                <div className="absolute top-[-15px] right-[-15px] text-3xl drop-shadow-[0_0_15px_rgba(0,0,0,0.8)] animate-[slideDown_0.3s_ease-out] z-50">
                  🔒
                </div>
              )}
              {p.eliminated && roundState === 'reveal' && (
                <div className="absolute inset-0 flex items-center justify-center bg-neoError/30 pointer-events-none rounded-4xl">
                   <div className="text-2xl md:text-3xl drop-shadow-md">💥</div>
                </div>
              )}
              {roundState === 'reveal' && p.lockedKey && typeof p.lockedKey === 'string' && !p.eliminated && (
                <div className="absolute bottom-3 text-3xl font-display font-extrabold text-white">
                  {p.lockedKey}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Beautiful Intermission Overlay - Next Round Starting */}
      {roundState === 'reveal' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-md bg-black/50 animate-[fadeIn_0.5s_ease-out]">
          <div className="flex flex-col items-center gap-6 animate-[slideDown_0.8s_ease-out]">
            <div className="text-5xl md:text-7xl font-display font-extrabold italic text-center text-pink-500 drop-shadow-[0_0_20px_rgba(236,72,153,0.8)] animate-pulse-glow">
              ROUND {currentRoundNum + 1}
            </div>
            <div className="text-3xl md:text-5xl font-display font-bold text-center text-neoSecondary drop-shadow-[0_0_15px_rgba(0,251,251,0.8)] animate-pulse">
              STARTING...
            </div>
            <div className="flex gap-2 mt-4">
              <div className="w-3 h-3 bg-pink-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
              <div className="w-3 h-3 bg-neoSecondary rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
              <div className="w-3 h-3 bg-neoTertiary rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
