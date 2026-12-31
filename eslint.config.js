import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import js from "@eslint/js";
import unocss from "@unocss/eslint-config/flat";
import vitest from "@vitest/eslint-plugin";
import { defineConfig, globalIgnores } from "eslint/config";
import gitignore from "eslint-config-flat-gitignore";
import pluginImport, { createNodeResolver } from "eslint-plugin-import-x";
import configPrettierRecommended from "eslint-plugin-prettier/recommended";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";
import parserVue from "vue-eslint-parser";

export const GLOB_SRC_EXT = "?([cm])[jt]s?(x)";
export const GLOB_SRC = "**/*.?([cm])[jt]s?(x)";

export const GLOB_JS = "**/*.?([cm])js";
export const GLOB_JSX = "**/*.jsx";

const GLOB_TS = "**/*.?([cm])ts";
const GLOB_TSX = "**/*.?([cm])tsx";

const GLOB_VUE = "**/*.vue";

const restrictedSyntaxJs = ["LabeledStatement", "WithStatement"];

const javascript = [
  js.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2021,
        ...globals.node,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
        sourceType: "module",
      },
      sourceType: "module",
    },
    rules: {
      "array-callback-return": "error",
      "block-scoped-var": "error",
      "constructor-super": "error",
      "dot-notation": "warn",
      eqeqeq: ["error", "smart"],
      "for-direction": "error",
      "getter-return": "error",
      "no-alert": "warn",
      "no-async-promise-executor": "error",
      "no-case-declarations": "error",
      "no-class-assign": "error",
      "no-compare-neg-zero": "error",
      "no-cond-assign": "error",
      "no-console": "off",
      "no-const-assign": "error",
      "no-constant-condition": "error",
      "no-control-regex": "error",
      "no-debugger": "warn",
      "no-delete-var": "error",
      "no-dupe-args": "error",
      "no-dupe-class-members": "error",
      "no-dupe-else-if": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-duplicate-imports": "error",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-empty-character-class": "error",
      "no-empty-pattern": "error",
      "no-ex-assign": "error",
      "no-extra-boolean-cast": "error",
      "no-fallthrough": [
        "warn",
        { commentPattern: String.raw`break[\s\w]*omitted` },
      ],
      "no-func-assign": "error",
      "no-global-assign": "error",
      "no-import-assign": "error",
      "no-inner-declarations": "error",
      "no-invalid-regexp": "error",
      "no-irregular-whitespace": "error",
      "no-lonely-if": "error",
      "no-loss-of-precision": "error",
      "no-misleading-character-class": "error",
      "no-mixed-spaces-and-tabs": "error",
      "no-multi-str": "error",
      "no-new-symbol": "error",
      "no-nonoctal-decimal-escape": "error",
      "no-obj-calls": "error",
      "no-octal": "error",
      "no-prototype-builtins": "error",
      "no-redeclare": "error",
      "no-regex-spaces": "error",
      "no-restricted-syntax": ["error", ...restrictedSyntaxJs],
      "no-self-assign": "error",
      "no-setter-return": "error",
      "no-shadow-restricted-names": "error",
      "no-sparse-arrays": "error",
      "no-this-before-super": "error",
      "no-undef": "error",
      "no-unexpected-multiline": "error",
      "no-unreachable": "error",
      "no-unsafe-finally": "error",

      "no-unsafe-negation": "error",
      "no-unsafe-optional-chaining": "error",
      "no-unused-expressions": [
        "error",
        {
          allowShortCircuit: true,
          allowTaggedTemplates: true,
          allowTernary: true,
        },
      ],
      "no-unused-labels": "error",
      "no-unused-vars": "off",
      "no-useless-backreference": "error",
      "no-useless-catch": "error",
      "no-useless-escape": "error",
      "no-void": "error",
      "no-with": "error",
      "object-shorthand": [
        "error",
        "always",
        { avoidQuotes: true, ignoreConstructors: false },
      ],
      "prefer-arrow-callback": [
        "error",
        { allowNamedFunctions: false, allowUnboundThis: true },
      ],
      "prefer-const": [
        "warn",
        { destructuring: "all", ignoreReadBeforeAssign: true },
      ],
      "prefer-exponentiation-operator": "error",
      "prefer-regex-literals": ["error", { disallowRedundantWrapping: true }],
      "prefer-rest-params": "error",
      "prefer-spread": "error",
      "prefer-template": "error",
      "require-await": "error",
      "require-yield": "error",
      "unicode-bom": ["error", "never"],
      "use-isnan": [
        "error",
        { enforceForIndexOf: true, enforceForSwitchCase: true },
      ],
      "valid-typeof": ["error", { requireStringLiterals: true }],
      "vars-on-top": "error",
      "wrap-iife": ["error", "any", { functionPrototypeMethods: true }],
    },
  },
];

const typescriptCore = defineConfig({
  extends: [...tseslint.configs.recommended],
  files: [GLOB_TS, GLOB_TSX],
  rules: {
    "@typescript-eslint/ban-ts-comment": "off",
    "@typescript-eslint/consistent-type-assertions": [
      "error",
      {
        assertionStyle: "as",
        objectLiteralTypeAssertions: "allow-as-parameter",
      },
    ],
    "@typescript-eslint/consistent-type-imports": [
      "error",
      { disallowTypeAnnotations: false, fixStyle: "inline-type-imports" },
    ],
    "@typescript-eslint/method-signature-style": ["error", "property"], // https://www.totaltypescript.com/method-shorthand-syntax-considered-harmful
    "@typescript-eslint/no-empty-object-type": "off",
    "@typescript-eslint/no-explicit-any": "off",
    "@typescript-eslint/no-import-type-side-effects": "error",
    "@typescript-eslint/no-non-null-assertion": "off",
    "@typescript-eslint/no-redeclare": "error",
    "@typescript-eslint/no-unsafe-function-type": "off",
    "@typescript-eslint/no-unused-expressions": [
      "error",
      {
        allowShortCircuit: true,
        allowTaggedTemplates: true,
        allowTernary: true,
      },
    ],

    // handled by unused-imports/no-unused-imports
    "@typescript-eslint/no-unused-vars": "off",
    "@typescript-eslint/no-useless-constructor": "error",
    "@typescript-eslint/prefer-as-const": "warn",
    "@typescript-eslint/prefer-literal-enum-member": [
      "error",
      { allowBitwiseExpressions: true },
    ],

    "no-restricted-syntax": [
      "error",
      ...restrictedSyntaxJs,
      "TSEnumDeclaration[const=true]",
    ],
  },
});

const typescript = [
  ...typescriptCore,
  {
    files: ["**/*.d.ts"],
    name: "typescript/dts-rules",
    rules: {
      "eslint-comments/no-unlimited-disable": "off",
      "import/no-duplicates": "off",
      "no-restricted-syntax": "off",
      "unused-imports/no-unused-vars": "off",
    },
  },
  {
    files: [GLOB_JS, "**/*.cjs"],
    name: "typescript/cjs-rules",
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
];

const vueCustomRules = {
  "vue/block-order": ["error", { order: ["script", "template", "style"] }],
  "vue/custom-event-name-casing": ["error", "camelCase"],
  "vue/dot-notation": "warn",
  "vue/eqeqeq": ["error", "smart"],
  "vue/html-self-closing": [
    "error",
    {
      html: {
        component: "always",
        normal: "always",
        void: "any",
      },
      math: "always",
      svg: "always",
    },
  ],
  "vue/max-attributes-per-line": "off",

  "vue/multi-word-component-names": "off",
  "vue/no-constant-condition": "warn",
  "vue/no-empty-pattern": "error",
  "vue/no-loss-of-precision": "error",
  "vue/no-unused-refs": "error",
  "vue/no-useless-v-bind": "error",

  "vue/no-v-html": "off",
  "vue/object-shorthand": [
    "error",
    "always",
    {
      avoidQuotes: true,
      ignoreConstructors: false,
    },
  ],
  "vue/one-component-per-file": "off",
  "vue/padding-line-between-blocks": ["error", "always"],
  "vue/prefer-template": "error",
  "vue/require-default-prop": "off",
  "vue/require-prop-types": "off",
  "vue/component-name-in-template-casing": ["error", "PascalCase"],
};

const vueTs = typescript
  .filter((config) => config.name !== "typescript-eslint/base")
  .map((config) => {
    return {
      ...config,
      files: [GLOB_VUE],
      name: `vue/${config.name || "anonymous"}`,
    };
  });

const recommendedRules = pluginVue.configs["flat/recommended"]
  .map((c) => c.rules)
  .reduce((acc, c) => ({ ...acc, ...c }), {});

const vue = [
  ...vueTs,
  {
    files: [GLOB_VUE],
    languageOptions: {
      parser: parserVue,
      parserOptions: {
        extraFileExtensions: [".vue"],
        parser: tseslint.parser,
        sourceType: "module",
      },
    },
    plugins: {
      "@typescript-eslint": tseslint.plugin,
      vue: pluginVue,
    },
    processor: pluginVue.processors[".vue"],
    rules: {
      ...recommendedRules,
      ...vueCustomRules,
    },
  },
];

const imports = {
  plugins: {
    import: pluginImport,
  },
  rules: {
    "import/no-named-as-default": "off",
    "import/order": [
      "error",
      {
        groups: [
          "builtin",
          "external",
          "internal",
          "parent",
          "sibling",
          "index",
          "object",
          "type",
        ],
        pathGroups: [
          { group: "builtin", pattern: "vue", position: "before" },
          { group: "internal", pattern: "@/**" },
        ],
        pathGroupsExcludedImportTypes: [],
        "newlines-between": "always",
        alphabetize: {
          order: "asc",
        },
      },
    ],
  },
};

// 分层规则的编辑器实时提示：上层可以引用下层，反过来不行，应用之间互不引用。
// 应用内部的职责划分和完整检查在 tests/build/architecture.spec.ts。
const LAYERS = {
  apps: ["site", "prerender"],
  site: ["apps", "features", "domains", "engines", "prerender"],
  features: ["apps", "site", "hosts", "prerender"],
  domains: ["apps", "site", "features", "hosts", "prerender"],
  hosts: ["apps", "site", "features", "domains", "engines", "prerender"],
  engines: ["apps", "site", "features", "domains", "hosts", "prerender"],
  shared: [
    "apps",
    "site",
    "features",
    "domains",
    "engines",
    "hosts",
    "prerender",
  ],
  prerender: ["apps", "site", "features", "domains", "engines", "hosts"],
};
const appNames = readdirSync(new URL("src/apps", import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const boundaries = {
  files: ["src/**/*.ts", "src/**/*.vue"],
  ignores: ["**/tests/**"],
  settings: {
    // 不配的话认不出 @/ 别名，下面的规则会一条都不报
    "import-x/resolver-next": [
      createNodeResolver({
        alias: { "@": [fileURLToPath(new URL("src", import.meta.url))] },
        extensions: [".ts", ".vue", ".js", ".json"],
      }),
    ],
  },
  rules: {
    "import/no-restricted-paths": [
      "error",
      {
        basePath: import.meta.dirname,
        zones: [
          ...Object.entries(LAYERS).map(([layer, forbidden]) => ({
            target: `./src/${layer}`,
            from: forbidden.map((name) => `./src/${name}`),
            message: `${layer} 不能引用这一层`,
          })),
          ...appNames.map((name) => ({
            target: `./src/apps/${name}`,
            from: "./src/apps",
            except: [`./${name}`],
            message: "应用之间不能互相引用，共用代码放进 domains / features",
          })),
        ],
      },
    ],
  },
};

const prettier = [
  configPrettierRecommended,
  {
    rules: {
      "prettier/prettier": "warn",
    },
  },
];

// StoryPlayer 是这套 AVG 引擎的移植层：大量 `void promise` 的 fire-and-forget
// 命令。这些放宽只对它和测试生效，仓库其余部分保持原有强度。
const storyPlayer = [
  {
    files: [
      "src/engines/story-player/**/*.?([cm])[jt]s?(x)",
      "src/apps/StoryPlayer/**/*.?([cm])[jt]s?(x)",
      "src/apps/StoryPlayer/**/*.vue",
      "**/tests/**/*.?([cm])[jt]s?(x)",
    ],
    rules: {
      "no-void": ["error", { allowAsStatement: true }],
      "require-await": "off",
    },
  },
];

// 单测质量：recommended 兜住"没有断言 / 断言没生效 / it.only 漏进仓库"，
// 其余几条收紧断言精度。
// 只挑能抓真问题的规则，风格类（padding、prefer-strict-equal、max-expects 等）不开。
const weakMatcher = "断言具体值（toBe / toEqual），不要只证明值存在";
const tests = [
  {
    files: ["**/tests/**/*.?([cm])[jt]s?(x)"],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      // Vitest 的 expect 第二个参数是失败信息
      "vitest/valid-expect": ["error", { maxArgs: 2 }],
      "vitest/hoisted-apis-on-top": "error",
      "vitest/no-conditional-in-test": "error",
      "vitest/no-restricted-matchers": [
        "error",
        {
          toBeDefined: weakMatcher,
          toBeFalsy: weakMatcher,
          toBeTruthy: weakMatcher,
        },
      ],
      "vitest/no-test-return-statement": "error",
      "vitest/prefer-called-with": "error",
      "vitest/prefer-each": "error",
      "vitest/prefer-vi-mocked": "error",
      "vitest/require-to-throw-message": "error",
    },
  },
];

const ignores = [
  gitignore(),
  {
    ignores: ["**/SpineViewer/engine/runtime", "**/.husky", "**/dist"],
  },
];

export default [
  ...ignores,
  ...javascript,
  ...typescript,
  ...vue,
  imports,
  boundaries,
  ...prettier,
  unocss,
  ...storyPlayer,
  ...tests,
];
