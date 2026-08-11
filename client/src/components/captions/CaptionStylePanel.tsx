import type { ReactNode } from "react";
import { Type, Palette as PaletteIcon, PenTool, MoveVertical, Wand2, Rows3 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import type { CaptionStyle, CaptionGrouping } from "@/types/captions";
import { FONT_OPTIONS, STYLE_PRESETS, GROUPING_PRESETS } from "@/types/captions";
import { ScrollArea } from "@/components/ui/scroll-area";

type Props = {
  style: CaptionStyle;
  grouping: CaptionGrouping;
  onStyleChange: (style: CaptionStyle) => void;
  onGroupingChange: (grouping: CaptionGrouping) => void;
};

const GROUPING_LABELS: Record<"fast" | "balanced" | "readable", string> = {
  fast: "سريع",
  balanced: "متوازن",
  readable: "سهل القراءة",
};

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Type;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-3.5 shadow-sm">
      <div className="flex items-center gap-2">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="h-3.5 w-3.5" />
        </div>
        <Label className="text-xs font-bold text-foreground">{title}</Label>
      </div>
      {children}
    </section>
  );
}

export function CaptionStylePanel({ style, grouping, onStyleChange, onGroupingChange }: Props) {
  function updateStyle(patch: Partial<CaptionStyle>) {
    onStyleChange({ ...style, ...patch });
  }

  function applyPreset(preset: (typeof STYLE_PRESETS)[number]) {
    onStyleChange({ ...style, ...preset.style });
  }

  function applyGroupingPreset(preset: keyof typeof GROUPING_PRESETS) {
    onGroupingChange({ ...GROUPING_PRESETS[preset], preset });
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-3 text-sm">
        {/* ─── Visual presets — live mini previews, not plain labels ─── */}
        <section className="space-y-2.5 rounded-2xl border bg-gradient-to-b from-muted/40 to-transparent p-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gold/15 text-gold">
              <Wand2 className="h-3.5 w-3.5" />
            </div>
            <Label className="text-xs font-bold text-foreground">أنماط جاهزة</Label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {STYLE_PRESETS.map((p) => {
              const s = p.style;
              const bgOpacity = s.backgroundOpacity ?? 0;
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="group flex flex-col items-center gap-1.5 rounded-xl border border-transparent bg-card p-1.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md"
                >
                  <div className="flex h-14 w-full items-center justify-center overflow-hidden rounded-lg bg-black">
                    <span
                      className="px-1.5 py-0.5 text-[13px] font-bold leading-none"
                      style={{
                        fontFamily: s.fontFamily,
                        color: s.textColor ?? "#fff",
                        textTransform: s.textTransform,
                        backgroundColor: `${s.backgroundColor ?? "#000000"}${Math.round(
                          bgOpacity * 255,
                        )
                          .toString(16)
                          .padStart(2, "0")}`,
                        textShadow: s.shadowEnabled ? "0 1px 4px rgba(0,0,0,0.9)" : undefined,
                      }}
                    >
                      كل <span style={{ color: s.activeWordColor ?? "#fff" }}>ليلة</span>
                    </span>
                  </div>
                  <span className="text-[10px] font-medium text-muted-foreground group-hover:text-foreground">
                    {p.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* ─── Font ───────────────────────────────────────────────── */}
        <SectionCard icon={Type} title="الخط">
          <div>
            <Label className="text-xs text-muted-foreground">نوع الخط</Label>
            <Select value={style.fontFamily} onValueChange={(v) => updateStyle({ fontFamily: v })}>
              <SelectTrigger className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FONT_OPTIONS.map((f) => (
                  <SelectItem key={f} value={f} className="text-xs">
                    {f.split(",")[0]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">الحجم: {style.fontSize}px</Label>
            <Slider
              className="mt-1"
              min={24}
              max={120}
              step={2}
              value={[style.fontSize]}
              onValueChange={([v]) => updateStyle({ fontSize: v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs text-muted-foreground">أحرف كبيرة</Label>
            <Switch
              checked={style.textTransform === "uppercase"}
              onCheckedChange={(v) => updateStyle({ textTransform: v ? "uppercase" : "none" })}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              تباعد الأحرف: {style.letterSpacing}px
            </Label>
            <Slider
              className="mt-1"
              min={-2}
              max={20}
              step={0.5}
              value={[style.letterSpacing]}
              onValueChange={([v]) => updateStyle({ letterSpacing: v })}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">
              تباعد الكلمات: {style.wordSpacing}px
            </Label>
            <Slider
              className="mt-1"
              min={0}
              max={60}
              step={2}
              value={[style.wordSpacing]}
              onValueChange={([v]) => updateStyle({ wordSpacing: v })}
            />
          </div>
        </SectionCard>

        {/* ─── Colors ─────────────────────────────────────────────── */}
        <SectionCard icon={PaletteIcon} title="الألوان">
          <ColorRow
            label="لون النص"
            value={style.textColor}
            onChange={(v) => updateStyle({ textColor: v })}
          />
          <ColorRow
            label="الكلمة النشطة"
            value={style.activeWordColor}
            onChange={(v) => updateStyle({ activeWordColor: v })}
          />
          <ColorRow
            label="الخلفية"
            value={style.backgroundColor}
            onChange={(v) => updateStyle({ backgroundColor: v })}
          />
          <div>
            <Label className="text-xs text-muted-foreground">
              شفافية الخلفية: {Math.round(style.backgroundOpacity * 100)}%
            </Label>
            <Slider
              className="mt-1"
              min={0}
              max={1}
              step={0.05}
              value={[style.backgroundOpacity]}
              onValueChange={([v]) => updateStyle({ backgroundOpacity: v })}
            />
          </div>
        </SectionCard>

        {/* ─── Stroke & shadow ────────────────────────────────────── */}
        <SectionCard icon={PenTool} title="الحدود والظل">
          <ColorRow
            label="لون الحدود"
            value={style.strokeColor}
            onChange={(v) => updateStyle({ strokeColor: v })}
          />
          <div>
            <Label className="text-xs text-muted-foreground">
              سمك الحدود: {style.strokeWidth}px
            </Label>
            <Slider
              className="mt-1"
              min={0}
              max={8}
              step={0.5}
              value={[style.strokeWidth]}
              onValueChange={([v]) => updateStyle({ strokeWidth: v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-xs text-muted-foreground">ظل النص</Label>
            <Switch
              checked={style.shadowEnabled}
              onCheckedChange={(v) => updateStyle({ shadowEnabled: v })}
            />
          </div>
        </SectionCard>

        {/* ─── Position & alignment ────────────────────────────────── */}
        <SectionCard icon={MoveVertical} title="الموضع">
          <div>
            <Label className="text-xs text-muted-foreground">
              الموضع الرأسي: {style.verticalPosition}%
            </Label>
            <Slider
              className="mt-1"
              min={10}
              max={95}
              step={1}
              value={[style.verticalPosition]}
              onValueChange={([v]) => updateStyle({ verticalPosition: v })}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">أقصى عرض: {style.maxWidth}%</Label>
            <Slider
              className="mt-1"
              min={40}
              max={100}
              step={5}
              value={[style.maxWidth]}
              onValueChange={([v]) => updateStyle({ maxWidth: v })}
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">محاذاة النص</Label>
            <Select
              value={style.textAlign}
              onValueChange={(v) => updateStyle({ textAlign: v as CaptionStyle["textAlign"] })}
            >
              <SelectTrigger className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="left">يسار</SelectItem>
                <SelectItem value="center">وسط</SelectItem>
                <SelectItem value="right">يمين</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </SectionCard>

        {/* ─── Animation & direction ──────────────────────────────── */}
        <SectionCard icon={Wand2} title="الحركة">
          <div>
            <Label className="text-xs text-muted-foreground">حركة الكلمات</Label>
            <Select
              value={style.animation}
              onValueChange={(v) => updateStyle({ animation: v as CaptionStyle["animation"] })}
            >
              <SelectTrigger className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">بدون</SelectItem>
                <SelectItem value="pop">تكبير</SelectItem>
                <SelectItem value="fade">تلاشٍ</SelectItem>
                <SelectItem value="slide">انزلاق</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">اتجاه النص</Label>
            <Select
              value={style.direction}
              onValueChange={(v) => updateStyle({ direction: v as CaptionStyle["direction"] })}
            >
              <SelectTrigger className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">اكتشاف تلقائي</SelectItem>
                <SelectItem value="ltr">من اليسار لليمين (LTR)</SelectItem>
                <SelectItem value="rtl">من اليمين لليسار (RTL)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">ملاءمة الفيديو</Label>
            <Select
              value={style.videoFit}
              onValueChange={(v) => updateStyle({ videoFit: v as CaptionStyle["videoFit"] })}
            >
              <SelectTrigger className="mt-1 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contain">احتواء كامل</SelectItem>
                <SelectItem value="cover">تغطية كاملة</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </SectionCard>

        {/* ─── Grouping preset ────────────────────────────────────── */}
        <SectionCard icon={Rows3} title="تجميع الترجمة">
          <div className="flex gap-2">
            {(["fast", "balanced", "readable"] as const).map((p) => (
              <Button
                key={p}
                variant={grouping.preset === p ? "default" : "outline"}
                size="sm"
                className={`h-7 flex-1 rounded-full text-xs ${
                  grouping.preset === p ? "bg-gradient-to-r from-primary to-green-mid" : ""
                }`}
                onClick={() => applyGroupingPreset(p)}
              >
                {GROUPING_LABELS[p]}
              </Button>
            ))}
          </div>
        </SectionCard>
      </div>
    </ScrollArea>
  );
}

export function ColorRow({
  label,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Swatch-only, no label — for embedding inside another row (e.g. a role card). */
  compact?: boolean;
}) {
  const swatch = (
    <div className="flex items-center gap-2 rounded-full bg-muted/60 py-1 pe-2.5 ps-1">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-6 w-6 cursor-pointer rounded-full border-0 p-0 bg-transparent ring-1 ring-black/10"
        style={{ appearance: "none" }}
      />
      <span className="font-mono text-xs text-muted-foreground">{value}</span>
    </div>
  );

  if (compact) return swatch;

  return (
    <div className="flex items-center justify-between">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {swatch}
    </div>
  );
}
