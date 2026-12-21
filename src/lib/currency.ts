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

/**
 * Computes the extra whole credits needed to round a kid's total credit balance
 * UP to the next whole currency unit (e.g. whole rupee) whenever the exact
 * converted value has a decimal fraction. Uses exact integer math.
 */
export function computeRoundUpToWholeMajor(
  totalCredits: number,
  rateCredits: number,
  rateMoneyMinor: number
): {
  bonusCredits: number;
  roundedCredits: number;
  targetMajor: number;
  targetMinor: number;
} {
  if (
    !Number.isInteger(totalCredits) ||
    totalCredits <= 0 ||
    rateCredits <= 0 ||
    rateMoneyMinor <= 0
  ) {
    return {
      bonusCredits: 0,
      roundedCredits: Math.max(0, totalCredits),
      targetMajor: 0,
      targetMinor: 0,
    };
  }

  const numerator = totalCredits * rateMoneyMinor;
  const denom = rateCredits * 100;
  const remainder = numerator % denom;

  if (remainder === 0) {
    const exactMajor = numerator / denom;
    return {
      bonusCredits: 0,
      roundedCredits: totalCredits,
      targetMajor: exactMajor,
      targetMinor: exactMajor * 100,
    };
  }

  const targetMajor = Math.floor((numerator + denom - 1) / denom);
  const targetMinor = targetMajor * 100;
  const roundedCredits = Math.floor(
    (targetMinor * rateCredits + rateMoneyMinor - 1) / rateMoneyMinor
  );
  const bonusCredits = Math.max(0, roundedCredits - totalCredits);

  return {
    bonusCredits,
    roundedCredits: totalCredits + bonusCredits,
    targetMajor,
    targetMinor,
  };
}
