import type { CSSProperties, ReactNode } from "react";

/** 卡片头：跟 CommuteSection 里「公司地点」那排同一规格；右侧可带一个小动作按钮。 */
export function CardHead({ title, sub, action }: { title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 800 }}>{title}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        {sub ? <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>{sub}</div> : null}
        {action}
      </div>
    </div>
  );
}

/** 卡片里的说明 / 空态文字。 */
export const hintStyle: CSSProperties = { fontSize: 12.5, color: "var(--text-dim)", lineHeight: 1.6 };
