import { fitsInt64 } from "./commandParams";
import { CommandToken } from "./types";

const MIN_MS = -62135596800000;
const MAX_MS = 253402300799999;

function two(value: number): string {
  return String(value).padStart(2, "0");
}

// RoundtripKind preserves Z and unspecified wall times. Signed offsets use
// the player's local zone. Keep the lower four tick digits for JToken.WriteTo.
function dateToken(
  ms: number,
  kind: "utc" | "unspecified" | "local",
  ticks = 0,
): CommandToken {
  let suffix = kind === "utc" ? "Z" : "";
  if (kind === "local") {
    const offset = -new Date(ms).getTimezoneOffset();
    ms += offset * 60000;
    suffix = `${
      (offset < 0 ? "-" : "+") + two(Math.floor(Math.abs(offset) / 60))
    }:${two(Math.abs(offset) % 60)}`;
    if (ms < MIN_MS) {
      ms = MIN_MS;
      ticks = 0;
    } else if (ms > MAX_MS) {
      ms = MAX_MS;
      ticks = 9999;
    }
  }
  const iso = new Date(ms).toISOString();
  const fraction = (iso.slice(20, 23) + String(ticks).padStart(4, "0")).replace(
    /0+$/,
    "",
  );
  const roundtrip =
    iso.slice(0, 19) + (fraction ? `.${fraction}` : "") + suffix;
  // DateTime.ToString (2801 @ 0x1861F26A0) uses InvariantCulture's G.
  return new CommandToken(
    `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)} ${iso.slice(
      11,
      19,
    )}`,
    JSON.stringify(roundtrip),
  );
}

// ConvertJavaScriptTicksToDateTime (0x1862C3E50) wraps Int64 before the
// DateTime constructor (0x1861F47D0) checks the resulting ticks.
export function dateFromMilliseconds(
  ms: string | number | bigint,
  local = false,
): CommandToken | undefined {
  const kind = local ? "local" : "utc";
  const value = Number(ms);
  if (value >= MIN_MS && value <= MAX_MS) return dateToken(value, kind);
  if (typeof BigInt === "undefined") return undefined;
  const ticks = BigInt.asUintN(
    64,
    BigInt("621355968000000000") + BigInt(ms) * BigInt(10000),
  );
  if (ticks > BigInt("3155378975999999999")) return undefined;
  return dateToken(
    Number(ticks / BigInt(10000)) + MIN_MS,
    kind,
    Number(ticks % BigInt(10000)),
  );
}

function readMicrosoftDate(
  value: string,
  bufferStart: number,
): string | CommandToken | undefined {
  if (!value.endsWith(")/") || value.length < 9) return value;
  // TryParseMicrosoftDate (0x1862C62A0) searches for '+' first, skipping
  // the first timestamp character so a negative timestamp is not an offset.
  let sign = value.indexOf("+", 7);
  if (sign < 0) sign = value.indexOf("-", 7);
  if (sign >= 0) {
    // TryReadOffset (0x1862C64B0) uses Int32TryParse on just two characters.
    // Its minute test subtracts the absolute buffer index from token length.
    // The offset selects Local kind; the timestamp already specifies UTC.
    const pair = (at: number) => /^[-\d]\d$/.test(value.slice(at, at + 2));
    if (
      !pair(sign + 1) ||
      (value.length - (bufferStart + sign) > 5 && !pair(sign + 3))
    )
      return value;
  }
  const ms = value.slice(6, sign < 0 ? -2 : sign);
  if (!/^-?\d+$/.test(ms) || !fitsInt64(ms)) return value;
  return dateFromMilliseconds(ms, sign >= 0);
}

// JsonTextReader.ParseString (0x1862B4DB0). Unrecognized dates stay strings.
// A recognized date whose construction overflows invalidates the command.
export function readDateString(
  value: string,
  bufferStart: number,
): string | CommandToken | undefined {
  if (value.startsWith("/Date(")) return readMicrosoftDate(value, bufferStart);
  if (value[10] !== "T" || value.length < 19 || value.length > 40) return value;
  const prefix = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-4]):([0-5]\d):([0-5]\d)/.exec(
    value,
  );
  if (!prefix) return value;
  const [, date, hour, minute, second] = prefix;
  const day = new Date(`${date}T00:00:00Z`);
  if (
    date.startsWith("0000") ||
    !Number.isFinite(day.getTime()) ||
    !day.toISOString().startsWith(date)
  )
    return value;

  // ParseTime (0x1862C30B0) consumes at most seven digits. ParseZone
  // (0x1862C34E0) then handles the remainder, even without a sign.
  let cursor = 19;
  let fraction = "";
  if (value[cursor] === ".") {
    cursor++;
    while (
      fraction.length < 7 &&
      cursor < value.length &&
      /\d/.test(value[cursor])
    )
      fraction += value[cursor++];
    if (!fraction) return value;
  }
  if (
    hour === "24" &&
    (minute !== "00" || second !== "00" || /[1-9]/.test(fraction))
  )
    return value;
  const zone = value[cursor];
  let offset = 0;
  let kind: "utc" | "unspecified" | "local" = "unspecified";
  if (zone === "Z" || zone === "z") {
    kind = "utc";
    cursor++;
  } else {
    if (zone === "+" || zone === "-") {
      const hours = value.slice(cursor + 1, cursor + 3);
      if (!/^\d\d$/.test(hours)) return value;
      kind = "local";
      offset = Number(hours) * 60;
      cursor += 3;
    }
    if (value[cursor] === ":") cursor++;
    if (cursor < value.length) {
      const minutes = value.slice(cursor, cursor + 2);
      if (!/^\d\d$/.test(minutes)) return value;
      if (kind === "local") offset += Number(minutes);
      cursor += 2;
    }
    if (zone === "-") offset = -offset;
  }
  if (cursor !== value.length) return value;

  // CreateDateTime (0x1862C3F80) adds a day for 24:00 before zone adjustment.
  const ticks = Number(fraction.padEnd(7, "0"));
  const ms =
    day.getTime() +
    ((Number(hour) * 60 + Number(minute)) * 60 + Number(second)) * 1000 +
    Math.floor(ticks / 10000);
  if (ms > MAX_MS) return undefined;
  return dateToken(ms - offset * 60000, kind, ticks % 10000);
}
