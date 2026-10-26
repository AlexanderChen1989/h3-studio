import { describe, expect, it } from "vitest";
import { isPhoneUA, wantsMobile } from "./ui-mode";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36";
const WECHAT = "Mozilla/5.0 (Linux; Android 13; V2154A Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 XWEB/1160065 MicroMessenger/8.0.47.2560(0x28002F35) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
// HarmonyOS NEXT (ArkWeb): "({DeviceType}; OpenHarmony {version})", no "Android"; phones add "Mobile".
const HARMONY_PHONE = "Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile HuaweiBrowser/5.0.4.300";
const HARMONY_TABLET = "Mozilla/5.0 (Tablet; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 HuaweiBrowser/5.0.4.300";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

describe("自动跳转 (员工移动端 2026-10-26)", () => {
  it("phones are iPhones and Android phones; tablets and computers are not", () => {
    expect([IPHONE, ANDROID, WECHAT].map(isPhoneUA)).toEqual([true, true, true]);
    expect([ANDROID_TABLET, IPAD, MAC, ""].map(isPhoneUA)).toEqual([false, false, false, false]);
  });
  it("HarmonyOS NEXT phones are phones; its tablets are not (final review)", () => {
    expect([HARMONY_PHONE, HARMONY_TABLET].map(isPhoneUA)).toEqual([true, false]);
  });
  it("a phone goes to /mobile unless this device chose 电脑版", () => {
    expect(wantsMobile(IPHONE, undefined)).toBe(true);
    expect(wantsMobile(IPHONE, "desktop")).toBe(false);
    expect(wantsMobile(IPHONE, "")).toBe(true);
    expect(wantsMobile(MAC, undefined)).toBe(false);
  });
});
