import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDossier } from "./vendor/makefun-game.ts";

const entryDir: string = import.meta.dirname;
const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const caps = {
  text_max_bytes: 163840,
  screenshots: {
    max: 4,
    max_bytes: 262144,
  },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyIntoOutput(name: string): void {
  const src = join(entryDir, name);
  const dest = join(outputDir, name);
  if (existsSync(src)) {
    cpSync(src, dest, { recursive: true });
  } else {
    mkdirSync(dest, { recursive: true });
  }
}

try {
  mkdirSync(outputDir, { recursive: true });
  copyIntoOutput("game");
  copyIntoOutput("screenshots");
  const dossier = buildDossier({
    gameDir: join(outputDir, "game"),
    screenshotsDir: join(outputDir, "screenshots"),
    outputDir,
    caps,
  });
  if (dossier !== undefined && dossier !== null) {
    const text = typeof dossier === "string" ? dossier : JSON.stringify(dossier, null, 2);
    writeFileSync(join(outputDir, "dossier.json"), text, "utf8");
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
