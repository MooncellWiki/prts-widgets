import {
  dateEnUS,
  dateJaJP,
  dateKoKR,
  dateZhCN,
  dateZhTW,
  enUS,
  jaJP,
  koKR,
  zhCN,
  zhTW,
} from "naive-ui";

import { getLanguage, LANGUAGES } from "@/shared/utils/i18n";

export function getNaiveUILocale() {
  const language = getLanguage();
  switch (language) {
    case LANGUAGES.EN: {
      return { locale: enUS, dateLocale: dateEnUS };
    }
    case LANGUAGES.JA: {
      return { locale: jaJP, dateLocale: dateJaJP };
    }
    case LANGUAGES.KO: {
      return { locale: koKR, dateLocale: dateKoKR };
    }
    case LANGUAGES.ZH_TW: {
      return { locale: zhTW, dateLocale: dateZhTW };
    }
    case LANGUAGES.ZH: {
      return { locale: zhCN, dateLocale: dateZhCN };
    }
    default: {
      return { locale: zhCN, dateLocale: dateZhCN };
    }
  }
}
