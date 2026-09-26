import { env } from "@/config/env";
import type { ClientInfo } from "./client-info";
import { AppError } from "./errors";

// App versions: X-App-Version from the app, compared with the minimum and latest per platform.
// Below the minimum, the API answers APP_UPDATE_REQUIRED so an old app shows "please update"
// instead of breaking on a changed API.

/** "2.4.1", "2.4.1+45", "2.4.1-beta" -> [2, 4, 1] */
function parts(version: string) {
  return version.split(/[+-]/)[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
}

/** -1 / 0 / 1 like a sort comparator. */
export function compareVersions(a: string, b: string) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function versionPolicy(platform: "android" | "ios") {
  const e = env();
  return platform === "ios"
    ? { min: e.MIN_APP_VERSION_IOS ?? null, latest: e.LATEST_APP_VERSION_IOS ?? null, storeUrl: e.STORE_URL_IOS ?? null }
    : { min: e.MIN_APP_VERSION_ANDROID ?? null, latest: e.LATEST_APP_VERSION_ANDROID ?? null, storeUrl: e.STORE_URL_ANDROID ?? null };
}

/** What the app should do about its version (GET /app/version). */
export function versionStatus(platform: "android" | "ios", version: string | null) {
  const policy = versionPolicy(platform);
  return {
    platform,
    version,
    apiVersion: "v1",
    minVersion: policy.min,
    latestVersion: policy.latest,
    updateRequired: Boolean(version && policy.min && compareVersions(version, policy.min) < 0),
    updateAvailable: Boolean(version && policy.latest && compareVersions(version, policy.latest) < 0),
    storeUrl: policy.storeUrl,
  };
}

/** Throws APP_UPDATE_REQUIRED when the app (X-App-Version + X-Platform) is older than the minimum. */
export function assertSupportedApp(client: ClientInfo) {
  if (!client.appVersion || !client.platform) return;
  if (versionStatus(client.platform, client.appVersion).updateRequired) {
    throw new AppError("APP_UPDATE_REQUIRED", "A new version of the app is required. Please update to continue.");
  }
}
