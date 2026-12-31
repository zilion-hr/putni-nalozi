/**
 * Scenariji demo tvrtki: čime se bave, tko u njima radi i zašto putuju.
 * Sve tvrtke, osobe, OIB-i, IBAN-i i registracije su izmišljeni. OIB-i namjerno
 * imaju neispravnu kontrolnu znamenku kako ne bi pripadali stvarnoj osobi.
 * Same naloge i vožnje iz ovih scenarija slaže `demo-dataset.ts`.
 */
import type {
  CrolibertasEmissionClass,
  CrolibertasPaymentModel,
  CrolibertasVehicleCategory,
} from "./types";

export type WorkKind = "TEHNIKA" | "PRIJEVOZ" | "POSLOVNO" | "SAJAM" | "OPCE";

/** Koliko tko mjesečno vozi: loko, putovanja po Hrvatskoj i inozemstvo. */
export type TravelProfile =
  | "TEREN" // gotovo samo loko i obilasci u okolici
  | "SERVISER" // servisi po Hrvatskoj, dosta loko vožnji
  | "PRODAJA" // miješano: loko, Hrvatska i ponešto inozemstva
  | "IZVOZ" // pretežno inozemstvo
  | "VOZAC" // teretna i dostavna vozila, Hrvatska i inozemstvo
  | "PROJEKTI" // višednevni rad kod klijenata u Hrvatskoj i vani
  | "UPRAVA" // malo putovanja, veći udio inozemstva
  | "URED"; // putuje rijetko

export const PROFILE_MONTHLY_RATES: Record<
  TravelProfile,
  { loco: number; domestic: number; foreign: number }
> = {
  TEREN: { loco: 5.5, domestic: 0.5, foreign: 0 },
  SERVISER: { loco: 2.2, domestic: 2.4, foreign: 0.12 },
  PRODAJA: { loco: 2.0, domestic: 1.5, foreign: 0.3 },
  IZVOZ: { loco: 0.4, domestic: 0.4, foreign: 1.3 },
  VOZAC: { loco: 0, domestic: 1.9, foreign: 1.1 },
  PROJEKTI: { loco: 0.8, domestic: 1.4, foreign: 0.4 },
  UPRAVA: { loco: 0.6, domestic: 0.8, foreign: 0.5 },
  URED: { loco: 0.7, domestic: 0.2, foreign: 0.03 },
};

export interface DemoPerson {
  name: string;
  job: string;
  address: string;
  profile: TravelProfile;
  oib?: string;
  inactive?: boolean;
}

export interface DemoVehicle {
  model: string;
  plate: string;
  odometer: number;
  /** Ime vlasnika; samo za privatna vozila. */
  owner?: string;
  category?: CrolibertasVehicleCategory;
  emission?: CrolibertasEmissionClass;
  weightKg?: number;
  /** Samo vozači smiju zadužiti ova vozila. */
  driversOnly?: boolean;
  /** Naplata cestarine: ENC uređaj, očitanje tablice ili nije prijavljeno. */
  toll?: "ENC" | "ALPR" | "NONE";
  inactive?: boolean;
}

export interface DomesticDestination {
  /** Više gradova odvaja se s " – " (kružna tura). */
  to: string;
  purposes: string[];
  weight?: number;
}

export interface ForeignDestination {
  city: string;
  country: string;
  km: number;
  /** Sati vožnje (ili puta do zračne luke) do hrvatske granice. */
  borderHours: number;
  nights: [number, number];
  byPlane?: boolean;
  /** Cestarina kroz Hrvatsku u jednom smjeru, I. skupina. */
  hrToll?: number;
  hotelEur: number;
  purposes: string[];
  weight?: number;
}

export interface LocoSpot {
  to: string;
  km: number;
  purposes: string[];
}

export interface DemoCompanyScenario {
  id: number;
  name: string;
  oib: string;
  address: string;
  city: string;
  base: string;
  iban: string;
  director: string;
  prefix: string;
  createdAt: string;
  /** Kratki opis djelatnosti, za dokumentaciju i vodič kroz demonstraciju. */
  business: string;
  people: DemoPerson[];
  vehicles: DemoVehicle[];
  domestic: DomesticDestination[];
  foreign: ForeignDestination[];
  loco: LocoSpot[];
  /** Izvješća s puta po vrsti posla. */
  reports: Record<WorkKind, string[]>;
  account: {
    name: string;
    number: string;
    openingBalance: number;
    topup: number;
    threshold: number;
    /** Ako je zadano, saldo se na kraju spušta ispod praga (upozorenje). */
    lowAtEnd?: boolean;
  };
  card: {
    name: string;
    brand: string;
    last4: string;
    /** Istek kartice u mjesecima od danas. */
    expiresInMonths: number;
    model: CrolibertasPaymentModel;
  };
}

const ADRIATIK: DemoCompanyScenario = {
  id: 1,
  name: "Adriatik Tehnologije d.o.o.",
  oib: "12345678901",
  address: "Radnička cesta 80",
  city: "10000 Zagreb",
  base: "Zagreb",
  iban: "HR1223400091100123456",
  director: "Ivan Horvat",
  prefix: "PN",
  createdAt: "2026-01-10T08:00:00Z",
  business:
    "Uvođenje ERP sustava i održavanje računalne opreme. Konzultanti rade kod klijenata po cijeloj Hrvatskoj, tehničari obilaze Zagreb, a prodaja ide na sajmove i sastanke u Austriju, Njemačku i Sloveniju.",
  people: [
    { name: "Marko Kovačević", job: "Voditelj projekata", address: "Ilica 142, Zagreb", profile: "PROJEKTI", oib: "23456789012" },
    { name: "Ana Babić", job: "Konzultantica za prodaju", address: "Vukovarska 45, Zagreb", profile: "PRODAJA", oib: "34567890123" },
    { name: "Luka Novak", job: "Terenski inženjer", address: "Savska cesta 90, Zagreb", profile: "SERVISER", oib: "45678901234" },
    { name: "Ivan Horvat", job: "Direktor", address: "Pantovčak 31, Zagreb", profile: "UPRAVA" },
    { name: "Petra Vuković", job: "Voditeljica prodaje", address: "Maksimirska 58, Zagreb", profile: "PRODAJA" },
    { name: "Tomislav Šarić", job: "ERP konzultant", address: "Dubrava 211, Zagreb", profile: "PROJEKTI" },
    { name: "Maja Perković", job: "ERP konzultantica", address: "Trešnjevački trg 4, Zagreb", profile: "PROJEKTI" },
    { name: "Filip Jukić", job: "Sistemski administrator", address: "Horvaćanska 77, Zagreb", profile: "SERVISER" },
    { name: "Nikola Matić", job: "Serviser računalne opreme", address: "Zagrebačka 12, Velika Gorica", profile: "TEREN" },
    { name: "Dino Barišić", job: "Serviser računalne opreme", address: "Sesvetska 40, Zagreb", profile: "TEREN" },
    { name: "Karla Lončar", job: "Voditeljica podrške", address: "Kneza Branimira 9, Zagreb", profile: "SERVISER" },
    { name: "Hrvoje Pavlić", job: "Mrežni inženjer", address: "Selska 133, Zagreb", profile: "SERVISER" },
    { name: "Lucija Tomić", job: "Voditeljica izvoza", address: "Bukovačka 65, Zagreb", profile: "IZVOZ" },
    { name: "Ante Grgić", job: "Poslovni analitičar", address: "Avenija Dubrovnik 15, Zagreb", profile: "PROJEKTI" },
    { name: "Iva Blažević", job: "Voditeljica marketinga", address: "Heinzelova 22, Zagreb", profile: "PRODAJA" },
    { name: "Domagoj Rukavina", job: "Programer", address: "Vrbik 8, Zagreb", profile: "URED" },
    { name: "Martina Klarić", job: "Programerka", address: "Jarunska 5, Zagreb", profile: "URED" },
    { name: "Stjepan Bošnjak", job: "Arhitekt sustava", address: "Folnegovićevo naselje 6, Zagreb", profile: "PROJEKTI" },
    { name: "Ivana Kralj", job: "Voditeljica računovodstva", address: "Prilaz baruna Filipovića 18, Zagreb", profile: "URED" },
    { name: "Mateo Živković", job: "Tehničar za instalacije", address: "Ulica grada Vukovara 220, Zagreb", profile: "TEREN" },
    { name: "Sara Brkić", job: "Trenerica korisnika", address: "Zvonimirova 81, Zagreb", profile: "PROJEKTI" },
    { name: "Josip Zorić", job: "Voditelj nabave", address: "Kustošijanska 14, Zagreb", profile: "PRODAJA" },
    { name: "Nina Galić", job: "Uredska administratorica", address: "Črnomerec 27, Zagreb", profile: "URED" },
    { name: "Robert Cindrić", job: "Tehničar podrške", address: "Karlovačka 50, Zagreb", profile: "TEREN" },
    { name: "Tea Majer", job: "Projektna koordinatorica", address: "Petrova 101, Zagreb", profile: "URED", inactive: true },
  ],
  vehicles: [
    { model: "Škoda Octavia 2.0 TDI", plate: "ZG-4582-HR", odometer: 78120, owner: "Marko Kovačević", weightKg: 2010, toll: "ALPR" },
    { model: "Volkswagen Golf 8", plate: "ZG-9012-AB", odometer: 33400, weightKg: 1950, toll: "ENC" },
    { model: "Renault Clio 1.5 dCi", plate: "ZG-1129-CD", odometer: 58830, owner: "Ana Babić", weightKg: 1680, toll: "NONE" },
    { model: "Škoda Superb Combi 2.0 TDI", plate: "ZG-3307-KT", odometer: 47210, weightKg: 2240, toll: "ENC" },
    { model: "Volkswagen Passat Variant", plate: "ZG-6641-LM", odometer: 88940, weightKg: 2190, toll: "ENC" },
    { model: "Toyota Corolla Hybrid", plate: "ZG-2875-EN", odometer: 21650, weightKg: 1820, toll: "ENC" },
    { model: "Volkswagen Caddy Cargo", plate: "ZG-5190-SP", odometer: 64300, weightKg: 2250, toll: "ENC" },
    { model: "Tesla Model 3", plate: "ZG-7708-EV", odometer: 18200, emission: "EV_ZERO", weightKg: 2230, toll: "ENC" },
    { model: "Opel Astra 1.5 D", plate: "ZG-8420-NM", odometer: 96480, owner: "Nikola Matić", weightKg: 1870, toll: "NONE" },
    { model: "Hyundai i30", plate: "ZG-1573-DB", odometer: 71260, owner: "Dino Barišić", weightKg: 1820, toll: "NONE" },
    { model: "Dacia Duster", plate: "ZG-6094-MZ", odometer: 54890, owner: "Mateo Živković", weightKg: 1870, toll: "NONE" },
    { model: "Peugeot 308 SW", plate: "ZG-2236-RC", odometer: 112340, owner: "Robert Cindrić", weightKg: 1960, toll: "NONE" },
    { model: "Mazda 6", plate: "ZG-9981-PV", odometer: 67050, owner: "Petra Vuković", weightKg: 2030, toll: "ALPR" },
    { model: "Kia Ceed", plate: "ZG-3452-HP", odometer: 83170, owner: "Hrvoje Pavlić", weightKg: 1880, toll: "NONE" },
    { model: "Ford Focus 1.5 TDCi", plate: "ZG-7015-KA", odometer: 148900, weightKg: 1900, toll: "NONE", inactive: true },
  ],
  domestic: [
    { to: "Rijeka", weight: 3, purposes: ["Uvođenje ERP sustava i edukacija korisnika u luci Rijeka", "Pregled rada skladišnog modula kod klijenta", "Migracija podataka i probni obračun plaća"] },
    { to: "Split", weight: 3, purposes: ["Sastanak s klijentom oko godišnjeg ugovora o održavanju", "Instalacija poslužitelja i mrežne opreme", "Radionica za ključne korisnike ERP sustava"] },
    { to: "Osijek", weight: 2, purposes: ["Snimka stanja i analiza poslovnih procesa", "Puštanje modula proizvodnje u rad"] },
    { to: "Varaždin", weight: 3, purposes: ["Servis mrežne opreme u proizvodnom pogonu", "Prezentacija rješenja novom klijentu"] },
    { to: "Zadar", weight: 2, purposes: ["Zamjena diskovnog sustava i provjera kopija", "Edukacija računovodstva hotelske grupe"] },
    { to: "Karlovac", weight: 2, purposes: ["Redovni servis poslužitelja", "Dogovor o proširenju licenci"] },
    { to: "Slavonski Brod", purposes: ["Uvođenje mobilnog skladišta"] },
    { to: "Dubrovnik", purposes: ["Stručna konferencija o digitalizaciji poslovanja", "Integracija hotelskog sustava s financijama"] },
    { to: "Koprivnica", purposes: ["Optimizacija izvještaja za kontroling"] },
    { to: "Rijeka – Pula", purposes: ["Obilazak klijenata na Kvarneru i u Istri"] },
    { to: "Zadar – Šibenik – Split", purposes: ["Kružni obilazak klijenata u Dalmaciji"] },
  ],
  foreign: [
    { city: "Beč", country: "AT", km: 370, borderHours: 1.5, nights: [1, 2], hrToll: 3.7, hotelEur: 128, weight: 3, purposes: ["Sastanak s partnerom za distribuciju softvera", "Radionica o integraciji ERP sustava kod austrijskog klijenta"] },
    { city: "München", country: "DE", km: 550, borderHours: 1, nights: [2, 3], hrToll: 7.4, hotelEur: 145, weight: 2, purposes: ["Sajam informatičke opreme i sastanci s dobavljačima", "Uvođenje sustava u podružnici klijenta"] },
    { city: "Ljubljana", country: "SI", km: 140, borderHours: 0.5, nights: [0, 1], hotelEur: 105, weight: 3, purposes: ["Prezentacija rješenja slovenskom partneru", "Tehnički sastanak o zajedničkom projektu"] },
    { city: "Amsterdam", country: "NL", km: 1350, borderHours: 2, nights: [2, 3], byPlane: true, hotelEur: 176, purposes: ["Godišnja partnerska konferencija proizvođača softvera"] },
    { city: "Beograd", country: "RS", km: 390, borderHours: 3, nights: [1, 2], hrToll: 17.8, hotelEur: 92, purposes: ["Pregovori o zastupstvu za regiju"] },
    { city: "London", country: "GB", km: 1650, borderHours: 2, nights: [2, 3], byPlane: true, hotelEur: 189, purposes: ["Sajam poslovnih rješenja i sastanci s investitorima"] },
  ],
  loco: [
    { to: "Novi Zagreb, Buzin", km: 18, purposes: ["Servis računala kod klijenta", "Isporuka mrežne opreme"] },
    { to: "Poslovna zona Jankomir", km: 24, purposes: ["Preuzimanje opreme kod dobavljača", "Zamjena pisača u poslovnici klijenta"] },
    { to: "Sesvete", km: 26, purposes: ["Hitna intervencija na mreži", "Postavljanje blagajne"] },
    { to: "Velika Gorica", km: 34, purposes: ["Redovno održavanje računala", "Ugradnja bežične mreže"] },
    { to: "Dubrava, poliklinika", km: 14, purposes: ["Servis poslužitelja u poliklinici"] },
    { to: "Zaprešić", km: 42, purposes: ["Obilazak klijenta i dogovor o nadogradnji"] },
    { to: "Porezna uprava, Avenija Dubrovnik", km: 11, purposes: ["Predaja dokumentacije"] },
    { to: "Zračna luka Franjo Tuđman", km: 30, purposes: ["Doček poslovnog partnera"] },
  ],
  reports: {
    TEHNIKA: [
      "Posao završen prema planu, klijent je potpisao zapisnik o primopredaji.",
      "Sustav pušten u rad, dvije sitne dorade dogovorene kroz podršku na daljinu.",
      "Oprema ugrađena i testirana. Stara oprema preuzeta za zbrinjavanje.",
    ],
    PRIJEVOZ: [
      "Oprema isporučena i preuzeta bez primjedbi.",
    ],
    POSLOVNO: [
      "Dogovoreni uvjeti suradnje, ponuda se šalje do kraja tjedna.",
      "Klijent traži proširenje licenci, sljedeći sastanak za dva tjedna.",
    ],
    SAJAM: [
      "Održano 9 sastanaka, tri tvrtke traže ponudu.",
      "Prikupljeni kontakti upisani u CRM, dogovorena dva predstavljanja.",
    ],
    OPCE: [
      "Sastanak održan, zapisnik poslan svim sudionicima.",
      "Popisani zahtjevi klijenta, analiza se dovršava u uredu.",
    ],
  },
  account: { name: "Adriatik Prepaid ESNC", number: "420018472910", openingBalance: 120, topup: 150, threshold: 40 },
  card: { name: "Poslovna Visa kartica (ALPR)", brand: "Visa Business", last4: "4821", expiresInMonths: 14, model: "POSTPAID_CARD" },
};

const SLAVONIJA: DemoCompanyScenario = {
  id: 2,
  name: "Slavonija Logistika d.o.o.",
  oib: "98765432109",
  address: "Europska avenija 24",
  city: "31000 Osijek",
  base: "Osijek",
  iban: "HR9823600001102938475",
  director: "Marija Jurić",
  prefix: "SL",
  createdAt: "2026-01-15T08:00:00Z",
  business:
    "Prijevoz i skladištenje robe. Vozači kombijima i kamionima voze po Hrvatskoj, Mađarskoj, Srbiji, BiH i Njemačkoj, a komercijala obilazi kupce i skladišta u Slavoniji.",
  people: [
    { name: "Josip Knežević", job: "Voditelj distribucije", address: "Strossmayerova 112, Osijek", profile: "PRODAJA", oib: "56789012345" },
    { name: "Ivana Radić", job: "Referentica nabave", address: "Vukovarska 18, Osijek", profile: "TEREN", oib: "67890123456" },
    { name: "Marija Jurić", job: "Direktorica", address: "Kapucinska 7, Osijek", profile: "UPRAVA" },
    { name: "Zoran Pejić", job: "Vozač teretnog vozila", address: "Sjenjak 33, Osijek", profile: "VOZAC" },
    { name: "Damir Ćosić", job: "Vozač teretnog vozila", address: "Kolodvorska 19, Đakovo", profile: "VOZAC" },
    { name: "Mario Vidaković", job: "Vozač teretnog vozila", address: "Zagrebačka 88, Vinkovci", profile: "VOZAC" },
    { name: "Krešimir Lukić", job: "Vozač teretnog vozila", address: "Ribarska 4, Osijek", profile: "VOZAC" },
    { name: "Goran Marić", job: "Vozač dostavnog vozila", address: "Retfala 61, Osijek", profile: "VOZAC" },
    { name: "Branimir Kolar", job: "Vozač dostavnog vozila", address: "Kralja Zvonimira 10, Valpovo", profile: "VOZAC" },
    { name: "Siniša Dragić", job: "Vozač dostavnog vozila", address: "Vukovarska 210, Osijek", profile: "VOZAC" },
    { name: "Igor Benić", job: "Vozač dostavnog vozila", address: "Frankopanska 71, Osijek", profile: "VOZAC" },
    { name: "Vedran Stanić", job: "Vozač teretnog vozila", address: "Ulica hrvatskih branitelja 5, Našice", profile: "VOZAC" },
    { name: "Ivona Hodak", job: "Disponentica", address: "Divaltova 27, Osijek", profile: "URED" },
    { name: "Mladen Tadić", job: "Voditelj voznog parka", address: "Trpimirova 13, Osijek", profile: "TEREN" },
    { name: "Snježana Bilić", job: "Komercijalistica", address: "Gundulićeva 36, Osijek", profile: "PRODAJA" },
    { name: "Dario Šimić", job: "Komercijalist", address: "Županijska 21, Osijek", profile: "PRODAJA" },
    { name: "Vlatka Orešković", job: "Voditeljica skladišta", address: "Nemetinska 9, Osijek", profile: "TEREN" },
    { name: "Renato Filipović", job: "Kontrolor skladišta", address: "Bosutska 44, Osijek", profile: "TEREN" },
    { name: "Matea Zec", job: "Carinska deklarantica", address: "Svačićeva 8, Osijek", profile: "TEREN" },
    { name: "Tihomir Balog", job: "Voditelj međunarodnog prijevoza", address: "Čepinska 102, Osijek", profile: "IZVOZ" },
    { name: "Lidija Perić", job: "Računovotkinja", address: "Reisnerova 15, Osijek", profile: "URED" },
    { name: "Kristijan Vrban", job: "Mehaničar", address: "Tenjska 57, Osijek", profile: "SERVISER" },
    { name: "Helena Gašpar", job: "Voditeljica kvalitete", address: "Park kralja Petra Krešimira 2, Osijek", profile: "PROJEKTI" },
    { name: "Dragan Milić", job: "Skladištar", address: "Drinska 16, Osijek", profile: "URED" },
    { name: "Anita Horvatić", job: "Administratorica", address: "Lošinjska 3, Osijek", profile: "URED" },
    { name: "Boris Sučić", job: "Vozač teretnog vozila", address: "Matije Gupca 29, Belišće", profile: "VOZAC" },
    { name: "Željko Rakić", job: "Vozač dostavnog vozila", address: "Biševska 12, Osijek", profile: "VOZAC", inactive: true },
  ],
  vehicles: [
    { model: "Škoda Superb 2.0 TDI", plate: "OS-7741-SL", odometer: 44250, weightKg: 2150, toll: "ENC" },
    { model: "MAN TGX 18.470", plate: "OS-1180-TR", odometer: 412600, category: "IV", weightKg: 18000, driversOnly: true, toll: "ENC" },
    { model: "Mercedes-Benz Actros 1845", plate: "OS-1181-TR", odometer: 368900, category: "IV", weightKg: 18000, driversOnly: true, toll: "ENC" },
    { model: "Volvo FH 460", plate: "OS-1182-TR", odometer: 287340, category: "IV", weightKg: 18000, driversOnly: true, toll: "ENC" },
    { model: "Iveco Eurocargo 120", plate: "OS-1184-TR", odometer: 196700, category: "III", emission: "EURO_V_EEV", weightKg: 12000, driversOnly: true, toll: "ENC" },
    { model: "Mercedes-Benz Sprinter 317", plate: "OS-2205-DO", odometer: 148200, category: "II", weightKg: 3500, driversOnly: true, toll: "ENC" },
    { model: "Volkswagen Crafter 35", plate: "OS-2206-DO", odometer: 121800, category: "II", weightKg: 3500, driversOnly: true, toll: "ENC" },
    { model: "Fiat Ducato Maxi", plate: "OS-2207-DO", odometer: 176450, category: "II", emission: "EURO_V_EEV", weightKg: 3500, driversOnly: true, toll: "ENC" },
    { model: "Renault Megane 1.5 dCi", plate: "OS-3390-KM", odometer: 92100, weightKg: 1870, toll: "ENC" },
    { model: "Dacia Dokker Van", plate: "OS-4415-SK", odometer: 81500, weightKg: 1890, toll: "NONE" },
    { model: "Volkswagen Polo", plate: "OS-8812-IR", odometer: 63920, owner: "Ivana Radić", weightKg: 1620, toll: "NONE" },
    { model: "Opel Insignia", plate: "OS-5057-MT", odometer: 134780, owner: "Mladen Tadić", weightKg: 2180, toll: "NONE" },
    { model: "Suzuki Vitara", plate: "OS-6623-VO", odometer: 41230, owner: "Vlatka Orešković", weightKg: 1730, toll: "NONE" },
    { model: "Seat Leon", plate: "OS-7109-RF", odometer: 88060, owner: "Renato Filipović", weightKg: 1830, toll: "NONE" },
    { model: "Citroën C3", plate: "OS-9034-MZ", odometer: 52710, owner: "Matea Zec", weightKg: 1580, toll: "NONE" },
    { model: "Audi A4 Avant", plate: "OS-2468-DS", odometer: 119400, owner: "Dario Šimić", weightKg: 2150, toll: "ALPR" },
  ],
  domestic: [
    { to: "Zagreb", weight: 5, purposes: ["Prijevoz robe u distributivni centar", "Pregovori s logističkim partnerom", "Dostava paletne robe trgovačkom lancu"] },
    { to: "Slavonski Brod", weight: 3, purposes: ["Preuzimanje robe iz tvornice", "Kontrola skladišta podizvođača"] },
    { to: "Vukovar", weight: 2, purposes: ["Preuzimanje kontejnera u luci Vukovar", "Carinski pregled pošiljke"] },
    { to: "Rijeka", weight: 2, purposes: ["Preuzimanje kontejnera s brodskog terminala", "Dogovor o lučkim uslugama"] },
    { to: "Virovitica", weight: 2, purposes: ["Prijevoz namještaja za kupca", "Obilazak kupca i potpis ugovora"] },
    { to: "Požega", weight: 2, purposes: ["Dostava ambalaže prehrambenoj industriji"] },
    { to: "Split", purposes: ["Prijevoz robe za hotelski lanac", "Izvanredna dostava rezervnih dijelova"] },
    { to: "Zagreb – Varaždin", weight: 2, purposes: ["Dostava na dvije lokacije u jednoj turi"] },
    { to: "Vinkovci", weight: 2, purposes: ["Kontrola pretovara na željezničkom kolodvoru"] },
  ],
  foreign: [
    { city: "Budimpešta", country: "HU", km: 270, borderHours: 0.8, nights: [0, 1], hrToll: 2.4, hotelEur: 82, weight: 4, purposes: ["Prijevoz elektroničke opreme", "Preuzimanje robe iz carinskog skladišta"] },
    { city: "Novi Sad", country: "RS", km: 130, borderHours: 0.8, nights: [0, 0], hotelEur: 70, weight: 3, purposes: ["Dostava rezervnih dijelova kupcu", "Usklađivanje carinske dokumentacije"] },
    { city: "Beograd", country: "RS", km: 200, borderHours: 1, nights: [0, 1], hotelEur: 85, weight: 2, purposes: ["Prijevoz zbirne pošiljke"] },
    { city: "Sarajevo", country: "BA", km: 235, borderHours: 1.2, nights: [1, 1], hotelEur: 74, weight: 2, purposes: ["Dostava strojne opreme", "Sastanak s partnerom za zbirni prijevoz"] },
    { city: "Nürnberg", country: "DE", km: 960, borderHours: 3.5, nights: [2, 3], hrToll: 23.6, hotelEur: 96, weight: 3, purposes: ["Prijevoz autodijelova za njemačkog kupca", "Povratni utovar kućanskih aparata"] },
    { city: "Beč", country: "AT", km: 480, borderHours: 1, nights: [1, 2], hotelEur: 104, weight: 2, purposes: ["Prijevoz prehrambenih proizvoda", "Sajam logistike i transporta"] },
    { city: "Milano", country: "IT", km: 880, borderHours: 4, nights: [2, 3], hrToll: 19.9, hotelEur: 118, purposes: ["Preuzimanje strojeva za kupca iz Osijeka"] },
  ],
  loco: [
    { to: "Industrijska zona Nemetin", km: 16, purposes: ["Kontrola carinskog skladišta", "Predaja carinske dokumentacije"] },
    { to: "Čepin", km: 22, purposes: ["Obilazak kupca", "Dogovor o terminu istovara"] },
    { to: "Zračna luka Osijek", km: 38, purposes: ["Preuzimanje hitne pošiljke"] },
    { to: "Donji grad, servis vozila", km: 9, purposes: ["Odvoz dokumentacije za tehnički pregled", "Preuzimanje rezervnih dijelova"] },
    { to: "Tenja", km: 18, purposes: ["Pregled najma skladišnog prostora"] },
    { to: "Bizovac", km: 40, purposes: ["Kontrola utovara kod kupca"] },
    { to: "Josipovac", km: 17, purposes: ["Inventura izdvojenog skladišta"] },
    { to: "Trgovački sud Osijek", km: 7, purposes: ["Predaja dokumenata"] },
  ],
  reports: {
    TEHNIKA: [
      "Pregled obavljen, nedostaci otklonjeni na licu mjesta.",
    ],
    PRIJEVOZ: [
      "Roba isporučena bez oštećenja, prijevozni dokumenti potpisani.",
      "Čekanje na istovaru sat i pol, ostalo prema planu.",
      "Povratni utovar realiziran, vozilo vraćeno bez kvara.",
    ],
    POSLOVNO: [
      "Dogovoreni uvjeti suradnje za iduću godinu.",
      "Ponuda prihvaćena, ugovor se potpisuje sljedeći tjedan.",
    ],
    SAJAM: [
      "Razgovori s pet prijevoznika, dva su zainteresirana za stalnu liniju.",
    ],
    OPCE: [
      "Zapisnik o kontroli potpisan, bez većih nedostataka.",
      "Dokumentacija usklađena, pošiljka puštena u promet.",
    ],
  },
  account: { name: "Slavonija Logistika Flota Prepaid", number: "420055318802", openingBalance: 420, topup: 500, threshold: 100 },
  card: { name: "Mastercard flota (ALPR)", brand: "Mastercard Business", last4: "7730", expiresInMonths: 20, model: "POSTPAID_CARD" },
};

const JADRAN: DemoCompanyScenario = {
  id: 3,
  name: "Jadran Klima Servis d.o.o.",
  oib: "31415926501",
  address: "Domovinskog rata 61",
  city: "21000 Split",
  base: "Split",
  iban: "HR4524070001100654321",
  director: "Toni Marušić",
  prefix: "JK",
  createdAt: "2026-02-03T08:00:00Z",
  business:
    "Ugradnja i servis klima uređaja, hladnjača i ventilacije. Serviseri većinu mjeseca voze loko po Splitu i okolici, a hotele i brodogradilišta obilaze od Zadra do Dubrovnika. U inozemstvo idu rijetko, na školovanja kod proizvođača i na gradilišta u BiH i Crnoj Gori.",
  people: [
    { name: "Toni Marušić", job: "Direktor", address: "Meje 14, Split", profile: "UPRAVA" },
    { name: "Jure Bašić", job: "Voditelj servisa", address: "Vukovarska 77, Split", profile: "SERVISER" },
    { name: "Mate Čović", job: "Serviser rashladnih uređaja", address: "Poljička cesta 28, Split", profile: "TEREN" },
    { name: "Duje Režić", job: "Serviser rashladnih uređaja", address: "Kaštelanska 5, Solin", profile: "TEREN" },
    { name: "Šime Pavić", job: "Serviser rashladnih uređaja", address: "Franje Tuđmana 190, Kaštela", profile: "TEREN" },
    { name: "Roko Mandić", job: "Serviser rashladnih uređaja", address: "Mosećka 48, Split", profile: "SERVISER" },
    { name: "Ivo Lasić", job: "Monter klima uređaja", address: "Hercegovačka 11, Split", profile: "TEREN" },
    { name: "Bruno Vukas", job: "Monter klima uređaja", address: "Zagrebačka 3, Omiš", profile: "TEREN" },
    { name: "Marin Jerković", job: "Monter ventilacije", address: "Velebitska 52, Split", profile: "SERVISER" },
    { name: "Ante Krstulović", job: "Monter ventilacije", address: "Gospe od Otoka 6, Solin", profile: "SERVISER" },
    { name: "Stipe Ivančić", job: "Električar", address: "Matoševa 39, Split", profile: "SERVISER" },
    { name: "Nikša Buljan", job: "Električar", address: "Trg Hrvatske bratske zajednice 2, Split", profile: "TEREN" },
    { name: "Lana Dujmović", job: "Projektantica", address: "Bračka 15, Split", profile: "PROJEKTI" },
    { name: "Frane Radman", job: "Voditelj gradilišta", address: "Kopilica 24, Split", profile: "PROJEKTI" },
    { name: "Katarina Milanović", job: "Voditeljica prodaje", address: "Sukoišanska 31, Split", profile: "PRODAJA" },
    { name: "Vinko Žuvela", job: "Komercijalist za hotele", address: "Put Firula 40, Split", profile: "PRODAJA" },
    { name: "Andrea Bilonić", job: "Voditeljica ureda", address: "Dubrovačka 47, Split", profile: "URED" },
    { name: "Jelena Kovač", job: "Računovotkinja", address: "Getaldićeva 9, Split", profile: "URED" },
    { name: "Petar Šestan", job: "Skladištar", address: "Kralja Zvonimira 84, Solin", profile: "URED" },
    { name: "Zvonimir Lovrić", job: "Serviser hladnjača", address: "Put Mostina 17, Split", profile: "SERVISER" },
    { name: "Karlo Tadin", job: "Pripravnik serviser", address: "Lička 1, Split", profile: "TEREN" },
    { name: "Marta Botić", job: "Dispečerica servisa", address: "Šibenska 20, Split", profile: "URED" },
    { name: "Hrvoje Runjić", job: "Tehnički voditelj", address: "Tolstojeva 38, Split", profile: "PROJEKTI" },
  ],
  vehicles: [
    { model: "Volkswagen Transporter T6.1", plate: "ST-1410-JK", odometer: 97300, weightKg: 3000, toll: "ENC" },
    { model: "Ford Transit Custom", plate: "ST-1411-JK", odometer: 84100, weightKg: 3100, toll: "ENC" },
    { model: "Citroën Jumper L3H2", plate: "ST-1412-JK", odometer: 132500, category: "II", weightKg: 3500, toll: "ENC" },
    { model: "Renault Trafic", plate: "ST-1413-JK", odometer: 71800, weightKg: 3010, toll: "ENC" },
    { model: "Škoda Octavia Combi", plate: "ST-1415-JK", odometer: 58900, weightKg: 2020, toll: "ENC" },
    { model: "Toyota Hilux", plate: "ST-1416-JK", odometer: 66400, weightKg: 3210, toll: "NONE" },
    { model: "Opel Corsa", plate: "ST-2581-MC", odometer: 91230, owner: "Mate Čović", weightKg: 1620, toll: "NONE" },
    { model: "Fiat Punto", plate: "ST-6072-DR", odometer: 162800, owner: "Duje Režić", weightKg: 1570, toll: "NONE" },
    { model: "Peugeot Partner", plate: "ST-3349-SP", odometer: 118640, owner: "Šime Pavić", weightKg: 2010, toll: "NONE" },
    { model: "Volkswagen Golf 7", plate: "ST-7726-IL", odometer: 127450, owner: "Ivo Lasić", weightKg: 1840, toll: "NONE" },
    { model: "Renault Kangoo", plate: "ST-4198-BV", odometer: 103980, owner: "Bruno Vukas", weightKg: 1950, toll: "NONE" },
    { model: "Hyundai Tucson", plate: "ST-8853-NB", odometer: 49720, owner: "Nikša Buljan", weightKg: 2190, toll: "NONE" },
    { model: "Dacia Sandero", plate: "ST-5507-KT", odometer: 38460, owner: "Karlo Tadin", weightKg: 1540, toll: "NONE" },
    { model: "BMW 320d", plate: "ST-9190-VZ", odometer: 109800, owner: "Vinko Žuvela", weightKg: 2150, toll: "ALPR" },
    { model: "Škoda Fabia", plate: "ST-2064-JB", odometer: 77350, owner: "Jure Bašić", weightKg: 1640, toll: "NONE" },
  ],
  domestic: [
    { to: "Šibenik", weight: 4, purposes: ["Servis klimatizacije u hotelskom kompleksu", "Hitan popravak hladnjače u ribarnici", "Izmjera prostora za novu ventilaciju"] },
    { to: "Makarska", weight: 4, purposes: ["Godišnji servis rashladnih uređaja u hotelu", "Ugradnja klima uređaja u apartmanima"] },
    { to: "Zadar", weight: 3, purposes: ["Ugradnja ventilacije u trgovačkom centru", "Primopredaja radova i mjerenje buke"] },
    { to: "Dubrovnik", weight: 3, purposes: ["Zamjena rashladnog agregata u hotelu", "Servis hladnjača u hotelskoj kuhinji"] },
    { to: "Ploče", weight: 2, purposes: ["Servis rashladnog skladišta u luci"] },
    { to: "Zagreb", weight: 2, purposes: ["Školovanje za rad s rashladnim plinovima", "Preuzimanje opreme iz središnjeg skladišta dobavljača"] },
    { to: "Šibenik – Zadar", weight: 2, purposes: ["Obilazak hotela i redovni pregledi klima uređaja"] },
    { to: "Makarska – Dubrovnik", weight: 2, purposes: ["Tura servisa po hotelima na jugu"] },
    { to: "Rijeka", purposes: ["Pregled ventilacije na brodu u brodogradilištu"] },
  ],
  foreign: [
    { city: "Mostar", country: "BA", km: 165, borderHours: 1.7, nights: [0, 1], hrToll: 6.2, hotelEur: 68, weight: 4, purposes: ["Ugradnja klimatizacije u trgovačkom centru", "Servis rashladnih komora"] },
    { city: "Podgorica", country: "ME", km: 340, borderHours: 4, nights: [1, 2], hrToll: 6.6, hotelEur: 79, weight: 2, purposes: ["Nadzor ugradnje ventilacije u hotelu"] },
    { city: "Verona", country: "IT", km: 760, borderHours: 5.5, nights: [2, 3], hrToll: 22.4, hotelEur: 126, weight: 2, purposes: ["Školovanje servisera kod proizvođača dizalica topline"] },
    { city: "Nürnberg", country: "DE", km: 1080, borderHours: 2, nights: [2, 3], byPlane: true, hotelEur: 158, purposes: ["Sajam rashladne tehnike i ventilacije"] },
  ],
  loco: [
    { to: "Solin", km: 13, purposes: ["Servis klima uređaja u ordinaciji", "Punjenje rashladnog sredstva"] },
    { to: "Kaštel Sućurac", km: 22, purposes: ["Popravak hladnjače u trgovini", "Izmjera za ugradnju klime"] },
    { to: "Stobreč", km: 15, purposes: ["Servis klime u apartmanima"] },
    { to: "Podstrana", km: 24, purposes: ["Ugradnja unutarnje jedinice", "Reklamacija, provjera buke uređaja"] },
    { to: "Split, Firule", km: 9, purposes: ["Hitna intervencija u bolničkom odjelu", "Zamjena filtra i dezinfekcija"] },
    { to: "Trogir", km: 56, purposes: ["Servis klimatizacije u marini"] },
    { to: "Dugopolje, poslovna zona", km: 34, purposes: ["Preuzimanje rezervnih dijelova", "Servis rashladne komore"] },
    { to: "Omiš", km: 52, purposes: ["Godišnji pregled u hotelu"] },
    { to: "Split, Trajektna luka", km: 6, purposes: ["Servis klime u putničkom terminalu"] },
  ],
  reports: {
    TEHNIKA: [
      "Servis obavljen, zapisnik potpisan. Sljedeći pregled za šest mjeseci.",
      "Zamijenjen kompresor, uređaj radi ispravno.",
      "Uređaj očišćen i podešen, radi ispravno.",
    ],
    PRIJEVOZ: [
      "Oprema preuzeta i dopremljena na skladište.",
    ],
    POSLOVNO: [
      "Investitor prihvatio ponudu, početak radova sljedeći mjesec.",
    ],
    SAJAM: [
      "Pregledani novi modeli dizalica topline, dogovoren probni uređaj.",
    ],
    OPCE: [
      "Obavljeno bez primjedbi investitora.",
      "Obilazak završen, zapisnik poslan investitoru.",
    ],
  },
  account: { name: "Jadran Klima ENC račun", number: "420077290316", openingBalance: 95, topup: 100, threshold: 40, lowAtEnd: true },
  card: { name: "Visa kartica direktora (ALPR)", brand: "Visa Business", last4: "1906", expiresInMonths: 9, model: "POSTPAID_CARD" },
};

const PANONIJA: DemoCompanyScenario = {
  id: 4,
  name: "Panonija Strojevi d.o.o.",
  oib: "27182818201",
  address: "Gospodarska 35",
  city: "42000 Varaždin",
  base: "Varaždin",
  iban: "HR7123900011100777888",
  director: "Vesna Kolarić",
  prefix: "PS",
  createdAt: "2026-02-18T08:00:00Z",
  business:
    "Proizvodnja strojeva za pakiranje, oko 80 % ide u izvoz. Monteri puštaju strojeve u rad kod kupaca u Njemačkoj, Austriji, Italiji i dalje, prodaja obilazi sajmove, a serviseri između toga pokrivaju kupce u Hrvatskoj.",
  people: [
    { name: "Vesna Kolarić", job: "Direktorica", address: "Zagrebačka 61, Varaždin", profile: "UPRAVA" },
    { name: "Dubravko Hrg", job: "Tehnički direktor", address: "Optujska 18, Varaždin", profile: "UPRAVA" },
    { name: "Saša Levak", job: "Voditelj izvoza", address: "Augusta Cesarca 7, Varaždin", profile: "IZVOZ" },
    { name: "Gordana Šoštarić", job: "Prodaja za DACH tržište", address: "Miroslava Krleže 22, Varaždin", profile: "IZVOZ" },
    { name: "Matija Novosel", job: "Prodaja za Italiju i Francusku", address: "Varaždinska 90, Ivanec", profile: "IZVOZ" },
    { name: "Kristina Bregović", job: "Prodaja za skandinavsko tržište", address: "Ludbreška 34, Varaždin", profile: "IZVOZ" },
    { name: "Stjepan Horvatić", job: "Monter strojeva", address: "Koprivnička 55, Ludbreg", profile: "IZVOZ" },
    { name: "Denis Kučko", job: "Monter strojeva", address: "Gajeva 16, Čakovec", profile: "IZVOZ" },
    { name: "Mario Jambrešić", job: "Monter strojeva", address: "Trakošćanska 8, Varaždin", profile: "IZVOZ" },
    { name: "Alen Pintarić", job: "Programer automatike", address: "Braće Radić 41, Varaždin", profile: "IZVOZ" },
    { name: "Ivica Sambolec", job: "Programer automatike", address: "Kukuljevićeva 25, Varaždin", profile: "PROJEKTI" },
    { name: "Nenad Vidović", job: "Serviser", address: "Zavojna 3, Novi Marof", profile: "SERVISER" },
    { name: "Tomica Ptiček", job: "Serviser", address: "Kolodvorska 12, Čakovec", profile: "SERVISER" },
    { name: "Darko Cafuk", job: "Serviser", address: "Preloška 29, Varaždin", profile: "SERVISER" },
    { name: "Jasna Friščić", job: "Voditeljica nabave", address: "Anina 5, Varaždin", profile: "PRODAJA" },
    { name: "Bojan Kos", job: "Nabavljač", address: "Međimurska 47, Varaždin", profile: "TEREN" },
    { name: "Renata Martinčić", job: "Referentica otpreme", address: "Graberje 19, Varaždin", profile: "TEREN" },
    { name: "Valentina Grabar", job: "Konstruktorica", address: "Supilova 11, Varaždin", profile: "PROJEKTI" },
    { name: "Leon Tkalčec", job: "Konstruktor", address: "Hallerova aleja 6, Varaždin", profile: "URED" },
    { name: "Mihaela Dugan", job: "Voditeljica financija", address: "Kapucinski trg 4, Varaždin", profile: "URED" },
    { name: "Zlatko Bistrović", job: "Voditelj proizvodnje", address: "Vinička 83, Varaždin", profile: "URED" },
    { name: "Karmen Lazar", job: "Kontrola kvalitete", address: "Jalkovečka 30, Varaždin", profile: "PROJEKTI" },
    { name: "Danijel Ivačić", job: "Domar i vozač", address: "Fabijanska 14, Varaždin", profile: "TEREN" },
    { name: "Ines Petrović", job: "Voditeljica marketinga", address: "Vrazova 9, Varaždin", profile: "PRODAJA" },
    { name: "Željka Mikac", job: "Kadrovska služba", address: "Stanka Vraza 2, Varaždin", profile: "URED" },
    { name: "Robert Zdelar", job: "Zavarivač", address: "Bjelovarska 70, Koprivnica", profile: "URED" },
    { name: "Ivan Habek", job: "Strojar", address: "Lepoglavska 37, Ivanec", profile: "URED" },
    { name: "Nikola Đurkan", job: "Monter strojeva", address: "Ruđera Boškovića 13, Čakovec", profile: "IZVOZ" },
    { name: "Tina Oreški", job: "Tehnička dokumentacija", address: "Ivanečka 1, Lepoglava", profile: "URED" },
  ],
  vehicles: [
    { model: "Audi A6 Avant", plate: "VŽ-3010-PS", odometer: 61200, weightKg: 2380, toll: "ENC" },
    { model: "Škoda Superb Combi", plate: "VŽ-3011-PS", odometer: 88700, weightKg: 2240, toll: "ENC" },
    { model: "Volkswagen Passat Variant", plate: "VŽ-3012-PS", odometer: 104300, weightKg: 2190, toll: "ENC" },
    { model: "Volkswagen Multivan", plate: "VŽ-3013-PS", odometer: 73500, weightKg: 3000, toll: "ENC" },
    { model: "Mercedes-Benz Vito 116", plate: "VŽ-3014-PS", odometer: 119800, weightKg: 3100, toll: "ENC" },
    { model: "Mercedes-Benz Sprinter 316", plate: "VŽ-3015-PS", odometer: 143900, category: "II", weightKg: 3500, toll: "ENC" },
    { model: "Ford Transit L3H3", plate: "VŽ-3016-PS", odometer: 98650, category: "II", weightKg: 3500, toll: "ENC" },
    { model: "Škoda Octavia Combi", plate: "VŽ-3017-PS", odometer: 52400, weightKg: 2020, toll: "ENC" },
    { model: "Hyundai Kona Electric", plate: "VŽ-3018-EV", odometer: 17800, emission: "EV_ZERO", weightKg: 2170, toll: "ENC" },
    { model: "Toyota Yaris", plate: "VŽ-6120-BK", odometer: 59300, owner: "Bojan Kos", weightKg: 1540, toll: "NONE" },
    { model: "Volkswagen Golf 7", plate: "VŽ-4477-RM", odometer: 101200, owner: "Renata Martinčić", weightKg: 1840, toll: "NONE" },
    { model: "Citroën Berlingo", plate: "VŽ-2093-DI", odometer: 137600, owner: "Danijel Ivačić", weightKg: 2050, toll: "NONE" },
    { model: "Mazda CX-30", plate: "VŽ-8815-JF", odometer: 36900, owner: "Jasna Friščić", weightKg: 1960, toll: "ALPR" },
    { model: "Opel Zafira", plate: "ČK-5540-TP", odometer: 153400, owner: "Tomica Ptiček", weightKg: 2230, toll: "NONE" },
    { model: "Ford Kuga", plate: "VŽ-7031-DC", odometer: 82750, owner: "Darko Cafuk", weightKg: 2150, toll: "NONE" },
  ],
  domestic: [
    { to: "Zagreb", weight: 5, purposes: ["Servis stroja za pakiranje u pivovari", "Sastanak s bankom o financiranju izvoza", "Sastanak s dobavljačem elektromotora"] },
    { to: "Koprivnica", weight: 3, purposes: ["Servis linije za pakiranje u prehrambenoj industriji", "Probni rad nove linije"] },
    { to: "Bjelovar", weight: 2, purposes: ["Preuzimanje obrađenih dijelova od kooperanta", "Servis stroja u mljekari"] },
    { to: "Osijek", weight: 2, purposes: ["Puštanje u rad linije za pakiranje šećera"] },
    { to: "Rijeka", purposes: ["Otprema stroja brodom, nadzor utovara u kontejner"] },
    { to: "Split", purposes: ["Servis pakirnice u preradi ribe"] },
    { to: "Zagreb – Karlovac", weight: 2, purposes: ["Obilazak kooperanata i preuzimanje dijelova"] },
    { to: "Požega", purposes: ["Popravak stroja za etiketiranje"] },
  ],
  foreign: [
    { city: "Graz", country: "AT", km: 130, borderHours: 0.6, nights: [0, 0], hotelEur: 110, weight: 4, purposes: ["Sastanak s kupcem i dogovor preinaka", "Servis stroja u jamstvenom roku"] },
    { city: "Maribor", country: "SI", km: 75, borderHours: 0.5, nights: [0, 0], hotelEur: 90, weight: 3, purposes: ["Preuzimanje pneumatskih komponenti", "Servis stroja u mlinu"] },
    { city: "Stuttgart", country: "DE", km: 760, borderHours: 0.6, nights: [3, 4], hotelEur: 134, weight: 5, purposes: ["Montaža i puštanje u rad linije za pakiranje", "Preuzimanje stroja od strane kupca"] },
    { city: "Nürnberg", country: "DE", km: 680, borderHours: 0.6, nights: [2, 4], hotelEur: 142, weight: 3, purposes: ["Sajam ambalaže i pakiranja, izlaganje na štandu", "Školovanje operatera kod kupca"] },
    { city: "Milano", country: "IT", km: 680, borderHours: 0.8, nights: [2, 3], hotelEur: 149, weight: 3, purposes: ["Pregovori s talijanskim distributerom", "Montaža stroja u tvornici tjestenine"] },
    { city: "Brno", country: "CZ", km: 420, borderHours: 0.6, nights: [1, 2], hotelEur: 88, weight: 2, purposes: ["Sajam strojogradnje", "Servis stroja kod češkog kupca"] },
    { city: "Lyon", country: "FR", km: 1150, borderHours: 2.5, nights: [3, 4], byPlane: true, hotelEur: 151, purposes: ["Puštanje u rad stroja kod francuskog kupca"] },
    { city: "Stockholm", country: "SE", km: 1900, borderHours: 2.5, nights: [2, 3], byPlane: true, hotelEur: 172, weight: 2, purposes: ["Prezentacija stroja skandinavskom distributeru"] },
    { city: "Chicago", country: "US", km: 7900, borderHours: 3, nights: [5, 6], byPlane: true, hotelEur: 215, purposes: ["Međunarodni sajam opreme za pakiranje"] },
  ],
  loco: [
    { to: "Čakovec", km: 32, purposes: ["Preuzimanje lasersko rezanih dijelova", "Dogovor s kooperantom"] },
    { to: "Slobodna zona Varaždin", km: 9, purposes: ["Predaja carinske dokumentacije", "Otprema pošiljke"] },
    { to: "Ludbreg", km: 48, purposes: ["Kontrola kvalitete kod kooperanta"] },
    { to: "Ivanec", km: 44, purposes: ["Preuzimanje odljevaka iz ljevaonice"] },
    { to: "Varaždinske Toplice", km: 30, purposes: ["Smještaj stranih gostiju i obilazak"] },
    { to: "FINA Varaždin", km: 5, purposes: ["Predaja dokumentacije"] },
    { to: "Trnovec Bartolovečki", km: 14, purposes: ["Preuzimanje vijčane robe i alata"] },
  ],
  reports: {
    TEHNIKA: [
      "Stroj radi prema specifikaciji, kupac potpisao zapisnik.",
      "Kapacitet stroja iznad ugovorenog, kupac zadovoljan.",
      "Zamijenjen servo pogon u jamstvenom roku, dio se vraća dobavljaču.",
    ],
    PRIJEVOZ: [
      "Dijelovi preuzeti i pregledani, količine odgovaraju otpremnici.",
    ],
    POSLOVNO: [
      "Dogovorena narudžba za dva stroja, rok isporuke četiri mjeseca.",
      "Kupac traži preinaku izlaznog transportera, ponuda u izradi.",
    ],
    SAJAM: [
      "Na štandu prikupljena 34 kontakta, 6 konkretnih upita za ponudu.",
      "Dogovorena dva posjeta kupaca tvornici u Varaždinu.",
    ],
    OPCE: [
      "Obilazak završen, zapisnik priložen nalogu.",
      "Nadzor obavljen, sve prema planu otpreme.",
    ],
  },
  account: { name: "Panonija ENC flota", number: "420031886045", openingBalance: 160, topup: 200, threshold: 50 },
  card: { name: "Visa kartica nabave (ALPR)", brand: "Visa Business", last4: "3348", expiresInMonths: 1, model: "POSTPAID_CARD" },
};

export const DEMO_COMPANY_SCENARIOS: DemoCompanyScenario[] = [
  ADRIATIK,
  SLAVONIJA,
  JADRAN,
  PANONIJA,
];
