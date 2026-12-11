import {
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CopyPlus, Download, GripVertical, Library, Plus } from "lucide-react";
import { CardHead, hintStyle } from "@/components/DocCard";
import { GlassSelect } from "@/components/GlassSelect";
import {
  APPLIANCE_CATEGORIES,
  APPLIANCE_PARAM_LEVEL_LABEL,
  APPLIANCE_PARAM_LEVEL_ORDER,
  APPLIANCE_QUOTE_PHASE_LABEL,
  APPLIANCE_QUOTE_PHASES,
  applianceQuoteSchema,
  applianceTargetGap,
  buildCompareRows,
  effectiveAppliancePrice,
  findApplianceCategory,
  libraryItemKey,
  libraryItemToPick,
  pickPriceValue,
  selectedApplianceQuote,
  sumPickPrices,
  type ApplianceAdvice,
  type ApplianceAdviceItem,
  type ApplianceCategory,
  type ApplianceLibraryItem,
  type ApplianceParamLevel,
  type ApplianceParamRow,
  type ApplianceParameterSheet,
  type AppliancePick,
  type ApplianceQuote,
  type ApplianceQuotePhase,
} from "@house/core";
import {
  fetchApplianceLibrary,
  fetchAppliancePicks,
  putApplianceLibrary,
  putAppliancePicks,
  requestApplianceAdvice,
  requestApplianceParameters,
} from "@/lib/applianceApi";
import { humanError } from "@/lib/serverClient";
import { showToast } from "@/lib/toast";
import { applianceImageQuery } from "@/lib/applianceImage";
import { createApplianceListImage } from "@/lib/applianceListImage";
import { AddApplianceDialog } from "./ApplianceAddDialog";
import { ApplianceLibraryDialog } from "./ApplianceLibraryDialog";
import {
  ApplianceDialog,
  ApplianceImageDialog,
  ConfidenceTag,
  ErrorNote,
  Field,
  ImageLightbox,
  ProductHero,
  ProductThumb,
  SheetView,
  chipStyle,
  inputStyle,
  sheetToText,
} from "./applianceUi";

/**
 * 两页签一回事：
 *  - 「我选的家电」：要买的那几台 + 自己填的到手价，是采购清单；
 *  - 「家电库」（数据库）：查过的型号参数都在这儿，查过没选中的也在，可搜可删。
 * 参数底稿在 @house/core 的 content/appliances，服务端 AI 也用同一份，避免两边口径漂移。
 */

type TabKey = "picks" | "compare" | "advice" | "guide";

const TABS: Array<{ key: TabKey; label: string; hint: string }> = [
  { key: "picks", label: "我选的家电", hint: "点开看详情" },
  { key: "compare", label: "对比", hint: "选 2 件以上" },
  { key: "advice", label: "AI 推荐", hint: "给需求，给型号" },
  { key: "guide", label: "指南", hint: "该比什么" },
];

const PRIORITIES = ["静音", "省电", "好打理", "耐用", "颜值", "小尺寸", "老人小孩友好", "预算优先"];

/** 「全部」是个伪品类：进页先看我选的家电总账，点某一个品类才收窄。 */
const ALL_CATEGORY = "__all";

const LEVEL_COLOR: Record<ApplianceParamLevel, string> = {
  gate: "var(--accent-amber)",
  core: "var(--accent-cyan)",
  plus: "var(--accent-emerald)",
  watch: "var(--text-dim)",
};

/** 「4599」→「¥4,599」；没填价就不显示。 */
function yuan(value: number): string {
  return value > 0 ? `¥${value.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}` : "待填价";
}

const LEVEL_SECTION: Record<ApplianceParamLevel, { title: string; sub: string }> = {
  gate: { title: "① 先过安装关", sub: "装不下、打不开、修不了，参数再好也淘汰" },
  core: { title: "② 再比核心性能", sub: "这些直接决定每天好不好用" },
  plus: { title: "③ 加分项", sub: "预算够再上，别为它牺牲前面两条" },
  watch: { title: "④ 长期留意", sub: "住进去两三年才会冒出来的问题" },
};

/** 选项 chip 样式在 applianceUi 里，这里只剩品类选择器本体。 */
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

function CategoryPicker({
  value,
  total,
  onChange,
  mobile,
}: {
  value: string;
  total: number;
  onChange: (id: string) => void;
  mobile: boolean;
}) {
  return (
    <div className={"appliance-categories" + (mobile ? " is-mobile" : "")} aria-label="按品类筛选">
      {[
        { id: ALL_CATEGORY, icon: "🧾", name: `全部${total ? ` ${total} 台` : ""}` },
        ...APPLIANCE_CATEGORIES.map((category) => ({ id: category.id, icon: category.icon, name: category.name })),
      ].map((category) => (
        <button
          key={category.id}
          type="button"
          onClick={() => onChange(category.id)}
          aria-pressed={category.id === value}
          style={{
            ...chipStyle(category.id === value),
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            minHeight: 44,
            fontSize: 14,
            flexShrink: 0,
            background: category.id === value ? "color-mix(in srgb, var(--accent-cyan) 16%, transparent)" : "transparent",
          }}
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
    <nav className={(mobile ? "" : "card-inset ") + "appliance-tabs"} aria-label="家电功能">
      {TABS.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            className={active ? "is-active" : undefined}
            aria-pressed={active}
          >
            <span>{tab.label}</span>
            {mobile ? null : (
              <span className="appliance-tab-hint">{tab.hint}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ *
 * 待选
 * ------------------------------------------------------------------ */

type SortKind = "pick" | "group";

function dropTarget(event: PointerEvent<HTMLButtonElement>, kind: SortKind) {
  const selector = kind === "group" ? "[data-group-id]" : "[data-pick-id]";
  const source = event.currentTarget.closest(selector);
  const target = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>(selector);
  if (!source || !target || source === target || source.parentElement !== target.parentElement) {
    return null;
  }
  const id = kind === "group" ? target.dataset.groupId : target.dataset.pickId;
  const after = Boolean(source.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
  return id ? { id, edge: after ? "after" as const : "before" as const } : null;
}

type PickDrag = { kind: SortKind; id: string; target: ReturnType<typeof dropTarget> };

function SortGrip({
  id,
  kind,
  name,
  onDrag,
  onMove,
  onStep,
}: {
  id: string;
  kind: SortKind;
  name: string;
  onDrag: (drag: PickDrag | null) => void;
  onMove: (targetId: string) => void;
  onStep: (offset: -1 | 1) => void;
}) {
  const group = kind === "group";
  return (
    <button
      type="button"
      className={group ? "appliance-sort-grip appliance-group-grip" : "appliance-sort-grip appliance-pick-grip"}
      aria-label={group ? `调整 ${name} 分组的顺序` : `调整 ${name} 的顺序`}
      aria-description={group ? "按住拖动，或用上下方向键移动分组" : "按住拖动，或用上下方向键在此品类内移动"}
      title={group ? "拖动调整分组顺序" : "拖动调整顺序"}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        onStep(event.key === "ArrowUp" ? -1 : 1);
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        onDrag({ kind, id, target: null });
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        onDrag({ kind, id, target: dropTarget(event, kind) });
      }}
      onPointerUp={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const target = dropTarget(event, kind);
        onDrag(null);
        if (target) onMove(target.id);
      }}
      onLostPointerCapture={() => onDrag(null)}
    >
      <GripVertical size={18} aria-hidden="true" />
    </button>
  );
}

function PickRow({
  pick,
  mobile,
  sortable,
  drag,
  onDrag,
  onMove,
  onStep,
  onOpen,
  onDuplicate,
  onRemove,
}: {
  pick: AppliancePick;
  mobile: boolean;
  sortable: boolean;
  drag: PickDrag | null;
  onDrag: (drag: PickDrag | null) => void;
  onMove: (targetId: string) => void;
  onStep: (offset: -1 | 1) => void;
  onOpen: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const category = findApplianceCategory(pick.categoryId);
  const quote = selectedApplianceQuote(pick);
  const priceText = effectiveAppliancePrice(pick);
  const price = pickPriceValue(priceText);
  const targetGap = applianceTargetGap(pick);
  return (
    <div
      className="appliance-pick-row"
      data-pick-id={pick.id}
      data-dragging={drag?.id === pick.id || undefined}
      data-drop-edge={drag?.target?.id === pick.id ? drag.target.edge : undefined}
    >
      {sortable ? (
        <SortGrip id={pick.id} kind="pick" name={pick.name} onDrag={onDrag} onMove={onMove} onStep={onStep} />
      ) : null}
      <button type="button" className="appliance-pick-open" onClick={onOpen}>
        {mobile ? null : <ProductThumb icon={category?.icon} size={44} />}
        <span className="appliance-pick-main">
          <span className="appliance-pick-name">{pick.name}</span>
          {[pick.brand, pick.series, pick.model].some(Boolean) ? (
            <span className="appliance-pick-meta">{[pick.brand, pick.series, pick.model].filter(Boolean).join(" · ")}</span>
          ) : null}
          {pick.note ? <span className="appliance-pick-meta">{pick.note}</span> : null}
          <span className="appliance-pick-status">
            {pick.source === "ai" ? <span>AI 推荐</span> : null}
            <span>{pick.sheet ? `${pick.sheet.params.length} 项参数` : "未补参数"}</span>
            {pick.refPrice ? <span>参考 {pick.refPrice}</span> : null}
            {quote ? <span>{quote.platform}{quote.phase ? ` · ${APPLIANCE_QUOTE_PHASE_LABEL[quote.phase]}` : ""}</span> : null}
            {pick.targetPrice ? (
              <span
                style={{
                  fontWeight: 700,
                  color: targetGap
                    ? targetGap.gap > 0 ? "var(--accent-coral)" : "var(--accent-emerald)"
                    : "var(--text-dim)",
                }}
              >
                {targetGap
                  ? targetGap.gap > 0
                    ? `距目标 +${yuan(targetGap.gap)}`
                    : targetGap.gap === 0
                      ? "已达目标"
                      : `低于目标 ${yuan(-targetGap.gap)}`
                  : `目标 ${pick.targetPrice}`}
              </span>
            ) : null}
            {price > 0 && /[^\d\s,.¥￥元]/.test(priceText) ? <span>{priceText}</span> : null}
          </span>
        </span>
        <span className={"appliance-pick-price" + (price > 0 ? "" : " is-missing")}>
          {price > 0 ? yuan(price) : priceText.trim() || "待填价"}
        </span>
        {mobile ? null : <span className="row-chevron" aria-hidden="true">›</span>}
      </button>
      <button
        type="button"
        className="appliance-pick-duplicate"
        onClick={onDuplicate}
        aria-label={`再添一份：${pick.name}`}
        title="再添一份"
      >
        {mobile ? <CopyPlus size={18} aria-hidden="true" /> : "再添一份"}
      </button>
      <button type="button" className="appliance-pick-remove" onClick={onRemove} aria-label={`从我选的家电移除：${pick.name}`}>
        移除
      </button>
    </div>
  );
}

const PICK_INFO_FIELDS = [
  { key: "name", label: "名称" },
  { key: "brand", label: "品牌" },
  { key: "series", label: "系列" },
  { key: "model", label: "型号" },
] as const;

function PickInfoEditor({
  pick,
  onSave,
  onCancel,
}: {
  pick: AppliancePick;
  onSave: (patch: Partial<AppliancePick>) => void;
  onCancel: () => void;
}) {
  const [error, setError] = useState(false);
  return (
    <form
      style={{ display: "grid", gap: 8 }}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const read = (key: string) => String(data.get(key) ?? "").trim();
        const name = read("name");
        if (!name) {
          setError(true);
          return;
        }
        onSave({
          name,
          brand: read("brand"),
          series: read("series"),
          model: read("model"),
          note: read("note"),
        });
      }}
    >
      {PICK_INFO_FIELDS.map(({ key, label }) => (
        <label key={key} style={{ display: "grid", gap: 4, fontSize: 12 }}>
          {label}
          <input
            name={key}
            defaultValue={pick[key]}
            required={key === "name"}
            style={inputStyle}
          />
        </label>
      ))}
      <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
        备注
        <textarea name="note" defaultValue={pick.note} rows={2} style={inputStyle} />
      </label>
      {error ? <ErrorNote text="请填写家电名称" /> : null}
      <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
        只修改这条家电记录，不改动参数表和家电库。
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="g-btn" onClick={onCancel}>取消</button>
        <button type="submit" className="g-btn g-btn-primary">保存基本信息</button>
      </div>
    </form>
  );
}

/** 平台报价的固定选项；老数据里的自定义平台会在编辑时临时补到列表里，不丢。 */
const QUOTE_PLATFORMS = ["京东自营", "天猫官旗", "拼多多百亿", "抖音", "线下门店"] as const;

/** datetime-local 的默认值：本地时间，不带秒。 */
function nowLocalInput(): string {
  const d = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 把 2026-12-12T00:00 显示成 12/12 00:00；老数据格式不对就原样显示。 */
function formatQuoteTime(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 用户可能只贴了 jd.com/...，补一个协议再当链接用。 */
function quoteHref(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** 场次色标：预售黄、12/12 当天蓝、返场绿，未标注走次级文字色。 */
function phaseColor(phase: ApplianceQuotePhase): string {
  if (phase === "presale") return "var(--accent-amber)";
  if (phase === "day") return "var(--accent-cyan)";
  if (phase === "return") return "var(--accent-emerald)";
  return "var(--text-sub)";
}

function PickQuotes({
  pick,
  onUpdate,
}: {
  pick: AppliancePick;
  onUpdate: (patch: Partial<AppliancePick>) => void;
}) {
  const [editor, setEditor] = useState<ApplianceQuote | "new" | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [platformDraft, setPlatformDraft] = useState<string>(QUOTE_PLATFORMS[0]);
  const [phaseDraft, setPhaseDraft] = useState<string>("");
  const quotes = pick.quotes ?? [];
  const selected = selectedApplianceQuote(pick);
  const platformOptions =
    editor !== null && editor !== "new" && editor.platform && !QUOTE_PLATFORMS.some((p) => p === editor.platform)
      ? [editor.platform, ...QUOTE_PLATFORMS]
      : [...QUOTE_PLATFORMS];

  const open = (quote: ApplianceQuote | "new") => {
    setInvalid(false);
    setEditor(quote);
    setPlatformDraft(quote === "new" ? QUOTE_PLATFORMS[0] : quote.platform);
    setPhaseDraft(quote === "new" ? "" : (quote.phase ?? ""));
  };

  return (
    <section aria-label="平台报价" style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong>平台报价</strong>
        {editor === null ? (
          <button type="button" className="g-btn" onClick={() => open("new")}>
            添加报价
          </button>
        ) : null}
      </div>
      <div style={{ fontSize: 12, color: "var(--text-sub)" }}>
        {selected ? `合计采用：${selected.platform} ${yuan(Number(selected.price))}` : "未选用报价时，合计采用手填到手价。"}
      </div>
      {quotes.map((quote) => (
        <div key={quote.id} className="card-inset" style={{ padding: 8, display: "grid", gap: 4 }}>
          <strong style={{ overflowWrap: "anywhere" }}>{quote.platform} · {yuan(Number(quote.price))}</strong>
          {quote.phase || quote.checkedAt || quote.note || quote.url ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", fontSize: 11.5, lineHeight: 1.55, color: "var(--text-sub)" }}>
              {quote.phase ? <span style={{ color: phaseColor(quote.phase), fontWeight: 700 }}>{APPLIANCE_QUOTE_PHASE_LABEL[quote.phase]}</span> : null}
              {quote.checkedAt ? <span>{formatQuoteTime(quote.checkedAt)}</span> : null}
              {quote.note ? <span style={{ overflowWrap: "anywhere" }}>{quote.note}</span> : null}
              {quote.url ? <a href={quoteHref(quote.url)} target="_blank" rel="noreferrer" style={{ color: "var(--accent-cyan)" }}>商品链接</a> : null}
            </div>
          ) : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button type="button" className="g-btn" onClick={() => onUpdate({
              selectedQuoteId: selected?.id === quote.id ? null : quote.id,
            })}>
              {selected?.id === quote.id ? "取消选用" : "选用此价"}
            </button>
            <button type="button" className="g-btn" onClick={() => open(quote)}>编辑</button>
            <button type="button" className="g-btn" onClick={() => {
              if (editor !== "new" && editor?.id === quote.id) setEditor(null);
              const remaining = quotes.filter((item) => item.id !== quote.id);
              onUpdate(selected?.id === quote.id
                ? { quotes: remaining, selectedQuoteId: null }
                : { quotes: remaining });
            }}>删除</button>
          </div>
        </div>
      ))}
      {editor ? (
        <form
          key={editor === "new" ? "new" : editor.id}
          style={{ display: "grid", gap: 8 }}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const result = applianceQuoteSchema.safeParse({
              id: editor === "new" ? crypto.randomUUID() : editor.id,
              platform: platformDraft,
              price: String(data.get("quotePrice") ?? "").trim(),
              phase: phaseDraft,
              checkedAt: String(data.get("checkedAt") ?? "").trim(),
              note: String(data.get("note") ?? "").trim(),
              url: String(data.get("url") ?? "").trim(),
            });
            if (!result.success) {
              setInvalid(true);
              return;
            }
            const quote = result.data;
            onUpdate({ quotes: editor === "new"
              ? [...quotes, quote]
              : quotes.map((item) => item.id === quote.id ? quote : item) });
            setEditor(null);
          }}
        >
          <div style={{ display: "grid", gap: 4 }}>
            <span>平台</span>
            <GlassSelect
              value={platformDraft}
              options={platformOptions.map((platform) => ({ value: platform, label: platform }))}
              onChange={setPlatformDraft}
              ariaLabel="平台"
            />
          </div>
          <label style={{ display: "grid", gap: 4 }}>
            到手价（元）
            <input name="quotePrice" inputMode="decimal" defaultValue={editor === "new" ? "" : editor.price} required style={inputStyle} />
          </label>
          <div style={{ display: "grid", gap: 4 }}>
            <span>场次</span>
            <GlassSelect
              value={phaseDraft}
              options={APPLIANCE_QUOTE_PHASES.map((phase) => ({ value: phase, label: APPLIANCE_QUOTE_PHASE_LABEL[phase] }))}
              onChange={setPhaseDraft}
              ariaLabel="场次"
            />
          </div>
          <label style={{ display: "grid", gap: 4 }}>
            记录时间
            <input
              name="checkedAt"
              type="datetime-local"
              defaultValue={editor === "new" ? nowLocalInput() : (editor.checkedAt ?? "")}
              style={inputStyle}
            />
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            券 / 条件
            <input
              name="note"
              defaultValue={editor === "new" ? "" : (editor.note ?? "")}
              placeholder="如：满 5000−400 + 国补 15% + 含安装"
              style={inputStyle}
            />
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            商品链接
            <input
              name="url"
              inputMode="url"
              defaultValue={editor === "new" ? "" : (editor.url ?? "")}
              placeholder="https://item.jd.com/…"
              style={inputStyle}
            />
          </label>
          {invalid ? <ErrorNote text="请填写平台和大于 0 的到手价，价格最多保留两位小数。" /> : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="g-btn" onClick={() => setEditor(null)}>取消</button>
            <button type="submit" className="g-btn g-btn-primary">保存报价</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function PickDetailPage({
  pick,
  mobile,
  onBack,
  onRemove,
  onUpdate,
  onChangeImage,
}: {
  pick: AppliancePick;
  mobile: boolean;
  onBack: () => void;
  onRemove: () => void;
  onUpdate: (patch: Partial<AppliancePick>) => void;
  onChangeImage: () => void;
}) {
  const [filling, setFilling] = useState(false);
  const [editingInfo, setEditingInfo] = useState(false);
  const [fullImage, setFullImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState(pick.price);
  const [refDraft, setRefDraft] = useState(pick.refPrice);
  const [targetDraft, setTargetDraft] = useState(pick.targetPrice ?? "");
  useEffect(() => {
    setPriceDraft(pick.price);
    setRefDraft(pick.refPrice);
    setTargetDraft(pick.targetPrice ?? "");
  }, [pick.price, pick.refPrice, pick.targetPrice]);
  const commitPrice = () => {
    const next = priceDraft.trim();
    if (next !== pick.price) onUpdate({ price: next });
  };
  const commitRef = () => {
    const next = refDraft.trim();
    if (next !== pick.refPrice) onUpdate({ refPrice: next });
  };
  const commitTarget = () => {
    const next = targetDraft.trim();
    if (next !== (pick.targetPrice ?? "")) onUpdate({ targetPrice: next });
  };
  const targetGap = applianceTargetGap(pick);
  const category = findApplianceCategory(pick.categoryId);

  const fill = async () => {
    if (filling || editingInfo) return;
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
            title="返回我选的家电"
            style={{ fontSize: 18, fontWeight: 700, lineHeight: 1, flex: "0 0 auto" }}
          >
            ‹
          </button>
        ) : (
          <button type="button" className="g-btn" onClick={onBack} style={{ padding: "6px 12px", fontSize: 13, flexShrink: 0 }}>
            ‹ 返回我选的家电
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: mobile ? 15.5 : 17, fontWeight: 800, lineHeight: 1.35 }}>{pick.name}</div>
          <div style={{ marginTop: 2, fontSize: 11.5, color: "var(--text-dim)" }}>
            {category ? `${category.icon} ${category.name} · ` : ""}
            {pick.source === "ai" ? "AI 推荐加入" : "手动加入"} · {pick.sheet ? `${pick.sheet.params.length} 项参数` : "还没补参数"}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <ProductHero src={pick.image} icon={category?.icon} onOpen={pick.image ? () => setFullImage(true) : undefined} />
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button type="button" className="g-btn" onClick={onChangeImage} style={{ padding: "5px 12px", fontSize: 11.5 }}>
            {pick.image ? "换一张产品图" : "去电商找张图"}
          </button>
          <span style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
            按品牌 + 型号搜的真实商品图，存一次以后都带着
          </span>
        </div>
      </div>

      <div className="card-inset" style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "var(--text-dim)" }}>基本信息</div>
          {editingInfo ? null : (
            <button type="button" className="g-btn" disabled={filling} onClick={() => setEditingInfo(true)}>
              编辑基本信息
            </button>
          )}
        </div>
        {editingInfo ? (
          <PickInfoEditor
            pick={pick}
            onCancel={() => setEditingInfo(false)}
            onSave={(patch) => {
              onUpdate(patch);
              setEditingInfo(false);
            }}
          />
        ) : PICK_INFO_FIELDS.map(({ key, label }) => (
          <div key={key} style={{ display: "flex", gap: 10, alignItems: "baseline", fontSize: 12.5, lineHeight: 1.6 }}>
            <span style={{ flex: "0 0 40px", color: "var(--text-dim)" }}>{label}</span>
            <span style={{ flex: 1, minWidth: 0, fontWeight: 700, overflowWrap: "anywhere" }}>
              {pick[key] || "未标注"}
            </span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, lineHeight: 1.6 }}>
          <span style={{ flex: "0 0 auto", color: "var(--text-dim)" }}>手填到手价</span>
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
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, lineHeight: 1.6 }}>
          <span style={{ flex: "0 0 auto", color: "var(--text-dim)" }}>目标价</span>
          <input
            value={targetDraft}
            onChange={(event) => setTargetDraft(event.target.value)}
            onBlur={commitTarget}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setTargetDraft(pick.targetPrice ?? "");
                event.currentTarget.blur();
              }
            }}
            placeholder="心理价位，如 6800"
            style={{
              flex: 1,
              minWidth: 0,
              font: "inherit",
              fontWeight: 700,
              color: "var(--text-main)",
              background: "transparent",
              border: "none",
              borderBottom: "1px dashed var(--glass-border-subtle)",
              outline: "none",
              padding: "2px 0",
            }}
          />
          {targetGap ? (
            <span
              style={{
                flex: "0 0 auto",
                fontSize: 11.5,
                fontWeight: 700,
                color: targetGap.gap > 0 ? "var(--accent-coral)" : "var(--accent-emerald)",
                whiteSpace: "nowrap",
              }}
            >
              {targetGap.gap > 0 ? `还差 ${yuan(targetGap.gap)}` : targetGap.gap === 0 ? "已达目标" : `低于目标 ${yuan(-targetGap.gap)}`}
            </span>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12.5, lineHeight: 1.6 }}>
          <span style={{ flex: "0 0 40px", color: "var(--text-dim)" }}>参考价</span>
          <input
            value={refDraft}
            onChange={(event) => setRefDraft(event.target.value)}
            onBlur={commitRef}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setRefDraft(pick.refPrice);
                event.currentTarget.blur();
              }
            }}
            placeholder="AI 给的到手价区间，可改"
            style={{
              flex: 1,
              minWidth: 0,
              font: "inherit",
              color: "var(--text-sub)",
              background: "transparent",
              border: "none",
              borderBottom: "1px dashed var(--glass-border-subtle)",
              outline: "none",
              padding: "2px 0",
            }}
          />
        </div>
        {!editingInfo && pick.note ? (
          <div style={{ marginTop: 2, fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>{pick.note}</div>
        ) : null}
      </div>

      <div className="card-inset" style={cardStyle}>
        <PickQuotes pick={pick} onUpdate={onUpdate} />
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
          disabled={filling || editingInfo}
          style={{ padding: "6px 14px", fontSize: 12, cursor: filling || editingInfo ? "not-allowed" : "pointer", opacity: filling || editingInfo ? 0.6 : 1 }}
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
          从我选的家电移除
        </button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>参数以商品页 / 铭牌为准，安装尺寸最好现场量。</div>

      {fullImage && pick.image ? (
        <ImageLightbox src={pick.image} alt={pick.name} onClose={() => setFullImage(false)} />
      ) : null}
    </div>
  );
}

function groupPicks(picks: AppliancePick[]) {
  const byCategory = new Map<string, AppliancePick[]>();
  for (const pick of picks) {
    const items = byCategory.get(pick.categoryId);
    if (items) items.push(pick);
    else byCategory.set(pick.categoryId, [pick]);
  }
  return [...byCategory].map(([id, items]) => ({
    id,
    category: findApplianceCategory(id),
    items,
    total: sumPickPrices(items),
  }));
}

function PicksPanel({
  mobile,
  picks,
  onOpen,
  onAddClick,
  onDuplicate,
  onRemove,
  onMove,
  onMoveGroup,
}: {
  mobile: boolean;
  picks: AppliancePick[];
  onOpen: (id: string) => void;
  onAddClick: () => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, targetId: string) => void;
  onMoveGroup: (id: string, targetId: string) => void;
}) {
  const [drag, setDrag] = useState<PickDrag | null>(null);
  const groups = useMemo(() => groupPicks(picks), [picks]);

  return (
    <div className="appliance-picks">
      <div className="appliance-list-caption">
        <span>{picks.length ? `${picks.length} 台 · 点开改价、补参数` : "还没定家电，先加一台"}</span>
        {picks.length ? <span>点击品类可收起，按住手柄可排序</span> : null}
      </div>

      {picks.length ? (
        <div className="appliance-groups">
          {groups.map((group, groupIndex) => (
            <div
              key={group.id}
              className="appliance-group-sort"
              data-group-id={group.id}
              data-dragging={(drag?.kind === "group" && drag.id === group.id) || undefined}
              data-drop-edge={drag?.kind === "group" && drag.target?.id === group.id ? drag.target.edge : undefined}
            >
              {groups.length > 1 ? (
                <SortGrip
                  id={group.id}
                  kind="group"
                  name={group.category?.name ?? "其他家电"}
                  onDrag={setDrag}
                  onMove={(targetId) => onMoveGroup(group.id, targetId)}
                  onStep={(offset) => {
                    const target = groups[groupIndex + offset];
                    if (target) onMoveGroup(group.id, target.id);
                  }}
                />
              ) : null}
              <details
                className={mobile ? "appliance-group glass appliance-panel" : "appliance-group"}
                open
              >
                <summary>
                  <span aria-hidden="true">{group.category?.icon ?? "🔌"}</span>
                  <span className="appliance-group-name">{group.category?.name ?? "其他家电"}</span>
                  <span className="appliance-group-count">{group.items.length} 台</span>
                  <span className="appliance-group-total">{group.total > 0 ? yuan(group.total) : ""}</span>
                  <span className="appliance-group-chevron" aria-hidden="true">›</span>
                </summary>
                {group.items.map((pick, index) => (
                  <PickRow
                    key={pick.id}
                    pick={pick}
                    mobile={mobile}
                    sortable={group.items.length > 1}
                    drag={drag?.kind === "pick" ? drag : null}
                    onDrag={setDrag}
                    onMove={(targetId) => onMove(pick.id, targetId)}
                    onStep={(offset) => {
                      const target = group.items[index + offset];
                      if (target) onMove(pick.id, target.id);
                    }}
                    onOpen={() => onOpen(pick.id)}
                    onDuplicate={() => onDuplicate(pick.id)}
                    onRemove={() => onRemove(pick.id)}
                  />
                ))}
              </details>
            </div>
          ))}
        </div>
      ) : (
        <div
          className={mobile ? "glass appliance-panel" : "card-inset"}
          style={{ padding: "18px 16px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 6 }}
        >
          <div style={{ fontSize: 13, fontWeight: 700 }}>还没选家电</div>
          <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.65 }}>
            点「＋」选品类、输型号，先翻库再问 AI；也可以去「AI 推荐」说需求，把看中的一键加进来。
          </div>
          <button type="button" className="g-btn g-btn-primary" onClick={onAddClick}>＋ 添加家电</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 对比
 * ------------------------------------------------------------------ */

function ComparePanel({
  mobile,
  picks,
  onGoPicks,
}: {
  mobile: boolean;
  /** 当前品类下已定的全部家电：不用再挑，定了什么就比什么 */
  picks: AppliancePick[];
  onGoPicks: () => void;
}) {
  const chosen = picks;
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
        <div style={{ fontSize: 13, fontWeight: 700 }}>这个品类只定了一台</div>
        <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.65 }}>
          已定的家电会直接拿来比；同一品类里再定一台（或者用「＋ 添加家电 → PK 对比」顺手比比），这里就会把参数按「分组 + 参数名」对齐，缺的留空。
        </div>
        <div>
          <button type="button" className="g-btn" onClick={onGoPicks} style={{ padding: "6px 14px", fontSize: 12 }}>
            回我选的家电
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
            这个品类已定 {chosen.length} 台 · 左右滑动看全部列
          </div>
          <button type="button" className="g-btn" onClick={onGoPicks} style={{ padding: "5px 12px", fontSize: 11.5 }}>
            回我选的家电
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
              <span style={{ fontSize: 11, color: "var(--accent-cyan)", fontWeight: 700 }}>{effectiveAppliancePrice(pick) || "未记价"}</span>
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
          这几台都还没补参数，只能比价格和备注。回「我选的家电」点开某台，按「补全参数」让 AI 填一份。
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 指南
 * ------------------------------------------------------------------ */

interface GuideKeyTerm {
  label: string;
  keywords: string[];
}

/** 每个品类在「按你选的机器看」里优先展示的几项；没列到的品类回退到参数表前 6 项。 */
const GUIDE_KEY_TERMS: Record<string, GuideKeyTerm[]> = {
  fridge: [
    { label: "总容积", keywords: ["总容积", "容量"] },
    { label: "机身尺寸", keywords: ["机身尺寸", "外形尺寸", "尺寸"] },
    { label: "散热方式", keywords: ["散热"] },
    { label: "能效 / 耗电", keywords: ["能效", "耗电"] },
    { label: "噪音", keywords: ["噪音"] },
    { label: "循环 / 风道", keywords: ["循环", "风道"] },
    { label: "冷冻能力", keywords: ["冷冻能力"] },
    { label: "90° 开门", keywords: ["开门"] },
  ],
  washer: [
    { label: "洗涤 / 烘干容量", keywords: ["容量"] },
    { label: "机身尺寸", keywords: ["机身尺寸", "尺寸"] },
    { label: "排水方式", keywords: ["排水"] },
    { label: "能效 / 水效", keywords: ["能效", "水效"] },
    { label: "噪音", keywords: ["噪音"] },
    { label: "电机 / 转速", keywords: ["电机", "转速"] },
  ],
  dryer: [
    { label: "烘干容量", keywords: ["容量"] },
    { label: "机身尺寸", keywords: ["机身尺寸", "尺寸"] },
    { label: "排水方式", keywords: ["排水"] },
    { label: "能效", keywords: ["能效"] },
    { label: "噪音", keywords: ["噪音"] },
  ],
  ac: [
    { label: "匹数 / 适用面积", keywords: ["匹数", "适用面积"] },
    { label: "能效", keywords: ["能效"] },
    { label: "噪音", keywords: ["噪音"] },
    { label: "冷媒", keywords: ["冷媒", "制冷剂"] },
    { label: "外机尺寸", keywords: ["外机"] },
    { label: "新风 / 开孔", keywords: ["新风", "开孔"] },
  ],
  hood: [
    { label: "风量", keywords: ["风量"] },
    { label: "风压", keywords: ["风压"] },
    { label: "噪音", keywords: ["噪音"] },
    { label: "烟管口径", keywords: ["管径", "烟管", "口径"] },
    { label: "安装高度", keywords: ["安装高度", "距灶"] },
  ],
  dishwasher: [
    { label: "容量", keywords: ["容量", "套"] },
    { label: "机身尺寸", keywords: ["机身尺寸", "尺寸"] },
    { label: "水效 / 能效", keywords: ["水效", "能效"] },
    { label: "噪音", keywords: ["噪音"] },
    { label: "安装 / 进水排水", keywords: ["安装", "进水", "排水"] },
  ],
  waterHeater: [
    { label: "升数 / 热水能力", keywords: ["升数", "容量", "热水"] },
    { label: "燃气 / 电", keywords: ["燃气", "电"] },
    { label: "排烟 / 安装", keywords: ["排烟", "烟道", "安装"] },
    { label: "能效", keywords: ["能效"] },
  ],
  tv: [
    { label: "尺寸", keywords: ["尺寸", "英寸"] },
    { label: "分辨率 / 刷新率", keywords: ["分辨率", "刷新率"] },
    { label: "接口", keywords: ["HDMI", "接口"] },
    { label: "安装 / 挂架", keywords: ["挂架", "安装"] },
  ],
};

function guideKeyTerms(category: ApplianceCategory): GuideKeyTerm[] {
  return GUIDE_KEY_TERMS[category.id] ?? category.params.slice(0, 6).map((param) => ({
    label: param.name,
    keywords: [param.name],
  }));
}

function normText(value: string): string {
  return value.toLowerCase().replace(/[\s（）()]/g, "");
}

function findGuideRow(rows: ApplianceParamRow[], keywords: string[]): ApplianceParamRow | undefined {
  return rows.find((row) => {
    const name = normText(row.name);
    const group = normText(row.group);
    return keywords.some((keyword) => {
      const key = normText(keyword);
      return name.includes(key) || group.includes(key);
    });
  });
}

function guideValue(rows: ApplianceParamRow[], keywords: string[]): string {
  return findGuideRow(rows, keywords)?.value.trim() ?? "";
}

function firstNumber(text: string): number {
  const match = text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

/** 从参数表里挑出真正值得提醒的冲突，不做“什么都提醒”。 */
function buildGuideCautions(categoryId: string, rows: ApplianceParamRow[]): string[] {
  const out: string[] = [];
  const add = (text: string) => {
    if (text && !out.includes(text)) out.push(text);
  };

  const efficiency = guideValue(rows, ["能效", "水效"]);
  if (efficiency && !/(一级|1级)/.test(efficiency)) {
    add(`能效 / 水效是「${efficiency}」，不是一级，长期使用成本会高一些。`);
  }

  const noise = firstNumber(guideValue(rows, ["噪音"]));
  const noiseLimit = categoryId === "hood" ? 65 : categoryId === "washer" || categoryId === "dryer" ? 52 : categoryId === "ac" ? 45 : 38;
  if (Number.isFinite(noise) && noise > noiseLimit) {
    add(`噪音 ${noise}dB，放客餐厅、开放空间或夜间使用要留意。`);
  }

  const door = guideValue(rows, ["开门"]);
  if (door && /不支持|否/.test(door)) {
    add("不支持 90° 开门，靠墙摆放时内抽屉 / 门篮可能拉不出来。");
  }

  const loop = guideValue(rows, ["循环", "风道"]);
  if (loop && /单系统|共用/.test(loop)) {
    add(`循环 / 风道是「${loop}」，冷藏冷冻可能串味，介意就选双系统 / 独立风道。`);
  }

  if (categoryId === "fridge") {
    const size = guideValue(rows, ["机身尺寸", "外形尺寸", "尺寸"]);
    const parts = size.split(/[×x*]/);
    const width = firstNumber(parts[0] ?? "");
    const depth = firstNumber(parts[1] ?? "");
    if (Number.isFinite(depth) && depth > 600) {
      add(`机身深度 ${depth}mm，标准 600mm 橱柜会凸出；嵌入要按安装图留散热缝。`);
    }
    if (Number.isFinite(width) && width > 900) {
      add(`机身宽度 ${width}mm，先量过道和开门轨迹，别只看柜内净宽。`);
    }
    const heat = guideValue(rows, ["散热"]);
    if (heat && !/底部|前置|零嵌/.test(heat)) {
      add(`散热方式是「${heat}」，嵌入前确认两侧 / 背部留缝。`);
    }
    const freeze = firstNumber(guideValue(rows, ["冷冻能力"]));
    if (Number.isFinite(freeze) && freeze < 6) {
      add(`冷冻能力 ${freeze}kg/12h，低于四口之家建议的 6kg/12h。`);
    }
    const climate = guideValue(rows, ["气候类型"]);
    if (climate && !/ST|T(?![-a-z])/i.test(climate)) {
      add(`气候类型是「${climate}」，放阳台 / 西晒厨房可能不够。`);
    }
  }

  if (categoryId === "washer" || categoryId === "dryer") {
    const type = guideValue(rows, ["类型", "洗烘", "烘干"]);
    if (categoryId === "washer" && /洗烘一体/.test(type)) {
      add("洗烘一体的烘干容量通常小于洗涤容量，连续烘干和绒毛清理要确认。");
    }
    const drain = guideValue(rows, ["排水"]);
    if (drain && /上排水/.test(drain)) {
      add("上排水需要排水泵，确认地漏位置和排水高度。");
    }
    const size = guideValue(rows, ["机身尺寸", "尺寸"]);
    const depth = firstNumber(size.split(/[×x*]/)[1] ?? "");
    if (Number.isFinite(depth) && depth > 600) {
      add(`机身深度 ${depth}mm，嵌入柜体要留管线和门体空间。`);
    }
  }

  if (categoryId === "ac") {
    const refrigerant = guideValue(rows, ["冷媒", "制冷剂"]);
    if (/R32/i.test(refrigerant)) {
      add("R32 冷媒，安装和维修要按规范抽真空，别自己动管路。");
    }
    const outdoor = guideValue(rows, ["外机"]);
    if (outdoor) {
      add(`外机尺寸 / 重量是「${outdoor}」，先量机位、百叶和检修空间。`);
    }
    const fresh = guideValue(rows, ["新风"]);
    if (fresh && /支持|有/.test(fresh)) {
      add("带新风功能，安装前确认墙上开孔位置和孔径。");
    }
  }

  if (categoryId === "hood") {
    const pressure = firstNumber(guideValue(rows, ["风压"]));
    if (Number.isFinite(pressure) && pressure < 300) {
      add(`风压 ${pressure}Pa，高楼层 / 公共烟道建议 ≥300Pa，否则容易倒灌。`);
    }
    const duct = guideValue(rows, ["管径", "烟管", "口径"]);
    if (duct && !/160|180/.test(duct)) {
      add(`烟管口径是「${duct}」，先核对墙上开孔尺寸。`);
    }
  }

  if (categoryId === "dishwasher") {
    const capacity = firstNumber(guideValue(rows, ["容量", "套"]));
    if (Number.isFinite(capacity) && capacity < 13) {
      add(`容量 ${capacity} 套，家里人多或常洗锅建议 13 套以上。`);
    }
  }

  if (categoryId === "waterHeater") {
    const gas = guideValue(rows, ["燃气"]);
    if (/燃气/.test(gas)) {
      add("燃气热水器要确认排烟孔、燃气表位置和烟道走向。");
    }
  }

  return out.slice(0, 6);
}

function PickGuide({ category, pick, mobile }: { category: ApplianceCategory; pick: AppliancePick; mobile: boolean }) {
  const quote = selectedApplianceQuote(pick);
  const priceText = effectiveAppliancePrice(pick);
  const price = pickPriceValue(priceText);
  const gap = applianceTargetGap(pick);
  const rows = pick.sheet?.params ?? [];
  const terms = guideKeyTerms(category);
  const keyRows = terms.map((term) => ({ label: term.label, row: findGuideRow(rows, term.keywords) }));
  const cautions = pick.sheet ? buildGuideCautions(category.id, rows) : [];
  const missing = keyRows.filter((item) => !item.row).length;

  return (
    <div className="card-inset" style={{ padding: 12, display: "grid", gap: 9 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, overflowWrap: "anywhere" }}>{pick.name}</div>
          <div style={{ marginTop: 2, fontSize: 11.5, color: "var(--text-dim)", overflowWrap: "anywhere" }}>
            {[pick.brand, pick.series, pick.model].filter(Boolean).join(" · ") || "未标注品牌 / 型号"}
          </div>
        </div>
        <div style={{ flex: "0 0 auto", textAlign: "right", fontSize: 12 }}>
          {price > 0 ? (
            <div style={{ color: "var(--accent-cyan)", fontWeight: 800 }}>
              {quote ? `${quote.platform} · ` : ""}{yuan(price)}
            </div>
          ) : (
            <div style={{ color: "var(--text-dim)" }}>还没填价</div>
          )}
          {gap ? (
            <div style={{ marginTop: 2, fontSize: 11.5, fontWeight: 700, color: gap.gap > 0 ? "var(--accent-coral)" : "var(--accent-emerald)" }}>
              {gap.gap > 0 ? `距目标 +${yuan(gap.gap)}` : gap.gap === 0 ? "已达目标" : `低于目标 ${yuan(-gap.gap)}`}
            </div>
          ) : null}
        </div>
      </div>

      {pick.sheet ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 6 }}>
            {keyRows.map(({ label, row }) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: 10,
                  padding: "6px 8px",
                  borderRadius: 8,
                  background: "var(--card-inset-bg)",
                }}
              >
                <span style={{ flex: "0 0 auto", fontSize: 11.5, color: "var(--text-dim)" }}>{label}</span>
                <span
                  style={{
                    minWidth: 0,
                    textAlign: "right",
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: row ? "var(--text-main)" : "var(--accent-amber)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {row?.value || "未找到"}
                </span>
              </div>
            ))}
          </div>

          {cautions.length ? (
            <div style={{ display: "grid", gap: 4 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: "var(--accent-amber)" }}>需要注意</div>
              <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                {cautions.map((item) => (
                  <li key={item} style={{ fontSize: 12, lineHeight: 1.6, color: "var(--text-main)" }}>{item}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div style={{ fontSize: 11.5, lineHeight: 1.6, color: "var(--text-dim)" }}>
              按参数看没有明显冲突，继续核对下面的品类要点。
            </div>
          )}
          {missing > 0 ? (
            <div style={{ fontSize: 11, lineHeight: 1.6, color: "var(--accent-amber)" }}>
              还有 {missing} 项关键参数没在参数表里找到，下单前让客服确认。
            </div>
          ) : null}
        </>
      ) : (
        <div style={{ fontSize: 12, lineHeight: 1.65, color: "var(--text-dim)" }}>
          这台还没补参数。先点「AI 补全参数」，指南才能按它的特点给注意项。
        </div>
      )}
    </div>
  );
}

function SelectedGuide({ category, picks, mobile }: { category: ApplianceCategory; picks: AppliancePick[]; mobile: boolean }) {
  return (
    <div className="glass m-card" style={{ padding: mobile ? 16 : "18px 20px", borderRadius: 18 }}>
      <CardHead title="🔎 按你选的机器看" sub={`${picks.length} 台`} />
      <p style={{ margin: "6px 0 10px", fontSize: 12.5, lineHeight: 1.65, color: "var(--text-sub)" }}>
        只列和你这几台参数直接相关的注意项；完整的品类要点在下面。
      </p>
      {picks.length === 0 ? (
        <div style={{ fontSize: 12.5, lineHeight: 1.7, color: "var(--text-dim)" }}>
          先在「我选的家电」里加一台，或从 AI 推荐里加进来；这里会按它的参数给出注意项。
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {picks.map((pick) => <PickGuide key={pick.id} category={category} pick={pick} mobile={mobile} />)}
        </div>
      )}
    </div>
  );
}

function GuidePanel({ category, picks, mobile }: { category: ApplianceCategory; picks: AppliancePick[]; mobile: boolean }) {
  const sections = APPLIANCE_PARAM_LEVEL_ORDER.map((level) => ({
    level,
    params: category.params.filter((param) => param.level === level),
  })).filter((section) => section.params.length > 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <SelectedGuide category={category} picks={picks} mobile={mobile} />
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
    refPrice: item.priceRange,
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
    // AI 给的只是参考价，到手价空白让用户自己填（写「4599 元」比抄区间有用）
    price: "",
    targetPrice: "",
    refPrice: item.priceRange,
    note: item.bestFor || `AI 推荐 #${item.rank}，匹配分 ${item.score}`,
    // AI 只给文字方案，不编产品图；图留给「补参数」或详情页里抓
    image: "",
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
          {added ? "已在我选的家电" : "＋ 加入我选的家电"}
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
          {added ? "已在我选的家电" : "＋ 加入我选的家电"}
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
    showToast(`已加入我选的家电：${advicePickName(item)}`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="glass m-card" style={{ padding: 18, borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        <CardHead title={`${category.icon} ${category.name} · AI 推荐排名`} sub="具体型号 · 按需求匹配 · 每条可一键入库" />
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
        <ApplianceDialog kicker="AI 推荐结果" onClose={() => setData(null)}>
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
        </ApplianceDialog>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 外壳：品类 + 四个页签 + 待选清单读写
 * ------------------------------------------------------------------ */

export function ApplianceDoc({ variant }: { variant: "desktop" | "mobile" }) {
  const mobile = variant === "mobile";
  const [categoryId, setCategoryId] = useState<string>(ALL_CATEGORY);
  const [tab, setTab] = useState<TabKey>("picks");
  const [pickDetailId, setPickDetailId] = useState<string | null>(null);
  const [picks, setPicks] = useState<AppliancePick[]>([]);
  // 参数库（数据库）：查过的型号参数都在这儿，跟「我选的家电」分开存
  const [library, setLibrary] = useState<ApplianceLibraryItem[]>([]);
  const [libraryStatus, setLibraryStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [imageForId, setImageForId] = useState<string | null>(null);
  const picksRef = useRef<AppliancePick[]>([]);
  const savedPicks = useRef<AppliancePick[]>([]);
  const pendingSave = useRef(Promise.resolve());
  const libraryRef = useRef<ApplianceLibraryItem[]>([]);
  const category = categoryId === ALL_CATEGORY ? null : (findApplianceCategory(categoryId) ?? null);

  useEffect(() => {
    let alive = true;
    fetchAppliancePicks()
      .then((res) => {
        if (!alive) return;
        picksRef.current = res.doc.picks;
        savedPicks.current = res.doc.picks;
        setPicks(res.doc.picks);
      })
      .catch((err) => {
        if (alive) setLoadError(humanError(err, "我选的家电没读出来"));
      });
    fetchApplianceLibrary()
      .then((res) => {
        if (!alive) return;
        libraryRef.current = res.doc.items;
        setLibrary(res.doc.items);
        setLibraryStatus("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setLibraryStatus("error");
        setLoadError(humanError(err, "参数库没读出来"));
      });
    return () => {
      alive = false;
    };
  }, []);

  const commit = useCallback((next: AppliancePick[], onSaved?: () => void) => {
    picksRef.current = next;
    setPicks(next);
    pendingSave.current = pendingSave.current
      .then(async () => {
        await putAppliancePicks({ picks: next });
        savedPicks.current = next;
        onSaved?.();
      })
      .catch((err) => {
        if (picksRef.current === next) {
          picksRef.current = savedPicks.current;
          setPicks(savedPicks.current);
        }
        showToast("没保存上", humanError(err, "稍后再试"));
      });
  }, []);

  const movePick = useCallback(
    (id: string, targetId: string) => {
      const current = picksRef.current;
      const source = current.find((pick) => pick.id === id);
      if (!source || id === targetId) return;

      const group = current.filter((pick) => pick.categoryId === source.categoryId);
      const from = group.indexOf(source);
      const to = group.findIndex((pick) => pick.id === targetId);
      if (to < 0) return;

      group.splice(from, 1);
      group.splice(to, 0, source);
      let index = 0;
      commit(current.map((pick) =>
        pick.categoryId === source.categoryId ? group[index++] : pick,
      ));
    },
    [commit],
  );

  const addPick = useCallback(
    (pick: AppliancePick) => {
      commit([...picksRef.current, pick]);
    },
    [commit],
  );

  const moveGroup = useCallback(
    (id: string, targetId: string) => {
      if (id === targetId) return;
      const groups = groupPicks(picksRef.current);
      const from = groups.findIndex((group) => group.id === id);
      const to = groups.findIndex((group) => group.id === targetId);
      if (from < 0 || to < 0) return;
      const [moved] = groups.splice(from, 1);
      groups.splice(to, 0, moved);
      commit(groups.flatMap((group) => group.items));
    },
    [commit],
  );

  const duplicatePick = useCallback(
    (id: string) => {
      const current = picksRef.current;
      const index = current.findIndex((pick) => pick.id === id);
      if (index < 0) return;
      const source = current[index];
      const duplicate: AppliancePick = {
        ...source,
        id: crypto.randomUUID(),
        price: "",
        quotes: undefined,
        selectedQuoteId: undefined,
        note: "",
        createdAt: new Date().toISOString(),
      };
      const next = [...current];
      next.splice(index + 1, 0, duplicate);
      commit(next, () => showToast(`已再添一份：${source.name}`));
    },
    [commit],
  );

  /** 参数库整份落盘：乐观更新 + 失败回滚，跟 picks 一个路子 */
  const commitLibrary = useCallback((next: ApplianceLibraryItem[]) => {
    const before = libraryRef.current;
    libraryRef.current = next;
    setLibrary(next);
    putApplianceLibrary({ items: next }).catch((err) => {
      libraryRef.current = before;
      setLibrary(before);
      showToast("参数库没保存上", humanError(err, "稍后再试"));
    });
  }, []);

  /** AI 新查出来的参数立刻进库；同品类同型号的旧条目换成新的 */
  const upsertLibraryItem = useCallback(
    (item: ApplianceLibraryItem) => {
      const key = libraryItemKey(item);
      commitLibrary([...libraryRef.current.filter((entry) => libraryItemKey(entry) !== key), item]);
    },
    [commitLibrary],
  );

  const removePick = useCallback(
    (id: string) => {
      commit(picksRef.current.filter((pick) => pick.id !== id));
      showToast("已从我选的家电移除");
    },
    [commit],
  );

  const updatePick = useCallback(
    (id: string, patch: Partial<AppliancePick>) => {
      commit(picksRef.current.map((pick) => (pick.id === id ? { ...pick, ...patch } : pick)));
      // 只为尚未入库的型号保存新参数，不用待选记录覆盖已有模板。
      const sheet = patch.sheet;
      if (!sheet) return;
      const target = picksRef.current.find((pick) => pick.id === id);
      if (target) {
        const key = libraryItemKey(target);
        if (libraryRef.current.some((item) => libraryItemKey(item) === key)) return;
        upsertLibraryItem({
          id: crypto.randomUUID(),
          categoryId: patch.categoryId ?? target.categoryId,
          name: patch.name ?? target.name,
          brand: sheet.identity.brand ?? target.brand,
          series: sheet.identity.series ?? target.series,
          model: sheet.identity.model ?? target.model,
          refPrice: sheet.refPrice ?? target.refPrice,
          image: patch.image ?? target.image,
          source: target.source,
          sheet,
          createdAt: target.createdAt || new Date().toISOString(),
        });
      }
    },
    [commit, upsertLibraryItem],
  );

  const categoryPicks = useMemo(
    () => (category ? picks.filter((pick) => pick.categoryId === category.id) : picks),
    [picks, category],
  );

  const switchCategory = (id: string) => {
    setCategoryId(id);
    setPickDetailId(null);
  };

  const saveFromDialog = useCallback(
    (incoming: AppliancePick[]) => {
      commit([...picksRef.current, ...incoming]);
    },
    [commit],
  );

  const pickDetail = pickDetailId ? (picks.find((entry) => entry.id === pickDetailId) ?? null) : null;
  const totalPrice = sumPickPrices(picks);
  const pricedCount = picks.filter((pick) => pickPriceValue(effectiveAppliancePrice(pick)) > 0).length;

  const exportPicks = async () => {
    if (exporting || !picks.length) return;
    setExporting(true);
    try {
      const groups = groupPicks(picks).map(({ category, items }) => ({
        name: category?.name ?? "其他家电",
        items,
      }));
      const image = await createApplianceListImage(groups);
      const url = URL.createObjectURL(image);
      const link = document.createElement("a");
      link.href = url;
      link.download = "我选的家电.png";
      document.body.append(link);
      link.click();
      link.remove();
      // The browser may start reading the URL after the click event returns.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      showToast("没导出图片", humanError(err, "稍后再试"));
    } finally {
      setExporting(false);
    }
  };
  const exportLabel = exporting ? "正在生成图片" : "导出家电清单图片";
  const exportDisabled = exporting || !picks.length;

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
          onBack={() => setPickDetailId(null)}
          onRemove={() => {
            removePick(pick.id);
            setPickDetailId(null);
            showToast("已从我选的家电移除");
          }}
          onUpdate={(patch) => updatePick(pick.id, patch)}
          onChangeImage={() => setImageForId(pick.id)}
        />
        {imageForId === pick.id ? (
          <ApplianceImageDialog
            title={pick.name}
            query={applianceImageQuery(pick)}
            current={pick.image}
            onClose={() => setImageForId(null)}
            onPick={(raw) => {
              updatePick(pick.id, { image: raw });
              setImageForId(null);
              showToast(raw ? "产品图已保存" : "已去掉这张图");
            }}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className={"appliance-doc" + (mobile ? " is-mobile" : "")}>
      {mobile ? (
        <header className="m-nav-header">
          <h1 className="m-nav-title">家电选购</h1>
          <div className="m-nav-actions">
            <button type="button" className="m-nav-circle-btn appliance-export" disabled={exportDisabled} aria-label={exportLabel} title={exportLabel} onClick={exportPicks}>
              <Download size={20} aria-hidden="true" />
            </button>
            <button type="button" className="m-nav-circle-btn" aria-label="家电库" title="家电库" onClick={() => setLibraryOpen(true)}>
              <Library size={20} aria-hidden="true" />
            </button>
            <button type="button" className="m-nav-circle-btn" aria-label="添加家电" title="添加家电" onClick={() => setAddOpen(true)}>
              <Plus size={20} aria-hidden="true" />
            </button>
          </div>
        </header>
      ) : null}
      <section className={mobile ? "appliance-card" : "glass m-card appliance-card"}>
        {mobile ? null : (
          <header className="appliance-card-head">
            <h2>我选的家电</h2>
            <div className="appliance-card-actions">
              <button type="button" className="g-btn appliance-export" disabled={exportDisabled} aria-label={exportLabel} onClick={exportPicks}>
                {exporting ? "正在生成图片" : "导出图片"}
              </button>
              <button type="button" className="g-btn" onClick={() => setLibraryOpen(true)}>家电库</button>
              <button type="button" className="g-btn g-btn-primary" onClick={() => setAddOpen(true)}>＋ 添加家电</button>
            </div>
          </header>
        )}
        <div className={mobile ? "glass appliance-panel appliance-summary" : "card-inset appliance-summary"}>
          <div>
            <span className="appliance-summary-label">已填到手价合计</span>
            <strong>{totalPrice > 0 ? yuan(totalPrice) : "¥0"}</strong>
          </div>
          <div className="appliance-summary-note">
            <span>{picks.length} 台在册 · {pricedCount} 台已定价</span>
            <span className="appliance-summary-pending">{picks.length - pricedCount} 台待填价</span>
            <span>参数 {library.length} 条在库</span>
          </div>
        </div>
        <div className={mobile ? "appliance-tools glass appliance-panel" : "appliance-tools"}>
          <Tabs value={tab} onChange={setTab} mobile={mobile} />
          <CategoryPicker value={categoryId} total={picks.length} onChange={switchCategory} mobile={mobile} />
        </div>

        {loadError ? <ErrorNote text={loadError} /> : null}

        {tab === "picks" ? (
          <PicksPanel
            key={categoryId}
            mobile={mobile}
            picks={categoryPicks}
            onOpen={setPickDetailId}
            onAddClick={() => setAddOpen(true)}
            onDuplicate={duplicatePick}
            onRemove={removePick}
            onMove={movePick}
            onMoveGroup={moveGroup}
          />
        ) : null}

        {tab === "compare" ? (
          category ? (
            <ComparePanel mobile={mobile} picks={categoryPicks} onGoPicks={() => setTab("picks")} />
          ) : (
            <NeedCategoryNote what="参数对比按品类比，先在上面点一个品类（比如冰箱）。不用再勾选，定下的都拿来比。" />
          )
        ) : null}

        {tab === "advice" ? (
          category ? (
            <AdvicePanel category={category} mobile={mobile} picks={categoryPicks} onAdd={addPick} />
          ) : (
            <NeedCategoryNote what="AI 推荐是按品类排的，先在上面点一个品类（比如冰箱）。" />
          )
        ) : null}

        {tab === "guide" ? (
          category ? <GuidePanel category={category} picks={categoryPicks} mobile={mobile} /> : <NeedCategoryNote what="选购要点按品类分，先在上面点一个品类。" />
        ) : null}

        {addOpen ? (
          <AddApplianceDialog
            mobile={mobile}
            initialCategoryId={category?.id}
            library={library}
            libraryStatus={libraryStatus}
            onClose={() => setAddOpen(false)}
            onLibraryUpsert={upsertLibraryItem}
            onSave={(incoming) => {
              saveFromDialog(incoming);
              setAddOpen(false);
            }}
          />
        ) : null}

        {libraryOpen ? (
          <ApplianceLibraryDialog
            mobile={mobile}
            items={library}
            onClose={() => setLibraryOpen(false)}
            onAddToPicks={(item) => {
              const pick = libraryItemToPick(item);
              saveFromDialog([pick]);
              showToast(`已加入我选的家电：${pick.name}`);
            }}
            onRemove={(id) => {
              commitLibrary(libraryRef.current.filter((item) => item.id !== id));
              showToast("已从家电库删除");
            }}
          />
        ) : null}
      </section>
    </div>
  );
}

function NeedCategoryNote({ what }: { what: string }) {
  return (
    <div className="card-inset" style={{ padding: "16px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>先选一个品类</div>
      <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.65 }}>{what}</div>
    </div>
  );
}
