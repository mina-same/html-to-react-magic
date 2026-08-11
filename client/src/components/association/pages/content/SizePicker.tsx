import { useState } from "react";
import {
  PLATFORMS,
  CUSTOM_PLATFORM,
  CUSTOM_MIN,
  CUSTOM_MAX,
  clampCustom,
  findPreset,
  ratioLabel,
  type PlatformId,
  type SizePreset,
} from "./imagePresets";

/**
 * Miniature preview of a preset's aspect ratio, scaled so every shape fits
 * inside the same box — this is what makes the grid readable at a glance
 * (portrait/square/landscape are told apart by silhouette, not by reading
 * the numbers).
 */
function RatioThumb({
  width,
  height,
  color,
  selected,
}: {
  width: number;
  height: number;
  color: string;
  selected: boolean;
}) {
  const BOX = 46;
  const scale = Math.min(BOX / width, BOX / height);
  return (
    <div
      style={{
        width: BOX,
        height: BOX,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: Math.max(9, Math.round(width * scale)),
          height: Math.max(9, Math.round(height * scale)),
          borderRadius: 4,
          border: `2px solid ${selected ? color : "#cbd5e1"}`,
          background: selected ? `${color}1a` : "#f8fafc",
          transition: "all .18s",
        }}
      />
    </div>
  );
}

function PresetCard({
  preset,
  color,
  selected,
  onSelect,
}: {
  preset: SizePreset;
  color: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className="cg-preset"
      data-sel={selected}
      onClick={onSelect}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 7,
        padding: "12px 8px 10px",
        borderRadius: 12,
        cursor: "pointer",
        textAlign: "center",
        fontFamily: "'Tajawal',Cairo,sans-serif",
        border: `1.5px solid ${selected ? color : "#e8ecef"}`,
        background: selected ? `${color}0f` : "white",
        boxShadow: selected ? `0 4px 14px ${color}26` : "0 1px 3px rgba(0,0,0,.04)",
        transition: "all .18s",
      }}
    >
      <RatioThumb width={preset.width} height={preset.height} color={color} selected={selected} />
      <span
        style={{
          fontSize: ".75rem",
          fontWeight: 700,
          color: selected ? color : "#334155",
          lineHeight: 1.3,
        }}
      >
        {preset.label}
      </span>
      <span style={{ fontSize: ".66rem", color: "#94a3b8", fontFamily: "monospace" }}>
        {preset.width}×{preset.height}
      </span>
      <span
        style={{
          fontSize: ".6rem",
          fontWeight: 800,
          padding: "2px 7px",
          borderRadius: 999,
          color: selected ? "white" : "#64748b",
          background: selected ? color : "#f1f5f9",
          letterSpacing: ".02em",
        }}
      >
        {preset.ratio}
      </span>
    </button>
  );
}

export interface SizePickerProps {
  /** Selected preset id, or the literal "custom". */
  presetId: string;
  customWidth: number;
  customHeight: number;
  disabled?: boolean;
  onChangePreset: (presetId: string) => void;
  onChangeCustom: (size: { width: number; height: number }) => void;
}

/**
 * Platform-first size picker: the user taps a network, then the use case on
 * that network. Deliberately two steps — a flat list of ~20 pixel sizes is
 * exactly the thing this replaces.
 */
export default function SizePicker({
  presetId,
  customWidth,
  customHeight,
  disabled = false,
  onChangePreset,
  onChangeCustom,
}: SizePickerProps) {
  const selectedPreset = findPreset(presetId);
  const initialPlatform: PlatformId =
    presetId === "custom" ? "custom" : (selectedPreset?.platform ?? "facebook");
  const [openPlatform, setOpenPlatform] = useState<PlatformId>(initialPlatform);
  const [lockRatio, setLockRatio] = useState(true);

  const platform =
    openPlatform === "custom"
      ? CUSTOM_PLATFORM
      : (PLATFORMS.find((pl) => pl.id === openPlatform) ?? PLATFORMS[0]);
  const chips = [...PLATFORMS, CUSTOM_PLATFORM];

  // Keep the ratio pinned to whatever it was when the lock was engaged, so
  // typing into one field drives the other instead of drifting.
  const applyCustom = (next: { width?: number; height?: number }) => {
    const ratio = customWidth / customHeight;
    if (next.width !== undefined) {
      const width = clampCustom(next.width);
      onChangeCustom({
        width,
        height: lockRatio ? clampCustom(width / ratio) : customHeight,
      });
      return;
    }
    if (next.height !== undefined) {
      const height = clampCustom(next.height);
      onChangeCustom({
        width: lockRatio ? clampCustom(height * ratio) : customWidth,
        height,
      });
    }
  };

  return (
    <div
      style={{
        marginBottom: 14,
        borderRadius: 14,
        border: "1.5px solid #e8ecef",
        background: "white",
        overflow: "hidden",
        opacity: disabled ? 0.55 : 1,
        pointerEvents: disabled ? "none" : "auto",
        transition: "opacity .2s",
      }}
    >
      {/* Header + current choice */}
      <div
        style={{
          padding: "11px 16px",
          background: "#f8fafc",
          borderBottom: "1px solid #eef2f6",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <span
          style={{
            fontSize: ".72rem",
            fontWeight: 800,
            color: "#475569",
            letterSpacing: ".04em",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span>📐</span> مقاس الصورة
        </span>
        <span
          style={{
            fontSize: ".68rem",
            fontWeight: 700,
            color: platform.color,
            background: `${platform.color}14`,
            border: `1px solid ${platform.color}33`,
            padding: "3px 10px",
            borderRadius: 999,
            fontFamily: "monospace",
          }}
        >
          {presetId === "custom"
            ? `${clampCustom(customWidth)}×${clampCustom(customHeight)} · ${ratioLabel(clampCustom(customWidth), clampCustom(customHeight))}`
            : selectedPreset
              ? `${selectedPreset.width}×${selectedPreset.height} · ${selectedPreset.ratio}`
              : "—"}
        </span>
      </div>

      {/* Step 1 — platform */}
      <div style={{ padding: "12px 14px 4px" }}>
        <div
          style={{
            fontSize: ".64rem",
            fontWeight: 800,
            color: "#94a3b8",
            marginBottom: 8,
            letterSpacing: ".05em",
          }}
        >
          ١ · اختر المنصة
        </div>
        <div
          style={{
            display: "flex",
            gap: 7,
            overflowX: "auto",
            paddingBottom: 6,
            scrollbarWidth: "thin",
          }}
        >
          {chips.map((pl) => {
            const active = pl.id === openPlatform;
            // A platform is "in use" when the currently applied size belongs
            // to it — highlighted even while the user browses another chip.
            const inUse =
              pl.id === "custom" ? presetId === "custom" : selectedPreset?.platform === pl.id;
            return (
              <button
                key={pl.id}
                type="button"
                className="cg-chip"
                onClick={() => {
                  setOpenPlatform(pl.id);
                  if (pl.id === "custom") onChangePreset("custom");
                  else if (pl.presets[0] && selectedPreset?.platform !== pl.id) {
                    onChangePreset(pl.presets[0].id);
                  }
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  flexShrink: 0,
                  padding: "7px 13px",
                  borderRadius: 999,
                  cursor: "pointer",
                  fontFamily: "'Tajawal',Cairo,sans-serif",
                  fontSize: ".74rem",
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  color: active ? "white" : inUse ? pl.color : "#475569",
                  background: active ? pl.color : inUse ? `${pl.color}14` : "#f1f5f9",
                  border: `1.5px solid ${active ? pl.color : inUse ? `${pl.color}44` : "transparent"}`,
                  boxShadow: active ? `0 3px 10px ${pl.color}3d` : "none",
                  transition: "all .18s",
                }}
              >
                <span style={{ fontSize: ".85rem" }}>{pl.icon}</span>
                {pl.label}
                {inUse && !active && <span style={{ fontSize: ".7rem" }}>●</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2 — use case on that platform */}
      <div style={{ padding: "8px 14px 14px" }}>
        <div
          style={{
            fontSize: ".64rem",
            fontWeight: 800,
            color: "#94a3b8",
            marginBottom: 9,
            letterSpacing: ".05em",
          }}
        >
          ٢ · اختر الاستخدام
        </div>

        {openPlatform === "custom" ? (
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: 10,
              flexWrap: "wrap",
              padding: "12px 14px",
              borderRadius: 12,
              background: "#f8fafc",
              border: "1.5px dashed #e2e8f0",
            }}
          >
            {[
              { key: "width" as const, label: "العرض", value: customWidth },
              { key: "height" as const, label: "الارتفاع", value: customHeight },
            ].map((field) => (
              <label key={field.key} style={{ display: "block" }}>
                <span
                  style={{
                    display: "block",
                    fontSize: ".66rem",
                    fontWeight: 700,
                    color: "#64748b",
                    marginBottom: 5,
                  }}
                >
                  {field.label} (بكسل)
                </span>
                <input
                  type="number"
                  min={CUSTOM_MIN}
                  max={CUSTOM_MAX}
                  value={field.value}
                  onChange={(e) => applyCustom({ [field.key]: Number(e.target.value) })}
                  style={{
                    width: 96,
                    padding: "8px 10px",
                    borderRadius: 9,
                    border: "1.5px solid #e2e8f0",
                    fontSize: ".82rem",
                    fontWeight: 700,
                    color: "#0f172a",
                    fontFamily: "monospace",
                    outline: "none",
                    background: "white",
                  }}
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => setLockRatio((v) => !v)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "9px 13px",
                borderRadius: 9,
                cursor: "pointer",
                fontFamily: "'Tajawal',Cairo,sans-serif",
                fontSize: ".72rem",
                fontWeight: 700,
                color: lockRatio ? "#16a34a" : "#64748b",
                background: lockRatio ? "#f0fdf4" : "white",
                border: `1.5px solid ${lockRatio ? "#bbf7d0" : "#e2e8f0"}`,
                transition: "all .18s",
              }}
            >
              {lockRatio ? "🔒" : "🔓"} ثبّت النسبة
            </button>
            <RatioThumb
              width={clampCustom(customWidth)}
              height={clampCustom(customHeight)}
              color={CUSTOM_PLATFORM.color}
              selected
            />
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill,minmax(112px,1fr))",
              gap: 9,
            }}
          >
            {platform.presets.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                color={platform.color}
                selected={preset.id === presetId}
                onSelect={() => onChangePreset(preset.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
