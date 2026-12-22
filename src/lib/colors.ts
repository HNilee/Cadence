export interface EventTone {
  bg: string;
  text: string;
  border: string;
  swatch: string;
}

/**
 * Apple Calendar semantic system palette mapped to Google Calendar colorId ("1"-"11").
 * High contrast in both macOS/iOS Light and Dark modes.
 */
export const EVENT_COLOR_OPTIONS: Array<{ id: string; labelId: string; labelEn: string; tone: EventTone }> = [
  {
    id: "",
    labelId: "Biru Sistem",
    labelEn: "System Blue",
    tone: {
      bg: "bg-[#007aff]/12 dark:bg-[#0a84ff]/22",
      text: "text-[#004ea8] dark:text-[#7cc0ff]",
      border: "border-[#007aff]/20 dark:border-[#0a84ff]/35",
      swatch: "#007aff",
    },
  },
  {
    id: "9",
    labelId: "Indigo",
    labelEn: "Indigo",
    tone: {
      bg: "bg-[#5856d6]/12 dark:bg-[#5e5ce6]/24",
      text: "text-[#3634a3] dark:text-[#b2b0ff]",
      border: "border-[#5856d6]/20 dark:border-[#5e5ce6]/35",
      swatch: "#5856d6",
    },
  },
  {
    id: "10",
    labelId: "Hijau",
    labelEn: "Green",
    tone: {
      bg: "bg-[#34c759]/14 dark:bg-[#30d158]/20",
      text: "text-[#176b2c] dark:text-[#7ee89a]",
      border: "border-[#34c759]/24 dark:border-[#30d158]/32",
      swatch: "#34c759",
    },
  },
  {
    id: "5",
    labelId: "Kuning",
    labelEn: "Amber",
    tone: {
      bg: "bg-[#ff9500]/15 dark:bg-[#ff9f0a]/22",
      text: "text-[#8a4d00] dark:text-[#ffd07a]",
      border: "border-[#ff9500]/26 dark:border-[#ff9f0a]/35",
      swatch: "#ff9500",
    },
  },
  {
    id: "11",
    labelId: "Merah",
    labelEn: "Red",
    tone: {
      bg: "bg-[#ff3b30]/12 dark:bg-[#ff453a]/22",
      text: "text-[#a6140c] dark:text-[#ff9c96]",
      border: "border-[#ff3b30]/22 dark:border-[#ff453a]/34",
      swatch: "#ff3b30",
    },
  },
  {
    id: "3",
    labelId: "Ungu",
    labelEn: "Purple",
    tone: {
      bg: "bg-[#af52de]/13 dark:bg-[#bf5af2]/22",
      text: "text-[#6e2294] dark:text-[#e3a8ff]",
      border: "border-[#af52de]/22 dark:border-[#bf5af2]/34",
      swatch: "#af52de",
    },
  },
  {
    id: "6",
    labelId: "Grafit",
    labelEn: "Graphite",
    tone: {
      bg: "bg-[#8e8e93]/15 dark:bg-[#8e8e93]/24",
      text: "text-[#3a3a3c] dark:text-[#e5e5ea]",
      border: "border-[#8e8e93]/24 dark:border-[#8e8e93]/35",
      swatch: "#8e8e93",
    },
  },
];

const FALLBACK_TONE = EVENT_COLOR_OPTIONS[0].tone;

export function getEventTone(colorId?: string): EventTone {
  if (!colorId) return FALLBACK_TONE;
  const exact = EVENT_COLOR_OPTIONS.find((opt) => opt.id === colorId);
  if (exact) return exact.tone;

  const fallbackMap: Record<string, string> = {
    "1": "3",
    "2": "10",
    "4": "11",
    "7": "9",
    "8": "6",
  };
  const mappedId = fallbackMap[colorId];
  return EVENT_COLOR_OPTIONS.find((opt) => opt.id === mappedId)?.tone || FALLBACK_TONE;
}
