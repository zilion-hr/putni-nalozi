import { calculateTravelOrder, round2, type TravelCalcInput } from "./croatian-rules";
import {
  calculateForeignPerDiem,
  type ForeignPerDiemCountry,
  getForeignCountryByCode,
} from "./foreign-per-diems";
import type { CompanySettings, TravelOrderCalculation } from "./types";

export interface OrderCalculation extends TravelOrderCalculation {
  /** Postavljeno samo za inozemne naloge. */
  foreignCountry?: ForeignPerDiemCountry;
}

/**
 * Obračun naloga koji poštuje državu odredišta: za RH vrijede tuzemne dnevnice,
 * za inozemstvo stopa iz kataloga (preračunata u EUR). Isto pravilo primjenjuju
 * i API rute za spremanje naloga.
 */
export function calculateOrder(
  input: TravelCalcInput & { country_code?: string },
  settings: CompanySettings
): OrderCalculation {
  const calc = calculateTravelOrder(input, settings);
  const code = (input.country_code || "HR").trim().toUpperCase();
  const country = code === "HR" ? undefined : getForeignCountryByCode(code);
  if (!country) return calc;

  const foreign = calculateForeignPerDiem({
    countryCode: code,
    departureAt: input.departure_at,
    returnAt: input.return_at,
    oneMealDays: input.one_meal_days,
    twoMealsDays: input.two_meals_days,
    domesticPerDiemEur: settings.per_diem_full,
  });
  const rate = foreign.exchangeRateToEur;
  const totalAmountEur = round2(
    foreign.totalNetEur + calc.mileageTotalEur + calc.expensesTotalEur
  );
  return {
    ...calc,
    foreignCountry: country,
    perDiem: {
      ...calc.perDiem,
      eligibleForPerDiem: true,
      rawFullCount: foreign.foreignFullCount,
      rawHalfCount: foreign.foreignHalfCount,
      grossPerDiemEur: round2(foreign.grossForeignAmount * rate + foreign.grossDomesticEur),
      oneMealDeductionEur: round2(foreign.oneMealDeductionForeign * rate),
      twoMealsDeductionEur: round2(foreign.twoMealsDeductionForeign * rate),
      netPerDiemEur: foreign.totalNetEur,
    },
    totalAmountEur,
    balanceDueEur: round2(totalAmountEur - (Number(input.advance_payment_eur) || 0)),
  };
}

/** Npr. "1 × 30€ + 1 × 15€" ili "2 × 70 EUR + 1 × 35 EUR" za inozemstvo. */
export function perDiemBreakdown(
  calc: OrderCalculation,
  settings: CompanySettings
): string {
  const { rawFullCount, rawHalfCount } = calc.perDiem;
  if (!calc.foreignCountry) {
    return `${rawFullCount} × ${settings.per_diem_full}€ + ${rawHalfCount} × ${settings.per_diem_half}€`;
  }
  const { dailyRate, currency } = calc.foreignCountry;
  return `${rawFullCount} × ${dailyRate} ${currency} + ${rawHalfCount} × ${dailyRate / 2} ${currency}`;
}
