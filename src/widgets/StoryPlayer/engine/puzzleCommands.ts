import {
  exactArg,
  getBool,
  getFiniteFloat,
  hasTweenDuration,
  toString,
} from "./commandParams";

import type { LargeBackgroundTweenInput, StoryCommandArgs } from "./types";

/** Native _TryExtractCGParam prefers imagegroup to cggroup. */
export function resolvePuzzleAssets(
  args: StoryCommandArgs,
): { assetKind: "background" | "image"; imageKeys: string[] } | null {
  const imageGroup = toString(exactArg(args, "imagegroup"));
  const group = imageGroup || toString(exactArg(args, "cggroup"));
  if (!group) return null;

  // Native Split('/') keeps each slot for the executor's count and name checks.
  return {
    assetKind: imageGroup ? "background" : "image",
    imageKeys: group.split("/").map((key) => key.trim().toLowerCase()),
  };
}

/** LargeBackgroundPanel._ExecuteImageTween uses literal seconds and exact keys. */
export function parsePuzzleTween(
  args: StoryCommandArgs,
): LargeBackgroundTweenInput {
  const seconds = Math.max(0, getFiniteFloat(args, "duration") ?? 0);
  const timed = hasTweenDuration(seconds);
  const loop = getBool(args, "loop");
  return {
    block: timed && getBool(args, "block"),
    // _ExecuteImageTween calls Complete for a near-zero duration. DOTween
    // skips that operation on an infinite loop.
    durationMs: timed || loop ? seconds * 1000 : 0,
    ease: toString(exactArg(args, "ease"), "Linear"),
    loop,
    xFrom: getFiniteFloat(args, "xFrom"),
    xScaleFrom: getFiniteFloat(args, "xScaleFrom"),
    xScaleTo: getFiniteFloat(args, "xScaleTo"),
    xTo: getFiniteFloat(args, "xTo"),
    yFrom: getFiniteFloat(args, "yFrom"),
    yScaleFrom: getFiniteFloat(args, "yScaleFrom"),
    yScaleTo: getFiniteFloat(args, "yScaleTo"),
    yTo: getFiniteFloat(args, "yTo"),
  };
}
