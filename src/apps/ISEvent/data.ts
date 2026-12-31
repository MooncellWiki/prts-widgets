/** 模板写在 #IS-event-data-root 里的不期而遇事件 */
const readOption = (choose: HTMLElement, index: number) => {
  const { dataset } = choose;
  return {
    title: dataset.title,
    type: dataset.type,
    icon: dataset.icon,
    iconId: dataset.iconid,
    desc1: choose.querySelector(".desc1")?.innerHTML,
    desc2: choose.querySelector(".desc2")?.innerHTML,
    dest: Number.parseInt(dataset.dest || "0"),
    customBadgeText: choose.querySelector(".customBadgeText")?.innerHTML,
    subChoose: dataset.subchoose,
    index,
  };
};

/** 一个事件的全部场景 */
export const readScenes = (event: HTMLElement) =>
  (Array.from(event.children) as HTMLElement[]).map((scene) => {
    const { dataset } = scene;
    return {
      etype: dataset.etype,
      efloor: dataset.efloor?.split(",") || [],
      edesc: scene.querySelector(".edesc")?.innerHTML,
      name: dataset.name,
      ename: dataset.ename,
      nav: dataset.nav,
      index: dataset.index,
      image: dataset.image,
      text: scene.firstElementChild?.innerHTML,
      options: Array.from(
        scene.querySelectorAll<HTMLElement>(".choose"),
        readOption,
      ),
      prtsinfo: dataset.prtsinfo,
    };
  });

type Scenes = ReturnType<typeof readScenes>;

/** 导航用的分类：第一个场景带 etype 的事件开始一个新分类，后面的事件都归进去 */
export function buildNavigation(events: readonly Scenes[]) {
  const tabList: string[] = [];
  const eventNameList: string[][] = [];
  const floors = new Set<string>();
  for (const [first] of events) {
    if (!first) continue;
    if (first.etype) {
      tabList.push(first.etype);
      eventNameList.push([]);
    }
    for (const floor of first.efloor) floors.add(floor);
    eventNameList.at(-1)?.push(first.ename || first.name || "？？？");
  }
  return { tabList, eventNameList, floorList: ["ALL", ...[...floors].sort()] };
}
