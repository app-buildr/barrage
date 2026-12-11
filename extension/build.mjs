// Build de l'extension dans dist/ : les trois surfaces passent par Vite (voir
// vite.config.ts), les fichiers statiques sont copiés à côté.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "vite";
import { surfaceConfig } from "./vite.config.ts";

const watch = process.argv.includes("--watch");
// Sans --release (npm run build / watch), l'extension s'appelle « Barrage (dev) »
// pour la distinguer de la version publiée installée dans le même navigateur.
const release = process.argv.includes("--release") && !watch;

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");

// Fichiers statiques, copiés une fois : aucun build ne les modifie.
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
if (!release) {
  manifest.name = `${manifest.name} (dev)`;
  manifest.action.default_title = manifest.action.default_title.replace(/^[^:]+/, `${manifest.name} `);
}
writeFileSync("dist/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
cpSync("icons", "dist/icons", { recursive: true });
// Licence OFL des polices : elle accompagne les fichiers redistribués.
for (const license of ["LICENSE-inter.txt", "LICENSE-bricolage-grotesque.txt"]) {
  cpSync(`src/ui/fonts/${license}`, `dist/fonts/${license}`);
}

for (const surface of ["background", "content", "options"]) {
  await build(surfaceConfig(surface, watch));
}

if (watch) console.log("Barrage : surveillance des fichiers, Ctrl+C pour arrêter.");
