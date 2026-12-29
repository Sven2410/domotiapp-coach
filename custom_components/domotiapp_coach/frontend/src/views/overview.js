/**
 * Overzicht -- the live picture of what the house is doing right now.
 *
 * The coach sits at the top, because the advice is the product; the numbers
 * underneath are what it is reasoning from. Nothing above it competes for the
 * position: no greeting, no clock, no badges.
 *
 * Every value comes from the customer's own sensors. Nothing here invents a
 * number: with no sensors mapped the tiles show dashes and the coach says what
 * is missing, because a dashboard that fills the gap with something plausible
 * is worse than one that admits it does not know.
 */

import { DacElement, define, openSheet } from "../base.js";
import { icons } from "../icons.js";
import {
  ACTIVE_WATTS,
  DISHWASHER_PROGRAM_VALUES,
  canCommand,
  canHaveDeadline,
  carsFor,
  deviceCommands,
  apparatenZin,
  deviceLabel,
  deviceLabelMap,
  needsRelease,
  programChoices,
  programChooser,
  programKey,
  programPicker,
  isReadOnly,
  isSchema,
  releaseCopy,
  socVeld,
  deviceIcon,
  vraagAccustand,
  valueLabel,
} from "../devices.js";
import { batteryRows, nachtConclusie } from "../battery.js";
import { aircoRegels } from "../airco.js";
import { LiveSource, laadCoachPrijzen, laadbeurtRegels, meterReadings, priceForecast, prijsBevestigd, solarForecast, volgCoach } from "../data-source.js";
import {
  planFor,
  planSummary,
  planTimes,
} from "../schedule-sheet.js";
import { heeftVoorkeuren } from "../voorkeur-velden.js";
import { vlakkePrijs } from "../geld.js";
import { ptTijden } from "../opbouw.js";
import "../plan-ahead-sheet.js";
import "../accu-doel-sheet.js";
import "../vooruitblik.js";
import {
  OVERVIEW_CARDS,
  defaultLayout,
  deviceOrder,
  effectiveLayout,
  orderDevices,
  resetDeviceOrder,
  resetLayout,
  saveDeviceOrder,
  saveLayout,
} from "../layout.js";
import {
  clock,
  huisNu,
  huisTijd,
  level,
  levelTone,
  metHoofdletter,
  percent,
  power,
  powerText,
  price as fmtPrice,
  prijsGrenzen,
  signedPower,
  zonderMinNul,
} from "../format.js";
import { sheetCss } from "../theme.js";
import { getal, locale, t, tn } from "../i18n.js";
import "../components/stat-tile.js";
import "../components/energy-flow.js";
import "../components/price-chart.js";

/** Heartbeat for the sparklines; live values also arrive on their own events. */
const REFRESH_MS = 2000;

/** Surplus worth acting on, in watts -- roughly a dishwasher. */
const SURPLUS_W = 1500;

// Waaronder teruglevering ruis is en geen overschot. Een meter die om nul heen
// wiebelt hoort geen zin op te leveren.
const TRICKLE_W = 100;

// Na hoeveel minuten stilte de kaart zegt dat de coach niet meer denkt. Hij
// hoort elke minuut te beslissen, dus tien minuten is geen drukte maar stilte.
const COACH_SILENT_MINUTES = 10;

/** Hoe lang geleden een beslissing genomen is, in hele minuten. */
function minutenGeleden(stempel) {
  if (!stempel) return null;
  // Beide op de klok van het huis (v0.138.1); anders stond een uur tijdsverschil hier
  // als "De coach heeft 60 minuten niets beslist".
  const toen = huisTijd(stempel).getTime();
  if (Number.isNaN(toen)) return null;
  return Math.max(0, Math.round((huisNu().getTime() - toen) / 60000));
}


/** Import worth mentioning, in watts. */
const HEAVY_IMPORT_W = 2500;

const nl = (value, digits) => getal(value, digits);

/**
 * Rule-based advice -- the first, deliberately simple version of the coach.
 *
 * The order is the priority order: an opportunity to use free electricity beats
 * a warning about an expensive hour, because acting on it makes the warning
 * moot.
 */
/** Wat er op dit moment met het net gebeurt, in één zin achter een advies. */
function netZin(r) {
  if ((r.exportW ?? 0) > TRICKLE_W) return t("Er gaat nog {vermogen} naar het net.", { vermogen: powerText(r.exportW) });
  if ((r.importW ?? 0) > TRICKLE_W) return t("Je haalt er {vermogen} bij uit het net.", { vermogen: powerText(r.importW) });
  return t("Je gebruikt vrijwel precies wat je zelf opwekt.");
}

// `vlak` (v0.149.0): stroom kost bij dit contract elk uur hetzelfde (`vlakkePrijs`).
// Dan zijn "Stroom is nu duur" en "Goedkoop moment" geen moment maar altijd waar.
/**
 * Het apparaat en de auto uit het adres van een melding (`?apparaat=<id>&accustand=<auto>`, v0.232.0), en de rest
 * van de zoekstring zonder die twee. Zie `melding_data` in ontvangers.py.
 */
export function apparaatUitAdres(zoekstring) {
  const zoek = new URLSearchParams(zoekstring ?? "");
  const apparaat = zoek.get("apparaat");
  const accustand = zoek.get("accustand");
  zoek.delete("apparaat");
  zoek.delete("accustand");
  const rest = zoek.toString();
  return { apparaat: apparaat || null, accustand, rest: rest ? `?${rest}` : "" };
}

export function advise(r, thresholds, configured, alertAt, sturing, devices, batterij = null, vlak = false) {
  if (!configured) {
    return {
      tone: "var(--dac-accent-hi)",
      tag: t("Instellen"),
      title: t("Koppel je sensoren"),
      body:
        t("De coach weet nog niet welke sensoren jouw opwek, verbruik en meterstand meten. Ga naar Installatie en kies ze onder Energiebronnen. Daarna vult dit scherm zich met je eigen cijfers."),
    };
  }

  if (r.solar === null && r.grid === null) {
    return {
      tone: "var(--dac-warn)",
      tag: t("Let op"),
      title: t("Geen meetwaarden"),
      body:
        t("De gekozen sensoren geven op dit moment niets bruikbaars terug. Controleer onder Installatie of ze nog bestaan en of ze een waarde hebben."),
    };
  }

  // A connection being pushed towards its fuse outranks anything about money:
  // the others cost you, this one trips the house.
  if (r.load !== null && r.load >= alertAt) {
    return {
      tone: "var(--dac-bad)",
      tag: t("Let op"),
      title: t("Je aansluiting wordt zwaar belast"),
      body:
        r.loadBasis === "phase"
          ? t("Fase {fase} zit op {pct}% van je hoofdzekering. Zet iets zwaars uit of wacht ermee, anders loop je kans dat de zekering eruit gaat.", { fase: r.loadWorstPhase, pct: percent(r.load).value })
          : t("Je trekt nu {pct}% van wat je aansluiting aankan. Zet iets zwaars uit of wacht ermee.", { pct: percent(r.load).value }),
    };
  }

  // Wat de coach zélf doet gaat voor op wat de meter zegt. Wie ziet dat de auto
  // laadt en leest dat de coach "het zo laat", gelooft de kaart niet meer: het
  // getal op de meter is dan wat er ná het laden nog overblijft, en dat leest
  // als een coach die niets doet terwijl hij juist aan het werk is.
  // Ook een paal die stroom aanbiedt terwijl de auto niets afneemt hoort hier:
  // "gebruik je overschot, zet de laadpaal aan" is dan onuitvoerbaar advies,
  // want hij staat al aan.
  // En een coach die iets van de bewoner nodig heeft ook: dat is het enige
  // waar die op dat moment iets aan kan doen.
  if (sturing?.programma) {
    if (sturing.manual && !sturing.running) {
      return {
        tone: "var(--dac-warn)",
        tag: t("Doe iets"),
        title: t("Zet {naam} nu aan", { naam: sturing.name }),
        body: `${sturing.reason} ${sturing.plan}`.trim(),
      };
    }
    return {
      tone: "var(--dac-accent-hi)",
      tag: t("Aan het werk"),
      title: sturing.running ? t("{naam} draait", { naam: sturing.name }) : t("{naam} start nu", { naam: sturing.name }),
      body: `${sturing.reason} ${sturing.plan}`.trim(),
    };
  }
  if (sturing?.wants || sturing?.needsSoc) {
    const titel = sturing.charging
      ? t("{naam} laadt op {amps} A", { naam: sturing.name, amps: sturing.amps })
      : sturing.needsSoc
        ? t("{naam} wacht op je accustand", { naam: sturing.name })
        : t("{naam} wacht op de auto", { naam: sturing.name });
    return {
      tone: sturing.needsSoc ? "var(--dac-warn)" : "var(--dac-accent-hi)",
      tag: sturing.needsSoc ? t("Doe iets") : t("Aan het werk"),
      title: titel,
      body: sturing.charging
        ? `${sturing.reason} ${netZin(r)}`.trim()
        : `${sturing.reason} ${sturing.plan}`.trim(),
    };
  }

  // Handelt de batterij, dan is wat er naar het net gaat geen overschot maar
  // verkoop. De eigenaar op 22-09-2026, over een kaart die toen "gebruik je
  // overschot, zet de batterij aan" zei terwijl de batterij 2,3 kW aan het net
  // verkocht: "het advies had moeten zijn: je hebt toegestaan om te handelen
  // met je batterij, de spread is groot genoeg en je batterij is vol genoeg om
  // de nacht door te komen; de komende uren ontladen op zoveel watt om te
  // profiteren van de hoge prijs; je kunt nog zoveel kWh ontladen om alsnog de
  // nacht door te komen."
  if (batterij?.mode === "handelen") {
    const watt = Math.abs(Math.round(batterij.setpoint_w ?? batterij.target_w ?? 0));
    const over = Number.isFinite(batterij.balance_kwh) ? batterij.balance_kwh : null;
    return {
      tone: "var(--dac-good)",
      tag: t("Aan het werk"),
      title: t("{naam} handelt", { naam: batterij.name }),
      body:
        // En de volgorde, de eigenaar op 22-09-2026: "nul op de meter heeft
        // prioriteit, het overschot verhandelen met hoge tarieven."
        `${t("Je hebt toegestaan om te handelen met je batterij. De spread is groot genoeg en je batterij is vol genoeg om de nacht door te komen. Je huis gaat voor; wat de accu meer heeft dan de nacht vraagt, verkoopt hij.")} `
        + (watt ? t("De komende uren ontlaadt hij op {watt} W om te profiteren van de hoge stroomprijs.", { watt: watt.toLocaleString(locale()) }) : t("De komende uren ontlaadt hij om te profiteren van de hoge stroomprijs."))
        + (over !== null && over > 0 ? ` ${t("Je kunt nog {kwh} kWh ontladen en alsnog de nacht doorkomen.", { kwh: over.toLocaleString(locale(), { maximumFractionDigits: 1 }) })}` : "")
        // De bewoner van de eerste woning, via de eigenaar: "in dit geval had ie
        // alle apparaten juist uit moeten schakelen; zo min mogelijk stroom
        // gebruiken, zo veel mogelijk terugleveren."
        + (() => {
          const apparaten = apparatenZin(devices, "en");
          return ` ${apparaten
            ? t("Gebruik nu zo min mogelijk stroom: stel {apparaten} uit tot de prijs weer zakt, dan kan alles wat de accu geeft naar het net.", { apparaten })
            : t("Gebruik nu zo min mogelijk stroom, dan kan alles wat de accu geeft naar het net.")}`;
        })(),
    };
  }

  // Wat de batterij afgeeft is geen overschot: dat is stroom uit de accu, en
  // die hoort niet in "zet iets aan". Gemeten aan de batterij zelf, wie hem
  // ook stuurt: op 22-09-2026 om 23:01 zei de kaart "gebruik je overschot,
  // 1,73 kW" terwijl de accu die 1,73 kW afgaf. De bewoner van de eerste
  // woning: "de coach herkent nu niet dat een accu aan het ontladen is."
  const uitAccu = (r.devices ?? [])
    .filter((d) => d?.type === "thuisbatterij")
    .reduce((som, d) => som + Math.max(0, -(d.batteryWatts ?? 0)), 0);
  const echtOverschot = (r.exportW ?? 0) - Math.max(uitAccu, Math.max(0, -(batterij?.power_w ?? 0)));

  if (echtOverschot > SURPLUS_W) {
    return {
      tone: "var(--dac-grid-out)",
      tag: t("Kans"),
      title: t("Gebruik je overschot"),
      body: (() => {
        const apparaten = apparatenZin(devices);
        const zet = apparaten
          ? t("Zet {apparaten} aan.", { apparaten })
          : t("Zet iets aan dat toch nog moet draaien.");
        return t("Je levert nu {vermogen} terug aan het net. {zet} Dan gebruik je stroom die je anders voor een lagere prijs weggeeft.", { vermogen: powerText(r.exportW), zet });
      })(),
    };
  }

  // Een negatieve prijs: terugleveren kost dan geld, en alles wat je zelf
  // gebruikt is gratis of beter. Uit het artikel over het einde van het
  // salderen dat de eigenaar op 22-09-2026 doorstuurde: in 2025 was de prijs
  // 573 uur negatief, en wie dan niet teruglevert verliest er niets aan.
  if (r.price !== null && r.price < 0) {
    const apparaten = apparatenZin(devices, "en");
    return {
      tone: "var(--dac-good)",
      tag: t("Kans"),
      title: t("De stroomprijs is negatief"),
      body:
        `${t("Je krijgt nu {prijs} per kWh toe voor wat je gebruikt, en terugleveren kost je geld.", { prijs: fmtPrice(-r.price).value })} `
        + `${apparaten ? t("Zet {apparaten} aan.", { apparaten }) : t("Zet aan wat toch nog moet draaien.")} `
        + t("Wat de coach zelf stuurt laadt nu al zoveel het kan."),
    };
  }

  if (!vlak && r.price !== null && r.price >= thresholds.price.high) {
    return {
      tone: "var(--dac-bad)",
      tag: t("Let op"),
      title: t("Stroom is nu duur"),
      body: t("Je betaalt op dit moment {prijs} per kWh. Stel zware apparaten uit tot na de avondpiek, dat scheelt direct op je rekening.", { prijs: fmtPrice(r.price).value }),
    };
  }

  if (!vlak && r.price !== null && r.price <= thresholds.price.low && (r.importW ?? 0) > 0) {
    return {
      tone: "var(--dac-good)",
      tag: t("Kans"),
      title: t("Goedkoop moment"),
      body: (() => {
        const apparaten = apparatenZin(devices, "en");
        const wat = apparaten
          ? t("Een goed moment voor {apparaten}.", { apparaten })
          : t("Een goed moment om iets zwaars te laten draaien.");
        return t("Met {prijs} per kWh zit je onder je normale tarief. {wat}", { prijs: fmtPrice(r.price).value, wat });
      })(),
    };
  }

  if (r.selfUse !== null && r.selfUse < thresholds.self_use.low) {
    return {
      tone: "var(--dac-warn)",
      tag: t("Signaal"),
      title: t("Je zon gaat het net op"),
      body: t("Van je eigen opwek gebruik je nu {pct}% zelf. De rest gaat naar het net, waar je er minder voor terugkrijgt dan het je kost om het later in te kopen.", { pct: percent(r.selfUse).value }),
    };
  }

  if ((r.importW ?? 0) > HEAVY_IMPORT_W) {
    return {
      tone: "var(--dac-grid-in)",
      tag: t("Signaal"),
      title: t("Veel vraag uit het net"),
      // Zonder zonnepanelen geen zon in de zin (v0.231.0).
      body: r.zonStand
        ? t("Je woning trekt nu {vermogen} uit het net. Kijk of er iets aan staat dat kan wachten.", { vermogen: powerText(r.importW) })
        : t("Je woning trekt nu {vermogen} uit het net terwijl de zon weinig levert. Kijk of er iets aan staat dat kan wachten.", { vermogen: powerText(r.importW) }),
    };
  }

  // Er hangt een auto aan de lader en de coach houdt hem bewust in. Dat is een
  // besluit en geen stilte, dus het hoort hier te staan in plaats van "er is
  // niets dat om actie vraagt".
  if (sturing) {
    return {
      tone: "var(--dac-accent-hi)",
      tag: t("Aan het werk"),
      title: t("{naam} staat klaar", { naam: sturing.name }),
      body: `${sturing.reason} ${sturing.plan}`.trim(),
    };
  }

  // Wel overschot, maar te weinig om iets mee te doen. Dat is geen "er gebeurt
  // niets": er gaat stroom naar het net waar je minder voor krijgt dan hij je
  // kost. Zeggen dat er niets aan de hand is terwijl de klant ziet dat hij
  // teruglevert, is precies waarvan iemand denkt dat de coach niet oplet.
  if (echtOverschot > TRICKLE_W) {
    return {
      tone: "var(--dac-accent-hi)",
      tag: t("Rustig"),
      title: t("Je levert een beetje terug"),
      body: t("Je levert nu {vermogen} terug. Dat is te weinig om iets zwaars mee te draaien, dus de coach laat het zo.", { vermogen: powerText(r.exportW) }),
    };
  }

  return {
    tone: "var(--dac-accent-hi)",
    tag: t("Rustig"),
    title: t("Je woning draait rustig"),
    body: t("Er is nu niets dat om actie vraagt. De coach kijkt mee en meldt zich zodra er iets te winnen valt."),
  };
}


// Welke blokken op Belastingen in je huis openstaan, per kijker (v0.168.0). Alleen een gemak: zonder
// opslag (een privévenster) staat alles ingeklapt.
const BELASTING_OPEN = "dac-belasting-open";
function leesOpen() {
  try {
    const waarde = JSON.parse(localStorage.getItem(BELASTING_OPEN) || "{}");
    return waarde && typeof waarde === "object" ? waarde : {};
  } catch {
    return {};
  }
}
function schrijfOpen(open) {
  try {
    localStorage.setItem(BELASTING_OPEN, JSON.stringify(open));
  } catch {
    // Geen opslag: dan onthoudt alleen dit scherm het.
  }
}

class DacViewOverview extends DacElement {
  static css = /* css */ `
    /* Klopt je energieprijs? (v0.129.0) Een knop naar Contract (v0.130.1). */
    .prijs-melding {
      display: flex; align-items: flex-start; gap: 10px; width: 100%; text-align: left;
      font: inherit; font-size: 13.5px; line-height: 1.5; color: var(--dac-ink-2); cursor: pointer;
      padding: 12px 14px; border-radius: var(--dac-radius-sm);
      border: 1px solid rgba(250,178,25,0.35); background: rgba(250,178,25,0.08);
    }
    .prijs-melding strong { color: var(--dac-ink); }
    .prijs-melding .icon { width: 18px; height: 18px; flex: 0 0 auto; color: var(--dac-warn); margin-top: 1px; }
    .prijs-melding .tekst { flex: 1 1 auto; min-width: 0; }
    .prijs-melding .pijl { display: flex; align-self: center; }
    .prijs-melding .pijl .icon { color: var(--dac-ink-3); margin-top: 0; }
    .prijs-melding[hidden] { display: none; }
    :host { display: block; }

    .wrap {
      max-width: var(--dac-maxw);
      margin: 0 auto;
      padding: 24px max(22px, var(--dac-safe-r)) calc(64px + var(--dac-safe-b)) max(22px, var(--dac-safe-l));
      display: flex;
      flex-direction: column;
      gap: 18px;
    }

    /* ---- coach ---- */
    .coach { position: relative; overflow: hidden; padding: 22px 24px 24px; }
    .coach::before {
      content: "";
      position: absolute;
      inset: -1px -1px auto -1px;
      height: 3px;
      background: linear-gradient(90deg, var(--coach-tone, var(--dac-accent-hi)), transparent 85%);
      transition: background 500ms ease;
    }
    .coach-top { display: flex; align-items: center; gap: 10px; }
    .coach-mark {
      width: 36px; height: 36px; flex: 0 0 auto;
      display: grid; place-items: center;
      border-radius: 11px;
      color: var(--coach-tone, var(--dac-accent-hi));
      background: color-mix(in srgb, var(--coach-tone, var(--dac-accent-hi)) 13%, transparent);
      border: 1px solid color-mix(in srgb, var(--coach-tone, var(--dac-accent-hi)) 30%, transparent);
      transition: color 500ms ease, background 500ms ease, border-color 500ms ease;
    }
    .coach-mark .icon { width: 19px; height: 19px; }
    .coach-where {
      display: flex; flex-direction: column; gap: 1px; min-width: 0;
    }
    .coach-where .home {
      font-size: 13px; font-weight: 600; color: var(--dac-ink);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .coach-where .home[hidden] { display: none; }
    .coach-tag {
      margin-left: auto;
      padding: 5px 11px;
      border-radius: var(--dac-radius-pill);
      font-size: 11px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase;
      color: var(--coach-tone, var(--dac-accent-hi));
      background: color-mix(in srgb, var(--coach-tone, var(--dac-accent-hi)) 12%, transparent);
      transition: color 500ms ease, background 500ms ease;
      white-space: nowrap;
    }
    /* De verwachting staat apart van het advies: het advies gaat over nu, dit
       gaat over straks, en door elkaar heen lezen ze als één zin die zichzelf
       tegenspreekt. */
    .coach-sun {
      margin: 12px 0 0;
      padding-top: 12px;
      border-top: 1px solid var(--dac-border);
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--dac-ink-3);
      display: flex;
      align-items: flex-start;
      gap: 9px;
    }
    .coach-sun[hidden] { display: none; }
    .coach-sun .icon { width: 16px; height: 16px; flex: 0 0 auto; color: var(--dac-solar); margin-top: 2px; }

    .coach h1 {
      margin: 16px 0 0;
      font-size: clamp(22px, 3.2vw, 30px);
      font-weight: 600;
      letter-spacing: -0.01em;
      line-height: 1.18;
    }
    .coach p {
      margin: 10px 0 0;
      max-width: 78ch;
      font-size: 14.5px;
      line-height: 1.62;
      color: var(--dac-ink-2);
    }

    /* ---- tiles ---- */
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(206px, 1fr));
      gap: 14px;
    }

    /* ---- flow ---- */
    .panel { padding: 20px 22px 22px; }
    .panel-head h2 {
      margin: 4px 0 0;
      font-size: 20px;
      font-weight: 600;
      letter-spacing: -0.005em;
    }
    /* Block, not flex: an inline SVG in a flex row falls back to its 300px
       intrinsic width instead of filling the card. */
    .flow-holder { margin-top: 12px; display: block; }
    .flow-holder dac-energy-flow { display: block; width: 100%; max-width: 700px; margin: 0 auto; }

    /* ---- per phase ---- */
    .phases[hidden] { display: none; }
    .vooruit[hidden] { display: none; }
    /* Lucht onder de kop, zoals bij de energiestroom en per fase (v0.191.0). */
    #vooruitblik { margin-top: 12px; }
    .phase-rows { margin-top: 14px; display: grid; gap: 10px; }
    .phase-group {
      margin: 10px 0 4px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--dac-ink-3);
    }
    .phase-via { margin: -2px 0 2px; font-size: 12px; color: var(--dac-ink-3); }
    .load-block { display: grid; gap: 10px; }
    .load-block + .load-block, .load-section + .load-block { margin-top: 6px; }
    .load-section {
      margin: 12px 0 0;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--dac-ink-3);
    }
    .load-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; min-width: 0; }
    .load-name { font-size: 14px; font-weight: 700; color: var(--dac-ink); overflow-wrap: anywhere; }
    .load-fuse { font-size: 12.5px; color: var(--dac-ink-2); font-variant-numeric: tabular-nums; }
    .load-under { font-size: 12px; color: var(--dac-ink-3); }
    .load-groups { border-left: 2px solid rgba(var(--dac-veil),0.10); padding-left: 12px; }
    .load-groups > summary {
      cursor: pointer;
      font-size: 13px;
      color: var(--dac-ink-2);
      padding: 4px 0;
      list-style-position: outside;
      overflow-wrap: anywhere;
    }
    .load-count {
      display: inline-block;
      min-width: 18px;
      padding: 0 6px;
      border-radius: 99px;
      background: rgba(var(--dac-veil),0.08);
      font-size: 11.5px;
      text-align: center;
      color: var(--dac-ink-3);
    }
    .load-group { display: grid; gap: 8px; margin-top: 10px; }
    .load-group .load-name { font-size: 13px; font-weight: 600; }
    .phase-row {
      display: grid;
      grid-template-columns: 34px minmax(0, 1fr) auto;
      align-items: center;
      gap: 14px;
    }
    .phase-row .name { font-size: 13px; font-weight: 700; color: var(--dac-ink-2); letter-spacing: 0.06em; }
    .phase-row .bar {
      position: relative;
      height: 8px;
      border-radius: 99px;
      background: rgba(var(--dac-veil),0.07);
      overflow: hidden;
    }
    .phase-row .bar i {
      position: absolute;
      inset: 0 auto 0 0;
      border-radius: 99px;
      background: var(--tone, var(--dac-ink-3));
      transition: width 500ms cubic-bezier(0.22,0.61,0.36,1), background 400ms ease;
    }
    .phase-row .values {
      display: flex;
      gap: 12px;
      font-size: 12.5px;
      color: var(--dac-ink-2);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .phase-row .values b { color: var(--dac-ink); font-weight: 600; }
    .phase-row .values .none { color: var(--dac-ink-3); font-style: italic; }
    @media (max-width: 560px) {
      .phase-row { grid-template-columns: 30px minmax(0, 1fr); row-gap: 4px; }
      .phase-row .values { grid-column: 2; gap: 10px; font-size: 12px; }
    }

    /* ---- steerable devices ---- */
    .panel-sub { margin: 8px 0 0; font-size: 13px; line-height: 1.55; color: var(--dac-ink-2); max-width: 70ch; }

    /*
     * One card at a time, chosen from a row of names.
     *
     * Underneath each other they turned the overview into a column you had to
     * scroll past on a phone before reaching the energy flow -- and the device
     * you wanted was reliably the last one. The cards do not stack.
     *
     * Tot v0.206.0 scrolde de rij opzij. Een bewoner met vijf apparaten zag op
     * zijn telefoon (390 px) er ruim één, met een half woord aan de rand, en
     * niet welke er nog meer waren: "Idealiter maak je van apparaten 2
     * kolommen, en dan meerdere rijen." Nu breekt de rij af, en op een smal
     * scherm is het een raster van twee kolommen; een lange naam krijgt een
     * beletselteken, met de hele naam als title.
     */
    .steer-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }
    @media (max-width: 560px) {
      .steer-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .steer-tabs .steer-tab { min-width: 0; }
    }
    /* Het knopje om de volgorde aan te passen (v0.96.0): het icoon van
       "Indeling aanpassen", zonder tekst, rechtsboven in de kaart. */
    #steerable { position: relative; }
    /* Ruimte voor het knopje, zodat een lange titel op een smal scherm er niet onder loopt. */
    #steerable .panel-head { padding-right: 44px; }
    .steer-sort {
      position: absolute; top: 14px; right: 14px;
      display: inline-grid; place-items: center; width: 36px; height: 36px;
      border-radius: 50%; border: 1px solid var(--dac-border);
      background: transparent; color: var(--dac-ink-3); cursor: pointer;
    }
    .steer-sort:hover { color: var(--dac-ink-2); border-color: var(--dac-border-hi); }
    .steer-sort[aria-pressed="true"] {
      color: var(--dac-ink); border-color: rgba(25,143,217,0.55); background: var(--dac-accent-soft);
    }
    .steer-sort[hidden] { display: none; }
    .steer-sort .icon, .steer-sort svg { width: 16px; height: 16px; }
    :host([arranging]) .steer-sort { display: none; }
    .steer-order {
      display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 8px;
      font-size: 12.5px; color: var(--dac-ink-3);
    }
    .steer-order[hidden] { display: none; }
    .steer-order button {
      display: inline-grid; place-items: center; width: 34px; height: 34px;
      border-radius: 50%; border: 1px solid var(--dac-border-hi);
      background: transparent; color: var(--dac-ink-2); cursor: pointer;
    }
    .steer-order button svg { width: 16px; height: 16px; }
    .steer-order .steer-klaar {
      width: auto; height: 34px; padding: 0 14px; border-radius: var(--dac-radius-pill);
      color: var(--dac-ink); border-color: rgba(25,143,217,0.55); background: var(--dac-accent-soft);
    }
    .steer-order .steer-klaar[hidden] { display: none; }
    .steer-tabs[hidden] { display: none; }

    .steer-tab {
      /* Het anker voor het onzichtbare woord erin (.sr, absoluut). Zonder dit
         hangt dat woord aan de pagina en schuift het niet mee met de rij: met
         meer apparaten dan er naast elkaar passen werd de hele pagina dan zo
         breed als de rij, 610 px op een scherm van 390 (v0.102.2). */
      position: relative;
      flex: 0 1 auto;
      max-width: 100%;
      display: inline-flex; align-items: center; gap: 8px;
      min-height: 38px;
      padding: 8px 14px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border);
      background: transparent;
      color: var(--dac-ink-2);
      font: inherit; font-size: 13px; font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition: color 180ms ease, border-color 180ms ease, background 180ms ease;
    }
    .steer-tab:hover { color: var(--dac-ink); border-color: var(--dac-border-hi); }
    .steer-tab[aria-selected="true"] {
      color: var(--dac-ink); font-weight: 600;
      border-color: rgba(25,143,217,0.55);
      background: var(--dac-accent-soft);
    }
    /* Released or not, visible without opening the card. */
    .steer-tab .dot {
      width: 7px; height: 7px; flex: 0 0 auto;
      border-radius: 50%;
      background: var(--dac-ink-3);
    }
    .steer-tab .dot.on { background: var(--dac-good); }
    .steer-tab .tab-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }

    .steer-grid { margin-top: 12px; display: grid; gap: 12px; }
    .steer[hidden] { display: none; }

    .sr {
      position: absolute; width: 1px; height: 1px;
      margin: -1px; padding: 0; overflow: hidden;
      clip-path: inset(50%); white-space: nowrap;
    }

    .steer {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 14px 15px 15px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border);
      background: rgba(var(--dac-veil),0.022);
    }

    .steer-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .steer-head .chip {
      width: 34px; height: 34px; flex: 0 0 auto;
      display: grid; place-items: center;
      border-radius: 11px;
      color: var(--dac-accent-hi);
      background: var(--dac-accent-soft);
      border: 1px solid rgba(25,143,217,0.28);
    }
    .steer-head .chip .icon { width: 18px; height: 18px; }
    .steer-name {
      flex: 1 1 auto; min-width: 0;
      font-size: 14.5px; font-weight: 600;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    /* De naam van de auto naast die van de laadpaal, en duidelijk ondergeschikt:
       de kaart gaat over het apparaat en de auto hangt eraan. Krimpt als eerste
       weg op een smal scherm, want de laadpaal is de kop. */
    .steer-car {
      flex: 0 1 auto; min-width: 0;
      font-size: 12.5px; color: var(--dac-ink-3);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .steer-car[hidden] { display: none; }
    .steer-now { flex: 0 0 auto; font-size: 13px; font-weight: 600; color: var(--dac-ink-2); }

    .steer-rows { display: grid; gap: 6px; }
    .steer-rows div { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .steer-rows .k { font-size: 12.5px; color: var(--dac-ink-3); }
    .steer-rows .met-balk { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
    .steer-rows .balk {
      display: block; height: 4px; border-radius: 2px; overflow: hidden;
      background: var(--dac-accent-soft);
    }
    .steer-rows .balk span { display: block; height: 100%; background: var(--dac-accent-hi); }
    .steer-rows .v {
      font-size: 12.5px; font-weight: 500; color: var(--dac-ink);
      font-variant-numeric: tabular-nums; text-align: right;
    }

    .steer-actions {
      margin-top: auto;
      display: flex; flex-wrap: wrap; gap: 8px;
    }
    .steer-actions button { flex: 1 1 170px; }
    .steer-actions button.instellen { flex: 1 1 100%; }
    @media (max-width: 560px) {
      .steer-actions button { flex: 1 1 calc(50% - 4px); padding: 9px 10px; font-size: 13px; }
      .steer-actions .plan-row .plan-prio, .steer-actions .plan-row .plan-link { flex: 1 1 100%; }
      .steer-actions button.instellen { flex: 1 1 100%; }
    }

    /* Voor de eigen display-regel hieronder uit, anders wint die van het
       hidden-attribuut en blijft een verborgen knop gewoon staan. Dat is wat
       een laadpaal een vrijgaveknop gaf die er niet hoort te zijn. */
    button.release[hidden], button.manual[hidden] { display: none; }

    button.release, button.manual, button.boost {
      display: flex; align-items: center; justify-content: center; gap: 8px;
      padding: 11px 16px;
      min-height: 44px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border-hi);
      background: var(--dac-surface);
      color: var(--dac-ink-2);
      font: inherit; font-size: 13.5px; font-weight: 500;
      cursor: pointer;
      transition: border-color 200ms ease, background 200ms ease, color 200ms ease;
      -webkit-tap-highlight-color: transparent;
    }
    button.boost[hidden] { display: none; }
    /* Aan is een stand en geen actie, dus die is te zien zonder de tekst te lezen. */
    button.boost[aria-pressed="true"] {
      border-color: var(--dac-accent-hi);
      color: var(--dac-accent-hi);
    }
    /* Vol of leeg laden van de batterij loopt (v0.141.0): een blauwe ring die
       rondgaat, zolang het duurt. Een groot vierkant met een kegelverloop draait
       achter de knop, en het binnenste dekt alles af behalve een rand van 2 px. */
    button.boost.ring[aria-pressed="true"] {
      position: relative; overflow: hidden; isolation: isolate; border-color: transparent;
    }
    button.boost.ring[aria-pressed="true"]::before {
      content: ""; position: absolute; z-index: -2;
      left: 50%; top: 50%; width: 300%; aspect-ratio: 1; translate: -50% -50%;
      background: conic-gradient(var(--dac-accent-hi) 0 25%,
        color-mix(in srgb, var(--dac-accent-hi) 28%, transparent) 25% 100%);
      animation: ring-draait 1.6s linear infinite;
    }
    button.boost.ring[aria-pressed="true"]::after {
      content: ""; position: absolute; z-index: -1; inset: 2px;
      /* Dicht: in het donkere thema is het oppervlak doorschijnend, en dan schijnt
         het draaiende verloop door de knop heen. */
      border-radius: inherit;
      background: linear-gradient(var(--dac-surface), var(--dac-surface)), var(--dac-bg-raise);
    }
    @keyframes ring-draait { to { rotate: 1turn; } }
    @media (prefers-reduced-motion: reduce) {
      button.boost.ring[aria-pressed="true"]::before { animation: none; background: var(--dac-accent-hi); }
    }
    button.release:hover, button.manual:hover { color: var(--dac-ink); border-color: rgba(25,143,217,0.55); }
    /* Een icoon zonder maat is geen klein icoon maar een enorm icoon: het svg
       rekt zich uit tot alles wat de knop hem geeft. Vandaar dat alle drie de
       knoppen hier staan en niet alleen degene waar het is opgevallen. */
    button.manual .icon, button.boost .icon { width: 16px; height: 16px; color: var(--dac-accent-hi); }
    button.boost .ico { display: inline-flex; }
    button.manual[hidden] { display: none; }
    button.release[aria-pressed="true"] {
      border-color: rgba(12,163,12,0.5);
      background: rgba(12,163,12,0.14);
      color: var(--dac-ink);
      font-weight: 600;
    }
    button.release .mark { display: grid; color: var(--dac-good); }
    button.release .mark .icon { width: 16px; height: 16px; }

    .steer-hint { margin: 0; font-size: 12px; line-height: 1.45; color: var(--dac-ink-3); }
    .steer-hint:empty { display: none; }

    /* ---- manual control ---- */
    ${sheetCss}

    .cmd-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; margin-top: 16px; }
    .cmd {
      display: flex; align-items: center; gap: 10px;
      min-height: 50px;
      padding: 12px 14px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border-hi);
      background: var(--dac-surface);
      color: var(--dac-ink);
      font: inherit; font-size: 14px; font-weight: 500;
      text-align: left;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition: border-color 180ms ease, background 180ms ease;
    }
    .cmd:hover:not(:disabled) { border-color: rgba(25,143,217,0.55); background: var(--dac-surface-hi); }
    .cmd:disabled { opacity: 0.45; cursor: default; }
    .cmd .icon { width: 18px; height: 18px; flex: 0 0 auto; color: var(--dac-accent-hi); }
    /* Rebooting drops whatever the charger is doing, so it gets its own row and
       its own colour rather than sitting in the grid as a fifth equal. */
    .cmd.care { grid-column: 1 / -1; }
    .cmd.care .icon { color: var(--dac-warn); }
    .cmd-note { grid-column: 1 / -1; margin: -2px 0 0; font-size: 12px; line-height: 1.45; color: var(--dac-ink-3); }

    /* Wat de coach doet of van plan is. Boven de knoppen, want het is het
       antwoord op de vraag waarmee iemand naar deze kaart komt. */
    .coach-says {
      flex: 1 1 100%;
      margin: 14px 0 0;
      padding: 12px 14px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid rgba(25,143,217,0.35);
      background: var(--dac-accent-soft);
      display: grid;
      gap: 6px;
    }
    .coach-says[hidden] { display: none; }
    .says-head { display: flex; align-items: flex-start; gap: 9px; font-size: 13.5px; color: var(--dac-ink); }
    .says-mark { line-height: 0; margin-top: 2px; color: var(--dac-accent-hi); flex: 0 0 auto; }
    .says-mark .icon { width: 16px; height: 16px; }
    .says-plan { margin: 0 0 0 25px; font-size: 12.5px; line-height: 1.5; color: var(--dac-ink-2); }
    .says-plan:empty { display: none; }
    .says-plan.good { color: var(--dac-good); }
    .says-plan.warn { color: var(--dac-warn); }
    /* Iets aan de installatie dat de bewoner zelf moet verhelpen. Apart van de
       reden, want het gaat niet over dit besluit maar over elke laadbeurt. */
    .says-tip {
      margin: 2px 0 0 25px;
      padding: 8px 10px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid rgba(217,143,25,0.35);
      background: rgba(217,143,25,0.10);
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--dac-ink);
    }
    .says-tip[hidden] { display: none; }
    .says-yes {
      justify-self: start;
      margin: 4px 0 0 25px;
      padding: 9px 18px;
      border-radius: var(--dac-radius-pill);
      border: 0;
      background: var(--dac-accent);
      color: #fff;
      font: inherit; font-size: 13.5px; font-weight: 600;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .says-yes[hidden] { display: none; }

    /* De autokeuze staat boven de knoppen: eerst zeggen wat er hangt, dan pas
       wat ermee moet gebeuren. */
    /* Op een eigen regel boven de knoppen: eerst zeggen welke auto er hangt,
       dan pas wat ermee moet gebeuren. flex-basis 100% haalt hem uit de rij. */
    .car-pick { display: grid; gap: 6px; margin: 14px 0 0; flex: 1 1 100%; }
    .car-pick[hidden] { display: none; }
    .car-pick label { font-size: 12.5px; color: var(--dac-ink-2); }
    .car-pick select {
      padding: 10px 12px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border-hi);
      background: rgba(var(--dac-veil),0.04);
      color: var(--dac-ink);
      font: inherit; font-size: 14px;
      min-height: 44px;
      width: 100%;
    }
    .car-pick select option { background: var(--dac-bg-raise); color: var(--dac-ink); }
    @media (pointer: coarse) { .car-pick select { font-size: 16px; } }
    @supports (-webkit-touch-callout: none) { .car-pick select { font-size: 16px; } }

    .soc-row { display: flex; gap: 8px; align-items: stretch; flex-wrap: wrap; }
    /* De eenheid naast het veld, want een getal zonder "%" leest als niets
       (de bewoner van de eerste woning, 23-09-2026). */
    .soc-procent { align-self: center; margin-left: -2px; font-size: 14px; color: var(--dac-ink-2); }
    /* Een kaart waar een melding naar wees (v0.232.0). */
    .steer.uitgelicht { box-shadow: 0 0 0 2px var(--dac-accent-hi); transition: box-shadow 400ms ease; }
    .soc-input {
      flex: 1 1 90px;
      min-width: 0;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border-hi);
      background: rgba(var(--dac-veil),0.04);
      color: var(--dac-ink);
      font: inherit; font-size: 14px;
    }
    /* Twee klassen diep, anders wint de regel voor knoppen in steer-actions
       met zijn flex 1 1 170px en wordt de knop net zo breed als het veld. */
    .soc-row .soc-save {
      flex: 0 0 auto;
      min-height: 44px;
      padding: 10px 16px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border-hi);
      background: var(--dac-surface-hi);
      color: var(--dac-ink);
      font: inherit; font-size: 14px; font-weight: 500;
      cursor: pointer;
    }
    .soc-row .soc-save:hover { border-color: var(--dac-accent-hi); }
    .soc-hint { margin: 0; font-size: 12px; color: var(--dac-ink-2); }

    /* Het schema van dit apparaat, met de schuif die het in zijn geheel aan en
       uit zet. Boven een streep, want het gaat over morgen en de rest van de
       kaart over nu. */
    .plan-pick {
      flex: 1 1 100%;
      display: grid; gap: 8px;
      margin: 12px 0 0; padding-top: 11px;
      border-top: 1px solid var(--dac-border);
    }
    .plan-pick[hidden] { display: none; }
    .plan-head {
      display: flex; align-items: center; justify-content: space-between;
      gap: 10px; min-width: 0;
    }
    .plan-words { display: grid; gap: 2px; min-width: 0; }
    .plan-head .plan-title { font-size: 12.5px; font-weight: 600; color: var(--dac-ink-2); }
    /* Prioriteit en de schemaknop naast elkaar: samen één regel in plaats van
       drie. De eigenaar op 06-09-2026: "het past niet lekker op één scherm, op de
       telefoon helemaal scrollen." */
    .plan-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .plan-row .plan-prio { flex: 1 1 160px; }
    .plan-row .plan-link { flex: 1 1 160px; }

    /* Een knop en geen checkbox: een echte checkbox is per browser anders
       opgemaakt en die van iOS negeert de helft van wat hier staat. */
    /* Twee klassen diep, net als bij .soc-save hierboven: anders wint de regel
       voor knoppen in steer-actions met zijn flex 1 1 170px en wordt de schuif
       zo breed als de kaart. */
    /* Dezelfde schuif als onder Meldingen: aan is een gevulde blauwe baan met
       een witte knop rechts, uit een grijze baan met een doffe knop links. */
    .plan-pick .plan-toggle {
      flex: 0 0 auto;
      box-sizing: border-box; line-height: 0; font-size: 0; margin: 0;
      width: 46px; min-width: 46px; height: 27px; padding: 0;
      border-radius: var(--dac-radius-pill);
      border: 1px solid transparent;
      background: rgba(var(--dac-ink-rgb),0.16);
      cursor: pointer;
      position: relative;
      transition: background 120ms linear, border-color 120ms linear;
    }
    .plan-toggle .knob {
      position: absolute; top: 0; bottom: 0; margin: auto 0; left: 3px;
      transform: translate(0, 0);
      width: 19px; height: 19px;
      border-radius: 50%;
      background: var(--dac-knob);
      box-shadow: 0 1px 2px rgba(0,0,0,0.35);
      transition: transform 120ms linear, background 120ms linear;
    }
    .plan-toggle[aria-checked="true"] {
      background: var(--dac-accent-hi);
    }
    .plan-toggle[aria-checked="true"] .knob {
      transform: translate(19px, 0);
      background: #fff;
    }
    .plan-toggle:disabled { opacity: 0.4; cursor: default; }

    .plan-note { margin: 0; font-size: 12px; line-height: 1.4; color: var(--dac-ink-2); }

    /* Wie er voorgaat. Alleen zichtbaar zolang het schema aan staat, want met
       een uitgezet schema valt er niets te verdelen. Label en keuzelijst op
       één regel, zodat het blok niet hoger wordt dan de knop ernaast. */
    .plan-prio { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .plan-prio[hidden] { display: none; }
    .plan-prio span { font-size: 12.5px; color: var(--dac-ink-2); white-space: nowrap; }
    .plan-prio select {
      padding: 8px 10px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border-hi);
      background: rgba(var(--dac-veil),0.04);
      color: var(--dac-ink);
      font: inherit; font-size: 13.5px;
      min-height: 44px;
      flex: 1 1 auto; min-width: 0; width: auto;
    }
    .plan-prio select option { background: var(--dac-bg-raise); color: var(--dac-ink); }
    @media (pointer: coarse) { .plan-prio select { font-size: 16px; } }
    @supports (-webkit-touch-callout: none) { .plan-prio select { font-size: 16px; } }

    /* Twee klassen diep, net als bij .soc-save en de schuif hierboven: anders
       wint de regel voor knoppen in steer-actions met zijn flex 1 1 170px. Hier
       is die volle breedte juist goed, maar de hoogte en de vorm niet. */
    .plan-pick .plan-link {
      width: auto;
      min-height: 44px;
      padding: 10px 16px;
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border-hi);
      background: var(--dac-surface-hi);
      color: var(--dac-ink);
      font: inherit; font-size: 14px; font-weight: 500;
      cursor: pointer;
    }
    .plan-pick .plan-link:hover { border-color: var(--dac-accent-hi); }
    .plan-pick .plan-link .icon { width: 16px; height: 16px; }
    @media (pointer: coarse) { .soc-input { font-size: 16px; } }
    @supports (-webkit-touch-callout: none) { .soc-input { font-size: 16px; } }

    .cmd-pick { display: grid; gap: 6px; margin-top: 16px; min-width: 0; }
    .cmd-pick[hidden] { display: none; }
    .cmd-pick label { font-size: 13px; font-weight: 500; color: var(--dac-ink); }
    .cmd-pick select {
      width: 100%;
      min-width: 0;
      min-height: 46px;
      padding: 11px 12px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border-hi);
      background: rgba(var(--dac-veil),0.04);
      color: var(--dac-ink);
      font: inherit; font-size: 14px;
      appearance: none;
    }
    .cmd-pick select:disabled { opacity: 0.45; }
    .cmd-pick select option { background: var(--dac-bg-raise); color: var(--dac-ink); }
    .cmd-pick .cmd-note { margin: 0; }
    @media (pointer: coarse) { .cmd-pick select { font-size: 16px; } }
    @supports (-webkit-touch-callout: none) { .cmd-pick select { font-size: 16px; } }

    /* The panel draws a blue ring around whatever has the keyboard focus, and
       Safari on iOS counts an ordinary tap as keyboard focus. On the tiles that
       left a heavy blue rectangle behind after every tap. They mark themselves
       in their own colour instead. It has to be switched off here rather than
       inside the tile: a rule from the outer tree beats :host, however specific
       that one is. */
    dac-stat-tile:focus-visible { outline: none; }

    /* The price chart needs the room: 48 bars in a 430px sheet is a comb.
       On a phone it must hand that width back, because a sheet there is not a
       floating card but a page sliding up from the bottom edge. Being more
       specific than the shared rule, this one also won inside its media query,
       and the sheet came out narrow and stuck against the left edge -- which is
       what a customer sees as "the card is not in the middle". */
    dialog.sheet.wide { width: min(760px, calc(100vw - 24px)); }
    @media (max-width: 560px) {
      dialog.sheet.wide { width: 100vw; }
    }

    /* ---- arranging the overview ----
       The whole mode is off to one side of normal use: a quiet link under the
       last card, and while it is on the cards themselves grow a handle. */
    .arrange-link {
      /* Behind every card. The cards are ordered from 1 upwards, and anything
         without an order of its own sits at 0 -- which put this link above the
         coach card instead of under the last one. */
      order: 100;
      align-self: center;
      margin-top: 4px;
      padding: 9px 16px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border);
      background: transparent;
      color: var(--dac-ink-3);
      font: inherit; font-size: 13px;
      display: inline-flex; align-items: center; gap: 8px;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition: color 200ms ease, border-color 200ms ease;
    }
    .arrange-link:hover { color: var(--dac-ink-2); border-color: var(--dac-border-hi); }
    .arrange-link .icon { width: 15px; height: 15px; }
    :host([arranging]) .arrange-link { display: none; }

    /* Cards keep their own look while being arranged; only a bar is added on
       top of them, so you are moving the thing you recognise. */
    :host([arranging]) [data-card] { position: relative; }
    /* A card the customer switched off stays in view while arranging, faded,
       so it can be switched back on. Outside this mode it is simply gone.
       Written as "not while arranging" rather than switching display on and
       off: these cards do not agree on what display they have (the tiles are a
       grid), and handing them all "block" would flatten that one. */
    :host(:not([arranging])) [data-card][data-off] { display: none; }
    :host([arranging]) [data-card][data-off] { opacity: 0.4; }

    .card-edit {
      position: absolute;
      inset: 0 0 auto 0;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-radius: var(--dac-radius) var(--dac-radius) 0 0;
      background: linear-gradient(180deg, rgba(var(--dac-bg-rgb),0.96), rgba(var(--dac-bg-rgb),0.72) 70%, transparent);
      backdrop-filter: blur(2px);
    }
    .card-edit .name {
      font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase;
      color: var(--dac-ink-2);
      margin-right: auto;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .card-edit button {
      width: 34px; height: 34px; flex: 0 0 auto;
      display: grid; place-items: center;
      border-radius: 10px;
      border: 1px solid var(--dac-border-hi);
      background: rgba(var(--dac-raise-rgb),0.9);
      color: var(--dac-ink-2);
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .card-edit button:hover:not(:disabled) { color: var(--dac-ink); border-color: var(--dac-accent-hi); }
    .card-edit button:disabled { opacity: 0.3; cursor: default; }
    .card-edit button.off { border-color: rgba(250,178,25,0.45); color: var(--dac-warn); }
    .card-edit .icon { width: 16px; height: 16px; }

    /* Room for the bar, so it never sits on top of a card's own heading. The
       cards carry different padding, so this is added on the card itself
       rather than as a margin on whatever happens to be first inside it. */
    :host([arranging]) [data-card] { padding-top: 54px; }

    .arrange-bar {
      position: fixed;
      left: 0; right: 0; bottom: 0;
      z-index: 30;
      padding: 12px max(22px, var(--dac-safe-r)) calc(12px + var(--dac-safe-b)) max(22px, var(--dac-safe-l));
      background: linear-gradient(0deg, rgba(var(--dac-bg-rgb),0.98) 60%, rgba(var(--dac-bg-rgb),0));
      display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    }
    .arrange-bar[hidden] { display: none; }
    /* Room to scroll past the bar, so the last card is not stuck behind it. */
    :host([arranging]) .wrap { padding-bottom: calc(150px + var(--dac-safe-b)); }
    .arrange-bar .where {
      margin-right: auto;
      display: flex; align-items: center; gap: 8px;
      font-size: 12.5px; color: var(--dac-ink-2);
      min-width: 0;
    }
    .arrange-bar button {
      padding: 11px 20px;
      border-radius: var(--dac-radius-pill);
      border: 1px solid var(--dac-border-hi);
      background: var(--dac-surface);
      color: var(--dac-ink-2);
      font: inherit; font-size: 14px; font-weight: 500;
      cursor: pointer;
      min-height: 44px;
    }
    .arrange-bar button.primary {
      border-color: transparent;
      background: var(--dac-accent);
      color: #fff;
      font-weight: 600;
    }
    @media (max-width: 560px) {
      .arrange-bar .where { flex-basis: 100%; margin: 0 0 2px; }
      .arrange-bar button { flex: 1 1 0; padding: 11px 12px; }
    }

    /* ---- meter readings ----
       Five counters at most, so they get a row each rather than a tile: the
       number is long, it is read digit by digit against the meter itself, and
       tabular figures under one another are what makes that possible. */
    .meter-rows {
      margin-top: 16px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }
    .meter-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--dac-radius-sm);
      border: 1px solid var(--dac-border);
      background: rgba(var(--dac-veil),0.022);
      min-width: 0;
    }
    .meter-row .k { font-size: 12.5px; color: var(--dac-ink-2); min-width: 0; }
    .meter-row .v {
      font-size: 16px;
      font-weight: 500;
      color: var(--dac-ink);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .meter-row .u { font-size: 11.5px; font-weight: 600; color: var(--dac-ink-3); margin-left: 5px; }

    .legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 14px; }
    .legend span { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--dac-ink-2); }
    .legend i { width: 14px; height: 3px; border-radius: 2px; display: inline-block; flex: 0 0 auto; }

    @media (max-width: 640px) {
      .wrap {
        padding: 16px max(12px, var(--dac-safe-r)) calc(48px + var(--dac-safe-b)) max(12px, var(--dac-safe-l));
        gap: 14px;
      }
      .coach { padding: 18px 16px 20px; }
      /* De verwachting staat apart van het advies: het advies gaat over nu, dit
       gaat over straks, en door elkaar heen lezen ze als één zin die zichzelf
       tegenspreekt. */
    .coach-sun {
      margin: 12px 0 0;
      padding-top: 12px;
      border-top: 1px solid var(--dac-border);
      font-size: 13.5px;
      line-height: 1.55;
      color: var(--dac-ink-3);
      display: flex;
      align-items: flex-start;
      gap: 9px;
    }
    .coach-sun[hidden] { display: none; }
    .coach-sun .icon { width: 16px; height: 16px; flex: 0 0 auto; color: var(--dac-solar); margin-top: 2px; }

    .coach h1 { font-size: 21px; margin-top: 14px; }
      .coach p { font-size: 14px; }
      .panel { padding: 16px 14px 18px; }
      .tiles { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
    }
  `;

  constructor() {
    super();
    this.source_ = new LiveSource();
    this.settings_ = null;
  }

  /** @param {import("../state-feed.js").StateFeed} feed */
  set stateFeed(feed) {
    this.feed_ = feed;
    // Values arrive on their own events, so the dashboard follows the house
    // rather than waiting for the next beat of a timer.
    if (this.isConnected) this.listen_();
  }

  set settings(value) {
    this.settings_ = value;
    if (!this.rendered_) return;
    // The arrangement travels with the settings, so a change made on a phone
    // reaches the tablet in the hall without a reload.
    this.applyLayout_();
    this.tick_();
    // De kleuren van Voorkeuren en de namen van de apparaten (v0.133.1).
    this.paintVooruit_();
  }

  render() {
    const tile = (id) => `<dac-stat-tile id="${id}"></dac-stat-tile>`;

    return `
      <div class="wrap">
        <article class="card coach" id="coach" data-card="coach">
          <div class="coach-top">
            <div class="coach-mark">${icons.spark}</div>
            <div class="coach-where">
              <span class="home" id="home-name" hidden></span>
              <span class="eyebrow">${t("Energiecoach")}</span>
            </div>
            <span class="coach-tag" id="coach-tag">${t("Rustig")}</span>
          </div>
          <h1 id="coach-title">${t("Je woning draait rustig")}</h1>
          <p id="coach-body"></p>
          <p class="coach-sun" id="coach-sun" hidden></p>
        </article>

        <!-- De vooruitblik (v0.133.0): wat er de komende uren gebeurt, in één
             grafiek. Verborgen tot de coach hem stuurt. -->
        <article class="card panel vooruit" id="vooruit" data-card="vooruit" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Vooruitblik")}</div>
            <h2>${t("Wat er de komende uren gebeurt")}</h2>
          </div>
          <dac-vooruitblik id="vooruitblik"></dac-vooruitblik>
        </article>

        <!-- Tot de bewoner de prijsopbouw bevestigt (v0.129.0, sinds v0.130.1 op Contract). Geen
             verwijzing naar een tabblad: de bewoner van de eerste woning op
             19-10-2026, bij "Kijk onder Voorkeuren": "voorkeuren ken ik niet".
             Op de telefoon staat dat tabblad half buiten beeld; de melding is
             zelf de knop erheen (v0.130.1). -->
        <button type="button" class="prijs-melding" id="prijs-melding" hidden>
          ${icons.euro}
          <span class="tekst"><strong>${t("Klopt je energieprijs?")}</strong> ${t("Tik hier en zie hoe de coach hem opbouwt. Klopt hij, bevestig hem dan.")}</span>
          <span class="pijl">${icons.chevronRight}</span>
        </button>

        <section class="tiles" aria-label="${t("Live meetwaarden")}" data-card="tiles">
          ${tile("t-solar")}${tile("t-house")}${tile("t-grid")}${tile("t-load")}${tile("t-self")}${tile("t-price")}
        </section>

        <article class="card panel phases" id="phases" data-card="phases" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Per fase")}</div>
            <h2 id="phases-title">${t("Belasting van je aansluiting")}</h2>
          </div>
          <div class="phase-rows" id="phase-rows"></div>
        </article>

        <article class="card panel meters" id="meters" data-card="meters" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Standen")}</div>
            <h2>${t("Je meter")}</h2>
          </div>
          <p class="panel-sub">${t("De tellers zoals ze op je meter staan.")}</p>
          <div class="meter-rows" id="meter-rows"></div>
        </article>

        <article class="card panel steerable" id="steerable" data-card="steerable" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Sturing")}</div>
            <h2>${t("Aanstuurbare apparaten")}</h2>
          </div>
          <!-- De volgorde van de rij aanpassen (v0.96.0). De eigenaar op
               23-09-2026: "het zelfde icoontje als indeling aanpassen beneden,
               alleen dan zonder tekst." Slepen kon toen ook; dat is er sinds
               v0.102.1 uit, zie bij de pijltjes hieronder. -->
          <button type="button" class="steer-sort" id="steer-sort" aria-pressed="false"
                  aria-label="${t("Volgorde aanpassen")}" title="${t("Volgorde aanpassen")}" hidden>${icons.sliders}</button>
          <p class="panel-sub">${t("Wat de coach straks zelf mag inschakelen.")}</p>
          <div class="steer-tabs" id="steer-tabs" role="tablist" aria-label="${t("Aanstuurbare apparaten")}" hidden></div>
          <!-- Tijdens het indelen, of na het knopje hierboven: het gekozen
               apparaat een plek opschuiven. Alleen met de pijltjes: de eigenaar
               op 30-09-2026, "drag en drop werkt niet, dat moet weg en wel de
               pijltjes behouden." -->
          <div class="steer-order" id="steer-order" hidden>
            <span>${t("Schuif het gekozen apparaat:")}</span>
            <button type="button" id="steer-left" aria-label="${t("Naar links")}">${icons.arrowLeft}</button>
            <button type="button" id="steer-right" aria-label="${t("Naar rechts")}">${icons.arrowRight}</button>
            <button type="button" class="steer-klaar" id="steer-klaar" hidden>${t("Klaar")}</button>
          </div>
          <div class="steer-grid" id="steer-grid"></div>
        </article>

        <article class="card panel" id="flow-card" data-card="flow">
          <div class="panel-head">
            <div class="eyebrow">${t("Realtime")}</div>
            <h2>${t("Energiestroom")}</h2>
          </div>
          <div class="flow-holder"><dac-energy-flow id="flow"></dac-energy-flow></div>
          <div class="legend" id="legend"></div>
        </article>

        <button class="arrange-link" type="button" id="arrange-open">
          ${icons.sliders} ${t("Indeling aanpassen")}
        </button>

        <div class="arrange-bar" id="arrange-bar" hidden>
          <span class="where">${t("Deze indeling geldt op dit scherm.")}</span>
          <button type="button" id="arrange-reset">${t("Standaard terugzetten")}</button>
          <button type="button" class="primary" id="arrange-done">${t("Klaar")}</button>
        </div>

        <dialog class="sheet" id="manual" tabindex="-1" aria-labelledby="manual-title">
          <div class="sheet-head">
            <div>
              <div class="eyebrow">${t("Handmatige besturing")}</div>
              <h3 id="manual-title"></h3>
            </div>
            <button class="sheet-close" type="button" id="manual-close" aria-label="${t("Sluiten")}">${icons.close}</button>
          </div>
          <p class="sheet-sub" id="manual-sub"></p>
          <div class="cmd-pick" id="manual-pick" hidden>
            <label for="manual-program">${t("Programma")}</label>
            <select id="manual-program"></select>
            <p class="cmd-note" id="manual-program-note"></p>
          </div>
          <div class="cmd-grid" id="manual-grid"></div>
          <p class="sheet-status" id="manual-status" role="status" aria-live="polite"></p>
        </dialog>

        <dac-schedule-sheet id="plan-sheet"></dac-schedule-sheet>
        <dac-plan-ahead-sheet id="ahead-sheet"></dac-plan-ahead-sheet>
        <dac-accu-doel-sheet id="doel-sheet"></dac-accu-doel-sheet>

        <dialog class="sheet wide" id="prices" tabindex="-1" aria-labelledby="prices-title">
          <div class="sheet-head">
            <div>
              <div class="eyebrow" id="prices-eyebrow">${t("Dynamisch tarief")}</div>
              <h3 id="prices-title">${t("Wat stroom kost")}</h3>
            </div>
            <button class="sheet-close" type="button" id="prices-close" aria-label="${t("Sluiten")}">${icons.close}</button>
          </div>
          <dac-price-chart id="price-chart"></dac-price-chart>
          <p class="sheet-sub" id="prices-note"></p>
        </dialog>
      </div>
    `;
  }

  /** Tot de prijsopbouw bevestigd is (v0.129.0); een oudere coach zegt niets. */
  paintPrijsMelding_() {
    const knop = this.rendered_ ? this.$("#prijs-melding") : null;
    if (knop) knop.hidden = prijsBevestigd() !== false;
  }

  afterRender() {
    this.$("#prijs-melding").addEventListener("click", () => this.fire("dac-navigate", { id: "contract" }));
    this.tiles_ = {
      solar: this.$("#t-solar"),
      house: this.$("#t-house"),
      grid: this.$("#t-grid"),
      self: this.$("#t-self"),
      price: this.$("#t-price"),
      load: this.$("#t-load"),
    };
    this.flow_ = this.$("#flow");

    const sheet = this.$("#manual");
    this.$("#manual-close").addEventListener("click", () => sheet.close());
    this.$("#manual-program").addEventListener("change", (event) =>
      this.chooseProgram_(event.target.value)
    );
    this.closeOnBackdrop_(sheet);

    const prices = this.$("#prices");
    this.$("#prices-close").addEventListener("click", () => prices.close());
    this.closeOnBackdrop_(prices);

    this.$("#arrange-open").addEventListener("click", () => this.startArranging_());
    this.$("#arrange-done").addEventListener("click", () => this.stopArranging_());
    this.$("#arrange-reset").addEventListener("click", () => this.resetArrangement_());
    this.$("#steer-sort").addEventListener("click", () => this.sorteren_ ? this.stopSorteren_() : this.startSorteren_());
    this.$("#steer-klaar").addEventListener("click", () => this.stopSorteren_());
    this.$("#steer-left").addEventListener("click", () => this.moveDevice_(-1));
    this.$("#steer-right").addEventListener("click", () => this.moveDevice_(1));

    this.applyLayout_();
  }

  // --- arranging the overview -------------------------------------------

  /** Put the cards in the order this person chose, and hide what they hid. */
  applyLayout_() {
    // Not while somebody is rearranging: adopting a stored arrangement then
    // would move the cards out from under the arrows being pressed.
    if (this.arranging_) return;

    this.layout_ = effectiveLayout();
    this.paintLayout_();
  }

  paintLayout_() {
    this.layout_.forEach((card, index) => {
      const el = this.$(`[data-card="${card.id}"]`);
      if (!el) return;
      // Order rather than moving nodes: the cards are live and hold their own
      // state, and reordering the DOM under them means rebuilding a diagram
      // and a set of tabs every time somebody moves something.
      el.style.order = String(index + 1);
      el.toggleAttribute("data-off", card.hidden);
    });

    if (this.arranging_) this.paintCardBars_();
  }

  startArranging_() {
    this.stopSorteren_();
    this.arranging_ = true;
    this.toggleAttribute("arranging", true);
    this.$("#arrange-bar").hidden = false;
    this.$("#steer-order").hidden = this.$("#steer-tabs").hidden;
    this.paintCardBars_();
  }

  stopArranging_() {
    this.arranging_ = false;
    this.toggleAttribute("arranging", false);
    this.$("#arrange-bar").hidden = true;
    this.$("#steer-order").hidden = true;
    for (const bar of this.$$(".card-edit")) bar.remove();
  }

  // --- de volgorde van de apparaten (v0.91.0) ----------------------------

  /** Alleen de rij apparaten in volgorde zetten, zonder de hele indeling (v0.96.0). */
  startSorteren_() {
    if (this.arranging_) return;
    this.sorteren_ = true;
    this.toggleAttribute("sorting", true);
    this.$("#steer-sort").setAttribute("aria-pressed", "true");
    this.$("#steer-order").hidden = this.$("#steer-tabs").hidden;
    this.$("#steer-klaar").hidden = false;
  }

  stopSorteren_() {
    this.sorteren_ = false;
    this.toggleAttribute("sorting", false);
    this.$("#steer-sort").setAttribute("aria-pressed", "false");
    this.$("#steer-klaar").hidden = true;
    if (!this.arranging_) this.$("#steer-order").hidden = true;
  }

  /** De rij opnieuw opbouwen in de volgorde die nu onthouden is. */
  rebuildSteer_() {
    this.steerKey_ = null;
    if (this.allSteer_) this.updateSteerable_(this.allSteer_);
    this.paintSteerChoice_();
  }

  /** Het gekozen apparaat een plek naar links of rechts. */
  moveDevice_(delta) {
    const ids = (this.steerDevices_ ?? []).map((device) => device.id);
    const from = ids.indexOf(this.steerActive_);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    saveDeviceOrder(ids);
    this.rebuildSteer_();
  }

  /**
   * The bar on each card while arranging: its name, two arrows and the switch
   * that hides it.
   *
   * There used to be a grip to drag the card by as well. It is gone since
   * v0.102.1: de eigenaar op 30-09-2026, "drag en drop werkt niet, dat moet weg
   * en wel de pijltjes behouden." The arrows do the same job and always work,
   * with a keyboard too, and on a phone they do not compete with the scroll.
   */
  paintCardBars_() {
    const order = this.layout_;

    order.forEach((card, index) => {
      const el = this.$(`[data-card="${card.id}"]`);
      if (!el) return;

      const meta = OVERVIEW_CARDS.find((item) => item.id === card.id);
      let bar = el.querySelector(":scope > .card-edit");
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "card-edit";
        bar.innerHTML = `
          <span class="name"></span>
          <button type="button" data-move="-1" aria-label="${t("Omhoog")}">${icons.arrowLeft}</button>
          <button type="button" data-move="1" aria-label="${t("Omlaag")}">${icons.arrowRight}</button>
          <button type="button" data-toggle-card aria-label="${t("Tonen of verbergen")}">${icons.check}</button>
        `;
        // The arrows are the horizontal icons turned a quarter, which keeps one
        // pair of icons rather than two that have to stay in step.
        bar.querySelector('[data-move="-1"]').style.transform = "rotate(90deg)";
        bar.querySelector('[data-move="1"]').style.transform = "rotate(90deg)";
        el.prepend(bar);

        for (const button of bar.querySelectorAll("[data-move]")) {
          button.addEventListener("click", () =>
            this.moveCard_(card.id, Number(button.dataset.move))
          );
        }
        bar.querySelector("[data-toggle-card]").addEventListener("click", () =>
          this.toggleCard_(card.id)
        );
      }

      bar.querySelector(".name").textContent = meta?.label ? t(meta.label) : card.id;
      bar.querySelector('[data-move="-1"]').disabled = index === 0;
      bar.querySelector('[data-move="1"]').disabled = index === order.length - 1;

      const eye = bar.querySelector("[data-toggle-card]");
      eye.classList.toggle("off", card.hidden);
      eye.innerHTML = card.hidden ? icons.close : icons.check;
      eye.title = card.hidden ? t("Verborgen, tik om te tonen") : t("Zichtbaar, tik om te verbergen");
    });
  }

  moveCard_(id, delta) {
    const from = this.layout_.findIndex((card) => card.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= this.layout_.length) return;

    const [moved] = this.layout_.splice(from, 1);
    this.layout_.splice(to, 0, moved);
    this.paintLayout_();
    this.storeArrangement_();
  }

  toggleCard_(id) {
    const card = this.layout_.find((item) => item.id === id);
    if (!card) return;
    card.hidden = !card.hidden;
    this.paintLayout_();
    this.storeArrangement_();
  }

  storeArrangement_() {
    saveLayout(this.layout_);
  }

  resetArrangement_() {
    resetLayout();
    resetDeviceOrder();
    this.layout_ = defaultLayout();
    this.paintLayout_();
    this.rebuildSteer_();
  }

  /**
   * Tapping the darkened area closes a sheet.
   *
   * The hit test is on coordinates rather than on the target alone, because a
   * click on the dialog's own padding also reports the dialog as its target.
   */
  closeOnBackdrop_(sheet) {
    sheet.addEventListener("click", (event) => {
      if (event.target !== sheet) return;
      const box = sheet.getBoundingClientRect();
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (!inside) sheet.close();
    });
  }

  onConnect() {
    // Both of these have to come back on every attach. The view is cached and
    // swapped in and out of the panel, and starting them once meant the
    // dashboard stopped updating the first time it was navigated away from.
    this.listen_();
    this.followCoach_();
    this.tick_();
    clearInterval(this.timer_);
    this.timer_ = setInterval(() => this.tick_(), REFRESH_MS);
  }

  onDisconnect() {
    clearInterval(this.timer_);
    this.timer_ = null;
    this.unsubscribe_?.();
    this.unsubscribe_ = null;
    // A modal that is detached loses its place in the top layer, so it would
    // come back as a panel stuck in the middle of the page.
    this.$("#manual")?.close();
    this.$("#prices")?.close();
  }

  listen_() {
    this.unsubscribe_?.();
    this.unsubscribe_ = this.feed_?.subscribe(() => this.requestTick_());
  }

  /**
   * Coalesce the burst of events a single meter reading produces.
   *
   * A three-phase meter fires several state_changed events within milliseconds;
   * redrawing per event would recompute the whole view five times for one
   * change and stutter the sparklines.
   */
  requestTick_() {
    if (this.pending_) return;
    this.pending_ = true;
    setTimeout(() => {
      this.pending_ = false;
      if (this.rendered_) this.tick_();
    }, 250);
  }

  tick_() {
    if (!this.feed_) return;

    const configured = LiveSource.isConfigured(this.settings_);
    const r = this.source_.sample(this.feed_, this.settings_);
    const thresholds = this.settings_?.thresholds ?? {
      self_use: { low: 30, high: 70 },
      price: { low: 0.2, high: 0.3 },
    };

    const homeName = (this.settings_?.installation?.home_name ?? "").trim();
    const nameEl = this.$("#home-name");
    nameEl.textContent = homeName;
    nameEl.hidden = !homeName;

    const exporting = (r.grid ?? 0) < 0;
    // Zonder zonnepanelen (v0.231.0) zeggen de zon en de zelfbenutting waarom er niets staat, en niet "Geen meetwaarde".
    const geenZon = { nee: t("Geen zonnepanelen"), later: t("Zonnepanelen komen later"), leeg: t("Nog niet ingesteld") }[r.zonStand];

    this.tiles_.solar.update({
      tone: "var(--dac-solar)",
      icon: "sun",
      label: t("Opwek zon"),
      ...power(r.solar),
      sub: geenZon ?? this.sub_(r.solar, (v) => (v > 50 ? t("Zonnepanelen leveren nu") : t("Geen opbrengst"))),
      series: this.source_.series("solar"),
    });

    this.tiles_.house.update({
      tone: "var(--dac-house)",
      icon: "house",
      label: t("Verbruik woning"),
      ...power(r.house),
      sub: this.sub_(r.house, (v) => (v > 2000 ? t("Zware verbruiker actief") : t("Basisverbruik"))),
      series: this.source_.series("house"),
    });

    this.tiles_.grid.update({
      tone: exporting ? "var(--dac-grid-out)" : "var(--dac-grid-in)",
      icon: "grid",
      label: r.grid === null ? t("Net") : exporting ? t("Naar het net") : t("Van het net"),
      ...power(r.grid),
      sub: this.sub_(r.grid, () => (exporting ? t("Je levert terug") : t("Je koopt in"))),
      series: this.source_.series("grid"),
    });

    // Zelfbenutting is a share, not a rate, so it wears the status scale rather
    // than a stream colour: below 30% red, up to 70% amber, above that green.
    const selfLevel = level(r.selfUse, thresholds.self_use, false);
    this.tiles_.self.update({
      tone: levelTone(selfLevel),
      icon: "leaf",
      label: t("Zelfbenutting"),
      ...percent(r.selfUse),
      sub: geenZon ??
        (r.selfUse === null
          ? configured
            ? t("Geen opwek op dit moment")
            : t("Nog niet ingesteld")
          : {
              good: t("Je gebruikt je zon goed"),
              warn: t("Een deel gaat naar het net"),
              bad: t("Het meeste gaat naar het net"),
            }[selfLevel]),
      series: this.source_.series("selfUse"),
    });

    // Met de kleuren naar de bekende prijzen (v0.133.1) de grenzen uit de
    // prijzen die er van nu af zijn; anders die van Voorkeuren.
    const prijsGrens = prijsGrenzen(thresholds.price, priceForecast(this.feed_, this.settings_?.contract))(new Date());
    // Bij een vlakke prijs (v0.149.0) geen laag of hoog en geen kleur: er is geen
    // ander uur om het mee te vergelijken. De prijs zelf blijft staan.
    const vlak = vlakkePrijs(this.settings_?.contract);
    const priceLevel = vlak ? "none" : level(r.price, prijsGrens, true);
    this.tiles_.price.update({
      tone: levelTone(priceLevel),
      icon: "euro",
      label: t("Energieprijs"),
      ...fmtPrice(r.price),
      sub:
        r.price === null
          ? t("Nog geen contract ingevuld")
          : vlak
            ? t("Elk uur dezelfde prijs")
            : { good: t("Laag tarief"), warn: t("Gemiddeld tarief"), bad: t("Hoog tarief") }[priceLevel],
      series: this.source_.series("price"),
    });

    // What the supplier has published ahead. Only worth opening when there is
    // more than one price in it: on a fixed contract the chart would be one
    // flat line saying what the tile already says.
    this.forecast_ = priceForecast(this.feed_, this.settings_?.contract);
    this.priceBounds_ = thresholds.price;
    // De vooruitblik eens per vijf minuten opnieuw (v0.133.0).
    if (Date.now() - (this.vooruitOp_ ?? 0) >= 300000) this.haalVooruit_(true);
    // Meer dan een prijs, niet meer dan een rij: een Portugees contract met een prijs
    // (simples) heeft ook een lijst, maar dan een rechte lijn (v0.138.0).
    this.tiles_.price.action = new Set(this.forecast_.map((rij) => rij.price)).size > 1 ? () => this.openPrices_() : null;
    if (this.$("#prices").open) this.drawPrices_();

    // The alert threshold is the one number that says "too much" here, so the
    // tile turns on the same boundary the notification uses rather than a
    // second, quietly different one.
    const alertAt = Number(this.settings_?.notifications?.load_alert?.threshold_percent) || 80;
    const loadBounds = { low: Math.round(alertAt * 0.75), high: alertAt };
    const loadLevel = level(r.load, loadBounds, true);
    this.tiles_.load.update({
      tone: levelTone(loadLevel),
      icon: "plug",
      label: t("Belastbaarheid"),
      ...percent(r.load),
      sub:
        r.load === null
          ? t("Aansluiting nog niet ingevuld")
          : r.loadBasis === "phase"
            ? (String(r.loadWorstPhase).includes("(")
              ? t("Zwaarst belaste fase {fase}", { fase: r.loadWorstPhase })
              : t("Zwaarst belaste fase ({fase})", { fase: r.loadWorstPhase }))
            : t("Van het maximale netvermogen"),
      series: this.source_.series("load"),
    });

    this.updateSun_();
    this.updateMeters_();
    this.updatePhases_(r, alertAt);
    this.updateSteerable_(r.devices);
    this.flow_.update(r);
    this.updateLegend_();
    this.updateCoach_(
      advise(r, { ...thresholds, price: prijsGrens }, configured, alertAt, this.steeringNow_(), this.settings_?.devices, this.batterijNu_(), vlakkePrijs(this.settings_?.contract))
    );
  }

  /**
   * What the sun is expected to bring, under the advice.
   *
   * Its own line rather than part of the advice, because it answers a different
   * question: the advice is about now, this is about later, and read as one
   * paragraph they contradict each other on any afternoon with a cloud in it.
   */
  updateSun_() {
    const line = this.$("#coach-sun");
    const sun = solarForecast(this.feed_, this.settings_?.sources);
    if (!sun.has) {
      line.hidden = true;
      return;
    }

    const parts = [];
    if (sun.remainingToday !== null) {
      // Drie gevallen en niet twee. "Vrijwel niets meer" stond er ook nog om
      // elf uur 's avonds, en dan is het niet vrijwel niets maar helemaal
      // niets: de zon is onder. Een zin die op dat moment doet alsof er nog
      // iets aankomt, klopt gewoon niet.
      if (sun.remainingToday < 0.05) {
        parts.push(t("Vandaag levert de zon niets meer op"));
      } else if (sun.remainingToday < 0.2) {
        parts.push(t("Vandaag komt er nog maar weinig bij"));
      } else {
        parts.push(t("Vandaag komt er nog ongeveer {kwh} kWh bij", { kwh: nl(sun.remainingToday, 1) }));
      }
    }
    // Only worth naming while it is still ahead: at eight in the evening
    // "the peak is at 13:00" is a fact about this afternoon.
    if (sun.peakToday && sun.peakToday > new Date()) {
      parts.push(t("met de meeste zon rond {klok}", { klok: clock(sun.peakToday) }));
    }
    if (sun.tomorrow !== null) {
      parts.push(t("morgen ongeveer {kwh} kWh", { kwh: nl(sun.tomorrow, 1) }));
    }

    const mark = document.createElement("span");
    mark.innerHTML = icons.sun;
    const text = document.createElement("span");
    text.textContent = `${parts.join(", ")}.`;

    line.hidden = false;
    line.replaceChildren(mark, text);
  }


  /**
   * Volgen wat de coach besluit.
   *
   * Twee wegen naar hetzelfde: eenmalig ophalen wat er al besloten is, en
   * daarna meeluisteren op de gebeurtenis die na elke ronde afgaat. Zonder dat
   * eerste zou een net geopend dashboard tot een minuut lang niets te zeggen
   * hebben, en zonder dat tweede zou het daarna nooit meer bijwerken.
   */
  async followCoach_() {
    if (!this.hass || this.coachWired_) return;
    this.coachWired_ = true;

    try {
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
      if (this.rendered_) this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon de stand van de coach niet ophalen", error);
    }
    // De prijslijst waar de coach mee rekent, voor als de sensor zelf er geen
    // heeft of de reserve invalt (v0.101.3). Bij elk besluit opnieuw, hooguit
    // eens per minuut. Daarna de tegels opnieuw: in Portugal komen de kleur en de
    // grafiek van de prijs uit die lijst (v0.138.0).
    laadCoachPrijzen(this.hass).then(() => { this.paintPrijsMelding_(); this.requestTick_(); });
    this.haalVooruit_(true);

    try {
      this.coachOff_ = await volgCoach(this.hass, "decision", (data) => {
        if (!data?.device) return;
        laadCoachPrijzen(this.hass);
        this.coach_ = { ...(this.coach_ ?? {}), [data.device]: data };
        if (this.rendered_) this.updateSteerable_(this.lastDevices_ ?? []);
        this.haalVooruit_();
      });
    } catch (error) {
      console.warn("[COACH] kon de coach niet volgen", error);
    }
  }

  /**
   * De vooruitblik ophalen (v0.133.0), bij een besluit van de coach hooguit eens
   * per minuut en anders eens per vijf minuten (`tick_`). Een coach van voor
   * v0.133.0 kent het commando niet; dan blijft de kaart weg.
   */
  async haalVooruit_(nu = false) {
    if (!this.hass?.callWS) return;
    const sinds = Date.now() - (this.vooruitOp_ ?? 0);
    if (!nu && sinds < 60000) return;
    this.vooruitOp_ = Date.now();
    try {
      this.vooruit_ = await this.hass.callWS({ type: "domotiapp_coach/forecast" });
    } catch (error) {
      this.vooruit_ = null;
    }
    this.paintVooruit_();
  }

  paintVooruit_() {
    if (!this.rendered_) return;
    const kaart = this.$("#vooruit");
    const data = this.vooruit_;
    const iets = Boolean(data) && ((data.prijzen ?? []).length || Object.keys(data.zon ?? {}).length
      || (data.apparaten ?? []).some((a) => (a.blokken ?? []).length));
    kaart.hidden = !iets;
    if (!iets) return;
    const devices = this.settings_?.devices ?? [];
    this.$("#vooruitblik").update({
      data,
      devices,
      labels: deviceLabelMap(devices),
      drempels: this.settings_?.thresholds?.price ?? { low: 0.2, high: 0.3 },
    });
  }

  /** Ja zeggen tegen wat de coach voorstelt, voor deze laadbeurt. */
  async approve_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;

    try {
      this.coach_ = await this.hass.callWS({
        type: "domotiapp_coach/coach/approve",
        device_id: device.id,
        approve: true,
      });
      this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon het akkoord niet doorgeven", error);
    }
  }

  /**
   * Snelladen aan of uit.
   *
   * Voor wie eerder weg moet dan gepland. Dat is makkelijker dan het schema
   * omgooien en daarna niet vergeten het terug te zetten: dit gaat vanzelf uit
   * zodra de kabel eruit gaat.
   */
  async toggleBoost_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;
    // Een thuisbatterij: eerst kiezen tot waar, in de pop-up (v0.141.0).
    if (this.coach_?.[device.id]?.kind === "batterij") {
      this.openDoel_(slot, "vol");
      return;
    }

    const aan = !this.coach_?.[device.id]?.boost;
    try {
      await this.hass.callWS({
        type: "domotiapp_coach/coach/boost",
        device_id: device.id,
        boost: aan,
      });
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
      this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon snelladen niet omzetten", error);
    }
  }

  /**
   * De pop-up met de schuif voor vol of leeg laden van de batterij (v0.141.0),
   * tussen de ondergrens en het plafond. Loopt het al, dan staat de schuif op
   * het doel van nu en is er een knop om te stoppen.
   */
  openDoel_(slot, soort) {
    const device = this.steerDevices_?.[slot];
    const besluit = this.coach_?.[device?.id];
    if (!device || !besluit) return;
    const vol = soort === "vol";
    const actief = vol ? Boolean(besluit.boost) : Number.isFinite(besluit.drain_to);
    this.$("#doel-sheet").open({
      slot, soort, naam: this.labelFor_(device),
      laag: Number.isFinite(besluit.floor) ? besluit.floor : 0,
      hoog: Number.isFinite(besluit.ceiling) ? besluit.ceiling : 100,
      soc: Number.isFinite(besluit.soc) ? besluit.soc : null,
      waarde: vol ? (actief ? (besluit.boost_to ?? besluit.ceiling) : null) : (actief ? besluit.drain_to : null),
      actief,
    });
  }

  /** Wat er in de pop-up gekozen is: een doel, of `pct` null voor stoppen. */
  async kiesDoel_({ slot, soort, pct }) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;
    try {
      await this.hass.callWS(soort === "vol"
        ? { type: "domotiapp_coach/coach/boost", device_id: device.id, boost: pct !== null, to_percent: pct }
        : { type: "domotiapp_coach/coach/drain", device_id: device.id, to_percent: pct });
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
    } catch (error) {
      console.warn("[COACH] kon vol of leeg laden niet omzetten", error);
    }
    this.updateSteerable_(this.lastDevices_ ?? []);
  }

  /**
   * Een laadmodus kiezen voor deze beurt (v0.87.0). Nog een keer op de modus
   * die al aanstaat gaat terug naar de voorkeur van de paal; de kabel eruit
   * doet dat ook.
   */
  async kiesModus_(slot, modus) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;
    const besluit = this.coach_?.[device.id];
    const terug = besluit?.mode === modus && besluit?.mode_session;
    try {
      await this.hass.callWS({
        type: "domotiapp_coach/coach/mode",
        device_id: device.id,
        mode: terug ? "" : modus,
      });
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
      this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon de laadmodus niet kiezen", error);
    }
  }

  /** De batterij nu leegladen: eerst kiezen tot waar, in de pop-up (v0.141.0). */
  toggleDrain_(slot) {
    this.openDoel_(slot, "leeg");
  }

  /**
   * De auto wekken zodat hij zijn accustand meldt.
   *
   * De sensor komt daarna vanzelf binnen via Home Assistant, en de kaart
   * volgt hem; hier alleen even zeggen dat het gebeurd is.
   */
  async wake_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;
    const tekst = this.$(`[data-wake-text="${slot}"]`);
    try {
      const uit = await this.hass.callWS({ type: "domotiapp_coach/coach/wake", device_id: device.id });
      if (tekst) tekst.textContent = uit?.woken ? t("Opgevraagd, even geduld") : t("Geen wekknop");
    } catch (error) {
      console.warn("[COACH] kon de auto niet wekken", error);
      if (tekst) tekst.textContent = t("Wekken mislukt");
    }
    setTimeout(() => { if (tekst) tekst.textContent = t("Accustand opvragen"); }, 8000);
  }

  /**
   * Het laden stilzetten of hervatten.
   *
   * Dit gaat via de coach en niet rechtstreeks naar de paal, en dat is het hele
   * punt: zet je het laden zelf stil, dan hoort de coach het een minuut later
   * niet weer aan te zetten. Hij schrijft er een nul voor in de laderlimiet en
   * laat die staan, dus de goedkeuring van de sessie blijft intact en hervatten
   * is niet meer dan een gewoon getal terugschrijven.
   */
  async togglePause_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;

    const aan = !this.coach_?.[device.id]?.paused;
    try {
      await this.hass.callWS({
        type: "domotiapp_coach/coach/pause",
        device_id: device.id,
        paused: aan,
      });
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
      this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon het pauzeren niet omzetten", error);
    }
  }

  /**
   * Wat de coach van dit apparaat zegt, op zijn kaart.
   *
   * Alleen waar hij ook echt iets te zeggen heeft. Bij "alleen uitlezen" staat
   * er niets, want dan is er niets besloten; bij "voorstellen" staat er een
   * knop, want dan wacht hij op je.
   */
  paintCoach_(slot, device) {
    const blok = this.$(`[data-coach="${slot}"]`);
    const besluit = this.coach_?.[device.id];

    if (!besluit || besluit.level === "read") {
      blok.hidden = true;
      const vooruit = this.$(`[data-ahead="${slot}"]`);
      if (vooruit) vooruit.hidden = true;
      return;
    }

    blok.hidden = false;
    this.$(`[data-coach-mark="${slot}"]`).innerHTML = besluit.charge
      ? icons.spark
      : icons.compass;
    // Een coach die stilvalt levert niets op wat opvalt: wat er op de laadpaal
    // staat blijft staan, en dat ziet er precies zo uit als een coach die zijn
    // werk doet. Dus zegt de kaart het, en blijft zijn laatste besluit erbij
    // staan zodat je ziet waar hij was toen het stilviel.
    const stil = minutenGeleden(besluit.at);
    this.$(`[data-coach-reason="${slot}"]`).textContent =
      stil !== null && stil >= COACH_SILENT_MINUTES
        ? t("De coach heeft {n} minuten niets beslist. Dit vond hij het laatst: {reden}", { n: stil, reden: besluit.reason ?? "" })
        : (besluit.reason ?? "");
    const planTekst = this.$(`[data-coach-plan="${slot}"]`);
    // Bij een batterij alleen de conclusie; de hele nachtzin staat in de
    // pop-up "Wat gaat hij doen" (v0.85.0).
    planTekst.textContent = besluit.kind === "batterij" ? nachtConclusie(besluit) : (besluit.plan ?? "");
    // De conclusie van de batterij: groen als de nacht rond komt, oranje als
    // er tekort is. De bewoner van de eerste woning op 22-09-2026.
    // Met een schema om te laden of vast te houden zegt de conclusie wat dat schema doet; dan
    // geen oranje (v0.156.0).
    const balans = besluit.kind === "batterij" && Number.isFinite(besluit.balance_kwh) && !besluit.schedule?.grid
      ? besluit.balance_kwh : null;
    planTekst.classList.toggle("good", balans !== null && balans >= 0);
    planTekst.classList.toggle("warn", balans !== null && balans < 0);

    // Wat de coach ziet maar niet kan sturen: een laderlimiet die elke
    // laadbeurt op één fase zet. Alleen tonen als hij het werkelijk meet.
    const tip = this.$(`[data-coach-tip="${slot}"]`);
    tip.textContent = besluit.tip ?? "";
    tip.hidden = !besluit.tip;

    // Wat de knop doet is niet "begin met laden" maar "de coach mag dit
    // apparaat sturen". Zolang er niets gebeurt komt dat op hetzelfde neer.
    // Laadt de auto al, dan valt er niets te beginnen en leest "Ja, doe maar"
    // als een vraag over iets dat allang aan de gang is.
    const knop = this.$(`[data-coach-yes="${slot}"]`);
    const vraagt = besluit.level === "propose" && !besluit.approved && besluit.charge;
    knop.hidden = !vraagt;
    knop.textContent = vraagt
      ? (besluit.charging ? t("Ja, neem het over") : t("Ja, doe maar"))
      : "";

    // Snelladen alleen aanbieden waar de coach ook echt kan sturen en er een
    // auto aan hangt. Een knop die niets kan doen is erger dan geen knop.
    const boost = this.$(`[data-boost="${slot}"]`);
    // En alleen op een laadpaal: een vaatwasser laadt niet sneller en heeft
    // zijn eigen knop om te wachten, en een boiler wordt warm zo snel als zijn
    // element kan. De eigenaar op 06-09-2026: "dingen van de laadpaal op mijn
    // vaatwasserkaart, dat moet niet."
    const batterij = besluit.kind === "batterij";
    const kan =
      besluit.rule !== "disconnected"
      // Een paal die offline is (v0.209.0) luistert niet.
      && besluit.rule !== "offline"
      && besluit.level !== "advise"
      && besluit.kind !== "programma"
      && besluit.kind !== "boiler"
      // Een airco heeft zijn pauze in Instellen en op de kaart van Lovelace.
      && besluit.kind !== "airco"
      // Een thuisbatterij heeft geen auto die haast heeft en geen beurt om te
      // pauzeren: wie hem wil stilzetten haalt het vinkje "mag sturen" weg.
      // Wel kan hij nu vol: dezelfde knop, andere woorden (22-09-2026).
      && !batterij;
    // Een Growatt kent geen handmatig vol laden of leegladen (v0.156.0). De eigenaar op
    // 24-10-2026: "ik wil niet kunnen handmatig laden en ontladen bij growatt".
    const handmatig = batterij && besluit.level !== "advise" && besluit.applied && !isSchema(device);
    // Een boiler heeft sinds v0.276.0 Nu opwarmen: de stroom erop tot het vat vol is. De eigenaar op 14-12-2026:
    // "Nog een boilerfunctie trouwens: Nu vol laden. Vergelijkbaar als met de auto." Met het schema uit staat de
    // stroom er toch op, en zonder sturen kan de coach niets aanzetten.
    const boiler = besluit.kind === "boiler";
    const opwarmen = boiler && besluit.rule !== "schema-uit" && besluit.level !== "advise" && besluit.applied;
    boost.hidden = !(kan || handmatig || opwarmen);
    boost.setAttribute("aria-pressed", String(Boolean(besluit.boost)));
    // Zonder planning is de paal in een modus: Snel, Continu of Zon (v0.87.0).
    // Met een planning blijft alleen Snelladen, want dan rekent hij naar de
    // klaar-tijd en gaat alleen snelladen daaroverheen.
    const modi = kan && !besluit.planned && besluit.mode !== undefined;
    for (const knop of this.$$(`[data-modus="${slot}"]`)) {
      knop.hidden = !modi;
      knop.setAttribute("aria-pressed", String(modi && besluit.mode === knop.dataset.modusNaam));
    }
    this.$(`[data-boost-text="${slot}"]`).textContent = boiler
      ? (besluit.boost ? t("Warmt op tot vol") : t("Nu opwarmen"))
      : batterij
      ? (besluit.boost
        ? (Number.isFinite(besluit.boost_to) && besluit.boost_to < besluit.ceiling
          ? t("Laadt tot {pct}%", { pct: Math.round(besluit.boost_to) })
          : t("Laadt nu vol"))
        : t("Nu vol laden"))
      : modi
        ? t("Snel")
        : besluit.boost
          ? t("Snelladen staat aan")
          : t("Snelladen");
    // Een batterij krijgt zijn eigen icoon (een accu met een pijl erin), de
    // paal houdt de bliksem. De eigenaar op 23-09-2026: het pauzeteken bij
    // "Nu leegladen" klopte niet, en dan hoort vol laden ook geen bliksem te zijn.
    const boostIcoon = this.$(`[data-boost-icon="${slot}"]`);
    const wilIcoon = batterij ? "accuVol" : boiler ? "vlam" : "bolt";
    if (boostIcoon && boostIcoon.dataset.icon !== wilIcoon) {
      boostIcoon.dataset.icon = wilIcoon;
      boostIcoon.innerHTML = icons[wilIcoon];
    }

    // De ring om de knop zolang vol of leeg laden loopt bij de batterij, en Nu opwarmen bij de boiler (v0.279.0).
    // Een bewoner op 16-12-2026: "Deze zou ik ook met zo'n draaiende ring maken, zoals bij de accu."
    boost.classList.toggle("ring", batterij || boiler);
    const leeg = this.$(`[data-drain="${slot}"]`);
    const magLeeg = handmatig;
    leeg.hidden = !magLeeg;
    leeg.setAttribute("aria-pressed", String(Number.isFinite(besluit.drain_to)));
    this.$(`[data-drain-text="${slot}"]`).textContent = Number.isFinite(besluit.drain_to)
      ? t("Laadt leeg tot {pct}%", { pct: Math.round(besluit.drain_to) })
      : t("Nu leegladen");

    const wek = this.$(`[data-wake="${slot}"]`);
    wek.hidden = !(besluit.wake && besluit.level !== "advise" && besluit.kind !== "programma"
      && besluit.kind !== "boiler" && besluit.kind !== "batterij" && besluit.kind !== "airco");

    const pauze = this.$(`[data-pause="${slot}"]`);
    pauze.hidden = !kan;
    pauze.setAttribute("aria-pressed", String(Boolean(besluit.paused)));
    this.$(`[data-pause-text="${slot}"]`).textContent = besluit.paused
      ? t("Gepauzeerd")
      : t("Pauzeren");

    // De tijdlijn alleen aanbieden waar de coach er een heeft. Een apparaat dat
    // de coach niet plant, of een kaart zonder kabel, levert een leeg scherm op
    // en dat is erger dan geen knop.
    // Een batterij heeft geen `plan_ahead` maar een plan per uur (`hours`);
    // dat opent dezelfde pop-up (v0.85.0).
    const vooruit = this.$(`[data-ahead="${slot}"]`);
    // Sinds v0.133.0 ook de boiler (de blokken die hij koos) en een apparaat
    // met een programma (een start, of hij draait). Sinds v0.303.0 elk apparaat dat
    // de coach stuurt, ook zonder plan: dan de prijzen met de reden in woorden
    // (`zonderPlan` in plan-ahead-sheet.js). Een bewoner van een klantwoning op
    // 29-12-2026: "Eigenlijk elk stuurbaar apparaat zou deze button mogen hebben."
    // Wat de coach alleen uitleest (`level` read) komt hier niet: dan is het hele
    // blok weg, hierboven.
    vooruit.hidden = false;

    // En bijwerken terwijl hij openstaat, want de coach denkt elke minuut
    // opnieuw en een tijdlijn van vijf minuten geleden is een verkeerde. Het
    // apparaat staat hier al in de parameter; er een tweede `device` naast
    // zetten is een `SyntaxError` en dus een zwart paneel.
    if (this.aheadFor_ === device.id) {
      this.$("#ahead-sheet").update(besluit);
    }
  }

  /** Which car this charging point is set to, if any. */
  activeCar_(deviceId) {
    return (this.settings_?.active_cars ?? []).find((entry) => entry.device === deviceId)?.car;
  }

  /**
   * Wat de coach op dit moment zelf stuurt, of null als hij niets onderhanden
   * heeft.
   *
   * Alleen besluiten die ook werkelijk uitgevoerd worden tellen mee. Op het
   * niveau "adviseren" zonder akkoord doet de coach niets, en dan zou het
   * bovenaan zetten dat hij aan het werk is precies de loze belofte zijn die
   * hier nergens hoort te staan.
   */
  /** De batterij die de coach stuurt, met wat hij ermee doet, voor het advies. */
  batterijNu_() {
    for (const device of this.lastDevices_ ?? []) {
      const besluit = this.coach_?.[device.id];
      if (!besluit || besluit.kind !== "batterij" || !besluit.applied) continue;
      return {
        name: this.labelFor_(device),
        mode: besluit.mode,
        setpoint_w: besluit.setpoint_w,
        target_w: besluit.target_w,
        power_w: besluit.power_w,
        balance_kwh: besluit.balance_kwh,
        reason: besluit.reason ?? "",
        plan: besluit.plan ?? "",
      };
    }
    return null;
  }

  steeringNow_() {
    for (const device of this.lastDevices_ ?? []) {
      const besluit = this.coach_?.[device.id];
      if (!besluit || !besluit.applied) continue;
      if (besluit.rule === "disconnected" || besluit.rule === "complete" || besluit.rule === "offline") continue;
      if (besluit.paused) continue;
      // Een apparaat met een programma (de vaatwasser) telt alleen zolang hij
      // draait of nu start, en een boiler alleen terwijl hij werkelijk
      // verwarmt; wachten op het goedkoopste moment is geen werk.
      if (besluit.kind === "programma" && !besluit.charge) continue;
      if (besluit.kind === "boiler" && !besluit.running) continue;
      // En een airco alleen als de coach hem aanzette (v0.119.0).
      if (besluit.kind === "airco" && !["zon", "goedkoop", "op_temperatuur"].includes(besluit.stand)) continue;
      if (besluit.kind === "airco" && !besluit.on) continue;
      // Een batterij stuurt de coach de hele dag; dat bovenaan zetten zou de
      // auto en de vaatwasser verdringen, en zijn kaart zegt het al.
      if (besluit.kind === "batterij") continue;
      return {
        name: this.labelFor_(device),
        programma: besluit.kind === "programma",
        // Zonder startknop: de coach vraagt, de bewoner drukt.
        manual: Boolean(besluit.manual),
        running: Boolean(besluit.running),
        amps: besluit.amps,
        // Of hij stroom vráágt, en of die ook werkelijk loopt. Dat verschil is
        // precies wat er op de kaart hoort te staan.
        wants: Boolean(besluit.charge),
        needsSoc: Boolean(besluit.needs_soc),
        charging: Boolean(besluit.charge && besluit.charging),
        reason: besluit.reason ?? "",
        plan: besluit.plan ?? "",
      };
    }
    return null;
  }

  /**
   * Het programma op de kaart. De eigenaar op 06-09-2026: "bij de vaatwasserkaart
   * wil ik sowieso het programma kunnen selecteren." Bij een slimme machine
   * de opties van haar eigen select-entiteit; zonder programmasensor de eigen
   * tabel uit Apparaten. De coach kiest nooit zelf.
   */
  paintProgramPick_(slot, device) {
    const pick = this.$(`[data-program-pick="${slot}"]`);
    const picker = programPicker(device);
    pick.hidden = !picker;
    if (!picker) return;

    const select = this.$(`[data-program-select="${slot}"]`);
    if (picker.kind === "machine") {
      // Een Miele (v0.124.0): het programma staat op de machine; hier alleen welk.
      const naam = this.coach_?.[device.id]?.program_label || this.feed_?.label?.(picker.entityId) || "";
      const sleutel = `machine|${naam}`;
      if (select.dataset.key !== sleutel) {
        select.dataset.key = sleutel;
        const el = document.createElement("option");
        el.value = "";
        // De naam komt van de machine, dus als tekst.
        el.textContent = naam || t("Nog geen programma gekozen");
        select.replaceChildren(el);
      }
      select.disabled = true;
      this.$(`[data-program-hint="${slot}"]`).textContent =
        t("Het programma kies je op de machine zelf. De coach leest het en start hem op het goedkoopste moment.");
      return;
    }
    if (picker.kind === "missing") {
      select.replaceChildren();
      select.disabled = true;
      select.dataset.key = "missing";
      this.$(`[data-program-hint="${slot}"]`).textContent =
        t("Om hier een programma te kiezen vul je bij Apparaten \"Programma kiezen\" in: de select-entiteit van de machine.");
      return;
    }
    let options;
    let current;
    if (picker.kind === "entity") {
      const state = this.feed_?.get(picker.entityId);
      options = programChoices(state).map((value) => ({
        value,
        label: valueLabel(DISHWASHER_PROGRAM_VALUES, value) ?? value,
      }));
      current = state?.state ?? "";
    } else {
      options = picker.options.map((program) => ({
        value: program.key || programKey(program.label),
        // Een vaste naam ("Eco 50 °C") in de taal van het scherm; een eigen naam blijft.
        label: t(program.label),
      }));
      current = device.program ?? "";
    }

    const key = `${picker.kind}|${options.map((option) => option.value).join("|")}`;
    if (select.dataset.key !== key) {
      select.dataset.key = key;
      const leeg = document.createElement("option");
      leeg.value = "";
      leeg.textContent = t("Kies een programma");
      select.replaceChildren(
        leeg,
        ...options.map((option) => {
          const el = document.createElement("option");
          el.value = option.value;
          // Names come from the appliance or the customer, so they go in as text.
          el.textContent = option.label;
          return el;
        })
      );
    }
    if (this.shadowRoot?.activeElement !== select) {
      select.value = options.some((option) => option.value === current) ? current : "";
    }
    select.disabled = !options.length;
    this.$(`[data-program-hint="${slot}"]`).textContent = !options.length
      ? t("Deze entiteit geeft geen keuzes terug, dus er valt hier niets te kiezen.")
      : picker.kind === "entity"
        ? t("Kiezen zet het programma klaar op de machine; de coach start hem op het goedkoopste moment.")
        : t("De coach kiest nooit zelf een programma. Kies hier wat je op de machine hebt ingesteld, dan weet hij hoe lang het duurt en wat het kost.");
  }

  async chooseProgramOnCard_(slot, value) {
    const device = this.steerDevices_?.[slot];
    const picker = programPicker(device);
    if (!device || !picker || !this.hass) return;
    try {
      if (picker.kind === "entity") {
        await this.hass.callService(picker.entityId.split(".")[0], "select_option", {
          entity_id: picker.entityId,
          option: value,
        });
      } else {
        // Meteen op de kaart, en in de eigen kopie van de instellingen, zodat
        // de keuze niet terugspringt tot de server het bevestigt.
        device.program = value;
        this.settings_ = {
          ...this.settings_,
          devices: (this.settings_?.devices ?? []).map((d) =>
            d.id === device.id ? { ...d, program: value } : d
          ),
        };
        await this.hass.callWS({
          type: "domotiapp_coach/device/program",
          device_id: device.id,
          program: value,
        });
      }
    } catch (error) {
      console.warn("[COACH] programma kiezen mislukt", error);
      this.paintProgramPick_(slot, device);
    }
  }

  /** Remember which car is plugged in, for everybody looking at this house. */
  async chooseCar_(slot, carId) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;

    try {
      const settings = await this.hass.callWS({
        type: "domotiapp_coach/device/car",
        device_id: device.id,
        car: carId,
      });
      this.fire("dac-settings-saved", { settings });
    } catch (error) {
      console.warn("[COACH] kon de auto niet onthouden", error);
    }
  }

  /** Tot hoeveel procent deze beurt laadt; "" gaat terug naar het autoprofiel. */
  async saveTarget_(slot, waarde) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;
    try {
      await this.hass.callWS({
        type: "domotiapp_coach/coach/target",
        device_id: device.id,
        percent: waarde === "" ? null : Number(waarde),
      });
      this.coach_ = await this.hass.callWS({ type: "domotiapp_coach/coach/state" });
      this.updateSteerable_(this.lastDevices_ ?? []);
    } catch (error) {
      console.warn("[COACH] kon het laaddoel niet doorgeven", error);
    }
  }

  /**
   * Doorgeven hoe vol de auto is die eraan hangt.
   *
   * Alleen nodig bij auto's die het zelf niet aan Home Assistant vertellen. Het
   * staat hier op de kaart en niet bij de instellingen, want het verandert elke
   * dag en degene die het weet staat naast de auto.
   */
  async saveSoc_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;

    const field = this.$(`[data-soc-input="${slot}"]`);
    const cars = carsFor(device);
    const car = this.activeCar_(device.id) ?? cars[0]?.id ?? "";
    const raw = String(field.value ?? "").trim();
    const percent = raw === "" ? null : Math.min(100, Math.max(0, Number(raw)));
    if (percent !== null && !Number.isFinite(percent)) return;

    try {
      const settings = await this.hass.callWS({
        type: "domotiapp_coach/device/soc",
        device_id: device.id,
        car,
        percent,
      });
      field.dataset.stand = String(percent ?? "");
      delete field.dataset.bewerkt;
      if (this.socVraag_ === device.id) this.socVraag_ = null;
      this.fire("dac-settings-saved", { settings });
    } catch (error) {
      console.warn("[COACH] kon de accustand niet doorgeven", error);
    }
  }

  /**
   * The meter counters, when there are any to show.
   *
   * The whole card disappears when nothing is mapped: a house with no meter
   * sensors gets no empty frame, and one without gas gets four rows rather than
   * five with a hole where gas would be.
   *
   * In Portugal niet (v0.138.0): daar leest de netbeheerder de meter op afstand en
   * geeft niemand een stand door met laag en hoog. De eigenaar op 19-10-2026:
   * "portugal heeft geen meterstanden dit is iets in Nederland."
   */
  updateMeters_() {
    const rows = this.settings_?.contract?.country === "PT" ? [] : meterReadings(this.feed_, this.settings_?.sources);
    this.$("#meters").hidden = !rows.length;
    if (!rows.length) return;

    // The frame is rebuilt only when the set of counters changes; the numbers
    // themselves are written into the cells that are already there, several
    // times a second.
    const key = rows.map((row) => row.key).join("|");
    if (key !== this.meterKey_) {
      this.meterKey_ = key;
      this.$("#meter-rows").replaceChildren(
        ...rows.map((row) => {
          const item = document.createElement("div");
          item.className = "meter-row";

          const label = document.createElement("span");
          label.className = "k";
          label.textContent = row.label;

          const value = document.createElement("span");
          value.className = "v";
          value.dataset.meter = row.key;

          item.append(label, value);
          return item;
        })
      );
    }

    for (const row of rows) {
      const cell = this.$(`[data-meter="${row.key}"]`);
      cell.textContent = row.value;

      const unit = document.createElement("span");
      unit.className = "u";
      unit.textContent = row.unit;
      cell.append(unit);
    }
  }

  /**
   * Open the price forecast behind the Energieprijs tile.
   *
   * Shown before it is drawn, deliberately: the chart measures itself, and a
   * dialog that is still closed measures zero.
   */
  openPrices_() {
    const sheet = this.$("#prices");
    openSheet(sheet);
    // Away from the close button, which is what a dialog focuses by default
    // and what iOS then rings in blue.
    sheet.focus();
    this.drawPrices_();
  }

  drawPrices_() {
    const forecast = this.forecast_ ?? [];
    this.$("#price-chart").update({ forecast, thresholds: this.priceBounds_ });

    const last = forecast[forecast.length - 1]?.end;
    const tomorrow = huisNu();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(23, 0, 0, 0);

    // Portugal (v0.138.0): geen leverancier die morgen publiceert, maar vaste tijdvakken.
    const contract = this.settings_?.contract;
    const portugal = contract?.country === "PT";
    this.$("#prices-eyebrow").textContent = portugal ? t("Tarief per tijdvak") : t("Dynamisch tarief");

    // Suppliers publish the next day somewhere in the afternoon, so a list that
    // stops tonight is normal rather than broken -- and saying so beats leaving
    // somebody wondering why tomorrow is missing.
    this.$("#prices-note").textContent = !last
      ? ""
      : portugal
        ? ptTijden(contract.pt)
        : last >= tomorrow
        ? t("De prijzen van je leverancier voor vandaag en morgen.")
        : t("Alleen vandaag is bekend. De prijzen voor morgen komen meestal in de loop van de middag binnen.");
  }

  /**
   * The key under the diagram, listing only what the diagram is drawing.
   *
   * The device bubbles come and go with what is switched on, so a fixed
   * "Apparaat / Apparaat" pair described two circles that are usually not there
   * and named neither of them when they were. The two grid entries do stay:
   * they are the two states of one link, and which of them applies flips within
   * seconds -- a key that flickers along with it is harder to read than one that
   * explains both colours.
   */
  updateLegend_() {
    const entries = [
      { tone: "var(--dac-solar)", label: t("Zon") },
      { tone: "var(--dac-house)", label: t("Woning") },
      { tone: "var(--dac-grid-in)", label: t("Van het net") },
      { tone: "var(--dac-grid-out)", label: t("Naar het net") },
      ...this.flow_.bubbles,
    ];

    // Rebuilt only when it would actually read differently: this runs on every
    // meter reading.
    const key = entries.map((entry) => entry.label).join("|");
    if (key === this.legendKey_) return;
    this.legendKey_ = key;

    this.$("#legend").replaceChildren(
      ...entries.map((entry) => {
        const item = document.createElement("span");
        const swatch = document.createElement("i");
        swatch.style.background = entry.tone;
        // Device names are the customer's own text, so it goes in as text.
        item.append(swatch, document.createTextNode(` ${entry.label}`));
        return item;
      })
    );
  }

  /**
   * Belastingen in je huis (v0.168.0): de hoofdaansluiting met zijn fasen, en per onderverdeelkast de
   * eigen fasen; daaronder inklapbaar de groepen die eronder hangen. Sven, 27-10-2026, met een tekening:
   * "Hoofdaansluiting 3x25A, Groepen onder hoofdaansluiting (inklapbaar) ... Onderverdeelkast Garage
   * 3x16A, Groepen onder onderverdeelkast Garage (inklapbaar)". Tot v0.168.0 stond alles plat onder
   * elkaar. Ingeklapt of open onthoudt de kijker; een groep boven de waarschuwingsgrens opent zijn blok.
   */
  updatePhases_(r, alertAt) {
    const card = this.$("#phases");
    const alle = r.circuits ?? [];
    const show = Boolean(r.phases || alle.length) && this.settings_?.sources?.phases_on_overview;
    card.hidden = !show;
    if (!show) return;

    const installatie = this.settings_?.installation ?? {};
    const fuse = Number(installatie.fuse_amps) || 0;
    const zekering = (aantal, amps) => (amps > 0 ? t("{n}x{amps} A", { n: aantal, amps: getal(amps, Number.isInteger(amps) ? 0 : 1) }) : "");
    this.$("#phases-title").textContent = t("Belastingen in je huis");

    const bounds = { low: Math.round(alertAt * 0.75), high: alertAt };
    const esc = (tekst) => String(tekst ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const aandeel = (phase, amps) => (amps > 0 && Number.isFinite(phase.amps) ? (phase.amps / amps) * 100 : null);

    const rijen = (phases, amps) => (phases ?? [])
      .map((phase) => {
        // The bar follows the amps, measured or worked out from the power, so a
        // customer who mapped only one of the two still gets a reading.
        const share = aandeel(phase, amps);
        // Teruglevering laadt de zekering niet zoals afname dat doet, en een
        // balk kan sowieso niet korter dan niets. Zonder deze bodem werd het
        // `width: -0.1%`, en dat is geen breedte maar ongeldige CSS.
        const pct = share === null ? 0 : Math.min(Math.max(share, 0), 100);
        const tone = levelTone(level(share, bounds, true));

        // Only what is actually measured is printed. A derived value would look
        // like a reading from a sensor that is not there.
        //
        // Hier houden de getallen hun teken, anders dan elders in het paneel:
        // op deze kaart staat er geen pijl en geen kleur bij, en dan is de min
        // het enige dat zegt dat die fase juist terugleverde. Een stroommeter
        // zonder teken krijgt dat van het vermogen op dezelfde regel (v0.168.0):
        // in een klantwoning stond er op 27-10-2026 "4,9 A, -1,15 kW".
        let current = phase.current;
        if (Number.isFinite(current) && current > 0 && Number.isFinite(phase.power) && phase.power < 0) current = -current;
        const bits = [];
        if (Number.isFinite(current)) {
          bits.push(`<b>${nl(zonderMinNul(current, 1), 1)}</b> A`);
        }
        if (Number.isFinite(phase.power)) {
          const { value, unit } = signedPower(phase.power);
          bits.push(`<b>${value}</b> ${unit}`);
        }
        if (Number.isFinite(phase.voltage)) bits.push(`<b>${nl(phase.voltage, 0)}</b> V`);

        return `
          <div class="phase-row" style="--tone: ${tone}">
            <span class="name">${phase.label}</span>
            <span class="bar"><i style="width: ${pct.toFixed(1)}%"></i></span>
            <span class="values">${bits.join("") || `<span class="none">${t("geen meetwaarde")}</span>`}</span>
          </div>`;
      })
      .join("");

    // Een groep zonder meter, gemeten via de apparaten die erop hangen (v0.165.0): zeggen wat de coach
    // niet ziet. En een kast of groep zonder iets: "niet gemeten" (v0.168.0).
    const via = (g) =>
      (g.faseOnbekend ? `<div class="phase-via">${t("Fase onbekend")}</div>` : "") + (!g.measured
        ? `<div class="phase-via">${t("Niet gemeten")}</div>`
        : g.via?.length
          ? `<div class="phase-via">${esc(t("Gemeten via {apparaten}; wat er verder op deze groep hangt ziet de coach niet.", {
              apparaten: g.via.length === 1 ? g.via[0] : t("{voor} en {laatste}", { voor: g.via.slice(0, -1).join(", "), laatste: g.via.at(-1) }),
            }))}</div>`
          : "");
    const kop = (naam, amps, onder = "") => `
      <div class="load-head"><span class="load-name">${esc(naam)}</span>${amps ? `<span class="load-fuse">${amps}</span>` : ""}${
        onder ? `<span class="load-under">${esc(onder)}</span>` : ""}</div>`;
    const meting = (g) => `${via(g)}${g.measured ? rijen(g.phases, g.fuse) : ""}`;

    // Bij welke kast een groep hoort: de eerste kast boven hem, of de hoofdaansluiting ("").
    const opId = new Map(alle.map((g) => [g.id, g]));
    const kastVan = (g) => {
      let ouder = opId.get(g.parent);
      for (let i = 0; ouder && i < 12; i += 1) {
        if (ouder.kind === "kast") return ouder.id;
        ouder = opId.get(ouder.parent);
      }
      return "";
    };
    const kasten = alle.filter((g) => g.kind === "kast");
    const groepenOnder = (id) => alle.filter((g) => g.kind !== "kast" && kastVan(g) === id);
    const teZwaar = (g) => g.measured && g.phases.some((p) => (aandeel(p, g.fuse) ?? 0) >= alertAt);

    this.belastingOpen_ ??= leesOpen();
    const blok = (id, titel, groepen) => {
      if (!groepen.length) return "";
      const open = groepen.some(teZwaar) || Boolean(this.belastingOpen_[id]);
      return `
        <details class="load-groups" data-blok="${esc(id)}"${open ? " open" : ""}>
          <summary>${esc(titel)} <span class="load-count">${groepen.length}</span></summary>
          ${groepen.map((g) => `<div class="load-group">${kop(g.name, zekering(g.count, g.fuse))}${meting(g)}</div>`).join("")}
        </details>`;
    };

    const fasen = Number(installatie.phases) === 1 ? 1 : 3;
    const hoofd = `
      <div class="load-block">
        ${kop(t("Hoofdaansluiting"), zekering(fasen, fuse))}
        ${r.phases ? rijen(r.phases, fuse) : `<div class="phase-via">${t("Niet gemeten")}</div>`}
        ${blok("hoofd", t("Groepen onder hoofdaansluiting"), groepenOnder(""))}
      </div>`;
    const kastBlokken = kasten.map((k) => {
      const boven = opId.get(k.parent);
      return `
      <div class="load-block">
        ${kop(k.name, zekering(k.count, k.fuse), boven ? t("onder {naam}", { naam: boven.name }) : "")}
        ${meting(k)}
        ${blok(k.id, t("Groepen onder onderverdeelkast {naam}", { naam: k.name }), groepenOnder(k.id))}
      </div>`;
    }).join("");
    const host = this.$("#phase-rows");
    host.innerHTML = hoofd + (kasten.length
      ? `<div class="load-section">${kasten.length === 1 ? t("Onderverdeelkast") : t("Onderverdeelkasten")}</div>${kastBlokken}`
      : "");
    if (!this.belastingKlik_) {
      this.belastingKlik_ = true;
      // Een klik op de kop klapt in of uit; de browser doet dat na deze klik, dus het wordt het tegendeel.
      host.addEventListener("click", (ev) => {
        const kopje = ev.target?.closest?.("summary");
        const details = kopje?.parentElement;
        if (!details?.dataset?.blok) return;
        this.belastingOpen_[details.dataset.blok] = !details.open;
        schrijfOpen(this.belastingOpen_);
      });
    }
  }

  /**
   * The devices the coach may steer, and whether they are released for it.
   *
   * Same card as the one behind a bubble on the diagram, but standing still:
   * the bubbles only exist while something is running, and a dishwasher has to
   * be releasable exactly when it is *not* running yet.
   *
   * Steering itself does not exist yet. What does exist is the customer's half
   * of it: nobody but the person in the kitchen knows the machine is loaded and
   * shut.
   */
  updateSteerable_(devices) {
    const card = this.$("#steerable");
    // Numbered over every device, not just the steerable ones, so two
    // dishwashers keep the same numbers here as under Strategie.
    this.labels_ = deviceLabelMap(devices);
    // In de volgorde die op dit scherm gekozen is (v0.91.0). Alle apparaten
    // bewaard, zodat een nieuwe volgorde de rij meteen opnieuw kan opbouwen.
    this.allSteer_ = devices;
    const list = orderDevices(
      // Wat de coach alleen uitleest hoort hier niet (v0.125.0), ook niet als het
      // vinkje van vroeger nog aan staat.
      (devices ?? []).filter((device) => device.controllable && !isReadOnly(device)),
      deviceOrder()
    );

    card.hidden = !list.length;
    if (!list.length) return;

    // Rebuilt only when the set of devices changes: the button in each card
    // must survive the two-second refresh, and a control that is replaced under
    // a finger is a control that misses the tap.
    const key = list.map((device) => device.id).join("|");
    if (key !== this.steerKey_) {
      this.steerKey_ = key;
      this.buildSteerable_(list);
    }
    this.fillSteerable_(list);
  }

  /** This device's name, with two of a kind told apart. */
  labelFor_(device) {
    return this.labels_?.get(device.id) ?? deviceLabel(device);
  }

  buildSteerable_(list) {
    // Whatever the sheet was pointing at may be exactly what just changed, so
    // it closes rather than keeping a device that no longer exists on screen.
    this.$("#manual").close();

    // The chooser is only worth its space from two devices on; with one, the
    // card underneath already says which device this is.
    const tabs = this.$("#steer-tabs");
    tabs.hidden = list.length < 2;
    // Het knopje voor de volgorde alleen als er iets te ordenen valt.
    this.$("#steer-sort").hidden = list.length < 2;
    tabs.innerHTML = list
      .map(
        (device, slot) => `
        <button class="steer-tab" type="button" role="tab" id="steer-tab-${slot}"
                data-tab="${slot}" aria-controls="steer-panel-${slot}" aria-selected="false">
          <span class="dot" data-tab-dot="${slot}"></span>
          <span class="tab-name" data-tab-name="${slot}"></span>
          <span class="sr" data-tab-state="${slot}"></span>
        </button>`
      )
      .join("");

    this.$("#steer-grid").innerHTML = list
      .map(
        (device, slot) => `
        <article class="steer" data-slot="${slot}" id="steer-panel-${slot}"
                 role="tabpanel" aria-labelledby="steer-tab-${slot}">
          <div class="steer-head">
            <span class="chip">${icons[deviceIcon(device)]}</span>
            <span class="steer-name" data-name="${slot}"></span>
            <span class="steer-car" data-car-one="${slot}" hidden></span>
            <span class="steer-now tnum" data-now="${slot}"></span>
          </div>
          <div class="steer-rows" data-rows="${slot}"></div>
          <div class="steer-actions">
            <div class="coach-says" data-coach="${slot}" hidden>
              <div class="says-head">
                <span class="says-mark" data-coach-mark="${slot}"></span>
                <span data-coach-reason="${slot}"></span>
              </div>
              <p class="says-plan" data-coach-plan="${slot}"></p>
              <p class="says-tip" data-coach-tip="${slot}" hidden></p>
              <button type="button" class="says-yes" data-coach-yes="${slot}" hidden></button>
            </div>
            <div class="car-pick" data-car-pick="${slot}" hidden>
              <label for="car-${slot}">${t("Welke auto hangt eraan?")}</label>
              <select id="car-${slot}" data-car-select="${slot}"></select>
            </div>
            <div class="car-pick soc-pick" data-soc-pick="${slot}" hidden>
              <label for="soc-${slot}">${t("Hoe vol is de auto nu?")}</label>
              <div class="soc-row">
                <input id="soc-${slot}" class="soc-input tnum" type="number" min="0" max="100"
                       step="1" inputmode="numeric" enterkeyhint="done"
                       data-soc-input="${slot}" placeholder="%">
                <span class="soc-procent" aria-hidden="true">%</span>
                <button type="button" class="soc-save" data-soc-save="${slot}">${t("Doorgeven")}</button>
              </div>
              <p class="soc-hint" data-soc-hint="${slot}"></p>
            </div>
            <!-- Tot hoeveel procent deze beurt laadt (v0.88.0), zoals de schuif
                 van evcc. De laadgrens in de auto blijft de bovengrens. -->
            <div class="car-pick" data-target-pick="${slot}" hidden>
              <label for="target-${slot}">${t("Laden tot")}</label>
              <select id="target-${slot}" data-target-select="${slot}"></select>
              <p class="soc-hint" data-target-hint="${slot}"></p>
            </div>
            <div class="car-pick" data-program-pick="${slot}" hidden>
              <label for="program-${slot}">${t("Welk programma staat erop?")}</label>
              <select id="program-${slot}" data-program-select="${slot}"></select>
              <p class="soc-hint" data-program-hint="${slot}"></p>
            </div>
            <div class="plan-pick" data-plan="${slot}" hidden>
              <div class="plan-head">
                <div class="plan-words">
                  <span class="plan-title" id="plan-title-${slot}">${t("Schema")}</span>
                  <p class="plan-note" data-plan-note="${slot}"></p>
                </div>
                <button type="button" class="plan-toggle" role="switch" aria-checked="false"
                        aria-labelledby="plan-title-${slot}" data-plan-toggle="${slot}">
                  <span class="knob"></span>
                </button>
              </div>
              <div class="plan-row">
                <!-- Het keuzelijstje "Prioriteit" stond hier tot v0.93.0. Wie
                     voorgaat op de aansluiting staat nu op Voorkeuren, in de
                     voorrang bij planningen, voor alle apparaten samen. -->
                <button type="button" class="plan-link" data-plan-link="${slot}">
                  ${icons.sliders} ${t("Instellen")}
                </button>
              </div>
            </div>
            <!-- Instellen (v0.114.0): wat de bewoner aan dit apparaat kiest, voor
                 een apparaat zonder schema, op de plek waar anders het schema
                 staat. Met een schema zit het achter de knop daar, in dezelfde
                 pop-up. Over de hele breedte, zodat hij niet als een van de
                 knoppen van de batterij leest. -->
            <button class="manual instellen" type="button" data-settings="${slot}" hidden>
              ${icons.sliders}<span>${t("Instellen")}</span>
            </button>
            <button class="release" type="button" data-release="${slot}" aria-pressed="false">
              <span class="mark" data-mark="${slot}"></span>
              <span data-release-text="${slot}"></span>
            </button>
            <!-- Na de klaar-tijd van vandaag: niet morgen, maar nu. -->
            <button class="release" type="button" data-release-now="${slot}" aria-pressed="false" hidden>
              <span data-release-now-text="${slot}"></span>
            </button>
            <button class="boost" type="button" data-boost="${slot}" aria-pressed="false" hidden>
              <span class="ico" data-boost-icon="${slot}">${icons.bolt}</span><span data-boost-text="${slot}">${t("Snelladen")}</span>
            </button>
            <!-- De laadmodus zonder planning (v0.87.0), naast Snel: zoals evcc.
                 Alleen op een laadpaal en alleen als er geen schema aanstaat,
                 want een planning wint. -->
            <button class="boost" type="button" data-modus="${slot}" data-modus-naam="continu" aria-pressed="false" hidden>
              ${icons.plug}<span>${t("Continu")}</span>
            </button>
            <button class="boost" type="button" data-modus="${slot}" data-modus-naam="zon" aria-pressed="false" hidden>
              ${icons.sun}<span>${t("Zon")}</span>
            </button>
            <button class="boost" type="button" data-pause="${slot}" aria-pressed="false" hidden>
              ${icons.pause}<span data-pause-text="${slot}">${t("Pauzeren")}</span>
            </button>
            <!-- De thuisbatterij: nu leegladen tot een accustand naar keuze, en
                 daarna weer het gewone plan. De bewoner van de eerste woning op
                 22-09-2026: "nu maximaal ontladen tot 50%, daarna terug naar
                 normale modus." -->
            <button class="boost ring" type="button" data-drain="${slot}" aria-pressed="false" hidden>
              ${icons.accuLeeg}<span data-drain-text="${slot}">${t("Nu leegladen")}</span>
            </button>
            <!-- Een Tesla slaapt als hij niet laadt en meldt dan geen accustand;
                 deze knop wekt hem. Alleen als de auto een wekknop heeft. -->
            <button class="boost" type="button" data-wake="${slot}" hidden>
              ${icons.spark}<span data-wake-text="${slot}">${t("Accustand opvragen")}</span>
            </button>
            <button class="manual" type="button" data-manual="${slot}" hidden>
              ${icons.sliders}<span>${t("Handmatige besturing")}</span>
            </button>
            <!-- Achteraan, want dit is de enige knop die niets doet: hij laat
                 alleen zien wat er al besloten is. Dezelfde vorm als de rest,
                 anders breekt hij de rij. -->
            <button class="boost" type="button" data-ahead="${slot}" hidden>
              ${icons.compass}<span>${t("Wat gaat hij doen")}</span>
            </button>
          </div>
          <p class="steer-hint" data-hint="${slot}"></p>
        </article>`
      )
      .join("");

    for (const button of this.$$("[data-coach-yes]")) {
      button.addEventListener("click", () => this.approve_(Number(button.dataset.coachYes)));
    }
    for (const button of this.$$("[data-pause]")) {
      button.addEventListener("click", () => this.togglePause_(Number(button.dataset.pause)));
    }
    for (const button of this.$$("[data-modus]")) {
      button.addEventListener("click", () =>
        this.kiesModus_(Number(button.dataset.modus), button.dataset.modusNaam));
    }
    for (const button of this.$$("[data-boost]")) {
      button.addEventListener("click", () => this.toggleBoost_(Number(button.dataset.boost)));
    }
    for (const button of this.$$("[data-wake]")) {
      button.addEventListener("click", () => this.wake_(Number(button.dataset.wake)));
    }
    for (const button of this.$$("[data-drain]")) {
      button.addEventListener("click", () => this.toggleDrain_(Number(button.dataset.drain)));
    }
    this.$("#doel-sheet")?.addEventListener?.("dac-accu-doel", (event) => this.kiesDoel_(event.detail));
    for (const select of this.$$("[data-car-select]")) {
      select.addEventListener("change", () =>
        this.chooseCar_(Number(select.dataset.carSelect), select.value)
      );
    }
    for (const keuze of this.$$("[data-target-select]")) {
      keuze.addEventListener("change", () =>
        this.saveTarget_(Number(keuze.dataset.targetSelect), keuze.value));
    }
    for (const button of this.$$("[data-soc-save]")) {
      button.addEventListener("click", () => this.saveSoc_(Number(button.dataset.socSave)));
    }
    for (const field of this.$$("[data-soc-input]")) {
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter") this.saveSoc_(Number(field.dataset.socInput));
        // Escape: niets doorgeven en weer de stand van de coach tonen.
        if (event.key === "Escape") {
          delete field.dataset.bewerkt;
          field.value = field.dataset.stand ?? "";
        }
      });
      // Wat de bewoner zelf intypt blijft staan tot hij het doorgeeft.
      field.addEventListener("input", () => { field.dataset.bewerkt = "1"; });
    }
    for (const select of this.$$("[data-program-select]")) {
      select.addEventListener("change", () =>
        this.chooseProgramOnCard_(Number(select.dataset.programSelect), select.value)
      );
    }
    for (const button of this.$$("[data-plan-toggle]")) {
      button.addEventListener("click", () =>
        this.toggleSchedule_(Number(button.dataset.planToggle))
      );
    }
    for (const button of this.$$("[data-plan-link]")) {
      button.addEventListener("click", () => this.openSchedule_(Number(button.dataset.planLink)));
    }
    for (const button of this.$$("[data-ahead]")) {
      button.addEventListener("click", () => this.openAhead_(Number(button.dataset.ahead)));
    }
    for (const button of this.$$("[data-release]")) {
      button.addEventListener("click", () => this.toggleReady_(Number(button.dataset.release)));
    }
    for (const button of this.$$("[data-release-now]")) {
      button.addEventListener("click", () => this.toggleReady_(Number(button.dataset.releaseNow), true));
    }
    for (const button of this.$$("[data-manual]")) {
      button.addEventListener("click", () => this.openManual_(Number(button.dataset.manual)));
    }
    for (const button of this.$$("[data-settings]")) {
      button.addEventListener("click", () => this.openSchedule_(Number(button.dataset.settings)));
    }
    for (const tab of this.$$("[data-tab]")) {
      tab.addEventListener("click", () => this.selectSteer_(Number(tab.dataset.tab)));
      tab.addEventListener("keydown", (event) => this.stepSteer_(event, Number(tab.dataset.tab)));
    }
  }

  /**
   * De aanschafprijs van een thuisbatterij voor Terugverdiend (v0.148.0), of null.
   * De installateur ziet hem altijd; de bewoner alleen met het vinkje bij
   * Installatie. De prijs is die van de afschrijving (`wear_price`).
   */
  aanschaf_(device) {
    const eigen = (this.settings_?.devices ?? []).find((d) => d.id === device.id);
    if (eigen?.type !== "thuisbatterij") return null;
    const mag = this.hass?.user?.is_admin !== false || Boolean(this.settings_?.installation?.payback_resident);
    return mag ? eigen.battery?.wear_price ?? null : null;
  }

  fillSteerable_(list) {
    this.steerDevices_ = list;
    this.lastDevices_ = list;
    const ready = new Set(this.settings_?.ready_devices ?? []);

    list.forEach((device, slot) => {
      const copy = releaseCopy(device);
      const on = ready.has(device.id);

      // Names and readings are the customer's own, so they go in as text.
      this.$(`[data-name="${slot}"]`).textContent = this.labelFor_(device);
      this.$(`[data-now="${slot}"]`).textContent = powerText(device.watts);

      // Een thuisbatterij krijgt er de regels van de coach bij: de stand, de
      // opdracht, en wat hij opleverde. Een laadpaal wat er deze beurt in ging.
      const details = [
        ...(device.details ?? []),
        ...batteryRows(this.coach_?.[device.id], { aanschaf: this.aanschaf_(device) }),
        ...aircoRegels(this.coach_?.[device.id]),
        ...laadbeurtRegels(this.feed_, device, this.settings_, this.coach_?.[device.id]),
      ];
      const rows = this.$(`[data-rows="${slot}"]`);
      rows.replaceChildren(
        ...details.map((row) => {
          const line = document.createElement("div");
          const key = document.createElement("span");
          key.className = "k";
          key.textContent = row.label;
          const value = document.createElement("span");
          value.className = "v";
          value.textContent = metHoofdletter(row.text);
          line.append(key, value);
          // Terugverdiend (v0.148.0) krijgt er een balk onder: hoe ver het al is.
          if (Number.isFinite(row.deel)) {
            const blok = document.createElement("div");
            blok.className = "met-balk";
            const balk = document.createElement("span");
            balk.className = "balk";
            const vol = document.createElement("span");
            vol.style.width = `${Math.round(row.deel * 1000) / 10}%`;
            balk.append(vol);
            blok.append(line, balk);
            return blok;
          }
          return line;
        })
      );

      this.paintCoach_(slot, device);

      // Welke auto er hangt. De coach rekent met de accu en het aantal fasen
      // van die auto, en een gast staat er altijd bij zonder instellen.
      const cars = carsFor(device);
      const pick = this.$(`[data-car-pick="${slot}"]`);
      pick.hidden = cars.length < 2;

      // Met één auto is er niets te kiezen, maar zijn naam hoort er wel te
      // staan. Zonder dit was een naam die je invulde nergens meer te zien: de
      // kop toont de laadpaal en de keuzelijst is dan verborgen. De eigenaar op
      // 30-08-2026, die precies daarover viel.
      const enige = this.$(`[data-car-one="${slot}"]`);
      const alleen = cars.length === 1 ? (cars[0].name ?? "").trim() : "";
      enige.hidden = !alleen;
      enige.textContent = alleen;
      if (!pick.hidden) {
        const select = this.$(`[data-car-select="${slot}"]`);
        const chosen = this.activeCar_(device.id);
        const key = cars.map((car) => `${car.id}:${car.name}`).join("|");
        if (select.dataset.key !== key) {
          select.dataset.key = key;
          select.replaceChildren(
            ...cars.map((car) => {
              const option = document.createElement("option");
              option.value = car.id;
              option.textContent = car.name?.trim() || (car.guest ? t("Gast") : t("Naamloze auto"));
              return option;
            })
          );
        }
        select.value = chosen ?? cars[0]?.id ?? "";
      }

      // Hoe vol die auto is. Alleen vragen waar de auto het nu zelf niet
      // vertelt, ook als hij een sensor heeft die zwijgt (v0.116.2), waar de
      // capaciteit bekend is (anders zegt een percentage niets) en terwijl er
      // werkelijk een kabel in zit. Zie `vraagAccustand`.
      const socPick = this.$(`[data-soc-pick="${slot}"]`);
      const gekozen = cars.find((car) => car.id === (this.activeCar_(device.id) ?? cars[0]?.id));
      const oordeel = this.coach_?.[device.id];
      const hangt = Boolean(oordeel) && oordeel.rule !== "disconnected" && oordeel.rule !== "offline";
      // Gevraagd vanuit een melding (v0.232.0): het veld blijft staan tot het doorgegeven is.
      socPick.hidden = !(this.socVraag_ === device.id || (hangt && vraagAccustand(gekozen, this.feed_, device)));
      if (!socPick.hidden) {
        const opgave = (this.settings_?.car_soc ?? []).find((row) => row?.device === device.id);
        const field = this.$(`[data-soc-input="${slot}"]`);
        // Sinds v0.98.0 de stand van nu en niet de opgave van toen: het veld loopt
        // elke ronde mee (`socVeld`). Niet overschrijven terwijl iemand typt, en
        // ook niet als hij iets anders invulde en nog niet doorgaf.
        const stand = socVeld(opgave, oordeel?.soc_now);
        if (this.shadowRoot?.activeElement !== field && field.dataset.bewerkt !== "1"
            && field.dataset.stand !== stand) {
          field.dataset.stand = stand;
          field.value = stand;
        }
        // Wat de coach van die opgave maakt (v0.89.0). De bewoner van de eerste
        // woning: "na de laatste opgave is er nog X kWh geladen; de coach
        // verwacht dat de auto nu Y% vol is." De kWh is terug te rekenen uit
        // de twee procenten en de accu; de coach telt zelf met de paal.
        const nu = Number(oordeel?.soc_now);
        const cap = Number(gekozen.capacity_kwh);
        const opgegeven = Number(opgave?.percent);
        const erbij = Number.isFinite(nu) && Number.isFinite(opgegeven) ? (nu - opgegeven) / 100 * cap : NaN;
        // Een auto met een sensor die zwijgt (v0.116.2). Zag de coach eerder in
        // deze beurt een stand, dan rekent hij daarmee verder (`_onthouden_soc`)
        // en staat dat erbij; anders wacht hij net als bij een auto zonder sensor.
        const stil = gekozen.soc_entity ? t("De auto geeft zijn accustand nu niet door. ") : "";
        this.$(`[data-soc-hint="${slot}"]`).textContent = !opgave && stil && oordeel?.soc_estimated
          && Number.isFinite(nu)
          ? stil + t("De coach rekent met wat hij het laatst zei, nu ongeveer {pct}%. Klopt dat niet, vul het in en druk op Doorgeven.", { pct: Math.round(nu) })
          : opgave
          ? `${Number.isFinite(erbij) && erbij >= 0.05
            ? t("Dit loopt mee met wat de paal erin doet: sinds je {pct}% doorgaf is er {kwh} kWh geladen.", { pct: Math.round(opgegeven), kwh: getal(erbij, 1) })
            : t("Dit loopt mee met wat de paal erin doet.")} `
            + t("Zegt de auto iets anders, vul dat in en druk op Doorgeven.")
          : stil + (oordeel?.needs_soc
            ? t("Hier wacht de coach op. Zonder dit gaat hij uit van een lege accu.")
            : t("Geef dit door, dan kan de coach het gunstigste moment kiezen."));
      }

      // Tot hoeveel procent: bij elke auto van het huis die er hangt. Een gast
      // heeft geen accu die de coach kent, dus daar valt niets te kiezen.
      const doelPick = this.$(`[data-target-pick="${slot}"]`);
      doelPick.hidden = !(hangt && gekozen && !gekozen.guest && oordeel?.target_percent !== undefined);
      if (!doelPick.hidden) {
        const keuze = this.$(`[data-target-select="${slot}"]`);
        const profiel = Math.round(Number(gekozen.target_percent) || 100);
        // De keuzelijst is de algemene limiet; geldt er een planning, dan staat
        // haar limiet eronder (v0.96.0). De bewoner van de eerste woning: "de
        // algemene 90 geldt voor snelladen, continu en zon; stel je een planning
        // in, dan is de laadlimiet van de planning leidend."
        const algemeen = oordeel.target_general ?? oordeel.target_percent;
        const nu = oordeel.target_session ? String(Math.round(algemeen)) : "";
        const doelHint = this.$(`[data-target-hint="${slot}"]`);
        if (doelHint) {
          const doelPct = Math.round(oordeel.target_plan);
          doelHint.textContent = !Number.isFinite(oordeel.target_plan)
            ? ""
            : oordeel.target_day
              ? t("Deze beurt laadt tot {pct}%, volgens je planning van {dag}. Wat je hier kiest geldt voor Snel, Continu en Zon, en voor een planning zonder eigen limiet.", { pct: doelPct, dag: oordeel.target_day })
              : t("Deze beurt laadt tot {pct}%, volgens je planning. Wat je hier kiest geldt voor Snel, Continu en Zon, en voor een planning zonder eigen limiet.", { pct: doelPct });
          doelHint.hidden = !doelHint.textContent;
        }
        const opties = [["", t("Zoals het autoprofiel ({pct}%)", { pct: profiel })],
          ...[50, 60, 70, 80, 90, 100].map((p) => [String(p), `${p}%`])];
        if (keuze.dataset.opties !== JSON.stringify(opties)) {
          keuze.dataset.opties = JSON.stringify(opties);
          keuze.replaceChildren(...opties.map(([waarde, tekst]) => {
            const optie = document.createElement("option");
            optie.value = waarde;
            optie.textContent = tekst;
            return optie;
          }));
        }
        if (this.shadowRoot?.activeElement !== keuze) keuze.value = nu;
      }

      this.paintProgramPick_(slot, device);
      this.fillSchedule_(slot, device);

      // Only where somebody has to say so. A charger is released by plugging
      // the cable in, and asking again on the dashboard added a step without
      // adding a decision.
      const asks = needsRelease(device);
      // Na de klaar-tijd van vandaag schuift het schema een dag op. Dan twee
      // knoppen: op het goedkoopste moment van morgen, of nu. De eigenaar op
      // 13-09-2026, na een vrijgave om 16:33 bij klaar om 16:30.
      const besluit = this.coach_?.[device.id];
      const gemist = asks && Boolean(besluit?.missed) && !besluit?.running;
      const later = besluit?.later || t("morgen");
      const nu = on && (this.settings_?.ready_now ?? []).includes(device.id);
      const button = this.$(`[data-release="${slot}"]`);
      button.hidden = !asks;
      button.setAttribute("aria-pressed", String(on));
      this.$(`[data-mark="${slot}"]`).innerHTML = on ? icons.check : "";
      this.$(`[data-release-text="${slot}"]`).textContent = on
        ? nu ? t("Vrijgegeven, start nu") : gemist ? t("Vrijgegeven, start {later}", { later }) : t("Vrijgegeven")
        : gemist ? t("{knop}, {later} starten", { knop: copy.short, later }) : copy.label;
      this.$(`[data-release-now="${slot}"]`).hidden = !gemist || nu;
      this.$(`[data-release-now-text="${slot}"]`).textContent = on
        ? t("Toch nu starten")
        : t("{knop}, nu starten", { knop: copy.short });
      this.$(`[data-hint="${slot}"]`).textContent = !asks || on
        ? ""
        : gemist
          ? t("{klok} is vandaag voorbij. Kies of hij {later} op het goedkoopste moment start, of nu meteen.", { klok: String(besluit.missed).slice(11, 16), later })
          : copy.hint;

      // Only where there is something to send to: a brand that takes commands,
      // and the Home Assistant device to send them to.
      this.$(`[data-manual="${slot}"]`).hidden = !canCommand(device);

      const name = this.$(`[data-tab-name="${slot}"]`);
      if (name) {
        name.textContent = this.labelFor_(device);
        // De hele naam, voor als hij in de knop wordt afgekapt (v0.206.0).
        const knop = name.parentElement;
        if (knop) knop.title = name.textContent;
        // Groen is vrijgegeven, of aan het draaien. Alleen vrijgegeven was te
        // weinig: de eigenaar op 26-09-2026 zag de vaatwasser draaien met een
        // grijs bolletje, want thuis was hij met de hand gestart en de
        // vrijgave stond uit.
        const draait = asks && Boolean(besluit?.running);
        // En elk apparaat dat aan staat, gemeten aan zijn vermogen: dezelfde
        // grens als "Doet nu" op de kaart (`ACTIVE_WATTS`). De eigenaar op
        // 28-09-2026: "bolletje van de batterij is niet groen. Als die laadt of
        // ontlaadt moet hij groen zijn. Staat hij echt niks te doen dan moet hij
        // uit zijn." En: "laadpaal moet ook groen worden. Eigenlijk elk apparaat
        // als die aan staat."
        const accu = device.type === "thuisbatterij";
        const w = accu ? device.batteryWatts : device.watts;
        const aan = Number.isFinite(w) && Math.abs(w) > ACTIVE_WATTS;
        const doet = !aan
          ? ""
          : accu
            ? (w > 0 ? t("laadt") : t("ontlaadt"))
            : device.type === "laadpaal"
              ? t("laadt")
              : device.type === "boiler"
                ? t("verwarmt")
                : asks
                  ? t("draait")
                  : t("aan");
        this.$(`[data-tab-dot="${slot}"]`).classList.toggle("on", (asks && (on || draait)) || aan);
        // Een woord tussen haakjes achter de naam, voor een schermlezer.
        const staat = doet || (draait ? t("draait") : asks && on ? t("vrijgegeven") : "");
        this.$(`[data-tab-state="${slot}"]`).textContent = staat ? ` (${staat})` : "";
      }
    });

    this.paintSteerChoice_();
    this.toonNu_();
  }

  /**
   * Vanuit een melding (v0.232.0): de kaart van dit apparaat kiezen en in beeld brengen, en bij de vraag naar de
   * accustand (`auto` niet null) het veld openen met de cursor erin. Zijn de apparaten er nog niet, dan zodra ze er
   * zijn (`fillSteerable_`). De eigenaar op 16-11-2026: "als ik de melding krijg van de coach van zet je percentage
   * van je auto in de coach dat wil ik ook kunnen doen".
   */
  toonApparaat(id, auto = null) {
    this.teTonen_ = { id, auto };
    this.toonNu_();
  }

  toonNu_() {
    const doel = this.teTonen_;
    const slot = (this.steerDevices_ ?? []).findIndex((device) => device.id === doel?.id);
    if (!doel || slot < 0 || !this.rendered_) return;
    this.teTonen_ = null;
    this.steerActive_ = doel.id;
    this.paintSteerChoice_();
    const kaart = this.$(`#steer-panel-${slot}`);
    kaart?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    kaart?.classList.add("uitgelicht");
    setTimeout(() => kaart?.classList.remove("uitgelicht"), 2500);
    if (doel.auto != null) {
      this.socVraag_ = doel.id;
      const pick = this.$(`[data-soc-pick="${slot}"]`);
      if (pick) pick.hidden = false;
      const veld = this.$(`[data-soc-input="${slot}"]`);
      veld?.focus?.();
      veld?.select?.();
    }
  }

  /**
   * Het kopje Schema op de kaart.
   *
   * Sinds 27-08-2026 staat het schema van een apparaat bij het apparaat zelf en
   * niet meer in Strategie. Op de kaart staat wat je vaak gebruikt: de schuif
   * die het schema in zijn geheel aan en uit zet, en wie er voorgaat als niet
   * alles tegelijk past. De tijden en het per-dag-werk staan achter de knop, in
   * een pop-up, want die stel je één keer in en kijk je daarna zelden meer aan.
   *
   * Het schuifje is geen nieuw begrip: elk schema had al een `enabled`, en met
   * dat vinkje uit slaat `_days` in coach.py het schema over, waarna in
   * planner.py de hele klaar-tijdtak vervalt en de coach puur naar het
   * gunstigste moment kijkt. Dat staat er ook zo als hij uit staat, want anders
   * leest een uitgezet schema als een coach die niets doet.
   */
  fillSchedule_(slot, device) {
    const blok = this.$(`[data-plan="${slot}"]`);
    if (!blok) return;

    // Alleen waar een schema ergens op slaat: een apparaat dat de coach mag
    // aansturen én dat de planner kan inplannen. Een boiler is wel stuurbaar
    // maar heeft geen klaar-tijd om van terug te rekenen, en een schuif die
    // nergens op aangrijpt is erger dan geen schuif.
    blok.hidden = !canHaveDeadline(device);
    const instellen = this.$(`[data-settings="${slot}"]`);
    if (instellen) instellen.hidden = !blok.hidden || !heeftVoorkeuren(device);
    if (blok.hidden) return;

    const plan = planFor(this.settings_, device.id);
    this.$(`[data-plan-toggle="${slot}"]`).setAttribute(
      "aria-checked",
      String(Boolean(plan.enabled))
    );
    this.$(`[data-plan-note="${slot}"]`).textContent = planSummary(plan, this.coach_?.[device.id]?.mode ?? "", device.type);

  }

  /** De schuif om: het hele schema aan of uit. */
  toggleSchedule_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device) return;
    const schuif = this.$(`[data-plan-toggle="${slot}"]`);
    const nieuw = schuif.getAttribute("aria-checked") !== "true";
    // Meteen omzetten, want de bevestiging komt pas terug als de server het
    // opgeschreven heeft, en een schakelaar die een halve seconde blijft hangen
    // leest als een schakelaar die het niet deed.
    schuif.setAttribute("aria-checked", String(nieuw));

    // Aanzetten terwijl er niets ingevuld staat, laat de coach achter met een
    // regel waar hij niets mee kan: zonder enkele grens is later altijd
    // goedkoper en begint hij nooit. Dan hoort er één tijd bij als vertrekpunt.
    // Kwam mee uit Strategie toen het schema op 27-08-2026 naar de kaart ging.
    const plan = planFor(this.settings_, device.id);
    const patch = { enabled: nieuw };
    if (nieuw && !planTimes(plan).length && !plan.per_day) {
      patch.window = { ...plan.window, done_by: "07:00" };
    }
    this.saveSchedule_(device, patch);
  }

  async saveSchedule_(device, patch) {
    if (!this.hass) return;
    try {
      const settings = await this.hass.callWS({
        type: "domotiapp_coach/device/schedule",
        device_id: device.id,
        ...patch,
      });
      this.fire("dac-settings-saved", { settings });
    } catch (error) {
      console.warn("[COACH] kon het schema niet opslaan", error);
      // Terugdraaien wat er op het scherm al omging, anders staat er iets dat
      // nergens is opgeschreven.
      this.fillSteerable_(this.steerDevices_ ?? []);
    }
  }

  /**
   * De pop-up met de tijdlijn tot de auto vol moet zijn.
   *
   * Alles wat erin staat komt uit het besluit van de coach zelf, dus hier wordt
   * niets uitgerekend. Zie `plan-ahead-sheet.js` voor waarom dat een eis is en
   * geen gemak.
   */
  openAhead_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device) return;
    this.aheadFor_ = device.id;
    this.$("#ahead-sheet").open(this.labelFor_(device), this.coach_?.[device.id]);
  }

  /** De pop-up met de tijden en het per-dag-werk. */
  openSchedule_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device) return;
    const sheet = this.$("#plan-sheet");
    sheet.hass = this.hass;
    sheet.settings = this.settings_;
    sheet.feed = this.feed_;
    sheet.open(device, this.labelFor_(device));
  }

  /** Show the chosen device, remembering it across the refresh. */
  paintSteerChoice_() {
    const list = this.steerDevices_ ?? [];
    if (!list.length) return;

    let index = list.findIndex((device) => device.id === this.steerActive_);
    if (index < 0) index = 0;
    this.steerActive_ = list[index].id;

    list.forEach((_, slot) => {
      const chosen = slot === index;
      this.$(`[data-slot="${slot}"]`).hidden = !chosen;
      const tab = this.$(`[data-tab="${slot}"]`);
      if (tab) {
        tab.setAttribute("aria-selected", String(chosen));
        tab.tabIndex = chosen ? 0 : -1;
      }
    });
  }

  selectSteer_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device) return;
    this.steerActive_ = device.id;
    this.paintSteerChoice_();
  }

  /** Arrow keys walk the row, the way a tablist is expected to behave. */
  stepSteer_(event, slot) {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();

    const count = this.steerDevices_?.length ?? 0;
    const next =
      step === -Infinity ? 0 : step === Infinity ? count - 1 : (slot + step + count) % count;
    this.selectSteer_(next);
    this.$(`[data-tab="${next}"]`)?.focus();
  }

  /**
   * Release a device, or take that back.
   *
   * Written through its own websocket command, which is the one thing here a
   * customer may change without being an administrator.
   */
  async toggleReady_(slot, now = false) {
    const device = this.steerDevices_?.[slot];
    if (!device || !this.hass) return;

    const vorig = {
      ready_devices: this.settings_?.ready_devices ?? [],
      ready_now: this.settings_?.ready_now ?? [],
    };
    const ready = new Set(vorig.ready_devices);
    const snel = new Set(vorig.ready_now);
    // "Nu starten" zet alleen aan. De gewone knop wisselt, en is daarmee
    // altijd zonder "nu": uit, of vrijgegeven voor het goedkoopste moment.
    const next = now ? true : !ready.has(device.id);

    // Shown straight away rather than after the round trip: a button that waits
    // for the server before it moves reads as a button that did not work.
    if (next) ready.add(device.id);
    else ready.delete(device.id);
    if (now) snel.add(device.id);
    else snel.delete(device.id);
    this.settings_ = { ...this.settings_, ready_devices: [...ready], ready_now: [...snel] };
    this.fillSteerable_(this.steerDevices_);

    try {
      await this.hass.callWS({
        type: "domotiapp_coach/device/ready",
        device_id: device.id,
        ready: next,
        now,
      });
    } catch (error) {
      console.warn("[COACH] kon de vrijgave niet opslaan", error);
      // Put it back: pretending it worked would have the customer believe the
      // machine is released when it is not.
      this.settings_ = { ...this.settings_, ...vorig };
      this.fillSteerable_(this.steerDevices_);
    }
  }

  /**
   * Manual control: the same commands the coach will use, with a person on the
   * button.
   *
   * It lives behind a press rather than on the card, because these are the only
   * controls in the panel that change something in the house -- and a row of
   * them under a live reading is a row you hit while scrolling.
   */
  openManual_(slot) {
    const device = this.steerDevices_?.[slot];
    if (!device || !canCommand(device)) return;

    this.manualDevice_ = device;
    // Met een lezer erbij, want hervatten schrijft de maximale limiet van de
    // lader zelf terug en dat getal staat in een sensor.
    this.manualActions_ = deviceCommands(device, (entityId) => {
      const value = Number(this.feed_?.get(entityId)?.state);
      return Number.isFinite(value) && value > 0 ? value : undefined;
    });

    this.$("#manual-title").textContent = this.labelFor_(device);
    this.$("#manual-sub").textContent =
      t("Deze opdrachten gaan rechtstreeks naar het apparaat, langs de coach om. Pauzeren blijft staan tot je hervat, maar stuurt de coach wel, dus die kan het binnen een minuut weer overnemen.");
    this.setManualStatus_("", "");
    this.paintProgramPicker_(device);

    // Labels and hints are the panel's own text, not the customer's, so they go
    // in as markup along with their icons.
    this.$("#manual-grid").innerHTML = this.manualActions_
      .map(
        (action, index) => `
        <button class="cmd${action.care ? " care" : ""}" type="button" data-cmd="${index}">
          ${icons[action.icon] ?? ""}<span>${action.label}</span>
        </button>
        ${action.note ? `<p class="cmd-note">${action.note}</p>` : ""}`
      )
      .join("");

    for (const button of this.$$("#manual-grid .cmd")) {
      button.addEventListener("click", () =>
        this.sendCommand_(this.manualActions_[Number(button.dataset.cmd)])
      );
    }

    const sheet = this.$("#manual");
    openSheet(sheet);
    sheet.focus();
  }

  /**
   * The program dropdown, when the appliance has one that can be written to.
   *
   * The options are the machine's own -- read off the entity rather than out of
   * the panel's table, because what a particular dishwasher offers is a fact
   * about that dishwasher. The table only supplies the names, and anything not
   * in it keeps the wording the appliance used.
   */
  paintProgramPicker_(device) {
    const holder = this.$("#manual-pick");
    const select = this.$("#manual-program");
    const chooser = programChooser(device);

    holder.hidden = !chooser;
    if (!chooser) return;

    const state = this.feed_?.get(chooser.entityId);
    const options = programChoices(state);
    this.programEntity_ = chooser.entityId;

    select.replaceChildren(
      ...options.map((value) => {
        const option = document.createElement("option");
        option.value = value;
        // Names come from the appliance, so they go in as text.
        option.textContent = valueLabel(DISHWASHER_PROGRAM_VALUES, value) ?? value;
        option.selected = value === state?.state;
        return option;
      })
    );

    select.disabled = !options.length;
    this.$("#manual-program-note").textContent = options.length
      ? t("Kiezen zet het programma klaar; starten doe je met de knop eronder.")
      : t("Deze entiteit geeft geen keuzes terug, dus er valt hier niets te kiezen.");
  }

  /** Put the chosen program on the machine. */
  async chooseProgram_(value) {
    if (!this.programEntity_ || !this.hass || this.sending_) return;

    this.sending_ = true;
    this.setManualButtons_(true);
    this.setManualStatus_(t("Programma instellen…"), "");

    const [domain] = this.programEntity_.split(".");
    try {
      await this.hass.callService(domain, "select_option", {
        entity_id: this.programEntity_,
        option: value,
      });
      this.setManualStatus_(t("Programma ingesteld."), "good");
    } catch (error) {
      console.warn("[COACH] programma instellen mislukt", error);
      this.setManualStatus_(
        t("Het programma instellen is niet gelukt: {fout}.", { fout: error?.message || t("het apparaat gaf geen antwoord") }),
        "bad"
      );
      // Back to what the machine actually has, so the dropdown never shows a
      // program that was never set.
      this.paintProgramPicker_(this.manualDevice_);
    } finally {
      this.sending_ = false;
      this.setManualButtons_(false);
    }
  }

  /**
   * Send one command, and say what came of it.
   *
   * Nothing is assumed to have worked: the charger is the only one who knows,
   * and a failed call has to read as failed rather than as silence.
   */
  async sendCommand_(action) {
    const device = this.manualDevice_;
    if (!action || !device || !this.hass || this.sending_) return;

    const { domain, service, data } = action.call;

    this.sending_ = true;
    this.setManualButtons_(true);
    this.setManualStatus_(`${action.label}…`, "");

    try {
      await this.hass.callService(domain, service, data);
      this.setManualStatus_(t("{opdracht} verstuurd.", { opdracht: action.label }), "good");
    } catch (error) {
      console.warn("[COACH] opdracht mislukt", error);
      this.setManualStatus_(
        t("{opdracht} is niet gelukt: {fout}.", { opdracht: action.label, fout: error?.message || t("het apparaat gaf geen antwoord") }),
        "bad"
      );
    } finally {
      this.sending_ = false;
      this.setManualButtons_(false);
    }
  }

  setManualStatus_(text, tone) {
    const line = this.$("#manual-status");
    line.textContent = text;
    line.className = `sheet-status${tone ? ` ${tone}` : ""}`;
  }

  /** One command at a time -- two in flight would race in the charger. */
  setManualButtons_(busy) {
    for (const button of this.$$("#manual-grid .cmd")) button.disabled = busy;
    const select = this.$("#manual-program");
    if (!this.$("#manual-pick").hidden) select.disabled = busy || !select.options.length;
  }

  /** Supporting line for a tile, or an honest blank when there is no reading. */
  sub_(value, describe) {
    if (value === null || !Number.isFinite(value)) return t("Geen meetwaarde");
    return describe(value);
  }

  updateCoach_(advice) {
    const coach = this.$("#coach");
    coach.style.setProperty("--coach-tone", advice.tone);
    this.$("#coach-tag").textContent = advice.tag;
    this.$("#coach-title").textContent = advice.title;
    this.$("#coach-body").textContent = advice.body;
  }
}

define("dac-view-overview", DacViewOverview);
