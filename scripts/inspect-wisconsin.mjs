const pages = [
  "https://docs.legis.wisconsin.gov/statutes/statutes",
  "https://docs.legis.wisconsin.gov/code/admin_code",
  "https://docs.legis.wisconsin.gov/document/administrativecode/Adm",
  "https://www.wicourts.gov/supreme/sc_rules.jsp",
];

for (const page of process.env.PAGE ? [process.env.PAGE] : pages) {
  const response = await fetch(page);
  if (!response.ok) throw new Error(`${response.status} ${page}`);
  const html = await response.text();
  if (process.env.TARGET) { const at=html.indexOf(process.env.TARGET); console.log(html.slice(Math.max(0,at-500),at+5000)); }
  if (page.endsWith(".js")) { const contexts=[]; for (const term of ["api","http","json","AdminCode","getAll","agency"]) { let at=-1; while((at=html.toLowerCase().indexOf(term.toLowerCase(),at+1))>=0&&contexts.length<300) contexts.push(html.slice(Math.max(0,at-180),at+300)); } console.log(JSON.stringify({ contexts }, null, 2)); }
  if (page.includes("wicourts.gov")) console.log(JSON.stringify({ rawRuleLinks: [...new Set([...html.matchAll(/[^"'<>\s]*(?:chap|sc\/rules)[^"'<>\s]*/gi)].map((match) => match[0]))].slice(0,100) }, null, 2));
  const links = [...html.matchAll(/(?:href|src)=["']([^"']+)["']/gi)].map((match) =>
    new URL(match[1], page).toString(),
  );
  console.log(JSON.stringify({ page, links: [...new Set(links)].filter((link) => process.env.ALL ||
    /(?:\.pdf(?:$|\?)|\/document\/|\/code\/admin_code\/|\/sc\/rules\/)/i.test(link),
  ) }, null, 2));
}
