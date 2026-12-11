import { useId, useMemo, useRef, useState } from "react";
import {
  APPLIANCE_CATEGORIES,
  buildCompareRowsBySheets,
  findApplianceCategory,
  searchKey,
  type ApplianceLibraryItem,
  type ApplianceParameterSheet,
  type AppliancePick,
} from "@house/core";
import { requestApplianceParameters, searchApplianceImages } from "@/lib/applianceApi";
import { applianceImageQuery } from "@/lib/applianceImage";
import { humanError } from "@/lib/serverClient";
import { showToast } from "@/lib/toast";
import { ApplianceDialog, ConfidenceTag, ErrorNote, Field, ProductThumb, SheetView, chipStyle, inputStyle } from "./applianceUi";

/**
 * 「添加家电」弹层（图一那套）：先选品类，再选做什么——
 *  1) 查参数：输一句型号，先把参数库（数据库）翻一遍，库里没有才让 AI 查；
 *     查到就顺手入库，以后同一个型号直接命中，不再花 AI。
 *  2) PK：同时输两台型号，各自查（同样先库后 AI），并排出对比表。
 * 弹层只负责把参数弄明白并入库；要不要买、到手价多少，回「我选的家电」里填。
 */

type Mode = "single" | "pk";

interface Slot {
  query: string;
  loading: boolean;
  sheet: ApplianceParameterSheet | null;
  /** 命中参数库里的哪一条；有值就说明没调 AI */
  fromLibraryId: string | null;
  /** true = 本次 AI 新查出来、刚写进参数库；false = 直接命中库里已有的 */
  fresh: boolean;
  error: string | null;
  price: string;
  note: string;
  /** 产品图原图地址：入库时一起存，下次同型号直接带出来 */
  image: string;
}

const emptySlot = (): Slot => ({
  query: "",
  loading: false,
  sheet: null,
  fromLibraryId: null,
  fresh: false,
  error: null,
  price: "",
  note: "",
  image: "",
});

function slotName(slot: Slot): string {
  const sheet = slot.sheet;
  return (sheet?.identity.name || slot.query).trim();
}

function libraryMatches(items: ApplianceLibraryItem[], query: string) {
  const terms = query.split(/[\s,，、/]+/).map(searchKey).filter(Boolean);
  return items.filter((item) => {
    const keys = [item.brand, item.series, item.name, item.model, item.brand + item.model].map(searchKey);
    return terms.every((term) => keys.some((key) => key.includes(term)));
  });
}

function libraryResult(item: ApplianceLibraryItem): Omit<Slot, "price" | "note"> {
  return {
    query: item.name || item.model,
    loading: false,
    sheet: item.sheet,
    fromLibraryId: item.id,
    fresh: false,
    error: null,
    image: item.image,
  };
}

function ModelPicker({
  label, slot, items, onQuery, onPick, onSearch,
}: {
  label: string;
  slot: Slot;
  items: ApplianceLibraryItem[];
  onQuery: (query: string) => void;
  onPick: (item: ApplianceLibraryItem) => void;
  onSearch: () => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstOption = useRef<HTMLButtonElement>(null);
  const matches = libraryMatches(items, slot.query);
  const expanded = open && !slot.loading && !slot.sheet && matches.length > 0;

  return (
    <div
      className="appliance-model-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && expanded) {
          event.stopPropagation();
          inputRef.current?.focus();
          setOpen(false);
        }
      }}
    >
      <input
        ref={inputRef}
        aria-label={label}
        aria-controls={expanded ? listId : undefined}
        autoComplete="off"
        disabled={slot.loading}
        value={slot.query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" && expanded) {
            event.preventDefault();
            firstOption.current?.focus();
          }
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!slot.sheet && matches.length === 1) {
            onPick(matches[0]);
            setOpen(false);
          } else if (!slot.sheet && matches.length > 1) {
            setOpen(true);
            firstOption.current?.focus();
          } else {
            onSearch();
          }
        }}
        placeholder="搜索品牌、名称或型号"
        style={inputStyle}
      />
      {expanded ? (
        <div id={listId} className="appliance-model-results" role="group" aria-label="参数库匹配">
          {matches.map((item, index) => (
            <button
              key={item.id}
              ref={index === 0 ? firstOption : undefined}
              type="button"
              onClick={() => {
                onPick(item);
                inputRef.current?.focus();
                setOpen(false);
              }}
            >
              <strong>{item.name || item.model}</strong>
              {item.model && item.model !== item.name ? <small>{item.model}</small> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function toLibraryItem(categoryId: string, slot: Slot): ApplianceLibraryItem | null {
  const sheet = slot.sheet;
  const name = slotName(slot);
  if (!sheet || !name) return null;
  return {
    id: slot.fromLibraryId ?? crypto.randomUUID(),
    categoryId,
    name,
    brand: sheet.identity.brand ?? "",
    series: sheet.identity.series ?? "",
    model: sheet.identity.model ?? "",
    refPrice: sheet.refPrice ?? "",
    image: slot.image,
    source: slot.fresh ? "ai" : "manual",
    sheet,
    createdAt: new Date().toISOString(),
  };
}

function toPick(categoryId: string, slot: Slot): AppliancePick | null {
  const name = slotName(slot);
  if (!name) return null;
  const identity = slot.sheet?.identity;
  return {
    id: crypto.randomUUID(),
    categoryId,
    name,
    brand: identity?.brand ?? "",
    series: identity?.series ?? "",
    model: identity?.model ?? "",
    price: slot.price.trim(),
    targetPrice: "",
    refPrice: slot.sheet?.refPrice ?? "",
    note: slot.note.trim(),
    image: slot.image,
    source: slot.fresh ? "ai" : "manual",
    sheet: slot.sheet,
    createdAt: new Date().toISOString(),
  };
}

function PriceField({ slot, onChange }: { slot: Slot; onChange: (price: string) => void }) {
  return (
    <Field label="你的到手价" hint={slot.sheet?.refPrice ? `AI 参考价：${slot.sheet.refPrice}（仅供参考，以实际下单为准）` : "自己填实付价，写「国补后 3999」也行"}>
      <input
        value={slot.price}
        onChange={(event) => onChange(event.target.value)}
        placeholder="如 4599 元"
        style={inputStyle}
      />
    </Field>
  );
}

function ResultCard({
  slot,
  index,
}: {
  slot: Slot;
  index?: number;
}) {
  if (!slot.sheet) return null;
  return (
    <div className="card-inset" style={{ padding: "11px 13px", borderRadius: 13, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 9 }}>
        <ProductThumb src={slot.image} size={52} />
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 13.5, fontWeight: 800, flex: 1, minWidth: 0 }}>
          {index ? `${index}. ` : ""}
          {slot.sheet.identity.name || slot.query}
        </span>
        {slot.fromLibraryId ? (
          <span style={{ fontSize: 10.5, fontWeight: 700, color: "var(--accent-emerald)", border: "1px solid var(--accent-emerald)", borderRadius: 999, padding: "1px 7px" }}>
            {slot.fresh ? "AI 新查 · 已入库" : "参数库已有"}
          </span>
        ) : null}
          <ConfidenceTag value={slot.sheet.confidence} />
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px", fontSize: 11.5, color: "var(--text-sub)" }}>
        {slot.sheet.identity.brand ? (
          <span>
            品牌 <b style={{ color: "var(--text-main)" }}>{slot.sheet.identity.brand}</b>
          </span>
        ) : null}
        {slot.sheet.identity.series ? (
          <span>
            系列 <b style={{ color: "var(--text-main)" }}>{slot.sheet.identity.series}</b>
          </span>
        ) : null}
        {slot.sheet.identity.model ? (
          <span>
            型号 <b style={{ color: "var(--text-main)" }}>{slot.sheet.identity.model}</b>
          </span>
        ) : null}
      </div>
      {slot.sheet.refPrice ? (
        <div style={{ fontSize: 12, color: "var(--accent-cyan)", fontWeight: 700 }}>参考到手价 {slot.sheet.refPrice}</div>
      ) : null}
      {slot.sheet.overview ? (
        <div style={{ fontSize: 12, color: "var(--text-sub)", lineHeight: 1.6 }}>{slot.sheet.overview}</div>
      ) : null}
    </div>
  );
}

/** PK 表的列头 + 逐行对比：手机端左右滑，桌面端平铺。 */
function PkTable({ slots, mobile }: { slots: Slot[]; mobile: boolean }) {
  const rows = useMemo(() => buildCompareRowsBySheets(slots.map((slot) => slot.sheet)), [slots]);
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

  const labelWidth = mobile ? 78 : 100;
  const cellWidth = mobile ? 132 : 168;
  const gridTemplate = `${labelWidth}px repeat(${slots.length}, minmax(${cellWidth}px, 1fr))`;

  return (
    <div className="card-inset" style={{ borderRadius: 13, overflowX: "auto" }}>
      <div style={{ display: "grid", gridTemplateColumns: gridTemplate, minWidth: labelWidth + cellWidth * slots.length }}>
        <div style={{ padding: "9px 10px", borderBottom: "1px solid var(--glass-border-subtle)" }} />
        {slots.map((slot, index) => (
          <div
            key={`${index}-${slotName(slot)}`}
            style={{
              padding: "9px 10px",
              borderBottom: "1px solid var(--glass-border-subtle)",
              borderLeft: "1px solid var(--glass-border-subtle)",
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 800, lineHeight: 1.4 }}>{slotName(slot)}</span>
            <span style={{ fontSize: 11, color: "var(--accent-cyan)", fontWeight: 700 }}>
              {slot.price || slot.sheet?.refPrice || "未记价"}
            </span>
          </div>
        ))}

        {groups.map((group) => (
          <div key={group.group} style={{ display: "contents" }}>
            <div
              style={{
                gridColumn: "1 / -1",
                padding: "5px 10px",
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
                    key={`${row.name}-${index}`}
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
  );
}

export function AddApplianceDialog({
  mobile,
  initialCategoryId,
  library,
  libraryStatus,
  onClose,
  onLibraryUpsert,
  onSave,
}: {
  mobile: boolean;
  initialCategoryId?: string;
  /** 参数库现状：输型号时先在这儿搜，搜到就不再调 AI */
  library: ApplianceLibraryItem[];
  libraryStatus: "loading" | "ready" | "error";
  onClose: () => void;
  /** AI 新查出来的参数立刻入库（不等到加入我家电） */
  onLibraryUpsert: (item: ApplianceLibraryItem) => void;
  /** 加进「我选的家电」 */
  onSave: (picks: AppliancePick[]) => void;
}) {
  const [categoryId, setCategoryId] = useState(initialCategoryId ?? APPLIANCE_CATEGORIES[0]?.id ?? "fridge");
  const [mode, setMode] = useState<Mode>("single");
  const [single, setSingle] = useState<Slot>(emptySlot);
  const [a, setA] = useState<Slot>(emptySlot);
  const [b, setB] = useState<Slot>(emptySlot);
  // PK 里并发查两台，结果按本次序号落地，避免旧请求覆盖新的
  const seqRef = useRef(0);
  const category = findApplianceCategory(categoryId) ?? APPLIANCE_CATEGORIES[0];
  const categoryItems = library.filter((item) => item.categoryId === category.id);
  const canSearch = libraryStatus === "ready";
  const singleCanSearch = canSearch && !single.sheet && Boolean(searchKey(single.query)) &&
    libraryMatches(categoryItems, single.query).length === 0;

  const switchCategory = (id: string) => {
    if (id === category.id) return;
    setCategoryId(id);
    setSingle(emptySlot());
    setA(emptySlot());
    setB(emptySlot());
    seqRef.current += 1;
  };

  /** 顺手抓一张产品图：图挂了不影响参数，用户还能在详情页里换 */
  const autoImage = async (sheet: ApplianceParameterSheet): Promise<string> => {
    try {
      const q = applianceImageQuery({
        categoryId: category.id,
        name: sheet.identity.name,
        brand: sheet.identity.brand,
        series: sheet.identity.series,
        model: sheet.identity.model,
      });
      const hits = await searchApplianceImages(q, 3);
      return hits[0]?.raw ?? "";
    } catch {
      return "";
    }
  };

  /** 先翻参数库；库里有参数就直接用，没有才让 AI 查，查完立刻入库。 */
  const resolveSlot = async (slot: Slot): Promise<Omit<Slot, "price" | "note">> => {
    if (slot.sheet) return slot;
    const text = slot.query.trim();
    const matches = libraryMatches(categoryItems, text);
    if (matches.length === 1) return libraryResult(matches[0]);
    if (matches.length > 1) {
      return { ...slot, loading: false, error: "参数库有多条匹配，请从下拉列表选择型号" };
    }
    try {
      const sheet = await requestApplianceParameters({ categoryId: category.id, query: text });
      const image = await autoImage(sheet);
      const item = toLibraryItem(category.id, { ...emptySlot(), query: text, sheet, image, fresh: true });
      if (!item) return { query: text, loading: false, sheet, fromLibraryId: null, fresh: true, error: null, image };
      onLibraryUpsert(item);
      return { query: text, loading: false, sheet, fromLibraryId: item.id, fresh: true, error: null, image };
    } catch (err) {
      return {
        query: text,
        loading: false,
        sheet: null,
        fromLibraryId: null,
        fresh: false,
        error: humanError(err, "AI 没查出来，换个说法再试"),
        image: "",
      };
    }
  };

  const runSingle = async () => {
    if (single.loading || !singleCanSearch) return;
    const ticket = seqRef.current;
    setSingle((prev) => ({ ...prev, loading: true, error: null }));
    const result = await resolveSlot(single);
    if (ticket !== seqRef.current) return;
    setSingle((prev) => ({ ...prev, ...result }));
  };

  const runPk = async () => {
    if (!canSearch || a.loading || b.loading) return;
    if (!searchKey(a.query) || !searchKey(b.query)) {
      setA((prev) => ({ ...prev, error: searchKey(prev.query) ? null : "先写第一台型号" }));
      setB((prev) => ({ ...prev, error: searchKey(prev.query) ? null : "再写一台做对比" }));
      return;
    }
    const ticket = seqRef.current;
    setA((prev) => ({ ...prev, loading: true, error: null }));
    setB((prev) => ({ ...prev, loading: true, error: null }));
    const [ra, rb] = await Promise.all([resolveSlot(a), resolveSlot(b)]);
    if (ticket !== seqRef.current) return; // 有更新的请求就丢掉这次结果
    setA((prev) => ({ ...prev, ...ra }));
    setB((prev) => ({ ...prev, ...rb }));
  };

  const saveSingle = () => {
    const pick = toPick(category.id, single);
    if (!pick) {
      setSingle((prev) => ({ ...prev, error: "先查一下，或者至少写个型号，要能认出是哪台" }));
      return;
    }
    onSave([pick]);
    onClose();
    showToast(`已加入我选的家电：${pick.name}`);
  };

  const savePk = () => {
    const picks = [a, b].map((slot) => toPick(category.id, slot)).filter((pick): pick is AppliancePick => Boolean(pick));
    if (picks.length < 2) {
      showToast("两台都查出来才能一起加进来");
      return;
    }
    onSave(
      picks.map((pick, index) => ({
        ...pick,
        note: pick.note || `PK 对比第 ${index + 1} 台`,
      })),
    );
    onClose();
    showToast("两台都加进我选的家电了，已勾进对比");
  };

  const pkReady = Boolean(a.sheet && b.sheet);

  return (
    <ApplianceDialog kicker="添加家电" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>① 先选类型</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: mobile ? 120 : "none", overflowY: mobile ? "auto" : "visible" }}>
          {APPLIANCE_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => switchCategory(item.id)}
              style={{ ...chipStyle(item.id === category.id), display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <span aria-hidden="true">{item.icon}</span>
              {item.name}
            </button>
          ))}
        </div>

        <div className="card-inset" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4, padding: 4, borderRadius: 12 }}>
          {([
            { key: "single" as Mode, label: "选择家电", hint: "优先从库里选" },
            { key: "pk" as Mode, label: "PK 对比", hint: "两台对着比" },
          ]).map((item) => {
            const active = mode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setMode(item.key)}
                style={{
                  border: 0,
                  borderRadius: 10,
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
                <span style={{ fontSize: 12.5, fontWeight: 800 }}>{item.label}</span>
                <span style={{ fontSize: 10, color: active ? "var(--accent-cyan)" : "var(--text-dim)" }}>{item.hint}</span>
              </button>
            );
          })}
        </div>

        {libraryStatus === "loading" ? <span role="status">正在读取参数库…</span> : null}
        {libraryStatus === "error" ? <ErrorNote text="参数库读取失败，刷新页面后再试。" /> : null}

        {mode === "single" ? (
          <>
            <Field label={`${category.name}型号`} hint="从下拉列表选择已入库型号；没有匹配项时可以查参数。">
              <ModelPicker
                label={`${category.name}型号`}
                slot={single}
                items={categoryItems}
                onQuery={(query) => setSingle({ ...emptySlot(), query })}
                onPick={(item) => setSingle({ ...emptySlot(), ...libraryResult(item) })}
                onSearch={() => void runSingle()}
              />
              {singleCanSearch || single.loading ? (
                <button
                  type="button"
                  className="g-btn g-btn-primary appliance-model-search"
                  onClick={() => void runSingle()}
                  disabled={single.loading}
                >
                  {single.loading ? "正在查参数…" : "库里没有，查参数"}
                </button>
              ) : null}
            </Field>

            {single.error ? <ErrorNote text={single.error} /> : null}
            <ResultCard slot={single} />

            {single.sheet ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                  <PriceField slot={single} onChange={(price) => setSingle((prev) => ({ ...prev, price }))} />
                  <Field label="备注（可留空）" hint="哪家店、销售说的关键点。">
                    <input
                      value={single.note}
                      onChange={(event) => setSingle((prev) => ({ ...prev, note: event.target.value }))}
                      placeholder="如 苏宁线下，可拆门"
                      style={inputStyle}
                    />
                  </Field>
                </div>
                <SheetView sheet={single.sheet} mobile={mobile} dense />
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className="g-btn g-btn-primary" onClick={saveSingle} style={{ padding: "7px 16px", fontSize: 12.5 }}>
                    加入我选的家电
                  </button>
                  <span style={{ fontSize: 11, color: "var(--text-dim)" }}>参数已进参数库，下次同型号直接命中</span>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>② 选两台家电，库里没有的型号会先查参数</div>
            {([{ slot: a, set: setA, label: "第一台" }, { slot: b, set: setB, label: "第二台" }] as const).map(
              ({ slot, set, label }) => (
                <Field key={label} label={`${label} · ${category.name}型号`}>
                  <ModelPicker
                    label={`${label} · ${category.name}型号`}
                    slot={slot}
                    items={categoryItems}
                    onQuery={(query) => set({ ...emptySlot(), query })}
                    onPick={(item) => set({ ...emptySlot(), ...libraryResult(item) })}
                    onSearch={() => void runPk()}
                  />
                </Field>
              ),
            )}
            {a.error ? <ErrorNote text={`第一台：${a.error}`} /> : null}
            {b.error ? <ErrorNote text={`第二台：${b.error}`} /> : null}

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="g-btn g-btn-primary"
                onClick={() => void runPk()}
                disabled={!canSearch || a.loading || b.loading}
                style={{ padding: "7px 16px", fontSize: 12.5, opacity: a.loading || b.loading ? 0.6 : 1 }}
              >
                {a.loading || b.loading ? "正在读取参数…" : pkReady ? "参数已就绪" : "读取参数并对比"}
              </button>
            </div>

            {a.sheet ? <ResultCard slot={a} index={1} /> : null}
            {b.sheet ? <ResultCard slot={b} index={2} /> : null}

            {pkReady ? (
              <>
                <PkTable slots={[a, b]} mobile={mobile} />
                <div style={{ display: "grid", gridTemplateColumns: mobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
                  <PriceField slot={a} onChange={(price) => setA((prev) => ({ ...prev, price }))} />
                  <PriceField slot={b} onChange={(price) => setB((prev) => ({ ...prev, price }))} />
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" className="g-btn g-btn-primary" onClick={savePk} style={{ padding: "7px 16px", fontSize: 12.5 }}>
                    把这两台加进我选的家电
                  </button>
                  <span style={{ fontSize: 11, color: "var(--text-dim)" }}>加完自动勾进「对比」页签</span>
                </div>
              </>
            ) : null}
          </>
        )}

        <div style={{ fontSize: 10.5, color: "var(--text-dim)", lineHeight: 1.6 }}>
          参数由 AI 按公开参数页整理，型号改动、批次不同都可能有差；下单前以商品页 / 铭牌为准，安装尺寸最好现场量。
        </div>
      </div>
    </ApplianceDialog>
  );
}
