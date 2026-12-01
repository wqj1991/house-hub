import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { NewProjectFloorPlanDto } from "@/lib/newhouseApi";
import { mediaUrl } from "@/lib/serverClient";

/**
 * 户型大图浮层：点「我的房子 → 房子信息」里那格「户型」，直接弹这套的户型图。
 *
 * 图优先走服务器快照（/huxing/<uid>-<n>.jpg，见 services/api/assets），
 * 服务器缺图才退房天下直链 —— 那个域名在本机常被拦，所以顺序不能反。
 *
 * 浮层用 portal 挂到 body：祖宗节点有 backdrop-filter / transform 时，
 * position:fixed 会被那个祖宗的盒子困住（浮层被裁进卡片里），portal 才能铺满视口。
 */

function PlanImage({ plan, big }: { plan: NewProjectFloorPlanDto; big?: boolean }) {
  const [stage, setStage] = useState(0);
  useEffect(() => setStage(0), [plan.image, plan.imageRemote]);

  const src = stage === 0 ? mediaUrl(plan.image) : stage === 1 ? plan.imageRemote : "";
  if (!src) {
    return <div className={big ? "pick-fp-empty is-big" : "pick-fp-empty"}>户型图没抓到</div>;
  }
  return (
    <img
      src={src}
      alt={[plan.name, plan.layout, plan.area ? plan.area + "㎡" : ""].filter(Boolean).join(" ")}
      loading="lazy"
      onError={() => setStage((now) => (now < 2 ? now + 1 : 2))}
    />
  );
}

/** 测评图：房天下给部分户型配的彩色图（房间面积 + 空间评价），源页没有就整块不出现。 */
function ReviewImage({ plan, big }: { plan: NewProjectFloorPlanDto; big?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [plan.reviewImage]);
  if (!plan.reviewImage || broken) {
    return <div className={big ? "pick-fp-empty is-big" : "pick-fp-empty"}>测评图没抓到</div>;
  }
  return (
    <img
      src={mediaUrl(plan.reviewImage)}
      alt={[plan.name, plan.layout, "户型测评图"].filter(Boolean).join(" ")}
      loading="lazy"
      onError={() => setBroken(true)}
    />
  );
}

/**
 * 户型大图浮层（受控：`start` 是打开时的第几张，关掉由父组件卸载）。
 * 父组件按 `openAt !== null` 条件渲染即可，每次打开都是新的 start。
 */
export function FloorPlanLightbox({
  plans,
  start,
  onClose,
}: {
  plans: NewProjectFloorPlanDto[];
  start: number;
  onClose: () => void;
}) {
  const total = plans.length;
  const [at, setAt] = useState(start);
  /** 浮层里看哪张：户型图 / 测评图；没测评图的户型只有一个选项 */
  const [mode, setMode] = useState<"plan" | "review">("plan");

  const step = useCallback(
    (delta: number) => {
      if (!total) return;
      setMode("plan");
      setAt((now) => (now + delta + total) % total);
    },
    [total],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  const current = plans[at];
  if (!current) return null;

  return createPortal(
    <div className="fp-viewer" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="fp-viewer-panel" onClick={(event) => event.stopPropagation()}>
        <div className="fp-viewer-bar">
          <b>
            {current.name}
            {current.layout && current.layout !== current.name ? " · " + current.layout : ""}
            {current.area ? " · 建面 " + current.area + "㎡" : ""}
          </b>
          {current.reviewImage ? (
            <div className="fp-viewer-tabs">
              <button
                type="button"
                className={mode === "plan" ? "fp-viewer-tab is-on" : "fp-viewer-tab"}
                onClick={() => setMode("plan")}
              >
                户型图
              </button>
              <button
                type="button"
                className={mode === "review" ? "fp-viewer-tab is-on" : "fp-viewer-tab"}
                onClick={() => setMode("review")}
              >
                测评图
              </button>
            </div>
          ) : null}
          <span className="fp-viewer-count">
            {at + 1}/{total}
          </span>
          {current.sourceUrl ? (
            <a className="fp-viewer-link" href={current.sourceUrl} target="_blank" rel="noreferrer">
              源页
            </a>
          ) : null}
          <button type="button" className="fp-viewer-btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="fp-viewer-stage">
          {mode === "review" ? <ReviewImage plan={current} big /> : <PlanImage plan={current} big />}
        </div>
        {total > 1 ? (
          <div className="fp-viewer-nav">
            <button type="button" className="fp-viewer-btn" onClick={() => step(-1)}>
              ← 上一张
            </button>
            <span className="fp-viewer-hint">← → 切换，Esc 关闭</span>
            <button type="button" className="fp-viewer-btn" onClick={() => step(1)}>
              下一张 →
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
