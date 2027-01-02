import { nativeBundleKey } from "./asset";
import { tryParseInt32 } from "./commandParams";

import type { StoryCharacterEntry, StoryLinkNode } from "./types";

export function lookupCharacter(
  linkMap: Record<string, StoryLinkNode>,
  key: string,
): StoryLinkNode | undefined {
  return Object.hasOwn(linkMap, key) ? linkMap[key] : undefined;
}

/**
 * Native provenance: `Torappu.AVG.AVGCharacterSlot._LoadImage` and the three
 * private helpers it inlines -- `_TryParseBody` (`$`), `_TryParseAlias` (`@`)
 * and `_TryParseIndex` (`#`).
 *
 * The native parse is three independent right-to-left strips, each a
 * `LastIndexOf` + `Substring` + `Int32.TryParse`. That shape is not expressible
 * as one anchored regex: a regex alternation can only carry a single suffix in
 * a fixed order, so forms like `name@alias$1` (both suffixes) or an index that
 * overflows Int32 silently fall out of it. Porting the loop directly removes
 * that whole class of divergence.
 *
 * Mapping the parsed (group, index) pair onto `character.json` entries is a web
 * asset-pipeline adaptation -- native indexes into the AB's sprite arrays.
 */
export interface NativeCharacterRef {
  /** Native keeps the leading `@`; `_TryParseAlias` uses `Substring(idx)`. */
  alias: string | null;
  base: string;
  /** 0-based, `null` when no `$N` suffix parsed. */
  group: number | null;
  /** 0-based, defaults to 0. */
  index: number;
}

export interface CharacterRefSelection {
  base: string;
  expression: string;
}

/**
 * `native_throws`: the ref makes `AVGCharacterSpriteHubGroup.SetImage` throw
 * (see `nativeSlotThrows`), so native never shows a sprite for it and stops
 * the story at that command. Distinct from `missing`, which native survives
 * with "[AVG] Error to load character pic" and an emptied slot.
 */
export type CharacterRefResolution =
  | { kind: "found"; selection: CharacterRefSelection }
  | { kind: "missing" }
  | { kind: "native_throws" };

/**
 * Port of `AVGCharacterSlot._GetIdWithoutAliasOrIndex`.
 *
 * This is deliberately not the resource base returned by
 * `parseNativeCharacterRef`: native strips the last `@` first, otherwise the
 * last `#`, but leaves a standalone `$body` suffix in place. `Set` compares
 * this value when deciding whether `dontFadeIfSameChar` suppresses a fade.
 *
 * Also deliberately not case-folded, unlike `resolveCharacterSelection` below.
 * That fold stands in for the resource layer, which never sees this value:
 * `Set` compares `m_currentKey` against the raw script spelling with
 * `String.op_Equality`, i.e. ordinal. So two commands that spell one character
 * differently (`avg_1012_skadiSP_1` vs `avg_1012_skadisp_1`) resolve to the
 * same sprite yet still cross-fade, in native and here alike.
 */
export function nativeCharacterFadeIdentity(ref: string): string {
  const alias = ref.lastIndexOf("@");
  if (alias !== -1) return ref.slice(0, alias);

  const index = ref.lastIndexOf("#");
  if (index === -1) return ref;
  return ref.slice(0, index);
}

/**
 * Port of the `_LoadImage` suffix parse. Deliberately does not trim: native
 * does not either, and every trailing space observed in the story corpus sits
 * inside a numeric suffix where `Int32.TryParse` already absorbs it.
 */
export function parseNativeCharacterRef(
  ref: string,
): NativeCharacterRef | null {
  if (!ref) return null;

  let value = ref;

  // _TryParseBody -- `$N` carries the group and is stripped first.
  let group: number | null = null;
  const dollar = value.lastIndexOf("$");
  if (dollar !== -1) {
    const parsed = tryParseInt32(value.slice(dollar + 1));
    if (parsed !== null) {
      group = parsed - 1;
      value = value.slice(0, dollar);
    }
  }

  // _TryParseAlias -- an alias short-circuits the index parse entirely.
  const at = value.lastIndexOf("@");
  if (at !== -1) {
    return {
      alias: value.slice(at),
      base: value.slice(0, at),
      group,
      index: 0,
    };
  }

  // _TryParseIndex -- a `#N` that fails to parse is left on the base.
  let index = 0;
  const hash = value.lastIndexOf("#");
  if (hash !== -1) {
    const parsed = tryParseInt32(value.slice(hash + 1));
    if (parsed !== null) {
      index = parsed - 1;
      value = value.slice(0, hash);
    }
  }

  return { alias: null, base: value, group, index };
}

function hasNativeSlot(entry: StoryCharacterEntry): boolean {
  return entry.body !== undefined && entry.index !== undefined;
}

/**
 * Port of `AVGCharacterSpriteHubGroup.SetImage(holder, body, param)`: shows
 * `spriteGroups[body].sprites[param.index]`, with `_LoadImage` passing body 0
 * when the ref has no `$N`. Native falls back to body 0 for a body it does not
 * have ("No body index {0} ... use default instead") and to index 0 for an
 * index outside the body ("No index {0} for body group {1} ..."). The body's
 * first listed entry also stands in for slots the link map leaves out (a face
 * hub's base sprite, empty placeholder rows).
 */
function pickNativeSlot(
  entries: readonly StoryCharacterEntry[],
  body: number,
  index: number,
): StoryCharacterEntry | undefined {
  let inBody = entries.filter((entry) => entry.body === body);
  if (inBody.length === 0) inBody = entries.filter((entry) => entry.body === 0);
  return inBody.find((entry) => entry.index === index) ?? inBody[0];
}

/**
 * Whether `AVGCharacterSpriteHubGroup.SetImage` throws for `$N#M`. Both of its
 * bounds guards are off by one (2791 SetImage @ 0x18423A980).
 * The body falls back to 0 only past `spriteGroups.Length` and index
 * only past `sprites.Length`, so exactly the length -- or any index into an
 * empty body -- passes the guard and the array read raises
 * IndexOutOfRangeException. Nothing between `ExecutorComponent.Execute` and
 * the `DoExecuteCommands` coroutine catches it, so native stops running the
 * story there. The `@alias` overload (2791 @ 0x18423ADF0) shares the body guard and
 * then reads `sprites[0]`, i.e. index 0 here.
 */
function nativeSlotThrows(
  bodies: readonly number[],
  group: number | null,
  index: number,
): boolean {
  let body = group ?? 0;
  if (body < 0 || body > bodies.length) body = 0;
  const count = bodies[body];
  if (count === undefined) return true;
  return (index < 0 || index > count ? 0 : index) >= count;
}

const MISSING: CharacterRefResolution = { kind: "missing" };
const NATIVE_THROWS: CharacterRefResolution = { kind: "native_throws" };

function found(base: string, expression: string): CharacterRefResolution {
  return { kind: "found", selection: { base, expression } };
}

/**
 * Resolves a story character reference against the `character.json` link map.
 *
 * Case folding stands in for native's resource layer: `_LoadImage` preserves
 * case, but `ABResourceManager._PreprocessAssetPath` lowercases the whole path
 * before the bundle lookup and every `avg/characters/*.ab` entry is lowercase,
 * so the effective native semantics are case-insensitive.
 */
export function resolveCharacterRef(
  linkMap: Record<string, StoryLinkNode>,
  rawRef: string,
): CharacterRefResolution {
  if (!rawRef) return MISSING;
  const normalized = rawRef.toLowerCase();

  const directLink = lookupCharacter(linkMap, normalized);
  if (directLink?.array[0]?.name) {
    if (directLink.bodies && nativeSlotThrows(directLink.bodies, null, 0))
      return NATIVE_THROWS;
    return found(normalized, directLink.array[0].name);
  }

  // Web-only form: `base-expression` names an entry outright. Native has no
  // such syntax; it is kept for scripts authored against the wiki player.
  for (const [base, link] of Object.entries(linkMap)) {
    const prefix = `${base}-`;
    if (!normalized.startsWith(prefix)) continue;

    const expression = normalized.slice(prefix.length);
    if (!expression) continue;

    const entry = link.array.find(
      (item) => item.name.toLowerCase() === expression,
    );
    if (entry) return found(base, entry.name);
  }

  const parsed = parseNativeCharacterRef(normalized);
  return parsed ? resolveParsedCharacterRef(linkMap, parsed, false) : MISSING;
}

/** AVGCharacterSlot._LoadImage and CutinTemplateDialogView._LoadAvgPortrait. */
export function resolveNativeCharacterRef(
  linkMap: Record<string, StoryLinkNode>,
  rawRef: string,
): CharacterRefResolution {
  const parsed = parseNativeCharacterRef(rawRef);
  if (!parsed) return MISSING;
  parsed.base = nativeBundleKey(parsed.base);
  return resolveParsedCharacterRef(linkMap, parsed, true);
}

function resolveParsedCharacterRef(
  linkMap: Record<string, StoryLinkNode>,
  parsed: NativeCharacterRef,
  native: boolean,
): CharacterRefResolution {
  const link = lookupCharacter(linkMap, parsed.base);
  if (!link) return MISSING;
  const hasSlotIndices =
    link.array.length > 0 && link.array.every(hasNativeSlot);
  // An explicit $body loads only AVGCharacterSpriteHubGroup. Older exports
  // can have slot indices while omitting every hub's body counts.
  if (
    native &&
    parsed.group !== null &&
    hasSlotIndices &&
    !link.bodies &&
    link.array.every((entry) => entry.body === 0) &&
    Object.values(linkMap).some((hub) => hub.bodies !== undefined)
  )
    return MISSING;

  if (
    link.bodies &&
    nativeSlotThrows(
      link.bodies,
      parsed.group,
      parsed.alias === null ? parsed.index : 0,
    )
  )
    return NATIVE_THROWS;

  if (parsed.alias !== null) {
    if (native) {
      // Both SetImage overloads compare the complete @alias ordinally.
      // The flat hub takes the first match. The group keeps the last in this body.
      let entries = link.array;
      if (
        link.bodies ||
        parsed.group !== null ||
        (hasSlotIndices && entries.some((entry) => entry.body! > 0))
      ) {
        const body = parsed.group ?? 0;
        const index =
          body >= 0 && (!link.bodies || body < link.bodies.length) ? body : 0;
        const inBody = hasSlotIndices
          ? entries.filter((entry) => entry.body === index)
          : entries.filter((entry) => entry.name.endsWith(`$${index + 1}`));
        entries =
          inBody.length || link.bodies
            ? inBody
            : entries.filter((entry) => !hasSlotIndices || entry.body === 0);
      }
      const matches = (entry: StoryCharacterEntry) =>
        entry.alias === parsed.alias;
      const match = link.bodies
        ? entries.findLast(matches)
        : entries.find(matches);
      const expression = (match ?? entries[0])?.name;
      return expression ? found(parsed.base, expression) : MISSING;
    }
    // Deviation from native, on purpose. `_TryParseAlias` keeps the leading
    // `@`, and AVGCharacterSpriteHub.SetImage compares that `@`-prefixed string
    // against SpriteConfig.alias with ordinal equality -- but the stored
    // aliases carry no `@` ("angry", "QAQ", ...), so native always misses and
    // falls back to sprites[0] with "[AVG] No alias {0} for character holder
    // {1}, use default instead.". Matching the alias is more useful than
    // reproducing that, and no story in the corpus uses the `@` form at all.
    const wanted = parsed.alias.slice(1);
    const entry = link.array.find(
      (item) => String(item.alias).toLowerCase() === wanted,
    );
    const expression = entry?.name ?? link.array[0]?.name;
    return expression ? found(parsed.base, expression) : MISSING;
  }

  if (hasSlotIndices) {
    const entry = pickNativeSlot(link.array, parsed.group ?? 0, parsed.index);
    return entry ? found(parsed.base, entry.name) : MISSING;
  }

  // character.json without `body`/`index`: guess the body from the `$N` the
  // sprite names usually end with, and the slot from the order within it.
  if (parsed.group !== null) {
    const suffix = `$${parsed.group + 1}`;
    const grouped = link.array.filter((entry) => entry.name.endsWith(suffix));
    if (grouped.length === 0) return MISSING;
    const picked = grouped[Math.max(0, parsed.index)] ?? grouped[0];
    return picked?.name ? found(parsed.base, picked.name) : MISSING;
  }

  const entry = link.array[Math.max(0, parsed.index)] ?? link.array[0];
  return entry?.name ? found(parsed.base, entry.name) : MISSING;
}

/**
 * `resolveCharacterRef` for callers that only need the sprite: `null` both
 * when nothing matches and when native throws, since neither shows one.
 */
export function resolveCharacterSelection(
  linkMap: Record<string, StoryLinkNode>,
  rawRef: string,
): CharacterRefSelection | null {
  const resolved = resolveCharacterRef(linkMap, rawRef);
  return resolved.kind === "found" ? resolved.selection : null;
}
