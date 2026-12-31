/**
 * Generator demo baze: slika sustava nakon otprilike četiri mjeseca rada.
 *
 * Isti skup podataka koriste lokalna SQLite baza (`db.ts`, samo kad je prazna)
 * i online demo u pregledniku (`demo-seed.ts`). Podaci su ponovljivi: isti tjedan
 * uvijek daje iste naloge. Datumi se pomiču po tjednima prema danu pokretanja,
 * pa demo ni za nekoliko mjeseci ne izgleda zastarjelo.
 */
import { round2 } from "./croatian-rules";
import { computeMultiStopRoute, computeOptimalRoute } from "./croatian-routes";
import { calculateCrolibertasToll, inferOperatorFromHighways } from "./crolibertas";
import {
  DEMO_COMPANY_SCENARIOS,
  PROFILE_MONTHLY_RATES,
  type DemoCompanyScenario,
  type DemoPerson,
  type DemoVehicle,
  type DomesticDestination,
  type ForeignDestination,
  type WorkKind,
} from "./demo-companies";
import { calculateForeignPerDiem, getForeignCountryByCode } from "./foreign-per-diems";
import { calculateOrder } from "./order-calculation";
import type {
  Company,
  CompanySettings,
  CrolibertasAccount,
  CrolibertasEncDevice,
  CrolibertasEnrollment,
  CrolibertasTransaction,
  Employee,
  LocoTrip,
  OrderStatus,
  TransportType,
  TravelExpense,
  TravelOrder,
  User,
  Vehicle,
} from "./types";
import { ALL_PERMISSIONS, DEFAULT_USER_PERMISSIONS } from "./types";

export interface DemoDataset {
  companies: Company[];
  users: Array<User & { password: string }>;
  employees: Employee[];
  vehicles: Vehicle[];
  orders: TravelOrder[];
  locoTrips: LocoTrip[];
  crolibertasAccounts: CrolibertasAccount[];
  crolibertasEncDevices: CrolibertasEncDevice[];
  crolibertasEnrollments: CrolibertasEnrollment[];
  crolibertasTransactions: CrolibertasTransaction[];
}

const HISTORY_DAYS = 119;
const PLANNED_DAYS = 16;
const WORKDAYS_PER_MONTH = 21;

/* ---------- pomoćne funkcije ---------- */

function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const pick = <T,>(items: T[]): T => items[Math.floor(next() * items.length)];
  const weighted = <T extends { weight?: number }>(items: T[]): T => {
    let left = next() * items.reduce((s, i) => s + (i.weight ?? 1), 0);
    for (const item of items) {
      left -= item.weight ?? 1;
      if (left <= 0) return item;
    }
    return items[items.length - 1];
  };
  return { next, int, pick, weighted, chance: (p: number) => next() < p };
}

type Random = ReturnType<typeof createRandom>;

const DAY_MS = 86_400_000;

function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** 1 = ponedjeljak … 7 = nedjelja */
function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
}

function localDay(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function at(day: string, hour: number, minute = 0): string {
  return `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Izmišljeni OIB s namjerno pogrešnom kontrolnom znamenkom (ISO 7064). */
export function fakeOib(rnd: Random): string {
  let digits = String(rnd.int(1, 9));
  while (digits.length < 10) digits += String(rnd.int(0, 9));
  const valid = oibCheckDigit(digits);
  return `${digits}${(valid + 1 + rnd.int(0, 7)) % 10}`;
}

export function oibCheckDigit(firstTen: string): number {
  let rest = 10;
  for (const ch of firstTen) {
    rest = (rest + Number(ch)) % 10 || 10;
    rest = (rest * 2) % 11;
  }
  return (11 - rest) % 10;
}

const FIXED_HOLIDAYS = new Set([
  "01-01", "01-06", "05-01", "05-30", "06-22", "08-05", "08-15",
  "11-01", "11-18", "12-24", "12-25", "12-26", "12-31",
]);

function isWorkday(day: string): boolean {
  return weekday(day) <= 5 && !FIXED_HOLIDAYS.has(day.slice(5));
}

function spansHoliday(from: string, to: string): boolean {
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (FIXED_HOLIDAYS.has(day.slice(5))) return true;
  }
  return false;
}

/* ---------- planiranje ---------- */

function purposeKind(purpose: string): WorkKind {
  if (/sajam|konferencij/i.test(purpose)) return "SAJAM";
  if (/^(prijevoz|dostava|izvanredna dostava|povratni utovar|preuzimanje (robe|kontejnera|strojeva za))/i.test(purpose)) {
    return "PRIJEVOZ";
  }
  if (/sastanak s (klijentom|partnerom|bankom|dobavljačem|kupcem)|pregovor|dogovor|prezentacij|ugovor|financiranj/i.test(purpose)) {
    return "POSLOVNO";
  }
  if (/servis|ugradnj|montaž|puštanje|popravak|instalacij|zamjen|izmjer|migracij|uvođenje|probni rad|školovanje|integracij|održavanj/i.test(purpose)) {
    return "TEHNIKA";
  }
  return "OPCE";
}

/** Izvješća koja vrijede samo uz određenu svrhu; prvo podudaranje pobjeđuje. */
const SPECIFIC_REPORTS: Array<[RegExp, string[]]> = [
  [/^školovanje operatera/i, ["Obučena tri operatera, potvrde o obuci predane kupcu."]],
  [/^školovanje/i, ["Školovanje završeno, potvrda priložena nalogu."]],
  [/edukacij|radionic/i, ["Održana edukacija za 12 djelatnika. Dogovoren nastavak za mjesec dana."]],
  [/bankom/i, ["Banka traži dopunu dokumentacije, odluka o kreditu za tri tjedna."]],
  [/dobavljačem/i, ["Dogovoren rok isporuke šest tjedana i popust na količinu."]],
  [/lučkim/i, ["Dogovoreni termini i cijena prekrcaja u luci."]],
  [/izmjer/i, ["Izmjera gotova, nacrt i ponuda slijede za tjedan dana."]],
  [/nadzor ugradnje/i, ["Radovi teku prema planu, dvije primjedbe upisane u građevinski dnevnik."]],
  [/^ugradnj/i, ["Ugrađeno i pušteno u rad, investitor potpisao zapisnik.", "Ugrađeno 8 jedinica, preostale 4 kad stignu od dobavljača."]],
  [/^zamjena rashladnog/i, ["Agregat zamijenjen i ispitan pod punim opterećenjem."]],
  [/^(servis klimatizacije|godišnji servis|tura servisa)/i, ["Servis obavljen, zapisnik potpisan. Sljedeći pregled za šest mjeseci."]],
  [/^preuzimanje (robe|kontejnera)/i, ["Roba preuzeta, količina odgovara dokumentima.", "Čekanje na utovaru 2 sata, ostalo prema planu."]],
  [/^preuzimanje (opreme|pneumatskih|obrađenih)|preuzimanje dijelova/i, ["Preuzeto i pregledano, količine odgovaraju otpremnici."]],
  [/^preuzimanje stroja/i, ["Kupac potpisao preuzimanje, počinje jamstveni rok."]],
  [/^(pregled ventilacije)/i, ["Izmjeren protok zraka, dva kanala treba očistiti."]],
  [/^(snimka stanja|tehnički sastanak|pregled rada|optimizacija)/i, ["Popisani zahtjevi klijenta, analiza se dovršava u uredu."]],
  [/^(kružni )?obilazak klijenata/i, ["Obiđena četiri klijenta, dvije nove prijave upisane u podršku."]],
  [/^obilazak hotela/i, ["Pregledani uređaji u tri hotela, popis potrebnih radova poslan upravi."]],
];

function tripReport(
  scenario: DemoCompanyScenario,
  purpose: string,
  rnd: Random
): string {
  const specific = SPECIFIC_REPORTS.find(([pattern]) => pattern.test(purpose));
  return rnd.pick(specific?.[1] ?? scenario.reports[purposeKind(purpose)]);
}

/** Svrha putovanja mora odgovarati radnom mjestu: monter ne pregovara s bankom. */
function suitsPerson(person: DemoPerson, purpose: string): boolean {
  const kind = purposeKind(purpose);
  if (person.profile === "VOZAC") return kind === "PRIJEVOZ";
  if (kind === "PRIJEVOZ") return false;
  if (kind === "OPCE") return true;
  const technical =
    /monter|serviser|tehničar|inženjer|automatik|električar|administrator$|mehaničar|konstruktor|konzultant(ica)?$|gradilišta|servisa|projekt|analitičar|trenerica|arhitekt|programer/i.test(
      person.job
    );
  return technical ? kind === "TEHNIKA" : kind === "POSLOVNO" || kind === "SAJAM";
}

function targetsFor<T extends { purposes: string[] }>(
  person: DemoPerson,
  targets: T[]
): T[] {
  const suitable = targets
    .map((t) => ({ ...t, purposes: t.purposes.filter((p) => suitsPerson(person, p)) }))
    .filter((t) => t.purposes.length > 0);
  return suitable.length ? suitable : targets;
}

interface PlannedTrip {
  kind: "ORDER" | "LOCO";
  person: DemoPerson;
  vehicle: DemoVehicle | null;
  transport: TransportType;
  startDay: string;
  endDay: string;
  departure: string;
  return: string;
  distanceKm: number;
  roadKm: number;
  destination: string;
  purpose: string;
  country: string;
  nights: number;
  foreign?: ForeignDestination;
  domestic?: DomesticDestination;
  byPlane?: boolean;
  forced?: Partial<{
    status: OrderStatus;
    issueDate: string;
    fuelReceipt: boolean;
    missingOdometer: boolean;
    twoMeals: number;
  }>;
}

class Calendar {
  private busy = new Map<string, Array<[string, string]>>();

  isFree(key: string, from: string, to: string): boolean {
    return !(this.busy.get(key) || []).some(([a, b]) => from <= b && to >= a);
  }

  reserve(key: string, from: string, to: string) {
    const list = this.busy.get(key) || [];
    list.push([from, to]);
    this.busy.set(key, list);
  }
}

/** Vrijeme povratka pri kojem se broj dnevnica ne mijenja zbog sati do granice. */
function foreignTimes(
  target: ForeignDestination,
  startDay: string,
  nights: number,
  rnd: Random
): { departure: string; return: string } {
  const endDay = addDays(startDay, nights);
  const departureHour = nights === 0 ? 5 : rnd.int(5, 7);
  const departure = at(startDay, departureHour, rnd.pick([0, 15, 30]));
  const baseHour =
    nights === 0
      ? Math.min(20, Math.ceil(departureHour + 5 + target.km / 45))
      : rnd.int(16, 18);
  for (let hour = baseHour; hour <= 23; hour++) {
    const back = at(endDay, hour, 30);
    const shift = (value: string, hours: number) =>
      new Date(Date.parse(`${value}:00Z`) + hours * 3_600_000)
        .toISOString()
        .slice(0, 16);
    const simple = calculateForeignPerDiem({
      countryCode: target.country,
      departureAt: departure,
      returnAt: back,
    });
    const withBorder = calculateForeignPerDiem({
      countryCode: target.country,
      departureAt: departure,
      borderExitAt: shift(departure, target.borderHours),
      borderReturnAt: shift(back, -target.borderHours),
      returnAt: back,
    });
    if (
      simple.totalNetEur > 0 &&
      Math.abs(simple.totalNetEur - withBorder.totalNetEur) < 0.005
    ) {
      return { departure, return: back };
    }
  }
  return { departure, return: at(endDay, 22, 30) };
}

function planCompany(
  scenario: DemoCompanyScenario,
  today: string,
  rnd: Random
): PlannedTrip[] {
  const calendar = new Calendar();
  const trips: PlannedTrip[] = [];
  const people = scenario.people.filter((p) => !p.inactive);
  const vehicles = scenario.vehicles.filter((v) => !v.inactive);
  const ownCar = new Map(
    vehicles.filter((v) => v.owner).map((v) => [v.owner as string, v])
  );
  const pool = vehicles.filter((v) => !v.owner);

  const book = (trip: PlannedTrip) => {
    trips.push(trip);
    calendar.reserve(trip.person.name, trip.startDay, trip.endDay);
    if (trip.vehicle) {
      calendar.reserve(trip.vehicle.plate, trip.startDay, trip.endDay);
    }
  };

  const chooseVehicle = (
    person: DemoPerson,
    from: string,
    to: string,
    distanceKm: number
  ): DemoVehicle | null => {
    const free = (v: DemoVehicle) => calendar.isFree(v.plate, from, to);
    if (person.profile === "VOZAC") {
      const wantsTruck = person.job.includes("teretnog");
      const suitable = pool.filter(
        (v) =>
          v.driversOnly &&
          free(v) &&
          (v.category === "II") !== wantsTruck
      );
      return suitable.length ? rnd.pick(suitable) : null;
    }
    const own = ownCar.get(person.name);
    if (own && free(own) && (distanceKm < 700 ? rnd.chance(0.65) : false)) {
      return own;
    }
    const shared = pool.filter((v) => !v.driversOnly && free(v));
    if (shared.length) return rnd.pick(shared);
    return own && free(own) ? own : null;
  };

  const planDomestic = (
    person: DemoPerson,
    day: string,
    target = rnd.weighted(targetsFor(person, scenario.domestic)),
    forced?: PlannedTrip["forced"],
    purpose = rnd.pick(targetsFor(person, [target])[0].purposes),
    wantedVehicle?: DemoVehicle
  ): boolean => {
    const stops = [scenario.base, ...target.to.split(" – ")];
    const tour = computeMultiStopRoute([...stops, scenario.base]);
    const distanceKm = tour.maxDistanceFromOriginKm;
    const left = 5 - weekday(day);
    let nights = 0;
    if (distanceKm > 330) nights = rnd.int(1, 2);
    else if (distanceKm > 200 || stops.length > 2) nights = rnd.int(0, 1);
    if (person.profile === "PROJEKTI" && distanceKm > 120) nights += rnd.int(0, 2);
    if (person.profile === "VOZAC") nights = distanceKm > 330 ? 1 : 0;
    nights = Math.min(nights, Math.max(0, left));
    if (distanceKm > 380 && nights === 0) return false;
    const endDay = addDays(day, nights);
    if (!calendar.isFree(person.name, day, endDay)) return false;
    if (spansHoliday(day, endDay)) return false;

    const vehicle =
      wantedVehicle ?? chooseVehicle(person, day, endDay, distanceKm);
    if (vehicle && !calendar.isFree(vehicle.plate, day, endDay)) return false;
    if (!vehicle && (person.profile === "VOZAC" || stops.length > 2)) return false;

    const departureHour = distanceKm > 250 ? rnd.int(5, 6) : rnd.int(6, 9);
    const driving = (tour.totalDurationMinutes / 60) * 1.1;
    const work = distanceKm < 110 ? rnd.int(3, 7) : rnd.int(4, 8);
    const backHour =
      nights === 0
        ? Math.min(22, Math.round(departureHour + driving + work))
        : rnd.int(15, 20);
    book({
      kind: "ORDER",
      person,
      vehicle,
      transport: !vehicle
        ? "JAVNI_PRIJEVOZ"
        : vehicle.owner
          ? "PRIVATNO_VOZILO"
          : "SLUZBENO_VOZILO",
      startDay: day,
      endDay,
      departure: at(day, departureHour, rnd.pick([0, 15, 30, 45])),
      return: at(endDay, backHour, rnd.pick([0, 15, 30, 45])),
      distanceKm,
      roadKm: tour.totalDistanceKm + rnd.int(4, 26) + nights * rnd.int(3, 14),
      destination: target.to,
      purpose,
      country: "HR",
      nights,
      domestic: target,
      forced,
    });
    return true;
  };

  const planForeign = (
    person: DemoPerson,
    day: string,
    target = rnd.weighted(targetsFor(person, scenario.foreign)),
    forced?: PlannedTrip["forced"],
    purpose = rnd.pick(targetsFor(person, [target])[0].purposes)
  ): boolean => {
    let nights = rnd.int(target.nights[0], target.nights[1]);
    const left = 5 - weekday(day);
    if (nights > left) nights = Math.max(target.nights[0], left);
    if (nights > left && nights < 5) return false;
    const endDay = addDays(day, nights);
    if (!calendar.isFree(person.name, day, endDay)) return false;
    if (spansHoliday(day, endDay)) return false;

    const vehicle = target.byPlane
      ? null
      : chooseVehicle(person, day, endDay, target.km);
    if (!vehicle && person.profile === "VOZAC") return false;
    const byPlane = target.byPlane || (!vehicle && target.km > 500);
    const times = foreignTimes(target, day, nights, rnd);
    const countryName = getForeignCountryByCode(target.country)?.name;
    book({
      kind: "ORDER",
      person,
      vehicle,
      transport: !vehicle
        ? "JAVNI_PRIJEVOZ"
        : vehicle.owner
          ? "PRIVATNO_VOZILO"
          : "SLUZBENO_VOZILO",
      startDay: day,
      endDay,
      departure: times.departure,
      return: times.return,
      distanceKm: target.km,
      roadKm: target.km * 2 + rnd.int(8, 45),
      destination: `${target.city} (${countryName})`,
      purpose,
      country: target.country,
      nights,
      foreign: target,
      byPlane,
      forced,
    });
    return true;
  };

  const planLoco = (person: DemoPerson, day: string): boolean => {
    const car = ownCar.get(person.name);
    if (!car) return false;
    if (
      !calendar.isFree(person.name, day, day) ||
      !calendar.isFree(car.plate, day, day)
    ) {
      return false;
    }
    const spot = rnd.pick(scenario.loco);
    const hour = rnd.int(8, 14);
    book({
      kind: "LOCO",
      person,
      vehicle: car,
      transport: "PRIVATNO_VOZILO",
      startDay: day,
      endDay: day,
      departure: at(day, hour),
      return: at(day, hour + 2),
      distanceKm: spot.km,
      roadKm: Math.max(4, spot.km + rnd.int(-2, 4)),
      destination: spot.to,
      purpose: rnd.pick(spot.purposes),
      country: "HR",
      nights: 0,
    });
    return true;
  };

  planShowcase();

  for (let i = -HISTORY_DAYS; i <= PLANNED_DAYS; i++) {
    const day = addDays(today, i);
    if (!isWorkday(day)) continue;
    // Potkraj prosinca i početkom siječnja promet je osjetno manji.
    const md = day.slice(5);
    const season = md >= "12-21" || md <= "01-07" ? 0.4 : 1;
    const planned = i > 0 ? 0.5 : 1;
    for (const person of people) {
      const rates = PROFILE_MONTHLY_RATES[person.profile];
      const scale = (season * planned) / WORKDAYS_PER_MONTH;
      const roll = rnd.next();
      const pForeign = rates.foreign * scale;
      const pDomestic = pForeign + rates.domestic * scale;
      const pLoco = pDomestic + (i > 0 ? 0 : rates.loco * scale);
      if (roll < pForeign) planForeign(person, day);
      else if (roll < pDomestic) planDomestic(person, day);
      else if (roll < pLoco) planLoco(person, day);
    }
  }

  return trips.sort((a, b) =>
    a.departure === b.departure
      ? a.person.name.localeCompare(b.person.name, "hr")
      : a.departure < b.departure
        ? -1
        : 1
  );

  /**
   * Nekoliko zadanih slučajeva po tvrtki, da se u demonstraciji uvijek mogu
   * pokazati provjere: gorivo uz kilometražu, brojilo, prekratka svrha,
   * nalog izdan nakon polaska i konferencija s osiguranim obrocima.
   */
  function planShowcase() {
    const owners = people.filter((p) => ownCar.has(p.name));
    // Kratki izleti u okolici, da slučaj stane u jedan dan i bez noćenja.
    const nearest = scenario.domestic
      .filter((d) => !d.to.includes(" – "))
      .map((d) => ({ d, km: computeOptimalRoute(scenario.base, d.to).distanceKm }))
      .filter((x) => x.km >= 30)
      .sort((a, b) => a.km - b.km)
      .map((x) => x.d);
    const firstWorkday = (offset: number, step: number) => {
      let day = addDays(today, offset);
      while (!isWorkday(day) || weekday(day) > 4) day = addDays(day, step);
      return day;
    };
    const meals = firstWorkday(-24, -1);
    /** Traži prvi slobodan radni dan od zadanog pomaka. */
    const place = (
      owner: number,
      offset: number,
      step: number,
      target: DomesticDestination,
      forced: (day: string) => PlannedTrip["forced"],
      purpose?: string
    ): boolean => {
      const person = owners[owner % owners.length];
      for (let i = 0; i < 12; i++) {
        const day = firstWorkday(offset + i * step, step);
        if (
          planDomestic(person, day, target, forced(day), purpose, ownCar.get(person.name))
        ) {
          return true;
        }
      }
      return false;
    };
    const cases: Array<() => boolean> = [
      () => place(0, -6, -1, nearest[0], () => ({ status: "NACRT", fuelReceipt: true })),
      () => place(1, -6, -1, nearest[1], () => ({ status: "NACRT", missingOdometer: true })),
      () => place(2, 3, 1, nearest[1], () => ({ status: "NACRT" }), "Službeni put"),
      () =>
        place(3, -10, -1, nearest[2], (day) => ({
          status: "NACRT",
          issueDate: addDays(day, 2),
        })),
      () => {
        const traveller =
          people.find((p) => p.profile === "UPRAVA") ?? people[0];
        const fair =
          scenario.foreign.find((f) =>
            f.purposes.some((p) => /sajam|konferencij|školovanj/i.test(p))
          ) ?? scenario.foreign[0];
        let day = meals;
        while (weekday(day) !== 1 || !isWorkday(day)) day = addDays(day, -1);
        return planForeign(
          traveller,
          day,
          fair,
          { status: "ISPLACEN", twoMeals: 1 },
          fair.purposes.find((p) => /sajam|konferencij|školovanj/i.test(p))
        );
      },
    ];
    for (const run of cases) run();
  }
}

/* ---------- obračun ---------- */

const PARKING_NAMES = ["Garaža u centru", "Parking kod klijenta", "Gradski parking, zona 1", "Garaža hotela"];
const PETROL = ["INA", "Petrol", "Tifon", "Crodux"];

function buildExpenses(
  trip: PlannedTrip,
  rnd: Random,
  tollPaidByCompany: boolean,
  hrTollOneWay: number
): TravelExpense[] {
  const list: TravelExpense[] = [];
  const add = (
    category: TravelExpense["category"],
    description: string,
    prefix: string,
    day: string,
    amount: number
  ) =>
    list.push({
      category,
      description,
      receipt_number: `${prefix}-${rnd.int(10000, 99999)}`,
      expense_date: day,
      amount_eur: round2(amount),
    });

  const isForeign = trip.country !== "HR";

  if (trip.nights > 0) {
    const nightly = trip.foreign
      ? trip.foreign.hotelEur * (0.9 + rnd.next() * 0.2)
      : rnd.int(62, 108);
    const isDriver = trip.person.profile === "VOZAC";
    if (!isDriver || rnd.chance(0.4)) {
      add(
        "SMJESTAJ",
        `Noćenje, ${trip.nights} ${trip.nights === 1 ? "noć" : "noći"}`,
        "HOT",
        trip.endDay,
        nightly * trip.nights
      );
    }
  }

  if (trip.transport === "JAVNI_PRIJEVOZ") {
    if (trip.byPlane) {
      const far = trip.distanceKm > 4000;
      add("JAVNI_PRIJEVOZ", "Zrakoplovna karta, povratna", "AVIO", addDays(trip.startDay, -9), far ? rnd.int(780, 1120) : rnd.int(165, 385));
      add("OSTALO", "Prijevoz od zračne luke do hotela", "TAXI", trip.startDay, rnd.int(24, 62));
    } else {
      add("JAVNI_PRIJEVOZ", trip.distanceKm > 150 ? "Autobusna karta, povratna" : "Vlak, povratna karta", "KRT", trip.startDay, Math.max(9, trip.distanceKm * (0.11 + rnd.next() * 0.05)));
    }
    return list;
  }

  if (!tollPaidByCompany && hrTollOneWay > 0) {
    add("CESTARINA", "Cestarina u Hrvatskoj, oba smjera", "HAC", trip.startDay, hrTollOneWay * 2);
  }
  if (isForeign) {
    if (trip.country === "AT" || trip.country === "SI" || trip.country === "CZ" || trip.country === "HU") {
      add("CESTARINA", "Vinjeta za autocestu", "VIN", trip.startDay, rnd.pick([11.5, 16, 12.4]));
    } else if (trip.country === "IT" || trip.country === "RS") {
      add("CESTARINA", "Cestarina u inozemstvu, oba smjera", "AUT", trip.startDay, trip.distanceKm * 0.07);
    }
  }
  if (rnd.chance(trip.person.profile === "VOZAC" ? 0.1 : 0.55)) {
    add("PARKING", rnd.pick(PARKING_NAMES), "PAR", trip.startDay, rnd.int(3, 9) + trip.nights * rnd.int(6, 14));
  }
  // Službeno vozilo obično toči na karticu tvrtke; ponekad vozač plati sam.
  const fuel =
    trip.forced?.fuelReceipt ||
    (trip.transport === "SLUZBENO_VOZILO" &&
      trip.vehicle?.emission !== "EV_ZERO" &&
      !trip.vehicle?.driversOnly &&
      rnd.chance(0.18));
  if (fuel) {
    add("GORIVO", `Gorivo, ${rnd.pick(PETROL)}`, "GOR", trip.endDay, rnd.int(38, 84));
  }
  if (rnd.chance(0.06)) {
    add("OSTALO", rnd.pick(["Ispis i uvez dokumentacije", "Prtljaga i čuvanje opreme", "Sitni potrošni materijal"]), "RAC", trip.startDay, rnd.int(6, 32));
  }
  return list;
}

const ENTRY_POINTS: Record<string, [string, string]> = {
  Zagreb: ["Zagreb (Lučko)", "Zagreb (Ivanja Reka)"],
  Osijek: ["Čvor Osijek", "Čvor Osijek"],
  Split: ["Split (Dugopolje)", "Split (Dugopolje)"],
  Varaždin: ["Varaždin", "Varaždin"],
};

function entryPoint(city: string, highways: string[]): string {
  const known = ENTRY_POINTS[city];
  if (!known) return `Čvor ${city}`;
  return highways.some((h) => h.startsWith("A3") || h.startsWith("A4"))
    ? known[1]
    : known[0];
}

function defaultRates() {
  return {
    per_diem_full: 30,
    per_diem_half: 15,
    mileage_rate: 0.5,
    min_distance_km: 30,
    meal_deduction_one_pct: 30,
    meal_deduction_two_pct: 60,
  };
}

function buildUsers(): DemoDataset["users"] {
  const createdAt = "2026-01-10T08:00:00Z";
  const nameOf = (id: number | null) =>
    DEMO_COMPANY_SCENARIOS.find((s) => s.id === id)?.name ?? null;
  const rows: Array<
    Pick<User, "email" | "full_name" | "role" | "company_id"> & {
      password: string;
      permissions?: Partial<User["permissions"]>;
    }
  > = [
    { email: "admin@sustav.hr", password: "admin123", full_name: "Globalni Administrator", role: "global_admin", company_id: null },
    { email: "direktor@firma1.hr", password: "firma123", full_name: "Ivan Horvat (Direktor)", role: "company_admin", company_id: 1 },
    { email: "korisnik@firma1.hr", password: "korisnik123", full_name: "Marko Kovačević (Djelatnik)", role: "user", company_id: 1, permissions: {} },
    { email: "direktor@firma2.hr", password: "firma234", full_name: "Marija Jurić (Direktorica)", role: "company_admin", company_id: 2 },
    { email: "direktor@firma3.hr", password: "firma345", full_name: "Toni Marušić (Direktor)", role: "company_admin", company_id: 3 },
    { email: "direktor@firma4.hr", password: "firma456", full_name: "Vesna Kolarić (Direktorica)", role: "company_admin", company_id: 4 },
    { email: "voditelj@firma1.hr", password: "voditelj123", full_name: "Petra Vuković (Voditeljica)", role: "user", company_id: 1, permissions: { canApproveTravelOrders: true } },
    { email: "racunovodstvo@firma1.hr", password: "racun123", full_name: "Ivana Kralj (Računovodstvo)", role: "user", company_id: 1, permissions: { ...ALL_PERMISSIONS } },
    { email: "disponent@firma2.hr", password: "disponent234", full_name: "Ivona Hodak (Disponentica)", role: "user", company_id: 2, permissions: { canManageCrolibertas: true } },
    { email: "servis@firma3.hr", password: "servis345", full_name: "Jure Bašić (Voditelj servisa)", role: "user", company_id: 3, permissions: { canApproveTravelOrders: true } },
    { email: "racunovodstvo@firma4.hr", password: "racun456", full_name: "Mihaela Dugan (Financije)", role: "user", company_id: 4, permissions: { ...ALL_PERMISSIONS } },
  ];
  return rows.map((row, index) => ({
    id: index + 1,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    company_id: row.company_id,
    company_name: nameOf(row.company_id),
    permissions:
      row.role === "user"
        ? { ...DEFAULT_USER_PERMISSIONS, ...(row.permissions || {}) }
        : { ...ALL_PERMISSIONS },
    active: 1,
    created_at: createdAt,
    password: row.password,
  }));
}

export function buildDemoDataset(referenceDate: Date = new Date()): DemoDataset {
  const today = localDay(referenceDate);
  // Raspored je vezan uz zadnju srijedu: do sljedeće srijede podaci su isti.
  const anchor = addDays(today, -((weekday(today) + 4) % 7));

  const data: DemoDataset = {
    companies: [],
    users: buildUsers(),
    employees: [],
    vehicles: [],
    orders: [],
    locoTrips: [],
    crolibertasAccounts: [],
    crolibertasEncDevices: [],
    crolibertasEnrollments: [],
    crolibertasTransactions: [],
  };
  // Prvo zaposlenici i vozila svih tvrtki, da ID-jevi ostanu u nizu po tvrtki.
  for (const scenario of DEMO_COMPANY_SCENARIOS) {
    addCompany(data, scenario, anchor);
  }
  // Najnoviji zapisi prvi, kao što ih vraća i API.
  data.orders.reverse();
  data.locoTrips.reverse();
  data.crolibertasTransactions.reverse();
  return data;
}

function addCompany(
  data: DemoDataset,
  scenario: DemoCompanyScenario,
  today: string
) {
  const rnd = createRandom(7919 * scenario.id + 20260901);
  const companyId = scenario.id;
  const rates = defaultRates();
  const historyStart = addDays(today, -HISTORY_DAYS - 12);

  const company: Company = {
    id: companyId,
    name: scenario.name,
    oib: scenario.oib,
    address: scenario.address,
    city: scenario.city,
    iban: scenario.iban,
    director_name: scenario.director,
    order_prefix: scenario.prefix,
    ...rates,
    active: 1,
    created_at: scenario.createdAt,
  };
  data.companies.push(company);
  const settings: CompanySettings = {
    id: companyId,
    company_id: companyId,
    name: scenario.name,
    oib: scenario.oib,
    address: scenario.address,
    city: scenario.city,
    iban: scenario.iban,
    director_name: scenario.director,
    order_prefix: scenario.prefix,
    ...rates,
  };

  const employees = new Map<string, Employee>();
  for (const person of scenario.people) {
    const employee: Employee = {
      id: data.employees.length + 1,
      company_id: companyId,
      full_name: person.name,
      oib: person.oib ?? fakeOib(rnd),
      job_title: person.job,
      address: person.address,
      active: person.inactive ? 0 : 1,
      created_at: scenario.createdAt,
    };
    employees.set(person.name, employee);
    data.employees.push(employee);
  }

  const vehicles = new Map<string, Vehicle>();
  for (const item of scenario.vehicles) {
    const owner = item.owner ? employees.get(item.owner) : undefined;
    const vehicle: Vehicle = {
      id: data.vehicles.length + 1,
      company_id: companyId,
      ownership_type: item.owner ? "PRIVATNO" : "SLUZBENO",
      make_model: item.model,
      license_plate: item.plate,
      employee_id: owner?.id ?? null,
      employee_name: owner?.full_name ?? null,
      current_odometer: item.odometer,
      active: item.inactive ? 0 : 1,
      created_at: scenario.createdAt,
    };
    vehicles.set(item.plate, vehicle);
    data.vehicles.push(vehicle);
  }

  /* Računi, ENC uređaji i prijave vozila */
  const [ty, tm] = today.split("-").map(Number);
  const expiry = new Date(Date.UTC(ty, tm - 1 + scenario.card.expiresInMonths, 1))
    .toISOString()
    .slice(0, 7);
  const accountBase = {
    company_id: companyId,
    operator: "CROLIBERTAS_UNIFIED" as const,
    status: "AKTIVAN" as const,
    created_at: `${historyStart}T08:00:00Z`,
    updated_at: `${today}T08:00:00Z`,
  };
  const prepaid: CrolibertasAccount = {
    ...accountBase,
    id: data.crolibertasAccounts.length + 1,
    name: scenario.account.name,
    account_number: scenario.account.number,
    payment_model: "PREPAID",
    balance_eur: scenario.account.openingBalance,
    low_balance_threshold_eur: scenario.account.threshold,
    card_brand: "",
    card_last4: "",
    card_expiry: "",
    discount_pct: 21.74,
    auto_topup_enabled: scenario.account.lowAtEnd ? 0 : 1,
    auto_topup_amount_eur: scenario.account.topup,
    notes: "Glavni prepaid račun za službena vozila",
  };
  const card: CrolibertasAccount = {
    ...accountBase,
    id: prepaid.id + 1,
    name: scenario.card.name,
    account_number: `ESNC-ALPR-00${companyId}`,
    payment_model: scenario.card.model,
    balance_eur: 0,
    low_balance_threshold_eur: 0,
    card_brand: scenario.card.brand,
    card_last4: scenario.card.last4,
    card_expiry: expiry,
    discount_pct: 0,
    auto_topup_enabled: 0,
    auto_topup_amount_eur: 0,
    notes: "Kartica za naplatu očitanjem registarske oznake",
  };
  data.crolibertasAccounts.push(prepaid, card);

  const enrollments = new Map<string, CrolibertasEnrollment>();
  const encByPlate = new Map<string, CrolibertasEncDevice>();
  const enrolledAt = addDays(today, -HISTORY_DAYS - 10);
  scenario.vehicles.forEach((item, index) => {
    if (item.inactive || item.toll === "NONE" || !item.toll) return;
    const vehicle = vehicles.get(item.plate) as Vehicle;
    const category = item.category ?? "I";
    const emission = item.emission ?? "EURO_VI";
    let enc: CrolibertasEncDevice | null = null;
    if (item.toll === "ENC") {
      const serial =
        encByPlate.size === 0
          ? scenario.account.number
          : `4200${companyId}${String(3100417 + index * 73129).padStart(7, "0")}`;
      enc = {
        id: data.crolibertasEncDevices.length + 1,
        company_id: companyId,
        serial_number: serial,
        barcode: `${serial}${String(10 + index).padStart(4, "0")}`,
        device_type: index % 3 === 2 ? "HAC_ENC" : "CROLIBERTAS_OBU",
        vehicle_category: category,
        emission_class: emission,
        account_id: prepaid.id,
        account_name: prepaid.name,
        vehicle_id: vehicle.id,
        vehicle_make_model: vehicle.make_model,
        vehicle_license_plate: vehicle.license_plate,
        bound_license_plate: vehicle.license_plate,
        plate_country: "HR",
        windshield_mounted: 1,
        // Po jedan uređaj u tvrtki još čeka prijelaz na novi sustav.
        esnc_migrated: encByPlate.size === 2 ? 0 : 1,
        status: "AKTIVAN",
        notes: `ENC uređaj vezan uz ${vehicle.make_model}`,
        created_at: `${enrolledAt}T08:00:00Z`,
        updated_at: `${enrolledAt}T08:00:00Z`,
      };
      encByPlate.set(item.plate, enc);
      data.crolibertasEncDevices.push(enc);
    }
    const account = enc ? prepaid : card;
    const enrollment: CrolibertasEnrollment = {
      id: data.crolibertasEnrollments.length + 1,
      company_id: companyId,
      vehicle_id: vehicle.id,
      vehicle_make_model: vehicle.make_model,
      vehicle_license_plate: vehicle.license_plate,
      license_plate: vehicle.license_plate,
      plate_country: "HR",
      vehicle_category: category,
      emission_class: emission,
      max_weight_kg: item.weightKg ?? 1900,
      billing_mode: enc ? "ENC" : "ALPR",
      enc_device_id: enc?.id ?? null,
      enc_serial_number: enc?.serial_number ?? null,
      account_id: account.id,
      account_name: account.name,
      esnc_status: "UKLJUCENO",
      enrolled_at: enrolledAt,
      valid_until: "",
      docs_verified: enrollments.size === 4 ? 0 : 1,
      notes: enc
        ? "Uključeno putem ENC uređaja"
        : "Naplata očitanjem registarske oznake",
      created_at: `${enrolledAt}T08:00:00Z`,
      updated_at: `${enrolledAt}T08:00:00Z`,
    };
    enrollments.set(item.plate, enrollment);
    data.crolibertasEnrollments.push(enrollment);
  });
  const spareSerial = `42009${companyId}114422`;
  data.crolibertasEncDevices.push({
    id: data.crolibertasEncDevices.length + 1,
    company_id: companyId,
    serial_number: spareSerial,
    barcode: `${spareSerial}0008`,
    device_type: "HAC_ENC",
    vehicle_category: "I",
    emission_class: "EURO_VI",
    account_id: prepaid.id,
    account_name: prepaid.name,
    vehicle_id: null,
    vehicle_make_model: null,
    vehicle_license_plate: null,
    bound_license_plate: "",
    plate_country: "HR",
    windshield_mounted: 0,
    esnc_migrated: 1,
    status: "SLOBODAN",
    notes: "Pričuvni uređaj, spreman za dodjelu",
    created_at: `${enrolledAt}T08:00:00Z`,
    updated_at: `${enrolledAt}T08:00:00Z`,
  });

  /* Putni nalozi i loko vožnje */
  const pending: Array<{ order: TravelOrder; trip: PlannedTrip }> = [];
  for (const trip of planCompany(scenario, today, rnd)) {
    const employee = employees.get(trip.person.name) as Employee;
    const vehicle = trip.vehicle ? vehicles.get(trip.vehicle.plate) ?? null : null;
    const finished = trip.endDay < today;
    const daysSince =
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${trip.endDay}T00:00:00Z`)) /
      DAY_MS;

    if (trip.kind === "LOCO") {
      if (!vehicle) continue;
      const start = vehicle.current_odometer + rnd.int(6, 48);
      const end = start + trip.roadKm;
      vehicle.current_odometer = end;
      data.locoTrips.push({
        id: data.locoTrips.length + 1,
        company_id: companyId,
        trip_date: trip.startDay,
        employee_id: employee.id,
        employee_name: employee.full_name,
        employee_oib: employee.oib,
        vehicle_id: vehicle.id,
        vehicle_make_model: vehicle.make_model,
        vehicle_license_plate: vehicle.license_plate,
        origin: scenario.address,
        destination: trip.destination,
        purpose: trip.purpose,
        odometer_start: start,
        odometer_end: end,
        distance_km: trip.roadKm,
        rate_eur: rates.mileage_rate,
        amount_eur: round2(trip.roadKm * rates.mileage_rate),
        status: daysSince > 16 ? "ISPLACENO" : "EVIDENTIRANO",
        created_at: `${trip.startDay}T15:00:00Z`,
      });
      continue;
    }

    let status: OrderStatus;
    if (trip.forced?.status) status = trip.forced.status;
    else if (!finished) status = trip.startDay > today && rnd.chance(0.35) ? "NACRT" : "ODOBREN";
    else if (daysSince > 24) status = rnd.chance(0.96) ? "ISPLACEN" : "OBRACUNAT";
    else if (daysSince > 5) status = rnd.chance(0.8) ? "OBRACUNAT" : "ISPLACEN";
    else status = rnd.chance(0.5) ? "OBRACUNAT" : "ODOBREN";
    const settled =
      finished && (status === "OBRACUNAT" || status === "ISPLACEN" || !!trip.forced);

    // Najavljena putovanja već su upisana, pa nalog ne može biti izdan u budućnosti.
    const plannedIssue = addDays(trip.startDay, -rnd.int(1, trip.country === "HR" ? 4 : 8));
    const issueDate =
      trip.forced?.issueDate ?? (plannedIssue > today ? today : plannedIssue);

    let odometerStart = 0;
    let odometerEnd = 0;
    if (vehicle) {
      odometerStart =
        vehicle.current_odometer + (trip.vehicle?.owner ? rnd.int(5, 60) : rnd.int(0, 12));
      if (finished && !trip.forced?.missingOdometer) {
        // Vozilo je odvozilo put i kad obračun još nije predan.
        vehicle.current_odometer = odometerStart + trip.roadKm;
        if (settled) odometerEnd = vehicle.current_odometer;
      }
    }

    const enrollment = trip.vehicle ? enrollments.get(trip.vehicle.plate) : undefined;
    const hrToll = trip.foreign
      ? trip.foreign.hrToll ?? 0
      : domesticToll(scenario.base, trip.destination);
    const expenses = settled ? buildExpenses(trip, rnd, !!enrollment, hrToll) : [];

    const days = trip.nights + 1;
    let twoMeals = trip.forced?.twoMeals ?? 0;
    let oneMeal = 0;
    if (/edukacij|konferencij|sajam|školovanj|radionic/i.test(trip.purpose)) {
      if (!twoMeals && days > 1 && rnd.chance(0.3)) twoMeals = 1;
      if (rnd.chance(0.7)) oneMeal = Math.max(1, days - twoMeals - 1);
    } else if (trip.nights > 0 && rnd.chance(0.25)) {
      oneMeal = 1;
    }
    const advance =
      trip.country !== "HR" && trip.nights > 0
        ? rnd.pick([0, 100, 200, 300, 400])
        : trip.nights > 1
          ? rnd.pick([0, 0, 50, 100])
          : 0;

    const calc = calculateOrder(
      {
        issue_date: issueDate,
        purpose: trip.purpose,
        distance_km: trip.distanceKm,
        departure_at: trip.departure,
        return_at: trip.return,
        transport_type: trip.transport,
        odometer_start: odometerStart,
        odometer_end: odometerEnd,
        one_meal_days: oneMeal,
        two_meals_days: twoMeals,
        advance_payment_eur: advance,
        expenses,
        country_code: trip.country,
      },
      settings
    );

    const id = data.orders.length + pending.length + 1;
    pending.push({
      trip,
      order: {
        id,
        company_id: companyId,
        country_code: trip.country,
        order_number: "",
        year: Number(issueDate.slice(0, 4)),
        seq_number: 0,
        status,
        issue_date: issueDate,
        employee_id: employee.id,
        employee_name: employee.full_name,
        employee_oib: employee.oib,
        employee_job_title: employee.job_title,
        employee_address: employee.address,
        purpose: trip.purpose,
        origin: scenario.base,
        destination: trip.destination,
        distance_km: trip.distanceKm,
        departure_at: trip.departure,
        return_at: trip.return,
        transport_type: trip.transport,
        vehicle_id: vehicle?.id ?? null,
        vehicle_make_model: vehicle?.make_model ?? null,
        vehicle_license_plate: vehicle?.license_plate ?? null,
        odometer_start: odometerStart,
        odometer_end: odometerEnd,
        total_km: calc.totalKm,
        one_meal_days: oneMeal,
        two_meals_days: twoMeals,
        advance_payment_eur: advance,
        trip_report: settled && !trip.forced?.issueDate ? tripReport(scenario, trip.purpose, rnd) : "",
        per_diem_total_eur: calc.perDiem.netPerDiemEur,
        mileage_total_eur: calc.mileageTotalEur,
        expenses_total_eur: calc.expensesTotalEur,
        total_amount_eur: calc.totalAmountEur,
        balance_due_eur: calc.balanceDueEur,
        approved_by: scenario.director,
        created_at: `${issueDate}T09:00:00Z`,
        updated_at: `${settled ? addDays(trip.endDay, 1) : issueDate}T10:00:00Z`,
        expenses,
      },
    });
  }

  // Brojevi naloga teku redom izdavanja, posebno za svaku godinu.
  pending.sort((a, b) =>
    a.order.issue_date === b.order.issue_date
      ? a.order.id - b.order.id
      : a.order.issue_date < b.order.issue_date
        ? -1
        : 1
  );
  const firstId = data.orders.length + 1;
  const sequence = new Map<number, number>();
  let expenseId = data.orders.reduce((m, o) => m + (o.expenses?.length ?? 0), 0);
  pending.forEach(({ order }, index) => {
    const seq = (sequence.get(order.year) ?? 0) + 1;
    sequence.set(order.year, seq);
    order.id = firstId + index;
    order.seq_number = seq;
    order.order_number = `${scenario.prefix}-${order.year}-${String(seq).padStart(3, "0")}`;
    order.expenses = (order.expenses || []).map((e) => ({
      ...e,
      id: ++expenseId,
      travel_order_id: order.id,
    }));
    data.orders.push(order);
  });

  /* Prolazi autocestom i nadoplate, kronološki, uz stvarno vođenje salda */
  const pushTx = (tx: Partial<CrolibertasTransaction> & Pick<CrolibertasTransaction, "tx_type" | "tx_date">) =>
    data.crolibertasTransactions.push({
      id: data.crolibertasTransactions.length + 1,
      company_id: companyId,
      account_id: prepaid.id,
      account_name: prepaid.name,
      enrollment_id: null,
      enc_device_id: null,
      enc_serial_number: null,
      vehicle_id: null,
      vehicle_make_model: null,
      travel_order_id: null,
      travel_order_number: null,
      license_plate: "",
      operator: "CROLIBERTAS_UNIFIED",
      highway: "",
      entry_point: "",
      exit_point: "",
      distance_km: 0,
      vehicle_category: "I",
      detection_method: "KUPNJA_KREDITA",
      payment_channel: "",
      gross_amount_eur: 0,
      discount_pct: 0,
      amount_eur: 0,
      balance_after_eur: null,
      reference_number: "",
      description: "",
      created_at: `${tx.tx_date}T12:00:00Z`,
      ...tx,
    });

  const passages = pending
    .filter(({ trip }) => trip.endDay < today && trip.vehicle && enrollments.has(trip.vehicle.plate))
    .flatMap(({ order, trip }) => {
      const enrollment = enrollments.get(trip.vehicle!.plate)!;
      return tollLegs(scenario.base, trip).map((leg) => ({ order, enrollment, leg }));
    })
    .sort((a, b) => (a.leg.day < b.leg.day ? -1 : a.leg.day > b.leg.day ? 1 : a.order.id - b.order.id));

  const netToll = (enrollment: CrolibertasEnrollment, leg: TollLeg) =>
    calculateCrolibertasToll({
      baseCat1TollEur: leg.toll,
      vehicleCategory: enrollment.vehicle_category,
      billingMode: enrollment.billing_mode,
      accountDiscountPct:
        enrollment.billing_mode === "ENC" ? prepaid.discount_pct : 0,
      emissionClass: enrollment.emission_class,
    });
  // Kod ručne nadoplate tvrtka uplaćuje tek kad je račun gotovo prazan.
  const topupBelow = scenario.account.lowAtEnd ? 2 : scenario.account.threshold;
  const encTolls = passages
    .filter((p) => p.enrollment.billing_mode === "ENC")
    .map((p) => netToll(p.enrollment, p.leg).netTollEur);
  const closingBalance = (opening: number) =>
    encTolls.reduce((left, toll) => {
      let value = left;
      while (value - toll < topupBelow) value = round2(value + scenario.account.topup);
      return round2(value - toll);
    }, opening);
  let balance = scenario.account.openingBalance;
  if (scenario.account.lowAtEnd) {
    // Početni saldo biramo tako da račun danas padne ispod praga upozorenja.
    for (let step = 0; step < scenario.account.topup; step++) {
      if (closingBalance(balance) < scenario.account.threshold * 0.7) break;
      balance = round2(balance + 1);
    }
  }

  passages.forEach(({ order, enrollment, leg }, index) => {
    const withEnc = enrollment.billing_mode === "ENC";
    const enc = data.crolibertasEncDevices.find((d) => d.id === enrollment.enc_device_id);
    const toll = netToll(enrollment, leg);
    if (withEnc) {
      while (balance - toll.netTollEur < topupBelow) {
        balance = round2(balance + scenario.account.topup);
        pushTx({
          tx_type: "NADOPLATA",
          tx_date: leg.day,
          payment_channel: scenario.account.lowAtEnd ? "VIRMAN_IBAN" : "AUTO_NADOPLATA",
          gross_amount_eur: scenario.account.topup,
          amount_eur: scenario.account.topup,
          balance_after_eur: balance,
          reference_number: `HR00 ${scenario.account.number}`,
          description: scenario.account.lowAtEnd
            ? "Nadoplata virmanom"
            : "Automatska nadoplata ispod praga",
          created_at: `${leg.day}T06:00:00Z`,
        });
      }
      balance = round2(balance - toll.netTollEur);
    }
    pushTx({
      tx_type: "PROLAZ",
      tx_date: leg.day,
      account_id: withEnc ? prepaid.id : card.id,
      account_name: withEnc ? prepaid.name : card.name,
      enrollment_id: enrollment.id,
      enc_device_id: enc?.id ?? null,
      enc_serial_number: enc?.serial_number ?? null,
      vehicle_id: enrollment.vehicle_id,
      vehicle_make_model: enrollment.vehicle_make_model,
      travel_order_id: order.id,
      travel_order_number: order.order_number,
      license_plate: enrollment.license_plate,
      operator: inferOperatorFromHighways(leg.highways),
      highway: leg.highways.join("/"),
      entry_point: leg.from,
      exit_point: leg.to,
      distance_km: leg.km,
      vehicle_category: enrollment.vehicle_category,
      detection_method: withEnc ? "ENC_DSRC" : "ALPR_KAMERA",
      payment_channel: withEnc ? "PREPAID" : "POSTPAID",
      gross_amount_eur: toll.grossTollEur,
      discount_pct: toll.effectiveDiscountPct,
      amount_eur: toll.netTollEur,
      balance_after_eur: withEnc ? balance : null,
      reference_number: `CRO-${leg.day.replace(/-/g, "").slice(2)}-${String(index + 1).padStart(3, "0")}`,
      description: `Prolaz ${leg.highways.join("/")}, ${leg.from} – ${leg.to}`,
    });
  });

  prepaid.balance_eur = balance;
}

function domesticToll(base: string, destination: string): number {
  const stops = [base, ...destination.split(" – ")];
  const there = computeMultiStopRoute(stops).totalTollEur;
  const back = computeOptimalRoute(stops[stops.length - 1], base).estimatedTollEur;
  return round2((there + back) / 2);
}

interface TollLeg {
  day: string;
  from: string;
  to: string;
  km: number;
  toll: number;
  highways: string[];
}

const BORDER_EXITS: Record<string, { name: string; highways: string[]; km: number }> = {
  AT: { name: "Macelj", highways: ["A2"], km: 60 },
  DE: { name: "Macelj", highways: ["A2"], km: 60 },
  SI: { name: "Bregana", highways: ["A3"], km: 25 },
  HU: { name: "Branjin Vrh", highways: ["A5"], km: 24 },
  RS: { name: "Bajakovo", highways: ["A3"], km: 275 },
  IT: { name: "Rupa", highways: ["A1", "A6", "A7"], km: 170 },
  BA: { name: "Ploče", highways: ["A1"], km: 90 },
  ME: { name: "Ploče", highways: ["A1"], km: 90 },
};

function tollLegs(base: string, trip: PlannedTrip): TollLeg[] {
  if (trip.foreign) {
    const exit = BORDER_EXITS[trip.country];
    const toll = trip.foreign.hrToll ?? 0;
    if (!exit || toll <= 0) return [];
    const inner = entryPoint(base, exit.highways);
    const leg = { km: exit.km, toll, highways: exit.highways };
    return [
      { ...leg, day: trip.startDay, from: inner, to: exit.name },
      { ...leg, day: trip.endDay, from: exit.name, to: inner },
    ];
  }
  const stops = [base, ...trip.destination.split(" – "), base];
  return stops
    .slice(0, -1)
    .map((from, i) => {
      const route = computeOptimalRoute(from, stops[i + 1]);
      return {
        day: i === 0 ? trip.startDay : trip.endDay,
        from: entryPoint(from, route.highwaysUsed),
        to: entryPoint(stops[i + 1], route.highwaysUsed),
        km: route.distanceKm,
        toll: route.estimatedTollEur,
        highways: route.highwaysUsed.filter((h) => h.startsWith("A")),
      };
    })
    .filter((leg) => leg.toll > 0 && leg.highways.length > 0);
}
