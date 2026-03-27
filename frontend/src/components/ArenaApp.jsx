import React, { useEffect, useState, useRef } from 'react';
import { socket } from '../lib/socket.js';
import { useTranslation } from '../hooks/useTranslation';

export default function ArenaApp() {
  const { t } = useTranslation();
  const [room, setRoom] = useState(null);
  const [roundState, setRoundState] = useState('waiting'); // waiting, active, reveal
  const [activeKeys, setActiveKeys] = useState([]);
  const [timeLeft, setTimeLeft] = useState(0);
  const [maxTime, setMaxTime] = useState(100);
  const [error, setError] = useState('');

  const timerInterval = useRef(null);

  useEffect(() => {
    socket.connect();
    const searchParams = new URLSearchParams(window.location.search);
    const code = searchParams.get('code');

    if (code) {
      const nickname = sessionStorage.getItem('dcs_nickname') || `Player${Math.floor(Math.random() * 999)}`;
      socket.emit('join_room', { code, nickname }, (res) => {
        if (res.error) setError(res.error);
        else setRoom(res.room);
      });
    } else {
      setError(t('noRoomProvided'));
    }

    socket.on('room_state_update', (updatedRoom) => {
      setRoom(updatedRoom);
    });

    socket.on('round_started', ({ duration, activeKeys }) => {
      setRoundState('active');
      setActiveKeys(activeKeys);
      setMaxTime(duration);
      setTimeLeft(duration);

      let lastTime = Date.now();
      timerInterval.current = setInterval(() => {
        const now = Date.now();
        const delta = now - lastTime;
        lastTime = now;
        setTimeLeft(prev => {
          if (prev - delta <= 0) {
            clearInterval(timerInterval.current);
            return 0;
          }
          return prev - delta;
        });
      }, 50);
    });

    socket.on('round_ended', ({ players }) => {
      clearInterval(timerInterval.current);
      setRoom(prev => ({ ...prev, players }));
      setRoundState('reveal');

      // Next round happens via host manually or automatically later
    });

    socket.on('player_locked', ({ playerId }) => {
      setRoom(prev => ({
        ...prev,
        players: prev.players.map(p => p.id === playerId ? { ...p, lockedKey: true } : p)
      }));
    });

    const handleKeyDown = (e) => {
      if (roundState !== 'active') return;
      const key = e.key.toUpperCase();
      if (activeKeys.includes(key)) {
        socket.emit('key_pressed', key);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      socket.off('room_state_update');
      socket.off('round_started');
      socket.off('round_ended');
      socket.off('player_locked');
      window.removeEventListener('keydown', handleKeyDown);
      clearInterval(timerInterval.current);
    };
  }, [roundState, activeKeys, t]);

  if (error) return <div className="text-neoError text-3xl font-display text-center m-auto drop-shadow-lg p-10">{error}</div>;
  if (!room) return <div className="text-neoSecondary text-2xl font-display text-center animate-pulse m-auto">{t('warmingUp')}</div>;

  const progressPercent = Math.max(0, (timeLeft / maxTime) * 100);
  const isHost = room.host === socket.id;

  return (
    <div className="flex flex-col h-full items-center justify-between w-full py-8">
      
      {/* Top Header / Timer */}
      <div className="w-full flex flex-col items-center">
        <h2 className="text-neoTertiary font-display text-2xl tracking-widest uppercase mb-4 drop-shadow-[0_0_10px_rgba(255,254,172,0.8)]">
          {roundState === 'waiting' && t('waitingForHost')}
          {roundState === 'active' && t('survive')}
          {roundState === 'reveal' && t('clashReveal')}
        </h2>

        <div className="w-full max-w-4xl h-8 bg-neoSurface rounded-full overflow-hidden border-2 border-neoPrimary/30 shadow-[0_0_20px_rgba(255,124,245,0.2)]">
          <div 
            className="h-full bg-linear-to-r from-neoSecondary via-neoPrimary to-neoError transition-all duration-75 ease-linear"
            style={{ width: `${roundState === 'active' ? progressPercent : (roundState === 'reveal' ? 0 : 100)}%` }}
          />
        </div>
      </div>

      {/* Center Whimsical Keyboard */}
      <div className="flex-1 flex items-center justify-center my-8 w-full perspective-1000">
        <div className="glass-hud p-10 md:p-16 rounded-[3rem] border justify-center border-neoSecondary/20 shadow-[0_0_50px_rgba(0,251,251,0.1)] flex flex-wrap gap-4 max-w-2xl transform rotate-x-12">
          {['Q','W','E','R','A','S','D','F'].map(k => {
            const isActive = activeKeys.includes(k);
            let stateClasses = "bg-neoSurface text-neoTertiary/50 border-neoSurface border-2 opacity-50"; // default dead
            
            if (roundState === 'active') {
              if (isActive) stateClasses = "bg-neoBg text-neoSecondary border-neoSecondary border-2 drop-shadow-[0_0_15px_rgba(0,251,251,0.8)] animate-pulse-fast font-bold scale-110";
            } else if (roundState === 'reveal') {
              if (isActive) stateClasses = "bg-neoBg text-white border-neoPrimary border-2";
            }
            
            return (
              <div key={k} className={`w-16 h-16 md:w-20 md:h-20 rounded-2xl flex items-center justify-center text-3xl font-display transition-all duration-300 ${stateClasses}`}>
                {k}
              </div>
            );
          })}
        </div>
      </div>

      {/* Players Grid surrounding the bottom area */}
      <div className="w-full flex flex-wrap justify-center gap-6 px-4">
        {room.players.map(p => {
          let cardStyle = "border-neoSurface bg-neoSurface/50 text-white/50";
          
          if (roundState === 'active' && p.lockedKey) cardStyle = "border-neoSecondary bg-neoSecondary/20 text-neoSecondary drop-shadow-[0_0_15px_rgba(0,251,251,0.5)]";
          
          if (roundState === 'reveal') {
            if (p.eliminated) {
              cardStyle = "border-neoError bg-neoError/30 text-neoError line-through animate-shake drop-shadow-[0_0_20px_rgba(255,110,132,0.8)] rotate-[-3deg]";
            } else if (p.lockedKey) {
              cardStyle = "border-[#00ff9d] bg-[#00ff9d]/20 text-[#00ff9d] drop-shadow-[0_0_15px_rgba(0,255,157,0.5)] scale-110";
            } else {
              cardStyle = "border-neoSurface bg-neoSurface/50 text-white/50"; // didn't pick in time
            }
          }

          return (
            <div key={p.id} className={`w-32 h-40 rounded-3xl border-4 flex flex-col items-center justify-center transition-all duration-500 relative overflow-hidden ${cardStyle}`}>
              <div className="text-xl font-display font-bold z-10">{p.nickname || p.id.slice(0,3)}</div>
              {p.lockedKey !== null && typeof p.lockedKey === 'boolean' && (
                <div className="absolute bottom-2 text-xs uppercase tracking-widest font-display font-bold">{t('locked')}</div>
              )}
              {p.eliminated && (
                <div className="absolute inset-0 flex items-center justify-center bg-neoError/50">
                   <div className="text-4xl">💥</div>
                </div>
              )}
              {roundState === 'reveal' && p.lockedKey && typeof p.lockedKey === 'string' && !p.eliminated && (
                <div className="absolute bottom-4 text-3xl font-display font-extrabold text-white">
                  {p.lockedKey}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {roundState === 'reveal' && isHost && (
        <div className="mt-8">
           <button onClick={() => socket.emit('start_game')} className="neo-button-primary shadow-[0_0_40px_rgba(255,124,245,0.6)] animate-pulse">
             {t('startNextRound')}
           </button>
        </div>
      )}
    </div>
  );
}
