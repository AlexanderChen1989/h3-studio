import path from "node:path";

export const dataDir = (): string => process.env.H3V_DATA_DIR || path.join(process.cwd(), "data");

/** Resolve a data-relative path, refusing anything that escapes the data root. */
export function dataPath(rel: string): string {
  const root = path.resolve(dataDir());
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error("非法路径");
  return abs;
}
