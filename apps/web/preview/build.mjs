// Builds a single self-contained HTML preview of the mock frontend (hash routing, inline JS and CSS).
// Usage: pnpm preview:build  ->  preview/dist/index.html
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const out = resolve(here, "dist");
mkdirSync(out, { recursive: true });

// 1. Tailwind CSS from the app's own globals.css
execFileSync(
  resolve(root, "node_modules/.bin/tailwindcss"),
  ["-i", "src/app/globals.css", "-o", resolve(out, "tw.css"), "--minify"],
  { cwd: root, stdio: "inherit" },
);

// 2. JS bundle with Next.js modules swapped for the hash-router shims
await build({
  entryPoints: [resolve(here, "entry.tsx")],
  bundle: true,
  minify: true,
  format: "iife",
  outfile: resolve(out, "app.js"),
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    "next/link": resolve(here, "shims/link.tsx"),
    "next/navigation": resolve(here, "shims/navigation.ts"),
    "@": resolve(root, "src"),
  },
  loader: { ".woff2": "dataurl", ".woff": "empty" },
  logLevel: "warning",
});

const css = readFileSync(resolve(out, "tw.css"), "utf8") + readFileSync(resolve(out, "app.css"), "utf8");
const js = readFileSync(resolve(out, "app.js"), "utf8").replace(/<\/script/gi, "<\\/script");
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Xyratek Growth Engine mock</title>
<meta name="claude:search" content="A clickable mock of an internal sales and marketing console. A growth team reviews AI-drafted outreach emails, browses scored D2C brand leads, builds campaigns and tracks replies, meetings and pipeline. Light grey workspace with a deep teal sidebar, like a CRM or sales engagement dashboard.">
<style>${css}</style>
</head>
<body><div id="root"></div><script>${js}</script></body>
</html>`;
writeFileSync(resolve(out, "index.html"), html);
console.log(`preview/dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
