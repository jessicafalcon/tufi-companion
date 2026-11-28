// The circle member's page: what its head contains as the server sends it, for a browser and for
// the fetchers that build link previews. Needs a running server (any API base):
//   PORT=3002 npm run dev      then      node src/app/_checks/fix-circle-head.mjs
import { BASE, check, finish } from "./browser.mjs";

const agents = {
  "a phone browser": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  "WhatsApp's preview fetcher": "WhatsApp/2.23.20.0",
  "facebookexternalhit": "facebookexternalhit/1.1",
  "Slackbot": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "Twitterbot": "Twitterbot/1.0",
};
const DESCRIPTION = "A short routine, someone from your circle, and proof it was done properly.";

/** Every title, meta and link tag of a page, and whether each sits in the head. */
async function tags(path, agent) {
  const response = await fetch(`${BASE}${path}`, { headers: { "user-agent": agent } });
  const html = await response.text();
  const head = html.slice(html.indexOf("<head"), html.indexOf("</head>"));
  const all = html.match(/<title[^>]*>[^<]*<\/title>|<meta[^>]*>|<link[^>]*>/g) ?? [];
  return { status: response.status, html, head, all, inHead: all.filter((t) => head.includes(t)) };
}
const meta = (list) => list.filter((t) => !t.startsWith("<link") || /rel="(manifest|icon|apple-touch-icon|canonical|alternate)"/.test(t));

for (const [who, agent] of Object.entries(agents)) {
  console.log(`\nThe circle page, as sent to ${who}`);
  const page = await tags("/circle/stub-circle-1", agent);
  check("answers 200", page.status === 200);
  const titles = page.all.filter((t) => t.startsWith("<title"));
  check('one title, "Invitation"', titles.length === 1 && titles[0] === "<title>Invitation</title>", titles.join(" "));
  check("no description tag, in the head or anywhere in the page", !page.all.some((t) => /name="description"/.test(t)));
  check("the root layout's description is nowhere in what was sent, scripts included", !page.html.includes(DESCRIPTION));
  check("no Open Graph or Twitter tag", !page.all.some((t) => /property="og:|name="twitter:/.test(t)));
  check("no app name, generator, keywords, author or theme colour tag", !page.all.some((t) => /name="(application-name|generator|keywords|author|theme-color|apple-mobile-web-app[^"]*)"/.test(t)));
  check("no manifest, icon, canonical or alternate link", !page.all.some((t) => /rel="(manifest|icon|shortcut icon|apple-touch-icon|canonical|alternate)"/.test(t)));
  check('the word "Tufi" is not in the head', !/tufi/i.test(page.head));
  check('the word "Tufi" is not in any title or meta tag', !page.all.some((t) => !t.startsWith("<link") && /tufi/i.test(t)));
  console.log(`     title and meta tags: ${meta(page.all).join(" ")}`);
}

console.log("\nThe member's and the reviewer's pages keep the app's title and description");
for (const path of ["/", "/reviewer"]) {
  const page = await tags(path, agents["facebookexternalhit"]);
  check(`${path} has the title "Tufi" and the description`, page.all.includes("<title>Tufi</title>") && page.all.some((t) => t.includes(DESCRIPTION)), meta(page.all).join(" "));
}

console.log("\nOther addresses under /circle");
for (const path of ["/circle/no-such-link", "/circle"]) {
  const page = await tags(path, agents["facebookexternalhit"]);
  console.log(`     ${path}: ${page.status}  ${meta(page.all).join(" ")}`);
}
finish();
