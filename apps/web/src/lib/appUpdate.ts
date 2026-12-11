import { inTauri } from "@house/data";

/**
 * 安卓 App 在线更新：
 * 1. 查 GitHub Releases 最新 tag；
 * 2. 比当前内置版本（__APP_VERSION__）新就展示提示；
 * 3. 「去更新」用系统浏览器打开 APK 下载地址，下载完由 Android 安装器确认覆盖安装。
 *
 * Tauri 官方 updater 不支持 Android，所以这里不做静默安装；Android 本身也要求
 * 用户手动确认安装未知来源应用。整个流程不依赖 Play Store。
 */

const REPO = "wqj1991/house-hub";
const CHECK_KEY = "house-hub:app-update-check";
const DISMISS_KEY = "house-hub:app-update-dismiss";
/** 一小时最多查一次 GitHub API；新版本发布后不至于等太久。 */
const CHECK_INTERVAL = 60 * 60 * 1000;

export interface AppUpdateInfo {
  version: string;
  /** 直接下 APK 的地址 */
  url: string;
  /** Release 页面，打不开 APK 时兜底 */
  pageUrl: string;
}

interface GithubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GithubRelease {
  tag_name?: string;
  html_url?: string;
  assets?: GithubAsset[];
}

interface TauriInternals {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

function isAndroidTauri(): boolean {
  return inTauri && /Android/i.test(navigator.userAgent);
}

function versionParts(value: string): number[] {
  return value
    .replace(/^v/i, "")
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10) || 0);
}

function isNewer(latest: string, current: string): boolean {
  const a = versionParts(latest);
  const b = versionParts(current);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}

function readCheckAt(): number {
  try {
    return Number(localStorage.getItem(CHECK_KEY)) || 0;
  } catch {
    return 0;
  }
}

function hasDismissed(version: string): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === version;
  } catch {
    return false;
  }
}

export function dismissAppUpdate(version: string): void {
  try {
    localStorage.setItem(DISMISS_KEY, version);
  } catch {
    /* 隐私模式写不进去也不影响本次会话 */
  }
}

/**
 * 查最新版本。默认 6 小时内不重复打 GitHub API（未登录 60 次/小时/IP）。
 * 任何失败都静默返回 null，不打断正常使用。
 */
export async function fetchLatestAppUpdate(force = false): Promise<AppUpdateInfo | null> {
  if (!isAndroidTauri()) return null;
  const checkedAt = readCheckAt();
  if (!force && Date.now() - checkedAt < CHECK_INTERVAL) return null;
  try {
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return null;
    try {
      // 无新版本也记一次，避免每次启动都打 GitHub API
      localStorage.setItem(CHECK_KEY, String(Date.now()));
    } catch {
      /* 隐私模式写不进去就每次启动查一次 */
    }
    const release = (await response.json()) as GithubRelease;
    const latest = (release.tag_name ?? "").replace(/^v/i, "").trim();
    if (!latest || !isNewer(latest, __APP_VERSION__)) return null;
    const assets = release.assets ?? [];
    const apk =
      assets.find((asset) => /arm64.*\.apk$/i.test(asset.name ?? "")) ??
      assets.find((asset) => /\.apk$/i.test(asset.name ?? ""));
    if (!apk?.browser_download_url) return null;
    return {
      version: latest,
      url: apk.browser_download_url,
      pageUrl: release.html_url ?? `https://github.com/${REPO}/releases/tag/v${latest}`,
    };
  } catch {
    return null;
  }
}

/** 用系统浏览器打开 APK；没有 opener 权限时退回 window.open。 */
export async function openAppUpdate(url: string): Promise<void> {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  if (internals?.invoke) {
    await internals.invoke("plugin:opener|open_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function shouldShowUpdate(info: AppUpdateInfo | null): info is AppUpdateInfo {
  return Boolean(info && !hasDismissed(info.version));
}
