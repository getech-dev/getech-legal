const html = await (await fetch("https://law.lis.virginia.gov/law-library/")).text();
const links = [...new Set([...html.matchAll(/href=["']([^"']+\.(?:pdf|csv))["']/gi)].map((match) => new URL(match[1], "https://law.lis.virginia.gov/law-library/").toString()))];
const groups = Object.groupBy(links, (url) => new URL(url).pathname.split("/").slice(0, 4).join("/"));
console.log(JSON.stringify(Object.fromEntries(Object.entries(groups).map(([key, values]) => [key, values.length]))));
const developers = await (await fetch("https://law.lis.virginia.gov/developers/")).text();
console.log([...new Set([...developers.matchAll(/href=["']([^"']+)["']/gi)].map((match) => match[1]).filter((href) => /api|service|json|xml/i.test(href)))].join("\n"));
