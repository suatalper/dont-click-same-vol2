import React, { useEffect, useState } from 'react';
import { socket } from '../lib/socket.js';

export default function LobbyApp() {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');
  
  useEffect(() => {
    socket.connect();
    const searchParams = new URLSearchParams(window.location.search);
    const code = searchParams.get('code');

    if (code) {
      socket.emit('join_room', code, (res) => {
        if (res.error) setError(res.error);
        else setRoom(res.room);
      });
    } else {
      socket.emit('create_room', (res) => {
        if (res.error) setError(res.error);
        else {
          setRoom(res.room);
          window.history.replaceState(null, '', `?code=${res.room.id}`);
        }
      });
    }

    socket.on('room_state_update', (updatedRoom) => {
      setRoom(updatedRoom);
    });

    socket.on('game_started', () => {
      const currentCode = new URLSearchParams(window.location.search).get('code');
      window.location.href = `/arena?code=${currentCode}`;
    });

    return () => {
      socket.off('room_state_update');
      socket.off('game_started');
    };
  }, []);

  const copyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    alert('Link Copied to Clipboard!');
  };

  const toggleReady = () => {
    const me = room?.players.find(p => p.id === socket.id);
    socket.emit('toggle_ready', !me?.isReady);
  };

  const startGame = () => {
    socket.emit('start_game');
  };

  if (error) return <div className="text-neoError text-3xl font-display text-center drop-shadow-lg p-10">{error}</div>;
  if (!room) return <div className="text-neoSecondary text-2xl font-display text-center animate-pulse mt-20">Connecting to Arcade Server...</div>;

  const me = room.players.find(p => p.id === socket.id);
  const isHost = room.host === socket.id;
  const allReady = room.players.every(p => p.isReady) && room.players.length >= 1; 

  const slots = Array.from({ length: 10 }).map((_, i) => room.players[i] || null);

  return (
    <div className="flex flex-col gap-8 w-full mx-auto pb-10">
      {/* Header Info */}
      <div className="neo-container flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="text-neoSecondary font-display text-center md:text-left">
          <h2 className="text-sm md:text-xl uppercase tracking-widest opacity-80">Room Code</h2>
          <div className="text-5xl md:text-7xl font-extrabold tracking-widest drop-shadow-[0_0_15px_rgba(0,251,251,0.5)]">{room.id}</div>
        </div>
        <button onClick={copyLink} className="neo-button-secondary py-3 px-6 text-sm flex items-center gap-2">
          <svg className="w-5 h-5 truncate" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
          <span className="hidden sm:inline">Copy Link</span>
        </button>
      </div>

      {/* Marquee Rules */}
      <div className="bg-[#ff5af9]/20 border border-neoPrimary/30 rounded-2xl overflow-hidden py-4 text-neoTertiary font-display italic text-2xl whitespace-nowrap shadow-[0_0_20px_rgba(255,254,172,0.1)]">
        <div className="animate-marquee inline-block whitespace-nowrap">
          OYUN KURALLARI: Benden Başka Kimsenin Basmadığı Bir Tuşa Bas! Aksi Taktirde Elenirsin! OYUN KURALLARI BURADA YAZILIYOR! &nbsp;&bull;&nbsp;
        </div>
      </div>

      {/* Game Modes Placeholder */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {['Classic Chaos', 'Speed Demon', 'Memory Wipe'].map((mode, idx) => (
          <div key={mode} className={`neo-container !p-5 border-2 ${idx === 0 ? 'border-neoPrimary shadow-[0_0_20px_rgba(255,124,245,0.3)]' : 'border-transparent cursor-pointer hover:border-neoSecondary'} transition-all group relative`}>
            <h3 className={`text-xl font-bold font-display ${idx === 0 ? 'text-neoPrimary' : 'text-white'}`}>{mode}</h3>
            {idx === 0 && <span className="text-xs uppercase bg-neoPrimary text-neoBg px-2 py-1 rounded-full absolute -top-3 right-3 font-bold">Selected</span>}
            <div className="absolute -top-12 left-0 w-full bg-neoBg p-2 text-sm text-neoTertiary opacity-0 group-hover:opacity-100 transition-opacity rounded-lg z-20 shadow-lg pointer-events-none text-center">
              Special rules for {mode} mode apply!
            </div>
          </div>
        ))}
      </div>

      {/* Player Slots */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
        {slots.map((p, i) => (
          <div key={i} className={`h-36 rounded-[2rem] flex flex-col items-center justify-center border-4 transition-all duration-300 ${p ? (p.isReady ? 'border-[#00ff9d] bg-[#00ff9d]/10 scale-105' : 'border-neoTertiary bg-neoTertiary/10') : 'border-neoSurface border-dashed bg-black/30'}`}>
            {p ? (
              <>
                <div className="w-14 h-14 bg-white/10 rounded-full mb-2 flex items-center justify-center border border-white/20">
                  <span className="font-display font-bold text-xl">{p.id.slice(0,3)}</span>
                </div>
                <span className={`font-bold font-display uppercase tracking-widest text-sm ${p.isReady ? 'text-[#00ff9d] drop-shadow-[0_0_10px_rgba(0,255,157,0.8)] animate-pulse-fast' : 'text-neoTertiary'}`}>
                  {p.isReady ? 'READY' : 'WAITING'}
                </span>
                {room.host === p.id && <span className="text-xs text-neoPrimary mt-1 font-body font-bold uppercase tracking-widest bg-neoBg/50 px-2 rounded-full">Host</span>}
              </>
            ) : (
              <span className="text-neoSurface opacity-50 font-display text-sm tracking-widest uppercase">Empty Slot</span>
            )}
          </div>
        ))}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-col md:flex-row justify-center mt-6 gap-6 items-center">
        <button onClick={toggleReady} className={`neo-button-secondary bg-neoBg hover:bg-neoSecondary ${me?.isReady ? 'border-[#00ff9d] text-[#00ff9d] hover:bg-[#00ff9d] hover:text-neoBg' : ''}`}>
          {me?.isReady ? 'CANCEL READY' : 'I AM READY'}
        </button>
        {isHost && (
          <button onClick={startGame} className={`neo-button-primary ${!allReady && 'opacity-50 grayscale hover:scale-100 hover:shadow-none cursor-not-allowed'}`} disabled={!allReady}>
            START GAME
          </button>
        )}
      </div>
    </div>
  );
}
