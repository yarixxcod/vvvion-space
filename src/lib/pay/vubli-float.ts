/** Floating price of a Vubli. Pure and repeatable: closed hours never change, so
 * every process and every request gets the same number for the same hour. */
export const FLOAT_MAX = 0.055;
/** Keeps a quiet day with a couple of purchases from swinging the rate. */
const CALM = 5_000;
const NORM_DAYS = 14;
export const FLOAT_HOURS = 24 * (NORM_DAYS + 1);

export type HourlySpend = ReadonlyMap<number, number>;
export const hourOf = (ms: number) => Math.floor(ms / 3_600_000);

function sum(spend: HourlySpend, from: number, to: number): number {
  let total = 0;
  for (let hour = from; hour < to; hour += 1) total += spend.get(hour) ?? 0;
  return total;
}

/** Vubli per ruble ×1000 during `hour`. More spending makes a Vubli dearer, so a ruble buys fewer. */
export function floatRate(spend: HourlySpend, hour: number): { perRubX1000: number; spent24h: number; usual24h: number } {
  const spent24h = sum(spend, hour - 24, hour);
  const usual24h = sum(spend, hour - FLOAT_HOURS, hour - 24) / NORM_DAYS;
  const swing = FLOAT_MAX * Math.tanh(Math.log((spent24h + CALM) / (usual24h + CALM)));
  // Steps of a tenth of a Vubli: the packages stay round and a purchase or two does not move the price.
  return { perRubX1000: Math.round(100 * (1 - swing)) * 100, spent24h, usual24h: Math.round(usual24h) };
}

export const floatVersion = (hour: number) => `f2-${hour}`;
