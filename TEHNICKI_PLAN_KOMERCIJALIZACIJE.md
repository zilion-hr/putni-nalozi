# Tehnički plan komercijalizacije — Putni Nalozi HR & Crolibertas (ESNC)

**Projekt:** Putni Nalozi HR (`zilion-hr/putni-nalozi`)  
**Trenutna faza:** Komercijalni MVP / Pilot spreman za prvu upotrebu u pojedinačnim tvrtkama (`v2.1`, grana `feat/crolibertas-management`)  
**Cilj dokumenta:** Definirati točnu tehničku arhitekturu i fazni plan nadogradnje iz trenutnog MVP stanja u potpuno produkcijski **B2B SaaS proizvod** spreman za naplatu većem broju hrvatskih tvrtki.

---

## Sadržaj

1. [Sažetak i procjena zrelosti sustava](#1-sažetak-i-procjena-zrelosti-sustava)
2. [Što je već na visokoj (komercijalnoj) razini — snažni temelji sustava](#2-što-je-već-na-visokoj-komercijalnoj-razini--snažni-temelji-sustava)
3. [Ciljana produkcijska arhitektura](#3-ciljana-produkcijska-arhitektura)
4. [Faza 1 — Plaćeni pilot za 5–10 tvrtki (3–4 tjedna | P0)](#4-faza-1--plaćeni-pilot-za-510-tvrtki-34-tjedna--p0)
5. [Faza 2 — Puna SaaS komercijalizacija (4–6 tjedana | P1)](#5-faza-2--puna-saas-komercijalizacija-46-tjedana--p1)
6. [Faza 3 — Skaliranje i tržišna diferencijacija (P2)](#6-faza-3--skaliranje-i-tržišna-diferencijacija-p2)
7. [Pregled novih tablica, modula i procjena troškova](#7-pregled-novih-tablica-modula-i-procjena-troškova)

---

## 1. Sažetak i procjena zrelosti sustava

Aplikacija **Putni Nalozi HR** trenutno je **izuzetno snažan komercijalni MVP / pilot verzija** — kao lokalni ili uredski poslužiteljski alat (`npm start` + SQLite) može se koristiti odmah u pojedinačnoj tvrtki, a ima i statički online demo na Cloudflare Workers (`https://putni-nalozi-hr.dzoricic.workers.dev`). Za prelazak na **komercijalni javni SaaS model** s desecima ili stotinama tvrtki potrebno je nadograditi infrastrukturne, računovodstvene i naplatne komponente (baza u oblaku, e-mail auth, pohrana priloga, audit log, naplata pretplata i vanjske integracije).

| Sloj sustava | Trenutno stanje (`v2.1`) | Komercijalna spremnost | Prioritet nadogradnje |
| :--- | :--- | :---: | :---: |
| **HR porezna pravila & JOPPD** | Dnevnice (tuzemne/inozemne), obroci, `0,50 €/km`, loko, A4 ispis, JOPPD `v1-1` XML/CSV | **95 %** | P2 (HNB tečaj, map API) |
| **Crolibertas (ESNC / NN 156/2025)** | ENC 1:1, ALPR/ENC pravila, istek kartica čl. 17., nadoplata, HUB-3 podaci, kalkulator, sync na nalog | **85 %** | P0/P1 (HUB-3A 2D barkod, CSV import, HAC B2B API) |
| **Multi-Tenancy & RBAC** | Strogi `company_id` u 12 tablica, 3 uloge, 8 ovlasti, trenutni opoziv sesije | **90 %** | P1 (fine-grained role templates) |
| **Sigurnost (OWASP Top 10)** | `scrypt`, HMAC-SHA256 kolačić, brute-force `429`, IDOR `404`, SQL/XML/CSV zaštite | **80 %** | P0 (`Secure` cookie, Redis limit, Zod, bez demo seeda) |
| **Baza podataka & pohrana** | Lokalni `node:sqlite` (`data/putni_nalozi.db`, shema v4) + Workers `localStorage` demo | **45 %** | **P0** (PostgreSQL ili Cloudflare D1 + Drizzle migracije) |
| **Autentifikacija & Onboarding** | Login/logout + admin kreiranje korisnika | **35 %** | **P0** (registracija, reset lozinke, e-mail verifikacija, 2FA) |
| **Prilozi računa (OCR / PDF)** | Samo tekstualni opis i broj računa | **15 %** | **P0** (upload u R2/S3 + presigned URL-ovi) |
| **Naplata, eRačun & Audit** | Nema naplate ni revizijskog loga | **0 %** | **P0/P1** (Audit log, Stripe/CorvusPay, Fiskalizacija 2.0) |
| **DevOps, CI/CD & Nadzor** | Ručni `node --test` (36/36), `npm run deploy:workers` | **40 %** | **P1** (GitHub Actions, Sentry, `/api/health`, refaktor) |

---

## 2. Što je već na visokoj (komercijalnoj) razini — snažni temelji sustava

Pri komercijalizaciji ne kreće se od nule — ključna poslovna logika i sigurnosni temelji već su izgrađeni, testirani i spremni za stvarno poslovanje:

### 2.1. Potpuna usklađenost s hrvatskim propisima (Pravilnik o porezu na dohodak)
- **Tuzemni i inozemni putni nalozi:** automatska provjera minimalne udaljenosti (`≥ 30 km`), točan obračun pune (`> 12 h` = `30,00 €`) i pola dnevnice (`8–12 h` = `15,00 €`), višednevna putovanja, umanjenja za obroke (`-30 %` i `-60 %`), naknada za privatno vozilo (`0,50 €/km` uz brojilo) te kataloške inozemne dnevnice s konverzijom valuta.
- **Loko vožnja (`< 30 km`):** odvojena evidencija gradskih vožnji po radniku i vozilu uz mjesečni ispis.
- **Službeni ispis i porezna izvješća:** dvostrani A4 / PDF obrazac (*Nalog* + *Obračun* s potpisnim linijama), automatsko generiranje **JOPPD XML** (`http://e-porezna.porezna-uprava.hr/sheme/zahtjevi/ObrazacJOPPD/v1-1`) i **CSV** datoteka po šiframa `17`, `18`, `19`, grafička analitika troškova te Excel CSV izvoz.

### 2.2. Crolibertas (ESNC) modul — spremnost za Zakon o naplati cestarine (NN 156/2025)
- **Zakonska pravila ugrađena u kod (`src/lib/crolibertas.ts`):**
  - **Članak 16.:** zakonska zabrana `ALPR` naplate za teška vozila (`> 3,5 t`, skupine `III` i `IV`) uz obvezan `ENC`.
  - **Članak 17.:** nadzor isteka platnih kartica (`60` dana unaprijed upozorenje, istek = status blokade / automatske odjave) i praćenje praznog/niskog prepaid kredita.
  - **Članak 19.:** striktno **1:1 povezivanje** ENC uređaja s registarskom pločicom vozila i sprječavanje duplog vezanja.
  - **Članci 20., 22. i 53.:** kontrola provjerenosti dokumentacije (kazne za pravne osobe 1.000–1.900 €), prikaz statusa trake (**Zelena traka**, **Žuta traka**, **Rizik penala 120 €**).
- **Operativne funkcije:** kupnja prepaid kredita uz automatsko ažuriranje salda i storno povrat, podaci za HUB-3 virman (HAC IBAN `HR1523400091502010330` + `HR00` 12-znamenkasti poziv na broj), kalkulator cestarina po svim upraviteljima (**HAC**, **Bina-Istra**, **AZM**, jedinstveni obračun; `ENC 21,74 %`, zimski `33,48 %`, `EURO V/EEV +3 %`, `EURO VI/EV +7 %`), automatsko knjiženje troška `CESTARINA` na putni nalog te statusni prikaz u **Putnim nalozima** i **Matičnim podacima vozila**.

### 2.3. Višetvrtkovna izolacija (Multi-Tenancy) i granularni RBAC
- Svih **12 tablica** u bazi ima strogu izolaciju po `company_id` uz provjeru stranih ključeva između tvrtki (zaposlenici, vozila, putni nalozi, loko vožnje, Crolibertas zapisi).
- Podržane su **3 razine uloga** (`global_admin`, `company_admin`, `user`) i **8 pojedinačnih ovlasti** (`canManageTravelOrders`, `canApproveTravelOrders`, `canManageLoco`, `canManageCrolibertas`, `canManageMasterData`, `canViewAnalytics`, `canManageJoppd`, `canBackupRestore`) s brzim predlošcima i trenutnim opozivom ovlasti na postojećoj sesiji.

### 2.4. Sigurnost (OWASP Top 10) i testna pokrivenost
- Kriptografsko hashiranje lozinki (`scryptSync` + 16-bajtni *salt*), `HMAC-SHA256` potpisani `HttpOnly` kolačići uz `crypto.timingSafeEqual`, brute-force *rate limiting* (`429`), parametrizirani SQL upiti, `escapeXml` i `escapeCsvCell` zaštite od injekcija formula te sigurnosna HTTP zaglavlja u `next.config.ts`.
- **36/36 automatskih testova** u 6 cjelina (uključujući sigurnosni audit: `401` matrica, `403` RBAC, `404` Cross-Tenant IDOR, Backup & Restore roundtrip), `build` i `build:workers` prolaze bez TypeScript grešaka.

---

## 3. Ciljana produkcijska arhitektura

Za prelazak iz lokalnog `node:sqlite` / statičkog Workers modela u višekorisnički komercijalni SaaS preporučuje se jedna od dvije provjerene produkcijske arhitekture:

```mermaid
flowchart LR
    U["Korisnici (Web & PWA mobilno)"] --> CF["Cloudflare WAF / CDN / HTTPS"]
    CF --> APP["Next.js 16 App Router (Server + REST API)"]
    APP --> DB["PostgreSQL 16 (EU) ili Cloudflare D1 SQLite"]
    APP --> R2["Cloudflare R2 (PDF i slike računa)"]
    APP --> REDIS["Redis / KV (Sesije i Rate Limit)"]
    APP --> CRON["Zakazani poslovi (HNB tečaj, alarmi kartica)"]
    APP --> EXT["Vanjske integracije (Stripe/eRačun, HAC, E-mail)"]
```

### Usporedba produkcijskih opcija

| Kriterij | Opcija A — EU VPS / Managed PostgreSQL + R2 *(Preporučeno za puni SaaS)* | Opcija B — Cloudflare Edge (Workers + D1 SQLite + R2) |
| :--- | :--- | :--- |
| **Runtime** | Node.js 22 Docker (Hetzner EU / Fly.io / Railway) + Next.js App Router | Cloudflare Workers (OpenNext adapter) + Workers Cron Triggers |
| **Baza podataka** | PostgreSQL 16 (Neon / Supabase / Managed PG) + Drizzle ORM + Row-Level izolacija | Cloudflare D1 (distribuirani SQLite) + Drizzle ORM — minimalne izmjene SQL-a |
| **Prednosti** | Puna sloboda za teške PDF/OCR/Cron poslove, standardni PostgreSQL PITR, lako skaliranje, bez ograničenja CPU vremena po zahtjevu | Najmanja promjena iz trenutne `node:sqlite` sheme i postojećeg `wrangler.jsonc`, niski početni trošak, sve pod jednim Cloudflare računom |
| **Kada odabrati** | Kada ciljate 20+ tvrtki, složene knjigovodstvene izvoze, eRačun servise i velike PDF pakete | Kada želite najbrži prijelaz iz trenutne verzije u plaćeni cloud pilot za 5–20 tvrtki |

---

## 4. Faza 1 — Plaćeni pilot za 5–10 tvrtki (3–4 tjedna | P0)

Cilj Faze 1 je ukloniti sve tehničke prepreke kako bi stvarni kupci mogli sigurno koristiti jednu zajedničku online aplikaciju u oblaku.

### 4.1. Centralna cloud baza, migracije i uklanjanje `localStorage` ovisnosti (Tjedan 1–2)
- **Zajednička baza u oblaku:** Zamijeniti trenutni statički `localStorage` fallback (`src/lib/demo-seed.ts`) i jednu datoteku `data/putni_nalozi.db` s **PostgreSQL** bazom (Opcija A) ili **Cloudflare D1** (Opcija B) putem **Drizzle ORM** repozitorija i verzioniranih SQL migracija (`drizzle-kit`).
- **Produkcijski seed:** Onemogućiti automatsko kreiranje demo računa (`admin123`, `firma123`) kad je `NODE_ENV=production`; uvesti CLI/API skriptu za inicijalno kreiranje prvog stvarnog Globalnog Admina.
- **Paginacija i pretraživanje na poslužitelju:** Uvesti `limit`/`cursor` paginaciju na `/api/travel-orders`, `/api/loco-trips` i `/api/crolibertas/transactions` kako sustav ne bi usporio nakon više tisuća zapisa po tvrtki.
- **Automatski dnevni backupi:** Dnevni kriptirani snapshot baze (*Point-in-Time Recovery*) s čuvanjem 30 dana unutar EU regije.

### 4.2. Produkcijska autentifikacija, sesije i HTTPS sigurnost (Tjedan 2)
- **Self-service registracija i pozivnice:** Tok za registraciju nove tvrtke (*OIB provjera + potvrda e-mail adrese*), pozivanje djelatnika e-mailom s jednokratnim tokenom i **reset zaboravljene lozinke**.
- **Tablica aktivnih sesija (`user_sessions`):** Omogućiti pregled aktivnih uređaja, gumb *Odjavi sve uređaje*, kraći TTL tokena uz kliznu obnovu i obaveznu `Secure` zastavicu kolačića na HTTPS produkciji.
- **Distribuirani Rate Limiter i 2FA:** Zamijeniti in-memory `Map` limiter u `src/lib/auth.ts` s Redis / Cloudflare KV brojačima te dodati **TOTP 2FA** (Google Authenticator) za administratorske račune (`global_admin`, `company_admin`).

### 4.3. Upload računa i priloga u objektnu pohranu R2/S3 (Tjedan 3)
- Dodati tablicu **`expense_attachments`** povezanu s `travel_expenses` i `crolibertas_transactions`.
- Omogućiti drag-and-drop ili fotografiranje računa (PDF, JPG, PNG, WEBP, maks. 10 MB po datoteci) uz upload na **Cloudflare R2** pod prefiksom `<company_id>/<order_id>/<uuid>`.
- Pristup isključivo putem kratkotrajnih **potpisanih URL-ova (*presigned URLs*)** ili API proxy rute koja provjerava pripadnost `company_id` sesije (nema javnih linkova na račune!).

### 4.4. Revizijski trag (`audit_logs`) i porezno zaključavanje (Tjedan 3–4)
- Dodati nepromjenjivu tablicu **`audit_logs`** (`company_id`, `user_id`, `action`, `entity_type`, `entity_id`, `diff_json`, `ip_address`, `created_at`) koja bilježi svako odobrenje, isplatu, brisanje, izvoz JOPPD-a, promjenu ovlasti i Crolibertas transakciju.
- Uvesti polja `locked_at` i `locked_by` na `travel_orders` i `crolibertas_transactions` — nakon predaje u JOPPD ili isplate (`ISPLACEN`), izmjena iznosa je zabranjena (moguće samo ovlašteno storniranje uz trag u `audit_logs`).

### 4.5. Crolibertas — pravi HUB-3A 2D barkod i uvoz izvoda (Tjedan 4)
- U podkartici *Računi i kupnja kredita* generirati standardni hrvatski **HUB-3A 2D PDF417 barkod** (`HRVHUB30` format za HAC IBAN `HR1523400091502010330` i `HR00` 12-znamenkasti poziv na broj) kako bi računovodstvo moglo nadoplaćivati kredit skeniranjem u mobilnom bankarstvu (mBanking).
- Dodati **uvoz HAC / Bina-Istra / AZM CSV izvoda prolaza** s automatskim uparivanjem po ENC serijskom broju / tablici te pripremiti adaptersko sučelje za službeni **Crolibertas B2B API** uoči 1. 3. 2027.

---

## 5. Faza 2 — Puna SaaS komercijalizacija (4–6 tjedana | P1)

Cilj Faze 2 je automatizacija naplate, povezivanje vanjskih izvora podataka i podizanje kvalitete koda za dugoročno održavanje.

### 5.1. Pretplate, paketi i eRačun (Tjedan 5–6)
- **Model paketa (npr. Starter / Business / Fleet Pro):** tablice `plans` i `subscriptions` sa striktnim provjerama ograničenja (broj aktivnih zaposlenika, broj vozila u Crolibertasu, uključeni moduli).
- **Naplata:** Integracija sa **Stripe Billing** (kartice + SEPA) ili **CorvusPay/WSPay** za hrvatsko tržište uz webhook sinkronizaciju statusa (`active`, `past_due`, `canceled`).
- **Automatski B2B računi i Fiskalizacija 2.0 (eRačun):** Generiranje R1 mjesečnih računa za pretplatu i povezivanje s informacijskim posrednikom (FINA / moj-eRačun / Solo API) prema zakonskim obvezama razmjene eRačuna.

### 5.2. Vanjske integracije: Rute, HNB tečaj, E-mail alarmi i ERP izvozi (Tjedan 7–8)
- **Stvarni routing servis:** Zamijeniti ili dopuniti statičku tablicu gradova (`src/lib/croatian-routes.ts`) sa stvarnim izračunom kilometraže i dionica putem **OpenRouteService / Google Routes API-ja** (uz cache čestih relacija).
- **HNB tečajna lista:** Dnevni Cron dohvat službenog srednjeg tečaja Hrvatske narodne banke (`api.hnb.hr/tecajn-eur/v3`) za automatsko preračunavanje inozemnih dnevnica i računa u stranim valutama.
- **Automatske e-mail obavijesti (Resend / Postmark):**
  - Podsjetnik administratoru flote **60 / 30 / 7 dana** prije isteka Crolibertas platne kartice (čl. 17.) i kod pada prepaid kredita ispod praga.
  - Obavijest voditelju kad djelatnik preda putni nalog na odobrenje, te djelatniku kad je nalog odobren ili isplaćen.
- **Knjigovodstveni izvozi:** Generiranje predložaka za najčešće hrvatske računovodstvene programe (**Synesis**, **Pantheon**, **Minimax**, **Luceed**).

### 5.3. Refaktoriranje koda, Zod validacija, CI/CD i nadzor (Tjedan 9–10)
- **Razdvajanje velikih datoteka:**
  - Podijeliti `src/lib/db.ts` (~4.450 linija) po domenama (`src/lib/repos/auth.repo.ts`, `orders.repo.ts`, `crolibertas.repo.ts`, `backup.repo.ts`).
  - Podijeliti `src/components/CrolibertasTab.tsx` (~3.220 linija) u zasebne komponente po podkarticama (`OverviewPanel`, `EnrollmentsPanel`, `EncDevicesPanel`, `AccountsTopupPanel`, `PassagesCalcPanel`).
- **Zod validacija i čist lint:** Uvesti stroge **Zod** sheme na sve API rute (zamjena ručnih `Number(...)` i `String(...)` provjera) te ukloniti preostalih 5 `react-hooks/set-state-in-effect` upozorenja iz postojećih komponenti kako bi `npm run lint` prolazio s **0 grešaka**.
- **CI/CD i Observability:**
  - **GitHub Actions** pipeline: automatski ESLint → TypeScript `tsc --noEmit` → `node --test src/lib/*.test.ts` → Playwright E2E testovi → staging deploy → production deploy.
  - **Sentry** za praćenje runtime grešaka (frontend + API), strukturirano JSON logiranje i **`GET /api/health`** provjera baze i vanjskih servisa.

---

## 6. Faza 3 — Skaliranje i tržišna diferencijacija (P2)

- **Mobilna PWA aplikacija za vozače na terenu:** pojednostavljeno mobilno sučelje s izravnim fotografiranjem računa, unosom početnog/završnog stanja brojila i pregledom ESNC statusa vozila (*Zelena/Žuta traka*) prije ulaska na autocestu.
- **AI / OCR čitanje računa:** automatsko izvlačenje datuma, iznosa, PDV-a i OIB-a dobavljača sa slike računa u stavku troška putnog naloga.
- **GDPR i B2B pravni paket:** enkripcija osjetljivih polja (`OIB`, `IBAN`, zadnje znamenke kartice) *at rest*, automatizirani izvoz i anonimizacija osobnih podataka na zahtjev radnika (*Right to Erasure*), javni *Uvjeti korištenja*, *Politika privatnosti* i *Ugovor o obradi podataka (DPA)* za poslovne korisnike.

---

## 7. Pregled novih tablica, modula i procjena troškova

### 7.1. Ključne nove tablice za dodati u produkcijsku shemu

| Tablica | Faza | Svrha |
| :--- | :---: | :--- |
| `user_sessions` | Faza 1 (P0) | Praćenje i opoziv aktivnih sesija po uređaju |
| `password_resets` / `invitations` | Faza 1 (P0) | Sigurni jednokratni tokeni za onboarding i reset lozinke |
| `expense_attachments` | Faza 1 (P0) | Metapodaci računa i priloga pohranjenih u R2/S3 |
| `audit_logs` | Faza 1 (P0) | Nepromjenjiv revizijski trag svih financijskih i RBAC akcija |
| `subscriptions` & `billing_invoices` | Faza 2 (P1) | Pretplatni paketi, status naplate i izdani R1/eRačuni |
| `notification_jobs` | Faza 2 (P1) | Red čekanja za e-mail podsjetnike (istek kartica, nalozi) |

### 7.2. Okvirni mjesečni troškovi infrastrukture (za prvih ~50–100 tvrtki)

| Stavka | Opcija A (EU VPS + Managed PG + R2) | Opcija B (Cloudflare Workers + D1 + R2) |
| :--- | :---: | :---: |
| **Aplikacijski server** | ~10–20 € / mj (Hetzner EU / Railway) | ~5 € / mj (Workers Paid plan) |
| **Baza podataka (EU + backupi)** | ~15–25 € / mj (Neon / Managed PostgreSQL) | ~0–5 € / mj (D1 SQLite uključen u plan) |
| **Pohrana priloga (R2 / S3, 50 GB)** | ~1–2 € / mj (Cloudflare R2, 0 € egress) | ~1–2 € / mj (Cloudflare R2) |
| **Transakcijski e-mail (Resend)** | ~0–20 € / mj | ~0–20 € / mj |
| **Nadzor grešaka (Sentry Developer/Team)** | ~0–26 € / mj | ~0–26 € / mj |
| **Ukupno fiksno (prije naplate)** | **~26–93 € / mj** | **~6–58 € / mj** |

> [!TIP]
> **Preporučeni prvi korak:** Započeti s **Fazom 1** na jednoj od odabranih cloud baza (najbrže putem **Cloudflare D1** ako ostajemo unutar Cloudflare ekosustava ili **PostgreSQL** za punu Node.js fleksibilnost), dodati upload računa u **R2**, **audit log** i pravi **HUB-3A 2D barkod**, te s time pustiti prvih 5–10 pilot tvrtki u rad.
