{
const $ = (id) => document.getElementById(id);

// Le français est dans index.html. Ici, seulement l'anglais, avec les mêmes clés (data-t).
const EN = {
  name: "Shepherd",
  skip: "Skip to content", n1: "Areas", n2: "Routes", n3: "Guardians", n4: "Plans", n5: "Questions",
  h1: "At night, walk home on <span class='nb'>well-lit</span> streets.",
  lead: "Shepherd compares walking routes and favours streets with street lamps and cameras. It also shows the vigilance level around you. For now, it covers France.",
  status: "<b>In development.</b> The app is being tested on iPhone and is not on the App Store yet.",
  alt1: "Night map of central Marseille with the route from the Vieux-Port to Place Castellane, its street lamps lit and its cameras in purple",
  menu: "Menu", p1: "Try it: Vieux-Port to Castellane, in Marseille", k1: "Street lamp", k2: "Camera",
  z1: "A vigilance level every 170 metres",
  z2: "The map divides France into small areas, overseas territories included. Each one has a level, from “usual” to “very high”, and the app tells you why. Choose a city, then tap an area.",
  alt2: "Vigilance areas in the city centre. Use the left and right arrow keys to change area.",
  day: "Day", night: "Night", why: "What counts here",
  z3: "The app has no such button: it switches from day to night by itself, at sunset.",
  z4: "<b>This is an estimate.</b> Official figures stop at the level of the town, or the district in Paris, Lyon and Marseille. Within that, the app looks at the type of place: shops, bars at night, stations, lighting. The level describes a place at a given time, never the people who live there. No social data is used.",
  t1: "One more minute, 31 more street lamps",
  t2: "The shortest route is not always the one you want at midnight. Shepherd offers up to three and lets you choose. Here are the two routes from the map.",
  c1: "Street lamps", c1d: "They count the most at night, street by street. In daylight they don't count. A street with unknown lighting is never shown as lit.",
  c2: "Cameras", c2d: "The app knows where public street cameras are. It never sees their footage.",
  c3: "Vigilance", c3d: "Every area you cross weighs in the choice, and the most exposed stretch is pointed out before you leave.",
  c4: "The type of street", c4d: "A busy street is preferred to a footpath. Parks that close are avoided at night.",
  f1: "Checked in <b>1,483 towns</b>, by day and by night: <b>55,320 routes</b> found out of 55,420 attempts, <b>none</b> along a street closed to pedestrians.",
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
  "Secteur calme": "Quiet area", "Gare et correspondances": "Station and connections", "Secteur peu bâti": "Few buildings",
};
const LEVELS = {
  fr: ["Vigilance habituelle", "Vigilance légère", "Vigilance modérée", "Vigilance élevée", "Vigilance très élevée"],
  en: ["Usual vigilance", "Slight vigilance", "Moderate vigilance", "High vigilance", "Very high vigilance"],
};
// Mêmes couleurs que l'app (apps/mobile/src/theme.ts).
const COLORS = ["#34C759", "#FFCC00", "#FF9500", "#FF5E3A", "#C4161C"];
const OPACITY = [0.3, 0.38, 0.45, 0.5, 0.58];

const VILLES = (window.VILLES = {}); // chaque fichier villes/*.js s'y ajoute
VILLES.marseille = CARTE;

let lang = "fr", night = true, route = 1, city = "marseille", cell = 0, frame = 0;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const start = (c) => Math.max(0, c.cells.findIndex((z) => z.d === nearest(c)));
// Zone affichée au départ : la plus proche du centre de la carte.
function nearest(c) {
  const mid = (d) => { const [x, y] = d.match(/-?\d+/g).map(Number); return Math.hypot(x, y - 190); };
  return c.cells.reduce((a, b) => (mid(b.d) < mid(a.d) ? b : a)).d;
}

const roads = (m) => `<path class="road" stroke-width="3" d="${m.c}"/><path class="road" stroke-width="8" d="${m.b}"/><path class="road" stroke-width="14" d="${m.a}"/>`;
$("svg1").insertAdjacentHTML("beforeend",
  '<defs><radialGradient id="halo"><stop offset="0" stop-color="#ffc64d" stop-opacity=".42"/><stop offset=".4" stop-color="#ffae2b" stop-opacity=".13"/><stop offset="1" stop-color="#ffae2b" stop-opacity="0"/></radialGradient></defs>' +
  `<path class="sea" d="${CARTE.eau}"/>${roads(CARTE)}<g id="trace"></g>`);

const label = (x, y, text, anchor = "middle") => `<text class="place" x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;

/** Dessine le trajet choisi, puis avance le long de lui en allumant ses lampadaires. */
function drawRoute(animate) {
  const r = CARTE.routes[route], other = CARTE.routes[1 - route];
  const [x, y] = r.d.match(/-?\d+/g).map(Number);
  $("trace").innerHTML =
    `<path class="r" stroke="#6d83b8" stroke-width="7" stroke-dasharray="2 16" d="${other.d}"/>` +
    `<path class="r" stroke="#4d9dff" stroke-width="13" d="${r.d}" id="ligne"/>` +
    `<g class="lit">${r.lamp.map(([a, b, t]) => `<g data-p="${t}"><circle class="halo" cx="${a}" cy="${b}" r="58"/><circle class="lampp" cx="${a}" cy="${b}" r="6"/></g>`).join("")}` +
    r.cam.map(([a, b, t]) => `<circle class="camp" data-p="${t}" cx="${a}" cy="${b}" r="11"/>`).join("") + "</g>" +
    label(x, y - 42, "Vieux-Port") + label(695, 985, "Place Castellane", "end") +
    `<circle id="pas" cx="${x}" cy="${y}" r="20" fill="#fff" stroke="#007aff" stroke-width="11"/>`;
  cancelAnimationFrame(frame);
  const line = $("ligne"), walker = $("pas"), total = line.getTotalLength();
  const lights = [...$("trace").querySelectorAll("[data-p]")].sort((a, b) => a.dataset.p - b.dataset.p);
  const place = (p) => {
    const q = line.getPointAtLength(p * total);
    walker.setAttribute("cx", q.x);
    walker.setAttribute("cy", q.y);
  };
  if (!animate || calm.matches) return place(1);
  lights.forEach((e) => e.classList.add("off"));
  line.style.strokeDasharray = total;
  line.style.strokeDashoffset = total;
  let began = null, next = 0;
  const step = (now) => {
    began ??= now;
    const p = Math.min(1, (now - began) / 5500);
    line.style.strokeDashoffset = total * (1 - p);
    place(p);
    while (next < lights.length && +lights[next].dataset.p <= p + 0.015) lights[next++].classList.remove("off");
    if (p < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function drawChoice() {
  const en = lang === "en";
  $("choix").innerHTML = CARTE.routes.map((r, i) => {
    const km = (r.m / 1000).toFixed(1);
    return `<button type="button" id="trajet-${i}" role="radio" aria-checked="${i === route}" tabindex="${i === route ? 0 : -1}">` +
      `<b>${en ? ["Fastest", "Recommended"][i] : ["Le plus rapide", "Recommandé"][i]}</b><b class="t">${r.min} min</b>` +
      `<span>${en ? km : km.replace(".", ",")} km</span>` +
      `<span>${r.lamp.length} ${en ? "street lamps" : "lampadaires"}</span><span>${r.cam.length} ${en ? "cameras" : "caméras"}</span></button>`;
  }).join("");
  const names = en ? ["Fastest", "Recommended"] : ["Le plus rapide", "Recommandé"];
  const rows = [
    [en ? "Street lamps" : "Lampadaires", (r) => r.lamp.length, ""],
    [en ? "Cameras" : "Caméras", (r) => r.cam.length, ""],
    [en ? "Share on main streets" : "Part sur de grandes rues", (r) => r.main, en ? "%" : " %"],
    [en ? "Walking time" : "Durée à pied", (r) => r.min, " min"],
  ];
  $("duel").innerHTML = rows.map(([title, get, unit]) => {
    const v = CARTE.routes.map(get), max = unit.includes("%") ? 100 : Math.max(...v);
    return `<div><h3>${title}</h3>${v.map((n, i) => `<p><i style="width:${(n / max) * 100}%">${names[i]}</i>${n}${unit}</p>`).join("")}</div>`;
  }).join("");
}

function drawCity() {
  const m = VILLES[city];
  $("svg2").querySelectorAll(":scope > :not(title)").forEach((e) => e.remove());
  $("svg2").insertAdjacentHTML("beforeend", `<path class="sea" d="${m.eau}"/>` +
    m.cells.map((c, i) => `<path class="cell" data-i="${i}" d="${c.d}"/>`).join("") +
    `<g pointer-events="none"><g opacity=".8">${roads(m)}</g>${m.lieux.map(([t, x, y]) => label(x, y, t)).join("")}</g><path id="sel"/>`);
  $("villes").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.id === "v-" + city));
  drawZones();
}
function setCity(name) {
  const show = () => { city = name; cell = start(VILLES[name]); drawCity(); };
  if (VILLES[name]) return show();
  const s = document.createElement("script");
  s.src = `villes/${name}.js`;
  s.onload = show;
  document.head.append(s);
}

/** « Paris 3e arrondissement » devient « Paris, district 3 ». */
const place = (s) => (lang === "en" ? s.replace(/ (\d+)er? arrondissement/, ", district $1") : s);

function drawZones() {
  const key = night ? "n" : "j";
  document.querySelectorAll(".cell").forEach((p) => {
    const level = VILLES[city].cells[p.dataset.i][key];
    p.style.fill = COLORS[level];
    p.style.fillOpacity = OPACITY[level];
  });
  const c = VILLES[city].cells[cell], level = c[key];
  $("sel").setAttribute("d", c.d);
  $("fq").textContent = place(c.q);
  $("fl").textContent = LEVELS[lang][level];
  $("fb").innerHTML = COLORS.map((_, i) => `<i${i <= level ? ` style="background:${COLORS[level]}"` : ""}></i>`).join("");
  $("ff").replaceChildren(...c["f" + key].map(([label, effect]) => {
    const li = document.createElement("li"), em = document.createElement("em");
    const en = lang === "en";
    li.textContent = en ? EN_FACTORS[label] ?? place(label.replace("Statistiques officielles :", "Official statistics:")) : label;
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
  drawChoice();
  drawZones();
}

const pick = (i) => { route = i; drawChoice(); drawRoute(true); $("trajet-" + i).focus({ preventScroll: true }); };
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
  if (step) { e.preventDefault(); cell = (cell + step + VILLES[city].cells.length) % VILLES[city].cells.length; drawZones(); }
});
$("b-jour").addEventListener("click", () => { night = false; drawZones(); });
$("b-nuit").addEventListener("click", () => { night = true; drawZones(); });
$("langue").addEventListener("click", () => setLang(lang === "fr" ? "en" : "fr"));

$("villes").addEventListener("click", (e) => {
  if (e.target.id) setCity(e.target.id === "villes" ? city : e.target.id.slice(2));
});
const menu = (open) => { $("nav").classList.toggle("open", open); $("menu").setAttribute("aria-expanded", open); };
$("menu").addEventListener("click", () => menu(!$("nav").classList.contains("open")));
$("nav").addEventListener("click", () => menu(false));
addEventListener("keydown", (e) => { if (e.key === "Escape") menu(false); });

let saved = "fr";
try { saved = localStorage.getItem("langue") === "en" ? "en" : "fr"; } catch {}
setCity("marseille");
setLang(saved);
drawRoute(true);
}
