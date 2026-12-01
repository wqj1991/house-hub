import { useState, type CSSProperties, type ReactNode } from "react";
import {
  MATERIAL_STATUS_LABEL,
  nextMaterialStatus,
  setMaterial,
  setMaterialStatus,
  useRenovation,
  type MaterialStatus,
} from "@/lib/renovation";
import { brandPicks, choicesOf, guideOf } from "@/lib/materialGuide";

/**
 * 单项选材详情页：整页接管装修页，返回即回到列表。
 * 样式对齐「我的 → 收入」子页（IncomeMemberPage / IncomeMemberEditor）：
 * 同样的返回头、同样的 chip、同样的左右两列字段——少打字，能点就点。
 */

const STATUS_COLOR: Record<MaterialStatus, string> = {
  todo: "var(--text-dim)",
  picked: "var(--amber, #f0a04b)",
  bought: "var(--emerald, #3fbf8f)",
  skip: "var(--text-sub)",
};

const inputStyle: CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid var(--glass-border-subtle)",
  background: "var(--card-inset-bg)",
  color: "var(--text-main)",
  fontSize: 14,
  fontFamily: "inherit",
  outline: "none",
  boxSizing: "border-box",
};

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

/** 点已选中的那个就取消，省掉「清空」按钮；列表里没有的，点「＋ 自己填」直接输。 */
function Chips({
  options,
  value,
  onPick,
  placeholder = "自己填",
}: {
  options: string[];
  value: string;
  onPick: (next: string) => void;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  // 当前值不在预设里，说明是自己填的：也当作一个选中胶囊画出来（再点一下取消）。
  const custom = value !== "" && !options.includes(value);

  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onPick(next);
    setEditing(false);
    setDraft("");
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {options.map((option) => (
        <button key={option} type="button" onClick={() => onPick(option)} style={chipStyle(option === value)}>
          {option}
        </button>
      ))}
      {custom ? (
        <button type="button" onClick={() => onPick(value)} style={chipStyle(true)} title="自己填的，点一下取消">
          {value}
        </button>
      ) : null}
      {editing ? (
        <input
          autoFocus
          style={{ ...inputStyle, width: 150, padding: "5px 10px", borderRadius: 999, fontSize: 12 }}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") {
              setEditing(false);
              setDraft("");
            }
          }}
          onBlur={commit}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(custom ? value : "");
            setEditing(true);
          }}
          style={{ ...chipStyle(false), borderStyle: "dashed" }}
          title="列表里没有就自己填"
        >
          ＋ 自己填
        </button>
      )}
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="card-inset" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 18, marginTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>{title}</div>
        {sub ? <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{sub}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function MaterialDoc({
  materialKey,
  variant,
  onBack,
}: {
  materialKey: string;
  variant: "desktop" | "mobile";
  onBack: () => void;
}) {
  const plan = useRenovation();
  const material = plan.materials.find((m) => m.key === materialKey) ?? null;
  const guide = guideOf(materialKey);
  const choices = choicesOf(materialKey);

  if (!material || !guide) {
    return (
      <div className="card-inset" style={{ padding: 18 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>这项选材不在了</div>
        <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 6 }}>
          本地数据被重置过？刷新一下看看，或直接返回列表。
        </div>
        <button type="button" className="g-btn" style={{ marginTop: 14 }} onClick={onBack}>
          ‹ 返回
        </button>
      </div>
    );
  }

  /** 点选项：同一个再点一次就取消；顺手把「没定」推成「已定」，但不倒退已买。 */
  const pick = (field: "variant" | "supplier" | "spec" | "color", value: string) => {
    const next = material[field] === value ? "" : value;
    setMaterial(material.key, { [field]: next });
    if (next && material.status === "todo") setMaterialStatus(material.key, "picked");
  };

  /** 其余维度（铺法、门套、计价……）同样一点一存，一个维度只能留一个值。 */
  const pickExtra = (key: string, value: string) => {
    const next = material.picks[key] === value ? "" : value;
    const picks = { ...material.picks };
    if (next) picks[key] = next;
    else delete picks[key];
    setMaterial(material.key, { picks });
    if (next && material.status === "todo") setMaterialStatus(material.key, "picked");
  };

  const typeInfo = guide.types.find((t) => t.name === material.variant) ?? null;
  const brandOptions = Array.from(new Set(guide.brands.flatMap((b) => brandPicks(b.names))));
  const picked = [material.variant, material.spec, material.color, material.supplier].filter(Boolean);
  const extraPicked = choices.extra
    .map((dim) => ({ label: dim.label, value: material.picks[dim.key] ?? "" }))
    .filter((row) => row.value !== "");
  // 已选清单带标签逐行列出（不拼成一行）：选完要能一眼看清每一项，而不是一句省略号。
  const summaryRows: { label: string; value: string }[] = [
    { label: "类型", value: material.variant },
    { label: "厂家", value: material.supplier },
    { label: "型号", value: material.spec },
    { label: "颜色", value: choices.colors.length > 0 ? material.color : "" },
    { label: "报价", value: material.cost === null ? "" : `${material.cost} 万` },
    ...extraPicked,
  ];
  const summaryFilled = summaryRows.filter((row) => row.value !== "");
  const extraMissing = choices.extra.filter((dim) => !material.picks[dim.key]).map((dim) => dim.label);

  return (
    <>
      {variant === "mobile" ? (
        <div className="m-nav-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              type="button"
              className="m-nav-circle-btn"
              onClick={onBack}
              title="返回"
              style={{ fontSize: 18, fontWeight: 700, lineHeight: 1 }}
            >
              ‹
            </button>
            <h1 className="m-nav-title" style={{ fontSize: 20 }}>
              {material.name}
            </h1>
          </div>
          <div className="m-nav-actions" />
        </div>
      ) : (
        <div
          className="glass"
          style={{ padding: "18px 22px", borderRadius: 18, display: "flex", alignItems: "center", gap: 14 }}
        >
          <button type="button" className="g-btn" onClick={onBack} style={{ padding: "6px 12px", fontSize: 13 }}>
            ‹ 返回
          </button>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{material.name}</div>
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 4 }}>{guide.tagline}</div>
          </div>
        </div>
      )}

      <Card title="我的选择" sub={picked.length > 0 ? `已选 ${picked.length} 项` : "还什么都没选"}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>点一下就存，不用保存按钮；循环：没定 → 已定 → 已买 → 不需要</div>
          <button
            type="button"
            onClick={() => setMaterialStatus(material.key, nextMaterialStatus(material.status))}
            style={{
              padding: "4px 12px",
              borderRadius: 999,
              background: "transparent",
              fontFamily: "inherit",
              fontWeight: 700,
              fontSize: 12,
              cursor: "pointer",
              border: `1px solid ${STATUS_COLOR[material.status]}`,
              color: STATUS_COLOR[material.status],
            }}
          >
            {MATERIAL_STATUS_LABEL[material.status]}
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: variant === "desktop" ? "repeat(2, minmax(0, 1fr))" : "1fr",
            gap: 8,
            padding: "12px 14px",
            borderRadius: 12,
            background: "var(--card-inset-bg)",
            border: "1px solid var(--glass-border-subtle)",
          }}
        >
          {summaryRows.map((row) => (
            <div key={row.label} style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
              <span style={{ flex: "0 0 32px", fontSize: 11.5, color: "var(--text-dim)" }}>{row.label}</span>
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: row.value === "" ? 400 : 600,
                  color: row.value === "" ? "var(--text-dim)" : "var(--text-main)",
                  overflowWrap: "anywhere",
                  minWidth: 0,
                }}
              >
                {row.value === "" ? "还没选" : row.value}
              </span>
            </div>
          ))}
          {material.status !== "todo" && summaryFilled.length < summaryRows.length ? (
            <div style={{ fontSize: 11.5, color: "var(--amber, #f0a04b)", gridColumn: "1 / -1" }}>
              还差：
              {summaryRows
                .filter((row) => row.value === "")
                .map((row) => row.label)
                .join("、")}
            </div>
          ) : null}
          {material.status !== "todo" && extraMissing.length > 0 ? (
            <div style={{ fontSize: 11.5, color: "var(--text-dim)", gridColumn: "1 / -1" }}>
              还可以再定：
              {extraMissing.join("、")}
            </div>
          ) : null}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: variant === "desktop" ? "repeat(2, minmax(0, 1fr))" : "1fr",
            gap: 12,
          }}
        >
          <Field
            label="材料类型"
            hint={typeInfo ? `${typeInfo.price} — ${typeInfo.note}` : "不确定就先按价位选，到店再改"}
          >
            <Chips options={guide.types.map((t) => t.name)} value={material.variant} onPick={(v) => pick("variant", v)} />
          </Field>

          <Field label="厂家 / 品牌" hint="同梯队比价才有意义，跨梯队差的是溢价不是质量">
            <Chips options={brandOptions} value={material.supplier} onPick={(v) => pick("supplier", v)} />
          </Field>

          <Field label="型号 / 规格">
            <Chips options={choices.models} value={material.spec} onPick={(v) => pick("spec", v)} />
          </Field>

          {choices.colors.length > 0 ? (
            <Field label="颜色 / 色号" hint="浅色显大但显脏，有小孩优先中灰、米白、暖砂">
              <Chips options={choices.colors} value={material.color} onPick={(v) => pick("color", v)} />
            </Field>
          ) : null}

          {choices.extra.map((dim) => (
            <Field key={dim.key} label={dim.label}>
              <Chips
                options={dim.options}
                value={material.picks[dim.key] ?? ""}
                onPick={(v) => pickExtra(dim.key, v)}
              />
            </Field>
          ))}

          <Field label="整屋报价（万元）" hint="谈下来的总价，材料 + 安装；不确定就留空">
            <input
              style={inputStyle}
              inputMode="decimal"
              placeholder="例如 1.8"
              value={material.cost === null ? "" : String(material.cost)}
              onChange={(event) => {
                const value = Number(event.target.value.replace(/[^0-9.]/g, ""));
                setMaterial(material.key, { cost: Number.isFinite(value) && value > 0 ? value : null });
              }}
            />
          </Field>
        </div>
      </Card>

      <Card title="品牌梯队与价位" sub="北京 2025—2026 常见区间">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {guide.brands.map((brand) => (
            <div key={brand.tier} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                {brand.tier}
                <span style={{ fontWeight: 500, color: "var(--text-dim)", marginLeft: 8 }}>{brand.price}</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--text-sub)", lineHeight: 1.5 }}>{brand.names}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="挑选要点">
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--text-sub)", lineHeight: 1.7 }}>
          {guide.checks.map((check) => (
            <li key={check}>{check}</li>
          ))}
        </ol>
      </Card>

      <Card title="签单一定要写进合同">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "var(--text-sub)", lineHeight: 1.7 }}>
          {guide.asks.map((ask) => (
            <li key={ask}>{ask}</li>
          ))}
        </ul>
      </Card>

      <div style={{ marginTop: 12, fontSize: 11, color: "var(--text-dim)", lineHeight: 1.6 }}>
        价位是北京 2025—2026 常见区间，含材料不含安装，只用来判断报价离不离谱。
      </div>
    </>
  );
}
