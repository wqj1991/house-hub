import { useState, type CSSProperties } from "react";
import { CardHead, hintStyle } from "@/components/DocCard";
import {
  THINK_STATUS_LABEL,
  addThink,
  patchThink,
  removeThink,
  summarizeThink,
  toggleThinkStatus,
  useThink,
  type ThinkEntry,
} from "@/lib/think";

/**
 * 「思考」：装修这条路的决策台账。
 *
 * 一行一条：✓ 已定 = 结论 + 理由；○ 待想 = 问题 + 卡在哪。
 * 点左边圆圈在两者之间翻，点文字展开改，别的地方不用管。
 * 桌面和手机共用一份，只按 variant 换字号和留白。
 */

const inputStyle: CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  borderRadius: 12,
  border: "1px solid color-mix(in srgb, var(--text-main) 16%, transparent)",
  background: "color-mix(in srgb, var(--text-main) 6%, transparent)",
  color: "var(--text-main)",
  fontFamily: "inherit",
  fontSize: 13,
  outline: "none",
};

const markStyle: CSSProperties = {
  flex: "0 0 auto",
  width: 22,
  height: 22,
  borderRadius: "50%",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 12,
  lineHeight: 1,
  padding: 0,
  cursor: "pointer",
  background: "transparent",
  border: "1.5px solid color-mix(in srgb, var(--text-main) 28%, transparent)",
  color: "var(--text-dim)",
};

function shortDate(date: string): string {
  return date.replace(/^\d{4}-/, "");
}

/** 一条记录：左边圆圈翻状态，中间结论/理由，右上是日子。 */
function EntryRow({
  entry,
  editing,
  mobile,
  onEdit,
  onDone,
}: {
  entry: ThinkEntry;
  editing: boolean;
  mobile: boolean;
  onEdit: () => void;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [note, setNote] = useState(entry.note);
  const decided = entry.status === "decided";

  const save = () => {
    patchThink(entry.id, { title: title.trim() || entry.title, note });
    onDone();
  };

  return (
    <div className="card-inset" style={{ padding: mobile ? "10px 12px" : "11px 14px", borderRadius: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <button
          type="button"
          aria-label={decided ? "标记为待想" : "标记为已定"}
          aria-pressed={decided}
          onClick={() => toggleThinkStatus(entry.id)}
          style={{
            ...markStyle,
            borderColor: decided ? "var(--accent-cyan)" : markStyle.borderColor,
            background: decided ? "var(--accent-cyan)" : "transparent",
            color: decided ? "#fff" : "var(--text-dim)",
          }}
        >
          {decided ? "✓" : "○"}
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          <button
            type="button"
            onClick={onEdit}
            style={{
              display: "block",
              width: "100%",
              padding: 0,
              border: 0,
              background: "transparent",
              color: "inherit",
              font: "inherit",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span style={{ fontSize: mobile ? 14 : 14.5, fontWeight: 800, lineHeight: 1.4 }}>{entry.title}</span>
          </button>
          {entry.note ? (
            <div style={{ ...hintStyle, marginTop: 4, fontSize: mobile ? 12 : 12.5 }}>{entry.note}</div>
          ) : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flex: "0 0 auto" }}>
          <span className="n" style={{ fontSize: 11, color: "var(--text-dim)" }}>
            {entry.date ? shortDate(entry.date) : THINK_STATUS_LABEL[entry.status]}
          </span>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: decided ? "var(--accent-cyan)" : "var(--text-dim)" }}>
            {THINK_STATUS_LABEL[entry.status]}
          </span>
        </div>
      </div>

      {editing ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="一句话：定下什么，或者还没想明白什么"
            style={inputStyle}
          />
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="已定写理由，待想写卡在哪"
            rows={2}
            style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
          />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => {
                setTitle(entry.title);
                setNote(entry.note);
                onDone();
              }}
              style={{ ...inputStyle, width: "auto", padding: "7px 14px", fontSize: 12.5, cursor: "pointer" }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                removeThink(entry.id);
                onDone();
              }}
              style={{
                ...inputStyle,
                width: "auto",
                padding: "7px 14px",
                fontSize: 12.5,
                cursor: "pointer",
                color: "var(--accent-coral)",
                borderColor: "color-mix(in srgb, var(--accent-coral) 45%, transparent)",
              }}
            >
              删掉
            </button>
            <button
              type="button"
              onClick={save}
              style={{
                ...inputStyle,
                width: "auto",
                padding: "7px 16px",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: "pointer",
                background: "var(--accent-cyan)",
                borderColor: "var(--accent-cyan)",
                color: "#fff",
              }}
            >
              存下
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ThinkDoc({ variant }: { variant: "desktop" | "mobile" }) {
  const entries = useThink();
  const summary = summarizeThink(entries);
  const mobile = variant === "mobile";
  const [draft, setDraft] = useState<{ title: string; note: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // 已定的排前面：翻旧账先看结论，待想的排在后面提醒自己
  const ordered = [...entries].sort((a, b) => {
    if (a.status !== b.status) return a.status === "decided" ? -1 : 1;
    return (b.date || "").localeCompare(a.date || "");
  });

  const submitDraft = () => {
    if (!draft) return;
    addThink(draft.title, draft.note);
    setDraft(null);
  };

  return (
    <div className="glass m-card" style={{ padding: mobile ? "14px 14px 16px" : "18px 22px 20px", borderRadius: 18 }}>
      <CardHead
        title="🧠 思考"
        sub={summary.total > 0 ? `已定 ${summary.decided} / 待想 ${summary.thinking}` : "还空着"}
        action={
          <button
            type="button"
            onClick={() => setDraft(draft ? null : { title: "", note: "" })}
            style={{
              ...inputStyle,
              width: "auto",
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              borderColor: "color-mix(in srgb, var(--accent-cyan) 45%, transparent)",
              color: "var(--accent-cyan)",
              background: "color-mix(in srgb, var(--accent-cyan) 12%, transparent)",
            }}
          >
            {draft ? "收起" : "＋ 记一条"}
          </button>
        }
      />

      {summary.total > 0 ? (
        <div className="mat-group-ticks" style={{ marginLeft: 0, marginTop: 10 }}>
          {ordered.map((entry) => (
            <i key={entry.id} data-done={entry.status === "decided"} />
          ))}
        </div>
      ) : null}

      {draft ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
          <input
            autoFocus
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") setDraft(null);
            }}
            placeholder="一句话：定下什么，或者还没想明白什么"
            style={inputStyle}
          />
          <textarea
            value={draft.note}
            onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            placeholder="已定写理由，待想写卡在哪"
            rows={2}
            style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              type="button"
              onClick={() => setDraft(null)}
              style={{ ...inputStyle, width: "auto", padding: "7px 14px", fontSize: 12.5, cursor: "pointer" }}
            >
              取消
            </button>
            <button
              type="button"
              disabled={!draft.title.trim()}
              onClick={submitDraft}
              style={{
                ...inputStyle,
                width: "auto",
                padding: "7px 16px",
                fontSize: 12.5,
                fontWeight: 700,
                cursor: draft.title.trim() ? "pointer" : "not-allowed",
                opacity: draft.title.trim() ? 1 : 0.5,
                background: "var(--accent-cyan)",
                borderColor: "var(--accent-cyan)",
                color: "#fff",
              }}
            >
              记下
            </button>
          </div>
        </div>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        {ordered.map((entry) => (
          <EntryRow
            key={entry.id}
            entry={entry}
            editing={editingId === entry.id}
            mobile={mobile}
            onEdit={() => setEditingId(editingId === entry.id ? null : entry.id)}
            onDone={() => setEditingId(null)}
          />
        ))}
        {ordered.length === 0 && !draft ? (
          <div style={hintStyle}>
            还没有记录。想清楚一件事就记一条：定下来的写结论和理由，没想明白的写卡在哪一步。
          </div>
        ) : null}
      </div>
    </div>
  );
}
