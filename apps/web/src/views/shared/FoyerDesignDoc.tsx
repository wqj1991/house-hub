import { useCallback, useEffect, useId, useState } from "react";
import { fetchFoyerDesign, putFoyerDesign } from "@/lib/foyerDesignApi";
import {
  defaultFoyerDesign,
  deriveFoyer,
  num,
  yuan,
  type FoyerCabinet,
  type FoyerDesign,
  type FoyerItem,
  type FoyerSite,
  type FoyerSpec,
} from "@/lib/foyerDesign";

/**
 * 玄关定制柜 · 设计需求书。
 * 装修页「玄关」那一行点进来，整页接管（跟「我的 → 收入与公积金」同一套进入方式）：
 * 现场尺寸、柜体规格、板材条款、采购清单都在这里改，保存进服务端数据库，
 * 打印 / 存 PDF 之后可以直接发给设计师或工厂。
 */

const HANDLE_LABEL: Record<FoyerCabinet["handle"], string> = {
  groove: "拉槽（推荐，窄通道不磕碰）",
  push: "反弹器",
  bar: "明装把手",
};

/** 服务端存的是 UTC ISO，顶栏按本机时区显示成 MM-DD HH:mm。 */
function stamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Field({
  label,
  unit,
  value,
  onChange,
  hint,
}: {
  label: string;
  unit?: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  return (
    <label className="fds-field">
      <span className="fds-field-lb">{label}</span>
      <span className="fds-field-in">
        <input
          inputMode="numeric"
          value={String(value)}
          onChange={(e) => onChange(num(e.target.value))}
          aria-label={label}
        />
        {unit ? <i>{unit}</i> : null}
      </span>
      {hint ? <span className="fds-field-hint">{hint}</span> : null}
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
  area,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  area?: boolean;
}) {
  const id = useId();
  const change = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value);
  return (
    <div className={area ? "fds-field fds-field-wide" : "fds-field"}>
      <label className="fds-field-lb" htmlFor={id}>
        {label}
      </label>
      {area ? (
        <textarea id={id} rows={3} value={value} onChange={change} />
      ) : (
        <input id={id} value={value} onChange={change} />
      )}
    </div>
  );
}

export function FoyerDesignDoc({
  variant,
  onBack,
}: {
  variant: "desktop" | "mobile";
  onBack: () => void;
}) {
  const [doc, setDoc] = useState<FoyerDesign>(() => defaultFoyerDesign());
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let alive = true;
    setMsg("");
    fetchFoyerDesign()
      .then((r) => {
        if (!alive) {
          return;
        }
        setDoc(r.doc);
        setSavedAt(r.updatedAt);
        setDirty(false);
      })
      .catch((e: unknown) => {
        if (alive) setMsg(`读取失败：${e instanceof Error ? e.message : String(e)}`);
      });
    return () => {
      alive = false;
    };
  }, []);

  const setSite = <K extends keyof FoyerSite>(key: K, v: FoyerSite[K]) => {
    setDoc((d) => ({ ...d, site: { ...d.site, [key]: v } }));
    setDirty(true);
  };
  const setCabinet = <K extends keyof FoyerCabinet>(key: K, v: FoyerCabinet[K]) => {
    setDoc((d) => ({ ...d, cabinet: { ...d.cabinet, [key]: v } }));
    setDirty(true);
  };
  const setSpec = <K extends keyof FoyerSpec>(key: K, v: FoyerSpec[K]) => {
    setDoc((d) => ({ ...d, spec: { ...d.spec, [key]: v } }));
    setDirty(true);
  };
  const setItem = (key: string, patch: Partial<FoyerItem>) => {
    setDoc((d) => ({ ...d, items: d.items.map((it) => (it.key === key ? { ...it, ...patch } : it)) }));
    setDirty(true);
  };

  const save = useCallback(async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await putFoyerDesign(doc);
      setDoc(r.doc);
      setSavedAt(r.updatedAt);
      setDirty(false);
      setMsg("");
    } catch (e: unknown) {
      setMsg(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }, [doc]);

  const { site, cabinet, spec, items } = doc;
  const d = deriveFoyer(doc);
  const foyerArea = ((site.widthMm * site.lengthMm) / 1_000_000).toFixed(1);
  const bays = cabinet.midPanelCount + 1;
  let state = "";
  if (busy) {
    state = "保存中…";
  } else if (dirty) {
    state = "有改动未保存";
  } else if (savedAt) {
    state = `已保存 ${stamp(savedAt)}`;
  }
  if (msg) {
    state = state ? `${state} · ${msg}` : msg;
  }

  return (
    <div className="fds-doc">
      {variant === "mobile" ? (
        <div className="m-nav-header">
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
            玄关需求书
          </h1>
          <div className="m-nav-actions">
            <button
              type="button"
              className="g-btn"
              onClick={save}
              disabled={busy || !dirty}
              style={{ padding: "6px 10px", fontSize: 12 }}
            >
              保存
            </button>
            <button
              type="button"
              className="g-btn"
              onClick={() => window.print()}
              style={{ padding: "6px 10px", fontSize: 12 }}
            >
              打印
            </button>
          </div>
        </div>
      ) : null}

      <div className="glass fds-head-card">
        <div className="fds-head-bar">
          {variant === "desktop" ? (
            <button
              type="button"
              className="g-btn"
              onClick={onBack}
              style={{ padding: "6px 12px", fontSize: 13 }}
            >
              ‹ 返回「装修」
            </button>
          ) : null}
          <span className="fds-bar-state">{state}</span>
          {variant === "desktop" ? (
            <>
              <button type="button" className="g-btn" onClick={save} disabled={busy || !dirty}>
                保存
              </button>
              <button type="button" className="g-btn" onClick={() => window.print()}>
                打印 / 存 PDF
              </button>
            </>
          ) : null}
        </div>
        <header className="fds-head">
            <h1>{doc.title} · 设计需求书</h1>
            <p>给设计师 / 工厂看的施工口径，尺寸全部实测，单位毫米。报价请按文末口径逐项报。</p>
            <ul className="fds-meta">
              <li>户型：建面 114 ㎡ / 套内 80.3 ㎡</li>
              <li>
                玄关 {site.widthMm} × {site.lengthMm} mm（{foyerArea} ㎡），无窗
              </li>
              <li>精装交付：不砸墙、不改门洞、不动地暖</li>
            </ul>
          </header>
        </div>

          <section className="glass fds-sec">
            <h2>平面图 · 柜体位置（俯视）· 南北两侧都做</h2>
            <p className="fds-hint">
              按户型图 1:1 量算：玄关 1950（净宽）× 4000（进深），入户门 800 开在西侧长边中段（距北端 1691、距南端 1509），门两侧各有一段实墙可用。
              <b>北柜 1600×600</b>（门北侧，距门 91，同一排柜、柜门朝东面向走廊）：北段 800 为正常衣柜（挂长衣 + 短衣双层 + 顶柜），南段 800（靠门那一扇门内）为鞋柜（斜插层、底部留空 200）；
              <b>南柜 1450×350</b>（门南侧，距门 59，贴南端），内部分区待定。通行净宽：北柜段 1350、南柜段 1600。墙厚为画法示意，不作尺寸。
            </p>
            <img className="fds-render fds-plan" src="/render/foyer-plan.svg" alt="玄关平面图 · 柜体位置与尺寸（俯视）" />
          </section>

          <section className="glass fds-sec">
            <h2>效果图 · 北柜（现代简约，示意）</h2>
            <p className="fds-hint">
              按现场实测尺寸 1:1 出的北柜正面示意（同一排柜 1600 长 × 600 深 × 2400 高，柜门朝东）：北段 800 衣柜、南段 800 鞋柜（门开启示意，可见斜插鞋格与底部留空）；南柜效果图待内部分区定稿后再出。颜色与纹理以最终板材样品为准，照片级渲染图后续由设计师出。
            </p>
            <img className="fds-render" src="/render/foyer-elevation.svg" alt="玄关定制柜 · 现代简约效果图（正面示意）" />
          </section>

          <section className="glass fds-sec">
            <h2>一、现场条件</h2>
            <div className="fds-grid">
              <Field label="玄关净宽" unit="mm" value={site.widthMm} onChange={(v) => setSite("widthMm", v)} />
              <Field label="玄关净长" unit="mm" value={site.lengthMm} onChange={(v) => setSite("lengthMm", v)} />
              <Field label="可做柜净高" unit="mm" value={site.ceilingMm} onChange={(v) => setSite("ceilingMm", v)} />
              <Field label="入户门净宽" unit="mm" value={site.doorWidthMm} onChange={(v) => setSite("doorWidthMm", v)} />
              <Field
                label="门洞到玄关尽头"
                unit="mm"
                value={site.doorToTailMm}
                onChange={(v) => setSite("doorToTailMm", v)}
              />
              <Field label="柜位墙可用长" unit="mm" value={site.cabinetWallMm} onChange={(v) => setSite("cabinetWallMm", v)} />
              <Field label="两端预留墙缝" unit="mm" value={site.wallGapMm} onChange={(v) => setSite("wallGapMm", v)} />
            </div>
            <TextField label="现场说明" value={site.note} onChange={(v) => setSite("note", v)} area />
          </section>

          <section className="glass fds-sec">
            <h2>二、柜体规格</h2>
            <div className="fds-grid">
              <Field label="柜体外宽" unit="mm" value={cabinet.widthMm} onChange={(v) => setCabinet("widthMm", v)} />
              <Field label="柜体高度" unit="mm" value={cabinet.heightMm} onChange={(v) => setCabinet("heightMm", v)} />
              <Field label="外深（含门背板）" unit="mm" value={cabinet.depthMm} onChange={(v) => setCabinet("depthMm", v)} />
              <Field label="柜体板厚" unit="mm" value={cabinet.panelMm} onChange={(v) => setCabinet("panelMm", v)} />
              <Field label="门板厚" unit="mm" value={cabinet.doorMm} onChange={(v) => setCabinet("doorMm", v)} />
              <Field label="背板厚" unit="mm" value={cabinet.backMm} onChange={(v) => setCabinet("backMm", v)} />
              <Field
                label="层板孔位步距"
                unit="mm"
                value={cabinet.shelfPitchMm}
                onChange={(v) => setCabinet("shelfPitchMm", v)}
                hint={`净空 ${cabinet.shelfPitchMm - cabinet.panelMm} + 板 ${cabinet.panelMm}`}
              />
              <Field label="底部下层镂空" unit="mm" value={cabinet.toeBottomMm} onChange={(v) => setCabinet("toeBottomMm", v)} hint="户外鞋 / 短靴" />
              <Field label="底部上层镂空" unit="mm" value={cabinet.toeTopMm} onChange={(v) => setCabinet("toeTopMm", v)} hint="居家拖鞋" />
              <Field label="中间开放格高" unit="mm" value={cabinet.nicheMm} onChange={(v) => setCabinet("nicheMm", v)} />
              <Field label="抽屉数量" unit="个" value={cabinet.drawerCount} onChange={(v) => setCabinet("drawerCount", v)} />
              <Field label="抽屉面板高" unit="mm" value={cabinet.drawerHeightMm} onChange={(v) => setCabinet("drawerHeightMm", v)} />
              <Field label="抽屉内深" unit="mm" value={cabinet.drawerDepthMm} onChange={(v) => setCabinet("drawerDepthMm", v)} />
              <Field
                label="中立板数量"
                unit="块"
                value={cabinet.midPanelCount}
                onChange={(v) => setCabinet("midPanelCount", v)}
                hint={`${bays} 格，每格内宽 ${d.bayWidthMm} mm`}
              />
            </div>
            <div className="fds-row">
              <label className="fds-check">
                <input
                  type="checkbox"
                  checked={cabinet.straightener}
                  onChange={(e) => setCabinet("straightener", e.target.checked)}
                />
                平开门加拉直器
              </label>
              <label className="fds-field fds-field-slim">
                <span className="fds-field-lb">把手做法</span>
                <select
                  value={cabinet.handle}
                  onChange={(e) => setCabinet("handle", e.target.value as FoyerCabinet["handle"])}
                  aria-label="把手做法"
                >
                  {Object.entries(HANDLE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <TextField label="内部分区说明" value={cabinet.structure} onChange={(v) => setCabinet("structure", v)} area />
          </section>

          <section className="glass fds-sec">
            <h2>三、板材 · 封边 · 五金 · 灯</h2>
            <div className="fds-col">
              <TextField label="柜体板材" value={spec.body} onChange={(v) => setSpec("body", v)} />
              <TextField label="门板" value={spec.door} onChange={(v) => setSpec("door", v)} />
              <TextField label="背板" value={spec.back} onChange={(v) => setSpec("back", v)} />
              <TextField label="封边" value={spec.edge} onChange={(v) => setSpec("edge", v)} />
              <TextField label="环保等级" value={spec.grade} onChange={(v) => setSpec("grade", v)} />
              <TextField label="板材品牌" value={spec.brand} onChange={(v) => setSpec("brand", v)} />
              <TextField label="五金" value={spec.hardware} onChange={(v) => setSpec("hardware", v)} />
              <TextField label="灯" value={spec.lamp} onChange={(v) => setSpec("lamp", v)} />
              <TextField label="安装要求" value={spec.installNote} onChange={(v) => setSpec("installNote", v)} area />
            </div>
          </section>

          <section className="glass fds-sec">
            <h2>四、加工与安装要求（逐条确认）</h2>
            <ol className="fds-req">
              <li>
                外深 {cabinet.depthMm} mm = 门板 {cabinet.doorMm} + 背板 {cabinet.backMm} + 净深 {d.netDepthMm}；靠墙留缝 ≤{" "}
                {site.wallGapMm} mm，可用净深 {d.clearDepthMm} mm，鞋盒竖放不顶门。
              </li>
              <li>
                层板孔位按 {cabinet.shelfPitchMm} mm 步距打满（净空 {cabinet.shelfPitchMm - cabinet.panelMm} + 板{" "}
                {cabinet.panelMm}），全部活动层板，不接受固定层板。
              </li>
              <li>
                底部双层镂空 {cabinet.toeBottomMm} + {cabinet.toeTopMm} mm，该段无门无底板，直接落地。
              </li>
              <li>
                {cabinet.midPanelCount} 块 {cabinet.panelMm} mm 中立板切成 {bays} 格，每格内宽 {d.bayWidthMm} mm ——{" "}
                {cabinet.panelMm} mm 层板单跨不得超 800 mm。
              </li>
              <li>
                抽屉 {cabinet.drawerCount} 个，面板高 {cabinet.drawerHeightMm} mm、内深 {cabinet.drawerDepthMm} mm，三节轨带阻尼，承重 ≥ 25 kg。
              </li>
              <li>
                {cabinet.straightener
                  ? `柜高 ${cabinet.heightMm} mm 的平开门每扇加装拉直器；若做分段，按上 400 mm 翻门 + 下 2000 mm 平开。`
                  : "门板按 2 m 以内分段，超过部分改翻门处理。"}
              </li>
              <li>把手做法：{HANDLE_LABEL[cabinet.handle]}。通道净宽只有 {site.widthMm - cabinet.depthMm} mm，明装把手会磕碰勾衣。</li>
              <li>
                背板 {cabinet.backMm} mm 开槽嵌入，柜背加 ≥ 2 根背拉条抗扭，安装后对角线误差 ≤ 2 mm。
              </li>
              <li>柜体两端与墙面、踢脚线、门套之间用同色盖板收口，不留黑缝、不打玻璃胶凑合。</li>
              <li>所有见光面同材质同色；打孔避开水管与地暖，不遮挡强电箱 / 弱电箱。</li>
              <li>安装前现场复尺，最终尺寸以复尺为准；与本文档不一致时须书面确认后再加工。</li>
            </ol>
          </section>

          <section className="glass fds-sec">
            <h2>五、报价与采购清单</h2>
            <div className="fds-grid">
              <Field
                label="柜体单价"
                unit="元/㎡投影"
                value={doc.pricePerSqm}
                onChange={(v) => {
                  setDoc((s) => ({ ...s, pricePerSqm: v }));
                  setDirty(true);
                }}
                hint="颗粒板双饰面 700–1100"
              />
            </div>
            <table className="fds-table">
              <thead>
                <tr>
                  <th>项目</th>
                  <th>规格</th>
                  <th>数量</th>
                  <th>单价</th>
                  <th>小计</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>定制柜体</td>
                  <td>
                    {cabinet.widthMm}×{cabinet.heightMm}×{cabinet.depthMm}，投影 {d.areaSqm.toFixed(2)} ㎡
                  </td>
                  <td>1</td>
                  <td>{yuan(doc.pricePerSqm)}</td>
                  <td>{yuan(d.cabinetCost)}</td>
                </tr>
                {items.map((it) => (
                  <tr key={it.key}>
                    <td>
                      <input
                        className="fds-cell"
                        value={it.name}
                        onChange={(e) => setItem(it.key, { name: e.target.value })}
                        aria-label={`${it.key} 名称`}
                      />
                    </td>
                    <td>
                      <input
                        className="fds-cell"
                        value={it.spec}
                        onChange={(e) => setItem(it.key, { spec: e.target.value })}
                        aria-label={`${it.key} 规格`}
                      />
                    </td>
                    <td>
                      <input
                        className="fds-cell fds-cell-num"
                        inputMode="numeric"
                        value={String(it.qty)}
                        onChange={(e) => setItem(it.key, { qty: num(e.target.value) })}
                        aria-label={`${it.key} 数量`}
                      />
                    </td>
                    <td>
                      <input
                        className="fds-cell fds-cell-num"
                        inputMode="numeric"
                        value={String(it.price)}
                        onChange={(e) => setItem(it.key, { price: num(e.target.value) })}
                        aria-label={`${it.key} 单价`}
                      />
                    </td>
                    <td>{yuan(it.qty * it.price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>合计（柜体估价 {yuan(d.cabinetCost)} + 采购 {yuan(d.itemsCost)}）</td>
                  <td>{yuan(d.total)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="fds-hint">
              报价要求：柜体按投影面积报单价（含板材、封边、五金、安装、运输）；清单项按件报；增项须事先书面确认。
            </p>
          </section>

          <section className="glass fds-sec">
            <h2>六、备注 / 变更记录</h2>
            <TextField
              label="备注"
              value={doc.note}
              onChange={(v) => {
                setDoc((s) => ({ ...s, note: v }));
                setDirty(true);
              }}
              area
            />
          </section>

      <footer className="fds-foot">
        house-hub · 这份需求书存在本机服务端，改动保存后重新打印即可；发给设计师 / 工厂前建议先按现场复尺核一遍尺寸。
      </footer>
    </div>
  );
}
