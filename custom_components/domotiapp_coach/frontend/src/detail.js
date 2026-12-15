/**
 * Gedetailleerd in Historie (v0.273.0): een dag per vijf minuten in plaats van per uur.
 *
 * Een bewoner van een klantwoning op 14-12-2026, over gas per uur: "Dit vertelt me namelijk
 * heel duidelijk wat mijn ketel aan het doen is. Het verbruik per uur zegt me helemaal niks."
 * En over het net, met de app van zijn energiemeter ernaast: de as de hele dag, de schaal in
 * watt, "Dan kun je verbruik beter op waarde schatten. Piek t.o.v. normaal bijvoorbeeld."
 *
 * Hier staat de keuze (per scherm, zoals de indeling) en de tekening; views/history.js haalt
 * de gegevens en zet ze erin. Kent Home Assistant niet, zodat test_rapport.mjs het kan
 * nameten.
 *
 * Een punt is `{t, duur, v, piek?, basis?}`: het echte begin in milliseconden, hoe lang het
 * blok duurt, de waarde, en eventueel de piek erin en waar een gestapelde laag begint. Op het
 * echte moment en niet op de klok van het huis, zodat een dag van 23 of 25 uur (zomer- en
 * wintertijd) klopt.
 */

import { nt } from "./i18n.js";

/** De twee weergaven bij Dag. `label` gaat door `t()` waar het getoond wordt. */
export const WEERGAVEN = [
  { id: "uur", label: nt("Per uur") },
  { id: "detail", label: nt("Gedetailleerd") },
];

const KEY = "dac-history-detail";

/** De keuze op dit scherm: "uur" (standaard) of "detail". */
export function weergave() {
  try {
    return localStorage.getItem(KEY) === "detail" ? "detail" : "uur";
  } catch {
    return "uur";
  }
}

/** De keuze onthouden op dit scherm; per uur is de standaard en hoeft niet bewaard. */
export function bewaarWeergave(id) {
  try {
    if (id === "detail") localStorage.setItem(KEY, "detail");
    else localStorage.removeItem(KEY);
  } catch {
    // Privé venster of een volle opslag: dan geldt het alleen tot het paneel opnieuw laadt.
  }
}

/**
 * Het fijnste dat er van een sensor is: de blokken van vijf minuten van de recorder, en
 * anders de kwartieren uit de eigen opslag. `stap` in minuten.
 */
export function fijnste(vijf, kwartieren, entity) {
  const v = vijf?.get?.(entity) ?? [];
  if (v.length) return { rijen: v, stap: 5 };
  const k = kwartieren?.get?.(entity) ?? [];
  return { rijen: k, stap: k.length ? 15 : 0 };
}

const ms = (rij) => (rij.utc ? rij.utc.getTime() : new Date(rij.start).getTime());

/** Rijen met een gemiddelde en een piek als punten, positief (`teken` -1 draait om). */
export function vermogenPunten(rijen, stap, teken = 1) {
  return (rijen ?? []).map((rij) => {
    const gem = teken * Number(rij.gemiddeld);
    // Bij omdraaien wordt het laagste de piek.
    const piek = teken > 0 ? Number(rij.piek) : -Number(rij.laagste);
    return { t: ms(rij), duur: stap * 60000, v: Math.max(0, gem), piek: Math.max(0, gem, piek) };
  });
}

/**
 * Het net in twee richtingen: `afname` en `terug`, elk met een piek. Bij een meter met een
 * teken komen ze uit dezelfde sensor (met het vinkje omdraaien), anders uit twee. De meter
 * van `grid_mode` eerst en de andere als die niets heeft, zoals `netReeks` (tijdlijn.js).
 *
 * @param {object} bronnen `settings.sources`
 * @param {(entity: string) => {rijen: object[], stap: number}} reeksVan
 */
export function netPunten(bronnen, reeksVan) {
  const teken = bronnen?.grid_signed_invert ? -1 : 1;
  const getekend = () => {
    const { rijen, stap } = reeksVan(bronnen?.grid_signed);
    if (!rijen.length) return null;
    return {
      afname: vermogenPunten(rijen, stap, teken),
      terug: vermogenPunten(rijen, stap, -teken),
      stap,
    };
  };
  const los = () => {
    const af = reeksVan(bronnen?.grid_import);
    const op = reeksVan(bronnen?.grid_export);
    if (!af.rijen.length && !op.rijen.length) return null;
    return {
      afname: vermogenPunten(af.rijen, af.stap),
      terug: vermogenPunten(op.rijen, op.stap),
      stap: Math.max(af.stap, op.stap),
    };
  };
  const [eerst, dan] = bronnen?.grid_mode === "signed" ? [getekend, los] : [los, getekend];
  return eerst() ?? dan() ?? { afname: [], terug: [], stap: 0 };
}

/** De blokjes van een teller als punten van vijf minuten, maal `factor` (1000 voor liters). */
export function blokPunten(rijen, factor = 1) {
  return (rijen ?? []).map((rij) => ({ t: ms(rij), duur: 300000, v: Math.max(0, Number(rij.waarde) * factor) }));
}

/**
 * Gestapeld (Per apparaat): elke laag begint waar de vorige ophield, op het raster van de
 * fijnste laag. Een laag met kwartieren telt in elk blok van vijf minuten van dat kwartier.
 *
 * @param {{punten: object[]}[]} lagen van onder naar boven
 * @returns {object[][]} per laag de punten met `basis`
 */
export function stapel(lagen) {
  const stap = Math.min(...lagen.flatMap((laag) => laag.punten.map((p) => p.duur)), Infinity);
  if (!Number.isFinite(stap)) return lagen.map(() => []);
  const tijden = [...new Set(lagen.flatMap((laag) => laag.punten.flatMap((p) => {
    const uit = [];
    for (let t = p.t; t < p.t + p.duur; t += stap) uit.push(t);
    return uit;
  })))].sort((a, b) => a - b);
  const basis = new Map(tijden.map((t) => [t, 0]));
  return lagen.map((laag) => {
    const uit = [];
    for (const t of tijden) {
      const p = bijTijd(laag.punten, t, false);
      if (!p) continue;
      const onder = basis.get(t);
      uit.push({ t, duur: stap, v: p.v, basis: onder });
      basis.set(t, onder + p.v);
    }
    return uit;
  });
}

/** Meer reeksen opgeteld tot één (zon op twee omvormers, "Overige apparaten"), op het fijnste raster. */
export function optellen(lijsten) {
  const lagen = (lijsten ?? []).filter((punten) => punten?.length).map((punten) => ({ punten }));
  if (lagen.length === 1) return lagen[0].punten;
  const gestapeld = stapel(lagen);
  const som = new Map();
  for (const laag of gestapeld) {
    for (const p of laag) {
      const oud = som.get(p.t);
      som.set(p.t, { t: p.t, duur: p.duur, v: (oud?.v ?? 0) + p.v });
    }
  }
  return [...som.values()].sort((a, b) => a.t - b.t);
}

/**
 * Het punt waar dit moment in valt, of (met `dichtbij`) het dichtstbijzijnde binnen een blok.
 */
export function bijTijd(punten, moment, dichtbij = true) {
  let beste = null;
  for (const p of punten ?? []) {
    if (moment >= p.t && moment < p.t + p.duur) return p;
    if (!dichtbij) continue;
    const afstand = Math.min(Math.abs(moment - p.t), Math.abs(moment - (p.t + p.duur)));
    if (afstand <= p.duur && (!beste || afstand < beste.afstand)) beste = { p, afstand };
  }
  return beste?.p ?? null;
}

/** De mediaan van de waarden: het gewone verbruik van die dag, naast de pieken. */
export function mediaan(punten) {
  const v = (punten ?? []).map((p) => p.v).filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Een ronde stap voor de schaal: 1, 2, 2,5 of 5 maal een macht van tien, hoogstens drie lijnen. */
export function schaalStap(max) {
  if (!(max > 0)) return 1;
  const ruw = max / 3;
  const macht = 10 ** Math.floor(Math.log10(ruw));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * macht >= ruw) return f * macht;
  return 10 * macht;
}

const TOP = 14;
const ONDERRAND = 22;

/**
 * De tekening van één dag: de as van middernacht tot middernacht, de schaal links, en de lagen.
 *
 * @param {object} o
 * @param {number} o.W breedte, `o.H` hoogte
 * @param {number} o.begin en `o.eind`: het echte begin en einde van de dag in ms
 * @param {{ms: number, label: string}[]} o.uren de bijschriften onder de as
 * @param {object[]} o.boven lagen boven de lijn: `{punten, kleur, soort: "vlak"|"trap"|"lijn", piek?}`
 * @param {object[]} [o.onder] lagen onder de lijn (teruglevering), dezelfde vorm
 * @param {(v: number) => string} o.eenheid hoe een waarde op de schaal staat
 * @param {number} [o.nu] het moment van nu, voor vandaag
 * @param {number} [o.gewoon] een rustige lijn op deze waarde (de mediaan)
 * @param {string} [o.label] voor `aria-label`
 * @returns {{svg: string, x: (ms: number) => number, moment: (px: number) => number}}
 */
export function tekenDetail(o) {
  const { W, H, begin, eind } = o;
  const BOTTOM = H - ONDERRAND;
  const lengte = Math.max(1, eind - begin);
  const x = (moment) => 4 + Math.min(1, Math.max(0, (moment - begin) / lengte)) * (W - 8);
  const moment = (px) => begin + ((px - 4) / Math.max(1, W - 8)) * lengte;

  const hoogste = (lagen) => Math.max(0, ...lagen.flatMap((laag) =>
    laag.punten.map((p) => (laag.piek ? Math.max(p.v, p.piek ?? 0) : p.v) + (p.basis ?? 0))));
  const boven = o.boven ?? [];
  const onder = o.onder ?? [];
  const maxBoven = hoogste(boven);
  const maxOnder = hoogste(onder);
  const stap = schaalStap(Math.max(maxBoven, maxOnder, 1e-9));
  const kopBoven = maxBoven > 0 ? Math.ceil((maxBoven * 1.04) / stap) * stap : (maxOnder > 0 ? 0 : stap);
  // Onder de lijn alleen zoveel ruimte als de teruglevering nodig heeft: een lege stap eronder
  // botste met de uren op de as.
  const kopOnder = maxOnder > 0 ? maxOnder * 1.1 : 0;
  const bereik = kopBoven + kopOnder || 1;
  const nul = TOP + (kopBoven / bereik) * (BOTTOM - TOP);
  const y = (v, neer = false) => (neer ? nul + (v / bereik) * (BOTTOM - TOP) : nul - (v / bereik) * (BOTTOM - TOP));

  // De schaal: lichte lijnen met hun waarde, boven en onder de nul.
  let schaal = "";
  for (let v = stap; v <= kopBoven + 1e-9; v += stap) {
    schaal += `<line class="d-raster" x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`
      + `<text class="tick d-schaal" x="2" y="${(y(v) - 3).toFixed(1)}">${o.eenheid(v)}</text>`;
  }
  for (let v = stap; v <= maxOnder + 1e-9; v += stap) {
    if (y(v, true) > BOTTOM - 14) break;
    schaal += `<line class="d-raster" x1="0" x2="${W}" y1="${y(v, true).toFixed(1)}" y2="${y(v, true).toFixed(1)}"/>`
      + `<text class="tick d-schaal" x="2" y="${(y(v, true) + 11).toFixed(1)}">${o.eenheid(v)}</text>`;
  }

  // Stukken zonder gat: een sensor die zweeg wordt geen schuine lijn.
  const stukken = (punten) => {
    const uit = [];
    let stuk = [];
    let vorige = null;
    for (const p of [...punten].sort((a, b) => a.t - b.t)) {
      if (vorige && p.t > vorige.t + vorige.duur + 1000) {
        uit.push(stuk);
        stuk = [];
      }
      stuk.push(p);
      vorige = p;
    }
    if (stuk.length) uit.push(stuk);
    return uit;
  };
  const f = (n) => n.toFixed(1);

  const laag = (l, neer) => {
    let d = "";
    let lijn = "";
    let piek = "";
    for (const stuk of stukken(l.punten)) {
      if (l.soort === "trap") {
        // Een blok is een hoeveelheid in die vijf minuten: een trede, geen helling.
        d += `M${f(x(stuk[0].t))} ${f(y(stuk[0].basis ?? 0, neer))} `;
        for (const p of stuk) d += `L${f(x(p.t))} ${f(y((p.basis ?? 0) + p.v, neer))} L${f(x(p.t + p.duur))} ${f(y((p.basis ?? 0) + p.v, neer))} `;
        d += `L${f(x(stuk.at(-1).t + stuk.at(-1).duur))} ${f(y(stuk.at(-1).basis ?? 0, neer))} Z `;
        continue;
      }
      // Een gemiddelde over een blok hoort bij het midden van dat blok.
      const mid = (p) => x(p.t + p.duur / 2);
      const een = stuk.length === 1;
      const punt = (p, v) => (een ? [[x(p.t), v], [x(p.t + p.duur), v]] : [[mid(p), v]]);
      const top = stuk.flatMap((p) => punt(p, y((p.basis ?? 0) + p.v, neer)));
      lijn += top.map(([px, py], i) => `${i ? "L" : "M"}${f(px)} ${f(py)}`).join(" ") + " ";
      if (l.soort === "vlak") {
        const voet = stuk.flatMap((p) => punt(p, y(p.basis ?? 0, neer))).reverse();
        d += [...top, ...voet].map(([px, py], i) => `${i ? "L" : "M"}${f(px)} ${f(py)}`).join(" ") + " Z ";
      }
      if (l.piek) {
        piek += stuk.flatMap((p) => punt(p, y(Math.max(p.v, p.piek ?? p.v), neer)))
          .map(([px, py], i) => `${i ? "L" : "M"}${f(px)} ${f(py)}`).join(" ") + " ";
      }
    }
    return (d ? `<path class="d-vlak" d="${d.trim()}" fill="${l.kleur}"/>` : "")
      + (piek ? `<path class="d-piek" d="${piek.trim()}" stroke="${l.kleur}"/>` : "")
      + (lijn && l.soort !== "trap" ? `<path class="d-lijn" d="${lijn.trim()}" stroke="${l.kleur}"/>` : "");
  };

  const lagen = boven.map((l) => laag(l, false)).join("") + onder.map((l) => laag(l, true)).join("");
  const uren = (o.uren ?? []).map((u, i, alle) => {
    const anker = i === 0 ? "start" : i === alle.length - 1 ? "end" : "middle";
    return `<text class="tick" x="${f(x(u.ms))}" y="${H - 6}" text-anchor="${anker}">${u.label}</text>`;
  }).join("");
  const nu = Number.isFinite(o.nu) && o.nu > begin && o.nu < eind
    ? `<line class="d-nu" x1="${f(x(o.nu))}" x2="${f(x(o.nu))}" y1="${TOP}" y2="${BOTTOM}"/>`
    : "";
  const gewoon = Number.isFinite(o.gewoon) && o.gewoon > 0
    ? `<line class="d-gewoon" x1="0" x2="${W}" y1="${f(y(o.gewoon))}" y2="${f(y(o.gewoon))}"/>`
    : "";

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.label ?? ""}">`
    + `${schaal}<line class="zero" x1="0" x2="${W}" y1="${f(nul)}" y2="${f(nul)}"/>`
    + `${lagen}${gewoon}${nu}${uren}`
    + `<line class="fase-cursor d-cursor" x1="0" x2="0" y1="${TOP}" y2="${BOTTOM}" hidden/></svg>`;
  return { svg, x, moment };
}
