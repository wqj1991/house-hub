import { useEffect, useState } from "react";
import type { ChangeEvent, CSSProperties, ReactNode } from "react";
import {
  COMMUTE_ACCESS_LABEL,
  COMMUTE_VEHICLE_LABEL,
  SHUTTLE_SEAT_LABEL,
  commuteRouteMode,
  defaultHabit,
  habitOffice,
} from "@house/core";
import type { ShuttlePlan } from "@house/core";
import { AmapCommuteRoute } from "@/components/AmapCommuteRoute";
import { CardHead, hintStyle } from "@/components/DocCard";
import { RowChevron } from "@/components/RowChevron";
import { AmapSpotMap } from "@/components/AmapSpotMap";
import { FloorPlanLightbox } from "@/components/FloorPlanLightbox";
import { useCommuteState } from "@/lib/commuteState";
import {
  fetchGeoAround,
  fetchGeoGeocode,
  fetchGeoRoute,
  geoErrorMessage,
  type GeoNearby,
  type GeoRoutePath,
} from "@/lib/geoApi";
import {
  activeOf,
  housePlate,
  newHouseDraft,
  removeHouse,
  saveHouse,
  setActiveHouse,
  useHouseState,
  type MyHouse,
} from "@/lib/myHouseList";
import { fetchNewProject, type NewProjectDto } from "@/lib/newhouseApi";

/**
 * 「我的房子」：一套房子四个面 —— 房子本身 / 所在小区 / 到家上班 / 家门口有什么。
 *
 * 数据来源分三层，页面不重复造：
 * - 房子：本机档案（lib/myHouseList.ts），房号户型买入价只有自己知道；
 * - 小区：服务端楼盘快照（fetchNewProject），126 个盘的事实一处维护；
 * - 通勤：已有通勤档案 + /geo/route；周边：/geo/around 实时查高德。
 * 拿不到的东西一律说清是"没录"还是"哪一层坏了"，不留空白卡片。
 */

const AROUND_CATEGORIES = [
  { key: "subway", label: "地铁站", keyword: "地铁站" },
  { key: "school", label: "学校", keyword: "小学" },
  { key: "hospital", label: "医院", keyword: "医院" },
  { key: "mall", label: "商场", keyword: "购物中心" },
  { key: "park", label: "公园", keyword: "公园" },
] as const;

const AROUND_RADII = [1000, 2000, 5000] as const;

/** 地理编码结果进程内缓存：楼盘快照没有坐标时要地址反查，翻来覆去别重复打高德。 */
const GEOCODE_CACHE = new Map<string, { lng: number; lat: number }>();

interface Point {
  lng: number;
  lat: number;
  from: string;
}

function hasCoord(p: { lng: number | null; lat: number | null } | null | undefined): boolean {
  if (!p || p.lng === null || p.lat === null) return false;
  return Number.isFinite(p.lng) && Number.isFinite(p.lat) && (p.lng !== 0 || p.lat !== 0);
}

function fmtKm(metres: number): string {
  return (metres / 1000).toFixed(1) + " km";
}

function fmtMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes <= 0 ? "不到 1 分钟" : "约 " + minutes + " 分钟";
}

/** 单程通勤的色标：≤80 绿、80–90 黄、>90 红，和通勤工作台同一套阈值。 */
function commuteTone(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  if (minutes <= 80) return "emerald";
  if (minutes <= 90) return "amber";
  return "coral";
}

/** 班车信息常是半截：只拼有值的字段，全空就说未绑定。 */
function shuttleLine(shuttle: ShuttlePlan): string {
  const parts = [shuttle.line, shuttle.stop, shuttle.depart].filter((part) => part && part.trim());
  if (shuttle.seat !== "unknown" && SHUTTLE_SEAT_LABEL[shuttle.seat]) parts.push(SHUTTLE_SEAT_LABEL[shuttle.seat]);
  return parts.length ? parts.join(" · ") : "未绑定班车";
}

function moneyWan(value: number | null): string {
  return value === null ? "—" : value.toFixed(0) + " 万";
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 14, fontSize: 13 }}>
      <span className="lb" style={{ flex: "0 0 auto" }}>
        {label}
      </span>
      <span style={{ textAlign: "right", minWidth: 0, wordBreak: "break-all" }}>{value ?? "—"}</span>
    </div>
  );
}

function Chip({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className={"g-btn" + (active ? " g-btn-primary" : "")} onClick={onClick}>
      {children}
    </button>
  );
}

/** 楼盘快照：一次拉一条，失败就当"小区信息拉不到"，不影响其它三段。 */
function useProject(projectUid: string) {
  const [project, setProject] = useState<NewProjectDto | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setProject(null);
    setError("");
    if (!projectUid) return;
    setLoading(true);
    fetchNewProject(projectUid)
      .then((dto) => {
        if (alive) setProject(dto);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [projectUid]);

  return { project, error, loading };
}

/** 家的坐标：优先楼盘快照自带的落点，没有再拿地址去地理编码。 */
function useHomePoint(project: NewProjectDto | null) {
  const [point, setPoint] = useState<Point | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setError("");
    const lng = project?.lng ?? null;
    const lat = project?.lat ?? null;
    if (lng !== null && lat !== null && hasCoord({ lng, lat })) {
      setPoint({ lng, lat, from: "楼盘坐标" });
      return;
    }
    const address = [project?.address, project?.district, "北京市"].filter(Boolean).join(" ").trim();
    if (!address) {
      setPoint(null);
      return;
    }
    const hit = GEOCODE_CACHE.get(address);
    if (hit) {
      setPoint({ ...hit, from: "地址地理编码" });
      return;
    }
    fetchGeoGeocode(address, { city: "北京" })
      .then((place) => {
        if (!alive) return;
        if (!place) {
          setPoint(null);
          return;
        }
        const coords = { lng: place.lng, lat: place.lat };
        GEOCODE_CACHE.set(address, coords);
        setPoint({ ...coords, from: "地址地理编码" });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(geoErrorMessage(err));
        setPoint(null);
      });
    return () => {
      alive = false;
    };
  }, [project]);

  return { point, error };
}

export function MyHouseDoc({ variant }: { variant: "desktop" | "mobile" }) {
  const snapshot = useHouseState();
  const house = activeOf(snapshot);
  const [editing, setEditing] = useState<MyHouse | null>(null);

  const { project, error: projectError, loading } = useProject(house.projectUid);

  // 「房子信息」里那格「户型」：档案存的是「D2臻悦 3室2厅1厨2卫」，快照里 name 是「D2臻悦」、
  // layout 是「3室2厅1厨2卫」，所以按名字前缀先认，认不出再拿面积兜底。
  const plans = project?.floorPlans ?? [];
  const planAt = house.layout
    ? plans.findIndex(
        (plan) =>
          (plan.name !== "" && house.layout.startsWith(plan.name)) ||
          (plan.layout !== "" && house.layout.includes(plan.layout)) ||
          (house.area !== null && plan.area === house.area),
      )
    : -1;
  const [planOpen, setPlanOpen] = useState<number | null>(null);
  const { point, error: pointError } = useHomePoint(project);
  const commute = useCommuteState();

  const [category, setCategory] = useState<string>(AROUND_CATEGORIES[0].key);
  const [radius, setRadius] = useState<number>(2000);
  const [around, setAround] = useState<GeoNearby[] | null>(null);
  const [aroundError, setAroundError] = useState("");
  const [aroundLoading, setAroundLoading] = useState(false);

  const habit = defaultHabit(commute.habits);
  const office = habitOffice(habit, commute.offices);
  const routeMode = commuteRouteMode(habit?.vehicle ?? "drive");
  const [path, setPath] = useState<GeoRoutePath | null | undefined>(undefined);

  // 卡片规格跟其它菜单对齐：glass 卡 + 18px 22px 内边距（手机端窄一档）
  const cardStyle: CSSProperties =
    variant === "mobile"
      ? { padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }
      : { padding: "18px 22px", borderRadius: 18, display: "flex", flexDirection: "column", gap: 12 };

  // 周边：换类别 / 换半径 / 家坐标变了都重查，旧请求直接 abort
  useEffect(() => {
    if (!point) {
      setAround(null);
      return;
    }
    const cat = AROUND_CATEGORIES.find((c) => c.key === category) ?? AROUND_CATEGORIES[0];
    const ctrl = new AbortController();
    setAroundLoading(true);
    setAroundError("");
    fetchGeoAround(point, { keyword: cat.keyword, radius, limit: 8, signal: ctrl.signal })
      .then((list) => {
        if (!ctrl.signal.aborted) setAround(list);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setAroundError(geoErrorMessage(err));
        setAround(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setAroundLoading(false);
      });
    return () => ctrl.abort();
  }, [point, category, radius]);

  // 家 → 公司：走法与档案里的主通勤一致，距离时长只有一个来源（服务端高德规划）
  useEffect(() => {
    setPath(undefined);
    if (!point || !office || !hasCoord(office)) return;
    const ctrl = new AbortController();
    fetchGeoRoute(
      point,
      { lng: office.lng, lat: office.lat },
      { mode: routeMode, city: office.city || "北京", signal: ctrl.signal },
    )
      .then((p) => {
        if (!ctrl.signal.aborted) setPath(p);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setPath(null);
      });
    return () => ctrl.abort();
  }, [point, office, routeMode]);

  if (editing) {
    return (
      <HouseEditor
        draft={editing}
        variant={variant}
        isNew={!snapshot.houses.some((h) => h.uid === editing.uid)}
        onCancel={() => setEditing(null)}
        onSave={(next) => {
          saveHouse(next);
          setEditing(null);
        }}
      />
    );
  }

  const plate = housePlate(house);
  const cardClass = variant === "mobile" ? "glass m-card" : "glass";
  const canDelete = snapshot.houses.length > 1;
  const chips = canDelete ? (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {snapshot.houses.map((h) => (
        <Chip key={h.uid} active={h.uid === house.uid} onClick={() => setActiveHouse(h.uid)}>
          {h.name || "未命名"}
        </Chip>
      ))}
    </div>
  ) : null;
  const removeCurrent = () => {
    if (window.confirm("删除「" + (house.name || "这套房子") + "」？本机档案删了就找不回来。")) {
      removeHouse(house.uid);
    }
  };

  return (
    <>
      {variant === "mobile" ? (
        <>
          {/* 手机端照其它屏的做法：吸顶标题条 + 右侧圆形动作按钮 */}
          <div className="m-nav-header">
            <h1 className="m-nav-title">我的房子</h1>
            <div className="m-nav-actions">
              <button className="m-nav-circle-btn" title="添加房子" onClick={() => setEditing(newHouseDraft())}>
                ＋
              </button>
            </div>
          </div>
          {chips ? <div className="glass m-card">{chips}</div> : null}
        </>
      ) : (
        /* 桌面端跟「通勤习惯」头卡同一个做法：标题 + 副标题靠左，动作按钮靠右 */
        <div className={cardClass} style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 800 }}>我的房子</div>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 4 }}>
                {(house.name || "未命名小区") + (plate ? " · " + plate : "")}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              <button className="g-btn" onClick={() => setEditing(newHouseDraft())}>
                ＋ 添加房子
              </button>
              {canDelete ? (
                <button className="g-btn g-btn-danger" onClick={removeCurrent}>
                  删除
                </button>
              ) : null}
            </div>
          </div>
          {chips}
        </div>
      )}

      {/* 一、房子信息：自己这套的身份 */}
      <div className={variant === "mobile" ? `${cardClass} house-mobile-card` : cardClass} style={cardStyle}>
        <CardHead
          title={variant === "mobile" ? house.name || "房子信息" : "🏠 房子信息"}
          sub={plate || "还没填门牌"}
          action={
            <button className="g-btn" style={{ padding: "4px 12px", fontSize: 12 }} onClick={() => setEditing({ ...house })}>
              编辑
            </button>
          }
        />
        <div className={variant === "mobile" ? "house-mobile-facts" : "kpi-row"}>
          {planAt >= 0 ? (
            <button
              type="button"
              className="card-inset"
              title="点开看这套的户型图"
              onClick={() => setPlanOpen(planAt)}
              style={{
                appearance: "none",
                margin: 0,
                font: "inherit",
                color: "inherit",
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                width: "100%",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="lb">户型</div>
                <div className="n cyan" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                  {house.layout || "—"}
                </div>
              </div>
              <RowChevron />
            </button>
          ) : (
            <div className="card-inset">
              <div className="lb">户型</div>
              <div className="n cyan" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                {house.layout || "—"}
              </div>
            </div>
          )}
          <div className="card-inset">
            <div className="lb">建筑面积</div>
            <div className="n" style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
              {house.area === null ? "—" : house.area + " ㎡"}
            </div>
          </div>
          <div className="card-inset">
            <div className="lb">买入总价</div>
            <div className="n cyan" style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
              {moneyWan(house.totalPrice)}
            </div>
          </div>
        </div>
        {variant === "desktop" ? (
          <>
            <Row label="小区" value={house.name || "—"} />
            <Row label="楼栋 / 单元 / 房号" value={plate || "—"} />
          </>
        ) : null}
        <Row label="买入日期" value={house.buyDate || "—"} />
        {house.note && <Row label="备注" value={house.note} />}
      </div>

      {/* 二、小区信息：楼盘快照里的公共事实 */}
      <div className={cardClass} style={cardStyle}>
        <CardHead title={"🏘️ 小区信息"} sub={loading ? "取快照…" : project ? (project.saleStatus ?? "") : "—"} />
        {!house.projectUid && (
          <div style={hintStyle}>这套还没挂楼盘快照 uid（fs-… 那串），挂上才有小区 / 均价 / 通勤这些信息。点「编辑」补。</div>
        )}
        {house.projectUid && projectError && (
          <div style={hintStyle}>小区快照拉不到：{projectError.slice(0, 120)}</div>
        )}
        {project && (
          <>
            <div className="kpi-row">
              <div className="card-inset">
                <div className="lb">参考均价</div>
                <div className="n cyan" style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
                  {project.priceAvg === null ? "—" : project.priceAvg.toLocaleString("zh-CN") + " 元/㎡"}
                </div>
              </div>
              <div className="card-inset">
                <div className="lb">在售面积</div>
                <div className="n" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                  {project.areaText || "—"}
                </div>
              </div>
              <div className="card-inset">
                <div className="lb">交房</div>
                <div className="n" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
                  {project.deliveryDate || "—"}
                </div>
              </div>
            </div>
            <Row label="区域" value={[project.district, project.bizcircle, project.ring].filter(Boolean).join(" · ") || "—"} />
            <Row label="地址" value={project.address || "—"} />
            <Row
              label="物业 / 装修"
              value={[project.propertyType, project.buildingType, project.decoration].filter(Boolean).join(" · ") || "—"}
            />
            <Row label="开发商" value={project.developer || "—"} />
            <Row label="产权" value={project.ownership || "—"} />
            {project.tags.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {project.tags.map((tag) => (
                  <span key={tag} className="tag-pill" style={{ background: "rgba(255,255,255,0.14)" }}>
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {point && (
              <AmapSpotMap
                name={project.name}
                address={project.address}
                lng={point.lng}
                lat={point.lat}
                height={variant === "mobile" ? 200 : 240}
              />
            )}
            {!point && pointError && <div style={hintStyle}>地图落点拿不到：{pointError}</div>}
            {project.sourceUrl && (
              <a
                href={project.sourceUrl}
                target="_blank"
                rel="noreferrer"
                style={{ ...hintStyle, textDecoration: "underline" }}
              >
                数据来源：{project.name}（新房详情页）
              </a>
            )}
          </>
        )}
      </div>

      {/* 三、通勤信息：复用通勤档案里那套「主通勤」 */}
      <div className={cardClass} style={cardStyle}>
        <CardHead title={"🚇 通勤信息"} sub={habit ? COMMUTE_VEHICLE_LABEL[habit.vehicle] : "还没录习惯"} />
        {commute.phase === "unpaired" && <div style={hintStyle}>设备还没配对，通勤档案拉不到。先去「我的」里配对。</div>}
        {commute.phase === "error" && <div style={hintStyle}>通勤档案同步失败：{commute.error || "稍后重试"}</div>}
        {commute.phase === "loading" && <div style={hintStyle}>正在同步通勤档案…</div>}
        {habit && (
          <>
            <div className="kpi-row">
              <div className="card-inset">
                <div className="lb">单程</div>
                <div className={["n", commuteTone(habit.minutes)].filter(Boolean).join(" ")} style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
                  {habit.minutes > 0 ? habit.minutes + " 分钟" : "—"}
                </div>
              </div>
              <div className="card-inset">
                <div className="lb">出门 → 到岗</div>
                <div className="n" style={{ fontSize: 18, fontWeight: 700, marginTop: 6 }}>
                  {habit.departHome || "—"} → {habit.arriveWork || "—"}
                </div>
              </div>
              <div className="card-inset">
                <div className="lb">每周</div>
                <div className="n" style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>
                  {habit.daysPerWeek} 天
                </div>
              </div>
            </div>
            <Row label="上班地点" value={office ? office.name : "还没指定公司"} />
            {office?.address && <Row label="公司地址" value={office.address} />}
            {habit.accessHome && <Row label="家 → 车站" value={COMMUTE_ACCESS_LABEL[habit.accessHome]} />}
            {habit.shuttle && (
              <Row label="班车" value={shuttleLine(habit.shuttle)} />
            )}
            {path && (
              <Row
                label="高德实测"
                value={
                  fmtKm(path.distance) +
                  " · " +
                  fmtMinutes(path.duration) +
                  (habit.minutes > 0 ? "（" + habit.minutes + " 分钟是自己估的）" : "")
                }
              />
            )}
            {path === null && <div style={hintStyle}>这段路高德算不出来（起终点不在可通行道路附近）。</div>}
            {point && office && hasCoord(office) && (
              <AmapCommuteRoute
                from={{ name: house.name || "家", address: project?.address ?? null, lng: point.lng, lat: point.lat }}
                to={{ name: office.name, address: office.address, lng: office.lng, lat: office.lat }}
                path={path}
                mode={routeMode}
                height={variant === "mobile" ? 220 : 280}
              />
            )}
            {!office && <div style={hintStyle}>在「我的 → 通勤」里指定公司，这段才会算出里程和路线图。</div>}
          </>
        )}
      </div>

      {/* 四、周边信息：以家为圆心查高德 POI */}
      <div className={cardClass} style={cardStyle}>
        <CardHead title={"📍 周边信息"} sub={point ? point.from : "还没坐标"} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {AROUND_CATEGORIES.map((cat) => (
            <Chip key={cat.key} active={cat.key === category} onClick={() => setCategory(cat.key)}>
              {cat.label}
            </Chip>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {AROUND_RADII.map((r) => (
            <Chip key={r} active={r === radius} onClick={() => setRadius(r)}>
              {r / 1000} km 内
            </Chip>
          ))}
        </div>
        {!point && <div style={hintStyle}>先有小区坐标才能查周边：补上楼盘 uid，或在地址里写清小区名。</div>}
        {point && aroundLoading && <div style={hintStyle}>正在查高德周边…</div>}
        {point && aroundError && <div style={hintStyle}>{aroundError}</div>}
        {point && !aroundLoading && around && around.length === 0 && (
          <div style={hintStyle}>{radius / 1000} km 内没查到，试着放远一档。</div>
        )}
        {around &&
          around.map((poi) => (
            <div
              key={poi.id + poi.name}
              className="card-inset"
              style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{poi.name}</div>
                <div style={{ ...hintStyle, marginTop: 2 }}>
                  {poi.address || poi.district || "—"}
                </div>
              </div>
              <div className="n" style={{ flex: "0 0 auto", fontSize: 13, fontWeight: 700 }}>
                {poi.distance < 1000 ? poi.distance + " m" : (poi.distance / 1000).toFixed(1) + " km"}
              </div>
            </div>
          ))}
      </div>

      {planOpen !== null && plans.length > 0 && (
        <FloorPlanLightbox plans={plans} start={planOpen} onClose={() => setPlanOpen(null)} />
      )}
    </>
  );
}

function toNumber(value: string): number | null {
  const n = Number(value.trim());
  return value.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n;
}

/** 卡片头与说明文字统一收在 @/components/DocCard，装修页也用它。 */

/** 新增 / 编辑：整页接管，跟「我的」里其它子页同一套做法。 */
function HouseEditor({
  draft,
  variant,
  isNew,
  onCancel,
  onSave,
}: {
  draft: MyHouse;
  variant: "desktop" | "mobile";
  isNew: boolean;
  onCancel: () => void;
  onSave: (house: MyHouse) => void;
}) {
  const [form, setForm] = useState({
    name: draft.name,
    projectUid: draft.projectUid,
    layout: draft.layout,
    area: draft.area === null ? "" : String(draft.area),
    building: draft.building,
    unit: draft.unit,
    room: draft.room,
    totalPrice: draft.totalPrice === null ? "" : String(draft.totalPrice),
    buyDate: draft.buyDate,
    note: draft.note,
  });

  const set = (key: keyof typeof form) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const canSave = form.name.trim().length > 0;

  return (
    <div
      className="glass"
      style={{
        padding: variant === "mobile" ? "16px 18px" : "18px 22px",
        borderRadius: variant === "mobile" ? 24 : 18,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{isNew ? "添加房子" : "编辑房子"}</div>
          <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 4 }}>
            档案只存在这台电脑的浏览器里，不会同步到别的设备。
          </div>
        </div>
        <button className="g-btn" onClick={onCancel}>
          取消
        </button>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: variant === "mobile" ? "1fr" : "repeat(2, minmax(0, 1fr))",
          gap: 12,
        }}
      >
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">小区名（必填）</span>
          <input className="g-input" value={form.name} onChange={set("name")} placeholder="禧悦兴城" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">楼盘快照 uid</span>
          <input className="g-input" value={form.projectUid} onChange={set("projectUid")} placeholder="fs-1010203707" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">户型</span>
          <input className="g-input" value={form.layout} onChange={set("layout")} placeholder="D2臻悦 3室2厅1厨2卫" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">建筑面积（㎡）</span>
          <input className="g-input" value={form.area} onChange={set("area")} inputMode="decimal" placeholder="114" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">楼栋</span>
          <input className="g-input" value={form.building} onChange={set("building")} placeholder="2号地2号楼" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">单元</span>
          <input className="g-input" value={form.unit} onChange={set("unit")} placeholder="4单元" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">房号</span>
          <input className="g-input" value={form.room} onChange={set("room")} placeholder="1002" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">买入总价（万元）</span>
          <input className="g-input" value={form.totalPrice} onChange={set("totalPrice")} inputMode="decimal" placeholder="360" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="lb">买入日期</span>
          <input className="g-input" value={form.buyDate} onChange={set("buyDate")} placeholder="2026-06-30" />
        </label>
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="lb">备注</span>
        <textarea
          className="g-input"
          rows={3}
          value={form.note}
          onChange={set("note")}
          placeholder="首付比例 / 月供 / 装修计划…"
        />
      </label>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button className="g-btn" onClick={onCancel}>
          取消
        </button>
        <button
          className="g-btn g-btn-primary"
          disabled={!canSave}
          onClick={() =>
            onSave({
              uid: draft.uid,
              name: form.name.trim(),
              projectUid: form.projectUid.trim(),
              layout: form.layout.trim(),
              area: toNumber(form.area),
              building: form.building.trim(),
              unit: form.unit.trim(),
              room: form.room.trim(),
              totalPrice: toNumber(form.totalPrice),
              buyDate: form.buyDate.trim(),
              note: form.note.trim(),
            })
          }
        >
          保存
        </button>
      </div>
    </div>
  );
}
