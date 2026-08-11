import { memo, useState } from "react";
import { Trash2, Play, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CaptionWord } from "@/types/captions";

/** What the الترجمات list needs to know about a highlighted word — just enough to draw a marker. */
export type WordHighlight = { color: string; label: string };

type Props = {
  word: CaptionWord;
  isActive: boolean;
  highlight?: WordHighlight;
  onChange: (updated: CaptionWord) => void;
  onDelete: (id: string) => void;
  onSeek: (ms: number) => void;
};

function msToDisplay(ms: number): string {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0")}`;
}

function displayToMs(value: string): number | null {
  const match = value.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const m = parseInt(match[1], 10);
  const s = parseFloat(match[2]);
  return Math.round((m * 60 + s) * 1000);
}

const RTL_TEXT_RE = /[؀-ۿ]/;

/** Each word can be its own language in a mixed transcript, so direction is
 * read from the word itself rather than fixed once for the whole list. */
function textDirection(text: string): "ltr" | "rtl" {
  return RTL_TEXT_RE.test(text) ? "rtl" : "ltr";
}

export const CaptionRow = memo(function CaptionRow({
  word,
  isActive,
  highlight,
  onChange,
  onDelete,
  onSeek,
}: Props) {
  const [editingStart, setEditingStart] = useState(false);
  const [editingEnd, setEditingEnd] = useState(false);
  const [startVal, setStartVal] = useState(msToDisplay(word.startMs));
  const [endVal, setEndVal] = useState(msToDisplay(word.endMs));

  function commitStart() {
    const ms = displayToMs(startVal);
    if (ms !== null && ms >= 0 && ms < word.endMs) {
      onChange({ ...word, startMs: ms, timestampMs: ms });
    } else {
      setStartVal(msToDisplay(word.startMs));
    }
    setEditingStart(false);
  }

  function commitEnd() {
    const ms = displayToMs(endVal);
    if (ms !== null && ms > word.startMs) {
      onChange({ ...word, endMs: ms });
    } else {
      setEndVal(msToDisplay(word.endMs));
    }
    setEditingEnd(false);
  }

  return (
    <div
      className={`group relative flex items-center gap-2.5 rounded-xl border py-2 pe-2 ps-3 text-sm transition-all cursor-pointer ${
        isActive
          ? "border-primary/40 bg-primary/[0.06] shadow-sm"
          : highlight
            ? "border-transparent bg-gold/[0.07] hover:border-border hover:bg-muted/50"
            : "border-transparent hover:border-border hover:bg-muted/50"
      }`}
      onClick={() => onSeek(word.startMs)}
    >
      {/* Active-row accent bar */}
      {isActive && (
        <span className="absolute inset-y-1.5 start-0 w-1 rounded-full bg-gradient-to-b from-primary to-green-mid" />
      )}

      {/* Seek button */}
      <Button
        size="icon"
        variant="ghost"
        className="h-6 w-6 shrink-0 rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
        onClick={(e) => {
          e.stopPropagation();
          onSeek(word.startMs);
        }}
        title="الانتقال إلى هذه الكلمة"
      >
        <Play className="h-3 w-3" />
      </Button>

      {/* Special-word marker */}
      {highlight && (
        <span className="shrink-0" title={`كلمة مميزة: ${highlight.label}`}>
          <Sparkles
            className="h-3.5 w-3.5"
            style={{ color: highlight.color }}
            fill={highlight.color}
            strokeWidth={1.5}
          />
        </span>
      )}

      {/* Editable text — dir follows the word's own script so Arabic words
       * type/align RTL and English words stay LTR, even mixed in one list. */}
      <input
        dir={textDirection(word.text)}
        className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[15px] font-semibold text-foreground outline-none placeholder:text-muted-foreground focus:rounded focus:bg-background focus:ring-1 focus:ring-primary"
        value={word.text}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange({ ...word, text: e.target.value })}
      />

      {/* Time range badge */}
      <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
        {editingStart ? (
          <input
            autoFocus
            className="w-[4.5rem] rounded border border-primary bg-background px-1 py-0.5 text-center"
            value={startVal}
            onChange={(e) => setStartVal(e.target.value)}
            onBlur={commitStart}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitStart();
              if (e.key === "Escape") {
                setStartVal(msToDisplay(word.startMs));
                setEditingStart(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <button
            className="rounded px-1 py-0.5 hover:bg-background hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              setStartVal(msToDisplay(word.startMs));
              setEditingStart(true);
            }}
            title="تعديل وقت البداية"
          >
            {msToDisplay(word.startMs)}
          </button>
        )}

        <span className="opacity-50">–</span>

        {editingEnd ? (
          <input
            autoFocus
            className="w-[4.5rem] rounded border border-primary bg-background px-1 py-0.5 text-center"
            value={endVal}
            onChange={(e) => setEndVal(e.target.value)}
            onBlur={commitEnd}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitEnd();
              if (e.key === "Escape") {
                setEndVal(msToDisplay(word.endMs));
                setEditingEnd(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <button
            className="rounded px-1 py-0.5 hover:bg-background hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              setEndVal(msToDisplay(word.endMs));
              setEditingEnd(true);
            }}
            title="تعديل وقت النهاية"
          >
            {msToDisplay(word.endMs)}
          </button>
        )}
      </div>

      {/* Delete — only takes visual weight when it's relevant (hover/focus) */}
      <Button
        size="icon"
        variant="ghost"
        className="h-6 w-6 shrink-0 rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(word.id);
        }}
        title="حذف الكلمة"
      >
        <Trash2 className="h-3 w-3" />
      </Button>
    </div>
  );
});
