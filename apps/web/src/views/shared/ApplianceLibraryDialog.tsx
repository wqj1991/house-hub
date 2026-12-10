import { useMemo, useState } from "react";
import {
  APPLIANCE_CATEGORIES,
  searchKey,
  type ApplianceLibraryItem,
} from "@house/core";
import { ApplianceDialog, ProductThumb, SheetView, chipStyle, inputStyle } from "./applianceUi";

/**
 * 「家电库」弹层 = 参数数据库的管理入口：
 * 查过的型号参数都躺在这儿（含查完没买的那几台），可以搜、看参数、加进我选的家电、删。
 * 库只放「这台机器长什么样」，到手价和备注归「我选的家电」，所以这儿不显示也不编辑价格。
 */

const ALL = "__all";

function categoryLabel(categoryId: string): string {
  return APPLIANCE_CATEGORIES.find((item) => item.id === categoryId)?.name ?? categoryId;
}

function categoryIcon(categoryId: string): string {
  return APPLIANCE_CATEGORIES.find((item) => item.id === categoryId)?.icon ?? "🔌";
}

export function ApplianceLibraryDialog({
  mobile,
  items,
  onClose,
  onAddToPicks,
  onRemove,
}: {
  mobile: boolean;
  items: ApplianceLibraryItem[];
  onClose: () => void;
  onAddToPicks: (item: ApplianceLibraryItem) => void;
  onRemove: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string>(ALL);
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.categoryId, (map.get(item.categoryId) ?? 0) + 1);
    return map;
  }, [items]);

  const visible = useMemo(() => {
    const q = searchKey(query);
    return items
      .filter((item) => categoryId === ALL || item.categoryId === categoryId)
      .filter((item) => {
        if (!q) return true;
        return [item.name, item.brand, item.series, item.model]
          .map(searchKey)
          .filter((key) => key.length >= 2)
          .some((key) => key.includes(q) || q.includes(key));
      })
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }, [items, query, categoryId]);

  const categoryIdsWithItems = APPLIANCE_CATEGORIES.filter((category) => counts.has(category.id));

  return (
    <ApplianceDialog kicker="家电库 · 参数数据库" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
        <div style={{ fontSize: 12, color: "var(--text-dim)", lineHeight: 1.6 }}>
          家电库保存型号模板。同一模板可多次加入待选，每台单独记价和写备注。共 {items.length} 条。
        </div>

        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜型号 / 品牌 / 名称"
          style={inputStyle}
        />

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" onClick={() => setCategoryId(ALL)} style={chipStyle(categoryId === ALL)}>
            全部 {items.length}
          </button>
          {categoryIdsWithItems.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => setCategoryId(category.id)}
              style={chipStyle(categoryId === category.id)}
            >
              {category.icon ? category.icon + " " : ""}
              {category.name} {counts.get(category.id)}
            </button>
          ))}
        </div>

        {!items.length ? (
          <div style={{ padding: "18px 4px", fontSize: 12.5, color: "var(--text-dim)", lineHeight: 1.7 }}>
            库还是空的。点「＋ 添加家电」输个型号，查出来的参数会自动存进这里。
          </div>
        ) : !visible.length ? (
          <div style={{ padding: "18px 4px", fontSize: 12.5, color: "var(--text-dim)" }}>这个条件下库里没有，换个型号或品类试试。</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: mobile ? "56vh" : "52vh", overflowY: "auto", paddingRight: 2 }}>
            {visible.map((item) => {
              const open = openId === item.id;
              return (
                <div
                  key={item.id}
                  style={{
                    border: "1px solid var(--glass-border-subtle)",
                    borderRadius: 12,
                    padding: "9px 11px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 7,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                    <ProductThumb src={item.image} icon={categoryIcon(item.categoryId)} size={44} radius={10} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.45 }}>{item.name}</div>
                      <div style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.6, marginTop: 2 }}>
                        {categoryLabel(item.categoryId)}
                        {item.model ? ` · ${item.model}` : ""}
                        {` · ${item.sheet.params.length} 项参数`}
                        {item.refPrice ? ` · 参考 ${item.refPrice}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="g-btn"
                      onClick={() => setOpenId(open ? null : item.id)}
                      style={{ padding: "4px 10px", fontSize: 11.5, flexShrink: 0 }}
                    >
                      {open ? "收起" : "看参数"}
                    </button>
                    <button
                      type="button"
                      className="g-btn g-btn-primary"
                      onClick={() => onAddToPicks(item)}
                      style={{ padding: "4px 10px", fontSize: 11.5, flexShrink: 0 }}
                    >
                      ＋ 加入
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(item.id)}
                      aria-label="从家电库删除"
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "var(--text-dim)",
                        cursor: "pointer",
                        fontSize: 13,
                        fontFamily: "inherit",
                        flexShrink: 0,
                        padding: "2px 4px",
                      }}
                    >
                      ✕
                    </button>
                  </div>
                  {open ? <SheetView sheet={item.sheet} mobile={mobile} dense /> : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ApplianceDialog>
  );
}
