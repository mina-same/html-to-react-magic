import { Sparkles, TriangleAlert, CircleCheck, DollarSign, Star, Tag } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ColorRow } from "./CaptionStylePanel";
import type { CaptionStyle as TimelineCaptionStyle, Palette } from "@engine/timeline-schema";

type Props = {
  caption: TimelineCaptionStyle;
  palette: Palette;
  onChange: (patch: {
    caption?: Partial<TimelineCaptionStyle>;
    palette?: Partial<Palette>;
  }) => void;
};

const THEMES: Array<{
  id: TimelineCaptionStyle["highlightTheme"];
  label: string;
  hint: string;
}> = [
  { id: "auto", label: "تلقائي", hint: "الذكاء الاصطناعي يختار لكل كلمة" },
  { id: "marker", label: "تظليل", hint: "خلفية لونية صلبة" },
  { id: "underline", label: "تسطير", hint: "خط ملوّن أسفل الكلمة" },
  { id: "glow", label: "توهّج", hint: "لون النص مع وهج خفيف" },
  { id: "outline", label: "إطار", hint: "حدود ملوّنة وتعبئة خفيفة" },
];

const ROLES: Array<{
  key: keyof Pick<Palette, "warning" | "success" | "money" | "accent" | "secondary">;
  label: string;
  icon: typeof TriangleAlert;
}> = [
  { key: "warning", label: "تحذير", icon: TriangleAlert },
  { key: "success", label: "نجاح", icon: CircleCheck },
  { key: "money", label: "مال", icon: DollarSign },
  { key: "accent", label: "تأكيد", icon: Star },
  { key: "secondary", label: "ثانوي", icon: Tag },
];

function decorationStyle(
  theme: TimelineCaptionStyle["highlightTheme"],
  color: string,
): React.CSSProperties {
  switch (theme) {
    case "marker":
      return { backgroundColor: color, color: "#111111", padding: "0 6px", borderRadius: 4 };
    case "underline":
      return { color, borderBottom: `3px solid ${color}`, paddingBottom: 1 };
    case "glow":
      return { color, textShadow: `0 0 10px ${color}` };
    case "outline":
      return {
        color,
        border: `2px solid ${color}`,
        padding: "0 6px",
        borderRadius: 4,
        backgroundColor: `${color}24`,
      };
    default:
      return { color, borderBottom: `3px solid ${color}` };
  }
}

export function SpecialWordsPanel({ caption, palette, onChange }: Props) {
  const theme = caption.highlightTheme;

  return (
    <ScrollArea className="h-full">
      <div className="p-4 space-y-3 text-sm">
        {/* ─── Hero banner ────────────────────────────────────────── */}
        <section className="flex items-start gap-3 rounded-2xl bg-gradient-to-br from-gold/15 via-gold/5 to-transparent p-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <Label className="text-xs font-bold text-foreground">الكلمات المميزة</Label>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              الكلمات التي يبرزها الذكاء الاصطناعي داخل الترجمة (تحذير، نجاح، مبالغ مالية...). اختر
              طريقة إبرازها ولوّنها كما تريد.
            </p>
          </div>
        </section>

        {/* ─── Theme picker with live sample ─────────────────────────── */}
        <section className="space-y-2 rounded-2xl border bg-card p-3.5 shadow-sm">
          <Label className="text-xs font-bold text-foreground">أسلوب الإبراز</Label>
          <div className="grid grid-cols-2 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange({ caption: { highlightTheme: t.id } })}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition-all ${
                  theme === t.id
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-transparent bg-muted/40 hover:bg-muted/70"
                }`}
              >
                <span
                  className="flex h-9 w-full items-center justify-center rounded-lg bg-black text-sm font-bold"
                  style={decorationStyle(t.id === "auto" ? "marker" : t.id, palette.warning)}
                >
                  كلمة
                </span>
                <div>
                  <div className="text-xs font-medium">{t.label}</div>
                  <div className="text-[10px] text-muted-foreground">{t.hint}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* ─── Live preview strip ────────────────────────────────────── */}
        <section className="space-y-2 rounded-2xl border bg-card p-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold text-foreground">معاينة</Label>
            <span className="flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">
              <span className="h-1.5 w-1.5 rounded-full bg-destructive animate-pulse-gold" />
              مباشر
            </span>
          </div>
          <div
            dir="rtl"
            className="rounded-xl bg-black px-4 py-5 flex flex-wrap justify-center gap-x-2 gap-y-1.5 text-white font-extrabold text-base shadow-inner"
            style={{ textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}
          >
            <span>كل</span>
            <span>ليلة</span>
            <span style={decorationStyle(theme === "auto" ? "marker" : theme, palette.warning)}>
              يتصفح
            </span>
            <span>الناس</span>
            <span style={decorationStyle(theme === "auto" ? "underline" : theme, palette.money)}>
              هواتفهم
            </span>
          </div>
        </section>

        {/* ─── Semantic colors ────────────────────────────────────────── */}
        <section className="space-y-2.5 rounded-2xl border bg-card p-3.5 shadow-sm">
          <Label className="text-xs font-bold text-foreground">الألوان</Label>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map((role) => (
              <div
                key={role.key}
                className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 p-2"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <role.icon
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: palette[role.key] }}
                  />
                  <span className="truncate text-xs font-medium">{role.label}</span>
                </div>
                <ColorRow
                  label=""
                  value={palette[role.key]}
                  onChange={(v) => onChange({ palette: { [role.key]: v } })}
                  compact
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs text-muted-foreground"
              onClick={() =>
                onChange({
                  palette: {
                    warning: "#FF4D4D",
                    success: "#3ED598",
                    money: "#FFC94A",
                  },
                })
              }
            >
              إعادة الألوان الافتراضية
            </Button>
          </div>
        </section>
      </div>
    </ScrollArea>
  );
}
