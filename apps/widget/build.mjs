import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const opts = {
  entryPoints: ["src/widget.ts"],
  bundle: true,
  format: "iife",
  minify: true,
  sourcemap: false,
  target: ["es2018"],
  outfile: "dist/widget.js",
  legalComments: "none",
};

if (watch) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  console.log("widget watch 모드");
} else {
  const r = await esbuild.build({ ...opts, metafile: true });
  const bytes = Object.values(r.metafile.outputs)[0]?.bytes ?? 0;
  console.log(`✔ widget 빌드 → dist/widget.js (${(bytes / 1024).toFixed(1)} KB)`);
}
