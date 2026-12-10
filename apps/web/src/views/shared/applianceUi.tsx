import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialogLock } from "@/lib/dialogLock";
import { applianceImageUrl } from "@/lib/applianceImage";
import { searchApplianceImages, type ApplianceImageHit } from "@/lib/applianceApi";
import { humanError } from "@/lib/serverClient";
import type { ApplianceParameterRow, ApplianceParameterSheet } from "@house/core";

/**
 * 家电这块共用的小零件：输入框 / chip / 字段 / 报错条 / 参数表。
 * 家电页、新增家电弹层（含 PK）都从这儿拿，省得两套样式各写一遍。
 */

export const inputStyle: CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid var(--glass-border-subtle)",
  background: "var(--card-inset-bg)",
  color: "var(--text-main)",
  fontFamily: "inherit",
  fontSize: 14,
  lineHeight: 1.55,
  outline: "none",
  boxSizing: "border-box",
};

/** 和 CommuteEditors / MaterialDoc 的 chip 同一规格：选中＝青底 16% + 青边 + 青字。 */
export function chipStyle(active: boolean): CSSProperties {
  return {
    padding: "6px 12px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    fontFamily: "inherit",
    border: "1px solid " + (active ? "var(--accent-cyan)" : "var(--glass-border-subtle)"),
    background: active ? "rgba(2,132,199,0.16)" : "transparent",
    color: active ? "var(--accent-cyan)" : "var(--text-sub)",
    whiteSpace: "nowrap",
  };
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="lb">{label}</div>
      {children}
      {hint ? <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>{hint}</div> : null}
    </div>
  );
}

export function ErrorNote({ text }: { text: string }) {
  return (
    <div
      style={{
        border: "1px solid color-mix(in srgb, var(--accent-coral) 45%, transparent)",
        background: "color-mix(in srgb, var(--accent-coral) 10%, transparent)",
        color: "var(--accent-coral)",
        borderRadius: 12,
        padding: "9px 12px",
        fontSize: 12.5,
        lineHeight: 1.6,
      }}
    >
      {text}
    </div>
  );
}

export function ConfidenceTag({ value }: { value: string }) {
  const label = value === "high" ? "把握高" : value === "low" ? "把握低" : "需核对";
  const color =
    value === "high" ? "var(--accent-emerald)" : value === "low" ? "var(--accent-coral)" : "var(--accent-amber)";
  return (
    <span
      style={{ fontSize: 10.5, fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 999, padding: "1px 7px" }}
    >
      {label}
    </span>
  );
}

export function groupParams(
  rows: ApplianceParameterRow[],
): Array<{ group: string; rows: ApplianceParameterRow[] }> {
  const map = new Map<string, ApplianceParameterRow[]>();
  for (const row of rows) {
    const key = row.group || "核心参数";
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()].map(([group, list]) => ({ group, rows: list }));
}

/** 参数表：家电库详情、新增预览、AI 补参数结果共用一套渲染。 */
export function SheetView({
  sheet,
  mobile,
  dense,
}: {
  sheet: ApplianceParameterSheet;
  mobile: boolean;
  dense?: boolean;
}) {
  const groups = useMemo(() => groupParams(sheet.params), [sheet.params]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {groups.map((group) => (
        <div key={group.group} className="card-inset" style={{ padding: "11px 13px", borderRadius: 13 }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--accent-cyan)", marginBottom: 6 }}>{group.group}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {group.rows.map((row) => (
              <div key={`${row.group}-${row.name}`} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <span style={{ flex: mobile ? "0 0 84px" : "0 0 96px", fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>
                  {row.name}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.6 }}>
                  <b>{row.value}</b>
                  {!dense && row.note ? <span style={{ color: "var(--text-dim)" }}> · {row.note}</span> : null}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function sheetToText(sheet: ApplianceParameterSheet): string {
  const lines: string[] = [sheet.title, sheet.overview, ""];
  for (const group of groupParams(sheet.params)) {
    lines.push(`【${group.group}】`);
    for (const row of group.rows) lines.push(`${row.name}：${row.value}${row.note ? `（${row.note}）` : ""}`);
    lines.push("");
  }
  if (sheet.refPrice) lines.push(`参考价：${sheet.refPrice}`);
  if (sheet.missing.length) lines.push(`待核对：${sheet.missing.join("；")}`);
  if (sheet.cautions.length) lines.push(`注意：${sheet.cautions.join("；")}`);
  return lines.join("\n");
}

/** 通用弹层：新增家电 / PK / AI 推荐结果共用，关掉就回页面。 */
export function ApplianceDialog({
  kicker,
  onClose,
  children,
}: {
  kicker: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useDialogLock(true, onClose);

  return createPortal(
    <div className="flow-dialog-mask" role="presentation" onClick={onClose}>
      <div
        className="flow-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={kicker}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flow-dialog-head">
          <div className="flow-dialog-kicker">{kicker}</div>
          <button type="button" className="flow-dialog-close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ *
 * 产品图：列表缩略图 + 详情大图 + 「去电商找图」弹层。
 * 图存的是原图 URL，渲染统一走服务端代理（电商图有防盗链）。
 * ------------------------------------------------------------------ */

/** 缩略图：没图或加载失败就退回品类图标，不留空白格 */
export function ProductThumb({
  src,
  icon,
  size = 56,
  radius = 12,
}: {
  src?: string;
  icon?: string;
  size?: number;
  radius?: number;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const url = src && !failed ? applianceImageUrl(src) : "";

  return (
    <div
      style={{
        flex: "0 0 auto",
        width: size,
        height: size,
        borderRadius: radius,
        overflow: "hidden",
        background: "var(--card-inset-bg)",
        border: "1px solid var(--glass-border-subtle)",
        display: "grid",
        placeItems: "center",
        fontSize: Math.round(size * 0.42),
        color: "var(--text-dim)",
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "contain", padding: 4, boxSizing: "border-box" }}
        />
      ) : (
        <span>{icon || "🔌"}</span>
      )}
    </div>
  );
}

/** 看大图：详情页顶部一张，点开能全屏看，也能在这儿换成别的图 */
export function ProductHero({ src, icon, onOpen }: { src?: string; icon?: string; onOpen?: () => void }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const url = src && !failed ? applianceImageUrl(src) : "";

  return (
    <div
      style={{
        width: "100%",
        height: 200,
        borderRadius: 14,
        background: "var(--card-inset-bg)",
        border: "1px solid var(--glass-border-subtle)",
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
      }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          onError={() => setFailed(true)}
          onClick={onOpen}
          title={onOpen ? "点开看大图" : undefined}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            padding: 8,
            boxSizing: "border-box",
            cursor: onOpen ? "zoom-in" : "default",
          }}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, color: "var(--text-dim)" }}>
          <span style={{ fontSize: 40 }}>{icon || "🔌"}</span>
          <span style={{ fontSize: 11.5 }}>还没找着这台机器的图</span>
        </div>
      )}
    </div>
  );
}

/** 「去电商找图」弹层：自动按品牌+型号搜一轮，点一张就用；也可以自己贴图地址 */
export function ApplianceImageDialog({
  title,
  query,
  current,
  onClose,
  onPick,
}: {
  title: string;
  query: string;
  current?: string;
  onClose: () => void;
  onPick: (raw: string) => void;
}) {
  const [hits, setHits] = useState<ApplianceImageHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");

  useEffect(() => {
    let alive = true;
    if (!query.trim()) return () => {
      alive = false;
    };
    setLoading(true);
    setError("");
    searchApplianceImages(query, 12)
      .then((list) => {
        if (alive) setHits(list);
      })
      .catch((err) => {
        if (alive) setError(humanError(err, "搜图失败"));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [query]);

  return (
    <ApplianceDialog kicker="换个产品图" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>
          {title ? `「${title}」· ` : ""}按 <strong style={{ color: "var(--text-sub)" }}>{query || "名称"}</strong> 去电商搜的图，挑一张就行；图上带的水印/促销字不影响，只是缩略图。
        </div>

        {loading ? <div style={{ fontSize: 12.5, color: "var(--text-dim)" }}>正在搜图…</div> : null}
        {error ? <ErrorNote text={error} /> : null}

        {hits.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, maxHeight: 320, overflowY: "auto" }}>
            {hits.map((hit) => (
              <button
                key={hit.raw}
                type="button"
                onClick={() => onPick(hit.raw)}
                title={hit.title}
                style={{
                  padding: 0,
                  border: "1px solid " + (current === hit.raw ? "var(--accent-cyan)" : "var(--glass-border-subtle)"),
                  borderRadius: 10,
                  overflow: "hidden",
                  background: "var(--card-inset-bg)",
                  cursor: "pointer",
                  height: 92,
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <img src={hit.url} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "contain", padding: 4, boxSizing: "border-box" }} />
              </button>
            ))}
          </div>
        ) : !loading && !error ? (
          <div style={{ fontSize: 12.5, color: "var(--text-dim)", lineHeight: 1.6 }}>
            没搜到图（型号太新或名字不全）。补上完整型号再试，或者直接把电商详情页的图片地址贴进下面。
          </div>
        ) : null}

        <Field label="自己贴图片地址" hint="电商详情页右键图片 → 复制图片地址，粘进来就存这条">
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              placeholder="https://…jpg"
              style={inputStyle}
            />
            <button
              type="button"
              className="g-btn"
              disabled={!/^https?:\/\//i.test(manual.trim())}
              onClick={() => onPick(manual.trim())}
              style={{ flex: "0 0 auto", padding: "8px 14px", fontSize: 12 }}
            >
              用这张
            </button>
          </div>
        </Field>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="g-btn" onClick={() => onPick("")} style={{ padding: "7px 14px", fontSize: 12 }}>
            不放图
          </button>
          <button type="button" className="g-btn" onClick={onClose} style={{ padding: "7px 14px", fontSize: 12 }}>
            关闭
          </button>
        </div>
      </div>
    </ApplianceDialog>
  );
}

/**
 * 全屏看大图：滚轮/双指缩放、按住拖动看细节、双击（或按钮）复位。
 * 用 pointer 事件而不是 mouse，移动端手指拖动就是同一套逻辑。
 */
export function ImageLightbox({ src, alt, onClose }: { src: string; alt?: string; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const clampScale = (value: number) => Math.min(5, Math.max(1, value));

  const reset = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    setScale((prev) => clampScale(prev - event.deltaY / 400));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scale <= 1) return;
    drag.current = { px: event.clientX, py: event.clientY, ox: offset.x, oy: offset.y };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    setOffset({ x: start.ox + (event.clientX - start.px), y: start.oy + (event.clientY - start.py) });
  };

  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return createPortal(
    <div
      className="flow-dialog-mask"
      onPointerDown={(event) => {
        // 点空白处关掉，点图本身不关
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        background: "rgba(8, 10, 14, 0.92)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 12,
        touchAction: "none",
      }}
    >
      <div
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={reset}
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          cursor: scale > 1 ? (dragging ? "grabbing" : "grab") : "default",
        }}
      >
        <img
          src={applianceImageUrl(src)}
          alt={alt || ""}
          draggable={false}
          style={{
            maxWidth: "100%",
            maxHeight: "100%",
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: dragging ? "none" : "transform 120ms ease-out",
            userSelect: "none",
          }}
        />
      </div>

      <div style={{ position: "absolute", top: 14, right: 14, display: "flex", gap: 8 }}>
        {scale > 1 ? (
          <button type="button" className="g-btn" onClick={reset} style={{ padding: "6px 12px", fontSize: 12 }}>
            复位
          </button>
        ) : null}
        <button
          type="button"
          className="g-btn"
          onClick={onClose}
          aria-label="关闭大图"
          style={{ padding: "6px 12px", fontSize: 12 }}
        >
          关闭
        </button>
      </div>
      <div style={{ position: "absolute", bottom: 16, left: 0, right: 0, textAlign: "center", fontSize: 11.5, color: "rgba(255,255,255,0.6)" }}>
        {scale > 1 ? "拖动看细节 · 双击复位" : "滚轮或双指放大 · 点空白处关闭"}
      </div>
    </div>,
    document.body,
  );
}
