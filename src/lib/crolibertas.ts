import type {
  CrolibertasAccount,
  CrolibertasAccountStatus,
  CrolibertasBillingMode,
  CrolibertasComplianceIssue,
  CrolibertasDataBundle,
  CrolibertasDetectionMethod,
  CrolibertasDeviceStatus,
  CrolibertasDeviceType,
  CrolibertasEmissionClass,
  CrolibertasEncDevice,
  CrolibertasEnrollment,
  CrolibertasEnrollmentStatus,
  CrolibertasLaneStatus,
  CrolibertasOperator,
  CrolibertasPaymentChannel,
  CrolibertasPaymentModel,
  CrolibertasTransaction,
  CrolibertasTxType,
  CrolibertasVehicleCategory,
  CrolibertasVehicleCompliance,
  Vehicle,
} from "./types";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function pad2Date(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateHr(isoDate: string): string {
  if (!isoDate || !isoDate.trim()) return "—";
  const raw = isoDate.trim();
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(raw);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const check = new Date(year, month - 1, day);
    if (
      year >= 1900 &&
      year <= 2100 &&
      check.getFullYear() === year &&
      check.getMonth() === month - 1 &&
      check.getDate() === day
    ) {
      return `${pad2Date(day)}.${pad2Date(month)}.${year}`;
    }
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${pad2Date(d.getDate())}.${pad2Date(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function formatCardExpiryHr(ym: string): string {
  const raw = String(ym || "").trim();
  if (!raw) return "—";
  const ymMatch = /^(\d{4})-(\d{2})$/.exec(raw);
  if (ymMatch) {
    return `${ymMatch[2]}.${ymMatch[1]}`;
  }
  const slashMatch = /^(\d{1,2})\s*[./-]\s*(\d{2}|\d{4})$/.exec(raw);
  if (slashMatch) {
    const mm = pad2Date(Number(slashMatch[1]));
    const yyyy =
      slashMatch[2].length === 2 ? `20${slashMatch[2]}` : slashMatch[2];
    return `${mm}.${yyyy}`;
  }
  return raw;
}

function escapeCsvCell(value: string): string {
  let str = String(value ?? "");
  if (/^[=+\-@]/.test(str) && !/^-\d+([.,]\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (
    str.includes(";") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CROLIBERTAS_LAUNCH_DATE = "2027-03-01";
export const CROLIBERTAS_STATUTORY_PENALTY_EUR = 120;
export const HAC_TOPUP_IBAN = "HR1523400091502010330";
export const HAC_TOPUP_RECIPIENT =
  "Hrvatske autoceste d.o.o., Ulica Stjepana Širole 4, 10000 Zagreb";
export const CROLIBERTAS_LAW_REF = "Zakon o naplati cestarine (NN 156/2025)";
export const CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT = 21.74;
export const CROLIBERTAS_WINTER_DISCOUNT_PCT = 33.48;

export interface VehicleCategoryMeta {
  code: CrolibertasVehicleCategory;
  label: string;
  shortLabel: string;
  multiplier: number;
  requiresEnc: boolean;
  maxWeightHintKg: number;
}

export const VEHICLE_CATEGORY_META: Record<
  CrolibertasVehicleCategory,
  VehicleCategoryMeta
> = {
  IA: {
    code: "IA",
    label: "IA — Motocikli, motorni tricikli i četverocikli",
    shortLabel: "IA (Motocikl)",
    multiplier: 0.6,
    requiresEnc: false,
    maxWeightHintKg: 600,
  },
  I: {
    code: "I",
    label: "I — Osobna i laka vozila (≤ 3,5 t, visina ≤ 1,9 m)",
    shortLabel: "I (Osobno ≤ 3,5 t)",
    multiplier: 1.0,
    requiresEnc: false,
    maxWeightHintKg: 3500,
  },
  II: {
    code: "II",
    label: "II — Kombi / laka vozila s prikolicom (≤ 3,5 t, > 1,9 m)",
    shortLabel: "II (Kombi / prikolica)",
    multiplier: 1.55,
    requiresEnc: false,
    maxWeightHintKg: 3500,
  },
  III: {
    code: "III",
    label: "III — Teretna vozila i autobusi (> 3,5 t, 2–3 osovine)",
    shortLabel: "III (Teretno > 3,5 t)",
    multiplier: 2.3,
    requiresEnc: true,
    maxWeightHintKg: 18000,
  },
  IV: {
    code: "IV",
    label: "IV — Teška teretna vozila (> 3,5 t, ≥ 4 osovine)",
    shortLabel: "IV (Teško ≥ 4 osovine)",
    multiplier: 3.45,
    requiresEnc: true,
    maxWeightHintKg: 40000,
  },
};

export interface EmissionClassMeta {
  code: CrolibertasEmissionClass;
  label: string;
  heavyExtraDiscountPct: number;
}

export const EMISSION_CLASS_META: Record<
  CrolibertasEmissionClass,
  EmissionClassMeta
> = {
  EURO_0_IV: {
    code: "EURO_0_IV",
    label: "EURO 0–IV (bez dodatnog popusta)",
    heavyExtraDiscountPct: 0,
  },
  EURO_V_EEV: {
    code: "EURO_V_EEV",
    label: "EURO V / EEV (+3% za III/IV)",
    heavyExtraDiscountPct: 3,
  },
  EURO_VI: {
    code: "EURO_VI",
    label: "EURO VI (+7% za III/IV)",
    heavyExtraDiscountPct: 7,
  },
  EV_ZERO: {
    code: "EV_ZERO",
    label: "Električno / Nulta emisija (+7% za III/IV)",
    heavyExtraDiscountPct: 7,
  },
};

export const OPERATOR_LABELS: Record<CrolibertasOperator, string> = {
  CROLIBERTAS_UNIFIED: "Crolibertas (HAC + Bina-Istra + AZM)",
  HAC: "HAC (Hrvatske autoceste)",
  BINA_ISTRA: "Bina-Istra (A8/A9)",
  AZM: "AZM (Zagreb–Macelj A2)",
  EETS: "EETS / EENC europska naplata",
};

export const PAYMENT_MODEL_LABELS: Record<CrolibertasPaymentModel, string> = {
  PREPAID: "Prepaid (kupnja kredita)",
  POSTPAID_CARD: "Postpaid (platna / uslužna kartica)",
  POSTPAID_INVOICE: "Postpaid ugovor / R1 račun",
  EETS: "EETS europski obračun",
};

export const ACCOUNT_STATUS_LABELS: Record<CrolibertasAccountStatus, string> = {
  AKTIVAN: "Aktivan",
  BLOKIRAN: "Blokiran",
  ISTEKLA_KARTICA: "Istekla kartica",
  NEAKTIVAN: "Neaktivan",
};

export const DEVICE_TYPE_LABELS: Record<CrolibertasDeviceType, string> = {
  HAC_ENC: "HAC ENC (DSRC 5,8 GHz)",
  CROLIBERTAS_OBU: "Crolibertas ESNC OBU",
  BINA_ISTRA_ENC: "Bina-Istra ENC",
  AZM_ENC: "AZM ENC",
  EETS_OBU: "EETS / EENC OBU",
};

export const DEVICE_STATUS_LABELS: Record<CrolibertasDeviceStatus, string> = {
  AKTIVAN: "Aktivan (vezan)",
  SLOBODAN: "Slobodan / pričuvni",
  NEISPRAVAN: "Neispravan",
  IZGUBLJEN: "Izgubljen / ukraden",
  ODJAVLJEN: "Odjavljen",
};

export const ENROLLMENT_STATUS_LABELS: Record<
  CrolibertasEnrollmentStatus,
  string
> = {
  UKLJUCENO: "Uključeno u ESNC",
  CEKA_POTVRDU: "Čeka potvrdu",
  ISTEKLO_PLACANJE: "Odjavljeno (plaćanje)",
  ODJAVLJENO: "Odjavljeno",
};

export const BILLING_MODE_LABELS: Record<CrolibertasBillingMode, string> = {
  ENC: "ENC uređaj (DSRC)",
  ALPR: "Registarska pločica (ALPR)",
};

export const TX_TYPE_LABELS: Record<CrolibertasTxType, string> = {
  NADOPLATA: "Kupnja kredita",
  PROLAZ: "Prolaz autocestom",
  PENAL: "Zakonski penal",
  KOREKCIJA: "Korekcija salda",
};

export const DETECTION_METHOD_LABELS: Record<
  CrolibertasDetectionMethod,
  string
> = {
  ENC_DSRC: "ENC DSRC 5,8 GHz",
  ALPR_KAMERA: "ALPR kamera (tablica)",
  ALPR_FALLBACK: "ALPR zamjensko očitanje",
  KUPNJA_KREDITA: "Uplata / kupnja kredita",
  NADZOR: "Mobilni nadzor cestarine",
};

export const TOPUP_CHANNEL_LABELS: Record<CrolibertasPaymentChannel, string> = {
  KARTICA: "Bankovna kartica (online)",
  VIRMAN_IBAN: "IBAN virman (HUB-3)",
  BON_SMS: "ENC bon / SMS",
  KEKS_AIRCASH: "KEKS Pay / Aircash",
  GOTOVINA_URED: "Gotovina (prodajni ured)",
  AUTO_NADOPLATA: "Automatska nadoplata",
  PREPAID: "Prepaid kredit",
  POSTPAID: "Postpaid terećenje",
  "": "—",
};

export const LANE_STATUS_LABELS: Record<CrolibertasLaneStatus, string> = {
  ZELENA_TRAKA: "Zelena traka (slobodan prolaz)",
  ZUTA_TRAKA: "Žuta traka (brzo uključenje)",
  ZABRANJEN_ULAZ: "Rizik kazne / odjavljeno",
};

export interface CrolibertasRoutePreset {
  id: string;
  label: string;
  origin: string;
  destination: string;
  highway: string;
  entryPoint: string;
  exitPoint: string;
  distanceKm: number;
  baseCat1TollEur: number;
  operator: CrolibertasOperator;
}

export const CROLIBERTAS_ROUTE_PRESETS: CrolibertasRoutePreset[] = [
  {
    id: "a1-zg-st",
    label: "A1: Zagreb (Lučko) → Split (Dugopolje)",
    origin: "Zagreb",
    destination: "Split",
    highway: "A1",
    entryPoint: "Zagreb (Lučko)",
    exitPoint: "Split (Dugopolje)",
    distanceKm: 410,
    baseCat1TollEur: 24.0,
    operator: "HAC",
  },
  {
    id: "a1-a6-zg-ri",
    label: "A1/A6: Zagreb (Lučko) → Rijeka (Kikovica)",
    origin: "Zagreb",
    destination: "Rijeka",
    highway: "A1/A6",
    entryPoint: "Zagreb (Lučko)",
    exitPoint: "Rijeka (Kikovica)",
    distanceKm: 165,
    baseCat1TollEur: 9.3,
    operator: "HAC",
  },
  {
    id: "a3-a5-zg-os",
    label: "A3/A5: Zagreb (Ivanja Reka) → Osijek",
    origin: "Zagreb",
    destination: "Osijek",
    highway: "A3/A5",
    entryPoint: "Zagreb (Ivanja Reka)",
    exitPoint: "Čvor Osijek",
    distanceKm: 282,
    baseCat1TollEur: 16.2,
    operator: "HAC",
  },
  {
    id: "bina-zg-pu",
    label: "A1/A6/A8/A9: Zagreb → Pula (Tunel Učka, jedinstveno)",
    origin: "Zagreb",
    destination: "Pula",
    highway: "A1/A6/A8/A9",
    entryPoint: "Zagreb (Lučko)",
    exitPoint: "Pula (Istarski ipsilon)",
    distanceKm: 268,
    baseCat1TollEur: 18.5,
    operator: "CROLIBERTAS_UNIFIED",
  },
  {
    id: "bina-ri-pu",
    label: "A8/A9: Rijeka (Matulji) → Tunel Učka → Pula (Bina-Istra)",
    origin: "Rijeka",
    destination: "Pula",
    highway: "A8/A9",
    entryPoint: "Matulji (Tunel Učka)",
    exitPoint: "Pula",
    distanceKm: 102,
    baseCat1TollEur: 9.2,
    operator: "BINA_ISTRA",
  },
  {
    id: "azm-zg-mc",
    label: "A2: Zagreb (Zaprešić) → Macelj (AZM)",
    origin: "Zagreb",
    destination: "Krapina",
    highway: "A2",
    entryPoint: "Zaprešić (A2)",
    exitPoint: "Trakošćan / Macelj",
    distanceKm: 60,
    baseCat1TollEur: 7.4,
    operator: "AZM",
  },
  {
    id: "a4-zg-vz",
    label: "A4: Zagreb (Sv. Helena) → Varaždin",
    origin: "Zagreb",
    destination: "Varaždin",
    highway: "A4",
    entryPoint: "Sveta Helena",
    exitPoint: "Varaždin",
    distanceKm: 86,
    baseCat1TollEur: 3.7,
    operator: "HAC",
  },
  {
    id: "a1-zg-zd",
    label: "A1: Zagreb (Lučko) → Zadar Istok",
    origin: "Zagreb",
    destination: "Zadar",
    highway: "A1",
    entryPoint: "Zagreb (Lučko)",
    exitPoint: "Zadar Istok",
    distanceKm: 286,
    baseCat1TollEur: 16.0,
    operator: "HAC",
  },
  {
    id: "a1-zg-du",
    label: "A1/D8: Zagreb → Ploče / Dubrovnik",
    origin: "Zagreb",
    destination: "Dubrovnik",
    highway: "A1/D8",
    entryPoint: "Zagreb (Lučko)",
    exitPoint: "Čarapine / Ploče",
    distanceKm: 602,
    baseCat1TollEur: 30.6,
    operator: "HAC",
  },
];

export function normalizeLicensePlate(plate: string): string {
  return (plate || "")
    .trim()
    .toUpperCase()
    .replace(/[–—\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function validateLicensePlate(
  plate: string,
  country = "HR"
): { valid: boolean; normalized: string; reason?: string } {
  const normalized = normalizeLicensePlate(plate);
  if (!normalized || normalized.length < 4 || normalized.length > 12) {
    return {
      valid: false,
      normalized,
      reason:
        "Registarska oznaka mora imati između 4 i 12 znakova (npr. ZG-4582-HR).",
    };
  }

  const countryCode = (country || "HR").trim().toUpperCase();
  if (countryCode === "HR") {
    const standardHr =
      /^[A-ZČĆŽŠĐ]{2}-\d{3,4}-[A-Z0-9ČĆŽŠĐ]{1,3}$/.test(normalized) ||
      /^[A-ZČĆŽŠĐ]{2}-[A-Z0-9ČĆŽŠĐ]{3,7}$/.test(normalized);
    if (!standardHr) {
      return {
        valid: false,
        normalized,
        reason:
          "HR registarska oznaka mora biti u formatu npr. ZG-4582-HR ili ZG-123-A.",
      };
    }
  } else {
    if (!/^[A-Z0-9ČĆŽŠĐ-]{4,12}$/.test(normalized)) {
      return {
        valid: false,
        normalized,
        reason: "Neispravan format strane registarske oznake.",
      };
    }
  }

  return { valid: true, normalized };
}

export function validateEncSerial(serial: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = (serial || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!/^[A-Z0-9-]{8,24}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason:
        "Serijski broj ENC uređaja mora sadržavati 8 do 24 alfanumerička znaka (npr. 420018472910).",
    };
  }
  return { valid: true, normalized };
}

export function formatHub3Reference(accountOrSerial: string): string {
  const digits = (accountOrSerial || "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.slice(0, 12);
}

export function getCardExpiryStatus(
  cardExpiry: string,
  referenceDate: Date = new Date()
): {
  status: "OK" | "EXPIRING_SOON" | "EXPIRED" | "NONE";
  daysRemaining: number | null;
} {
  const raw = (cardExpiry || "").trim();
  if (!raw) return { status: "NONE", daysRemaining: null };

  let year = 0;
  let month = 0;

  const isoMatch = /^(\d{4})-(\d{2})$/.exec(raw);
  const slashMatch = /^(\d{2})\/(\d{2,4})$/.exec(raw);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
  } else if (slashMatch) {
    month = Number(slashMatch[1]);
    const rawYear = slashMatch[2];
    year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
  } else {
    return { status: "NONE", daysRemaining: null };
  }

  if (month < 1 || month > 12 || year < 2000) {
    return { status: "NONE", daysRemaining: null };
  }

  // Last millisecond of expiry month
  const expiryEnd = new Date(year, month, 0, 23, 59, 59, 999);
  const diffMs = expiryEnd.getTime() - referenceDate.getTime();
  const daysRemaining = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMs < 0) {
    return { status: "EXPIRED", daysRemaining };
  }
  if (daysRemaining <= 60) {
    return { status: "EXPIRING_SOON", daysRemaining };
  }
  return { status: "OK", daysRemaining };
}

export function inferOperatorFromHighways(
  highways: string[]
): CrolibertasOperator {
  const tokens = (highways || []).flatMap((h) =>
    String(h || "")
      .toUpperCase()
      .split(/[/,\s-]+/)
      .filter(Boolean)
  );

  let hasHac = false;
  let hasBina = false;
  let hasAzm = false;

  for (const t of tokens) {
    if (t === "A8" || t === "A9") hasBina = true;
    else if (t === "A2") hasAzm = true;
    else if (/^A(1|3|4|5|6|7|10|11)$/.test(t)) hasHac = true;
  }

  const count = Number(hasHac) + Number(hasBina) + Number(hasAzm);
  if (count > 1) return "CROLIBERTAS_UNIFIED";
  if (hasBina) return "BINA_ISTRA";
  if (hasAzm) return "AZM";
  return "HAC";
}

export interface CrolibertasTollCalcInput {
  baseCat1TollEur: number;
  vehicleCategory: CrolibertasVehicleCategory;
  billingMode: CrolibertasBillingMode;
  accountDiscountPct?: number;
  emissionClass?: CrolibertasEmissionClass;
  roundTrip?: boolean;
  applyWinterDiscount?: boolean;
}

export interface CrolibertasTollCalcResult {
  baseCat1Eur: number;
  categoryMultiplier: number;
  grossTollEur: number;
  effectiveDiscountPct: number;
  discountAmountEur: number;
  netTollEur: number;
}

export function calculateCrolibertasToll(
  input: CrolibertasTollCalcInput
): CrolibertasTollCalcResult {
  const baseCat1Eur = round2(Math.max(0, Number(input.baseCat1TollEur) || 0));
  const meta =
    VEHICLE_CATEGORY_META[input.vehicleCategory] || VEHICLE_CATEGORY_META.I;
  const categoryMultiplier = meta.multiplier;
  const tripFactor = input.roundTrip ? 2 : 1;
  const grossTollEur = round2(baseCat1Eur * categoryMultiplier * tripFactor);

  let effectiveDiscountPct = 0;
  if (input.billingMode === "ENC") {
    const baseDiscount = Math.max(
      0,
      Number(input.accountDiscountPct ?? CROLIBERTAS_DEFAULT_ENC_DISCOUNT_PCT)
    );
    const isHeavy =
      input.vehicleCategory === "III" || input.vehicleCategory === "IV";
    if (isHeavy) {
      const emissionExtra =
        EMISSION_CLASS_META[input.emissionClass || "EURO_0_IV"]
          ?.heavyExtraDiscountPct ?? 0;
      effectiveDiscountPct = round2(Math.min(50, baseDiscount + emissionExtra));
    } else if (input.applyWinterDiscount) {
      effectiveDiscountPct = round2(
        Math.min(50, Math.max(baseDiscount, CROLIBERTAS_WINTER_DISCOUNT_PCT))
      );
    } else {
      effectiveDiscountPct = round2(Math.min(50, baseDiscount));
    }
  }

  const discountAmountEur = round2(
    grossTollEur * (effectiveDiscountPct / 100)
  );
  const netTollEur = round2(Math.max(0, grossTollEur - discountAmountEur));

  return {
    baseCat1Eur,
    categoryMultiplier,
    grossTollEur,
    effectiveDiscountPct,
    discountAmountEur,
    netTollEur,
  };
}

export function isHeavyCategory(
  category?: CrolibertasVehicleCategory,
  maxWeightKg?: number
): boolean {
  if (category === "III" || category === "IV") return true;
  if (typeof maxWeightKg === "number" && maxWeightKg > 3500) return true;
  return false;
}

export function evaluateVehicleCompliance(
  params: {
    vehicle: Vehicle | null;
    enrollment: CrolibertasEnrollment | null;
    encDevice: CrolibertasEncDevice | null;
    account: CrolibertasAccount | null;
  },
  referenceDate: Date = new Date()
): CrolibertasVehicleCompliance {
  const { vehicle, enrollment, encDevice, account } = params;
  const issues: CrolibertasComplianceIssue[] = [];
  const licensePlate = normalizeLicensePlate(
    vehicle?.license_plate || enrollment?.license_plate || ""
  );
  const key = vehicle
    ? `veh-${vehicle.id}`
    : enrollment
    ? `enr-${enrollment.id}`
    : `unknown-${licensePlate}`;

  const heavy = isHeavyCategory(
    enrollment?.vehicle_category || encDevice?.vehicle_category,
    enrollment?.max_weight_kg
  );

  if (!enrollment) {
    issues.push({
      severity: heavy ? "error" : "warning",
      code: "UNENROLLED_VEHICLE",
      message: heavy
        ? "Teško vozilo nije uključeno u Crolibertas (ESNC) sustav — vožnja autocestom je zabranjena bez ENC-a."
        : "Vozilo nije prijavljeno u Crolibertas (ESNC) sustav. Prije prolaska prijavite registracijsku tablicu ili povežite ENC uređaj kako biste izbjegli žutu traku i penal od 120 €.",
      actionHint: "ENROLL",
    });

    return {
      key,
      vehicle,
      enrollment: null,
      encDevice,
      account,
      licensePlate,
      laneStatus: heavy ? "ZABRANJEN_ULAZ" : "ZUTA_TRAKA",
      readyForEsnc: false,
      issues,
    };
  }

  // 1. Enrollment status
  if (enrollment.esnc_status !== "UKLJUCENO") {
    issues.push({
      severity: "error",
      code: "ENROLLMENT_INACTIVE",
      message: `Prijava u ESNC nije aktivna (status: ${
        ENROLLMENT_STATUS_LABELS[enrollment.esnc_status] ||
        enrollment.esnc_status
      }). Vožnja nosi rizik zakonskog penala od ${CROLIBERTAS_STATUTORY_PENALTY_EUR} €.`,
      actionHint: "FIX_ENROLLMENT",
    });
  }

  // 2. Enrollment validity date (e.g. rental vehicle)
  if (enrollment.valid_until) {
    const todayStr = referenceDate.toISOString().slice(0, 10);
    if (enrollment.valid_until < todayStr) {
      issues.push({
        severity: "error",
        code: "ENROLLMENT_EXPIRED",
        message: `Prijava za vozilo istekla je dana ${formatDateHr(
          enrollment.valid_until
        )}.`,
        actionHint: "FIX_ENROLLMENT",
      });
    }
  }

  // 3. Plate match between vehicle and enrollment
  if (
    vehicle &&
    normalizeLicensePlate(vehicle.license_plate) !==
      normalizeLicensePlate(enrollment.license_plate)
  ) {
    issues.push({
      severity: "error",
      code: "PLATE_MISMATCH",
      message: `Tablica u ESNC prijavi (${enrollment.license_plate}) ne odgovara tablici vozila (${vehicle.license_plate}).`,
      actionHint: "SYNC_PLATE",
    });
  }

  // 4. Heavy vehicle requires ENC (Article 14-16)
  if (heavy && enrollment.billing_mode !== "ENC") {
    issues.push({
      severity: "error",
      code: "HEAVY_VEHICLE_REQUIRES_ENC",
      message:
        "Za vozila teža od 3,5 t (skupina III/IV) ENC uređaj je zakonski obvezan — ALPR naplata nije dopuštena.",
      actionHint: "FIX_ENROLLMENT",
    });
  }

  // 5. ENC device checks when billing mode is ENC
  if (enrollment.billing_mode === "ENC") {
    if (!encDevice) {
      issues.push({
        severity: "error",
        code: "ENC_DEVICE_MISSING",
        message:
          "Odabran je ENC način naplate, ali nije povezan niti jedan ENC uređaj.",
        actionHint: "FIX_ENC",
      });
    } else {
      if (encDevice.status !== "AKTIVAN") {
        issues.push({
          severity: "error",
          code: "ENC_DEVICE_INVALID",
          message: `Povezani ENC uređaj (${encDevice.serial_number}) ima status "${
            DEVICE_STATUS_LABELS[encDevice.status] || encDevice.status
          }".`,
          actionHint: "FIX_ENC",
        });
      }
      if (
        normalizeLicensePlate(encDevice.bound_license_plate) !==
        normalizeLicensePlate(enrollment.license_plate)
      ) {
        issues.push({
          severity: "error",
          code: "PLATE_MISMATCH",
          message: `ENC uređaj ${encDevice.serial_number} vezan je uz tablicu "${
            encDevice.bound_license_plate || "—"
          }", što ne odgovara tablici vozila (${
            enrollment.license_plate
          }). Prema čl. 19. zabranjeno je prebacivanje ENC-a bez prijave promjene.`,
          actionHint: "SYNC_PLATE",
        });
      }
      if (encDevice.esnc_migrated === 0) {
        issues.push({
          severity: "warning",
          code: "ENC_NOT_MIGRATED",
          message: `ENC uređaj ${encDevice.serial_number} još nije potvrđen za Crolibertas ESNC prijelaz.`,
          actionHint: "FIX_ENC",
        });
      }
      if (encDevice.windshield_mounted === 0) {
        issues.push({
          severity: "info",
          code: "ENC_NOT_MOUNTED",
          message:
            "ENC uređaj nije označen kao montiran na unutarnju stranu vjetrobranskog stakla.",
          actionHint: "FIX_ENC",
        });
      }
    }
  }

  // 6. Payment account & card / balance checks (Article 17)
  if (!account) {
    issues.push({
      severity: "error",
      code: "NO_PAYMENT_ACCOUNT",
      message:
        "Vozilo nema povezano valjano sredstvo plaćanja — prema čl. 17. smatra se odjavljenim iz ESNC-a.",
      actionHint: "FIX_ACCOUNT",
    });
  } else {
    if (account.status !== "AKTIVAN") {
      issues.push({
        severity: "error",
        code: "ACCOUNT_BLOCKED",
        message: `Račun "${account.name}" ima status "${
          ACCOUNT_STATUS_LABELS[account.status] || account.status
        }".`,
        actionHint: "FIX_ACCOUNT",
      });
    }

    if (account.payment_model === "POSTPAID_CARD") {
      const cardStatus = getCardExpiryStatus(
        account.card_expiry,
        referenceDate
      );
      if (cardStatus.status === "EXPIRED") {
        issues.push({
          severity: "error",
          code: "CARD_EXPIRED",
          message: `Platna kartica (${account.card_brand || "Kartica"} •••• ${
            account.card_last4 || "????"
          }) je istekla (${formatCardExpiryHr(
            account.card_expiry
          )}). Prema čl. 17. vozilo je automatski odjavljeno iz sustava!`,
          actionHint: "UPDATE_CARD",
        });
      } else if (cardStatus.status === "EXPIRING_SOON") {
        issues.push({
          severity: "warning",
          code: "CARD_EXPIRING_SOON",
          message: `Platna kartica (${account.card_brand || "Kartica"} •••• ${
            account.card_last4 || "????"
          }) istječe uskoro (${formatCardExpiryHr(account.card_expiry)}, za ${
            cardStatus.daysRemaining
          } dana). Ažurirajte karticu prije isteka.`,
          actionHint: "UPDATE_CARD",
        });
      }
    }

    if (account.payment_model === "PREPAID") {
      if (account.balance_eur <= 0) {
        issues.push({
          severity: "error",
          code: "ZERO_PREPAID_BALANCE",
          message: `Prepaid račun "${account.name}" nema raspoloživog kredita (${account.balance_eur.toFixed(
            2
          )} €). Kupite kredit prije ulaska na autocestu.`,
          actionHint: "TOPUP",
        });
      } else if (account.balance_eur <= account.low_balance_threshold_eur) {
        issues.push({
          severity: "warning",
          code: "LOW_PREPAID_BALANCE",
          message: `Nizak kredit na prepaid računu "${
            account.name
          }": preostalo ${account.balance_eur.toFixed(
            2
          )} € (prag upozorenja ${account.low_balance_threshold_eur.toFixed(
            2
          )} €).`,
          actionHint: "TOPUP",
        });
      }
    }
  }

  // 7. Documentation verification (Article 20 & 53)
  if (enrollment.docs_verified === 0) {
    issues.push({
      severity: "warning",
      code: "DOCS_NOT_VERIFIED",
      message:
        "Dokumentacija vozila (prometna dozvola / tehnički podaci) nije označena kao provjerena (čl. 20. i 53. — kazna za pravne osobe 1.000–1.900 €).",
      actionHint: "VERIFY_DOCS",
    });
  }

  const hasError = issues.some((i) => i.severity === "error");
  const laneStatus: CrolibertasLaneStatus = hasError
    ? "ZABRANJEN_ULAZ"
    : "ZELENA_TRAKA";

  return {
    key,
    vehicle,
    enrollment,
    encDevice,
    account,
    licensePlate,
    laneStatus,
    readyForEsnc: !hasError,
    issues,
  };
}

export interface FleetComplianceSummary {
  totalEvaluated: number;
  greenCount: number;
  yellowCount: number;
  blockedCount: number;
  readinessPct: number;
  errorCount: number;
  warningCount: number;
  totalPrepaidBalanceEur: number;
  activeEncCount: number;
  freeEncCount: number;
  items: CrolibertasVehicleCompliance[];
}

export function evaluateFleetCompliance(
  vehicles: Vehicle[],
  data: CrolibertasDataBundle,
  referenceDate: Date = new Date()
): FleetComplianceSummary {
  const accountById = new Map<number, CrolibertasAccount>();
  for (const a of data.accounts) accountById.set(a.id, a);

  const encById = new Map<number, CrolibertasEncDevice>();
  const encByVehicleId = new Map<number, CrolibertasEncDevice>();
  for (const d of data.encDevices) {
    encById.set(d.id, d);
    if (d.vehicle_id != null && !encByVehicleId.has(d.vehicle_id)) {
      encByVehicleId.set(d.vehicle_id, d);
    }
  }

  const activeVehicles = vehicles.filter((v) => v.active === 1);
  const enrollmentByVehicleId = new Map<number, CrolibertasEnrollment>();
  const externalEnrollments: CrolibertasEnrollment[] = [];

  for (const enr of data.enrollments) {
    if (
      enr.vehicle_id != null &&
      activeVehicles.some((v) => v.id === enr.vehicle_id)
    ) {
      if (!enrollmentByVehicleId.has(enr.vehicle_id)) {
        enrollmentByVehicleId.set(enr.vehicle_id, enr);
      }
    } else if (enr.vehicle_id == null) {
      externalEnrollments.push(enr);
    }
  }

  const items: CrolibertasVehicleCompliance[] = [];

  for (const v of activeVehicles) {
    const enr = enrollmentByVehicleId.get(v.id) || null;
    const enc =
      enr?.enc_device_id != null
        ? encById.get(enr.enc_device_id) || null
        : encByVehicleId.get(v.id) || null;
    const acc =
      enr?.account_id != null
        ? accountById.get(enr.account_id) || null
        : enc?.account_id != null
        ? accountById.get(enc.account_id) || null
        : null;

    items.push(
      evaluateVehicleCompliance(
        { vehicle: v, enrollment: enr, encDevice: enc, account: acc },
        referenceDate
      )
    );
  }

  for (const enr of externalEnrollments) {
    const enc =
      enr.enc_device_id != null ? encById.get(enr.enc_device_id) || null : null;
    const acc =
      enr.account_id != null ? accountById.get(enr.account_id) || null : null;
    items.push(
      evaluateVehicleCompliance(
        { vehicle: null, enrollment: enr, encDevice: enc, account: acc },
        referenceDate
      )
    );
  }

  const greenCount = items.filter(
    (i) => i.laneStatus === "ZELENA_TRAKA"
  ).length;
  const yellowCount = items.filter(
    (i) => i.laneStatus === "ZUTA_TRAKA"
  ).length;
  const blockedCount = items.filter(
    (i) => i.laneStatus === "ZABRANJEN_ULAZ"
  ).length;
  const totalEvaluated = items.length;
  const readinessPct =
    totalEvaluated > 0 ? Math.round((greenCount / totalEvaluated) * 100) : 100;

  let errorCount = 0;
  let warningCount = 0;
  for (const item of items) {
    for (const iss of item.issues) {
      if (iss.severity === "error") errorCount++;
      else if (iss.severity === "warning") warningCount++;
    }
  }

  const totalPrepaidBalanceEur = round2(
    data.accounts
      .filter((a) => a.payment_model === "PREPAID")
      .reduce((sum, a) => sum + (Number(a.balance_eur) || 0), 0)
  );
  const activeEncCount = data.encDevices.filter(
    (d) => d.status === "AKTIVAN"
  ).length;
  const freeEncCount = data.encDevices.filter(
    (d) => d.status === "SLOBODAN"
  ).length;

  return {
    totalEvaluated,
    greenCount,
    yellowCount,
    blockedCount,
    readinessPct,
    errorCount,
    warningCount,
    totalPrepaidBalanceEur,
    activeEncCount,
    freeEncCount,
    items,
  };
}

function formatCsvNumber(val: number): string {
  return round2(Number(val) || 0)
    .toFixed(2)
    .replace(".", ",");
}

export function exportCrolibertasTransactionsToCsv(
  transactions: CrolibertasTransaction[]
): string {
  const headers = [
    "Datum",
    "Vrsta transakcije",
    "Registarska oznaka",
    "Račun",
    "ENC uređaj",
    "Upravitelj",
    "Autocesta",
    "Ulaz",
    "Izlaz",
    "Udaljenost (km)",
    "Kategorija",
    "Način očitanja",
    "Kanal plaćanja",
    "Bruto (EUR)",
    "Popust (%)",
    "Neto (EUR)",
    "Saldo nakon (EUR)",
    "Putni nalog",
    "Poziv / Referenca",
    "Opis",
  ];

  const rows = transactions.map((tx) => {
    const cells = [
      formatDateHr(tx.tx_date),
      TX_TYPE_LABELS[tx.tx_type] || tx.tx_type,
      tx.license_plate || "",
      tx.account_name || "",
      tx.enc_serial_number || "",
      OPERATOR_LABELS[tx.operator] || tx.operator,
      tx.highway || "",
      tx.entry_point || "",
      tx.exit_point || "",
      formatCsvNumber(tx.distance_km),
      tx.vehicle_category || "",
      DETECTION_METHOD_LABELS[tx.detection_method] || tx.detection_method,
      TOPUP_CHANNEL_LABELS[tx.payment_channel] || tx.payment_channel || "",
      formatCsvNumber(tx.gross_amount_eur),
      formatCsvNumber(tx.discount_pct),
      formatCsvNumber(tx.amount_eur),
      tx.balance_after_eur != null ? formatCsvNumber(tx.balance_after_eur) : "",
      tx.travel_order_number || "",
      tx.reference_number || "",
      tx.description || "",
    ];
    return cells.map((c) => escapeCsvCell(String(c))).join(";");
  });

  const headerLine = headers.map(escapeCsvCell).join(";");
  return "\uFEFF" + [headerLine, ...rows].join("\r\n");
}
