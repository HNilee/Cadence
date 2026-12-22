export interface EventTone {
  bg: string;
  text: string;
  border: string;
  swatch: string;
}

/**
 * Muted editorial palette mapped to Google Calendar colorId values ("1"-"11").
 * Guarantees strong legibility in both light and dark modes.
 */
export const EVENT_COLOR_OPTIONS: Array<{ id: string; labelId: string; labelEn: string; tone: EventTone }> = [
  {
    id: "",
    labelId: "Netral",
    labelEn: "Neutral",
    tone: {
      bg: "bg-[#f0eee9] dark:bg-[#252420]",
      text: "text-[#262420] dark:text-[#eceae3]",
      border: "border-[#dcd8cf] dark:border-[#3c3a34]",
      swatch: "#6b675f",
    },
  },
  {
    id: "9",
    labelId: "Biru Batu",
    labelEn: "Slate Blue",
    tone: {
      bg: "bg-[#e7f0f7] dark:bg-[#182633]",
      text: "text-[#164166] dark:text-[#b7d6f0]",
      border: "border-[#c3d9ea] dark:border-[#284259]",
      swatch: "#2c6496",
    },
  },
  {
    id: "10",
    labelId: "Sage",
    labelEn: "Sage",
    tone: {
      bg: "bg-[#e8f2e7] dark:bg-[#1a291b]",
      text: "text-[#234d26] dark:text-[#b8deb9]",
      border: "border-[#c6dfc4] dark:border-[#2c472e]",
      swatch: "#3b7540",
    },
  },
  {
    id: "5",
    labelId: "Pasir",
    labelEn: "Sand",
    tone: {
      bg: "bg-[#faf0d7] dark:bg-[#2d2514]",
      text: "text-[#6b4800] dark:text-[#f0d28c]",
      border: "border-[#e8d29c] dark:border-[#4d3e1e]",
      swatch: "#a87616",
    },
  },
  {
    id: "11",
    labelId: "Mawar",
    labelEn: "Rose",
    tone: {
      bg: "bg-[#fbe9e8] dark:bg-[#311a1a]",
      text: "text-[#7e2220] dark:text-[#f2bbb9]",
      border: "border-[#ecc7c5] dark:border-[#542c2b]",
      swatch: "#a83835",
    },
  },
  {
    id: "3",
    labelId: "Lavender",
    labelEn: "Lavender",
    tone: {
      bg: "bg-[#efebf8] dark:bg-[#241d33]",
      text: "text-[#463175] dark:text-[#d1c1f0]",
      border: "border-[#d4c8eb] dark:border-[#3e3159]",
      swatch: "#674ca3",
    },
  },
  {
    id: "6",
    labelId: "Terakota",
    labelEn: "Terracotta",
    tone: {
      bg: "bg-[#fdefe6] dark:bg-[#311e14]",
      text: "text-[#8a3208] dark:text-[#f5c4a9]",
      border: "border-[#f0cbb4] dark:border-[#543421]",
      swatch: "#c2410c",
    },
  },
];

const FALLBACK_TONE = EVENT_COLOR_OPTIONS[0].tone;

export function getEventTone(colorId?: string): EventTone {
  if (!colorId) return FALLBACK_TONE;
  const exact = EVENT_COLOR_OPTIONS.find((opt) => opt.id === colorId);
  if (exact) return exact.tone;

  // Map extra Google Calendar colorIds deterministically into our cohesive editorial palette.
  const fallbackMap: Record<string, string> = {
    "1": "3",
    "2": "10",
    "4": "11",
    "7": "9",
    "8": "",
  };
  const mappedId = fallbackMap[colorId];
  return EVENT_COLOR_OPTIONS.find((opt) => opt.id === mappedId)?.tone || FALLBACK_TONE;
}
