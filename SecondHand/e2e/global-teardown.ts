export default async function globalTeardown() {
  try {
    await fetch('http://127.0.0.1:4173/__test/shutdown', {
      method: 'POST',
      headers: { Origin: 'http://127.0.0.1:3173' },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // Playwright may already have stopped the test-only API process.
  }
}
