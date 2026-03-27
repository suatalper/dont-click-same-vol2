import { useState, useEffect, useCallback } from 'react';
import { translations, getLang, type Lang } from '../i18n/translations';

export function useTranslation() {
  const [lang, setLangState] = useState<Lang>(getLang());

  useEffect(() => {
    const handleLangChange = (event: CustomEvent<Lang>) => {
      setLangState(event.detail);
    };

    window.addEventListener('lang_changed', handleLangChange as EventListener);
    
    return () => {
      window.removeEventListener('lang_changed', handleLangChange as EventListener);
    };
  }, []);

  const t = useCallback((key: keyof typeof translations['en']) => {
    return translations[lang][key] || translations['en'][key] || key;
  }, [lang]);

  return { t, lang };
}
