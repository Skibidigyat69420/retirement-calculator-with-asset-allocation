import { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';

/**
 * Counts the first number inside an already-formatted string (e.g. "₹75.95L",
 * "-₹3.44Cr", "6.0%") up from zero when it first appears, keeping prefix,
 * suffix, decimals and digit grouping. Later changes render immediately, so
 * unit switches (L → Cr) never tween through misleading values.
 */
const NUMBER = /^(.*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s;

function parse(text: string) {
  const match = NUMBER.exec(text);
  if (!match) return null;
  const [, head, digits, tail] = match;
  const value = Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(value) || value === 0) return null;
  const decimals = digits.includes('.') ? digits.split('.')[1].length : 0;
  // Indian grouping shows a 2-digit group before the last 3 (1,00,000).
  const locale = /\d,\d\d,\d{3}/.test(digits) ? 'en-IN' : 'en-US';
  const grouped = digits.includes(',');
  const format = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
  return { head, tail, value, format };
}

export function CountUpText({ text, className, duration = 0.9 }: { text: string; className?: string; duration?: number }) {
  const reduced = useReducedMotion();
  const played = useRef(false);
  const [display, setDisplay] = useState(() => {
    const parsed = parse(text);
    return parsed && !reduced ? `${parsed.head}${parsed.format(0)}${parsed.tail}` : text;
  });

  useEffect(() => {
    const parsed = parse(text);
    if (played.current || !parsed || reduced) {
      played.current = true;
      setDisplay(text);
      return;
    }
    let finished = false;
    const controls = animate(0, parsed.value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(`${parsed.head}${parsed.format(latest)}${parsed.tail}`),
      onComplete: () => { finished = true; played.current = true; setDisplay(text); },
    });
    return () => {
      controls.stop();
      // An interrupted first run (e.g. StrictMode remount) may play again.
      if (!finished) played.current = false;
      setDisplay(text);
    };
  }, [text, reduced, duration]);

  return <span className={className}><span className="sr-only">{text}</span><span aria-hidden="true">{display}</span></span>;
}
