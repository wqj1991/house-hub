import { useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import { CardHead, hintStyle } from "@/components/DocCard";
import { RowChevron } from "@/components/RowChevron";
import { activeOf, useHouseState } from "@/lib/myHouseList";
import { FoyerDesignDoc } from "@/views/shared/FoyerDesignDoc";
import { MaterialDoc } from "@/views/shared/MaterialDoc";
import { choicesOf } from "@/lib/materialGuide";
import {
  MATERIAL_STATUS_LABEL,
  REGION_STATUS_LABEL,
  nextMaterialStatus,
  nextStatus,
  setMaterialStatus,
  setPricePerSqm,
  setRegion,
  setRegionStatus,
  summarize,
  useRenovation,
  type MaterialStatus,
  type RegionStatus,
  type RenovationMaterial,
  type RenovationRegion,
} from "@/lib/renovation";

/**
 * 「装修」：这套精装房每个空间要添什么、钱花到哪了。
 *
 * 精装房不按全屋工序（拆改/水电/瓦工…）评，按房间评：客厅、主卧、厨房、两个卫生间各自到哪一步。
 * 全部是本机档案（`house-hub:renovation`）——装修这事儿从来不同步，谁记是谁的。
 * 桌面和手机共用一份，只按 variant 换卡片宽度和字号。
 */

const STATUS_COLOR: Record<RegionStatus, string> = {
  todo: "var(--text-dim)",
  // 「进行中 / 已选」是当前进度，不是警告；跟其他页面的当前项一样走主强调色。
  doing: "var(--accent-cyan)",
  done: "var(--accent-emerald)",
};

const MATERIAL_STATUS_COLOR: Record<MaterialStatus, string> = {
  todo: "var(--text-dim)",
  picked: "var(--accent-cyan)",
  bought: "var(--accent-emerald)",
  skip: "var(--text-sub)",
};

function wan(value: number): string {
  return value > 0 ? `${value.toFixed(1)} 万` : "—";
}

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/** 一行小结论：只占一行高，别再用大块 KPI 卡占纵向空间。 */
function Stat({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 5, minWidth: 0 }}>
      <span style={{ fontSize: 11.5, color: "var(--text-dim)", flex: "0 0 auto" }}>{label}</span>
      <span
        className={`n${accent ? ` ${accent}` : ""}`}
        style={{ fontSize: 14.5, fontWeight: 800, overflowWrap: "anywhere" }}
      >
        {value}
      </span>
    </div>
  );
}

// 区域的状态胶囊跟选材行的状态胶囊同一种做法（细边胶囊），两处看起来才是一套东西
function StatusPill({ status }: { status: RegionStatus }) {
  return (
    <span
      style={{
        flex: "0 0 auto",
        padding: "2px 9px",
        borderRadius: 999,
        background: "transparent",
        border: `1px solid ${STATUS_COLOR[status]}`,
        color: STATUS_COLOR[status],
        fontSize: 11.5,
        fontWeight: 700,
      }}
    >
      {REGION_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * 一个空间。跟选材行同构：左边那下展开/收起（填花费、备注），右边胶囊推状态。
 * 收起时只留一行，高度和柜子那些行齐平；填过东西就把花费/备注以胶囊形式露出来，不用展开也能看。
 */
function RegionRow({
  region,
  pricePerSqm,
  onDesign,
}: {
  region: RenovationRegion;
  pricePerSqm: number;
  onDesign?: () => void;
}) {
  const shareWan = (region.area * pricePerSqm) / 10000;
  const [open, setOpen] = useState(false);

  const onCost = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value.trim();
    const n = Number(raw);
    setRegion(region.key, { cost: raw === "" || !Number.isFinite(n) || n < 0 ? null : n });
  };

  const filled = region.cost !== null || region.note !== "";

  return (
    <div className="card-inset" style={{ padding: "10px 14px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="region-head" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          title={open ? "收起" : "点一下填花费 / 备注"}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: "1 1 auto",
            minWidth: 0,
            padding: 0,
            background: "none",
            border: "none",
            color: "inherit",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 700, flex: "0 0 auto" }}>{region.name}</span>
          <span style={{ fontSize: 11.5, color: "var(--text-dim)", flex: "0 0 auto" }}>
            {region.area} ㎡ · 估 {wan(shareWan)}
          </span>
          <span style={{ fontSize: 12.5, color: "var(--text-sub)", flex: "0 0 auto", marginLeft: "auto" }}>
            {wan(region.cost ?? 0)}
          </span>
          <RowChevron />
        </button>
        <button
          type="button"
          onClick={() => setRegionStatus(region.key, nextStatus(region.status))}
          title="点一下推进状态：未动 → 进行中 → 已做"
          style={{ display: "flex", padding: 0, background: "none", border: "none", cursor: "pointer", flex: "0 0 auto" }}
        >
          <StatusPill status={region.status} />
        </button>
      </div>

      {open ? (
        <>
          {onDesign ? (
            <button
              type="button"
              onClick={onDesign}
              title="打开玄关定制柜的设计需求书（尺寸 / 板材 / 加工要求 / 报价清单）"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                width: "100%",
                padding: "8px 10px",
                borderRadius: 10,
                border: "1px dashed var(--card-inset-border, rgba(255,255,255,0.18))",
                background: "rgba(255,255,255,0.04)",
                color: "inherit",
                fontSize: 12.5,
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <span style={{ flex: "1 1 auto", minWidth: 0 }}>📐 玄关定制柜 · 设计需求书</span>
              <span style={{ fontSize: 11.5, color: "var(--text-dim)", flex: "0 0 auto" }}>给设计师 / 工厂</span>
              <RowChevron />
            </button>
          ) : null}

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="g-input-wrap" style={{ flex: "0 0 108px" }}>
              <input
                className="g-input"
                inputMode="decimal"
                placeholder="花费"
                value={region.cost === null ? "" : String(region.cost)}
                onChange={onCost}
                style={{ fontSize: 12.5 }}
              />
              <span style={{ fontSize: 11.5, color: "var(--text-dim)", paddingRight: 8 }}>万</span>
            </div>
            <input
              className="g-input"
              placeholder="买了什么 / 还差什么"
              value={region.note}
              onChange={(event) => setRegion(region.key, { note: event.target.value })}
              style={{ fontSize: 12.5, flex: "1 1 auto", minWidth: 0 }}
            />
          </div>
        </>
      ) : filled ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {region.cost === null ? null : (
            <Chip label="花费" value={wan(region.cost)} />
          )}
          {region.note === "" ? null : <Chip label="备注" value={region.note} />}
        </div>
      ) : (
        <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>还没填，点一下填花费 / 备注</div>
      )}
    </div>
  );
}

/** 一行小胶囊：跟选材行的「类型 / 厂家 / 型号」同一种样子。 */
function Chip({ label, value }: { label: string; value: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 5,
        padding: "3px 9px",
        borderRadius: 999,
        background: "var(--card-inset-bg)",
        border: "1px solid var(--glass-border-subtle)",
        fontSize: 11.5,
        maxWidth: "100%",
      }}
    >
      <span style={{ color: "var(--text-dim)", flex: "0 0 auto" }}>{label}</span>
      <span style={{ color: "var(--text-main)", fontWeight: 600, overflowWrap: "anywhere" }}>{value}</span>
    </span>
  );
}

/**
 * 把带 group 的相邻选材收成一块（地砖按房间拆的那 5 条），组内保持原顺序；
 * group 为空的就是自己一块，标题是空串。
 */
function groupMaterials(
  materials: RenovationMaterial[],
): Array<{ title: string; items: RenovationMaterial[] }> {
  const blocks: Array<{ title: string; items: RenovationMaterial[] }> = [];
  for (const material of materials) {
    const last = blocks[blocks.length - 1];
    if (material.group !== "" && last && last.title === material.group) last.items.push(material);
    else blocks.push({ title: material.group, items: [material] });
  }
  return blocks;
}

/**
 * 同组选材（地砖 → 各房间）：标题行整行可点开合，右边一排刻度显示这组定了几间。
 * 收起后只留这一行，选材多的时候不至于把卡片拉长。
 */
function MaterialGroup({
  title,
  items,
  folded,
  onToggle,
  onOpen,
}: {
  title: string;
  items: RenovationMaterial[];
  folded: boolean;
  onToggle: () => void;
  onOpen: (key: string) => void;
}) {
  const need = items.length - items.filter((item) => item.status === "skip").length;
  const done = items.filter((item) => item.status === "picked" || item.status === "bought").length;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <button
        type="button"
        className="mat-group"
        aria-expanded={!folded}
        onClick={onToggle}
        title={folded ? `展开${title}（${items.length} 项）` : `收起${title}`}
      >
        <span className="mat-group-title">{title}</span>
        <span className="mat-group-count">
          {done}/{need}
        </span>
        <span className="mat-group-ticks" aria-hidden="true">
          {items.map((item) => (
            <i
              key={item.key}
              data-done={item.status === "picked" || item.status === "bought"}
              data-skip={item.status === "skip"}
            />
          ))}
        </span>
        <span className="mat-group-chevron">
          <RowChevron />
        </span>
      </button>
      {folded ? null : (
        <div className="mat-group-body">
          {items.map((material) => (
            <MaterialRow key={material.key} material={material} onOpen={() => onOpen(material.key)} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 「区域」也当一组放进选材清单：壳子跟材料组一模一样（整行可点、刻度、展开），
 * 行里还是原来的 RegionRow（面积 / 估值 / 花费 / 备注 / 设计需求书）。
 * 单独一张卡占一整屏，跟柜子又隔得远，干脆排到柜子后面当最后一组。
 */
function RegionGroup({
  regions,
  pricePerSqm,
  folded,
  onToggle,
  onDesignFoyer,
}: {
  regions: RenovationRegion[];
  pricePerSqm: number;
  folded: boolean;
  onToggle: () => void;
  onDesignFoyer: () => void;
}) {
  const done = regions.filter((region) => region.status === "done").length;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <button
        type="button"
        className="mat-group"
        aria-expanded={!folded}
        onClick={onToggle}
        title={folded ? `展开区域（${regions.length} 间）` : "收起区域"}
      >
        <span className="mat-group-title">区域</span>
        <span className="mat-group-count">
          {done}/{regions.length}
        </span>
        <span className="mat-group-ticks" aria-hidden="true">
          {regions.map((region) => (
            <i key={region.key} data-done={region.status === "done"} data-doing={region.status === "doing"} />
          ))}
        </span>
        <span className="mat-group-chevron">
          <RowChevron />
        </span>
      </button>
      {folded ? null : (
        <div className="mat-group-body">
          {regions.map((region) => (
            <RegionRow
              key={region.key}
              region={region}
              pricePerSqm={pricePerSqm}
              onDesign={region.key === "foyer" ? onDesignFoyer : undefined}
            />
          ))}
          <div style={hintStyle}>
            花费按「万元」填，填了就计入上面的已花；备注写这间买了什么、还差什么（沙发型号、窗帘尺寸、柜子深度都行）。
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 一项整屋选材：砖、胶、门、柜这些一件管全屋，记到房间里要记十份，所以单开一层。
 * 左边那块点一下进详情页（常用类型/厂家/挑选要点，还能选类型），右边状态胶囊点一下推进。
 * 两个动作分开放，是因为「我要看看/挑挑」和「我改状态了」是两件事，别让一次点击既跳页又改数据。
 */
function MaterialRow({ material, onOpen }: { material: RenovationMaterial; onOpen: () => void }) {
  // 每一项已选都单独带标签、换行显示——之前挤成一行加省略号，选完就看不全了。
  const choices = choicesOf(material.key);
  const picks = [
    { label: "类型", value: material.variant },
    { label: "厂家", value: material.supplier },
    { label: "型号", value: material.spec },
    { label: "颜色", value: material.color },
    ...choices.extra.map((dim) => ({ label: dim.label, value: material.picks[dim.key] ?? "" })),
  ].filter((item) => item.value !== "");
  // 颜色不是每项都有（比如瓷砖胶），没有这一组就不该算「还差」。
  const needColor = choices.colors.length > 0;
  const missing: string[] = [];
  if (!material.variant) missing.push("类型");
  if (!material.supplier) missing.push("厂家");
  if (!material.spec) missing.push("型号");
  if (needColor && !material.color) missing.push("颜色");

  return (
    <div
      className="card-inset"
      style={{ padding: "10px 14px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div className="region-head" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={onOpen}
          title="点开看常用类型、推荐厂家、挑选要点"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: "1 1 auto",
            minWidth: 0,
            padding: 0,
            background: "none",
            border: "none",
            color: "inherit",
            cursor: "pointer",
            textAlign: "left",
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 700, flex: "0 0 auto" }}>{material.name}</span>
          {material.cost === null ? null : (
            <span style={{ fontSize: 12.5, color: "var(--text-sub)", flex: "0 0 auto", marginLeft: "auto" }}>
              {wan(material.cost)}
            </span>
          )}
          <RowChevron />
        </button>
        <button
          type="button"
          onClick={() => setMaterialStatus(material.key, nextMaterialStatus(material.status))}
          title="点一下推进状态：没定 → 已定 → 已买 → 不需要"
          style={{
            flex: "0 0 auto",
            padding: "2px 9px",
            borderRadius: 999,
            background: "transparent",
            border: `1px solid ${MATERIAL_STATUS_COLOR[material.status]}`,
            color: MATERIAL_STATUS_COLOR[material.status],
            fontSize: 11.5,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {MATERIAL_STATUS_LABEL[material.status]}
        </button>
      </div>

      {picks.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {picks.map((item) => (
            <Chip key={item.label} label={item.label} value={item.value} />
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
          还没选，点开挑：类型 / 厂家 / 型号{needColor ? " / 颜色" : ""}
        </div>
      )}

      {material.status === "skip" ? (
        <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>标成不需要了，不催不提醒；再点两下就转回「没定」。</div>
      ) : material.status !== "todo" && missing.length > 0 ? (
        <div style={{ fontSize: 11.5, color: "var(--accent-amber)" }}>还差：{missing.join("、")}</div>
      ) : null}
    </div>
  );
}

export function RenovationDoc({ variant }: { variant: "desktop" | "mobile" }) {
  const plan = useRenovation();
  const houses = useHouseState();
  const house = activeOf(houses);
  const [designOpen, setDesignOpen] = useState(false);
  const [matOpen, setMatOpen] = useState<string | null>(null);
  // 分组默认收起（地砖那 5 条一展开就把卡拉得很长），点开过的组名记在这；纯展示状态，不落盘
  const [openedGroups, setOpenedGroups] = useState<Record<string, boolean>>({});
  const sum = summarize(plan);
  const progress = pct(sum.done, sum.total);
  const leftWan = sum.budgetWan > 0 ? sum.budgetWan - sum.spentWan : 0;
  const biggestLeft = sum.untouched[0] ?? null;
  // 一句提示，先算好再渲染——三层嵌套三元读不动。
  const hintText = sum.current
    ? `现在在做「${sum.current.name}」，弄完点一下推成「已做」。`
    : sum.done === sum.total
      ? "十间都标成「已做」了，剩下软装迭代和家电进场。"
      : biggestLeft
        ? `都还没动：先从最大的「${biggestLeft.name}」（${biggestLeft.area} ㎡）开始排。`
        : "点「区域」那组里任意一间，把它推到「进行中」。";

  const cardStyle: CSSProperties =
    variant === "mobile"
      ? { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }
      : { padding: "18px 22px", borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 };
  const cardClass = variant === "mobile" ? "glass m-card" : "glass";

  const onPrice = (event: ChangeEvent<HTMLInputElement>) => {
    const n = Number(event.target.value.trim());
    setPricePerSqm(Number.isFinite(n) && n > 0 ? n : null);
  };

  // 点「设计需求书」整页接管，返回即回到装修页（跟「我的 → 收入与公积金」同构）
  if (designOpen) {
    return <FoyerDesignDoc variant={variant} onBack={() => setDesignOpen(false)} />;
  }

  // 点某项选材的标题整页接管，返回即回到选材清单
  if (matOpen) {
    return <MaterialDoc materialKey={matOpen} variant={variant} onBack={() => setMatOpen(null)} />;
  }

  const regionGroup = (
    <RegionGroup
      regions={plan.regions}
      pricePerSqm={plan.pricePerSqm}
      folded={openedGroups["区域"] !== true}
      onToggle={() => setOpenedGroups((prev) => ({ ...prev, 区域: !prev["区域"] }))}
      onDesignFoyer={() => setDesignOpen(true)}
    />
  );

  return (
    <>
      {variant === "mobile" ? (
        <div className="m-nav-header">
          <h1 className="m-nav-title">装修</h1>
        </div>
      ) : null}

      {/* 进度和钱合并成一张：两样都只是看结论，各占一整张卡太费纵向空间 */}
      <div className={cardClass} style={cardStyle}>
        <CardHead
          title={variant === "mobile" ? "进度与预算" : "🔨 装修"}
          sub={<>{house?.name ?? "这套房子"} · <b className="n cyan">{sum.done}</b>/{sum.total} 间已做</>}
          action={
            <span className="n cyan" style={{ fontSize: 18, fontWeight: 800 }}>
              {progress}%
            </span>
          }
        />

        <div style={{ height: 6, borderRadius: 999, background: "rgba(255,255,255,0.14)", overflow: "hidden" }}>
          <div
            style={{
              height: "100%",
              width: `${progress}%`,
              borderRadius: 999,
              background: "linear-gradient(90deg, #4bd3e3, #3fbf8f)",
              transition: "width .3s ease",
            }}
          />
        </div>

        {/* 预算按套内面积 × 单价摊，已花按各区域填的数字累加 */}
        <div
          className={variant === "mobile" ? "renovation-budget-facts" : undefined}
          style={variant === "desktop" ? { display: "flex", flexWrap: "wrap", gap: "4px 18px" } : undefined}
        >
          <Stat label="进行中" value={sum.current ? sum.current.name : "—"} accent="cyan" />
          <Stat label="套内" value={sum.innerArea > 0 ? `${sum.innerArea.toFixed(1)} ㎡` : "—"} />
          <Stat label="预算" value={wan(sum.budgetWan)} />
          <Stat label="已花" value={wan(sum.spentWan)} accent={sum.over ? "coral" : "cyan"} />
          <Stat
            label={sum.over ? "超支" : "还剩"}
            value={wan(Math.abs(leftWan))}
            accent={sum.over ? "coral" : "cyan"}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="lb" style={{ flex: "0 0 auto" }}>
            软装单价
          </span>
          <div className="g-input-wrap" style={{ flex: "0 0 118px" }}>
            <input
              className="g-input"
              inputMode="numeric"
              aria-label="软装单价（元每平方米）"
              value={String(plan.pricePerSqm)}
              onChange={onPrice}
              title="精装房主要是软装家电，1200~2500 元/㎡ 常见；只用来摊预算，不锁死"
              style={{ fontSize: 12.5 }}
            />
            <span style={{ fontSize: 11.5, color: "var(--text-dim)", paddingRight: 8, whiteSpace: "nowrap" }}>元/㎡</span>
          </div>
          <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
            {sum.innerArea > 0 ? `套内 ${sum.innerArea.toFixed(1)} ㎡ × 单价 = 预算` : "还没有区域面积"}
          </span>
        </div>

        <div style={hintStyle}>{hintText}</div>
      </div>

      {variant === "mobile" ? (
        <section className={cardClass} style={cardStyle}>
          <CardHead title="空间进度" sub={<><b className="n cyan">{sum.done}</b>/{sum.total} 间已做</>} />
          {regionGroup}
        </section>
      ) : null}

      {/* 整屋选材：砖、胶、门、柜都是「一件管全屋」，跟按房间填的钱是两个口径 */}
      <div className={cardClass} style={cardStyle}>
        <CardHead title="🧱 整体选材" sub={<><b className="n cyan">{sum.materialPicked}</b>/{sum.materialNeed} 项已定</>} />

        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px" }}>
          <Stat label="选材报价" value={wan(sum.materialWan)} accent="cyan" />
          <Stat label="已定" value={`${sum.materialPicked} 项`} accent="emerald" />
          <Stat label="还没定" value={`${sum.materialNeed - sum.materialPicked} 项`} />
          {sum.materialSkipped > 0 ? <Stat label="不需要" value={`${sum.materialSkipped} 项`} /> : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {groupMaterials(plan.materials.filter((m) => m.group !== "家电")).map((block) =>
            block.title === "" ? (
              <MaterialRow
                key={block.items[0].key}
                material={block.items[0]}
                onOpen={() => setMatOpen(block.items[0].key)}
              />
            ) : (
              <MaterialGroup
                key={block.title}
                title={block.title}
                items={block.items}
                folded={openedGroups[block.title] !== true}
                onToggle={() =>
                  setOpenedGroups((prev) => ({ ...prev, [block.title]: !prev[block.title] }))
                }
                onOpen={setMatOpen}
              />
            ),
          )}
          {variant === "desktop" ? regionGroup : null}
        </div>

        <div style={hintStyle}>
          这里填整屋谈下来的总报价（砖、胶、门、柜都是全屋一件），房间那边填过的钱别在这重复填；报价合计只是计划口径，不并进上面的「已花」。
          {variant === "desktop" ? "点「区域」那组按房间记进度和花费。" : null}
        </div>
      </div>

      {/* 电器：同一套行和状态机，但单独一张卡——建材装完就固定了，电器搬家能带走，两个数不并 */}
      <div className={cardClass} style={cardStyle}>
        <CardHead
          title="🔌 电器"
          sub={<><b className="n cyan">{sum.appliancePicked}</b>/{sum.applianceNeed} 项已定</>}
          action={
            // 选型、比价、AI 参数都在家电库里做，这里只留入口
            <button
              type="button"
              className="g-btn"
              onClick={() => {
                window.location.hash = "/appliance";
              }}
              style={{ padding: "5px 12px", fontSize: 12 }}
            >
              家电库 ›
            </button>
          }
        />

        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px" }}>
          <Stat label="电器报价" value={wan(sum.applianceWan)} accent="cyan" />
          <Stat label="已定" value={`${sum.appliancePicked} 项`} accent="emerald" />
          <Stat label="还没定" value={`${sum.applianceNeed - sum.appliancePicked} 项`} />
          {sum.applianceSkipped > 0 ? <Stat label="不需要" value={`${sum.applianceSkipped} 项`} /> : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {plan.materials
            .filter((m) => m.group === "家电")
            .map((material) => (
              <MaterialRow
                key={material.key}
                material={material}
                onOpen={() => setMatOpen(material.key)}
              />
            ))}
        </div>

        <div style={hintStyle}>
          冰箱、空调、洗碗机这些得先定型号再让水电和柜子配合，所以它们不跟建材混在一起：上面选材卡只算建材，这里的报价单独算。
        </div>
      </div>
    </>
  );
}
