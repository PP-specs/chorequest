export function creditsToMoneyMinor(
  credits: number,
  rateCredits: number,
  rateMoneyMinor: number
): number {
  if (rateCredits <= 0 || rateMoneyMinor <= 0) return 0;
  return Math.round((credits * rateMoneyMinor) / rateCredits);
}

export function formatMoneyMinor(
  minorAmount: number,
  currencySymbol: string
): string {
  const sign = minorAmount < 0 ? "-" : "";
  const abs = Math.abs(minorAmount);
  const major = abs / 100;
  const formatted = Number.isInteger(major) ? String(major) : major.toFixed(2);
  return `${sign}${currencySymbol}${formatted}`;
}
