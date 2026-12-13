// Words for clicks per 1,000 followers, the figure the database computes
// from settled pay-per-click hires. Pure: no framework imports.

export type ClickRate = {
  clicks: number;
  hires: number;
  followers: number;
  // Tenths of a click per 1,000 followers (140 means 14.0); null until
  // there are enough hires.
  rateTenths: number | null;
};

// Mirror the database function's thresholds (migration for clicks per 1,000).
export const CLICK_RATE_MIN_HIRES = 3;
export const CLICK_RATE_MIN_FOLLOWERS = 1000;

const number = new Intl.NumberFormat("en-NG");

export function clickRateText(rate: ClickRate): string {
  if (rate.rateTenths === null) {
    return rate.hires < CLICK_RATE_MIN_HIRES
      ? "Not enough hires yet"
      : "Not enough followers yet";
  }
  const whole = Math.trunc(rate.rateTenths / 10);
  const tenth = rate.rateTenths % 10;
  return `${number.format(whole)}.${tenth} clicks per 1,000 followers`;
}

/** The figure with its name, for places with no heading of their own. */
export function clickRateNamed(rate: ClickRate, name: string): string {
  if (rate.rateTenths === null) {
    return `${name}: ${clickRateText(rate).toLowerCase()}`;
  }
  const whole = Math.trunc(rate.rateTenths / 10);
  return `${name}: ${number.format(whole)}.${rate.rateTenths % 10}`;
}

export function clickRateLabel(rate: ClickRate): string {
  if (rate.rateTenths === null) return clickRateText(rate);
  return `${clickRateText(rate)} across hires`;
}

export function clickRateNote(rate: ClickRate): string {
  const hires = `${number.format(rate.hires)} settled pay-per-click ${
    rate.hires === 1 ? "hire" : "hires"
  }`;
  if (rate.rateTenths === null) {
    if (rate.hires < CLICK_RATE_MIN_HIRES) {
      return `From ${hires}. At least ${CLICK_RATE_MIN_HIRES} are needed.`;
    }
    return `From ${hires}. Needs at least ${number.format(CLICK_RATE_MIN_FOLLOWERS)} verified followers.`;
  }
  return `From ${hires}, on ${number.format(rate.followers)} verified followers.`;
}
