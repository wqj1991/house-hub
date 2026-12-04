import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialogLock } from "@/lib/dialogLock";
import { CardHead, hintStyle } from "@/components/DocCard";
import {
  APPLIANCE_CATEGORIES,
  APPLIANCE_PARAM_LEVEL_LABEL,
  APPLIANCE_PARAM_LEVEL_ORDER,
  buildCompareRows,
  findApplianceCategory,
  type ApplianceAdvice,
  type ApplianceAdviceItem,
  type ApplianceCategory,
  type ApplianceParamLevel,
  type ApplianceParameterRow,
  type ApplianceParameterSheet,
  type AppliancePick,
} from "@house/core";
import {
  fetchAppliancePicks,
  putAppliancePicks,
  requestApplianceAdvice,
  requestApplianceParameters,
} from "@/lib/applianceApi";
import { humanError } from "@/lib/serverClient";
import { showToast } from "@/lib/toast";

/**
 * 「家电选购」：先把想买的机器丢进待选清单，再补参数、挑两三台对比；
 * 懒得自己找就交给 AI —— 输入需求出排名（可一键加入待选），输入品牌补参数表。
 * 参数底稿在 @house/core 的 content/appliances，服务端 AI 也用同一份，避免两边口径漂移。
 */

type TabKey = "picks" | "compare" | "advice" | "guide";

const TABS: Array<{ key: TabKey; label: string; hint: string }> = [
  { key: "picks", label: "待选", hint: "点开看详情" },
  { key: "compare", label: "对比", hint: "选 2 件以上" },
  { key: "advice", label: "AI 推荐", hint: "给型号，可加待选" },
  { key: "guide", label: "指南", hint: "该比什么" },
];

const PRIORITIES = ["静音", "省电", "好打理", "耐用", "颜值", "小尺寸", "老人小孩友好", "预算优先"];

const inputStyle: CSSProperties = {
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

const LEVEL_COLOR: Record<ApplianceParamLevel, string> = {
  gate: "var(--accent-amber)",
  core: "var(--accent-cyan)",
  plus: "var(--accent-emerald)",
  watch: "var(--text-dim)",
};

const LEVEL_SECTION: Record<ApplianceParamLevel, { title: string; sub: string }> = {
  gate: { title: "① 先过安装关", sub: "装不下、打不开、修不了，参数再好也淘汰" },
  core: { title: "② 再比核心性能", sub: "这些直接决定每天好不好用" },
  plus: { title: "③ 加分项", sub: "预算够再上，别为它牺牲前面两条" },
  watch: { title: "④ 长期留意", sub: "住进去两三年才会冒出来的问题" },
};

/** 和 CommuteEditors / MaterialDoc 的 chip 同一规格：选中＝青底 16% + 青边 + 青字。 */
function chipStyle(active: boolean): CSSProperties {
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

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="lb">{label}</div>
      {children}
      {hint ? <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>{hint}</div> : null}
    </div>
  );
}

function LevelPill({ level }: { level: ApplianceParamLevel }) {
  return (
    <span
      style={{
        flex: "0 0 auto",
        padding: "1px 8px",
        borderRadius: 999,
        border: `1px solid ${LEVEL_COLOR[level]}`,
        color: LEVEL_COLOR[level],
        fontSize: 10.5,
        fontWeight: 700,
      }}
    >
      {APPLIANCE_PARAM_LEVEL_LABEL[level]}
    </span>
  );
}

function ConfidenceTag({ value }: { value: string }) {
  const label = value === "high" ? "把握高" : value === "low" ? "把握低" : "需核对";
  const color = value === "high" ? "var(--accent-emerald)" : value === "low" ? "var(--accent-coral)" : "var(--accent-amber)";
  return (
    <span style={{ fontSize: 10.5, fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 999, padding: "1px 7px" }}>
      {label}
    </span>
  );
}

function CategoryPicker({
  value,
  onChange,
  mobile,
}: {
  value: string;
  onChange: (id: string) => void;
  mobile: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        overflowX: mobile ? "auto" : "visible",
        flexWrap: mobile ? "nowrap" : "wrap",
        paddingBottom: mobile ? 4 : 0,
      }}
    >
      {APPLIANCE_CATEGORIES.map((category) => (
        <button
          key={category.id}
          type="button"
          onClick={() => onChange(category.id)}
          style={{ ...chipStyle(category.id === value), display: "inline-flex", alignItems: "center", gap: 5 }}
        >
          <span aria-hidden="true">{category.icon}</span>
          {category.name}
        </button>
      ))}
    </div>
  );
}

function Tabs({ value, onChange, mobile }: { value: TabKey; onChange: (key: TabKey) => void; mobile: boolean }) {
  return (
    <div
      className="card-inset"
      style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, padding: 4, borderRadius: 14 }}
    >
      {TABS.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            style={{
              border: 0,
              borderRadius: 11,
              padding: "8px 6px",
              background: active ? "rgba(2,132,199,0.16)" : "transparent",
              color: active ? "var(--accent-cyan)" : "var(--text-sub)",
              cursor: "pointer",
              fontFamily: "inherit",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 1,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 800 }}>{tab.label}</span>
            {mobile ? null : (
              <span style={{ fontSize: 10, color: active ? "var(--accent-cyan)" : "var(--text-dim)" }}>{tab.hint}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function ErrorNote({ text }: { text: string }) {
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

function groupParams(rows: ApplianceParameterRow[]): Array<{ group: string; rows: ApplianceParameterRow[] }> {
  const map = new Map<string, ApplianceParameterRow[]>();
  for (const row of rows) {
    const key = row.group || "核心参数";
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()].map(([group, list]) => ({ group, rows: list }));
}

/** 参数表：待选详情、新增预览、AI 补参数结果共用一套渲染。 */
function SheetView({ sheet, mobile, dense }: { sheet: ApplianceParameterSheet; mobile: boolean; dense?: boolean }) {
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

function sheetToText(sheet: ApplianceParameterSheet): string {
  const lines: string[] = [sheet.title, sheet.overview, ""];
  for (const group of groupParams(sheet.params)) {
    lines.push(`【${group.group}】`);
    for (const row of group.rows) lines.push(`${row.name}：${row.value}${row.note ? `（${row.note}）` : ""}`);
    lines.push("");
  }
  if (sheet.missing.length) lines.push(`待核对：${sheet.missing.join("；")}`);
  if (sheet.cautions.length) lines.push(`注意：${sheet.cautions.join("；")}`);
  return lines.join("\n");
}

/* ------------------------------------------------------------------ *
 * 待选
 * ------------------------------------------------------------------ */

function PickRow({
  pick,
  mobile,
  selected,
  onToggleSelect,
  onOpen,
  onRemove,
}: {
  pick: AppliancePick;
  mobile: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      className="card-inset"
      style={{
        borderRadius: 14,
        padding: mobile ? "11px 12px" : "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        borderColor: selected ? "color-mix(in srgb, var(--accent-cyan) 55%, transparent)" : undefined,
        background: selected ? "color-mix(in srgb, var(--accent-cyan) 6%, var(--card-inset-bg))" : undefined,
        cursor: "pointer",
      }}
      onClick={onOpen}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
        <button
          type="button"
          aria-pressed={selected}
          aria-label={selected ? "取消对比" : "加入对比"}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelect();
          }}
          style={{
            flex: "0 0 auto",
            width: 20,
            height: 20,
            marginTop: 2,
            borderRadius: 6,
            border: "1.5px solid " + (selected ? "var(--accent-cyan)" : "var(--glass-border-subtle)"),
            background: selected ? "var(--accent-cyan)" : "transparent",
            color: "#fff",
            fontSize: 12,
            lineHeight: 1,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            padding: 0,
          }}
        >
          {selected ? "✓" : ""}
        </button>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.4 }}>{pick.name}</span>
            {pick.source === "ai" ? (
              <span style={{ fontSize: 10, fontWeight: 700, color: "var(--accent-cyan)", border: "1px solid var(--accent-cyan)", borderRadius: 999, padding: "0 6px" }}>
                AI 推荐
              </span>
            ) : null}
            {pick.sheet ? (
              <span style={{ fontSize: 10, fontWeight: 700, color: "var(--accent-emerald)", border: "1px solid var(--accent-emerald)", borderRadius: 999, padding: "0 6px" }}>
                {pick.sheet.params.length} 项参数
              </span>
            ) : (
              <span style={{ fontSize: 10, color: "var(--text-dim)", border: "1px solid var(--glass-border-subtle)", borderRadius: 999, padding: "0 6px" }}>
                未补参数
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 11.5, color: "var(--text-sub)" }}>
            {pick.brand ? (
              <span>
                品牌 <b style={{ color: "var(--text-main)" }}>{pick.brand}</b>
              </span>
            ) : null}
            {pick.series ? (
              <span>
                系列 <b style={{ color: "var(--text-main)" }}>{pick.series}</b>
              </span>
            ) : null}
            {pick.model ? (
              <span>
                型号 <b style={{ color: "var(--text-main)" }}>{pick.model}</b>
              </span>
            ) : null}
            {pick.price ? <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>{pick.price}</span> : null}
            <span style={{ color: "var(--text-dim)" }}>点开看详情 ›</span>
          </div>
          {pick.note ? <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.55 }}>{pick.note}</div> : null}
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          aria-label="从待选移除"
          style={{
            flex: "0 0 auto",
            border: "1px solid var(--glass-border-subtle)",
            background: "transparent",
            color: "var(--text-dim)",
            borderRadius: 8,
            padding: "3px 8px",
            fontSize: 11,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          移除
        </button>
      </div>
    </div>
  );
}

function PickDetailPage({
  pick,
  mobile,
  selected,
  onBack,
  onToggleSelect,
  onRemove,
  onUpdate,
}: {
  pick: AppliancePick;
  mobile: boolean;
  selected: boolean;
  onBack: () => void;
  onToggleSelect: () => void;
  onRemove: () => void;
  onUpdate: (patch: Partial<AppliancePick>) => void;
}) {
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState(pick.price);
  useEffect(() => setPriceDraft(pick.price), [pick.price]);
  const commitPrice = () => {
    const next = priceDraft.trim();
    if (next !== pick.price) onUpdate({ price: next });
  };

  const fill = async () => {
    if (filling) return;
    setFilling(true);
    setError(null);
    try {
      const sheet = await requestApplianceParameters({
        categoryId: pick.categoryId,
        query: [pick.brand, pick.series, pick.model].filter(Boolean).join(" ") || pick.name,
        extra: pick.note || undefined,
      });
      // AI 顺便认出来的名称/品牌/系列/型号也要落回 pick，否则详情页永远显示「未标注」。
      const next: Partial<AppliancePick> = { sheet };
      const known = sheet.identity;
      if (known) {
        if (known.name) next.name = known.name;
        if (known.brand) next.brand = known.brand;
        if (known.series) next.series = known.series;
        if (known.model) next.model = known.model;
      }
      onUpdate(next);
    } catch (err) {
      setError(humanError(err, "AI 没补出参数，稍后再试"));
    } finally {
      setFilling(false);
    }
  };

  const facts = [
    { label: "名称", value: pick.name || "未标注", accent: false },
    { label: "品牌", value: pick.brand || "未标注", accent: false },
    { label: "系列", value: pick.series || "未标注", accent: false },
    { label: "型号", value: pick.model || "未标注", accent: false },
  ];
  const cardStyle = {
    borderRadius: 14,
    padding: mobile ? "12px 13px" : "14px 16px",
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: mobile ? 12 : 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {mobile ? (
          <button
            type="button"
            className="m-nav-circle-btn"
            onClick={onBack}
            title="返回待选"
            style={{ fontSize: 18, fontWeight: 700, lineHeight: 1, flex: "0 0 auto" }}
          >
            ‹
          </button>
        ) : (
          <button type="button" className="g-btn" onClick={onBack} style={{ padding: "6px 12px", fontSize: 13, flexShrink: 0 }}>
            ‹ 返回待选
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: mobile ? 15.5 : 17, fontWeight: 800, lineHeight: 1.35 }}>{pick.name}</div>
          <div style={{ marginTop: 2, fontSize: 11.5, color: "var(--text-dim)" }}>
            {pick.source === "ai" ? "AI 推荐加入" : "手动加入"} · {pick.sheet ? `${pick.sheet.params.length} 项参数` : "还没补参数"}
          </div>
        </div>
        <button
          type="button"
          className={selected ? "g-btn g-btn-primary" : "g-btn"}
          onClick={onToggleSelect}
          style={{ padding: "6px 12px", fontSize: 12, flex: "0 0 auto" }}
        >
          {selected ? "已在对比" : "加入对比"}
        </button>
      </div>

      <div className="card-inset" style={cardStyle}>
        <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>基本信息</div>
        {facts.map((fact) => (
          <div key={fact.label} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 12.5, lineHeight: 1.6 }}>
            <span style={{ flex: "0 0 40px", color: "var(--text-dim)" }}>{fact.label}</span>
            <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: fact.accent ? "var(--accent-cyan)" : "var(--text-main)" }}>
              {fact.value}
            </span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, lineHeight: 1.6 }}>
          <span style={{ flex: "0 0 40px", color: "var(--text-dim)" }}>售价</span>
          <input
            value={priceDraft}
            onChange={(event) => setPriceDraft(event.target.value)}
            onBlur={commitPrice}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setPriceDraft(pick.price);
                event.currentTarget.blur();
              }
            }}
            placeholder="点这里自己填，如 4599 元 / 国补后 3999"
            style={{
              flex: 1,
              minWidth: 0,
              font: "inherit",
              fontWeight: 700,
              color: "var(--accent-cyan)",
              background: "transparent",
              border: "none",
              borderBottom: "1px dashed rgba(14,165,233,0.45)",
              outline: "none",
              padding: "2px 0",
            }}
          />
        </div>
        {pick.note ? (
          <div style={{ marginTop: 2, fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>{pick.note}</div>
        ) : null}
      </div>

      <div className="card-inset" style={cardStyle}>
        {pick.sheet ? (
          <SheetView sheet={pick.sheet} mobile={mobile} />
        ) : (
          <>
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>参数表</div>
            <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>
              还没有参数表。可以让 AI 按「{pick.brand || pick.name} · {pick.model || pick.name}」补一份，再逐项核对。
            </div>
          </>
        )}
      </div>

      {error ? <ErrorNote text={error} /> : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          className="g-btn g-btn-primary"
          onClick={fill}
          disabled={filling}
          style={{ padding: "6px 14px", fontSize: 12, cursor: filling ? "not-allowed" : "pointer", opacity: filling ? 0.6 : 1 }}
        >
          {filling ? "AI 正在补…" : pick.sheet ? "让 AI 重新补" : "AI 补全参数"}
        </button>
        {pick.sheet ? (
          <button
            type="button"
            className="g-btn"
            onClick={() => {
              void navigator.clipboard
                .writeText(sheetToText(pick.sheet as ApplianceParameterSheet))
                .then(() => showToast("已复制参数表"))
                .catch(() => showToast("复制失败", "浏览器没给剪贴板权限"));
            }}
            style={{ padding: "6px 14px", fontSize: 12 }}
          >
            复制参数
          </button>
        ) : null}
        <button type="button" className="g-btn" onClick={onRemove} style={{ padding: "6px 14px", fontSize: 12, marginLeft: "auto" }}>
          从待选移除
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>参数以商品页 / 铭牌为准，安装尺寸最好现场量。</div>
    </div>
  );
}

function AddPickForm({
  category,
  mobile,
  modal = false,
  onSave,
  onCancel,
}: {
  category: ApplianceCategory;
  mobile: boolean;
  modal?: boolean;
  onSave: (pick: AppliancePick) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState<ApplianceParameterSheet | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const identity = sheet ? sheet.identity : null;
  const displayName = identity && identity.name ? identity.name : query.trim();

  const fill = async () => {
    if (loading) return;
    const text = query.trim();
    if (!text) {
      setError("写一句就行：品牌、系列或型号，比如「海尔山茶花 BCD-501WGHFD14S8U1」。");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await requestApplianceParameters({ categoryId: category.id, query: text });
      setSheet(result);
    } catch (err) {
      setError(humanError(err, "AI 没查出来，换个说法再试"));
    } finally {
      setLoading(false);
    }
  };

  const save = () => {
    const name = (displayName || (sheet ? sheet.title : "")).trim();
    if (!name) {
      setError("先让 AI 查一下，或者至少写个型号，列表里要能认出是哪台。");
      return;
    }
    onSave({
      id: crypto.randomUUID(),
      categoryId: category.id,
      name,
      brand: identity ? identity.brand : "",
      series: identity ? identity.series : "",
      model: identity ? identity.model : "",
      price: price.trim(),
      note: note.trim(),
      source: "manual",
      sheet,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div
      className={modal ? undefined : "glass m-card"}
      style={{
        padding: modal ? 0 : mobile ? 14 : 16,
        borderRadius: modal ? 0 : 16,
        display: "flex",
        flexDirection: "column",
        gap: 11,
      }}
    >
      {modal ? null : (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>
            {category.icon} 新增{category.name}
          </div>
          <button
            type="button"
            onClick={onCancel}
            style={{ border: 0, background: "transparent", color: "var(--text-dim)", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}
          >
            取消
          </button>
        </div>
      )}

      <Field label="说一句就行" hint="品牌、系列、型号都行，剩下交给 AI 查：如「海尔山茶花 BCD-501WGHFD14S8U1」。">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void fill();
            }
          }}
          placeholder="如 美的熊墩墩 508 冰箱"
          style={inputStyle}
        />
      </Field>

      {identity ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "var(--text-dim)" }}>
          <div style={{ color: "var(--text-main)", fontWeight: 800, fontSize: 12.5 }}>{identity.name || "（AI 没给名称）"}</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <span>品牌 <b style={{ color: "var(--text-main)" }}>{identity.brand || "—"}</b></span>
            <span>系列 <b style={{ color: "var(--text-main)" }}>{identity.series || "—"}</b></span>
            <span>型号 <b style={{ color: "var(--text-main)" }}>{identity.model || "—"}</b></span>
          </div>
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
        <Field label="到手价（可留空）" hint="写文本更灵活：4599 元 / 国补后 3999。">
          <input value={price} onChange={(event) => setPrice(event.target.value)} placeholder="如 4599 元" style={inputStyle} />
        </Field>
        <Field label="备注（可留空）" hint="哪家店、销售说的关键点。">
          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="如 苏宁线下，可拆门" style={inputStyle} />
        </Field>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          className="g-btn"
          onClick={fill}
          disabled={loading}
          style={{ padding: "7px 14px", fontSize: 12, opacity: loading ? 0.6 : 1 }}
        >
          {loading ? "AI 正在查…" : sheet ? "重新让 AI 查" : "让 AI 查参数"}
        </button>
        <span style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
          AI 会自己认名称、品牌、系列、型号，参数也一起补。
        </span>
        <div style={{ flex: 1 }} />
        <button type="button" className="g-btn g-btn-primary" onClick={save} style={{ padding: "7px 16px", fontSize: 12.5 }}>
          保存到待选
        </button>
      </div>

      {error ? <ErrorNote text={error} /> : null}

      {sheet ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <SheetView sheet={sheet} mobile={mobile} dense />
        </div>
      ) : null}
    </div>
  );
}

function PicksPanel({
  category,
  mobile,
  picks,
  selectedIds,
  onToggleSelect,
  onOpen,
  onAdd,
  onRemove,
  onGoCompare,
}: {
  category: ApplianceCategory;
  mobile: boolean;
  picks: AppliancePick[];
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onAdd: (pick: AppliancePick) => void;
  onRemove: (id: string) => void;
  onGoCompare: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const selectedHere = picks.filter((pick) => selectedIds.includes(pick.id));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          {picks.length ? `${picks.length} 台待选 · 勾选 2 台以上可以逐项对比` : "还没有待选，先加一台"}
        </div>
        <button
          type="button"
          className="g-btn g-btn-primary"
          onClick={() => setAdding(true)}
          style={{ padding: "6px 14px", fontSize: 12 }}
        >
          ＋ 新增{category.name}
        </button>
      </div>

      {adding ? (
        <AdviceDialog kicker={`${category.icon} 新增${category.name}`} onClose={() => setAdding(false)}>
          <AddPickForm
            category={category}
            mobile={mobile}
            modal
            onCancel={() => setAdding(false)}
            onSave={(pick) => {
              onAdd(pick);
              setAdding(false);
              showToast(`已加入待选：${pick.name}`);
            }}
          />
        </AdviceDialog>
      ) : null}

      {picks.length ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {picks.map((pick) => (
            <PickRow
              key={pick.id}
              pick={pick}
              mobile={mobile}
              selected={selectedIds.includes(pick.id)}
              onToggleSelect={() => onToggleSelect(pick.id)}
              onOpen={() => onOpen(pick.id)}
              onRemove={() => onRemove(pick.id)}
            />
          ))}
        </div>
      ) : (
        <div
          className="card-inset"
          style={{ padding: "18px 16px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 6 }}
        >
          <div style={{ fontSize: 13, fontWeight: 700 }}>待选清单是空的</div>
          <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.65 }}>
            点右上角「＋ 新增{category.name}」自己录，或去「AI 推荐」说需求，把看中的一键加进来。
          </div>
        </div>
      )}

      {selectedHere.length ? (
        <div
          className="card-inset"
          style={{
            position: "sticky",
            bottom: 8,
            padding: "9px 12px",
            borderRadius: 12,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            borderColor: "color-mix(in srgb, var(--accent-cyan) 45%, transparent)",
            background: "color-mix(in srgb, var(--accent-cyan) 10%, var(--card-inset-bg))",
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>已选 {selectedHere.length} 台</span>
          <button type="button" className="g-btn g-btn-primary" onClick={onGoCompare} style={{ padding: "6px 14px", fontSize: 12 }}>
            对比这 {selectedHere.length} 台
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 对比
 * ------------------------------------------------------------------ */

function ComparePanel({
  mobile,
  picks,
  selectedIds,
  onGoPicks,
}: {
  mobile: boolean;
  picks: AppliancePick[];
  selectedIds: string[];
  onGoPicks: () => void;
}) {
  const chosen = useMemo(() => picks.filter((pick) => selectedIds.includes(pick.id)), [picks, selectedIds]);
  const rows = useMemo(() => buildCompareRows(chosen), [chosen]);
  const groups = useMemo(() => {
    const out: Array<{ group: string; rows: typeof rows }> = [];
    for (const row of rows) {
      const group = row.group || "参数";
      const last = out[out.length - 1];
      if (last && last.group === group) last.rows.push(row);
      else out.push({ group, rows: [row] });
    }
    return out;
  }, [rows]);

  if (chosen.length < 2) {
    return (
      <div className="card-inset" style={{ padding: "18px 16px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>先勾两台再来对比</div>
        <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.65 }}>
          回「待选」勾选 2–4 台，这里会把参数按「分组 + 参数名」对齐，缺的直接留空。
        </div>
        <div>
          <button type="button" className="g-btn" onClick={onGoPicks} style={{ padding: "6px 14px", fontSize: 12 }}>
            回待选勾选
          </button>
        </div>
      </div>
    );
  }

  const labelWidth = mobile ? 82 : 104;
  const cellWidth = mobile ? 132 : 168;
  const gridTemplate = `${labelWidth}px repeat(${chosen.length}, minmax(${cellWidth}px, 1fr))`;
  const anySheet = chosen.some((pick) => pick.sheet);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 12.5, color: "var(--text-dim)" }}>
          已选 {chosen.length} 台 · 左右滑动看全部列
        </div>
        <button type="button" className="g-btn" onClick={onGoPicks} style={{ padding: "5px 12px", fontSize: 11.5 }}>
          改选择
        </button>
      </div>

      <div className="card-inset" style={{ borderRadius: 14, overflowX: "auto" }}>
        <div style={{ display: "grid", gridTemplateColumns: gridTemplate, minWidth: labelWidth + cellWidth * chosen.length }}>
          <div style={{ padding: "10px 10px", borderBottom: "1px solid var(--glass-border-subtle)" }} />
          {chosen.map((pick) => (
            <div
              key={pick.id}
              style={{
                padding: "10px 10px",
                borderBottom: "1px solid var(--glass-border-subtle)",
                borderLeft: "1px solid var(--glass-border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 800, lineHeight: 1.4 }}>{pick.name}</span>
              <span style={{ fontSize: 11, color: "var(--accent-cyan)", fontWeight: 700 }}>{pick.price || "未记价"}</span>
            </div>
          ))}

          <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>备注</div>
          {chosen.map((pick) => (
            <div
              key={`${pick.id}-note`}
              style={{ padding: "8px 10px", borderLeft: "1px solid var(--glass-border-subtle)", fontSize: 11.5, lineHeight: 1.6, color: "var(--text-sub)" }}
            >
              {pick.note || "—"}
            </div>
          ))}

          {groups.map((group) => (
            <div key={group.group} style={{ display: "contents" }}>
              <div
                style={{
                  gridColumn: "1 / -1",
                  padding: "6px 10px",
                  fontSize: 11.5,
                  fontWeight: 800,
                  color: "var(--accent-cyan)",
                  background: "color-mix(in srgb, var(--accent-cyan) 6%, transparent)",
                  borderTop: "1px solid var(--glass-border-subtle)",
                }}
              >
                {group.group}
              </div>
              {group.rows.map((row) => (
                <div key={`${group.group}-${row.name}`} style={{ display: "contents" }}>
                  <div style={{ padding: "7px 10px", fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.55, borderTop: "1px solid color-mix(in srgb, var(--glass-border-subtle) 55%, transparent)" }}>
                    {row.name}
                  </div>
                  {row.values.map((value, index) => (
                    <div
                      key={`${row.name}-${chosen[index]?.id ?? index}`}
                      style={{
                        padding: "7px 10px",
                        borderLeft: "1px solid var(--glass-border-subtle)",
                        borderTop: "1px solid color-mix(in srgb, var(--glass-border-subtle) 55%, transparent)",
                        fontSize: 12,
                        lineHeight: 1.55,
                        color: value ? "var(--text-main)" : "var(--text-dim)",
                        wordBreak: "break-word",
                      }}
                    >
                      {value || "—"}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {!anySheet ? (
        <div style={{ fontSize: 11.5, color: "var(--text-dim)", lineHeight: 1.6 }}>
          这几台都还没补参数，只能比价格和备注。回「待选」点开某台，按「补全参数」让 AI 填一份。
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 指南
 * ------------------------------------------------------------------ */

function GuidePanel({ category, mobile }: { category: ApplianceCategory; mobile: boolean }) {
  const sections = APPLIANCE_PARAM_LEVEL_ORDER.map((level) => ({
    level,
    params: category.params.filter((param) => param.level === level),
  })).filter((section) => section.params.length > 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="glass m-card" style={{ padding: mobile ? "16px" : "20px 22px", borderRadius: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 30, lineHeight: 1 }} aria-hidden="true">
            {category.icon}
          </span>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{category.name}</div>
          <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>{category.params.length} 个参数 · 先过安装关</span>
        </div>
        <p style={{ margin: "10px 0 0", fontSize: mobile ? 13.5 : 14.5, lineHeight: 1.7, color: "var(--text-main)", fontWeight: 600 }}>
          {category.oneLiner}
        </p>
        <div
          className="card-inset"
          style={{ marginTop: 12, padding: "11px 13px", borderRadius: 12, display: "flex", flexDirection: "column", gap: 5 }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--accent-cyan)" }}>📩 直接发给客服 / 设计师</div>
          <div style={{ fontSize: 12.5, lineHeight: 1.65, color: "var(--text-sub)" }}>{category.ask}</div>
        </div>
      </div>

      {sections.map((section) => (
        <div key={section.level} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13.5, fontWeight: 800, color: LEVEL_COLOR[section.level] }}>{LEVEL_SECTION[section.level].title}</span>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{LEVEL_SECTION[section.level].sub}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            {section.params.map((param, index) => (
              <div
                key={param.name}
                className="card-inset"
                style={{ padding: "12px 14px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 7 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span className="n" style={{ fontSize: 11, color: "var(--text-dim)" }}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: 800 }}>{param.name}</span>
                  <LevelPill level={param.level} />
                </div>
                <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>{param.why}</div>
                <div style={{ fontSize: 12.5, lineHeight: 1.65, color: "var(--text-main)" }}>{param.guide}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
        <div className="glass m-card" style={{ padding: 16, borderRadius: 16 }}>
          <CardHead title="⚠️ 别踩这些坑" sub={`${category.pitfalls.length} 条`} />
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
            {category.pitfalls.map((item) => (
              <li key={item} style={{ fontSize: 12.5, lineHeight: 1.65, color: "var(--text-sub)" }}>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="glass m-card" style={{ padding: 16, borderRadius: 16 }}>
          <CardHead title="🔧 装之前要留" sub="水电 / 尺寸" />
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
            {category.prep.map((item) => (
              <li key={item} style={{ fontSize: 12.5, lineHeight: 1.65, color: "var(--text-sub)" }}>
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="glass m-card" style={{ padding: 16, borderRadius: 16 }}>
        <CardHead title="💰 预算大概怎么分" sub="参考区间，以实际售价为准" />
        <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
          {category.budget.map((tier) => (
            <div key={tier.label} className="card-inset" style={{ padding: "10px 12px", borderRadius: 12 }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800 }}>{tier.label}</span>
                <span className="n" style={{ fontSize: 12, color: "var(--accent-cyan)", fontWeight: 800 }}>
                  {tier.range}
                </span>
              </div>
              <div style={{ ...hintStyle, marginTop: 4 }}>{tier.note}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * AI 推荐
 * ------------------------------------------------------------------ */

/** AI 卡片上的名字：优先用 AI 给的产品名，没有就用「品牌 + 完整型号」。 */
function advicePickName(item: ApplianceAdviceItem): string {
  return item.name || [item.brand, item.series, item.model].filter(Boolean).join(" ").trim();
}

/** AI 推荐 → 待选条目：名称 / 品牌 / 型号分开存，待选和详情都能分三行显示。 */
function adviceToPick(categoryId: string, item: ApplianceAdviceItem): AppliancePick {
  const sheet: ApplianceParameterSheet = {
    title: advicePickName(item),
    overview: item.bestFor,
    identity: {
      name: advicePickName(item),
      brand: item.brand,
      series: item.series,
      model: item.model,
    },
    params: [
      ...(item.series ? [{ group: "AI 推荐要点", name: "系列", value: item.series, note: "" }] : []),
      ...item.keyParams.map((param) => ({ group: "AI 推荐要点", name: param.name, value: param.value, note: "" })),
    ],
    missing: [],
    prep: [],
    cautions: item.cautions,
    confidence: item.confidence,
  };
  return {
    id: crypto.randomUUID(),
    categoryId,
    name: advicePickName(item),
    brand: item.brand,
    series: item.series,
    model: item.model,
    price: item.priceRange,
    note: item.bestFor || `AI 推荐 #${item.rank}，匹配分 ${item.score}`,
    source: "ai",
    sheet: sheet.params.length ? sheet : null,
    createdAt: new Date().toISOString(),
  };
}

/** 这台机器是不是已经在待选里：按名称或型号认。 */
function hasAdvicePick(picks: AppliancePick[], item: ApplianceAdviceItem): boolean {
  const name = advicePickName(item);
  return picks.some(
    (pick) => pick.name === name || (!!item.model && (pick.model === item.model || pick.name.includes(item.model))),
  );
}

function RankCard({
  item,
  mobile,
  added,
  onAdd,
  onOpen,
}: {
  item: ApplianceAdviceItem;
  mobile: boolean;
  added: boolean;
  onAdd: () => void;
  onOpen: () => void;
}) {
  const first = item.rank === 1;
  return (
    <div
      className="card-inset"
      style={{
        padding: mobile ? "13px 14px" : "15px 17px",
        borderRadius: 15,
        display: "flex",
        flexDirection: "column",
        gap: 9,
        borderColor: first ? "color-mix(in srgb, var(--accent-cyan) 50%, transparent)" : undefined,
        background: first ? "color-mix(in srgb, var(--accent-cyan) 7%, var(--card-inset-bg))" : undefined,
        cursor: "pointer",
      }}
      onClick={onOpen}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span
          className="n"
          style={{
            flex: "0 0 auto",
            width: 30,
            height: 30,
            borderRadius: 10,
            display: "grid",
            placeItems: "center",
            fontSize: 13,
            fontWeight: 900,
            color: first ? "#fff" : "var(--text-sub)",
            background: first ? "var(--accent-cyan)" : "color-mix(in srgb, var(--text-main) 8%, transparent)",
          }}
        >
          {item.rank}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: mobile ? 14.5 : 15.5, fontWeight: 800, lineHeight: 1.4 }}>{item.name}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px", marginTop: 3, fontSize: 11.5, color: "var(--text-sub)" }}>
            {item.brand ? (
              <span>
                品牌 <b style={{ color: "var(--text-main)" }}>{item.brand}</b>
              </span>
            ) : null}
            {item.series ? (
              <span>
                系列 <b style={{ color: "var(--text-main)" }}>{item.series}</b>
              </span>
            ) : null}
            {item.model ? (
              <span>
                型号 <b style={{ color: "var(--text-main)" }}>{item.model}</b>
              </span>
            ) : null}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4, alignItems: "center" }}>
            {item.type ? <span style={{ fontSize: 11.5, color: "var(--text-sub)" }}>{item.type}</span> : null}
            <span style={{ fontSize: 11.5, color: "var(--accent-cyan)", fontWeight: 700 }}>{item.priceRange}</span>
            <ConfidenceTag value={item.confidence} />
          </div>
        </div>
        <div style={{ flex: "0 0 auto", textAlign: "right" }}>
          <div className="n" style={{ fontSize: 20, fontWeight: 900, lineHeight: 1, color: first ? "var(--accent-cyan)" : "var(--text-main)" }}>
            {item.score}
          </div>
          <div style={{ fontSize: 9.5, color: "var(--text-dim)" }}>匹配分</div>
        </div>
      </div>

      {item.bestFor ? (
        <div style={{ fontSize: 12.5, lineHeight: 1.6, color: "var(--text-main)", fontWeight: 600 }}>适合：{item.bestFor}</div>
      ) : null}

      {item.reasons.length ? (
        <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
          {item.reasons.map((reason) => (
            <li key={reason} style={{ fontSize: 12.5, lineHeight: 1.65, color: "var(--text-sub)" }}>
              {reason}
            </li>
          ))}
        </ul>
      ) : null}

      {item.keyParams.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {item.keyParams.map((param) => (
            <span
              key={`${param.name}-${param.value}`}
              style={{
                fontSize: 11,
                padding: "3px 8px",
                borderRadius: 8,
                background: "color-mix(in srgb, var(--text-main) 6%, transparent)",
                color: "var(--text-sub)",
                lineHeight: 1.5,
              }}
            >
              <b style={{ color: "var(--text-main)" }}>{param.name}</b> · {param.value}
            </span>
          ))}
        </div>
      ) : null}

      {item.cautions.length ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {item.cautions.map((caution) => (
            <div key={caution} style={{ fontSize: 11.5, lineHeight: 1.6, color: "var(--accent-amber)" }}>
              ⚠ {caution}
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>点开看详情 ›</span>
        <button
          type="button"
          className={added ? "g-btn" : "g-btn g-btn-primary"}
          onClick={(event) => {
            event.stopPropagation();
            onAdd();
          }}
          disabled={added}
          style={{ padding: "6px 14px", fontSize: 12, cursor: added ? "default" : "pointer", opacity: added ? 0.55 : 1 }}
        >
          {added ? "已在待选" : "＋ 加入待选"}
        </button>
      </div>
    </div>
  );
}

/** AI 推荐详情页：整屏替换列表，版式照「我的」里的详情页（返回钮 + 玻璃卡分区）。 */
function AdviceDetailPage({
  item,
  mobile,
  added,
  onBack,
  onAdd,
}: {
  item: ApplianceAdviceItem;
  mobile: boolean;
  added: boolean;
  onBack: () => void;
  onAdd: () => void;
}) {
  const facts = [
    { label: "名称", value: item.name || "未标注", accent: false },
    { label: "品牌", value: item.brand || "未标注", accent: false },
    { label: "系列", value: item.series || "未标注", accent: false },
    { label: "型号", value: item.model || "未标注", accent: false },
    { label: "类型", value: item.type || "未标注", accent: false },
    { label: "价格", value: item.priceRange || "以实际售价为准", accent: true },
  ];
  const cardStyle = {
    borderRadius: 14,
    padding: mobile ? "12px 13px" : "14px 16px",
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: mobile ? 12 : 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {mobile ? (
          <button
            type="button"
            className="m-nav-circle-btn"
            onClick={onBack}
            title="返回 AI 推荐"
            style={{ fontSize: 18, fontWeight: 700, lineHeight: 1, flex: "0 0 auto" }}
          >
            ‹
          </button>
        ) : (
          <button
            type="button"
            className="g-btn"
            onClick={onBack}
            style={{ padding: "6px 12px", fontSize: 13, flexShrink: 0 }}
          >
            ‹ 返回 AI 推荐
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: mobile ? 15.5 : 17, fontWeight: 800, lineHeight: 1.35 }}>{item.name}</div>
          <div style={{ marginTop: 2, fontSize: 11.5, color: "var(--text-dim)" }}>
            AI 推荐第 {item.rank} 位 · 匹配分 {item.score}
          </div>
        </div>
        <ConfidenceTag value={item.confidence} />
      </div>

      <div className="card-inset" style={cardStyle}>
        <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>基本信息</div>
        {facts.map((fact) => (
          <div key={fact.label} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 12.5, lineHeight: 1.6 }}>
            <span style={{ flex: "0 0 40px", color: "var(--text-dim)" }}>{fact.label}</span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontWeight: 700,
                color: fact.accent ? "var(--accent-cyan)" : "var(--text-main)",
                wordBreak: "break-word",
              }}
            >
              {fact.value}
            </span>
          </div>
        ))}
      </div>

      {item.bestFor ? (
        <div className="card-inset" style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>适合谁</div>
          <div style={{ fontSize: 12.5, lineHeight: 1.7, fontWeight: 600 }}>{item.bestFor}</div>
        </div>
      ) : null}

      {item.reasons.length ? (
        <div className="card-inset" style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>为什么推荐</div>
          <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 5 }}>
            {item.reasons.map((reason) => (
              <li key={reason} style={{ fontSize: 12.5, lineHeight: 1.7, color: "var(--text-sub)" }}>
                {reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {item.keyParams.length ? (
        <div className="card-inset" style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>关键参数</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {item.keyParams.map((param) => (
              <span
                key={`${param.name}-${param.value}`}
                style={{
                  fontSize: 11.5,
                  padding: "4px 9px",
                  borderRadius: 8,
                  background: "color-mix(in srgb, var(--text-main) 6%, transparent)",
                  color: "var(--text-sub)",
                  lineHeight: 1.5,
                }}
              >
                <b style={{ color: "var(--text-main)" }}>{param.name}</b> · {param.value}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {item.cautions.length ? (
        <div className="card-inset" style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--accent-amber)" }}>下单前注意</div>
          {item.cautions.map((caution) => (
            <div key={caution} style={{ fontSize: 12, lineHeight: 1.65, color: "var(--accent-amber)" }}>
              ⚠ {caution}
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className={added ? "g-btn" : "g-btn g-btn-primary"}
          onClick={onAdd}
          disabled={added}
          style={{ padding: "7px 16px", fontSize: 12.5, cursor: added ? "default" : "pointer", opacity: added ? 0.55 : 1 }}
        >
          {added ? "已在待选" : "＋ 加入待选"}
        </button>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>参数以商品页 / 铭牌为准</span>
      </div>
    </div>
  );
}

function AdvicePanel({
  category,
  mobile,
  picks,
  onAdd,
}: {
  category: ApplianceCategory;
  mobile: boolean;
  picks: AppliancePick[];
  onAdd: (pick: AppliancePick) => void;
}) {
  const [need, setNeed] = useState("");
  const [budget, setBudget] = useState("");
  const [household, setHousehold] = useState("");
  const [home, setHome] = useState("");
  const [priorities, setPriorities] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ApplianceAdvice | null>(null);
  const [detail, setDetail] = useState<ApplianceAdviceItem | null>(null);

  useEffect(() => {
    setData(null);
    setDetail(null);
    setError(null);
  }, [category.id]);

  const togglePriority = (item: string) => {
    setPriorities((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]));
  };

  const submit = async () => {
    if (!need.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await requestApplianceAdvice({
        categoryId: category.id,
        need: need.trim(),
        budget: budget.trim() || undefined,
        household: household.trim() || undefined,
        home: home.trim() || undefined,
        priorities,
      });
      setData(result);
    } catch (err) {
      setError(humanError(err, "AI 没给出结果，稍后再试"));
    } finally {
      setLoading(false);
    }
  };

  const copy = async () => {
    if (!data) return;
    const lines: string[] = [data.title, data.verdict, ""];
    for (const item of data.ranked) {
      lines.push(`#${item.rank} ${advicePickName(item)}（${item.priceRange}，匹配 ${item.score}）`);
      if (item.bestFor) lines.push(`适合：${item.bestFor}`);
      for (const reason of item.reasons) lines.push(`- ${reason}`);
      for (const caution of item.cautions) lines.push(`! ${caution}`);
      lines.push("");
    }
    if (data.siteChecks.length) {
      lines.push("下单前先量 / 先问：");
      for (const item of data.siteChecks) lines.push(`- ${item}`);
      lines.push("");
    }
    if (data.followUp.length) {
      lines.push("还想确认：");
      for (const item of data.followUp) lines.push(`- ${item}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast("已复制推荐结果");
    } catch {
      showToast("复制失败", "浏览器没给剪贴板权限");
    }
  };

  const addFromAdvice = (item: ApplianceAdviceItem) => {
    onAdd(adviceToPick(category.id, item));
    showToast(`已加入待选：${advicePickName(item)}`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="glass m-card" style={{ padding: 18, borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        <CardHead title={`${category.icon} ${category.name} · AI 推荐排名`} sub="具体型号 · 按需求匹配 · 每条可加入待选" />
        <Field label="你的需求" hint="说人话就行：几口人、放哪、最在意什么、有没有硬条件。">
          <textarea
            value={need}
            onChange={(event) => setNeed(event.target.value)}
            rows={4}
            placeholder={`例如：三口之家，${category.name}放${category.id === "fridge" ? "客餐厅，想做嵌入" : "阳台/厨房"}，预算 5000 左右，最怕吵，要好打理。`}
            style={{ ...inputStyle, resize: "vertical", minHeight: 96 }}
          />
        </Field>

        <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: 10 }}>
          <Field label="预算">
            <input value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="如 5000 元 / 1 万" style={inputStyle} />
          </Field>
          <Field label="家庭人数">
            <input value={household} onChange={(event) => setHousehold(event.target.value)} placeholder="如 3 人 / 有老人小孩" style={inputStyle} />
          </Field>
          <Field label="户型 / 面积">
            <input value={home} onChange={(event) => setHome(event.target.value)} placeholder="如 90㎡ 三居 / 小厨房" style={inputStyle} />
          </Field>
        </div>

        <Field label="优先项" hint="可多选；不选就让 AI 按需求自己权衡。">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {PRIORITIES.map((item) => (
              <button key={item} type="button" onClick={() => togglePriority(item)} style={chipStyle(priorities.includes(item))}>
                {item}
              </button>
            ))}
          </div>
        </Field>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            className="g-btn g-btn-primary"
            onClick={submit}
            disabled={!need.trim() || loading}
            style={{ cursor: !need.trim() || loading ? "not-allowed" : "pointer", opacity: !need.trim() || loading ? 0.5 : 1 }}
          >
            {loading ? "AI 正在排…" : "生成推荐排名"}
          </button>
        </div>

        {error ? <ErrorNote text={error} /> : null}
      </div>

      {data ? (
        <AdviceDialog onClose={() => setData(null)}>
        {detail ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
            <AdviceDetailPage
              item={detail}
              mobile={mobile}
              added={hasAdvicePick(picks, detail)}
              onBack={() => setDetail(null)}
              onAdd={() => addFromAdvice(detail)}
            />
          </div>
        ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>{data.title}</div>
                {data.verdict ? <div style={{ ...hintStyle, marginTop: 5, fontSize: 13, color: "var(--text-sub)" }}>{data.verdict}</div> : null}
              </div>
              <button type="button" className="g-btn" onClick={copy} style={{ padding: "6px 14px", fontSize: 12, flex: "0 0 auto" }}>
                复制
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.ranked.map((item) => (
                <RankCard
                  key={`${item.rank}-${advicePickName(item)}`}
                  item={item}
                  mobile={mobile}
                  added={hasAdvicePick(picks, item)}
                  onAdd={() => addFromAdvice(item)}
                  onOpen={() => setDetail(item)}
                />
              ))}
            </div>
            {data.siteChecks.length ? (
              <div className="card-inset" style={{ padding: "10px 12px", borderRadius: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "var(--accent-cyan)" }}>📐 下单前必须先量 / 先问</div>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {data.siteChecks.map((item) => (
                    <li key={item} style={{ fontSize: 12, lineHeight: 1.6, color: "var(--text-sub)" }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {data.followUp.length ? (
              <div className="card-inset" style={{ padding: "10px 12px", borderRadius: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "var(--accent-amber)" }}>还想确认两件事</div>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {data.followUp.map((item) => (
                    <li key={item} style={{ fontSize: 12, lineHeight: 1.6, color: "var(--text-sub)" }}>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div style={{ fontSize: 10.5, color: "var(--text-dim)", lineHeight: 1.55 }}>{data.disclaimer}</div>
        </div>
        )}
        </AdviceDialog>
      ) : null}
    </div>
  );
}

/** 通用弹层：AI 推荐结果 / 新增待选共用，关掉就回页面。 */
function AdviceDialog({
  kicker = "AI 推荐结果",
  onClose,
  children,
}: {
  kicker?: string;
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
 * 外壳：品类 + 四个页签 + 待选清单读写
 * ------------------------------------------------------------------ */

export function ApplianceDoc({ variant }: { variant: "desktop" | "mobile" }) {
  const mobile = variant === "mobile";
  const [categoryId, setCategoryId] = useState(APPLIANCE_CATEGORIES[0]?.id ?? "fridge");
  const [tab, setTab] = useState<TabKey>("picks");
  const [pickDetailId, setPickDetailId] = useState<string | null>(null);
  const [picks, setPicks] = useState<AppliancePick[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const picksRef = useRef<AppliancePick[]>([]);
  const category = findApplianceCategory(categoryId) ?? APPLIANCE_CATEGORIES[0];

  useEffect(() => {
    let alive = true;
    fetchAppliancePicks()
      .then((res) => {
        if (!alive) return;
        picksRef.current = res.doc.picks;
        setPicks(res.doc.picks);
      })
      .catch((err) => {
        if (alive) setLoadError(humanError(err, "待选清单没读出来"));
      });
    return () => {
      alive = false;
    };
  }, []);

  const commit = useCallback((next: AppliancePick[]) => {
    const before = picksRef.current;
    picksRef.current = next;
    setPicks(next);
    putAppliancePicks({ picks: next }).catch((err) => {
      picksRef.current = before;
      setPicks(before);
      showToast("没保存上", humanError(err, "稍后再试"));
    });
  }, []);

  const addPick = useCallback(
    (pick: AppliancePick) => {
      commit([...picksRef.current, pick]);
    },
    [commit],
  );

  const removePick = useCallback(
    (id: string) => {
      commit(picksRef.current.filter((pick) => pick.id !== id));
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      showToast("已从待选移除");
    },
    [commit],
  );

  const updatePick = useCallback(
    (id: string, patch: Partial<AppliancePick>) => {
      commit(picksRef.current.map((pick) => (pick.id === id ? { ...pick, ...patch } : pick)));
    },
    [commit],
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const categoryPicks = useMemo(
    () => picks.filter((pick) => pick.categoryId === category.id),
    [picks, category.id],
  );

  const switchCategory = (id: string) => {
    setCategoryId(id);
    setSelectedIds([]);
    setPickDetailId(null);
  };

  const pickDetail = pickDetailId ? (picks.find((entry) => entry.id === pickDetailId) ?? null) : null;

  // 进/出详情页都回到顶部，不然停在列表滚动位置（移动端滚 .m-viewport，桌面端滚 window）
  useEffect(() => {
    if (mobile) {
      document.querySelector<HTMLElement>(".m-viewport")?.scrollTo({ top: 0 });
      return;
    }
    window.scrollTo({ top: 0 });
  }, [mobile, pickDetailId]);

  if (pickDetail) {
    const pick = pickDetail;
    return (
      <div
        className="glass m-card"
        style={{ padding: mobile ? "14px 14px 16px" : "18px 22px 20px", borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 }}
      >
        <PickDetailPage
          pick={pick}
          mobile={mobile}
          selected={selectedIds.includes(pick.id)}
          onBack={() => setPickDetailId(null)}
          onToggleSelect={() => toggleSelect(pick.id)}
          onRemove={() => {
            removePick(pick.id);
            setPickDetailId(null);
            showToast("已从待选移除");
          }}
          onUpdate={(patch) => updatePick(pick.id, patch)}
        />
      </div>
    );
  }

  return (
    <div className="glass m-card" style={{ padding: mobile ? "14px 14px 16px" : "18px 22px 20px", borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 }}>
      <CardHead
        title="🔌 家电选购"
        sub={`${APPLIANCE_CATEGORIES.length} 类 · 待选 ${picks.length} 台 · 参数对比 + AI`}
      />
      <div className="lb">先选品类</div>
      <CategoryPicker value={category.id} onChange={switchCategory} mobile={mobile} />
      <Tabs value={tab} onChange={setTab} mobile={mobile} />

      {loadError ? <ErrorNote text={loadError} /> : null}

      {tab === "picks" ? (
        <PicksPanel
          category={category}
          mobile={mobile}
          picks={categoryPicks}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onOpen={setPickDetailId}
          onAdd={addPick}
          onRemove={removePick}
          onGoCompare={() => setTab("compare")}
        />
      ) : null}

      {tab === "compare" ? (
        <ComparePanel
          mobile={mobile}
          picks={picks}
          selectedIds={selectedIds}
          onGoPicks={() => setTab("picks")}
        />
      ) : null}

      {tab === "advice" ? (
        <AdvicePanel
          category={category}
          mobile={mobile}
          picks={categoryPicks}
          onAdd={addPick}
        />
      ) : null}

      {tab === "guide" ? <GuidePanel category={category} mobile={mobile} /> : null}
    </div>
  );
}
