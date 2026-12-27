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

const clean = t => t.replace(/\s+/g, " ").replace(/[−–]/g, "-").trim();

async function page(url) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (appli RCH)" } });
  if (!r.ok) throw new Error(url + " -> HTTP " + r.status);
  return cheerio.load(await r.text());
}

// Exemple de texte lu : "Journée 6 22/11/2026 15:00 RC Alencon logo RC Alencon 31-10 Terminé RC Herouvillais logo RC Herouvillais"
export const MOTIF = /Journée (\d+) (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}) (.+?) logo \7 (?:(\d+)-(\d+) Terminé )?(.+?) logo \10$/;

export function analyserTexte(t) {
  const m = clean(t).match(MOTIF);
  if (!m) return null;
  return {
    d: `${m[4]}-${m[3]}-${m[2]}`, h: `${m[5]}h${m[6]}`,
    home: m[7], away: m[10],
    s: m[8] === undefined ? null : [Number(m[8]), Number(m[9])]
  };
}

function lireMatchs($) {
  const vus = new Set(), out = [];
  $('a[href*="/match/"]').each((_, a) => {
    const href = $(a).attr("href");
    if (vus.has(href)) return;
    vus.add(href);
    const $a = $(a).clone();
    $a.find("img").each((_, i) => { $(i).replaceWith(" " + ($(i).attr("alt") || "") + " "); });
    const x = analyserTexte($a.text());
    if (x) out.push(x);
  });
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
  const txt = clean($("body").text());
  const conc = txt.match(/(\d+)\s*Points concédés/);
  const ecart = txt.match(/([+-]?\d+)\s*Écart de points/);
  if (!conc || !ecart) throw new Error("Stats introuvables");
  const concedes = Number(conc[1]), e = Number(ecart[1]);
  return { marques: concedes + e, concedes, ecart: e };
}

async function main() {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const matchs = {}, classement = {}, stats = {};
  for (const k of ["p", "r"]) {
    const liste = lireMatchs(await page(COMPETS[k].cal)).filter(x => x.home === CLUB || x.away === CLUB);
    if (liste.length < 10) throw new Error(`Seulement ${liste.length} matchs lus pour "${k}" : la page a peut-être changé`);
    for (const x of liste) {
      const dom = x.home === CLUB;
      const e = (matchs[x.d] ??= { d: x.d, adv: dom ? x.away : x.home, dom });
      e["h" + k] = x.h;
      if (x.s) {
        e[k] = dom ? x.s : [x.s[1], x.s[0]]; // toujours [RCH, adversaire]
        if (k === "r" && x.d > aujourdhui) e.nr = "Forfait de l'adversaire (score attribué par la FFR)";
      }
    }
    const $club = await page(COMPETS[k].club);
    classement[k] = lireClassement($club);
    if (classement[k].length < 6) throw new Error(`Classement illisible pour "${k}"`);
    stats[k] = lireStats($club);
  }
  const nouveau = { matchs: Object.values(matchs).sort((a, b) => a.d.localeCompare(b.d)), classement, stats };
  let ancien = {};
  try { ancien = JSON.parse(fs.readFileSync("data.json", "utf8")); } catch {}
  const memes = JSON.stringify({ matchs: ancien.matchs, classement: ancien.classement, stats: ancien.stats }) === JSON.stringify(nouveau);
  if (memes) { console.log("Aucun changement."); return; }
  fs.writeFileSync("data.json", JSON.stringify({ maj: new Date().toISOString(), ...nouveau }, null, 1));
  console.log("data.json mis à jour :", nouveau.matchs.length, "matchs");
}

if (process.argv[1] && process.argv[1].endsWith("scrape.mjs")) main().catch(e => { console.error(e); process.exit(1); });
