import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const nodeRequire =
  typeof require === "function" ? require : createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (
        ...params: unknown[]
      ) => { lastInsertRowid: number | bigint; changes: number };
      get: (...params: unknown[]) => Record<string, unknown> | undefined;
      all: (...params: unknown[]) => Record<string, unknown>[];
    };
  };
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeLicensePlate(plate: string): string {
  return (plate || "")
    .trim()
    .toUpperCase()
    .replace(/[–—\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

import { buildDemoDataset } from "./demo-dataset";
import type {
  AuthSession,
  BackupPayload,
  Company,
  CompanyBackupData,
  CompanySettings,
  CrolibertasAccount,
  CrolibertasAccountStatus,
  CrolibertasBillingMode,
  CrolibertasDataBundle,
  CrolibertasDetectionMethod,
  CrolibertasDeviceStatus,
  CrolibertasDeviceType,
  CrolibertasEmissionClass,
  CrolibertasEncDevice,
  CrolibertasEnrollment,
  CrolibertasEnrollmentStatus,
  CrolibertasOperator,
  CrolibertasPaymentChannel,
  CrolibertasPaymentModel,
  CrolibertasTransaction,
  CrolibertasTxType,
  CrolibertasVehicleCategory,
  Employee,
  LocoTrip,
  TravelExpense,
  TravelOrder,
  User,
  UserPermissions,
  UserRole,
  Vehicle,
} from "./types";

const SESSION_COOKIE_NAME = "pn_session";
const SESSION_MAX_AGE_MS = 604800 * 1000;
const ALLOWED_TOKEN_KEYS = new Set(["userId", "activeCompanyId", "iat"]);

const PROJECT_ROOT = fs.existsSync(
  path.join(process.cwd(), "putni-nalozi", "package.json")
)
  ? path.join(process.cwd(), "putni-nalozi")
  : process.cwd();
const DATA_DIR = path.join(PROJECT_ROOT, "data");
const DB_PATH =
  process.env.PUTNI_NALOZI_DB_PATH || path.join(DATA_DIR, "putni_nalozi.db");

const globalForSecret = globalThis as unknown as {
  __putniNaloziSessionSecret?: string;
};

function getSessionSecret(): string {
  const envSecret =
    process.env.AUTH_SECRET || process.env.PUTNI_NALOZI_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (globalForSecret.__putniNaloziSessionSecret) {
    return globalForSecret.__putniNaloziSessionSecret;
  }
  const secretFile = path.join(DATA_DIR, ".session_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf8").trim();
      if (existing.length >= 32) {
        globalForSecret.__putniNaloziSessionSecret = existing;
        return existing;
      }
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { encoding: "utf8", mode: 0o600 });
    globalForSecret.__putniNaloziSessionSecret = generated;
    return generated;
  } catch {
    const fallback = crypto.randomBytes(32).toString("hex");
    globalForSecret.__putniNaloziSessionSecret = fallback;
    return fallback;
  }
}

const ALL_PERMISSIONS: UserPermissions = {
  canManageTravelOrders: true,
  canApproveTravelOrders: true,
  canManageLoco: true,
  canManageCrolibertas: true,
  canManageMasterData: true,
  canViewAnalytics: true,
  canManageJoppd: true,
  canBackupRestore: true,
};

const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  canManageTravelOrders: true,
  canApproveTravelOrders: false,
  canManageLoco: true,
  canManageCrolibertas: true,
  canManageMasterData: false,
  canViewAnalytics: true,
  canManageJoppd: false,
  canBackupRestore: false,
};

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  try {
    if (typeof password !== "string" || typeof storedHash !== "string") {
      return false;
    }
    const parts = storedHash.split(":");
    if (parts.length !== 2) return false;
    const [salt, key] = parts;
    if (!salt || !key || !/^[0-9a-f]+$/i.test(key)) return false;
    const hashBuffer = crypto.scryptSync(password, salt, 64);
    const keyBuffer = Buffer.from(key, "hex");
    if (hashBuffer.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(hashBuffer, keyBuffer);
  } catch {
    return false;
  }
}

function verifySessionToken(
  token: string
): { userId: number; activeCompanyId: number; iat: number } | null {
  try {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (!encoded || !signature) return null;
    if (
      !/^[A-Za-z0-9_-]+$/.test(encoded) ||
      !/^[A-Za-z0-9_-]+$/.test(signature)
    ) {
      return null;
    }
    const expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(encoded)
      .digest("base64url");
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    for (const key of Object.keys(parsed)) {
      if (!ALLOWED_TOKEN_KEYS.has(key)) return null;
    }
    const userId = parsed.userId;
    const activeCompanyId = parsed.activeCompanyId;
    const iat = parsed.iat;
    if (
      typeof userId !== "number" ||
      !Number.isInteger(userId) ||
      userId <= 0
    ) {
      return null;
    }
    if (
      typeof activeCompanyId !== "number" ||
      !Number.isInteger(activeCompanyId) ||
      activeCompanyId <= 0
    ) {
      return null;
    }
    if (typeof iat !== "number" || !Number.isFinite(iat)) {
      return null;
    }
    const ageMs = Date.now() - iat;
    if (ageMs < -60_000 || ageMs > SESSION_MAX_AGE_MS) {
      return null;
    }
    return { userId, activeCompanyId, iat };
  } catch {
    return null;
  }
}

function extractTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  const cookies = cookieHeader.split(";");
  for (const part of cookies) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === SESSION_COOKIE_NAME) {
      const value = rest.join("=").trim();
      if (value) {
        try {
          return decodeURIComponent(value);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function normalizePermissions(
  role: UserRole,
  rawPermissions?: Partial<UserPermissions> | string | null
): UserPermissions {
  if (role === "global_admin" || role === "company_admin") {
    return { ...ALL_PERMISSIONS };
  }
  let parsed: Partial<UserPermissions> = {};
  if (typeof rawPermissions === "string" && rawPermissions.trim()) {
    try {
      parsed = JSON.parse(rawPermissions) as Partial<UserPermissions>;
    } catch {
      parsed = {};
    }
  } else if (rawPermissions && typeof rawPermissions === "object") {
    parsed = rawPermissions;
  }

  return {
    canManageTravelOrders: Boolean(
      parsed.canManageTravelOrders ??
        DEFAULT_USER_PERMISSIONS.canManageTravelOrders
    ),
    canApproveTravelOrders: Boolean(
      parsed.canApproveTravelOrders ??
        DEFAULT_USER_PERMISSIONS.canApproveTravelOrders
    ),
    canManageLoco: Boolean(
      parsed.canManageLoco ?? DEFAULT_USER_PERMISSIONS.canManageLoco
    ),
    canManageCrolibertas: Boolean(
      parsed.canManageCrolibertas ??
        DEFAULT_USER_PERMISSIONS.canManageCrolibertas
    ),
    canManageMasterData: Boolean(
      parsed.canManageMasterData ?? DEFAULT_USER_PERMISSIONS.canManageMasterData
    ),
    canViewAnalytics: Boolean(
      parsed.canViewAnalytics ?? DEFAULT_USER_PERMISSIONS.canViewAnalytics
    ),
    canManageJoppd: Boolean(
      parsed.canManageJoppd ?? DEFAULT_USER_PERMISSIONS.canManageJoppd
    ),
    canBackupRestore: Boolean(
      parsed.canBackupRestore ?? DEFAULT_USER_PERMISSIONS.canBackupRestore
    ),
  };
}

type SqliteDb = InstanceType<typeof DatabaseSync>;

function toPlain<T>(row: unknown): T {
  if (!row || typeof row !== "object") return row as T;
  return { ...(row as Record<string, unknown>) } as T;
}

function toPlainList<T>(rows: unknown[]): T[] {
  return rows.map((r) => toPlain<T>(r));
}

const SCHEMA_VERSION = 4;

const globalForDb = globalThis as unknown as {
  __putniNaloziDb?: SqliteDb;
  __putniNaloziSchemaVersion?: number;
};

export function getDb(): SqliteDb {
  if (
    globalForDb.__putniNaloziDb &&
    globalForDb.__putniNaloziSchemaVersion === SCHEMA_VERSION
  ) {
    return globalForDb.__putniNaloziDb;
  }

  let db: SqliteDb | undefined = globalForDb.__putniNaloziDb;
  if (!db) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const dbDir = path.dirname(DB_PATH);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
      db = new DatabaseSync(DB_PATH);
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA foreign_keys = ON;");
    } catch {
      db = new DatabaseSync(":memory:");
      db.exec("PRAGMA foreign_keys = ON;");
    }
  }

  initSchema(db);
  seedIfEmpty(db);

  globalForDb.__putniNaloziDb = db;
  globalForDb.__putniNaloziSchemaVersion = SCHEMA_VERSION;
  return db;
}

function hasColumn(db: SqliteDb, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  return cols.some((c) => c.name === column);
}

function ensureColumn(
  db: SqliteDb,
  table: string,
  column: string,
  definition: string
) {
  if (!hasColumn(db, table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(db: SqliteDb) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      oib TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      iban TEXT NOT NULL DEFAULT '',
      director_name TEXT NOT NULL DEFAULT '',
      order_prefix TEXT NOT NULL DEFAULT 'PN',
      per_diem_full REAL NOT NULL DEFAULT 30.0,
      per_diem_half REAL NOT NULL DEFAULT 15.0,
      mileage_rate REAL NOT NULL DEFAULT 0.5,
      min_distance_km REAL NOT NULL DEFAULT 30,
      meal_deduction_one_pct REAL NOT NULL DEFAULT 30,
      meal_deduction_two_pct REAL NOT NULL DEFAULT 60,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('global_admin', 'company_admin', 'user')),
      company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
      permissions TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS company_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL UNIQUE DEFAULT 1,
      name TEXT NOT NULL,
      oib TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      iban TEXT NOT NULL DEFAULT '',
      director_name TEXT NOT NULL,
      order_prefix TEXT NOT NULL DEFAULT 'PN',
      per_diem_full REAL NOT NULL DEFAULT 30.0,
      per_diem_half REAL NOT NULL DEFAULT 15.0,
      mileage_rate REAL NOT NULL DEFAULT 0.5,
      min_distance_km REAL NOT NULL DEFAULT 30,
      meal_deduction_one_pct REAL NOT NULL DEFAULT 30,
      meal_deduction_two_pct REAL NOT NULL DEFAULT 60
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      full_name TEXT NOT NULL,
      oib TEXT NOT NULL,
      job_title TEXT NOT NULL,
      address TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      ownership_type TEXT NOT NULL CHECK (ownership_type IN ('SLUZBENO', 'PRIVATNO')),
      make_model TEXT NOT NULL,
      license_plate TEXT NOT NULL,
      employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
      current_odometer REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS travel_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      order_number TEXT NOT NULL,
      year INTEGER NOT NULL,
      seq_number INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'NACRT' CHECK (status IN ('NACRT', 'ODOBREN', 'OBRACUNAT', 'ISPLACEN')),
      issue_date TEXT NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      purpose TEXT NOT NULL,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      distance_km REAL NOT NULL DEFAULT 0,
      departure_at TEXT NOT NULL,
      return_at TEXT NOT NULL,
      transport_type TEXT NOT NULL CHECK (transport_type IN ('PRIVATNO_VOZILO', 'SLUZBENO_VOZILO', 'JAVNI_PRIJEVOZ')),
      vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
      odometer_start REAL NOT NULL DEFAULT 0,
      odometer_end REAL NOT NULL DEFAULT 0,
      total_km REAL NOT NULL DEFAULT 0,
      one_meal_days INTEGER NOT NULL DEFAULT 0,
      two_meals_days INTEGER NOT NULL DEFAULT 0,
      advance_payment_eur REAL NOT NULL DEFAULT 0,
      trip_report TEXT NOT NULL DEFAULT '',
      per_diem_total_eur REAL NOT NULL DEFAULT 0,
      mileage_total_eur REAL NOT NULL DEFAULT 0,
      expenses_total_eur REAL NOT NULL DEFAULT 0,
      total_amount_eur REAL NOT NULL DEFAULT 0,
      balance_due_eur REAL NOT NULL DEFAULT 0,
      approved_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS travel_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      travel_order_id INTEGER NOT NULL REFERENCES travel_orders(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('CESTARINA', 'PARKING', 'SMJESTAJ', 'JAVNI_PRIJEVOZ', 'GORIVO', 'OSTALO')),
      description TEXT NOT NULL DEFAULT '',
      receipt_number TEXT NOT NULL DEFAULT '',
      expense_date TEXT NOT NULL DEFAULT '',
      amount_eur REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS loco_trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      trip_date TEXT NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      purpose TEXT NOT NULL,
      odometer_start REAL NOT NULL DEFAULT 0,
      odometer_end REAL NOT NULL DEFAULT 0,
      distance_km REAL NOT NULL DEFAULT 0,
      rate_eur REAL NOT NULL DEFAULT 0.5,
      amount_eur REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'EVIDENTIRANO' CHECK (status IN ('EVIDENTIRANO', 'ISPLACENO')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS crolibertas_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      account_number TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL DEFAULT 'CROLIBERTAS_UNIFIED',
      payment_model TEXT NOT NULL DEFAULT 'PREPAID',
      balance_eur REAL NOT NULL DEFAULT 0,
      low_balance_threshold_eur REAL NOT NULL DEFAULT 30,
      card_brand TEXT NOT NULL DEFAULT '',
      card_last4 TEXT NOT NULL DEFAULT '',
      card_expiry TEXT NOT NULL DEFAULT '',
      discount_pct REAL NOT NULL DEFAULT 21.74,
      auto_topup_enabled INTEGER NOT NULL DEFAULT 0,
      auto_topup_amount_eur REAL NOT NULL DEFAULT 50,
      status TEXT NOT NULL DEFAULT 'AKTIVAN',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS crolibertas_enc_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      serial_number TEXT NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      device_type TEXT NOT NULL DEFAULT 'HAC_ENC',
      vehicle_category TEXT NOT NULL DEFAULT 'I',
      emission_class TEXT NOT NULL DEFAULT 'EURO_0_IV',
      account_id INTEGER REFERENCES crolibertas_accounts(id) ON DELETE SET NULL,
      vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
      bound_license_plate TEXT NOT NULL DEFAULT '',
      plate_country TEXT NOT NULL DEFAULT 'HR',
      windshield_mounted INTEGER NOT NULL DEFAULT 1,
      esnc_migrated INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'SLOBODAN',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(company_id, serial_number)
    );

    CREATE TABLE IF NOT EXISTS crolibertas_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
      license_plate TEXT NOT NULL,
      plate_country TEXT NOT NULL DEFAULT 'HR',
      vehicle_category TEXT NOT NULL DEFAULT 'I',
      emission_class TEXT NOT NULL DEFAULT 'EURO_0_IV',
      max_weight_kg INTEGER NOT NULL DEFAULT 3500,
      billing_mode TEXT NOT NULL DEFAULT 'ALPR',
      enc_device_id INTEGER REFERENCES crolibertas_enc_devices(id) ON DELETE SET NULL,
      account_id INTEGER REFERENCES crolibertas_accounts(id) ON DELETE SET NULL,
      esnc_status TEXT NOT NULL DEFAULT 'UKLJUCENO',
      enrolled_at TEXT NOT NULL DEFAULT (date('now')),
      valid_until TEXT NOT NULL DEFAULT '',
      docs_verified INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS crolibertas_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL DEFAULT 1,
      tx_type TEXT NOT NULL,
      tx_date TEXT NOT NULL,
      account_id INTEGER REFERENCES crolibertas_accounts(id) ON DELETE SET NULL,
      enrollment_id INTEGER REFERENCES crolibertas_enrollments(id) ON DELETE SET NULL,
      enc_device_id INTEGER REFERENCES crolibertas_enc_devices(id) ON DELETE SET NULL,
      vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
      travel_order_id INTEGER REFERENCES travel_orders(id) ON DELETE SET NULL,
      license_plate TEXT NOT NULL DEFAULT '',
      operator TEXT NOT NULL DEFAULT 'CROLIBERTAS_UNIFIED',
      highway TEXT NOT NULL DEFAULT '',
      entry_point TEXT NOT NULL DEFAULT '',
      exit_point TEXT NOT NULL DEFAULT '',
      distance_km REAL NOT NULL DEFAULT 0,
      vehicle_category TEXT NOT NULL DEFAULT 'I',
      detection_method TEXT NOT NULL DEFAULT 'ENC_DSRC',
      payment_channel TEXT NOT NULL DEFAULT '',
      gross_amount_eur REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      amount_eur REAL NOT NULL DEFAULT 0,
      balance_after_eur REAL,
      reference_number TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_cro_accounts_company ON crolibertas_accounts(company_id);
    CREATE INDEX IF NOT EXISTS idx_cro_enc_company ON crolibertas_enc_devices(company_id);
    CREATE INDEX IF NOT EXISTS idx_cro_enrollments_company ON crolibertas_enrollments(company_id);
    CREATE INDEX IF NOT EXISTS idx_cro_tx_company_date ON crolibertas_transactions(company_id, tx_date DESC);
  `);

  // Migrate existing tables if they were created before multi-tenancy
  const settingsTableSql = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='company_settings'"
    )
    .get() as { sql?: string } | undefined;

  if (
    settingsTableSql?.sql &&
    (settingsTableSql.sql.includes("CHECK (id = 1)") ||
      !hasColumn(db, "company_settings", "company_id"))
  ) {
    db.exec(`
      ALTER TABLE company_settings RENAME TO company_settings_old;
      CREATE TABLE company_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL UNIQUE DEFAULT 1,
        name TEXT NOT NULL,
        oib TEXT NOT NULL,
        address TEXT NOT NULL,
        city TEXT NOT NULL,
        iban TEXT NOT NULL DEFAULT '',
        director_name TEXT NOT NULL,
        order_prefix TEXT NOT NULL DEFAULT 'PN',
        per_diem_full REAL NOT NULL DEFAULT 30.0,
        per_diem_half REAL NOT NULL DEFAULT 15.0,
        mileage_rate REAL NOT NULL DEFAULT 0.5,
        min_distance_km REAL NOT NULL DEFAULT 30,
        meal_deduction_one_pct REAL NOT NULL DEFAULT 30,
        meal_deduction_two_pct REAL NOT NULL DEFAULT 60
      );
      INSERT INTO company_settings (
        id, company_id, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct
      )
      SELECT
        id, 1, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct
      FROM company_settings_old;
      DROP TABLE company_settings_old;
    `);
  }

  ensureColumn(db, "employees", "company_id", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "vehicles", "company_id", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "travel_orders", "company_id", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "travel_orders", "country_code", "TEXT NOT NULL DEFAULT 'HR'");
  ensureColumn(db, "loco_trips", "company_id", "INTEGER NOT NULL DEFAULT 1");

  // Migrate travel_orders if order_number had a global UNIQUE constraint instead of per-company
  const ordersTableSql = db
    .prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='travel_orders'"
    )
    .get() as { sql?: string } | undefined;

  if (
    ordersTableSql?.sql &&
    ordersTableSql.sql.includes("order_number TEXT NOT NULL UNIQUE")
  ) {
    db.exec("PRAGMA foreign_keys = OFF;");
    db.exec(`
      ALTER TABLE travel_orders RENAME TO travel_orders_old;
      CREATE TABLE travel_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL DEFAULT 1,
        order_number TEXT NOT NULL,
        year INTEGER NOT NULL,
        seq_number INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'NACRT' CHECK (status IN ('NACRT', 'ODOBREN', 'OBRACUNAT', 'ISPLACEN')),
        issue_date TEXT NOT NULL,
        employee_id INTEGER NOT NULL REFERENCES employees(id),
        purpose TEXT NOT NULL,
        origin TEXT NOT NULL,
        destination TEXT NOT NULL,
        distance_km REAL NOT NULL DEFAULT 0,
        departure_at TEXT NOT NULL,
        return_at TEXT NOT NULL,
        transport_type TEXT NOT NULL CHECK (transport_type IN ('PRIVATNO_VOZILO', 'SLUZBENO_VOZILO', 'JAVNI_PRIJEVOZ')),
        vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
        odometer_start REAL NOT NULL DEFAULT 0,
        odometer_end REAL NOT NULL DEFAULT 0,
        total_km REAL NOT NULL DEFAULT 0,
        one_meal_days INTEGER NOT NULL DEFAULT 0,
        two_meals_days INTEGER NOT NULL DEFAULT 0,
        advance_payment_eur REAL NOT NULL DEFAULT 0,
        trip_report TEXT NOT NULL DEFAULT '',
        per_diem_total_eur REAL NOT NULL DEFAULT 0,
        mileage_total_eur REAL NOT NULL DEFAULT 0,
        expenses_total_eur REAL NOT NULL DEFAULT 0,
        total_amount_eur REAL NOT NULL DEFAULT 0,
        balance_due_eur REAL NOT NULL DEFAULT 0,
        approved_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO travel_orders (
        id, company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, distance_km, departure_at, return_at,
        transport_type, vehicle_id, odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur, trip_report,
        per_diem_total_eur, mileage_total_eur, expenses_total_eur,
        total_amount_eur, balance_due_eur, approved_by, created_at, updated_at
      )
      SELECT
        id, company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, distance_km, departure_at, return_at,
        transport_type, vehicle_id, odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur, trip_report,
        per_diem_total_eur, mileage_total_eur, expenses_total_eur,
        total_amount_eur, balance_due_eur, approved_by, created_at, updated_at
      FROM travel_orders_old;
      DROP TABLE travel_orders_old;
    `);
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

const DEMO_TABLES = [
  "companies",
  "users",
  "company_settings",
  "employees",
  "vehicles",
  "travel_orders",
  "travel_expenses",
  "loco_trips",
  "crolibertas_accounts",
  "crolibertas_enc_devices",
  "crolibertas_enrollments",
  "crolibertas_transactions",
] as const;

function insertRows(db: SqliteDb, table: string, rows: object[]) {
  const columns = (
    db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  )
    .map((c) => c.name)
    .filter((name) => rows.length > 0 && name in rows[0]);
  if (columns.length === 0) return;
  const insert = db.prepare(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns
      .map(() => "?")
      .join(", ")})`
  );
  for (const row of rows as Array<Record<string, unknown>>) {
    insert.run(...columns.map((c) => row[c] ?? null));
  }
}

/** Puni potpuno praznu bazu demo tvrtkama. Bazu s podacima nikad ne dira. */
function seedDemoDatasetIfFresh(db: SqliteDb): boolean {
  const hasData = DEMO_TABLES.some(
    (table) => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined
  );
  if (hasData) return false;

  const demo = buildDemoDataset();
  db.exec("BEGIN");
  try {
    insertRows(db, "companies", demo.companies);
    insertRows(
      db,
      "company_settings",
      demo.companies.map((c) => ({ ...c, company_id: c.id }))
    );
    insertRows(
      db,
      "users",
      demo.users.map(({ password, permissions, ...user }) => ({
        ...user,
        password_hash: hashPassword(password),
        permissions: JSON.stringify(permissions),
      }))
    );
    insertRows(db, "employees", demo.employees);
    insertRows(db, "vehicles", demo.vehicles);
    insertRows(db, "travel_orders", demo.orders);
    insertRows(
      db,
      "travel_expenses",
      demo.orders.flatMap((o) => o.expenses || [])
    );
    insertRows(db, "loco_trips", demo.locoTrips);
    insertRows(db, "crolibertas_accounts", demo.crolibertasAccounts);
    insertRows(db, "crolibertas_enc_devices", demo.crolibertasEncDevices);
    insertRows(db, "crolibertas_enrollments", demo.crolibertasEnrollments);
    insertRows(db, "crolibertas_transactions", demo.crolibertasTransactions);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return true;
}

function seedIfEmpty(db: SqliteDb) {
  if (seedDemoDatasetIfFresh(db)) return;

  // Koraci niže dopunjuju baze nastale u starijim verzijama aplikacije.
  // 1. Seed Company 1 settings and data if company_settings is empty
  const existingSettings = db
    .prepare("SELECT COUNT(*) as cnt FROM company_settings")
    .get() as { cnt: number };

  if (existingSettings.cnt === 0) {
    db.prepare(`
      INSERT INTO company_settings (
        id, company_id, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct
      ) VALUES (
        1, 1, 'Adriatik Tehnologije d.o.o.', '12345678901', 'Radnička cesta 80', '10000 Zagreb',
        'HR1223400091100123456', 'Ivan Horvat', 'PN',
        30.0, 15.0, 0.5, 30, 30, 60
      )
    `).run();

    const emp1 = db
      .prepare(`
      INSERT INTO employees (company_id, full_name, oib, job_title, address)
      VALUES (1, 'Marko Kovačević', '23456789012', 'Voditelj projekata', 'Ilica 142, Zagreb')
    `)
      .run();

    const emp2 = db
      .prepare(`
      INSERT INTO employees (company_id, full_name, oib, job_title, address)
      VALUES (1, 'Ana Babić', '34567890123', 'Konzultantica za prodaju', 'Vukovarska 45, Zagreb')
    `)
      .run();

    const emp3 = db
      .prepare(`
      INSERT INTO employees (company_id, full_name, oib, job_title, address)
      VALUES (1, 'Luka Novak', '45678901234', 'Terenski inženjer', 'Savska cesta 90, Zagreb')
    `)
      .run();

    const veh1 = db
      .prepare(`
      INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer)
      VALUES (1, 'PRIVATNO', 'Škoda Octavia 2.0 TDI', 'ZG-4582-HR', ?, 84250)
    `)
      .run(Number(emp1.lastInsertRowid));

    const veh2 = db
      .prepare(`
      INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer)
      VALUES (1, 'SLUZBENO', 'Volkswagen Golf 8', 'ZG-9012-AB', NULL, 41600)
    `)
      .run();

    const veh3 = db
      .prepare(`
      INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer)
      VALUES (1, 'PRIVATNO', 'Renault Clio 1.5 dCi', 'ZG-1129-CD', ?, 62140)
    `)
      .run(Number(emp2.lastInsertRowid));

    const ord1 = db
      .prepare(`
      INSERT INTO travel_orders (
        company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, distance_km,
        departure_at, return_at, transport_type, vehicle_id,
        odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur,
        trip_report, per_diem_total_eur, mileage_total_eur,
        expenses_total_eur, total_amount_eur, balance_due_eur, approved_by
      ) VALUES (
        1, 'PN-2026-001', 2026, 1, 'OBRACUNAT', '2026-11-03', ?,
        'Implementacija ERP sustava i edukacija korisnika u luci Rijeka',
        'Zagreb', 'Rijeka', 165,
        '2026-11-04T07:30', '2026-11-05T18:00', 'PRIVATNO_VOZILO', ?,
        83920, 84250, 330,
        1, 0, 50.0,
        'Održana edukacija za 12 djelatnika i pušten modul skladišnog poslovanja u produkciju.',
        36.0, 165.0, 29.6, 230.6, 180.6, 'Ivan Horvat'
      )
    `)
      .run(Number(emp1.lastInsertRowid), Number(veh1.lastInsertRowid));

    db.prepare(`
      INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur)
      VALUES (?, 'CESTARINA', 'Autocesta A1/A6 Zagreb - Rijeka (povratno)', 'HAC-88219', '2026-11-04', 18.60)
    `).run(Number(ord1.lastInsertRowid));

    db.prepare(`
      INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur)
      VALUES (?, 'PARKING', 'Parking Delta Rijeka (2 dana)', 'RI-PAR-441', '2026-11-05', 11.00)
    `).run(Number(ord1.lastInsertRowid));

    db.prepare(`
      INSERT INTO travel_orders (
        company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, distance_km,
        departure_at, return_at, transport_type, vehicle_id,
        odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur,
        trip_report, per_diem_total_eur, mileage_total_eur,
        expenses_total_eur, total_amount_eur, balance_due_eur, approved_by
      ) VALUES (
        1, 'PN-2026-002', 2026, 2, 'ODOBREN', '2026-11-10', ?,
        'Sastanak s klijentom Dalmacija Projekt d.o.o. oko godišnjeg ugovora',
        'Zagreb', 'Split', 410,
        '2026-11-12T06:00', '2026-11-12T21:30', 'SLUZBENO_VOZILO', ?,
        41600, 0, 0,
        0, 0, 0,
        '',
        30.0, 0, 0, 30.0, 30.0, 'Ivan Horvat'
      )
    `).run(Number(emp3.lastInsertRowid), Number(veh2.lastInsertRowid));

    db.prepare(`
      INSERT INTO loco_trips (
        company_id, trip_date, employee_id, vehicle_id, origin, destination, purpose,
        odometer_start, odometer_end, distance_km, rate_eur, amount_eur, status
      ) VALUES (
        1, '2026-11-08', ?, ?, 'Radnička cesta 80', 'Novi Zagreb - Buzin',
        'Dostava ugovora i potpisivanje kod javnog bilježnika',
        62110, 62128, 18, 0.5, 9.0, 'EVIDENTIRANO'
      )
    `).run(Number(emp2.lastInsertRowid), Number(veh3.lastInsertRowid));

    db.prepare(`
      INSERT INTO loco_trips (
        company_id, trip_date, employee_id, vehicle_id, origin, destination, purpose,
        odometer_start, odometer_end, distance_km, rate_eur, amount_eur, status
      ) VALUES (
        1, '2026-11-11', ?, ?, 'Radnička cesta 80', 'Jankomir poslovna zona',
        'Preuzimanje računalne opreme kod dobavljača',
        62128, 62140, 12, 0.5, 6.0, 'EVIDENTIRANO'
      )
    `).run(Number(emp2.lastInsertRowid), Number(veh3.lastInsertRowid));
  }

  // 2. Ensure companies table has Company 1 & Company 2
  const companiesCount = db
    .prepare("SELECT COUNT(*) as cnt FROM companies")
    .get() as { cnt: number };

  if (companiesCount.cnt === 0) {
    const s1 = db
      .prepare("SELECT * FROM company_settings WHERE company_id = 1 OR id = 1")
      .get() as CompanySettings | undefined;

    db.prepare(`
      INSERT INTO companies (
        id, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct, active
      ) VALUES (
        1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1
      )
    `).run(
      s1?.name || "Adriatik Tehnologije d.o.o.",
      s1?.oib || "12345678901",
      s1?.address || "Radnička cesta 80",
      s1?.city || "10000 Zagreb",
      s1?.iban || "HR1223400091100123456",
      s1?.director_name || "Ivan Horvat",
      s1?.order_prefix || "PN",
      s1?.per_diem_full ?? 30.0,
      s1?.per_diem_half ?? 15.0,
      s1?.mileage_rate ?? 0.5,
      s1?.min_distance_km ?? 30,
      s1?.meal_deduction_one_pct ?? 30,
      s1?.meal_deduction_two_pct ?? 60
    );

    // Seed Company 2 for multi-tenant isolation & testing
    db.prepare(`
      INSERT INTO companies (
        id, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct, active
      ) VALUES (
        2, 'Slavonija Logistika d.o.o.', '98765432109', 'Europska avenija 24', '31000 Osijek',
        'HR9823600001102938475', 'Marija Jurić', 'SL',
        30.0, 15.0, 0.5, 30, 30, 60, 1
      )
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO company_settings (
        company_id, name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct
      ) VALUES (
        2, 'Slavonija Logistika d.o.o.', '98765432109', 'Europska avenija 24', '31000 Osijek',
        'HR9823600001102938475', 'Marija Jurić', 'SL',
        30.0, 15.0, 0.5, 30, 30, 60
      )
    `).run();

    // Seed sample data for Company 2 so Company 2 has isolated records immediately
    const c2Emp1 = db
      .prepare(`
      INSERT INTO employees (company_id, full_name, oib, job_title, address)
      VALUES (2, 'Josip Knežević', '56789012345', 'Voditelj distribucije', 'Strossmayerova 112, Osijek')
    `)
      .run();

    const c2Emp2 = db
      .prepare(`
      INSERT INTO employees (company_id, full_name, oib, job_title, address)
      VALUES (2, 'Ivana Radić', '67890123456', 'Referentica nabave', 'Vukovarska 18, Osijek')
    `)
      .run();

    const c2Veh1 = db
      .prepare(`
      INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer)
      VALUES (2, 'SLUZBENO', 'Škoda Superb 2.0 TDI', 'OS-7741-SL', ?, 51200)
    `)
      .run(Number(c2Emp1.lastInsertRowid));

    db.prepare(`
      INSERT INTO travel_orders (
        company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, distance_km,
        departure_at, return_at, transport_type, vehicle_id,
        odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur,
        trip_report, per_diem_total_eur, mileage_total_eur,
        expenses_total_eur, total_amount_eur, balance_due_eur, approved_by
      ) VALUES (
        2, 'SL-2026-001', 2026, 1, 'OBRACUNAT', '2026-11-06', ?,
        'Pregovori s logističkim partnerom u Zagrebu',
        'Osijek', 'Zagreb', 280,
        '2026-11-07T06:30', '2026-11-07T20:00', 'SLUZBENO_VOZILO', ?,
        50640, 51200, 560,
        0, 0, 0,
        'Uspješno dogovoreni uvjeti skladištenja i distribucije za Q1.',
        30.0, 0, 0, 30.0, 30.0, 'Marija Jurić'
      )
    `).run(Number(c2Emp1.lastInsertRowid), Number(c2Veh1.lastInsertRowid));

    db.prepare(`
      INSERT INTO loco_trips (
        company_id, trip_date, employee_id, vehicle_id, origin, destination, purpose,
        odometer_start, odometer_end, distance_km, rate_eur, amount_eur, status
      ) VALUES (
        2, '2026-11-09', ?, ?, 'Europska avenija 24', 'Industrijska zona Nemetin',
        'Kontrola carinskog skladišta',
        51200, 51216, 16, 0.5, 8.0, 'EVIDENTIRANO'
      )
    `).run(Number(c2Emp2.lastInsertRowid), Number(c2Veh1.lastInsertRowid));
  }

  // 3. Seed default demo accounts if users table is empty
  const usersCount = db
    .prepare("SELECT COUNT(*) as cnt FROM users")
    .get() as { cnt: number };

  if (usersCount.cnt === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (email, password_hash, full_name, role, company_id, permissions, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);

    insertUser.run(
      "admin@sustav.hr",
      hashPassword("admin123"),
      "Globalni Administrator",
      "global_admin",
      null,
      JSON.stringify(ALL_PERMISSIONS)
    );

    insertUser.run(
      "direktor@firma1.hr",
      hashPassword("firma123"),
      "Ivan Horvat (Direktor)",
      "company_admin",
      1,
      JSON.stringify(ALL_PERMISSIONS)
    );

    insertUser.run(
      "korisnik@firma1.hr",
      hashPassword("korisnik123"),
      "Marko Kovačević (Djelatnik)",
      "user",
      1,
      JSON.stringify(DEFAULT_USER_PERMISSIONS)
    );

    insertUser.run(
      "direktor@firma2.hr",
      hashPassword("firma234"),
      "Marija Jurić (Direktorica)",
      "company_admin",
      2,
      JSON.stringify(ALL_PERMISSIONS)
    );
  }

  // 4. Seed Crolibertas (ESNC) accounts, ENC devices, vehicle enrollments & transactions
  const croCount = db
    .prepare("SELECT COUNT(*) as cnt FROM crolibertas_accounts")
    .get() as { cnt: number };

  if (croCount.cnt === 0) {
    const comp1 = db.prepare("SELECT id FROM companies WHERE id = 1").get() as
      | { id: number }
      | undefined;
    if (comp1) {
      const vehOctavia = db
        .prepare(
          "SELECT id FROM vehicles WHERE company_id = 1 AND upper(license_plate) = 'ZG-4582-HR' LIMIT 1"
        )
        .get() as { id: number } | undefined;
      const vehGolf = db
        .prepare(
          "SELECT id FROM vehicles WHERE company_id = 1 AND upper(license_plate) = 'ZG-9012-AB' LIMIT 1"
        )
        .get() as { id: number } | undefined;
      const ord1 = db
        .prepare(
          "SELECT id FROM travel_orders WHERE company_id = 1 AND order_number = 'PN-2026-001' LIMIT 1"
        )
        .get() as { id: number } | undefined;
      const ord2 = db
        .prepare(
          "SELECT id FROM travel_orders WHERE company_id = 1 AND order_number = 'PN-2026-002' LIMIT 1"
        )
        .get() as { id: number } | undefined;

      const acc1 = db
        .prepare(
          `INSERT INTO crolibertas_accounts (
            company_id, name, account_number, operator, payment_model,
            balance_eur, low_balance_threshold_eur, card_brand, card_last4, card_expiry,
            discount_pct, auto_topup_enabled, auto_topup_amount_eur, status, notes
          ) VALUES (
            1, 'Adriatik Prepaid ESNC', '420018472910', 'CROLIBERTAS_UNIFIED', 'PREPAID',
            142.50, 40.0, '', '', '',
            21.74, 1, 100.0, 'AKTIVAN', 'Glavni prepaid račun za službena vozila (HAC, Bina-Istra, AZM)'
          )`
        )
        .run();
      const acc1Id = Number(acc1.lastInsertRowid);

      const acc2 = db
        .prepare(
          `INSERT INTO crolibertas_accounts (
            company_id, name, account_number, operator, payment_model,
            balance_eur, low_balance_threshold_eur, card_brand, card_last4, card_expiry,
            discount_pct, auto_topup_enabled, auto_topup_amount_eur, status, notes
          ) VALUES (
            1, 'Poslovna Visa kartica (ALPR)', 'ESNC-ALPR-001', 'CROLIBERTAS_UNIFIED', 'POSTPAID_CARD',
            0, 0, 'Visa Business', '4821', '2027-01',
            0, 0, 0, 'AKTIVAN', 'Postpaid kartica povezana za ALPR očitanje registarskih oznaka'
          )`
        )
        .run();
      const acc2Id = Number(acc2.lastInsertRowid);

      const enc1 = db
        .prepare(
          `INSERT INTO crolibertas_enc_devices (
            company_id, serial_number, barcode, device_type, vehicle_category, emission_class,
            account_id, vehicle_id, bound_license_plate, plate_country,
            windshield_mounted, esnc_migrated, status, notes
          ) VALUES (
            1, '420018472910', '4200184729100012', 'CROLIBERTAS_OBU', 'I', 'EURO_VI',
            ?, ?, 'ZG-9012-AB', 'HR',
            1, 1, 'AKTIVAN', 'DSRC 5,8 GHz uređaj trajno povezan na VW Golf 8'
          )`
        )
        .run(acc1Id, vehGolf?.id ?? null);
      const enc1Id = Number(enc1.lastInsertRowid);

      db.prepare(
        `INSERT INTO crolibertas_enc_devices (
          company_id, serial_number, barcode, device_type, vehicle_category, emission_class,
          account_id, vehicle_id, bound_license_plate, plate_country,
          windshield_mounted, esnc_migrated, status, notes
        ) VALUES (
          1, '420099114422', '4200991144220008', 'HAC_ENC', 'II', 'EURO_V_EEV',
          ?, NULL, '', 'HR',
          0, 1, 'SLOBODAN', 'Pričuvni ENC uređaj za dostavno/kombi vozilo (spreman za dodjelu)'
        )`
      ).run(acc1Id);

      const enr1 = db
        .prepare(
          `INSERT INTO crolibertas_enrollments (
            company_id, vehicle_id, license_plate, plate_country, vehicle_category, emission_class,
            max_weight_kg, billing_mode, enc_device_id, account_id, esnc_status,
            enrolled_at, valid_until, docs_verified, notes
          ) VALUES (
            1, ?, 'ZG-9012-AB', 'HR', 'I', 'EURO_VI',
            1950, 'ENC', ?, ?, 'UKLJUCENO',
            '2026-10-15', '', 1, 'Uključeno u ESNC sustav putem ENC uređaja (zelena traka)'
          )`
        )
        .run(vehGolf?.id ?? null, enc1Id, acc1Id);
      const enr1Id = Number(enr1.lastInsertRowid);

      const enr2 = db
        .prepare(
          `INSERT INTO crolibertas_enrollments (
            company_id, vehicle_id, license_plate, plate_country, vehicle_category, emission_class,
            max_weight_kg, billing_mode, enc_device_id, account_id, esnc_status,
            enrolled_at, valid_until, docs_verified, notes
          ) VALUES (
            1, ?, 'ZG-4582-HR', 'HR', 'I', 'EURO_VI',
            2010, 'ALPR', NULL, ?, 'UKLJUCENO',
            '2026-10-20', '', 1, 'Naplata automatskim očitanjem registarske oznake (ALPR)'
          )`
        )
        .run(vehOctavia?.id ?? null, acc2Id);
      const enr2Id = Number(enr2.lastInsertRowid);

      db.prepare(
        `INSERT INTO crolibertas_transactions (
          company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id, vehicle_id, travel_order_id,
          license_plate, operator, highway, entry_point, exit_point, distance_km, vehicle_category,
          detection_method, payment_channel, gross_amount_eur, discount_pct, amount_eur, balance_after_eur,
          reference_number, description
        ) VALUES (
          1, 'NADOPLATA', '2026-11-01', ?, NULL, NULL, NULL, NULL,
          '', 'CROLIBERTAS_UNIFIED', '', '', '', 0, 'I',
          'KUPNJA_KREDITA', 'VIRMAN_IBAN', 150.0, 0, 150.0, 161.28,
          'HR00 420018472910', 'Kupnja kredita za ESNC račun (HUB-3 virman na HAC IBAN)'
        )`
      ).run(acc1Id);

      db.prepare(
        `INSERT INTO crolibertas_transactions (
          company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id, vehicle_id, travel_order_id,
          license_plate, operator, highway, entry_point, exit_point, distance_km, vehicle_category,
          detection_method, payment_channel, gross_amount_eur, discount_pct, amount_eur, balance_after_eur,
          reference_number, description
        ) VALUES (
          1, 'PROLAZ', '2026-11-04', ?, ?, NULL, ?, ?,
          'ZG-4582-HR', 'HAC', 'A1/A6', 'Zagreb (Lučko)', 'Rijeka (Kikovica)', 330, 'I',
          'ALPR_KAMERA', 'POSTPAID', 18.60, 0, 18.60, NULL,
          'HAC-88219', 'Autocesta A1/A6 Zagreb - Rijeka (povratno, ALPR)'
        )`
      ).run(acc2Id, enr2Id, vehOctavia?.id ?? null, ord1?.id ?? null);

      db.prepare(
        `INSERT INTO crolibertas_transactions (
          company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id, vehicle_id, travel_order_id,
          license_plate, operator, highway, entry_point, exit_point, distance_km, vehicle_category,
          detection_method, payment_channel, gross_amount_eur, discount_pct, amount_eur, balance_after_eur,
          reference_number, description
        ) VALUES (
          1, 'PROLAZ', '2026-11-12', ?, ?, ?, ?, ?,
          'ZG-9012-AB', 'HAC', 'A1', 'Zagreb (Lučko)', 'Split (Dugopolje)', 410, 'I',
          'ENC_DSRC', 'PREPAID', 24.00, 21.74, 18.78, 142.50,
          'CRO-2026-1112', 'Prolaz A1 Zagreb - Split (ENC DSRC 5,8 GHz)'
        )`
      ).run(acc1Id, enr1Id, enc1Id, vehGolf?.id ?? null, ord2?.id ?? null);
    }

    const comp2 = db.prepare("SELECT id FROM companies WHERE id = 2").get() as
      | { id: number }
      | undefined;
    if (comp2) {
      const vehSuperb = db
        .prepare(
          "SELECT id FROM vehicles WHERE company_id = 2 AND upper(license_plate) = 'OS-7741-SL' LIMIT 1"
        )
        .get() as { id: number } | undefined;
      const ordSl = db
        .prepare(
          "SELECT id FROM travel_orders WHERE company_id = 2 AND order_number = 'SL-2026-001' LIMIT 1"
        )
        .get() as { id: number } | undefined;

      const acc3 = db
        .prepare(
          `INSERT INTO crolibertas_accounts (
            company_id, name, account_number, operator, payment_model,
            balance_eur, low_balance_threshold_eur, card_brand, card_last4, card_expiry,
            discount_pct, auto_topup_enabled, auto_topup_amount_eur, status, notes
          ) VALUES (
            2, 'Slavonija Logistika Flota Prepaid', '420055318802', 'CROLIBERTAS_UNIFIED', 'PREPAID',
            285.00, 60.0, '', '', '',
            21.74, 1, 150.0, 'AKTIVAN', 'Flotni prepaid račun Slavonija Logistika'
          )`
        )
        .run();
      const acc3Id = Number(acc3.lastInsertRowid);

      const enc3 = db
        .prepare(
          `INSERT INTO crolibertas_enc_devices (
            company_id, serial_number, barcode, device_type, vehicle_category, emission_class,
            account_id, vehicle_id, bound_license_plate, plate_country,
            windshield_mounted, esnc_migrated, status, notes
          ) VALUES (
            2, '420055318802', '4200553188020031', 'CROLIBERTAS_OBU', 'I', 'EURO_VI',
            ?, ?, 'OS-7741-SL', 'HR',
            1, 1, 'AKTIVAN', 'ENC uređaj dodijeljen za Škoda Superb'
          )`
        )
        .run(acc3Id, vehSuperb?.id ?? null);
      const enc3Id = Number(enc3.lastInsertRowid);

      const enr3 = db
        .prepare(
          `INSERT INTO crolibertas_enrollments (
            company_id, vehicle_id, license_plate, plate_country, vehicle_category, emission_class,
            max_weight_kg, billing_mode, enc_device_id, account_id, esnc_status,
            enrolled_at, valid_until, docs_verified, notes
          ) VALUES (
            2, ?, 'OS-7741-SL', 'HR', 'I', 'EURO_VI',
            2150, 'ENC', ?, ?, 'UKLJUCENO',
            '2026-10-18', '', 1, 'Uključeno za slavonski koridor A3/A5'
          )`
        )
        .run(vehSuperb?.id ?? null, enc3Id, acc3Id);
      const enr3Id = Number(enr3.lastInsertRowid);

      db.prepare(
        `INSERT INTO crolibertas_transactions (
          company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id, vehicle_id, travel_order_id,
          license_plate, operator, highway, entry_point, exit_point, distance_km, vehicle_category,
          detection_method, payment_channel, gross_amount_eur, discount_pct, amount_eur, balance_after_eur,
          reference_number, description
        ) VALUES (
          2, 'NADOPLATA', '2026-11-02', ?, NULL, NULL, NULL, NULL,
          '', 'CROLIBERTAS_UNIFIED', '', '', '', 0, 'I',
          'KUPNJA_KREDITA', 'KARTICA', 300.0, 0, 300.0, 310.36,
          'CRO-TOPUP-201', 'Online nadoplata karticom za vozni park'
        )`
      ).run(acc3Id);

      db.prepare(
        `INSERT INTO crolibertas_transactions (
          company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id, vehicle_id, travel_order_id,
          license_plate, operator, highway, entry_point, exit_point, distance_km, vehicle_category,
          detection_method, payment_channel, gross_amount_eur, discount_pct, amount_eur, balance_after_eur,
          reference_number, description
        ) VALUES (
          2, 'PROLAZ', '2026-11-07', ?, ?, ?, ?, ?,
          'OS-7741-SL', 'HAC', 'A3/A5', 'Čvor Osijek', 'Zagreb (Ivanja Reka)', 564, 'I',
          'ENC_DSRC', 'PREPAID', 32.40, 21.74, 25.36, 285.00,
          'CRO-2026-1107', 'Povratni prolaz A3/A5 Osijek - Zagreb (ENC)'
        )`
      ).run(acc3Id, enr3Id, enc3Id, vehSuperb?.id ?? null, ordSl?.id ?? null);
    }
  }
}

// --- Companies ---
export function listCompanies(): Company[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id) as employee_count,
              (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as user_count,
              (SELECT COUNT(*) FROM travel_orders t WHERE t.company_id = c.id) as order_count
       FROM companies c
       ORDER BY c.id ASC`
    )
    .all();
  return toPlainList<Company>(rows);
}

export function getCompanyById(id: number): Company | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id) as employee_count,
              (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) as user_count,
              (SELECT COUNT(*) FROM travel_orders t WHERE t.company_id = c.id) as order_count
       FROM companies c
       WHERE c.id = ?`
    )
    .get(id);
  return row ? toPlain<Company>(row) : null;
}

export function createCompany(data: {
  name: string;
  oib: string;
  address?: string;
  city?: string;
  iban?: string;
  director_name?: string;
  order_prefix?: string;
  per_diem_full?: number;
  per_diem_half?: number;
  mileage_rate?: number;
  min_distance_km?: number;
  meal_deduction_one_pct?: number;
  meal_deduction_two_pct?: number;
}): Company {
  const db = getDb();
  const prefix = (data.order_prefix || "PN").toUpperCase();
  const res = db
    .prepare(
      `INSERT INTO companies (
        name, oib, address, city, iban, director_name, order_prefix,
        per_diem_full, per_diem_half, mileage_rate, min_distance_km,
        meal_deduction_one_pct, meal_deduction_two_pct, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      data.name,
      data.oib,
      data.address || "",
      data.city || "",
      data.iban || "",
      data.director_name || "",
      prefix,
      data.per_diem_full ?? 30.0,
      data.per_diem_half ?? 15.0,
      data.mileage_rate ?? 0.5,
      data.min_distance_km ?? 30,
      data.meal_deduction_one_pct ?? 30,
      data.meal_deduction_two_pct ?? 60
    );

  const companyId = Number(res.lastInsertRowid);
  db.prepare(
    `INSERT OR REPLACE INTO company_settings (
      company_id, name, oib, address, city, iban, director_name, order_prefix,
      per_diem_full, per_diem_half, mileage_rate, min_distance_km,
      meal_deduction_one_pct, meal_deduction_two_pct
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    companyId,
    data.name,
    data.oib,
    data.address || "",
    data.city || "",
    data.iban || "",
    data.director_name || "",
    prefix,
    data.per_diem_full ?? 30.0,
    data.per_diem_half ?? 15.0,
    data.mileage_rate ?? 0.5,
    data.min_distance_km ?? 30,
    data.meal_deduction_one_pct ?? 30,
    data.meal_deduction_two_pct ?? 60
  );

  return getCompanyById(companyId)!;
}

export function updateCompany(
  id: number,
  data: Partial<Omit<Company, "id" | "created_at">>
): Company | null {
  const db = getDb();
  const existing = getCompanyById(id);
  if (!existing) return null;

  const updated = {
    name: data.name ?? existing.name,
    oib: data.oib ?? existing.oib,
    address: data.address ?? existing.address,
    city: data.city ?? existing.city,
    iban: data.iban ?? existing.iban,
    director_name: data.director_name ?? existing.director_name,
    order_prefix: (data.order_prefix ?? existing.order_prefix).toUpperCase(),
    per_diem_full: data.per_diem_full ?? existing.per_diem_full,
    per_diem_half: data.per_diem_half ?? existing.per_diem_half,
    mileage_rate: data.mileage_rate ?? existing.mileage_rate,
    min_distance_km: data.min_distance_km ?? existing.min_distance_km,
    meal_deduction_one_pct:
      data.meal_deduction_one_pct ?? existing.meal_deduction_one_pct,
    meal_deduction_two_pct:
      data.meal_deduction_two_pct ?? existing.meal_deduction_two_pct,
    active: data.active ?? existing.active,
  };

  db.prepare(
    `UPDATE companies SET
      name = ?, oib = ?, address = ?, city = ?, iban = ?,
      director_name = ?, order_prefix = ?,
      per_diem_full = ?, per_diem_half = ?, mileage_rate = ?,
      min_distance_km = ?, meal_deduction_one_pct = ?, meal_deduction_two_pct = ?,
      active = ?
     WHERE id = ?`
  ).run(
    updated.name,
    updated.oib,
    updated.address,
    updated.city,
    updated.iban,
    updated.director_name,
    updated.order_prefix,
    updated.per_diem_full,
    updated.per_diem_half,
    updated.mileage_rate,
    updated.min_distance_km,
    updated.meal_deduction_one_pct,
    updated.meal_deduction_two_pct,
    updated.active,
    id
  );

  db.prepare(
    `INSERT INTO company_settings (
      company_id, name, oib, address, city, iban, director_name, order_prefix,
      per_diem_full, per_diem_half, mileage_rate, min_distance_km,
      meal_deduction_one_pct, meal_deduction_two_pct
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_id) DO UPDATE SET
      name = excluded.name,
      oib = excluded.oib,
      address = excluded.address,
      city = excluded.city,
      iban = excluded.iban,
      director_name = excluded.director_name,
      order_prefix = excluded.order_prefix,
      per_diem_full = excluded.per_diem_full,
      per_diem_half = excluded.per_diem_half,
      mileage_rate = excluded.mileage_rate,
      min_distance_km = excluded.min_distance_km,
      meal_deduction_one_pct = excluded.meal_deduction_one_pct,
      meal_deduction_two_pct = excluded.meal_deduction_two_pct`
  ).run(
    id,
    updated.name,
    updated.oib,
    updated.address,
    updated.city,
    updated.iban,
    updated.director_name,
    updated.order_prefix,
    updated.per_diem_full,
    updated.per_diem_half,
    updated.mileage_rate,
    updated.min_distance_km,
    updated.meal_deduction_one_pct,
    updated.meal_deduction_two_pct
  );

  return getCompanyById(id);
}

export function deleteCompany(id: number): boolean {
  const db = getDb();
  const countRow = db
    .prepare("SELECT COUNT(*) as cnt FROM companies")
    .get() as { cnt: number };
  if (countRow.cnt <= 1) {
    throw new Error("Nije moguće obrisati jedinu preostalu tvrtku u sustavu.");
  }

  db.prepare("DELETE FROM crolibertas_transactions WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM crolibertas_enrollments WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM crolibertas_enc_devices WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM crolibertas_accounts WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM loco_trips WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM travel_orders WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM vehicles WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM employees WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM company_settings WHERE company_id = ?").run(id);
  db.prepare("DELETE FROM users WHERE company_id = ? AND role != 'global_admin'").run(id);
  const res = db.prepare("DELETE FROM companies WHERE id = ?").run(id);
  return res.changes > 0;
}

// --- Users ---
function mapUserRow(row: Record<string, unknown>): User {
  const role = (row.role as UserRole) || "user";
  return {
    id: Number(row.id),
    email: String(row.email),
    full_name: String(row.full_name),
    role,
    company_id: row.company_id != null ? Number(row.company_id) : null,
    company_name: row.company_name ? String(row.company_name) : null,
    permissions: normalizePermissions(
      role,
      row.permissions as string | Partial<UserPermissions>
    ),
    active: Number(row.active ?? 1),
    created_at: String(row.created_at || ""),
  };
}

export function listUsers(companyId?: number): User[] {
  const db = getDb();
  const rows =
    companyId != null
      ? db
          .prepare(
            `SELECT u.*, c.name as company_name
             FROM users u
             LEFT JOIN companies c ON u.company_id = c.id
             WHERE u.company_id = ?
             ORDER BY u.active DESC, u.role ASC, u.full_name ASC`
          )
          .all(companyId)
      : db
          .prepare(
            `SELECT u.*, c.name as company_name
             FROM users u
             LEFT JOIN companies c ON u.company_id = c.id
             ORDER BY u.active DESC, u.role ASC, u.full_name ASC`
          )
          .all();
  return rows.map((r) => mapUserRow(r));
}

export function getUserById(id: number): User | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.*, c.name as company_name
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE u.id = ?`
    )
    .get(id);
  return row ? mapUserRow(row) : null;
}

export function getUserByEmail(email: string): (User & { password_hash: string }) | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.*, c.name as company_name
       FROM users u
       LEFT JOIN companies c ON u.company_id = c.id
       WHERE lower(u.email) = lower(?)`
    )
    .get(email.trim());
  if (!row) return null;
  return {
    ...mapUserRow(row),
    password_hash: String(row.password_hash),
  };
}

export function authenticateUser(
  email: string,
  password: string
): User | null {
  const found = getUserByEmail(email);
  if (!found || !found.active) return null;
  if (!verifyPassword(password, found.password_hash)) return null;
  const { password_hash: _unused, ...user } = found;
  void _unused;
  return user;
}

export function createUser(data: {
  email: string;
  password: string;
  full_name: string;
  role: UserRole;
  company_id: number | null;
  permissions?: Partial<UserPermissions>;
  active?: number;
}): User {
  const db = getDb();
  const perms = normalizePermissions(data.role, data.permissions);
  const res = db
    .prepare(
      `INSERT INTO users (email, password_hash, full_name, role, company_id, permissions, active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.email.trim().toLowerCase(),
      hashPassword(data.password),
      data.full_name.trim(),
      data.role,
      data.role === "global_admin" ? null : data.company_id,
      JSON.stringify(perms),
      data.active ?? 1
    );
  return getUserById(Number(res.lastInsertRowid))!;
}

export function updateUser(
  id: number,
  data: {
    email?: string;
    password?: string;
    full_name?: string;
    role?: UserRole;
    company_id?: number | null;
    permissions?: Partial<UserPermissions>;
    active?: number;
  }
): User | null {
  const db = getDb();
  const existing = getUserById(id);
  if (!existing) return null;

  const nextRole = data.role ?? existing.role;
  const nextCompanyId =
    nextRole === "global_admin"
      ? null
      : data.company_id !== undefined
      ? data.company_id
      : existing.company_id;
  const nextPerms = normalizePermissions(
    nextRole,
    data.permissions ?? existing.permissions
  );

  db.prepare(
    `UPDATE users SET
      email = ?,
      full_name = ?,
      role = ?,
      company_id = ?,
      permissions = ?,
      active = ?
     WHERE id = ?`
  ).run(
    (data.email ?? existing.email).trim().toLowerCase(),
    (data.full_name ?? existing.full_name).trim(),
    nextRole,
    nextCompanyId,
    JSON.stringify(nextPerms),
    data.active ?? existing.active,
    id
  );

  if (data.password && data.password.trim().length > 0) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
      hashPassword(data.password.trim()),
      id
    );
  }

  return getUserById(id);
}

export function deleteUser(id: number): boolean {
  const db = getDb();
  const res = db.prepare("DELETE FROM users WHERE id = ?").run(id);
  return res.changes > 0;
}

// --- Auth Session Resolution ---
export function buildAuthSession(
  user: User,
  requestedCompanyId?: number | null
): AuthSession {
  const allCompanies = listCompanies();
  const defaultCompany =
    allCompanies.find((c) => c.id === 1) || allCompanies[0];

  let activeCompanyId: number;
  if (user.role === "global_admin") {
    const candidate = requestedCompanyId || user.company_id || defaultCompany?.id || 1;
    const found = allCompanies.find((c) => c.id === Number(candidate));
    activeCompanyId = found ? found.id : defaultCompany?.id || 1;
  } else {
    activeCompanyId = user.company_id || defaultCompany?.id || 1;
  }

  const activeCompany =
    getCompanyById(activeCompanyId) ||
    defaultCompany || {
      id: 1,
      name: "Adriatik Tehnologije d.o.o.",
      oib: "12345678901",
      address: "Radnička cesta 80",
      city: "10000 Zagreb",
      iban: "HR1223400091100123456",
      director_name: "Ivan Horvat",
      order_prefix: "PN",
      per_diem_full: 30,
      per_diem_half: 15,
      mileage_rate: 0.5,
      min_distance_km: 30,
      meal_deduction_one_pct: 30,
      meal_deduction_two_pct: 60,
      active: 1,
      created_at: new Date().toISOString(),
    };

  return {
    user,
    activeCompanyId,
    activeCompany,
    companies: user.role === "global_admin" ? allCompanies : [activeCompany],
  };
}

export function getSessionFromRequest(request: Request): AuthSession | null {
  const token = extractTokenFromRequest(request);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const user = getUserById(payload.userId);
  if (!user || !user.active) return null;

  let requestedCompanyId = payload.activeCompanyId;
  if (user.role === "global_admin") {
    const headerCompanyId = request.headers.get("x-company-id");
    if (headerCompanyId && Number(headerCompanyId) > 0) {
      requestedCompanyId = Number(headerCompanyId);
    } else {
      try {
        const url = new URL(request.url);
        const queryCompanyId = url.searchParams.get("companyId");
        if (queryCompanyId && Number(queryCompanyId) > 0) {
          requestedCompanyId = Number(queryCompanyId);
        }
      } catch {
        // ignore invalid URL
      }
    }
  }

  return buildAuthSession(user, requestedCompanyId);
}

// --- Settings ---
export function getCompanySettings(companyId = 1): CompanySettings {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM company_settings WHERE company_id = ?")
    .get(companyId) as unknown as CompanySettings | undefined;

  if (row) return toPlain<CompanySettings>(row);

  const comp = getCompanyById(companyId);
  if (comp) {
    return {
      id: comp.id,
      company_id: comp.id,
      name: comp.name,
      oib: comp.oib,
      address: comp.address,
      city: comp.city,
      iban: comp.iban,
      director_name: comp.director_name,
      order_prefix: comp.order_prefix,
      per_diem_full: comp.per_diem_full,
      per_diem_half: comp.per_diem_half,
      mileage_rate: comp.mileage_rate,
      min_distance_km: comp.min_distance_km,
      meal_deduction_one_pct: comp.meal_deduction_one_pct,
      meal_deduction_two_pct: comp.meal_deduction_two_pct,
    };
  }

  const fallback = db
    .prepare("SELECT * FROM company_settings ORDER BY id ASC LIMIT 1")
    .get() as unknown as CompanySettings;
  return toPlain<CompanySettings>(fallback);
}

export function updateCompanySettings(
  data: Omit<CompanySettings, "id">,
  companyId = 1
): CompanySettings {
  updateCompany(companyId, {
    name: data.name,
    oib: data.oib,
    address: data.address,
    city: data.city,
    iban: data.iban,
    director_name: data.director_name,
    order_prefix: data.order_prefix,
    per_diem_full: data.per_diem_full,
    per_diem_half: data.per_diem_half,
    mileage_rate: data.mileage_rate,
    min_distance_km: data.min_distance_km,
    meal_deduction_one_pct: data.meal_deduction_one_pct,
    meal_deduction_two_pct: data.meal_deduction_two_pct,
  });
  return getCompanySettings(companyId);
}

// --- Employees ---
export function listEmployees(
  companyId = 1,
  onlyActive = false
): Employee[] {
  const db = getDb();
  const sql = onlyActive
    ? "SELECT * FROM employees WHERE company_id = ? AND active = 1 ORDER BY full_name ASC"
    : "SELECT * FROM employees WHERE company_id = ? ORDER BY active DESC, full_name ASC";
  return toPlainList<Employee>(db.prepare(sql).all(companyId));
}

export function getEmployeeById(
  id: number,
  companyId = 1
): Employee | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM employees WHERE id = ? AND company_id = ?")
    .get(id, companyId);
  return row ? toPlain<Employee>(row) : null;
}

export function createEmployee(
  data: {
    full_name: string;
    oib: string;
    job_title: string;
    address: string;
  },
  companyId = 1
): Employee {
  const db = getDb();
  const res = db
    .prepare(
      "INSERT INTO employees (company_id, full_name, oib, job_title, address) VALUES (?, ?, ?, ?, ?)"
    )
    .run(companyId, data.full_name, data.oib, data.job_title, data.address);
  return toPlain<Employee>(
    db
      .prepare("SELECT * FROM employees WHERE id = ?")
      .get(Number(res.lastInsertRowid))
  );
}

export function updateEmployee(
  id: number,
  data: {
    full_name: string;
    oib: string;
    job_title: string;
    address: string;
    active: number;
  },
  companyId = 1
): Employee | null {
  const db = getDb();
  const res = db
    .prepare(
      "UPDATE employees SET full_name = ?, oib = ?, job_title = ?, address = ?, active = ? WHERE id = ? AND company_id = ?"
    )
    .run(
      data.full_name,
      data.oib,
      data.job_title,
      data.address,
      data.active,
      id,
      companyId
    );
  if (res.changes === 0) return null;
  const row = db
    .prepare("SELECT * FROM employees WHERE id = ? AND company_id = ?")
    .get(id, companyId);
  return row ? toPlain<Employee>(row) : null;
}

export function deleteEmployee(id: number, companyId = 1): boolean {
  const db = getDb();
  const existing = getEmployeeById(id, companyId);
  if (!existing) return false;
  db.prepare("DELETE FROM loco_trips WHERE employee_id = ? AND company_id = ?").run(
    id,
    companyId
  );
  db.prepare(
    "DELETE FROM travel_orders WHERE employee_id = ? AND company_id = ?"
  ).run(id, companyId);
  db.prepare(
    "UPDATE vehicles SET employee_id = NULL WHERE employee_id = ? AND company_id = ?"
  ).run(id, companyId);
  const res = db
    .prepare("DELETE FROM employees WHERE id = ? AND company_id = ?")
    .run(id, companyId);
  return res.changes > 0;
}

// --- Vehicles ---
export function listVehicles(companyId = 1, onlyActive = false): Vehicle[] {
  const db = getDb();
  const activeFilter = onlyActive ? "AND v.active = 1" : "";
  const rows = db
    .prepare(
      `SELECT v.*, e.full_name as employee_name
       FROM vehicles v
       LEFT JOIN employees e ON v.employee_id = e.id
       WHERE v.company_id = ? ${activeFilter}
       ORDER BY v.active DESC, v.ownership_type ASC, v.make_model ASC`
    )
    .all(companyId);
  return toPlainList<Vehicle>(rows);
}

export function getVehicleById(id: number, companyId = 1): Vehicle | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT v.*, e.full_name as employee_name
       FROM vehicles v LEFT JOIN employees e ON v.employee_id = e.id
       WHERE v.id = ? AND v.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<Vehicle>(row) : null;
}

export function createVehicle(
  data: {
    ownership_type: string;
    make_model: string;
    license_plate: string;
    employee_id: number | null;
    current_odometer: number;
  },
  companyId = 1
): Vehicle {
  const db = getDb();
  if (data.employee_id) {
    const emp = getEmployeeById(Number(data.employee_id), companyId);
    if (!emp) {
      throw new Error("Odabrani djelatnik ne pripada aktivnoj tvrtki.");
    }
  }
  const res = db
    .prepare(
      "INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .run(
      companyId,
      data.ownership_type,
      data.make_model,
      data.license_plate.toUpperCase(),
      data.employee_id || null,
      data.current_odometer || 0
    );
  return toPlain<Vehicle>(
    db
      .prepare(
        `SELECT v.*, e.full_name as employee_name
         FROM vehicles v LEFT JOIN employees e ON v.employee_id = e.id
         WHERE v.id = ?`
      )
      .get(Number(res.lastInsertRowid))
  );
}

export function updateVehicle(
  id: number,
  data: {
    ownership_type: string;
    make_model: string;
    license_plate: string;
    employee_id: number | null;
    current_odometer: number;
    active: number;
  },
  companyId = 1
): Vehicle | null {
  const db = getDb();
  if (data.employee_id) {
    const emp = getEmployeeById(Number(data.employee_id), companyId);
    if (!emp) {
      throw new Error("Odabrani djelatnik ne pripada aktivnoj tvrtki.");
    }
  }
  const res = db
    .prepare(
      "UPDATE vehicles SET ownership_type = ?, make_model = ?, license_plate = ?, employee_id = ?, current_odometer = ?, active = ? WHERE id = ? AND company_id = ?"
    )
    .run(
      data.ownership_type,
      data.make_model,
      data.license_plate.toUpperCase(),
      data.employee_id || null,
      data.current_odometer || 0,
      data.active,
      id,
      companyId
    );
  if (res.changes === 0) return null;
  const row = db
    .prepare(
      `SELECT v.*, e.full_name as employee_name
       FROM vehicles v LEFT JOIN employees e ON v.employee_id = e.id
       WHERE v.id = ? AND v.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<Vehicle>(row) : null;
}

export function deleteVehicle(id: number, companyId = 1): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM vehicles WHERE id = ? AND company_id = ?")
    .run(id, companyId);
  return res.changes > 0;
}

// --- Travel Orders ---
export function getNextOrderNumber(
  year: number,
  prefix: string,
  companyId = 1
): {
  order_number: string;
  seq_number: number;
} {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT COALESCE(MAX(seq_number), 0) as max_seq FROM travel_orders WHERE company_id = ? AND year = ?"
    )
    .get(companyId, year) as { max_seq: number };
  const seq = (row?.max_seq || 0) + 1;
  const padded = String(seq).padStart(3, "0");
  return {
    seq_number: seq,
    order_number: `${prefix}-${year}-${padded}`,
  };
}

export function listTravelOrders(companyId = 1): TravelOrder[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT t.*,
              e.full_name as employee_name,
              e.oib as employee_oib,
              e.job_title as employee_job_title,
              e.address as employee_address,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate
       FROM travel_orders t
       JOIN employees e ON t.employee_id = e.id
       LEFT JOIN vehicles v ON t.vehicle_id = v.id
       WHERE t.company_id = ?
       ORDER BY t.year DESC, t.seq_number DESC`
    )
    .all(companyId);

  const orders = toPlainList<TravelOrder>(rows);
  const expStmt = db.prepare(
    "SELECT * FROM travel_expenses WHERE travel_order_id = ? ORDER BY id ASC"
  );
  return orders.map((o) => ({
    ...o,
    expenses: toPlainList<TravelExpense>(expStmt.all(o.id)),
  }));
}

export function getTravelOrderById(
  id: number,
  companyId?: number
): TravelOrder | null {
  const db = getDb();
  const row =
    companyId != null
      ? db
          .prepare(
            `SELECT t.*,
                    e.full_name as employee_name,
                    e.oib as employee_oib,
                    e.job_title as employee_job_title,
                    e.address as employee_address,
                    v.make_model as vehicle_make_model,
                    v.license_plate as vehicle_license_plate
             FROM travel_orders t
             JOIN employees e ON t.employee_id = e.id
             LEFT JOIN vehicles v ON t.vehicle_id = v.id
             WHERE t.id = ? AND t.company_id = ?`
          )
          .get(id, companyId)
      : db
          .prepare(
            `SELECT t.*,
                    e.full_name as employee_name,
                    e.oib as employee_oib,
                    e.job_title as employee_job_title,
                    e.address as employee_address,
                    v.make_model as vehicle_make_model,
                    v.license_plate as vehicle_license_plate
             FROM travel_orders t
             JOIN employees e ON t.employee_id = e.id
             LEFT JOIN vehicles v ON t.vehicle_id = v.id
             WHERE t.id = ?`
          )
          .get(id);

  if (!row) return null;
  const order = toPlain<TravelOrder>(row);

  const expenses = toPlainList<TravelExpense>(
    db
      .prepare(
        "SELECT * FROM travel_expenses WHERE travel_order_id = ? ORDER BY id ASC"
      )
      .all(id)
  );

  return { ...order, expenses };
}

export function createTravelOrder(
  payload: Omit<
    TravelOrder,
    | "id"
    | "order_number"
    | "year"
    | "seq_number"
    | "created_at"
    | "updated_at"
    | "employee_name"
    | "employee_oib"
    | "employee_job_title"
    | "employee_address"
    | "vehicle_make_model"
    | "vehicle_license_plate"
  >,
  companyId = 1
): TravelOrder {
  const db = getDb();
  const emp = getEmployeeById(Number(payload.employee_id), companyId);
  if (!emp) {
    throw new Error("Odabrani djelatnik ne pripada aktivnoj tvrtki.");
  }
  if (payload.vehicle_id) {
    const veh = getVehicleById(Number(payload.vehicle_id), companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
  }

  const settings = getCompanySettings(companyId);
  const year = payload.issue_date
    ? Number(payload.issue_date.slice(0, 4)) || new Date().getFullYear()
    : new Date().getFullYear();

  const { order_number, seq_number } = getNextOrderNumber(
    year,
    settings.order_prefix || "PN",
    companyId
  );

  const countryCode = (payload.country_code || "HR").toUpperCase();

  const res = db
    .prepare(
      `INSERT INTO travel_orders (
        company_id, order_number, year, seq_number, status, issue_date, employee_id,
        purpose, origin, destination, country_code, distance_km,
        departure_at, return_at, transport_type, vehicle_id,
        odometer_start, odometer_end, total_km,
        one_meal_days, two_meals_days, advance_payment_eur,
        trip_report, per_diem_total_eur, mileage_total_eur,
        expenses_total_eur, total_amount_eur, balance_due_eur, approved_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      order_number,
      year,
      seq_number,
      payload.status || "NACRT",
      payload.issue_date,
      payload.employee_id,
      payload.purpose,
      payload.origin,
      payload.destination,
      countryCode,
      payload.distance_km || 0,
      payload.departure_at,
      payload.return_at,
      payload.transport_type,
      payload.vehicle_id || null,
      payload.odometer_start || 0,
      payload.odometer_end || 0,
      payload.total_km || 0,
      payload.one_meal_days || 0,
      payload.two_meals_days || 0,
      payload.advance_payment_eur || 0,
      payload.trip_report || "",
      payload.per_diem_total_eur || 0,
      payload.mileage_total_eur || 0,
      payload.expenses_total_eur || 0,
      payload.total_amount_eur || 0,
      payload.balance_due_eur || 0,
      payload.approved_by || settings.director_name
    );

  const orderId = Number(res.lastInsertRowid);

  if (payload.expenses && payload.expenses.length > 0) {
    const insertExp = db.prepare(
      "INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const exp of payload.expenses) {
      insertExp.run(
        orderId,
        exp.category,
        exp.description || "",
        exp.receipt_number || "",
        exp.expense_date || "",
        Number(exp.amount_eur) || 0
      );
    }
  }

  if (payload.vehicle_id && payload.odometer_end > 0) {
    db.prepare(
      "UPDATE vehicles SET current_odometer = MAX(current_odometer, ?) WHERE id = ? AND company_id = ?"
    ).run(payload.odometer_end, payload.vehicle_id, companyId);
  }

  return getTravelOrderById(orderId, companyId)!;
}

export function updateTravelOrder(
  id: number,
  payload: Omit<
    TravelOrder,
    | "id"
    | "order_number"
    | "year"
    | "seq_number"
    | "created_at"
    | "updated_at"
    | "employee_name"
    | "employee_oib"
    | "employee_job_title"
    | "employee_address"
    | "vehicle_make_model"
    | "vehicle_license_plate"
  >,
  companyId = 1
): TravelOrder | null {
  const db = getDb();
  const existing = getTravelOrderById(id, companyId);
  if (!existing) return null;

  const emp = getEmployeeById(Number(payload.employee_id), companyId);
  if (!emp) {
    throw new Error("Odabrani djelatnik ne pripada aktivnoj tvrtki.");
  }
  if (payload.vehicle_id) {
    const veh = getVehicleById(Number(payload.vehicle_id), companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
  }

  const countryCode = (
    payload.country_code ||
    existing.country_code ||
    "HR"
  ).toUpperCase();

  db.prepare(
    `UPDATE travel_orders SET
      status = ?, issue_date = ?, employee_id = ?,
      purpose = ?, origin = ?, destination = ?, country_code = ?, distance_km = ?,
      departure_at = ?, return_at = ?, transport_type = ?, vehicle_id = ?,
      odometer_start = ?, odometer_end = ?, total_km = ?,
      one_meal_days = ?, two_meals_days = ?, advance_payment_eur = ?,
      trip_report = ?, per_diem_total_eur = ?, mileage_total_eur = ?,
      expenses_total_eur = ?, total_amount_eur = ?, balance_due_eur = ?,
      approved_by = ?, updated_at = datetime('now')
     WHERE id = ? AND company_id = ?`
  ).run(
    payload.status,
    payload.issue_date,
    payload.employee_id,
    payload.purpose,
    payload.origin,
    payload.destination,
    countryCode,
    payload.distance_km || 0,
    payload.departure_at,
    payload.return_at,
    payload.transport_type,
    payload.vehicle_id || null,
    payload.odometer_start || 0,
    payload.odometer_end || 0,
    payload.total_km || 0,
    payload.one_meal_days || 0,
    payload.two_meals_days || 0,
    payload.advance_payment_eur || 0,
    payload.trip_report || "",
    payload.per_diem_total_eur || 0,
    payload.mileage_total_eur || 0,
    payload.expenses_total_eur || 0,
    payload.total_amount_eur || 0,
    payload.balance_due_eur || 0,
    payload.approved_by || "",
    id,
    companyId
  );

  db.prepare("DELETE FROM travel_expenses WHERE travel_order_id = ?").run(id);
  if (payload.expenses && payload.expenses.length > 0) {
    const insertExp = db.prepare(
      "INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const exp of payload.expenses) {
      insertExp.run(
        id,
        exp.category,
        exp.description || "",
        exp.receipt_number || "",
        exp.expense_date || "",
        Number(exp.amount_eur) || 0
      );
    }
  }

  if (payload.vehicle_id && payload.odometer_end > 0) {
    db.prepare(
      "UPDATE vehicles SET current_odometer = MAX(current_odometer, ?) WHERE id = ? AND company_id = ?"
    ).run(payload.odometer_end, payload.vehicle_id, companyId);
  }

  return getTravelOrderById(id, companyId);
}

export function deleteTravelOrder(id: number, companyId = 1): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM travel_orders WHERE id = ? AND company_id = ?")
    .run(id, companyId);
  return res.changes > 0;
}

// --- Loco Trips ---
export function listLocoTrips(companyId = 1): LocoTrip[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT l.*,
              e.full_name as employee_name,
              e.oib as employee_oib,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate
       FROM loco_trips l
       JOIN employees e ON l.employee_id = e.id
       LEFT JOIN vehicles v ON l.vehicle_id = v.id
       WHERE l.company_id = ?
       ORDER BY l.trip_date DESC, l.id DESC`
    )
    .all(companyId);
  return toPlainList<LocoTrip>(rows);
}

export function getLocoTripById(
  id: number,
  companyId = 1
): LocoTrip | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT l.*,
              e.full_name as employee_name,
              e.oib as employee_oib,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate
       FROM loco_trips l
       JOIN employees e ON l.employee_id = e.id
       LEFT JOIN vehicles v ON l.vehicle_id = v.id
       WHERE l.id = ? AND l.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<LocoTrip>(row) : null;
}

export function createLocoTrip(
  data: {
    trip_date: string;
    employee_id: number;
    vehicle_id: number | null;
    origin: string;
    destination: string;
    purpose: string;
    odometer_start: number;
    odometer_end: number;
    distance_km: number;
    rate_eur: number;
    amount_eur: number;
    status?: string;
  },
  companyId = 1
): LocoTrip {
  const db = getDb();
  const emp = getEmployeeById(Number(data.employee_id), companyId);
  if (!emp) {
    throw new Error("Odabrani djelatnik ne pripada aktivnoj tvrtki.");
  }
  if (data.vehicle_id) {
    const veh = getVehicleById(Number(data.vehicle_id), companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
  }

  const res = db
    .prepare(
      `INSERT INTO loco_trips (
        company_id, trip_date, employee_id, vehicle_id, origin, destination, purpose,
        odometer_start, odometer_end, distance_km, rate_eur, amount_eur, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      data.trip_date,
      data.employee_id,
      data.vehicle_id || null,
      data.origin,
      data.destination,
      data.purpose,
      data.odometer_start || 0,
      data.odometer_end || 0,
      data.distance_km || 0,
      data.rate_eur,
      data.amount_eur,
      data.status || "EVIDENTIRANO"
    );

  if (data.vehicle_id && data.odometer_end > 0) {
    db.prepare(
      "UPDATE vehicles SET current_odometer = MAX(current_odometer, ?) WHERE id = ? AND company_id = ?"
    ).run(data.odometer_end, data.vehicle_id, companyId);
  }

  return toPlain<LocoTrip>(
    db
      .prepare(
        `SELECT l.*, e.full_name as employee_name, e.oib as employee_oib,
                v.make_model as vehicle_make_model, v.license_plate as vehicle_license_plate
         FROM loco_trips l
         JOIN employees e ON l.employee_id = e.id
         LEFT JOIN vehicles v ON l.vehicle_id = v.id
         WHERE l.id = ?`
      )
      .get(Number(res.lastInsertRowid))
  );
}

export function updateLocoTripStatus(
  id: number,
  status: string,
  companyId = 1
): boolean {
  const db = getDb();
  const res = db
    .prepare("UPDATE loco_trips SET status = ? WHERE id = ? AND company_id = ?")
    .run(status, id, companyId);
  return res.changes > 0;
}

export function deleteLocoTrip(id: number, companyId = 1): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM loco_trips WHERE id = ? AND company_id = ?")
    .run(id, companyId);
  return res.changes > 0;
}

// --- Crolibertas (ESNC) ---
export function listCrolibertasAccounts(
  companyId = 1
): CrolibertasAccount[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM crolibertas_accounts
       WHERE company_id = ?
       ORDER BY id ASC`
    )
    .all(companyId);
  return toPlainList<CrolibertasAccount>(rows);
}

export function getCrolibertasAccountById(
  id: number,
  companyId = 1
): CrolibertasAccount | null {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT * FROM crolibertas_accounts WHERE id = ? AND company_id = ?"
    )
    .get(id, companyId);
  return row ? toPlain<CrolibertasAccount>(row) : null;
}

export function createCrolibertasAccount(
  data: {
    name: string;
    account_number?: string;
    operator?: CrolibertasOperator;
    payment_model?: CrolibertasPaymentModel;
    balance_eur?: number;
    low_balance_threshold_eur?: number;
    card_brand?: string;
    card_last4?: string;
    card_expiry?: string;
    discount_pct?: number;
    auto_topup_enabled?: number | boolean;
    auto_topup_amount_eur?: number;
    status?: CrolibertasAccountStatus;
    notes?: string;
  },
  companyId = 1
): CrolibertasAccount {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO crolibertas_accounts (
        company_id, name, account_number, operator, payment_model,
        balance_eur, low_balance_threshold_eur, card_brand, card_last4, card_expiry,
        discount_pct, auto_topup_enabled, auto_topup_amount_eur, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      String(data.name).trim(),
      String(data.account_number || "").trim(),
      data.operator || "CROLIBERTAS_UNIFIED",
      data.payment_model || "PREPAID",
      round2(Number(data.balance_eur || 0)),
      round2(Number(data.low_balance_threshold_eur ?? 30)),
      String(data.card_brand || "").trim(),
      String(data.card_last4 || "").trim().slice(-4),
      String(data.card_expiry || "").trim(),
      round2(Number(data.discount_pct ?? 21.74)),
      data.auto_topup_enabled ? 1 : 0,
      round2(Number(data.auto_topup_amount_eur ?? 50)),
      data.status || "AKTIVAN",
      String(data.notes || "").trim()
    );
  return getCrolibertasAccountById(Number(res.lastInsertRowid), companyId)!;
}

export function updateCrolibertasAccount(
  id: number,
  data: Partial<{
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
    auto_topup_enabled: number | boolean;
    auto_topup_amount_eur: number;
    status: CrolibertasAccountStatus;
    notes: string;
  }>,
  companyId = 1
): CrolibertasAccount | null {
  const db = getDb();
  const existing = getCrolibertasAccountById(id, companyId);
  if (!existing) return null;

  db.prepare(
    `UPDATE crolibertas_accounts SET
      name = ?, account_number = ?, operator = ?, payment_model = ?,
      balance_eur = ?, low_balance_threshold_eur = ?,
      card_brand = ?, card_last4 = ?, card_expiry = ?,
      discount_pct = ?, auto_topup_enabled = ?, auto_topup_amount_eur = ?,
      status = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ? AND company_id = ?`
  ).run(
    data.name !== undefined ? String(data.name).trim() : existing.name,
    data.account_number !== undefined
      ? String(data.account_number).trim()
      : existing.account_number,
    data.operator ?? existing.operator,
    data.payment_model ?? existing.payment_model,
    data.balance_eur !== undefined
      ? round2(Number(data.balance_eur))
      : existing.balance_eur,
    data.low_balance_threshold_eur !== undefined
      ? round2(Number(data.low_balance_threshold_eur))
      : existing.low_balance_threshold_eur,
    data.card_brand !== undefined
      ? String(data.card_brand).trim()
      : existing.card_brand,
    data.card_last4 !== undefined
      ? String(data.card_last4).trim().slice(-4)
      : existing.card_last4,
    data.card_expiry !== undefined
      ? String(data.card_expiry).trim()
      : existing.card_expiry,
    data.discount_pct !== undefined
      ? round2(Number(data.discount_pct))
      : existing.discount_pct,
    data.auto_topup_enabled !== undefined
      ? data.auto_topup_enabled
        ? 1
        : 0
      : existing.auto_topup_enabled,
    data.auto_topup_amount_eur !== undefined
      ? round2(Number(data.auto_topup_amount_eur))
      : existing.auto_topup_amount_eur,
    data.status ?? existing.status,
    data.notes !== undefined ? String(data.notes).trim() : existing.notes,
    id,
    companyId
  );

  return getCrolibertasAccountById(id, companyId);
}

export function deleteCrolibertasAccount(
  id: number,
  companyId = 1
): boolean {
  const db = getDb();
  const res = db
    .prepare(
      "DELETE FROM crolibertas_accounts WHERE id = ? AND company_id = ?"
    )
    .run(id, companyId);
  return res.changes > 0;
}

export function listCrolibertasEncDevices(
  companyId = 1
): CrolibertasEncDevice[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT d.*,
              a.name as account_name,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate
       FROM crolibertas_enc_devices d
       LEFT JOIN crolibertas_accounts a ON d.account_id = a.id
       LEFT JOIN vehicles v ON d.vehicle_id = v.id
       WHERE d.company_id = ?
       ORDER BY d.id ASC`
    )
    .all(companyId);
  return toPlainList<CrolibertasEncDevice>(rows);
}

export function getCrolibertasEncDeviceById(
  id: number,
  companyId = 1
): CrolibertasEncDevice | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT d.*,
              a.name as account_name,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate
       FROM crolibertas_enc_devices d
       LEFT JOIN crolibertas_accounts a ON d.account_id = a.id
       LEFT JOIN vehicles v ON d.vehicle_id = v.id
       WHERE d.id = ? AND d.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<CrolibertasEncDevice>(row) : null;
}

export function createCrolibertasEncDevice(
  data: {
    serial_number: string;
    barcode?: string;
    device_type?: CrolibertasDeviceType;
    vehicle_category?: CrolibertasVehicleCategory;
    emission_class?: CrolibertasEmissionClass;
    account_id?: number | null;
    vehicle_id?: number | null;
    bound_license_plate?: string;
    plate_country?: string;
    windshield_mounted?: number | boolean;
    esnc_migrated?: number | boolean;
    status?: CrolibertasDeviceStatus;
    notes?: string;
  },
  companyId = 1
): CrolibertasEncDevice {
  const db = getDb();
  const serial = String(data.serial_number || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!serial) {
    throw new Error("Serijski broj ENC uređaja je obavezan.");
  }

  const dup = db
    .prepare(
      "SELECT id FROM crolibertas_enc_devices WHERE company_id = ? AND upper(serial_number) = upper(?)"
    )
    .get(companyId, serial) as { id: number } | undefined;
  if (dup) {
    throw new Error("ENC uređaj s tim serijskim brojem već postoji.");
  }

  const accountId = data.account_id ? Number(data.account_id) : null;
  if (accountId) {
    const acc = getCrolibertasAccountById(accountId, companyId);
    if (!acc) {
      throw new Error("Odabrani Crolibertas račun ne pripada aktivnoj tvrtki.");
    }
  }

  const vehicleId = data.vehicle_id ? Number(data.vehicle_id) : null;
  let boundPlate = normalizeLicensePlate(data.bound_license_plate || "");
  if (vehicleId) {
    const veh = getVehicleById(vehicleId, companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
    if (!boundPlate) {
      boundPlate = normalizeLicensePlate(veh.license_plate);
    }
    db.prepare(
      `UPDATE crolibertas_enc_devices
       SET vehicle_id = NULL,
           bound_license_plate = '',
           status = CASE WHEN status = 'AKTIVAN' THEN 'SLOBODAN' ELSE status END,
           updated_at = datetime('now')
       WHERE company_id = ? AND vehicle_id = ?`
    ).run(companyId, vehicleId);
  }

  const status: CrolibertasDeviceStatus =
    data.status || (vehicleId ? "AKTIVAN" : "SLOBODAN");

  const res = db
    .prepare(
      `INSERT INTO crolibertas_enc_devices (
        company_id, serial_number, barcode, device_type, vehicle_category, emission_class,
        account_id, vehicle_id, bound_license_plate, plate_country,
        windshield_mounted, esnc_migrated, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      serial,
      String(data.barcode || serial).trim(),
      data.device_type || "HAC_ENC",
      data.vehicle_category || "I",
      data.emission_class || "EURO_0_IV",
      accountId,
      vehicleId,
      boundPlate,
      String(data.plate_country || "HR").trim().toUpperCase(),
      data.windshield_mounted === false || data.windshield_mounted === 0 ? 0 : 1,
      data.esnc_migrated === false || data.esnc_migrated === 0 ? 0 : 1,
      status,
      String(data.notes || "").trim()
    );

  return getCrolibertasEncDeviceById(Number(res.lastInsertRowid), companyId)!;
}

export function updateCrolibertasEncDevice(
  id: number,
  data: Partial<{
    serial_number: string;
    barcode: string;
    device_type: CrolibertasDeviceType;
    vehicle_category: CrolibertasVehicleCategory;
    emission_class: CrolibertasEmissionClass;
    account_id: number | null;
    vehicle_id: number | null;
    bound_license_plate: string;
    plate_country: string;
    windshield_mounted: number | boolean;
    esnc_migrated: number | boolean;
    status: CrolibertasDeviceStatus;
    notes: string;
  }>,
  companyId = 1
): CrolibertasEncDevice | null {
  const db = getDb();
  const existing = getCrolibertasEncDeviceById(id, companyId);
  if (!existing) return null;

  const serial =
    data.serial_number !== undefined
      ? String(data.serial_number).trim().toUpperCase().replace(/\s+/g, "")
      : existing.serial_number;
  if (!serial) {
    throw new Error("Serijski broj ENC uređaja je obavezan.");
  }

  const dup = db
    .prepare(
      "SELECT id FROM crolibertas_enc_devices WHERE company_id = ? AND upper(serial_number) = upper(?) AND id != ?"
    )
    .get(companyId, serial, id) as { id: number } | undefined;
  if (dup) {
    throw new Error("Drugi ENC uređaj već koristi taj serijski broj.");
  }

  const accountId =
    data.account_id !== undefined
      ? data.account_id
        ? Number(data.account_id)
        : null
      : existing.account_id;
  if (accountId) {
    const acc = getCrolibertasAccountById(accountId, companyId);
    if (!acc) {
      throw new Error("Odabrani Crolibertas račun ne pripada aktivnoj tvrtki.");
    }
  }

  const vehicleId =
    data.vehicle_id !== undefined
      ? data.vehicle_id
        ? Number(data.vehicle_id)
        : null
      : existing.vehicle_id;

  let boundPlate =
    data.bound_license_plate !== undefined
      ? normalizeLicensePlate(data.bound_license_plate)
      : existing.bound_license_plate;

  if (vehicleId) {
    const veh = getVehicleById(vehicleId, companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
    if (
      data.vehicle_id !== undefined &&
      data.bound_license_plate === undefined
    ) {
      boundPlate = normalizeLicensePlate(veh.license_plate);
    }
    db.prepare(
      `UPDATE crolibertas_enc_devices
       SET vehicle_id = NULL,
           bound_license_plate = '',
           status = CASE WHEN status = 'AKTIVAN' THEN 'SLOBODAN' ELSE status END,
           updated_at = datetime('now')
       WHERE company_id = ? AND vehicle_id = ? AND id != ?`
    ).run(companyId, vehicleId, id);
  } else if (data.vehicle_id === null && data.bound_license_plate === undefined) {
    boundPlate = "";
  }

  const nextStatus: CrolibertasDeviceStatus =
    data.status ??
    (vehicleId && existing.status === "SLOBODAN"
      ? "AKTIVAN"
      : !vehicleId && data.vehicle_id === null && existing.status === "AKTIVAN"
      ? "SLOBODAN"
      : existing.status);

  db.prepare(
    `UPDATE crolibertas_enc_devices SET
      serial_number = ?, barcode = ?, device_type = ?, vehicle_category = ?,
      emission_class = ?, account_id = ?, vehicle_id = ?, bound_license_plate = ?,
      plate_country = ?, windshield_mounted = ?, esnc_migrated = ?, status = ?,
      notes = ?, updated_at = datetime('now')
     WHERE id = ? AND company_id = ?`
  ).run(
    serial,
    data.barcode !== undefined ? String(data.barcode).trim() : existing.barcode,
    data.device_type ?? existing.device_type,
    data.vehicle_category ?? existing.vehicle_category,
    data.emission_class ?? existing.emission_class,
    accountId,
    vehicleId,
    boundPlate,
    data.plate_country !== undefined
      ? String(data.plate_country).trim().toUpperCase()
      : existing.plate_country,
    data.windshield_mounted !== undefined
      ? data.windshield_mounted
        ? 1
        : 0
      : existing.windshield_mounted,
    data.esnc_migrated !== undefined
      ? data.esnc_migrated
        ? 1
        : 0
      : existing.esnc_migrated,
    nextStatus,
    data.notes !== undefined ? String(data.notes).trim() : existing.notes,
    id,
    companyId
  );

  return getCrolibertasEncDeviceById(id, companyId);
}

export function deleteCrolibertasEncDevice(
  id: number,
  companyId = 1
): boolean {
  const db = getDb();
  const res = db
    .prepare(
      "DELETE FROM crolibertas_enc_devices WHERE id = ? AND company_id = ?"
    )
    .run(id, companyId);
  return res.changes > 0;
}

export function listCrolibertasEnrollments(
  companyId = 1
): CrolibertasEnrollment[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT e.*,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate,
              d.serial_number as enc_serial_number,
              a.name as account_name
       FROM crolibertas_enrollments e
       LEFT JOIN vehicles v ON e.vehicle_id = v.id
       LEFT JOIN crolibertas_enc_devices d ON e.enc_device_id = d.id
       LEFT JOIN crolibertas_accounts a ON e.account_id = a.id
       WHERE e.company_id = ?
       ORDER BY e.id ASC`
    )
    .all(companyId);
  return toPlainList<CrolibertasEnrollment>(rows);
}

export function getCrolibertasEnrollmentById(
  id: number,
  companyId = 1
): CrolibertasEnrollment | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT e.*,
              v.make_model as vehicle_make_model,
              v.license_plate as vehicle_license_plate,
              d.serial_number as enc_serial_number,
              a.name as account_name
       FROM crolibertas_enrollments e
       LEFT JOIN vehicles v ON e.vehicle_id = v.id
       LEFT JOIN crolibertas_enc_devices d ON e.enc_device_id = d.id
       LEFT JOIN crolibertas_accounts a ON e.account_id = a.id
       WHERE e.id = ? AND e.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<CrolibertasEnrollment>(row) : null;
}

export function createCrolibertasEnrollment(
  data: {
    vehicle_id?: number | null;
    license_plate: string;
    plate_country?: string;
    vehicle_category?: CrolibertasVehicleCategory;
    emission_class?: CrolibertasEmissionClass;
    max_weight_kg?: number;
    billing_mode?: CrolibertasBillingMode;
    enc_device_id?: number | null;
    account_id?: number | null;
    esnc_status?: CrolibertasEnrollmentStatus;
    enrolled_at?: string;
    valid_until?: string;
    docs_verified?: number | boolean;
    notes?: string;
  },
  companyId = 1
): CrolibertasEnrollment {
  const db = getDb();
  const vehicleId = data.vehicle_id ? Number(data.vehicle_id) : null;
  let licensePlate = normalizeLicensePlate(data.license_plate || "");

  if (vehicleId) {
    const veh = getVehicleById(vehicleId, companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
    const existingForVeh = db
      .prepare(
        "SELECT id FROM crolibertas_enrollments WHERE company_id = ? AND vehicle_id = ?"
      )
      .get(companyId, vehicleId) as { id: number } | undefined;
    if (existingForVeh) {
      throw new Error(
        "Odabrano vozilo već ima ESNC prijavu. Uredite postojeću prijavu."
      );
    }
    if (!licensePlate) {
      licensePlate = normalizeLicensePlate(veh.license_plate);
    }
  }

  if (!licensePlate) {
    throw new Error("Registarska oznaka vozila je obavezna.");
  }

  const category: CrolibertasVehicleCategory = data.vehicle_category || "I";
  const maxWeightKg = Number(data.max_weight_kg ?? (category === "III" || category === "IV" ? 18000 : 2200));
  const billingMode: CrolibertasBillingMode = data.billing_mode || "ALPR";

  if ((category === "III" || category === "IV" || maxWeightKg > 3500) && billingMode === "ALPR") {
    throw new Error(
      "Za vozila teža od 3,5 t (skupina III/IV) ENC uređaj je zakonski obvezan."
    );
  }

  const accountId = data.account_id ? Number(data.account_id) : null;
  if (accountId) {
    const acc = getCrolibertasAccountById(accountId, companyId);
    if (!acc) {
      throw new Error("Odabrani Crolibertas račun ne pripada aktivnoj tvrtki.");
    }
  }

  const encDeviceId =
    billingMode === "ENC" && data.enc_device_id
      ? Number(data.enc_device_id)
      : null;

  if (encDeviceId) {
    const enc = getCrolibertasEncDeviceById(encDeviceId, companyId);
    if (!enc) {
      throw new Error("Odabrani ENC uređaj ne pripada aktivnoj tvrtki.");
    }
    if (
      enc.vehicle_id != null &&
      vehicleId != null &&
      enc.vehicle_id !== vehicleId
    ) {
      throw new Error(
        "Odabrani ENC uređaj je već povezan s drugim vozilom. Prvo ga oslobodite."
      );
    }
  }

  const plateCountry = String(data.plate_country || "HR").trim().toUpperCase();
  const emissionClass: CrolibertasEmissionClass =
    data.emission_class || "EURO_0_IV";

  const res = db
    .prepare(
      `INSERT INTO crolibertas_enrollments (
        company_id, vehicle_id, license_plate, plate_country, vehicle_category,
        emission_class, max_weight_kg, billing_mode, enc_device_id, account_id,
        esnc_status, enrolled_at, valid_until, docs_verified, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      vehicleId,
      licensePlate,
      plateCountry,
      category,
      emissionClass,
      maxWeightKg,
      billingMode,
      encDeviceId,
      accountId,
      data.esnc_status || "UKLJUCENO",
      data.enrolled_at || new Date().toISOString().slice(0, 10),
      String(data.valid_until || "").trim(),
      data.docs_verified === false || data.docs_verified === 0 ? 0 : 1,
      String(data.notes || "").trim()
    );

  if (billingMode === "ENC" && encDeviceId) {
    db.prepare(
      `UPDATE crolibertas_enc_devices
       SET vehicle_id = COALESCE(?, vehicle_id),
           bound_license_plate = ?,
           plate_country = ?,
           account_id = COALESCE(?, account_id),
           status = CASE WHEN status = 'SLOBODAN' THEN 'AKTIVAN' ELSE status END,
           updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(
      vehicleId,
      licensePlate,
      plateCountry,
      accountId,
      encDeviceId,
      companyId
    );
  }

  return getCrolibertasEnrollmentById(Number(res.lastInsertRowid), companyId)!;
}

export function updateCrolibertasEnrollment(
  id: number,
  data: Partial<{
    vehicle_id: number | null;
    license_plate: string;
    plate_country: string;
    vehicle_category: CrolibertasVehicleCategory;
    emission_class: CrolibertasEmissionClass;
    max_weight_kg: number;
    billing_mode: CrolibertasBillingMode;
    enc_device_id: number | null;
    account_id: number | null;
    esnc_status: CrolibertasEnrollmentStatus;
    enrolled_at: string;
    valid_until: string;
    docs_verified: number | boolean;
    notes: string;
  }>,
  companyId = 1
): CrolibertasEnrollment | null {
  const db = getDb();
  const existing = getCrolibertasEnrollmentById(id, companyId);
  if (!existing) return null;

  const vehicleId =
    data.vehicle_id !== undefined
      ? data.vehicle_id
        ? Number(data.vehicle_id)
        : null
      : existing.vehicle_id;

  if (vehicleId) {
    const veh = getVehicleById(vehicleId, companyId);
    if (!veh) {
      throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
    }
    const dup = db
      .prepare(
        "SELECT id FROM crolibertas_enrollments WHERE company_id = ? AND vehicle_id = ? AND id != ?"
      )
      .get(companyId, vehicleId, id) as { id: number } | undefined;
    if (dup) {
      throw new Error("Druga ESNC prijava već koristi ovo vozilo.");
    }
  }

  const licensePlate =
    data.license_plate !== undefined
      ? normalizeLicensePlate(data.license_plate)
      : existing.license_plate;
  if (!licensePlate) {
    throw new Error("Registarska oznaka vozila je obavezna.");
  }

  const category = data.vehicle_category ?? existing.vehicle_category;
  const maxWeightKg =
    data.max_weight_kg !== undefined
      ? Number(data.max_weight_kg)
      : existing.max_weight_kg;
  const billingMode = data.billing_mode ?? existing.billing_mode;

  if (
    (category === "III" || category === "IV" || maxWeightKg > 3500) &&
    billingMode === "ALPR"
  ) {
    throw new Error(
      "Za vozila teža od 3,5 t (skupina III/IV) ENC uređaj je zakonski obvezan."
    );
  }

  const accountId =
    data.account_id !== undefined
      ? data.account_id
        ? Number(data.account_id)
        : null
      : existing.account_id;
  if (accountId) {
    const acc = getCrolibertasAccountById(accountId, companyId);
    if (!acc) {
      throw new Error("Odabrani Crolibertas račun ne pripada aktivnoj tvrtki.");
    }
  }

  const encDeviceId =
    billingMode === "ALPR"
      ? null
      : data.enc_device_id !== undefined
      ? data.enc_device_id
        ? Number(data.enc_device_id)
        : null
      : existing.enc_device_id;

  if (encDeviceId) {
    const enc = getCrolibertasEncDeviceById(encDeviceId, companyId);
    if (!enc) {
      throw new Error("Odabrani ENC uređaj ne pripada aktivnoj tvrtki.");
    }
    if (
      enc.vehicle_id != null &&
      vehicleId != null &&
      enc.vehicle_id !== vehicleId
    ) {
      throw new Error(
        "Odabrani ENC uređaj je već povezan s drugim vozilom. Prvo ga oslobodite."
      );
    }
  }

  const plateCountry =
    data.plate_country !== undefined
      ? String(data.plate_country).trim().toUpperCase()
      : existing.plate_country;

  // Release old ENC if switched away
  if (
    existing.enc_device_id &&
    existing.enc_device_id !== encDeviceId
  ) {
    db.prepare(
      `UPDATE crolibertas_enc_devices
       SET vehicle_id = NULL,
           bound_license_plate = '',
           status = CASE WHEN status = 'AKTIVAN' THEN 'SLOBODAN' ELSE status END,
           updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(existing.enc_device_id, companyId);
  }

  db.prepare(
    `UPDATE crolibertas_enrollments SET
      vehicle_id = ?, license_plate = ?, plate_country = ?, vehicle_category = ?,
      emission_class = ?, max_weight_kg = ?, billing_mode = ?, enc_device_id = ?,
      account_id = ?, esnc_status = ?, enrolled_at = ?, valid_until = ?,
      docs_verified = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ? AND company_id = ?`
  ).run(
    vehicleId,
    licensePlate,
    plateCountry,
    category,
    data.emission_class ?? existing.emission_class,
    maxWeightKg,
    billingMode,
    encDeviceId,
    accountId,
    data.esnc_status ?? existing.esnc_status,
    data.enrolled_at ?? existing.enrolled_at,
    data.valid_until !== undefined
      ? String(data.valid_until).trim()
      : existing.valid_until,
    data.docs_verified !== undefined
      ? data.docs_verified
        ? 1
        : 0
      : existing.docs_verified,
    data.notes !== undefined ? String(data.notes).trim() : existing.notes,
    id,
    companyId
  );

  if (billingMode === "ENC" && encDeviceId) {
    db.prepare(
      `UPDATE crolibertas_enc_devices
       SET vehicle_id = COALESCE(?, vehicle_id),
           bound_license_plate = ?,
           plate_country = ?,
           account_id = COALESCE(?, account_id),
           status = CASE WHEN status = 'SLOBODAN' THEN 'AKTIVAN' ELSE status END,
           updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(
      vehicleId,
      licensePlate,
      plateCountry,
      accountId,
      encDeviceId,
      companyId
    );
  }

  return getCrolibertasEnrollmentById(id, companyId);
}

export function deleteCrolibertasEnrollment(
  id: number,
  companyId = 1
): boolean {
  const db = getDb();
  const res = db
    .prepare(
      "DELETE FROM crolibertas_enrollments WHERE id = ? AND company_id = ?"
    )
    .run(id, companyId);
  return res.changes > 0;
}

export function listCrolibertasTransactions(
  companyId = 1
): CrolibertasTransaction[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT t.*,
              a.name as account_name,
              d.serial_number as enc_serial_number,
              v.make_model as vehicle_make_model,
              o.order_number as travel_order_number
       FROM crolibertas_transactions t
       LEFT JOIN crolibertas_accounts a ON t.account_id = a.id
       LEFT JOIN crolibertas_enc_devices d ON t.enc_device_id = d.id
       LEFT JOIN vehicles v ON t.vehicle_id = v.id
       LEFT JOIN travel_orders o ON t.travel_order_id = o.id
       WHERE t.company_id = ?
       ORDER BY t.tx_date DESC, t.id DESC`
    )
    .all(companyId);
  return toPlainList<CrolibertasTransaction>(rows);
}

export function getCrolibertasTransactionById(
  id: number,
  companyId = 1
): CrolibertasTransaction | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*,
              a.name as account_name,
              d.serial_number as enc_serial_number,
              v.make_model as vehicle_make_model,
              o.order_number as travel_order_number
       FROM crolibertas_transactions t
       LEFT JOIN crolibertas_accounts a ON t.account_id = a.id
       LEFT JOIN crolibertas_enc_devices d ON t.enc_device_id = d.id
       LEFT JOIN vehicles v ON t.vehicle_id = v.id
       LEFT JOIN travel_orders o ON t.travel_order_id = o.id
       WHERE t.id = ? AND t.company_id = ?`
    )
    .get(id, companyId);
  return row ? toPlain<CrolibertasTransaction>(row) : null;
}

export function createCrolibertasTransaction(
  data: {
    tx_type: CrolibertasTxType;
    tx_date?: string;
    account_id?: number | null;
    enrollment_id?: number | null;
    enc_device_id?: number | null;
    vehicle_id?: number | null;
    travel_order_id?: number | null;
    license_plate?: string;
    operator?: CrolibertasOperator;
    highway?: string;
    entry_point?: string;
    exit_point?: string;
    distance_km?: number;
    vehicle_category?: CrolibertasVehicleCategory;
    detection_method?: CrolibertasDetectionMethod;
    payment_channel?: CrolibertasPaymentChannel;
    gross_amount_eur?: number;
    discount_pct?: number;
    amount_eur: number;
    reference_number?: string;
    description?: string;
    syncToTravelOrderExpense?: boolean;
  },
  companyId = 1
): CrolibertasTransaction {
  const db = getDb();

  const txType: CrolibertasTxType = data.tx_type || "PROLAZ";
  const amountEur = round2(Number(data.amount_eur || 0));
  if (txType === "NADOPLATA" && amountEur <= 0) {
    throw new Error("Iznos nadoplate mora biti veći od 0 €.");
  }
  if ((txType === "PROLAZ" || txType === "PENAL") && amountEur < 0) {
    throw new Error("Iznos prolaza ili penala ne može biti negativan.");
  }

  const accountId = data.account_id ? Number(data.account_id) : null;
  const account = accountId
    ? getCrolibertasAccountById(accountId, companyId)
    : null;
  if (accountId && !account) {
    throw new Error("Odabrani Crolibertas račun ne pripada aktivnoj tvrtki.");
  }

  const enrollmentId = data.enrollment_id ? Number(data.enrollment_id) : null;
  if (enrollmentId && !getCrolibertasEnrollmentById(enrollmentId, companyId)) {
    throw new Error("Odabrana ESNC prijava ne pripada aktivnoj tvrtki.");
  }

  const encDeviceId = data.enc_device_id ? Number(data.enc_device_id) : null;
  if (encDeviceId && !getCrolibertasEncDeviceById(encDeviceId, companyId)) {
    throw new Error("Odabrani ENC uređaj ne pripada aktivnoj tvrtki.");
  }

  const vehicleId = data.vehicle_id ? Number(data.vehicle_id) : null;
  if (vehicleId && !getVehicleById(vehicleId, companyId)) {
    throw new Error("Odabrano vozilo ne pripada aktivnoj tvrtki.");
  }

  const travelOrderId = data.travel_order_id
    ? Number(data.travel_order_id)
    : null;
  const travelOrder = travelOrderId
    ? getTravelOrderById(travelOrderId, companyId)
    : null;
  if (travelOrderId && !travelOrder) {
    throw new Error("Odabrani putni nalog ne pripada aktivnoj tvrtki.");
  }

  let balanceAfterEur: number | null = null;
  if (account) {
    if (txType === "NADOPLATA") {
      balanceAfterEur = round2(account.balance_eur + amountEur);
      db.prepare(
        "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
      ).run(balanceAfterEur, account.id, companyId);
    } else if (
      (txType === "PROLAZ" || txType === "PENAL") &&
      account.payment_model === "PREPAID"
    ) {
      balanceAfterEur = round2(account.balance_eur - amountEur);
      db.prepare(
        "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
      ).run(balanceAfterEur, account.id, companyId);
    } else if (
      txType === "KOREKCIJA" &&
      account.payment_model === "PREPAID"
    ) {
      balanceAfterEur = round2(account.balance_eur + amountEur);
      db.prepare(
        "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
      ).run(balanceAfterEur, account.id, companyId);
    }
  }

  const txDate = (data.tx_date || new Date().toISOString().slice(0, 10)).slice(
    0,
    10
  );
  const grossEur =
    data.gross_amount_eur !== undefined
      ? round2(Number(data.gross_amount_eur))
      : amountEur;

  const res = db
    .prepare(
      `INSERT INTO crolibertas_transactions (
        company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id,
        vehicle_id, travel_order_id, license_plate, operator, highway,
        entry_point, exit_point, distance_km, vehicle_category, detection_method,
        payment_channel, gross_amount_eur, discount_pct, amount_eur,
        balance_after_eur, reference_number, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      companyId,
      txType,
      txDate,
      accountId,
      enrollmentId,
      encDeviceId,
      vehicleId,
      travelOrderId,
      normalizeLicensePlate(data.license_plate || ""),
      data.operator || "CROLIBERTAS_UNIFIED",
      String(data.highway || "").trim(),
      String(data.entry_point || "").trim(),
      String(data.exit_point || "").trim(),
      round2(Number(data.distance_km || 0)),
      data.vehicle_category || "I",
      data.detection_method ||
        (txType === "NADOPLATA" ? "KUPNJA_KREDITA" : "ENC_DSRC"),
      data.payment_channel || "",
      grossEur,
      round2(Number(data.discount_pct || 0)),
      amountEur,
      balanceAfterEur,
      String(data.reference_number || "").trim(),
      String(data.description || "").trim()
    );

  const txId = Number(res.lastInsertRowid);

  // Optionally synchronize toll expense directly onto the linked travel order
  if (
    data.syncToTravelOrderExpense &&
    travelOrder &&
    (txType === "PROLAZ" || txType === "PENAL") &&
    amountEur > 0
  ) {
    const expDesc =
      String(data.description || "").trim() ||
      `Crolibertas ${
        data.highway ? `(${data.highway}) ` : ""
      }${data.entry_point || ""}${
        data.exit_point ? ` – ${data.exit_point}` : ""
      }`.trim();
    const receiptNo =
      String(data.reference_number || "").trim() || `CRO-${txId}`;

    db.prepare(
      "INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur) VALUES (?, 'CESTARINA', ?, ?, ?, ?)"
    ).run(travelOrder.id, expDesc, receiptNo, txDate, amountEur);

    const sumRow = db
      .prepare(
        "SELECT COALESCE(SUM(amount_eur), 0) as total FROM travel_expenses WHERE travel_order_id = ?"
      )
      .get(travelOrder.id) as { total: number };
    const newExpensesTotal = round2(Number(sumRow?.total || 0));
    const newTotalAmount = round2(
      Number(travelOrder.per_diem_total_eur || 0) +
        Number(travelOrder.mileage_total_eur || 0) +
        newExpensesTotal
    );
    const newBalanceDue = round2(
      newTotalAmount - Number(travelOrder.advance_payment_eur || 0)
    );

    db.prepare(
      `UPDATE travel_orders
       SET expenses_total_eur = ?, total_amount_eur = ?, balance_due_eur = ?, updated_at = datetime('now')
       WHERE id = ? AND company_id = ?`
    ).run(
      newExpensesTotal,
      newTotalAmount,
      newBalanceDue,
      travelOrder.id,
      companyId
    );
  }

  return getCrolibertasTransactionById(txId, companyId)!;
}

export function deleteCrolibertasTransaction(
  id: number,
  companyId = 1
): boolean {
  const db = getDb();
  const existing = getCrolibertasTransactionById(id, companyId);
  if (!existing) return false;

  if (existing.account_id) {
    const account = getCrolibertasAccountById(existing.account_id, companyId);
    if (account) {
      if (existing.tx_type === "NADOPLATA") {
        const reverted = round2(account.balance_eur - existing.amount_eur);
        db.prepare(
          "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
        ).run(reverted, account.id, companyId);
      } else if (
        (existing.tx_type === "PROLAZ" || existing.tx_type === "PENAL") &&
        account.payment_model === "PREPAID"
      ) {
        const reverted = round2(account.balance_eur + existing.amount_eur);
        db.prepare(
          "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
        ).run(reverted, account.id, companyId);
      } else if (
        existing.tx_type === "KOREKCIJA" &&
        account.payment_model === "PREPAID"
      ) {
        const reverted = round2(account.balance_eur - existing.amount_eur);
        db.prepare(
          "UPDATE crolibertas_accounts SET balance_eur = ?, updated_at = datetime('now') WHERE id = ? AND company_id = ?"
        ).run(reverted, account.id, companyId);
      }
    }
  }

  const res = db
    .prepare(
      "DELETE FROM crolibertas_transactions WHERE id = ? AND company_id = ?"
    )
    .run(id, companyId);
  return res.changes > 0;
}

export function getCrolibertasBundle(
  companyId = 1
): CrolibertasDataBundle {
  return {
    accounts: listCrolibertasAccounts(companyId),
    encDevices: listCrolibertasEncDevices(companyId),
    enrollments: listCrolibertasEnrollments(companyId),
    transactions: listCrolibertasTransactions(companyId),
  };
}

// --- Backup & Restore ---
function buildSingleCompanyBackupData(companyId: number): CompanyBackupData {
  const company = getCompanyById(companyId)!;
  const settings = getCompanySettings(companyId);
  const employees = listEmployees(companyId, false);
  const vehicles = listVehicles(companyId, false);
  const travelOrders = listTravelOrders(companyId);
  const locoTrips = listLocoTrips(companyId);
  const users = listUsers(companyId);
  const crolibertasAccounts = listCrolibertasAccounts(companyId);
  const crolibertasEncDevices = listCrolibertasEncDevices(companyId);
  const crolibertasEnrollments = listCrolibertasEnrollments(companyId);
  const crolibertasTransactions = listCrolibertasTransactions(companyId);

  return {
    company,
    settings,
    employees,
    vehicles,
    travelOrders,
    locoTrips,
    users,
    crolibertasAccounts,
    crolibertasEncDevices,
    crolibertasEnrollments,
    crolibertasTransactions,
  };
}

export function exportCompanyBackup(
  companyId: number,
  exportedBy: string
): BackupPayload {
  return {
    version: "2.0.0",
    exportedAt: new Date().toISOString(),
    exportedBy,
    scope: "company",
    companyData: buildSingleCompanyBackupData(companyId),
  };
}

export function exportFullSystemBackup(exportedBy: string): BackupPayload {
  const companies = listCompanies();
  const allCompaniesData = companies.map((c) =>
    buildSingleCompanyBackupData(c.id)
  );
  const globalUsers = listUsers().filter((u) => u.role === "global_admin");

  return {
    version: "2.0.0",
    exportedAt: new Date().toISOString(),
    exportedBy,
    scope: "all",
    companyData: allCompaniesData[0],
    allCompaniesData,
    globalUsers,
  };
}

function restoreSingleCompanyData(
  targetCompanyId: number,
  data: CompanyBackupData,
  mode: "merge" | "replace"
) {
  const db = getDb();

  if (data.settings) {
    updateCompanySettings(
      {
        name: data.settings.name || data.company?.name || "Tvrtka",
        oib: data.settings.oib || data.company?.oib || "",
        address: data.settings.address ?? data.company?.address ?? "",
        city: data.settings.city ?? data.company?.city ?? "",
        iban: data.settings.iban ?? data.company?.iban ?? "",
        director_name:
          data.settings.director_name ?? data.company?.director_name ?? "",
        order_prefix:
          data.settings.order_prefix ?? data.company?.order_prefix ?? "PN",
        per_diem_full: Number(data.settings.per_diem_full ?? 30),
        per_diem_half: Number(data.settings.per_diem_half ?? 15),
        mileage_rate: Number(data.settings.mileage_rate ?? 0.5),
        min_distance_km: Number(data.settings.min_distance_km ?? 30),
        meal_deduction_one_pct: Number(
          data.settings.meal_deduction_one_pct ?? 30
        ),
        meal_deduction_two_pct: Number(
          data.settings.meal_deduction_two_pct ?? 60
        ),
      },
      targetCompanyId
    );
  }

  if (mode === "replace") {
    db.prepare("DELETE FROM crolibertas_transactions WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM crolibertas_enrollments WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM crolibertas_enc_devices WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM crolibertas_accounts WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM loco_trips WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM travel_orders WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM vehicles WHERE company_id = ?").run(
      targetCompanyId
    );
    db.prepare("DELETE FROM employees WHERE company_id = ?").run(
      targetCompanyId
    );
  }

  const empIdMap = new Map<number, number>();
  const vehIdMap = new Map<number, number>();
  const orderIdMap = new Map<number, number>();
  const accIdMap = new Map<number, number>();
  const encIdMap = new Map<number, number>();
  const enrIdMap = new Map<number, number>();

  let employeesRestored = 0;
  let vehiclesRestored = 0;
  let ordersRestored = 0;
  let locoTripsRestored = 0;
  let crolibertasAccountsRestored = 0;
  let crolibertasEncDevicesRestored = 0;
  let crolibertasEnrollmentsRestored = 0;
  let crolibertasTransactionsRestored = 0;

  for (const emp of data.employees || []) {
    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM employees WHERE company_id = ? AND (oib = ? OR lower(full_name) = lower(?))"
            )
            .get(targetCompanyId, emp.oib, emp.full_name) as
            | { id: number }
            | undefined)
        : undefined;

    if (existing) {
      db.prepare(
        "UPDATE employees SET full_name = ?, oib = ?, job_title = ?, address = ?, active = ? WHERE id = ?"
      ).run(
        emp.full_name,
        emp.oib,
        emp.job_title,
        emp.address || "",
        emp.active ?? 1,
        existing.id
      );
      if (emp.id != null) empIdMap.set(Number(emp.id), existing.id);
      employeesRestored++;
    } else {
      const res = db
        .prepare(
          "INSERT INTO employees (company_id, full_name, oib, job_title, address, active) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(
          targetCompanyId,
          emp.full_name,
          emp.oib,
          emp.job_title,
          emp.address || "",
          emp.active ?? 1
        );
      const newId = Number(res.lastInsertRowid);
      if (emp.id != null) empIdMap.set(Number(emp.id), newId);
      employeesRestored++;
    }
  }

  for (const veh of data.vehicles || []) {
    const mappedEmpId =
      veh.employee_id != null
        ? empIdMap.get(Number(veh.employee_id)) ?? null
        : null;

    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM vehicles WHERE company_id = ? AND upper(license_plate) = upper(?)"
            )
            .get(targetCompanyId, veh.license_plate) as
            | { id: number }
            | undefined)
        : undefined;

    if (existing) {
      db.prepare(
        "UPDATE vehicles SET ownership_type = ?, make_model = ?, license_plate = ?, employee_id = ?, current_odometer = ?, active = ? WHERE id = ?"
      ).run(
        veh.ownership_type,
        veh.make_model,
        veh.license_plate.toUpperCase(),
        mappedEmpId,
        veh.current_odometer || 0,
        veh.active ?? 1,
        existing.id
      );
      if (veh.id != null) vehIdMap.set(Number(veh.id), existing.id);
      vehiclesRestored++;
    } else {
      const res = db
        .prepare(
          "INSERT INTO vehicles (company_id, ownership_type, make_model, license_plate, employee_id, current_odometer, active) VALUES (?, ?, ?, ?, ?, ?, ?)"
        )
        .run(
          targetCompanyId,
          veh.ownership_type,
          veh.make_model,
          veh.license_plate.toUpperCase(),
          mappedEmpId,
          veh.current_odometer || 0,
          veh.active ?? 1
        );
      const newId = Number(res.lastInsertRowid);
      if (veh.id != null) vehIdMap.set(Number(veh.id), newId);
      vehiclesRestored++;
    }
  }

  const fallbackEmp = db
    .prepare(
      "SELECT id FROM employees WHERE company_id = ? ORDER BY id ASC LIMIT 1"
    )
    .get(targetCompanyId) as { id: number } | undefined;

  for (const ord of data.travelOrders || []) {
    const mappedEmpId =
      empIdMap.get(Number(ord.employee_id)) ?? fallbackEmp?.id;
    if (!mappedEmpId) continue;

    const mappedVehId =
      ord.vehicle_id != null
        ? vehIdMap.get(Number(ord.vehicle_id)) ?? null
        : null;

    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM travel_orders WHERE company_id = ? AND order_number = ?"
            )
            .get(targetCompanyId, ord.order_number) as
            | { id: number }
            | undefined)
        : undefined;

    let orderId: number;
    if (existing) {
      db.prepare(
        `UPDATE travel_orders SET
          year = ?, seq_number = ?, status = ?, issue_date = ?, employee_id = ?,
          purpose = ?, origin = ?, destination = ?, distance_km = ?,
          departure_at = ?, return_at = ?, transport_type = ?, vehicle_id = ?,
          odometer_start = ?, odometer_end = ?, total_km = ?,
          one_meal_days = ?, two_meals_days = ?, advance_payment_eur = ?,
          trip_report = ?, per_diem_total_eur = ?, mileage_total_eur = ?,
          expenses_total_eur = ?, total_amount_eur = ?, balance_due_eur = ?,
          approved_by = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        ord.year,
        ord.seq_number,
        ord.status,
        ord.issue_date,
        mappedEmpId,
        ord.purpose,
        ord.origin,
        ord.destination,
        ord.distance_km || 0,
        ord.departure_at,
        ord.return_at,
        ord.transport_type,
        mappedVehId,
        ord.odometer_start || 0,
        ord.odometer_end || 0,
        ord.total_km || 0,
        ord.one_meal_days || 0,
        ord.two_meals_days || 0,
        ord.advance_payment_eur || 0,
        ord.trip_report || "",
        ord.per_diem_total_eur || 0,
        ord.mileage_total_eur || 0,
        ord.expenses_total_eur || 0,
        ord.total_amount_eur || 0,
        ord.balance_due_eur || 0,
        ord.approved_by || "",
        existing.id
      );
      orderId = existing.id;
      db.prepare("DELETE FROM travel_expenses WHERE travel_order_id = ?").run(
        orderId
      );
    } else {
      const res = db
        .prepare(
          `INSERT INTO travel_orders (
            company_id, order_number, year, seq_number, status, issue_date, employee_id,
            purpose, origin, destination, distance_km,
            departure_at, return_at, transport_type, vehicle_id,
            odometer_start, odometer_end, total_km,
            one_meal_days, two_meals_days, advance_payment_eur,
            trip_report, per_diem_total_eur, mileage_total_eur,
            expenses_total_eur, total_amount_eur, balance_due_eur, approved_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          targetCompanyId,
          ord.order_number,
          ord.year,
          ord.seq_number,
          ord.status || "NACRT",
          ord.issue_date,
          mappedEmpId,
          ord.purpose,
          ord.origin,
          ord.destination,
          ord.distance_km || 0,
          ord.departure_at,
          ord.return_at,
          ord.transport_type || "PRIVATNO_VOZILO",
          mappedVehId,
          ord.odometer_start || 0,
          ord.odometer_end || 0,
          ord.total_km || 0,
          ord.one_meal_days || 0,
          ord.two_meals_days || 0,
          ord.advance_payment_eur || 0,
          ord.trip_report || "",
          ord.per_diem_total_eur || 0,
          ord.mileage_total_eur || 0,
          ord.expenses_total_eur || 0,
          ord.total_amount_eur || 0,
          ord.balance_due_eur || 0,
          ord.approved_by || ""
        );
      orderId = Number(res.lastInsertRowid);
    }

    if (ord.id != null) orderIdMap.set(Number(ord.id), orderId);

    if (ord.expenses && ord.expenses.length > 0) {
      const insertExp = db.prepare(
        "INSERT INTO travel_expenses (travel_order_id, category, description, receipt_number, expense_date, amount_eur) VALUES (?, ?, ?, ?, ?, ?)"
      );
      for (const exp of ord.expenses) {
        insertExp.run(
          orderId,
          exp.category,
          exp.description || "",
          exp.receipt_number || "",
          exp.expense_date || "",
          Number(exp.amount_eur) || 0
        );
      }
    }
    ordersRestored++;
  }

  for (const loco of data.locoTrips || []) {
    const mappedEmpId =
      empIdMap.get(Number(loco.employee_id)) ?? fallbackEmp?.id;
    if (!mappedEmpId) continue;

    const mappedVehId =
      loco.vehicle_id != null
        ? vehIdMap.get(Number(loco.vehicle_id)) ?? null
        : null;

    if (mode === "merge") {
      const dup = db
        .prepare(
          "SELECT id FROM loco_trips WHERE company_id = ? AND trip_date = ? AND origin = ? AND destination = ? AND purpose = ?"
        )
        .get(
          targetCompanyId,
          loco.trip_date,
          loco.origin,
          loco.destination,
          loco.purpose
        );
      if (dup) {
        locoTripsRestored++;
        continue;
      }
    }

    db.prepare(
      `INSERT INTO loco_trips (
        company_id, trip_date, employee_id, vehicle_id, origin, destination, purpose,
        odometer_start, odometer_end, distance_km, rate_eur, amount_eur, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      targetCompanyId,
      loco.trip_date,
      mappedEmpId,
      mappedVehId,
      loco.origin,
      loco.destination,
      loco.purpose,
      loco.odometer_start || 0,
      loco.odometer_end || 0,
      loco.distance_km || 0,
      loco.rate_eur || 0.5,
      loco.amount_eur || 0,
      loco.status || "EVIDENTIRANO"
    );
    locoTripsRestored++;
  }

  for (const acc of data.crolibertasAccounts || []) {
    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM crolibertas_accounts WHERE company_id = ? AND (lower(name) = lower(?) OR (account_number != '' AND account_number = ?))"
            )
            .get(targetCompanyId, acc.name, acc.account_number || "") as
            | { id: number }
            | undefined)
        : undefined;

    if (existing) {
      db.prepare(
        `UPDATE crolibertas_accounts SET
          name = ?, account_number = ?, operator = ?, payment_model = ?,
          balance_eur = ?, low_balance_threshold_eur = ?, card_brand = ?,
          card_last4 = ?, card_expiry = ?, discount_pct = ?,
          auto_topup_enabled = ?, auto_topup_amount_eur = ?, status = ?, notes = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        acc.name,
        acc.account_number || "",
        acc.operator || "CROLIBERTAS_UNIFIED",
        acc.payment_model || "PREPAID",
        Number(acc.balance_eur || 0),
        Number(acc.low_balance_threshold_eur ?? 30),
        acc.card_brand || "",
        acc.card_last4 || "",
        acc.card_expiry || "",
        Number(acc.discount_pct ?? 21.74),
        acc.auto_topup_enabled ? 1 : 0,
        Number(acc.auto_topup_amount_eur ?? 50),
        acc.status || "AKTIVAN",
        acc.notes || "",
        existing.id
      );
      if (acc.id != null) accIdMap.set(Number(acc.id), existing.id);
    } else {
      const res = db
        .prepare(
          `INSERT INTO crolibertas_accounts (
            company_id, name, account_number, operator, payment_model,
            balance_eur, low_balance_threshold_eur, card_brand, card_last4, card_expiry,
            discount_pct, auto_topup_enabled, auto_topup_amount_eur, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          targetCompanyId,
          acc.name,
          acc.account_number || "",
          acc.operator || "CROLIBERTAS_UNIFIED",
          acc.payment_model || "PREPAID",
          Number(acc.balance_eur || 0),
          Number(acc.low_balance_threshold_eur ?? 30),
          acc.card_brand || "",
          acc.card_last4 || "",
          acc.card_expiry || "",
          Number(acc.discount_pct ?? 21.74),
          acc.auto_topup_enabled ? 1 : 0,
          Number(acc.auto_topup_amount_eur ?? 50),
          acc.status || "AKTIVAN",
          acc.notes || ""
        );
      const newId = Number(res.lastInsertRowid);
      if (acc.id != null) accIdMap.set(Number(acc.id), newId);
    }
    crolibertasAccountsRestored++;
  }

  for (const enc of data.crolibertasEncDevices || []) {
    const mappedAccId =
      enc.account_id != null
        ? accIdMap.get(Number(enc.account_id)) ?? null
        : null;
    const mappedVehId =
      enc.vehicle_id != null
        ? vehIdMap.get(Number(enc.vehicle_id)) ?? null
        : null;

    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM crolibertas_enc_devices WHERE company_id = ? AND upper(serial_number) = upper(?)"
            )
            .get(targetCompanyId, enc.serial_number) as
            | { id: number }
            | undefined)
        : undefined;

    if (existing) {
      db.prepare(
        `UPDATE crolibertas_enc_devices SET
          barcode = ?, device_type = ?, vehicle_category = ?, emission_class = ?,
          account_id = ?, vehicle_id = ?, bound_license_plate = ?, plate_country = ?,
          windshield_mounted = ?, esnc_migrated = ?, status = ?, notes = ?,
          updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        enc.barcode || enc.serial_number,
        enc.device_type || "HAC_ENC",
        enc.vehicle_category || "I",
        enc.emission_class || "EURO_0_IV",
        mappedAccId,
        mappedVehId,
        normalizeLicensePlate(enc.bound_license_plate || ""),
        enc.plate_country || "HR",
        enc.windshield_mounted ? 1 : 0,
        enc.esnc_migrated ? 1 : 0,
        enc.status || "SLOBODAN",
        enc.notes || "",
        existing.id
      );
      if (enc.id != null) encIdMap.set(Number(enc.id), existing.id);
    } else {
      const res = db
        .prepare(
          `INSERT INTO crolibertas_enc_devices (
            company_id, serial_number, barcode, device_type, vehicle_category, emission_class,
            account_id, vehicle_id, bound_license_plate, plate_country,
            windshield_mounted, esnc_migrated, status, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          targetCompanyId,
          String(enc.serial_number).toUpperCase(),
          enc.barcode || enc.serial_number,
          enc.device_type || "HAC_ENC",
          enc.vehicle_category || "I",
          enc.emission_class || "EURO_0_IV",
          mappedAccId,
          mappedVehId,
          normalizeLicensePlate(enc.bound_license_plate || ""),
          enc.plate_country || "HR",
          enc.windshield_mounted ? 1 : 0,
          enc.esnc_migrated ? 1 : 0,
          enc.status || "SLOBODAN",
          enc.notes || ""
        );
      const newId = Number(res.lastInsertRowid);
      if (enc.id != null) encIdMap.set(Number(enc.id), newId);
    }
    crolibertasEncDevicesRestored++;
  }

  for (const enr of data.crolibertasEnrollments || []) {
    const mappedVehId =
      enr.vehicle_id != null
        ? vehIdMap.get(Number(enr.vehicle_id)) ?? null
        : null;
    const mappedEncId =
      enr.enc_device_id != null
        ? encIdMap.get(Number(enr.enc_device_id)) ?? null
        : null;
    const mappedAccId =
      enr.account_id != null
        ? accIdMap.get(Number(enr.account_id)) ?? null
        : null;

    const existing =
      mode === "merge"
        ? (db
            .prepare(
              "SELECT id FROM crolibertas_enrollments WHERE company_id = ? AND upper(license_plate) = upper(?)"
            )
            .get(targetCompanyId, normalizeLicensePlate(enr.license_plate)) as
            | { id: number }
            | undefined)
        : undefined;

    if (existing) {
      db.prepare(
        `UPDATE crolibertas_enrollments SET
          vehicle_id = ?, license_plate = ?, plate_country = ?, vehicle_category = ?,
          emission_class = ?, max_weight_kg = ?, billing_mode = ?, enc_device_id = ?,
          account_id = ?, esnc_status = ?, enrolled_at = ?, valid_until = ?,
          docs_verified = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        mappedVehId,
        normalizeLicensePlate(enr.license_plate),
        enr.plate_country || "HR",
        enr.vehicle_category || "I",
        enr.emission_class || "EURO_0_IV",
        Number(enr.max_weight_kg || 2200),
        enr.billing_mode || "ALPR",
        mappedEncId,
        mappedAccId,
        enr.esnc_status || "UKLJUCENO",
        enr.enrolled_at || "",
        enr.valid_until || "",
        enr.docs_verified ? 1 : 0,
        enr.notes || "",
        existing.id
      );
      if (enr.id != null) enrIdMap.set(Number(enr.id), existing.id);
    } else {
      const res = db
        .prepare(
          `INSERT INTO crolibertas_enrollments (
            company_id, vehicle_id, license_plate, plate_country, vehicle_category,
            emission_class, max_weight_kg, billing_mode, enc_device_id, account_id,
            esnc_status, enrolled_at, valid_until, docs_verified, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          targetCompanyId,
          mappedVehId,
          normalizeLicensePlate(enr.license_plate),
          enr.plate_country || "HR",
          enr.vehicle_category || "I",
          enr.emission_class || "EURO_0_IV",
          Number(enr.max_weight_kg || 2200),
          enr.billing_mode || "ALPR",
          mappedEncId,
          mappedAccId,
          enr.esnc_status || "UKLJUCENO",
          enr.enrolled_at || "",
          enr.valid_until || "",
          enr.docs_verified ? 1 : 0,
          enr.notes || ""
        );
      const newId = Number(res.lastInsertRowid);
      if (enr.id != null) enrIdMap.set(Number(enr.id), newId);
    }
    crolibertasEnrollmentsRestored++;
  }

  for (const tx of data.crolibertasTransactions || []) {
    const mappedAccId =
      tx.account_id != null
        ? accIdMap.get(Number(tx.account_id)) ?? null
        : null;
    const mappedEnrId =
      tx.enrollment_id != null
        ? enrIdMap.get(Number(tx.enrollment_id)) ?? null
        : null;
    const mappedEncId =
      tx.enc_device_id != null
        ? encIdMap.get(Number(tx.enc_device_id)) ?? null
        : null;
    const mappedVehId =
      tx.vehicle_id != null
        ? vehIdMap.get(Number(tx.vehicle_id)) ?? null
        : null;
    const mappedOrdId =
      tx.travel_order_id != null
        ? orderIdMap.get(Number(tx.travel_order_id)) ?? null
        : null;

    if (mode === "merge") {
      const dup = db
        .prepare(
          "SELECT id FROM crolibertas_transactions WHERE company_id = ? AND tx_type = ? AND tx_date = ? AND amount_eur = ? AND reference_number = ? AND description = ?"
        )
        .get(
          targetCompanyId,
          tx.tx_type,
          tx.tx_date,
          Number(tx.amount_eur || 0),
          tx.reference_number || "",
          tx.description || ""
        );
      if (dup) {
        crolibertasTransactionsRestored++;
        continue;
      }
    }

    db.prepare(
      `INSERT INTO crolibertas_transactions (
        company_id, tx_type, tx_date, account_id, enrollment_id, enc_device_id,
        vehicle_id, travel_order_id, license_plate, operator, highway,
        entry_point, exit_point, distance_km, vehicle_category, detection_method,
        payment_channel, gross_amount_eur, discount_pct, amount_eur,
        balance_after_eur, reference_number, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      targetCompanyId,
      tx.tx_type || "PROLAZ",
      tx.tx_date,
      mappedAccId,
      mappedEnrId,
      mappedEncId,
      mappedVehId,
      mappedOrdId,
      normalizeLicensePlate(tx.license_plate || ""),
      tx.operator || "CROLIBERTAS_UNIFIED",
      tx.highway || "",
      tx.entry_point || "",
      tx.exit_point || "",
      Number(tx.distance_km || 0),
      tx.vehicle_category || "I",
      tx.detection_method || "ENC_DSRC",
      tx.payment_channel || "",
      Number(tx.gross_amount_eur || 0),
      Number(tx.discount_pct || 0),
      Number(tx.amount_eur || 0),
      tx.balance_after_eur ?? null,
      tx.reference_number || "",
      tx.description || ""
    );
    crolibertasTransactionsRestored++;
  }

  return {
    employeesRestored,
    vehiclesRestored,
    ordersRestored,
    locoTripsRestored,
    crolibertasAccountsRestored,
    crolibertasEncDevicesRestored,
    crolibertasEnrollmentsRestored,
    crolibertasTransactionsRestored,
  };
}

export function restoreBackup(
  payload: BackupPayload,
  options: {
    mode: "merge" | "replace";
    targetCompanyId: number;
    isGlobalAdmin: boolean;
  }
) {
  const db = getDb();

  if (!options.isGlobalAdmin) {
    if (
      payload.scope === "all" ||
      (Array.isArray(payload.globalUsers) && payload.globalUsers.length > 0) ||
      (Array.isArray(payload.allCompaniesData) &&
        payload.allCompaniesData.length > 0)
    ) {
      throw new Error(
        "FORBIDDEN: Samo globalni administrator može vratiti sigurnosnu kopiju cijelog sustava."
      );
    }
  }

  if (
    options.isGlobalAdmin &&
    payload.scope === "all" &&
    Array.isArray(payload.allCompaniesData) &&
    payload.allCompaniesData.length > 0
  ) {
    let totalEmp = 0;
    let totalVeh = 0;
    let totalOrd = 0;
    let totalLoco = 0;
    let totalCroAcc = 0;
    let totalCroEnc = 0;
    let totalCroEnr = 0;
    let totalCroTx = 0;
    let companiesRestored = 0;

    for (const compData of payload.allCompaniesData) {
      const existingComp = db
        .prepare("SELECT id FROM companies WHERE oib = ? OR id = ?")
        .get(compData.company?.oib || "", compData.company?.id || 0) as
        | { id: number }
        | undefined;

      let compId: number;
      if (existingComp) {
        compId = existingComp.id;
      } else {
        const created = createCompany({
          name: compData.company?.name || "Nova tvrtka",
          oib: compData.company?.oib || "00000000000",
          address: compData.company?.address || "",
          city: compData.company?.city || "",
          iban: compData.company?.iban || "",
          director_name: compData.company?.director_name || "",
          order_prefix: compData.company?.order_prefix || "PN",
        });
        compId = created.id;
      }

      const res = restoreSingleCompanyData(compId, compData, options.mode);
      totalEmp += res.employeesRestored;
      totalVeh += res.vehiclesRestored;
      totalOrd += res.ordersRestored;
      totalLoco += res.locoTripsRestored;
      totalCroAcc += res.crolibertasAccountsRestored;
      totalCroEnc += res.crolibertasEncDevicesRestored;
      totalCroEnr += res.crolibertasEnrollmentsRestored;
      totalCroTx += res.crolibertasTransactionsRestored;
      companiesRestored++;
    }

    return {
      employeesRestored: totalEmp,
      vehiclesRestored: totalVeh,
      ordersRestored: totalOrd,
      locoTripsRestored: totalLoco,
      crolibertasAccountsRestored: totalCroAcc,
      crolibertasEncDevicesRestored: totalCroEnc,
      crolibertasEnrollmentsRestored: totalCroEnr,
      crolibertasTransactionsRestored: totalCroTx,
      companiesRestored,
    };
  }

  const singleData =
    payload.companyData ||
    (options.isGlobalAdmin && Array.isArray(payload.allCompaniesData)
      ? payload.allCompaniesData[0]
      : undefined);

  if (!singleData) {
    throw new Error("Neispravan format sigurnosne kopije (nedostaje companyData).");
  }

  const res = restoreSingleCompanyData(
    options.targetCompanyId,
    singleData,
    options.mode
  );
  return {
    ...res,
    companiesRestored: 1,
  };
}
