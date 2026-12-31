import { describe, it } from "node:test";
import assert from "node:assert/strict";
import module from "node:module";

module.registerHooks({
  resolve(specifier, context, nextResolve) {
    const bare = /^\.\.?\//.test(specifier) && !specifier.endsWith(".ts");
    return nextResolve(bare ? `${specifier}.ts` : specifier, context);
  },
});

const { buildDemoDataset, oibCheckDigit } = await import("./demo-dataset.ts");
const { calculateOrder } = await import("./order-calculation.ts");
const { validateLicensePlate } = await import("./crolibertas.ts");

const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
const unique = (values: unknown[]) => new Set(values).size === values.length;

// Različiti dani u tjednu i razdoblja, uključujući prijelaz godine.
for (const day of ["2026-12-30", "2027-01-11", "2027-04-04", "2027-08-20"]) {
  describe(`demo podaci na dan ${day}`, () => {
    const demo = buildDemoDataset(new Date(`${day}T10:00:00`));

    it("ima četiri tvrtke s dovoljno ljudi, vozila i putovanja", () => {
      assert.equal(demo.companies.length, 4);
      for (const c of demo.companies) {
        const count = (rows: Array<{ company_id?: number }>) =>
          rows.filter((r) => r.company_id === c.id).length;
        assert.ok(count(demo.employees) >= 20 && count(demo.employees) <= 30);
        assert.ok(count(demo.vehicles) >= 14 && count(demo.vehicles) <= 17);
        assert.ok(count(demo.orders) >= 80, `${c.name}: ${count(demo.orders)}`);
        assert.ok(count(demo.locoTrips) >= 50, `${c.name}: ${count(demo.locoTrips)}`);
        assert.ok(
          demo.orders.some((o) => o.company_id === c.id && o.country_code !== "HR")
        );
      }
    });

    it("ima jedinstvene i ispravno zapisane oznake te izmišljene OIB-e", () => {
      assert.ok(unique(demo.vehicles.map((v) => v.license_plate)));
      assert.ok(unique(demo.employees.map((e) => e.oib)));
      assert.ok(unique(demo.orders.map((o) => o.order_number)));
      assert.ok(unique(demo.crolibertasEncDevices.map((d) => d.serial_number)));
      for (const v of demo.vehicles) {
        assert.ok(validateLicensePlate(v.license_plate).valid, v.license_plate);
      }
      for (const oib of [
        ...demo.employees.map((e) => e.oib),
        ...demo.companies.map((c) => c.oib),
      ]) {
        assert.match(oib, /^\d{11}$/);
        assert.notEqual(oibCheckDigit(oib.slice(0, 10)), Number(oib[10]), oib);
      }
    });

    it("iznosi naloga odgovaraju obračunu u aplikaciji", () => {
      for (const o of demo.orders) {
        const settings = {
          ...demo.companies.find((c) => c.id === o.company_id)!,
          company_id: o.company_id,
        };
        const calc = calculateOrder({ ...o, expenses: o.expenses || [] }, settings);
        assert.ok(near(calc.totalAmountEur, o.total_amount_eur), o.order_number);
        assert.ok(near(calc.balanceDueEur, o.balance_due_eur), o.order_number);
        assert.ok(o.return_at > o.departure_at, o.order_number);
        assert.ok(o.issue_date <= day, o.order_number);
      }
    });

    it("svaka tvrtka ima nacrte na kojima se vide sve provjere", () => {
      for (const c of demo.companies) {
        const codes = new Set(
          demo.orders
            .filter((o) => o.company_id === c.id && o.status === "NACRT")
            .flatMap((o) =>
              calculateOrder({ ...o, expenses: o.expenses || [] }, { ...c, company_id: c.id })
                .warnings.map((w) => w.code)
            )
        );
        for (const code of [
          "FUEL_WITH_PRIVATE_CAR",
          "MISSING_ODOMETER",
          "GENERIC_PURPOSE",
          "ISSUE_AFTER_DEPARTURE",
        ]) {
          assert.ok(codes.has(code as never), `${c.name}: ${code}`);
        }
      }
    });

    it("nitko i nijedno vozilo nije na dva mjesta odjednom", () => {
      const slots = new Map<string, Array<[string, string]>>();
      const add = (key: string, from: string, to: string) => {
        const list = slots.get(key) || [];
        assert.ok(!list.some(([a, b]) => from <= b && to >= a), `${key} ${from}`);
        list.push([from, to]);
        slots.set(key, list);
      };
      for (const o of demo.orders) {
        const range = [o.departure_at.slice(0, 10), o.return_at.slice(0, 10)] as const;
        add(`o${o.employee_id}`, ...range);
        if (o.vehicle_id) add(`v${o.vehicle_id}`, ...range);
      }
      for (const l of demo.locoTrips) {
        add(`o${l.employee_id}`, l.trip_date, l.trip_date);
        add(`v${l.vehicle_id}`, l.trip_date, l.trip_date);
      }
    });

    it("brojila rastu kroz vrijeme i loko ide samo privatnim vozilima", () => {
      const last = new Map<number, number>();
      const readings = [
        ...demo.orders
          .filter((o) => o.vehicle_id && o.odometer_end > 0)
          .map((o) => ({ at: o.departure_at, v: o.vehicle_id!, a: o.odometer_start, b: o.odometer_end })),
        ...demo.locoTrips.map((l) => ({ at: `${l.trip_date}T08:00`, v: l.vehicle_id!, a: l.odometer_start, b: l.odometer_end })),
      ].sort((x, y) => (x.at < y.at ? -1 : 1));
      for (const r of readings) {
        assert.ok(r.a >= (last.get(r.v) ?? 0) && r.b > r.a, `vozilo ${r.v} ${r.at}`);
        last.set(r.v, r.b);
      }
      const byId = new Map(demo.vehicles.map((v) => [v.id, v]));
      for (const [id, end] of last) assert.ok(byId.get(id)!.current_odometer >= end);
      for (const l of demo.locoTrips) {
        const vehicle = byId.get(l.vehicle_id!)!;
        assert.equal(vehicle.ownership_type, "PRIVATNO");
        assert.equal(vehicle.employee_id, l.employee_id);
      }
    });

    it("saldo prepaid računa slijedi iz prolaza i nadoplata", () => {
      for (const account of demo.crolibertasAccounts) {
        if (account.payment_model !== "PREPAID") continue;
        const txs = demo.crolibertasTransactions
          .filter((t) => t.account_id === account.id)
          .sort((a, b) => a.id - b.id);
        for (let i = 1; i < txs.length; i++) {
          const sign = txs[i].tx_type === "NADOPLATA" ? 1 : -1;
          assert.ok(
            near(
              txs[i - 1].balance_after_eur! + sign * txs[i].amount_eur,
              txs[i].balance_after_eur!
            )
          );
        }
        assert.ok(near(txs.at(-1)!.balance_after_eur!, account.balance_eur));
        assert.ok(account.balance_eur >= 0);
        if (account.company_id === 3) {
          assert.ok(account.balance_eur < account.low_balance_threshold_eur);
        }
      }
    });

    it("cestarina se ne obračunava dvaput", () => {
      const tolled = new Set(demo.crolibertasTransactions.map((t) => t.travel_order_id));
      for (const o of demo.orders) {
        if (!tolled.has(o.id)) continue;
        assert.ok(
          !(o.expenses || []).some((e) => e.receipt_number.startsWith("HAC-")),
          o.order_number
        );
      }
    });
  });
}
