import { useEffect, useState } from "react";
import {
  dismissAppUpdate,
  fetchLatestAppUpdate,
  openAppUpdate,
  shouldShowUpdate,
  type AppUpdateInfo,
} from "@/lib/appUpdate";
import { showToast } from "@/lib/toast";

/** 安卓壳启动时查一次 GitHub Release；有新版就浮一条提示，点「去更新」交给系统浏览器。 */
export function UpdateNotice() {
  const [info, setInfo] = useState<AppUpdateInfo | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchLatestAppUpdate()
      .then((next) => {
        if (alive && shouldShowUpdate(next)) setInfo(next);
      })
      .catch(() => {
        /* 更新检查失败不影响主流程 */
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!info || hidden) return null;

  const later = () => {
    dismissAppUpdate(info.version);
    setHidden(true);
  };

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await openAppUpdate(info.url);
    } catch {
      showToast("没打开浏览器", info.pageUrl);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="update-notice glass" role="status" aria-live="polite">
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
        <span style={{ fontSize: 18, lineHeight: 1.2 }} aria-hidden="true">⬆</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>发现新版本 v{info.version}</div>
          <div style={{ marginTop: 2, fontSize: 11.5, lineHeight: 1.5, color: "var(--text-sub)" }}>
            当前 {__APP_VERSION__} · 下载 APK 后覆盖安装，数据不会丢
          </div>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="g-btn" onClick={later} disabled={busy}>稍后</button>
        <button type="button" className="g-btn g-btn-primary" onClick={open} disabled={busy}>
          {busy ? "打开中…" : "去更新"}
        </button>
      </div>
    </aside>
  );
}
