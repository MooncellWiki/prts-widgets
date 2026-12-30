import type { WidgetDefinition } from "../apps.ts";
import type { Plugin } from "vite";

const MODULE_ID = "virtual:prerender-shells";

/** 收集清单里声明了 prerender 的子应用，生成 src/prerender 用的登记表 */
export function prerenderShells(
  widgets: readonly Pick<
    WidgetDefinition,
    "name" | "component" | "prerender"
  >[],
): Plugin {
  const shells = widgets.filter(({ prerender }) => prerender !== false);

  return {
    name: "prts:prerender-shells",
    resolveId(id) {
      return id === MODULE_ID ? `\0${MODULE_ID}` : null;
    },
    load(id) {
      if (id !== `\0${MODULE_ID}`) return null;
      const imports = shells.map(
        ({ component, name }) => `import ${name} from "/${component}";`,
      );
      const entries = shells.map(({ name, prerender }) => {
        const props = typeof prerender === "object" ? prerender.props : {};
        return `  ${name}: { component: ${name}, props: ${JSON.stringify(props)} },`;
      });
      return `${imports.join("\n")}\nexport const shells = {\n${entries.join("\n")}\n};\n`;
    },
  };
}
