import type { Component } from "vue";

export interface ShellEntry {
  component: Component;
  props: Record<string, unknown>;
}

export interface RenderedShell {
  html: string;
  styles: string;
}

export interface PrerenderBundle {
  shells: Readonly<Record<string, unknown>>;
  renderShell: (name: string) => Promise<RenderedShell>;
}
