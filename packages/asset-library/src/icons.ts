import type { IconConcept } from "./types.js";

/**
 * Semantic icon catalogue v1.
 *
 * Deliberately small. A tight set of unmistakable concepts produces better
 * edits than a large set of near-synonyms: selection stays predictable, and the
 * same idea always gets the same icon within a video.
 *
 * These are concepts, not artwork. See `packs.ts` for how each is drawn.
 */

export const ICON_CATALOG: IconConcept[] = [
  {
    id: "warning",
    label: "Warning",
    tags: ["warning", "danger", "careful", "risk", "mistake", "avoid", "caution", "alert", "خطر", "تحذير", "خطأ", "احذر"],
    categories: ["warning", "problem", "failure", "objection"],
  },
  {
    id: "money",
    label: "Money",
    tags: ["money", "cost", "price", "revenue", "profit", "dollar", "pay", "cash", "budget", "مال", "سعر", "ربح", "تكلفة", "فلوس"],
    categories: ["money", "benefit", "statistic"],
  },
  {
    id: "growth",
    label: "Growth",
    tags: ["growth", "launch", "fast", "scale", "boost", "start", "grow", "نمو", "انطلاق", "سريع", "توسع"],
    categories: ["action", "benefit", "solution", "success"],
  },
  {
    id: "hot",
    label: "Trending",
    tags: ["hot", "trending", "urgent", "popular", "viral", "intense", "نار", "عاجل", "شائع", "منتشر"],
    categories: ["emotion", "call_to_action", "statistic"],
  },
  {
    id: "think",
    label: "Think",
    tags: ["think", "learn", "smart", "understand", "knowledge", "mind", "عقل", "تفكير", "تعلم", "فهم"],
    categories: ["definition", "instruction", "example"],
  },
  {
    id: "time",
    label: "Time",
    tags: ["time", "hours", "minutes", "wait", "duration", "deadline", "وقت", "ساعة", "مدة", "دقائق"],
    categories: ["time", "problem"],
  },
  {
    id: "date",
    label: "Date",
    tags: ["date", "day", "week", "month", "year", "schedule", "تاريخ", "شهر", "سنة", "اسبوع"],
    categories: ["time"],
  },
  {
    id: "increase",
    label: "Increase",
    tags: ["increase", "up", "better", "improve", "rise", "more", "double", "زيادة", "ارتفاع", "تحسن", "أكثر"],
    categories: ["statistic", "benefit", "success", "comparison"],
  },
  {
    id: "decrease",
    label: "Decrease",
    tags: ["decrease", "drop", "down", "worse", "lose", "fall", "less", "waste", "انخفاض", "خسارة", "تراجع", "أقل"],
    categories: ["statistic", "failure", "problem", "comparison"],
  },
  {
    id: "correct",
    label: "Correct",
    tags: ["yes", "correct", "done", "right", "success", "solved", "good", "نعم", "صح", "تم", "نجاح"],
    categories: ["success", "solution", "benefit"],
  },
  {
    id: "wrong",
    label: "Wrong",
    tags: ["no", "wrong", "stop", "never", "bad", "incorrect", "dont", "لا", "خطأ", "توقف", "ممنوع"],
    categories: ["failure", "warning", "problem", "objection"],
  },
  {
    id: "goal",
    label: "Goal",
    tags: ["goal", "aim", "focus", "objective", "precise", "target", "هدف", "تركيز", "غاية"],
    categories: ["solution", "instruction", "call_to_action"],
  },
  {
    id: "idea",
    label: "Idea",
    tags: ["idea", "tip", "insight", "solution", "discover", "trick", "فكرة", "حل", "نصيحة", "سر"],
    categories: ["solution", "definition", "example"],
  },
  {
    id: "people",
    label: "People",
    tags: ["people", "team", "customers", "users", "audience", "everyone", "businesses", "ناس", "فريق", "عملاء", "جمهور", "أسرة"],
    categories: ["example", "story", "statistic"],
  },
  {
    id: "phone",
    label: "Phone",
    tags: ["phone", "mobile", "call", "scroll", "app", "device", "social", "هاتف", "موبايل", "تطبيق"],
    categories: ["action", "example", "problem"],
  },
  {
    id: "quality",
    label: "Quality",
    tags: ["best", "quality", "favorite", "rating", "premium", "top", "أفضل", "نجمة", "تقييم", "ممتاز"],
    categories: ["benefit", "success", "quote"],
  },
  {
    id: "care",
    label: "Care",
    tags: ["love", "care", "charity", "give", "help", "kind", "donate", "حب", "عطاء", "خير", "مساعدة", "تبرع"],
    categories: ["emotion", "benefit", "story"],
  },
  {
    id: "question",
    label: "Question",
    tags: ["question", "why", "how", "what", "ask", "wonder", "سؤال", "لماذا", "كيف", "ماذا"],
    categories: ["question", "definition"],
  },
  {
    id: "steps",
    label: "Steps",
    tags: ["steps", "list", "items", "points", "order", "first", "خطوات", "قائمة", "نقاط", "أولا"],
    categories: ["list", "instruction", "example"],
  },
  {
    id: "secure",
    label: "Secure",
    tags: ["secure", "safe", "private", "protect", "lock", "trust", "أمان", "حماية", "قفل", "ثقة"],
    categories: ["benefit", "solution", "warning"],
  },
  {
    id: "attention",
    label: "Attention",
    tags: ["look", "watch", "attention", "notice", "see", "انظر", "انتبه", "شاهد"],
    categories: ["transition", "emotion", "call_to_action"],
  },
  {
    id: "follow",
    label: "Follow",
    tags: ["below", "link", "comment", "follow", "subscribe", "share", "تحت", "اشترك", "شارك", "متابعة"],
    categories: ["call_to_action"],
  },
];

export const ICON_CONCEPT_IDS: ReadonlySet<string> = new Set(ICON_CATALOG.map((c) => c.id));
