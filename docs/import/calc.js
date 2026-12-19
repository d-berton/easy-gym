// Load maths. The sheet rounds to the nearest 2.5 kg; the step stays configurable.
export const roundTo = (kg, step = 2.5) => Math.round(kg / step) * step;
export const kgFor = (max, percent, step = 2.5) => roundTo(max * percent / 100, step);

// Infers the max that explains every "percent (kg)" pair found in the sheet.
// Returns null when no single max fits them all.
export function inferMax(pairs, step = 2.5) {
  if (!pairs.length) return null;
  const fits = [];
  for (let m = 40; m <= 400; m += 0.25) if (pairs.every(({percent, kg}) => kgFor(m, percent, step) === kg)) fits.push(m);
  if (!fits.length) return null;
  const nice = fits.filter(m => m % step === 0);
  const mid = (fits[0] + fits.at(-1)) / 2;
  return {value: nice.length ? nice.reduce((a, b) => Math.abs(b - mid) < Math.abs(a - mid) ? b : a) : mid, min: fits[0], max: fits.at(-1), pairs: pairs.length};
}
