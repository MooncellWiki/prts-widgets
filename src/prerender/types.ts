export interface RenderedShell {
  html: string;
  styles: string;
  container: string;
}

export interface PrerenderBundle {
  shells: Readonly<Record<string, unknown>>;
  renderShell: (name: string) => Promise<RenderedShell | null>;
}
