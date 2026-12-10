/**
 * Captures a complete user-visible task in the browser Performance timeline.
 * The measure ends after the next paint, so it includes React rendering rather
 * than only the network request. It deliberately records no household data.
 */
export function measureAfterPaint(name: string): () => void {
  if (typeof performance === 'undefined' || typeof requestAnimationFrame === 'undefined') return () => undefined;
  const id = `${name}:${performance.now().toFixed(3)}`;
  const start = `${id}:start`;
  let finished = false;
  performance.mark(start);
  return () => {
    if (finished) return;
    finished = true;
    requestAnimationFrame(() => {
      const end = `${id}:painted`;
      performance.mark(end);
      performance.measure(name, start, end);
      performance.clearMarks(start);
      performance.clearMarks(end);
    });
  };
}
