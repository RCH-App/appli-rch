// Relit les pages FFR Mon Club House et écrit data.json
import fs from "node:fs";
import * as cheerio from "cheerio";

const BASE = "https://monclubhouse.ffr.fr";
const CLUB = "RC Herouvillais"; // nom du club tel qu'écrit par la FFR
const COMPETS = {
  p: { // Première
    cal:  BASE + "/regionales/normandie/normandie-regionale-2-championnat-territorial/qualification-50159/calendrier-resultats",
    club: BASE + "/clubs/r-c-herouvillais/competitions/normandie-regionale-2-championnat-territorial/qualification-50159"
  },
  r: { // Réserve
    cal:  BASE + "/regionales/normandie/normandie-reserves-regionales-2-championnat-territorial/qualification-50165/calendrier-resultats",
    club: BASE + "/clubs/r-c-herouvillais/competitions/normandie-reserves-regionales-2-championnat-territorial/qualification-50165"
  }
};
// Équipes de jeunes (rassemblement avec Bayeux) : rangées à part dans data.json, sous "jeunes"
const JEUNES = {
  u19: {
    nom:  "Rassemblement Bayeux/herouville M19", // nom tel qu'écrit par la FFR
    cal:  BASE + "/regionales/normandie/normandie-regional-1-u19-championnat-territorial/qualification-50390/calendrier-resultats",
    club: BASE + "/clubs/r-c-herouvillais/competitions/normandie-regional-1-u19-championnat-territorial/qualification-50390"
  },
  u16: {
    nom:  "Rassemblement Bayeux/herouville M16",
    cal:  BASE + "/regionales/normandie/normandie-regional-1-u16-championnat-territorial/qualification-50391/calendrier-resultats",
    club: BASE + "/clubs/r-c-herouvillais/competitions/normandie-regional-1-u16-championnat-territorial/qualification-50391"
  }
};
const EXEMPT = /^Club Exempt/i; // journée sans adversaire : ni match, ni ligne de classement
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.5"
};

const clean = t => t.replace(/\s+/g, " ").replace(/[−–]/g, "-").trim();
const pause = ms => new Promise(r => setTimeout(r, ms));

async function page(url) {
  let derniere;
  for (let essai = 1; essai <= 3; essai++) {
    try {
      const r = await fetch(url, { headers: HEADERS });
      if (r.status >= 500) throw new Error("HTTP " + r.status);
      if (!r.ok) throw new Error(url + " -> HTTP " + r.status);
      const html = await r.text();
      return { $: cheerio.load(html), status: r.status, html };
    } catch (e) { derniere = e; await pause(2000 * essai); }
  }
  throw derniere;
}

// Texte d'un élément avec une espace entre chaque morceau ; les images sont remplacées par leur texte alternatif
export function texte($, el) {
  const out = [];
  const marche = n => {
    if (n.type === "text") out.push(n.data);
    else if (n.type === "tag") {
      if (n.name === "img") out.push(" " + (n.attribs.alt || "") + " ");
      else (n.children || []).forEach(marche);
      out.push(" ");
    }
  };
  marche($(el).get(0));
  return clean(out.join(" "));
}

// Exemple de texte lu : "Journée 6 22/11/2026 15:00 RC Alencon logo RC Alencon 31-10 Terminé RC Herouvillais logo RC Herouvillais"
export const MOTIF = /Journée (\d+) (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}) (.+?) logo \7 (?:(\d+)-(\d+) Terminé )?(.+?) logo \10$/;

// Lit un lien de match : date, heure, équipes (dans l'ordre domicile / extérieur) et score éventuel
export function analyserLien($, a) {
  const t = texte($, a);
  const d = t.match(/(\d{2})\/(\d{2})\/(\d{4})\D+?(\d{1,2}):(\d{2})/);
  if (!d) return null;
  let home, away;
  const noms = $(a).find("img").map((_, i) => ($(i).attr("alt") || "").trim()).get()
    .filter(x => / logo$/i.test(x)).map(x => x.replace(/ logo$/i, "").trim());
  if (noms.length >= 2) [home, away] = noms;
  else { const m = t.match(MOTIF); if (!m) return null; home = m[7]; away = m[10]; }
  const reste = t.replace(d[0], " ");
  const sc = reste.match(/(?<![\d\/:])(\d{1,3})\s*-\s*(\d{1,3})(?![\d\/:])/);
  return {
    d: `${d[3]}-${d[2]}-${d[1]}`, h: `${d[4].padStart(2, "0")}h${d[5]}`,
    home, away, s: sc ? [Number(sc[1]), Number(sc[2])] : null
  };
}

function lireMatchs($, k) {
  const liens = $('a[href*="/match/"]').toArray();
  const vus = new Set(), out = [];
  for (const a of liens) {
    const href = $(a).attr("href");
    if (vus.has(href)) continue;
    vus.add(href);
    const x = analyserLien($, a);
    if (x) out.push(x);
  }
  console.log(`[${k}] liens de match trouvés : ${vus.size}, lus : ${out.length}`);
  if (vus.size === 0) console.log(`[${k}] Début de la page reçue :`, clean($("body").text()).slice(0, 300));
  else if (out.length === 0) console.log(`[${k}] Exemple de lien :`, texte($, liens[0]).slice(0, 200), "| HTML :", $.html(liens[0]).slice(0, 400));
  return out;
}

function lireClassement($) {
  const rows = [];
  $("table tr").each((_, tr) => {
    const cells = $(tr).children();
    if (cells.length < 3) return;
    const nom = clean($(tr).find("a").first().text());
    const pts = parseInt(clean($(cells[cells.length - 1]).text()), 10);
    if (nom && !Number.isNaN(pts)) rows.push([nom, pts]);
  });
  return rows;
}

function lireStats($) {
  const txt = texte($, $("body"));
  const conc = txt.match(/(?<![\d+-])(\d+)\s*Points concédés/);
  const ecart = txt.match(/(?<![\d])([+-]?\d+)\s*Écart de points/);
  if (!conc || !ecart) throw new Error("Stats introuvables");
  const concedes = Number(conc[1]), e = Number(ecart[1]);
  return { marques: concedes + e, concedes, ecart: e };
}

// Lit une équipe de jeunes ; en cas d'échec, ce qui n'a pas pu être relu est conservé
async function lireJeunes(k, ancien) {
  const { nom, cal, club } = JEUNES[k];
  const res = { ...(ancien || {}) };
  try {
    const { $ } = await page(cal);
    const liste = lireMatchs($, k).filter(x => (x.home === nom || x.away === nom) && !EXEMPT.test(x.home) && !EXEMPT.test(x.away));
    console.log(`[${k}] matchs de l'équipe : ${liste.length}`);
    if (liste.length < 10) throw new Error(`Seulement ${liste.length} matchs lus`);
    res.matchs = liste.map(x => {
      const dom = x.home === nom, m = { d: x.d, h: x.h, adv: dom ? x.away : x.home, dom };
      if (x.s) m.s = dom ? x.s : [x.s[1], x.s[0]]; // toujours [notre équipe, adversaire]
      return m;
    }).sort((a, b) => a.d.localeCompare(b.d));
  } catch (e) { console.log(`::warning::Calendrier "${k}" non mis à jour : ${e.message}`); }
  try {
    const { $ } = await page(club);
    const c = lireClassement($).filter(x => !EXEMPT.test(x[0]));
    if (c.length < 6) throw new Error(`${c.length} lignes de classement lues`);
    res.classement = c;
    res.stats = lireStats($);
  } catch (e) { console.log(`::warning::Classement ou stats "${k}" non mis à jour : ${e.message}`); }
  return res;
}

async function main() {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  let ancien = {};
  try { ancien = JSON.parse(fs.readFileSync("data.json", "utf8")); } catch {}
  // On part des données précédentes : ce qui ne peut pas être relu est conservé.
  const matchs = {};
  for (const m of ancien.matchs || []) matchs[m.d] = { ...m };
  const classement = { ...(ancien.classement || {}) }, stats = { ...(ancien.stats || {}) };
  const reussi = { p: false, r: false };

  for (const k of ["p", "r"]) {
    try {
      const { $, status, html } = await page(COMPETS[k].cal);
      console.log(`[${k}] calendrier : HTTP ${status}, ${html.length} octets, titre « ${$("title").text().trim().slice(0, 80)} »`);
      const liste = lireMatchs($, k).filter(x => x.home === CLUB || x.away === CLUB);
      console.log(`[${k}] matchs du club : ${liste.length}`);
      if (liste.length < 10) throw new Error(`Seulement ${liste.length} matchs du club lus pour "${k}"`);
      for (const x of liste) {
        const dom = x.home === CLUB;
        const e = (matchs[x.d] ??= { d: x.d });
        e.adv = dom ? x.away : x.home; e.dom = dom;
        e["h" + k] = x.h;
        delete e[k]; if (k === "r") delete e.nr;
        if (x.s) {
          e[k] = dom ? x.s : [x.s[1], x.s[0]]; // toujours [RCH, adversaire]
          if (k === "r" && x.d > aujourdhui) e.nr = "Forfait de l'adversaire (score attribué par la FFR)";
        }
      }
      reussi[k] = true;
      try {
        const { $: $c } = await page(COMPETS[k].club);
        const c = lireClassement($c);
        if (c.length >= 6) classement[k] = c; else console.log(`::warning::Classement "${k}" illisible (${c.length} lignes) : ancien classement conservé`);
        stats[k] = lireStats($c);
      } catch (e) { console.log(`::warning::Classement ou stats "${k}" non mis à jour : ${e.message}`); }
    } catch (e) {
      console.log(`::${k === "p" ? "error" : "warning"}::Compétition "${k}" non mise à jour : ${e.message}`);
    }
  }
  if (!reussi.p) throw new Error("La lecture de la Première a échoué : voir les lignes [p] ci-dessus.");

  const jeunes = {};
  for (const k of ["u19", "u16"]) jeunes[k] = await lireJeunes(k, (ancien.jeunes || {})[k]);

  const nouveau = { matchs: Object.values(matchs).sort((a, b) => a.d.localeCompare(b.d)), classement, stats, jeunes };
  const memes = JSON.stringify({ matchs: ancien.matchs, classement: ancien.classement, stats: ancien.stats, jeunes: ancien.jeunes }) === JSON.stringify(nouveau);
  if (memes) { console.log("Aucun changement."); return; }
  fs.writeFileSync("data.json", JSON.stringify({ maj: new Date().toISOString(), ...nouveau }, null, 1));
  console.log("data.json mis à jour :", nouveau.matchs.length, "matchs");
}

if (process.argv[1] && process.argv[1].endsWith("scrape.mjs")) main().catch(e => { console.error(e); process.exit(1); });
