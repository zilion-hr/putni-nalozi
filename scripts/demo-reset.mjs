// Vraća lokalnu bazu na svježe demo podatke. Postojeća baza se ne briše,
// nego se premješta u data/arhiva-<datum>. Aplikaciju prije toga treba ugasiti.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dataDir = path.join(root, "data");
const names = ["", "-wal", "-shm"].map((s) => `putni_nalozi.db${s}`);
const existing = names.filter((n) => fs.existsSync(path.join(dataDir, n)));

if (existing.length === 0) {
  console.log("Lokalne baze još nema. Demo podaci nastaju pri prvom pokretanju.");
  process.exit(0);
}

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
const archive = path.join(dataDir, `arhiva-${stamp}`);
fs.mkdirSync(archive, { recursive: true });
const moved = [];
try {
  for (const name of existing) {
    fs.renameSync(path.join(dataDir, name), path.join(archive, name));
    moved.push(name);
  }
} catch {
  for (const name of moved) {
    fs.renameSync(path.join(archive, name), path.join(dataDir, name));
  }
  fs.rmdirSync(archive);
  console.error("Baza je zauzeta. Ugasite aplikaciju pa pokušajte ponovno.");
  process.exit(1);
}
console.log(`Stara baza spremljena je u ${archive}`);
console.log("Pokrenite aplikaciju: nova baza puni se demo podacima.");
