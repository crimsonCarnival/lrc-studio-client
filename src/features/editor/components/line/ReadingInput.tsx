import { useState, useRef, useEffect } from 'react';
import type { CSSProperties } from 'react';

interface WanaKana {
  bind: (el: HTMLElement, options?: { IMEMode?: string }) => void;
  unbind: (el: HTMLElement) => void;
  toKatakana: (input: string) => string;
  toHiragana: (input: string) => string;
  isKana: (input: string) => boolean;
}

declare global {
  interface Window {
    wanakana?: WanaKana;
  }
}

interface ReadingInputProps {
  defaultValue?: string;
  onCommit: (value: string, direction: number) => void;
  onCancel: () => void;
  className?: string;
  style?: CSSProperties;
  placeholder?: string;
  readingFormat?: string;
}

let wanakanaLoad: Promise<void> | undefined;
/**
 * wanakana is only needed here, so it loads on first mount as its own chunk
 * instead of from a CDN <script> on every page. Until it arrives (or if it
 * fails) the input behaves as plain text.
 */
function loadWanakana(): Promise<void> {
  if (window.wanakana) return Promise.resolve();
  wanakanaLoad ??= import('wanakana')
    .then((m) => { window.wanakana = m as unknown as WanaKana; })
    .catch(() => { wanakanaLoad = undefined; });
  return wanakanaLoad;
}

/**
 * Uncontrolled input that binds wanakana romaji→hiragana conversion while mounted.
 */
export function ReadingInput({ defaultValue, onCommit, onCancel, className, style, placeholder, readingFormat }: ReadingInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const committedRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const toKana = readingFormat === 'katakana' ? 'toKatakana' : 'toHiragana';
    let cancelled = false;
    // bind() resolves asynchronously (dynamic import on first use), but
    // StrictMode's dev-only mount -> cleanup -> mount cycle runs the cleanup
    // below synchronously, before that promise can settle. wanakana's
    // unbind() throws if called on an element bind() never actually ran on
    // (it JSON.stringifies the DOM node into its error message, which
    // throws its own "circular structure" error instead, past any try/catch
    // here) -- so only unbind an element this effect instance actually bound.
    let bound = false;
    loadWanakana().then(() => {
      if (cancelled) return;
      window.wanakana?.bind(el, { IMEMode: toKana });
      bound = true;
    });
    return () => {
      cancelled = true;
      if (bound) window.wanakana?.unbind(el);
    };
  }, [readingFormat]);

  const commit = (val: string, direction = 0) => {
    if (committedRef.current) return;

    if (!val) {
      committedRef.current = true;
      onCommit('', direction);
      return;
    }

    let final = val;
    const isKatakana = readingFormat === 'katakana';

    // Force trailing 'n' to 'ん'/'ン' if it didn't convert
    if (final.toLowerCase().endsWith('n')) {
      final = final.slice(0, -1) + (isKatakana ? 'ン' : 'ん');
    }

    // Final conversion pass to catch any lingering romaji
    if (window.wanakana) {
      final = isKatakana ? window.wanakana.toKatakana(final) : window.wanakana.toHiragana(final);
    }

    // Validate: must be entirely Kana (Hiragana, Katakana, or long vowel marks)
    if (window.wanakana && final && !window.wanakana.isKana(final)) {
      setError(true);
      setTimeout(() => setError(false), 1000);
      return; // committedRef stays false so user can correct and retry
    }

    committedRef.current = true;
    onCommit(final, direction);
  };

  return (
    <input
      ref={ref}
      type="text"
      defaultValue={defaultValue}
      onBlur={(e) => commit(e.target.value, 0)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          commit(e.currentTarget.value, e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          committedRef.current = true; // prevent blur-on-unmount from committing
          onCancel();
        }
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      placeholder={placeholder ?? '…'}
      className={`${className} caret-primary ${error ? 'ring-2 ring-red-500 animate-shake bg-red-500/10' : ''}`}
      style={{ ...style, minWidth: '24px' }}
    />
  );
}
