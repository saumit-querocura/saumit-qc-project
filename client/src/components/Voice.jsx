// Speak instead of typing: a microphone button that turns speech into text (Hindi, English or Portuguese,
// following the app's language). Uses the browser's own speech service (Chrome and Edge send the audio to
// Google / Microsoft to recognise it); nothing is recorded or kept by Agram.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { desktop } from '../api.js';
import { getLang } from '../i18n.js';
import { DictateGlyph } from './ComposerGlyph.jsx';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const voiceSupported = () => !!Recognition && !desktop;
const SPEECH = {
  hi: 'hi-IN', bn: 'bn-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', mr: 'mr-IN', ta: 'ta-IN', te: 'te-IN',
  es: 'es-ES', fr: 'fr-FR', de: 'de-DE', el: 'el-GR', it: 'it-IT', pt: 'pt-BR', id: 'id-ID', fil: 'fil-PH', vi: 'vi-VN',
};
// Languages without speech recognition yet (Assamese, Odia, Manipuri, Sikkimese) fall back to English.
const speechLang = () => SPEECH[getLang()] || (navigator.language?.startsWith('en-') ? navigator.language : 'en-IN');

/** onText(text) is called with what was said, when the person stops speaking. */
export function VoiceButton({ onText, className = '', label = 'Speak instead of typing' }) {
  const { toast } = useStore();
  const [on, setOn] = useState(false);
  const [heard, setHeard] = useState('');
  const rec = useRef(null);
  const btn = useRef(null);
  // After speaking, go back to the text box so Enter sends / saves as usual
  const backToBox = () => setTimeout(() => { const box = btn.current?.parentElement?.querySelector('input:not([type=file]):not([type=checkbox]), textarea'); box?.focus(); if (box?.setSelectionRange) box.setSelectionRange(box.value.length, box.value.length); }, 0);
  useEffect(() => () => rec.current?.abort?.(), []);
  if (!Recognition || desktop) {
    // The Windows app (its browser engine has no speech service): Windows has voice typing built in, in every text box
    if (desktop) return <button type="button" className={`icon-btn voice-btn ${className}`} title="Voice typing: press Windows key + H" aria-label="Voice typing: press Windows key + H" onClick={() => toast('Press the Windows key + H to type with your voice (works in any box, in Hindi too once the language is added in Windows settings).')}><DictateGlyph /></button>;
    return null;
  }
  const start = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new Recognition();
    r.lang = speechLang();
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t; else interim += t;
      }
      setHeard(interim || finalText);
    };
    r.onerror = (e) => {
      setOn(false);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Allow the microphone to type with your voice (click the lock in the address bar).', 'error');
      else if (e.error === 'network') toast("Voice typing needs an internet connection.", 'error');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') toast("Couldn't hear that. Please try again.", 'error');
    };
    r.onend = () => { setOn(false); setHeard(''); if (finalText.trim()) onText(finalText.trim()); backToBox(); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setOn(false); }
  };
  return (
    <button ref={btn} type="button" className={`icon-btn voice-btn ${on ? 'listening' : ''} ${className}`} onClick={start} aria-pressed={on}
      title={on ? 'Listening… click to stop' : `${label} (your browser turns speech into text)`} aria-label={on ? 'Stop listening' : label}>
      <DictateGlyph listening={on} />
      {on && <span className="voice-heard" role="status">{heard || 'Listening…'}</span>}
    </button>
  );
}

/** Add spoken words to the end of some text, with a space. */
export const addSpoken = (text, spoken) => (spoken ? `${text}${text && !/\s$/.test(text) ? ' ' : ''}${spoken}` : text);
