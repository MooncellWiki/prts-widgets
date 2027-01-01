import type { DecisionId, OptionIndex } from "./types";

/**
 * 路径条件：一组「选择组合」的并集（DNF）。
 *
 * 符号执行只会产生两种组合——旧条件 ∧ 新选择（decision 分裂）、相同状态
 * 的条件 OR 合并（状态汇合）——而且每行合并后都会按可达域投影，所以条件
 * 始终极小（全语料实测：最多 2 个乘积，每个乘积最多 4 个字面量）。
 *
 * 因此这里不建表达式树，直接存乘积集合：∧ 是叉乘，∨ 是并集 + 子集吸收
 * （乘积 P ⊆ Q 时 Q 蕴含 P，Q 冗余），求值是两层循环，展示用的 DNF 就是
 * 存储形态本身，不需要再展开。
 *
 * 条件按规范化后的乘积集合内化成 id：相同条件必然拿到同一个 id，
 * document 层可以直接用 === 比较 audience。
 */

/** 一个乘积：每个已约束 decision → 选中的 optionIndex；空乘积恒真 */
type Product = ReadonlyMap<DecisionId, OptionIndex>;
type ChoiceDomains = ReadonlyMap<DecisionId, readonly OptionIndex[]>;

/** id 0 保留给恒真 */
export const TRUE_CONDITION = 0 as const;

/**
 * 单个条件的乘积数上限。超过后该条件放宽成恒真并置 degraded，
 * 与符号状态超限共用一套退化契约：宁可丢掉分支标注，也不能开天窗。
 */
const MAX_PRODUCTS = 256;

/** 超过这个乘积数就不再尝试合并展示（真实语料里最多 2 个） */
const MAX_MERGE_PRODUCTS = 32;

/** describe() 的输出 */
export type DisplayCondition =
  | { kind: "always" }
  | { kind: "any"; alternatives: readonly DisplayAlternative[] };

export interface DisplayAlternative {
  /** 必须全部满足的选择；同一 decision 的多个 optionIndex 是“或” */
  choices: readonly {
    decisionId: DecisionId;
    optionIndexes: readonly OptionIndex[];
  }[];
}

export class ConditionStore {
  /** 每个 id 对应一组规范化乘积；id 0 = 恒真（单个空乘积） */
  private readonly conditions: Product[][] = [[new Map()]];
  private readonly cache = new Map<string, number>([["", TRUE_CONDITION]]);
  /** 已投影到稳定形态的条件及其所用的只读选项数组。 */
  private readonly normalized = new Map<number, ChoiceDomains>();
  private overflowed = false;

  /** 符号执行随扫描补全选项域，状态和各类 audience 求并共用这份域。 */
  constructor(private readonly domains?: ChoiceDomains) {}

  /** 有条件超过乘积上限被放宽成恒真 */
  get degraded(): boolean {
    return this.overflowed;
  }

  /** 内化过的不同条件数，用于规模监控 */
  get size(): number {
    return this.conditions.length;
  }

  true(): number {
    return TRUE_CONDITION;
  }

  choice(decisionId: DecisionId, optionIndex: OptionIndex): number {
    return this.intern([new Map([[decisionId, optionIndex]])]);
  }

  and(left: number, right: number): number {
    if (left === TRUE_CONDITION) return right;
    if (right === TRUE_CONDITION) return left;
    if (left === right) return left;
    return this.intern(crossJoin(this.products(left), this.products(right)));
  }

  or(operands: readonly number[]): number {
    if (operands.includes(TRUE_CONDITION)) return TRUE_CONDITION;
    if (operands.length && operands.every((id) => id === operands[0])) {
      const id = operands[0]!;
      return this.domains ? this.normalizeByDomains(id, this.domains) : id;
    }

    // 先按完整选项域消去无关历史，再对剩下的乘积应用上限。
    const merged = operands.flatMap((id) => this.products(id));
    return this.domains
      ? this.project(merged, this.domains)
      : this.intern(merged);
  }

  /** 条件中引用过的全部 decision */
  referencedDecisions(id: number): Set<DecisionId> {
    const result = new Set<DecisionId>();
    for (const product of this.products(id))
      for (const decisionId of product.keys()) result.add(decisionId);
    return result;
  }

  /**
   * 二值求值。assignment 给出每个已做选择的 decision → optionIndex；
   * 未赋值的 decision 视为“任意”会污染结果，调用方应传完整历史。
   */
  evaluate(id: number, assignment: Map<DecisionId, OptionIndex>): boolean {
    return this.products(id).some((product) =>
      product
        .entries()
        .every(
          ([decisionId, optionIndex]) =>
            assignment.get(decisionId) === optionIndex,
        ),
    );
  }

  /**
   * 三值求值：未赋值 = unknown。true / false / null(unknown)。
   * 用于“当前路径可能看到这段文本”的判断（部分历史）。
   */
  evaluatePartial(
    id: number,
    assignment: Map<DecisionId, OptionIndex>,
  ): boolean | null {
    let unknown = false;
    for (const product of this.products(id)) {
      let productUnknown = false;
      let contradicted = false;
      for (const [decisionId, optionIndex] of product) {
        const chosen = assignment.get(decisionId);
        if (chosen === undefined) productUnknown = true;
        else if (chosen !== optionIndex) {
          contradicted = true;
          break;
        }
      }
      if (contradicted) continue;
      if (!productUnknown) return true;
      unknown = true;
    }
    return unknown ? null : false;
  }

  /**
   * 取一个满足该条件的赋值：按 decisionId 升序（= 脚本执行顺序），每个
   * decision 在保持条件可满足的前提下选最小 optionIndex——也就是
   * 「不影响到达目标的选择一律选第一个」。恒假条件（无乘积）返回 null。
   *
   * 与 evaluatePartial 的契约同源：满足某文本 audience 条件的赋值对应一条
   * 能看到该文本的 runtime 选择历史（LogAllList 的 exact 高亮用的是同一
   * 等价关系）。domains 缺项的 decision 退化为条件里实际出现过的取值。
   */
  satisfyingAssignment(
    id: number,
    domains: Map<DecisionId, readonly OptionIndex[]>,
  ): Map<DecisionId, OptionIndex> | null {
    let remaining = this.products(id);
    if (remaining.length === 0) return null;

    const decisionIds = [
      ...new Set(remaining.flatMap((product) => [...product.keys()])),
    ].sort((a, b) => a - b);
    const assignment = new Map<DecisionId, OptionIndex>();

    for (const decisionId of decisionIds) {
      const domain = [...(uniqueOptions(domains.get(decisionId)) ?? [])].sort(
        (a, b) => a - b,
      );
      // domains 缺项时退化成条件里实际出现过的取值
      const candidates =
        domain.length > 0
          ? domain
          : [
              ...new Set(
                remaining
                  .filter((product) => product.has(decisionId))
                  .map((product) => product.get(decisionId)!),
              ),
            ].sort((a, b) => a - b);
      let chosen: OptionIndex | undefined;
      for (const optionIndex of candidates) {
        const next = remaining.filter(
          (product) =>
            !product.has(decisionId) || product.get(decisionId) === optionIndex,
        );
        if (next.length > 0) {
          chosen = optionIndex;
          remaining = next;
          break;
        }
      }
      // 乘积本身自洽（crossJoin 已剔除矛盾组合），选不出只可能来自
      // domains 与条件不一致，保守按无解处理
      if (chosen === undefined) return null;
      assignment.set(decisionId, chosen);
    }

    return assignment;
  }

  /**
   * 在“每个 decision 只能取其可达选项”的约束下是否为永真。
   * 用 DFS 逐 decision 赋值并同步过滤乘积，无乘积可匹配时立即剪枝；
   * 缺少域信息时保守返回 false。
   */
  isTautology(
    id: number,
    reachableOptions: Map<DecisionId, readonly OptionIndex[]>,
  ): boolean {
    if (id === TRUE_CONDITION) return true;
    const decisions = [...this.referencedDecisions(id)];
    const domains = decisions.map(
      (decisionId) => uniqueOptions(reachableOptions.get(decisionId)) ?? [],
    );

    const consistent = (
      product: Product,
      decisionId: DecisionId,
      optionIndex: OptionIndex | undefined,
    ): boolean =>
      optionIndex === undefined
        ? !product.has(decisionId)
        : !product.has(decisionId) || product.get(decisionId) === optionIndex;

    const dfs = (index: number, remaining: readonly Product[]): boolean => {
      if (remaining.length === 0) return false;
      if (index === decisions.length) return true;
      const decisionId = decisions[index]!;
      const domain = domains[index]!;
      const options: readonly (OptionIndex | undefined)[] =
        domain.length > 0 ? domain : [undefined];
      return options.every((optionIndex) =>
        dfs(
          index + 1,
          remaining.filter((product) =>
            consistent(product, decisionId, optionIndex),
          ),
        ),
      );
    };
    return dfs(0, this.products(id));
  }

  normalizeByDomains(id: number, domains: ChoiceDomains): number {
    const used = this.normalized.get(id);
    if (
      used &&
      used
        .entries()
        .every(([d, options]) => uniqueOptions(domains.get(d)) === options)
    )
      return id;
    return this.project(this.products(id), domains, id);
  }

  /** 人类可读展示用的 DNF */
  describe(id: number): DisplayCondition {
    if (id === TRUE_CONDITION) return { kind: "always" };
    return { alternatives: mergeProducts(this.products(id)), kind: "any" };
  }

  private products(id: number): readonly Product[] {
    return this.conditions[id]!;
  }

  private project(
    products: readonly Product[],
    domains: ChoiceDomains,
    original?: number,
  ): number {
    // 未知域可能稍后补齐。只缓存所用域均已登记的结果，其他决策的加入不影响它。
    const used = new Map<DecisionId, readonly OptionIndex[]>();
    let complete = true;
    for (const product of products) {
      for (const id of product.keys()) {
        if (used.has(id)) continue;
        const options = uniqueOptions(domains.get(id));
        if (options) used.set(id, options);
        else complete = false;
      }
    }
    const projected = projectByDomains(products, used);
    const result =
      original !== undefined && projected === products
        ? original
        : this.intern(projected);
    if (complete && result !== TRUE_CONDITION)
      this.normalized.set(result, used);
    return result;
  }

  private intern(products: readonly Product[]): number {
    const canonical = canonicalize(products);
    if (!canonical) {
      // 乘积数失控：放宽成恒真，与状态超限同一套退化契约
      this.overflowed = true;
      return TRUE_CONDITION;
    }

    const key = conditionKey(canonical);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const id = this.conditions.length;
    this.conditions.push(canonical);
    this.cache.set(key, id);
    return id;
  }
}

// 同一只读域会在分裂出的每个状态中复用，大域只去重一次。
const optionCache = new WeakMap<
  readonly OptionIndex[],
  readonly OptionIndex[]
>();

function uniqueOptions(
  options: readonly OptionIndex[] | undefined,
): readonly OptionIndex[] | undefined {
  if (!options?.length) return undefined;
  if (
    options.length === 1 ||
    (options.length === 2 && options[0] !== options[1])
  )
    return options;
  let unique = optionCache.get(options);
  if (!unique) {
    unique = [...new Set(options)];
    optionCache.set(options, unique);
  }
  return unique;
}

/**
 * 只有长度和决策集合都相同的乘积才可能投影到同一余项。
 * 新乘积只会变短。按原来的决策顺序化简，只重试收到新乘积的组。
 */
function projectByDomains(
  products: readonly Product[],
  domains: ChoiceDomains,
): readonly Product[] {
  const hasSingletonDomain = domains
    .values()
    .some((options) => options.length === 1);
  if (!domains.size || (!hasSingletonDomain && products.length < 2))
    return products;

  const firstBySize = new Map<number, Product | null>();
  const byDecisions = new Map<string, Product[]>();
  const pending = new Map<DecisionId, Set<Product[]>>();
  const enqueue = (product: Product) => {
    const { decisions } = productInfo(product);
    const key = decisions.join(",");
    let group = byDecisions.get(key);
    if (!group) {
      group = [];
      byDecisions.set(key, group);
    }
    group.push(product);
    for (const id of decisions) {
      const domain = domains.get(id);
      if (!domain || group.length < domain.length) continue;
      const groups = pending.get(id);
      if (groups) groups.add(group);
      else pending.set(id, new Set([group]));
    }
  };

  // 多选项至少需要两个等长乘积。第一个只存引用，第二个到来时才分组。
  // null 表示该长度的乘积已经按决策集合入组。
  const add = (product: Product) => {
    if (!hasSingletonDomain) {
      const first = firstBySize.get(product.size);
      if (first === undefined) {
        firstBySize.set(product.size, product);
        return;
      }
      if (first) {
        enqueue(first);
        firstBySize.set(product.size, null);
      }
    }
    enqueue(product);
  };
  for (const product of products) add(product);
  if (!pending.size) return products;

  const decisions = [...domains.keys()].sort((a, b) => a - b);
  let changed = false;
  while (pending.size) {
    for (const id of decisions) {
      const groups = pending.get(id);
      if (!groups) continue;
      pending.delete(id);
      for (const group of groups) {
        const reduced = projectDecision(group, id, domains.get(id)!);
        if (!reduced) continue;
        changed = true;
        for (const rest of reduced) {
          if (!rest.size) return [rest];
          add(rest);
        }
      }
    }
  }
  if (!changed) return products;
  const result = [...byDecisions.values()].flat();
  for (const product of firstBySize.values()) if (product) result.push(product);
  return result;
}

/** 从同一组中取出能合并的乘积，未覆盖全域的余项仍保留原有约束。 */
function projectDecision(
  group: Product[],
  id: DecisionId,
  domain: readonly OptionIndex[],
): Product[] | undefined {
  if (group.length < domain.length) return;
  const seen = new Set<OptionIndex>();
  for (const product of group) seen.add(product.get(id)!);
  if (!domain.every((option) => seen.has(option))) return;

  const { decisions } = productInfo(group[0]!);
  const groups = new Map<string, Map<OptionIndex, Product>>();
  for (const product of group) {
    // 决策顺序固定，跳过当前决策，直接用其余下标构造键。
    let key = "";
    for (const other of decisions)
      if (other !== id) key += `${product.get(other)},`;
    const option = product.get(id)!;
    const byOption = groups.get(key);
    if (byOption) byOption.set(option, product);
    else groups.set(key, new Map([[option, product]]));
  }

  const reduced: Product[] = [];
  group.length = 0;
  for (const byOption of groups.values()) {
    if (
      byOption.size === domain.length &&
      domain.every((option) => byOption.has(option))
    ) {
      const rest = new Map(byOption.get(domain[0]!)!);
      rest.delete(id);
      reduced.push(rest);
    } else {
      for (const product of byOption.values()) group.push(product);
    }
  }
  return reduced.length ? reduced : undefined;
}

/**
 * 规范化：去重、吸收（P ⊆ Q ⟹ Q 冗余）、按 key 排序。
 * 出现空乘积即恒真；超过乘积上限返回 null。
 */
function canonicalize(products: readonly Product[]): Product[] | null {
  const unique = new Map<string, Product>();
  for (const product of products) {
    if (product.size === 0) return [new Map()];
    unique.set(productKey(product), product);
  }

  // 先看约束少的：更弱的乘积会吸收掉所有包含它的乘积
  const kept: Product[] = [];
  for (const candidate of [...unique.values()].sort(
    (a, b) => a.size - b.size,
  )) {
    if (kept.every((weaker) => !covers(candidate, weaker)))
      kept.push(candidate);
    // 后续乘积约束只会更多，无法再吸收已保留的乘积。
    if (kept.length > MAX_PRODUCTS) return null;
  }
  return kept.sort((a, b) => productKey(a).localeCompare(productKey(b)));
}

/** 判断已去重的两个乘积是否满足 product ⊋ weaker。 */
function covers(product: Product, weaker: Product): boolean {
  // 已经去重。嵌套选择的前缀相同，从最后一次选择开始比较更容易排除。
  if (weaker.size >= product.size) return false;
  const { decisions } = productInfo(weaker);
  for (let i = decisions.length - 1; i >= 0; i--) {
    const id = decisions[i]!;
    if (product.get(id) !== weaker.get(id)) return false;
  }
  return true;
}

function crossJoin(
  left: readonly Product[],
  right: readonly Product[],
): Product[] {
  const output: Product[] = [];
  for (const l of left) {
    for (const r of right) {
      const product = new Map(l);
      let contradiction = false;
      for (const [decisionId, optionIndex] of r) {
        const existing = product.get(decisionId);
        if (existing !== undefined && existing !== optionIndex) {
          contradiction = true;
          break;
        }
        product.set(decisionId, optionIndex);
      }
      if (!contradiction) output.push(product);
    }
  }
  return output;
}

// 乘积一旦参与求并就只读。排序和吸收会重复访问同一乘积。
const productCache = new WeakMap<
  Product,
  { decisions: DecisionId[]; key: string }
>();

function productInfo(product: Product) {
  const cached = productCache.get(product);
  if (cached) return cached;
  const decisions = [...product.keys()].sort((a, b) => a - b);
  const key = decisions.map((id) => `${id}=${product.get(id)}`).join(";");
  const info = { decisions, key };
  productCache.set(product, info);
  return info;
}

function productKey(product: Product): string {
  return productInfo(product).key;
}

/** 恒真是「单个空乘积」→ ""；恒假是「没有乘积」，两者必须可区分 */
function conditionKey(products: readonly Product[]): string {
  return products.length === 0
    ? "\u{0}"
    : products.map((product) => productKey(product)).join("|");
}

/**
 * 把乘积合并成展示形状：仅在一个 decision 上取值不同的乘积合并为同一
 * alternative 的多个 optionIndex（D1=A ∨ D1=B → 「A / B」）。
 */
function mergeProducts(products: readonly Product[]): DisplayAlternative[] {
  type MutableChoice = {
    decisionId: DecisionId;
    optionIndexes: OptionIndex[];
  };

  let alternatives: MutableChoice[][] = products.map((product) =>
    [...product.entries()]
      .sort(([a], [b]) => a - b)
      .map(([decisionId, optionIndex]) => ({
        decisionId,
        optionIndexes: [optionIndex],
      })),
  );

  // 反复合并：两个 alternative 只在一个 decision 的取值集合上不同、
  // 其余 decision 完全一致时，合并该 decision 的取值集合。
  let changed = alternatives.length <= MAX_MERGE_PRODUCTS;
  while (changed) {
    changed = false;
    for (let i = 0; i < alternatives.length && !changed; i += 1) {
      for (let j = i + 1; j < alternatives.length; j += 1) {
        const merged = tryMerge(alternatives[i]!, alternatives[j]!);
        if (merged) {
          alternatives = [
            ...alternatives.filter((_, index) => index !== i && index !== j),
            merged,
          ];
          changed = true;
          break;
        }
      }
    }
  }

  return alternatives.map((choices) => ({
    choices: choices.map((choice) => ({
      decisionId: choice.decisionId,
      optionIndexes: [...choice.optionIndexes].sort((a, b) => a - b),
    })),
  }));
}

function tryMerge(
  left: { decisionId: DecisionId; optionIndexes: OptionIndex[] }[],
  right: { decisionId: DecisionId; optionIndexes: OptionIndex[] }[],
): { decisionId: DecisionId; optionIndexes: OptionIndex[] }[] | null {
  if (left.length !== right.length) return null;
  let differing: { decisionId: DecisionId; options: OptionIndex[] } | null =
    null;

  for (const [i, element] of left.entries()) {
    const a = element!;
    const b = right[i]!;
    if (a.decisionId !== b.decisionId) return null;
    if (setsEqual(a.optionIndexes, b.optionIndexes)) continue;
    if (differing) return null;
    differing = {
      decisionId: a.decisionId,
      options: [...new Set([...a.optionIndexes, ...b.optionIndexes])],
    };
  }
  if (!differing) return null;
  return left.map((choice) =>
    choice.decisionId === differing!.decisionId
      ? {
          decisionId: choice.decisionId,
          optionIndexes: [...differing!.options],
        }
      : choice,
  );
}

function setsEqual(left: OptionIndex[], right: OptionIndex[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort((a, b) => a - b);
  const sortedRight = [...right].sort((a, b) => a - b);
  return sortedLeft.every((value, index) => value === sortedRight[index]);
}
