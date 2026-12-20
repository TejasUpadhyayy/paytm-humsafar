/** The languages on offer. No imports, so the date helpers can use it without a cycle. */
export type Language = "en" | "hi" | "hinglish" | Regional;
export type Regional = "mr" | "gu" | "bn" | "ta" | "te" | "kn";

type Info = { code: Language; label: string; html: string; speech: string; intl: string; and: string };
const ENGLISH: Info = { code: "en", label: "English", html: "en", speech: "en-IN", intl: "en-IN", and: "and" };

/** `intl` keeps 0-9 digits everywhere, so amounts look the same in every language. */
export const LANGUAGES: Info[] = [
  ENGLISH,
  { code: "hi", label: "हिंदी", html: "hi", speech: "hi-IN", intl: "hi-IN", and: "और" },
  { code: "hinglish", label: "Hinglish", html: "hi-Latn", speech: "en-IN", intl: "en-IN", and: "aur" },
  { code: "mr", label: "मराठी", html: "mr", speech: "mr-IN", intl: "mr-IN-u-nu-latn", and: "आणि" },
  { code: "gu", label: "ગુજરાતી", html: "gu", speech: "gu-IN", intl: "gu-IN-u-nu-latn", and: "અને" },
  { code: "bn", label: "বাংলা", html: "bn", speech: "bn-IN", intl: "bn-IN-u-nu-latn", and: "আর" },
  { code: "ta", label: "தமிழ்", html: "ta", speech: "ta-IN", intl: "ta-IN-u-nu-latn", and: "மற்றும்" },
  { code: "te", label: "తెలుగు", html: "te", speech: "te-IN", intl: "te-IN-u-nu-latn", and: "మరియు" },
  { code: "kn", label: "ಕನ್ನಡ", html: "kn", speech: "kn-IN", intl: "kn-IN-u-nu-latn", and: "ಮತ್ತು" },
];
export const languageInfo = (lang: Language) => LANGUAGES.find((l) => l.code === lang) ?? ENGLISH;
