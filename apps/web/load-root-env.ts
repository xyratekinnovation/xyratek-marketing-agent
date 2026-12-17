// Next.js only reads .env files inside apps/web. The repo keeps one .env at its root for every app,
// so load it here, before anything reads the environment. Variables already set (CI, the server) win.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // No root .env file: rely on variables set in the environment.
}
