{
const $ = (id) => document.getElementById(id);

// Le français est dans index.html. Ici, seulement l'anglais, avec les mêmes clés (data-t).
const EN = {
  name: "Shepherd",
  skip: "Skip to content", n1: "Areas", n2: "Routes", n3: "Guardians", n4: "Plans", n5: "Questions",
  h1: "At night, walk home on <span class='nb'>well-lit</span> streets.",
  lead: "Shepherd compares walking routes and favours streets with street lamps and cameras. It also shows the vigilance level around you. For now, it covers France.",
  status: "<b>In development.</b> The app is being tested on iPhone and is not on the App Store yet.",
  cta: "See how a route is chosen",
  alt1: "Map of central Marseille with the route from the Vieux-Port to Place Castellane, its street lamps in yellow and its cameras in purple",
  p1: "Vieux-Port to Castellane", k1: "Street lamp", k2: "Camera",
  z1: "A vigilance level every 170 metres",
  z2: "The map divides France into small areas, overseas territories included. Each one has a level, from “usual” to “very high”, and the app tells you why. Tap an area of Marseille to try it.",
  alt2: "Vigilance areas in central Marseille. Use the left and right arrow keys to change area.",
  day: "Day", night: "Night", why: "What counts here",
  z3: "The app has no such button: it switches from day to night by itself, at sunset.",
  z4: "<b>This is an estimate.</b> Official figures stop at the level of the town, or the district in Paris, Lyon and Marseille. Within that, the app looks at the type of place: shops, bars at night, stations, lighting. The level describes a place at a given time, never the people who live there. No social data is used.",
  t1: "A well-lit street is worth an extra minute",
  t2: "The shortest route is not always the one you want at midnight. Shepherd offers up to three and lets you choose.",
  c1: "Street lamps", c1d: "They count the most at night, street by street. In daylight they don't count. A street with unknown lighting is never shown as lit.",
  c2: "Public street cameras", c2d: "The app knows where they are. It never sees their footage.",
  c3: "The vigilance level", c3d: "Every area you cross weighs in the choice, and the most exposed stretch is pointed out before you leave.",
  c4: "The type of street", c4d: "A busy street is preferred to a footpath. Parks that close are avoided at night.",
  f1n: "1,483", f1: "towns where routes were checked, by day and by night",
  f2n: "55,320", f2: "routes found out of 55,420 attempts", f3: "routes along a street closed to pedestrians",
  s1: "In danger, call the emergency services first",
  s2: "The red SOS button stays visible on the map. It opens these three numbers, free and unlimited, with or without a subscription.",
  u1: "Police, in France", u2: "Emergencies, anywhere in Europe", u3: "By text, if you can't speak",
  s3: "Shepherd does not replace the emergency services and does not guarantee your safety.",
  soon: "In preparation", g1: "Guardians, neighbours ready to come",
  g2: "A Guardian is a person with a verified identity who agrees to receive nearby alerts in a separate app. This service is not open: today, nobody receives alerts.",
  r1: "What a Guardian does", r1a: "Calls 17, the police.", r1b: "Stays with you or walks with you.", r1c: "Gives a statement about what they saw.",
  r2: "What they never do", r2a: "Chase anyone.", r2b: "Confront anyone or take justice into their own hands.", r2c: "Put themselves in danger: they can always say no.",
  g3: "Your exact position would only be shown to the Guardian chosen to help.",
  o1: "The essentials are free", o2: "Free", o2a: "Map of vigilance levels", o2b: "Routes along lit streets, with directions",
  o2c: "Alert when you enter an area, widget", o2d: "Incident reports", o2e: "Access to 17, 112 and 114",
  o3s: "Coming later", o3p: "€2 <small>per month</small>", o3a: "Everything in Free", o3b: "One alert a month to nearby Guardians",
  o3c: "An unused alert is lost at the end of the month", o3d: "After an alert, a police complaint is needed before using another",
  q0: "Questions", q1: "When can I install it?",
  q1r: "There is no date yet. The app runs on a test iPhone, and its server is not online for the public yet.",
  q6: "Does it work outside France?",
  q6r: "Not yet. Areas and routes only cover France today, overseas territories included. Other countries are planned, with no date so far. In France, the app is called Berger.",
  q2: "What happens to my location?",
  q2r: "The server receives the area on screen, your starting point when you ask for a route, and your position if you leave the route, to recalculate it. It does not store them. Address searches go through the French mapping agency, IGN. An incident report also sends your position. With the widget, your last position stays on your phone.",
  q3: "Where does the data come from?",
  q3r: "Statistics come from the French Interior Ministry (SSMSI, 2023 to 2025), shops from the Sirene register, and streets, cameras and lamps from OpenStreetMap, completed by public lighting inventories. These records are incomplete: some cameras and lamps are missing.",
  q4: "Why is my town grey?",
  q4r: "The ministry does not publish enough figures for about 10,400 small towns. The app then shows “No data” rather than guessing.",
  q5: "Will Guardians be paid?",
  q5r: "Nothing is paid today. A reward is an idea, and a lawyer has to approve it first.",
  e1: "<b>In an emergency: 17, 112, or 114 by text.</b>",
  e2: 'Maps on this page: streets and cameras © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (ODbL). Street lamps: City of Marseille, 2023 inventory, and OpenStreetMap. Sea: IGN, BD TOPO. Statistics: SSMSI. Businesses: Sirene. Routes and levels computed by Shepherd in December 2026.',
};
const EN_ALT = {
  a1: "The app gives walking directions in Marseille, in French: leave along La Canebière, 19 minutes left",
  a2: "The app's SOS screen, in French: call 17 or 112, text 114, then the Protection subscription at €2 a month, coming later",
  a3: "Test screen of the Guardians app, in French: someone needs help 6 minutes away on foot, with the choices “I can go” and “Not this time”",
};
const EN_FACTORS = {
  "Nuit": "Night", "Rue bien éclairée la nuit": "Street well lit at night", "Peu d'éclairage la nuit": "Little lighting at night",
  "Plusieurs bars ouverts le soir": "Several bars open in the evening", "Pôle de transport": "Transport hub",
  "Rues commerçantes très fréquentées": "Very busy shopping streets", "Rues commerçantes fréquentées": "Busy shopping streets",
  "Secteur calme": "Quiet area", "Secteur peu bâti": "Few buildings",
};
const LEVELS = {
  fr: ["Vigilance habituelle", "Vigilance légère", "Vigilance modérée", "Vigilance élevée", "Vigilance très élevée"],
  en: ["Usual vigilance", "Slight vigilance", "Moderate vigilance", "High vigilance", "Very high vigilance"],
};
// Mêmes couleurs que l'app (apps/mobile/src/theme.ts).
const COLORS = ["#34C759", "#FFCC00", "#FF9500", "#FF5E3A", "#C4161C"];
const OPACITY = [0.3, 0.38, 0.45, 0.5, 0.58];

let lang = "fr", night = true, route = 1;
let cell = Math.max(0, CARTE.cells.findIndex((c) => c.q === "Noailles"));

const base = (hex) => `<path class="sea" d="${CARTE.eau}"/>${hex}` +
  `<g ${hex ? 'pointer-events="none" opacity=".8"' : ""}><path class="road" stroke-width="3" d="${CARTE.c}"/><path class="road" stroke-width="8" d="${CARTE.b}"/><path class="road" stroke-width="14" d="${CARTE.a}"/></g>`;
const dots = (list, r, cls) => list.map(([x, y]) => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`).join("");

$("svg1").insertAdjacentHTML("beforeend", base("") + '<g id="trace"></g>');
$("svg2").insertAdjacentHTML("beforeend",
  base(CARTE.cells.map((c, i) => `<path class="cell" data-i="${i}" d="${c.d}"/>`).join("")) + '<path id="sel"/>');

function drawRoute() {
  const [from, to] = [CARTE.routes[route], CARTE.routes[1 - route]];
  const [x, y] = from.d.match(/-?\d+/g).map(Number);
  const color = (i) => (i ? "var(--route)" : "var(--alt)");
  $("trace").innerHTML =
    `<path class="r" stroke="${color(1 - route)}" stroke-width="9" opacity=".45" d="${to.d}"/>` +
    `<path class="r" stroke="#fff" stroke-width="24" d="${from.d}"/><path class="r" stroke="${color(route)}" stroke-width="15" d="${from.d}"/>` +
    dots(from.lamp, 7.5, "lampp") + dots(from.cam, 10, "camp") +
    `<circle cx="${x}" cy="${y}" r="21" fill="#1976D2" stroke="#fff" stroke-width="8"/>` +
    `<text class="place" x="${x}" y="${y - 38}" text-anchor="middle">Vieux-Port</text><text class="place" x="705" y="975" text-anchor="end">Place Castellane</text>`;
  const en = lang === "en";
  $("choix").innerHTML = CARTE.routes.map((r, i) => {
    const km = (r.m / 1000).toFixed(1);
    return `<button type="button" id="trajet-${i}" role="radio" class="${i ? "rec" : ""}" aria-checked="${i === route}" tabindex="${i === route ? 0 : -1}"><i></i>` +
      `<b>${en ? ["Fastest", "Recommended"][i] : ["Le plus rapide", "Recommandé"][i]}</b><b>${r.min} min</b>` +
      `<span>${en ? km : km.replace(".", ",")} km</span>` +
      `<span>${r.lamp.length} ${en ? "street lamps" : "lampadaires"}, ${r.cam.length} ${en ? "cameras" : "caméras"}</span></button>`;
  }).join("");
}

function drawZones() {
  const key = night ? "n" : "j";
  document.querySelectorAll(".cell").forEach((p) => {
    const level = CARTE.cells[p.dataset.i][key];
    p.style.fill = COLORS[level];
    p.style.fillOpacity = OPACITY[level];
  });
  const c = CARTE.cells[cell], level = c[key];
  $("sel").setAttribute("d", c.d);
  $("fq").textContent = c.q;
  $("fl").textContent = LEVELS[lang][level];
  $("fb").innerHTML = COLORS.map((_, i) => `<i${i <= level ? ` style="background:${COLORS[level]}"` : ""}></i>`).join("");
  $("ff").replaceChildren(...c["f" + key].map(([label, effect]) => {
    const li = document.createElement("li"), em = document.createElement("em");
    const en = lang === "en";
    li.textContent = en ? EN_FACTORS[label] ?? label.replace("Statistiques officielles :", "Official statistics:").replace(/(\d+)er? arrondissement/, "district $1") : label;
    em.textContent = effect > 1 ? (en ? "raises" : "augmente") : effect < 1 ? (en ? "lowers" : "diminue") : (en ? "neutral" : "neutre");
    li.append(em);
    return li;
  }));
  $("b-nuit").setAttribute("aria-pressed", night);
  $("b-jour").setAttribute("aria-pressed", !night);
}

const FR = {}, FR_ALT = {};
document.querySelectorAll("[data-t]").forEach((e) => (FR[e.dataset.t] = e.innerHTML));
document.querySelectorAll("[data-alt]").forEach((e) => (FR_ALT[e.dataset.alt] = e.alt));
function setLang(l) {
  lang = l;
  const en = l === "en";
  document.documentElement.lang = l;
  document.title = en ? "Shepherd" : "Berger"; // nom en France, nom ailleurs
  document.querySelectorAll("[data-t]").forEach((e) => (e.innerHTML = (en ? EN : FR)[e.dataset.t]));
  document.querySelectorAll("[data-alt]").forEach((e) => (e.alt = (en ? EN_ALT : FR_ALT)[e.dataset.alt]));
  const b = $("langue");
  b.textContent = en ? "Français" : "English";
  b.lang = en ? "fr" : "en";
  b.setAttribute("aria-label", en ? "Lire ce site en français" : "Read this site in English");
  try { localStorage.setItem("langue", l); } catch {}
  drawRoute();
  drawZones();
}

const pick = (i) => { route = i; drawRoute(); $("trajet-" + i).focus({ preventScroll: true }); };
$("choix").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) pick(+b.id.slice(-1));
});
$("choix").addEventListener("keydown", (e) => {
  if (e.key.startsWith("Arrow")) { e.preventDefault(); pick(1 - route); }
});
$("svg2").addEventListener("click", (e) => {
  if (e.target.dataset.i) { cell = +e.target.dataset.i; drawZones(); }
});
$("svg2").addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (step) { e.preventDefault(); cell = (cell + step + CARTE.cells.length) % CARTE.cells.length; drawZones(); }
});
$("b-jour").addEventListener("click", () => { night = false; drawZones(); });
$("b-nuit").addEventListener("click", () => { night = true; drawZones(); });
$("langue").addEventListener("click", () => setLang(lang === "fr" ? "en" : "fr"));

let saved = "fr";
try { saved = localStorage.getItem("langue") === "en" ? "en" : "fr"; } catch {}
setLang(saved);
}
