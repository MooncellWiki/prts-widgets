// 统计 prts.wiki 的模板调用量，输出 CSV：调用量,模板
// 用法：node docs/wiki/templates/count-usage.mjs [最低调用量，默认 500]
// 只读公开 API，不需要登录。

const min = Number(process.argv[2] ?? 500);
const api = "https://prts.wiki/api.php";

let offset = 0;
for (;;) {
  const params = new URLSearchParams({
    action: "query",
    list: "querypage",
    qppage: "Mostlinkedtemplates",
    qplimit: "500",
    qpoffset: String(offset),
    maxlag: "5",
    format: "json",
    formatversion: "2",
  });
  const response = await fetch(`${api}?${params}`, {
    headers: { "User-Agent": "prts-template-usage/1.0" },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.info);

  const { results } = data.query.querypage;
  const wanted = results.filter(({ value }) => Number(value) > min);
  for (const { value, title } of wanted) console.log(`${value},"${title}"`);

  // 结果按调用量从高到低排，出现不够数的就可以停
  if (wanted.length < results.length || !data.continue) break;
  offset = data.continue.qpoffset;
}
