/// <reference types="vite/client" />

declare module "virtual:prerender-shells" {
  export const shells: Readonly<
    Record<string, import("../prerender/types").ShellEntry>
  >;
}
