export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recoverInterruptedExports } = await import("./lib/export");
  recoverInterruptedExports();
  const { ensureTracker } = await import("./lib/comfy/tracker");
  ensureTracker();
}
