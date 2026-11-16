/** Dłuższy bok mieści się w maxEdge. Mniejsze zdjęcia zostają bez powiększania. */
export function fitInside(width, height, maxEdge) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  const longest = Math.max(w, h);
  if (!longest || longest <= maxEdge) {
    return { width: Math.max(1, w), height: Math.max(1, h) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}
