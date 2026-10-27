// IndexNow: submit only new, changed, and removed pages.
// `prepare` (after build, before deploy): hash each sitemap page, write _site/indexnow.json,
//   diff against the live copy from the previous deploy, save the changed URLs to .indexnow-pending.json.
// `submit` (after deploy): send the pending URLs. The key file lives at public/<key>.txt.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const host = "dominationchronicles.com";
const key = "65a1e23f68bf30c1752aa01a76471402";
const PENDING = ".indexnow-pending.json";
const mode = process.argv[2];

// Episode pages hash only their h-entry article: the sidebar lists recent episodes,
// so hashing the whole page would mark every page changed on each new episode.
function pageHash(html) {
	const part = html.match(/<article[^>]*h-entry[\s\S]*?<\/article>/)?.[0]
		?? html.match(/<main[\s\S]*?<\/main>/)?.[0]
		?? html;
	return createHash("sha256").update(part).digest("hex");
}

if (mode === "prepare") {
	const urls = [...readFileSync("_site/sitemap.xml", "utf8").matchAll(/<loc>(https:\/\/dominationchronicles\.com\/[^<]*)<\/loc>/g)].map((m) => m[1]);
	const current = {};
	for (const url of urls) {
		const path = new URL(url).pathname;
		const file = `_site${path.endsWith("/") ? path + "index.html" : path}`;
		if (existsSync(file)) current[url] = pageHash(readFileSync(file, "utf8"));
	}
	writeFileSync("_site/indexnow.json", JSON.stringify(current, null, 1) + "\n");

	const res = await fetch(`https://${host}/indexnow.json`, { signal: AbortSignal.timeout(15000) });
	let previous = {};
	if (res.ok) previous = await res.json();
	else if (res.status !== 404) throw new Error(`Could not read live indexnow.json (HTTP ${res.status}); not submitting.`);
	const changed = [
		...Object.keys(current).filter((url) => previous[url] !== current[url]),
		...Object.keys(previous).filter((url) => !(url in current)),
	];
	writeFileSync(PENDING, JSON.stringify(changed) + "\n");
	console.log(`IndexNow: ${changed.length} new/changed/removed of ${Object.keys(current).length} pages${res.ok ? "" : " (first run: no live manifest)"}`);
	changed.forEach((url) => console.log(`  ${url}`));
} else if (mode === "submit") {
	const urlList = existsSync(PENDING) ? JSON.parse(readFileSync(PENDING, "utf8")) : [];
	if (!urlList.length) {
		console.log("IndexNow: nothing to submit");
		process.exit(0);
	}
	const res = await fetch("https://api.indexnow.org/indexnow", {
		method: "POST",
		headers: { "Content-Type": "application/json; charset=utf-8" },
		body: JSON.stringify({ host, key, keyLocation: `https://${host}/${key}.txt`, urlList }),
		signal: AbortSignal.timeout(15000),
	});
	if (![200, 202].includes(res.status)) throw new Error(`IndexNow returned HTTP ${res.status}`);
	console.log(`IndexNow accepted ${urlList.length} URLs (HTTP ${res.status})`);
} else {
	throw new Error("Usage: node scripts/indexnow.mjs prepare|submit");
}
