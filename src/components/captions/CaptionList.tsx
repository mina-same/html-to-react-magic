import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Sparkles, X } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import type { CaptionWord } from "@/types/captions";
import { CaptionRow, type WordHighlight } from "./CaptionRow";

type Props = {
  captions: CaptionWord[];
  activeCaptionId: string | null;
  /** Special-word highlight, keyed by word id — same id space as `CaptionWord.id`. */
  highlightsByWordId?: Map<string, WordHighlight>;
  onChange: (updated: CaptionWord[]) => void;
  onSeek: (ms: number) => void;
};

export function CaptionList({
  captions,
  activeCaptionId,
  highlightsByWordId,
  onChange,
  onSeek,
}: Props) {
  const [query, setQuery] = useState("");
  const activeRef = useRef<HTMLDivElement>(null);

  // Refs keep the row callbacks referentially stable so memo'd rows skip
  // re-rendering — critical for playback smoothness with hundreds of rows.
  const captionsRef = useRef(captions);
  captionsRef.current = captions;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;

  // Auto-scroll to active caption
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeCaptionId]);

  const handleRowChange = useCallback((updated: CaptionWord) => {
    onChangeRef.current(captionsRef.current.map((c) => (c.id === updated.id ? updated : c)));
  }, []);

  const handleRowDelete = useCallback((id: string) => {
    onChangeRef.current(captionsRef.current.filter((c) => c.id !== id));
  }, []);

  const handleRowSeek = useCallback((ms: number) => {
    onSeekRef.current(ms);
  }, []);

  const specialCount = highlightsByWordId?.size ?? 0;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return captions;
    return captions.filter((w) => w.text.toLowerCase().includes(q));
  }, [captions, query]);

  if (captions.length === 0) {
    return <div className="p-6 text-center text-sm text-muted-foreground">لا توجد ترجمات بعد.</div>;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-2.5 px-4 pb-3 pt-1">
        <div className="relative">
          <Search className="absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث في الترجمة..."
            className="h-9 rounded-full bg-muted/60 border-transparent ps-9 pe-9 text-xs focus-visible:bg-background"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              title="مسح البحث"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
          <span className="rounded-full bg-muted px-2.5 py-1">{captions.length} كلمة</span>
          {specialCount > 0 && (
            <span className="flex items-center gap-1 rounded-full bg-gold/10 px-2.5 py-1 text-gold">
              <Sparkles className="h-3 w-3" />
              {specialCount} كلمة مميزة
            </span>
          )}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1 px-3 pb-3">
          {visible.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              لا توجد نتائج لـ «{query}»
            </div>
          ) : (
            visible.map((word) => (
              <div key={word.id} ref={word.id === activeCaptionId ? activeRef : undefined}>
                <CaptionRow
                  word={word}
                  isActive={word.id === activeCaptionId}
                  highlight={highlightsByWordId?.get(word.id)}
                  onChange={handleRowChange}
                  onDelete={handleRowDelete}
                  onSeek={handleRowSeek}
                />
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
