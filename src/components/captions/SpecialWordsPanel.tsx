import { Sparkles } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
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
  sample: string;
}> = [
  { key: "warning", label: "تحذير", sample: "خطر" },
  { key: "success", label: "نجاح", sample: "ممتاز" },
  { key: "money", label: "مال", sample: "أرباح" },
  { key: "accent", label: "تأكيد", sample: "مهم" },
  { key: "secondary", label: "ثانوي", sample: "ملاحظة" },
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
      <div className="p-4 space-y-5 text-sm">
        <section>
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5" />
            <Label>الكلمات المميزة</Label>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            الكلمات التي يبرزها الذكاء الاصطناعي داخل الترجمة (تحذير، نجاح، مبالغ مالية...). اختر
            طريقة إبرازها ولوّنها كما تريد.
          </p>
        </section>

        <Separator />

        {/* ─── Theme picker with live sample ─────────────────────────── */}
        <section className="space-y-2">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            أسلوب الإبراز
          </Label>
          <div className="grid grid-cols-1 gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange({ caption: { highlightTheme: t.id } })}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-right transition-colors ${
                  theme === t.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                }`}
              >
                <div>
                  <div className="text-xs font-medium">{t.label}</div>
                  <div className="text-[11px] text-muted-foreground">{t.hint}</div>
                </div>
                <span
                  className="text-xs font-bold"
                  style={decorationStyle(t.id === "auto" ? "marker" : t.id, palette.warning)}
                >
                  كلمة
                </span>
              </button>
            ))}
          </div>
        </section>

        <Separator />

        {/* ─── Live preview strip ────────────────────────────────────── */}
        <section className="space-y-2">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">معاينة</Label>
          <div
            dir="rtl"
            className="rounded-lg bg-black px-4 py-5 flex flex-wrap justify-center gap-x-2 gap-y-1.5 text-white font-extrabold text-base"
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

        <Separator />

        {/* ─── Semantic colors ────────────────────────────────────────── */}
        <section className="space-y-3">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">الألوان</Label>
          {ROLES.map((role) => (
            <ColorRow
              key={role.key}
              label={role.label}
              value={palette[role.key]}
              onChange={(v) => onChange({ palette: { [role.key]: v } })}
            />
          ))}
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
