/** 自动跳转 (员工移动端 2026-10-26): a phone opening / goes to /mobile unless this device chose 电脑版. */
export const UI_COOKIE = "h3v-ui";

/**
 * A phone, not a tablet: an iPhone / iPod, Android saying "Mobile" (Android tablets leave it out; iPadOS sends a Mac
 * UA), or HarmonyOS NEXT, whose ArkWeb UA names the device type ("Phone; OpenHarmony") and has no "Android".
 */
export function isPhoneUA(ua: string): boolean {
  if (/iPad|Tablet/i.test(ua)) return false;
  return /iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua)) || (/OpenHarmony|HarmonyOS/.test(ua) && /\bPhone\b|Mobile/.test(ua));
}

export const wantsMobile = (ua: string, uiCookie: string | undefined): boolean => uiCookie !== "desktop" && isPhoneUA(ua);

/** 电脑版: this device stays on the desktop for a year. 手机版: back to choosing by device. Then opens that UI. */
export function switchUi(to: "desktop" | "mobile"): void {
  document.cookie = to === "desktop" ? `${UI_COOKIE}=desktop; path=/; max-age=31536000; samesite=lax` : `${UI_COOKIE}=; path=/; max-age=0; samesite=lax`;
  window.location.href = to === "desktop" ? "/" : "/mobile";
}
