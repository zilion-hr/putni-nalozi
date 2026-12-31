import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "..");

const TEST_DB_PATH = path.join(
  os.tmpdir(),
  `putni-nalozi-crolibertas-test-${process.pid}-${Date.now()}.db`
);
process.env.PUTNI_NALOZI_DB_PATH = TEST_DB_PATH;

const NEXT_SERVER_SHIM = `data:text/javascript,${encodeURIComponent(`
export class NextResponse extends Response {
  static json(body, init = {}) {
    const headers = new Headers(init.headers || {});
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new Response(JSON.stringify(body), {
      ...init,
      status: init.status ?? 200,
      headers,
    });
  }
}
`)}`;

module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return { url: NEXT_SERVER_SHIM, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const targetPath = path.join(SRC_ROOT, specifier.slice(2));
      const withTs = targetPath.endsWith(".ts")
        ? targetPath
        : `${targetPath}.ts`;
      if (fs.existsSync(withTs)) {
        return { url: pathToFileURL(withTs).href, shortCircuit: true };
      }
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidateTs = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(candidateTs)) {
        return { url: pathToFileURL(candidateTs).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

import {
  calculateCrolibertasToll,
  evaluateFleetCompliance,
  evaluateVehicleCompliance,
  exportCrolibertasTransactionsToCsv,
  formatHub3Reference,
  getCardExpiryStatus,
  inferOperatorFromHighways,
  normalizeLicensePlate,
  validateEncSerial,
  validateLicensePlate,
} from "./crolibertas.ts";
import { ALL_PERMISSIONS } from "./auth.ts";
import type {
  CrolibertasAccount,
  CrolibertasEncDevice,
  CrolibertasEnrollment,
  Vehicle,
} from "./types.ts";

after(() => {
  for (const suffix of ["", "-wal", "-shm"]) {
    const target = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // Ignore cleanup failure in temp dir
      }
    }
  }
});

describe("Crolibertas (ESNC) — domenska pravila i usklađenost voznog parka", () => {
  it("normalizira i validira hrvatske i strane registarske oznake te serijske brojeve ENC uređaja", () => {
    assert.equal(normalizeLicensePlate("  zg 4582—hr "), "ZG-4582-HR");
    assert.equal(normalizeLicensePlate("ri--123 a"), "RI-123-A");

    assert.equal(validateLicensePlate("zg 4582 hr", "HR").valid, true);
    assert.equal(
      validateLicensePlate("zg 4582 hr", "HR").normalized,
      "ZG-4582-HR"
    );
    assert.equal(validateLicensePlate("RI-123-A", "HR").valid, true);
    assert.equal(validateLicensePlate("ST-999-AB", "HR").valid, true);
    assert.equal(validateLicensePlate("DE-M-4821", "DE").valid, true);
    assert.equal(validateLicensePlate("", "HR").valid, false);
    assert.equal(validateLicensePlate("AB", "HR").valid, false);
    assert.equal(validateLicensePlate("123456", "HR").valid, false);

    const encOk = validateEncSerial("  4200 1847 2910 ");
    assert.equal(encOk.valid, true);
    assert.equal(encOk.normalized, "420018472910");
    assert.equal(validateEncSerial("EETS-HR-00112233").valid, true);
    assert.equal(validateEncSerial("12345").valid, false);
    assert.equal(validateEncSerial("4200@BAD").valid, false);

    assert.equal(formatHub3Reference("HAC-110482-2026"), "1104822026");
    assert.equal(formatHub3Reference("1234567890129999"), "123456789012");
    assert.equal(formatHub3Reference("NO-DIGITS"), "");
  });

  it("provjerava istek platnih kartica (čl. 17.) i automatski prepoznaje upravitelja iz autocesta", () => {
    const ref = new Date("2026-12-13T12:00:00Z");

    assert.equal(getCardExpiryStatus("2025-11", ref).status, "EXPIRED");
    assert.equal(getCardExpiryStatus("11/25", ref).status, "EXPIRED");
    assert.equal(getCardExpiryStatus("2027-01", ref).status, "EXPIRING_SOON");
    assert.equal(getCardExpiryStatus("01/27", ref).status, "EXPIRING_SOON");
    assert.equal(getCardExpiryStatus("2028-12", ref).status, "OK");
    assert.equal(getCardExpiryStatus("12/2028", ref).status, "OK");
    assert.equal(getCardExpiryStatus("", ref).status, "NONE");
    assert.equal(getCardExpiryStatus("neispravno", ref).status, "NONE");

    assert.equal(inferOperatorFromHighways(["A1"]), "HAC");
    assert.equal(inferOperatorFromHighways(["A3/A5"]), "HAC");
    assert.equal(inferOperatorFromHighways(["A8", "A9"]), "BINA_ISTRA");
    assert.equal(inferOperatorFromHighways(["A2"]), "AZM");
    assert.equal(
      inferOperatorFromHighways(["A1/A6/A8/A9"]),
      "CROLIBERTAS_UNIFIED"
    );
    assert.equal(
      inferOperatorFromHighways(["A1", "A2"]),
      "CROLIBERTAS_UNIFIED"
    );
  });

  it("ispravno obračunava Crolibertas cestarinu (ENC 21,74%, zimski 33,48%, EURO V/VI teška vozila i ALPR 0%)", () => {
    const alprCat1 = calculateCrolibertasToll({
      baseCat1TollEur: 24.0,
      vehicleCategory: "I",
      billingMode: "ALPR",
    });
    assert.equal(alprCat1.grossTollEur, 24.0);
    assert.equal(alprCat1.effectiveDiscountPct, 0);
    assert.equal(alprCat1.netTollEur, 24.0);

    const encCat1 = calculateCrolibertasToll({
      baseCat1TollEur: 24.0,
      vehicleCategory: "I",
      billingMode: "ENC",
    });
    assert.equal(encCat1.grossTollEur, 24.0);
    assert.equal(encCat1.effectiveDiscountPct, 21.74);
    assert.equal(encCat1.discountAmountEur, 5.22);
    assert.equal(encCat1.netTollEur, 18.78);

    const winterCat1 = calculateCrolibertasToll({
      baseCat1TollEur: 24.0,
      vehicleCategory: "I",
      billingMode: "ENC",
      applyWinterDiscount: true,
    });
    assert.equal(winterCat1.effectiveDiscountPct, 33.48);
    assert.equal(winterCat1.netTollEur, 15.96);

    const roundTripCalc = calculateCrolibertasToll({
      baseCat1TollEur: 24.0,
      vehicleCategory: "I",
      billingMode: "ENC",
      roundTrip: true,
    });
    assert.equal(roundTripCalc.grossTollEur, 48.0);
    assert.equal(roundTripCalc.netTollEur, 37.56);

    const heavyEuro5 = calculateCrolibertasToll({
      baseCat1TollEur: 20.0,
      vehicleCategory: "III",
      billingMode: "ENC",
      emissionClass: "EURO_V_EEV",
    });
    assert.equal(heavyEuro5.categoryMultiplier, 2.3);
    assert.equal(heavyEuro5.grossTollEur, 46.0);
    assert.equal(heavyEuro5.effectiveDiscountPct, 24.74);

    const heavyEuro6 = calculateCrolibertasToll({
      baseCat1TollEur: 20.0,
      vehicleCategory: "IV",
      billingMode: "ENC",
      emissionClass: "EURO_VI",
    });
    assert.equal(heavyEuro6.categoryMultiplier, 3.45);
    assert.equal(heavyEuro6.grossTollEur, 69.0);
    assert.equal(heavyEuro6.effectiveDiscountPct, 28.74);
  });

  it("evaluira zelenu/žutu traku i zakonske blokade (čl. 16, 17, 19, 20) te flotu", () => {
    const refDate = new Date("2026-12-13T12:00:00Z");

    const v1: Vehicle = {
      id: 1,
      ownership_type: "SLUZBENO",
      make_model: "Škoda Octavia",
      license_plate: "ZG-4582-HR",
      employee_id: null,
      current_odometer: 10000,
      active: 1,
    };
    const v2: Vehicle = {
      id: 2,
      ownership_type: "PRIVATNO",
      make_model: "VW Golf",
      license_plate: "ZG-1111-AB",
      employee_id: null,
      current_odometer: 20000,
      active: 1,
    };
    const v3: Vehicle = {
      id: 3,
      ownership_type: "SLUZBENO",
      make_model: "MAN TGS (>3.5t)",
      license_plate: "ZG-9000-ZZ",
      employee_id: null,
      current_odometer: 50000,
      active: 1,
    };

    const accActive: CrolibertasAccount = {
      id: 1,
      name: "HAC Prepaid",
      account_number: "110042819901",
      operator: "CROLIBERTAS_UNIFIED",
      payment_model: "PREPAID",
      balance_eur: 150,
      low_balance_threshold_eur: 25,
      card_brand: "",
      card_last4: "",
      card_expiry: "",
      discount_pct: 21.74,
      auto_topup_enabled: 0,
      auto_topup_amount_eur: 0,
      status: "AKTIVAN",
      notes: "",
    };

    const accExpiredCard: CrolibertasAccount = {
      id: 2,
      name: "Istekla kartica",
      account_number: "990011223344",
      operator: "HAC",
      payment_model: "POSTPAID_CARD",
      balance_eur: 0,
      low_balance_threshold_eur: 0,
      card_brand: "Visa",
      card_last4: "4242",
      card_expiry: "2025-10",
      discount_pct: 21.74,
      auto_topup_enabled: 0,
      auto_topup_amount_eur: 0,
      status: "AKTIVAN",
      notes: "",
    };

    const enc1: CrolibertasEncDevice = {
      id: 1,
      serial_number: "420018472910",
      barcode: "420018472910",
      device_type: "HAC_ENC",
      vehicle_category: "I",
      emission_class: "EURO_0_IV",
      account_id: 1,
      vehicle_id: 1,
      bound_license_plate: "ZG-4582-HR",
      plate_country: "HR",
      windshield_mounted: 1,
      esnc_migrated: 1,
      status: "AKTIVAN",
      notes: "",
    };

    const enr1: CrolibertasEnrollment = {
      id: 1,
      vehicle_id: 1,
      license_plate: "ZG-4582-HR",
      plate_country: "HR",
      vehicle_category: "I",
      emission_class: "EURO_0_IV",
      max_weight_kg: 1950,
      billing_mode: "ENC",
      enc_device_id: 1,
      account_id: 1,
      esnc_status: "UKLJUCENO",
      enrolled_at: "2026-11-01",
      valid_until: "",
      docs_verified: 1,
      notes: "",
    };

    // Green lane
    const green = evaluateVehicleCompliance(
      { vehicle: v1, enrollment: enr1, encDevice: enc1, account: accActive },
      refDate
    );
    assert.equal(green.laneStatus, "ZELENA_TRAKA");
    assert.equal(green.readyForEsnc, true);
    assert.equal(green.issues.length, 0);

    // Light vehicle unenrolled -> Yellow lane
    const yellow = evaluateVehicleCompliance(
      { vehicle: v2, enrollment: null, encDevice: null, account: null },
      refDate
    );
    assert.equal(yellow.laneStatus, "ZUTA_TRAKA");
    assert.equal(yellow.readyForEsnc, false);

    // Expired card -> Blocked (Art. 17)
    const expiredCardComp = evaluateVehicleCompliance(
      {
        vehicle: v1,
        enrollment: enr1,
        encDevice: enc1,
        account: accExpiredCard,
      },
      refDate
    );
    assert.equal(expiredCardComp.laneStatus, "ZABRANJEN_ULAZ");
    assert.ok(expiredCardComp.issues.some((i) => i.code === "CARD_EXPIRED"));

    // Plate mismatch on ENC -> Blocked (Art. 19)
    const mismatchComp = evaluateVehicleCompliance(
      {
        vehicle: v1,
        enrollment: enr1,
        encDevice: { ...enc1, bound_license_plate: "ST-000-AA" },
        account: accActive,
      },
      refDate
    );
    assert.equal(mismatchComp.laneStatus, "ZABRANJEN_ULAZ");
    assert.ok(mismatchComp.issues.some((i) => i.code === "PLATE_MISMATCH"));

    // Heavy vehicle with ALPR -> Blocked (Art. 16)
    const heavyEnr: CrolibertasEnrollment = {
      ...enr1,
      id: 3,
      vehicle_id: 3,
      license_plate: "ZG-9000-ZZ",
      vehicle_category: "III",
      max_weight_kg: 18000,
      billing_mode: "ALPR",
      enc_device_id: null,
      docs_verified: 0,
    };
    const heavyBlocked = evaluateVehicleCompliance(
      {
        vehicle: v3,
        enrollment: heavyEnr,
        encDevice: null,
        account: accActive,
      },
      refDate
    );
    assert.equal(heavyBlocked.laneStatus, "ZABRANJEN_ULAZ");
    assert.ok(
      heavyBlocked.issues.some((i) => i.code === "HEAVY_VEHICLE_REQUIRES_ENC")
    );
    assert.ok(
      heavyBlocked.issues.some((i) => i.code === "DOCS_NOT_VERIFIED")
    );

    // Empty prepaid balance -> Blocked
    const emptyPrepaid = evaluateVehicleCompliance(
      {
        vehicle: v1,
        enrollment: enr1,
        encDevice: enc1,
        account: { ...accActive, balance_eur: 0 },
      },
      refDate
    );
    assert.equal(emptyPrepaid.laneStatus, "ZABRANJEN_ULAZ");
    assert.ok(
      emptyPrepaid.issues.some((i) => i.code === "ZERO_PREPAID_BALANCE")
    );

    // Fleet aggregation
    const fleet = evaluateFleetCompliance(
      [v1, v2, v3],
      {
        accounts: [accActive],
        encDevices: [
          enc1,
          { ...enc1, id: 2, serial_number: "420099998888", vehicle_id: null, bound_license_plate: "", status: "SLOBODAN" },
        ],
        enrollments: [enr1, heavyEnr],
        transactions: [],
      },
      refDate
    );
    assert.equal(fleet.totalEvaluated, 3);
    assert.equal(fleet.greenCount, 1);
    assert.equal(fleet.yellowCount, 1);
    assert.equal(fleet.blockedCount, 1);
    assert.equal(fleet.activeEncCount, 1);
    assert.equal(fleet.freeEncCount, 1);
    assert.equal(fleet.totalPrepaidBalanceEur, 150);
  });

  it("izvozi CSV prolaze uz UTF-8 BOM, ; razdjelnik i zaštitu od CSV formula injekcije", () => {
    const csv = exportCrolibertasTransactionsToCsv([
      {
        id: 1,
        tx_type: "PROLAZ",
        tx_date: "2026-12-10",
        account_id: 1,
        account_name: "HAC Prepaid",
        enrollment_id: 1,
        enc_device_id: 1,
        enc_serial_number: "420018472910",
        vehicle_id: 1,
        travel_order_id: 1,
        travel_order_number: "PN-2026-001",
        license_plate: "ZG-4582-HR",
        operator: "HAC",
        highway: "A1",
        entry_point: "Zagreb (Lučko)",
        exit_point: "Split (Dugopolje)",
        distance_km: 410,
        vehicle_category: "I",
        detection_method: "ENC_DSRC",
        payment_channel: "",
        gross_amount_eur: 24.0,
        discount_pct: 21.74,
        amount_eur: 18.78,
        balance_after_eur: 131.22,
        reference_number: "",
        description: "=CMD('calc');malicious",
      },
    ]);

    assert.ok(csv.startsWith("\uFEFF"));
    assert.ok(csv.includes("18,78"));
    assert.ok(csv.includes("21,74"));
    assert.ok(csv.includes("\"'=CMD('calc');malicious\""));
  });
});

describe("Crolibertas (ESNC) — DB i HTTP API integracija, RBAC, IDOR i nadoplate/prolazi", () => {
  it("izvršava cjeloviti E2E i sigurnosni audit svih 9 Crolibertas ruta u izoliranoj bazi", async () => {
    const db = await import("./db.ts");
    const loginRoute = await import("../app/api/auth/login/route.ts");
    const usersRoute = await import("../app/api/users/route.ts");
    const companiesRoute = await import("../app/api/companies/route.ts");
    const companyByIdRoute = await import("../app/api/companies/[id]/route.ts");
    const employeesRoute = await import("../app/api/employees/route.ts");
    const vehiclesRoute = await import("../app/api/vehicles/route.ts");
    const ordersRoute = await import("../app/api/travel-orders/route.ts");
    const orderByIdRoute = await import("../app/api/travel-orders/[id]/route.ts");
    const backupRoute = await import("../app/api/backup/route.ts");
    const restoreRoute = await import("../app/api/restore/route.ts");

    const croBundleRoute = await import("../app/api/crolibertas/route.ts");
    const croAccRoute = await import("../app/api/crolibertas/accounts/route.ts");
    const croAccByIdRoute = await import(
      "../app/api/crolibertas/accounts/[id]/route.ts"
    );
    const croEncRoute = await import("../app/api/crolibertas/enc/route.ts");
    const croEncByIdRoute = await import(
      "../app/api/crolibertas/enc/[id]/route.ts"
    );
    const croEnrRoute = await import(
      "../app/api/crolibertas/enrollments/route.ts"
    );
    const croEnrByIdRoute = await import(
      "../app/api/crolibertas/enrollments/[id]/route.ts"
    );
    const croTxRoute = await import(
      "../app/api/crolibertas/transactions/route.ts"
    );
    const croTxByIdRoute = await import(
      "../app/api/crolibertas/transactions/[id]/route.ts"
    );

    type RouteMod = Record<
      string,
      (req: Request, ctx?: { params: Promise<{ id: string }> }) => Promise<Response>
    >;

    async function apiCall(
      urlPath: string,
      opts: { method?: string; cookie?: string; body?: unknown } = {}
    ) {
      const method = (opts.method || "GET").toUpperCase();
      const fullUrl = `http://localhost:3000${urlPath}`;
      const pathname = new URL(fullUrl).pathname;
      const headers: Record<string, string> = {};
      if (opts.cookie) headers["cookie"] = opts.cookie;
      if (opts.body !== undefined) {
        headers["content-type"] = "application/json";
      }

      const req = new Request(fullUrl, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });

      let mod: RouteMod | null = null;
      let idParam: string | null = null;

      if (pathname === "/api/auth/login") mod = loginRoute as unknown as RouteMod;
      else if (pathname === "/api/users") mod = usersRoute as unknown as RouteMod;
      else if (pathname === "/api/companies")
        mod = companiesRoute as unknown as RouteMod;
      else if (/^\/api\/companies\/(\d+)$/.test(pathname)) {
        mod = companyByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      } else if (pathname === "/api/employees")
        mod = employeesRoute as unknown as RouteMod;
      else if (pathname === "/api/vehicles")
        mod = vehiclesRoute as unknown as RouteMod;
      else if (pathname === "/api/travel-orders")
        mod = ordersRoute as unknown as RouteMod;
      else if (/^\/api\/travel-orders\/(\d+)$/.test(pathname)) {
        mod = orderByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      } else if (pathname === "/api/backup")
        mod = backupRoute as unknown as RouteMod;
      else if (pathname === "/api/restore")
        mod = restoreRoute as unknown as RouteMod;
      else if (pathname === "/api/crolibertas")
        mod = croBundleRoute as unknown as RouteMod;
      else if (pathname === "/api/crolibertas/accounts")
        mod = croAccRoute as unknown as RouteMod;
      else if (/^\/api\/crolibertas\/accounts\/(\d+)$/.test(pathname)) {
        mod = croAccByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      } else if (pathname === "/api/crolibertas/enc")
        mod = croEncRoute as unknown as RouteMod;
      else if (/^\/api\/crolibertas\/enc\/(\d+)$/.test(pathname)) {
        mod = croEncByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      } else if (pathname === "/api/crolibertas/enrollments")
        mod = croEnrRoute as unknown as RouteMod;
      else if (/^\/api\/crolibertas\/enrollments\/(\d+)$/.test(pathname)) {
        mod = croEnrByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      } else if (pathname === "/api/crolibertas/transactions")
        mod = croTxRoute as unknown as RouteMod;
      else if (/^\/api\/crolibertas\/transactions\/(\d+)$/.test(pathname)) {
        mod = croTxByIdRoute as unknown as RouteMod;
        idParam = pathname.split("/").pop()!;
      }

      if (!mod || typeof mod[method] !== "function") {
        throw new Error(`No handler for ${method} ${pathname}`);
      }
      const res =
        idParam !== null
          ? await mod[method](req, { params: Promise.resolve({ id: idParam }) })
          : await mod[method](req);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      return { status: res.status, headers: res.headers, data };
    }

    async function apiLogin(email: string, password: string) {
      const res = await apiCall("/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
      const cookie = res.headers.get("set-cookie")?.split(";")[0] || "";
      return { ...res, cookie };
    }

    // 1. Unauthenticated 401 checks
    for (const [method, url] of [
      ["GET", "/api/crolibertas"],
      ["GET", "/api/crolibertas/accounts"],
      ["POST", "/api/crolibertas/accounts"],
      ["GET", "/api/crolibertas/accounts/1"],
      ["PATCH", "/api/crolibertas/accounts/1"],
      ["DELETE", "/api/crolibertas/accounts/1"],
      ["GET", "/api/crolibertas/enc"],
      ["POST", "/api/crolibertas/enc"],
      ["PATCH", "/api/crolibertas/enc/1"],
      ["GET", "/api/crolibertas/enrollments"],
      ["POST", "/api/crolibertas/enrollments"],
      ["GET", "/api/crolibertas/transactions"],
      ["POST", "/api/crolibertas/transactions"],
      ["DELETE", "/api/crolibertas/transactions/1"],
    ] as Array<[string, string]>) {
      const res = await apiCall(url, { method, body: method === "GET" || method === "DELETE" ? undefined : {} });
      assert.equal(res.status, 401, `Expected 401 on ${method} ${url}`);
    }

    const globalCookie = (await apiLogin("admin@sustav.hr", "admin123")).cookie;
    const c1Bundle = await apiCall("/api/crolibertas", { cookie: globalCookie });
    assert.equal(c1Bundle.status, 200);
    assert.ok(c1Bundle.data.accounts.length >= 1);
    assert.ok(c1Bundle.data.encDevices.length >= 1);
    assert.ok(c1Bundle.data.enrollments.length >= 1);

    let compAId: number | null = null;
    let compBId: number | null = null;

    try {
      // Create isolated Company A & Company B
      const compA = await apiCall("/api/companies", {
        method: "POST",
        cookie: globalCookie,
        body: { name: "Crolibertas Test A d.o.o.", oib: "77889900112", city: "Zagreb" },
      });
      assert.equal(compA.status, 201);
      compAId = compA.data.id;

      const compB = await apiCall("/api/companies", {
        method: "POST",
        cookie: globalCookie,
        body: { name: "Crolibertas Test B d.o.o.", oib: "99887766554", city: "Split" },
      });
      assert.equal(compB.status, 201);
      compBId = compB.data.id;

      // Users in Company A & B
      const adminARes = await apiCall("/api/users", {
        method: "POST",
        cookie: globalCookie,
        body: {
          email: "cro.admin.a@test.hr",
          password: "secret123",
          full_name: "Admin A",
          role: "company_admin",
          company_id: compAId,
        },
      });
      assert.equal(adminARes.status, 201);

      const noCroUserRes = await apiCall("/api/users", {
        method: "POST",
        cookie: globalCookie,
        body: {
          email: "cro.denied@test.hr",
          password: "secret123",
          full_name: "No Crolibertas User",
          role: "user",
          company_id: compAId,
          permissions: { ...ALL_PERMISSIONS, canManageCrolibertas: false },
        },
      });
      assert.equal(noCroUserRes.status, 201);

      const croOnlyUserRes = await apiCall("/api/users", {
        method: "POST",
        cookie: globalCookie,
        body: {
          email: "cro.only@test.hr",
          password: "secret123",
          full_name: "Crolibertas Without Orders User",
          role: "user",
          company_id: compAId,
          permissions: {
            ...ALL_PERMISSIONS,
            canManageCrolibertas: true,
            canManageTravelOrders: false,
          },
        },
      });
      assert.equal(croOnlyUserRes.status, 201);

      const adminBRes = await apiCall("/api/users", {
        method: "POST",
        cookie: globalCookie,
        body: {
          email: "cro.admin.b@test.hr",
          password: "secret123",
          full_name: "Admin B",
          role: "company_admin",
          company_id: compBId,
        },
      });
      assert.equal(adminBRes.status, 201);

      const adminACookie = (await apiLogin("cro.admin.a@test.hr", "secret123")).cookie;
      const noCroCookie = (await apiLogin("cro.denied@test.hr", "secret123")).cookie;
      const croOnlyCookie = (await apiLogin("cro.only@test.hr", "secret123")).cookie;
      const adminBCookie = (await apiLogin("cro.admin.b@test.hr", "secret123")).cookie;

      // Seed employee, 2 vehicles & 1 travel order in Company A
      const empA = await apiCall("/api/employees", {
        method: "POST",
        cookie: adminACookie,
        body: { full_name: "Ana Vozač", oib: "12345678901", job_title: "Vozač" },
      });
      const vehA1 = await apiCall("/api/vehicles", {
        method: "POST",
        cookie: adminACookie,
        body: { ownership_type: "SLUZBENO", make_model: "VW Passat", license_plate: "ZG-7777-CR", current_odometer: 10000 },
      });
      const vehA2 = await apiCall("/api/vehicles", {
        method: "POST",
        cookie: adminACookie,
        body: { ownership_type: "SLUZBENO", make_model: "Iveco Daily", license_plate: "ZG-8888-CR", current_odometer: 20000 },
      });
      const orderA = await apiCall("/api/travel-orders", {
        method: "POST",
        cookie: adminACookie,
        body: {
          employee_id: empA.data.id,
          vehicle_id: vehA1.data.id,
          issue_date: "2026-12-12",
          purpose: "Test cestarine",
          origin: "Zagreb",
          destination: "Split",
          distance_km: 410,
          departure_at: "2026-12-12T08:00",
          return_at: "2026-12-12T18:00",
          transport_type: "SLUZBENO_VOZILO",
          odometer_start: 10000,
          odometer_end: 10820,
          status: "OBRACUNAT",
        },
      });
      assert.equal(orderA.status, 201);
      const initialOrderTotal = Number(orderA.data.total_amount_eur);

      // RBAC: user without canManageCrolibertas gets 403 on mutations (but can GET)
      assert.equal(
        (await apiCall("/api/crolibertas", { cookie: noCroCookie })).status,
        200
      );
      assert.equal(
        (
          await apiCall("/api/crolibertas/accounts", {
            method: "POST",
            cookie: noCroCookie,
            body: { name: "Zabranjeni", payment_model: "PREPAID" },
          })
        ).status,
        403
      );

      // Create Prepaid account in Company A
      const accA = await apiCall("/api/crolibertas/accounts", {
        method: "POST",
        cookie: adminACookie,
        body: {
          name: "Glavni HAC Prepaid",
          account_number: "110042819909",
          operator: "CROLIBERTAS_UNIFIED",
          payment_model: "PREPAID",
          balance_eur: 100,
          low_balance_threshold_eur: 20,
          discount_pct: 21.74,
        },
      });
      assert.equal(accA.status, 201);
      assert.equal(accA.data.balance_eur, 100);

      // Create ENC device bound to vehA1 in Company A
      const encA = await apiCall("/api/crolibertas/enc", {
        method: "POST",
        cookie: adminACookie,
        body: {
          serial_number: "420099112233",
          device_type: "HAC_ENC",
          vehicle_category: "I",
          account_id: accA.data.id,
          vehicle_id: vehA1.data.id,
          bound_license_plate: "ZG-7777-CR",
        },
      });
      assert.equal(encA.status, 201);
      assert.equal(encA.data.status, "AKTIVAN");

      // Heavy vehicle with ALPR blocked
      const heavyAlpr = await apiCall("/api/crolibertas/enrollments", {
        method: "POST",
        cookie: adminACookie,
        body: {
          vehicle_id: vehA2.data.id,
          vehicle_category: "III",
          max_weight_kg: 12000,
          billing_mode: "ALPR",
        },
      });
      assert.equal(heavyAlpr.status, 400);

      // Binding already-bound ENC to second vehicle blocked (1:1 rule)
      const doubleBind = await apiCall("/api/crolibertas/enrollments", {
        method: "POST",
        cookie: adminACookie,
        body: {
          vehicle_id: vehA2.data.id,
          vehicle_category: "II",
          billing_mode: "ENC",
          enc_device_id: encA.data.id,
          account_id: accA.data.id,
        },
      });
      assert.equal(doubleBind.status, 400);

      // Enroll vehA1 with ENC + accA
      const enrA = await apiCall("/api/crolibertas/enrollments", {
        method: "POST",
        cookie: adminACookie,
        body: {
          vehicle_id: vehA1.data.id,
          vehicle_category: "I",
          billing_mode: "ENC",
          enc_device_id: encA.data.id,
          account_id: accA.data.id,
          docs_verified: true,
        },
      });
      assert.equal(enrA.status, 201);

      // Top-up credit (+50 EUR -> balance 150 EUR)
      const topup = await apiCall("/api/crolibertas/transactions", {
        method: "POST",
        cookie: adminACookie,
        body: {
          tx_type: "NADOPLATA",
          tx_date: "2026-12-12",
          account_id: accA.data.id,
          amount_eur: 50,
          payment_channel: "KARTICA_PORTAL",
          reference_number: "110042819909",
        },
      });
      assert.equal(topup.status, 201);
      assert.equal(topup.data.balance_after_eur, 150);

      // Passage with syncToTravelOrderExpense rejected 403 for user lacking canManageTravelOrders
      const syncDenied = await apiCall("/api/crolibertas/transactions", {
        method: "POST",
        cookie: croOnlyCookie,
        body: {
          tx_type: "PROLAZ",
          tx_date: "2026-12-12",
          account_id: accA.data.id,
          travel_order_id: orderA.data.id,
          amount_eur: 18.78,
          syncToTravelOrderExpense: true,
        },
      });
      assert.equal(syncDenied.status, 403);

      // Passage with syncToTravelOrderExpense succeeds for adminA -> balance 131.22, travel order updated
      const passage = await apiCall("/api/crolibertas/transactions", {
        method: "POST",
        cookie: adminACookie,
        body: {
          tx_type: "PROLAZ",
          tx_date: "2026-12-12",
          account_id: accA.data.id,
          enrollment_id: enrA.data.id,
          enc_device_id: encA.data.id,
          vehicle_id: vehA1.data.id,
          travel_order_id: orderA.data.id,
          license_plate: "ZG-7777-CR",
          operator: "HAC",
          highway: "A1",
          entry_point: "Zagreb (Lučko)",
          exit_point: "Split (Dugopolje)",
          distance_km: 410,
          vehicle_category: "I",
          detection_method: "ENC_DSRC",
          gross_amount_eur: 24,
          discount_pct: 21.74,
          amount_eur: 18.78,
          syncToTravelOrderExpense: true,
        },
      });
      assert.equal(passage.status, 201);
      assert.equal(passage.data.balance_after_eur, 131.22);

      const updatedOrder = await apiCall(
        `/api/travel-orders/${orderA.data.id}`,
        { cookie: adminACookie }
      );
      assert.equal(updatedOrder.status, 200);
      assert.equal(updatedOrder.data.expenses_total_eur, 18.78);
      assert.equal(
        updatedOrder.data.total_amount_eur,
        Math.round((initialOrderTotal + 18.78) * 100) / 100
      );
      assert.ok(
        updatedOrder.data.expenses.some(
          (e: { category: string }) => e.category === "CESTARINA"
        )
      );

      // Cross-tenant IDOR protection (Admin B cannot read/modify/delete Company A's records -> 404)
      for (const [method, url, body] of [
        ["GET", `/api/crolibertas/accounts/${accA.data.id}`],
        ["PATCH", `/api/crolibertas/accounts/${accA.data.id}`, { name: "IDOR" }],
        ["DELETE", `/api/crolibertas/accounts/${accA.data.id}`],
        ["GET", `/api/crolibertas/enc/${encA.data.id}`],
        ["PATCH", `/api/crolibertas/enc/${encA.data.id}`, { notes: "IDOR" }],
        ["DELETE", `/api/crolibertas/enc/${encA.data.id}`],
        ["GET", `/api/crolibertas/enrollments/${enrA.data.id}`],
        ["PATCH", `/api/crolibertas/enrollments/${enrA.data.id}`, { notes: "IDOR" }],
        ["DELETE", `/api/crolibertas/enrollments/${enrA.data.id}`],
        ["DELETE", `/api/crolibertas/transactions/${passage.data.id}`],
      ] as Array<[string, string, unknown?]>) {
        const res = await apiCall(url, { method, cookie: adminBCookie, body });
        assert.equal(res.status, 404, `Expected 404 IDOR on ${method} ${url}`);
      }

      // Backup & Restore roundtrip preserves Crolibertas data
      const backupRes = await apiCall("/api/backup", { cookie: adminACookie });
      assert.equal(backupRes.status, 200);
      assert.equal(backupRes.data.companyData.crolibertasAccounts.length, 1);
      assert.equal(backupRes.data.companyData.crolibertasEncDevices.length, 1);
      assert.equal(backupRes.data.companyData.crolibertasEnrollments.length, 1);
      assert.equal(backupRes.data.companyData.crolibertasTransactions.length, 2);

      // Delete passage reverts prepaid balance from 131.22 back to 150.00
      const delTx = await apiCall(
        `/api/crolibertas/transactions/${passage.data.id}`,
        { method: "DELETE", cookie: adminACookie }
      );
      assert.equal(delTx.status, 200);
      const accAfterDel = await apiCall(
        `/api/crolibertas/accounts/${accA.data.id}`,
        { cookie: adminACookie }
      );
      assert.equal(accAfterDel.data.balance_eur, 150);

      // Restore replace brings back all 2 transactions and 131.22 balance
      const restoreRes = await apiCall("/api/restore", {
        method: "POST",
        cookie: adminACookie,
        body: { mode: "replace", backup: backupRes.data },
      });
      assert.equal(restoreRes.status, 200);
      assert.equal(restoreRes.data.summary.crolibertasAccountsRestored, 1);
      assert.equal(restoreRes.data.summary.crolibertasEncDevicesRestored, 1);
      assert.equal(restoreRes.data.summary.crolibertasEnrollmentsRestored, 1);
      assert.equal(restoreRes.data.summary.crolibertasTransactionsRestored, 2);

      const bundleAfterRestore = await apiCall("/api/crolibertas", {
        cookie: adminACookie,
      });
      assert.equal(bundleAfterRestore.data.accounts[0].balance_eur, 131.22);
      assert.equal(bundleAfterRestore.data.transactions.length, 2);
    } finally {
      if (compAId) {
        await apiCall(`/api/companies/${compAId}`, {
          method: "DELETE",
          cookie: globalCookie,
        });
      }
      if (compBId) {
        await apiCall(`/api/companies/${compBId}`, {
          method: "DELETE",
          cookie: globalCookie,
        });
      }
      assert.equal(db.listCompanies().length, 4);
      assert.equal(db.listUsers().length, 11);
    }
  });
});
