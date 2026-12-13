export type OrderStatus = "NACRT" | "ODOBREN" | "OBRACUNAT" | "ISPLACEN";

export type TransportType =
  | "PRIVATNO_VOZILO"
  | "SLUZBENO_VOZILO"
  | "JAVNI_PRIJEVOZ";

export type ExpenseCategory =
  | "CESTARINA"
  | "PARKING"
  | "SMJESTAJ"
  | "JAVNI_PRIJEVOZ"
  | "GORIVO"
  | "OSTALO";

export type VehicleOwnership = "SLUZBENO" | "PRIVATNO";

export type LocoStatus = "EVIDENTIRANO" | "ISPLACENO";

export type UserRole = "global_admin" | "company_admin" | "user";

export interface UserPermissions {
  canManageTravelOrders: boolean;
  canApproveTravelOrders: boolean;
  canManageLoco: boolean;
  canManageCrolibertas: boolean;
  canManageMasterData: boolean;
  canViewAnalytics: boolean;
  canManageJoppd: boolean;
  canBackupRestore: boolean;
}

export const ALL_PERMISSIONS: UserPermissions = {
  canManageTravelOrders: true,
  canApproveTravelOrders: true,
  canManageLoco: true,
  canManageCrolibertas: true,
  canManageMasterData: true,
  canViewAnalytics: true,
  canManageJoppd: true,
  canBackupRestore: true,
};

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  canManageTravelOrders: true,
  canApproveTravelOrders: false,
  canManageLoco: true,
  canManageCrolibertas: true,
  canManageMasterData: false,
  canViewAnalytics: true,
  canManageJoppd: false,
  canBackupRestore: false,
};

export interface Company {
  id: number;
  name: string;
  oib: string;
  address: string;
  city: string;
  iban: string;
  director_name: string;
  order_prefix: string;
  per_diem_full: number;
  per_diem_half: number;
  mileage_rate: number;
  min_distance_km: number;
  meal_deduction_one_pct: number;
  meal_deduction_two_pct: number;
  active: number;
  created_at: string;
  employee_count?: number;
  user_count?: number;
  order_count?: number;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  company_id: number | null;
  company_name?: string | null;
  permissions: UserPermissions;
  active: number;
  created_at: string;
}

export interface AuthSession {
  user: User;
  activeCompanyId: number;
  activeCompany: Company;
  companies?: Company[];
}

export interface CompanySettings {
  id: number;
  company_id?: number;
  name: string;
  oib: string;
  address: string;
  city: string;
  iban: string;
  director_name: string;
  order_prefix: string;
  per_diem_full: number;
  per_diem_half: number;
  mileage_rate: number;
  min_distance_km: number;
  meal_deduction_one_pct: number;
  meal_deduction_two_pct: number;
}

export interface Employee {
  id: number;
  company_id?: number;
  full_name: string;
  oib: string;
  job_title: string;
  address: string;
  active: number;
  created_at: string;
}

export interface Vehicle {
  id: number;
  company_id?: number;
  ownership_type: VehicleOwnership;
  make_model: string;
  license_plate: string;
  employee_id: number | null;
  employee_name?: string | null;
  current_odometer: number;
  active: number;
  created_at: string;
}

export interface TravelExpense {
  id?: number;
  travel_order_id?: number;
  category: ExpenseCategory;
  description: string;
  receipt_number: string;
  expense_date: string;
  amount_eur: number;
}

export interface TravelOrder {
  id: number;
  company_id?: number;
  country_code?: string;
  order_number: string;
  year: number;
  seq_number: number;
  status: OrderStatus;
  issue_date: string;
  employee_id: number;
  employee_name?: string;
  employee_oib?: string;
  employee_job_title?: string;
  employee_address?: string;
  purpose: string;
  origin: string;
  destination: string;
  distance_km: number;
  departure_at: string;
  return_at: string;
  transport_type: TransportType;
  vehicle_id: number | null;
  vehicle_make_model?: string | null;
  vehicle_license_plate?: string | null;
  odometer_start: number;
  odometer_end: number;
  total_km: number;
  one_meal_days: number;
  two_meals_days: number;
  advance_payment_eur: number;
  trip_report: string;
  per_diem_total_eur: number;
  mileage_total_eur: number;
  expenses_total_eur: number;
  total_amount_eur: number;
  balance_due_eur: number;
  approved_by: string;
  created_at: string;
  updated_at: string;
  expenses?: TravelExpense[];
}

export interface LocoTrip {
  id: number;
  company_id?: number;
  trip_date: string;
  employee_id: number;
  employee_name?: string;
  employee_oib?: string;
  vehicle_id: number | null;
  vehicle_make_model?: string | null;
  vehicle_license_plate?: string | null;
  origin: string;
  destination: string;
  purpose: string;
  odometer_start: number;
  odometer_end: number;
  distance_km: number;
  rate_eur: number;
  amount_eur: number;
  status: LocoStatus;
  created_at: string;
}

export interface CompanyBackupData {
  company: Company;
  settings: CompanySettings;
  employees: Employee[];
  vehicles: Vehicle[];
  travelOrders: TravelOrder[];
  locoTrips: LocoTrip[];
  users?: Array<Omit<User, "id"> & { id?: number }>;
  crolibertasAccounts?: CrolibertasAccount[];
  crolibertasEncDevices?: CrolibertasEncDevice[];
  crolibertasEnrollments?: CrolibertasEnrollment[];
  crolibertasTransactions?: CrolibertasTransaction[];
}

export interface BackupPayload {
  version: string;
  exportedAt: string;
  exportedBy: string;
  scope: "company" | "all";
  companyData?: CompanyBackupData;
  allCompaniesData?: CompanyBackupData[];
  globalUsers?: User[];
}

export interface LegalWarning {
  severity: "warning" | "info" | "error";
  code: string;
  message: string;
}

export interface PerDiemBreakdown {
  totalHours: number;
  fullDaysCount: number;
  remainderHours: number;
  remainderType: "FULL" | "HALF" | "NONE";
  rawFullCount: number;
  rawHalfCount: number;
  grossPerDiemEur: number;
  oneMealDeductionEur: number;
  twoMealsDeductionEur: number;
  netPerDiemEur: number;
  eligibleForPerDiem: boolean;
}

export interface TravelOrderCalculation {
  perDiem: PerDiemBreakdown;
  totalKm: number;
  mileageTotalEur: number;
  expensesTotalEur: number;
  totalAmountEur: number;
  balanceDueEur: number;
  warnings: LegalWarning[];
}

// --- Crolibertas (ESNC - Zakon o naplati cestarine, NN 156/2025) ---

export type CrolibertasOperator =
  | "CROLIBERTAS_UNIFIED"
  | "HAC"
  | "BINA_ISTRA"
  | "AZM"
  | "EETS";

export type CrolibertasPaymentModel =
  | "PREPAID"
  | "POSTPAID_CARD"
  | "POSTPAID_INVOICE"
  | "EETS";

export type CrolibertasAccountStatus =
  | "AKTIVAN"
  | "BLOKIRAN"
  | "ISTEKLA_KARTICA"
  | "NEAKTIVAN";

export type CrolibertasVehicleCategory = "IA" | "I" | "II" | "III" | "IV";

export type CrolibertasEmissionClass =
  | "EURO_0_IV"
  | "EURO_V_EEV"
  | "EURO_VI"
  | "EV_ZERO";

export type CrolibertasBillingMode = "ENC" | "ALPR";

export type CrolibertasDeviceType =
  | "HAC_ENC"
  | "CROLIBERTAS_OBU"
  | "BINA_ISTRA_ENC"
  | "AZM_ENC"
  | "EETS_OBU";

export type CrolibertasDeviceStatus =
  | "AKTIVAN"
  | "SLOBODAN"
  | "NEISPRAVAN"
  | "IZGUBLJEN"
  | "ODJAVLJEN";

export type CrolibertasEnrollmentStatus =
  | "UKLJUCENO"
  | "CEKA_POTVRDU"
  | "ISTEKLO_PLACANJE"
  | "ODJAVLJENO";

export type CrolibertasTxType =
  | "NADOPLATA"
  | "PROLAZ"
  | "PENAL"
  | "KOREKCIJA";

export type CrolibertasDetectionMethod =
  | "ENC_DSRC"
  | "ALPR_KAMERA"
  | "ALPR_FALLBACK"
  | "KUPNJA_KREDITA"
  | "NADZOR";

export type CrolibertasPaymentChannel =
  | "KARTICA"
  | "VIRMAN_IBAN"
  | "BON_SMS"
  | "KEKS_AIRCASH"
  | "GOTOVINA_URED"
  | "AUTO_NADOPLATA"
  | "PREPAID"
  | "POSTPAID"
  | "";

export type CrolibertasLaneStatus =
  | "ZELENA_TRAKA"
  | "ZUTA_TRAKA"
  | "ZABRANJEN_ULAZ";

export interface CrolibertasAccount {
  id: number;
  company_id?: number;
  name: string;
  account_number: string;
  operator: CrolibertasOperator;
  payment_model: CrolibertasPaymentModel;
  balance_eur: number;
  low_balance_threshold_eur: number;
  card_brand: string;
  card_last4: string;
  card_expiry: string;
  discount_pct: number;
  auto_topup_enabled: number;
  auto_topup_amount_eur: number;
  status: CrolibertasAccountStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface CrolibertasEncDevice {
  id: number;
  company_id?: number;
  serial_number: string;
  barcode: string;
  device_type: CrolibertasDeviceType;
  vehicle_category: CrolibertasVehicleCategory;
  emission_class: CrolibertasEmissionClass;
  account_id: number | null;
  account_name?: string | null;
  vehicle_id: number | null;
  vehicle_make_model?: string | null;
  vehicle_license_plate?: string | null;
  bound_license_plate: string;
  plate_country: string;
  windshield_mounted: number;
  esnc_migrated: number;
  status: CrolibertasDeviceStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface CrolibertasEnrollment {
  id: number;
  company_id?: number;
  vehicle_id: number | null;
  vehicle_make_model?: string | null;
  vehicle_license_plate?: string | null;
  license_plate: string;
  plate_country: string;
  vehicle_category: CrolibertasVehicleCategory;
  emission_class: CrolibertasEmissionClass;
  max_weight_kg: number;
  billing_mode: CrolibertasBillingMode;
  enc_device_id: number | null;
  enc_serial_number?: string | null;
  account_id: number | null;
  account_name?: string | null;
  esnc_status: CrolibertasEnrollmentStatus;
  enrolled_at: string;
  valid_until: string;
  docs_verified: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface CrolibertasTransaction {
  id: number;
  company_id?: number;
  tx_type: CrolibertasTxType;
  tx_date: string;
  account_id: number | null;
  account_name?: string | null;
  enrollment_id: number | null;
  enc_device_id: number | null;
  enc_serial_number?: string | null;
  vehicle_id: number | null;
  vehicle_make_model?: string | null;
  travel_order_id: number | null;
  travel_order_number?: string | null;
  license_plate: string;
  operator: CrolibertasOperator;
  highway: string;
  entry_point: string;
  exit_point: string;
  distance_km: number;
  vehicle_category: CrolibertasVehicleCategory;
  detection_method: CrolibertasDetectionMethod;
  payment_channel: CrolibertasPaymentChannel;
  gross_amount_eur: number;
  discount_pct: number;
  amount_eur: number;
  balance_after_eur: number | null;
  reference_number: string;
  description: string;
  created_at: string;
}

export interface CrolibertasComplianceIssue {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  actionHint?: string;
}

export interface CrolibertasVehicleCompliance {
  key: string;
  vehicle: Vehicle | null;
  enrollment: CrolibertasEnrollment | null;
  encDevice: CrolibertasEncDevice | null;
  account: CrolibertasAccount | null;
  licensePlate: string;
  laneStatus: CrolibertasLaneStatus;
  readyForEsnc: boolean;
  issues: CrolibertasComplianceIssue[];
}

export interface CrolibertasDataBundle {
  accounts: CrolibertasAccount[];
  encDevices: CrolibertasEncDevice[];
  enrollments: CrolibertasEnrollment[];
  transactions: CrolibertasTransaction[];
}
