const IMAGE_EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };

const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Browsers hand a pasted screenshot over as "image.png" (or nameless); files copied from Finder keep their names. */
export function pastedFiles(files: File[], now: Date): File[] {
  let n = 0;
  return files.map((f) => {
    const ext = IMAGE_EXT[f.type];
    if (!ext || (f.name && !/^image\.\w+$/i.test(f.name))) return f;
    n++;
    return new File([f], `粘贴_${stamp(now)}${n > 1 ? `_${n}` : ""}${ext}`, { type: f.type, lastModified: f.lastModified });
  });
}
