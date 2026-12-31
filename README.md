# Putni Nalozi HR — Višekorisnička web aplikacija po hrvatskim propisima

Moderna **multi-tenant (više tvrtki)** i **višekorisnička (RBAC)** web aplikacija za vođenje i obračun **tuzemnih i inozemnih putnih naloga**, **loko vožnje**, pripremu **JOPPD obrazaca** te **sigurnosno kopiranje podataka (Backup & Restore)** u Republici Hrvatskoj, usklađena s važećim **Pravilnikom o porezu na dohodak**.

> 📖 **Detaljna korisnička i tehnička dokumentacija:**
> Cjelovite upute za rad po ulogama, opis svih prava pristupa, upute za Backup & Restore te pregled API-ja potražite u datoteci **[DOKUMENTACIJA.md](./DOKUMENTACIJA.md)**.
> 🛡️ **Izvješće o testiranju i sigurnosnom auditu:**
> Rezultate funkcionalnog, RBAC i sigurnosnog (OWASP Top 10) testiranja potražite u datoteci **[IZVJESCE_O_TESTIRANJU.md](./IZVJESCE_O_TESTIRANJU.md)**.
> 🚀 **Tehnički plan komercijalizacije (SaaS roadmap):**
> Pregled snažnih temelja i 3-fazni plan nadogradnje do komercijalnog SaaS proizvoda pogledajte u **[TEHNICKI_PLAN_KOMERCIJALIZACIJE.md](./TEHNICKI_PLAN_KOMERCIJALIZACIJE.md)**.

---

## Ključne funkcionalnosti

- **Rad s više tvrtki (Multi-Tenant arhitektura):**
  - Vođenje neograničenog broja tvrtki u istoj aplikaciji uz potpunu izolaciju podataka (svaka tvrtka ima vlastite zaposlenike, vozila, putne naloge, loko vožnje, postavke i JOPPD izvještaje).
  - Brzo prebacivanje aktivne tvrtke u zaglavlju aplikacije (*Aktivna tvrtka*) za Globalnog Admina.
- **Korisničke uloge i granularna prava pristupa (RBAC):**
  - **Globalni Admin (`global_admin`):** upravlja svim tvrtkama, svim korisnicima i cjelovitim sustavskim sigurnosnim kopijama.
  - **Administrator tvrtke (`company_admin`):** direktor ili šef računovodstva pojedine tvrtke — upravlja podacima svoje tvrtke, kreira **podkorisnike** i uključuje/isključuje im pojedinačna prava pristupa.
  - **Korisnik / Podkorisnik (`user`):** djelatnik, voditelj ili računovođa s precizno dodijeljenim ovlastima (`canManageTravelOrders`, `canApproveTravelOrders`, `canManageLoco`, `canManageCrolibertas`, `canManageMasterData`, `canViewAnalytics`, `canManageJoppd`, `canBackupRestore`).
- **Crolibertas (ESNC) — Elektronička naplata cestarine (Zakon o naplati cestarine, NN 156/2025):**
  - **ENC uređaji i 1:1 povezivanje (čl. 16. i 19.):** evidencija ENC / OBU uređaja (`HAC_ENC`, `CROLIBERTAS_OBU`, `EETS_OBU`), obvezno 1:1 vezanje uz registarsku pločicu te zakonska zabrana ALPR-a za teška vozila (`> 3,5 t`, kategorije `III` i `IV`).
  - **Registarske tablice (ALPR / ENC) i kontrola traka:** prijava lakih (`≤ 3,5 t`) i teških vozila, provjera dokumentacije (čl. 20. i 53.), prikaz spremnosti (**Zelena traka**, **Žuta traka**, **Rizik kazne 120 €**).
  - **Naplatni računi, kartice i kupnja kredita:** praćenje isteka platnih kartica (čl. 17. — automatska odjava pri isteku), brza prepaid nadoplata kredita te generator **HUB-3 uplatnice** (HAC IBAN `HR1523400091502010330` + `HR00` 12-znamenkasti poziv na broj).
  - **Kalkulator cestarine, prolazi i integracija s nalozima:** obračun po kategorijama (`IA`–`IV`), upraviteljima (**HAC**, **Bina-Istra**, **AZM**, jedinstveno), ENC popust `21,74 %`, zimski popust `33,48 %` te dodatni EURO V/EEV (`+3 %`) i EURO VI (`+7 %`) popusti; automatsko knjiženje troška `CESTARINA` u povezani putni nalog, ESNC statusni banner pri izradi naloga i izvoz u CSV.
- **Tuzemni i inozemni putni nalozi:**
  - Provjera minimalne udaljenosti od **30 km** za pravo na neoporezivu tuzemnu dnevnicu.
  - Automatski izračun sati puta: `> 12 h` = **30,00 €**, `8–12 h` = **15,00 €**, `< 8 h` = **0,00 €** (uz višednevna putovanja po svakih započetih 24 sata).
  - Umanjenje dnevnice za osigurane besplatne obroke (**-30%** za 1 obrok, **-60%** za 2 obroka).
  - Kalkulator i obračun **inozemnih dnevnica** prema propisanim državnim stopama.
  - Interaktivna karta međugradskih ruta i cestarina u RH te provjera zakonske usklađenosti uživo.
- **Korištenje privatnog automobila i Loko vožnja:**
  - Neoporeziva naknada **0,50 €/km** uz obavezno praćenje početnog i završnog stanja brojila.
  - Zaseban modul za **Loko vožnju** (`< 30 km`) s ispisom mjesečnog izvješća.
- **Službeni A4 ispis / PDF obrazac, JOPPD i Analitika:**
  - Dvostrani A4 ispis (*Nalog za službeno putovanje* + *Obračun putnih troškova* s 3 potpisne linije).
  - Automatsko generiranje **JOPPD XML** i **CSV** datoteka (šifre neoporezivih primitaka `17`, `18`, `19`) za ePoreznu.
  - Grafička analitika troškova po mjesecima, zaposlenicima i vozilima te izvoz u Excel CSV.
- **Sigurnosna kopija i vraćanje podataka (Backup & Restore):**
  - Jednostavan JSON izvoz podataka aktivne tvrtke ili cijelog sustava (uključujući sve Crolibertas zapise).
  - Vraćanje podataka uz odabir načina **Spoji s postojećim podacima (Merge)** ili **Zamijeni sve podatke tvrtke (Replace)**.

---

## Preddefinirani demo računi za testiranje

U razvojnom načinu rada (`npm run dev` / `pokreni.bat`) na ekranu prijave prikazane su kartice za brzu prijavu jednim klikom pomoću ugrađenih demo računa. U **produkcijskom načinu rada** (`npm run build && npm start` / `pokreni-produkciju.bat`, ili uz `NEXT_PUBLIC_HIDE_DEMO_ACCOUNTS=true`) kartice s demo računima na ekranu prijave **automatski su skrivene**, a prije produkcijskog korištenja u tvrtki preporučuje se promijeniti zadanu lozinku glavnog administratora (`admin@sustav.hr`) te deaktivirati ili obrisati testne demo račune.

| Uloga | Tvrtka | E-mail | Lozinka |
| :--- | :--- | :--- | :--- |
| **Globalni Admin** (`global_admin`) | Sve tvrtke u sustavu | `admin@sustav.hr` | `admin123` |
| **Administrator tvrtke 1** (`company_admin`) | Adriatik Tehnologije d.o.o. | `direktor@firma1.hr` | `firma123` |
| **Podkorisnik tvrtke 1** (`user`) | Adriatik Tehnologije d.o.o. | `korisnik@firma1.hr` | `korisnik123` |
| **Administrator tvrtke 2** (`company_admin`) | Slavonija Logistika d.o.o. | `direktor@firma2.hr` | `firma234` |
| **Administrator tvrtke 3** (`company_admin`) | Jadran Klima Servis d.o.o. | `direktor@firma3.hr` | `firma345` |
| **Administrator tvrtke 4** (`company_admin`) | Panonija Strojevi d.o.o. | `direktor@firma4.hr` | `firma456` |
| **Voditeljica tvrtke 1** (`user`, odobrava naloge) | Adriatik Tehnologije d.o.o. | `voditelj@firma1.hr` | `voditelj123` |
| **Računovodstvo tvrtke 1** (`user`, sva prava) | Adriatik Tehnologije d.o.o. | `racunovodstvo@firma1.hr` | `racun123` |
| **Disponentica tvrtke 2** (`user`, Crolibertas) | Slavonija Logistika d.o.o. | `disponent@firma2.hr` | `disponent234` |
| **Voditelj servisa tvrtke 3** (`user`, odobrava naloge) | Jadran Klima Servis d.o.o. | `servis@firma3.hr` | `servis345` |
| **Financije tvrtke 4** (`user`, sva prava) | Panonija Strojevi d.o.o. | `racunovodstvo@firma4.hr` | `racun456` |

### Što je u demo bazi

Prazna baza puni se slikom sustava nakon otprilike četiri mjeseca rada: 4 izmišljene tvrtke, svaka s 23–29 djelatnika, 15–16 vozila i približno 100–170 putnih naloga, uz loko vožnje, ENC uređaje i prolaze autocestom.

| Tvrtka | Čime se bavi | Tko i kako putuje |
|---|---|---|
| Adriatik Tehnologije, Zagreb | Uvođenje ERP sustava, održavanje računala | Konzultanti po Hrvatskoj, tehničari loko po Zagrebu, prodaja u Austriju, Njemačku i Sloveniju |
| Slavonija Logistika, Osijek | Prijevoz i skladištenje | Vozači kombija i kamiona po Hrvatskoj i susjednim zemljama, skladište i nabava loko |
| Jadran Klima Servis, Split | Ugradnja i servis klima uređaja | Najviše loko vožnji privatnim autima, ture po hotelima, rijetko BiH, Crna Gora i Italija |
| Panonija Strojevi, Varaždin | Proizvodnja strojeva za pakiranje, izvoz | Montaže, servisi i sajmovi vani, avionska putovanja, inozemne dnevnice |

- Scenariji su u [`src/lib/demo-companies.ts`](./src/lib/demo-companies.ts), a naloge iz njih slaže [`src/lib/demo-dataset.ts`](./src/lib/demo-dataset.ts). Iste podatke koristi i online demo.
- Datumi se računaju od dana prvog pokretanja, pa podaci uvijek izgledaju svježe.
- Svaka tvrtka ima nekoliko nacrta s namjernim greškama (gorivo uz kilometražu, brojilo koje nedostaje, neodređena svrha, nalog izdan nakon polaska) za prikaz upozorenja.
- Postojeća baza se ne mijenja. Za svježe demo podatke ugasite aplikaciju i pokrenite `npm run demo:reset`; stara baza se premješta u `data/arhiva-…`, ne briše se.

---

## Tehnologije

- **Next.js 16** (App Router, React 19, TypeScript)
- **Tailwind CSS 4**
- **SQLite** (ugrađeni `node:sqlite` — bez potrebe za vanjskim bazama podataka, pohrana u `data/putni_nalozi.db`)

---

## Instalacija i pokretanje aplikacije

### Preduvjeti (Sustavski zahtjevi)

- **Node.js `>= 22.5.0`** (preporučeno **Node.js 22 LTS** ili **24**). Aplikacija koristi ugrađeni **`node:sqlite`** modul, što znači da **nisu potrebni** nikakvi vanjski C++ kompajleri (Visual Studio Build Tools, Python, `node-gyp`) niti vanjski SQL poslužitelj — `npm install` radi čisto i brzo na svakom operacijskom sustavu.
- **Git** (za kloniranje repozitorija).

### Instalacija (prvo preuzimanje na računalo ili poslužitelj)

```bash
git clone https://github.com/zilion-hr/putni-nalozi.git
cd putni-nalozi
npm install
```

### Pokretanje aplikacije (4 opcije ovisno o načinu rada)

- **Opcija A (Windows — brzo pokretanje jednim klikom za lokalni rad):**
  - U korijenskoj mapi projekta nalazi se univerzalna skripta **`pokreni.bat`** (koristi relativnu putanju `%~dp0` pa radi na svakom računalu bez obzira na mapu u koju je projekt preuzet).
  - Dvoklikom na `pokreni.bat` skripta provjerava jesu li instalirane ovisnosti (`node_modules`), po potrebi pokreće `npm install`, otvara `http://localhost:3000` u pregledniku i pokreće poslužitelj.
  - *Savjet za prečac na radnoj površini (Desktop):* Desni klik na `pokreni.bat` -> *Prikaži više opcija* -> *Pošalji na* -> *Radna površina (stvori prečac)*.
- **Opcija B (Terminal — razvojni način rada na Windows / macOS / Linux):**
  ```bash
  npm run dev
  ```
  Aplikacija je dostupna na `http://localhost:3000`. Prilikom prvog pokretanja automatski se kreira lokalna SQLite baza (`./data/putni_nalozi.db`) s početnim demo tvrtkama, podacima i korisničkim računima.
- **Opcija C (Produkcijski način rada — za stalni rad na poslužitelju u tvrtki i pristup više korisnika u lokalnoj mreži):**
  - Kroz terminal:
    ```bash
    npm run build
    npm start
    ```
  - Ili jednim klikom na Windows poslužitelju pomoću skripte **`pokreni-produkciju.bat`** (automatski izvršava `npm install` i `npm run build` ako već nisu odrađeni te pokreće produkcijski poslužitelj `npm start`).
  - *Sigurnosna napomena za produkciju:* U produkcijskom načinu rada (`NODE_ENV=production`) kartice za brzu prijavu demo računima na ekranu prijave automatski su skrivene. Prije početka produkcijskog rada prijavite se kao `admin@sustav.hr` i promijenite zadanu lozinku (`admin123`) u modulu *Tvrtke, korisnici i prava*.
- **Opcija D (Cloudflare Workers — online statička verzija):**
  - **Live URL:** https://putni-nalozi-hr.dzoricic.workers.dev *(Worker `putni-nalozi-hr`, statički export iz `./out`)*
  - Konfiguracija u [`wrangler.jsonc`](./wrangler.jsonc) objavljuje statičke resurse iz `./out` izgrađene skriptom [`scripts/build-workers.mjs`](./scripts/build-workers.mjs).
  - **Gdje se spremaju podaci (SQLite vs. Workers):**
    - U **lokalnom / poslužiteljskom** načinu (`npm run dev` / `npm start`) **svi podaci** (uključujući sve 4 Crolibertas tablice) spremaju se u lokalnu **SQLite bazu** (`./data/putni_nalozi.db`, 12 tablica u WAL načinu rada).
    - U trenutnoj **statičkoj Cloudflare Workers** verziji (`./out`) ne pokreće se Node/SQLite poslužitelj, pa [`src/lib/demo-seed.ts`](./src/lib/demo-seed.ts) sprema podatke u **`localStorage` preglednika**. Za zajedničku online bazu više korisnika preporučuje se poslužitelj s SQLiteom ili nadogradnja Workersa na **Cloudflare D1** (SQLite u oblaku).
  - **Izgradnja, objava i Cloudflare API token:**
    ```bash
    npm run build:workers        # Gradi statički export u ./out
    npm run deploy:workers       # Gradi ./out i pokreće npx wrangler deploy
    ```
    Za objavu bez interaktivne prijave izradite Cloudflare API token putem predloška **Edit Cloudflare Workers** (*My Profile → API Tokens → Create Token*) i postavite ga kao varijablu okruženja `CLOUDFLARE_API_TOKEN` (**nikad ga nemojte zapisivati u kod ili Git repozitorij**). Za drugu poddomenu/račun (npr. `domagoj-zoricic.workers.dev`) potreban je API token iz tog računa.

### Pristup više korisnika preko lokalne mreže (LAN) / poslužitelja

- Kada je aplikacija pokrenuta na jednom računalu ili internom poslužitelju u uredu, sva ostala računala u istoj lokalnoj mreži (LAN / Wi-Fi) mogu joj istovremeno pristupati putem web preglednika pomoću **mrežnog URL-a** (*Network*) koji Next.js ispiše u terminalu pri pokretanju (npr. `http://192.168.1.50:3000`).
- Ako se druga računala u mreži ne mogu spojiti, u **Windows vatrozidu (Windows Defender Firewall)** na računalu-poslužitelju potrebno je dopustiti dolazni pristup za **Node.js** ili TCP port **`3000`** unutar privatne mreže.

## Sigurnosna zaštita sustava (OWASP Top 10)

- **Zaštita prijave (Brute-Force Rate Limiting):** Ograničenje na maksimalno 10 neuspješnih pokušaja prijave u 15 minuta po IP/e-mail paru (`429 Too Many Requests` + `Retry-After`).
- **Kriptografska zaštita lozinki i sesija (`pn_session`):** Hashiranje lozinki pomoću `scryptSync` sa slučajnim *saltom*, potpisivanje sesije s 256-bitnim HMAC-SHA256 ključem (`data/.session_secret`), `crypto.timingSafeEqual` verifikacija te `HttpOnly` i `SameSite=Lax` zaštita prilagođena za rad i na lokalnom HTTP poslužitelju bez HTTPS-a.
- **Višetvrtkovna izolacija, RBAC i zaštita od IDOR napada:** Striktna provjera pripadnosti tvrtki (`activeCompanyId`) i pojedinačnih ovlasti (`UserPermissions`, uključujući `canManageCrolibertas`) na svim API rutama, zabrana eskalacije privilegija kroz `/api/users`, `/api/auth/me` i `/api/restore`, te trenutni opoziv sesije pri deaktivaciji korisnika.
- **Zaštita od SQL, XML i CSV Formula Injection napada:** Parametrizirani SQLite upiti (`?`), `escapeXml` zaštita na JOPPD XML obrascima te `escapeCsvCell` zaštita od izvršavanja formula (`=`, `+`, `-`, `@`) u CSV izvozima (JOPPD, Analitika i Crolibertas prolazi).
- **Sigurnosna HTTP zaglavlja (`next.config.ts`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` i `Permissions-Policy`.

---

## Testiranje porezne, Crolibertas, JOPPD, RBAC i sigurnosne logike

```bash
node --test src/lib/*.test.ts
```

Paket obuhvaća **36 automatskih testova u 6 cjelina** (`auth.test.ts`, `crolibertas.test.ts`, `croatian-rules.test.ts`, `foreign-per-diems.test.ts`, `joppd.test.ts`).

---

Za detaljne upute o korištenju svih modula, administraciji tvrtki i korisnika, Cloudflare Workers objavi te izradi sigurnosnih kopija pročitajte **[DOKUMENTACIJA.md](./DOKUMENTACIJA.md)**, detalje provedenih sigurnosnih i funkcionalnih testova pogledajte u **[IZVJESCE_O_TESTIRANJU.md](./IZVJESCE_O_TESTIRANJU.md)**, a 3-fazni plan za produkcijski SaaS u **[TEHNICKI_PLAN_KOMERCIJALIZACIJE.md](./TEHNICKI_PLAN_KOMERCIJALIZACIJE.md)**.
