export {};

const baseUrl = (Bun.env.SOCIAL_WEB_API_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const requests = Math.max(1, Math.min(5000, Number(Bun.env.LOAD_REQUESTS ?? 200) || 200));
const concurrency = Math.max(1, Math.min(100, Number(Bun.env.LOAD_CONCURRENCY ?? 10) || 10));
const durations: number[] = [];
let cursor = 0;
let errors = 0;
const started = performance.now();

await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= requests) return;
      const requestStarted = performance.now();
      try {
        const response = await fetch(`${baseUrl}/api/v1/health`);
        if (!response.ok) errors += 1;
        await response.body?.cancel();
      } catch {
        errors += 1;
      } finally {
        durations.push(performance.now() - requestStarted);
      }
    }
  }),
);

durations.sort((a, b) => a - b);
const percentile = (value: number) => durations[Math.min(durations.length - 1, Math.ceil(durations.length * value) - 1)] ?? 0;
const elapsedMs = performance.now() - started;
const result = {
  baseUrl,
  requests,
  concurrency,
  errors,
  elapsedMs: Math.round(elapsedMs),
  requestsPerSecond: Number((requests / (elapsedMs / 1000)).toFixed(2)),
  p50Ms: Number(percentile(0.5).toFixed(2)),
  p95Ms: Number(percentile(0.95).toFixed(2)),
};
console.log(JSON.stringify(result, null, 2));
if (errors > 0) process.exitCode = 1;
