import React, { useEffect, useState } from 'react';
import { getLang, setLang, type Lang } from '../i18n/translations';

export default function LanguageSwitcher() {
  const [lang, setLocalLang] = useState<Lang>('en');

  useEffect(() => {
    setLocalLang(getLang());
    
    // Also dispatch once on mount so Astro layout catches initial language if returned visiting
    window.dispatchEvent(new CustomEvent('lang_changed', { detail: getLang() }));

    const handleLangChange = (e: CustomEvent<Lang>) => {
      setLocalLang(e.detail);
    };
    
    window.addEventListener('lang_changed', handleLangChange as EventListener);
    return () => window.removeEventListener('lang_changed', handleLangChange as EventListener);
  }, []);

  const toggle = () => {
    setLang(lang === 'en' ? 'tr' : 'en');
  };

  return (
    <div className="fixed top-4 md:top-6 right-4 md:right-6 z-100 flex items-center gap-2 drop-shadow-[0_0_15px_rgba(0,251,251,0.3)]">
      <button 
        onClick={toggle}
        className="relative flex items-center w-16 h-8 bg-neoSurface border-2 border-neoSecondary/40 rounded-full p-1 cursor-pointer transition-colors duration-300 hover:border-neoSecondary hover:scale-105"
        title="Toggle Language"
      >
        {/* EN / TR Background Labels */}
        <div className="absolute inset-0 flex justify-between items-center px-2 pointer-events-none">
          <span className={`text-[10px] font-display font-bold ${lang === 'tr' ? 'text-neoTertiary' : 'text-transparent'}`}>EN</span>
          <span className={`text-[10px] font-display font-bold ${lang === 'en' ? 'text-neoTertiary' : 'text-transparent'}`}>TR</span>
        </div>

        {/* Moving Nub */}
        <div 
          className="relative z-10 w-6 h-6 bg-neoSecondary/90 rounded-full shadow-[0_0_15px_rgba(0,251,251,0.8)] transition-transform duration-300 ease-[cubic-bezier(0.68,-0.55,0.265,1.55)] flex items-center justify-center font-display font-extrabold text-[10px] text-neoBg"
          style={{ transform: lang === 'tr' ? 'translateX(32px)' : 'translateX(0)' }}
        >
          {lang.toUpperCase()}
        </div>
      </button>
    </div>
  );
}
