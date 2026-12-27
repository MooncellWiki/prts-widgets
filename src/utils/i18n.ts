export enum LANGUAGES {
  EN = "en",
  JA = "ja",
  KO = "ko",
  ZH_TW = "zh-tw",
  ZH = "zh",
}

export function getLanguage() {
  if (typeof navigator === "undefined" || !navigator.language)
    return LANGUAGES.ZH;
  const language = navigator.language.toLowerCase();
  const locales = [
    LANGUAGES.EN,
    LANGUAGES.JA,
    LANGUAGES.KO,
    LANGUAGES.ZH_TW,
    LANGUAGES.ZH,
  ];
  for (const locale of locales) {
    if (language.includes(locale)) return locale;
  }

  return LANGUAGES.ZH;
}
