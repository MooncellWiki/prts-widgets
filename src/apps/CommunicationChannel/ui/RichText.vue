<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  text?: string;
  emojis: Record<string, string>;
  /** 列表摘要只保留文字和表情，不使用加粗、颜色和居中。 */
  plain?: boolean;
}>();
type Format = { bold?: boolean; strike?: boolean; color?: string };
type Part = Format & { text: string; image?: string };

// 所有正文都由 Vue 当文本渲染，未识别的标签和表情保留原文。
function parse(line: string, style: Format = {}, depth = 0): Part[] {
  if (depth >= 16) return [{ text: line, ...style }];
  const parts: Part[] = [];
  let start = 0;
  const token =
    /:(?<emoji>[\w-]{2,32}):|\*\*(?<bold>.+?)\*\*|~~(?<strike>.+?)~~|\[c=(?<color>#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?)\](?<tint>.+?)\[\/c\]/g;
  for (const match of line.matchAll(token)) {
    if (match.index > start)
      parts.push({ text: line.slice(start, match.index), ...style });
    const { emoji, bold, strike, color, tint } = match.groups!;
    if (emoji)
      parts.push({
        text: match[0],
        image: Object.hasOwn(props.emojis, emoji)
          ? props.emojis[emoji]
          : undefined,
        ...style,
      });
    else
      parts.push(
        ...parse(
          bold ?? strike ?? tint,
          {
            ...style,
            ...(bold ? { bold: true } : strike ? { strike: true } : { color }),
          },
          depth + 1,
        ),
      );
    start = match.index + match[0].length;
  }
  if (start < line.length) parts.push({ text: line.slice(start), ...style });
  return parts;
}
const source = computed(() =>
  props.plain
    ? (props.text ?? "")
        .replace(/\[\/?center\]|\[c=#[\da-f]{3,6}\]|\[\/c\]|\*\*|~~/gi, "")
        .trim()
    : (props.text ?? ""),
);
const lines = computed(() =>
  source.value.split(/\r?\n/).map((line) => {
    const match = line.match(/^\[center\](.*)\[\/center\]$/);
    return { center: !!match, parts: parse(match?.[1] ?? line) };
  }),
);
</script>

<template>
  <span class="markup">
    <span
      v-for="(line, i) in lines"
      :key="i"
      class="line"
      :class="{ center: line.center }"
    >
      <template v-for="(part, j) in line.parts" :key="j">
        <img
          v-if="part.image"
          :src="part.image"
          :alt="part.text"
          class="emoji"
          loading="lazy"
        />
        <span
          v-else
          :class="{ strong: part.bold, strike: part.strike }"
          :style="{ color: part.color }"
          >{{ part.text }}</span
        >
      </template>
    </span>
  </span>
</template>

<style scoped>
.markup {
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.line {
  display: block;
  min-height: 1lh;
}
.center {
  text-align: center;
}
.strong {
  font-family: var(--bold);
}
.strike {
  text-decoration: line-through;
}
.emoji {
  display: inline-block;
  width: 1.2em;
  height: 1.2em;
  margin: 0 0.06em;
  vertical-align: -0.22em;
  object-fit: contain;
}
</style>
