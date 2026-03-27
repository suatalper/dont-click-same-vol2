export type Lang = 'en' | 'tr';

export const translations = {
  en: {
    appName: "Don't Click Same!",
    subtitle: "The ultimate test of random speed. Pick a key. Don't match with anyone else. Survive the chaos!",
    nicknameLabel: "Nickname",
    nicknamePlaceholder: "Player...",
    createGame: "CREATE GAME",
    createGameSub: "Create Room",
    or: "or",
    joinGameTitle: "Join Game",
    roomCodePlaceholder: "CODE...",
    joinBtn: "JOIN",
    footerText: "Arcade Action • Neo-Whimsical UI • Fast Paced Multiplayer",
    connecting: "Connecting to server...",
    errorTitle: "Error",
    noRoomProvided: "No room code provided.",
    returnToMenu: "Return to Main Menu",
    joinAnotherPrompt: "Join Another Game",
    jumpBtn: "Jump 🚀",
    roomCodeTitle: "Room Code",
    copied: "Copied!",
    copyLink: "Copy Link",
    backToMenu: "← Menu",
    hostBadge: "👑 HOST",
    guestBadge: "🎮 GUEST",
    you: "You",
    marqueeRules: "MATCHING IS FATAL • BE UNIQUE TO SURVIVE • LAST PLAYER STANDING WINS • DON'T CLICK SAME!",
    classicMode: "🕹️ Classic Mode",
    classicModeDesc: "The standard rules apply. Survive!",
    quickMode: "⚡ Quick Mode",
    quickModeDesc: "Speed increased by 2x. Coming soon...",
    playersTitle: "👥 Players",
    waitingForPlayers: "Waiting for players to join...",
    waitingStatus: "Waiting",
    readyStatus: "Ready",
    getReadyBtn: "GET READY!",
    startGameBtn: "START GAME!",
    waitingForOthersToReady: "Waiting for all players to be ready...",
    supportCreator: "Support the Creator:",
    warmingUp: "Warming up Arena...",
    waitingForHost: "Waiting for Host...",
    survive: "SURVIVE!",
    clashReveal: "CLASH REVEAL!",
    startNextRound: "START NEXT ROUND",
    locked: "LOCKED"
  },
  tr: {
    appName: "Don't Click Same!",
    subtitle: "Rastgele hızın nihai testi. Bir tuş seç. Kimseyle eşleşme. Kaostan sağ çık!",
    nicknameLabel: "Takma Ad",
    nicknamePlaceholder: "Oyuncu...",
    createGame: "OYUN KUR",
    createGameSub: "Oda Oluştur",
    or: "veya",
    joinGameTitle: "Odaya Katıl",
    roomCodePlaceholder: "KOD...",
    joinBtn: "KATIL",
    footerText: "Arcade Aksiyon • Neo-Whimsical Arayüz • Hızlı Çok Oyunculu",
    connecting: "Sunucuya bağlanılıyor...",
    errorTitle: "Hata",
    noRoomProvided: "Oda kodu sağlanmadı.",
    returnToMenu: "Ana Menüye Dön",
    joinAnotherPrompt: "Farklı Bir Odaya Katıl",
    jumpBtn: "Geçiş Yap 🚀",
    roomCodeTitle: "Oda Kodu",
    copied: "Kopyalandı!",
    copyLink: "Linki Kopyala",
    backToMenu: "← Menü",
    hostBadge: "👑 KURUCU",
    guestBadge: "🎮 OYUNCU",
    you: "Sen",
    marqueeRules: "EŞLEŞMEK ÖLÜMCÜLDÜR • HAYATTA KALMAK İÇİN BENZERSİZ OL • SON KALAN KAZANIR • AYNI YERE TIKLAMA!",
    classicMode: "🕹️ Klasik Mod",
    classicModeDesc: "Standart kurallar geçerlidir. Hayatta kal!",
    quickMode: "⚡ Hızlı Mod",
    quickModeDesc: "Hız 2 katına çıkarıldı. Yakında...",
    playersTitle: "👥 Oyuncular",
    waitingForPlayers: "Oyuncuların katılması bekleniyor...",
    waitingStatus: "Bekliyor",
    readyStatus: "Hazır",
    getReadyBtn: "HAZIR OL!",
    startGameBtn: "OYUNU BAŞLAT!",
    waitingForOthersToReady: "Oyunu başlatmak için herkesin hazır olması bekleniyor...",
    supportCreator: "Oluşturucuya Destek Ol:",
    warmingUp: "Arena Isınıyor...",
    waitingForHost: "Kurucu Bekleniyor...",
    survive: "HAYATTA KAL!",
    clashReveal: "ÇARPIŞMAYI GÖR!",
    startNextRound: "SONRAKİ TURU BAŞLAT",
    locked: "KİLİTLİ"
  }
};

export const getLang = (): Lang => {
  if (typeof window !== 'undefined') {
    return (localStorage.getItem('dcs_lang') as Lang) || 'en';
  }
  return 'en';
};

export const setLang = (lang: Lang) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('dcs_lang', lang);
    window.dispatchEvent(new CustomEvent('lang_changed', { detail: lang }));
  }
};
