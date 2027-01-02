/**
 * Proeven op het vermogensdeel van het rapport.
 *
 * Waarom dit bestand bestaat: bij de eerste woning met een P1 die met een teken
 * meet viel het net helemaal uit het rapport. `vermogenBronnen_` kende alleen de
 * gesplitste meter, en bij een meter met een teken zijn `grid_import` en
 * `grid_export` leeg, dus vielen beide regels weg zonder dat er iets voor
 * terugkwam. Zon en de apparaten stonden er wel, en daardoor zag het rapport er
 * compleet uit terwijl de belangrijkste regel ontbrak.
 *
 * Draaien: node tests/test_rapport.mjs
 */

import assert from "node:assert/strict";

// --- het paneel draait in een browser, dus die kant wordt hier nagemaakt -----
// Alleen wat er bij het inlezen van de module echt aangeraakt wordt. De
// elementen zelf worden nooit aangemaakt: de proeven pakken de prototype en
// zetten er de velden op die de methode leest.
const geregistreerd = new Map();
globalThis.HTMLElement = class {};
globalThis.customElements = {
  get: (naam) => geregistreerd.get(naam),
  define: (naam, klasse) => geregistreerd.set(naam, klasse),
};
globalThis.CSSStyleSheet = class {
  replaceSync() {}
};
globalThis.document = {
  createElement: () => ({ style: {}, append() {}, setAttribute() {} }),
  createTextNode: () => ({}),
};

await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
const Historie = geregistreerd.get("dac-view-history");
assert.ok(Historie, "de historieweergave hoort zich te registreren");

// --- gereedschap ------------------------------------------------------------

/** Kwartieren voor één sensor, vanaf middernacht vandaag. */
function kwartieren(waarden) {
  const nul = new Date();
  nul.setHours(0, 0, 0, 0);
  return waarden.map((v, i) => ({
    start: Math.round(nul.getTime() / 1000) + i * 900,
    laagste: v.laag,
    piek: v.piek,
    gemiddeld: v.gem,
    seconden: 900,
  }));
}

/** Een historieweergave zonder browser eromheen. */
function weergave(sources, opslag) {
  const el = Object.create(Historie.prototype);
  el.period_ = "day";
  el.offset_ = 0;
  el.korrel_ = "quarter";
  el.settings_ = { sources, devices: [], installation: {} };
  el.hass_ = {
    callWS: async ({ entity_ids }) =>
      Object.fromEntries(
        entity_ids.filter((id) => opslag[id]).map((id) => [id, opslag[id]])
      ),
  };
  return el;
}

const proeven = [];
const proef = (naam, fn) => proeven.push([naam, fn]);

// --- de gesplitste meter: serieel uitgelezen, twee aparte meters -------------

proef("twee losse meters geven twee regels, allebei positief", async () => {
  const el = weergave(
    {
      grid_mode: "split",
      grid_import: "sensor.afname",
      grid_export: "sensor.teruglevering",
      solar: "sensor.zon",
    },
    {
      "sensor.afname": kwartieren([{ laag: 0, piek: 1120, gem: 587 }]),
      "sensor.teruglevering": kwartieren([{ laag: 0, piek: 2377, gem: 213 }]),
      "sensor.zon": kwartieren([{ laag: 484, piek: 5511, gem: 1246 }]),
    }
  );

  const namen = el.vermogenBronnen_().map((r) => r.label);
  assert.deepEqual(namen, ["Van het net", "Naar het net", "Zon"]);

  const { samenvatting, detail } = await el.vermogen_();
  assert.deepEqual(
    samenvatting.rijen.map((r) => r[0]),
    ["Van het net", "Naar het net", "Zon"]
  );
  assert.deepEqual(
    detail.tabellen.map((t) => t.naam),
    ["Van het net", "Naar het net", "Zon"]
  );
  // Bij twee meters zegt de naam al welke kant het op gaat, dus de zin over het
  // teken hoort er niet bij te staan.
  assert.ok(!detail.uitleg.includes("een plus wat er van het net kwam"));
});

// --- de meter met een teken: een P1 die negatief en positief meet ------------

proef("een meter met een teken geeft een regel die het net heet", async () => {
  const el = weergave(
    {
      grid_mode: "signed",
      grid_import: "",
      grid_export: "",
      grid_signed: "sensor.p1",
      grid_signed_invert: false,
      solar: "sensor.zon",
    },
    {
      "sensor.p1": kwartieren([{ laag: -6891, piek: 874, gem: -3531 }]),
      "sensor.zon": kwartieren([{ laag: 1162, piek: 7297, gem: 6320 }]),
    }
  );

  const bronnen = el.vermogenBronnen_();
  assert.deepEqual(
    bronnen.map((r) => [r.label, r.entity]),
    [
      ["Het net", "sensor.p1"],
      ["Zon", "sensor.zon"],
    ]
  );

  const { samenvatting, detail } = await el.vermogen_();
  assert.deepEqual(
    detail.tabellen.map((t) => t.naam),
    ["Het net", "Zon"]
  );
  // Het teken blijft staan: dit is afname en teruglevering in een regel.
  const rij = detail.tabellen[0].rijen[0];
  assert.equal(rij[1], "-6,89 kW", "het laagste is de zwaarste teruglevering");
  assert.equal(rij[3], "874 W", "de piek is de zwaarste afname");
  assert.equal(samenvatting.rijen[0][1], "-6,89 kW");
  assert.ok(
    detail.uitleg.includes("een plus wat er van het net kwam"),
    "bij een regel hoort erbij te staan wat het teken betekent"
  );
});

proef("het net verdwijnt niet meer als import en export leeg zijn", async () => {
  const el = weergave(
    { grid_mode: "signed", grid_signed: "sensor.p1", solar: "" },
    { "sensor.p1": kwartieren([{ laag: -100, piek: 900, gem: 400 }]) }
  );
  const { detail } = await el.vermogen_();
  assert.equal(detail.tabellen.length, 1);
  assert.equal(detail.tabellen[0].naam, "Het net");
});

proef("een meter die andersom telt wordt rechtgezet", async () => {
  const el = weergave(
    { grid_mode: "signed", grid_signed: "sensor.p1", grid_signed_invert: true },
    { "sensor.p1": kwartieren([{ laag: -874, piek: 6891, gem: 3531 }]) }
  );

  const { samenvatting, detail } = await el.vermogen_();
  const rij = detail.tabellen[0].rijen[0];
  // Omdraaien wisselt het laagste en de piek van plek: het laagste van min
  // wordt de hoogste van plus.
  assert.equal(rij[1], "-6,89 kW");
  assert.equal(rij[2], "-3,53 kW");
  assert.equal(rij[3], "874 W");
  assert.equal(samenvatting.rijen[0][3], "874 W");
});

proef("zonder vinkje blijft de meter zoals hij gemeten heeft", async () => {
  const el = weergave(
    { grid_mode: "signed", grid_signed: "sensor.p1", grid_signed_invert: false },
    { "sensor.p1": kwartieren([{ laag: -874, piek: 6891, gem: 3531 }]) }
  );
  const { detail } = await el.vermogen_();
  assert.equal(detail.tabellen[0].rijen[0][3], "6,89 kW");
});

// --- het teken op de fasekaart ----------------------------------------------

// --- de resterende tijd in uren (Home Connect Local, 23-09-2026) --------------

const { countdown } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");

proef("de resterende tijd telt in de eenheid van de sensor: uren, minuten, seconden", () => {
  // Thuis op 23-09-2026: 1,48333 h is 89 minuten. Zonder eenheid zijn het minuten.
  assert.equal(countdown("1.48333333333333", "h"), "nog 1 u 29 min");
  assert.equal(countdown("89", "min"), "nog 1 u 29 min");
  assert.equal(countdown("5340", "s"), "nog 1 u 29 min");
  assert.equal(countdown("89", undefined), "nog 1 u 29 min");
  assert.equal(countdown("0", "h"), "Klaar");
});

const { signedPower, zonderMinNul } = await import(
  "../custom_components/domotiapp_coach/frontend/src/format.js"
);

proef("een vermogen houdt zijn teken waar het de richting is", () => {
  assert.deepEqual(signedPower(485), { value: "485", unit: "W" });
  assert.deepEqual(signedPower(-339), { value: "-339", unit: "W" });
  assert.deepEqual(signedPower(-6891), { value: "-6,89", unit: "kW" });
  // Een min voor een nul leest als een fout terwijl er niets fout is.
  assert.deepEqual(signedPower(-0.4), { value: "0", unit: "W" });
  assert.deepEqual(signedPower(0), { value: "0", unit: "W" });
  assert.deepEqual(signedPower(null), { value: "—", unit: "" });
});

proef("een stroom van -0,017 A wordt 0,0 en niet -0,0", () => {
  assert.equal(zonderMinNul(-0.017, 1), 0);
  assert.equal(Object.is(zonderMinNul(-0.017, 1), -0), false);
  assert.equal(zonderMinNul(-0.096, 1), -0.1);
  assert.equal(zonderMinNul(2.123, 1), 2.1);
  assert.equal(zonderMinNul(-1.461, 1), -1.5);
});

// --- de grenssensor van de lastbewaker in het installatiescherm -------------
//
// De Easee Equalizer in de klantwoning meldt in een sensor hoeveel hij op dit
// moment vrijgeeft voor het laden. De coach vroeg daar de hele nacht van
// 30-08-2026 overheen en las uur na uur `limited_by_equalizer`, dus die sensor
// is nu in te vullen.

await import("../custom_components/domotiapp_coach/frontend/src/views/installation.js");
const Installatie = geregistreerd.get("dac-view-installation");
assert.ok(Installatie, "het installatiescherm hoort zich te registreren");
await import("../custom_components/domotiapp_coach/frontend/src/views/contract.js");
const Contract = geregistreerd.get("dac-view-contract");
assert.ok(Contract, "het contractscherm hoort zich te registreren (v0.114.0)");
const { heeftVoorkeuren, voorkeurHtml, vulVoorkeuren, voorkeurWijziging } = await import(
  "../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js"
);

/** De velden van Instellen als nepelementen, zodat `vulVoorkeuren` ze kan zetten. */
function nepVelden(html) {
  const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const els = [];
  for (const m of html.matchAll(/<(input|select|button)([^>]*)>/g)) {
    const attrs = Object.fromEntries([...m[2].matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const dataset = {};
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith("data-")) dataset[camel(k.slice(5))] = v;
    els.push({ tag: m[1], type: attrs.type ?? "", dataset, value: "", checked: false, attrs: {},
               setAttribute(n, v) { this.attrs[n] = v; } });
  }
  const rijen = [...html.matchAll(/data-vk-rij="([^"]+)"/g)].map(([, s]) => ({ sleutel: s, hidden: false }));
  return {
    els, rijen,
    veld: (attr, sleutel) => els.find((e) => e.dataset[camel(attr.slice(5))] === sleutel),
    querySelectorAll(kiezer) {
      const sleutel = camel(kiezer.match(/^\[data-([a-z-]+)\]$/)[1]);
      return els.filter((e) => sleutel in e.dataset);
    },
    querySelector(kiezer) {
      return rijen.find((r) => r.sleutel === kiezer.match(/data-vk-rij="([^"]+)"/)?.[1]) ?? null;
    },
  };
}

proef("het installatiescherm heeft een veld voor wat de lastbewaker vrijgeeft", () => {
  const html = Object.create(Installatie.prototype).render();
  assert.ok(
    html.includes('<dac-entity-picker id="balancer-limit">'),
    "er hoort een kiezer voor de grenssensor te staan"
  );
  assert.ok(
    html.includes('id="balancer-row"'),
    "en die hoort in een rij te zitten die te verbergen is"
  );
});

// De eigenaar op 29-09-2026: "Groepen met een eigen zekering moet even anders. Dat moet
// heten onderverdeelkast", met "een optie aanvinken: deze onderverdeelkast heeft een
// eigen kWh-meter, en dan pas de opties om L1/2/3 in te vullen", en daaronder een
// kopje Groepen met "hangt onder" en hetzelfde vinkje (v0.101.5).
proef("het installatiescherm heeft onderverdeelkasten en groepen, elk met een eigen knop", () => {
  const html = Object.create(Installatie.prototype).render();
  assert.ok(html.includes("Onderverdeelkasten") && html.includes('id="kasten"') && html.includes('id="kast-add"'));
  assert.ok(html.includes('id="circuits"') && html.includes('id="circuit-add"'), "en de groepen");
  assert.ok(!html.includes("Groepen met een eigen zekering"), "het oude kopje is weg");
});

proef("een kast en een groep: de sensoren per fase pas met een eigen kWh-meter", () => {
  const el = Object.create(Installatie.prototype);
  const kast = { id: "lounge", kind: "kast", name: "Lounge", fuse_amps: 20, phases: 3, parent: "", meter: false, sensors: {} };
  const paal = { id: "paal", kind: "groep", name: "Laadpaal", fuse_amps: 20, phases: 3, parent: "lounge", meter: false, sensors: {} };
  const accu = { id: "accu", kind: "groep", name: "Thuisbatterij", fuse_amps: 16, phases: 1, parent: "lounge", meter: true, sensors: {} };
  const alle = [kast, paal, accu];
  const kastHtml = el.circuitHtml_(kast, 0, alle);
  assert.ok(kastHtml.includes("Deze onderverdeelkast heeft een eigen kWh-meter"));
  assert.equal((kastHtml.match(/data-kind="current"/g) ?? []).length, 0, "zonder meter geen sensoren");
  assert.ok(!kastHtml.includes("Hangt onder"), "één kast hangt altijd onder de hoofdkast");
  assert.ok(kastHtml.includes("Onderverdeelkast verwijderen"));
  const paalHtml = el.circuitHtml_(paal, 1, alle);
  assert.ok(paalHtml.includes('<option value="lounge" selected>Lounge</option>'), "de groep hangt onder de lounge");
  assert.ok(paalHtml.includes(">Hoofdkast</option>") && paalHtml.includes("Deze groep heeft een eigen kWh-meter"));
  assert.ok(!paalHtml.includes('value="paal"'), "een groep hangt niet onder zichzelf");
  assert.equal((el.circuitHtml_(accu, 2, alle).match(/data-kind="current"/g) ?? []).length, 1, "met meter, één fase: één stroomsensor");
  assert.equal((el.circuitHtml_({ ...kast, meter: true }, 0, alle).match(/data-kind="current"/g) ?? []).length, 3);
});

proef("bestaande groepen worden ingedeeld: de lounge en de garage zijn kasten, een losse groep blijft een groep", async () => {
  const { kastenIndelen } = await import("../custom_components/domotiapp_coach/frontend/src/views/installation.js");
  const thuis = kastenIndelen([
    { id: "lounge", name: "Lounge", fuse_amps: 20, parent: "", sensors: {} },
    { id: "paal", name: "Laadpaal", fuse_amps: 20, parent: "lounge", sensors: {} },
  ]);
  assert.deepEqual(thuis.map((g) => [g.kind, g.meter]), [["kast", false], ["groep", false]]);
  const garage = kastenIndelen([{ id: "garage", name: "Garage", parent: "", sensors: { l1: { current: "sensor.g_l1" } } }]);
  assert.deepEqual([garage[0].kind, garage[0].meter], ["kast", true], "de garage met zijn meter");
  const los = kastenIndelen([{ id: "boiler", name: "Boiler", parent: "", sensors: {} }]);
  assert.equal(los[0].kind, "groep", "een groep in de hoofdkast zonder meter en zonder groepen eronder");
  const gekozen = kastenIndelen([{ id: "x", kind: "groep", meter: true, parent: "", sensors: {} }]);
  assert.deepEqual([gekozen[0].kind, gekozen[0].meter], ["groep", true], "wat al gekozen is blijft");
});

proef("opslaan zonder eigen kWh-meter stuurt geen sensoren mee, en laat het klad staan", () => {
  const el = Object.create(Installatie.prototype);
  const sensors = { l1: { current: "sensor.a" } };
  const draft = { installation: { circuits: [{ id: "g", meter: false, sensors }, { id: "h", meter: true, sensors }] }, contract: {} };
  const uit = el.payload_(draft);
  assert.deepEqual(uit.installation.circuits[0].sensors, {}, "zonder meter niets");
  assert.deepEqual(uit.installation.circuits[1].sensors, sensors, "met meter wel");
  assert.deepEqual(draft.installation.circuits[0].sensors, sensors, "het klad houdt ze, voor als het vinkje weer aan gaat");
});

proef("de rij hangt aan het vinkje van de lastbewaker", () => {
  const rij = { hidden: false, style: {} };
  const el = Object.create(Installatie.prototype);
  el.$ = (kiezer) => (kiezer === "#balancer-row" ? rij : null);

  el.draft_ = { installation: { load_balancer: false } };
  el.paintBalancer_();
  // `hidden` alleen is niet genoeg: dat attribuut verliest van elke `display`
  // die in de eigen stijlen staat, en `.row` heeft er een. Zie CLAUDE.md.
  assert.equal(rij.hidden, true);
  assert.equal(rij.style.display, "none");

  el.draft_ = { installation: { load_balancer: true } };
  el.paintBalancer_();
  assert.equal(rij.hidden, false);
  assert.equal(rij.style.display, "");
});

// --- de tijdlijn op de laadpaalkaart ---------------------------------------
//
// De eigenaar vroeg er op 30-08-2026 om: zien wat de coach van plan is tot de auto vol
// moet zijn. Het scherm rekent zelf niets uit; alles komt uit `timeline()` in
// planner.py. Wat hier beproefd wordt is dus of het staat wat er gestuurd is.

await import("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js");
const Vooruit = geregistreerd.get("dac-plan-ahead-sheet");
assert.ok(Vooruit, "de tijdlijn-pop-up hoort zich te registreren");

/** Een nagemaakt element met alleen de knopen die `paint_` aanraakt. */
function vooruitScherm(planAhead) {
  const knopen = new Map();
  const maak = () => {
    const kinderen = [];
    return {
      className: "",
      style: {},
      textContent: "",
      classList: { add(naam) { this.klassen.push(naam); }, klassen: [] },
      kinderen,
      attrs: {},
      setAttribute(naam, waarde) { this.attrs[naam] = waarde; },
      getAttribute(naam) { return this.attrs[naam] ?? null; },
      append(...items) { kinderen.push(...items); },
      replaceChildren(...items) { kinderen.length = 0; kinderen.push(...items); },
      // Sinds v0.129.0 wacht de prijsgrafiek op een tik.
      luisteraars: {},
      addEventListener(soort, fn) { this.luisteraars[soort] = fn; },
      querySelectorAll() { return []; },
    };
  };
  // Sinds v0.86.0 ook de prijsgrafiek, die svg-knopen maakt.
  for (const id of ["#vooruit-title", "#vooruit-nu", "#vooruit-kop", "#vooruit-uren", "#vooruit-voet", "#vooruit-prijs"]) {
    knopen.set(id, maak());
  }
  globalThis.document.createElementNS = () => maak();
  globalThis.document.createElement = () => {
    const el = maak();
    el.classList = {
      klassen: [],
      add(naam) { this.klassen.push(naam); el.className = this.klassen.join(" "); },
    };
    return el;
  };

  const el = Object.create(Vooruit.prototype);
  el.$ = (kiezer) => knopen.get(kiezer) ?? null;
  el.label_ = "Laadpaal";
  el.reason_ = "Het is nu niet het goedkoopste moment om te laden.";
  el.plan_ = planAhead;
  return { el, knopen };
}

/** De tijdlijn zoals de coach hem voor de klantwoning die nacht uitrekende. */
const NACHT = {
  deadline: "2026-08-30T07:00:00",
  latest_start: "2026-08-30T03:07:00",
  expected_done: "2026-08-30T07:00:00",
  kwh_needed: 37.2,
  hours_needed: 3.37,
  amps: 16,
  note: "",
  blocks: [
    { start: "2026-08-29T22:00:00", end: "2026-08-29T23:00:00", price: 0.3106,
      charging: false, why: "duurder dan wat hij nodig heeft", solar_kwh: 0, kwh: 0 },
    { start: "2026-08-30T03:00:00", end: "2026-08-30T04:00:00", price: 0.2215,
      charging: true, why: "een van de goedkoopste uren", solar_kwh: 0, kwh: 11.0 },
    { start: "2026-08-30T04:00:00", end: "2026-08-30T05:00:00", price: 0.2113,
      charging: true, why: "een van de goedkoopste uren", solar_kwh: 2.4, kwh: 11.0 },
  ],
};

proef("op een groep van 16 A zegt de kop 14 A en welke zekering dat is (v0.98.0)", () => {
  // De eerste woning op 25-09-2026 om 00:42: "16 A, wat paal en auto kunnen" voor een
  // paal op een groep die hem nooit meer dan 14 A geeft.
  const kop = (plan) => {
    const { el, knopen } = vooruitScherm(plan);
    el.paint_();
    return knopen.get("#vooruit-kop").kinderen.flatMap((vak) => vak.kinderen.map((kind) => kind.textContent)).join(" | ");
  };
  assert.match(kop({ ...NACHT, amps: 14, fuse_name: "Garage" }), /14 A, meer past er niet onder de zekering van de groep Garage/);
  assert.match(kop({ ...NACHT, amps: 14, fuse_name: "" }), /14 A, meer past er niet onder je zekering/);
  assert.match(kop({ ...NACHT, amps: 12, fuse_name: "Garage", measured: true }), /12 A, wat er de afgelopen uren gemiddeld overbleef/);
  assert.match(kop({ ...NACHT, fuse_name: null }), /16 A, wat paal en auto kunnen/);
});

proef("de kop toont wat er nog in moet en wanneer hij begint", () => {
  const { el, knopen } = vooruitScherm(NACHT);
  el.paint_();
  const tekst = knopen.get("#vooruit-kop").kinderen
    .flatMap((vak) => vak.kinderen.map((kind) => kind.textContent))
    .join(" | ");
  assert.match(tekst, /37,2 kWh/, "het aantal kilowattuur hoort erin");
  assert.match(tekst, /Op vol vermogen/, "de laadtijd heet wat hij is: een som op vol vermogen");
  assert.match(tekst, /16 A/, "met de stroom waar het op gerekend is");
  assert.match(tekst, /3 u 22 m/, "als uren en minuten");
  // Die nacht is niet vandaag, dus de dag hoort erbij: "zo 03:07".
  assert.match(tekst, /zo 03:07/, "het uiterste startmoment, met de dag erbij");
  assert.match(tekst, /klaar om zo 07:00/, "en de klaar-tijd");
  // Een server van voor v0.47.3 stuurt geen `planned_kwh` mee; dan blijft het
  // bij "vol rond" zoals het was.
  assert.match(tekst, /Vol rond/, "zonder planned_kwh staat er gewoon vol rond");
});

// In de klantwoning op 04-09-2026: "Vol rond 17:00" boven acht zonblokken van
// samen 33 van de 66 kWh, want de prijzen tot zondag 06:00 waren er nog niet.
// De eigenaar las dat als een belofte. Dekt het plan het tekort niet, dan staat er
// wat er gepland is en waarom de rest ontbreekt.
proef("dekt het plan het tekort niet, dan staat er gepland en geen vol rond", () => {
  const half = { ...NACHT, kwh_needed: 66.1, planned_kwh: 33.1, solar_only: true };
  const { el, knopen } = vooruitScherm(half);
  el.paint_();
  const tekst = knopen.get("#vooruit-kop").kinderen
    .flatMap((vak) => vak.kinderen.map((kind) => kind.textContent))
    .join(" | ");
  assert.match(tekst, /Gepland \| 33,1 kWh/, "wat er gepland staat");
  assert.match(tekst, /van 66,1 kWh; de rest zodra de prijzen er zijn/, "en waarom niet alles");
  assert.ok(!tekst.includes("Vol rond"), "geen belofte die het plan niet waarmaakt");
  assert.ok(!tekst.includes("07:00"), "en ook niet het einde van het laatste zonuur");

  const krap = { ...half, solar_only: false };
  const scherm2 = vooruitScherm(krap);
  scherm2.el.paint_();
  const tekst2 = scherm2.knopen.get("#vooruit-kop").kinderen
    .flatMap((vak) => vak.kinderen.map((kind) => kind.textContent))
    .join(" | ");
  assert.match(tekst2, /meer past er niet vóór de klaar-tijd/, "zonder zon-reden is het de ruimte");

  const vol = { ...NACHT, planned_kwh: 37.2 };
  const scherm3 = vooruitScherm(vol);
  scherm3.el.paint_();
  const tekst3 = scherm3.knopen.get("#vooruit-kop").kinderen
    .flatMap((vak) => vak.kinderen.map((kind) => kind.textContent))
    .join(" | ");
  assert.match(tekst3, /Vol rond \| zo 07:00/, "dekt het plan alles, dan wel vol rond");
});

proef("elk uur staat er met zijn prijs en of hij laadt", () => {
  const { el, knopen } = vooruitScherm(NACHT);
  el.paint_();
  const rijen = knopen.get("#vooruit-uren").kinderen;
  assert.equal(rijen.length, 3, "drie blokken, drie regels");

  const eerste = rijen[0].kinderen.map((kind) => kind.textContent);
  assert.deepEqual(eerste,
    ["22:00", "€ 0,311", "", "Wachten, duurder dan wat hij nodig heeft"]);
  assert.ok(!rijen[0].className.includes("laadt"), "een wachtuur krijgt geen kleur");

  // Een uur zonder zon krijgt een lege kolom en geen streepje: een kolom vol
  // streepjes leest als een storing.
  assert.equal(rijen[1].kinderen[2].textContent, "", "geen zon, geen tekst");

  // Een server van vóór v0.47.5 stuurt geen stroom per blok mee; dan staat de
  // zon in de kolom, zoals het was.
  const derde = rijen[2].kinderen.map((kind) => kind.textContent);
  assert.deepEqual(derde,
    ["04:00", "€ 0,211", "2,4 kWh zon", "Laden, een van de goedkoopste uren"]);
  assert.ok(rijen[2].className.includes("laadt"), "een laaduur wel");
});

// De eigenaar op 04-09-2026, over "4,1 kWh zon" bij een dak van 2,4: "dat weet je toch
// niet. Laat sowieso zien hoeveel ampère hij laadt en kW."
proef("een laaduur zegt hoe hard, en hoeveel daarvan zon is", () => {
  const met = { ...NACHT, blocks: [
    { start: "2026-08-30T09:00:00", end: "2026-08-30T10:00:00", price: 0.132,
      charging: true, why: "wat zon, aangevuld tot de ondergrens van je paal",
      solar_kwh: 1.2, kwh: 4.14, amps: 6, kw: 4.14 },
    { start: "2026-08-30T03:00:00", end: "2026-08-30T04:00:00", price: 0.2215,
      charging: true, why: "een van de goedkoopste manieren",
      solar_kwh: 0, kwh: 11.0, amps: 16, kw: 11.04 },
    { start: "2026-08-30T08:00:00", end: "2026-08-30T09:00:00", price: 0.18,
      charging: false, why: "duurder dan wat hij nodig heeft",
      solar_kwh: 0.4, kwh: 0, amps: 0, kw: 0 },
  ] };
  const { el, knopen } = vooruitScherm(met);
  el.paint_();
  const rijen = knopen.get("#vooruit-uren").kinderen.map((rij) =>
    rij.kinderen.map((kind) => kind.textContent));
  assert.deepEqual(rijen[0], ["09:00", "€ 0,132", "6 A",
    "Laden op 4,1 kW, waarvan 1,2 kWh zon: wat zon, aangevuld tot de ondergrens van je paal"]);
  assert.deepEqual(rijen[1], ["03:00", "€ 0,222", "16 A",
    "Laden op 11,0 kW: een van de goedkoopste manieren"]);
  assert.deepEqual(rijen[2], ["08:00", "€ 0,180", "0,4 kWh zon",
    "Wachten, duurder dan wat hij nodig heeft"]);
});

proef("zonder plan staat er waarom, en geen leeg scherm", () => {
  const { el, knopen } = vooruitScherm(null);
  el.paint_();
  const rijen = knopen.get("#vooruit-uren").kinderen;
  assert.equal(rijen.length, 1);
  assert.match(rijen[0].textContent, /nog geen plan/);
});

proef("bij een vast tarief staat de uitleg en niet een lege lijst", () => {
  const vast = { ...NACHT, blocks: [], note: "Je hebt een vast tarief, dus elk uur kost hetzelfde." };
  const { el, knopen } = vooruitScherm(vast);
  el.paint_();
  const rijen = knopen.get("#vooruit-uren").kinderen;
  assert.equal(rijen.length, 1);
  assert.match(rijen[0].textContent, /vast tarief/);
  // De sommen erboven blijven wel staan: die kloppen ook zonder prijzenlijst.
  const kop = knopen.get("#vooruit-kop").kinderen;
  assert.equal(kop.length, 4);
});

proef("een onbekende accustand geeft een streepje en geen nul", () => {
  const leeg = { ...NACHT, kwh_needed: null, hours_needed: null, latest_start: null };
  const { el, knopen } = vooruitScherm(leeg);
  el.paint_();
  const tekst = knopen.get("#vooruit-kop").kinderen
    .flatMap((vak) => vak.kinderen.map((kind) => kind.textContent))
    .join(" | ");
  assert.match(tekst, /–/, "onbekend hoort een streepje te zijn");
  assert.ok(!tekst.includes("0,0 kWh"), "en zeker geen verzonnen nul");
});

// --- de programmatabel van de vaatwasser -------------------------------------
//
// Dezelfde tabel staat in planner.py (`PROGRAMMAS`), want de coach plant
// ermee zonder Home Assistant. Twee tabellen die uit elkaar lopen zouden een
// paneel geven dat "225 minuten" zegt en een coach die met iets anders rekent.

import { readFileSync } from "node:fs";
const { DISHWASHER_PROGRAMS } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
proef("de programmatabel in het paneel is dezelfde als die in planner.py", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/planner.py", import.meta.url), "utf-8");
  const regels = [...bron.matchAll(/Programma\("([a-z0-9_]+)", "[^"]+", (\d+), ([\d.]+), (\d+)\)/g)];
  const python = new Map(regels.map((m) => [m[1], { minutes: Number(m[2]), kwh: Number(m[3]), peakW: Number(m[4]) }]));
  assert.equal(python.size, DISHWASHER_PROGRAMS.length, "evenveel programma's");
  for (const p of DISHWASHER_PROGRAMS) {
    const q = python.get(p.key);
    assert.ok(q, `${p.key} staat ook in planner.py`);
    assert.deepEqual({ minutes: p.minutes, kwh: p.kwh, peakW: p.peakW }, q, p.key);
  }
});

// --- de programmatabel per apparaat (06-09-2026 's avonds) -------------------
//
// De eigenaar: "ik wil dat kunnen aanpassen, wel moet hij dit als uitgangspunt
// hebben", en "bij een domme vaatwasser een dropdown van de variabelen die ik
// er in heb gezet." De opgave is het uitgangspunt, de eigen tabel wint, en de
// meting wint van allebei.

const { programsFor, defaultPrograms, hasOwnPrograms, programKey, programOf, programPicker, isManualProgram, missingForControl,
        programOptions, programRows, programChooser, programChoices, apparatenZin, canSteer, brandsFor, brandFields, canHaveDeadline } =
  await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
const { timesFor } = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
// De eigenaar op 07-09-2026: "de coach zegt zet nu de tablet lader aan, maar de
// tablet lader is alleen een vermogenssensor en het vinkje staat uit."
proef("de tip noemt alleen apparaten waarbij het vinkje aan staat, en nooit wat de coach zelf stuurt of plant", () => {
  const tablet = { type: "overig", name: "Tablet lader", controllable: false };
  const paal = { type: "laadpaal", name: "Laadpaal", brand: "easee", controllable: true };
  const dom = { type: "vaatwasser", brand: "overig", name: "Vaatwasser", controllable: true };
  const accu = { type: "thuisbatterij", brand: "anker", name: "Anker", controllable: true, entities: { setpoint: "number.x" } };
  const was = { type: "overig", name: "Wasmachine", controllable: true };
  const alfen = { type: "laadpaal", name: "Alfen", brand: "", controllable: false };
  // De eigenaar op 22-09-2026: "je mag nooit de batterij adviseren om aan te
  // zetten, dat doet de coach zelf. Ook met een laadpaal die stuurbaar is."
  assert.equal(apparatenZin([tablet, paal, dom, accu, was]), "de Wasmachine");
  assert.equal(apparatenZin([tablet]), "");
  assert.equal(apparatenZin([{ ...tablet, controllable: true }]), "de Tablet lader");
  assert.equal(apparatenZin([alfen, { ...alfen, controllable: true }]), "de Alfen");
});

// Het advies bovenaan het overzicht als de batterij handelt, of afgeeft.
const { advise } = await import("../custom_components/domotiapp_coach/frontend/src/views/overview.js");
proef("handelt de batterij, dan is wat naar het net gaat verkoop en geen overschot", () => {
  const drempels = { price: { high: 0.4, low: 0.1 }, self_use: { low: 20 } };
  const r = { solar: 275, grid: -2290, exportW: 2290, importW: 0, load: 1, loadBasis: "phase", price: 0.39, selfUse: 100 };
  const accu = { name: "Anker", mode: "handelen", setpoint_w: -2400, target_w: 2400, power_w: -2400, balance_kwh: 3.2 };
  const advies = advise(r, drempels, true, 80, null, [], accu);
  assert.equal(advies.title, "Anker handelt");
  assert.ok(advies.body.includes("toegestaan om te handelen") && advies.body.includes("2.400 W") && advies.body.includes("3,2 kWh"), advies.body);
  assert.ok(advies.body.includes("zo min mogelijk stroom"), advies.body);
  const metWas = advise(r, drempels, true, 80, null, [{ type: "overig", name: "Wasmachine", controllable: true }], accu);
  assert.ok(metWas.body.includes("stel de Wasmachine uit"), metWas.body);
  // Geeft hij aan het huis af en gaat er toch iets naar het net, dan is alleen
  // het deel dat niet uit de accu komt overschot.
  const nul = advise(r, drempels, true, 80, null, [], { ...accu, mode: "nul", power_w: -2400 });
  assert.notEqual(nul.title, "Gebruik je overschot");
  // Ook zonder besluit van de coach: de meting aan de batterij zelf telt.
  const rAccu = { ...r, devices: [{ type: "thuisbatterij", batteryWatts: -2400 }] };
  assert.notEqual(advise(rAccu, drempels, true, 80, null, [], null).title, "Gebruik je overschot");
  const zon = advise({ ...r, exportW: 2290, grid: -2290 }, drempels, true, 80, null, [], { ...accu, mode: "nul", power_w: 500 });
  assert.equal(zon.title, "Gebruik je overschot");
});
// "Er is een verschil tussen de coach mag aansturen en adviseren, want een
// domme vaatwasser kan de coach helemaal niet aansturen maar wel adviseren."
proef("sturen kan alleen wat een merk met knoppen heeft, of een boiler met een schakelaar", () => {
  assert.equal(canSteer({ type: "laadpaal", brand: "easee" }), true);
  assert.equal(canSteer({ type: "vaatwasser", brand: "home_connect" }), true);
  assert.equal(canSteer({ type: "vaatwasser", brand: "overig" }), false);
  assert.equal(canSteer({ type: "overig" }), false);
  // Een boiler heeft geen merk maar wel een schakelaar (v0.71.0). De eigenaar op
  // 19-09-2026: "alleen de switch invullen en power invullen."
  assert.equal(canSteer({ type: "boiler" }), true);
});
proef("een boiler vraagt om twee dingen en verder niets", () => {
  const leeg = { type: "boiler", controllable: true };
  // De velden van het type, zonder dat er een merk gekozen hoeft te worden.
  assert.deepEqual(brandsFor("boiler"), []);
  // Sinds v0.276.0 met een temperatuur erbij, als keuze: voor de beurt tegen legionella.
  assert.deepEqual(brandFields(leeg).map((f) => f.key), ["switch", "temperature"]);
  // En allebei zijn ze nodig zodra hij mag sturen: zonder schakelaar kan hij
  // niets, zonder vermogen ziet hij niet dat het vat vol is.
  assert.deepEqual(missingForControl(leeg), ["Vermogenssensor", "Schakelaar"]);
  assert.deepEqual(
    missingForControl({ ...leeg, entity: "sensor.boiler", entities: { switch: "switch.boiler" } }),
    []
  );
  // Een klaar-tijd hoort erbij, en dan alleen die ene tijd.
  assert.equal(canHaveDeadline({ ...leeg, type: "boiler" }), true);
  assert.deepEqual(timesFor({ type: "boiler" }).map((t) => t.key), ["done_by"]);
});
proef("zonder eigen tabel is de tabel van een apparaat de opgave van de fabrikant", () => {
  const rows = programsFor({ type: "vaatwasser", brand: "overig" });
  assert.equal(rows.length, DISHWASHER_PROGRAMS.length);
  assert.deepEqual(rows[0], { key: "eco_50", label: "Eco 50 °C", minutes: 225, kwh: 0.8, peak_w: 2100 });
  assert.equal(hasOwnPrograms({ programs: [] }), false);
  // Elke keer een verse kopie, zodat bewerken de opgave zelf niet aanraakt.
  assert.notEqual(defaultPrograms()[0], defaultPrograms()[0]);
});
proef("de sleutel uit een naam is dezelfde als in planner.py", () => {
  assert.equal(programKey("Glas 40 °C"), "glas_40_c");
  assert.equal(programKey("Auto 45 tot 65 °C"), "auto_45_tot_65_c");
  assert.equal(programKey(""), "programma");
});
proef("programOf vindt een programma op de sensorwaarde, in de eigen tabel, met de meting erover", () => {
  const device = {
    id: "vw", type: "vaatwasser", brand: "home_connect",
    programs: [
      { key: "eco_50", label: "Eco 50 °C", minutes: 180, kwh: 0.6, peak_w: 2000 },
      { key: "", label: "Glas 40 °C", minutes: 90, kwh: 0.5, peak_w: 1800 },
    ],
  };
  assert.equal(programOf(device, "dishcare_dishwasher_program_eco_50").minutes, 180);
  assert.equal(programOf(device, "Dishcare.Dishwasher.Program.Eco50").minutes, 180);
  assert.equal(programOf(device, "glas_40_c").label, "Glas 40 °C");
  assert.equal(programOf(device, "Glas 40 °C").key, "glas_40_c");
  assert.equal(programOf(device, "iets_anders"), undefined);
  const settings = { program_measured: [{ device: "vw", key: "eco_50", minutes: 200, kwh: 0.95, runs: 2 }] };
  const gemeten = programOf(device, "dishcare_dishwasher_program_eco_50", settings);
  assert.equal(gemeten.minutes, 200);
  assert.equal(gemeten.kwh, 0.95);
  assert.equal(gemeten.measured, true);
  // De meting van een ander apparaat telt niet mee.
  assert.equal(programOf({ ...device, id: "ander" }, "dishcare_dishwasher_program_eco_50", settings).measured, undefined);
});
proef("de programmakeuze op de kaart: de entiteit bij een slimme machine, de eigen tabel bij een domme", () => {
  const slim = { type: "vaatwasser", brand: "home_connect", entities: { program: "select.vaatwasser_programma" } };
  assert.deepEqual(programPicker(slim), { kind: "entity", entityId: "select.vaatwasser_programma" });
  // De eigenaar heeft de sensor "selected program" én, apart, de select om te kiezen.
  const vaatwasser58 = { type: "vaatwasser", brand: "home_connect",
                 entities: { program: "sensor.vaatwasser_programma", program_select: "select.vaatwasser_programmas" } };
  assert.deepEqual(programPicker(vaatwasser58), { kind: "entity", entityId: "select.vaatwasser_programmas" });
  assert.equal(programChooser(vaatwasser58).entityId, "select.vaatwasser_programmas");
  const alleenLezen = { type: "vaatwasser", brand: "home_connect", entities: { program: "sensor.vaatwasser_programma" } };
  assert.deepEqual(programPicker(alleenLezen), { kind: "missing" }, "een sensor is niet te kiezen, en de kaart zegt wat er mist");
  const dom = { type: "vaatwasser", brand: "overig", entities: {} };
  const keuze = programPicker(dom);
  assert.equal(keuze.kind, "table");
  assert.equal(keuze.options.length, DISHWASHER_PROGRAMS.length);
  assert.equal(programPicker({ type: "laadpaal", brand: "easee" }), undefined);
});
proef("de tabel bij Home Connect: de rijen van de machine, met de cijfers van de klant of de opgave", () => {
  const device = {
    id: "vw", type: "vaatwasser", brand: "home_connect",
    entities: { program: "sensor.vw_programma", program_select: "select.vw_programmas" },
    programs: [{ key: "eco_50", label: "Eco 50 °C", minutes: 180, kwh: 0.6, peak_w: 2000 }],
  };
  const feed = new Map([["select.vw_programmas", { state: "dishcare_dishwasher_program_eco_50", attributes: {
    options: ["dishcare_dishwasher_program_eco_50", "dishcare_dishwasher_program_kurz_60", "dishcare_dishwasher_program_glas_40"],
  } }]]);
  const options = programOptions(device, feed);
  assert.deepEqual(options.map((o) => [o.key, o.label]),
    [["eco_50", "Eco 50 °C"], ["kurz_60", "Express 60 °C"], ["glas_40", "Glas 40"]]);
  const rows = programRows(device, options);
  assert.equal(rows.length, 3, "één rij per optie van de machine");
  assert.deepEqual(rows[0], { key: "eco_50", label: "Eco 50 °C", minutes: 180, kwh: 0.6, peak_w: 2000 }, "de eigen cijfers");
  assert.deepEqual(rows[1], { key: "kurz_60", label: "Express 60 °C", minutes: 60, kwh: 1.05, peak_w: 2200 }, "de opgave");
  assert.deepEqual(rows[2], { key: "glas_40", label: "Glas 40", minutes: 120, kwh: 1, peak_w: 2000 }, "onbekend: een gok om te bewerken");
  assert.deepEqual(programOptions(device, new Map()), [], "zonder feed nog niets");
  assert.equal(programRows(device, []).length, 1, "zonder opties de eigen tabel");
});
proef("een domme vaatwasser is handmatig en heeft een vermogenssensor nodig", () => {
  const dom = { type: "vaatwasser", brand: "overig", controllable: true, entities: {}, entity: "" };
  assert.equal(isManualProgram(dom), true);
  assert.deepEqual(missingForControl(dom), ["Vermogenssensor"]);
  assert.deepEqual(missingForControl({ ...dom, entity: "sensor.stekker" }), []);
  assert.equal(isManualProgram({ type: "vaatwasser", brand: "home_connect" }), false);
  assert.equal(isManualProgram({ type: "laadpaal", brand: "overig" }), false);
});

// --- het meldingenscherm -----------------------------------------------------
//
// De eigenaar op 04-09-2026: "daarom wil ik ook een soort geschiedenis meldingen
// scherm." De lijst komt van de server, de nieuwste eerst, en wordt per dag
// gegroepeerd: Vandaag, Gisteren, en daarna de dag bij naam.

const { groepeer, dagkop, zeef, dagen, zichtbaar, naamVanTelefoon, STANDAARD_SOORTEN } = await import(
  "../custom_components/domotiapp_coach/frontend/src/views/notifications.js"
);

// De eigenaar op 06-09-2026: "de admin voegt de personen toe, en die persoon ziet
// alleen zichzelf."
proef("iedereen ziet alle personen (v0.114.0, was: een bewoner alleen zichzelf)", () => {
  const mensen = [
    { id: "p-1", name: "Bewoner", target: "mobile_app_telefoon", user_id: "u-1" },
    { id: "p-2", name: "Partner", target: "mobile_app_partner", user_id: "u-partner" },
    { id: "p-3", name: "Tablet", target: "mobile_app_tablet", user_id: "" },
    { id: "p-4", name: "leeg", target: "" },
  ];
  assert.deepEqual(zichtbaar(mensen, { id: "u-x", is_admin: true }).map((p) => p.id), ["p-1", "p-2", "p-3"]);
  // De eigenaar op 12-10-2026: de bewoner beheert de personen, "Ja dat mag de bewoner."
  assert.deepEqual(zichtbaar(mensen, { id: "u-partner", is_admin: false }).map((p) => p.id), ["p-1", "p-2", "p-3"]);
  assert.deepEqual(zichtbaar(mensen, { id: "u-niemand", is_admin: false }).length, 3, "niet gekoppeld: ook iedereen");
  assert.deepEqual(zichtbaar(mensen, null).length, 3, "zonder gebruiker (het voorbeeld) alles");
  assert.equal(naamVanTelefoon("mobile_app_iphone_van_de_keuken"), "Iphone van de keuken");
  assert.equal(naamVanTelefoon(""), "");
  assert.deepEqual(STANDAARD_SOORTEN, { kritiek: true, melding: true, besluit: false, belasting: true, herinnering: true, tickets: true },
    "een nieuwe persoon krijgt alles behalve de besluiten, net als op de server");
});
// De DomotiTech Bot (v0.220.0): het venster toont, de coach bewaart. Tekst is tekst, nooit html.
const { ongelezenTickets, ticketNieuw, ticketsHtml, gesprekHtml, TICKET_SOORTEN, GESPREK, afzender, eigen, dagTekst,
  vragenOver, vragenOverTekst, pakketOver, ticketsOverTekst, uitAdres, bezigNu } = await import(
  "../custom_components/domotiapp_coach/frontend/src/tickets-sheet.js"
);
proef("de DomotiTech Bot: de stip, de lijst, het gesprek en de foto, en tekst als tekst (v0.220.0)", () => {
  const ticket = (id, berichten, gelezen = {}) => ({
    id, soort: "storing", stand: "in_behandeling", onderwerp: `<b>storing ${id}</b>`, bijgewerkt: `2026-11-13T09:0${id}:00`,
    berichten, gelezen,
  });
  const klant = { id: 1, van: "klant", naam: "Bewoner", tekst: "Hoe vol?", at: "2026-11-13T09:00:00" };
  const antwoord = { id: 2, van: "domotitech", naam: "DomotiTech", tekst: "<script>x</script> 64%", at: "2026-11-13T09:05:00" };
  const ander = { id: 2, van: "klant", naam: "Partner", tekst: "Ik ook", at: "2026-11-13T09:06:00" };
  const open = ticket(1, [klant, antwoord], { "u-1": 1 });
  const gezien = ticket(2, [klant, antwoord], { "u-1": 2 });
  const alleenKlant = ticket(3, [klant, ander], { "u-1": 1 });
  assert.equal(ticketNieuw(open, "u-1"), true, "een antwoord dat hij nog niet zag");
  assert.equal(ticketNieuw(gezien, "u-1"), false);
  assert.equal(ticketNieuw(open, "u-2"), true, "per gebruiker: een ander zag het ook nog niet");
  assert.equal(ticketNieuw(alleenKlant, "u-1"), false, "een bericht van een huisgenoot is geen antwoord");
  const gesprek = { id: GESPREK, soort: "vraag", berichten: [klant, antwoord], gelezen: { "u-1": 1 } };
  assert.equal(ongelezenTickets([open, gezien, alleenKlant], "u-1"), 1, "de stip telt alleen een antwoord van DomotiTech");
  assert.equal(ongelezenTickets([open, gezien], "u-1", gesprek), 2, "en het gesprek telt mee");
  const lijst = ticketsHtml([open, gezien], "u-1");
  assert.ok(lijst.indexOf("#2") < lijst.indexOf("#1"), "nieuwste eerst");
  assert.ok(!lijst.includes("<b>storing") && lijst.includes("&lt;b>storing"), "het onderwerp als tekst");
  const html = gesprekHtml(open);
  assert.ok(!html.includes("<script>") && html.includes("&lt;script>"), "een bericht als tekst");
  const metFoto = gesprekHtml(ticket(4, [{ ...klant, tekst: "", bijlagen: [{ id: "a".repeat(32), type: "image/jpeg", grootte: 1 }] }]));
  assert.ok(metFoto.includes(`data-foto="${"a".repeat(32)}"`) && !metFoto.includes("<p>"), "een foto als plaatje, zonder lege tekst");
  assert.ok(gesprekHtml({ id: GESPREK, berichten: [] }).includes("vraag"), "een leeg gesprek zegt wat je kunt vragen");
  assert.deepEqual(TICKET_SOORTEN.map((s) => s.id), ["storing", "aanvraag"], "een ticket is een storing of een aanvraag");
  assert.ok(ticketsHtml([], "u-1").includes("Nieuw ticket"), "zonder tickets een zin die zegt wat je kunt doen");
});

proef("het gesprek zoals WhatsApp: eigen rechts, de rest links met de naam, per dag, eerdere dagen in een keuzelijst (v0.224.0)", () => {
  // De eigenaar op 15-11-2026: "Blokken rechts van je eigen tekst, blokken links van de antwoorden. En duidelijk aangeven
  // of het de gebruiker is met de naam of de coach", "standaard naar het laatste bericht scrollen", "Evt de historische
  // dagen ingevouwen? Tot een week max".
  const nu = new Date("2026-11-15T12:00:00");
  const b = (id, van, at, extra = {}) => ({ id, van, naam: van === "domotitech" ? "Coach Assist" : "Bewoner", tekst: `bericht ${id}`, at, ...extra });
  const zelf = { user_id: "u-1" };
  const gesprek = { id: GESPREK, gelezen: { "u-1": 6 }, berichten: [
    b(1, "klant", "2026-11-06T09:00:00", zelf), b(2, "domotitech", "2026-11-06T09:05:00"),
    b(3, "klant", "2026-11-13T20:00:00", zelf), b(4, "domotitech", "2026-11-13T20:01:00"),
    b(5, "klant", "2026-11-14T08:00:00", { user_id: "u-2", naam: "Huisgenoot" }), b(6, "domotitech", "2026-11-14T08:02:00"),
    b(7, "klant", "2026-11-15T09:00:00", zelf), b(8, "domotitech", "2026-11-15T09:03:00"),
  ] };
  assert.equal(eigen(gesprek.berichten[6], "u-1"), true, "eigen: geschreven door wie kijkt");
  assert.equal(eigen(gesprek.berichten[4], "u-1"), false, "een huisgenoot staat links");
  assert.equal(eigen(gesprek.berichten[7], "u-1"), false, "een antwoord staat links");
  assert.equal(eigen({ van: "klant" }, "u-1"), true, "een bericht zonder user_id telt als eigen, zoals tot nu");
  assert.equal(eigen({ van: "klant", user_id: "u-2" }, ""), true, "zonder gebruiker die kijkt ook");
  const html = gesprekHtml(gesprek, nu, { userId: "u-1" });
  const blok = (id) => html.slice(html.lastIndexOf('<div class="bericht', html.indexOf(`bericht ${id}<`)), html.indexOf(`bericht ${id}<`));
  assert.ok(blok(7).includes('class="bericht wij"'), "het eigen bericht rechts");
  assert.ok(blok(8).includes('class="bericht zij"') && blok(8).includes('class="b-logo"') && blok(8).includes("<strong>Coach Assist</strong>"),
    "het antwoord links, met het logo en Coach Assist");
  const metGisteren = gesprekHtml(gesprek, nu, { userId: "u-1", gekozen: "2026-11-14" });
  const huisgenoot = metGisteren.slice(metGisteren.lastIndexOf('<div class="bericht', metGisteren.indexOf("bericht 5<")), metGisteren.indexOf("bericht 5<"));
  assert.ok(huisgenoot.includes('class="bericht ander"') && huisgenoot.includes("<strong>Huisgenoot</strong>"), "een huisgenoot links, met zijn naam");
  assert.ok(blok(7).includes("<strong>Bewoner</strong>"), "ook boven het eigen bericht de naam");
  assert.ok(html.includes('<span class="b-tijd">09:03</span>'), "de tijd klein in het blok");
  // Per dag: de laatste dag open; de eerdere dagen in één keuzelijst bovenaan, nieuwste eerst, en wat meer dan een week
  // voor het laatste bericht ligt als één keuze. De eigenaar op 15-11-2026: "Bij datum een dropdown niet zo veel datums
  // laten zien ivm ruimtegebrek".
  const keuzes = (h) => [...h.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
  assert.ok(html.includes('<div class="dag" data-dag="2026-11-15"><span>Vandaag</span></div>'), "vandaag open");
  assert.deepEqual(keuzes(html), [["", "Eerdere dagen"], ["2026-11-14", "Gisteren · 2 berichten"],
    ["2026-11-13", "Vrijdag 13 november · 2 berichten"], ["ouder", "Oudere berichten · 2 berichten"]],
  "de eerdere dagen in één keuzelijst, binnen een week met de weekdag");
  assert.ok(html.indexOf("data-dagkeuze") < html.indexOf("bericht 7<"), "de keuzelijst boven het gesprek");
  assert.ok(!html.includes("bericht 1<") && !html.includes("bericht 3<") && !html.includes("bericht 5<"), "eerdere dagen niet in beeld");
  assert.ok(html.indexOf("bericht 7<") < html.indexOf("bericht 8<"), "de volgorde blijft");
  // Een gekozen dag staat op zijn plek; oudere berichten in één keer.
  const gisteren = gesprekHtml(gesprek, nu, { userId: "u-1", gekozen: "2026-11-14" });
  assert.ok(gisteren.includes("bericht 5<") && !gisteren.includes("bericht 3<") && gisteren.indexOf("bericht 5<") < gisteren.indexOf("bericht 7<")
    && gisteren.includes('<option value="2026-11-14" selected>'), "de gekozen dag op zijn plek, en gekozen in de lijst");
  const ouder = gesprekHtml(gesprek, nu, { userId: "u-1", gekozen: "ouder" });
  assert.ok(ouder.includes("bericht 1<") && ouder.includes("bericht 2<") && !ouder.includes("bericht 5<"), "oudere berichten in één keer");
  // Een antwoord dat hij nog niet zag houdt zijn dag in beeld, en dan staat die dag niet in de lijst.
  const ongezien = gesprekHtml({ ...gesprek, gelezen: { "u-1": 3 } }, nu, { userId: "u-1" });
  assert.ok(ongezien.includes("bericht 4<") && ongezien.includes("bericht 6<")
    && !keuzes(ongezien).some(([w]) => w === "2026-11-13" || w === "2026-11-14"), "dagen met een nieuw antwoord in beeld");
  // Een stil gesprek: de laatste dag met berichten staat open, ook als dat niet vandaag is.
  const stil = gesprekHtml({ ...gesprek, berichten: gesprek.berichten.slice(0, 6) }, nu, { userId: "u-1" });
  assert.ok(stil.includes("bericht 6<") && stil.includes("<span>Gisteren</span>"));
  assert.ok(!gesprekHtml({ ...gesprek, berichten: gesprek.berichten.slice(6) }, nu, { userId: "u-1" }).includes("<select"),
    "alleen vandaag: geen keuzelijst");
  // Een ticket is kort: wel de scheiding, niets dicht.
  const ticket = gesprekHtml({ id: 5, gelezen: { "u-1": 9 }, berichten: gesprek.berichten.slice(0, 4) }, nu, { userId: "u-1" });
  assert.ok(!ticket.includes("<select") && ticket.includes("bericht 1<") && ticket.includes('<div class="dag" data-dag="2026-11-06">'),
    "een ticket: scheiding, niets weg");
  assert.equal(dagTekst("2025-12-31", nu), "31 december 2025", "een ander jaar met het jaar erbij");
  // Safari op iOS zoomt in op een keuzelijst of tekstvak onder de 16 px.
  const stijl = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/tickets-sheet.js", import.meta.url), "utf8");
  assert.ok(/\.dagkeuze select \{[^}]*font-size: 16px/.test(stijl) && /textarea \{[^}]*font-size: 16px/.test(stijl),
    "de keuzelijst en het tekstvak op 16 px");
  // Bij openen, bij een tabblad en een ticket, en na het eigen bericht naar onderen; pas na `openSheet`, want een
  // verborgen gesprek kan niet scrollen.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/tickets-sheet.js", import.meta.url), "utf8");
  const open = bron.slice(bron.indexOf("  open() {"), bron.indexOf("  kiesTab_(tab) {"));
  assert.ok(open.indexOf("openSheet(dialog)") < open.indexOf("this.naarOnder_()"), "naar onderen nadat het venster open is");
  for (const stuk of ["  kiesTab_(tab) {", "  openTicket_(id) {", '  this.$("#stuur-vraag")', '  this.$("#stuur-reactie")']) {
    const begin = bron.indexOf(stuk);
    const eind = stuk.includes("$(") ? bron.indexOf("\n    });", begin) : bron.indexOf("\n  }", begin + 10);
    assert.ok(begin > 0 && bron.slice(begin, eind).includes("this.naarOnder_()"), `${stuk.trim()}: naar onderen`);
  }
});

proef("het pakket: wat er vandaag over is, dicht op nul, en om middernacht weer open (v0.225.0)", () => {
  // De eigenaar op 15-11-2026: een abonnement met 10 of 25 vragen per dag, of onbeperkt. Alleen een vraag telt.
  const pakket = { naam: "Basis", vragen_per_dag: 10, vragen_vandaag: 3, vragen_over: 7, opnieuw: "2026-11-16T00:00:00+01:00" };
  const voor = Date.parse("2026-11-15T22:00:00+01:00");
  const na = Date.parse("2026-11-16T00:00:01+01:00");
  assert.equal(vragenOver(null, voor), null, "zonder pakket geen grens");
  assert.equal(vragenOver({ ...pakket, vragen_per_dag: null, vragen_over: null }, voor), null, "onbeperkt geen grens");
  assert.equal(vragenOver(pakket, voor), 7);
  assert.equal(vragenOver({ ...pakket, vragen_over: 0 }, voor), 0, "op");
  assert.equal(vragenOver({ ...pakket, vragen_over: 0 }, na), 10, "na middernacht weer het hele pakket, ook zonder bericht van de coach");
  assert.equal(vragenOverTekst(7), "Nog 7 vragen vandaag");
  assert.equal(vragenOverTekst(1), "Nog 1 vraag vandaag");
  assert.equal(vragenOverTekst(null), "", "niets bij onbeperkt of zonder pakket");
  const bron = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/${pad}`, import.meta.url), "utf8");
  const venster = bron("src/tickets-sheet.js");
  const paint = venster.slice(venster.indexOf("  paint_() {"));
  assert.ok(paint.includes('this.$("#vraag").disabled = over === 0;') && paint.includes('this.$("#stuur-vraag").hidden = over === 0;')
    && paint.includes('this.$("#op").hidden = over !== 0;'), "op nul het veld dicht, met de weg naar een storing");
  assert.ok(/regel\.classList\.toggle\("weinig", over != null && over <= WEINIG\)/.test(paint) && /const WEINIG = 3;/.test(venster),
    "bij 3 of minder opvallender");
  const storing = venster.slice(venster.indexOf('this.$("#meld-storing")'), venster.indexOf('this.$("#stuur-vraag").addEventListener'));
  assert.ok(storing.includes('this.soort_ = "storing"') && storing.includes('this.toon_("nieuw")') && storing.includes('#ticket-tekst'),
    "Meld een storing: Nieuw ticket met Storing, en de vraag gaat mee");
  const op = venster.slice(venster.indexOf("  pakketOp(tekst"), venster.indexOf("  /** Een fout van de coach"));
  assert.ok(op.includes("veld.value = ticket ? this.laatsteTicket_ : this.laatsteVraag_"), "wat er getypt was blijft staan na pakket_op");
  // Tickets (de eigenaar: "ook om spammen te voorkomen max aantal per dag"): op nul geen Nieuw ticket en geen Meld een
  // storing; bij 2 of minder hoeveel nog.
  const tk = { ...pakket, tickets_per_dag: 5, tickets_vandaag: 3, tickets_over: 2 };
  assert.equal(pakketOver(tk, "tickets", voor), 2);
  assert.equal(pakketOver({ ...tk, tickets_over: 0 }, "tickets", na), 5, "na middernacht weer");
  assert.equal(pakketOver(pakket, "tickets", voor), null, "zonder grens op tickets geen grens");
  assert.equal(ticketsOverTekst(2), "Nog 2 tickets vandaag");
  assert.equal(ticketsOverTekst(1), "Nog 1 ticket vandaag");
  assert.equal(ticketsOverTekst(3), "", "bij meer dan 2 niets");
  // Het abonnement in het paneel (de eigenaar: "ja maar ook in de coach zelf"): het bovenschrift van het venster, een
  // etiket naast COACH, en een kaart op Contract; zonder Coach Assist geen knop.
  assert.ok(paint.includes('boven.innerHTML = this.pakket_?.naam && !zonderCare ? `<span class="pakket">${esc(this.pakket_.naam)}</span>` : "COACH";'),
    "het bovenschrift: de naam als etiket, anders COACH, en zonder Coach Assist ook COACH");
  // Zonder Coach Assist wel een storing (v0.226.0, de eigenaar: "Ja zonder care wel een storing melden").
  assert.ok(paint.includes('this.$("#tabs").hidden = zonderCare;') && paint.includes('this.soort_ = "storing";')
    && paint.includes('knop.hidden = zonderCare && knop.dataset.soort !== "storing";')
    && paint.includes('zonderCare ? t("Meld een storing") : t("Vraag het Coach Assist")'),
  "zonder Coach Assist: alleen Tickets, alleen Storing, en de titel Meld een storing");
  const kop = bron("src/header.js");
  assert.ok(kop.includes('<span class="abo" id="abo" hidden></span>') && kop.includes("abo.hidden = !naam;")
    && kop.includes('const naamKnop = this.pakket_?.coach_assist === false ? t("Meld een storing") : t("Vraag het Coach Assist");')
    && !kop.includes('this.$("#bot").hidden'), "de kop: etiket, en zonder Coach Assist heet de knop Meld een storing");
  const contract = bron("src/views/contract.js");
  assert.ok(contract.includes('this.$("#abonnement").hidden = !p?.naam;') && contract.includes('regel(t("Vragen per dag"), p.vragen_per_dag, vragenOver(p))')
    && contract.includes('regel(t("Tickets per dag"), p.tickets_per_dag, pakketOver(p, "tickets"))'), "Contract: het abonnement, per dag en wat er over is");
  assert.ok(paint.includes('if (tickets === 0) this.$("#nieuw").hidden = true;') && paint.includes('this.$("#stuur-nieuw").hidden = tickets === 0;')
    && paint.includes('this.$("#meld-storing").hidden = tickets === 0;'), "op nul geen nieuw ticket, ook niet via Meld een storing");
  const paneel = bron("domotiapp-coach-panel.js");
  assert.ok(paneel.includes('if (error?.code === "pakket_op") sheet.pakketOp(error.message, soort);')
    && paneel.includes('if (data && "pakket" in data) this.pakket_ = data.pakket;') && paneel.includes("sheet.pakket = this.pakket_ ?? null;"),
  "het paneel geeft het pakket en de fout door");
  assert.ok(paneel.includes('this.$("dac-header").pakket = this.pakket_ ?? null;') && paneel.includes('if ("pakket" in el) el.pakket = this.pakket_ ?? null;'),
    "het paneel geeft het abonnement aan de kop en aan Contract, ook als Contract later opengaat");
});

proef("de kop past op elke breedte, met tabbladen die allemaal hetzelfde zijn en elk een eigen icoon (v0.226.0, v0.227.0)", async () => {
  // De eigenaar op 15-11-2026: "Ik wil dat alles past". Het meten zelf gebeurt in de browser (`pas_`); hier de volgorde
  // en de keuze, en dat er geen vaste breekpunten meer zijn die er langs kunnen.
  const { STANDEN, kiesStand, NAV_ITEMS } = await import("../custom_components/domotiapp_coach/frontend/src/header.js");
  const { icons } = await import("../custom_components/domotiapp_coach/frontend/src/icons.js");
  const bron0 = () => readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/header.js", import.meta.url), "utf8");
  // Elk tabblad een eigen icoon, en geen dat ook op een knop rechts staat (v0.227.0): "je hebt voor home en history
  // hetzelfde icoontje".
  const rechts = [...bron0().matchAll(/class="ghost[^"]*"[^>]*>\s*\$\{icons\.(\w+)\}/g)].map((m) => m[1]);
  const tabs = NAV_ITEMS.map((item) => item.icon);
  assert.deepEqual(rechts, ["chat", "bell", "home"], "de knoppen rechts gevonden");
  assert.equal(new Set([...tabs, ...rechts]).size, tabs.length + rechts.length, `geen icoon twee keer in de kop: ${tabs} ${rechts}`);
  assert.ok(tabs.every((naam) => icons[naam]), "elk icoon bestaat");
  assert.ok(bron0().includes('title="${t(item.label)}" aria-label="${t(item.label)}"'), "een tabblad zonder tekst heeft zijn naam als title en aria-label");
  assert.deepEqual(STANDEN[0], [], "eerst alles met tekst");
  assert.deepEqual(STANDEN[1], ["ki"], "dan de knoppen rechts alleen een icoon");
  assert.deepEqual(STANDEN[2], ["ki", "ao"], "dan het abonnement onder het logo en COACH");
  assert.deepEqual(STANDEN[3], ["ki", "ao", "onder"], "dan elk tabblad een icoon met de naam eronder (v0.227.0)");
  // Nooit één tabblad met tekst en de rest zonder (v0.227.0): de eigenaar op zijn telefoon, "sommige icoontjes hebben
  // wel tekst, sommige niet".
  assert.ok(STANDEN.every((s) => !s.includes("ta")) && !/\[ta\]|aria-current="page"\]\)? > span/.test(bron0()),
    "geen stand meer waarin alleen het actieve tabblad tekst heeft");
  assert.ok(STANDEN.findIndex((s) => s.includes("rijen")) > STANDEN.findIndex((s) => s.includes("ti")),
    "pas daarna de tabbladen op een eigen rij, zoals op een telefoon");
  assert.deepEqual(kiesStand(STANDEN, (s) => s.length >= 2), ["ki", "ao"], "de eerste die past");
  assert.deepEqual(kiesStand(STANDEN, () => false), STANDEN[STANDEN.length - 1], "past niets, dan de krapste");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/header.js", import.meta.url), "utf8");
  assert.ok(!/@media \(max-width/.test(bron), "geen vaste breekpunten meer");
  assert.ok(bron.includes("new ResizeObserver(() => this.pas_())") && bron.includes("this.observer_.observe(this);"),
    "gemeten op de breedte van de kop");
  for (const knop of ['id="bot" title=', 'id="berichten" title=', 'id="home" title=']) assert.ok(bron.includes(knop), `${knop}: met title als het een icoon is`);
});

proef("het abonnement onder het logo en COACH, links gelijk met het logo (v0.237.0)", () => {
  // De eigenaar op 17-11-2026, met een schermafdruk waarop het etiket onder COACH naast het logo stond: "ik wil dat het
  // abbonnement onder het logo komt te staan en COACH en dan uitgelijnd". In de browser nagemeten op 320, 390, 800 en
  // 1000 px: het etiket begint op dezelfde x als het logo, COACH staat 10 px naast het logo, het etiket valt binnen de kop.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/header.js", import.meta.url), "utf8");
  const regel = (sel) => (bron.match(new RegExp(`:host\\(\\[ao\\]\\) ${sel.replace(/[.#]/g, "\\$&")} \\{([^}]*)\\}`)) ?? [])[1] ?? "";
  assert.ok(/display: grid;/.test(regel(".brand")) && /grid-template-columns: auto 1fr;/.test(regel(".brand")),
    "logo en COACH op de eerste rij; 1fr, anders maakt het etiket de kolom van het logo breder");
  assert.ok(/justify-items: start;/.test(regel(".brand")), "alles links");
  assert.ok(/display: contents;/.test(regel(".brand-text")), "COACH en het etiket in het raster van de kop");
  assert.ok(/grid-column: 1 \/ -1;/.test(regel(".abo")), "het etiket over de hele breedte, vanaf het logo");
  assert.ok(bron.indexOf(":host([zn]) .brand-text { display: none; }") > bron.indexOf(":host([ao]) .brand-text"),
    "alleen het logo wint nog van de stand ao");
  assert.ok(!bron.includes(":host([ao]) .brand-text { flex-direction: column"), "niet meer onder COACH naast het logo");
});

proef("nergens DomotiApp in wat een mens van COACH ziet, alleen in technische namen (v0.225.0)", async () => {
  // De eigenaar op 15-11-2026: "de coach staat los snap je? Dus niks van domotiapp namen in de coach". Het domein, de
  // repo, id's, events en bestandsnamen blijven; een uitspraak of geschiedenis in het commentaar ook.
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const wortel = new URL("../custom_components/domotiapp_coach/", import.meta.url).pathname;
  const zonderCommentaar = (pad, s) => pad.endsWith(".py")
    ? s.replace(/"""[\s\S]*?"""/g, "").replace(/#.*$/gm, "")
    : s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const vind = (pad, s) => zonderCommentaar(pad, s).split("\n").filter((r) => /DomotiApp(?!Coach(Panel|ConfigFlow))/.test(r));
  // Eerst of de zoeker zelf werkt: een tekst wel, commentaar en een klassenaam niet.
  assert.equal(vind("x.js", 'console.warn("[DomotiApp Coach] x");').length, 1);
  assert.equal(vind("x.py", '_LOGGER.info("DomotiApp")\n# DomotiApp\n"""DomotiApp"""').length, 1);
  assert.equal(vind("x.js", "// DomotiApp\n/* DomotiApp */\nclass DomotiAppCoachPanel {}").length, 0);
  const bestanden = [];
  const loop = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== "img") loop(p); } else if (/\.(js|py|json)$/.test(n)) bestanden.push(p); } };
  loop(wortel);
  assert.ok(bestanden.length > 80, `alle bestanden gelezen (${bestanden.length})`);
  const gevonden = bestanden.flatMap((pad) => vind(pad, readFileSync(pad, "utf8")).map((r) => `${pad.slice(wortel.length)}: ${r.trim()}`));
  assert.deepEqual(gevonden, [], "DomotiApp in tekst die een mens leest");
  assert.ok(readFileSync(join(wortel, "frontend/src/tickets-sheet.js"), "utf8").includes('<div class="eyebrow" id="bovenschrift">COACH</div>'),
    "het bovenschrift van Coach Assist: COACH, of de naam van het abonnement");
});

proef("tikken op de melding opent Coach Assist op dat ticket, en het adres is daarna schoon (v0.229.0)", () => {
  // De eigenaar op 15-11-2026: "als ik op de notificatie klik van coach assist gaat hij niet naar de coach toe".
  assert.deepEqual(uitAdres("?coach_assist=0"), { id: 0, rest: "" }, "het vragengesprek");
  assert.deepEqual(uitAdres("?coach_assist=12&x=1"), { id: 12, rest: "?x=1" }, "een ticket, en de rest blijft");
  assert.deepEqual(uitAdres("?x=1"), { id: null, rest: "?x=1" }, "zonder parameter niets");
  assert.deepEqual(uitAdres("?coach_assist=abc"), { id: null, rest: "" }, "een rare waarde opent niets, en gaat wel weg");
  const bron = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/${pad}`, import.meta.url), "utf8");
  const paneel = bron("domotiapp-coach-panel.js");
  const open = paneel.slice(paneel.indexOf("  openUitAdres_() {"), paneel.indexOf("  set panel(value) {"));
  assert.ok(open.includes("history.replaceState(") && open.indexOf("history.replaceState(") < open.indexOf(".openOp(id)"),
    "eerst de parameter uit het adres, dan het venster open");
  assert.ok(paneel.includes('window.addEventListener("location-changed", this.adresLuisteraar_);')
    && /set route\(value\) \{[^}]*this\.openUitAdres_\(\);/.test(paneel) && /this\.syncRoute_\(\);\n    this\.openUitAdres_\(\);\n  \}/.test(paneel),
  "bij het openen, bij een nieuwe route en bij een adreswissel terwijl het paneel open staat");
  const venster = bron("src/tickets-sheet.js");
  const op = venster.slice(venster.indexOf("  openOp(id) {"), venster.indexOf("  kiesTab_(tab) {"));
  assert.ok(op.includes('this.tab_ = id === GESPREK ? "vragen" : "tickets";') && op.includes("if (id !== GESPREK) {")
    && op.includes("this.openTicket_(id);"), "0 is Vragen, een ander nummer dat ticket, ook zonder Coach Assist");
});

proef("gesloten is gesloten: Open en Gesloten apart, en een gesloten ticket zonder typveld (v0.230.0)", () => {
  // De eigenaar op 15-11-2026: "als een ticket gesloten is moet je niet meer opnieuw kunnen typen en de klant moet ook
  // goed kunnen zien wat open staat en gesloten is". Gelijk aan de kaart van DomotiApp Lovelace.
  const tk = (id, stand, extra = {}) => ({ id, soort: "storing", stand, onderwerp: `ticket ${id}`, bijgewerkt: `2026-11-15T1${id}:00:00`,
    berichten: [{ id: 1, van: "klant", naam: "B", user_id: "u-1", tekst: "x", at: "2026-11-15T10:00:00" }], gelezen: { "u-1": 1 }, ...extra });
  const lijst = [tk(1, "nieuw"), tk(2, "in_behandeling"), tk(3, "bij_beheerder"), tk(4, "klaar"), tk(5, "klaar")];
  const html = ticketsHtml(lijst, "u-1");
  assert.ok(html.indexOf("Open · 3") < html.indexOf("#3") && html.indexOf("#1") < html.indexOf("Gesloten · 2"), "eerst Open, dan Gesloten");
  assert.ok(/<details class="gesloten-groep" data-groep="gesloten">/.test(html), "Gesloten ingeklapt");
  assert.ok(html.includes('<span class="etiket open">Open</span>') && html.includes('<span class="etiket bezig">In behandeling</span>')
    && html.includes('<span class="etiket dicht">Gesloten</span>'), "een etiket per stand");
  assert.equal((html.match(/etiket bezig/g) ?? []).length, 2, "bij de beheerder is ook In behandeling");
  assert.ok(ticketsHtml([tk(6, "raar")], "u-1").includes('<span class="etiket bezig">In behandeling</span>'), "een onbekende stand ook");
  const ongelezen = ticketsHtml([tk(1, "nieuw"), tk(4, "klaar", { berichten: [...tk(4, "klaar").berichten, { id: 2, van: "domotitech", naam: "", tekst: "y", at: "2026-11-15T11:00:00" }] })], "u-1");
  assert.ok(/data-groep="gesloten" open>/.test(ongelezen), "open als er een antwoord in staat dat hij nog niet las");
  assert.ok(!/data-groep="gesloten" open>/.test(ticketsHtml(lijst, "u-1", undefined, { geslotenOpen: false }))
    && /data-groep="gesloten" open>/.test(ticketsHtml(lijst, "u-1", undefined, { geslotenOpen: true })), "zelf open- of dichtklappen blijft");
  assert.ok(gesprekHtml({ id: 4, berichten: [{ id: 1, van: "klant", naam: "B", tekst: "", at: "", bijlagen_weg: true }] })
    .includes('<p class="weg">Foto verwijderd</p>'), "een foto die na 30 dagen weg is");
  const venster = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/tickets-sheet.js", import.meta.url), "utf8");
  const paint = venster.slice(venster.indexOf("  paint_() {"));
  assert.ok(paint.includes('const dicht = ticket?.stand === "klaar";') && paint.includes('this.$("#t-gesprek .schrijf").hidden = dicht;')
    && paint.includes('this.$("#dicht-blok").hidden = !dicht;'), "een gesloten ticket zonder typveld, met de zin en Nieuw ticket");
  const knop = venster.slice(venster.indexOf('this.$("#nieuw-na-dicht").addEventListener'), venster.indexOf('this.$("#stuur-reactie").addEventListener'));
  assert.ok(knop.includes('this.soort_ = this.zonderCare_() ? "storing" : (ticket?.soort ?? this.soort_);') && knop.includes('this.toon_("nieuw");'),
    "Nieuw ticket met de soort van het gesloten ticket, en de getypte tekst gaat mee");
  const fout = venster.slice(venster.indexOf("  ticketGesloten(tekst) {"), venster.indexOf("  /** Een fout van de coach"));
  assert.ok(fout.includes("veld.value = this.laatsteReactie_"), "na ticket_gesloten blijft de getypte tekst");
  const paneel = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/domotiapp-coach-panel.js", import.meta.url), "utf8");
  assert.ok(paneel.includes('else if (error?.code === "ticket_gesloten") sheet.ticketGesloten(error.message);'));
});

proef("elke melding opent de plek in het paneel: het apparaat, en het veld van de accustand (v0.232.0)", async () => {
  // De eigenaar op 16-11-2026: "Ja ik wil werkende klikbare meldingen. Ook als ik de melding krijg van de coach van zet
  // je percentage van je auto in de coach dat wil ik ook kunnen doen".
  const { apparaatUitAdres } = await import("../custom_components/domotiapp_coach/frontend/src/views/overview.js");
  assert.deepEqual(apparaatUitAdres("?apparaat=dev-paal&accustand=car-1"), { apparaat: "dev-paal", accustand: "car-1", rest: "" });
  assert.deepEqual(apparaatUitAdres("?apparaat=dev-accu&x=1"), { apparaat: "dev-accu", accustand: null, rest: "?x=1" });
  assert.deepEqual(apparaatUitAdres(""), { apparaat: null, accustand: null, rest: "" });
  const bron = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/${pad}`, import.meta.url), "utf8");
  const paneel = bron("domotiapp-coach-panel.js");
  const open = paneel.slice(paneel.indexOf("  openUitAdres_() {"), paneel.indexOf("  set panel(value) {"));
  assert.ok(open.indexOf("history.replaceState(") < open.indexOf('this.viewFor_("overzicht").toonApparaat?.(apparaat, accustand);')
    && open.includes("apparaatUitAdres(rest)"), "eerst de parameters uit het adres, dan de kaart");
  const overzicht = bron("src/views/overview.js");
  const toon = overzicht.slice(overzicht.indexOf("  toonNu_() {"), overzicht.indexOf("  toonNu_() {") + 1400);
  assert.ok(toon.includes("this.steerActive_ = doel.id;") && toon.includes("this.socVraag_ = doel.id;") && toon.includes("veld?.focus?.();"),
    "de kaart van het apparaat gekozen, en bij de accustand het veld open met de cursor erin");
  assert.ok(/this\.paintSteerChoice_\(\);\n    this\.toonNu_\(\);\n  \}/.test(overzicht), "ook als de apparaten er later zijn");
  assert.ok(overzicht.includes("if (this.socVraag_ === device.id) this.socVraag_ = null;"), "doorgegeven: het veld weer zoals altijd");
});

proef("de namen: COACH en Coach Assist, alleen wat een mens leest (v0.223.0)", () => {
  // Een antwoord heet Coach Assist, ook een oud antwoord dat met de naam DomotiTech in de opslag staat.
  assert.equal(afzender({ van: "domotitech", naam: "DomotiTech" }), "Coach Assist");
  assert.equal(afzender({ van: "domotitech", naam: "" }), "Coach Assist");
  assert.equal(afzender({ van: "domotitech", naam: "Coach Assist" }), "Coach Assist");
  assert.equal(afzender({ van: "klant", naam: "Bewoner" }), "Bewoner", "een bewoner houdt zijn naam");
  assert.equal(afzender({ van: "klant", naam: "DomotiTech" }), "DomotiTech", "alleen een antwoord wordt omgezet");
  assert.ok(gesprekHtml({ id: 3, berichten: [{ id: 1, van: "domotitech", naam: "DomotiTech", tekst: "x", at: "" }] })
    .includes("<strong>Coach Assist</strong>"));
  const lees = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/${pad}`, import.meta.url), "utf8");
  const kop = lees("frontend/src/header.js");
  assert.ok(kop.includes('<span class="brand-2">COACH</span>') && !kop.includes("brand-1"), "de kop heet COACH");
  assert.ok(kop.includes('t("Vraag het Coach Assist")') && !/de bot|DomotiTech Bot/.test(kop), "de knop: Coach Assist, geen bot");
  const venster = lees("frontend/src/tickets-sheet.js");
  assert.ok(venster.includes('<h3 id="bot-titel">${t("Vraag het Coach Assist")}</h3>'));
  for (const pad of ["frontend/src/header.js", "frontend/src/tickets-sheet.js", "frontend/src/views/notifications.js",
    "frontend/src/i18n/en/overig.js", "engels/overig.json", "websocket.py"]) {
    // Een uitspraak van de eigenaar in het commentaar mag de oude naam houden; een tekst voor de klant niet.
    assert.ok(!/t\("[^"]*\b[Bb]ot\b|"[^"]*DomotiTech Bot[^"]*":|"Ask the bot|"title": "DomotiTech"/.test(lees(pad)),
      `${pad}: geen bot meer in wat de klant leest`);
  }
  const manifest = JSON.parse(lees("manifest.json"));
  assert.equal(manifest.name, "COACH");
  assert.equal(manifest.domain, "domotiapp_coach", "het domein blijft");
  assert.ok(lees("const.py").includes('PANEL_TITLE: Final = "COACH"'));
  for (const taal of ["strings.json", "translations/nl.json", "translations/en.json"]) {
    const tekst = JSON.stringify(JSON.parse(lees(taal)));
    assert.ok(tekst.includes('"title":"COACH"') && !tekst.includes("DomotiApp Coach"), `${taal}: COACH`);
  }
  assert.ok(lees("coach.py").includes('{"title": "COACH", "message": message, "data": melding_data(PANEL_URL_PATH, plek)}'),
    "een melding van het systeem: COACH, en sinds v0.232.0 met waar tikken heen gaat");
  assert.ok(lees("monitor.py").includes('{"title": "COACH", "message": message,'));
  // De fabrikant blijft tot elke klant een lovelace heeft die COACH kent: de kaarten zoeken erop.
  // Sinds v0.225.0 COACH: elke klant met een coach had toen een lovelace die beide namen kent.
  assert.ok(lees("entiteit.py").includes('manufacturer="COACH",') && !lees("entiteit.py").includes('manufacturer="DomotiApp Coach"'),
    "de fabrikant is COACH");
  assert.ok(lees("../../hacs.json").includes('"name": "COACH"'));
  // Het logo van COACH (v0.223.0): de kop, Coach Assist, het rapport, en de merkbeelden voor Home Assistant.
  assert.ok(lees("frontend/src/theme.js").includes('new URL("../img/coach.png", import.meta.url)'));
  assert.ok(lees("frontend/src/header.js").includes('<img src="${LOGO_URL}"'));
  assert.ok(lees("frontend/src/tickets-sheet.js").includes('<img class="logo" src="${LOGO_URL}"'));
  assert.ok(lees("frontend/src/views/history.js").includes("logoUrl: LOGO_URL"));
  const zelfde = (a, b) => readFileSync(new URL(`../custom_components/domotiapp_coach/${a}`, import.meta.url))
    .equals(readFileSync(new URL(`../custom_components/domotiapp_coach/${b}`, import.meta.url)));
  assert.ok(zelfde("frontend/img/coach.png", "brand/icon.png") && zelfde("brand/logo@2x.png", "brand/icon@2x.png"),
    "overal hetzelfde logo");
});

const Meldingen = geregistreerd.get("dac-view-notifications");
assert.ok(Meldingen, "het meldingenscherm hoort zich te registreren");

proef("meldingen worden per dag gegroepeerd, de nieuwste eerst", () => {
  const nu = new Date(2026, 8, 6, 8, 0);
  const groepen = groepeer([
    { at: "2026-09-06T04:44:00", message: "Ford aan Laadpaal is vol." },
    { at: "2026-09-05T13:40:00", message: "De accustand van Ford meldt al 10 minuten niets." },
    { at: "2026-09-05T11:10:00", message: "De status van Laadpaal meldt al 10 minuten niets." },
    { at: "2026-09-04T19:01:00", message: "De coach wil laden maar weet niet hoe vol hij is." },
    { at: "", message: "zonder tijd hoort er niet in" },
  ], nu);
  assert.deepEqual(groepen.map((g) => g.kop), ["Vandaag", "Gisteren", "vrijdag 4 september"]);
  assert.deepEqual(groepen[1].rijen.map((r) => r.tijd), ["13:40", "11:10"]);
  assert.equal(groepen[0].rijen[0].tekst, "Ford aan Laadpaal is vol.");
  assert.equal(groepen[0].rijen[0].soort, "melding", "zonder kind is het een melding van vroeger");
  const besluit = groepeer([
    { at: "2026-09-05T09:42:00", message: "Laadpaal: laden op 6 A. Er is 0,3 kW zon over.", kind: "besluit" },
  ], nu)[0].rijen[0];
  assert.equal(besluit.soort, "besluit", "wat de coach deed heet een besluit");
  assert.equal(dagkop(new Date(2025, 11, 24), nu), "woensdag 24 december 2025", "een ander jaar krijgt het jaar erbij");
});

// De eigenaar op 05-09-2026: "dat je op normale en kritieke meldingen kan filteren
// en op de tijd."
proef("het filter zeeft op soort en op dag", () => {
  const nu = new Date(2026, 8, 6, 8, 0);
  const items = [
    { at: "2026-09-06T04:44:00", message: "Ford aan Laadpaal is vol." },
    { at: "2026-09-05T13:40:00", message: "De accustand van Ford meldt al 10 minuten niets.", kind: "kritiek" },
    { at: "2026-09-05T09:42:00", message: "Laadpaal: laden op 6 A.", kind: "besluit" },
    { at: "2026-09-04T19:01:00", message: "De coach wil laden maar weet niet hoe vol hij is.", kind: "kritiek" },
  ];
  assert.equal(zeef(items).length, 4, "zonder filter blijft alles staan");
  assert.deepEqual(zeef(items, { soort: "besluit" }).map((i) => i.at), ["2026-09-05T09:42:00"]);
  assert.equal(zeef(items, { soort: "melding" }).length, 3, "meldingen zijn alles behalve besluiten, kritiek erbij");
  assert.deepEqual(zeef(items, { soort: "kritiek" }).map((i) => i.at),
    ["2026-09-05T13:40:00", "2026-09-04T19:01:00"]);
  assert.deepEqual(zeef(items, { dag: "2026-09-05" }).map((i) => i.at),
    ["2026-09-05T13:40:00", "2026-09-05T09:42:00"], "één dag");
  assert.deepEqual(zeef(items, { soort: "kritiek", dag: "2026-09-05" }).map((i) => i.at),
    ["2026-09-05T13:40:00"], "soort en dag samen");
  assert.deepEqual(dagen(items, nu), [
    { sleutel: "2026-09-06", kop: "Vandaag" },
    { sleutel: "2026-09-05", kop: "Gisteren" },
    { sleutel: "2026-09-04", kop: "vrijdag 4 september" },
  ], "de dagkeuze kent elke dag één keer, de nieuwste eerst");
});

// Meldingen in groepen die uitklappen (v0.133.2). De eigenaar op 19-10-2026: "ik wil wel bij
// meldingen dat je alles groepeert en alles kan uitklappen, nu staat alles op een vaste
// positie onder elkaar en wordt het onoverzichtelijk."
proef("Meldingen: vier groepen die uitklappen, met de stand in de kop (v0.133.2)", async () => {
  const { geschiedenisStand, STANDAARD_OPEN } = await import("../custom_components/domotiapp_coach/frontend/src/views/notifications.js");
  const html = Object.create(Meldingen.prototype).render();
  for (const groep of ["wie", "herinnering", "waarschuwingen", "geschiedenis"]) {
    assert.ok(html.includes(`<details class="groep" data-groep="${groep}"`), `de groep ${groep}`);
  }
  for (const id of ["belasting", "verbruik", "warmte", "stekker"]) {
    assert.ok(html.includes(`<details class="blok sub" id="${id}" hidden>`) && html.includes(`id="stand-${id}"`), `${id} klapt apart uit`);
  }
  assert.deepEqual(STANDAARD_OPEN, { wie: false, herinnering: false, waarschuwingen: false, geschiedenis: true });
  const nu = new Date(2026, 9, 20, 12, 0);
  assert.equal(geschiedenisStand([], nu), "Niets vandaag");
  assert.equal(geschiedenisStand([
    { at: "2026-10-20T09:00:00", message: "a", kind: "kritiek" },
    { at: "2026-10-20T10:00:00", message: "b" },
    { at: "2026-10-19T10:00:00", message: "c" },
  ], nu), "2 vandaag, 1 kritiek");
  // De stand in de kop: wie, de herinnering, en hoeveel waarschuwingen aan staan.
  const tekst = new Map();
  const knoop = (id) => ({ hidden: false, textContent: "", classList: { toggle() {} }, set text(v) { tekst.set(id, v); } });
  const knopen = new Map(["#stand-wie", "#stand-herinnering", "#stand-waarschuwingen", "#stand-geschiedenis", "#waarschuwingen",
    "#belasting", "#verbruik", "#warmte", "#stekker", "#stand-belasting", "#stand-verbruik", "#stand-warmte", "#stand-stekker"]
    .map((id) => [id, knoop(id)]));
  knopen.get("#warmte").hidden = true;
  knopen.get("#stekker").hidden = true;
  const el = Object.create(Meldingen.prototype);
  el.$ = (id) => knopen.get(id) ?? null;
  el.hass_ = { user: { is_admin: false } };
  el.geladen_ = true;
  el.items_ = [];
  el.settings_ = { notifications: { people: [{ target: "mobile_app_a" }, { target: "mobile_app_b" }],
    load_alert: { enabled: true }, usage_alert: { enabled: false } }, reminders: {} };
  el.paintStanden_();
  assert.equal(knopen.get("#stand-wie").textContent, "2 personen");
  assert.equal(knopen.get("#stand-herinnering").textContent, "Niets ingesteld");
  assert.equal(knopen.get("#stand-waarschuwingen").textContent, "1 van 2 aan", "alleen de waarschuwingen die er zijn");
  assert.equal(knopen.get("#stand-belasting").textContent, "aan");
  assert.equal(knopen.get("#stand-verbruik").textContent, "uit");
});

// De eigenaar op 10-10-2026: "ook wil ik een melding kunnen laten sturen wanneer de
// temperatuur te hoog is en dat je zelf een doel kan instellen zoals boven x dan melding."
proef("Thuisbatterij te warm in Meldingen: alleen met een batterij, en de hint zegt wat er nog moet (v0.108.0)", () => {
  const knoop = () => ({ hidden: false, value: "", textContent: "", attrs: {}, setAttribute(n, v) { this.attrs[n] = v; } });
  const knopen = new Map(["#warmte", "#warmte-aan", "#warmte-velden", "#warmte-grens", "#warmte-grens-hint"].map((k) => [k, knoop()]));
  const el = Object.create(Meldingen.prototype);
  el.$ = (kiezer) => knopen.get(kiezer) ?? null;
  el.hass_ = { user: { is_admin: true }, states: { "sensor.accu_temp": { state: "28.0" } } };
  el.settings_ = { devices: [{ type: "laadpaal" }], notifications: {} };
  el.paintWarmte_();
  assert.equal(knopen.get("#warmte").hidden, true, "zonder thuisbatterij geen blok");

  const accu = { type: "thuisbatterij", name: "Accu", entities: {} };
  el.settings_ = { devices: [accu], notifications: { temp_alert: { enabled: false, max_c: null } } };
  el.paintWarmte_();
  // Sinds v0.186.0 weg zonder temperatuursensor: de eigenaar op 30-10-2026 bij een Growatt zonder.
  assert.equal(knopen.get("#warmte").hidden, true, "zonder temperatuursensor geen blok");

  accu.entities.temperature = "sensor.accu_temp";
  el.paintWarmte_();
  assert.equal(knopen.get("#warmte").hidden, false);
  assert.equal(knopen.get("#warmte-aan").attrs["aria-checked"], "false");
  assert.equal(knopen.get("#warmte-velden").hidden, true, "uit: geen grens te zien");
  el.settings_.notifications.temp_alert.enabled = true;
  el.paintWarmte_();
  assert.equal(knopen.get("#warmte-velden").hidden, false);
  assert.equal(knopen.get("#warmte-grens").value, "", "geen grens die niemand koos");
  assert.equal(knopen.get("#warmte-grens-hint").textContent, "Vul in boven welke temperatuur je een bericht wilt.");

  el.settings_.notifications.temp_alert.max_c = 45;
  el.paintWarmte_();
  assert.equal(knopen.get("#warmte-grens").value, 45);
  assert.equal(knopen.get("#warmte-grens-hint").textContent, "Nu 28 °C.");

  el.hass_.user.is_admin = false;
  el.paintWarmte_();
  assert.equal(knopen.get("#warmte").hidden, false, "sinds v0.114.0 ook voor de bewoner, net als de andere meldingen");
});

proef("het scherm tekent een kop per dag en een rij per melding", () => {
  const knopen = new Map();
  const maak = () => {
    const kinderen = [];
    return {
      className: "", textContent: "", kinderen,
      append(...items) { kinderen.push(...items); },
      replaceChildren(...items) { kinderen.length = 0; kinderen.push(...items); },
    };
  };
  knopen.set("#lijst", maak());
  globalThis.document.createElement = () => maak();
  const el = Object.create(Meldingen.prototype);
  el.$ = (kiezer) => knopen.get(kiezer) ?? null;
  el.$$ = () => [];
  el.geladen_ = true;
  el.filter_ = { soort: "alles", dag: "" };
  // Een dag binnen de twee weken die de geschiedenis toont (v0.101.5).
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const dag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  el.items_ = [
    { at: `${dag}T13:40:00`, message: "De accustand van Ford meldt al 10 minuten niets.", kind: "kritiek" },
    { at: `${dag}T11:10:00`, message: "De status van Laadpaal meldt al 10 minuten niets." },
    { at: `${dag}T09:42:00`, message: "Laadpaal: laden op 6 A.", kind: "besluit" },
  ];
  el.paint_();
  // Sinds v0.133.2 is elke dag een blok dat uitklapt: een kop met het aantal, en de rijen erin.
  const lijst = knopen.get("#lijst").kinderen;
  assert.equal(lijst.length, 1, "één dag");
  assert.equal(lijst[0].className, "dag");
  assert.equal(lijst[0].open, true, "zonder meldingen van vandaag staat de eerste dag open");
  const dagblok = lijst[0].kinderen;
  assert.equal(dagblok.length, 4, "een kop en drie rijen");
  assert.deepEqual(dagblok[0].kinderen.map((k) => k.textContent), ["Gisteren", "3, 1 kritiek"]);
  assert.equal(dagblok[1].className, "rij kritiek", "kritiek valt op");
  assert.equal(dagblok[2].className, "rij melding", "een melding krijgt een kader");
  assert.equal(dagblok[3].className, "rij besluit", "een besluit staat er kaal tussen");
  // Vóór de volgende paint_, want die leegt dezelfde kinderen-lijst.
  assert.deepEqual(dagblok[1].kinderen.map((k) => k.textContent),
    ["13:40", "De accustand van Ford meldt al 10 minuten niets."]);

  el.filter_ = { soort: "kritiek", dag: "" };
  el.paint_();
  assert.equal(knopen.get("#lijst").kinderen[0].kinderen.length, 2, "met het filter op kritiek blijft één rij over");
  el.filter_ = { soort: "kritiek", dag: "2026-09-04" };
  el.paint_();
  assert.match(knopen.get("#lijst").kinderen[0].textContent, /aan dit filter/, "een leeg filter zegt dat het het filter is");
  el.filter_ = { soort: "alles", dag: "" };

  el.items_ = [];
  el.paint_();
  assert.match(knopen.get("#lijst").kinderen[0].textContent, /twee weken niets gemeld/, "leeg is een zin, geen leeg scherm");
});

// --- Bespaard: de laadbeurten opgeteld --------------------------------------
//
// De eigenaar op 05-09-2026: "een overzichtje wat we hebben bespaard, per dag, week,
// maand, jaar, van elk apparaat." Het rekenwerk per beurt zit in de coach; hier
// wordt alleen opgeteld, en een beurt zonder prijs telt niet mee in het geld.

const { beurtenIn, totalen, perApparaat, opmerking, woorden, soort, delen } = await import(
  "../custom_components/domotiapp_coach/frontend/src/savings.js"
);

// De eigenaar op 07-09-2026, bij de eerste vaatwasserbeurt onder Bespaard: "hij heeft
// het hier over de paal, maar dat moet vaatwasser zijn. Ook kan je niet een
// vaatwasser inpluggen."
proef("de woorden van Bespaard volgen wat er in de lijst staat", () => {
  const auto = { kind: "laden", name: "Laadpaal" };
  const oud = { name: "Laadpaal" };
  const vaat = { kind: "programma", name: "Vaatwasser" };
  assert.equal(soort(oud), "laden", "een beurt van voor v0.57.2 is een laadbeurt");
  assert.deepEqual([woorden([auto]).wanneer, woorden([auto]).hoeveel, woorden([auto]).vanaf],
    ["Ingeplugd", "Geladen", "Vanaf inpluggen"]);
  assert.deepEqual([woorden([vaat]).wanneer, woorden([vaat]).hoeveel, woorden([vaat]).vanaf],
    ["Vrijgegeven", "Verbruikt", "Meteen starten"]);
  assert.ok(!woorden([vaat]).uitleg.includes("paal") && !woorden([vaat]).uitleg.includes("inplug"),
    "over een vaatwasser geen paal en geen inpluggen");
  assert.deepEqual([woorden([auto, vaat]).wanneer, woorden([auto, vaat]).hoeveel, woorden([auto, vaat]).vanaf],
    ["Vanaf", "Verbruikt", "Zonder coach"]);
  assert.equal(woorden([]).wanneer, "Ingeplugd");
  assert.equal(opmerking({ ...vaat, resumed: true, ref_price: null, price_unknown: true, complete: true }),
    "na een herstart, prijs bij vrijgeven onbekend");
});

proef("bespaard telt per periode en per apparaat op, zonder verzonnen geld", () => {
  const beurten = [
    { id: "a:1", device: "a", name: "Laadpaal", plugged_at: "2026-09-04T19:01:00", ended: "2026-09-06T04:09:00",
      kwh: 66.1, solar_kwh: 6.9, paid: 9.5, ref_price: 0.36, ref_cost: 23.8, saved: 14.3, solar_saved: 1.3, price_unknown: false, complete: true },
    { id: "a:2", device: "a", name: "Laadpaal", plugged_at: "2026-09-02T18:00:00", ended: "2026-09-03T05:00:00",
      kwh: 20, solar_kwh: 0, paid: 4, ref_price: 0.3, ref_cost: 6, saved: 2, price_unknown: false, complete: true },
    { id: "b:1", device: "b", name: "Vaatwasser", plugged_at: "2026-09-05T20:00:00", ended: null,
      kwh: 1.2, solar_kwh: 0, paid: 0, ref_price: null, ref_cost: null, saved: null, price_unknown: true, complete: false },
  ];
  const week = beurtenIn(beurten, new Date(2026, 8, 5), new Date(2026, 8, 7));
  assert.deepEqual(week.map((b) => b.id), ["a:1", "b:1"], "een beurt valt op zijn eind, of op nu als hij loopt; de nieuwste eerst");
  const t = totalen(week);
  assert.equal(t.beurten, 2);
  assert.ok(Math.abs(t.kwh - 67.3) < 1e-9, "de kilowatturen tellen altijd mee");
  assert.equal(t.saved, 14.3, "het geld alleen van beurten met een prijs");
  assert.ok(Math.abs(t.solar_saved - 1.3) < 1e-9 && Math.abs(t.wait_saved - 13) < 1e-9, "bespaard in twee delen: door de zon en door te wachten");
  assert.deepEqual(delen(beurten[1]), { zon: null, wachten: 2 }, "een beurt van voor v0.60.0 kent het zondeel niet; toen was bespaard alleen het wachten");
  assert.deepEqual(delen(beurten[2]), { zon: null, wachten: null }, "zonder prijs geen delen");
  assert.equal(t.onbekend, 1);
  assert.equal(t.lopend, 1);
  const per = perApparaat(beurtenIn(beurten, new Date(2026, 8, 1), new Date(2026, 8, 8)));
  assert.deepEqual(per.map((a) => [a.name, a.beurten, a.saved]), [["Laadpaal", 2, 16.3], ["Vaatwasser", 1, 0]]);
  assert.equal(opmerking(beurten[2]), "loopt nog, prijs onbekend");
  assert.equal(opmerking({ ...beurten[2], complete: true }), "prijs onbekend");
  assert.equal(opmerking({ ...beurten[0], resumed: true }), "na een herstart");
  assert.equal(opmerking({ ...beurten[0], resumed: true, ref_price: null, saved: null, price_unknown: true }),
    "na een herstart, prijs bij inpluggen onbekend", "midden in een beurt ingestapt: geen ijkpunt");
  assert.equal(opmerking(beurten[0]), "");
});

// --- de programmatabel in Apparaten: een gemeten rij staat op slot ----------
//
// De eigenaar op 07-09-2026, na de eerste echte beurt: "er staan nog wel mijn dingen
// in; moeten we niet iets maken dat als hij het gemeten heeft, dat dan
// geblokkeerd wordt tot je het wist?"

proef("een gemeten programma toont de meting, staat op slot en heeft wissen en overnemen", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = {
    devices: [{ id: "vw", type: "vaatwasser", brand: "overig", name: "Vaatwasser", controllable: true, entities: {}, programs: [] }],
    program_measured: [{ device: "vw", key: "kurz_60", minutes: 90, kwh: 0.825, peak_w: 2264, runs: 1, profile: [] }],
  };
  const html = el.programsHtml_(el.draft_.devices[0], 0);
  const rijen = html.split("<tr").slice(1);
  const gemeten = rijen.find((r) => r.includes('class="locked"'));
  assert.ok(gemeten, "de gemeten rij heeft de klasse locked");
  assert.ok(gemeten.includes("kurz_60") || gemeten.includes("Express"), "en is Express 60");
  assert.equal((gemeten.match(/ disabled/g) ?? []).length, 3, "duur, energie en piek staan op slot");
  assert.ok(gemeten.includes('value="90"') && gemeten.includes('value="0.83"') && gemeten.includes('value="2264"'),
    "de velden tonen de meting, niet de opgave");
  assert.ok(gemeten.includes("data-prog-take") && gemeten.includes("data-prog-forget"), "overnemen en wissen");
  const vrij = rijen.filter((r) => !r.includes('class="locked"'));
  assert.ok(vrij.length >= 1 && vrij.every((r) => !r.includes(" disabled")), "de andere rijen zijn gewoon te bewerken");
  assert.ok(html.includes("staat op slot"), "en de uitleg zegt het");
});

// De eerste woning op 29-09-2026: de schakelaar van de meetstekker onder de vaatwasser
// stond als vrijgaveschakelaar, en de coach zette na elke beurt de stroom eraf.
// Apparaten zegt het nu op de ingeklapte regel (v0.101.11).

proef("een vrijgaveschakelaar op de eigen stekker geeft een waarschuwing in Apparaten", async () => {
  const { releaseOnOwnPlug } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const registratie = {
    "sensor.vw_vermogen": { device_id: "stekker" },
    "switch.vw_stekker": { device_id: "stekker" },
    "switch.keukenknop": { device_id: "knop" },
    "input_boolean.vw": {},
  };
  const vw = { id: "vw", type: "vaatwasser", brand: "overig", name: "Vaatwasser", controllable: true,
               entity: "sensor.vw_vermogen", entities: { release_switch: "switch.vw_stekker" }, programs: [] };
  assert.deepEqual(releaseOnOwnPlug(vw, registratie), ["release_switch"], "de stekker zelf");
  assert.deepEqual(releaseOnOwnPlug({ ...vw, entities: { release_now_switch: "switch.vw_stekker" } }, registratie),
    ["release_now_switch"], "ook voor nu starten");
  assert.deepEqual(releaseOnOwnPlug({ ...vw, entities: { release_switch: "switch.keukenknop" } }, registratie), [],
    "een schakelaar op een ander apparaat is goed");
  assert.deepEqual(releaseOnOwnPlug({ ...vw, entities: { release_switch: "input_boolean.vw" } }, registratie), [],
    "een helper is goed");
  assert.deepEqual(releaseOnOwnPlug(vw, undefined), [], "zonder registratie weet het paneel het niet");
  assert.deepEqual(releaseOnOwnPlug({ ...vw, entity: "" }, registratie), [], "zonder vermogenssensor niets te vergelijken");

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.hass_ = { entities: registratie };
  el.draft_ = { devices: [vw] };
  const regel = el.summary_(vw);
  assert.ok(regel.warn && regel.text.includes("stekker zelf") && regel.text.includes("stroom"), regel.text);
  const goed = { ...vw, entities: { release_switch: "input_boolean.vw" } };
  el.draft_ = { devices: [goed] };
  assert.ok(!el.summary_(goed).warn, "met een helper geen waarschuwing");
});

// De eigenaar op 29-09-2026: "bij het toevoegen van een vaatwasser: moet eerst
// vrijgegeven worden. Als je die aanzet verschijnt er een invulveld voor je helper of
// knop, en de kaart toont Ingeruimd en dicht. Staat het vinkje uit, dan mag de
// vaatwasser gewoon draaien met de coach als de klep dicht zit, en dan heb je ook
// geen knop vrijgeven op de kaart." (v0.102.0)

proef("moet eerst vrijgegeven worden: aan toont de vrijgavevelden, uit is klep dicht", async () => {
  const { needsRelease, canSkipRelease, brandFields, missingForControl } =
    await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const hc = { id: "vw", type: "vaatwasser", brand: "home_connect", name: "Vaatwasser", controllable: true,
               entity: "sensor.vw_vermogen", entities: { start: "button.vw_start", status: "sensor.vw_status",
               program: "select.vw_programma" }, programs: [] };
  const sleutels = (d) => brandFields(d).map((f) => f.key);
  assert.equal(canSkipRelease(hc), true, "Home Connect ziet de klep en kan starten");
  assert.equal(needsRelease(hc), true, "zonder keuze: eerst vrijgeven, zoals altijd");
  assert.ok(["release_switch", "release_now_switch", "release_button"].every((k) => sleutels(hc).includes(k)),
    "met vrijgave: schakelaar, nu starten en knop");
  const klep = { ...hc, release_required: false };
  assert.equal(needsRelease(klep), false, "vinkje uit: geen vrijgaveknop op de kaart");
  assert.ok(!sleutels(klep).some((k) => k.startsWith("release_")), "en geen vrijgavevelden");
  assert.ok(sleutels(klep).includes("door"), "de deurstand blijft");
  assert.deepEqual(missingForControl(klep), ["Deurstand"], "en is dan nodig");
  assert.deepEqual(missingForControl({ ...klep, entities: { ...klep.entities, door: "binary_sensor.vw_deur" } }), []);
  const dom = { id: "d", type: "vaatwasser", brand: "overig", controllable: true, entity: "sensor.d", entities: {},
                release_required: false };
  assert.equal(canSkipRelease(dom), false, "een domme vaatwasser ziet de klep niet en kan niet starten");
  assert.equal(needsRelease(dom), true, "dus die vraagt altijd om een vrijgave");
  assert.ok(sleutels(dom).includes("release_button"), "met de knop erbij");

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.draft_ = { devices: [hc, dom], installation: {} };
  // Sinds v0.114.0 in Instellen op de kaart, en niet meer onder Apparaten.
  assert.ok(!el.controlHtml_(hc, 0).includes("release_required"), "niet meer onder Apparaten");
  const vrij = nepVelden(voorkeurHtml(hc));
  assert.ok(vrij.veld("data-vk", "release_required"), "het vinkje staat in Instellen bij Home Connect");
  vulVoorkeuren(vrij, hc);
  assert.equal(vrij.veld("data-vk", "release_required").checked, true, "standaard aan");
  vrij.veld("data-vk", "release_required").checked = false;
  assert.deepEqual(voorkeurWijziging(vrij.veld("data-vk", "release_required")), { release_required: false });
  assert.equal(voorkeurHtml(dom), "", "en niet bij een domme vaatwasser");
  assert.equal(heeftVoorkeuren(dom), false);

  // De accu als derde bron (v0.281.0): het vinkje Mag uit de accu alleen met een thuisbatterij in huis, ook bij een
  // domme vaatwasser, standaard aan; en Mag uitlopen tot bij een programma, niet bij een laadpaal of boiler.
  assert.ok(!voorkeurHtml(hc).includes("battery_source"), "zonder accu in huis geen vinkje");
  assert.equal(heeftVoorkeuren(dom, { metAccu: true }), true, "met een accu wel, ook bij een domme vaatwasser");
  const accuVeld = nepVelden(voorkeurHtml(dom, { metAccu: true }));
  assert.ok(accuVeld.veld("data-vk", "battery_source"), "het vinkje Mag uit de accu");
  vulVoorkeuren(accuVeld, dom);
  assert.equal(accuVeld.veld("data-vk", "battery_source").checked, true, "standaard aan");
  accuVeld.veld("data-vk", "battery_source").checked = false;
  assert.deepEqual(voorkeurWijziging(accuVeld.veld("data-vk", "battery_source")), { battery_source: false });
  const metBeide = voorkeurHtml(hc, { metAccu: true });
  assert.ok(metBeide.includes("release_required") && metBeide.includes("battery_source"), "Home Connect: allebei");
  assert.ok(timesFor({ type: "vaatwasser" }).some((tijd) => tijd.key === "may_overrun"), "uitloop bij een vaatwasser");
  assert.ok(timesFor({ type: "wasmachine" }).some((tijd) => tijd.key === "may_overrun"), "en een wasmachine");
  assert.ok(!timesFor({ type: "laadpaal" }).some((tijd) => tijd.key === "may_overrun"), "niet bij een laadpaal");
  assert.ok(!timesFor({ type: "airco" }).some((tijd) => tijd.key === "may_overrun"), "en niet bij een airco");

  // Welke druk telt: de soorten van de knop zelf, en leeg is elke druk.
  el.hass_ = { states: { "event.knop": { state: "unknown", attributes: { event_types: ["single", "double", "long"] } } } };
  const knop = { ...hc, entities: { ...hc.entities, release_button: "event.knop" }, release_press: "double" };
  const html = el.pressHtml_(knop, 0);
  assert.ok(html.includes('<option value="">Elke druk</option>') || html.includes('value=""'), html);
  assert.ok(["single", "double", "long"].every((s) => html.includes(`value="${s}"`)), html);
  assert.ok(html.includes('value="double" selected'), "de gekozen soort staat geselecteerd");
  assert.equal(el.pressHtml_(hc, 0), "", "zonder knop geen keuze");
});

// Een nu-startknop naast de vrijgaveknop (v0.204.0): in een klantwoning op 06-11-2026 een knop met
// twee knoppen naast de vaatwasser, de ene om vrij te geven en de andere om meteen te starten.

proef("de nu-startknop: een eigen veld met een eigen soort druk, en een knop bij een schakelaar", async () => {
  const { brandFields, RELEASE_KEYS, PRESS_KEYS, releaseSwitchIsButton } =
    await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const sleutels = (d) => brandFields(d).map((f) => f.key);
  const vaat = (brand, type = "vaatwasser") => ({ id: "v", type, brand, controllable: true, entities: {}, programs: [] });
  for (const d of [vaat("home_connect"), vaat("overig"), vaat("miele", "wasmachine"), vaat("overig", "droger")]) {
    assert.ok(sleutels(d).includes("release_now_button"), `${d.type} ${d.brand}: het veld staat er`);
    assert.ok(sleutels(d).indexOf("release_now_button") === sleutels(d).indexOf("release_button") + 1,
      `${d.type} ${d.brand}: direct na de vrijgaveknop`);
  }
  assert.ok(RELEASE_KEYS.includes("release_now_button"), "weg als er niet vrijgegeven hoeft te worden");
  assert.deepEqual(PRESS_KEYS, { release_button: "release_press", release_now_button: "release_now_press" });
  assert.deepEqual(releaseSwitchIsButton({ entities: { release_now_switch: "event.keuken_knop_2" } }), ["release_now_switch"]);
  assert.deepEqual(releaseSwitchIsButton({ entities: { release_switch: "input_button.vw" } }), ["release_switch"]);
  assert.deepEqual(releaseSwitchIsButton({ entities: { release_switch: "input_boolean.vw", release_now_button: "event.k" } }), []);

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.hass_ = { states: { "event.knop": { state: "unknown", attributes: { event_types: ["multi_press_1", "multi_press_2", "long_press"] } } } };
  const knop = { ...vaat("overig"), entities: { release_button: "event.knop", release_now_button: "event.knop" },
                 release_press: "multi_press_1", release_now_press: "multi_press_2" };
  const vrij = el.pressHtml_(knop, 0, "release_button");
  const nu = el.pressHtml_(knop, 0, "release_now_button");
  assert.ok(vrij.includes('value="multi_press_1" selected') && vrij.includes('data-release-press="release_press"'), vrij);
  assert.ok(nu.includes('value="multi_press_2" selected') && nu.includes('data-release-press="release_now_press"'), nu);
  assert.ok(!vrij.includes('id="press-release_now_button-0"') && nu.includes('id="press-release_now_button-0"'),
    "twee keuzelijsten met elk een eigen id");
  assert.equal(el.pressHtml_({ ...knop, entities: { release_button: "event.knop" } }, 0, "release_now_button"), "",
    "zonder nu-startknop geen keuze");
  assert.ok(String(el.summary_({ ...vaat("overig"), entity: "sensor.v", entities: { release_now_switch: "event.knop" } })?.text)
    .includes("Nu-startknop"), "een knop bij Schakelaar nu starten: het paneel zegt het");
});

// De eigenaar op 16-09-2026: "ik wil een optie hebben op de kaart dat ik kan aangeven
// tot hoever de bus laadt. Mijne laadt tot 80% namelijk maar ik kan hem ook op
// 100% instellen."

proef("het autoprofiel heeft een doel, standaard 100, en een lege invoer is geen nul", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  const paal = {
    id: "paal", type: "laadpaal", brand: "easee", name: "Laadpaal", controllable: true,
    entities: {}, cars: [{ id: "auto", name: "Bus", capacity_kwh: 19.7, phases: "three", max_amps: 0 }],
  };
  // Sinds v0.114.0 in Instellen op de kaart van de paal, niet meer onder Apparaten.
  assert.ok(!el.carsHtml_(paal, 0).includes('data-car-field="target_percent"'), "niet meer onder Apparaten");
  const html = voorkeurHtml(paal);
  assert.ok(html.includes('data-vk-auto="auto:target_percent"'), "het veld staat in Instellen");
  assert.ok(html.includes("Bus: laadt tot (%)"), "en heet naar wat het doet, met de naam van de auto");
  // Een auto zonder het veld is een oude instelling: die laadt gewoon vol.
  const velden = nepVelden(html);
  vulVoorkeuren(velden, paal);
  assert.equal(velden.veld("data-vk-auto", "auto:target_percent").value, 100, "zonder ingevuld doel staat er 100");
  vulVoorkeuren(velden, { ...paal, cars: [{ ...paal.cars[0], target_percent: 80 }] });
  assert.equal(velden.veld("data-vk-auto", "auto:target_percent").value, 80, "en een ingevuld doel staat er zoals het is");
  // De server weigert alles onder de 10, dus een veld dat leeggemaakt wordt mag
  // geen nul opleveren: dat zou een foutmelding geven over iets wat de klant
  // niet deed.
  assert.ok(html.includes('min="10"') && html.includes('max="100"'), "de invoer blijft binnen bereik");
  const veld = velden.veld("data-vk-auto", "auto:target_percent");
  veld.value = "";
  assert.equal(voorkeurWijziging(veld), null, "leeg is niets om op te slaan");
  veld.value = "5";
  assert.deepEqual(voorkeurWijziging(veld), { cars: [{ id: "auto", target_percent: 10 }] }, "en onder de 10 wordt 10");
});

// De herinnering om de auto aan te sluiten (v0.212.0): uit, vast of slim, in Instellen bij de paal, en een
// eigen soort in Meldingen die standaard aan staat, ook bij wie er al stond.
proef("de herinnering bij de paal: de velden, wat er zichtbaar is, en wat er naar de server gaat", async () => {
  const { HERINNERING_STANDAARD, HERINNERING_LEREN } = await import(
    "../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js"
  );
  assert.deepEqual(HERINNERING_STANDAARD, { mode: "uit", time: "21:00", below_percent: 50, reserve_percent: 10 },
    "dezelfde standaard als HERINNERING_STANDAARD in planner.py");
  assert.equal(HERINNERING_LEREN, 7, "en dezelfde zeven dagen als HERINNERING_LEREN");
  const paal = { id: "paal", type: "laadpaal", brand: "easee", name: "Laadpaal", controllable: true, entities: {},
                 cars: [{ id: "auto", name: "Bus", capacity_kwh: 65, phases: "three", max_amps: 16 }] };
  const html = voorkeurHtml(paal);
  assert.ok(html.includes('data-vk-herinnering="mode"') && html.includes('data-vk-herinnering="time"'), "de velden staan er");
  assert.ok(!voorkeurHtml({ ...paal, cars: [] }).includes("data-vk-herinnering"), "niet bij een paal zonder auto");
  const velden = nepVelden(html);
  const rij = (s) => velden.rijen.find((r) => r.sleutel === s);
  vulVoorkeuren(velden, paal);
  assert.equal(velden.veld("data-vk-herinnering", "mode").value, "uit", "zonder instelling uit");
  assert.equal(velden.veld("data-vk-herinnering", "time").value, "21:00");
  assert.ok(rij("herinnering_time").hidden && rij("herinnering_below").hidden && rij("herinnering_reserve").hidden,
    "uit: verder niets");
  vulVoorkeuren(velden, { ...paal, reminder: { mode: "vast", below_percent: 40 } });
  assert.equal(velden.veld("data-vk-herinnering", "below_percent").value, 40);
  assert.ok(!rij("herinnering_time").hidden && !rij("herinnering_below").hidden && rij("herinnering_reserve").hidden,
    "vast: de tijd en de drempel");
  const gebruik = [{ device: "paal", car: "auto", days: { "2026-11-01": 20, "2026-11-02": 22, "2026-11-03": 18 } }];
  vulVoorkeuren(velden, { ...paal, reminder: { mode: "slim" } }, null, null, gebruik);
  assert.ok(!rij("herinnering_reserve").hidden, "slim: ook de reserve");
  assert.equal(rij("herinnering_leren").textContent,
    "Nog aan het leren: 3 van 7 dagen gemeten. Tot dan geldt de accustand hierboven.");
  const week = { ...gebruik[0], days: Object.fromEntries([...Array(9)].map((_, i) => [`2026-11-0${i + 1}`, 20])) };
  vulVoorkeuren(velden, { ...paal, reminder: { mode: "slim" } }, null, null, [week]);
  assert.equal(rij("herinnering_leren").textContent, "Geleerd uit 9 dagen.");
  const modus = velden.veld("data-vk-herinnering", "mode");
  modus.value = "slim";
  assert.deepEqual(voorkeurWijziging(modus), { reminder: { mode: "slim" } }, "alleen wat veranderde");
  const tijd = velden.veld("data-vk-herinnering", "time");
  tijd.value = "20:30";
  assert.deepEqual(voorkeurWijziging(tijd), { reminder: { time: "20:30" } });
  tijd.value = "";
  assert.equal(voorkeurWijziging(tijd), null, "een lege tijd is niets om op te slaan");
  const onder = velden.veld("data-vk-herinnering", "below_percent");
  onder.value = "150";
  assert.deepEqual(voorkeurWijziging(onder), { reminder: { below_percent: 100 } });
  const { SOORTEN_INFO, krijgtSoort } = await import(
    "../custom_components/domotiapp_coach/frontend/src/views/notifications.js"
  );
  assert.ok(SOORTEN_INFO.some((s) => s.id === "herinnering"), "Herinneringen staat bij elke persoon");
  assert.equal(krijgtSoort({ kinds: { kritiek: false, melding: false } }, "herinnering"), true,
    "wie er al stond krijgt hem, ook met alles uit");
  assert.equal(krijgtSoort({ kinds: { herinnering: false } }, "herinnering"), false, "tenzij hij hem uitzette");
  assert.equal(krijgtSoort({ kinds: {} }, "besluit"), false, "besluiten blijven standaard uit");
});

proef("een nieuwe auto begint met het merk, en een Tesla krijgt de wekknop en de keuze", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  const paal = { id: "paal", type: "laadpaal", brand: "easee", name: "Laadpaal", controllable: true, entities: {} };
  const nieuw = el.carsHtml_({ ...paal, cars: [{ id: "a", name: "", capacity_kwh: 0, brand: "" }] }, 0);
  assert.ok(nieuw.includes('data-car-field="brand"'), "het merk staat er");
  assert.ok(!nieuw.includes('data-car-field="capacity_kwh"'), "en verder nog niets, tot het merk gekozen is");
  const ford = el.carsHtml_({ ...paal, cars: [{ id: "a", name: "Bus", capacity_kwh: 19.7, brand: "ford" }] }, 0);
  assert.ok(ford.includes('data-car-field="capacity_kwh"'), "een Ford heeft zijn velden");
  assert.ok(!ford.includes("data-car-wake="), "maar geen wekknop");
  const tesla = el.carsHtml_({ ...paal, cars: [{ id: "a", name: "Model Y", capacity_kwh: 75, brand: "tesla", wake_mode: "hourly" }] }, 0);
  assert.ok(tesla.includes("data-car-wake="), "een Tesla heeft de wekknop");
  // De keuze handmatig of elk uur is sinds v0.114.0 van de bewoner: Instellen.
  assert.ok(!tesla.includes("data-car-wake-mode"), "de keuze staat niet meer onder Apparaten");
  const teslaPaal = { ...paal, cars: [{ id: "a", name: "Model Y", brand: "tesla", wake_entity: "button.wake", wake_mode: "hourly" }] };
  const wek = nepVelden(voorkeurHtml(teslaPaal));
  assert.ok(wek.veld("data-vk-wek", "a:manual") && wek.veld("data-vk-wek", "a:hourly"), "en de keuze in Instellen");
  vulVoorkeuren(wek, teslaPaal);
  assert.equal(wek.veld("data-vk-wek", "a:hourly").attrs["aria-pressed"], "true", "met de gekozen stand ingedrukt");
  assert.deepEqual(voorkeurWijziging(wek.veld("data-vk-wek", "a:manual")), { cars: [{ id: "a", wake_mode: "manual" }] });
  assert.ok(!voorkeurHtml({ ...teslaPaal, cars: [{ ...teslaPaal.cars[0], wake_entity: "" }] }).includes("data-vk-wek"),
    "zonder wekknop valt er niets te kiezen");
  // Een profiel van voor er merken waren houdt zijn velden.
  const oud = el.carsHtml_({ ...paal, cars: [{ id: "a", name: "Bus", capacity_kwh: 19.7 }] }, 0);
  assert.ok(oud.includes('data-car-field="capacity_kwh"'));
  // De actieradius (v0.106.0) bij elk merk, bij een Tesla met de naam van zijn sensor.
  assert.ok(ford.includes('data-car-range="0:0"') && tesla.includes('data-car-range="0:0"'), "het veld voor de actieradius");
  assert.ok(tesla.includes('"Battery range"'), "bij een Tesla met de naam van de sensor");
  // De locatie en de kabel van de auto (v0.208.0), bij elk merk.
  assert.ok(ford.includes('data-car-location="0:0"') && tesla.includes('data-car-location="0:0"'), "het veld voor de locatie");
  assert.ok(ford.includes('data-car-plug="0:0"') && tesla.includes('data-car-plug="0:0"'), "en voor de kabel in de auto");
});

proef("de vakantiestand staat in het formulier en op de kaart", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  const accu = { id: "b", type: "thuisbatterij", brand: "anker", name: "Anker", controllable: true, entities: {},
    battery: { ...defaultBattery("anker"), holiday: true, holiday_max_percent: 60 } };
  // Sinds v0.114.0 in Instellen op de kaart van de batterij.
  assert.ok(!el.batteryHtml_(accu, 0).includes('data-bat-field="holiday"'), "niet meer onder Apparaten");
  const html = voorkeurHtml(accu);
  assert.ok(html.includes('data-vk-accu="holiday"') && html.includes('data-vk-accu="holiday_max_percent"'));
  const velden = nepVelden(html);
  vulVoorkeuren(velden, accu);
  const rij = velden.rijen.find((r) => r.sleutel === "holiday_max_percent");
  assert.equal(rij.hidden, false, "de grens is zichtbaar als de stand aanstaat");
  assert.equal(velden.veld("data-vk-accu", "holiday_max_percent").value, 60);
  vulVoorkeuren(velden, { ...accu, battery: { ...accu.battery, holiday: false } });
  assert.equal(rij.hidden, true, "en weg als hij uit staat");
  assert.equal(html.split('data-vk-accu="holiday_max_percent"').length - 1, 1, "de grens staat precies een keer in het formulier (23-09-2026: hij stond er twee keer)");
  assert.equal(html.split('data-vk-accu="holiday"').length - 1, 1, "de vink staat precies een keer");
  const rijen = batteryRows({ kind: "batterij", mode: "nul", mode_name: "Nul op de meter", holiday: true, ceiling: 60 });
  assert.ok(rijen.some((r) => r.label === "Vakantiestand" && r.text.includes("60%")), JSON.stringify(rijen));
});

// De eigenaar op 29-09-2026: "de coach moet niet meer de batterij sturen, dat vinkje moet
// theoretisch gewoon standaard aan staan" (v0.101.10).
proef("een nieuwe batterij doet standaard zelf nul op de meter, en het vinkje staat aan", async () => {
  assert.equal(defaultBattery("anker").self_zero, true);
  assert.equal(defaultBattery("overig").self_zero, true);
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  const nieuw = { id: "n", type: "thuisbatterij", brand: "anker", name: "", controllable: true, entities: {}, battery: {} };
  const html = el.batteryHtml_(nieuw, 0);
  assert.match(html, /data-bat-field="self_zero" data-index="0"\s+checked/, "het vinkje staat aan zonder dat er iets is opgeslagen");
  assert.ok(html.includes("Staat standaard aan"), "de uitleg zegt dat het standaard is");
  const uit = el.batteryHtml_({ ...nieuw, battery: { self_zero: false } }, 0);
  assert.doesNotMatch(uit, /data-bat-field="self_zero" data-index="0"\s+checked/, "uitgezet blijft uit");
});

// --- het plan van de batterij op de kaart ------------------------------------------
//
// De eigenaar op 22-09-2026: "ik kan nu niet zien wat de coach van plan is met
// de batterij." Uren met dezelfde stand worden één regel.
const { planRegels } = await import("../custom_components/domotiapp_coach/frontend/src/battery.js");

proef("het plan vat de uren samen per stand, met accustand, kWh en prijs", () => {
  const dag = new Date().toISOString().slice(0, 10);
  const uur = (h, mode, soc, grid = 0, price = 0.25) => ({
    start: `${dag}T${String(h).padStart(2, "0")}:00:00`, end: `${dag}T${String(h + 1).padStart(2, "0")}:00:00`,
    mode, soc, grid_kwh: grid, kwh: grid, price,
  });
  const regels = planRegels([
    uur(18, "nul", 80), uur(19, "nul", 70), uur(20, "nul", 60),
    uur(21, "netladen", 75, 2.1, 0.12), uur(22, "netladen", 90, 2.1, 0.14),
    uur(23, "nul", 85),
  ]);
  assert.equal(regels.length, 3);
  assert.equal(regels[0].label, "18:00 tot 21:00");
  assert.ok(regels[0].text.startsWith("nul op de meter"));
  assert.ok(regels[0].text.includes("60%"));
  assert.ok(regels[1].text.includes("van 60 naar 90%"), regels[1].text);
  assert.ok(regels[1].text.includes("4,2 kWh") && regels[1].text.includes("0,130"), regels[1].text);
  assert.deepEqual(planRegels([]), []);
  // Sinds v0.85.0 staat het plan niet meer op de kaart maar in de pop-up.
  const rijen = batteryRows({ kind: "batterij", mode: "nul", mode_name: "Nul op de meter", hours: [uur(18, "nul", 80)] });
  assert.ok(!rijen.some((r) => r.label === "Plan"), "het plan hoort in de pop-up, niet op de kaart");
});

// --- het plan van de batterij in een pop-up (v0.85.0) ------------------------------
//
// De eigenaar op 23-09-2026: "ik wil het plan van de accu net als de laadpaal
// hebben, zo'n pop-up; nu is de kaart best groot en onoverzichtelijk."
const { batterijVooruit, nachtConclusie } = await import("../custom_components/domotiapp_coach/frontend/src/battery.js");

proef("de pop-up van de batterij: vier vakken, een rij per uur, netladen gekleurd, morgen na middernacht", () => {
  const besluit = {
    kind: "batterij", soc: 62, capacity_kwh: 14.6, balance_kwh: 17.06, value: 0.301, buy_below: 0.2588,
    reason: "Hij houdt de meter op nul.",
    plan: "Tot morgenvroeg verwacht hij 15,7 kWh zon. Je houdt naar verwachting 17,1 kWh over in je accu.",
    hours: [
      { start: "2026-09-23T13:16:57.071", end: "2026-09-23T14:00:00", mode: "standby", kwh: 0, grid_kwh: 0, soc: 62, price: 0.1944 },
      { start: "2026-09-23T15:00:00", end: "2026-09-23T16:00:00", mode: "nul", kwh: 2.53, grid_kwh: 0, soc: 77, price: 0.253 },
      { start: "2026-09-23T19:00:00", end: "2026-09-23T20:00:00", mode: "nul", kwh: -0.32, grid_kwh: 0, soc: 92, price: 0.404 },
      { start: "2026-09-24T02:00:00", end: "2026-09-24T03:00:00", mode: "netladen", kwh: 2.1, grid_kwh: 2.1, soc: 90, price: 0.12 },
    ],
  };
  const v = batterijVooruit(besluit);
  const kop = Object.fromEntries(v.kop.map((k) => [k.label, `${k.waarde} | ${k.bij}`]));
  assert.equal(kop["Accu nu"], "62% | van 14,6 kWh");
  assert.equal(kop["Morgenvroeg"], "17,1 kWh | over na de nacht");
  assert.equal(kop["Van het net"], "2,1 kWh | gemiddeld € 0,120");
  // Sinds v0.102.3 onder welke prijs bijkopen loont, naast de prijs van nu; de
  // waarde per kWh in de batterij (€ 0,301) staat er niet meer.
  assert.equal(kop["Bijkopen loont"], "onder € 0,259 | nu € 0,194");
  assert.equal(kop["Een kWh erin"], undefined);
  assert.equal(v.uren.length, 4);
  assert.equal(v.uren[0].tijd, "13:16");
  assert.equal(v.uren[0].wat, "Standby");
  assert.equal(v.uren[1].wat, "Nul op de meter, 2,5 kWh erin");
  assert.equal(v.uren[2].wat, "Nul op de meter, 0,3 kWh eruit");
  assert.equal(v.uren[3].tijd, "morgen 02:00");
  assert.equal(v.uren[3].wat, "Laden van het net, 2,1 kWh van het net");
  const deels = batterijVooruit({ ...besluit, hours: [{ ...besluit.hours[3], kwh: 3.0, grid_kwh: 1.2 }] });
  assert.equal(deels.uren[0].wat, "Laden van het net, 3,0 kWh erin, waarvan 1,2 kWh van het net");
  assert.deepEqual(v.uren.map((u) => u.net), [false, false, false, true]);
  assert.equal(v.uren[3].soc, "90%");
  assert.equal(v.voet, besluit.plan);

  const tekort = batterijVooruit({ ...besluit, balance_kwh: -2.34, hours: [] });
  assert.equal(tekort.kop.find((k) => k.label === "Morgenvroeg").waarde, "−2,3 kWh");
  assert.equal(tekort.kop.find((k) => k.label === "Van het net").waarde, "niets");
  assert.equal(tekort.kop.find((k) => k.label === "Bijkopen loont").bij, "per kWh van het net", "zonder uren geen prijs van nu");
  assert.equal(batterijVooruit({ ...besluit, buy_below: null }).kop.find((k) => k.label === "Bijkopen loont"), undefined,
    "een volle batterij: geen vak");
  assert.equal(batterijVooruit({ kind: "laadpaal" }), null);
});

proef("op de kaart van de batterij staat van de nachtzin alleen de conclusie", () => {
  const plan = "Tot morgenvroeg verwacht hij 15,7 kWh zon, het huis vraagt 4,9 kWh en er zit 8,3 kWh in de batterij, goed voor 6,2 kWh na het verlies. Je houdt naar verwachting 17,1 kWh over in je accu.";
  assert.equal(nachtConclusie({ kind: "batterij", balance_kwh: 17.06, plan }), "Je houdt naar verwachting 17,1 kWh over in je accu.");
  assert.equal(nachtConclusie({ kind: "batterij", balance_kwh: -1, plan: "Tot morgenvroeg 1,5 kWh zon. Je komt naar verwachting 1,0 kWh tekort om de nacht te overbruggen; hij laadt bij als de stroom goedkoop genoeg is." }),
    "Je komt naar verwachting 1,0 kWh tekort om de nacht te overbruggen; hij laadt bij als de stroom goedkoop genoeg is.");
  // Zonder balans (geen rendement, geen accustand) blijft de zin zoals hij is.
  assert.equal(nachtConclusie({ kind: "batterij", plan: "Hij weet de accustand niet." }), "Hij weet de accustand niet.");
});

proef("de knop Wat gaat hij doen opent bij een batterij het plan per uur", async () => {
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js", import.meta.url), "utf-8");
  assert.ok(sheet.includes("batterijVooruit(this.besluit_)"));
});

// --- de prijsgrafiek in de pop-up (v0.86.0) ----------------------------------------
//
// De bewoner van de eerste woning op 23-09-2026, over evcc: "met groene balkjes
// laat hij precies zien welke (goedkope) uren hij gaat laden, en wat de
// gemiddelde prijs wordt." De eigenaar: "ook voor de batterij."
const { prijsBalken } = await import("../custom_components/domotiapp_coach/frontend/src/prijsgrafiek.js");

proef("de prijsgrafiek: groen waar hij laadt, het gemiddelde gewogen naar de kWh van het net", () => {
  const u = (h, price, groen, kwh) => ({ start: `2026-09-23T${String(h).padStart(2, "0")}:00:00`, end: `2026-09-23T${String(h + 1).padStart(2, "0")}:00:00`, price, groen, kwh });
  const b = prijsBalken([u(12, 0.30, false, 0), u(13, 0.20, true, 1), u(14, 0.10, true, 3), u(15, 0.40, false, 0)]);
  assert.deepEqual(b.balken.map((x) => x.groen), [false, true, true, false]);
  // (0,20 x 1 + 0,10 x 3) / 4 = 0,125, en niet het kale gemiddelde 0,15.
  assert.ok(Math.abs(b.gemiddeld - 0.125) < 1e-9, String(b.gemiddeld));
  assert.equal(b.kwh, 4);
  // Het duurste uur is het hoogste staafje en de nullijn ligt onderaan.
  const hoogste = b.balken.reduce((a, x) => (x.h > a.h ? x : a));
  assert.equal(hoogste.tip, "15:00 tot 16:00: € 0,400");
  assert.equal(b.nul, 96);
  // Een tijd onder elk derde hele uur.
  assert.deepEqual(b.balken.map((x) => x.label), ["12", "", "", "15"]);
  assert.match(b.balken[1].tip, /, laden$/);
});

proef("de prijsgrafiek: een negatieve prijs zakt onder de nullijn, zon telt niet mee in het gemiddelde", () => {
  const u = (h, price, groen, kwh) => ({ start: `2026-09-23T${String(h).padStart(2, "0")}:00:00`, price, groen, kwh });
  const b = prijsBalken([u(12, 0.2, false, 0), u(13, -0.1, true, 2)]);
  assert.ok(b.nul < 96 && b.balken[1].y === b.nul, "het negatieve staafje begint op de nullijn en gaat omlaag");
  // Een laaduur dat helemaal op zon draait: geen kWh van het net, dus geen prijs om te middelen.
  const zon = prijsBalken([u(12, 0.2, true, 0), u(13, 0.3, false, 0)]);
  assert.equal(zon.gemiddeld, null);
  // Een vast contract heeft geen prijzen per uur: dan geen grafiek.
  assert.equal(prijsBalken([u(12, null, true, 1), u(13, null, false, 0)]), null);
  assert.equal(prijsBalken([]), null);
});

proef("de pop-up van de paal toont de prijsgrafiek met het gewogen gemiddelde van wat van het net komt", () => {
  const { el, knopen } = vooruitScherm(NACHT);
  el.paint_();
  const blok = knopen.get("#vooruit-prijs");
  assert.equal(blok.hidden, false);
  // Sinds v0.129.0 staat de kaart met het moment erboven; de kop op naam.
  const kop = blok.kinderen.find((k) => k.className === "prijs-kop").kinderen[1].kinderen;
  // 03:00: 11,0 kWh van het net tegen 0,2215; 04:00: 11,0 - 2,4 = 8,6 kWh tegen 0,2113.
  // (0,2215 x 11 + 0,2113 x 8,6) / 19,6 = 0,2170.
  assert.equal(kop[1].textContent, "€ 0,217", JSON.stringify(kop));
  // Zonder iets van het net staat er rechts niets meer (v0.130.1): het vlak met
  // het moment erboven zegt het al.
  const zon = vooruitScherm({ ...NACHT, blocks: NACHT.blocks.map((b) => ({ ...b, solar_kwh: b.kwh })) });
  zon.el.paint_();
  const zonKop = zon.knopen.get("#vooruit-prijs").kinderen.find((k) => k.className === "prijs-kop");
  assert.equal(zonKop.kinderen.length, 1, JSON.stringify(zonKop.kinderen.map((k) => k.textContent)));
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js", import.meta.url), "utf8");
  assert.ok(!bron.includes(': "in deze uren niets van het net"') && bron.includes('wacht: "Nul op de meter", gemiddelde: false'));
  // Een vast contract: geen prijzen, dus geen grafiek.
  const vast = vooruitScherm({ ...NACHT, blocks: NACHT.blocks.map((b) => ({ ...b, price: null })) });
  vast.el.paint_();
  assert.equal(vast.knopen.get("#vooruit-prijs").hidden, true);
});

proef("kwartierprijzen: een staafje per kwartier, en de lijst een regel per uur (v0.88.1)", async () => {
  const { perUur } = await import("../custom_components/domotiapp_coach/frontend/src/prijsgrafiek.js");
  const { paalPerUur } = await import("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js");
  const k = (h, m, price, charging, kwh = 0) => ({
    start: `2026-09-23T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`,
    end: `2026-09-23T${String(h + (m + 15 >= 60 ? 1 : 0)).padStart(2, "0")}:${String((m + 15) % 60).padStart(2, "0")}:00`,
    price, charging, kwh, why: charging ? "een van de goedkoopste manieren" : "duurder", amps: charging ? 16 : 0,
    groen: charging, solar_kwh: 0,
  });
  const blokken = [k(1, 0, 0.30, false), k(1, 15, 0.29, false), k(1, 30, 0.28, false), k(1, 45, 0.27, false),
    k(2, 0, 0.20, true, 2.75), k(2, 15, 0.19, true, 2.75), k(2, 30, 0.31, false), k(2, 45, 0.32, false)];
  const b = prijsBalken(blokken);
  assert.equal(b.balken.length, 8, "een staafje per kwartier");
  assert.equal(b.stap, 15);
  assert.deepEqual(perUur(blokken).map((g) => g.length), [4, 4]);
  const rijen = paalPerUur(blokken);
  assert.equal(rijen.length, 2, "twee regels: 01:00 en 02:00");
  assert.equal(rijen[1].charging, true);
  assert.match(rijen[1].why, /in 2 van de 4 kwartieren/);
  assert.ok(Math.abs(rijen[1].kwh - 5.5) < 1e-9 && Math.abs(rijen[1].kw - 11.0) < 1e-9, JSON.stringify(rijen[1]));
  assert.ok(Math.abs(rijen[1].price - 0.255) < 1e-9, "de gemiddelde prijs van het uur");
  // Uurprijzen blijven zoals ze zijn.
  const uren = [{ start: "2026-09-23T01:00:00", end: "2026-09-23T02:00:00", price: 0.3 },
    { start: "2026-09-23T02:00:00", end: "2026-09-23T03:00:00", price: 0.2 }];
  assert.deepEqual(perUur(uren).map((g) => g.length), [1, 1]);
  assert.equal(prijsBalken(uren).stap, 60);
  // De batterij: ook een regel per uur, met beide standen als ze wisselen.
  const acc = batterijVooruit({ kind: "batterij", soc: 50, hours: [
    { start: "2026-09-23T02:00:00", end: "2026-09-23T02:15:00", mode: "netladen", kwh: 0.8, grid_kwh: 0.8, soc: 55, price: 0.19 },
    { start: "2026-09-23T02:15:00", end: "2026-09-23T02:30:00", mode: "netladen", kwh: 0.8, grid_kwh: 0.8, soc: 60, price: 0.18 },
    { start: "2026-09-23T02:30:00", end: "2026-09-23T02:45:00", mode: "nul", kwh: 0, grid_kwh: 0, soc: 60, price: 0.31 },
    { start: "2026-09-23T02:45:00", end: "2026-09-23T03:00:00", mode: "nul", kwh: 0, grid_kwh: 0, soc: 60, price: 0.32 },
  ] });
  assert.equal(acc.uren.length, 1);
  assert.equal(acc.uren[0].wat, "Laden van het net en nul op de meter, 1,6 kWh van het net");
  assert.equal(acc.uren[0].soc, "60%");
});

// De eigenaar op 19-10-2026: "als ik de slider naar rechts swipe schiet hij weer terug naar
// links." De pop-up tekende bij elk besluit van de coach de grafiek opnieuw (v0.129.1).
proef("hetzelfde plan opnieuw tekenen laat de prijsgrafiek staan, een ander plan bouwt hem opnieuw", () => {
  const { el, knopen } = vooruitScherm(NACHT);
  el.paint_();
  const blok = knopen.get("#vooruit-prijs");
  const eerst = blok.kinderen[0];
  el.paint_();
  assert.equal(blok.kinderen[0], eerst, "hetzelfde plan: dezelfde grafiek, dus waar je veegde blijft staan");
  el.plan_ = { ...NACHT, blocks: NACHT.blocks.map((b, i) => (i === 0 ? { ...b, price: (b.price ?? 0) + 0.01 } : b)) };
  el.paint_();
  assert.notEqual(blok.kinderen[0], eerst, "een ander plan: opnieuw getekend");
});

proef("de pop-up zegt 'prijs per kwartier' bij kwartierprijzen", () => {
  const k = (m, charging) => ({ start: `2026-08-30T03:${String(m).padStart(2, "0")}:00`,
    end: `2026-08-30T03:${String(m + 14).padStart(2, "0")}:59`, price: 0.2 + m / 1000, charging, why: "x",
    solar_kwh: 0, kwh: charging ? 2.7 : 0, amps: charging ? 16 : 0, kw: charging ? 11 : 0 });
  const { el, knopen } = vooruitScherm({ ...NACHT, blocks: [k(0, false), k(15, true), k(30, true), k(45, false)] });
  el.paint_();
  const kop = knopen.get("#vooruit-prijs").kinderen.find((k) => k.className === "prijs-kop").kinderen[0];
  assert.equal(kop.textContent, "Prijs per kwartier");
  assert.equal(knopen.get("#vooruit-uren").kinderen.length, 1, "een regel voor het hele uur");
});

proef("nog te laden: aan de paal, en wat er in de accu komt, gemeten of aangenomen (v0.94.0)", () => {
  const { el, knopen } = vooruitScherm({ ...NACHT, kwh_needed: 26.0, kwh_in_car: 23.4, efficiency: 0.9, efficiency_measured: false });
  el.paint_();
  const vak = knopen.get("#vooruit-kop").kinderen[0];
  const bij = vak.kinderen[2]?.textContent ?? "";
  assert.equal(vak.kinderen[1].textContent, "26,0 kWh");
  assert.equal(bij, "aan de paal; 23,4 kWh in de auto, 10% laadverlies (aangenomen, nog niet gemeten)");
  const gemeten = vooruitScherm({ ...NACHT, kwh_needed: 24.6, kwh_in_car: 23.4, efficiency: 0.95, efficiency_measured: true });
  gemeten.el.paint_();
  assert.match(gemeten.knopen.get("#vooruit-kop").kinderen[0].kinderen[2].textContent, /5% laadverlies \(gemeten aan deze auto\)/);
});

proef("de thuisbatterij helpt: in de kop, in de regel, en niet in wat van het net komt (v0.95.0)", () => {
  // De bewoner van de eerste woning op 23-09-2026: "de EV-laadplanning zou nu
  // moeten weten dat de accu mee gaat helpen."
  const blok = { start: "2026-08-29T23:00:00", end: "2026-08-30T00:00:00", price: 0.308,
    charging: true, why: "een van de goedkoopste manieren", solar_kwh: 0, kwh: 9.0, accu_kwh: 1.0, amps: 13, kw: 9.0 };
  const { el, knopen } = vooruitScherm({ ...NACHT, accu_kwh: 1.0, accu_to: 70, blocks: [blok] });
  el.paint_();
  const vakken = knopen.get("#vooruit-kop").kinderen;
  const laatste = vakken[vakken.length - 1].kinderen.map((k) => k.textContent);
  assert.deepEqual(laatste, ["Uit je thuisbatterij", "1,0 kWh", "tot hij op 70% staat"]);
  const rij = knopen.get("#vooruit-uren").kinderen[0].kinderen;
  assert.equal(rij[3].textContent, "Laden op 9,0 kW, waarvan 1,0 kWh uit je thuisbatterij: een van de goedkoopste manieren");
  const zonder = vooruitScherm({ ...NACHT });
  zonder.el.paint_();
  assert.ok(!zonder.knopen.get("#vooruit-kop").kinderen.some((v) => v.kinderen[0]?.textContent === "Uit je thuisbatterij"),
    "zonder hulp geen vak");
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js", import.meta.url), "utf-8");
  assert.ok(sheet.includes("- Number(b.accu_kwh || 0)"), "wat de batterij geeft komt niet van het net");
});

proef("het uurplan van de batterij zegt welke uren hij de auto helpt (v0.95.0)", () => {
  const v = batterijVooruit({
    kind: "batterij", soc: 78, capacity_kwh: 14.6, car_floor: 70,
    hours: [
      { start: "2026-09-23T23:00:00", end: "2026-09-24T00:00:00", mode: "nul", kwh: -1.2, grid_kwh: 0, car_kwh: 1.0, soc: 69, price: 0.308 },
      { start: "2026-09-24T00:00:00", end: "2026-09-24T01:00:00", mode: "nul", kwh: -0.2, grid_kwh: 0, car_kwh: 0, soc: 68, price: 0.319 },
    ],
  });
  assert.equal(v.uren[0].wat, "Nul op de meter, 1,2 kWh eruit, waarvan 1,0 kWh naar de auto");
  assert.equal(v.uren[1].wat, "Nul op de meter, 0,2 kWh eruit");
  const kop = v.kop.find((k) => k.label === "Naar de auto");
  assert.equal(`${kop.waarde} | ${kop.bij}`, "1,0 kWh | tot hij op 70% staat");
  assert.equal(batterijVooruit({ kind: "batterij", soc: 78, hours: [] }).kop.find((k) => k.label === "Naar de auto"), undefined);
});

proef("de pop-up tekent de grafiek bij de paal en bij de batterij", () => {
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js", import.meta.url), "utf-8");
  // Sinds v0.133.0 ook de boiler en de programma's (`paintAnder_`), en sinds v0.303.0 zonder plan (`paintLeeg_`).
  assert.equal(sheet.split("this.paintPrijs_(").length - 1, 5, "leeg maken, de paal, de batterij, de boiler en programma's, en zonder plan");
  assert.ok(sheet.includes("Number(b.kwh) - Number(b.solar_kwh || 0)"), "bij de paal telt alleen wat van het net komt");
});

// --- de laadmodus zonder planning (v0.87.0) ----------------------------------------
//
// De eigenaar op 23-09-2026: "de modus is leidend (snel, continu of zon), tenzij er
// een planning ingesteld is. Geen planning, standaard terug naar zon, of welke
// voorkeursmodus dan ook."
proef("bij een stuurbare laadpaal kies je de modus zonder planning en het vermogen van continu", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = { installation: { circuits: [] }, devices: [] };
  const paal = { id: "p", type: "laadpaal", brand: "easee", controllable: true, device_id: "x",
    entities: { status: "sensor.s", limit: "number.l" }, charge_mode: "continu", continuous_amps: 10 };
  // Sinds v0.114.0 in Instellen op de kaart, niet meer onder Apparaten.
  assert.ok(!el.controlHtml_(paal, 0).includes("charge_mode"), "niet meer onder Apparaten");
  const velden = nepVelden(voorkeurHtml(paal));
  assert.ok(velden.veld("data-vk", "charge_mode"), "de keuzelijst staat erin");
  vulVoorkeuren(velden, paal);
  assert.equal(velden.veld("data-vk", "charge_mode").value, "continu", "met de keuze van de paal");
  assert.equal(velden.veld("data-vk", "continuous_amps").value, 10);
  vulVoorkeuren(velden, { ...paal, charge_mode: undefined });
  assert.equal(velden.veld("data-vk", "charge_mode").value, "goedkoopst", "een paal zonder keuze is goedkoopst, zoals hij altijd deed");
  const stroom = velden.veld("data-vk", "continuous_amps");
  stroom.value = "40";
  assert.deepEqual(voorkeurWijziging(stroom), { continuous_amps: 32 }, "nooit boven de 32");
  assert.ok(!voorkeurHtml({ id: "b", type: "boiler", controllable: true, entities: { switch: "switch.b" } }).includes('data-vk="charge_mode"'),
    "een boiler heeft geen laadmodus (wel de zondrempel, v0.271.0)");
});

// De eigenaar op 12-11-2026: bij een contract "met vaste tijden van goedkope prijzen" hoeft de bewoner geen accustand
// door te geven (v0.259.0).
proef("een nieuwe paal onder vaste goedkope tijden: Zonder accustand, in de goedkope uren staat aan", async () => {
  const { vasteGoedkopeTijden } = await import("../custom_components/domotiapp_coach/frontend/src/toepassing.js");
  assert.equal(vasteGoedkopeTijden({ country: "PT", pt: { tarifa: "bi" } }), true, "bi-horário");
  assert.equal(vasteGoedkopeTijden({ country: "PT", pt: { tarifa: "tri" } }), true, "tri-horário");
  assert.equal(vasteGoedkopeTijden({ country: "PT", pt: {} }), true, "zonder keuze rekent de coach met bi");
  assert.equal(vasteGoedkopeTijden({ country: "PT", pt: { tarifa: "simples" } }), false, "simples: één prijs");
  assert.equal(vasteGoedkopeTijden({ type: "fixed" }), false, "een vast contract in Nederland: één prijs per uur");
  assert.equal(vasteGoedkopeTijden({ type: "dynamic" }), false, "dynamisch: geen vaste tijden");
  assert.equal(vasteGoedkopeTijden(undefined), false, "zonder contract");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/devices.js", import.meta.url), "utf-8");
  assert.match(bron, /goedkoop_blok: vasteGoedkopeTijden\(this\.draft_\?\.contract\),/, "een nieuwe paal neemt het contract");
});

// De volle beurt mag drie dagen schuiven (v0.262.0): "vandaag" alleen op de laatste dag, anders "uiterlijk <dag>".
proef("de volle beurt in woorden: vandaag op de laatste dag, anders uiterlijk die dag", async () => {
  const { volleBeurtTekst } = await import("../custom_components/domotiapp_coach/frontend/src/battery.js");
  const maandag = new Date(2026, 10, 16, 9, 0);
  assert.equal(volleBeurtTekst("2026-11-17T00:00:00", maandag), "vandaag een keer helemaal vol, voor het balanceren van de cellen");
  const later = volleBeurtTekst("2026-11-20T00:00:00", maandag);
  assert.ok(later.startsWith("uiterlijk donderdag") && later.includes("goedkope nacht"), later);
});

proef("een nieuwe paal begint op zon, en de kaart heeft Continu en Zon naast Snel", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/devices.js", import.meta.url), "utf-8");
  assert.match(bron, /charge_mode: "zon",\s*continuous_amps: 6,/);
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes('data-modus-naam="continu"') && kaart.includes('data-modus-naam="zon"'));
  assert.ok(kaart.includes("const modi = kan && !besluit.planned"), "alleen zonder planning");
  assert.ok(kaart.includes('type: "domotiapp_coach/coach/mode"'));
});

proef("op de kaart kies je per beurt tot hoeveel procent hij laadt (v0.88.0)", () => {
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes('data-target-select="${slot}"'), "de keuzelijst staat op de kaart");
  assert.ok(kaart.includes("Zoals het autoprofiel ("), "met het doel uit het profiel als eerste keuze");
  assert.ok(kaart.includes('type: "domotiapp_coach/coach/target"'));
  assert.match(kaart, /percent: waarde === "" \? null : Number\(waarde\)/, "leeg is terug naar het profiel");
});

proef("onder 'hoe vol is de auto nu' staat wat de coach van de opgave maakt, en het veld heeft een %", () => {
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes('<span class="soc-procent" aria-hidden="true">%</span>'));
  assert.ok(kaart.includes('t("Dit loopt mee met wat de paal erin doet: sinds je {pct}% doorgaf is er {kwh} kWh geladen."'), "de zin met de kWh sinds de opgave");
  assert.ok(kaart.includes("Zegt de auto iets anders, vul dat in en druk op Doorgeven."));
});

proef("'hoe vol is de auto nu' loopt live mee, en wat de bewoner typt blijft staan tot hij doorgeeft (v0.98.0)", async () => {
  const { socVeld } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  assert.equal(socVeld({ percent: 32 }, 46.5), "47", "na een opgave de stand die de coach nu verwacht");
  assert.equal(socVeld({ percent: 32 }, null), "32", "weet de coach nog niets, dan de opgave zelf");
  assert.equal(socVeld(null, 46.5), "", "zonder opgave leeg: de sensor van de auto telt dan, of niets");
  assert.equal(socVeld({ percent: null }, 46.5), "");
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes("const stand = socVeld(opgave, oordeel?.soc_now);"), "het veld toont de stand van nu");
  assert.ok(kaart.includes('field.dataset.bewerkt !== "1"'), "en overschrijft niet wat de bewoner net intypte");
  assert.ok(kaart.includes('field.addEventListener("input", () => { field.dataset.bewerkt = "1"; });'));
  assert.ok(kaart.includes("delete field.dataset.bewerkt;"), "na doorgeven loopt hij weer mee");
});

// De eigenaar op 14-10-2026, met de integratie van de auto even uit Home Assistant: de
// coach vroeg om de accustand op de laadpaalkaart, "maar ik kan nergens de accustand
// doorgeven." Het veld stond er alleen bij een auto zonder sensor (v0.116.2).
proef("'hoe vol is de auto nu' staat er ook als de sensor van de auto niets zegt (v0.116.2)", async () => {
  const { vraagAccustand } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const staten = {
    "sensor.auto_soc": { state: "unavailable" },
    "sensor.leeg": { state: "" },
    "sensor.onbekend": { state: "unknown" },
    "sensor.goed": { state: "68" },
    "sensor.nul": { state: "0" },
  };
  const feed = { get: (id) => staten[id] };
  const auto = (extra) => ({ id: "a", name: "Auto", capacity_kwh: 68, ...extra });
  assert.equal(vraagAccustand(auto({}), feed), true, "zonder sensor, zoals altijd");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.auto_soc" }), feed), true, "de sensor is unavailable");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.onbekend" }), feed), true, "de sensor is unknown");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.leeg" }), feed), true, "de sensor is leeg");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.weg" }), feed), true, "de sensor bestaat niet meer");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.goed" }), feed), false, "de auto zegt het zelf");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.nul" }), feed), false, "0% is ook een stand");
  assert.equal(vraagAccustand(auto({ soc_entity: "sensor.auto_soc", guest: true }), feed), false, "een gast niet");
  // Zonder accustand, in de goedkope uren (v0.185.0): het vinkje bij de paal, zoals `soc_ask` in coach.py.
  assert.equal(vraagAccustand(auto({}), feed, { goedkoop_blok: true }), false, "een paal met het vinkje niet");
  assert.equal(vraagAccustand(auto({}), feed, { goedkoop_blok: false }), true, "met het vinkje uit wel");
  assert.equal(vraagAccustand(auto({ capacity_kwh: 0 }), feed), false, "zonder accu zegt een percentage niets");
  assert.equal(vraagAccustand(undefined, feed), false);
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes("socPick.hidden = !(this.socVraag_ === device.id || (hangt && vraagAccustand(gekozen, this.feed_, device)));"),
    "de kaart vraagt het met dezelfde grens (en sinds v0.232.0 ook als een melding erom vroeg)");
  assert.ok(kaart.includes('"De auto geeft zijn accustand nu niet door. "'), "en zegt waarom");
});

proef("bij de batterij de grens voor de auto, op Voorkeuren de nachtstrategie (v0.90.0)", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  const accu = { id: "b", type: "thuisbatterij", brand: "anker", name: "Anker", controllable: true, entities: {},
    battery: { ...defaultBattery("anker"), car_above: 40 } };
  const velden = nepVelden(voorkeurHtml(accu));
  vulVoorkeuren(velden, accu);
  assert.equal(velden.veld("data-vk-accu", "car_above").value, 40, "het veld met de grens, in Instellen (v0.114.0)");
  velden.veld("data-vk-accu", "car_above").value = "";
  assert.deepEqual(voorkeurWijziging(velden.veld("data-vk-accu", "car_above")), { battery: { car_above: null } }, "leeg is nooit");
  // Sinds 21-10-2026 een vinkje erboven: aan volgt de grens, uit wist hem, en aanzetten
  // zonder getal bewaart niets, want de coach verzint geen grens.
  const vinkAuto = velden.veld("data-vk-aan", "car_above");
  assert.equal(vinkAuto.checked, true, "met een grens staat het vinkje aan");
  vinkAuto.checked = false;
  assert.deepEqual(voorkeurWijziging(vinkAuto), { battery: { car_above: null } }, "uit is geen grens");
  vinkAuto.checked = true;
  assert.equal(voorkeurWijziging(vinkAuto), null, "aan zonder getal: niets op te slaan");
  const zonder = nepVelden(voorkeurHtml({ ...accu, battery: { ...accu.battery, car_above: null } }));
  vulVoorkeuren(zonder, { ...accu, battery: { ...accu.battery, car_above: null } });
  assert.equal(zonder.veld("data-vk-aan", "car_above").checked, false, "zonder grens uit");
  assert.equal(zonder.rijen.find((r) => r.sleutel === "car_above").hidden, true, "en de grens weg");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf-8");
  assert.ok(bron.includes('id="night"') && bron.includes("night_strategy"), "de schakelaar op Voorkeuren");
  assert.ok(bron.includes("night_strategy !== false"), "standaard aan");
});

proef("de rij apparaten in de volgorde van dit scherm, nieuwe apparaten achteraan (v0.91.0)", async () => {
  const { orderDevices } = await import("../custom_components/domotiapp_coach/frontend/src/layout.js");
  const lijst = [{ id: "paal" }, { id: "vaat" }, { id: "boiler" }, { id: "accu" }];
  assert.deepEqual(orderDevices(lijst, ["accu", "paal"]).map((d) => d.id), ["accu", "paal", "vaat", "boiler"]);
  assert.deepEqual(orderDevices(lijst, []).map((d) => d.id), ["paal", "vaat", "boiler", "accu"], "zonder keuze de volgorde van de instellingen");
  assert.deepEqual(orderDevices(lijst, ["weg", "boiler"]).map((d) => d.id), ["boiler", "paal", "vaat", "accu"], "een verdwenen apparaat doet niets");
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes("orderDevices(") && kaart.includes("deviceOrder()"), "de rij volgt de gekozen volgorde");
  assert.ok(kaart.includes('id="steer-left"') && kaart.includes('id="steer-right"'), "de pijltjes die het gekozen apparaat opschuiven");
  // Het onzichtbare woord in een tab (.sr, absoluut) hoort aan zijn tab te
  // hangen. Zonder anker hing het aan de pagina en werd die op een smal scherm
  // zo breed als de hele rij: 610 px op 390, met zes apparaten (v0.102.2).
  assert.ok(/\.steer-tab \{[^}]*position: relative;/.test(kaart), "een tab is het anker van zijn onzichtbare woord");
  assert.ok(/\.sr \{\s*position: absolute;/.test(kaart), "en dat woord staat er absoluut in");
  assert.ok(kaart.includes("resetDeviceOrder();"), "standaard terugzetten zet ook de apparaten terug");
});

// Een bewoner op 07-11-2026, met vijf apparaten op een telefoon van 390 px: "Bij mobiele weergave wordt dit
// lijstje horizontaal te lang. Idealiter maak je van apparaten 2 kolommen, en dan meerdere rijen." Gemeten in
// Chrome op 390, 320 en 280 px: alle knoppen in beeld, twee per rij, geen horizontale scroll.
proef("de rij apparaten: twee kolommen op een telefoon, afbreken op een breed scherm (v0.206.0)", () => {
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  const rij = kaart.match(/\n    \.steer-tabs \{[^}]*\}/)[0];
  assert.doesNotMatch(rij, /overflow-x/, "de rij scrolt niet meer opzij");
  assert.match(rij, /flex-wrap: wrap;/, "op een breed scherm breekt hij af");
  assert.match(kaart, /@media \(max-width: 560px\) \{\s*\.steer-tabs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/,
    "op een smal scherm twee kolommen");
  assert.match(kaart, /\.steer-tab \.tab-name \{[^}]*text-overflow: ellipsis;/, "een lange naam krijgt een beletselteken");
  assert.ok(kaart.includes('class="tab-name" data-tab-name='), "de naam in de knop is dat element");
  assert.ok(kaart.includes("knop.title = name.textContent"), "en de hele naam staat in de title");
});

proef("de rij apparaten: het knopje van Indeling aanpassen, zonder tekst, en dan de pijltjes (v0.96.0, v0.102.1)", () => {
  // De eigenaar op 23-09-2026: "waarom kan ik hier de volgorde niet aanpassen,
  // drag en drop wat ik vroeg toch?" en daarna "niet lang indrukken maar het
  // zelfde icoontje als indeling aanpassen beneden, alleen dan zonder tekst, en
  // dat je dan kan slepen." En op 30-09-2026: "ook werkt de indeling aanpassen
  // drag en drop niet. Dat moet weg en wel de pijltjes behouden om dat aan te
  // passen." Sinds v0.102.1 dus alleen nog de pijltjes, bij de apparaten en bij
  // de kaarten.
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(/id="steer-sort"[^>]*aria-label="\$\{t\("Volgorde aanpassen"\)\}"[^>]*>\$\{icons\.sliders\}<\/button>/.test(kaart),
    "hetzelfde icoon als Indeling aanpassen, zonder tekst");
  assert.ok(kaart.includes('${icons.sliders} ${t("Indeling aanpassen")}'), "dat is het icoon van de knop onderaan");
  assert.ok(!/startTabDrag_|startDrag_|setPointerCapture|\.grip|dragging/.test(kaart), "er wordt nergens meer gesleept");
  assert.ok(!/[Ss]leep de apparaten/.test(kaart) && kaart.includes('<span>${t("Schuif het gekozen apparaat:")}</span>'), "en de tekst belooft het ook niet meer");
  assert.ok(kaart.includes('data-move="-1" aria-label="${t("Omhoog")}"') && kaart.includes('data-move="1" aria-label="${t("Omlaag")}"'),
    "de kaarten houden hun pijltjes omhoog en omlaag");
  assert.ok(!kaart.includes('aria-label="Verslepen"'), "zonder de greep om aan te slepen");
  assert.ok(kaart.includes('this.$("#steer-sort").hidden = list.length < 2;'), "alleen als er iets te ordenen valt");
  assert.ok(!kaart.includes("langDrukken_"), "geen lang indrukken");
});

proef("de laadlimiet per planning: het veld, de samenvatting en de zin op de kaart (v0.96.0)", async () => {
  const { planSummary, kentDoel, doelUit } = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
  const metAuto = { type: "laadpaal", cars: [{ id: "a", capacity_kwh: 58 }] };
  assert.ok(kentDoel(metAuto) && !kentDoel({ type: "boiler" }) && !kentDoel({ type: "vaatwasser" }));
  // Sinds v0.186.0 alleen met een auto die de coach kent, en niet met het goedkope blok.
  assert.ok(!kentDoel({ type: "laadpaal", cars: [] }), "zonder auto geen accustand om op te stoppen");
  assert.ok(!kentDoel({ type: "laadpaal", cars: [{ id: "g", guest: true, capacity_kwh: 58 }] }), "een gast telt niet");
  assert.ok(!kentDoel({ ...metAuto, goedkoop_blok: true }), "met het goedkope blok telt de klaar-tijd niet");
  assert.equal(doelUit(""), null);
  assert.equal(doelUit("50"), 50);
  assert.equal(doelUit("5"), 10, "nooit onder de 10");
  assert.equal(doelUit("120"), 100);
  assert.equal(doelUit("abc"), null);
  const elke = { enabled: true, per_day: false, window: { done_by: "07:00", target: 80 }, days: [] };
  assert.equal(planSummary(elke), "Elke dag · klaar om 07:00 · tot 80%");
  const perDag = { enabled: true, per_day: true, window: {}, days: [
    { day: 0, enabled: true, done_by: "07:00", target: 50 },
    { day: 1, enabled: true, done_by: "07:00", target: 100 },
    { day: 2, enabled: true, done_by: "07:00", target: null },
  ] };
  assert.match(planSummary(perDag), /50%.*100%/);
  const blad = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(blad.includes("window_.target = doelUit(doelVeld.value)") && blad.includes("entry.target = doelUit(doelVeld.value)"),
    "het doel gaat mee bij elke dag hetzelfde en per dag");
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes('t("Deze beurt laadt tot {pct}%, volgens je planning'), "de zin op de kaart");
  assert.ok(kaart.includes("const algemeen = oordeel.target_general ?? oordeel.target_percent;"), "de keuzelijst is de algemene limiet");
});

proef("voorrang bij zonoverschot: het paneel vult aan zoals de coach (zie proef 63 in test_planner.py)", async () => {
  const { zonRegels, regelUitleg } = await import("../custom_components/domotiapp_coach/frontend/src/voorrang.js");
  const apparaten = [
    { id: "paal", type: "laadpaal", controllable: true },
    { id: "boiler", type: "boiler", controllable: true },
    { id: "accu", type: "thuisbatterij", controllable: true },
    { id: "vaat", type: "vaatwasser", controllable: true },
    { id: "meet", type: "laadpaal", controllable: false },
  ];
  assert.deepEqual(zonRegels([], apparaten), [
    { device: "paal", limit: null }, { device: "boiler", limit: null }, { device: "accu", limit: null }]);
  assert.deepEqual(
    zonRegels([{ device: "accu", limit: 50 }, { device: "paal", limit: 60 }, { device: "boiler", limit: 40 },
      { device: "weg", limit: 10 }], apparaten),
    [{ device: "accu", limit: 50 }, { device: "paal", limit: 60 }, { device: "boiler", limit: null }],
    "dezelfde uitkomst als zon_regels in planner.py");
  // v0.114.1: een grens is voorrang, geen eindpunt (de eigenaar op 12-10-2026: "A").
  assert.equal(regelUitleg("thuisbatterij", 50), "eerst tot 50%, daarna wat er over is");
  assert.equal(regelUitleg("laadpaal", 40), "eerst tot de auto op 40% staat, daarna wat er over is");
  const bron8 = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf8");
  assert.ok(bron8.includes('grens.append("eerst tot ", veld, " %")'), "het veld zegt eerst tot");
  assert.equal(regelUitleg("laadpaal", null), "tot het doel van de auto");
  assert.equal(regelUitleg("boiler", null), "tot hij warm is");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf-8");
  assert.ok(bron.includes('id="zon-lijst"') && bron.includes("sleepIn_(") && bron.includes("solar_priority"));
});

proef("voorrang bij planningen: standaard auto, accu, boiler, palen in hun oude voorrang (v0.93.0)", async () => {
  const { planRegels } = await import("../custom_components/domotiapp_coach/frontend/src/voorrang.js");
  const apparaten = [
    { id: "boiler", type: "boiler", controllable: true },
    { id: "accu", type: "thuisbatterij", controllable: true },
    { id: "paal1", type: "laadpaal", controllable: true },
    { id: "paal2", type: "laadpaal", controllable: true },
    { id: "vaat", type: "vaatwasser", controllable: true },
  ];
  assert.deepEqual(planRegels([], apparaten), ["paal1", "paal2", "accu", "boiler"]);
  assert.deepEqual(planRegels([], apparaten, [{ device: "paal1", priority: "low" }, { device: "paal2", priority: "high" }]),
    ["paal2", "paal1", "accu", "boiler"], "de oude hoog/laag van de kaart is de beginvolgorde");
  assert.deepEqual(planRegels(["boiler", "weg", "accu"], apparaten), ["boiler", "accu", "paal1", "paal2"],
    "dezelfde uitkomst als plan_regels in planner.py (proef 64)");
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(!kaart.includes("data-plan-prio"), "het keuzelijstje Prioriteit staat niet meer op de kaart");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf-8");
  assert.ok(bron.includes('id="plan-lijst"') && bron.includes("plan_priority"));
  // De eigenaar op 23-09-2026: "warmtepomp moet prio 1 zijn." Wat de coach niet stuurt
  // gaat altijd voor, en dat staat als vaste regel boven beide lijsten.
  assert.equal(bron.split("Warmtepomp, koken en de rest van je huis").length - 1, 2, "boven beide lijsten");
});

proef("de energiestroom: de thuisbatterij staat altijd rechts, de rest eronder (v0.93.0)", async () => {
  const { chooseBubbles } = await import("../custom_components/domotiapp_coach/frontend/src/components/energy-flow.js");
  const accu = { id: "a", type: "thuisbatterij", watts: 3450, batteryWatts: -3450 };
  const paal = { id: "p", type: "laadpaal", watts: 9200 };
  const vaat = { id: "v", type: "vaatwasser", watts: 2000 };
  const stil = { id: "b", type: "thuisbatterij", watts: 0, batteryWatts: 0 };
  assert.deepEqual(chooseBubbles([paal, accu]).slots.map((d) => d.id), ["a", "p"], "de accu rechts, ook naast een zwaardere paal");
  const drie = chooseBubbles([paal, vaat, accu]);
  assert.equal(drie.slots[0].id, "a");
  assert.equal(drie.slots[1].id, "__rest__");
  assert.deepEqual(drie.rolled.map((d) => d.id), ["p", "v"], "de rest opgeteld onder");
  assert.deepEqual(chooseBubbles([stil, paal]).slots.map((d) => d.id), ["b", "p"], "ook als hij stilstaat");
  assert.deepEqual(chooseBubbles([paal, vaat]).slots.map((d) => d.id), ["p", "v"], "zonder accu zoals het was");
});

proef("onder het schemaschuifje staat wat hij zonder planning doet", async () => {
  const { planSummary } = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
  const uit = { enabled: false, per_day: false, window: {}, days: [] };
  assert.equal(planSummary(uit, "zon"), "Uit. Zonder planning laadt hij alleen op zon.");
  assert.match(planSummary(uit, "continu"), /continu/);
  assert.match(planSummary(uit), /gunstigste moment/, "een apparaat zonder modus houdt de oude zin");
});

// --- eerdere contracten en gas ---------------------------------------------------
//
// De bewoner van de eerste woning op 22-09-2026: "gascontract 1: van-tot +
// prijs, gascontract 2: van-tot + prijs; dat kun je ook doen bij de
// stroomprijzen. Op die manier kun je een goede weergave bieden van kosten,
// ook bij wijzigen van aanbieder."
const { contractAt } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");

proef("een dag in een eerder contract rekent met de prijs van toen, daarbuiten met het huidige", () => {
  // Sinds v0.129.0 heeft gas zijn eigen eerdere contracten (`contract.gas.periods`).
  const contract = {
    type: "fixed",
    fixed: { all_in_price: 0.28, feed_in_tariff: 0.07, feed_in_costs: 0.01 },
    periods: [
      { from: "2025-01-01", to: "2025-12-31", all_in_price: 0.35, feed_in_tariff: 0.09 },
      { from: "2024-01-01", to: "2024-12-31", all_in_price: 0.4, feed_in_tariff: 0 },
    ],
    gas: { type: "fixed", price: 1.3, periods: [
      { from: "2025-01-01", to: "2025-12-31", price: 1.5 },
      { from: "2024-01-01", to: "2024-12-31", price: 0 },
    ] },
  };
  const toen = contractAt(contract, new Date(2025, 5, 15, 12));
  assert.equal(toen.buy, 0.35);
  assert.equal(toen.feedIn, 0.09);
  assert.equal(toen.gas, 1.5);
  assert.ok(toen.period);
  const nu = contractAt(contract, new Date(2026, 8, 22, 12));
  assert.equal(nu.buy, 0.28);
  assert.ok(Math.abs(nu.feedIn - 0.06) < 1e-9, "teruglevering min de kosten");
  assert.equal(nu.gas, 1.3);
  assert.equal(nu.period, null);
  // Een leeg veld in een eerder contract valt terug op het huidige contract.
  const leeg = contractAt(contract, new Date(2024, 3, 1, 12));
  assert.equal(leeg.buy, 0.4);
  assert.ok(Math.abs(leeg.feedIn - 0.06) < 1e-9);
  assert.equal(leeg.gas, 1.3);
  // Zonder gasprijs is gas onbekend, en een dynamisch contract heeft geen vaste inkoopprijs.
  assert.equal(contractAt({ type: "dynamic", dynamic: {} }, new Date()).buy, null);
  assert.equal(contractAt({ type: "fixed", fixed: { all_in_price: 0.28 } }, new Date()).gas, null);
  // Een contract zonder einde loopt nog.
  const open = contractAt({ type: "dynamic", periods: [{ from: "2026-01-01", to: "", all_in_price: 0.3 }] }, new Date(2026, 8, 22));
  assert.equal(open.buy, 0.3);
});

proef("een negatieve prijs krijgt zijn eigen tip, en de verkoopvergoeding staat in het formulier", () => {
  const drempels = { price: { high: 0.4, low: 0.1 }, self_use: { low: 20 } };
  const r = { solar: 2000, grid: -1500, exportW: 1500, importW: 0, load: 1, loadBasis: "phase", price: -0.03, selfUse: 30 };
  const tip = advise(r, drempels, true, 80, null, [{ type: "overig", name: "Droger", controllable: true }], null);
  assert.equal(tip.title, "De stroomprijs is negatief");
  assert.ok(tip.body.includes("de Droger"), tip.body);
  const html = Object.create(Contract.prototype).render();
  assert.ok(html.includes('id="dyn-feedbonus"'));
  // De "kwart cent van na het salderen" (0,0025) staat er sinds v0.129.0 niet meer:
  // dat was geen bedrag met een bron, en de wet zegt vanaf 2027 minstens de helft
  // van de kale prijs. Wat een leverancier geeft vult de catalogus in.
  assert.ok(!html.includes("0,0025"));
});

proef("water hoort erbij: prijs per dag, meterstand, formulier en de lekmelding", async () => {
  const contract = { type: "fixed", fixed: { all_in_price: 0.28 },
    periods: [{ from: "2025-01-01", to: "2025-12-31", all_in_price: 0.35 }],
    gas: { type: "fixed", price: 1.3, periods: [{ from: "2025-01-01", to: "2025-12-31", price: 1.5 }] },
    water: { price: 1.1, periods: [{ from: "2025-01-01", to: "2025-12-31", price: 0.9 }] } };
  assert.equal(contractAt(contract, new Date(2025, 5, 1)).water, 0.9);
  assert.equal(contractAt(contract, new Date(2026, 5, 1)).water, 1.1);
  assert.equal(contractAt({ type: "fixed" }, new Date()).water, null);
  const { meterReadings } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const staten = { "sensor.water": { state: "50.563", attributes: { unit_of_measurement: "m³" } } };
  const feed = { get: (id) => staten[id] };
  assert.equal(meterReadings(feed, { meters: { water: "sensor.water", water_enabled: false } }).length, 0);
  assert.equal(meterReadings(feed, { meters: { water: "sensor.water", water_enabled: true } })[0].label, "Water");
  const prijzen = Object.create(Contract.prototype).render();
  assert.ok(prijzen.includes('id="water-price"'));
  // Instellingen is sinds v0.114.0 opgegaan in Installatie.
  const set = Object.create(Installatie.prototype).render();
  assert.ok(set.includes('id="water-enabled"') && set.includes('data-meter="water_flow"'));
  await import("../custom_components/domotiapp_coach/frontend/src/views/notifications.js");
  const Meldingen = geregistreerd.get("dac-view-notifications");
  const mel = Object.create(Meldingen.prototype).render();
  assert.ok(mel.includes('id="verbruik-aan"') && mel.includes('id="verbruik-water"') && mel.includes('id="verbruik-factor"'));
  const hist = Object.create(Historie.prototype).render();
  assert.ok(hist.includes('id="water-card"') && hist.includes('id="water-stage"'));
  const el = Object.create(Historie.prototype);
  el.settings_ = { sources: { meters: { water_enabled: true, water: "sensor.water", gas_enabled: true, gas: "sensor.gas" } } };
  assert.deepEqual(el.meters_().water, ["sensor.water"]);
});

// De eigenaar op 01-12-2026: "als ik hover over water verbruik dan hovert hij niet goed op wat ik hover met de muis dat
// gaat wel goed bij energasverbruik". Een uur zonder verbruik krijgt geen balk, en het oplichten nam de n-de balk in
// plaats van die van de n-de periode (v0.256.0).
proef("water en gas: de muis midden op een periode licht de balk van die periode op, ook met uren zonder", () => {
  for (const soort of ["water", "gas"]) {
    const el = Object.create(Historie.prototype);
    el.period_ = "day";
    const begin = new Date(2026, 11, 1, 0, 0);
    const waarden = [0, 0, 0.12, 0, 0.3, 0, 0, 0.05, 0.2, 0, 0, 0.4];
    el.rows_ = { [soort]: waarden.map((value, i) => ({ start: new Date(begin.getTime() + i * 3600e3), value })) };
    const kop = { textContent: "" };
    const kaart = { hidden: true };
    let balken = [];
    const svg = {
      handlers: {},
      getBoundingClientRect: () => ({ left: 0, width: W }),
      addEventListener(naam, f) { this.handlers[naam] = f; },
      querySelectorAll: (k) => (k === ".b" ? balken : []),
      querySelector: (k) => balken.find((b) => k === `.b[data-index="${b.index}"]`) ?? null,
    };
    const W = 600;
    const stage = {
      getBoundingClientRect: () => ({ width: W }),
      set innerHTML(html) {
        balken = [...html.matchAll(/<path class="b gas" data-index="(\d+)"/g)].map(([, i]) => {
          const klassen = new Set();
          return { index: Number(i), classList: { add: (c) => klassen.add(c), remove: (c) => klassen.delete(c),
                                                    has: (c) => klassen.has(c) } };
        });
      },
      querySelector: () => svg,
    };
    el.$ = (k) => ({ [`#${soort}-card`]: kaart, [`#${soort}-total`]: kop, [`#${soort}-stage`]: stage })[k] ?? null;
    el.paintVolume_(soort, "titel");
    const totaal = kop.textContent;
    assert.equal(balken.length, waarden.filter((w) => w > 0).length, `${soort}: alleen balken voor uren met verbruik`);
    const colW = Math.min(W / waarden.length, 64);
    const inset = (W - colW * waarden.length) / 2;
    for (const [i, w] of waarden.entries()) {
      if (!w) continue;
      svg.handlers.pointermove({ pointerType: "mouse", clientX: inset + (i + 0.5) * colW });
      const aan = balken.filter((b) => !b.classList.has("dim")).map((b) => b.index);
      assert.deepEqual(aan, [i], `${soort}: de muis op periode ${i} licht balk ${aan} op`);
      assert.ok(kop.textContent.includes(`${String(i).padStart(2, "0")}:00`), `${soort}: de kop noemt uur ${i}: ${kop.textContent}`);
    }
    // Water in liters, gas in m³ met twee decimalen onder de 1 (v0.264.0): een uur van 50 liter was "0,0 m³".
    svg.handlers.pointermove({ pointerType: "mouse", clientX: inset + 7.5 * colW });
    assert.ok(kop.textContent.startsWith(soort === "water" ? "50 L op " : "0,05 m³ op "), `${soort}: ${kop.textContent}`);
    assert.equal(totaal, soort === "water" ? "1.070 L verbruikt" : "1,1 m³ verbruikt", `${soort}: ${totaal}`);
  }
});

proef("Historie opent op vandaag, de eerste knop van de rij (22-09-2026)", () => {
  const bron = Historie.toString();
  assert.ok(/this\.period_ = "day";/.test(bron), "de constructor begint op day");
  assert.ok(!/this\.period_ = "week";/.test(bron));
  const html = Object.create(Historie.prototype).render();
  // Sinds v0.116.0 een uitklaplijst: Dag staat er als eerste in.
  assert.ok(html.indexOf('<option value="day">') > 0 && html.indexOf('<option value="day">') < html.indexOf('<option value="week">'));
});

proef("het contractscherm heeft de gasprijs en de eerdere contracten, per energiebron (v0.129.0)", () => {
  const html = Object.create(Contract.prototype).render();
  assert.ok(html.includes('id="gas-price"'));
  for (const bron of ["stroom", "gas", "water"]) {
    assert.ok(html.includes(`id="periods-${bron}"`) && html.includes(`data-period-add="${bron}"`), bron);
  }
  // Eerst alles over stroom, dan gas, dan water.
  assert.ok(html.indexOf('id="stroom"') < html.indexOf('id="gas"') && html.indexOf('id="gas"') < html.indexOf('id="water"'));
});

proef("de historie biedt een kort en een uitgebreid rapport", () => {
  const html = Object.create(Historie.prototype).render();
  assert.ok(html.includes('id="report-short"') && html.includes("Kort rapport"));
  assert.ok(html.includes('id="report"') && html.includes("Uitgebreid rapport"));
});

// --- meer omvormers ------------------------------------------------------------
//
// De bewoner van de eerste woning op 22-09-2026: "steeds meer consumenten
// hebben meerdere omvormers." De tweede en derde tellen op bij de eerste.
proef("twee omvormers tellen op in de energiestroom, en een slapende telt als nul", () => {
  const staten = {
    "sensor.zon1": { state: "1500", attributes: { unit_of_measurement: "W" } },
    "sensor.zon2": { state: "0.7", attributes: { unit_of_measurement: "kW" } },
    "sensor.afname": { state: "0", attributes: { unit_of_measurement: "W" } },
    "sensor.teruglevering": { state: "1200", attributes: { unit_of_measurement: "W" } },
    "sun.sun": { state: "above_horizon", attributes: {} },
  };
  const feed = { get: (id) => staten[id] };
  const settings = { sources: { solar: "sensor.zon1", solar_extra: ["sensor.zon2", ""], grid_mode: "split",
    grid_import: "sensor.afname", grid_export: "sensor.teruglevering" } };
  const r = new LiveSource().sample(feed, settings);
  assert.equal(r.solar, 2200);
  assert.equal(r.house, 1000);
  staten["sensor.zon2"] = { state: "unavailable", attributes: {} };
  assert.equal(new LiveSource().sample(feed, settings).solar, 1500, "wat er is telt, op het scherm");
  assert.ok(LiveSource.isConfigured({ sources: { solar: "", solar_extra: ["sensor.zon2"], grid_mode: "split" } }),
    "een installatie met alleen een tweede omvormer is ingesteld");
});

proef("de tellers van meer omvormers tellen op in de historie, en het rapport noemt elke omvormer", () => {
  const el = Object.create(Historie.prototype);
  el.settings_ = {
    sources: { solar: "sensor.zon1", solar_extra: ["sensor.zon2"], grid_mode: "split", grid_import: "sensor.afname", grid_export: "sensor.teruglevering",
      meters: { solar_total: "sensor.zon1_kwh", solar_total_extra: ["sensor.zon2_kwh", ""] } },
    devices: [],
  };
  assert.deepEqual(el.meters_().solar, ["sensor.zon1_kwh", "sensor.zon2_kwh"]);
  assert.deepEqual(el.vermogenBronnen_().map((r) => r.label), ["Van het net", "Naar het net", "Zon", "Zon 2"]);
});

// --- de knoppenrij op de laadpaalkaart --------------------------------------
//
// Op 30-08-2026 kreeg de nieuwe knop "Wat gaat hij doen" de klasse `plan-link`,
// en die stijlen staan onder `.plan-pick`. Buiten dat blok kreeg de knop dus
// helemaal geen vorm: het pictogram werd op ware grootte getekend, de rij groeide
// mee, en Snelladen en Pauzeren werden reusachtige cirkels omdat hun
// pillevorm de hoogte van de rij overnam. De eigenaar: "waarom is dit ineens zo groot?"
//
// Elke knop in die rij hoort dus een klasse te hebben die de stijlen ook echt
// vormgeven, en een die verborgen kan worden hoort een eigen `[hidden]`-regel
// te hebben. Dat laatste is dezelfde regel als in CLAUDE.md.

await import("../custom_components/domotiapp_coach/frontend/src/views/overview.js");
const Overzicht = geregistreerd.get("dac-view-overview");
assert.ok(Overzicht, "het overzicht hoort zich te registreren");

/** De kaarten van de stuurbare apparaten, als platte html. */
function steerHtml() {
  const knopen = new Map();
  const maak = () => ({ hidden: false, innerHTML: "", close() {}, style: {} });
  for (const id of ["#steerable", "#steer-tabs", "#steer-grid", "#manual"]) {
    knopen.set(id, maak());
  }
  const el = Object.create(Overzicht.prototype);
  el.$ = (kiezer) => knopen.get(kiezer) ?? maak();
  el.$$ = () => [];
  el.labels_ = new Map([["dev-1", "Laadpaal"]]);
  el.buildSteerable_([
    { id: "dev-1", type: "laadpaal", name: "Laadpaal", controllable: true, cars: [] },
  ]);
  return knopen.get("#steer-grid").innerHTML;
}

/** De stijlen van het overzicht, zoals de browser ze krijgt. */
const stijlen = Overzicht.css;

proef("elke knop in de actierij heeft een klasse die vorm geeft", () => {
  const html = steerHtml();
  const rij = html.slice(html.indexOf('class="steer-actions"'));
  const einde = rij.indexOf('class="steer-hint"');
  const blok = einde > 0 ? rij.slice(0, einde) : rij;

  // Alleen de knoppen die rechtstreeks in de rij staan. Wat in een eigen blok
  // zit, zoals `.plan-pick`, heeft zijn eigen stijlen.
  const knoppen = [...blok.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
  assert.ok(knoppen.length >= 4, `verwacht een handvol knoppen, kreeg ${knoppen.length}`);

  const gevormd = ["release", "manual", "boost", "plan-toggle", "plan-link", "soc-save",
                   "says-yes"];
  for (const knop of knoppen) {
    const klasse = /class="([^"]*)"/.exec(knop)?.[1] ?? "";
    assert.ok(
      klasse.split(/\s+/).some((naam) => gevormd.includes(naam)),
      `knop zonder vormgevende klasse: ${knop}`
    );
  }
});

proef("een knop die verborgen kan worden heeft een eigen hidden-regel", () => {
  const html = steerHtml();
  const knoppen = [...html.matchAll(/<button[^>]*\shidden[^>]*>/g)].map((m) => m[0]);
  assert.ok(knoppen.length >= 2, "er horen verborgen knoppen te zijn");

  for (const knop of knoppen) {
    const klasse = (/class="([^"]*)"/.exec(knop)?.[1] ?? "").split(/\s+/)[0];
    if (!klasse) continue;
    // Het attribuut `hidden` is een regel van de browser zelf en verliest van
    // elke `display` in de eigen stijlen. Zie CLAUDE.md.
    assert.match(
      stijlen,
      new RegExp(String.raw`(?:button)?\.${klasse}\[hidden\]`),
      `.${klasse} krijgt een display maar heeft geen [hidden]-regel`
    );
  }
});

proef("de tijdlijnknop staat in de rij en is verborgen tot er een plan is", () => {
  const html = steerHtml();
  assert.match(html, /data-ahead="0"/, "de knop hoort er te staan");
  const knop = /<button[^>]*data-ahead="0"[^>]*>/.exec(html)[0];
  assert.match(knop, /class="boost"/, "met dezelfde vorm als de andere actieknoppen");
  assert.match(knop, /\shidden/, "en verborgen tot de coach een tijdlijn heeft");
});

// De eigenaar op 13-09-2026, na een vrijgave om 16:33 bij klaar om 16:30: "de keuze
// ingeruimd en morgen starten of ingeruimd en nu starten." De coach zegt in
// zijn besluit welke klaar-tijd gemist is (`missed`) en naar welke dag het
// schema opschuift (`later`); de kaart maakt daar twee knoppen van.
function kaartKnoppen({ ready = [], now = [], missed = "2026-09-12T16:30:00", running = false, apparaat = null, besluit = null } = {}) {
  const stub = () => {
    const doel = {
      hidden: false, innerHTML: "", textContent: "", value: "", dataset: {}, style: {}, attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k]; },
      classList: {
        klassen: new Set(),
        toggle(k, aan) { if (aan) this.klassen.add(k); else this.klassen.delete(k); },
        add() {}, remove() {}, contains: () => false,
      },
      replaceChildren() {}, append() {}, addEventListener() {}, close() {}, focus() {},
      querySelector: () => stub(), querySelectorAll: () => [],
    };
    return doel;
  };
  const knopen = new Map();
  const el = Object.create(Overzicht.prototype);
  el.$ = (kiezer) => { if (!knopen.has(kiezer)) knopen.set(kiezer, stub()); return knopen.get(kiezer); };
  el.$$ = () => [];
  const device = apparaat ?? { id: "d2", type: "vaatwasser", name: "Vaatwasser", brand: "home_connect",
                              controllable: true, entities: {}, details: [] };
  el.labels_ = new Map([["d2", "Vaatwasser"]]);
  el.settings_ = { devices: [device], ready_devices: ready, ready_now: now, strategy: { schedules: [] } };
  el.coach_ = { d2: { kind: "programma", rule: ready.length ? "wait-for-start" : "not-released", level: "steer",
                      reason: "", plan: "", missed, later: missed ? "morgen" : null, running,
                      at: new Date().toISOString(), ...(besluit ?? {}) } };
  el.fillSteerable_([device]);
  return {
    el, device,
    gewoon: knopen.get('[data-release-text="0"]')?.textContent,
    nuTekst: knopen.get('[data-release-now-text="0"]')?.textContent,
    nuVerborgen: knopen.get('[data-release-now="0"]')?.hidden,
    uitleg: knopen.get('[data-hint="0"]')?.textContent,
    groen: knopen.get('[data-tab-dot="0"]')?.classList.klassen.has("on"),
    staat: knopen.get('[data-tab-state="0"]')?.textContent,
    vooruit: knopen.get('[data-ahead="0"]')?.hidden,
  };
}

proef("na de klaar-tijd: ingeruimd en morgen starten, of ingeruimd en nu starten", () => {
  const k = kaartKnoppen();
  assert.equal(k.gewoon, "Ingeruimd, morgen starten");
  assert.equal(k.nuTekst, "Ingeruimd, nu starten");
  assert.equal(k.nuVerborgen, false, "de knop nu starten hoort te staan");
  assert.match(k.uitleg, /^16:30 is vandaag voorbij\. Kies of hij morgen/);
});

proef("vrijgegeven voor morgen blijft 'toch nu starten' staan; nu gekozen verdwijnt hij", () => {
  const morgen = kaartKnoppen({ ready: ["d2"] });
  assert.equal(morgen.gewoon, "Vrijgegeven, start morgen");
  assert.equal(morgen.nuTekst, "Toch nu starten");
  assert.equal(morgen.nuVerborgen, false);
  assert.equal(morgen.uitleg, "");
  const nu = kaartKnoppen({ ready: ["d2"], now: ["d2"] });
  assert.equal(nu.gewoon, "Vrijgegeven, start nu");
  assert.equal(nu.nuVerborgen, true);
});

// De eigenaar op 26-09-2026: "bij aanstuurbare apparaten draait de vaatwasser
// maar het bolletje is niet groen." Thuis was hij met de hand gestart, dus de
// vrijgave stond uit, en het bolletje zei alleen "vrijgegeven".
proef("het bolletje is groen als hij vrijgegeven is, en ook als hij draait zonder vrijgave", () => {
  const niets = kaartKnoppen({ missed: null });
  assert.equal(niets.groen, false, "niet vrijgegeven en stil: grijs");
  assert.equal(niets.staat, "");
  const vrij = kaartKnoppen({ ready: ["d2"], missed: null });
  assert.equal(vrij.groen, true, "vrijgegeven: groen");
  assert.equal(vrij.staat, " (vrijgegeven)");
  const hand = kaartKnoppen({ missed: null, running: true });
  assert.equal(hand.groen, true, "met de hand gestart: groen");
  assert.equal(hand.staat, " (draait)");
});

// De eigenaar op 28-09-2026: "bolletje van de batterij is niet groen. Als die laadt
// of ontlaadt moet hij groen zijn. Staat hij echt niks te doen dan moet hij uit
// zijn." Dezelfde grens als "Doet nu" op de kaart (`ACTIVE_WATTS`).
proef("het bolletje van de thuisbatterij is groen als hij laadt of ontlaadt, en uit als hij stilstaat", () => {
  const accu = (w) => kaartKnoppen({
    missed: null,
    apparaat: { id: "d2", type: "thuisbatterij", name: "Batterij", brand: "anker", controllable: true,
                entities: {}, details: [], watts: w === null ? null : Math.abs(w), batteryWatts: w },
  });
  const laadt = accu(1470);
  assert.equal(laadt.groen, true, "laden: groen");
  assert.equal(laadt.staat, " (laadt)");
  const ontlaadt = accu(-300);
  assert.equal(ontlaadt.groen, true, "ontladen: groen");
  assert.equal(ontlaadt.staat, " (ontlaadt)");
  for (const w of [0, 3, -3, null]) {
    const stil = accu(w);
    assert.equal(stil.groen, false, `${w} W: uit`);
    assert.equal(stil.staat, "");
  }
});

proef("voor de klaar-tijd en tijdens een beurt blijft het één knop", () => {
  const voor = kaartKnoppen({ missed: null });
  assert.equal(voor.gewoon, "Ingeruimd en dicht");
  assert.equal(voor.nuVerborgen, true);
  const draait = kaartKnoppen({ ready: ["d2"], running: true });
  assert.equal(draait.gewoon, "Vrijgegeven");
  assert.equal(draait.nuVerborgen, true);
});

proef("nu starten stuurt ready en now mee, de gewone knop now uit", async () => {
  const k = kaartKnoppen();
  const verstuurd = [];
  k.el.hass = { callWS: async (msg) => { verstuurd.push(msg); } };
  k.el.steerDevices_ = [k.device];
  await k.el.toggleReady_(0, true);
  assert.deepEqual(verstuurd.at(-1), { type: "domotiapp_coach/device/ready", device_id: "d2", ready: true, now: true });
  assert.deepEqual(k.el.settings_.ready_now, ["d2"]);
  await k.el.toggleReady_(0);
  assert.deepEqual(verstuurd.at(-1), { type: "domotiapp_coach/device/ready", device_id: "d2", ready: false, now: false });
  assert.deepEqual(k.el.settings_.ready_devices, []);
  assert.deepEqual(k.el.settings_.ready_now, []);
});

// --- de woning bij een slapende omvormer (de klantwoning, 19-09-2026) ----------
// Om 03:40 stond er een streepje bij Woning: 6,77 kW van het net en 5,49 kW
// naar de paal, maar de SolarEdge was sinds 21:40 onbereikbaar en het verbruik
// is zon plus net.
const { LiveSource } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");

function woningBij(zon, sun) {
  const staten = {
    "sensor.omvormer": { state: zon, attributes: { unit_of_measurement: "W" } },
    "sensor.afname": { state: "6770", attributes: { unit_of_measurement: "W" } },
    "sensor.teruglevering": { state: "0", attributes: { unit_of_measurement: "W" } },
  };
  if (sun) staten["sun.sun"] = { state: sun, attributes: {} };
  const feed = { get: (id) => staten[id] };
  const settings = { sources: { solar: "sensor.omvormer", grid_mode: "split",
    grid_import: "sensor.afname", grid_export: "sensor.teruglevering" } };
  return new LiveSource().sample(feed, settings);
}

proef("een woning zonder zonnepanelen: het verbruik is gewoon van het net, en de zon zegt waarom er niets staat (v0.231.0)", () => {
  // In een klantwoning op 15-11-2026: geen zon ingevuld (de panelen komen later), en Verbruik woning stond op een
  // streepje terwijl het huis 3,44 kW van het net haalde.
  const staten = {
    "sensor.afname": { state: "3440", attributes: { unit_of_measurement: "W" } },
    "sensor.teruglevering": { state: "0", attributes: { unit_of_measurement: "W" } },
  };
  const feed = { get: (id) => staten[id] };
  const bron = (extra = {}) => ({ sources: { solar: "", solar_extra: [], grid_mode: "split", grid_import: "sensor.afname",
    grid_export: "sensor.teruglevering", ...extra } });
  const r = new LiveSource().sample(feed, bron());
  assert.equal(r.house, 3440, "zonder omvormer: verbruik woning is afname min teruglevering");
  assert.equal(r.solar, null, "de zon zelf blijft leeg");
  assert.equal(r.zonStand, "leeg", "zonder keuze: nog niet ingesteld");
  assert.equal(new LiveSource().sample(feed, bron({ solar_panels: "nee" })).zonStand, "nee");
  assert.equal(new LiveSource().sample(feed, bron({ solar_panels: "later" })).zonStand, "later");
  staten["sensor.omvormer"] = { state: "unavailable", attributes: {} };
  const met = new LiveSource().sample(feed, bron({ solar: "sensor.omvormer" }));
  assert.ok(met.house === null && met.zonStand === null, "met een omvormer die niets zegt blijft het een streepje, zoals altijd");
  const drempels = { self_use: { low: 30, high: 70 }, price: { low: 0.2, high: 0.3 } };
  const zonder = advise({ ...r, importW: 3440, grid: 3440, price: 0.28 }, drempels, true, 80, null, []);
  assert.ok(zonder.title === "Veel vraag uit het net" && !zonder.body.includes("zon"), `geen zon in de zin: ${zonder.body}`);
  const metZon = advise({ ...met, solar: 0, importW: 3440, grid: 3440, price: 0.28 }, drempels, true, 80, null, []);
  assert.ok(metZon.body.includes("terwijl de zon weinig levert"), "met zonnepanelen blijft de zin zoals hij was");
  const overzicht = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(overzicht.includes('const geenZon = { nee: t("Geen zonnepanelen"), later: t("Zonnepanelen komen later"), leeg: t("Nog niet ingesteld") }[r.zonStand];')
    && overzicht.includes("sub: geenZon ?? this.sub_(r.solar") && overzicht.includes("sub: geenZon ??\n"), "de zon en de zelfbenutting zeggen waarom");
  const installatie = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/installation.js", import.meta.url), "utf8");
  assert.ok(installatie.includes('data-zon="nee"') && installatie.includes('data-zon="later"')
    && installatie.includes('this.draft_.sources.solar = "";'), "de keuze bij Installatie, en bij Nee de omvormer leeg");
});

proef("een favoriet van de machine is geen programma en staat niet in de lijst", () => {
  // De eigenaar op 23-09-2026: "favorite 001 is geen programma, haal die eruit."
  const state = { state: "dishcare_dishwasher_program_kurz60", attributes: { options: [
    "favorite_001", "dishcare_dishwasher_program_auto2", "dishcare_dishwasher_program_eco50", "Favorite.002",
  ] } };
  assert.deepEqual(programChoices(state), ["dishcare_dishwasher_program_auto2", "dishcare_dishwasher_program_eco50"]);
  assert.deepEqual(programChoices(undefined), []);
  const device = { id: "vw", type: "vaatwasser", brand: "home_connect",
    entities: { program: "sensor.vw_actief", program_select: "select.vw_programma" } };
  const feed = new Map([["select.vw_programma", state]]);
  assert.deepEqual(programOptions(device, feed).map((o) => o.key), ["auto_2", "eco_50"]);
  assert.equal(programRows(device, programOptions(device, feed)).length, 2);
});

proef("het programma op de kaart: uit de select zolang de sensor niets zegt, uit de sensor tijdens de beurt (Home Connect Local)", () => {
  // Thuis op 23-09-2026: "Actief programma" zegt alleen tijdens de beurt
  // iets, en de select "Geselecteerd programma" valt juist dan weg.
  const device = { id: "vw", type: "vaatwasser", name: "Vaatwasser", brand: "home_connect", entity: "sensor.vw_w",
    entities: { status: "sensor.vw_status", program: "sensor.vw_actief", program_select: "select.vw_programma" } };
  const rij = (staten) => {
    const feed = { get: (id) => staten[id] };
    const r = new LiveSource().sample(feed, { sources: {}, devices: [device] });
    return r.devices[0].details.find((d) => d.label === "Geselecteerd programma")?.text;
  };
  assert.equal(rij({ "sensor.vw_status": { state: "ready", attributes: {} },
                     "sensor.vw_actief": { state: "unknown", attributes: {} },
                     "select.vw_programma": { state: "dishcare_dishwasher_program_kurz60", attributes: {} } }), "Express 60 °C");
  assert.equal(rij({ "sensor.vw_status": { state: "run", attributes: {} },
                     "sensor.vw_actief": { state: "dishcare_dishwasher_program_eco50", attributes: {} },
                     "select.vw_programma": { state: "unavailable", attributes: {} } }), "Eco 50 °C");
  // Het veld "Starten op afstand" hoort bij het merk, optioneel, en leest aan/uit.
  const velden = brandFields(device);
  const afstand = velden.find((f) => f.key === "remote_start");
  assert.ok(afstand && !afstand.needed, "remote_start is een optioneel veld van Home Connect");
  assert.equal(afstand.values.off, "Uit");
});

proef("een slapende omvormer met de zon onder telt als nul, en de woning staat er", () => {
  const r = woningBij("unavailable", "below_horizon");
  assert.equal(r.solar, 0);
  assert.equal(r.house, 6770);
});

proef("overdag blijft een onbereikbare omvormer een streepje", () => {
  const r = woningBij("unavailable", "above_horizon");
  assert.equal(r.solar, null);
  assert.equal(r.house, null);
});

proef("zonder sun.sun ook", () => {
  assert.equal(woningBij("unavailable", null).house, null);
});

proef("een omvormer die wel iets zegt wint altijd", () => {
  assert.equal(woningBij("12", "below_horizon").solar, 12);
});

// De belasting: een garage van 16 A op 12 A is zwaarder belast dan een
// aansluiting van 25 A op 6, en de kaart zegt erbij welke groep het is.
const { loadOf: belastingVan, readCircuits: groepenVan } = await import(
  "../custom_components/domotiapp_coach/frontend/src/data-source.js"
);

proef("de belasting kijkt ook naar de groepen, elk tegen zijn eigen zekering", () => {
  const hoofd = [{ label: "L1", amps: 6 }, { label: "L2", amps: 4 }];
  const garage = [{ name: "Garage", fuse: 16, phases: [{ label: "L1", amps: 12 }] }];
  const met = belastingVan(hoofd, null, { fuse_amps: 25 }, garage);
  assert.equal(met.basis, "phase");
  assert.ok(Math.abs(met.percent - 75) < 0.01);
  assert.equal(met.worst, "L1 (Garage)");
  const zonder = belastingVan(hoofd, null, { fuse_amps: 25 });
  assert.equal(zonder.worst, "L1");
  assert.ok(Math.abs(zonder.percent - 24) < 0.01);
});

proef("een groep zonder meetwaarde blijft staan, als niet gemeten (v0.168.0)", () => {
  const staten = { "sensor.g1": { state: "12", attributes: { unit_of_measurement: "A" } } };
  const feed = { get: (id) => staten[id] };
  const groepen = groepenVan(feed, { circuits: [
    { id: "garage", name: "Garage", fuse_amps: 16, phases: 1, sensors: { l1: { current: "sensor.g1" } } },
    { id: "leeg", name: "Leeg", fuse_amps: 16, phases: 3, sensors: {} },
  ] });
  assert.equal(groepen.length, 2);
  assert.equal(groepen[0].name, "Garage");
  assert.equal(groepen[0].phases.length, 1);
  assert.equal(groepen[0].phases[0].amps, 12);
  assert.equal(groepen[0].measured, true);
  assert.equal(groepen[1].measured, false, "de lege groep is er, niet gemeten");
  assert.equal(groepen[0].phases[0].label, "L?", "niemand koos een fase: geen stille L1 (v0.169.0)");
  assert.equal(groepen[0].faseOnbekend, true);
  assert.equal(belastingVan(null, null, {}, groepen).worst, "onbekend (Garage)", "en telt niet mee in de belasting");
});

// Een groep zonder eigen meter, gemeten via de apparaten die erop hangen (v0.165.0). Dezelfde som als
// `groep_apparaten_amps` in planner.py.
proef("een groep zonder meter telt de apparaten die erbij gekozen zijn", () => {
  const staten = {
    "sensor.was_w": { state: "2260", attributes: { unit_of_measurement: "W" } },
    "sensor.droog_w": { state: "0.912", attributes: { unit_of_measurement: "kW" } },
  };
  const feed = { get: (id) => staten[id] };
  const apparaten = [
    { id: "was", name: "Wasmachine", entity: "sensor.was_w" },
    { id: "droog", name: "Droger", entity: "sensor.droog_w" },
  ];
  const een = groepenVan(feed, { circuits: [
    { id: "g", name: "Was", fuse_amps: 16, phases: 1, meter: false, sensors: {}, devices: [{ device: "was" }, { device: "droog", phase: "l3" }] },
  ] }, apparaten);
  assert.equal(een.length, 1);
  assert.ok(Math.abs(een[0].phases[0].amps - 3172 / 230) < 1e-9, `${een[0].phases[0].amps}`);
  assert.deepEqual(een[0].via, ["Wasmachine", "Droger"]);
  const drie = groepenVan(feed, { circuits: [
    { id: "g", name: "Was", fuse_amps: 16, phases: 3, meter: false, devices: [{ device: "was", phase: "l2" }, { device: "droog", phase: "l3" }] },
  ] }, apparaten);
  assert.deepEqual(drie[0].phases.map((p) => Math.round(p.power)), [0, 2260, 912], "per fase");
  const weg = groepenVan({ get: (id) => (id === "sensor.was_w" ? staten[id] : { state: "unavailable", attributes: {} }) }, { circuits: [
    { id: "g", name: "Was", fuse_amps: 16, phases: 1, meter: false, devices: [{ device: "was" }, { device: "droog" }] },
  ] }, apparaten);
  assert.equal(weg[0].phases[0].power, null, "zegt een plug niets, dan geen som");
  assert.equal(weg[0].phases[0].amps, null, "en geen balk");
  const belasting = belastingVan(null, null, { fuse_amps: 25 }, een);
  assert.equal(belasting.worst, "onbekend (Was)", "een oude L3 bij een groep van één fase was nooit gekozen");
});

const { meetVanzelf } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");

// Stroom en spanning van een plug (v0.168.0). Sven, 27-10-2026: "Bij losse apparaten (smart plugs) evt ook
// spanning en stroom laten ingeven". De ampères zijn gemeten, of het vermogen door de gemeten spanning.
proef("een groep met een plug met stroom en spanning en een met alleen vermogen", () => {
  const staten = {
    "sensor.was_w": { state: "460", attributes: { unit_of_measurement: "W" } },
    "sensor.was_a": { state: "2.1", attributes: { unit_of_measurement: "A" } },
    "sensor.was_v": { state: "229.5", attributes: { unit_of_measurement: "V" } },
    "sensor.droog_w": { state: "918", attributes: { unit_of_measurement: "W" } },
  };
  const feed = { get: (id) => staten[id] };
  const apparaten = [
    { id: "was", name: "Wasmachine", entity: "sensor.was_w", entities: { current: "sensor.was_a", voltage: "sensor.was_v" } },
    { id: "droog", name: "Droger", entity: "sensor.droog_w" },
  ];
  const [g] = groepenVan(feed, { circuits: [
    { id: "g", name: "Was", fuse_amps: 16, phases: 1, meter: false, devices: [{ device: "was" }, { device: "droog" }] },
  ] }, apparaten);
  const fase = g.phases[0];
  assert.ok(Math.abs(fase.current - (2.1 + 918 / 229.5)) < 1e-9, `${fase.current}`);
  assert.equal(fase.voltage, 229.5);
  assert.equal(fase.power, 1378);
  // Alleen vermogen, zoals een groep met alleen HomeWizard: geen ampère op het scherm, de balk op 230 V.
  const [kaal] = groepenVan(feed, { circuits: [
    { id: "g", name: "Was", fuse_amps: 16, phases: 1, meter: false, devices: [{ device: "droog" }] },
  ] }, apparaten);
  assert.equal(kaal.phases[0].current, null, "geen gemeten stroom of spanning: geen ampère");
  assert.equal(kaal.phases[0].voltage, null, "en geen 230 als meetwaarde");
  assert.ok(Math.abs(kaal.phases[0].amps - 918 / 230) < 1e-9, "de balk rekent op 230 V");
});

proef("een groep van één fase heet naar zijn fase, en anders naar die van de batterij erop (v0.168.0)", () => {
  const feed = { get: () => ({ state: "10.9", attributes: { unit_of_measurement: "A" } }) };
  const sensors = { l1: { current: "sensor.anker_a" } };
  const [gekozen] = groepenVan(feed, { circuits: [{ id: "a", name: "Anker", phases: 1, phase: "l3", sensors }] });
  assert.equal(gekozen.phases[0].label, "L3");
  assert.equal(gekozen.phases[0].key, "l1", "de sensoren blijven onder l1");
  const [bat] = groepenVan(feed, { circuits: [{ id: "a", name: "Anker", phases: 1, sensors }] },
    [{ id: "accu", type: "thuisbatterij", circuit: "a", battery: { phase: "l2" } }]);
  assert.equal(bat.phases[0].label, "L2");
});

proef("Belastingen in je huis: de hoofdaansluiting, de kasten, en inklapbaar de groepen eronder (v0.168.0)", () => {
  const Overzicht = geregistreerd.get("dac-view-overview");
  const el = Object.create(Overzicht.prototype);
  const host = { innerHTML: "", addEventListener: () => {} };
  const kaart = { hidden: true };
  const titel = { textContent: "" };
  el.$ = (k) => ({ "#phases": kaart, "#phases-title": titel, "#phase-rows": host })[k];
  el.settings_ = { sources: { phases_on_overview: true }, installation: { phases: 3, fuse_amps: 25 } };
  el.belastingOpen_ = {};
  const fase = (label, current, power) => ({ key: label.toLowerCase(), label, current, power, voltage: null, amps: Math.abs(current) });
  const r = {
    phases: [fase("L1", 3, 600), fase("L2", 2, 400), fase("L3", -4.7, -1100)],
    circuits: [
      { id: "garage", name: "Garage", kind: "kast", parent: "", fuse: 16, count: 3, measured: true,
        phases: [fase("L1", 1, 200), fase("L2", 1, 200), fase("L3", 4.9, -1150)] },
      { id: "schuur", name: "Schuur", kind: "kast", parent: "garage", fuse: 16, count: 1, measured: false, phases: [] },
      { id: "alfen", name: "Alfen", kind: "groep", parent: "garage", fuse: 16, count: 3, measured: false, phases: [] },
      { id: "anker", name: "Anker", kind: "groep", parent: "garage", fuse: 16, count: 1, measured: true, phases: [fase("L3", 15.5, 3500)] },
      { id: "was", name: "Wasmachine & Droger", kind: "groep", parent: "", fuse: 16, count: 1, measured: true, phases: [fase("L1", 4, 830)], via: ["Droger", "Wasmachine"] },
    ],
  };
  el.updatePhases_(r, 90);
  const html = host.innerHTML;
  assert.equal(kaart.hidden, false);
  assert.equal(titel.textContent, "Belastingen in je huis");
  assert.ok(html.includes("Hoofdaansluiting") && html.includes("3x25 A"), "de hoofdaansluiting met 3x25 A");
  assert.ok(html.includes("Onderverdeelkasten"), "twee kasten: het meervoud");
  assert.ok(html.includes("Garage") && html.includes("3x16 A"), "de kast met 3x16 A");
  assert.ok(html.includes("onder Garage"), "een kast onder een kast zegt waaronder");
  assert.ok(/data-blok="hoofd"[^>]*>\s*<summary>Groepen onder hoofdaansluiting/.test(html), "inklapbaar onder de hoofdaansluiting");
  assert.ok(!/data-blok="hoofd" open/.test(html), "standaard ingeklapt");
  assert.ok(html.includes("Wasmachine &amp; Droger"), "met de naam van de bewoner, veilig");
  assert.ok(/data-blok="garage" open/.test(html), "de Anker zit boven de grens: dat blok gaat vanzelf open");
  assert.ok(html.includes("Niet gemeten"), "de Alfen-groep zonder meter staat er, niet gemeten");
  assert.ok(html.includes("<b>-4,9</b> A"), "een stroom zonder teken krijgt het teken van het vermogen");
  el.belastingOpen_ = { hoofd: true };
  el.updatePhases_(r, 90);
  assert.ok(/data-blok="hoofd" open/.test(host.innerHTML), "wat de kijker openklapte blijft open");
});

proef("stroom en spanning staan bij een plug, niet bij een laadpaal (v0.168.0)", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  const droger = { id: "droog", name: "Droger", type: "overig", entity: "sensor.droog_w" };
  el.draft_ = { devices: [droger], installation: { circuits: [
    { id: "was", name: "Wasmachine & Droger", kind: "groep", devices: [{ device: "droog" }] },
  ] } };
  const meet = el.meetHtml_(droger, 0);
  assert.ok(meet.includes('data-entity-key="current"') && meet.includes('data-entity-key="voltage"'));
  assert.equal(el.meetHtml_({ type: "laadpaal" }, 0), "", "niet bij een laadpaal");
  assert.equal(el.entityField_(droger, "current").filter, "current");
});

// Een fase per apparaat (v0.169.0). De eigenaar op 27-10-2026: "hoe weet de coach dat dit fase 1 is? Die heb
// ik bij mijn apparaten namelijk nooit ingevuld." Dezelfde regels als `apparaat_fase` en `groep_fase` in planner.py.
const { apparaatFase, groepFase } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");

proef("een fase per apparaat: gekozen, van voor v0.169.0, of onbekend, nooit stil L1", () => {
  assert.equal(apparaatFase({ id: "x" }), "");
  assert.equal(apparaatFase({ phase: "drie" }), "drie");
  assert.equal(apparaatFase({ battery: { phase: "l3" } }), "l3", "een batterij houdt haar fase");
  assert.equal(apparaatFase({ phase: "l1", battery: { phase: "l3" } }), "l1", "de keuze wint");
  assert.equal(apparaatFase({ id: "x" }, { phase: "l2" }, { phases: 3 }), "l2", "bij drie fasen was er een keuzelijst");
  assert.equal(apparaatFase({ id: "x" }, { phase: "l1" }, { phases: 1 }), "", "bij één fase nooit");
  const groepen = [
    { id: "kast", kind: "kast", phases: 3 },
    { id: "anker", kind: "groep", phases: 1, parent: "kast" },
    { id: "sub", kind: "groep", phases: 1, parent: "anker" },
  ];
  const bat = { id: "bat", name: "Batterij", circuit: "anker", battery: { phase: "l3" } };
  assert.deepEqual(groepFase(groepen[1], [bat], groepen), { fase: "l3", anders: [] });
  assert.deepEqual(groepFase(groepen[1], [{ ...bat, circuit: "kast" }], groepen), { fase: "", anders: [] }, "aan de kast zegt ze niets");
  assert.deepEqual(groepFase(groepen[1], [{ ...bat, circuit: "sub" }], groepen), { fase: "l3", anders: [] }, "de keten loopt erdoor");
  assert.deepEqual(groepFase({ ...groepen[1], phase: "l1" }, [bat], groepen), { fase: "l1", anders: ["Batterij"] });
  const twee = [bat, { id: "p", name: "Plug", circuit: "anker", phase: "l2" }];
  assert.deepEqual(groepFase(groepen[1], twee, groepen), { fase: "", anders: ["Batterij", "Plug"] });
});

proef("de kaart: fase onbekend, en op drie fasen per apparaat, onbekend op de zwaarste (v0.169.0)", () => {
  const staten = {
    "sensor.a": { state: "2300", attributes: { unit_of_measurement: "W" } },
    "sensor.b": { state: "2070", attributes: { unit_of_measurement: "W" } },
    "sensor.c": { state: "460", attributes: { unit_of_measurement: "W" } },
    "sensor.anker_a": { state: "10.9", attributes: { unit_of_measurement: "A" } },
  };
  const feed = { get: (id) => staten[id] };
  const apparaten = [
    { id: "a", name: "A", entity: "sensor.a", phase: "l1" },
    { id: "b", name: "B", entity: "sensor.b", phase: "drie" },
    { id: "c", name: "C", entity: "sensor.c" },
    { id: "bat", name: "Anker", type: "thuisbatterij", circuit: "kast", battery: { phase: "l3" } },
  ];
  const [drie, anker] = groepenVan(feed, { circuits: [
    { id: "g", name: "G", fuse_amps: 16, phases: 3, meter: false, devices: [{ device: "a" }, { device: "b" }, { device: "c" }] },
    { id: "anker", name: "Anker", fuse_amps: 16, phases: 1, parent: "kast", sensors: { l1: { current: "sensor.anker_a" } } },
    { id: "kast", name: "Garage", kind: "kast", fuse_amps: 25, phases: 3, sensors: {} },
  ] }, apparaten);
  assert.deepEqual(drie.phases.map((p) => Math.round(p.amps * 10) / 10), [15, 3, 3], "L1 10 + 3 + 2 onbekend, L2 en L3 elk 3");
  assert.deepEqual(drie.phases.map((p) => Math.round(p.power)), [3450, 690, 690]);
  assert.equal(anker.faseOnbekend, true, "de batterij hangt aan de kast, dus de groep weet zijn fase niet");
  assert.equal(anker.phases[0].label, "L?");
  const Overzicht = geregistreerd.get("dac-view-overview");
  const el = Object.create(Overzicht.prototype);
  const host = { innerHTML: "", addEventListener: () => {} };
  el.$ = (k) => ({ "#phases": { hidden: true }, "#phases-title": { textContent: "" }, "#phase-rows": host })[k];
  el.settings_ = { sources: { phases_on_overview: true }, installation: { phases: 3, fuse_amps: 25 } };
  el.belastingOpen_ = {};
  el.updatePhases_({ phases: null, circuits: [{ ...anker, kind: "groep", parent: "" }] }, 90);
  assert.ok(host.innerHTML.includes("Fase onbekend"), "op de kaart: fase onbekend");
});

proef("Hangt op fase bij elk apparaat, standaard Weet ik niet, niet bij een laadpaal (v0.169.0)", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  const plug = el.faseHtml_({ id: "p", type: "overig" }, 0);
  assert.ok(plug.includes("Hangt op fase") && plug.includes('data-field="phase"'));
  assert.ok(/<option value="" selected>Weet ik niet</.test(plug), "standaard Weet ik niet");
  assert.ok(plug.includes('value="drie"') && plug.includes("Drie fasen"));
  assert.ok(/<option value="l3" selected>/.test(el.faseHtml_({ type: "thuisbatterij", battery: { phase: "l3" } }, 0)),
    "een batterij houdt haar fase van voor v0.169.0");
  assert.equal(el.faseHtml_({ type: "laadpaal" }, 0), "", "een laadpaal laadt op de fasen van de auto");
});

proef("Hangt op fase: wat de coach mat, met Overnemen, en Meet de fase (v0.301.0)", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.fasetest_ = new Map();
  const sources = { phases_enabled: true, phases: { l1: { current: "sensor.l1" }, l2: { current: "sensor.l2" }, l3: { power: "sensor.p3" } } };
  el.draft_ = { installation: { phases: 3 }, sources, phase_measured: [{ device: "b", waarnemingen: [{ fase: "l2" }, { fase: "l2" }], voorstel: "l2" }] };
  const leeg = el.faseHtml_({ id: "b", type: "boiler" }, 0);
  assert.ok(leeg.includes("Gemeten: L2.") && leeg.includes('data-fase-over="0" data-fase="l2"') && leeg.includes("Meet de fase"), leeg);
  const anders = el.faseHtml_({ id: "b", type: "boiler", phase: "l3" }, 0);
  assert.ok(anders.includes("Gemeten op L2") && !anders.includes("data-fase-over"), "een eigen keuze blijft staan, met wat er gemeten is ernaast");
  const gelijk = el.faseHtml_({ id: "b", type: "boiler", phase: "l2" }, 0);
  assert.ok(!gelijk.includes("Gemeten") && gelijk.includes("Meet de fase"), "klopt de keuze, dan alleen de knop");
  el.fasetest_.set("q", { stap: "aan" });
  const bezig = el.faseHtml_({ id: "q", type: "overig" }, 1);
  assert.ok(bezig.includes("Zet hem nu aan.") && /data-fase-test="1" disabled/.test(bezig), bezig);
  el.fasetest_.set("q", { stap: "klaar", fasen: ["l1", "l1"] });
  assert.ok(el.faseHtml_({ id: "q", type: "overig" }, 1).includes("Gemeten: L1."));
  el.fasetest_.set("q", { stap: "mislukt" });
  assert.ok(el.faseHtml_({ id: "q", type: "overig" }, 1).includes("Geen sprong gezien"));
  // Zonder de netmeter per fase, of in een huis met één fase: geen meting en geen knop.
  el.draft_ = { installation: { phases: 3 }, sources: { phases_enabled: true, phases: { l1: { current: "sensor.l1" } } } };
  assert.ok(!el.faseHtml_({ id: "b", type: "boiler" }, 0).includes("Meet de fase"), "niet zonder alle drie de fasen");
  el.draft_ = { installation: { phases: 1 }, sources };
  assert.equal(el.faseHtml_({ id: "b", type: "boiler" }, 0), "", "één fase: geen Hangt op fase");
});

proef("Op fase bij een groep volgt de apparaten, en zegt het als ze botsen (v0.169.0)", () => {
  const el = Object.create(Installatie.prototype);
  const anker = { id: "anker", kind: "groep", name: "Anker", fuse_amps: 16, phases: 1, parent: "", meter: true, sensors: {} };
  el.draft_ = { installation: { circuits: [anker] }, devices: [{ id: "bat", name: "Batterij", circuit: "anker", battery: { phase: "l3" } }] };
  const volgt = el.circuitHtml_(anker, 0, [anker]);
  assert.ok(/<option value="" selected>Weet ik niet</.test(volgt), "niets gekozen");
  assert.ok(volgt.includes("Volgt de apparaten die erop hangen: L3."));
  assert.ok(volgt.includes('<div class="phase-title">L3</div>'));
  const botst = el.circuitHtml_({ ...anker, phase: "l1" }, 0, [anker]);
  assert.ok(botst.includes("Op een andere fase dan L1: Batterij."), "een batterij op L3 in een groep op L1");
  el.draft_.devices = [];
  assert.ok(el.circuitHtml_(anker, 0, [anker]).includes('<div class="phase-title">L?</div>'), "onbekend, geen L1");
  const uit = el.payload_({ installation: { circuits: [anker] }, contract: {} });
  assert.equal(uit.installation.circuits[0].phase, undefined, "opslaan vult geen fase in");
});

proef("stroom en spanning worden voorgesteld uit hetzelfde apparaat als de vermogenssensor", () => {
  const entities = {
    "sensor.was_w": { entity_id: "sensor.was_w", device_id: "d1" },
    "sensor.was_a": { entity_id: "sensor.was_a", device_id: "d1" },
    "sensor.was_v": { entity_id: "sensor.was_v", device_id: "d1" },
    "sensor.ander_v": { entity_id: "sensor.ander_v", device_id: "d2" },
  };
  const states = {
    "sensor.was_a": { attributes: { device_class: "current" } },
    "sensor.was_v": { attributes: { unit_of_measurement: "V" } },
    "sensor.ander_v": { attributes: { device_class: "voltage" } },
  };
  assert.deepEqual(meetVanzelf({ entity: "sensor.was_w" }, entities, states), { current: "sensor.was_a", voltage: "sensor.was_v" });
  assert.deepEqual(meetVanzelf({ entity: "sensor.was_w", entities: { voltage: "sensor.x" } }, entities, states), { current: "sensor.was_a" });
  assert.deepEqual(meetVanzelf({ entity: "sensor.los" }, entities, states), {});
});

proef("bij Groepen kies je zonder meter de apparaten, elk hooguit in één groep", () => {
  const el = Object.create(Installatie.prototype);
  el.draft_ = { devices: [
    { id: "was", name: "Wasmachine", type: "overig", entity: "sensor.was_w" },
    { id: "droog", name: "Droger", type: "overig", entity: "sensor.droog_w" },
    { id: "paal", name: "Laadpaal", type: "laadpaal", entity: "sensor.paal_w" },
    { id: "zonder", name: "Zonder sensor", type: "overig", entity: "" },
  ] };
  const a = { id: "a", kind: "groep", name: "A", fuse_amps: 16, phases: 3, parent: "", meter: false, sensors: {}, devices: [{ device: "was", phase: "l2" }] };
  const b = { id: "b", kind: "groep", name: "B", fuse_amps: 16, phases: 1, parent: "", meter: false, sensors: {}, devices: [] };
  const htmlA = el.circuitHtml_(a, 0, [a, b]);
  assert.ok(htmlA.includes("Wasmachine") && /circuit-device-phase">L2</.test(htmlA), "de gekozen wasmachine met zijn fase van voor v0.169.0");
  assert.ok(!htmlA.includes("<select data-circuit-device-phase"), "de fase kies je bij het apparaat, niet hier (v0.169.0)");
  assert.ok(htmlA.includes("De fase kies je bij het apparaat"));
  const htmlB = el.circuitHtml_(b, 1, [a, b]);
  assert.ok(!htmlB.includes('value="was"'), "de wasmachine zit al in groep A");
  assert.ok(htmlB.includes('value="droog"') && !htmlB.includes('value="paal"') && !htmlB.includes('value="zonder"'),
    "wel de droger, geen paal en niets zonder vermogenssensor");
  assert.ok(!htmlB.includes("circuit-device-phase"), "een groep op één fase vraagt geen fase per apparaat");
  assert.ok(!el.circuitHtml_({ ...a, meter: true }, 0, [a, b]).includes("Gemeten via apparaten"), "met een meter niet");
  const uit = el.payload_({ installation: { circuits: [a, { ...b, meter: true, devices: [{ device: "droog" }] }] }, contract: {} });
  assert.deepEqual(uit.installation.circuits[0].devices, [{ device: "was", phase: "l2" }], "zonder meter blijven ze");
  assert.deepEqual(uit.installation.circuits[1].devices, [], "met meter tellen de sensoren, niet de apparaten");
});

// Zonneplan geeft zijn prijzen als `forecast`, in tienmiljoensten van een
// euro en zonder eindtijd. Gemeten in de eerste woning op 22-09-2026.
const { priceForecast } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");

proef("een Zonneplan-lijst wordt een prijs per uur in euro's", () => {
  const staten = {
    "sensor.prijs": { state: "0.3355224", attributes: { unit_of_measurement: "€/kWh", forecast: [
      { electricity_price: 3355224, datetime: "2026-08-27T10:00:00.000000Z" },
      { electricity_price: 2500000, datetime: "2026-08-27T11:00:00.000000Z" },
    ] } },
  };
  const contract = { type: "dynamic", dynamic: { source: "all_in", all_in_entity: "sensor.prijs", interval: "quarter" } };
  const rijen = priceForecast({ get: (id) => staten[id] }, contract);
  assert.equal(rijen.length, 2);
  assert.ok(Math.abs(rijen[0].price - 0.3355224) < 1e-9);
  assert.equal(rijen[0].end.getTime(), rijen[1].start.getTime());
  // Het laatste blok kent geen opvolger en is even lang als het blok ervoor.
  assert.equal(rijen[1].end.getTime() - rijen[1].start.getTime(), 3_600_000);
});

// --- de thuisbatterij ---------------------------------------------------------
//
// De eigenaar op 21-09-2026: "Ik wil de coach gaan uitbreiden met een
// thuisbatterij." Hier wat het paneel ervan laat zien: het merk met zijn velden,
// de regels op de kaart, en de woning die klopt terwijl de batterij het huis
// voedt.
const { BATTERY_BRANDS, DEVICE_TYPES: TYPES, brandFields: veldenVan, canSteer: kanSturen, missingForControl: mistNog, defaultBattery } =
  await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
const { batteryRows, volgendeNetlading, opgeleverdTekst } = await import(
  "../custom_components/domotiapp_coach/frontend/src/battery.js"
);

proef("de thuisbatterij staat weer in de lijst, met Anker, Growatt en Overig als merk", () => {
  assert.ok(TYPES.some((t) => t.id === "thuisbatterij"));
  assert.deepEqual(BATTERY_BRANDS.map((b) => b.id), ["anker", "growatt", "overig"]);
});

proef("Alfen is een laadpaalmerk: velden zonder apparaat-id of dienst, dezelfde lijst als const.py", async () => {
  // 23-09-2026: het tweede paalmerk. Geen `device` en geen `service`: de
  // coach schrijft een number en leest twee aan/uit-sensoren. Sturen kan dus
  // wel, handmatige knoppen zijn er niet.
  const { CHARGER_BRANDS, deviceCommands } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  assert.deepEqual(CHARGER_BRANDS.map((b) => b.id), ["easee", "alfen"]);
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const blok = bron.slice(bron.indexOf("CHARGER_BRANDS: Final = ["));
  const python = [...blok.slice(0, blok.indexOf("]")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(python, CHARGER_BRANDS.map((b) => b.id));
  const alfen = CHARGER_BRANDS.find((b) => b.id === "alfen");
  assert.ok(!alfen.device && !alfen.service && !alfen.actions, "geen apparaat-id, geen dienst, geen woorden");
  const paal = { type: "laadpaal", brand: "alfen", controllable: true, entities: {} };
  assert.deepEqual(veldenVan(paal).filter((f) => f.needed).map((f) => f.key), ["limit", "connected", "charging", "max_limit"]);
  assert.ok(kanSturen(paal), "een Alfen is te sturen");
  assert.deepEqual(deviceCommands({ ...paal, device_id: "x" }), [], "maar heeft geen handmatige knoppen");
  assert.deepEqual(mistNog(paal), ["Maximale stroomlimiet", "Auto aangesloten", "Auto laadt", "Werkelijke maximale stroom"]);
});

proef("de merken van de batterij zijn dezelfde als in const.py", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const blok = bron.slice(bron.indexOf("BATTERY_BRANDS: Final = ["));
  const python = [...blok.slice(0, blok.indexOf("]")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(python, BATTERY_BRANDS.map((b) => b.id));
});

proef("Anker vraagt om een richting, Overig niet", () => {
  const nodig = (brand) =>
    veldenVan({ type: "thuisbatterij", brand }).filter((f) => f.needed).map((f) => f.key);
  assert.deepEqual(nodig("anker"), ["soc", "setpoint", "direction"]);
  assert.deepEqual(nodig("overig"), ["soc", "setpoint"]);
});

proef("een batterij is te sturen, en zegt wat er nog mist", () => {
  const batterij = { type: "thuisbatterij", brand: "anker", controllable: true, entities: { soc: "sensor.soc" } };
  assert.equal(kanSturen(batterij), true);
  assert.deepEqual(mistNog(batterij), ["Vermogen zetten", "Richting"]);
});

proef("Anker krijgt de woorden van zijn bedrijfsmodus mee, Overig niet", () => {
  assert.equal(defaultBattery("anker").control_mode, "third_party_control");
  assert.equal(defaultBattery("anker").idle_mode, "self_consumption");
  assert.equal(defaultBattery("overig").control_mode, "");
  // Niets wat de coach zou moeten weten staat standaard ingevuld.
  assert.equal(defaultBattery("anker").capacity_kwh, null);
  assert.equal(defaultBattery("anker").rte_percent, null);
  assert.equal(defaultBattery("anker").trade, false);
});

const BESLUIT_BATTERIJ = {
  kind: "batterij", mode: "netladen", mode_name: "Laden van het net", applied: true,
  setpoint_w: 1750, value: 0.2451, full_before: null,
  hours: [
    { start: "2026-09-22T01:00:00", end: "2026-09-22T02:00:00", grid_kwh: 0 },
    { start: "2026-09-22T02:00:00", end: "2026-09-22T03:00:00", grid_kwh: 1.7 },
    { start: "2026-09-22T03:00:00", end: "2026-09-22T04:00:00", grid_kwh: 1.8 },
    { start: "2026-09-22T04:00:00", end: "2026-09-22T05:00:00", grid_kwh: 0 },
    { start: "2026-09-22T13:00:00", end: "2026-09-22T14:00:00", grid_kwh: 2.0 },
  ],
  earned: { euro: 45, days: 30 },
};

proef("de kaart van een batterij: stand, opdracht, waarde, netlading en wat hij opleverde", () => {
  const rijen = Object.fromEntries(batteryRows(BESLUIT_BATTERIJ).map((r) => [r.label, r.text]));
  assert.equal(rijen["Stand"], "Laden van het net");
  assert.equal(rijen["Opdracht van de coach"], "laden op 1.750 W");
  assert.equal(rijen["Een kWh erin is straks waard"], undefined, "staat sinds v0.85.0 in de pop-up");
  assert.equal(rijen["Laadt van het net"], "02:00 tot 04:00, ongeveer 3,5 kWh");
  assert.equal(rijen["Opgeleverd"], "€ 45,00 in 30 dagen");
  // Geen oude terugverdientijd van de coach (v0.101.1), ook niet als er een oude stand
  // binnenkomt; Terugverdiend komt sinds v0.148.0 alleen uit de aanschafprijs van de kaart.
  const oud = batteryRows({ ...BESLUIT_BATTERIJ, payback: { earned: 45, price: 4500, days: 30, date: "2034-11-08" } });
  assert.ok(!oud.some((r) => /Terugverdiend/.test(r.label)));
});

// Een Growatt (v0.156.0): de kaart toont het schema en geen stuurgetal, en de stand in de taal van het
// paneel. In de klantwoning op 23-10-2026 stond er "Mode: Laden van het net", "Command from the coach 0 W"
// en "07:30 to 08:00" bij een schema van 06:00-08:00.
proef("de kaart van een Growatt: het schema, geen opdracht, de stand vertaald (v0.156.0)", async () => {
  const growatt = {
    kind: "batterij", mode: "netladen", mode_name: "laden van het net", applied: true, setpoint_w: null,
    hours: [{ start: "2026-10-24T07:30:00", end: "2026-10-24T08:00:00", grid_kwh: 2.3 }],
    schedule: { grid: true, hold: false, power_pct: 15, stop_soc: 32, periods: [["06:00", "08:00"]], kwh: 2.33 },
  };
  const rijen = Object.fromEntries(batteryRows(growatt).map((r) => [r.label, r.text]));
  assert.equal(rijen["Laadt van het net"], "06:00-08:00, tot 32%, ongeveer 2,3 kWh");
  assert.equal(rijen["Opdracht van de coach"], undefined);
  const vast = Object.fromEntries(batteryRows({
    ...growatt, mode: "standby",
    schedule: { grid: true, hold: true, power_pct: 1, stop_soc: 24, periods: [["22:00", "23:59"], ["00:00", "08:00"]], kwh: 0 },
  }).map((r) => [r.label, r.text]));
  assert.equal(vast["Houdt vast"], "22:00-08:00, op 24%");
  assert.equal(vast["Laadt van het net"], undefined, "niet de blokken van het plan");
  const i = await import("../custom_components/domotiapp_coach/frontend/src/i18n.js");
  try {
    i.kiesTaal("en");
    const en = Object.fromEntries(batteryRows(growatt).map((r) => [r.label, r.text]));
    assert.equal(en["Mode"], "Charging from the grid");
    assert.equal(en["Charges from the grid"], "06:00-08:00, to 32%, about 2.3 kWh");
  } finally {
    i.kiesTaal("nl");
  }
});

// Een bewoner op 07-11-2026 wil weten hoe snel de kamer afkoelt en wat opwarmen kost (v0.207.0). De kaart
// zegt alleen wat de coach vaak genoeg mat; daarvoor dat hij nog leert.
proef("de airco: wat de coach van de kamer leerde, op de kaart (v0.207.0)", async () => {
  const { aircoRegels } = await import("../custom_components/domotiapp_coach/frontend/src/airco.js");
  const rij = (besluit) => Object.fromEntries(aircoRegels(besluit).map((r) => [r.label, r.text]));
  const basis = { kind: "airco", room_c: 20, learned: { needed: 5, power_sensor: true, outdoor_c: 6,
    loss_per_c: null, loss_per_c_n: 2, heat_c_per_kwh: null, heat_c_per_kwh_n: 0, cool_c_per_kwh: null, cool_c_per_kwh_n: 0 } };
  assert.deepEqual(aircoRegels({ kind: "batterij" }), [], "alleen een airco");
  assert.deepEqual(aircoRegels({ kind: "airco" }), [], "een coach van voor v0.207.0: niets");
  assert.deepEqual(rij(basis), { "Zonder airco": "nog aan het leren (2 van 5 metingen)" }, "nog geen getal, geen verwarmen");
  assert.deepEqual(rij({ ...basis, learned: { ...basis.learned, outdoor_c: null } }),
    { "Zonder airco": "weet hij niet zonder buitentemperatuur" });
  const geleerd = { ...basis, learned: { ...basis.learned, loss_per_c: 0.05, loss_per_c_n: 6,
    heat_c_per_kwh: 2.5, heat_c_per_kwh_n: 7, cool_c_per_kwh_n: 1 } };
  assert.deepEqual(rij(geleerd), {
    "Zonder airco": "zakt ongeveer 0,7 °C per uur, bij 20,0 °C binnen en 6,0 °C buiten",
    "Verwarmen": "1 °C kost ongeveer 0,40 kWh",
    "Koelen": "nog aan het leren (1 van 5 metingen)",
  });
  assert.equal(rij({ ...geleerd, room_c: 24, learned: { ...geleerd.learned, outdoor_c: 30 } })["Zonder airco"],
    "stijgt ongeveer 0,3 °C per uur, bij 24,0 °C binnen en 30,0 °C buiten", "in de zomer warmt hij op");
  assert.equal(rij({ ...geleerd, learned: { ...geleerd.learned, outdoor_c: 19.5 } })["Zonder airco"],
    "ongeveer 0,1 °C per uur per graad verschil met buiten", "bijna geen verschil: het getal zelf");
  assert.equal(rij({ ...basis, learned: { ...basis.learned, loss_per_c: 0.05, power_sensor: false } })["Verwarmen"],
    "weet hij niet zonder vermogenssensor");
  const i = await import("../custom_components/domotiapp_coach/frontend/src/i18n.js");
  try {
    i.kiesTaal("en");
    assert.deepEqual(rij(geleerd), {
      "Without air conditioning": "drops about 0.7 °C per hour, at 20.0 °C inside and 6.0 °C outside",
      "Heating": "1 °C costs about 0.40 kWh",
      "Cooling": "still learning (1 of 5 measurements)",
    });
  } finally {
    i.kiesTaal("nl");
  }
  const kaart = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.ok(kaart.includes("...aircoRegels(this.coach_?.[device.id])"), "op de kaart van het overzicht");
});

proef("alleen de eerste aaneengesloten netlading staat erop", () => {
  const net = volgendeNetlading(BESLUIT_BATTERIJ.hours);
  assert.equal(net.start, "2026-09-22T02:00:00");
  assert.equal(net.end, "2026-09-22T04:00:00");
  assert.equal(volgendeNetlading([]), null);
});

proef("een ontlaadopdracht leest als ontladen, en nul als nul", () => {
  const tekst = (w) => batteryRows({ ...BESLUIT_BATTERIJ, setpoint_w: w }).find((r) => r.label === "Opdracht van de coach").text;
  assert.equal(tekst(-340), "ontladen op 340 W");
  assert.equal(tekst(0), "0 W");
});

proef("stuurt de coach niet, dan staat er geen opdracht", () => {
  const rijen = batteryRows({ ...BESLUIT_BATTERIJ, applied: false });
  assert.ok(!rijen.some((r) => r.label === "Opdracht van de coach"));
});

proef("doet de batterij zelf nul op de meter, dan zegt de kaart wie regelt en staat er geen opdracht (v0.97.0)", () => {
  const rijen = Object.fromEntries(
    batteryRows({ ...BESLUIT_BATTERIJ, mode: "nul", mode_name: "Nul op de meter", self_zero: true, setpoint_w: null })
      .map((r) => [r.label, r.text]),
  );
  assert.equal(rijen["Wie regelt"], "de batterij zelf, met zijn eigen meter; de coach kijkt mee");
  assert.equal(rijen["Opdracht van de coach"], undefined);
  const zonder = batteryRows({ ...BESLUIT_BATTERIJ, self_zero: false });
  assert.ok(!zonder.some((r) => r.label === "Wie regelt"));
});

proef("Opgeleverd zegt wat de batterij opleverde en over hoeveel dagen, en niets zonder dagen", () => {
  assert.deepEqual(opgeleverdTekst({ euro: 12.5, days: 9 }), [{ label: "Opgeleverd", text: "€ 12,50 in 9 dagen" }]);
  assert.equal(opgeleverdTekst({ euro: 0.03, days: 1 })[0].text, "€ 0,03 in 1 dag");
  assert.deepEqual(opgeleverdTekst({ euro: 0, days: 0 }), []);
  assert.deepEqual(opgeleverdTekst(undefined), []);
});

proef("een apparaat dat geen batterij is krijgt geen batterijregels", () => {
  assert.deepEqual(batteryRows({ kind: "boiler" }), []);
  assert.deepEqual(batteryRows(undefined), []);
});

function woningMetBatterij(batterijW, extra = {}) {
  const staten = {
    "sensor.omvormer": { state: "0", attributes: { unit_of_measurement: "W" } },
    "sensor.afname": { state: "24", attributes: { unit_of_measurement: "W" } },
    "sensor.teruglevering": { state: "0", attributes: { unit_of_measurement: "W" } },
    "sensor.batterij": { state: String(batterijW), attributes: { unit_of_measurement: "W" } },
    ...extra,
  };
  const feed = { get: (id) => staten[id] };
  const settings = {
    sources: { solar: "sensor.omvormer", grid_mode: "split",
      grid_import: "sensor.afname", grid_export: "sensor.teruglevering" },
    devices: [{ id: "b", type: "thuisbatterij", brand: "anker", entity: "sensor.batterij", entities: {} }],
  };
  return new LiveSource().sample(feed, settings);
}

// In de eerste woning op 21-09-2026 om 19:30: 24 W op de meter, geen zon, en
// de batterij gaf 2250 W af. Het huis gebruikte dus 2274 W en geen 24.
proef("de knoppen van de batterij hebben eigen iconen: een accu met een pijl erin en eruit", async () => {
  // 23-09-2026: "Nu leegladen" droeg een pauzeteken en "Nu vol laden" de
  // bliksem van snelladen. Nu twee eigen tekeningen, en de paal houdt de bliksem.
  const { icons } = await import("../custom_components/domotiapp_coach/frontend/src/icons.js");
  assert.ok(icons.accuVol && icons.accuLeeg && icons.accuVol !== icons.accuLeeg);
  assert.ok(icons.accuVol.startsWith("<svg") && icons.accuLeeg.startsWith("<svg"));
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  const knop = bron.indexOf('data-drain="${slot}" aria-pressed');
  const leeg = bron.slice(knop, bron.indexOf('data-drain-text="${slot}"', knop));
  assert.ok(leeg.includes("icons.accuLeeg") && !leeg.includes("icons.pause"), "leegladen draagt de accu met de pijl eruit");
  assert.ok(bron.includes('const wilIcoon = batterij ? "accuVol" : boiler ? "vlam" : "bolt"'), "vol laden draagt de accu met de pijl erin, de paal de bliksem, de boiler de vlam");
});

// Sinds v0.141.0 is het vak "tot 50 %" weg: "Nu vol laden" en "Nu leegladen" openen
// een pop-up met een schuif tussen de ondergrens en het plafond (de eigenaar op
// 19-10-2026), en zolang het loopt draait er een ring om de knop.
proef("vol en leeg laden van de batterij: de pop-up met de schuif (v0.141.0)", async () => {
  const { opSchuif } = await import("../custom_components/domotiapp_coach/frontend/src/accu-doel-sheet.js");
  assert.equal(opSchuif(52, 10, 95), 50);
  assert.equal(opSchuif(3, 10, 95), 10, "nooit onder de ondergrens");
  assert.equal(opSchuif(100, 10, 95), 95, "nooit boven het plafond");

  const Overzicht = geregistreerd.get("dac-view-overview");
  const geopend = [];
  const verstuurd = [];
  const el = Object.create(Overzicht.prototype);
  el.$ = (kiezer) => (kiezer === "#doel-sheet" ? { open: (k) => geopend.push(k) } : null);
  el.steerDevices_ = [{ id: "accu", name: "Batterij" }];
  el.lastDevices_ = [];
  el.labelFor_ = () => "Batterij";
  el.updateSteerable_ = () => {};
  el.coach_ = { accu: { kind: "batterij", floor: 10, ceiling: 95, soc: 40, boost: false, drain_to: null } };
  el.hass = { callWS: async (msg) => { if (msg.type !== "domotiapp_coach/coach/state") verstuurd.push(msg); return el.coach_; } };

  await el.toggleBoost_(0);
  assert.equal(verstuurd.length, 0, "eerst de pop-up, nog niets naar de coach");
  assert.deepEqual([geopend[0].soort, geopend[0].laag, geopend[0].hoog, geopend[0].actief], ["vol", 10, 95, false]);
  el.toggleDrain_(0);
  assert.equal(geopend[1].soort, "leeg");

  await el.kiesDoel_({ slot: 0, soort: "vol", pct: 80 });
  await el.kiesDoel_({ slot: 0, soort: "leeg", pct: 30 });
  await el.kiesDoel_({ slot: 0, soort: "leeg", pct: null });
  assert.deepEqual(verstuurd, [
    { type: "domotiapp_coach/coach/boost", device_id: "accu", boost: true, to_percent: 80 },
    { type: "domotiapp_coach/coach/drain", device_id: "accu", to_percent: 30 },
    { type: "domotiapp_coach/coach/drain", device_id: "accu", to_percent: null },
  ]);

  // Loopt het, dan staat de schuif op het doel van nu, met een knop om te stoppen.
  el.coach_.accu = { ...el.coach_.accu, boost: true, boost_to: 80 };
  await el.toggleBoost_(0);
  assert.deepEqual([geopend[2].waarde, geopend[2].actief], [80, true]);

  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(!bron.includes("data-drain-to"), "het vak naast Nu leegladen is weg");
  assert.match(bron, /button\.boost\.ring\[aria-pressed="true"\]::before/, "de ring om de knop");
});

proef("de woning telt mee wat de batterij afgeeft", () => {
  const r = woningMetBatterij(-2250);
  assert.equal(r.house, 2274);
  assert.equal(r.devices[0].watts, 2250);
  assert.equal(r.devices[0].details[0].text, "ontlaadt");
});

proef("en wat de batterij laadt is geen verbruik van de woning", () => {
  const staten = { "sensor.afname": { state: "2300", attributes: { unit_of_measurement: "W" } } };
  const r = woningMetBatterij(2000, staten);
  assert.equal(r.house, 300);
  assert.equal(r.devices[0].details[0].text, "laadt");
});

// --- In geld (v0.101.0) -------------------------------------------------------
// De eigenaar op 28-09-2026: "ik wil op het historie overzicht duidelijk hebben wat
// ik heb bespaard die dag, totaal uitgegeven en totaal bespaard", en "stel alles
// goed op elkaar af".
const geld = await import("../custom_components/domotiapp_coach/frontend/src/geld.js");
const VAST = { type: "fixed", netting: true, fixed: { all_in_price: 0.24171, feed_in_tariff: 0.0721, feed_in_costs: 0.052756 } };
const TARIEF = { buy: 0.24171, feedIn: 0.0721 - 0.052756 };

proef("salderen: tot 2027 is een teruggeleverde kWh de prijs min de terugleverkosten, daarna de vergoeding", () => {
  const voor = geld.prijsOp(VAST, TARIEF, new Map(), new Date(2026, 8, 28, 12));
  assert.ok(Math.abs(voor.koop - 0.24171) < 1e-9 && Math.abs(voor.terug - (0.24171 - 0.052756)) < 1e-9, `${voor.terug}`);
  const na = geld.prijsOp(VAST, TARIEF, new Map(), new Date(2027, 0, 1, 12));
  assert.ok(Math.abs(na.terug - (0.0721 - 0.052756)) < 1e-9, `${na.terug}`);
  const zonder = geld.prijsOp({ ...VAST, netting: false }, TARIEF, new Map(), new Date(2026, 8, 28, 12));
  assert.ok(Math.abs(zonder.terug - (0.0721 - 0.052756)) < 1e-9, "zonder het vinkje de vergoeding");
});

proef("salderen bij een dynamisch contract: de prijs van dat uur min opslag en terugleverkosten, zoals de coach", () => {
  const dyn = { type: "dynamic", netting: true, dynamic: { supplier_markup: 0.02, vat_percent: 21, feed_in_costs: 0.0182, feed_in_bonus: 0 } };
  const uur = new Date(2026, 8, 28, 13);
  const p = geld.prijsOp(dyn, { buy: 0.3, feedIn: null }, new Map([[uur.getTime(), 0.25]]), uur);
  assert.ok(Math.abs(p.terug - (0.25 - 0.02 * 1.21 - 0.0182)) < 1e-9, `${p.terug}`);
});

proef("de balans: uitgegeven en bespaard, en de drie delen tellen samen op tot bespaard", () => {
  const dag = new Date(2026, 8, 28, 12);
  const b = geld.balans({
    rijen: [{ start: dag, own: 10, bought: 4, sold: 6, used: 14 }],
    prijs: (w) => geld.prijsOp(VAST, TARIEF, new Map(), w),
    gas: [{ start: dag, value: 2 }],
    contract: { ...VAST, gas: { type: "fixed", price: 1.33 } },
    accu: 0.034,
    coach: { saved: 0.3, solar_saved: 0.2, wait_saved: 0.1 },
  });
  const terug = 0.24171 - 0.052756;
  assert.ok(Math.abs(b.stroom - 4 * 0.24171) < 1e-9);
  assert.ok(Math.abs(b.terug - 6 * terug) < 1e-9);
  assert.ok(Math.abs(b.uitgegeven - (4 * 0.24171 - 6 * terug + 2 * 1.33)) < 1e-9, `${b.uitgegeven}`);
  // Sinds v0.147.0 is bespaard een aparte som: de zon die je zelf gebruikte tegen de
  // inkoopprijs, zonder teruglevering (die zit in de kosten). Zonder uren van de herkomst
  // het kasboek van de batterij, en van de beurten het wachten.
  assert.ok(Math.abs(b.bespaard - (10 * 0.24171 + 0.034 + 0.1)) < 1e-9, `${b.bespaard}`);
  const som = b.delen.zon + b.delen.accu + b.delen.coach;
  assert.ok(Math.abs(som - b.bespaard) < 1e-9, `${som} tegen ${b.bespaard}`);
  assert.equal(b.zonder, undefined, "geen zonder meer: de twee sommen staan los");
});

proef("het kasboek van de batterij telt alleen de dagen van de periode", () => {
  const settings = { battery_state: [{ device: "b", earned_days: { "2026-09-27": 0.5, "2026-09-28": 0.034, "2026-09-29": 1 } }] };
  const r = geld.accuVerdiend(settings, new Date(2026, 8, 28), new Date(2026, 8, 29));
  assert.ok(Math.abs(r.euro - 0.034) < 1e-9 && r.dagen === 1, `${r.euro} ${r.dagen}`);
});

// De eigenaar op 05-10-2026, bij "Opgeleverd € 0,74 in 8 dagen": "dat geld fluctueert
// telkens en klopt niet ... Komt ook niet overeen met de historie." Laden is nu
// inkopen: opgeleverd telt pas bij ontladen (v0.107.0, `Voorraad` in batterij.py).
proef("laden is inkopen: Historie telt opgeleverd, en wat er in de batterij bij kwam staat bij Uitgegeven", () => {
  const settings = { battery_state: [{
    device: "b",
    // 27-09 van voor v0.107.0: alleen het kasboek. 28-09: 's nachts € 1,00 van het
    // net erin, overdag eruit voor € 1,20, en € 0,40 ervan zit er 's avonds nog in.
    earned_days: { "2026-09-27": 0.5, "2026-09-28": -0.2 },
    realized_days: { "2026-09-27": 0.5, "2026-09-28": 0.2 },
  }] };
  const dag = geld.accuVerdiend(settings, new Date(2026, 8, 28), new Date(2026, 8, 29));
  assert.ok(Math.abs(dag.euro - 0.2) < 1e-9 && Math.abs(dag.voorraad - 0.4) < 1e-9 && dag.dagen === 1,
    `${dag.euro} ${dag.voorraad}`);
  const oud = geld.accuVerdiend(settings, new Date(2026, 8, 27), new Date(2026, 8, 28));
  assert.ok(Math.abs(oud.euro - 0.5) < 1e-9 && oud.voorraad === 0, "een dag van voor v0.107.0 telt zoals hij geteld is");

  // Zonder uren van de herkomst telt het kasboek bij de batterij, en wat er nog in zit
  // staat als regel onder de kosten.
  const rij = { start: new Date(2026, 8, 28, 12), own: 0, bought: 10, sold: 0 };
  const prijs = () => ({ koop: 0.3, terug: 0.1 });
  const met = geld.balans({ rijen: [rij], prijs, accu: dag.euro, accuVoorraad: dag.voorraad });
  assert.ok(Math.abs(met.uitgegeven - 3) < 1e-9 && Math.abs(met.delen.accu - 0.2) < 1e-9);
  assert.ok(Math.abs(met.voorraad - 0.4) < 1e-9);
  // Met uren van de herkomst (v0.147.0) gaan die voor het kasboek.
  const metUren = geld.balans({ rijen: [{ ...rij, zonEuro: 0.5, accuEuro: 0.1, handelEuro: 0.3 }], prijs, accu: 9 });
  assert.ok(Math.abs(metUren.delen.zon - 0.5) < 1e-9 && Math.abs(metUren.delen.accu - 0.1) < 1e-9
    && Math.abs(metUren.delen.coach - 0.3) < 1e-9, JSON.stringify(metUren.delen));

  // De regel onder Uitgegeven, en in het rapport.
  const el = Object.create(Historie.prototype);
  assert.deepEqual(el.voorraadRegel_({ metAccu: true, voorraad: 0.4 }), { naam: "Waarvan nog in je batterij", tekst: "€ 0,40" });
  assert.deepEqual(el.voorraadRegel_({ metAccu: true, voorraad: -0.8 }), { naam: "En uit je batterij, eerder betaald", tekst: "€ 0,80" });
  assert.equal(el.voorraadRegel_({ metAccu: true, voorraad: 0.001 }), null);
});

// De eigenaar op 14-10-2026, bij "Wat erin zit: ingekocht voor € 2,02": "snap ik nog niet
// helemaal", en daarna: weghalen. Op de kaart alleen Opgeleverd; Historie houdt de voorraad.
proef("de kaart van de batterij zegt wat ze opleverde, en niet meer wat erin zit (v0.118.1)", () => {
  const rijen = (earned) => Object.fromEntries(batteryRows({ ...BESLUIT_BATTERIJ, earned }).map((r) => [r.label, r.text]));
  for (const voorraad of [0.55, -0.3, 2.02]) {
    const r = rijen({ euro: 1.4, days: 2, stock_euro: voorraad });
    assert.equal(r["Opgeleverd"], "€ 1,40 in 2 dagen");
    assert.equal(r["Wat erin zit"], undefined, `geen regel bij ${voorraad}`);
  }
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/battery.js", import.meta.url), "utf-8");
  assert.doesNotMatch(bron, /`ingekocht voor|label: "Wat erin zit"/, "alleen nog in de uitleg");
});

proef("geen datum, geen investeringen; Terugverdiend alleen op de kaart van de batterij (v0.101.1, v0.148.0)", () => {
  // De eigenaar op 29-09-2026: een datum in het paneel die afwijkt van wat een
  // installateur de klant voorrekende is niet te verdedigen. "Haal het invullen
  // van de kosten van de panelen weg en de batterij", met de teksten erbij.
  // Op 22-10-2026: "ja ik wil hem toch terug hebben", alleen voor de
  // thuisbatterij, als wat er al terug is en zonder datum, met een vinkje voor
  // de bewoner. Investeringen, een datum en Historie of het rapport blijven weg.
  assert.equal(geld.terugverdienen, undefined);
  assert.equal(Historie.prototype.terugRijen_, undefined);
  const lees = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/${pad}`, import.meta.url), "utf8");
  const bronnen = {
    "frontend/src/views/history.js": lees("frontend/src/views/history.js"),
    "frontend/src/views/installation.js": lees("frontend/src/views/installation.js"),
    "frontend/src/views/devices.js": lees("frontend/src/views/devices.js"),
    "frontend/src/devices.js": lees("frontend/src/devices.js"),
    "frontend/src/battery.js": lees("frontend/src/battery.js"),
    "frontend/src/report.js": lees("frontend/src/report.js"),
    "websocket.py": lees("websocket.py"),
    "const.py": lees("const.py"),
  };
  for (const [pad, bron] of Object.entries(bronnen)) {
    for (const woord of ["purchase_price", "investments", "Aankoopprijs", "Investeringen", "Terugverdiend rond"]) {
      assert.ok(!bron.includes(woord), `${woord} staat nog in ${pad}`);
    }
  }
  for (const pad of ["frontend/src/views/history.js", "frontend/src/report.js"]) {
    for (const woord of ["payback", "Terugverdiend", "wear_price"]) {
      assert.ok(!bronnen[pad].includes(woord), `${woord} staat in ${pad}`);
    }
  }
});

proef("Terugverdiend op de kaart van de batterij: wat er al terug is, met een balk, zonder datum (v0.148.0)", () => {
  const regel = (earned, aanschaf) => batteryRows({ ...BESLUIT_BATTERIJ, earned }, { aanschaf }).find((r) => r.label === "Terugverdiend");
  const r = regel({ euro: 45, days: 30 }, 4500);
  assert.equal(r.text, "€ 45,00 van € 4.500");
  assert.equal(r.deel, 0.01);
  // Zonder aanschafprijs, of voor wie hem niet mag zien (de kaart geeft dan null), geen regel.
  assert.equal(regel({ euro: 45, days: 30 }, null), undefined);
  assert.equal(regel({ euro: 45, days: 30 }, 0), undefined);
  assert.equal(batteryRows({ ...BESLUIT_BATTERIJ, earned: { euro: 45, days: 30 } }).find((r) => r.label === "Terugverdiend"), undefined);
  // Nog niets gemeten: geen regel, ook niet met een prijs.
  assert.equal(regel({ euro: 0, days: 0 }, 4500), undefined);
  // Een batterij die tot nu toe kostte: nul en een lege balk, geen min (v0.148.1). De
  // eigenaar op 22-10-2026: "min getal wil ik niet, zet dan nul tot dat hij boven de nul is."
  const min = regel({ euro: -7.46, days: 25 }, 3682.35);
  assert.equal(min.text, "€ 0,00 van € 3.682");
  assert.equal(min.deel, 0);
  assert.equal(opgeleverdTekst({ euro: -7.46, days: 25 })[0].text, "€ 0,00 in 25 dagen");
  assert.equal(opgeleverdTekst({ euro: -0.004, days: 1 })[0].text, "€ 0,00 in 1 dag", "ook geen -0,00");
  // Daarboven gewoon het bedrag.
  assert.equal(regel({ euro: 0.5, days: 26 }, 3682.35).text, "€ 0,50 van € 3.682");
  // Terugverdiend: de balk vol, en nog steeds geen datum of "klaar".
  const vol = regel({ euro: 5200, days: 900 }, 4500);
  assert.equal(vol.text, "€ 5.200,00 van € 4.500");
  assert.equal(vol.deel, 1);
  assert.ok(!batteryRows({ ...BESLUIT_BATTERIJ, earned: { euro: 5200, days: 900 } }, { aanschaf: 4500 }).some((x) => /rond|klaar|\d{4}-\d{2}/.test(`${x.label} ${x.text}`)));
  // Het vinkje voor de bewoner staat bij Installatie, en gaat mee bij opslaan.
  assert.ok(Object.create(Installatie.prototype).render().includes('id="terug-bewoner"'));
  const uit = Object.create(Installatie.prototype).payload_({ installation: { payback_resident: true, circuits: [] }, contract: {} });
  assert.equal(uit.installation.payback_resident, true);
});

proef("Historie: Energie en Sessies, niet meer Beurten (v0.126.4)", () => {
  // De eigenaar op 16-10-2026: "maak daar Energie en Sessies van."
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
  assert.ok(bron.includes('<option value="energie">Energie</option>'), "Energie in de keuzelijst");
  assert.ok(bron.includes('<option value="bespaard">Sessies</option>'), "Sessies in de keuzelijst, de waarde blijft bespaard");
  assert.ok(bron.includes('<div class="eyebrow">Sessies</div>'), "de kop van de kaart");
  // Alles tussen aanhalingstekens dat de bewoner leest: geen beurt meer. Het
  // commentaar eruit (daar citeert het de eigenaar), en de klasse van de tabel.
  const zonder = bron
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/table\.beurten|class="beurten"/g, "");
  const teksten = zonder.match(/"[^"\n]*"|`[^`]*`/g) ?? [];
  const fout = teksten.filter((t) => /\bbeurt(en)?\b/i.test(t));
  assert.deepEqual(fout, [], "nog beurt in een tekst van Historie");
});

// --- de thuisbatterij in Historie (v0.101.2) ---------------------------------
// Bij de eigenaar op 29-09-2026 om 10:00: "Door je zon € -0,56" naast "Door je
// thuisbatterij € 0,60", en 2,65 kWh verbruikt waar het huis er ruim vijf
// gebruikte. De uren van 00:00 tot 09:00 zoals de recorder ze die dag gaf: zon,
// van het net, naar het net, en wat de batterij netto opnam (gemiddeld vermogen).
const { huisMetAccu } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
const NACHT_29 = [
  [0.0, 0.02, 0.0, -0.765], [0.0, 0.0, 0.0, -0.570], [0.0, 0.0, 0.0, -0.559], [0.0, 0.0, 0.0, -0.573],
  [0.0, 0.42, 0.0, -0.145], [0.0, 0.60, 0.0, 0.0], [0.0, 0.58, 0.0, 0.0], [0.0, 0.57, 0.0, 0.0],
  [0.15, 0.31, 0.0, 0.0],
].map(([zon, af, terug, accu], uur) => {
  const own = Math.max(0, zon - terug);
  return { start: new Date(2026, 8, 29, uur), own, bought: af, sold: terug, ...huisMetAccu(own, af, { battery: accu, voor: 0 }) };
});

proef("de eigenaar, 29-09 tot 09:00: de nacht op de batterij is verbruik, en de zon wordt niet negatief", () => {
  const verbruikt = NACHT_29.reduce((s, r) => s + r.used, 0);
  assert.ok(Math.abs(verbruikt - 5.262) < 0.001, `${verbruikt}`);
  const vanNet = NACHT_29.reduce((s, r) => s + r.fromGrid, 0);
  assert.ok(Math.abs(vanNet - 2.50) < 0.001, `${vanNet}`);
  const b = geld.balans({ rijen: NACHT_29, prijs: (w) => geld.prijsOp(VAST, TARIEF, new Map(), w), contract: VAST, accu: 0.60 });
  assert.ok(Math.abs(b.delen.zon - 0.15 * 0.24171) < 1e-9, `zon ${b.delen.zon}`);
  assert.ok(Math.abs(b.bespaard - (0.15 * 0.24171 + 0.60)) < 1e-9, `bespaard ${b.bespaard}`);
  assert.ok(Math.abs(b.delen.zon + b.delen.accu + b.delen.coach - b.bespaard) < 1e-9);
});

proef("huisMetAccu: laden uit de zon is geen verbruik, laden van het net telt niet als van het net naar het huis", () => {
  const zon = huisMetAccu(3, 0.2, { battery: 2, voor: 2 });
  assert.ok(Math.abs(zon.used - 1.2) < 1e-9 && Math.abs(zon.fromGrid - 0.2) < 1e-9 && Math.abs(zon.zonInAccu - 2) < 1e-9, JSON.stringify(zon));
  const net = huisMetAccu(0, 3, { battery: 2.5, voor: 2.5 });
  assert.ok(Math.abs(net.used - 0.5) < 1e-9 && Math.abs(net.fromGrid - 0.5) < 1e-9 && net.zonInAccu === 0, JSON.stringify(net));
  const zonder = huisMetAccu(4, 1);
  assert.deepEqual(zonder, { used: 5, fromGrid: 1, ownUse: 4, battery: 0, zonInAccu: 0 });
});

proef("de zon die de batterij in ging: uit de telling van de coach, en daarvoor uit het vak zelf", () => {
  const dag = new Date(2026, 9, 1, 12);
  const terug = 0.24171 - 0.052756;
  const rij = { start: dag, own: 3, bought: 0.2, sold: 1, ...huisMetAccu(3, 0.2, { battery: 2, voor: 2 }) };
  const b = geld.balans({ rijen: [rij], prijs: (w) => geld.prijsOp(VAST, TARIEF, new Map(), w), contract: VAST, accu: 0 });
  // Sinds v0.147.0 zonder teruglevering: die zit in de kosten.
  assert.ok(Math.abs(b.delen.zon - (3 * 0.24171 - 2 * 0.052756)) < 1e-9, `${b.delen.zon}`);
  assert.ok(terug > 0);
  const geteld = geld.balans({
    rijen: [{ ...rij, zonInAccu: 0 }], prijs: (w) => geld.prijsOp(VAST, TARIEF, new Map(), w), contract: VAST, accuZon: 0.1,
  });
  assert.ok(Math.abs(geteld.delen.zon - (3 * 0.24171 - 0.1)) < 1e-9, `${geteld.delen.zon}`);
  const settings = { battery_state: [{ device: "b", solar_stored_days: { "2026-09-30": 0.5, "2026-10-01": 0.1 } }] };
  assert.ok(Math.abs(geld.accuZon(settings, new Date(2026, 9, 1), new Date(2026, 9, 2)).euro - 0.1) < 1e-9);
});

proef("de batterij per vak: uren in hun dag, en de schatting alleen voor wat de coach nog niet telde", () => {
  const el = Object.create(Historie.prototype);
  const d1 = new Date(2026, 8, 28).getTime();
  const d2 = new Date(2026, 8, 29).getTime();
  const d3 = new Date(2026, 8, 30).getTime();
  const uur = (d, h) => d + h * 3600000;
  el.settings_ = { battery_state: [{ device: "b", solar_stored_from: new Date(2026, 8, 29, 14, 5).toISOString() }] };
  el.accu_ = new Map([["b", [
    { start: uur(d1, 10), kwh: 1 }, { start: uur(d1, 22), kwh: -0.5 },
    { start: uur(d2, 10), kwh: 2 }, { start: uur(d3, 1), kwh: -1 },
  ]]]);
  const tijden = [d1, d2, d3];
  const vakken = el.accuPerVak_(tijden, (i) => tijden[i + 1] ?? d3 + 86400000);
  assert.deepEqual(vakken.map((v) => v.battery), [0.5, 2, -1]);
  assert.deepEqual(vakken.map((v) => v.voor), [0.5, 0, 0], "28-09 helemaal voor de telling, 29-09 niet meer");
  // Per uur op de dag zelf: de uren tot de telling begon wel, daarna niet.
  const uren = Array.from({ length: 24 }, (_, h) => uur(d2, h));
  el.accu_ = new Map([["b", [{ start: uur(d2, 10), kwh: 0.8 }, { start: uur(d2, 15), kwh: 0.6 }]]]);
  const perUur = el.accuPerVak_(uren, (i) => uren[i + 1] ?? d3);
  assert.equal(perUur[10].voor, 0.8);
  assert.equal(perUur[15].voor, 0);
  assert.equal(perUur[15].battery, 0.6);
  // Geladen en ontladen per vak, apart (v0.126.0).
  el.accu_ = new Map([
    ["b", [{ start: uur(d1, 10), kwh: 1, erin: 1.2, eruit: 0.2 }, { start: uur(d1, 22), kwh: -0.5, erin: 0, eruit: 0.5 }]],
    ["c", [{ start: uur(d1, 12), kwh: 0.3, erin: 0.3, eruit: 0 }, { start: uur(d2, 2), kwh: -0.3, erin: 0, eruit: 0.3 }]],
  ]);
  const apart = el.accuPerVak_(tijden, (i) => tijden[i + 1] ?? d3 + 86400000);
  assert.deepEqual(apart.map((v) => [v.erin, v.eruit].map((x) => Math.round(x * 1000) / 1000)), [[1.5, 0.7], [0, 0.3], [0, 0]]);
});

proef("fetchBattery: tellers, een sensor met een teken en twee losse, en van vandaag alleen de verstreken uren", async () => {
  const { fetchBattery } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const uur = new Date(2026, 8, 29, 3).getTime();
  const vragen = [];
  const hass = {
    callWS: async (v) => {
      vragen.push(v);
      const uit = {};
      for (const id of v.statistic_ids) {
        if (v.types[0] === "change") uit[id] = [{ start: uur, change: id.endsWith("_in") ? 1.2 : 0.2 }];
        else uit[id] = [{ start: uur, mean: { "sensor.laad": 800, "sensor.ontlaad": 100, "sensor.teken": 500 }[id] }];
      }
      return uit;
    },
  };
  const accus = [
    { id: "meter", entities: { energy_in: "sensor.m_in", energy_out: "sensor.m_uit" }, entity: "sensor.teken" },
    { id: "twee", entities: { charge_power: "sensor.laad", discharge_power: "sensor.ontlaad" } },
    { id: "teken", entity: "sensor.teken", battery: { power_invert: true }, entities: {} },
    { id: "niets", entities: {} },
  ];
  const r = await fetchBattery(hass, accus, "day", new Date(2026, 8, 29));
  assert.ok(Math.abs(r.get("meter")[0].kwh - 1.0) < 1e-9, "de kWh-meter gaat voor");
  assert.ok(Math.abs(r.get("twee")[0].kwh - 0.7) < 1e-9, `${r.get("twee")[0].kwh}`);
  assert.ok(Math.abs(r.get("teken")[0].kwh + 0.5) < 1e-9, "omgekeerd teken: 500 W is ontladen");
  assert.equal(r.has("niets"), false);
  assert.ok(vragen.every((v) => v.period === "hour"), "per uur, ook als het vak een uur is");
  // Geladen en ontladen apart (v0.126.0): tellers en losse sensoren meten het
  // zelf, een sensor met een teken alleen netto per uur.
  const apart = (id) => [r.get(id)[0].erin, r.get(id)[0].eruit].map((x) => Math.round(x * 1000) / 1000);
  assert.deepEqual(apart("meter"), [1.2, 0.2]);
  assert.deepEqual(apart("twee"), [0.8, 0.1]);
  assert.deepEqual(apart("teken"), [0, 0.5]);
  // Over een jaar per dag; de dag van vandaag telt alleen de uren die voorbij zijn.
  const vandaag = new Date();
  vandaag.setHours(0, 0, 0, 0);
  const jaarVragen = [];
  const jaar = {
    callWS: async (v) => {
      jaarVragen.push(v);
      return { "sensor.laad": [{ start: vandaag.getTime(), mean: 1000 }], "sensor.teken": [{ start: vandaag.getTime(), mean: 1000 }] };
    },
  };
  const j = await fetchBattery(
    jaar,
    [{ id: "t", entities: { charge_power: "sensor.laad" } }, { id: "s", entity: "sensor.teken", entities: {} }],
    "year",
    new Date(vandaag.getFullYear(), 0, 1)
  );
  const verstreken = Math.floor((Date.now() - vandaag.getTime()) / 3600000);
  assert.ok(Math.abs(j.get("t")[0].kwh - verstreken) < 1e-9, `${j.get("t")[0].kwh} tegen ${verstreken}`);
  assert.ok(Math.abs(j.get("t")[0].erin - verstreken) < 1e-9);
  // Een sensor met een teken ook over een jaar per uur: per dag valt middag
  // laden en avond ontladen tegen elkaar weg.
  const vraagTeken = jaarVragen.find((v) => v.statistic_ids.includes("sensor.teken"));
  assert.equal(vraagTeken.period, "hour");
  assert.ok(!vraagTeken.statistic_ids.includes("sensor.laad"));
  assert.equal(jaarVragen.find((v) => v.statistic_ids.includes("sensor.laad")).period, "day");
  assert.ok(Math.abs(j.get("s")[0].kwh - 1) < 1e-9, "een uur van 1000 W");
});

proef("fetchBattery: de eigen tellers van de batterij voor de vermogenssensoren, een kWh-meter daarvoor (v0.126.1)", async () => {
  const { fetchBattery } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const uur = new Date(2026, 9, 14, 12).getTime();
  // Wat Home Assistant van elke sensor heeft; een sensor die er niet in staat
  // heeft geen statistiek.
  const bekend = {
    "sensor.m_in": 1.0, "sensor.m_uit": 0.1,
    "sensor.a_in": 1.25, "sensor.a_uit": 0.5,
    "sensor.laad": 1340, "sensor.ontlaad": 570,
    "sensor.half_in": 0.9,
  };
  const hass = {
    callWS: async (v) => {
      const uit = {};
      for (const id of v.statistic_ids) {
        if (!(id in bekend)) continue;
        uit[id] = [v.types[0] === "change" ? { start: uur, change: bekend[id] } : { start: uur, mean: bekend[id] }];
      }
      return uit;
    },
  };
  const vermogen = { charge_power: "sensor.laad", discharge_power: "sensor.ontlaad" };
  const accus = [
    { id: "meter", entities: { energy_in: "sensor.m_in", energy_out: "sensor.m_uit", accu_in: "sensor.a_in", accu_out: "sensor.a_uit", ...vermogen } },
    { id: "accu", entities: { accu_in: "sensor.a_in", accu_out: "sensor.a_uit", ...vermogen } },
    { id: "geen-statistiek", entities: { accu_in: "sensor.weg_in", accu_out: "sensor.weg_uit", ...vermogen } },
    { id: "half", entities: { accu_in: "sensor.half_in", accu_out: "sensor.weg_uit", ...vermogen } },
    { id: "alleen-vermogen", entities: vermogen },
  ];
  const r = await fetchBattery(hass, accus, "day", new Date(2026, 9, 14));
  const apart = (id) => [r.get(id)[0].erin, r.get(id)[0].eruit].map((x) => Math.round(x * 1000) / 1000);
  assert.deepEqual(apart("meter"), [1.0, 0.1], "de kWh-meter gaat voor alles");
  assert.deepEqual(apart("accu"), [1.25, 0.5], "de tellers van de batterij voor het vermogen");
  assert.deepEqual(apart("geen-statistiek"), [1.34, 0.57], "tellers zonder statistiek: terug naar het vermogen");
  assert.deepEqual(apart("half"), [1.34, 0.57], "één teller is geen paar");
  assert.deepEqual(apart("alleen-vermogen"), [1.34, 0.57]);
  assert.ok(Math.abs(r.get("accu")[0].kwh - 0.75) < 1e-9, "netto is erin min eruit, uit dezelfde bron");
});

// --- een reserveprijssensor (v0.101.3) -----------------------------------------
// De eigenaar op 29-09-2026, toen Frank Energie eruit lag: "ik heb ook Nord Pool
// draaien, dat wil ik als fallback hebben." Het paneel tekent dan de lijst van
// de coach, en Historie vult een vak zonder prijs aan met de reserve.
const prijsbron = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");

proef("reserve: het paneel tekent de lijst van de coach als de reserve invalt of de sensor geen lijst heeft", () => {
  const nu = new Date();
  const begin = new Date(nu.getTime() - 5 * 60_000);
  const eind = new Date(nu.getTime() + 10 * 60_000);
  const contract = { type: "dynamic", dynamic: { source: "all_in", all_in_entity: "sensor.frank", fallback_entity: "sensor.np" } };
  const frank = { get: (id) => (id === "sensor.frank" ? { state: "0.30", attributes: { prices: [
    { from: begin.toISOString(), till: eind.toISOString(), price: 0.3 }] } } : undefined) };
  const weg = { get: (id) => (id === "sensor.frank" ? { state: "unavailable", attributes: {} } : undefined) };
  prijsbron.zetCoachPrijzen({ reserve: false, rows: [{ start: begin, end: eind, price: 0.27685, feedIn: 0.1 }] });
  assert.equal(prijsbron.priceForecast(frank, contract)[0].price, 0.3, "Frank werkt: Frank");
  assert.equal(prijsbron.priceNow(frank, contract), 0.3);
  assert.equal(prijsbron.priceForecast(weg, contract)[0].price, 0.27685, "Frank weg: de lijst van de coach");
  assert.equal(prijsbron.priceNow(weg, contract), 0.27685);
  prijsbron.zetCoachPrijzen({ reserve: true, rows: [{ start: begin, end: eind, price: 0.27685, feedIn: 0.1 }] });
  assert.equal(prijsbron.priceForecast(frank, contract)[0].price, 0.27685, "zegt de coach dat de reserve invalt, dan die");
  assert.ok(Math.abs(prijsbron.tariff(weg, contract).feedIn - 0.1) < 1e-9);
  assert.equal(prijsbron.reserveValtIn(), true);
  prijsbron.zetCoachPrijzen({});
  assert.deepEqual(prijsbron.priceForecast(weg, contract), [], "zonder lijst van de coach: niets, zoals altijd");
});

proef("Historie: een marktprijs krijgt belasting, opslag en btw, en een vak zonder prijs die van de reserve", () => {
  const markt = { type: "dynamic", dynamic: { source: "market", energy_tax: 0.1088, supplier_markup: 0.02, vat_percent: 21 } };
  const m = prijsbron.allInPrijzen(new Map([[1, 0.1]]), new Map([[1, 0.5], [2, 0.2]]), markt);
  assert.ok(Math.abs(m.get(1) - (0.1 + 0.1088 + 0.02) * 1.21) < 1e-9, `${m.get(1)}`);
  assert.ok(Math.abs(m.get(2) - (0.2 + 0.1088 + 0.02) * 1.21) < 1e-9, "de reserve is standaard een marktprijs");
  const allIn = { type: "dynamic", dynamic: { source: "all_in", fallback_entity: "sensor.reserve", fallback_source: "all_in", energy_tax: 0.1088, supplier_markup: 0.02, vat_percent: 21 } };
  const a = prijsbron.allInPrijzen(new Map([[1, 0.3]]), new Map([[1, 0.9], [2, 0.25]]), allIn);
  assert.equal(a.get(1), 0.3, "de eigen sensor gaat voor");
  assert.equal(a.get(2), 0.25, "een all-in reserve blijft zoals hij is");
  // v0.129.0: zonder reservesensor is de kale marktprijs de reserve, en die krijgt
  // belasting, opslag en btw.
  const kaal = { type: "dynamic", dynamic: { source: "all_in", market_entity: "sensor.np", energy_tax: 0.09161, supplier_markup: 0.016529, vat_percent: 21 } };
  const k = prijsbron.allInPrijzen(new Map([[1, 0.3]]), new Map([[2, 0.2]]), kaal);
  assert.ok(Math.abs(k.get(2) - (0.2 + 0.09161 + 0.016529) * 1.21) < 1e-9, `${k.get(2)}`);
});

// Sinds v0.129.0 is de kale marktprijs vanzelf de reserve; de reservesensor blijft
// voor een tweede all-in prijs, en staat er alleen als hij is ingevuld.
proef("het formulier heeft een reserveprijssensor, als tweede all-in prijs", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/contract.js", import.meta.url), "utf8");
  assert.ok(bron.includes('id="dyn-reserve"') && bron.includes('["dyn-reserve", "fallback_entity"]'));
  assert.ok(bron.includes('d.fallback_source = "all_in"'));
  const py = readFileSync(new URL("../custom_components/domotiapp_coach/websocket.py", import.meta.url), "utf8");
  assert.ok(py.includes('vol.Optional("fallback_entity")') && py.includes('vol.Optional("fallback_source")'));
});

proef("de geschiedenis onder Meldingen laat twee weken zien (v0.101.5)", async () => {
  // De eigenaar op 29-09-2026: "max 2 weken, anders teveel scrollen."
  const { recent, GESCHIEDENIS_DAGEN } = await import("../custom_components/domotiapp_coach/frontend/src/views/notifications.js");
  assert.equal(GESCHIEDENIS_DAGEN, 14);
  const nu = new Date(2026, 8, 29, 14, 0);
  const op = (d, h = 12) => ({ at: new Date(2026, 8, d, h).toISOString(), message: "x" });
  const lijst = [op(29), op(16, 0), op(15, 23), op(1)];
  const over = recent(lijst, nu);
  assert.deepEqual(over.map((i) => new Date(i.at).getDate()), [29, 16], "vandaag en de dertien dagen ervoor, vanaf middernacht");
  assert.deepEqual(recent([{ at: "geen datum" }], nu), []);
});

proef("Apparaten: een apparaat hangt aan de hoofdkast, een onderverdeelkast of een groep", () => {
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = { installation: { circuits: [
    { id: "lounge", kind: "kast", name: "Lounge" }, { id: "paal", kind: "groep", name: "Laadpaal", parent: "lounge" },
  ] }, devices: [] };
  const paal = { id: "p", type: "laadpaal", brand: "easee", controllable: true, device_id: "x", circuit: "paal",
    entities: { status: "sensor.s", limit: "number.l" } };
  const html = el.controlHtml_(paal, 0);
  assert.ok(html.includes("Hangt aan") && html.includes(">Hoofdkast</option>"), html.slice(0, 200));
  assert.ok(html.includes(">Lounge (onderverdeelkast)</option>") && html.includes('value="paal" selected>Laadpaal (groep)</option>'));
});

// --- de accustand in kWh op de kaarten (v0.101.6) --------------------------------
// De eigenaar op 29-09-2026: "op de laadpaalkaart de batterijstand van de auto zien
// als die in HA staat, en de accu kWh van de batterij, nu zie ik alleen het percentage."
proef("accuTekst: het percentage met wat erin zit, en zonder inhoud alleen het percentage", async () => {
  const { accuTekst } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  assert.equal(accuTekst(39, 14.5), "39 % · 5,7 van 14,5 kWh");
  assert.equal(accuTekst(68, 19.7), "68 % · 13,4 van 19,7 kWh");
  assert.equal(accuTekst(39, NaN), "39 %");
  assert.equal(accuTekst(39, 0), "39 %");
});

proef("de kaart van de thuisbatterij zegt hoeveel kWh erin zit, uit haar inhoudsensor of zoals ingevuld", () => {
  const staten = {
    "sensor.batterij_soc": { state: "39", attributes: { unit_of_measurement: "%" } },
    "sensor.batterij_inhoud": { state: "14500", attributes: { unit_of_measurement: "Wh" } },
  };
  const feed = { get: (id) => staten[id] };
  const accu = { id: "b", type: "thuisbatterij", brand: "anker", entity: "", entities: { soc: "sensor.batterij_soc", capacity: "sensor.batterij_inhoud" } };
  const r = new LiveSource().sample(feed, { sources: {}, devices: [accu] });
  const regel = r.devices[0].details.find((d) => d.label === "Accustand");
  assert.equal(regel?.text, "39 % · 5,7 van 14,5 kWh", JSON.stringify(r.devices[0].details));
  const ingevuld = { ...accu, entities: { soc: "sensor.batterij_soc" }, battery: { capacity_kwh: 10 } };
  const r2 = new LiveSource().sample(feed, { sources: {}, devices: [ingevuld] });
  assert.equal(r2.devices[0].details.find((d) => d.label === "Accustand")?.text, "39 % · 3,9 van 10,0 kWh");
});

// De eigenaar op 10-10-2026: "ik heb nu ook een batterijtemperatuur van de anker, ik wil
// dat ik die kan invullen en dat je die toont op de batterijkaart." Een optioneel veld
// voor elk merk, op de kaart direct onder de accustand, met één cijfer achter de komma.
proef("de temperatuur van de thuisbatterij is in te vullen en staat onder de accustand (v0.108.0)", () => {
  for (const brand of ["anker", "overig"]) {
    const veld = veldenVan({ type: "thuisbatterij", brand }).find((f) => f.key === "temperature");
    assert.ok(veld, `${brand} heeft een veld voor de temperatuur`);
    assert.ok(!veld.needed && !veld.hideRow, "optioneel, en wel op de kaart");
  }
  const staten = {
    "sensor.batterij_soc": { state: "39", attributes: { unit_of_measurement: "%" } },
    "sensor.batterij_temp": { state: "28.0", attributes: { unit_of_measurement: "°C", device_class: "temperature" } },
    "select.batterij_modus": { state: "third_party_control", attributes: { options: [] } },
  };
  const feed = { get: (id) => staten[id] };
  const accu = { id: "b", type: "thuisbatterij", brand: "anker", entity: "",
    entities: { soc: "sensor.batterij_soc", temperature: "sensor.batterij_temp", mode: "select.batterij_modus" } };
  const labels = (r) => r.devices[0].details.map((d) => d.label);
  const r = new LiveSource().sample(feed, { sources: {}, devices: [accu] });
  assert.deepEqual(labels(r).slice(0, 3), ["Accustand", "Temperatuur", "Bedrijfsmodus"], JSON.stringify(labels(r)));
  assert.equal(r.devices[0].details[1].text, "28 °C");
  staten["sensor.batterij_temp"].state = "27.46";
  assert.equal(new LiveSource().sample(feed, { sources: {}, devices: [accu] }).devices[0].details[1].text, "27,5 °C");
  staten["sensor.batterij_temp"].state = "unavailable";
  assert.equal(new LiveSource().sample(feed, { sources: {}, devices: [accu] }).devices[0].details[1].text, "—");
  const zonder = { ...accu, entities: { soc: "sensor.batterij_soc" } };
  assert.ok(!labels(new LiveSource().sample(feed, { sources: {}, devices: [zonder] })).includes("Temperatuur"),
    "niet ingevuld, geen regel");
});

// De eigenaar op 10-10-2026: "ik wil de mogelijkheid om een smart plug in te schakelen om
// een ventilator aan te sturen als de batterij te heet wordt." De plug is een veld van de
// batterij, de grens staat onder Wat jij wilt, en de kaart zegt of hij aan staat.
proef("de ventilator van de thuisbatterij: een veld, een grens die leeg begint, en aan of uit op de kaart", () => {
  const veld = veldenVan({ type: "thuisbatterij", brand: "anker" }).find((f) => f.key === "fan");
  assert.ok(veld && !veld.needed && !veld.hideRow, "optioneel, en op de kaart");
  assert.equal(defaultBattery("anker").fan_above_c, null, "geen grens die niemand koos");
  const staten = {
    "sensor.batterij_soc": { state: "39", attributes: { unit_of_measurement: "%" } },
    "sensor.batterij_temp": { state: "36.4", attributes: { unit_of_measurement: "°C" } },
    "switch.ventilator": { state: "on", attributes: {} },
  };
  const feed = { get: (id) => staten[id] };
  const accu = { id: "b", type: "thuisbatterij", brand: "overig", entity: "",
    entities: { soc: "sensor.batterij_soc", temperature: "sensor.batterij_temp", fan: "switch.ventilator" } };
  const rijen = new LiveSource().sample(feed, { sources: {}, devices: [accu] }).devices[0].details;
  assert.deepEqual(rijen.slice(0, 3).map((r) => `${r.label}: ${r.text}`),
    ["Accustand: 39 %", "Temperatuur: 36,4 °C", "Ventilator: Aan"], JSON.stringify(rijen));
});

// De eigenaar op 14-10-2026, over "Rendement: nog niet bekend" zonder kWh-meter op de batterij:
// "ja alleen op de kaart". De eigen tellers van de batterij als benadering, met dat erbij.
proef("het rendement op de batterijkaart: kWh-meter, zelf geleerd, uit de accu, opgegeven, of nog niet bekend (v0.145.0)", () => {
  const velden = veldenVan({ type: "thuisbatterij", brand: "anker" });
  for (const key of ["accu_in", "accu_out"]) {
    const veld = velden.find((f) => f.key === key);
    assert.ok(veld && !veld.needed && veld.hideRow, `${key}: optioneel, en zelf geen regel op de kaart`);
  }
  const staten = { "sensor.batterij_soc": { state: "39", attributes: { unit_of_measurement: "%" } } };
  const feed = { get: (id) => staten[id] };
  const regel = (battery, rij, meter = false) => new LiveSource().sample(feed, {
    sources: {},
    devices: [{ id: "b", type: "thuisbatterij", brand: "overig", entity: "", battery,
      entities: { soc: "sensor.batterij_soc", ...(meter ? { energy_in: "sensor.in", energy_out: "sensor.uit" } : {}) } }],
    battery_state: [{ device: "b", ...rij }],
  }).devices[0].details.find((d) => d.label === "Rendement")?.text;
  // Dezelfde volgorde als `_rendement_bron` in coach.py (v0.145.0).
  const geleerd = { rte: 0.85, in: [[2, 0.92]], out: [[2, 0.92]] };
  assert.equal(regel({}, { rte_accu: 0.8792 }), "ongeveer 88%, gemeten in de accu");
  assert.equal(regel({ rte_percent: 80 }, { rte_accu: 0.8792 }), "ongeveer 88%, gemeten in de accu", "een meting gaat voor de opgave");
  assert.equal(regel({ rte_percent: 80 }, {}), "80% opgegeven");
  assert.equal(regel({}, { rte_power: geleerd, rte_accu: 0.8792 }), "85% zelf geleerd", "het zelf geleerde gaat voor de eigen tellers");
  assert.equal(regel({}, { rte: 0.76, rte_power: geleerd }, true), "76% gemeten met de kWh-meter", "een kWh-meter gaat voor alles");
  assert.equal(regel({}, { rte: 0.736, rte_accu: 0.8792 }), "ongeveer 88%, gemeten in de accu", "een oude meting zonder meter telt niet");
  assert.equal(regel({}, {}), "nog niet bekend");
});

// De eigenaar op 02-11-2026, over de pop-up van de batterij met drie regels rendement: "waarom zie ik zoveel
// info bij rendament?" De punten per vermogen staan nu bij de batterij in Apparaten (v0.191.0).
proef("het zelf geleerde rendement: één regel in de pop-up, de punten per vermogen in Apparaten (v0.191.0)", async () => {
  const staten = { "sensor.batterij_soc": { state: "39", attributes: { unit_of_measurement: "%" } } };
  const feed = { get: (id) => staten[id] };
  const geleerd = { rte: 0.8163, in: [[0.481, 0.8385], [2.368, 0.9184]], out: [[0.656, 0.8723], [2.89, 0.9343]] };
  const accu = (meter = false) => ({ id: "b", type: "thuisbatterij", brand: "overig", entity: "", battery: {},
    entities: { soc: "sensor.batterij_soc", ...(meter ? { energy_in: "sensor.in", energy_out: "sensor.uit" } : {}) } });
  const staat = [{ device: "b", rte: 0.76, rte_power: geleerd }];
  const rijen = new LiveSource().sample(feed, { sources: {}, devices: [accu()], battery_state: staat }).devices[0].details;
  assert.equal(rijen.find((r) => r.label === "Rendement")?.text, "81,6% zelf geleerd");
  assert.ok(!rijen.some((r) => r.label === "Laden" || r.label === "Ontladen"), JSON.stringify(rijen));
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const el = Object.create(geregistreerd.get("dac-view-devices").prototype);
  el.saved_ = { battery_state: staat };
  const html = el.geleerdHtml_(accu());
  assert.ok(html.includes("Zelf geleerd: 81,6% heen en terug."), html);
  assert.ok(html.includes("Laden: 84% bij 0,5 kW, 92% bij 2,4 kW."), html);
  assert.ok(html.includes("Ontladen: 87% bij 0,7 kW, 93% bij 2,9 kW."), html);
  assert.equal(el.geleerdHtml_(accu(true)), "", "met een kWh-meter rekent de coach met de meter");
  el.saved_ = { battery_state: [{ device: "b" }] };
  assert.equal(el.geleerdHtml_(accu()), "", "nog niets geleerd: niets");
});

// Een klantwoning op 07-11-2026: Fujitsu via Atlantic Cozytouch, dat de kamertemperatuur niet doorgeeft.
proef("de airco: Fujitsu (Atlantic Cozytouch) met een eigen kamersensor (v0.205.0)", () => {
  const merk = brandsFor("airco").find((b) => b.id === "fujitsu");
  assert.equal(merk.label, "Fujitsu (Atlantic Cozytouch)");
  assert.match(merk.note, /Atlantic Cozytouch/);
  assert.doesNotMatch(merk.note, /MELCloud/);
  const leeg = { type: "airco", controllable: true, brand: "fujitsu", entities: {}, airco: { power_w: 1200 } };
  assert.equal(canSteer(leeg), true);
  assert.deepEqual(brandFields(leeg).map((f) => f.key), ["climate", "temperature", "outdoor"], "sinds v0.207.0 ook buiten");
  assert.deepEqual(missingForControl(leeg), ["Airco", "Kamertemperatuur"], "de kamersensor is nodig");
  assert.deepEqual(missingForControl({ ...leeg, entities: { climate: "climate.kamer", temperature: "sensor.kamer" } }), []);
  const mitsu = { ...leeg, brand: "mitsubishi_electric", entities: { climate: "climate.kamer" } };
  assert.deepEqual(missingForControl(mitsu), [], "bij Mitsubishi Electric blijft hij optioneel");
});

// De eigenaar op 14-10-2026 over de airco: "De klant stelt gewoon op de kaart in welke temperatuur
// het moet zijn", en na v0.119.0: "goedkoop uur mag de bewoner zelf kiezen dus 3 opties of op zon of
// goedkope uren of beide" en "Bij apparaten toevoegen alleen nog de optie Mitsubishi Electric kunnen
// kiezen." Het typeplaatje is van de installateur.
proef("de airco: alleen Mitsubishi Electric, een climate, een vermogen, en de keuze van de bewoner (v0.119.1)", () => {
  assert.deepEqual(brandsFor("airco").map((b) => b.id), ["mitsubishi_electric", "fujitsu"], "sinds v0.205.0 ook Fujitsu");
  const zonder = { type: "airco", controllable: true, entities: {} };
  assert.equal(canSteer(zonder), false, "zonder merk niet");
  assert.deepEqual(brandFields(zonder), [], "zonder merk nog geen velden");
  const leeg = { ...zonder, brand: "mitsubishi_electric" };
  assert.equal(canSteer(leeg), true);
  assert.deepEqual(brandFields(leeg).map((f) => f.key), ["climate", "temperature", "outdoor"], "sinds v0.207.0 ook buiten");
  assert.deepEqual(missingForControl(leeg), ["Airco", "Vermogenssensor of typeplaatje"]);
  assert.deepEqual(missingForControl({ ...leeg, entities: { climate: "climate.kamer" }, airco: { power_w: 1200 } }), []);
  assert.deepEqual(missingForControl({ ...leeg, entities: { climate: "climate.kamer" }, entity: "sensor.airco_w" }), []);
  assert.equal(canHaveDeadline({ ...leeg, entities: { climate: "climate.kamer" } }), false, "geen klaar-tijd");

  const device = { id: "a", type: "airco", brand: "mitsubishi_electric",
    airco: { power_w: 1200, target_c: 22.5, run_on: "beide", paused: false } };
  assert.equal(heeftVoorkeuren(device), true);
  const html = voorkeurHtml(device);
  assert.ok(!/power_w|typeplaatje/i.test(html), "het typeplaatje staat niet bij de bewoner");
  assert.ok(!/solar_only/.test(html), "geen vinkje alleen op zon meer");
  assert.match(html, /value="zon"[^>]*>Zon/);
  assert.match(html, /value="goedkoop"/);
  assert.match(html, /value="beide"/);
  const velden = nepVelden(html);
  vulVoorkeuren(velden, device);
  assert.equal(velden.veld("data-vk-airco", "target_c").value, 22.5);
  assert.equal(velden.veld("data-vk-airco", "run_on").value, "beide");
  assert.equal(velden.veld("data-vk-airco", "paused").checked, false);
  const nieuw = nepVelden(html);
  vulVoorkeuren(nieuw, { ...device, airco: {} });
  assert.equal(nieuw.veld("data-vk-airco", "run_on").value, "zon", "standaard zon");
  const doel = velden.veld("data-vk-airco", "target_c");
  assert.deepEqual(voorkeurWijziging({ ...doel, value: "21.3" }), { airco: { target_c: 21.5 } }, "op een halve graad");
  assert.deepEqual(voorkeurWijziging({ ...doel, value: "" }), { airco: { target_c: null } }, "leeg is wat er op de airco staat");
  const keuze = velden.veld("data-vk-airco", "run_on");
  assert.deepEqual(voorkeurWijziging({ ...keuze, value: "goedkoop" }), { airco: { run_on: "goedkoop" } });
});

// De eigenaar op 14-10-2026, bij de batterijkaart met "ontlaadt", "ongeveer 89%, gemeten in de accu"
// en "de batterij zelf, met zijn eigen meter; de coach kijkt mee": "even alles met een hoofdletter beginnen."
proef("een waarde op een apparaatkaart begint met een hoofdletter (v0.119.2)", async () => {
  const { metHoofdletter } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  assert.equal(metHoofdletter("ontlaadt"), "Ontlaadt");
  assert.equal(metHoofdletter("ongeveer 89%, gemeten in de accu"), "Ongeveer 89%, gemeten in de accu");
  assert.equal(metHoofdletter("de batterij zelf, met zijn eigen meter; de coach kijkt mee"),
    "De batterij zelf, met zijn eigen meter; de coach kijkt mee");
  assert.equal(metHoofdletter("Eigen verbruik"), "Eigen verbruik");
  assert.equal(metHoofdletter("58 % · 8,2 van 14,2 kWh"), "58 % · 8,2 van 14,2 kWh");
  assert.equal(metHoofdletter("€ 4,26 in 17 dagen"), "€ 4,26 in 17 dagen");
  assert.equal(metHoofdletter("—"), "—");
  assert.equal(metHoofdletter(""), "");
  assert.equal(metHoofdletter(undefined), "");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf-8");
  assert.match(bron, /value\.textContent = metHoofdletter\(row\.text\)/, "de kaart zet hem ervoor");
});

// De eigenaar op 15-10-2026, bij de pop-up van de batterij in de energiestroom met "laadt" en
// "ongeveer 93%, gemeten in de accu": "hier ook hoofdletters toepassen."
proef("het rondje Opwek zonder zonnepanelen: Later, of weg; een streepje alleen als er een meting hoort (v0.233.0)", async () => {
  // Bij een klantwoning op 16-11-2026, zonnepanelen "later": Woning en Van het net met een getal, Opwek "—". De
  // eigenaar: "ja zet het op een werkbon".
  await import("../custom_components/domotiapp_coach/frontend/src/components/energy-flow.js");
  const Stroom = geregistreerd.get("dac-energy-flow");
  const cel = { textContent: "", firstChild: { nodeValue: "" } };
  const tspan = { textContent: "" };
  cel.querySelector = () => tspan;
  const bol = { style: { setProperty() {} }, querySelector: (k) => (k.includes("value") ? cel : k === ".halo" ? { style: {} } : null) };
  const el = Object.create(Stroom.prototype);
  el.nodes_ = { solar: bol, grid: bol };
  el.setNaam_ = () => {};
  el.setNode_("solar", null, "Opwek", undefined, undefined, "Later");
  assert.deepEqual([cel.firstChild.nodeValue, tspan.textContent], ["Later", ""], "bij later het woord, zonder eenheid");
  el.setNode_("solar", null, "Opwek");
  assert.equal(cel.firstChild.nodeValue, "—", "zonder meting het streepje");
  el.setNode_("grid", 4280, "Van het net", "var(--dac-grid-in)", "grid");
  assert.equal(cel.firstChild.nodeValue, "4,28", "het net met zijn vijfde argument blijft een getal");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/components/energy-flow.js", import.meta.url), "utf8");
  assert.ok(bron.includes('const zonWeg = reading.zonStand === "nee";') && bron.includes('this.nodes_.solar.classList.toggle("hidden", zonWeg);')
    && bron.includes("this.flows_.solar.previousElementSibling, this.flows_.solar, this.arrows_.solar")
    && bron.includes('reading.zonStand === "later" ? t("Later") : null'), "bij nee geen bol en geen lijn, bij later Later");
  const historie = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
  assert.ok(historie.includes("const verbruikBekend = hasSolar || this.geenPanelen_();") && historie.includes('used: verbruikBekend ? sum("used") : null,')
    && historie.includes('return !this.meters_().solar.length && ["nee", "later"].includes(bronnen.solar_panels);'),
  "Historie: zonder panelen is het verbruik bekend, de opwek blijft weg");
});

proef("Historie zonder zonnepanelen: Verbruikt, geen eigen zon, geen zelfvoorzienend en geen omvormer om in te vullen (v0.236.0)", async () => {
  // Bij een klantwoning op 17-11-2026, zonnepanelen "later", met v0.235.0: alleen Van het net, Naar het net en
  // Zelfvoorzienend 0 %, "Eigen zon gebruikt" in de legenda, en de zin om de teller van de omvormer in te vullen.
  const vakken = [
    { start: new Date(2026, 10, 17, 7), solar: 0, used: 0.9, bought: 0.9, sold: 0, accuIn: 0, accuUit: 0, fromGrid: 0.9, ownUse: 0, zonZelf: 0 },
    { start: new Date(2026, 10, 17, 8), solar: 0, used: 0.5, bought: 0.5, sold: 0, accuIn: 0, accuUit: 0, fromGrid: 0.5, ownUse: 0, zonZelf: 0 },
  ];
  const maak = (bronnen) => {
    const el = Object.create(Historie.prototype);
    const knopen = new Map();
    const luisteraars = {};
    const svg = {
      getBoundingClientRect: () => ({ left: 0, width: 400 }),
      querySelectorAll: () => [],
      addEventListener: (soort, fn) => { luisteraars[soort] = fn; },
    };
    el.$ = (sel) => {
      if (!knopen.has(sel)) {
        const knoop = nepEl();
        knoop.getBoundingClientRect = () => ({ width: 400 });
        knoop.querySelector = () => svg;
        knopen.set(sel, knoop);
      }
      return knopen.get(sel);
    };
    el.$$ = () => [];
    el.settings_ = { sources: { meters: { import_low: "sensor.afname", export_low: "sensor.teruglevering" }, ...bronnen } };
    el.period_ = "day";
    el.buckets_ = () => vakken;
    el.accuPerVak_ = () => null;
    el.rendered_ = true;
    el.rows_ = {};
    for (const naam of ["paintPeriod_", "paintTijdlijn_", "paintFasen_", "paintApparaten_", "paintMoney_", "paintGas_", "paintVolume_"]) el[naam] = () => {};
    const tegels = () => knopen.get("#totals").kinderen.map((cel) => cel.kinderen[0].textContent);
    const legenda = () => knopen.get("#legend").kinderen.map((item) => item.kinderen[1]?.textContent?.trim() ?? item.kinderen[1]);
    return { el, knopen, luisteraars, tegels, legenda };
  };
  const oudTekst = globalThis.document.createTextNode;
  globalThis.document.createTextNode = (tekst) => ({ textContent: tekst });
  try {
    for (const stand of ["later", "nee"]) {
      const h = maak({ solar_panels: stand });
      metNepDocument(() => h.el.paint_());
      assert.deepEqual(h.tegels(), ["Verbruikt", "Van het net", "Naar het net"], `${stand}: Verbruikt, zonder zelfvoorzienend`);
      assert.equal(h.knopen.get("#totals").kinderen[0].kinderen[1].textContent, "1,4", `${stand}: verbruikt is wat van het net kwam`);
      assert.ok(!h.legenda().includes("Eigen zon gebruikt"), `${stand}: geen eigen zon in de legenda`);
      assert.ok(!h.knopen.get("#note").textContent.includes("omvormer"), `${stand}: geen omvormer om in te vullen`);
      metNepDocument(() => h.luisteraars.pointerdown({ clientX: 10 }));
      assert.deepEqual(h.tegels(), ["Verbruikt", "Van het net", "Naar het net"], `${stand}: één uur aangewezen ook`);
    }
    assert.equal(maak({ solar_panels: "later" }).el.geenPanelen_(), true);
    const later = maak({ solar_panels: "later" });
    metNepDocument(() => later.el.paint_());
    assert.equal(later.knopen.get("#note").textContent, "Zonnepanelen komen later. Zodra ze er zijn, staan hier ook je opwek en je zelfbenutting.");
    const nee = maak({ solar_panels: "nee" });
    metNepDocument(() => nee.el.paint_());
    assert.equal(nee.knopen.get("#note").textContent, "", "bij nee geen zin");
    // Zonder keuze en zonder teller: zoals het was, de vraag om de teller van de omvormer.
    const leeg = maak({});
    metNepDocument(() => leeg.el.paint_());
    assert.deepEqual(leeg.tegels(), ["Van het net", "Naar het net"]);
    assert.ok(leeg.knopen.get("#note").textContent.includes("de teller van je omvormer"));
    metNepDocument(() => leeg.luisteraars.pointerdown({ clientX: 10 }));
    assert.deepEqual(leeg.tegels(), ["Van het net", "Naar het net"], "één uur zonder teller: geen opwek van 0");
    // Met een opwekteller alles zoals het was.
    const zon = maak({ meters: { import_low: "sensor.afname", solar_total: "sensor.opwek" } });
    metNepDocument(() => zon.el.paint_());
    assert.deepEqual(zon.tegels(), ["Opgewekt", "Verbruikt", "Van het net", "Naar het net", "Zelfvoorzienend"]);
    assert.ok(zon.legenda().includes("Eigen zon gebruikt"));
  } finally {
    globalThis.document.createTextNode = oudTekst;
  }
  // Het rapport: zonder zonnepanelen een kolom Verbruikt, met een teller de drie van de zon.
  const historie = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
  assert.ok(historie.includes("const alleenVerbruik = !hasSolar && this.geenPanelen_();")
    && historie.includes('else if (alleenVerbruik) kop.push(t("Verbruikt"));')
    && historie.includes("else if (alleenVerbruik) cellen.push(kwh(row.used));")
    && historie.includes('else if (alleenVerbruik) totaalCellen.push(kwh(som("used")));'), "het rapport: de kolom Verbruikt");
});

proef("de pop-up in de energiestroom begint elke waarde met een hoofdletter (v0.119.3)", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/components/energy-flow.js");
  const Stroom = geregistreerd.get("dac-energy-flow");
  const knoop = () => {
    const kinderen = [];
    return {
      className: "", textContent: "", hidden: true, kinderen,
      append(...items) { kinderen.push(...items); },
      replaceChildren(...items) { kinderen.length = 0; kinderen.push(...items); },
    };
  };
  const knopen = new Map(["#detail", "#detail-title", "#detail-list"].map((k) => [k, knoop()]));
  const el = Object.create(Stroom.prototype);
  el.$ = (kiezer) => knopen.get(kiezer);
  el.slots_ = [{
    id: "a", type: "thuisbatterij", name: "Batterij", watts: 2940,
    details: [
      { label: "Doet nu", text: "laadt" },
      { label: "Accustand", text: "28 % · 4,1 van 14,5 kWh" },
      { label: "Bedrijfsmodus", text: "Eigen verbruik" },
      { label: "Rendement", text: "ongeveer 93%, gemeten in de accu" },
    ],
  }];
  const echt = globalThis.document.createElement;
  globalThis.document.createElement = knoop;
  try {
    el.openDetail_("dev1");
  } finally {
    globalThis.document.createElement = echt;
  }
  const rijen = knopen.get("#detail-list").kinderen.map((li) => li.kinderen.map((s) => s.textContent));
  assert.deepEqual(rijen, [
    ["Vermogen", "2,94 kW"],
    ["Doet nu", "Laadt"],
    ["Accustand", "28 % · 4,1 van 14,5 kWh"],
    ["Bedrijfsmodus", "Eigen verbruik"],
    ["Rendement", "Ongeveer 93%, gemeten in de accu"],
  ]);
  assert.equal(knopen.get("#detail").hidden, false, "de pop-up gaat open");
});

// Gemeten op 10-10-2026 in Chrome: "Hoogste accustand in vakantiestand" stond in beeld met
// de vakantiestand uit. De rij had hidden, maar display: grid van .row won.
proef("de rijen onder een vinkje van de batterij verdwijnen echt als het vinkje uit staat", () => {
  // Sinds v0.114.0 in Instellen: daar zet `vulVoorkeuren` het attribuut hidden,
  // en de pop-up heeft de regel die het laat winnen van elke display.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.match(bron, /\[hidden\] \{ display: none !important; \}/);
  const velden = nepVelden(voorkeurHtml({ id: "b", type: "thuisbatterij", battery: {} }));
  vulVoorkeuren(velden, { id: "b", type: "thuisbatterij", battery: {} });
  assert.deepEqual(velden.rijen.filter((r) => r.hidden).map((r) => r.sleutel).sort(),
    // En de melding bij Handelen zonder terugleverprijs (v0.128.2), die hier geen contract heeft,
    // en de grens bij ontladen naar het net, dat standaard uit staat (v0.141.0). En de grens
    // voor de auto, die sinds 21-10-2026 onder een eigen vinkje staat.
    // En de hulp bij de afschrijving, die dicht staat (v0.146.0).
    ["afschrijving_uitkomst", "car_above", "holiday_max_percent", "reserve_percent", "trade_above", "trade_kan_niet",
      "wear_cycles", "wear_price", "weekly_full_day"], "reserve, de dag en de vakantiestand");
  // Laden van het net staat standaard aan, dus de grens daarbij staat er.
  assert.ok(!velden.rijen.find((r) => r.sleutel === "grid_charge_below").hidden, "de grens bij laden van het net");
  const uit = nepVelden(voorkeurHtml({ id: "b", type: "thuisbatterij", battery: { grid_charge: false, trade: true } }));
  vulVoorkeuren(uit, { id: "b", type: "thuisbatterij", battery: { grid_charge: false, trade: true } });
  assert.ok(uit.rijen.find((r) => r.sleutel === "grid_charge_below").hidden, "laden van het net uit: geen grens");
  assert.ok(!uit.rijen.find((r) => r.sleutel === "trade_above").hidden, "handelen aan: de grens");
  // Leeg is "de coach bepaalt", en een getal gaat in euro per kWh mee.
  const veld = (sleutel, value) => ({ dataset: { vkAccu: sleutel }, type: "number", value });
  assert.deepEqual(voorkeurWijziging(veld("grid_charge_below", "")), { battery: { grid_charge_below: null } });
  assert.deepEqual(voorkeurWijziging(veld("trade_above", "0.35")), { battery: { trade_above: 0.35 } });
  // De ondergrens aan bijladen (v0.160.0): bij laden van het net, leeg is de standaard van € 0,05.
  assert.ok(!velden.rijen.find((r) => r.sleutel === "grid_charge_min_gain").hidden, "de ondergrens bij laden van het net");
  // Sinds v0.162.0 geldt de ondergrens ook voor handelen: zichtbaar zolang een van de twee aanstaat.
  assert.ok(!uit.rijen.find((r) => r.sleutel === "grid_charge_min_gain").hidden, "handelen aan: de ondergrens blijft");
  const geen = nepVelden(voorkeurHtml({ id: "b", type: "thuisbatterij", battery: { grid_charge: false, trade: false } }));
  vulVoorkeuren(geen, { id: "b", type: "thuisbatterij", battery: { grid_charge: false, trade: false } });
  assert.ok(geen.rijen.find((r) => r.sleutel === "grid_charge_min_gain").hidden, "allebei uit: geen ondergrens");
  assert.deepEqual(voorkeurWijziging(veld("grid_charge_min_gain", "")), { battery: { grid_charge_min_gain: null } });
  assert.deepEqual(voorkeurWijziging(veld("grid_charge_min_gain", "0.1")), { battery: { grid_charge_min_gain: 0.1 } });
  assert.deepEqual(voorkeurWijziging(veld("grid_charge_min_gain", "-3")), { battery: { grid_charge_min_gain: 0 } });
});

proef("de keuzelijst zet temperatuursensoren bovenaan bij de temperatuur van de batterij", () => {
  const Kiezer = geregistreerd.get("dac-entity-picker");
  const kiezer = Object.create(Kiezer.prototype);
  kiezer.hass_ = { states: {
    "sensor.accu_temperatuur": { attributes: { device_class: "temperature", unit_of_measurement: "°C" } },
    "sensor.zolder": { attributes: { unit_of_measurement: "°F" } },
    "sensor.accu_soc": { attributes: { device_class: "battery", unit_of_measurement: "%" } },
  } };
  kiezer.filter = "temperature";
  assert.equal(kiezer.filter_, "temperature", "een filter dat de kiezer kent, anders wordt het stil 'all'");
  const { preferred, other } = kiezer.candidates_("");
  assert.deepEqual(preferred, ["sensor.accu_temperatuur", "sensor.zolder"]);
  assert.deepEqual(other, ["sensor.accu_soc"], "de rest blijft te kiezen");
});

proef("de laadpaalkaart laat de accustand van de auto zien als die in Home Assistant staat", () => {
  const staten = {
    "sensor.ford_soc": { state: "68", attributes: { unit_of_measurement: "%" } },
    "sensor.tesla_soc": { state: "unavailable", attributes: {} },
  };
  const feed = { get: (id) => staten[id] };
  const ford = { id: "ford", name: "Ford", soc_entity: "sensor.ford_soc", capacity_kwh: 19.7 };
  const tesla = { id: "tesla", name: "Tesla", soc_entity: "sensor.tesla_soc", capacity_kwh: 75 };
  const gast = { id: "gast", name: "Gast", guest: true, soc_entity: "sensor.ford_soc" };
  const zonder = { id: "oud", name: "Oude auto", capacity_kwh: 40 };
  const paal = { id: "p", type: "laadpaal", brand: "easee", entity: "", entities: {}, cars: [ford, tesla, gast, zonder] };
  const regels = (settings) => new LiveSource().sample(feed, { sources: {}, devices: [paal], ...settings }).devices[0].details
    .filter((d) => d.label.startsWith("Accu"));
  assert.deepEqual(regels({ active_cars: [{ device: "p", car: "ford" }] }),
    [{ label: "Accu auto", text: "68 % · 13,4 van 19,7 kWh" }], "de gekozen auto");
  // Tot v0.116.2 een regel met een streepje; nu vraagt de kaart de stand zelf.
  assert.deepEqual(regels({ active_cars: [{ device: "p", car: "tesla" }] }), [],
    "een gekozen auto waarvan de sensor niets zegt: geen streepje, de kaart vraagt het");
  assert.deepEqual(regels({}), [{ label: "Accu auto", text: "68 % · 13,4 van 19,7 kWh" }],
    "zonder keuze de eerste auto, net als de keuzelijst op de kaart");
  // De eigenaar op 29-09-2026: "als ik de gastauto kies blijft de accu auto stand staan
  // in de kaart, dat moet niet" (v0.101.7).
  assert.deepEqual(regels({ active_cars: [{ device: "p", car: "__guest__" }] }), [], "de gast: geen accustand");
  assert.deepEqual(regels({ active_cars: [{ device: "p", car: "oud" }] }), [],
    "een gekozen auto zonder sensor vraagt het op de kaart zelf");
});

// De bewoner van de eerste woning op 01-10-2026, bij "Accu auto 28 % · 21,8 van 78,0 kWh":
// "Ik denk dat de meeste consumenten dat niets zegt ... Dus 'accu auto - 28% - 138 van
// 493 km'." Met een sensor voor de actieradius in kilometers (v0.106.0).
proef("de laadpaalkaart zegt de actieradius in kilometers als de auto die meldt", async () => {
  const { actieradius, radiusTekst } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const staten = {
    "sensor.tesla_soc": { state: "28", attributes: { unit_of_measurement: "%" } },
    "sensor.tesla_range": { state: "137.9", attributes: { unit_of_measurement: "km", device_class: "distance" } },
    "sensor.mijl": { state: "85.7", attributes: { unit_of_measurement: "mi" } },
    "sensor.vreemd": { state: "137.9", attributes: { unit_of_measurement: "parsec" } },
    "sensor.weg": { state: "unavailable", attributes: { unit_of_measurement: "km" } },
    "sensor.laag": { state: "6", attributes: { unit_of_measurement: "%" } },
  };
  const feed = { get: (id) => staten[id] };
  const tesla = { id: "tesla", name: "Model Y", soc_entity: "sensor.tesla_soc", range_entity: "sensor.tesla_range", capacity_kwh: 78 };
  const paal = { id: "p", type: "laadpaal", brand: "alfen", entity: "", entities: {}, cars: [tesla] };
  const regel = (auto) => new LiveSource().sample(feed, { sources: {}, devices: [{ ...paal, cars: [auto] }] })
    .devices[0].details.find((d) => d.label === "Accu auto")?.text;
  assert.equal(regel(tesla), "28% · 138 van 493 km", "het voorbeeld van de bewoner");
  assert.equal(regel({ ...tesla, range_entity: "sensor.mijl" }), "28% · 138 van 493 km", "mijlen worden kilometers");
  assert.equal(regel({ ...tesla, range_entity: "sensor.vreemd" }), "28 % · 21,8 van 78,0 kWh", "een onbekende eenheid telt niet");
  assert.equal(regel({ ...tesla, range_entity: "sensor.weg" }), "28 % · 21,8 van 78,0 kWh", "een sensor die niets zegt ook niet");
  assert.equal(regel({ ...tesla, range_entity: "" }), "28 % · 21,8 van 78,0 kWh", "zonder sensor zoals het was");
  // Onder 10% is de volle radius uit hele procenten niet na te rekenen.
  const laag = actieradius(feed, { ...tesla, soc_entity: "sensor.laag" });
  assert.equal(laag.perProcent, null);
  assert.equal(radiusTekst(6, laag), "6% · 138 km");
  assert.equal(actieradius(feed, { ...tesla, soc_entity: "" }), null, "zonder accustand geen radius");
});

proef("de laadpaalkaart zegt wat er deze laadbeurt in ging, en daarna wat de laatste opleverde", async () => {
  const { laadbeurtRegels } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const staten = {
    "sensor.tesla_soc": { state: "33", attributes: { unit_of_measurement: "%" } },
    "sensor.tesla_range": { state: "162.5", attributes: { unit_of_measurement: "km" } },
  };
  const feed = { get: (id) => staten[id] };
  const tesla = { id: "tesla", name: "Model Y", soc_entity: "sensor.tesla_soc", range_entity: "sensor.tesla_range", capacity_kwh: 78 };
  const paal = { id: "p", type: "laadpaal", brand: "alfen", entity: "", entities: {}, cars: [tesla] };
  const beurt = (session) => laadbeurtRegels(feed, paal, {}, { session });
  assert.deepEqual(beurt({ active: true, kwh: 0, soc_start: 28, soc_end: 28 }),
    [{ label: "Deze laadbeurt", text: "nog niets" }], "de kabel zit erin en hij wacht");
  assert.deepEqual(beurt({ active: true, kwh: 4.234, soc_start: 28, soc_end: 32.6 }),
    [{ label: "Deze laadbeurt", text: "4,2 kWh · +5% · +25 km" }], "kWh, procenten en kilometers");
  assert.deepEqual(beurt({ active: false, kwh: 20.4, soc_start: 28, soc_end: 54 }),
    [{ label: "Laatste laadbeurt", text: "20,4 kWh · +26% · +128 km" }], "na het loskoppelen blijft hij staan");
  assert.deepEqual(beurt({ active: false, kwh: 3.21, soc_start: null, soc_end: null }),
    [{ label: "Laatste laadbeurt", text: "3,2 kWh" }], "een beurt van voor v0.106.0: alleen de kWh");
  assert.deepEqual(beurt({ active: true, kwh: 4.2, soc_start: 28, soc_end: 33, soc_estimated: true }),
    [{ label: "Deze laadbeurt", text: "4,2 kWh" }], "een geschatte stand geeft geen procenten");
  // Zonder sensor voor de actieradius alleen kWh en procenten.
  const zonder = { ...paal, cars: [{ ...tesla, range_entity: "" }] };
  assert.deepEqual(laadbeurtRegels(feed, zonder, {}, { session: { active: true, kwh: 4.2, soc_start: 28, soc_end: 33 } }),
    [{ label: "Deze laadbeurt", text: "4,2 kWh · +5%" }]);
  assert.deepEqual(beurt(null), [], "nog nooit geladen: geen regel");
  assert.deepEqual(laadbeurtRegels(feed, { ...paal, type: "boiler" }, {}, { session: { active: true, kwh: 1 } }), [],
    "alleen bij een laadpaal");
});

/** Een historieweergave met een dag aan vakken, de batterij en een beurt. */
function geldweergave(rijDag = new Date()) {
  const el = Object.create(Historie.prototype);
  el.period_ = "day";
  el.offset_ = 0;
  // De dag van de rij: vandaag, of een vaste dag voor een zin die aan het salderen hangt
  // (dat stopte op 1-1-2027; tot die dag stond hier altijd vandaag).
  const vandaag = new Date(rijDag);
  vandaag.setHours(12, 0, 0, 0);
  const dag = `${vandaag.getFullYear()}-${String(vandaag.getMonth() + 1).padStart(2, "0")}-${String(vandaag.getDate()).padStart(2, "0")}`;
  el.settings_ = {
    contract: VAST,
    sources: { meters: { solar_total: "sensor.zon", import_low: "sensor.af", export_low: "sensor.terug" } },
    devices: [
      { id: "bat", type: "thuisbatterij", name: "Batterij", controllable: true, battery: {} },
      { id: "vw", type: "vaatwasser", name: "Vaatwasser", controllable: true },
    ],
    battery_state: [{ device: "bat", earned_days: { [dag]: 0.034 }, earned_total: 0.034 }],
  };
  el.rowsShown_ = [{ start: vandaag, own: 5, bought: 1, sold: 3, used: 6 }];
  el.rows_ = { gas: [], water: [] };
  el.prices_ = new Map();
  el.feed_ = { get: () => null };
  el.beurten_ = [{ device: "vw", name: "Vaatwasser", plugged_at: vandaag.toISOString(), ended: vandaag.toISOString(),
                   complete: true, kwh: 0.908, solar_kwh: 0.329, battery_kwh: 0.553, paid: 0.199, ref_cost: 0.217,
                   saved: 0.018, solar_saved: 0.018 }];
  return el;
}

proef("In geld rekent met het kasboek van de batterij en met de beurten van die dag", () => {
  const g = geldweergave().geld_();
  assert.ok(Math.abs(g.delen.accu - 0.034) < 1e-9, `${g.delen.accu}`);
  // De beurt was helemaal zon (saved 0,018 = solar_saved): sinds v0.147.0 staat die bij
  // de zon, en de coach houdt alleen het wachten op een goedkoper moment.
  assert.ok(Math.abs(g.delen.coach - 0) < 1e-9, `${g.delen.coach}`);
  assert.ok(Math.abs(g.delen.zon + g.delen.accu + g.delen.coach - g.bespaard) < 1e-9);
  assert.equal(g.metAccu, true);
  assert.equal(g.metCoach, true);
});

proef("de uitleg van In geld noemt het salderen en waar de delen vandaan komen", () => {
  const el = geldweergave(new Date(2026, 11, 15));
  const zin = el.geldUitleg_(el.geld_());
  assert.match(zin, /Tot 1 januari 2027 saldeer je/);
  assert.match(zin, /Opgeslagen zon: de prijs toen hij je huis in ging/);
  assert.match(zin, /^Kosten is wat je betaalde. Bespaard is een aparte som/);
  assert.match(zin, /Coach: /);
  // De eigenaar op 13-10-2026: "zo duidelijk mogelijk en zo kort mogelijk". Met
  // salderen staat erbij wat opslaan per kWh scheelt: de stroomprijs min wat
  // terugleveren opbrengt.
  assert.match(zin, /scheelt maar € \d+,\d\d per kWh/);
  for (const z of zin.split(/(?<=\.) /)) assert.ok(z.length <= 150, `te lange zin: ${z}`);
});

proef("het bolletje van de laadpaal en de boiler is groen als ze aan staan", () => {
  const paal = (w) => kaartKnoppen({
    missed: null,
    apparaat: { id: "d2", type: "laadpaal", name: "Laadpaal", brand: "easee", controllable: true,
                entities: {}, details: [], watts: w, cars: [] },
  });
  const laadt = paal(7400);
  assert.equal(laadt.groen, true);
  assert.equal(laadt.staat, " (laadt)");
  assert.equal(paal(0).groen, false);
  const boiler = kaartKnoppen({
    missed: null,
    apparaat: { id: "d2", type: "boiler", name: "Boiler", controllable: true, entities: {}, details: [], watts: 2000 },
  });
  assert.equal(boiler.groen, true);
  assert.equal(boiler.staat, " (verwarmt)");
});

// De eigenaar op 08-10-2026, met een schermafdruk van "Laden tot" in het schema van
// de laadpaal: "algemeen staat niet helemaal lekker in het veld." Op 96 px stond er
// "algemee". Gemeten in Chrome: het woord is 61 px op 14 px letters en 69 px op 16
// (een telefoon), de pijltjes van een getalveld ongeveer 15, opvulling 2 × 12, rand 2.
proef("in het veld Laden tot past het woord algemeen helemaal", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  const regel = bron.match(/\.time-field input\.doel \{[^}]*?\bwidth: (\d+)px/);
  assert.ok(regel, "de breedte van het veld staat in de stijl");
  const ruimte = Number(regel[1]) - 24 - 2 - 15;
  assert.ok(ruimte >= 69, `er is ${ruimte} px voor een woord van 69 px`);
  assert.equal((bron.match(/placeholder="algemeen"/g) ?? []).length, 2, "allebei de velden, elke dag en per dag");
});

// --- draaien ----------------------------------------------------------------

// De klantwoning: sinds 08-10-2026 23 keer "Refusing to allow ... to subscribe to event
// domotiapp_coach_settings_updated" in het log, en het overzicht van een bewoner zonder
// beheerdersrechten werkte na het openen niet meer bij. Sinds v0.108.1 via het eigen
// commando van de coach, dat iedereen mag gebruiken.
proef("het paneel volgt de coach via domotiapp_coach/subscribe, ook zonder beheerder", async () => {
  const { volgCoach } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const gevraagd = [];
  let terugroep = null;
  const hass = {
    connection: {
      async subscribeMessage(cb, bericht) {
        gevraagd.push(bericht);
        terugroep = cb;
        return () => {};
      },
      async subscribeEvents() {
        throw new Error("niet voor een gewone gebruiker");
      },
    },
  };
  const ontvangen = [];
  await volgCoach(hass, "decision", (data) => ontvangen.push(data));
  assert.deepEqual(gevraagd, [{ type: "domotiapp_coach/subscribe", event: "decision" }]);
  terugroep({ device: "dev-1", amps: 16 });
  assert.deepEqual(ontvangen, [{ device: "dev-1", amps: 16 }], "wat het event meedraagt komt er kaal uit");
  // Zonder het commando, zoals in de preview: de events zelf, met dezelfde vorm.
  const events = [];
  const preview = {
    connection: {
      async subscribeEvents(cb, soort) {
        events.push(soort);
        cb({ data: { message: "hallo" } });
        return () => {};
      },
    },
  };
  const meldingen = [];
  await volgCoach(preview, "notification", (data) => meldingen.push(data));
  assert.deepEqual(events, ["domotiapp_coach_notification"]);
  assert.deepEqual(meldingen, [{ message: "hallo" }]);
  assert.equal(await volgCoach({}, "settings", () => {}), null, "zonder verbinding niets");
  // En geen enkel deel van het paneel abonneert zich nog rechtstreeks op een event van de coach.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const wortel = new URL("../custom_components/domotiapp_coach/frontend/", import.meta.url);
  const bestanden = [];
  const loop = (map) => {
    for (const naam of fs.readdirSync(map, { withFileTypes: true })) {
      const vol = path.join(map, naam.name);
      if (naam.isDirectory()) loop(vol);
      else if (naam.name.endsWith(".js")) bestanden.push(vol);
    }
  };
  loop(new URL(wortel).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  // state_changed mag iedereen volgen (state-feed.js); de terugval staat in data-source.js.
  const direct = bestanden
    .filter((f) => fs.readFileSync(f, "utf8").includes("subscribeEvents("))
    .map((f) => path.basename(f))
    .filter((naam) => !["state-feed.js", "data-source.js"].includes(naam));
  assert.deepEqual(direct, [], "alles van de coach loopt via volgCoach");
});

proef("licht en donker: geen scherm draagt nog een kleur van alleen het donkere thema (v0.113.0)", async () => {
  // De eigenaar op 11-10-2026: "alles moet ook goed licht zijn. Ook de coach." Elke
  // kleur die bij het thema hoort komt uit theme.js; een tint over de achtergrond is
  // rgba(var(--dac-veil), ...), wit in het donker en zwart in het licht.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const wortel = new URL("../custom_components/domotiapp_coach/frontend/", import.meta.url);
  const bestanden = [];
  const loop = (map) => {
    for (const naam of fs.readdirSync(map, { withFileTypes: true })) {
      const vol = path.join(map, naam.name);
      if (naam.isDirectory()) loop(vol);
      else if (naam.name.endsWith(".js")) bestanden.push(vol);
    }
  };
  loop(new URL(wortel).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  // Het rapport en de pdf zijn papier: altijd wit, dus eigen kleuren.
  const donker = /rgba\(\s*(255\s*,\s*255\s*,\s*255|232\s*,\s*228\s*,\s*222|12\s*,\s*12\s*,\s*10|18\s*,\s*18\s*,\s*15)\s*,|#12120f|#161613|#171714|#0c0c0a|#e8e4de|color-scheme:\s*dark/i;
  const fout = bestanden
    .filter((f) => !["theme.js", "report.js", "pdf.js"].includes(path.basename(f)))
    .flatMap((f) => fs.readFileSync(f, "utf8").split(/\r?\n/).map((regel, i) => [path.basename(f), i + 1, regel]))
    .filter(([, , regel]) => donker.test(regel))
    .map(([f, i, regel]) => `${f}:${i} ${regel.trim().slice(0, 60)}`);
  assert.deepEqual(fout, [], "kleuren van het thema horen in theme.js");
  // En het lichte thema zet elke tint die de schermen gebruiken.
  const thema = await import("../custom_components/domotiapp_coach/frontend/src/theme.js");
  for (const token of ["--dac-veil", "--dac-ink-rgb", "--dac-bg-rgb", "--dac-raise-rgb", "--dac-popover", "--dac-knob",
                       "--dac-shadow-deep", "--dac-scheme", "--dac-bg", "--dac-surface", "--dac-ink", "--dac-ink-2", "--dac-ink-3"]) {
    assert.ok(thema.tokens.includes(`${token}:`), `${token} in het donker`);
    assert.ok(thema.lightTokens.includes(`${token}:`), `${token} in het licht`);
  }
  // Het thema volgt Home Assistant: elk element krijgt het attribuut light, ook als het later komt.
  const a = { attrs: new Set(), toggleAttribute(n, aan) { aan ? this.attrs.add(n) : this.attrs.delete(n); } };
  const b = { attrs: new Set(), toggleAttribute(n, aan) { aan ? this.attrs.add(n) : this.attrs.delete(n); } };
  thema.followTheme(a, true);
  thema.setLight(true);
  thema.followTheme(b, true);
  assert.ok(a.attrs.has("light") && b.attrs.has("light"), "licht op elk element");
  thema.setLight(false);
  assert.ok(!a.attrs.has("light") && !b.attrs.has("light"), "en weer donker");
  thema.followTheme(a, false);
  thema.followTheme(b, false);
});

let goed = 0;
let fout = 0;
// --- de indeling bewoner en installateur (v0.114.0) ----------------------------
//
// De eigenaar op 08-10-2026: "voorop staat dat de klant geen entiteiten moet kunnen
// kiezen", en op 12-10-2026 zijn antwoorden: Instellen achter de kaart met het
// schema erin, de strategie van de bewoner, de personen bij Meldingen ook.
// Contract ziet de bewoner sinds v0.130.1 ook, om te lezen en zijn prijs te bevestigen.
proef("de bewoner ziet Overzicht, Historie, Meldingen, Voorkeuren en Contract; de installateur ook Apparaten en Installatie", async () => {
  const { navItemsFor, NAV_ITEMS } = await import("../custom_components/domotiapp_coach/frontend/src/header.js");
  assert.deepEqual(navItemsFor(false).map((i) => i.label), ["Overzicht", "Historie", "Meldingen", "Voorkeuren", "Contract"]);
  assert.deepEqual(navItemsFor(true).map((i) => i.label),
    ["Overzicht", "Historie", "Meldingen", "Voorkeuren", "Apparaten", "Installatie", "Contract"]);
  assert.ok(!NAV_ITEMS.some((i) => i.id === "instellingen"), "Instellingen is opgegaan in Installatie");
  assert.equal(NAV_ITEMS.find((i) => i.label === "Voorkeuren").id, "strategie", "het oude pad blijft werken");
  const paneel = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/domotiapp-coach-panel.js", import.meta.url), "utf8");
  assert.ok(paneel.includes('contract: "dac-view-contract"') && !paneel.includes("settings.js"), "elk tabje heeft zijn scherm");
});

proef("Installatie heeft de sensoren van Instellingen, maar niet de kleuren en niet de fasenkaart", () => {
  const html = Object.create(Installatie.prototype).render();
  for (const stuk of ['id="home-path"', 'id="grid-mode"', 'data-forecast="this_hour"', 'id="phases-enabled"',
                      'data-meter="import_low"', 'id="solar-extra-add"', 'id="kast-add"']) {
    assert.ok(html.includes(stuk), stuk);
  }
  assert.ok(!html.includes('id="self-low"') && !html.includes('id="phases-overview"'), "die staan onder Voorkeuren");
  assert.ok(!html.includes('id="contract-type"'), "het contract staat op een eigen scherm");
  assert.deepEqual(Installatie.sections, ["installation", "navigation", "sources"]);
  assert.deepEqual(Contract.sections, ["contract"]);
  // Opslaan stuurt de fasenkaart niet mee: die zet de bewoner onder Voorkeuren,
  // en een oude kopie hier mag hem niet terugzetten.
  const el = Object.create(Installatie.prototype);
  const uit = el.payload_({ installation: { circuits: [] }, navigation: {}, sources: { phases_on_overview: true, solar: "sensor.zon" } });
  assert.equal("phases_on_overview" in uit.sources, false);
  assert.equal(uit.sources.solar, "sensor.zon");
  // De sensoren van de hoofdaansluiting en die van een groep zitten elkaar niet in de weg.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/installation.js", import.meta.url), "utf8");
  assert.ok(bron.includes('#phase-fields dac-entity-picker[data-phase]'), "de fasen van de hoofdaansluiting apart van die van een groep");
});

proef("Voorkeuren heeft het overzicht erbij, en slaat dat meteen op via display/set", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/strategy.js");
  const Voorkeuren = geregistreerd.get("dac-view-strategy");
  const html = Object.create(Voorkeuren.prototype).render();
  assert.ok(html.includes(">Voorkeuren<"), "de kop heet Voorkeuren");
  assert.ok(html.includes('data-drempel="self_use.low"') && html.includes('data-drempel="price.high"'));
  assert.ok(html.includes('id="phases-overview"'));
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf8");
  assert.ok(bron.includes('"domotiapp_coach/display/set"'));
  // De schema's horen niet bij dit scherm: niet in wat er opgeslagen wordt, en
  // niet in de vraag of er iets niet opgeslagen is.
  const el = Object.create(Voorkeuren.prototype);
  const stuk = el.slice_({ strategy: { level: "steer", schedules: [{ device: "x" }] } });
  assert.deepEqual(stuk, { strategy: { level: "steer" } });
});

// De eigenaar op 02-11-2026: "marge stel ik zelf in dat moet de klant ook kunnen instellen tot een minimum
// veiligheidsmarge hard gecodeerd". In Voorkeuren, want Installatie ziet de bewoner niet (v0.192.0).
proef("de marge onder de hoofdzekering: in Voorkeuren, met de ondergrens van de coach (v0.192.0)", async () => {
  const { hoofdMarge, margeTelt } = await import("../custom_components/domotiapp_coach/frontend/src/toepassing.js");
  // Dezelfde gevallen als proef 80 in test_planner.py (`hoofd_marge`).
  assert.ok(Math.abs(hoofdMarge(30) - 2.4) < 1e-9 && hoofdMarge(30, false, "") === hoofdMarge(30), "leeg: 8% van 30 A");
  assert.equal(hoofdMarge(25), 2);
  assert.equal(hoofdMarge(25, true), 3, "met een lastbewaker 3 A");
  assert.equal(hoofdMarge(30, false, 4), 4);
  assert.ok(Math.abs(hoofdMarge(30, false, 1) - 2.4) < 1e-9 && hoofdMarge(25, true, 2) === 3, "lager dan de ondergrens kan niet");
  assert.ok(Math.abs(hoofdMarge(30, false, "abc") - 2.4) < 1e-9, "onzin telt als leeg");
  const stuurt = { devices: [{ id: "p", type: "laadpaal", controllable: true }],
    sources: { phases_enabled: true, phases: { l1: { current: "sensor.l1" } } } };
  assert.equal(margeTelt(stuurt), true);
  assert.equal(margeTelt({ ...stuurt, sources: { phases_enabled: false } }), false, "zonder fasemeting doet de marge niets");
  assert.equal(margeTelt({ ...stuurt, devices: [{ id: "p", type: "laadpaal", controllable: false }] }), false);

  await import("../custom_components/domotiapp_coach/frontend/src/views/strategy.js");
  const Voorkeuren = geregistreerd.get("dac-view-strategy");
  const html = Object.create(Voorkeuren.prototype).render();
  assert.ok(html.includes('id="marge-kaart"') && html.includes('id="marge"'), "de kaart staat in Voorkeuren");
  const el = Object.create(Voorkeuren.prototype);
  const velden = { "#marge": { value: "", placeholder: "" }, "#marge-uitleg": { textContent: "" } };
  el.$ = (sel) => velden[sel];
  el.draft_ = { installation: { fuse_amps: 30, load_balancer: false }, strategy: { fuse_margin_amps: 4 } };
  el.paintMarge_(true);
  assert.equal(velden["#marge"].value, 4);
  assert.equal(velden["#marge"].placeholder, "2,4");
  assert.equal(velden["#marge-uitleg"].textContent, "Minstens 2,4 A. De drukste fase blijft onder 26 A.");
  el.draft_.strategy.fuse_margin_amps = 1;
  el.paintMarge_(false);
  assert.equal(velden["#marge-uitleg"].textContent, "Minstens 2,4 A; de coach rekent met 2,4 A. De drukste fase blijft onder 27,6 A.");
  el.draft_.strategy.fuse_margin_amps = null;
  el.paintMarge_(true);
  assert.equal(velden["#marge"].value, "", "leeg blijft leeg");
  // Opslaan gaat met strategy/set, dat de bewoner mag.
  assert.deepEqual(el.slice_({ strategy: { level: "steer", fuse_margin_amps: 4 } }), { strategy: { level: "steer", fuse_margin_amps: 4 } });
});

proef("op de kaart heet het Instellen, en de batterij krijgt een eigen knop", () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(bron.includes('${icons.sliders} ${t("Instellen")}') && !bron.includes("Schema instellen"));
  assert.ok(bron.includes('data-settings="${slot}"'), "de knop voor een apparaat zonder schema");
  assert.ok(bron.includes("instellen.hidden = !blok.hidden || !heeftVoorkeuren(device)"), "alleen waar geen schema is en wel iets in te stellen");
  assert.equal(heeftVoorkeuren({ type: "thuisbatterij" }), true);
  assert.equal(heeftVoorkeuren({ type: "laadpaal" }), true);
  assert.equal(heeftVoorkeuren({ type: "boiler" }), true, "de zondrempel (v0.271.0)");
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf8");
  assert.ok(sheet.includes('"domotiapp_coach/device/preferences"'), "de pop-up slaat op via het commando van de bewoner");
  // Nooit een entiteit in Instellen.
  const accu = voorkeurHtml({ id: "b", type: "thuisbatterij", entities: { fan: "switch.fan", temperature: "sensor.t" }, battery: {} });
  const paal = voorkeurHtml({ id: "p", type: "laadpaal", cars: [{ id: "a", name: "Bus", brand: "tesla", wake_entity: "button.w" }] });
  for (const html of [accu, paal]) assert.ok(!html.includes("dac-entity-picker"), "geen entiteit te kiezen");
  assert.ok(accu.includes('data-vk-accu="fan_above_c"'), "de ventilator alleen met een ventilator");
  assert.ok(!voorkeurHtml({ id: "b", type: "thuisbatterij", entities: { fan: "switch.fan" }, battery: {} }).includes("fan_above_c"),
    "en met een temperatuur erbij, anders meet de coach niets om hem op aan te zetten (v0.186.0)");
  assert.ok(!voorkeurHtml({ id: "b", type: "thuisbatterij", entities: {}, battery: {} }).includes("fan_above_c"));
});

proef("Meldingen: iedereen voegt personen toe, en er staat geen account meer bij", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/notifications.js");
  const Meldingen = geregistreerd.get("dac-view-notifications");
  const html = Object.create(Meldingen.prototype).render();
  assert.ok(!html.includes('id="nieuw-gebruiker"'), "geen keuze van een account");
  const el = Object.create(Meldingen.prototype);
  el.hass_ = { user: { is_admin: false } };
  assert.equal(el.opslagCommando_(), "domotiapp_coach/notifications/household");
  el.hass_ = { user: { is_admin: true } };
  assert.equal(el.opslagCommando_(), "domotiapp_coach/notifications/set");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/notifications.js", import.meta.url), "utf8");
  assert.ok(!bron.includes("!this.isAdmin_() || !this.settings_"), "de drempels zijn er voor iedereen");
  assert.ok(!bron.includes("config/auth/list"), "de lijst gebruikers wordt niet meer opgevraagd");
});

// De eigenaar op 12-10-2026, met een schermafdruk van de pop-up Instellen: "dit is wit
// moet ook donker zijn". De uitklaplijst tekent de browser zelf; zonder een eigen regel
// voor de opties is hij wit, en met onze lichte letters onleesbaar. Op 06-09-2026
// gebeurde hetzelfde bij Meldingen. Elk scherm met een uitklaplijst krijgt dus de
// kleuren van het thema, of de stijlen van de bewerkschermen waar die regel in zit.
proef("elke uitklaplijst heeft de kleuren van het thema, ook in Instellen", async () => {
  const { readdirSync } = await import("node:fs");
  const map = new URL("../custom_components/domotiapp_coach/frontend/src/", import.meta.url);
  const bestanden = [...readdirSync(map).filter((n) => n.endsWith(".js")),
                     ...readdirSync(new URL("views/", map)).filter((n) => n.endsWith(".js")).map((n) => `views/${n}`)];
  // Wie de velden maakt en wie de stijl levert: voorkeur-velden.js tekent in schedule-sheet.js.
  const stijlVan = { "voorkeur-velden.js": "schedule-sheet.js" };
  const missen = [];
  for (const naam of bestanden) {
    const bron = readFileSync(new URL(naam, map), "utf8");
    if (!/<select\b|createElement\("select"\)/.test(bron)) continue;
    const stijl = readFileSync(new URL(stijlVan[naam] ?? naam, map), "utf8");
    const heeft = /select option \{ background: var\(--dac-bg-raise\)/.test(stijl) || stijl.includes("${editorCss}");
    if (!heeft) missen.push(naam);
  }
  assert.deepEqual(missen, [], "zonder kleuren voor de opties");
  const blad = readFileSync(new URL("schedule-sheet.js", map), "utf8");
  assert.ok(blad.includes("color-scheme: var(--dac-scheme)"), "en de lijst zelf volgt licht en donker");
});

// --- de tijdlijn in Historie (v0.115.0) --------------------------------------
// De eigenaar op 11-10-2026: wat de coach en de apparaten deden, als tijdlijn,
// met een korte tekst bij een klik. De kleur is wat de meter zegt; zie
// tijdlijn.js voor de dag waarop de regel loog.

const T = await import("../custom_components/domotiapp_coach/frontend/src/tijdlijn.js");
const TL_DAG = new Date(2026, 9, 11);
const tlOm = (klok, dagen = 0) => {
  const [u, m] = klok.split(":").map(Number);
  const t = new Date(TL_DAG); t.setDate(t.getDate() + dagen); t.setHours(u, m, 0, 0);
  return t;
};
const tlTot = new Date(TL_DAG.getTime() + 864e5);
const tlBesluit = (klok, device, message, extra = {}) =>
  ({ at: tlOm(klok).toISOString(), kind: "besluit", message, ...(device ? { device } : {}), ...extra });
/** Kwartieren met een vast vermogen tussen twee kloktijden, zoals `quarters` ze geeft. */
const tlWatt = (van, tot, watt) => {
  const uit = [];
  const eind = tot === "24:00" ? tlTot : tlOm(tot);
  for (let t = tlOm(van); t < eind; t = new Date(t.getTime() + 9e5)) {
    uit.push({ start: t, laagste: watt, piek: watt, gemiddeld: watt, seconden: 900 });
  }
  return uit;
};
const TL_APPARATEN = [
  { id: "p", type: "laadpaal", name: "Laadpaal", entity: "sensor.paal" },
  { id: "a", type: "thuisbatterij", name: "Batterij", entity: "" },
  { id: "v", type: "vaatwasser", name: "Vaatwasser", entity: "sensor.vaat" },
  { id: "b", type: "boiler", name: "Boiler", entity: "sensor.boiler" },
  { id: "o", type: "overig", name: "Printer", entity: "sensor.printer" },
];
const TL_BEURT = [
  tlBesluit("12:08", "p", "Laadpaal: laden op 6 A. De auto is nog niet begonnen, dus hij biedt even 16 A aan om hem wakker te maken.",
    { rule: "surplus+wake", charge: true }),
  tlBesluit("12:11", "p", "Laadpaal: laden op 6 A. Er is 1,5 kW zon over.", { rule: "surplus", charge: true }),
  tlBesluit("13:45", "p", "Laadpaal: niet laden. Hij wacht tot 20:00.", { rule: "wait", charge: false }),
];
const tlRijen = (items, vermogen = {}, net = []) =>
  T.metHerkomst(T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, tlOm("23:59", 1)),
    (id) => vermogen[id] ?? [], net);

proef("Tijdlijn: de kleur van een laadbeurt is de meter, niet de regel", () => {
  // De regel zei zon, de meter zei dat 65% van het net kwam: bij de eigenaar op 11-10-2026
  // stond zo'n beurt eerst oranje.
  const rijen = tlRijen(TL_BEURT, { p: tlWatt("12:00", "13:45", 4000) }, tlWatt("00:00", "24:00", 2600));
  const laden = rijen[0].stukken[0];
  assert.equal(laden.stand, "laden");
  assert.equal(T.klasseVan(laden), "net", "blauw, want het meeste kwam van het net");
  assert.equal(Math.round(laden.netDeel * 100), 65);
  assert.match(T.klikTekst(rijen[0], laden).wat, /^Laden, \d+,\d kWh, ongeveer 65% van het net\.$/);
  // En met een zonnige meter wordt hij oranje.
  const zonnig = tlRijen(TL_BEURT, { p: tlWatt("12:00", "13:45", 4000) }, tlWatt("00:00", "24:00", 200));
  assert.equal(T.klasseVan(zonnig[0].stukken[0]), "zon");
  assert.match(T.klikTekst(zonnig[0], zonnig[0].stukken[0]).wat, /ongeveer 5% van het net|op zon/);
});

proef("Tijdlijn: de reden bij een klik is de reden die het langst gold, niet het wekken", () => {
  const rijen = tlRijen(TL_BEURT);
  assert.equal(T.hoofdreden(rijen[0].stukken[0]), "Er is 1,5 kW zon over.");
  // Alleen wekken: dan is dat het, want er is niets anders.
  const alleenWekken = tlRijen([TL_BEURT[0], TL_BEURT[2]]);
  assert.match(T.hoofdreden(alleenWekken[0].stukken[0]), /wakker te maken/);
  // Zonder regel erbij herkend aan de tekst, en "nog even door" is ook een bijzaak.
  assert.ok(T.bijzaak({}, "Hij laadt nog even door op de laagste stand. Een auto stopt niet graag steeds."));
  assert.ok(T.bijzaak({ rule: "cheap-hour+hold" }, ""));
  assert.ok(!T.bijzaak({ rule: "surplus" }, "Er is 1,5 kW zon over."));
});

proef("Tijdlijn: van het net bij een gesplitste meter en bij een meter met een teken, in allebei de richtingen", () => {
  const rij = (watt) => [{ start: tlOm("12:00"), laagste: watt, piek: watt, gemiddeld: watt, seconden: 900 }];
  const gesplitst = T.netReeks({ grid_mode: "split", grid_import: "sensor.af" }, new Map([["sensor.af", rij(800)]]));
  assert.equal(gesplitst[0].gemiddeld, 800);
  const teken = (invert, watt) =>
    T.netReeks({ grid_mode: "signed", grid_signed: "sensor.p1", grid_signed_invert: invert },
      new Map([["sensor.p1", rij(watt)]]))[0].gemiddeld;
  assert.equal(teken(false, 800), 800, "plus is afname");
  assert.equal(teken(false, -800), 0, "min is teruglevering, dus niets van het net");
  assert.equal(teken(true, -800), 800, "omgekeerd: min is afname");
  assert.equal(teken(true, 800), 0);
  assert.deepEqual(T.netReeks({ grid_mode: "split", grid_import: "" }, new Map()), [], "zonder meter niets");
});

proef("Tijdlijn: na een nieuwe netmeter de oude kwartieren uit de andere meter (v0.170.0)", () => {
  const rij = (tijd, watt) => ({ start: tlOm(tijd), laagste: watt, piek: watt, gemiddeld: watt, seconden: 900 });
  const kwartieren = new Map([
    ["sensor.af", [rij("11:45", 900), rij("12:00", 700)]],
    ["sensor.p1", [rij("12:00", 300)]],
  ]);
  const nieuw = T.netReeks({ grid_mode: "signed", grid_signed: "sensor.p1", grid_import: "sensor.af" }, kwartieren);
  assert.deepEqual(nieuw.map((r) => r.gemiddeld), [900, 300], "11:45 uit de losse meter, 12:00 van de nieuwe");
  const los = T.netReeks({ grid_mode: "split", grid_signed: "sensor.p1", grid_import: "sensor.af" }, kwartieren);
  assert.deepEqual(los.map((r) => r.gemiddeld), [900, 700], "op split wint de losse meter");
});

proef("Tijdlijn: aan zonder dat er iets liep is geen zon en geen net", () => {
  // Een auto die niet wakker werd: de paal stond aan, de meter van de paal zag niets.
  const rijen = tlRijen(TL_BEURT, { p: tlWatt("12:00", "13:45", 0) }, tlWatt("00:00", "24:00", 500));
  const stuk = rijen[0].stukken[0];
  assert.equal(T.klasseVan(stuk), "leeg");
  assert.equal(T.klikTekst(rijen[0], stuk).wat, "Laden, er liep niets.");
});

proef("Tijdlijn: zonder kwartieren valt de kleur terug op de regel, en dat zegt de tekst", () => {
  const rijen = tlRijen(TL_BEURT);
  const stuk = rijen[0].stukken[0];
  assert.equal(stuk.kwh, undefined, "niets gemeten");
  assert.equal(T.klasseVan(stuk), "zon", "de regel was zon");
  assert.equal(T.klikTekst(rijen[0], stuk).wat, "Laden, vooral op zon.");
});

proef("Tijdlijn: de stand van gisteren loopt door tot er iets anders komt, en vandaag houdt op bij nu", () => {
  const items = [
    { at: tlOm("22:00", -1).toISOString(), kind: "besluit", device: "a", mode: "nul",
      message: "Batterij: nul op de meter. Hij houdt de meter op nul." },
    tlBesluit("18:00", "a", "Batterij: handelen. Het net betaalt nu veel.", { mode: "handelen" }),
  ];
  const heel = T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, tlOm("23:59", 1));
  assert.deepEqual(heel[0].stukken.map((s) => [T.klok(s.van), s.stand]), [["00:00", "nul"], ["18:00", "ontladen"]]);
  assert.equal(T.klikTekst(heel[0], heel[0].stukken[1], { dagEind: tlTot }).tijd, "18:00 tot 24:00");
  const nu = tlOm("19:30");
  const vandaag = T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, nu);
  assert.equal(vandaag[0].stukken[1].tot.getTime(), nu.getTime());
  assert.equal(T.klikTekst(vandaag[0], vandaag[0].stukken[1], { dagEind: tlTot, nu }).tijd, "18:00 tot nu");
});

proef("Tijdlijn: regels van voor v0.115.0 worden herkend aan de naam vooraan", () => {
  const apparaten = [
    { id: "p1", type: "laadpaal", name: "Bus" },
    { id: "p2", type: "laadpaal", name: "Bus achter" },
    { id: "a", type: "thuisbatterij", name: "Batterij" },
  ];
  const items = [
    tlBesluit("09:00", null, "Bus achter: laden op 6 A. Er is 1,5 kW zon over."),
    tlBesluit("10:00", null, "Bus achter: niet laden. Er hangt geen auto aan de lader."),
    tlBesluit("09:30", null, "Batterij doet zelf nul op de meter, met zijn eigen meter."),
  ];
  const rijen = T.tijdlijn(items, apparaten, TL_DAG, tlTot, tlOm("23:59", 1));
  assert.deepEqual(rijen.map((r) => r.device), ["p2", "a"], "de langste naam wint, en Bus zelf deed niets");
  assert.equal(rijen[0].stukken[0].bron, "zon");
  assert.equal(T.klok(rijen[0].stukken[0].tot), "10:00", "geen auto: daar houdt de baan op");
  assert.equal(rijen[1].stukken[0].stand, "nul");
});

proef("Tijdlijn: alleen wat de coach stuurt krijgt een baan, en een boiler en een vaatwasser kleuren ook naar de meter", () => {
  const items = [
    tlBesluit("11:00", "b", "Boiler: start nu. Er is zon over.", { rule: "zon", charge: true }),
    tlBesluit("12:00", "b", "Boiler: wacht. Het vat is vol.", { rule: "vol", charge: false }),
    tlBesluit("13:00", "v", "Vaatwasser: draait. Hij draait.", { rule: "running", charge: true }),
    tlBesluit("14:30", "v", "Vaatwasser: wacht. Het programma is klaar.", { rule: "done", charge: false }),
    tlBesluit("15:00", "o", "Printer: iets."),
  ];
  const rijen = tlRijen(items,
    { b: tlWatt("11:00", "12:00", 2000), v: tlWatt("13:00", "14:30", 800) },
    [...tlWatt("11:00", "13:00", 0), ...tlWatt("13:00", "14:30", 800)]);
  assert.deepEqual(rijen.map((r) => r.device), ["v", "b"], "de printer stuurt de coach niet");
  const vaat = rijen.find((r) => r.device === "v").stukken[0];
  const boiler = rijen.find((r) => r.device === "b").stukken[0];
  assert.equal(T.klasseVan(boiler), "zon");
  assert.equal(T.klikTekst({ naam: "Boiler" }, boiler, { metAccu: true }).wat, "Stroom erop, 2,0 kWh, op zon of batterij.");
  assert.equal(T.klasseVan(vaat), "net");
  assert.equal(T.klikTekst({ naam: "Vaatwasser" }, vaat).wat, "Draait, 1,2 kWh, van het net.");
});

proef("Tijdlijn: een apparaat dat de coach alleen uitleest of in de schaduw volgt krijgt geen baan (v0.152.0)", () => {
  // De eigenaar op 23-10-2026, over een wasmachine en een droger in "Wat de coach deed":
  // "wordt helemaal niet aangestuurd door de coach".
  const items = [
    tlBesluit("09:36", "v", "Vaatwasser: draait. Hij draait.", { rule: "running", charge: true, applied: false }),
    tlBesluit("10:53", "v", "Vaatwasser: wacht. Het programma is klaar.", { rule: "finished", charge: false, applied: false }),
    tlBesluit("11:00", "b", "Boiler: start nu. Er is zon over.", { rule: "zon", charge: true, applied: true }),
    tlBesluit("12:00", "b", "Boiler: wacht. Het vat is vol.", { rule: "vol", charge: false, applied: false }),
  ];
  const rijen = T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, tlOm("23:59", 1));
  assert.deepEqual(rijen.map((r) => r.device), ["b"], "alleen de boiler deed de coach iets mee");
  assert.equal(T.klok(rijen[0].stukken[0].tot), "12:00", "een niet uitgevoerd besluit sluit een stuk wel af");
});

proef("Tijdlijn: een kort tussenstuk gaat op in de beurt eromheen", () => {
  const items = [
    tlBesluit("12:00", "p", "Laadpaal: laden op 6 A. Er is zon over.", { rule: "surplus", charge: true }),
    tlBesluit("12:30", "p", "Laadpaal: niet laden. Even niet.", { rule: "wait", charge: false }),
    tlBesluit("12:32", "p", "Laadpaal: laden op 6 A. Dit uur is goedkoop.", { rule: "cheap-hour", charge: true }),
    tlBesluit("14:00", "p", "Laadpaal: niet laden. De auto staat op 80% en verder hoeft hij niet.", { rule: "complete", charge: false }),
  ];
  const rijen = T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, tlOm("23:59", 1));
  assert.deepEqual(rijen[0].stukken.map((s) => [T.klok(s.van), T.klok(s.tot), s.stand]),
    [["12:00", "14:00", "laden"], ["14:00", "00:00", "vol"]]);
  assert.equal(rijen[0].stukken[0].bron, "net", "88 minuten goedkoop uur tegen 30 minuten zon");
});

proef("Tijdlijn: inzoomen, met meer tijden eronder hoe verder ingezoomd (v0.154.0)", () => {
  // De eigenaar op 23-10-2026, op een telefoon: de stippen "staan te dicht op elkaar, kan je het
  // niet scrollable maken met in en uitzoomen".
  assert.deepEqual([1, 2, 4, 8].map((z) => T.zoomStap(z, 1)), [2, 4, 8, 12]);
  assert.deepEqual([12, 8, 3, 1].map((z) => T.zoomStap(z, -1)), [8, 4, 2, 1]);
  const items = [...TL_BEURT];
  const rijen = T.tijdlijn(items, TL_APPARATEN, TL_DAG, tlTot, tlOm("23:59", 1));
  const tijden = (zoom) => (T.tekenTijdlijn({ rijen, van: TL_DAG, tot: tlTot, nu: tlOm("15:00"), zoom })
    .match(/<span style="left:[^"]*">\d\d:00<\/span>/g) ?? []).length;
  assert.deepEqual([1, 2, 4, 12].map(tijden), [5, 9, 13, 25], "om de 6, 3, 2 en 1 uur");
  const html = T.tekenTijdlijn({ rijen, van: TL_DAG, tot: tlTot, nu: tlOm("15:00"), zoom: 4 });
  assert.ok(html.includes("--zoom:4") && html.includes('class="tl-scroll"') && html.includes('class="tl-doek"'));
  assert.ok(/data-zoom="-1"[^>]*>/.test(html) && !/data-zoom="-1"[^>]*disabled/.test(html), "uitzoomen kan");
  assert.ok(/data-zoom="-1"[^>]*disabled/.test(T.tekenTijdlijn({ rijen, van: TL_DAG, tot: tlTot, zoom: 1 })), "op 1× niet verder uit");
  assert.ok(T.tekenTijdlijn({ rijen, van: TL_DAG, tot: tlTot, zoom: 99 }).includes("--zoom:12"), "hooguit 12×");
});

proef("Tijdlijn: de tekening, met een knop per stuk, de stippen en de streep op nu", () => {
  const items = [...TL_BEURT,
    { at: tlOm("08:10").toISOString(), kind: "kritiek", message: "De accustand meldt al 60 minuten niets." },
    { at: tlOm("13:46").toISOString(), kind: "melding", message: "Geladen.\n6,4 kWh." }];
  const rijen = tlRijen(items, { p: tlWatt("12:00", "13:45", 4000) }, tlWatt("00:00", "24:00", 200));
  const punten = T.stippen(items, TL_DAG, tlTot);
  const html = T.tekenTijdlijn({ rijen, stippen: punten, van: TL_DAG, tot: tlTot, nu: tlOm("15:00"), gekozen: "0:0", metAccu: true });
  assert.equal((html.match(/class="stuk /g) ?? []).length, rijen[0].stukken.length);
  assert.equal((html.match(/class="stip/g) ?? []).length, 2);
  assert.ok(html.includes('class="stip kritiek'), "kritiek is rood");
  assert.equal((html.match(/class="nu"/g) ?? []).length, 2, "een streep in elke baan, ook die van de meldingen");
  assert.ok(/class="stuk zon gekozen"/.test(html), "het aangetikte stuk");
  const gisteren = T.tekenTijdlijn({ rijen, stippen: punten, van: TL_DAG, tot: tlTot, nu: tlOm("12:00", 1) });
  assert.ok(!gisteren.includes('class="nu"'), "een dag die voorbij is heeft geen nu");
  const uitleg = T.tekenUitleg({ rijen, stippen: punten, gekozen: "stip:1", tot: tlTot });
  assert.ok(uitleg.includes("13:46") && uitleg.includes("Geladen."), "een stip zegt de melding");
  assert.deepEqual(T.legenda(rijen, true).map((l) => l.label), ["Eigen zon en batterij", "Wacht"]);
  assert.deepEqual(T.legenda(rijen, false).map((l) => l.label), ["Eigen zon", "Wacht"]);
});

proef("Tijdlijn: de kaart staat bij Dag en Week, en zegt het bij Maand; alleen als de coach iets stuurt", () => {
  const vak = () => ({ hidden: false, innerHTML: "", textContent: "", replaceChildren() { this.innerHTML = ""; } });
  const el = Object.create(Historie.prototype);
  const vakken = { "#tijdlijn-card": vak(), "#tijdlijn": vak(), "#tijdlijn-legenda": vak(), "#tijdlijn-uitleg": vak(), "#tijdlijn-note": vak() };
  el.$ = (sel) => vakken[sel];
  el.onderwerp_ = "energie";
  el.period_ = "day";
  // Gisteren, en niet vandaag: tussen middernacht en 01:00 lag een besluit om 01:00
  // vandaag in de toekomst, en dan viel deze proef 's nachts om (19-10-2026, 00:05).
  el.offset_ = -1;
  el.settings_ = { sources: { grid_mode: "split", grid_import: "sensor.net" }, devices: TL_APPARATEN };
  const van = new Date(); van.setHours(0, 0, 0, 0); van.setDate(van.getDate() - 1);
  el.tl_ = { dag: `day:${van.getTime()}`, meldingen: [{ at: new Date(van.getTime() + 36e5).toISOString(), kind: "besluit",
    device: "a", mode: "nul", message: "Batterij: nul op de meter. Hij houdt de meter op nul." }], kwartieren: new Map(), gehaald: Date.now() };
  el.paintTijdlijn_();
  assert.equal(vakken["#tijdlijn-card"].hidden, false);
  assert.ok(vakken["#tijdlijn"].innerHTML.includes('class="stuk nul'), "de batterij staat erop");
  assert.equal(vakken["#tijdlijn-uitleg"].hidden, true, "nog niets aangetikt");
  // De eigenaar op 13-10-2026, bij Week: "waarom is de tijdlijn weg die wil ik wel behouden".
  el.period_ = "week";
  el.paintTijdlijn_();
  assert.equal(vakken["#tijdlijn-card"].hidden, false, "bij een week blijft hij staan");
  el.period_ = "month";
  el.paintTijdlijn_();
  assert.equal(vakken["#tijdlijn-card"].hidden, false, "bij een maand verdwijnt hij niet zomaar");
  assert.equal(vakken["#tijdlijn-note"].textContent, "De tijdlijn staat bij Dag en Week.");
  assert.equal(vakken["#tijdlijn"].innerHTML, "");
  el.period_ = "day";
  el.settings_ = { ...el.settings_, devices: [TL_APPARATEN[4]] };
  el.paintTijdlijn_();
  assert.equal(vakken["#tijdlijn-card"].hidden, true, "alleen een apparaat dat de coach meet");
});

// --- Historie overzichtelijk (v0.116.0) ---------------------------------------
// De eigenaar op 13-10-2026: "ik wil alles zo duidelijk mogelijk hebben en zo kort
// mogelijk", "Het moet niet zo zijn dat het gigantisch veel wordt alle data dat
// mensen het niet meer snappen", en "periode onderwerp en verloop moet een drop
// down worden".

/** Een element zonder browser: genoeg voor wat de teken-methoden aanraken. */
function nepEl(tag = "div") {
  return {
    tag, className: "", textContent: "", hidden: false, kinderen: [], style: { setProperty() {} },
    dataset: {}, attributen: {}, luisteraars: {},
    append(...k) { this.kinderen.push(...k); },
    replaceChildren(...k) { this.kinderen = k; },
    setAttribute(naam, waarde) { this.attributen[naam] = waarde; },
    toggleAttribute(naam, aan) { if (aan) this.attributen[naam] = ""; else delete this.attributen[naam]; },
    addEventListener(soort, fn) { this.luisteraars[soort] = fn; },
  };
}
function metNepDocument(fn) {
  const oud = globalThis.document.createElement;
  globalThis.document.createElement = (tag) => nepEl(tag);
  try { return fn(); } finally { globalThis.document.createElement = oud; }
}

proef("Historie: onderwerp, periode en verloop zijn uitklaplijsten, en er is één knop Rapport", () => {
  const html = Object.create(Historie.prototype).render();
  for (const id of ["onderwerp", "periode", "korrel"]) assert.ok(html.includes(`<select id="${id}">`), id);
  assert.ok(!html.includes('class="segmented'), "geen rijen knoppen meer");
  assert.ok(!html.includes("korrel-note"), "geen regel over het aantal rapportregels");
  assert.ok(html.includes('<option value="bespaard">Sessies</option>'), "het onderwerp heet Sessies (v0.126.4)");
  assert.equal((html.match(/id="rapport-knop"/g) ?? []).length, 1);
  assert.ok(/id="rapport-menu"[^>]*hidden/.test(html), "het menu is dicht tot je op Rapport tikt");
  assert.ok(html.includes("Boven de lijn wat je verbruikte, onder de lijn wat je teruggaf."), "de inleiding is één zin");
});

proef("Historie: een verloop dat bij de periode niet kan valt terug op wat erbij past", () => {
  const el = Object.create(Historie.prototype);
  el.period_ = "day";
  el.korrel_ = "month";
  assert.equal(el.korrel_id(), "quarter", "een maand per kwartier op een dag bestaat niet");
  el.korrel_ = "hour";
  assert.equal(el.korrel_id(), "hour");
  el.period_ = "year";
  assert.equal(el.korrel_id(), "hour", "een jaar per uur kan wel");
  el.korrel_ = "";
  assert.equal(el.korrel_id(), "month");
});

proef("Energie: vier tegels en twee percentages, en geen 'Hele periode'", () => {
  const el = Object.create(Historie.prototype);
  const vak = { totals: nepEl(), titel: nepEl() };
  el.$ = (sel) => (sel === "#totals" ? vak.totals : vak.titel);
  metNepDocument(() => el.paintTotals_({ solar: 25.8, used: 18.2, bought: 4.7, sold: 12.2, selfUse: 53, selfSufficient: 75 }));
  const labels = vak.totals.kinderen.map((cel) => cel.kinderen[0].textContent);
  // Zon zelf gebruikt is terug sinds v0.126.5: "ik wil zelf verbruikte zonne-energie wel terug hebben weer."
  assert.deepEqual(labels, ["Opgewekt", "Verbruikt", "Van het net", "Naar het net", "Zon zelf gebruikt", "Zelfvoorzienend"]);
  const waarde = vak.totals.kinderen[4].kinderen[1];
  assert.equal(`${waarde.textContent}${waarde.kinderen[0].textContent}`, "53%");
  metNepDocument(() => el.paintTotals_({ solar: null, used: null, bought: 4.7, sold: 0, selfUse: null, selfSufficient: null }));
  assert.ok(!vak.totals.kinderen.some((cel) => cel.kinderen[0].textContent === "Zon zelf gebruikt"), "zonder zon geen percentage");
  assert.ok(!Historie.css.includes("Hele periode"));
});

proef("de grafiek: de batterij in haar eigen kleur, boven de lijn eruit en onder de lijn erin (v0.126.2)", async () => {
  const { stapel, huisMetAccu: huis } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const vak = (own, bought, sold, erin, eruit) => ({ own, bought, sold, accuIn: erin, accuUit: eruit, ...huis(own, bought, { battery: erin - eruit, voor: 0 }) });
  const kwh = (delen) => Object.fromEntries(delen.map(([soort, w]) => [soort, Math.round(w * 1000) / 1000]));
  const som = (delen) => delen.reduce((t, [, w]) => t + w, 0);
  // Een uur zon: 1 kWh zelf gebruikt, 2 de batterij in, 1 naar het net.
  const middag = vak(3, 0.2, 1, 2, 0);
  assert.deepEqual(kwh(stapel(middag).boven), { own: 1, accu: 0, bought: 0.2 });
  assert.deepEqual(kwh(stapel(middag).onder), { accu: 2, sold: 1 });
  // Een uur in de avond: 0,85 uit de batterij, 0,1 van het net.
  const avond = vak(0, 0.1, 0, 0, 0.85);
  assert.deepEqual(kwh(stapel(avond).boven), { own: 0, accu: 0.85, bought: 0.1 });
  assert.deepEqual(kwh(stapel(avond).onder), { accu: 0, sold: 0 });
  // Een nacht laden van het net is geen verbruik; het staat onder de lijn.
  const nacht = vak(0, 3, 0, 2.5, 0);
  assert.deepEqual(kwh(stapel(nacht).boven), { own: 0, accu: 0, bought: 0.5 });
  assert.deepEqual(kwh(stapel(nacht).onder), { accu: 2.5, sold: 0 });
  // Een dag: 's nachts 5 van het net de batterij in en 's avonds eruit telt als
  // van het net, zoals in Zelfvoorzienend; de balk blijft precies Verbruikt.
  const dag = vak(0, 7, 0, 5, 5);
  assert.deepEqual(kwh(stapel(dag).boven), { own: 0, accu: 0, bought: 7 });
  for (const v of [middag, avond, nacht, dag]) assert.ok(Math.abs(som(stapel(v).boven) - v.used) < 1e-9, "boven is Verbruikt");
  // Het scherm, de legenda en het rapport.
  const bron = Historie.toString() + Historie.css;
  assert.ok(Historie.css.includes(".b.accu { fill: var(--dac-device-1); }"));
  assert.ok(/label: "Batterij"/.test(Historie.toString()));
  // Geen roze voor de batterij (v0.126.3): het eerste bolletje, waar de batterij
  // altijd staat, is groenblauw, en het rapport tekent haar in dezelfde kleur.
  const tokens = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/theme.js", import.meta.url), "utf8");
  assert.ok(/--dac-device-1:\s*#039580;/.test(tokens), "de batterij is groenblauw");
  assert.ok(/--dac-device-2:\s*#fd0774;/.test(tokens), "het roze is naar het tweede bolletje");
  assert.ok(/\.stuk\.nul, \.vlek\.nul \{ background: color-mix\(in srgb, var\(--dac-device-1\)/.test(Historie.css), "nul op de meter is geen roze");
  const rbron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/report.js", import.meta.url), "utf8");
  assert.ok(/accu: "#039580"/.test(rbron) && /net: "#129be4"/.test(rbron) && /terug: "#bc10c8"/.test(rbron), "het rapport heeft de kleuren van het scherm");
  assert.ok(/verloop: rows\.map\(\(row\) => \(\{ label: bucketLabel\(this\.period_, row\.start\), \.\.\.stapel\(row\) \}\)\)/.test(bron), "het rapport tekent dezelfde stapel");
});

proef("Energie: met een thuisbatterij ook geladen en ontladen, naast het net (v0.126.0)", () => {
  const el = Object.create(Historie.prototype);
  const vak = { totals: nepEl(), titel: nepEl() };
  el.$ = (sel) => (sel === "#totals" ? vak.totals : vak.titel);
  el.accuTegels_ = true;
  metNepDocument(() =>
    el.paintTotals_({ solar: 25.8, used: 18.2, bought: 4.7, sold: 12.2, accuIn: 6.4, accuUit: 5.1, selfSufficient: 75 })
  );
  const tegels = vak.totals.kinderen.map((cel) => [cel.kinderen[0].textContent, cel.kinderen[1].textContent]);
  assert.deepEqual(tegels.map((t) => t[0]), [
    "Opgewekt", "Verbruikt", "Van het net", "Naar het net", "Batterij geladen", "Batterij ontladen", "Zelfvoorzienend",
  ]);
  assert.ok(tegels[4][1].startsWith("6,4"), tegels[4][1]);
  assert.ok(tegels[5][1].startsWith("5,1"), tegels[5][1]);
  // Een vak aangewezen waarin de batterij niets deed: dan 0, niet weg.
  vak.totals = nepEl();
  metNepDocument(() => el.paintTotals_({ solar: 1, used: 1, bought: 0, sold: 0, accuIn: 0, accuUit: 0, selfSufficient: 100 }));
  assert.equal(vak.totals.kinderen.length, 7);
  // Zonder batterij geen tegels; en het rapport zegt hetzelfde.
  el.accuTegels_ = false;
  vak.totals = nepEl();
  metNepDocument(() => el.paintTotals_({ solar: 1, used: 1, bought: 0, sold: 0, selfSufficient: 100 }));
  assert.equal(vak.totals.kinderen.length, 5);
  const bron = Historie.toString();
  assert.ok(/cel\("Batterij geladen"/.test(bron) && /cel\("Batterij ontladen"/.test(bron), "ook in het rapport");
});

proef("In geld: twee getallen bovenaan, de derde volgde uit die twee", () => {
  const bron = Historie.toString();
  assert.ok(!/kop\("Zonder zon, batterij en coach"/.test(bron), "niet op het scherm");
  assert.ok(!/cel\("Zonder zon, batterij en coach"/.test(bron), "en niet in het rapport");
});

proef("Beurten: drie tegels met de uitsplitsing eronder, één lijst met vijf kolommen", () => {
  const el = Object.create(Historie.prototype);
  const vak = { "#saved-note": nepEl("p"), "#saved-totals": nepEl(), "#saved-list": nepEl("table") };
  el.$ = (sel) => vak[sel];
  el.period_ = "month";
  el.offset_ = 0;
  const nu = new Date();
  el.beurten_ = [
    { device: "p", name: "Laadpaal", kind: "laden", car: "De blauwe", plugged_at: nu.toISOString(), ended: nu.toISOString(),
      complete: true, kwh: 21.9, solar_kwh: 2.4, battery_kwh: 0.7, paid: 4.95, ref_cost: 6.1, saved: 1.15, solar_saved: 0.39 },
  ];
  metNepDocument(() => el.paintSaved_());
  const tegels = vak["#saved-totals"].kinderen;
  assert.deepEqual(tegels.map((t) => t.kinderen[0].textContent), ["Bespaard", "Betaald", "Geladen"]);
  assert.match(tegels[0].kinderen[2].textContent, /door zon, .* door wachten$/);
  assert.match(tegels[2].kinderen[2].textContent, /zon, .* uit de batterij$/);
  const kop = vak["#saved-list"].kinderen[0].kinderen.map((c) => c.textContent);
  assert.deepEqual(kop, ["Ingeplugd", "Apparaat", "Geladen", "Betaald", "Bespaard"]);
  for (const zin of vak["#saved-note"].textContent.split(/(?<=\.) /)) assert.ok(zin.length <= 120, `te lang: ${zin}`);
});

proef("Tijdlijn: een week heeft dagen langs de as, en de tekst bij een klik noemt de dag", () => {
  const maandag = new Date(2026, 9, 5);
  const zondagEind = new Date(2026, 9, 12);
  const items = [
    { at: new Date(2026, 9, 10, 22, 30).toISOString(), kind: "besluit", device: "p", rule: "cheap-hour", charge: true,
      message: "Laadpaal: laden op 16 A. Dit uur is goedkoop." },
    { at: new Date(2026, 9, 11, 1, 40).toISOString(), kind: "besluit", device: "p", rule: "complete", charge: false,
      message: "Laadpaal: niet laden. De auto staat op 80% en verder hoeft hij niet." },
    { at: new Date(2026, 9, 11, 7, 30).toISOString(), kind: "besluit", device: "p", rule: "disconnected", charge: false,
      message: "Laadpaal: niet laden. Er is geen auto aangesloten op de laadpaal." },
  ];
  const rijen = T.tijdlijn(items, TL_APPARATEN, maandag, zondagEind, new Date(2026, 9, 20));
  const html = T.tekenTijdlijn({ rijen, van: maandag, tot: zondagEind, nu: new Date(2026, 9, 20) });
  assert.equal((html.match(/class="dag"/g) ?? []).length, 7, "zeven dagen langs de as");
  assert.ok(html.includes(">ma 5<") && html.includes(">zo 11<"), "van maandag tot zondag");
  assert.ok(html.includes("--raster:14.29%"), "een lijntje per dag");
  assert.equal(T.klikTekst(rijen[0], rijen[0].stukken[0], { metDag: true }).tijd, "za 10 22:30 tot zo 11 01:40");
  assert.equal(T.klikTekst(rijen[0], rijen[0].stukken[1], { metDag: true }).tijd, "zo 11 01:40 tot 07:30");
  // En een dag blijft zoals hij was.
  const dag = T.tekenTijdlijn({ rijen: [], van: TL_DAG, tot: tlTot });
  assert.ok(dag.includes(">00:00<") && !dag.includes('class="dag"') && dag.includes("--raster:12.5%"));
});

proef("Historie: het pijltje van een uitklaplijst hoort bij de lijst, niet bij het opschrift", () => {
  assert.match(Historie.css, /\.kies \{[^}]*align-self: flex-start/);
});

// Een klantwoning op 03-11-2026: ingeplugd om 14:42, geladen van 22:00 tot 00:12, de kabel 's ochtends nog
// erin. "Van de coach" stond die dag op nul, want de beurt stond op de dag van het inpluggen (v0.193.0).
proef("een beurt staat op de dag dat hij laadde, niet op die van inpluggen of uittrekken", () => {
  const open = { id: "p:1", device: "p", name: "Laadpaal", kind: "laden", plugged_at: "2026-11-02T14:42:39",
    charged_until: "2026-11-03T00:13:00", ended: null, complete: false, kwh: 17.75, paid: 2.95, ref_cost: 4.82, saved: 1.87 };
  const dag2 = [new Date(2026, 10, 2), new Date(2026, 10, 3)];
  const dag3 = [new Date(2026, 10, 3), new Date(2026, 10, 4)];
  assert.deepEqual(beurtenIn([open], ...dag2), [], "niet op de dag van het inpluggen");
  assert.equal(totalen(beurtenIn([open], ...dag3)).saved, 1.87, "wel op de dag van het laden, met zijn besparing");
  const uit = { ...open, ended: "2026-11-04T10:00:00", complete: true };
  assert.equal(beurtenIn([uit], ...dag3).length, 1, "de kabel eruit op een andere dag: hij blijft staan");
  const oud = { ...uit, charged_until: undefined };
  assert.equal(beurtenIn([oud], new Date(2026, 10, 4), new Date(2026, 10, 5)).length, 1,
    "een beurt van voor v0.193.0 staat op zijn eind, zoals hij stond");
  // In Sessies op een dag de klok, en de datum erbij als hij de dag ervoor ingeplugd werd.
  const el = Object.create(Historie.prototype);
  const vak = { "#saved-note": nepEl("p"), "#saved-totals": nepEl(), "#saved-list": nepEl("table") };
  el.$ = (sel) => vak[sel];
  el.period_ = "day";
  el.offset_ = 0;
  const nu = new Date();
  const gisteren = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - 1, 14, 42);
  const vannacht = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate(), 0, 13);
  const vandaag = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate(), 0, 5);
  el.beurten_ = [
    { ...open, plugged_at: gisteren.toISOString(), charged_until: vannacht.toISOString() },
    { ...open, id: "p:2", plugged_at: vandaag.toISOString(), charged_until: vannacht.toISOString() },
  ];
  metNepDocument(() => el.paintSaved_());
  const tekst = JSON.stringify(vak["#saved-list"].kinderen.slice(1).map((r) => r.kinderen[0]?.textContent));
  const dd = String(gisteren.getDate()).padStart(2, "0");
  assert.ok(tekst.includes(`${dd}-`) && tekst.includes("14:42"), `de datum bij een beurt van gisteren: ${tekst}`);
  assert.ok(tekst.includes('"00:05"'), `alleen de klok bij een beurt van vandaag: ${tekst}`);
});

proef("Sessies: de uitleg zegt eerst wat een sessie is", () => {
  const el = Object.create(Historie.prototype);
  const vak = { "#saved-note": nepEl("p"), "#saved-totals": nepEl(), "#saved-list": nepEl("table") };
  el.$ = (sel) => vak[sel];
  el.period_ = "month";
  el.offset_ = 0;
  const nu = new Date();
  el.beurten_ = [{ device: "v", name: "Vaatwasser", kind: "programma", plugged_at: nu.toISOString(), ended: nu.toISOString(),
    complete: true, kwh: 0.9, solar_kwh: 0.3, battery_kwh: 0, paid: 0.2, ref_cost: 0.22, saved: 0.02, solar_saved: 0.02 }];
  metNepDocument(() => el.paintSaved_());
  assert.match(vak["#saved-note"].textContent, /^Een sessie is één keer dat de coach een apparaat liet draaien/);
});

// --- de smart plug (v0.120.0) ----------------------------------------------------
//
// De eigenaar op 15-10-2026: "Ik wil bij apparaten toevoegen dan de optie smart plug. En
// dan als ik die heb gekozen een hele lijst met apparaten zoals wasmachine, oven vriezer
// etc etc. Allemaal met de naam en icon. Dan de optie energieteller, vermogensteller en
// een belangrijke optie, dit apparaat moet altijd aan staan."

proef("smart plug: de lijst in het paneel is dezelfde als in const.py, en elk apparaat heeft een eigen icoon", async () => {
  const { PLUG_APPLIANCES, DEVICE_TYPES } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const { icons } = await import("../custom_components/domotiapp_coach/frontend/src/icons.js");
  assert.ok(DEVICE_TYPES.some((t) => t.id === "smartplug" && t.label === "Smart plug"), "een type");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf-8")
    .replace(/\r/g, "");
  const blok = bron.slice(bron.indexOf("STEKKER_APPARATEN: Final = {"), bron.indexOf("}", bron.indexOf("STEKKER_APPARATEN: Final = {")));
  const python = new Map([...blok.matchAll(/"([a-z_]+)": \("([^"]+)", "(de|het)"\)/g)].map((m) => [m[1], m[2]]));
  assert.equal(python.size, PLUG_APPLIANCES.length, "evenveel apparaten");
  for (const a of PLUG_APPLIANCES) {
    assert.ok(python.has(a.id), `${a.id} staat ook in const.py`);
    if (a.id !== "overig") assert.equal(python.get(a.id), a.label, a.id);
    assert.ok(icons[a.icon], `${a.id} heeft een icoon`);
  }
  assert.ok(PLUG_APPLIANCES.length >= 20, "een hele lijst");
  assert.equal(PLUG_APPLIANCES.at(-1).id, "overig", "Iets anders onderaan");
  const namen = PLUG_APPLIANCES.slice(0, -1).map((a) => a.label);
  assert.deepEqual(namen, [...namen].sort((a, b) => a.localeCompare(b, "nl")), "de rest op naam");
  const eigen = PLUG_APPLIANCES.filter((a) => a.id !== "overig" && a.id !== "vaatwasser").map((a) => a.icon);
  assert.equal(new Set(eigen).size, eigen.length, "geen twee apparaten met hetzelfde icoon");
});

proef("smart plug: de naam en het icoon komen van wat eraan hangt, ook in de tip", async () => {
  const { deviceLabel, deviceLabels, deviceIcon, kindLabel, apparatenZin, canSteer } =
    await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const vriezer = { id: "v", type: "smartplug", appliance: "vriezer", name: "" };
  assert.equal(deviceLabel(vriezer), "Vriezer");
  assert.equal(deviceIcon(vriezer), "vriezer");
  assert.equal(deviceLabel({ ...vriezer, name: "Vriezer garage" }), "Vriezer garage", "een eigen naam wint");
  assert.equal(deviceLabel({ ...vriezer, appliance: "overig" }), "Smart plug", "Iets anders heet Smart plug");
  assert.equal(deviceIcon({ ...vriezer, appliance: "overig" }), "plug");
  assert.equal(deviceLabel({ ...vriezer, appliance: "" }), "Smart plug", "nog niets gekozen");
  assert.equal(deviceIcon({ ...vriezer, appliance: "" }), "plug");
  assert.equal(kindLabel({ type: "laadpaal" }), "Laadpaal", "een ander type blijft zoals het was");
  assert.equal(deviceIcon({ type: "laadpaal" }), "laadpaal");
  assert.deepEqual(deviceLabels([vriezer, { ...vriezer, id: "w" }]), ["Vriezer 1", "Vriezer 2"], "twee vriezers krijgen een nummer");
  // Een smart plug telt niet als stuurbaar, dus de tip mag hem noemen.
  const was = { id: "w", type: "smartplug", appliance: "wasmachine", name: "", controllable: true, entities: { switch: "switch.was" } };
  assert.equal(canSteer(was), false);
  assert.match(apparatenZin([was]), /wasmachine/, "met het woord van wat eraan hangt, klein midden in een zin");
  assert.equal(apparatenZin([{ ...was, controllable: false }]), "", "zonder het vinkje niet");
});

proef("smart plug: de kaart en de pop-up zeggen of de stekker aan staat", () => {
  const plug = { id: "v", type: "smartplug", appliance: "vriezer", entity: "sensor.v_w", entities: { switch: "switch.v" } };
  const rij = (stand) => {
    const staten = { "switch.v": stand === undefined ? undefined : { state: stand, attributes: {} },
                     "sensor.v_w": { state: "85", attributes: { unit_of_measurement: "W" } } };
    const r = new LiveSource().sample({ get: (id) => staten[id] }, { sources: {}, devices: [plug] });
    return r.devices[0].details.find((d) => d.label === "Stekker")?.text;
  };
  assert.equal(rij("on"), "Aan");
  assert.equal(rij("off"), "Uit");
  assert.equal(rij("unavailable"), "—");
  const zonder = new LiveSource().sample({ get: () => undefined }, { sources: {}, devices: [{ ...plug, entities: {} }] });
  assert.equal(zonder.devices[0].details.length, 0, "zonder schakelaar geen regel");
});

proef("smart plug in Apparaten: eerst wat eraan hangt, dan schakelaar, vermogen, teller en altijd aan", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  const plug = { id: "v", type: "smartplug", appliance: "", name: "", entity: "", entities: {}, controllable: false };
  el.draft_ = { devices: [plug] };
  let html = el.brandHtml_(plug, 0);
  assert.ok(html.includes('data-field="appliance"') && html.includes("Kies wat eraan hangt"), "eerst de keuze");
  assert.ok(html.includes('<option value="vriezer">Vriezer</option>') && html.includes('<option value="overig">Iets anders</option>'));
  assert.ok(!html.includes("data-power") && !html.includes("always_on"), "verder nog niets");
  assert.equal(el.controlHtml_(plug, 0), "", "en geen vinkje zolang er niets gekozen is");
  assert.deepEqual(el.summary_(plug), { text: "nog niet gekozen wat eraan hangt", warn: true });

  plug.appliance = "vriezer";
  html = el.brandHtml_(plug, 0);
  const plek = (stuk) => html.indexOf(stuk);
  assert.ok(plek('data-field="appliance"') < plek('data-entity-key="switch"'), "apparaat, dan schakelaar");
  assert.ok(plek('data-entity-key="switch"') < plek("data-power"), "schakelaar, dan vermogen");
  assert.ok(plek("data-power") < plek("data-energy"), "vermogen, dan energieteller");
  assert.ok(plek("data-energy") < plek('data-field="always_on"'), "en dan altijd aan");
  assert.ok(html.includes("Dit apparaat moet altijd aan staan"));
  assert.ok(html.includes("na 2 minuten") && html.includes("Meldingen"), "de uitleg zegt wanneer er een bericht komt, en waar");
  assert.ok(/data-plug-missing="0"[^>]*>/.test(html) && /class="notice" hidden data-plug-missing/.test(html),
    "geen waarschuwing zolang altijd aan uit staat");
  assert.ok(el.controlHtml_(plug, 0).includes("De coach mag dit apparaat noemen"), "het vinkje om hem te noemen blijft");
  assert.equal(el.entityField_(plug, "switch")?.values?.on, "Aan", "de kiezer zegt Aan en Uit");

  plug.always_on = true;
  assert.ok(/class="notice" data-plug-missing/.test(el.brandHtml_(plug, 0)), "altijd aan zonder schakelaar: waarschuwing");
  assert.deepEqual(el.summary_(plug), { text: "altijd aan, maar zonder schakelaar", warn: true });
  plug.entities = { switch: "switch.v" };
  plug.entity = "sensor.v_w";
  assert.deepEqual(el.summary_(plug), { text: "sensor.v_w · altijd aan", warn: false });
  plug.name = "Vriezer garage";
  assert.deepEqual(el.summary_(plug), { text: "Vriezer · sensor.v_w · altijd aan", warn: false }, "met een eigen naam het soortwoord ervoor");

  // Een vaatwasser op een stekker: zeggen waar hij moet als de coach hem moet plannen.
  assert.match(el.brandHtml_({ ...plug, appliance: "vaatwasser" }, 0), /voeg hem dan toe als Vaatwasser/);
});

proef("een Miele-apparaat aan een smart plug: het blok Stekker met altijd aan, naast de velden van Miele (v0.177.0)", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  for (const [type, wie] of [["vriezer", "de vriezer"], ["koelkast", "de koelkast"], ["wasmachine", "de wasmachine"],
                             ["droger", "de droger"], ["vaatwasser", "de vaatwasser"]]) {
    const brand = type === "vaatwasser" ? "home_connect" : "miele";
    const device = { id: "m", type, brand, name: "", entity: "", entities: {}, controllable: false };
    el.draft_ = { devices: [device] };
    const html = el.brandHtml_(device, 0);
    assert.ok(html.includes('data-entity-key="switch"') && html.includes('data-field="always_on"'), `${type}: stekker en vinkje`);
    assert.ok(html.includes(`Hangt ${wie} aan een smart plug`), `${type}: de hint noemt ${wie}`);
    if (brand === "miele") assert.ok(html.includes('data-entity-key="door"'), `${type}: de deur van Miele blijft`);
    assert.equal(el.entityField_(device, "switch")?.label, "Smart plug (optioneel)");
  }
  const was = { id: "w", type: "wasmachine", brand: "miele", name: "", entity: "", entities: {}, controllable: false };
  assert.match(el.energyHtml_(was, 0), /<label>Energieteller<\/label>/, "zonder vermogen is de teller nodig");
  assert.match(el.energyHtml_({ ...was, entity: "sensor.stekker_w" }, 0), /Energieteller \(optioneel\)/,
    "met het vermogen van de stekker niet meer");
  const laadpaal = { id: "l", type: "laadpaal", brand: "easee", name: "", entity: "", entities: {} };
  assert.ok(!el.brandHtml_(laadpaal, 0).includes('data-field="always_on"'), "een laadpaal niet");
});

proef("Apparaat staat uit in Meldingen: alleen met iets dat altijd aan moet, en standaard uit", () => {
  const knoop = () => ({ hidden: false, textContent: "", attrs: {}, setAttribute(n, v) { this.attrs[n] = v; },
    getAttribute(n) { return this.attrs[n]; } });
  const knopen = new Map(["#stekker", "#stekker-aan", "#stekker-wie"].map((k) => [k, knoop()]));
  const el = Object.create(Meldingen.prototype);
  el.$ = (kiezer) => knopen.get(kiezer) ?? null;
  const vriezer = { id: "v", type: "smartplug", appliance: "vriezer", always_on: true };
  el.settings_ = { devices: [{ ...vriezer, always_on: false }], notifications: {} };
  el.paintStekker_();
  assert.equal(knopen.get("#stekker").hidden, true, "zonder altijd aan geen blok");
  el.settings_ = { devices: [vriezer, { id: "a", type: "smartplug", appliance: "aquarium", always_on: true }], notifications: {} };
  el.paintStekker_();
  assert.equal(knopen.get("#stekker").hidden, false);
  assert.equal(knopen.get("#stekker-aan").attrs["aria-checked"], "false", "standaard uit");
  assert.match(knopen.get("#stekker-wie").textContent, /^Geldt voor Vriezer en Aquarium\./);
  el.settings_.notifications = { always_on_alert: { enabled: true } };
  el.paintStekker_();
  assert.equal(knopen.get("#stekker-aan").attrs["aria-checked"], "true");
  const html = Object.create(Meldingen.prototype).render();
  assert.ok(html.includes('id="stekker" hidden') && html.includes("Apparaat staat uit"), "het blok staat in Meldingen");
});

// De eigenaar op 15-10-2026: "bij het apparaat vaatwasser ook de optie kunnen aanzetten dat
// hij nooit uit mag sommige vaatwassers hangen namelijk ook aan een smart plug om alles te meten."
proef("vaatwasser: een eigen stekker en altijd aan, zodra het merk gekozen is (v0.122.0)", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  const vw = { id: "vw", type: "vaatwasser", brand: "", name: "", entity: "sensor.vw_w", entities: {}, controllable: true, programs: [] };
  el.draft_ = { devices: [vw] };
  assert.ok(!el.brandHtml_(vw, 0).includes("Smart plug (optioneel)"), "zonder merk nog niet");
  for (const merk of ["overig", "home_connect"]) {
    vw.brand = merk;
    const html = el.brandHtml_(vw, 0);
    assert.ok(html.includes("Smart plug (optioneel)") && html.includes('data-entity-key="switch"'), `bij ${merk} het veld`);
    assert.ok(html.includes("Dit apparaat moet altijd aan staan"), `bij ${merk} het vinkje`);
  }
  assert.equal(el.entityField_(vw, "switch")?.values?.off, "Uit", "de kiezer zegt Aan en Uit");
  vw.brand = "overig";
  vw.always_on = true;
  assert.equal(el.plugMissing_(vw), true, "altijd aan zonder stekker: waarschuwing");
  vw.entities = { switch: "switch.vw_stekker" };
  assert.equal(el.plugMissing_(vw), false);
  assert.match(el.summary_(vw).text, / · altijd aan$/);
  // Een laadpaal heeft het niet.
  assert.ok(!el.brandHtml_({ id: "p", type: "laadpaal", brand: "easee", entities: {} }, 0).includes("altijd aan staan"));

  const staten = { "switch.vw_stekker": { state: "off", attributes: {} } };
  const r = new LiveSource().sample({ get: (id) => staten[id] }, { sources: {}, devices: [vw] });
  assert.equal(r.devices[0].details.find((d) => d.label === "Stekker")?.text, "Uit", "de kaart zegt het ook bij een vaatwasser");

  const knoop = () => ({ hidden: false, textContent: "", attrs: {}, setAttribute(n, v) { this.attrs[n] = v; } });
  const knopen = new Map(["#stekker", "#stekker-aan", "#stekker-wie"].map((k) => [k, knoop()]));
  const m = Object.create(Meldingen.prototype);
  m.$ = (kiezer) => knopen.get(kiezer) ?? null;
  m.settings_ = { devices: [vw], notifications: {} };
  m.paintStekker_();
  assert.equal(knopen.get("#stekker").hidden, false, "Apparaat staat uit staat er ook voor alleen een vaatwasser");
  assert.match(knopen.get("#stekker-wie").textContent, /^Geldt voor Vaatwasser\./);
});

// --- zelfvoorzienend: waar de stroom in de batterij vandaan kwam (v0.144.0) -----------
//
// De eigenaar op 22-10-2026: "Als mijn accu is geladen met netstroom, kan dat nooit
// resultaat hebben in mijn zelfvoorzienendheid. Zelfvoorzienend kan alleen maar door
// gebruikte stroom afkomstig van de zon die ik direct verbruik, óf eerst in de accu is
// opgeslagen." En: "ik heb ook andere klanten", dus elke vorm van installatie.

/**
 * Een nagemaakt huis voor `laadHerkomst_` en `buckets_`: per uur (tijd van het huis) zon,
 * afname, teruglevering en per batterij wat erin en eruit ging en de laagste accustand.
 * Antwoordt op de recorder zoals Home Assistant: per uur, per dag of per maand opgeteld.
 */
async function herkomstHuis({ uren, batterijen, periode = "day", start, zon = true }) {
  const { vanHuis, alsHuis } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const { periodEnd } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const vak = (tijd, korrel) => {
    const d = new Date(tijd);
    if (korrel === "hour") return d.getTime();
    if (korrel === "day") return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return new Date(d.getFullYear(), d.getMonth()).getTime();
  };
  const reeks = (id) => {
    if (id === "sensor.zon") return uren.filter((u) => u.zon !== undefined).map((u) => [u.t, u.zon]);
    if (id === "sensor.af") return uren.map((u) => [u.t, u.af ?? 0]);
    if (id === "sensor.terug") return uren.map((u) => [u.t, u.terug ?? 0]);
    for (const b of batterijen) {
      if (b.entities?.energy_in === id) return uren.filter((u) => u[b.id]).map((u) => [u.t, u[b.id].erin ?? 0]);
      if (b.entities?.energy_out === id) return uren.filter((u) => u[b.id]).map((u) => [u.t, u[b.id].eruit ?? 0]);
      // Een vermogenssensor met een teken: het gemiddelde in watt, laden positief.
      if (b.entity === id) return uren.filter((u) => u[b.id]).map((u) => [u.t, ((u[b.id].erin ?? 0) - (u[b.id].eruit ?? 0)) * 1000]);
      // Losse sensoren voor laden en ontladen, zoals een Growatt die alleen uitgelezen wordt.
      if (b.entities?.charge_power === id) return uren.filter((u) => u[b.id]).map((u) => [u.t, (u[b.id].erin ?? 0) * 1000]);
      if (b.entities?.discharge_power === id) return uren.filter((u) => u[b.id]).map((u) => [u.t, (u[b.id].eruit ?? 0) * 1000]);
      if (b.entities?.soc === id) return uren.filter((u) => u[b.id]?.soc !== undefined).map((u) => [u.t, u[b.id].soc]);
    }
    return [];
  };
  const vragen = [];
  const hass = {
    callWS: async (msg) => {
      vragen.push(msg);
      const van = alsHuis(new Date(msg.start_time)).getTime();
      const tot = alsHuis(new Date(msg.end_time)).getTime();
      const uit = {};
      for (const id of msg.statistic_ids) {
        const per = new Map();
        for (const [t, w] of reeks(id)) {
          if (t < van || t >= tot) continue;
          const k = vak(t, msg.period);
          const soort = msg.types[0];
          const oud = per.get(k);
          per.set(k, soort === "min" ? Math.min(oud ?? Infinity, w) : soort === "mean" ? w : (oud ?? 0) + w);
        }
        uit[id] = [...per].sort((a, b) => a[0] - b[0]).map(([k, w]) => ({ start: vanHuis(new Date(k)).getTime(), [msg.types[0]]: w }));
      }
      return uit;
    },
  };
  const el = Object.create(Historie.prototype);
  el.hass_ = hass;
  el.period_ = periode;
  el.periodeStart_ = () => start;
  el.settings_ = { devices: batterijen, battery_state: [] };
  const roles = { solar: zon ? ["sensor.zon"] : [], import: ["sensor.af"], export: ["sensor.terug"], gas: [], water: [] };
  const { fetchPeriod, fetchBattery, combine } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const ids = [...roles.solar, ...roles.import, ...roles.export];
  const [series, accu, ruw] = await Promise.all([
    fetchPeriod(hass, ids, periode, start),
    fetchBattery(hass, batterijen, periode, start),
    el.laadHerkomst_(roles, batterijen, start),
  ]);
  el.accu_ = accu;
  const herk = ruw ? el.rekenHerkomst_(ruw) : null;
  el.herkomst_ = herk;
  el.rows_ = { solar: combine(series, roles.solar), import: combine(series, roles.import), export: combine(series, roles.export), gas: [], water: [] };
  const rows = el.buckets_();
  const som = (key) => rows.reduce((t, r) => t + (r[key] ?? 0), 0);
  const used = som("used");
  return {
    el, rows, herk, vragen, eind: periodEnd(periode, start),
    totaal: {
      solar: zon ? som("solar") : null,
      used,
      zonZelf: som("zonZelf"),
      eigen: som("ownUse"),
      zelfvoorzienend: used > 0 ? Math.max(0, (1 - som("fromGrid") / used) * 100) : null,
    },
  };
}

const ACCU_TELLER = { id: "a", type: "thuisbatterij", entities: { energy_in: "sensor.a_in", energy_out: "sensor.a_uit", soc: "sensor.a_soc" }, battery: { capacity_kwh: 10 } };
const ACCU_GROWATT = { id: "g", type: "thuisbatterij", entities: { charge_power: "sensor.g_in_w", discharge_power: "sensor.g_uit_w", soc: "sensor.g_soc" }, battery: { capacity_kwh: 5 } };
const ACCU_TEKEN = { id: "s", type: "thuisbatterij", entity: "sensor.s_w", entities: {}, battery: { capacity_kwh: 8 } };
const H = (d, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime();
const rond = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;

proef("zelfvoorzienend: 's nachts van het net geladen en 's ochtends ontladen is 0 %, en teruglevering uit de batterij is geen opwek (v0.144.0)", async () => {
  // De schermafdruk van 22-10-2026, 08:45: 10,3 van het net, 9,1 geladen tussen 03 en
  // 05, 174 Wh ontladen, 4 Wh naar het net, geen zon. Stond er 12 % en Opgewekt 4 Wh.
  const dag = new Date(2026, 9, 22);
  const uren = [];
  for (let h = 0; h < 9; h += 1) {
    const u = { t: H(dag, h), zon: 0, af: 0.15, terug: 0 };
    if (h === 3 || h === 4) Object.assign(u, { af: 4.55 + 0.15, a: { erin: 4.55, eruit: 0, soc: 50 } });
    else if (h >= 5) Object.assign(u, { af: 0.25, a: { erin: 0, eruit: 0.0435 + (h === 8 ? 0.004 : 0), soc: 90 } });
    else u.a = { erin: 0, eruit: 0, soc: 50 };
    if (h === 8) u.terug = 0.004;
    uren.push(u);
  }
  const { totaal, rows } = await herkomstHuis({ uren, batterijen: [ACCU_TELLER], start: dag });
  assert.equal(rond(totaal.zelfvoorzienend, 6), 0, JSON.stringify(totaal));
  assert.equal(rond(totaal.solar), 0, "geen zon, geen opwek");
  assert.equal(rond(totaal.zonZelf), 0);
  assert.ok(Math.abs(totaal.used - (9 * 0.15 + 4 * 0.1 + 0.174)) < 1e-6, `verbruikt ${totaal.used}`);
  const { stapel } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  for (const r of rows) assert.equal(rond(stapel(r).boven[1][1], 6), 0, "uit de batterij staat bij van het net");
  // Het rapport en het aanwijzen per vak rekenen met dezelfde velden.
  const bron = Historie.toString();
  assert.ok(bron.includes("kwh(row.solar), kwh(row.used), kwh(row.zonZelf)"));
  assert.ok(bron.includes('(sum("zonZelf") / totals.solar)') && bron.includes('kwh(som("zonZelf"))'));
  assert.ok(bron.includes("solar: hasSolar ? row.solar : null,") && bron.includes("(row.zonZelf / row.solar)"));
  assert.ok(bron.includes('solar: hasSolar ? sum("solar") : null'));
});

proef("zelfvoorzienend: zon in de batterij die 's avonds ontladen wordt telt mee, half zon is half (v0.144.0)", async () => {
  const dag = new Date(2026, 9, 20);
  const uren = [];
  for (let h = 0; h < 24; h += 1) {
    const u = { t: H(dag, h), zon: 0, af: 0, terug: 0, a: { erin: 0, eruit: 0, soc: 40 } };
    // Middag: 3 zon, 0,5 naar het huis, 2 de batterij in, 0,5 naar het net.
    if (h >= 11 && h < 14) Object.assign(u, { zon: 3, terug: 0.5, a: { erin: 2, eruit: 0, soc: 60 } });
    // Avond: 1 per uur uit de batterij naar het huis.
    if (h >= 18 && h < 24) Object.assign(u, { a: { erin: 0, eruit: 1, soc: 40 } });
    uren.push(u);
  }
  const { totaal, rows } = await herkomstHuis({ uren, batterijen: [ACCU_TELLER], start: dag });
  // Verbruikt: 3 × 0,5 overdag plus 6 uit de batterij. Alles is zon.
  assert.ok(Math.abs(totaal.used - 7.5) < 1e-9, `${totaal.used}`);
  assert.equal(rond(totaal.zelfvoorzienend), 100);
  assert.equal(rond(totaal.solar), 9);
  assert.equal(rond(totaal.zonZelf), 7.5, "wat de batterij in ging is zon zelf gebruikt");
  assert.equal(rond(rows[18].accuEigen), 1, "in de grafiek staat het als uit de batterij");

  // Dezelfde batterij, maar 's nachts eerst 6 van het net erin: half zon, half net.
  const gemengd = uren.map((u) => ({ ...u, a: { ...u.a } }));
  gemengd[2] = { ...gemengd[2], af: 6, a: { erin: 6, eruit: 0, soc: 60 } };
  const twee = await herkomstHuis({ uren: gemengd, batterijen: [ACCU_TELLER], start: dag });
  // 6 net en 6 zon, 6 eruit: 3 zon. Eigen is 1,5 direct plus 3.
  assert.ok(Math.abs(twee.totaal.eigen - 4.5) < 1e-6, `${twee.totaal.eigen}`);
});

proef("zelfvoorzienend: wat de vorige dag van het net in de batterij ging telt de volgende dag als net, ook over een week (v0.144.0)", async () => {
  const zondag = new Date(2026, 9, 18);
  const maandag = new Date(2026, 9, 19);
  const uren = [];
  // Zondagnacht 22-24: 8 van het net erin.
  for (const h of [22, 23]) uren.push({ t: H(zondag, h), af: 4, a: { erin: 4, eruit: 0, soc: 50 } });
  // Maandag: geen zon, 's ochtends 0,5 per uur uit de batterij.
  for (let h = 6; h < 12; h += 1) uren.push({ t: H(maandag, h), af: 0, a: { erin: 0, eruit: 0.5, soc: 80 } });
  const dag = await herkomstHuis({ uren, batterijen: [ACCU_TELLER], start: maandag });
  assert.equal(rond(dag.totaal.zelfvoorzienend, 6), 0, "de dag zelf");
  // De week die op maandag begint, en de maand: zelfde antwoord.
  const week = await herkomstHuis({ uren, batterijen: [ACCU_TELLER], start: maandag, periode: "week" });
  assert.equal(rond(week.totaal.zelfvoorzienend, 6), 0, "de week");
  assert.equal(week.rows.length, 1, "één vak van een dag");
  // Om de aanloop: de recorder wordt per uur gevraagd vanaf twee dagen eerder.
  const perUur = dag.vragen.filter((v) => v.period === "hour" && v.types[0] === "change");
  assert.ok(perUur.some((v) => v.statistic_ids.includes("sensor.af") && new Date(v.start_time) <= new Date(maandag.getTime() - 47 * 3600000)), "aanloop");
  // Zonder aanloop zou het 100 % zijn geweest (zo stond het voor v0.144.0).
  const { huisMetAccu } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const oud = huisMetAccu(0, 0, { battery: -3, voor: 0 });
  assert.equal(oud.ownUse, 3);
});

proef("zelfvoorzienend: handelen, een lege batterij, gaten, en de capaciteit (v0.144.0)", async () => {
  const { herkomst } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const u = (start, x) => ({ start, ...x });
  // Handelen: 's nachts 5 van het net erin, om 19:00 4 eruit naar het net en 0,5 naar
  // het huis. Teruglevering zonder zon is geen zon naar het net, en niets is eigen.
  let r = herkomst([u(1, { bought: 5, erin: 5 }), u(19, { sold: 4, eruit: 4.5 })]);
  assert.deepEqual(r.get(19), { opwek: 0, zonHuis: 0, accuZon: 0, zonNet: 0, zonAccuNet: 0 });
  // Meer terug dan zon en batterij samen: de opwekmeter miste iets (een omvormer die er
  // later bij kwam). Dat deel is zon, zoals Opgewekt het zonder batterij ook telt.
  r = herkomst([u(1, { solar: 0, sold: 3, bought: 1, eruit: 0.5 })]);
  assert.equal(rond(r.get(1).opwek), 2.5);
  assert.equal(rond(r.get(1).zonNet), 2.5);
  // Meldde de opwekmeter dat uur wel iets, dan is het verschil ruis en geen opwek (v0.144.2).
  r = herkomst([u(1, { solar: 1, sold: 1.2, bought: 0.3, eruit: 0.1, zonGemeten: true })]);
  assert.equal(rond(r.get(1).opwek), 1);
  assert.equal(rond(r.get(1).zonNet), 1);
  // Zon in de batterij, verkocht om 20:00: geen zon naar het net dat uur (er is geen zon).
  r = herkomst([u(12, { solar: 4, erin: 4 }), u(20, { sold: 3, eruit: 3.5 })]);
  assert.equal(r.get(20).zonNet, 0);
  assert.equal(rond(r.get(20).accuZon), 0.5, "wat het huis kreeg was zon");
  assert.equal(rond(r.get(20).zonAccuNet), 3, "en wat naar het net ging ook: dat is niet zelf gebruikt");
  // Leeg: eerst 5 net erin, dan leeg (alles eruit), daarna zon erin en eruit: dat is zon.
  r = herkomst([
    u(1, { bought: 5, erin: 5 }),
    u(2, { eruit: 4 }),
    u(3, { leeg: true }),
    u(12, { solar: 2, erin: 2 }),
    u(20, { eruit: 2 }),
  ]);
  assert.equal(rond(r.get(20).accuZon), 2, "na leeg alleen de zon");
  // Zonder de lege batterij zou er 1 kWh net blijven hangen: 2 van 3 is zon.
  r = herkomst([u(1, { bought: 5, erin: 5 }), u(2, { eruit: 4 }), u(12, { solar: 2, erin: 2 }), u(20, { eruit: 2 })]);
  assert.equal(rond(r.get(20).accuZon), rond(4 / 3));
  // Een gat: uren zonder gegevens houden de inhoud zoals hij was.
  r = herkomst([u(12, { solar: 3, erin: 3 }), u(40, { eruit: 1 })]);
  assert.equal(rond(r.get(40).accuZon), 1);
  // Eruit zonder dat er iets bekend in zat telt als net.
  r = herkomst([u(5, { eruit: 1 })]);
  assert.equal(r.get(5).accuZon, 0);
  // De capaciteit: het verlies valt naar verhouding weg, de verhouding blijft.
  r = herkomst([u(1, { bought: 10, erin: 10 }), u(12, { solar: 10, erin: 10 }), u(20, { eruit: 4 })], { capaciteit: 10 });
  assert.equal(rond(r.get(20).accuZon), 2, "half zon, half net");
});

proef("zelfvoorzienend: de batterij laadt eerst uit zon, eigen is per uur nooit meer dan voor v0.144.0, en handelen is geen zon zelf gebruikt (v0.144.1)", async () => {
  const { herkomst, huisMetAccu } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  // Een klantwoning op 22-10-2026 om 11:00: zon 6,0, af 0,5, terug 0,1, de batterij in 1,6.
  // De batterij laadt uit zon, het huis kreeg het netdeel; zoals het energiedashboard.
  const r = herkomst([{ start: 11, solar: 6, bought: 0.5, sold: 0.1, erin: 1.6 }]).get(11);
  assert.equal(rond(r.zonHuis), 4.3);
  const oud = huisMetAccu(6 - 0.1, 0.5, { battery: 1.6, voor: 0 });
  assert.equal(rond(r.zonHuis + r.accuZon), rond(oud.ownUse));
  // Willekeurige dagen zonder teruglevering uit de batterij: per uur nooit meer eigen
  // dan zoals Historie het voor v0.144.0 telde (`huisMetAccu` zonder herkomst).
  let zaad = 7;
  const kans = () => ((zaad = (zaad * 16807) % 2147483647) / 2147483647);
  for (let dag = 0; dag < 50; dag += 1) {
    const uren = [];
    for (let h = 0; h < 48; h += 1) {
      const solar = h % 24 >= 8 && h % 24 < 18 ? kans() * 5 : 0;
      const huis = 0.2 + kans() * 2;
      const erin = kans() < 0.4 ? kans() * 3 : 0;
      const eruit = erin === 0 && kans() < 0.5 ? kans() * 2 : 0;
      const netto = huis + erin - eruit - solar;
      uren.push({ start: h, solar, erin, eruit, bought: Math.max(0, netto), sold: Math.max(0, -netto) });
    }
    const herk = herkomst(uren, { capaciteit: 10 });
    for (const x of uren) {
      const oudUur = huisMetAccu(Math.max(0, x.solar - x.sold), x.bought, { battery: x.erin - x.eruit, voor: 0 });
      const nu = huisMetAccu(x.solar - x.sold, x.bought, { battery: x.erin - x.eruit, voor: 0 }, herk.get(x.start));
      assert.ok(nu.ownUse <= oudUur.ownUse + 1e-9, `dag ${dag} uur ${x.start}: ${nu.ownUse} > ${oudUur.ownUse}`);
    }
  }
  // Handelen: zon die de batterij in ging en 's avonds naar het net, is niet zelf gebruikt.
  const dag = new Date(2026, 9, 20);
  const uren = [];
  for (let h = 0; h < 24; h += 1) {
    const x = { t: H(dag, h), zon: 0, af: 0.2, terug: 0, a: { erin: 0, eruit: 0, soc: 50 } };
    if (h >= 11 && h < 13) Object.assign(x, { zon: 3, af: 0, a: { erin: 2.8, eruit: 0, soc: 70 } });
    if (h === 20) Object.assign(x, { af: 0, terug: 4, a: { erin: 0, eruit: 4.2, soc: 30 } });
    uren.push(x);
  }
  const { totaal } = await herkomstHuis({ uren, batterijen: [ACCU_TELLER], start: dag });
  // 6 opgewekt: 0,4 meteen het huis in, 5,6 de batterij in; daarvan 0,2 naar het huis en 4 naar het net.
  assert.equal(rond(totaal.solar), 6);
  // Sinds v0.147.0 alleen wat je huis in ging: 0,4 meteen en 0,2 uit de batterij. De 4 die
  // terugging en de 1,4 die er nog in zit tellen niet.
  assert.equal(rond(totaal.zonZelf), 0.6, "0,4 meteen en 0,2 via de batterij");
});

proef("zelfvoorzienend: twee batterijen, een zonder tellers en een met, en de lege batterij uit de accustand (v0.144.0)", async () => {
  const dag = new Date(2026, 9, 21);
  const uren = [];
  for (let h = 0; h < 24; h += 1) {
    const x = { t: H(dag, h), zon: 0, af: 0.1, terug: 0, a: { erin: 0, eruit: 0, soc: 50 }, s: { erin: 0, eruit: 0 } };
    // 's Nachts laadt de batterij met tellers van het net, die met een vermogenssensor (alleen uitlezen) niet.
    if (h === 2) Object.assign(x, { af: 4.1, a: { erin: 4, eruit: 0, soc: 90 } });
    // De ochtend: de batterij met tellers gaat leeg tot de bodem van 10 %.
    if (h >= 6 && h < 10) Object.assign(x, { af: 0, a: { erin: 0, eruit: 1, soc: h === 9 ? 10 : 50 } });
    // Middag: zon in de batterij met een vermogenssensor.
    if (h >= 12 && h < 14) Object.assign(x, { zon: 2, s: { erin: 1.9, eruit: 0 } });
    // Avond: die geeft het weer af.
    if (h >= 19 && h < 21) Object.assign(x, { af: 0, s: { erin: 0, eruit: 1.9 } });
    uren.push(x);
  }
  const { totaal } = await herkomstHuis({ uren, batterijen: [ACCU_TELLER, ACCU_TEKEN], start: dag });
  // Zon direct: 2 × 0,1. Uit de batterijen naar het huis: 4 (net, 's ochtends) en 3,8 's avonds.
  // Zonder accustand voor de tweede batterij weet de coach niet wanneer alles leeg was, dus
  // zijn de 3,8 kWh van de avond een mengsel: 3,8 zon bij 0 net over (de ochtend nam de 4 net).
  assert.ok(Math.abs(totaal.eigen - (0.2 + 3.8)) < 1e-6, `${totaal.eigen}`);
  assert.ok(Math.abs(totaal.used - 9.8) < 1e-6, `${totaal.used}`);
  // Een Growatt met losse sensoren voor laden en ontladen, zonder teller van het net
  // naar de batterij: zelfde uitkomst als met tellers.
  const growatt = uren.map((x) => ({ ...x, g: x.a, a: undefined }));
  const g = await herkomstHuis({ uren: growatt, batterijen: [ACCU_GROWATT, ACCU_TEKEN], start: dag });
  assert.ok(Math.abs(g.totaal.eigen - totaal.eigen) < 1e-6, `${g.totaal.eigen}`);
  // De lege batterij uit de accustand: 5 van het net erin, 4 eruit en dan op de bodem
  // (het verlies), daarna 2 zon erin en eruit. Dat is helemaal zon, niet 2 van 3.
  const leeg = [];
  for (let h = 0; h < 24; h += 1) {
    const x = { t: H(dag, h), af: 0, a: { erin: 0, eruit: 0, soc: 60 } };
    if (h === 2) Object.assign(x, { af: 5, a: { erin: 5, eruit: 0, soc: 90 } });
    if (h >= 6 && h < 10) x.a = { erin: 0, eruit: 1, soc: h === 9 ? 10 : 50 };
    if (h === 10) x.a = { erin: 0, eruit: 0, soc: 10 };
    if (h === 12) Object.assign(x, { zon: 2, a: { erin: 2, eruit: 0, soc: 40 } });
    if (h === 20) x.a = { erin: 0, eruit: 2, soc: 20 };
    leeg.push(x);
  }
  const l = await herkomstHuis({ uren: leeg, batterijen: [ACCU_TELLER], start: dag });
  assert.equal(rond(l.herk.get(H(dag, 20)).accuZon), 2, "na de bodem alleen de zon");
  // Komt de batterij niet laag (nooit onder een kwart), dan is hij nooit leeg geweest.
  const hoog = leeg.map((x) => ({ ...x, a: { ...x.a, soc: Math.max(40, x.a.soc) } }));
  const h2 = await herkomstHuis({ uren: hoog, batterijen: [ACCU_TELLER], start: dag });
  assert.equal(rond(h2.herk.get(H(dag, 20)).accuZon), rond(4 / 3));
  const el = Object.create(Historie.prototype);
  assert.equal(await el.laadHerkomst_({ solar: [], import: [], export: [] }, [], dag), null, "zonder batterij geen herkomst");
});

proef("zelfvoorzienend: zonder batterij verandert er niets, en zonder zon staat er geen opwek (v0.144.0)", async () => {
  const dag = new Date(2026, 9, 21);
  const uren = [];
  for (let h = 0; h < 24; h += 1) uren.push({ t: H(dag, h), zon: h >= 10 && h < 16 ? 2 : 0, af: h >= 10 && h < 16 ? 0 : 0.4, terug: h >= 10 && h < 16 ? 1.5 : 0 });
  const zonder = await herkomstHuis({ uren, batterijen: [], start: dag });
  assert.equal(zonder.herk, null);
  // Zoals voor v0.144.0: eigen is zon min teruggeleverd, per vak.
  assert.equal(rond(zonder.totaal.eigen), 3);
  assert.equal(rond(zonder.totaal.solar), 12);
  assert.equal(rond(zonder.totaal.zelfvoorzienend, 2), rond((3 / (3 + 18 * 0.4)) * 100, 2));
  for (const r of zonder.rows) assert.equal(r.accuEigen, undefined);
  for (const r of zonder.rows) assert.equal(r.solar, r.own + r.sold, "Opgewekt zoals voor v0.144.0");
  const zonderMeter = await herkomstHuis({ uren: uren.map((x) => ({ ...x, zon: 0 })), batterijen: [], start: dag });
  assert.equal(rond(zonderMeter.totaal.solar), 9, "geen opwekmeter: wat terugging blijft opwek, zoals altijd");
  // Week, maand en jaar zonder batterij: dezelfde som per vak.
  for (const periode of ["week", "month", "year"]) {
    const p = await herkomstHuis({ uren, batterijen: [], start: dag, periode });
    assert.equal(rond(p.totaal.eigen), 3, periode);
  }
  // Geen zonnepanelen, wel een batterij die van het net laadt: nul procent, geen opwek.
  const netAccu = [];
  for (let h = 0; h < 24; h += 1) netAccu.push({ t: H(dag, h), af: h < 4 ? 2.5 : 0.1, a: { erin: h < 4 ? 2 : 0, eruit: h >= 17 && h < 21 ? 1 : 0, soc: 50 } });
  const geenZon = await herkomstHuis({ uren: netAccu, batterijen: [ACCU_TELLER], start: dag, zon: false });
  assert.equal(geenZon.totaal.solar, null);
  // Een opwekmeter die er pas later bij kwam: in de uren zonder meting is wat terugging
  // (en niet uit de batterij kwam) zon; in de uren met meting telt alleen de meter.
  const later = [];
  for (let h = 0; h < 24; h += 1) {
    const x = { t: H(dag, h), af: 0.2, a: { erin: 0, eruit: 0, soc: 50 } };
    if (h >= 10 && h < 12) Object.assign(x, { terug: 1 });
    if (h >= 13 && h < 15) Object.assign(x, { zon: 1, terug: 1.05, af: 0.25 });
    later.push(x);
  }
  for (const x of later) if (x.t < H(dag, 13)) delete x.zon;
  const l = await herkomstHuis({ uren: later, batterijen: [ACCU_TELLER], start: dag });
  assert.equal(rond(l.totaal.solar), 4, "2 zonder meter uit wat terugging, 2 van de meter");
  assert.equal(rond(geenZon.totaal.eigen, 6), 0);
});

proef("bespaard: directe zon, opgeslagen zon en de coach, met de voorbeelden van 22-10-2026 (v0.147.0)", async () => {
  const { herkomst } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const som = (r, sleutel) => [...r.values()].reduce((t, u) => t + (u[sleutel] ?? 0), 0);
  // Vast contract met salderen: zon erin om 13:00 en eruit om 20:00 tegen dezelfde prijs.
  // De bewoner: "Dus de besparing bij vast is op dat moment nog €0."
  const vast = () => ({ koop: 0.3, terug: 0.3 });
  let r = herkomst([{ start: 13, solar: 3, erin: 2, sold: 0 }, { start: 20, eruit: 2 }], { prijs: vast });
  assert.ok(Math.abs(som(r, "zonEuro") - 1 * 0.3) < 1e-9, "1 kWh meteen het huis in: de inkoopprijs");
  assert.ok(Math.abs(som(r, "accuEuro")) < 1e-9, `opgeslagen zon bij vast: ${som(r, "accuEuro")}`);
  // Dynamisch: om 13:00 levert terugleveren 0,20 op, 's avonds kost afnemen 0,40.
  // "Besparing bij dynamisch is op dat moment 0,20."
  const dyn = (start) => (start === 13 ? { koop: 0.22, terug: 0.2 } : { koop: 0.4, terug: 0.38 });
  r = herkomst([{ start: 13, solar: 2, erin: 2 }, { start: 20, eruit: 2 }], { prijs: dyn });
  assert.ok(Math.abs(som(r, "accuEuro") - 2 * 0.2) < 1e-9, `${som(r, "accuEuro")}`);
  // Netstroom: "Inkopen op €0,10, en gebruiken op €0,30 levert een besparing op van €0,20!"
  const net = (start) => (start === 3 ? { koop: 0.1, terug: 0.08 } : { koop: 0.3, terug: 0.28 });
  r = herkomst([{ start: 3, bought: 1, erin: 1 }, { start: 19, eruit: 1 }], { prijs: net });
  assert.ok(Math.abs(som(r, "handelEuro") - 0.2) < 1e-9, `${som(r, "handelEuro")}`);
  assert.ok(Math.abs(som(r, "accuEuro")) < 1e-9, "netstroom is geen opgeslagen zon");
  // Met het verlies: wat eruit komt kostte meer om erin te krijgen (80%: 1 kWh eruit kostte 1,25 erin).
  r = herkomst([{ start: 3, bought: 2, erin: 2 }, { start: 19, eruit: 1 }], { prijs: net, rte: 0.8 });
  assert.ok(Math.abs(som(r, "handelEuro") - (0.3 - 1.25 * 0.1)) < 1e-9, `${som(r, "handelEuro")}`);
  // Verkopen uit de batterij: wat het opbracht min wat die stroom kostte.
  r = herkomst([{ start: 3, bought: 1, erin: 1 }, { start: 19, eruit: 1, sold: 1 }], { prijs: net });
  assert.ok(Math.abs(som(r, "handelEuro") - (0.28 - 0.1)) < 1e-9, `${som(r, "handelEuro")}`);
  // Zonder prijzen geen euro's, en de kWh blijven gelijk.
  r = herkomst([{ start: 13, solar: 2, erin: 2 }, { start: 20, eruit: 2 }]);
  assert.equal(r.get(20).accuEuro, undefined);
  assert.equal(r.get(20).accuZon, 2);
  // Op het scherm: de namen van de bewoner, en kosten per periode.
  const el = Object.create(Historie.prototype);
  el.meters_ = () => ({ solar: ["sensor.zon"] });
  const delen = el.geldDelen_({ metAccu: true, metCoach: false, accuGestuurd: true, delen: { zon: 1, accu: 0.2, coach: 0.3, accuNet: 0 } });
  assert.deepEqual(delen.map((d) => d.naam), ["Direct verbruikte zonnestroom", "Opgeslagen zonnestroom, later verbruikt", "Door de coach"]);
  // Een batterij die de coach niet stuurt (v0.154.0): geen "Door de coach", en goedkoop laden
  // alleen als er iets was.
  const zelf = (accuNet) => el.geldDelen_({ metAccu: true, metCoach: false, accuGestuurd: false, delen: { zon: 1, accu: 0.2, coach: 0, accuNet } })
    .map((d) => d.naam);
  assert.deepEqual(zelf(0), ["Direct verbruikte zonnestroom", "Opgeslagen zonnestroom, later verbruikt"]);
  assert.deepEqual(zelf(-0.02), ["Direct verbruikte zonnestroom", "Opgeslagen zonnestroom, later verbruikt", "Goedkoop geladen, later verbruikt"]);
  el.period_ = "day"; el.offset_ = 0;
  assert.equal(el.kostenNaam_(false), "Kosten vandaag");
  assert.equal(el.kostenNaam_(true), "Opbrengst vandaag");
  el.period_ = "year"; el.offset_ = 1;
  assert.equal(el.kostenNaam_(false), "Kosten dit jaar");
  assert.ok(!Historie.toString().includes('t("Verdiend")'), "Verdiend staat nergens meer op het scherm");
});

proef("goedkoop laden is van de coach alleen als hij de batterij stuurt (v0.154.0)", () => {
  // Een klantwoning op 23-10-2026: "Door de coach − € 0,02" bij een batterij die de coach niet
  // stuurde. Een laadtest laadde en ontlaadde in de goedkope uren, en dat kost alleen het verlies.
  const rij = { start: new Date(2026, 9, 23, 0), own: 0, bought: 1, sold: 0, zonEuro: 0, accuEuro: 0, handelEuro: -0.02 };
  const prijs = () => ({ koop: 0.166, terug: null });
  const stuurt = geld.balans({ rijen: [rij], prijs });
  assert.equal(stuurt.delen.coach, -0.02, "stuurt hij haar, dan is het van de coach");
  assert.equal(stuurt.delen.accuNet, 0);
  const niet = geld.balans({ rijen: [rij], prijs, handelCoach: false });
  assert.equal(niet.delen.coach, 0, "stuurt hij haar niet, dan niet");
  assert.equal(niet.delen.accuNet, -0.02, "maar van de batterij zelf");
  assert.ok(Math.abs(niet.bespaard - stuurt.bespaard) < 1e-9, "bespaard blijft gelijk");
});

proef("opgeslagen zon nooit onder nul, onbekende teruglevering is nul, en een tekort met het minteken vooraan (v0.147.1)", async () => {
  const { herkomst } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const { geldBedrag } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  // Thuis op 22-10-2026: vast met salderen, 91% rendement: opslaan kostte het verlies (−€ 0,05).
  const b = geld.balans({ rijen: [{ start: new Date(2026, 9, 22, 20), own: 0, bought: 0, sold: 0, zonEuro: 1.24, accuEuro: -0.05, handelEuro: 0 }],
    prijs: () => ({ koop: 0.3, terug: 0.3 }) });
  assert.equal(b.delen.accu, 0, "op nul");
  assert.ok(Math.abs(b.bespaard - 1.24) < 1e-9);
  // Een woning met twee tijdvakken en geen terugleverprijs. Zon erin overdag (vol tarief), eruit
  // 's nachts (goedkoop): telt nu tegen nul, dus de hele prijs van 's nachts is bespaard.
  const pt = (start) => (start === 13 ? { koop: 0.22, terug: null } : { koop: 0.12, terug: null });
  const r = herkomst([{ start: 13, solar: 2, erin: 2 }, { start: 23, eruit: 2 }], { prijs: pt });
  assert.ok(Math.abs(r.get(23).accuEuro - 2 * 0.12) < 1e-9, `${r.get(23).accuEuro}`);
  // De opmaak.
  assert.equal(geldBedrag(-0.05), "− € 0,05");
  assert.equal(geldBedrag(-0.001), "€ 0,00", "geen min-nul");
  assert.equal(geldBedrag(1.24), "€ 1,24");
  // De uitleg in Portugal noemt geen tarief van nu.
  assert.ok(Historie.toString().includes('t("Gerekend met de tijdvakken van je contract.")'));
});

proef("de afschrijving in Instellen van de batterij: per kWh, of met de hulp uit aanschafprijs en laadcycli (v0.146.0)", async () => {
  const vv = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const html = vv.voorkeurHtml({ type: "thuisbatterij", battery: {} });
  for (const sleutel of ["wear_per_kwh", "wear_price", "wear_cycles"]) assert.ok(html.includes(`data-vk-accu="${sleutel}"`), sleutel);
  assert.ok(html.includes("data-vk-hulp"), "het vinkje voor de hulp");
  const veld = (sleutel, value) => ({ dataset: { vkAccu: sleutel }, type: "number", value });
  assert.deepEqual(vv.voorkeurWijziging(veld("wear_per_kwh", "0.04")), { battery: { wear_per_kwh: 0.04 } });
  assert.deepEqual(vv.voorkeurWijziging(veld("wear_per_kwh", "")), { battery: { wear_per_kwh: null } }, "leeg is geen");
  assert.deepEqual(vv.voorkeurWijziging(veld("wear_price", "6999.6")), { battery: { wear_price: 7000 } });
  assert.deepEqual(vv.voorkeurWijziging(veld("wear_cycles", "0")), { battery: { wear_cycles: 1 } });
  const hulp = { dataset: { vkHulp: "afschrijving" }, checked: false };
  assert.deepEqual(vv.voorkeurWijziging(hulp), { battery: { wear_price: null, wear_cycles: null } }, "de hulp uit wist beide");
  assert.equal(vv.voorkeurWijziging({ dataset: { vkHulp: "afschrijving" }, checked: true }), null, "aan zet alleen de velden neer");
  assert.ok(Math.abs(vv.afschrijvingPerKwh({ wear_price: 7000, wear_cycles: 6000, capacity_kwh: 14.6 }) - 7000 / 87600) < 1e-12);
  assert.equal(vv.afschrijvingPerKwh({ wear_price: 7000, wear_cycles: 6000 }), null, "zonder capaciteit rekent de coach het");
});

// --- per apparaat in Historie (v0.121.0) -------------------------------------------
//
// De eigenaar op 15-10-2026: "ik wil ook het energieverbruik per apparaat kunnen zien in
// historie zoals het HA energy dashboard snap je? En dat per dag per jaar etc moet op die
// pagina's er bij komen."

proef("per apparaat: een teller en een schatting uit het vermogen komen per uur, ook over een jaar (v0.310.0)", async () => {
  const { fetchDevices, periodStart } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const vragen = [];
  const nu = new Date();
  const vandaag = new Date(nu); vandaag.setHours(0, 0, 0, 0);
  const gisteren = new Date(vandaag); gisteren.setDate(gisteren.getDate() - 1);
  const hass = {
    callWS: async (msg) => {
      vragen.push(msg);
      if (msg.types[0] === "change") return { "sensor.vriezer_kwh": [{ start: gisteren.getTime(), change: 1.2 }] };
      return { "sensor.was_w": [{ start: gisteren.getTime(), mean: 100 }, { start: vandaag.getTime(), mean: 100 }] };
    },
  };
  const apparaten = [{ id: "v", energy: "sensor.vriezer_kwh", power: "sensor.v_w" }, { id: "w", energy: "", power: "sensor.was_w" }];

  await fetchDevices(hass, apparaten, "month", periodStart("month", 0));
  assert.equal(vragen.find((v) => v.types[0] === "change").period, "hour", "een teller per uur, voor de prijs van dat uur");
  assert.equal(vragen.find((v) => v.types[0] === "mean").period, "hour", "een vermogen per uur");

  vragen.length = 0;
  const jaar = await fetchDevices(hass, apparaten, "year", periodStart("year", 0));
  assert.equal(vragen.find((v) => v.types[0] === "change").period, "hour");
  assert.equal(vragen.find((v) => v.types[0] === "mean").period, "hour", "ook over een jaar per uur");
  const was = jaar.get("w");
  assert.equal(was.exact, false);
  assert.equal(was.rows.get(gisteren.getTime()), 0.1, "een uur: 100 W is 0,1 kWh");
  assert.equal(jaar.get("v").exact, true);
  assert.equal(jaar.get("v").rows.get(gisteren.getTime()), 1.2);
});

proef("per apparaat: rijen per uur vallen in hun vak, en wat erbuiten valt telt niet", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const { perVak } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const dag = 86400000;
  const tijden = [0, dag, 2 * dag];
  const rijen = new Map([[0, 1], [3600000, 2], [dag + 7200000, 4], [2 * dag, 8], [3 * dag, 16], [-3600000, 32]]);
  assert.deepEqual(perVak(rijen, tijden, 3 * dag), [3, 4, 8]);
  assert.deepEqual(perVak(new Map(), tijden, 3 * dag), [0, 0, 0]);
  assert.deepEqual(perVak(undefined, tijden, 3 * dag), [0, 0, 0]);
});

proef("per apparaat: geen batterij, een vaste kleur op de volgorde van Apparaten, vanaf de zevende grijs", async () => {
  const { apparaatReeksen } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const tijden = [0, 3600000];
  const apparaat = (id, extra = {}) => ({ id, type: "overig", name: `App ${id}`, entity: `sensor.${id}`, ...extra });
  const devices = [
    apparaat("a"), { id: "accu", type: "thuisbatterij", entity: "sensor.accu" }, apparaat("b"), apparaat("c"),
    apparaat("d"), apparaat("e"), apparaat("f"), apparaat("g"), apparaat("h"), apparaat("zonder", { entity: "" }),
  ];
  const stats = new Map([
    ["accu", { rows: new Map([[0, 5]]), exact: false }],
    ["a", { rows: new Map([[0, 1], [3600000, -0.5]]), exact: true }],
    ["c", { rows: new Map([[0, 2]]), exact: false }],
    ["d", { rows: new Map([[0, 0.001]]), exact: true }],
    ["g", { rows: new Map([[0, 0.3]]), exact: true }],
    ["h", { rows: new Map([[3600000, 0.2]]), exact: false }],
  ]);
  const reeksen = apparaatReeksen(devices, stats, tijden, 7200000);
  assert.ok(!reeksen.some((r) => r.id === "accu"), "de batterij verbruikt niet");
  assert.deepEqual(reeksen.map((r) => [r.id, r.kleur]), [["a", 1], ["c", 3], ["__overig__", "rest"]],
    "b zonder gegevens houdt zijn plek, d is te weinig, g en h zijn de zevende en achtste");
  assert.deepEqual(reeksen[0].vakken, [1, 0], "een vak onder nul telt als nul");
  const overig = reeksen.at(-1);
  assert.equal(overig.label, "Overige apparaten");
  assert.deepEqual(overig.vakken, [0.3, 0.2]);
  assert.equal(overig.exact, false, "een geschatte erin maakt het geheel geschat");
  assert.deepEqual(overig.leden.map((r) => [r.id, r.kleur, r.label]), [["g", "rest", "App g"], ["h", "rest", "App h"]],
    "Overige houdt elk apparaat apart bij (v0.268.0)");
  assert.equal(reeksen[1].label, "App c");
  // Een andere periode met andere gegevens verandert de kleur van c niet.
  const later = apparaatReeksen(devices, new Map([["c", { rows: new Map([[0, 9]]), exact: true }]]), tijden, 7200000);
  assert.deepEqual(later.map((r) => [r.id, r.kleur]), [["c", 3]]);
});

proef("per apparaat: de lijst met kWh, het deel van het huis, en de rest van het huis", async () => {
  const el = Object.create(Historie.prototype);
  const lijst = nepEl("ul");
  lijst.klassen = new Set();
  lijst.classList = { toggle: (k, aan) => (aan ? lijst.klassen.add(k) : lijst.klassen.delete(k)) };
  const vak = { "#apparaten-lijst": lijst, "#apparaten-note": nepEl("p") };
  el.$ = (sel) => vak[sel];
  el.appReeksen_ = [
    { id: "p", label: "Laadpaal", kleur: 1, vakken: [6, 4], totaal: 10, exact: true },
    { id: "w", label: "Wasmachine", kleur: 2, vakken: [0, 1.5], totaal: 1.5, exact: false },
  ];
  el.appHuis_ = [10, 10];
  metNepDocument(() => el.paintAppLijst_(null));
  const rijen = () => lijst.kinderen.map((li) => li.kinderen.map((k) => k.textContent));
  assert.deepEqual(rijen(), [
    ["", "Laadpaal", "10,0 kWh", "", "50%"],
    ["", "Wasmachine", "≈ 1,50 kWh", "", "8%"],
    ["", "Rest van het huis", "8,50 kWh", "", "43%"],
  ]);
  assert.ok(lijst.klassen.has("zonder-kosten"), "zonder prijs geen kolom kosten");
  assert.equal(lijst.kinderen[2].className, "rest");
  assert.ok(!lijst.klassen.has("zonder-deel"));
  assert.match(vak["#apparaten-note"].textContent, /≈ is geschat uit het vermogen/);

  metNepDocument(() => el.paintAppLijst_(0));
  assert.deepEqual(rijen(), [["", "Laadpaal", "6,00 kWh", "", "60%"], ["", "Rest van het huis", "4,00 kWh", "", "40%"]],
    "één vak: alleen wat daarin verbruikte");

  // Schattingen boven het huis: geen deel, geen rest, en de zin zegt waarom.
  el.appHuis_ = [5, 5];
  metNepDocument(() => el.paintAppLijst_(null));
  assert.deepEqual(rijen(), [["", "Laadpaal", "10,0 kWh", "", ""], ["", "Wasmachine", "≈ 1,50 kWh", "", ""]]);
  assert.ok(lijst.klassen.has("zonder-deel"));
  assert.match(vak["#apparaten-note"].textContent, /boven wat het huis verbruikte/);

  // Zonder opwekteller weet Historie niet wat het huis verbruikte: alleen kWh.
  el.appHuis_ = null;
  metNepDocument(() => el.paintAppLijst_(null));
  assert.equal(rijen().length, 2);
  assert.ok(!/boven wat het huis/.test(vak["#apparaten-note"].textContent));

  const html = Object.create(Historie.prototype).render();
  assert.ok(html.includes('id="apparaten-card" data-card="apparaten" hidden') && html.includes("Per apparaat"), "de kaart staat in Historie");
});

// --- Per apparaat: elk apparaat bij naam, de kosten, en zijn verloop (v0.268.0) ------
//
// Een bewoner van een klantwoning op 13-12-2026 hield de app van zijn energiemeter aan "omdat ik daar
// snel bepaalde pieken in gebruik kan zien, en kosten per apparaat inzichtelijk heb", en vanaf het
// zevende apparaat viel alles onder "Overige apparaten", ook in de lijst.
const { euro } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
function apparatenKaart() {
  const el = Object.create(Historie.prototype);
  const lijst = nepEl("ul");
  lijst.klassen = new Set();
  lijst.classList = { toggle: (k, aan) => (aan ? lijst.klassen.add(k) : lijst.klassen.delete(k)) };
  const stage = { ...nepEl("div"), innerHTML: "", querySelector: () => null, getBoundingClientRect: () => ({ width: 400 }) };
  const vak = {
    "#apparaten-lijst": lijst, "#apparaten-note": nepEl("p"), "#app-verloop": nepEl("div"),
    "#app-verloop-naam": nepEl("b"), "#app-verloop-cijfers": nepEl("span"), "#app-verloop-stage": stage,
    "#app-verloop-waarde": nepEl("div"), "#app-verloop-note": nepEl("p"),
  };
  el.$ = (sel) => vak[sel];
  el.$$ = () => [];
  return { el, lijst, vak, stage };
}

proef("per apparaat: negen apparaten staan allemaal bij naam in de lijst, ook die in Overige (v0.268.0)", async () => {
  const { apparaatReeksen, alleApparaten } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const tijden = [0, 3600000];
  const namen = ["Kraan", "Laadpaal", "Vaatwasser", "Airco boven", "Airco beneden", "Droger", "Wasmachine", "Boiler", "Koelkast"];
  const devices = namen.map((naam, i) => ({ id: `d${i}`, type: "overig", name: naam, entity: `sensor.d${i}` }));
  devices.splice(5, 0, { id: "accu", type: "thuisbatterij", name: "Accu", entity: "sensor.accu" });
  const stats = new Map(namen.map((_, i) => [`d${i}`, { rows: new Map([[0, 0.5 + i], [3600000, 0.25]]), exact: i !== 8 }]));
  const reeksen = apparaatReeksen(devices, stats, tijden, 7200000);
  assert.equal(reeksen.length, 7, "zes kleuren en Overige in de balken");
  assert.deepEqual(reeksen.at(-1).leden.map((r) => r.label), ["Wasmachine", "Boiler", "Koelkast"]);
  assert.deepEqual(alleApparaten(reeksen).map((r) => r.label), namen, "elk apparaat apart, op de volgorde van Apparaten");

  const { el, lijst, vak } = apparatenKaart();
  el.appReeksen_ = reeksen;
  el.appHuis_ = null;
  el.appTijden_ = tijden;
  el.appPrijs_ = () => 0.3;
  metNepDocument(() => el.paintAppLijst_(null));
  const getoond = lijst.kinderen.map((li) => li.kinderen[1].textContent);
  assert.deepEqual([...getoond].sort(), [...namen].sort(), "alle negen in de lijst, geen Overige apparaten");
  const boiler = lijst.kinderen.find((li) => li.kinderen[1].textContent === "Boiler");
  assert.equal(boiler.kinderen[0].style.background, "var(--dac-app-rest)", "grijs zoals in de balk");
  assert.equal(boiler.kinderen[2].textContent, "7,75 kWh");
  assert.equal(boiler.kinderen[3].textContent, euro(7.5 * 0.3 + 0.25 * 0.3), "de kosten achter de kWh");
  const koelkast = lijst.kinderen.find((li) => li.kinderen[1].textContent === "Koelkast");
  assert.equal(koelkast.kinderen[2].textContent, "≈ 8,75 kWh");
  assert.equal(koelkast.kinderen[3].textContent, euro(8.5 * 0.3 + 0.25 * 0.3), "een geschat apparaat krijgt ook kosten");
  assert.ok(!lijst.klassen.has("zonder-kosten"));
  assert.equal(boiler.dataset.id, "d7");
  assert.equal(boiler.attributen.role, "button", "een regel is een knop voor het verloop");
  assert.match(vak["#apparaten-note"].textContent, /inkoopprijs van dat moment, ook voor wat uit je zon of je thuisbatterij kwam/);
  assert.match(vak["#apparaten-note"].textContent, /Tik op een apparaat voor zijn verloop/);

  // Eén vak: de prijs van dat vak.
  el.appPrijs_ = (tijd) => (tijd === 0 ? 0.4 : 0.1);
  metNepDocument(() => el.paintAppLijst_(1));
  const wasmachine = lijst.kinderen.find((li) => li.kinderen[1].textContent === "Wasmachine");
  assert.equal(wasmachine.kinderen[2].textContent, "0,25 kWh");
  assert.equal(wasmachine.kinderen[3].textContent, euro(0.025));
});

proef("per apparaat: de kosten in de lijst zijn die van het rapport, vast en dynamisch (v0.268.0)", async () => {
  const { apparaatReeksen } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const dag = new Date(2026, 11, 12);
  const tijden = [0, 1, 2].map((uur) => new Date(2026, 11, 12, uur).getTime());
  const devices = [
    { id: "boiler", type: "boiler", name: "Boiler", entity: "sensor.boiler_w", energy_entity: "sensor.boiler_kwh" },
    { id: "was", type: "wasmachine", name: "Wasmachine", entity: "sensor.was_w" },
  ];
  const stats = new Map([
    ["boiler", { rows: new Map([[tijden[0], 1.2], [tijden[2], 2]]), exact: true }],
    ["was", { rows: new Map([[tijden[1], 0.6], [tijden[2], 0.3]]), exact: false }],
  ]);
  for (const [soort, contract, prijzen, verwacht] of [
    ["dynamisch", { type: "dynamic", dynamic: {} }, new Map([[tijden[0], 0.31], [tijden[1], 0.22], [tijden[2], 0.45]]),
      { Boiler: 1.2 * 0.31 + 2 * 0.45, Wasmachine: 0.6 * 0.22 + 0.3 * 0.45 }],
    ["vast", { type: "fixed", fixed: { all_in_price: 0.27 } }, new Map(), { Boiler: 3.2 * 0.27, Wasmachine: 0.9 * 0.27 }],
  ]) {
    const { el, lijst, vak } = apparatenKaart();
    el.settings_ = { devices, contract };
    el.feed_ = new Map();
    el.prices_ = prijzen;
    el.devices_ = stats;
    el.period_ = "day";
    el.periodeStart_ = () => dag;
    el.rows_ = {};
    el.buckets_ = () => tijden.map((tijd) => ({ start: new Date(tijd) }));
    const rapport = Object.fromEntries(el.deviceRows_().map((rij) => [rij.label, rij.euro]));
    for (const [naam, bedrag] of Object.entries(verwacht)) assert.ok(Math.abs(rapport[naam] - bedrag) < 1e-9, `${soort}: het rapport, ${naam}`);

    el.appReeksen_ = apparaatReeksen(devices, stats, tijden, tijden[2] + 3600000);
    el.appHuis_ = null;
    el.appTijden_ = tijden;
    el.appPrijs_ = el.koopPrijs_();
    metNepDocument(() => el.paintAppLijst_(null));
    for (const li of lijst.kinderen) {
      const naam = li.kinderen[1].textContent;
      assert.equal(li.kinderen[3].textContent, euro(rapport[naam]), `${soort}: ${naam} gelijk aan het rapport`);
    }
    assert.match(vak["#apparaten-note"].textContent,
      soort === "vast" ? /tegen je tarief, ook voor wat uit je zon/ : /inkoopprijs van dat moment/);
  }
});

proef("per apparaat: tik op een apparaat voor zijn verloop met de piek, ook over een week (v0.268.0)", async () => {
  const { apparaatReeksen } = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const dag = new Date(2026, 11, 12);
  const tijden = Array.from({ length: 24 }, (_, uur) => new Date(2026, 11, 12, uur).getTime());
  const devices = [{ id: "boiler", type: "boiler", name: "Boiler", entity: "sensor.boiler_w" }];
  const stats = new Map([["boiler", { rows: new Map([[tijden[14], 1.6], [tijden[15], 1.9], [tijden[16], 1.8]]), exact: false }]]);
  const kwartier = (uur, minuut, gemiddeld, piek) => {
    const start = new Date(2026, 11, 12, uur, minuut);
    return { start, utc: start, laagste: 0, gemiddeld, piek, seconden: 900 };
  };
  const rijen = [kwartier(14, 30, 1800, 2100), kwartier(14, 45, 2000, 2140), kwartier(15, 0, 1900, 2050), kwartier(3, 0, 0, 5)];
  const vragen = [];
  const { el, vak, stage } = apparatenKaart();
  el.hass_ = { callWS: async (vraag) => { vragen.push(vraag); return { "sensor.boiler_w": rijen.map((r) => ({ start: r.utc.getTime() / 1000, laagste: r.laagste, piek: r.piek, gemiddeld: r.gemiddeld, seconden: r.seconden })) }; } };
  el.settings_ = { devices, contract: { type: "fixed", fixed: { all_in_price: 0.3 } } };
  el.period_ = "day";
  el.periodeStart_ = () => dag;
  el.appReeksen_ = apparaatReeksen(devices, stats, tijden, tijden[23] + 3600000);
  el.appHuis_ = null;
  el.appTijden_ = tijden;
  el.appPrijs_ = () => 0.3;

  await metNepDocument(() => el.kiesApparaat_("boiler"));
  await new Promise((klaar) => setTimeout(klaar, 0));
  assert.equal(vragen.length, 1);
  assert.deepEqual(vragen[0].entity_ids, ["sensor.boiler_w"], "de kwartieren van alleen dit apparaat");
  assert.equal(vak["#app-verloop"].hidden, false);
  assert.equal(vak["#app-verloop-naam"].textContent, "Boiler");
  const cijfers = vak["#app-verloop-cijfers"].textContent;
  assert.ok(cijfers.startsWith("≈ 5,30 kWh · "), cijfers);
  assert.ok(cijfers.includes(euro(5.3 * 0.3)), "de kosten erboven");
  assert.match(cijfers, /piek 2[.,]1\d* kW om 14:45|piek 2[.,]?140 W om 14:45/, "de piek en wanneer");
  assert.ok(stage.innerHTML.includes('class="verloop-lijn"') && stage.innerHTML.includes('class="verloop-piek"'), "een lijn per kwartier");
  assert.ok(stage.innerHTML.includes('class="verloop-top"'), "de hoogste piek als stip");

  // Dezelfde periode nog eens tekenen haalt niets opnieuw op.
  await el.laadVerloop_();
  assert.equal(vragen.length, 1);

  // Een week: de kWh per dag als balken, de piek met de dag erbij.
  el.period_ = "week";
  el.appTijden_ = [0, 1, 2, 3, 4, 5, 6].map((d) => new Date(2026, 11, 7 + d).getTime());
  el.periodeStart_ = () => new Date(2026, 11, 7);
  el.appReeksen_ = apparaatReeksen(devices, new Map([["boiler", { rows: new Map([[el.appTijden_[5], 5.3]]), exact: false }]]),
    el.appTijden_, new Date(2026, 11, 14).getTime());
  await el.laadVerloop_();
  assert.equal(vragen.length, 2, "een andere periode haalt opnieuw op");
  assert.ok(!stage.innerHTML.includes("verloop-lijn") && stage.innerHTML.includes("<path d="), "balken per dag");
  assert.match(vak["#app-verloop-cijfers"].textContent, / op 12 dec/);
  assert.match(vak["#app-verloop-note"].textContent, /Zijn verbruik per dag/);

  // Nog een keer tikken klapt hem dicht.
  await metNepDocument(() => el.kiesApparaat_("boiler"));
  assert.equal(vak["#app-verloop"].hidden, true);
});

// --- De boiler: Schema uit zegt wat het is, en meer klaar-tijden op een dag (v0.269.0) ----
proef("boiler: Schema uit zegt dat de thermostaat het doet, en warm om 07:00 én om 18:00 (v0.269.0)", async () => {
  const sheet = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
  const { planSummary, planTimes, klaarTijden, klaarVelden, meerKlaar, MEER_MAX, blankPlan } = sheet;
  const uit = blankPlan("b");
  assert.equal(planSummary(uit, "", "boiler"), "Uit. De coach stuurt hem niet; de thermostaat van de boiler doet het zelf.");
  assert.match(planSummary(uit, "", "vaatwasser"), /gunstigste moment/, "andere apparaten houden hun zin");
  assert.ok(meerKlaar({ type: "boiler" }) && meerKlaar({ type: "laadpaal" }) && !meerKlaar({ type: "vaatwasser" }),
    "een boiler, en sinds v0.270.0 een laadpaal; een vaatwasser houdt één klaar om");
  assert.equal(MEER_MAX, 3, "zoals also_done_by in websocket.py");

  const twee = { ...blankPlan("b"), enabled: true, window: { not_before: "", start_by: "", done_by: "07:00", also_done_by: ["18:00"] } };
  assert.deepEqual(klaarTijden(twee.window), ["07:00", "18:00"]);
  assert.deepEqual(planTimes(twee), ["07:00", "18:00"]);
  assert.equal(planSummary(twee, "", "boiler"), "Elke dag · klaar om 07:00, 18:00");
  // Opslaan: de vroegste wordt de gewone, lege en dubbele vallen weg, en nooit meer dan er mogen.
  assert.deepEqual(klaarVelden(["18:00", "", "07:00", "18:00"]), { done_by: "07:00", also_done_by: ["18:00"] });
  assert.deepEqual(klaarVelden(["", "21:00"]), { done_by: "21:00", also_done_by: [] }, "de gewone leeg: de extra schuift op");
  assert.deepEqual(klaarVelden(["06:00", "07:00", "12:00", "18:00", "22:00"]).also_done_by, ["07:00", "12:00", "18:00"]);
  assert.deepEqual(klaarTijden({ done_by: "" }), []);

  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(bron.includes("Om {tijden} hoort het vat warm te zijn"), "de uitleg onder het schema gaat over het vat, niet over de auto");
  const ws = readFileSync(new URL("../custom_components/domotiapp_coach/websocket.py", import.meta.url), "utf-8");
  assert.match(ws, /vol\.Optional\("also_done_by"\): vol\.All\(\[_TIME\], vol\.Length\(max=3\)\)/);
});

// --- De laadpaal: klaar om 07:00 én om 19:00 (v0.270.0) -----------------------------
proef("laadpaal: meer klaar-tijden op een dag, met laden tot, zoals de boiler (v0.270.0)", async () => {
  const sheet = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
  const { planSummary, planTimes, blankPlan, MEER_KLAAR_TYPES, timesFor } = sheet;
  const paal = { ...blankPlan("p"), enabled: true,
    window: { not_before: "", start_by: "", done_by: "07:00", also_done_by: ["19:00"], target: 80 } };
  assert.deepEqual(planTimes(paal), ["07:00", "19:00"]);
  assert.equal(planSummary(paal, "goedkoopst", "laadpaal"), "Elke dag · klaar om 07:00, 19:00 · tot 80%");
  // Nog steeds alleen "klaar om" (eis 5).
  assert.deepEqual(timesFor({ type: "laadpaal" }).map((tijd) => tijd.key), ["done_by"]);
  // Dezelfde typen als planner.py.
  const planner = readFileSync(new URL("../custom_components/domotiapp_coach/planner.py", import.meta.url), "utf-8");
  const py = planner.match(/^MEER_KLAAR_TYPES = \(([^)]*)\)/m)[1].match(/"([a-z]+)"/g).map((w) => w.slice(1, -1));
  assert.deepEqual(MEER_KLAAR_TYPES, py, "MEER_KLAAR_TYPES gelijk aan planner.py");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(bron.includes("{ tijd: tijden.join(\", \") }"), "de uitleg onder het schema noemt elke klaar-tijd");
});

// --- De boiler: aan op zon vanaf een eigen drempel (v0.271.0) ------------------------
proef("boiler: aan vanaf zonoverschot, hysterese en nalooptijd, onder het schema (v0.271.0)", async () => {
  const vk = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const boiler = { id: "b", type: "boiler", boiler: { sun_from_w: 1000 } };
  assert.ok(vk.heeftVoorkeuren(boiler), "een boiler heeft nu iets om in te stellen");
  assert.equal(vk.zonDrempelZin(1000, 2400), "Vanaf 1000 W: de rest, tot 1400 W, komt van het net.");
  assert.equal(vk.zonDrempelZin(null, 2400), "Leeg: vanaf 2400 W, wat het element trekt. Dan draait hij helemaal op zon.");
  assert.equal(vk.zonDrempelZin("", null), "Leeg: pas als de zon het hele element draagt. Dan draait hij helemaal op zon.");
  assert.equal(vk.zonDrempelZin(3000, 2400), "Vanaf 3000 W overschot gaat hij aan.");
  assert.equal(vk.zonDrempelZin(1000, null), "Vanaf 1000 W overschot gaat hij aan.", "zonder meting geen getal dat niemand mat");
  const html = vk.voorkeurHtml(boiler, { heatW: 2400, onder: true });
  for (const veld of ["sun_from_w", "sun_hysteresis_w", "sun_overrun_min"]) {
    assert.ok(html.includes(`data-vk-boiler="${veld}"`), `het veld ${veld}`);
  }
  assert.ok(html.includes('placeholder="2400"'), "leeg toont het gemeten element");
  assert.ok(html.includes("niet bovenaan"), "de voorrang bij zon als de boiler niet bovenaan staat");
  assert.ok(!vk.voorkeurHtml(boiler, { heatW: 2400, onder: false }).includes("niet bovenaan"));
  const veld = (sleutel, value) => ({ dataset: { vkBoiler: sleutel }, value });
  assert.deepEqual(vk.voorkeurWijziging(veld("sun_from_w", "1000")), { boiler: { sun_from_w: 1000 } });
  assert.deepEqual(vk.voorkeurWijziging(veld("sun_from_w", "")), { boiler: { sun_from_w: null } }, "leeg is zoals het was");
  assert.deepEqual(vk.voorkeurWijziging(veld("sun_from_w", "0")), { boiler: { sun_from_w: null } }, "nul ook");
  assert.deepEqual(vk.voorkeurWijziging(veld("sun_overrun_min", "500")), { boiler: { sun_overrun_min: 240 } });
  assert.deepEqual(vk.voorkeurWijziging(veld("sun_hysteresis_w", "150.4")), { boiler: { sun_hysteresis_w: 150 } });
  // Met het schema uit stuurt de coach niet: dan geen drempel (schedule-sheet.js).
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(bron.includes('(device.type === "boiler" && !this.plan_().enabled)'));
});

// --- De boiler: Nu opwarmen, en een keer per week helemaal heet (v0.276.0) ----------------
proef("boiler: de knop Nu opwarmen met het schema aan, de beurt tegen legionella en Laatst helemaal heet (v0.276.0)", async () => {
  const Overzicht = geregistreerd.get("dac-view-overview");
  const kaart = (besluit) => {
    const el = Object.create(Overzicht.prototype);
    const dom = new Map();
    el.$ = (sel) => { if (!dom.has(sel)) dom.set(sel, { ...nepEl(), classList: { toggle(naam, aan) { this[naam] = aan; } } }); return dom.get(sel); };
    el.$$ = () => [];
    el.coach_ = { b: { kind: "boiler", level: "steer", applied: true, at: new Date().toISOString(), reason: "", ...besluit } };
    el.paintCoach_(0, { id: "b", type: "boiler", name: "Boiler" });
    return { knop: dom.get('[data-boost="0"]'), tekst: dom.get('[data-boost-text="0"]') };
  };
  const aan = kaart({ rule: "wait-for-cheap", boost: false });
  assert.equal(aan.knop.hidden, false, "met het schema aan staat Nu opwarmen er");
  assert.equal(aan.tekst.textContent, "Nu opwarmen");
  assert.equal(kaart({ rule: "nu-opwarmen", boost: true }).tekst.textContent, "Warmt op tot vol");
  // De ring om de knop, zoals bij de batterij (v0.279.0); hij draait alleen als de knop ingedrukt is (aria-pressed).
  assert.equal(kaart({ rule: "nu-opwarmen", boost: true }).knop.classList.ring, true, "de ring bij Nu opwarmen");
  assert.equal(kaart({ rule: "schema-uit", boost: false }).knop.hidden, true, "met het schema uit niet: dan staat de stroom er toch op");
  assert.equal(kaart({ rule: "wait-for-cheap", level: "advise" }).knop.hidden, true, "zonder sturen niet");

  const vk = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const html = vk.voorkeurHtml({ id: "b", type: "boiler" }, { heatW: 2400 });
  assert.ok(html.includes('data-vk-boiler="legionella"') && html.includes("Eén keer per week helemaal heet."));
  assert.ok(html.includes("60 °C"), "de uitleg over de knop van de boiler");
  const veld = { dataset: { vkBoiler: "legionella" }, type: "checkbox", checked: false, value: "" };
  assert.deepEqual(vk.voorkeurWijziging(veld), { boiler: { legionella: false } });
  // Standaard aan, en de waarschuwing alleen als hij uit staat.
  const vul = (device) => {
    const vinkje = { dataset: { vkBoiler: "legionella" }, type: "checkbox", checked: null };
    const waarschuwing = { hidden: null };
    const root = {
      querySelectorAll: (sel) => (sel === "[data-vk-boiler]" ? [vinkje] : []),
      querySelector: (sel) => (sel === "[data-vk-legionella-uit]" ? waarschuwing : null),
    };
    vk.vulVoorkeuren(root, device);
    return { aan: vinkje.checked, waarschuwing: !waarschuwing.hidden };
  };
  assert.deepEqual(vul({ id: "b", type: "boiler" }), { aan: true, waarschuwing: false }, "standaard aan, ook voor een boiler die er al stond");
  assert.deepEqual(vul({ id: "b", type: "boiler", boiler: { legionella: false } }), { aan: false, waarschuwing: true });

  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const nu = new Date(2026, 11, 16, 15, 0);
  assert.equal(ds.heetTekst("2026-12-16T06:10:00", nu), "vandaag 06:10");
  assert.equal(ds.heetTekst("2026-12-14T14:10:00", nu), "2 dagen geleden (maandag 14:10)");
  assert.equal(ds.heetTekst("2026-12-01T14:10:00", nu), "15 dagen geleden (1 december)");
  assert.equal(ds.heetTekst(null, nu), "nog niet gemeten");
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  assert.deepEqual(devs.typeFields({ type: "boiler" }).map((f) => [f.key, Boolean(f.needed)]),
    [["switch", true], ["temperature", false]], "de temperatuur is een keuze, geen eis");
});

// --- De boiler: Laatst vol met het aantal dagen, ook zonder legionella (v0.282.0) ----------------------
proef("boiler: Laatst vol met het aantal dagen erbij, ook met de beurt tegen legionella uit (v0.282.0)", async () => {
  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const nu = new Date(2026, 11, 20, 15, 0);
  assert.equal(ds.heetTekst("2026-12-20T06:10:00", nu), "vandaag 06:10");
  assert.equal(ds.heetTekst("2026-12-19T20:53:00", nu), "gisteren 20:53");
  assert.equal(ds.heetTekst("2026-12-16T20:53:00", nu), "4 dagen geleden (woensdag 20:53)");
  assert.equal(ds.heetTekst("2026-12-08T20:53:00", nu), "12 dagen geleden (8 december)");
  assert.equal(ds.heetTekst("2026-12-13T23:59:00", nu), "7 dagen geleden (13 december)", "een week is een datum");
  // Kalenderdagen: de nacht naar de zomertijd (23 uur) en die naar de wintertijd (25 uur) tellen elk als één dag.
  assert.equal(ds.heetTekst("2026-03-28T12:00:00", new Date(2026, 2, 29, 12, 0)), "gisteren 12:00");
  assert.equal(ds.heetTekst("2026-03-28T23:30:00", new Date(2026, 2, 29, 0, 30)), "gisteren 23:30");
  assert.equal(ds.heetTekst("2026-10-24T23:30:00", new Date(2026, 9, 25, 23, 0)), "gisteren 23:30");
  assert.equal(ds.heetTekst("2026-03-25T12:00:00", new Date(2026, 2, 30, 11, 0)), "5 dagen geleden (woensdag 12:00)");

  const { LiveSource } = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const regels = (boiler, geleerd) => new LiveSource().sample({ get: () => undefined }, {
    sources: { meters: {} }, devices: [{ id: "b", type: "boiler", entity: "", entities: {}, boiler }],
    boiler_learned: [{ device: "b", heat_w: 2400, vol_kwh: 6, ...geleerd }],
  }).devices[0].details;
  const vol = "2026-12-16T20:53:00";
  const label = (rijen) => rijen.map((r) => r.label);
  assert.ok(regels({ legionella: false }, { vol_sinds: vol, heet_op: vol }).some((r) => r.label === "Laatst vol" && /dagen geleden|vandaag|gisteren/.test(r.text)),
    "met de beurt tegen legionella uit staat Laatst vol er toch");
  assert.ok(!label(regels({ legionella: false }, { vol_sinds: vol, heet_op: "2026-12-10T20:00:00" })).includes("Laatst helemaal heet"),
    "zonder legionella geen Laatst helemaal heet");
  assert.ok(!label(regels({}, { vol_sinds: vol, heet_op: vol })).includes("Laatst helemaal heet"), "hetzelfde moment: één regel");
  const beide = regels({}, { vol_sinds: vol, heet_op: "2026-12-10T20:00:00" });
  assert.deepEqual(label(beide).filter((l) => l.startsWith("Laatst")), ["Laatst vol", "Laatst helemaal heet"],
    "vol op 52 °C met een temperatuursensor: helemaal heet was eerder");
  assert.ok(regels({}, {}).some((r) => r.label === "Laatst vol" && r.text === "nog niet gemeten"));
});

// --- De batterij: de laatst nagekeken dag op de kaart (v0.283.0) ---------------------------------------
proef("batterij: Nagekeken, gisteren tegenover de batterij uit zichzelf (v0.283.0)", async () => {
  const bat = await import("../custom_components/domotiapp_coach/frontend/src/battery.js");
  const nu = new Date(2026, 10, 10, 9, 0);
  const regel = (dag) => bat.nagekekenRegel(dag, nu);
  assert.deepEqual(regel({ dag: "2026-11-09", echt: 1.18, eigen: 2.07, verlies: 0 }),
    [{ label: "Nagekeken", text: "gisteren: € 0,89 goedkoper dan de batterij uit zichzelf" }]);
  assert.equal(regel({ dag: "2026-11-09", echt: 1.18, eigen: -0.19, verlies: 0.65 })[0].text,
    "gisteren: € 1,37 duurder dan de batterij uit zichzelf; van het net laden kostte € 0,65 meer dan achteraf nodig");
  assert.equal(regel({ dag: "2026-11-07", echt: 1, eigen: 1, verlies: 0 })[0].text,
    "7 november: even duur als de batterij uit zichzelf", "een oudere dag met de datum");
  assert.deepEqual(regel(null), []);
  assert.deepEqual(regel({ dag: "2026-11-09" }), [], "zonder getallen niets");
});

// --- Tikvlakken in Instellen: minstens 44 px (v0.300.0) ----------
// In een klantwoning deed Reken uit "het een paar keer niet" (26-12-2026): de uitklapper was een kale regel van 13 px.
proef("Instellen: Reken uit en de kleine knoppen hebben een tikvlak van minstens 44 px (v0.300.0)", async () => {
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  const regel = (kiezer) => {
    const i = bron.indexOf(`${kiezer} {`);
    assert.ok(i >= 0, `geen regel voor ${kiezer}`);
    return bron.slice(i, bron.indexOf("}", i));
  };
  const hoogte = (tekst) => Number((tekst.match(/(?:^|[\s;{])(?:min-)?height:\s*(\d+)px/) ?? [])[1] ?? 0);
  const summary = regel("details.rekenhulp > summary");
  assert.ok(hoogte(summary) >= 44, `Reken uit: ${summary}`);
  assert.ok(/padding:\s*\d+px \d+px/.test(summary) && /border:/.test(summary), "met ruimte en een rand, zodat het een vlak is");
  assert.ok(bron.includes("details.rekenhulp > summary::after"), "met een pijltje zoals de andere uitklappers");
  for (const k of ["button.meer", "button.knop"]) assert.ok(hoogte(regel(k)) >= 44, `${k}: ${regel(k)}`);
  // Het rondje om te wissen blijft 36 px, met een tikvlak eromheen van 44.
  const wipe = regel(".time-field .wipe::before");
  assert.ok(/inset:\s*-4px/.test(wipe) && hoogte(regel(".time-field .wipe")) === 36 && /position:\s*relative/.test(regel(".time-field .wipe")), wipe);
});

// --- De boiler: de grens voor het net met de rekenhulp, en het stilstandverlies (v0.277.0) ----------
proef("boiler: van het net alleen onder een grens, Reken uit, Overnemen en het stilstandverlies (v0.277.0)", async () => {
  const vk = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  // Het gas uit Contract, met een prijs vanaf een datum; dynamisch met een sensor; zonder gas niets.
  const dag = new Date(2026, 11, 16, 12, 0);
  assert.deepEqual(vk.gasInfo({ gas: { type: "fixed", price: 1.18 } }, dag), { m3: 1.18, dynamisch: false, land: "NL" });
  assert.equal(vk.gasInfo({ gas: { type: "fixed", price: 1.18, prices_from: [{ from: "2026-12-01", price: 1.25 }] } }, dag).m3, 1.25);
  assert.deepEqual(vk.gasInfo({ gas: { type: "dynamic", entity: "sensor.gas" } }, dag), { m3: null, dynamisch: true, land: "NL" });
  assert.equal(vk.gasInfo({}, dag), null, "zonder gascontract geen grens");
  assert.equal(vk.gasInfo({ gas_price: 1.1 }, dag).m3, 1.1, "de oude plek van de gasprijs telt ook");
  // De som, gelijk aan gas_grens in planner.py.
  const r = vk.rekenGrens(1.18, 90);
  assert.ok(Math.abs(r.grens - 1.18 / (9.77 * 0.9)) < 1e-9 && r.factor === 1);
  assert.ok(Math.abs(vk.rekenGrens(1.18, 90, 0.3, 0.12).grens - 0.6 * 1.18 / (9.77 * 0.9)) < 1e-9);
  assert.equal(vk.rekenGrens(1.18, 0), null);
  assert.equal(vk.rekenGrens(1.18, 111), null);
  assert.equal(vk.rekenTekst(1.18, 150), "Het rendement ligt tussen 1 en 110%.");
  const tekst = vk.rekenTekst(1.18, 90, 0.3, 0.12);
  assert.ok(tekst.includes("€ 1,18 / (9,77 × 90%) = € 0,134") && tekst.includes("verliest 0,12 van de 0,3")
    && tekst.includes("Je grens: € 0,08 per kWh."), tekst);
  const planner = readFileSync(new URL("../custom_components/domotiapp_coach/planner.py", import.meta.url), "utf-8");
  assert.equal(Number(planner.match(/^GAS_KWH_M3 = ([0-9.]+)/m)[1]), vk.GAS_KWH_M3, "GAS_KWH_M3 gelijk aan planner.py");
  // Het blok alleen met gas, Reken uit niet in Portugal.
  const boiler = { id: "b", type: "boiler", boiler: { grid_below: 0.14 } };
  assert.ok(!vk.voorkeurHtml(boiler, { heatW: 2400 }).includes("grid_below"), "zonder gas geen grens");
  const met = vk.voorkeurHtml(boiler, { heatW: 2400, gas: { m3: 1.18, dynamisch: false, land: "NL" } });
  assert.ok(met.includes('data-vk-boiler="grid_below"') && met.includes("data-rekenhulp") && met.includes("€ 0,12 per kWh warmte"));
  assert.ok(!vk.voorkeurHtml(boiler, { gas: { m3: 0.9, dynamisch: false, land: "PT" } }).includes("data-rekenhulp"));
  assert.ok(vk.voorkeurHtml(boiler, { gas: { m3: null, dynamisch: true, land: "NL" } }).includes("volgt de grens elke dag"));
  const veld = (value) => ({ dataset: { vkBoiler: "grid_below" }, value });
  assert.deepEqual(vk.voorkeurWijziging(veld("0.14")), { boiler: { grid_below: 0.14 } });
  assert.deepEqual(vk.voorkeurWijziging(veld("")), { boiler: { grid_below: null } }, "leeg is geen grens");
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(sheet.includes("patch.boiler.grid_below_gas = ") && sheet.includes("gas_efficiency: rend"),
    "bij de grens de gasprijs van nu, en Overnemen bewaart het rendement");

  // De kaart: Verbruik per uur, en het stilstandverlies alleen met een watermeter.
  const instellingen = (meters) => ({ sources: { meters }, devices: [{ id: "b", type: "boiler", entity: "", entities: {} }],
    boiler_learned: [{ device: "b", heat_w: 2400, vol_kwh: 6, verbruik_kwh_h: 0.3, stil_kwh_h: 0.12 }] });
  const regels = (meters) => new LiveSource().sample({ get: () => undefined }, instellingen(meters)).devices[0].details;
  const zonder = regels({});
  assert.ok(zonder.some((r) => r.label === "Verbruik per uur" && r.text === "0,3 kWh, warm water en verlies samen"), JSON.stringify(zonder));
  assert.ok(!zonder.some((r) => r.label === "Stilstandverlies per uur"), "zonder watermeter niet");
  assert.ok(!zonder.some((r) => r.label === "Eruit per uur"));
  assert.ok(regels({ water_enabled: true, water: "sensor.water" }).some((r) => r.label === "Stilstandverlies per uur" && r.text === "0,12 kWh"));

  // De berichten: Overnemen bij een voorstel, en naar Contract bij een gasmeter zonder prijs.
  const { berichtenHtml } = await import("../custom_components/domotiapp_coach/frontend/src/berichten-sheet.js");
  const html = berichtenHtml([
    { id: "1", at: "2026-12-16T10:00:00", kind: "boilergrens", title: "x", body: "y", read: false, action: { soort: "boiler_grens" } },
    { id: "2", at: "2026-12-16T09:00:00", kind: "gasprijs", title: "x", body: "y", read: false },
  ], dag);
  assert.ok(html.includes('data-overnemen="1"') && !html.includes('data-overnemen="2"'));
  assert.ok(html.includes("Naar Contract") && html.includes('data-naar="contract"'));
  assert.ok(!berichtenHtml([{ id: "1", at: "2026-12-16T10:00:00", kind: "boilergrens", title: "x", body: "y", read: true,
    action: { soort: "boiler_grens" } }], dag).includes("data-overnemen"), "gelezen: geen Overnemen meer");
});

// --- De accu mag de boiler helpen (v0.278.0) ---------------------------------------
proef("batterij: het vinkje De accu mag de boiler helpen, zoals bij de auto, alleen met een boiler (v0.278.0)", async () => {
  const vk = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const accu = { id: "a", type: "thuisbatterij", brand: "anker", battery: {} };
  const met = vk.voorkeurHtml(accu, { metBoiler: true });
  assert.ok(met.includes('data-vk-aan="boiler_above"') && met.includes('data-vk-accu="boiler_above"')
    && met.includes("De accu mag de boiler helpen."), "met een boiler het blok, met het vinkje en de grens");
  assert.ok(met.indexOf('data-vk-aan="car_above"') < met.indexOf('data-vk-aan="boiler_above"'), "onder De auto");
  assert.ok(!vk.voorkeurHtml(accu, {}).includes("boiler_above"), "zonder boiler niet");
  assert.ok(!vk.voorkeurHtml({ ...accu, brand: "growatt" }, { metBoiler: true }).includes("boiler_above"),
    "bij een batterij met een laadschema niet, zoals De auto");
  const veld = (value) => ({ dataset: { vkAccu: "boiler_above" }, value, closest: () => null });
  assert.deepEqual(vk.voorkeurWijziging(veld("40")), { battery: { boiler_above: 40 } });
  assert.deepEqual(vk.voorkeurWijziging(veld("")), { battery: { boiler_above: null } }, "leeg is uit");
  assert.deepEqual(vk.voorkeurWijziging({ dataset: { vkAan: "boiler_above" }, checked: false }), { battery: { boiler_above: null } },
    "het vinkje uit wist de grens");
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.ok(sheet.includes('const metBoiler = device.type === "thuisbatterij" && (this.settings_?.devices ?? []).some((d) => d?.type === "boiler");'));
});

// --- Growatt: alleen uitlezen (v0.123.0) -------------------------------------------
//
// De eigenaar op 15-10-2026: "nee sturen niet voor growatt alleen uitlezen", en "dat ik
// dus alleen invulvelden krijg die noodzakelijk zijn voor growatt".
proef("Growatt: de velden om uit te lezen, en sturen met een laadschema (v0.123.0, v0.150.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const accu = { id: "g", type: "thuisbatterij", brand: "growatt", name: "", entity: "", entities: {}, controllable: false, battery: {} };
  assert.deepEqual(devs.brandFields(accu).map((f) => f.key), ["soc", "charge_power", "discharge_power", "accu_in", "accu_out"]);
  assert.ok(!devs.brandFields(accu).some((f) => f.needed), "geen veld met 'nodig zodra de coach mag sturen'");
  // Sinds v0.150.0 stuurt de coach een Growatt met een laadschema: het vinkje is er, en
  // er hoeft geen stuurgetal bij. Of de omvormer het kan zegt de coach zelf.
  assert.equal(devs.isReadOnly(accu), false);
  assert.equal(devs.isSchema(accu), true);
  assert.equal(devs.canSteer(accu), true, "een Growatt is te sturen, met een schema");
  assert.deepEqual(devs.missingForControl({ ...accu, controllable: true }), [], "en mist daarvoor niets");
  assert.equal(devs.isSchema({ ...accu, brand: "anker" }), false);

  // Dezelfde lijsten als const.py.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const lijst = (naam) => {
    const blok = bron.slice(bron.indexOf(`${naam}: Final = (`));
    return [...blok.slice(0, blok.indexOf(")")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  };
  assert.deepEqual(lijst("BATTERIJ_ALLEEN_LEZEN"), devs.BATTERY_BRANDS.filter((b) => b.readOnly).map((b) => b.id));
  assert.deepEqual(lijst("BATTERIJ_SCHEMA"), devs.BATTERY_BRANDS.filter((b) => b.schema).map((b) => b.id));
  assert.deepEqual(lijst("BATTERIJ_SCHEMA"), ["growatt"]);

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = { devices: [accu] };
  const html = el.brandHtml_(accu, 0);
  for (const key of ["soc", "charge_power", "discharge_power", "accu_in", "accu_out"]) {
    assert.ok(html.includes(`data-entity-key="${key}"`), `het veld ${key}`);
  }
  for (const key of ["setpoint", "direction", "mode", "charge_limit", "discharge_limit", "temperature", "fan", "energy_in", "energy_out", "capacity"]) {
    assert.ok(!html.includes(`data-entity-key="${key}"`), `geen veld ${key}`);
  }
  assert.ok(!html.includes("data-power"), "geen vermogenssensor met een teken");
  assert.ok(!html.includes("Nodig zodra de coach mag sturen"));
  assert.match(html, /Een Growatt stuurt de coach met een laadschema/, "het merk zegt het");

  const vink = el.controlHtml_({ ...accu, controllable: true }, 0);
  assert.ok(vink.includes('data-field="controllable"'), "het vinkje om te sturen");

  const blokHtml = el.batteryHtml_(accu, 0);
  for (const veld of ["capacity_kwh", "max_charge_w", "max_discharge_w"]) {
    assert.ok(blokHtml.includes(`data-bat-field="${veld}"`), `${veld} als getal`);
  }
  for (const veld of ["rte_percent", "phase", "power_invert", "setpoint_invert", "control_mode", "idle_mode", "self_zero"]) {
    assert.ok(!blokHtml.includes(`data-bat-field="${veld}"`), `geen ${veld}`);
  }
  assert.ok(!blokHtml.includes("onder Instellen"), "en geen verwijzing naar de instellingen van de bewoner");
  assert.equal(el.summary_(accu).text, "Growatt · laadschema");

  // Een Anker houdt alles.
  const anker = el.batteryHtml_({ ...accu, brand: "anker" }, 0);
  assert.ok(anker.includes('data-bat-field="self_zero"') && anker.includes('data-bat-field="max_charge_w"'));
  assert.ok(el.brandHtml_({ ...accu, brand: "anker" }, 0).includes("data-power"));
});

proef("Growatt: van een ander merk naar Growatt laat geen stuurgetal staan, wel het vinkje (v0.123.0, v0.150.0)", async () => {
  const { alleenUitlezen } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const was = {
    id: "g", type: "thuisbatterij", brand: "growatt", controllable: true, entity: "sensor.accu_w",
    entities: { soc: "sensor.soc", setpoint: "number.accu", energy_in: "sensor.in", accu_in: "sensor.accu_in" },
  };
  const nu = alleenUitlezen(was);
  assert.equal(nu.controllable, true, "het vinkje blijft: de coach stuurt hem met een schema");
  assert.equal(nu.entity, "", "de vermogenssensor met een teken gaat eraf, want die gaat bij de coach voor");
  assert.deepEqual(nu.entities, { soc: "sensor.soc", accu_in: "sensor.accu_in" });
  const anker = { ...was, brand: "anker" };
  assert.equal(alleenUitlezen(anker), anker, "een ander merk blijft zoals het is");
});

proef("Growatt: de accustand gekozen, de rest van hetzelfde apparaat vanzelf (v0.123.0)", async () => {
  const { growattVanzelf } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  // Zoals hass.entities ze geeft: per entiteit device_id, platform en translation_key.
  const rij = (id, tk, toestel = "d1", platform = "growatt_server") => [id, { entity_id: id, device_id: toestel, platform, translation_key: tk }];
  const mix = Object.fromEntries([
    rij("sensor.a_soc", "mix_statement_of_charge"),
    rij("sensor.a_laden", "mix_battery_charge"),
    rij("sensor.a_ontladen_w", "mix_battery_discharge_w"),
    rij("sensor.a_ontladen_kw", "mix_battery_discharge_kw"),
    rij("sensor.a_in_vandaag", "mix_battery_charge_today"),
    rij("sensor.a_in", "mix_battery_charge_lifetime"),
    rij("sensor.a_uit_vandaag", "mix_battery_discharge_today"),
    rij("sensor.a_uit", "mix_battery_discharge_lifetime"),
    // Een tweede omvormer met dezelfde sleutels hoort er niet bij.
    rij("sensor.b_laden", "mix_battery_charge", "d2"),
  ]);
  const accu = { type: "thuisbatterij", brand: "growatt", entities: { soc: "sensor.a_soc" } };
  assert.deepEqual(growattVanzelf(accu, mix), {
    charge_power: "sensor.a_laden",
    discharge_power: "sensor.a_ontladen_kw",
    accu_in: "sensor.a_in",
    accu_out: "sensor.a_uit",
  }, "een MIX: het ontladen in kW, en de tellers voor levenslang");

  // Een SPH heeft geen ontladen in kW.
  const sph = { ...mix };
  delete sph["sensor.a_ontladen_kw"];
  assert.equal(growattVanzelf(accu, sph).discharge_power, "sensor.a_ontladen_w");

  // Wat er al staat blijft staan.
  const half = { ...accu, entities: { soc: "sensor.a_soc", charge_power: "sensor.eigen" } };
  assert.equal(growattVanzelf(half, mix).charge_power, undefined);

  // Een accustand van iets anders dan de Growatt-integratie: niets.
  const ander = { ...mix, "sensor.x_soc": { entity_id: "sensor.x_soc", device_id: "d1", platform: "template" } };
  assert.deepEqual(growattVanzelf({ ...accu, entities: { soc: "sensor.x_soc" } }, ander), {});
  assert.deepEqual(growattVanzelf(accu, undefined), {}, "zonder register ook niets");
});

proef("Growatt: laden en ontladen in kW op de energiestroom, en het rendement uit zijn tellers (v0.123.0)", () => {
  const staten = {
    "sensor.g_soc": { state: "68", attributes: { unit_of_measurement: "%" } },
    "sensor.g_laden": { state: "0", attributes: { unit_of_measurement: "kW" } },
    "sensor.g_ontladen": { state: "5.4", attributes: { unit_of_measurement: "kW" } },
  };
  const accu = {
    id: "g", type: "thuisbatterij", brand: "growatt", entity: "", controllable: false, battery: { capacity_kwh: 15.3 },
    entities: { soc: "sensor.g_soc", charge_power: "sensor.g_laden", discharge_power: "sensor.g_ontladen" },
  };
  const r = new LiveSource().sample({ get: (id) => staten[id] }, {
    sources: {}, devices: [accu], battery_state: [{ device: "g", rte_accu: 0.9015 }],
  });
  assert.equal(r.devices[0].batteryWatts, -5400, "5,4 kW ontladen is 5400 W eruit");
  assert.equal(r.devices[0].details.find((d) => d.label === "Rendement")?.text, "ongeveer 90%, gemeten in de accu");
});

// --- Miele: wasmachine en droger (v0.124.0) -----------------------------------------
//
// De eigenaar op 15-10-2026: "Ik wil dat de coach wel weer de apparaten aanmaakt:
// Wasmachine droger en vriezer", en "Starten, zoals vaatwasser", met Miele en Overig.
proef("wasmachine en droger zijn er weer, met Miele en Overig, dezelfde lijst als const.py (v0.124.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  for (const soort of ["wasmachine", "droger"]) {
    assert.ok(devs.DEVICE_TYPES.some((t) => t.id === soort), `${soort} is een type`);
    assert.deepEqual(devs.brandsFor(soort).map((b) => b.id), ["miele", "overig"], `${soort}: Miele en Overig`);
    assert.ok(devs.PROGRAM_TYPES.includes(soort) && devs.RELEASE_TYPES.includes(soort));
  }
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const lijst = (naam) => {
    const blok = bron.slice(bron.indexOf(`${naam}: Final = [`));
    return [...blok.slice(0, blok.indexOf("]")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  };
  assert.deepEqual(lijst("WASMACHINE_BRANDS"), devs.WASMACHINE_BRANDS.map((b) => b.id));
  const programmaTypes = bron.match(/PROGRAMMA_TYPES = \(([^)]*)\)/)[1].match(/"([a-z]+)"/g).map((s) => s.slice(1, -1));
  assert.deepEqual(programmaTypes, devs.PROGRAM_TYPES, "PROGRAMMA_TYPES in const.py en PROGRAM_TYPES in devices.js");
});

// Tot v0.124.0 stond Mitsubishi Electric alleen in het paneel, en weigerde de coach een
// airco met dat merk bij het opslaan. Elk merk dat het paneel aanbiedt moet in ALL_BRANDS.
proef("elk merk dat het paneel aanbiedt neemt de coach aan bij het opslaan (v0.124.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const python = new Set();
  for (const blok of bron.matchAll(/^[A-Z_]+_BRANDS: Final = \[([\s\S]*?)\]/gm)) {
    for (const m of blok[1].matchAll(/"([a-z_]+)"/g)) python.add(m[1]);
  }
  const alle = ["laadpaal", "vaatwasser", "wasmachine", "droger", "vriezer", "koelkast", "thuisbatterij", "airco"]
    .flatMap((soort) => devs.brandsFor(soort).map((b) => `${soort}:${b.id}`));
  const mist = alle.filter((naam) => !python.has(naam.split(":")[1]));
  assert.deepEqual(mist, [], `niet in const.py: ${mist.join(", ")}`);
  assert.ok(/ALL_BRANDS: Final = sorted\(\s*\{[^}]*\*AIRCO_BRANDS/.test(bron), "AIRCO_BRANDS zit in ALL_BRANDS");
});

// Terugleverkosten in vier vormen en Historie per afrekenperiode (v0.135.0). De eigenaar op
// 19-10-2026: "ik wil het zo goed mogelijk hebben". De regels zijn die van prijsopbouw.py
// (test_prijsopbouw.py) en `async_afrekening` in coach.py (proef 176 in test_coach.py).
proef("terugleverkosten in vier vormen, en Historie per afrekenperiode (v0.135.0)", async () => {
  const g = await import("../custom_components/domotiapp_coach/frontend/src/geld.js");
  const v = { feed_in_costs: 0.05 };
  assert.equal(g.kostenPerKwh(v, true), 0.05);
  assert.equal(g.kostenPerKwh({ ...v, feed_in_costs_mode: "overschot" }, true), 0);
  assert.equal(g.kostenPerKwh({ ...v, feed_in_costs_mode: "overschot" }, false), 0.05);
  assert.equal(g.kostenPerKwh({ ...v, feed_in_costs_mode: "schalen" }, false), 0);
  assert.equal(g.kostenPerKwh({ ...v, feed_in_costs_mode: "geen" }, false), 0);
  const schalen = [{ vanaf: 500, per_jaar: 70 }, { vanaf: 0, per_jaar: 0 }, { vanaf: 750, per_jaar: 140 }];
  assert.deepEqual([g.schaalPerJaar(schalen, 499.9), g.schaalPerJaar(schalen, 500), g.schaalPerJaar(schalen, 6800), g.schaalPerJaar([], 1)],
    [0, 70, 140, null], "dezelfde schaal als schaal_per_jaar in prijsopbouw.py");
  // Per afrekenperiode: 75% saldeert, de rest krijgt de vergoeding na saldering.
  const afrekening = {
    perioden: [{ van: "2026-04-01", tot: "2027-01-01", gesaldeerd: 0.75 }, { van: "2025-04-01", tot: "2026-04-01", gesaldeerd: null }],
    schaal: { van: "2026-09-15", tot: "2027-01-01", per_jaar: 73, per_dag: 0.2, kwh: 600 },
  };
  assert.equal(g.aandeelOp(afrekening, new Date(2026, 9, 19, 12)), 0.75);
  assert.equal(g.aandeelOp(afrekening, new Date(2025, 9, 19, 12)), null, "een periode zonder metingen: het vinkje");
  assert.equal(g.aandeelOp(null, new Date(2026, 9, 19)), null);
  const vast = { type: "fixed", netting: true, fixed: { all_in_price: 0.25, feed_in_tariff: 0.12, feed_in_costs: 0.05 } };
  const p = g.prijsOp(vast, { buy: 0.25, feedIn: null }, new Map(), new Date(2026, 9, 19, 12), null, 3600000, 0.75);
  assert.ok(Math.abs(p.terug - (0.75 * 0.20 + 0.25 * 0.07)) < 1e-12, `vast: 75% inkoopprijs min kosten, 25% vergoeding min kosten: ${p.terug}`);
  const zonder = g.prijsOp(vast, { buy: 0.25, feedIn: null }, new Map(), new Date(2026, 9, 19, 12));
  assert.ok(Math.abs(zonder.terug - 0.20) < 1e-12, "zonder afrekening alles gesaldeerd, zoals tot nu");
  const overschot = g.prijsOp({ ...vast, fixed: { ...vast.fixed, feed_in_costs_mode: "overschot" } }, { buy: 0.25 }, new Map(),
    new Date(2026, 9, 19, 12), null, 3600000, 0.75);
  assert.ok(Math.abs(overschot.terug - (0.75 * 0.25 + 0.25 * 0.07)) < 1e-12, `alleen over het overschot: ${overschot.terug}`);
  // De schaal per dag, alleen over de dagen die al voorbij zijn.
  const kosten = g.schaalKosten(afrekening, new Date(2026, 9, 1), new Date(2026, 10, 1), new Date(2026, 9, 11));
  assert.ok(Math.abs(kosten - 10 * 0.2) < 1e-9, `tien dagen van 1 tot 11 oktober: ${kosten}`);
  assert.equal(g.schaalKosten({ schaal: null }, new Date(2026, 9, 1), new Date(2026, 10, 1)), 0);
  const b = g.balans({ rijen: [{ start: new Date(2026, 9, 2), bought: 1, own: 0, sold: 2 }], prijs: () => ({ koop: 0.25, terug: 0.2 }),
    contract: vast, vasteKosten: 2 });
  assert.ok(Math.abs(b.terug - (0.4 - 2)) < 1e-12 && b.vasteKosten === 2, "de schaal gaat van wat teruglevering opleverde af");
  // De opbouw zegt wat de vorm betekent, en Contract heeft de keuze en de tabel.
  const { kostenNoot } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  assert.match(kostenNoot({ kosten_vorm: "schalen" }), /vast bedrag per jaar, in schalen. Wat je schaal kost staat in Historie/);
  assert.equal(kostenNoot({ kosten_vorm: "kwh" }), "");
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Object.create(Contract.prototype).render();
  for (const id of ["fx-kostvorm", "dyn-kostvorm", "fx-schalen", "fx-schalen-tot", "dyn-schalen-tot"]) assert.ok(html.includes(`id="${id}"`), id);
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  assert.deepEqual(
    ["vattenfall", "budget-thuis", "energiedirect"].map((id) => cat.voorstel(id, "fixed")?.velden?.feed_in_costs_mode),
    ["schalen", "schalen", "schalen"], "de catalogus kent de schalen tot 2027");
  assert.equal(cat.voorstel("vattenfall", "fixed").velden.feed_in_scales_until, "2027-01-01");
  const hist = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
  assert.ok(hist.includes('type: "domotiapp_coach/afrekening"') && hist.includes("aandeelOp(this.afrekening_, when)")
    && hist.includes("vasteKosten: schaalKosten(this.afrekening_, start, end)"));
});

// Salderen tot aan wat je afneemt (v0.133.3). De eigenaar op 19-10-2026, bij "Teruglevering
// (je saldeert: je inkoopprijs min de kosten) € 0,1890": "ik had verwacht dat mijn
// teruglevering is: 0,0721-0,052756". Levert het huis over een jaar meer terug dan het
// afneemt, dan zegt de opbouw dat, met de kWh van dat jaar erbij (proef 175 in test_coach.py).
proef("de opbouw zegt of je over je afrekenperiode netto teruglevert, en wat er na 1-1-2027 geldt (v0.134.0)", async () => {
  const { opbouwHtml, jaarNoot } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const jaar = { van: "2026-04-01", afname: 1500, terug: 3200, afname_rest: 700, terug_rest: 200, compleet: true };
  const vast = { soort: "fixed", salderen: true, inkoop: 0.25, terug: 0.124, netto_terug: true, jaar, controle: { status: "vast" } };
  const html = opbouwHtml(vast);
  assert.ok(html.includes("Teruglevering (vergoeding min de kosten)") && !html.includes("je saldeert: je inkoopprijs"), html);
  assert.ok(html.includes("Sinds 1 april nam je 1.500 kWh af en leverde je 3.200 kWh terug")
    && html.includes("700 kWh afname en 200 kWh teruglevering bij")
    && html.includes("krijgt de vergoeding na saldering"), html);
  const afname = opbouwHtml({ ...vast, terug: 0.25, netto_terug: false,
    jaar: { van: "2026-09-15", afname: 350, terug: 170, afname_rest: 1300, terug_rest: 150, compleet: true } });
  assert.ok(afname.includes("je saldeert: je inkoopprijs min de kosten") && afname.includes("Sinds 15 september")
    && afname.includes("Alles wat je teruglevert valt dus weg tegen inkoop"), afname);
  assert.ok(jaarNoot({ ...vast, netto_terug: null, jaar: { ...jaar, compleet: false } }).includes("geen metingen van dezelfde weken vorig jaar"),
    "zonder vorig jaar zegt hij dat hij het niet weet");
  assert.equal(jaarNoot({ ...vast, jaar: null }), "", "zonder begindatum of meter geen noot");
  assert.equal(jaarNoot({ ...vast, salderen: false }), "", "zonder salderen niets uit te leggen");
  // Een vast contract dat over 1 januari 2027 heen loopt.
  const na = opbouwHtml({ ...vast, na_salderen: { vanaf: "2027-01-01", vergoeding: 0.0721, kosten: 0.052756, terug: 0.019344 } });
  assert.ok(na.includes("Teruglevering vanaf 1 januari 2027") && na.includes("€ 0,0721") && na.includes("€ 0,0528")
    && na.includes("€ 0,0193"), na);
  assert.ok(!html.includes("vanaf 1 januari 2027"), "zonder na salderen geen blok");
});

proef("Historie: een vast contract rekent na 1-1-2027 met wat het contract voor daarna zegt (v0.134.0)", () => {
  const twee = { ...VAST, fixed: { all_in_price: 0.24171, feed_in_tariff: 0.124, feed_in_costs: 0,
    feed_in_tariff_after: 0.0721, feed_in_costs_after: 0.052756 } };
  const voor = geld.prijsOp(twee, TARIEF, new Map(), new Date(2026, 9, 19, 12));
  assert.ok(Math.abs(voor.terug - 0.24171) < 1e-9, `met salderen de inkoopprijs min de kosten van nu: ${voor.terug}`);
  const buiten = geld.prijsOp({ ...twee, netting: false }, TARIEF, new Map(), new Date(2026, 9, 19, 12));
  assert.ok(Math.abs(buiten.terug - 0.124) < 1e-9, `zonder salderen de vergoeding van nu: ${buiten.terug}`);
  const na = geld.prijsOp(twee, TARIEF, new Map(), new Date(2027, 0, 1, 12));
  assert.ok(Math.abs(na.terug - (0.0721 - 0.052756)) < 1e-9, `${na.terug}`);
  const leeg = { ...twee, fixed: { ...twee.fixed, feed_in_tariff_after: null, feed_in_costs_after: "" } };
  assert.ok(Math.abs(geld.prijsOp(leeg, TARIEF, new Map(), new Date(2027, 0, 1, 12)).terug - 0.124) < 1e-9, "leeg houdt het bedrag van ervoor");
  const nul = { ...twee, fixed: { ...twee.fixed, feed_in_tariff_after: 0, feed_in_costs_after: 0 } };
  assert.equal(geld.prijsOp(nul, TARIEF, new Map(), new Date(2027, 0, 1, 12)).terug, 0, "nul is een bedrag, geen leeg veld");
  assert.deepEqual(geld.vasteTeruglevering(twee.fixed, new Date(2026, 11, 31, 23)), { vergoeding: 0.124, kosten: 0 });
  assert.deepEqual(geld.vasteTeruglevering(twee.fixed, new Date(2027, 0, 1, 0)), { vergoeding: 0.0721, kosten: 0.052756 });
});

// Prijskleuren naar de bekende prijzen (v0.133.1). De bewoner van de eerste woning op
// 19-10-2026: "relatief gezien naar de spread op de dag", en "Worden de nieuwe prijzen om
// 14u bekend, dan past ie zijn kleurstelling aan. Het kán dan zo zijn dat een kolom die
// om 13.59 nog groen was, rood wordt, omdat de prijzen morgen veel lager zijn."
proef("prijskleuren naar de bekende prijzen: groen blijft niet groen als morgen goedkoper is (v0.133.1)", async () => {
  const { prijsGrenzen, level } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const uur = (h) => new Date(2026, 9, 20, h);
  const rij = (h, prijs) => ({ start: uur(h), end: uur(h + 1), price: prijs });
  const vandaag = [rij(10, 0.50), rij(11, 0.40), rij(12, 0.38), rij(13, 0.45), rij(18, 0.47), rij(19, 0.46)];
  const nu = new Date(2026, 9, 20, 11, 30);
  // Vast: alles boven 0,30 is rood.
  assert.equal(level(0.38, prijsGrenzen({ low: 0.2, high: 0.3 }, vandaag, nu)(), true), "bad");
  // Naar de bekende prijzen: 0,38 is het goedkoopste van wat nog komt, dus groen.
  const relatief = prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, vandaag, nu);
  assert.equal(level(0.38, relatief(), true), "good", JSON.stringify(relatief()));
  assert.equal(level(0.47, relatief(), true), "bad");
  assert.ok(Math.abs(relatief().low - (0.38 + 0.09 / 3)) < 1e-12, "het uur van 10:00 is voorbij en telt niet mee");
  // Om 14:00 komen de prijzen van morgen erbij, en die zijn veel lager: 0,38 wordt rood.
  const morgen = [...vandaag, ...[0.12, 0.10, 0.15, 0.20].map((p, i) => ({ start: new Date(2026, 9, 21, 1 + i), end: new Date(2026, 9, 21, 2 + i), price: p }))];
  const later = prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, morgen, new Date(2026, 9, 20, 11, 30));
  assert.equal(level(0.38, later(), true), "bad", "naast een goedkope nacht is 0,38 duur");
  assert.equal(level(0.10, later(), true), "good");
  assert.deepEqual(prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, [], nu)(), { low: 0.2, high: 0.3 }, "zonder prijzen de vaste grenzen");
  const vk = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf8");
  assert.ok(vk.includes('id="prijs-relatief"') && vk.includes("thresholds: { price: { relative: event.target.checked } }"));
  for (const bestand of ["vooruitblik.js", "components/price-chart.js", "views/overview.js"]) {
    const bron = readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/src/${bestand}`, import.meta.url), "utf8");
    assert.ok(bron.includes("prijsGrenzen("), `${bestand} kleurt met prijsGrenzen`);
  }
});

// De vooruitblik op het overzicht (v0.133.0). De eigenaar op 19-10-2026: "Dan zie je in
// één oogopslag wat er toekomstig gaat gebeuren, en krijg je een visuele bevestiging of je
// ingestelde prioriteiten ook kloppen." De vorm van de gegevens is die van `vooruitblik`
// in coach.py (proef 174 in test_coach.py).
proef("de vooruitblik: per uur de prijs, de zon, het huis en elk plan, in de volgorde van de voorrang (v0.133.0)", async () => {
  const vb = await import("../custom_components/domotiapp_coach/frontend/src/vooruitblik.js");
  const data = {
    van: "2026-10-18T18:00:00", tot: "2026-10-18T22:00:00",
    prijzen: [
      { start: "2026-10-18T18:00:00", end: "2026-10-18T18:15:00", price: 0.40, feed_in: 0.30 },
      { start: "2026-10-18T18:15:00", end: "2026-10-18T19:00:00", price: 0.44, feed_in: 0.32 },
      { start: "2026-10-18T19:00:00", end: "2026-10-18T20:00:00", price: 0.46, feed_in: null },
    ],
    zon: { "2026-10-18T18:00:00": 0.4 }, huis: { "2026-10-18T18:00:00": 0.6, "2026-10-18T19:00:00": 0.8 },
    apparaten: [
      { id: "b", type: "thuisbatterij", blokken: [
        { start: "2026-10-18T18:00:00", end: "2026-10-18T18:30:00", kw: -1.0, wat: "Nul op de meter", soc: 61 },
        { start: "2026-10-18T18:30:00", end: "2026-10-18T19:00:00", kw: -2.0, wat: "Handelen", soc: 55 },
      ] },
      { id: "p", type: "laadpaal", blokken: [
        { start: "2026-10-18T18:00:00", end: "2026-10-18T19:00:00", kw: 0, wat: "wacht", why: "duurder dan nodig" },
        { start: "2026-10-18T21:00:00", end: "2026-10-18T22:00:00", kw: 11, zon_kw: 0, accu_kw: 1, wat: "laadt" },
      ] },
      { id: "v", type: "vaatwasser", blokken: [{ start: "2026-10-18T20:30:00", end: "2026-10-18T21:30:00", kw: null, wat: "start, Katoen" }] },
    ],
    voorrang_zon: ["p", "b"], voorrang_plan: ["b", "p"],
  };
  const uren = vb.vooruitUren(data);
  assert.equal(uren.length, 4, "18, 19, 20 en 21 uur");
  assert.ok(Math.abs(uren[0].prijs - (0.40 * 0.25 + 0.44 * 0.75)) < 1e-12, "het tijdgewogen gemiddelde van de kwartieren");
  assert.equal(uren[2].prijs, null, "een uur zonder prijs blijft zonder");
  assert.equal(uren[1].terug, null, "een terugleverprijs die er niet is ook");
  assert.equal(uren[0].zon, 0.4);
  assert.equal(uren[1].huis, 0.8);
  const accu = uren[0].apparaten.b;
  assert.ok(Math.abs(accu.kw - (-1.5)) < 1e-12 && accu.soc === 55, `de batterij: het gemiddelde vermogen en de accustand aan het eind: ${JSON.stringify(accu)}`);
  assert.equal(uren[2].apparaten.v.onbekend, true, "een onbekend verbruik blijft onbekend");
  assert.deepEqual(vb.volgorde(data), ["p", "b", "v"], "eerst de voorrang bij zon, dan bij planningen, dan de rest");
  const zichtbaar = { prijs: true, zon: true, huis: true, soc: true, p: true, b: true, v: true };
  const labels = new Map([["p", "Laadpaal"], ["b", "Thuisbatterij"], ["v", "Vaatwasser"]]);
  const soorten = new Map([["p", "laadpaal"], ["b", "thuisbatterij"], ["v", "vaatwasser"]]);
  const regels = vb.momentRegels(uren[0], { ids: vb.volgorde(data), labels, soorten, zichtbaar }).map((r) => r.tekst);
  assert.deepEqual(regels, ["Zon: 0,4 kW verwacht", "Huis: 0,6 kW verwacht", "Laadpaal: wacht, duurder dan nodig",
    "Thuisbatterij: Handelen, 1,5 kW eruit, naar 55%", "Vaatwasser: niets gepland"], JSON.stringify(regels));
  const later = vb.momentRegels(uren[3], { ids: vb.volgorde(data), labels, soorten, zichtbaar }).map((r) => r.tekst);
  assert.ok(later.includes("Laadpaal: laadt 11,0 kW (1,0 uit de batterij)"), JSON.stringify(later));
  assert.ok(vb.momentRegels(uren[2], { ids: ["v"], labels, soorten, zichtbaar }).some((r) => r.tekst === "Vaatwasser: start, Katoen"),
    "zonder verbruik geen kW");
  // Een programma met verbruik zegt waar het vandaan komt, zoals de laadpaal (v0.299.0, de accu als derde bron).
  const vw = vb.vooruitUren({ van: "2026-10-18T02:00:00", tot: "2026-10-18T04:00:00", prijzen: [], apparaten: [
    { id: "v", type: "vaatwasser", blokken: [
      { start: "2026-10-18T02:00:00", end: "2026-10-18T02:30:00", kw: 1.6, zon_kw: 0, accu_kw: 1.6, wat: "start, Eco 50" },
      { start: "2026-10-18T02:30:00", end: "2026-10-18T03:00:00", kw: 0.8, zon_kw: 0, accu_kw: 0.4, wat: "start, Eco 50" },
      { start: "2026-10-18T03:00:00", end: "2026-10-18T04:00:00", kw: 0.2, zon_kw: 0, accu_kw: 0, wat: "start, Eco 50" },
    ] }] });
  const vwRegels = (u) => vb.momentRegels(u, { ids: ["v"], labels, soorten, zichtbaar }).map((r) => r.tekst);
  assert.deepEqual(vwRegels(vw[0]), ["Vaatwasser: start, Eco 50, 1,2 kW (1,0 uit de batterij)"], JSON.stringify(vwRegels(vw[0])));
  assert.deepEqual(vwRegels(vw[1]), ["Vaatwasser: start, Eco 50, 0,2 kW"], "van het net: geen bron erbij");
  const staart = vb.vooruitUren({ van: "2026-10-18T03:00:00", tot: "2026-10-18T04:00:00", prijzen: [], apparaten: [
    { id: "v", type: "vaatwasser", blokken: [{ start: "2026-10-18T03:00:00", end: "2026-10-18T04:00:00", kw: 0, zon_kw: 0, accu_kw: 0, wat: "start, Eco 50" }] }] });
  assert.deepEqual(vwRegels(staart[0]), ["Vaatwasser: start, Eco 50"], "de staart zonder verbruik: geen 0,0 kW");
  const zonderHuis = vb.momentRegels(uren[0], { ids: [], labels, soorten, zichtbaar: { ...zichtbaar, huis: false } }).map((r) => r.tekst);
  assert.ok(!zonderHuis.some((t) => t.startsWith("Huis")), "een uitgezette laag staat er niet");
  const s = vb.schalen(uren, { ids: vb.volgorde(data), zichtbaar });
  assert.ok(s.boven >= 11 && Math.abs(s.onder - 1.5) < 1e-12, JSON.stringify(s));
  const svg = vb.vooruitSvg(uren, { ids: vb.volgorde(data), soorten, zichtbaar, drempels: { low: 0.2, high: 0.3 }, gekozen: 1 });
  assert.ok(svg.includes('width="104"') && svg.includes('class="gekozen" x="26"'), "een kolom per uur");
  assert.ok(!svg.includes('class="soc"'), "een accustand van één uur is nog geen lijn");
  assert.ok(svg.includes("var(--dac-bad)"), "een prijs boven de grens in rood");
  // De kaart op het overzicht, direct onder de coach, ook voor wie de volgorde al eens veranderde.
  const store = {};
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  const layout = await import("../custom_components/domotiapp_coach/frontend/src/layout.js");
  assert.equal(layout.OVERVIEW_CARDS[1].id, "vooruit");
  store["dac-overview-layout"] = JSON.stringify([{ id: "flow" }, { id: "coach" }, { id: "tiles", hidden: true }]);
  assert.deepEqual(layout.effectiveLayout().map((c) => c.id), ["flow", "coach", "vooruit", "tiles", "phases", "meters", "steerable"],
    "een nieuwe kaart komt na zijn voorganger, niet achteraan");
  const ov = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(ov.includes('data-card="vooruit"') && ov.includes('type: "domotiapp_coach/forecast"'));
});

// Werkbon gasprijs-met-rendement (v0.303.0): in een klantwoning stond op 28-12-2026 onder het veld "€ 0,12 per kWh
// warmte" en in Reken uit "€ 0,142", met gas € 1,18 en een rendement van 85%. De bewoner: "De berekening van gisteren
// kwam uit op ruim € 0,14, maar hij blijft in tekst zeggen € 0,12."
proef("boiler: de zin onder de grens rekent met het rendement, en zegt het als de grens ervan afwijkt (v0.303.0)", async () => {
  const vk = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const gas = { m3: 1.18, dynamisch: false, land: "NL" };
  assert.match(vk.gasZin(gas, 85), /^Gas kost je € 1,18 per m³: met je ketel \(85%\) is dat € 0,14 per kWh warm water\. Boven je grens/);
  assert.match(vk.gasZin(gas), /dat is € 0,12 per kWh warmte, plus het verlies van je ketel/, "zonder rendement zoals het was");
  assert.match(vk.gasZin(gas, 150), /€ 0,12 per kWh warmte/, "een rendement dat niet kan telt niet");
  assert.match(vk.gasZin({ m3: null, dynamisch: true, land: "NL" }, 85), /^Je gas is dynamisch/, "dynamisch zoals het was");
  assert.match(vk.gasZin({ m3: 0.9, dynamisch: false, land: "PT" }, 85), /per kWh warmte/, "in Portugal geen 9,77 kWh per m³");
  // De grens naast Reken uit: meer dan een halve cent ernaast is een zin, anders niets.
  assert.equal(vk.gasGrensZin(gas, 85, 0.16),
    "Je grens staat op € 0,16, Reken uit komt op € 0,14. Daartussen warmt de boiler van het net terwijl gas goedkoper is.");
  assert.equal(vk.gasGrensZin(gas, 85, 0.142), "", "gelijk aan Reken uit");
  assert.equal(vk.gasGrensZin(gas, 85, 0.146), "", "binnen een halve cent");
  assert.equal(vk.gasGrensZin(gas, 85, 0.12),
    "Je grens staat op € 0,12, Reken uit komt op € 0,14. Daartussen maakt de ketel het warme water terwijl stroom goedkoper is.");
  assert.equal(vk.gasGrensZin(gas, null, 0.16), "", "zonder rendement geen vergelijking");
  assert.equal(vk.gasGrensZin(gas, 85, null), "", "zonder grens niets");
  assert.equal(vk.gasGrensZin({ m3: null, dynamisch: true, land: "NL" }, 85, 0.16), "", "dynamisch: de grens volgt de dag");
  // Met het stilstandverlies, zoals Overnemen het zou zetten: 0,6 × 0,142 = 0,085.
  assert.match(vk.gasGrensZin(gas, 85, 0.142, { verbruik_kwh_h: 0.3, stil_kwh_h: 0.12 }), /^Je grens staat op € 0,14, Reken uit komt op € 0,09\./);
  // In Instellen: de zin onder het veld, en de grenszin die bij elke verfbeurt meekomt.
  const boiler = { id: "b", type: "boiler", boiler: { grid_below: 0.16, gas_efficiency: 85 } };
  const html = vk.voorkeurHtml(boiler, { heatW: 2400, gas });
  assert.ok(html.includes("met je ketel (85%) is dat € 0,14 per kWh warm water") && html.includes("data-vk-gasgrens"));
  const span = { textContent: "", hidden: true };
  const veld = { value: "0.13", dataset: { vkBoiler: "grid_below" } };
  const root = { querySelectorAll: () => [],
    querySelector: (k) => (k === "[data-vk-gasgrens]" ? span : k === '[data-vk-boiler="grid_below"]' ? veld : null) };
  const contract = { gas: { type: "fixed", price: 1.18 } };
  vk.vulVoorkeuren(root, boiler, null, contract);
  assert.equal(span.hidden, false);
  assert.match(span.textContent, /^Je grens staat op € 0,16, Reken uit komt op € 0,14/);
  vk.vulVoorkeuren(root, boiler, veld, contract);
  assert.match(span.textContent, /^Je grens staat op € 0,13/, "het veld waar iemand in typt telt met zijn eigen waarde");
  vk.vulVoorkeuren(root, { ...boiler, boiler: { grid_below: 0.142, gas_efficiency: 85 } }, null, contract);
  assert.equal(span.hidden, true, "gelijk: geen zin");
  const sheet = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js", import.meta.url), "utf-8");
  assert.equal((sheet.match(/this\.geleerd_\(\)\);?\n/g) ?? []).length, 2, "beide aanroepen van vulVoorkeuren krijgen het geleerde");
});

// "Wat gaat hij doen" voor de boiler en een apparaat met een programma (v0.133.0), zoals in een
// de laadpaal en de batterij. De eigenaar op 18-10-2026: "Zou bij zowel batterij, als ev
// laden, als boiler, etc op dezelfde manier weergegeven mogen worden."
proef("Wat gaat hij doen: de boiler en een programma in dezelfde prijsgrafiek (v0.133.0)", async () => {
  const { apparaatVooruit } = await import("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js");
  const nu = new Date(2026, 9, 18, 18, 20);
  const rijen = [12, 13, 14, 21, 22, 23].map((h) => ({
    start: new Date(2026, 9, 18, h), end: new Date(2026, 9, 18, h + 1), price: h >= 21 ? 0.20 + (h - 21) * 0.01 : 0.40,
  }));
  const boiler = apparaatVooruit({ kind: "boiler", needed_kwh: 3.2, blokken: [
    { start: "2026-10-18T22:00:00", end: "2026-10-18T23:00:00", kwh: 2.0 },
    { start: "2026-10-18T23:00:00", end: "2026-10-19T00:00:00", kwh: 1.84 },
  ] }, rijen, nu);
  assert.deepEqual(boiler.kop.map((k) => k[1]), ["3,2 kWh", "2 blokken", "22:00"]);
  assert.equal(boiler.kop[2][2], "vandaag");
  assert.deepEqual(boiler.rijen.map((r) => r.groen), [false, true, true], "de uren van vandaag die nog komen, groen waar hij verwarmt");
  assert.equal(boiler.uren[0].tijd, "22:00 tot 23:00");
  assert.equal(boiler.uren[0].prijs, "€ 0,210");
  assert.equal(boiler.uren[0].wat, "verwarmt, 2,0 kWh");
  assert.equal(boiler.woorden.groen, "Verwarmen");
  const vw = apparaatVooruit({ kind: "programma", starts_at: "2026-10-18T21:30:00", program_minutes: 90, program_label: "Eco 50 °C" }, rijen, nu);
  assert.deepEqual(vw.kop.map((k) => k[1]), ["Eco 50 °C", "21:30", "rond 23:00"]);
  assert.deepEqual(vw.rijen.map((r) => r.groen), [true, true, false], "21 en 22 uur groen");
  assert.equal(vw.uren[0].wat, "start, Eco 50 °C");
  const loopt = apparaatVooruit({ kind: "programma", running: true, started_at: "2026-10-18T18:00:00", ends_at: "2026-10-18T19:10:00" }, [], nu);
  assert.equal(loopt.kop[1][0], "Begonnen");
  assert.equal(loopt.uren[0].wat, "draait");
  assert.equal(loopt.rijen.length, 0, "zonder prijzen geen grafiek, wel de vakken");
  const onbekend = apparaatVooruit({ kind: "programma", starts_at: "2026-10-19T09:00:00" }, rijen, nu);
  assert.equal(onbekend.kop[2][1], "onbekend", "zonder duur geen verzonnen eindtijd");
  assert.equal(onbekend.kop[1][2], "morgen");
  assert.equal(apparaatVooruit({ kind: "boiler", blokken: [] }, rijen, nu), null);
  assert.equal(apparaatVooruit({ kind: "airco" }, rijen, nu), null, "een airco heeft geen plan");
});

// Werkbon wat-gaat-hij-doen-altijd (v0.303.0): een klantwoning op 29-12-2026 om 17:05, een boiler boven de grens tot
// 18:00 met zes blokken voor 06:45 de volgende ochtend in `blokken_later`, en geen knop. Een bewoner: "Eigenlijk elk
// stuurbaar apparaat zou deze button mogen hebben."
proef("Wat gaat hij doen: de boiler met alleen blokken voor later, met de grens als lijn (v0.303.0)", async () => {
  const { apparaatVooruit } = await import("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js");
  const { prijsBalken, prijsSvg } = await import("../custom_components/domotiapp_coach/frontend/src/prijsgrafiek.js");
  const nu = new Date(2026, 11, 29, 17, 5);
  const rijen = Array.from({ length: 14 }, (_, u) => ({
    start: new Date(2026, 11, 29, 17 + u), end: new Date(2026, 11, 29, 18 + u), price: [24, 26, 27, 28].includes(17 + u) ? 0.12 : 0.29,
  }));
  const later = [0, 2, 3, 4].map((h) => ({ start: new Date(2026, 11, 30, h).toISOString(), end: new Date(2026, 11, 30, h + 1).toISOString(),
    kwh: 1.85, voor: new Date(2026, 11, 30, 6, 45).toISOString() }));
  const b = apparaatVooruit({ kind: "boiler", rule: "gasgrens", blokken: null, blokken_later: later, grid_below: 0.16, needed_kwh: 0 }, rijen, nu);
  assert.ok(b, "met alleen blokken voor later is er een plan");
  assert.deepEqual(b.kop.map((k) => k[1]), ["06:45", "4 blokken", "00:00"]);
  assert.equal(b.kop[0][0], "Klaar om", "alleen beurten voor later: de klaar-tijd waarvoor, niet Nodig");
  assert.equal(b.kop[2][2], "morgen");
  assert.equal(b.uren[0].wat, "verwarmt voor morgen 06:45, 1,9 kWh");
  assert.deepEqual(b.rijen.filter((r) => r.groen).map((r) => new Date(r.start).getHours()), [0, 2, 3, 4]);
  assert.equal(b.grens, 0.16);
  // Ook naast een blok van nu, op volgorde; een blok dat voorbij is valt weg.
  const beide = apparaatVooruit({ kind: "boiler", blokken: [{ start: new Date(2026, 11, 29, 17).toISOString(), end: new Date(2026, 11, 29, 18).toISOString(), kwh: 1 },
    { start: new Date(2026, 11, 29, 15).toISOString(), end: new Date(2026, 11, 29, 16).toISOString(), kwh: 1 }], blokken_later: later.slice(0, 1) }, rijen, nu);
  assert.deepEqual(beide.uren.map((u) => u.wat), ["verwarmt, 1,0 kWh", "verwarmt voor morgen 06:45, 1,9 kWh"]);
  // De grens als lijn in de grafiek, ook als hij boven elke prijs ligt.
  const berekend = prijsBalken(b.rijen, { grens: 0.16 });
  assert.ok(Number.isFinite(berekend.grensY) && berekend.grensY > 0 && berekend.grensY < berekend.nul);
  assert.ok(prijsBalken(b.rijen.map((r) => ({ ...r, price: 0.05 })), { grens: 0.16 }).stappen.at(-1).waarde >= 0.16);
  assert.equal(prijsBalken(b.rijen).grensY, null, "zonder grens geen lijn");
  const nep = { createElementNS: () => ({ attrs: {}, kinderen: [], textContent: "",
    setAttribute(k, v) { this.attrs[k] = v; }, append(...x) { this.kinderen.push(...x); } }) };
  const svg = prijsSvg(berekend, nep);
  assert.ok(svg.kinderen.some((c) => c.attrs.class === "grens"), "de lijn in de svg");
  assert.ok(!prijsSvg(prijsBalken(b.rijen), nep).kinderen.some((c) => c.attrs.class === "grens"));
});

proef("Wat gaat hij doen zonder plan: de prijzen en de reden in woorden, bij elk soort apparaat (v0.303.0)", async () => {
  const { zonderPlan } = await import("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js");
  const nu = new Date(2026, 11, 29, 17, 5);
  const rijen = [16, 17, 18, 19].map((h) => ({ start: new Date(2026, 11, 29, h), end: new Date(2026, 11, 29, h + 1), price: 0.2 + h / 100 }));
  const boiler = zonderPlan({ kind: "boiler", rule: "gasgrens", grid_below: 0.16, blokken: null, blokken_later: [] }, rijen, nu);
  assert.equal(boiler.tekst, "Geen uur onder je grens van € 0,16: de ketel maakt het warme water.");
  assert.equal(boiler.grens, 0.16);
  assert.deepEqual(boiler.rijen.map((r) => new Date(r.start).getHours()), [17, 18, 19], "van nu tot het eind van de prijzen");
  assert.ok(boiler.rijen.every((r) => !r.groen));
  assert.equal(zonderPlan({ kind: "boiler", rule: "genoeg" }, rijen, nu).tekst, "Er staat nu geen beurt gepland.");
  assert.equal(zonderPlan({ kind: "programma", rule: "not-released" }, rijen, nu).tekst,
    "Wacht tot je hem vrijgeeft. Dan kiest de coach het goedkoopste moment om te starten.");
  assert.equal(zonderPlan({ kind: "laden", rule: "disconnected", plan_ahead: { blocks: [] } }, rijen, nu).tekst,
    "Er is geen auto aangesloten. Zodra hij aan de paal hangt, rekent de coach uit wanneer hij laadt.");
  assert.equal(zonderPlan({ kind: "laden", rule: "cheapest-hour", plan_ahead: { blocks: [{}] } }, rijen, nu), null, "een paal met een plan: de tijdlijn");
  assert.match(zonderPlan({ kind: "airco", run_on: "zon" }, rijen, nu).tekst, /of er zon over is\.$/);
  assert.match(zonderPlan({ kind: "airco", run_on: "beide" }, rijen, nu).tekst, /zon over is of het uur goedkoop is/);
  assert.equal(zonderPlan({ kind: "batterij" }, rijen, nu), null, "een batterij heeft haar eigen pop-up");
  assert.equal(zonderPlan({ kind: "boiler" }, [], nu).rijen.length, 0, "zonder prijzen geen grafiek, wel de reden");
  // De pop-up zelf: een paal zonder auto tekent de reden, en geen tijdlijn van een oud plan.
  const { el, knopen } = vooruitScherm(null);
  el.besluit_ = { kind: "laden", rule: "disconnected", plan_ahead: { blocks: [] } };
  el.paint_();
  const vak = knopen.get("#vooruit-uren").kinderen;
  assert.equal(vak.length, 1);
  assert.equal(vak[0].className, "leeg");
  assert.match(vak[0].textContent, /^Er is geen auto aangesloten\./);
  assert.match(knopen.get("#vooruit-voet").textContent, /^Dit zijn de prijzen/);
  assert.equal(knopen.get("#vooruit-kop").kinderen.length, 0);
});

proef("de knop Wat gaat hij doen staat bij elk apparaat dat de coach stuurt, niet bij wat hij alleen uitleest (v0.303.0)", () => {
  const boiler = { id: "d2", type: "boiler", name: "Boiler", controllable: true, entities: {}, details: [] };
  const paal = { id: "d2", type: "laadpaal", name: "Laadpaal", brand: "easee", controllable: true, entities: {}, details: [] };
  const airco = { id: "d2", type: "airco", name: "Airco", controllable: true, entities: {}, details: [] };
  const accu = { id: "d2", type: "thuisbatterij", name: "Accu", brand: "anker", controllable: true, entities: {}, details: [] };
  assert.equal(kaartKnoppen({ missed: null }).vooruit, false, "een vaatwasser die niet vrijgegeven is");
  assert.equal(kaartKnoppen({ missed: null, apparaat: boiler, besluit: { kind: "boiler", rule: "gasgrens", blokken: null, blokken_later: [] } }).vooruit,
    false, "een boiler zonder blok");
  assert.equal(kaartKnoppen({ missed: null, apparaat: paal, besluit: { kind: "laden", rule: "disconnected" } }).vooruit, false, "een paal zonder auto");
  assert.equal(kaartKnoppen({ missed: null, apparaat: airco, besluit: { kind: "airco", rule: "zon" } }).vooruit, false, "een airco");
  assert.equal(kaartKnoppen({ missed: null, apparaat: accu, besluit: { kind: "batterij", rule: "x", level: "read", hours: [] } }).vooruit,
    true, "een batterij die de coach alleen uitleest");
});

// Het jaar in Historie met een startmaand (v0.132.0), zodat het met het contract
// gelijkloopt. Wat vandaag is hangt van de klok af, dus de proef rekent per maand na
// dat het jaar in die maand begint en vandaag erin valt.
proef("Historie: het jaar begint in de gekozen maand, en vandaag valt erin (v0.132.0)", async () => {
  const { periodStart, periodEnd, periodLabel } = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const nu = new Date();
  for (let maand = 1; maand <= 12; maand++) {
    const van = periodStart("year", 0, maand);
    const tot = periodEnd("year", van);
    assert.equal(van.getMonth(), maand - 1, `begint in maand ${maand}`);
    assert.equal(van.getDate(), 1);
    assert.ok(van <= nu && nu < tot, `vandaag valt in het jaar vanaf maand ${maand}: ${van.toISOString()}`);
    const vorig = periodStart("year", -1, maand);
    assert.equal(vorig.getFullYear(), van.getFullYear() - 1, "een jaar terug");
  }
  assert.equal(periodStart("year", 0).getMonth(), 0, "zonder keuze januari, zoals altijd");
  assert.equal(periodLabel("year", new Date(2026, 6, 1)), "juli 2026 tot juni 2027");
  assert.equal(periodLabel("year", new Date(2026, 0, 1)), "2026", "een kalenderjaar blijft een jaartal");
  const vk = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf8");
  assert.ok(vk.includes('id="jaar-start"') && vk.includes("year_start_month: Number(event.target.value)"));
  const hist = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
  assert.ok(!hist.includes("periodStart(this.period_, this.offset_)"), "elke periode in Historie gaat via periodeStart_");
});

// Teruglevering tegen een vast bedrag (v0.132.0): de opbouw toont het bedrag en de kosten.
proef("de opbouw van een vaste terugleververgoeding (v0.132.0)", async () => {
  const { opbouwHtml } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const html = opbouwHtml({ soort: "dynamic", salderen: false, inkoop: { markt: 0.15, belasting: 0.09161, opslag: 0.02, subtotaal: 0.26161, btw_procent: 21, btw: 0.0549, totaal: 0.3165 },
    terug: { bedrag: 0.06, salderen: false, basis: 0.07, kosten: 0.01, vergoeding: 0, bonus: 0, vast: true },
    controle: { status: "onbekend", blokken: 0 } });
  assert.ok(html.includes("Vaste terugleververgoeding") && html.includes("0,0700") && html.includes("0,0600"), html);
  const terugDeel = html.slice(html.indexOf("Teruglevering nu"));
  assert.ok(!terugDeel.includes("Kale marktprijs") && terugDeel.includes("uit je contract"), "geen marktprijs in de teruglevering");
  const contract = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/contract.js", import.meta.url), "utf8");
  assert.ok(contract.includes('data-terug="fixed"') && contract.includes('id="dyn-feedfixed"'));
});

// De koelkast (v0.131.0): net als de vriezer uitlezen en melden, met een grens van
// 10 °C. De eigenaar op 19-10-2026: "boven de 10 graden".
proef("de koelkast: een soort naast de vriezer, Miele en Overig, alleen meldingen, 10 °C (v0.131.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  assert.ok(devs.DEVICE_TYPES.some((t) => t.id === "koelkast" && t.icon === "koelkast"));
  assert.deepEqual(devs.brandsFor("koelkast").map((b) => [b.id, b.readOnly]), [["miele", true], ["overig", true]]);
  const koel = { id: "k", type: "koelkast", brand: "miele", entities: {} };
  assert.equal(devs.isReadOnly(koel), true, "de coach stuurt hem niet");
  assert.ok(devs.brandMeta(koel).fields.find((f) => f.key === "temperature").hint.includes("warmer dan 10 °C"));
  assert.ok(devs.koelUitleg("koelkast").includes("de koelkast") && devs.koelUitleg("koelkast").includes("10 °C"));
  assert.ok(devs.koelUitleg("vriezer").includes("-15 °C"), "de vriezer houdt zijn grens");
  assert.equal(devs.koelUitleg("airco"), "");
  // Dezelfde soorten als const.py, in dezelfde volgorde, anders weigert het opslaan.
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const blok = bron.slice(bron.indexOf("DEVICE_TYPES: Final = ["));
  const python = [...blok.slice(0, blok.indexOf("]")).matchAll(/^\s*"([a-z_]+)",/gm)].map((m) => m[1]);
  assert.deepEqual(devs.DEVICE_TYPES.map((t) => t.id), python, "DEVICE_TYPES in devices.js en const.py");
  const coach = readFileSync(new URL("../custom_components/domotiapp_coach/coach.py", import.meta.url), "utf8");
  assert.ok(coach.includes('"koelkast": ("de koelkast", KOELKAST_GRENS_C)') && coach.includes("KOELKAST_GRENS_C = 10.0"));
});

proef("Miele: de velden, de vrijgave, het programma op de machine en geen tabel vooraf (v0.124.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const was = { id: "w", type: "wasmachine", brand: "miele", name: "", controllable: true, entity: "",
                energy_entity: "", entities: {} };
  const nodig = devs.brandEntityFields(was).filter((f) => f.needed).map((f) => f.key);
  assert.deepEqual(nodig, ["status", "program", "remaining", "start"]);
  assert.equal(devs.canSteer(was), true, "Miele drukt zelf op Starten");
  assert.equal(devs.canSkipRelease(was), true, "deur en startknop: deur dicht kan de vrijgave zijn");
  assert.equal(devs.releaseCopy(was).short, "Mag draaien", "geen 'Ingeruimd', net als de kaart van DomotiApp Lovelace");
  assert.equal(devs.releaseCopy({ type: "vaatwasser" }).short, "Ingeruimd");
  assert.deepEqual(devs.programPicker({ ...was, entities: { program: "sensor.w_programma" } }),
                   { kind: "machine", entityId: "sensor.w_programma" });
  assert.deepEqual(devs.defaultPrograms(was), [], "geen opgave van de fabrikant");
  assert.equal(devs.defaultPrograms({ type: "vaatwasser" }).length, devs.DISHWASHER_PROGRAMS.length);
  assert.equal(devs.isManualProgram({ ...was, brand: "overig" }), true, "Overig is op een meetstekker");
  assert.deepEqual(devs.programsFor({ ...was, brand: "overig" }), [], "ook zonder vaatwasserprogramma's");

  // Een gemeten Miele-programma: de naam en de duur uit de meting.
  const settings = { program_measured: [{ device: "w", key: "cottons", label: "Katoen", minutes: 95, kwh: 1.2, peak_w: 0, profile: [], runs: 2 }] };
  const prog = devs.programOf(was, "cottons", settings);
  assert.equal(prog?.label, "Katoen");
  assert.equal(prog?.minutes, 95);
  assert.equal(devs.programOf(was, "cottons_eco", settings), undefined, "een ander programma is niet gemeten");

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = { devices: [was], program_measured: [] };
  let html = el.brandHtml_(was, 0);
  // De energieteller staat bij elk apparaat bovenaan; bij Miele zonder "(optioneel)".
  const teller = el.energyHtml_(was, 0);
  assert.ok(teller.includes("Energieteller</label>") && teller.includes("Zonder vermogenssensor telt de coach hieruit"),
            "bij Miele is de energieteller waar hij het verbruik uit telt");
  assert.ok(el.energyHtml_({ ...was, brand: "overig" }, 0).includes("Energieteller (optioneel)"));
  assert.ok(!html.includes("data-energy"), "niet nog een keer bij het merk");
  assert.ok(html.includes("Er is nog niets gemeten"), "geen tabel vooraf");
  assert.ok(!html.includes("Eco 50"), "geen vaatwasserprogramma's");
  el.draft_ = { devices: [was], ...settings };
  html = el.brandHtml_(was, 0);
  assert.ok(html.includes("Katoen") && html.includes("2 beurten") && html.includes('data-prog-forget="cottons"'),
            "een gemeten programma staat erin, te wissen");
  assert.ok(!html.includes("data-prog-add"), "niets toe te voegen: de machine noemt ze zelf");

  // Overig: een eigen tabel, leeg om mee te beginnen, zonder "Opgaven terugzetten".
  const dom = { ...was, brand: "overig", entity: "sensor.w_w", programs: [] };
  el.draft_ = { devices: [dom], program_measured: [] };
  html = el.brandHtml_(dom, 0);
  assert.ok(html.includes("data-prog-add") && html.includes("Voeg de programma's toe die je gebruikt"));
  assert.match(html, /data-prog-reset="0" hidden/);
});

proef("Miele: de kaart noemt het programma zoals Home Assistant het vertaalt (v0.124.0)", async () => {
  const was = { id: "w", type: "wasmachine", brand: "miele", name: "", controllable: true, entity: "",
                entities: { status: "sensor.w", program: "sensor.w_programma" } };
  const staten = {
    "sensor.w": { entity_id: "sensor.w", state: "programmed", attributes: {} },
    "sensor.w_programma": { entity_id: "sensor.w_programma", state: "cottons", attributes: {} },
  };
  const vertaald = { programmed: "Geprogrammeerd", cottons: "Katoen" };
  const feed = { get: (id) => staten[id], label: (id) => vertaald[staten[id]?.state] };
  const r = new LiveSource().sample(feed, { sources: {}, devices: [was] });
  const rij = (label) => r.devices[0].details.find((d) => d.label === label)?.text;
  assert.equal(rij("Programma"), "Katoen");
  assert.equal(rij("Status"), "Geprogrammeerd");
  // Zonder vertaling de waarde zelf, netjes.
  const kaal = new LiveSource().sample({ get: (id) => staten[id] }, { sources: {}, devices: [was] });
  assert.equal(kaal.devices[0].details.find((d) => d.label === "Programma")?.text, "Cottons");
});

proef("wasmachine: zonder vrijgave is deur dicht genoeg, met de woorden van een wasmachine (v0.124.0)", async () => {
  const { voorkeurHtml } = await import("../custom_components/domotiapp_coach/frontend/src/voorkeur-velden.js");
  const was = { id: "w", type: "wasmachine", brand: "miele", controllable: true, entities: {} };
  const html = voorkeurHtml(was);
  assert.ok(html.includes("Mag meedraaien") && html.includes("deur dicht") && html.includes("schone was"), "de woorden van een wasmachine");
  assert.ok(!html.includes("Ingeruimd") && !html.includes("vaat"));
  const vaat = voorkeurHtml({ id: "v", type: "vaatwasser", brand: "home_connect", controllable: true, entities: {} });
  assert.ok(vaat.includes("Ingeruimd en dicht") && vaat.includes("schone vaat"), "de vaatwasser houdt de zijne");
});

// --- de vriezer (v0.125.0) ------------------------------------------------------------
//
// De eigenaar op 15-10-2026: "Uitlezen en melden", niet sturen.
proef("de vriezer: Miele en Overig, temperatuur, deur en storing, en niets om te sturen (v0.125.0)", async () => {
  const devs = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  assert.ok(devs.DEVICE_TYPES.some((t) => t.id === "vriezer"));
  assert.deepEqual(devs.brandsFor("vriezer").map((b) => b.id), ["miele", "overig"]);
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/const.py", import.meta.url), "utf8");
  const blok = bron.slice(bron.indexOf("VRIEZER_BRANDS: Final = ["));
  assert.deepEqual([...blok.slice(0, blok.indexOf("]")).matchAll(/"([a-z_]+)"/g)].map((m) => m[1]),
                   devs.VRIEZER_BRANDS.map((b) => b.id));
  const vriezer = { id: "v", type: "vriezer", brand: "miele", name: "", controllable: false, entity: "", entities: {} };
  assert.deepEqual(devs.brandFields(vriezer).map((f) => f.key), ["temperature", "door", "problem"]);
  assert.equal(devs.canSteer(vriezer), false);
  assert.equal(devs.isReadOnly(vriezer), true);
  assert.equal(devs.isReadOnly({ ...vriezer, brand: "overig" }), true);

  await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.feed_ = {};
  el.draft_ = { devices: [vriezer] };
  const html = el.brandHtml_(vriezer, 0);
  assert.ok(html.includes('data-entity-key="temperature"') && html.includes('data-entity-key="door"')
            && html.includes('data-entity-key="problem"'));
  assert.ok(html.includes("data-power"), "een vriezer op een meetstekker mag zijn vermogen houden");
  const stuur = el.controlHtml_({ ...vriezer, controllable: true }, 0);
  assert.ok(!stuur.includes('data-field="controllable"') && stuur.includes("3 minuten") && stuur.includes("-15 °C"));
  assert.equal(el.summary_(vriezer).text, "Miele · meldingen");
  // Een Growatt houdt geen vermogenssensor.
  assert.ok(!el.brandHtml_({ ...vriezer, type: "thuisbatterij", brand: "growatt" }, 0).includes("data-power"));

  const staten = {
    "sensor.v_temp": { entity_id: "sensor.v_temp", state: "-18.25", attributes: { unit_of_measurement: "°C" } },
    "binary_sensor.v_deur": { entity_id: "binary_sensor.v_deur", state: "off", attributes: {} },
  };
  const r = new LiveSource().sample({ get: (id) => staten[id] }, {
    sources: {}, devices: [{ ...vriezer, entities: { temperature: "sensor.v_temp", door: "binary_sensor.v_deur" } }],
  });
  const rij = (label) => r.devices[0].details.find((d) => d.label === label)?.text;
  assert.equal(rij("Temperatuur"), "-18,3 °C");
  assert.equal(rij("Deur"), "Dicht");
});

// De eerste woning op 18-10-2026: handelen aan, in beide prijsvelden dezelfde all-in
// sensor en salderen uit. De coach kende de terugleverprijs niet en handelde nooit, en
// dat stond alleen in de kleine letters bij het marktveld (v0.128.2).
proef("handelen zonder terugleverprijs: het vinkje kan niet aan, en Contract zegt waarom (v0.128.2)", async () => {
  const dubbel = { type: "dynamic", netting: false,
    dynamic: { source: "all_in", all_in_entity: "sensor.prijs", market_entity: "sensor.prijs" } };
  const nu = new Date(2026, 9, 18, 18, 10);
  assert.equal(geld.terugleverBekend(dubbel, nu), false, "dezelfde sensor twee keer: onbekend");
  assert.equal(geld.terugleverBekend({ ...dubbel, netting: true }, nu), true, "met salderen volgt hij uit de inkoopprijs");
  assert.equal(geld.terugleverBekend({ ...dubbel, netting: true }, new Date(2027, 0, 2)), false, "maar na 2026 niet meer");
  assert.equal(geld.terugleverBekend({ ...dubbel, dynamic: { ...dubbel.dynamic, market_entity: "sensor.nordpool" } }, nu), true,
    "een andere marktprijssensor");
  assert.equal(geld.terugleverBekend({ ...dubbel, dynamic: { ...dubbel.dynamic, market_entity: "" } }, nu), false, "geen marktprijssensor");
  assert.equal(geld.terugleverBekend({ type: "dynamic", netting: false, dynamic: { source: "market", market_entity: "sensor.nordpool" } }, nu),
    true, "een zelf opgebouwde prijs heeft de marktprijs al");
  assert.equal(geld.terugleverBekend({ type: "fixed", netting: false, fixed: {} }, nu), true, "een vast contract heeft een vergoeding");
  // Een dynamische inkoop met een vaste terugleververgoeding (v0.132.0) is ook bekend,
  // en rekent zoals `terug` in prijsopbouw.py (test_prijsopbouw.py).
  const vastTerug = { ...dubbel, dynamic: { ...dubbel.dynamic, feed_in_mode: "fixed", feed_in_fixed: 0.07, feed_in_costs: 0.01 } };
  assert.equal(geld.terugleverBekend(vastTerug, nu), true, "een vaste terugleververgoeding");
  assert.ok(Math.abs(geld.terugOp(null, 0.40, vastTerug.dynamic, false, true) - 0.06) < 1e-12, "0,07 min 0,01");
  assert.ok(Math.abs(geld.terugOp(0.15, 0.40, { ...vastTerug.dynamic, supplier_markup: 0 }, true, true) - 0.39) < 1e-12,
    "binnen salderen de inkoopprijs min de kosten");

  const accu = { id: "b", type: "thuisbatterij", brand: "anker", name: "Anker", controllable: true, entities: {},
    battery: { ...defaultBattery("anker"), trade: false } };
  const velden = nepVelden(voorkeurHtml(accu));
  const handel = velden.veld("data-vk-accu", "trade");
  const melding = velden.rijen.find((r) => r.sleutel === "trade_kan_niet");
  assert.ok(handel && melding, "het vinkje en de melding staan in Instellen");
  vulVoorkeuren(velden, accu, null, dubbel);
  assert.equal(handel.disabled, true, "uit en geen terugleverprijs: aanzetten kan niet");
  assert.equal(melding.hidden, false, "en er staat waarom");
  vulVoorkeuren(velden, { ...accu, battery: { ...accu.battery, trade: true } }, null, dubbel);
  assert.equal(handel.checked, true);
  assert.equal(handel.disabled, false, "stond hij al aan, dan mag hij nog wel uit");
  assert.equal(melding.hidden, false, "met de melding erbij");
  // Met een vaste terugleververgoeding: salderen gaf tot 1-1-2027 ook een prijs, daarna niet meer.
  vulVoorkeuren(velden, accu, null, { ...dubbel, dynamic: { ...dubbel.dynamic, feed_in_mode: "fixed", feed_in_fixed: 0.07 } });
  assert.equal(handel.disabled, false, "met een terugleverprijs is het vinkje vrij");
  assert.equal(melding.hidden, true, "en de melding weg");
  vulVoorkeuren(velden, accu);
  assert.equal(handel.disabled, false, "zonder contract erbij blijft het vinkje vrij");

  const html = Object.create(Contract.prototype).render();
  assert.ok(html.includes('id="dyn-same"') && html.includes('id="dyn-same-text"'), "Contract heeft een melding bij het marktveld");
  const el = Object.create(Contract.prototype);
  const nep = {};
  el.$ = (kiezer) => (nep[kiezer] ??= { style: {}, hidden: false, textContent: "", value: "",
    classList: { toggle() {} }, setAttribute() {} });
  el.$$ = () => [];
  el.draft_ = { contract: { ...dubbel, dynamic: { ...dubbel.dynamic } } };
  el.paintContract_();
  assert.equal(nep["#dyn-same"].hidden, false, "dezelfde sensor twee keer: de melding staat er");
  assert.match(nep["#dyn-same-text"].textContent, /niet handelen/, nep["#dyn-same-text"].textContent);
  el.draft_.contract.netting = true;
  el.paintContract_();
  // Salderen stopte op 1-1-2027: daarna blijft het de zin zonder salderen.
  if (new Date() < new Date(2027, 0, 1)) assert.match(nep["#dyn-same-text"].textContent, /Zolang je saldeert/, "met salderen een andere zin");
  else assert.match(nep["#dyn-same-text"].textContent, /niet handelen/, "na 2026 telt het vinkje salderen niet meer");
  el.draft_.contract.dynamic.market_entity = "sensor.nordpool";
  el.paintContract_();
  assert.equal(nep["#dyn-same"].hidden, true, "een andere sensor: geen melding");
});

// De eigenaar op 18-10-2026, bij de grafiek van de batterij: "Deze laat nu alleen vandaag
// zien. Ik zou hem horizontaal scrollable/swipable maken", en "als ik op een bar klik in
// de diagram, wil ik de prijs zien van dat moment" (v0.129.0).
proef("de prijsgrafiek: morgen om middernacht, leveren in een eigen kleur, en breed genoeg om te vegen (v0.129.0)", async () => {
  const { prijsBalken } = await import("../custom_components/domotiapp_coach/frontend/src/prijsgrafiek.js");
  const begin = new Date(2026, 9, 18, 22, 0);
  const rijen = Array.from({ length: 30 }, (_, i) => {
    const s = new Date(begin.getTime() + i * 3600000);
    return { start: s.toISOString(), end: new Date(s.getTime() + 3600000).toISOString(), price: 0.3 + (i % 5) / 100,
      groen: i === 3, leveren: i === 10 || i === 3, kwh: i === 3 ? 1 : 0 };
  });
  const b = prijsBalken(rijen);
  const middernacht = b.balken.findIndex((x) => x.dagGrens);
  assert.equal(middernacht, 2, "om 00:00 begint morgen");
  assert.equal(b.balken[2].label, "morgen");
  assert.equal(b.balken.filter((x) => x.dagGrens).length, 2, "en de dag daarna ook een streep");
  assert.ok(b.balken[10].leveren && b.balken[10].tip.includes("ontladen aan het net"), b.balken[10].tip);
  assert.ok(b.balken[3].groen && !b.balken[3].leveren, "laden gaat voor leveren");
  assert.equal(b.minBreedte, 30 * 14, "14 px per uur");
  // De prijsas: ronde stappen van nul tot boven de hoogste prijs.
  const { prijsStappen, prijsUitleg } = await import("../custom_components/domotiapp_coach/frontend/src/prijsgrafiek.js");
  assert.deepEqual(prijsStappen(0, 0.469).stappen, [0, 0.1, 0.2, 0.3, 0.4, 0.5]);
  assert.deepEqual(prijsStappen(-0.03, 0.12).stappen, [-0.05, 0, 0.05, 0.1, 0.15]);
  assert.equal(b.stappen[0].waarde, 0);
  assert.ok(Math.abs(b.stappen[0].y - b.nul) < 1e-9, "de nul van de as is de nullijn");
  // De kaart: nu tegen het gemiddelde, een gekozen blok tegen nu, en wat hij dan doet.
  const nu = prijsUitleg(b, 0, { groen: "hij laadt", leveren: "hij levert aan het net", wacht: "hij wacht" });
  assert.ok(nu.kop.startsWith("Nu: ") && nu.prijs === "€ 0,300" && nu.onder.includes("onder het gemiddelde"), JSON.stringify(nu));
  const later = prijsUitleg(b, 4, { groen: "hij laadt", leveren: "hij levert aan het net", wacht: "hij wacht" });
  assert.ok(later.onder === "13% duurder dan nu, hij wacht", later.onder);
  assert.ok(prijsUitleg(b, 10, { leveren: "hij levert aan het net" }).onder.endsWith("hij levert aan het net"));
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/plan-ahead-sheet.js", import.meta.url), "utf8");
  assert.ok(bron.includes("Tik op een staafje"));
  // De woorden van de legenda bij een batterij (v0.130.0, de eerste woning op 19-10-2026).
  assert.ok(bron.includes('"Laden van het net"') && bron.includes('"Ontladen aan het net"') && bron.includes('"Nul op de meter"'));
  // Een blok met een eigen stand houdt die naam in de kaart, zoals "Standby".
  const eigen = prijsBalken(rijen.map((r, i) => ({ ...r, label: i === 5 ? "Standby" : "Nul op de meter" })));
  assert.ok(prijsUitleg(eigen, 5, { groen: "Laden van het net", wacht: "Nul op de meter" }).onder.endsWith("standby"));
  assert.ok(prijsUitleg(eigen, 6, { groen: "Laden van het net", wacht: "Nul op de meter" }).onder.endsWith("nul op de meter"));
  // De lijst eronder in dezelfde kleuren: oranje als hij aan het net levert.
  const { batterijVooruit } = await import("../custom_components/domotiapp_coach/frontend/src/battery.js");
  const plan = batterijVooruit({ hours: [
    { start: "2026-10-19T08:00:00", end: "2026-10-19T09:00:00", mode: "handelen", kwh: -2.5, grid_kwh: -2.15, soc: 54, price: 0.469 },
    { start: "2026-10-19T09:00:00", end: "2026-10-19T10:00:00", mode: "nul", kwh: -0.3, grid_kwh: 0, soc: 52, price: 0.446 },
    { start: "2026-10-19T03:00:00", end: "2026-10-19T04:00:00", mode: "netladen", kwh: 2, grid_kwh: 2, soc: 60, price: 0.30 },
  ], kind: "batterij", soc: 60, capacity_kwh: 14.6 });
  assert.deepEqual(plan.uren.map((u) => [u.levert, u.net]), [[true, false], [false, false], [false, true]]);
});

// De bewoner van de eerste woning op 18-10-2026: "Invullen, laten zien hoe de prijs tot
// stand is gekomen in woord én cijfers, en het all-in resultaat tonen", en "indien het
// resultaat overeen komt, krijg je automatisch de melding: de ingevoerde gegevens zijn
// correct" (v0.129.0).
proef("de opbouw in woorden en cijfers, in de volgorde van de leverancier, met de controle (v0.129.0)", async () => {
  const { opbouwHtml, controleZin, bevestigdZin } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const check = {
    soort: "dynamic", salderen: false, bevestigd: false, bevestigd_op: null,
    blok: { start: "2026-10-18T21:00:00", einde: "2026-10-18T22:00:00" },
    bron: { all_in: "sensor.a", markt: "sensor.np", zelfde: false, interval: "hour", markt_minuten: 15 },
    inkoop: { markt: 0.22989, belasting: 0.09161, opslag: 0.016529, subtotaal: 0.338029, btw_procent: 21, btw: 0.070986,
      totaal: 0.409015, zonder_opslag: 0.3215, btw_zonder_opslag: 0.067515, opslag_met_btw: 0.02 },
    all_in: 0.4090149,
    terug: { bedrag: 0.298167, salderen: false, basis: 0.278167, opslag: 0, kosten: 0, vergoeding: 0.02, bonus: 0, met_btw: true },
    bonus_procent: 10, bonus_overdag: true, overdag: false,
    controle: { status: "correct", blokken: 24, stap_minuten: 60, grootste: 0.00001, vast: true },
  };
  const html = opbouwHtml(check, { opslag: "Inkoopvergoeding", bonus: "Zonnebonus", leverancier: "Zonneplan", opslagNaBtw: true });
  for (const woord of ["Kale marktprijs, gemiddelde van vier kwartieren", "Energiebelasting", "Inkoopvergoeding",
    "All-in", "Wat Zonneplan zegt", "€ 0,4090", "Zonnebonus 10%, alleen overdag: nu niet",
    "De ingevoerde gegevens zijn correct", "Niet te controleren: Zonneplan geeft de terugleverprijs niet door"]) {
    assert.ok(html.includes(woord), woord);
  }
  // Alles zonder btw, dan een regel btw, bij inkoop en teruglevering (v0.129.1, de eigenaar op
  // 19-10-2026: "Doe alles mét, of alles zónder btw").
  assert.ok(!html.includes("met btw"), "geen bedrag met btw tussen de bedragen zonder");
  assert.ok(html.indexOf("Energiebelasting") < html.indexOf("Inkoopvergoeding") && html.indexOf("Inkoopvergoeding") < html.indexOf("Btw 21%"),
    "de opslag zonder btw voor de btw-regel, ook als de leverancier hem met btw noemt");
  const terug = html.slice(html.indexOf("Teruglevering nu"));
  assert.ok(terug.includes("Kale marktprijs") && terug.includes("Samen, zonder btw") && terug.includes("Btw 21%"),
    "teruglevering in dezelfde vorm: de kale prijs, en de btw als eigen regel");
  assert.ok(terug.includes("€ 0,0165"), "de € 0,02 van Zonneplan zonder btw");
  const vol = opbouwHtml({ ...check, salderen: true, terug: { bedrag: 0.4090149, salderen: true, basis: 0.4090149, opslag: 0, kosten: 0,
    vergoeding: 0, bonus: 0, vol: true } }, { opslag: "Inkoopvergoeding", leverancier: "Zonneplan" });
  const volTerug = vol.slice(vol.indexOf("Teruglevering nu"));
  assert.ok(volTerug.includes("Energiebelasting, terug omdat je saldeert") && volTerug.includes("Inkoopvergoeding, ook terug"),
    "met salderen de energiebelasting en de opslag als eigen regel");
  const fout = controleZin({ ...check, controle: { status: "afwijking", grootste: -0.025, vast: true, stap_minuten: 60 } },
    { opslag: "Inkoopvergoeding", leverancier: "Zonneplan" });
  assert.equal(fout.toon, "fout");
  assert.ok(fout.tekst.includes("€ 0,0250 hoger") && fout.tekst.includes("energiebelasting"), fout.tekst);
  const zelfde = controleZin({ ...check, bron: { ...check.bron, zelfde: true }, controle: { status: "onbekend" } });
  assert.ok(zelfde.tekst.includes("dezelfde sensor"), zelfde.tekst);
  const vast = controleZin({ soort: "fixed" });
  assert.ok(vast.tekst.startsWith("Niet te controleren"), vast.tekst);
  assert.equal(bevestigdZin({ bevestigd: false, bevestigd_op: null }), "Nog niet bevestigd.");
  // Salderen uit voor 2027: de opbouw zegt dat het nog geldt (v0.129.1, de eerste woning op 19-10-2026).
  const { salderenNoot } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  assert.ok(salderenNoot({ salderen: false }, new Date(2026, 9, 19)).includes("Je levert nog gesaldeerd terug"));
  assert.equal(salderenNoot({ salderen: true }, new Date(2026, 9, 19)), "", "met salderen aan niets");
  assert.equal(salderenNoot({ salderen: false }, new Date(2027, 0, 2)), "", "na 2026 geldt het niet meer");
  assert.ok(html.includes("Je saldeert niet volgens de instellingen") || new Date() >= new Date(2027, 0, 1),
    "en het staat in het blok teruglevering");
  assert.ok(bevestigdZin({ bevestigd: true, bevestigd_op: "2026-10-18T21:41:00", bevestigd_door: "Bewoner" }).startsWith("Bevestigd door Bewoner op 18 oktober 2026"));
  assert.ok(bevestigdZin({ bevestigd: false, bevestigd_op: "2026-10-18T21:41:00" }).includes("opnieuw"));
});

proef("Contract per energiebron: soort, leverancier, looptijd, opbouw, bevestigen en een nieuw contract (v0.129.0)", () => {
  const html = Object.create(Contract.prototype).render();
  for (const id of ["stroom-soort", "stroom-lev", "stroom-start", "stroom-end", "opbouw", "bevestig", "gas-soort", "gas-lev",
    "gas-start", "gas-end", "gas-entity", "dyn-feedvat", "dyn-bonuspct", "dyn-bonusdag", "dyn-bonusbase"]) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.ok(html.includes('data-soort="variable"'), "variabel staat er als soort");
  assert.ok(html.includes("Mijn contract loopt af op") && html.includes("Mijn huidige stroomcontract"));
  assert.ok(html.includes('data-nieuw="stroom"') && html.includes('data-nieuw="gas"'));
  // "Ik heb een nieuw contract afgesloten": het huidige bij de eerdere, en een leeg formulier.
  const el = Object.create(Contract.prototype);
  el.draft_ = { contract: { type: "fixed", supplier: "zonneplan", start: "2025-11-01", end: "2026-10-31",
    fixed: { all_in_price: 0.28, feed_in_tariff: 0.07, feed_in_costs: 0.01 }, dynamic: {}, periods: [],
    gas: { type: "fixed", price: 1.3, start: "2025-11-01", periods: [] } } };
  el.paint_ = () => {}; el.afterChange_ = () => {}; el.vraagControle_ = () => {};
  el.nieuwContract_("stroom");
  const c = el.draft_.contract;
  assert.equal(c.periods.length, 1);
  assert.equal(c.periods[0].from, "2025-11-01");
  assert.equal(c.periods[0].all_in_price, 0.28);
  assert.equal(c.periods[0].type, "fixed");
  assert.equal(c.periods[0].supplier, "zonneplan");
  // Een naam om zelf aan te passen (19-10-2026: "Zonneplan Elektra 2026").
  assert.ok(c.periods[0].name.startsWith("Zonneplan stroom, vast 01-11-2025 tot "), c.periods[0].name);
  assert.equal(c.supplier, "");
  assert.equal(c.fixed.all_in_price, 0);
  assert.equal(c.end, "");
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(c.start), "het nieuwe contract gaat vandaag in");
  el.nieuwContract_("gas");
  assert.equal(c.gas.periods[0].price, 1.3);
  assert.ok(c.gas.periods[0].name.startsWith("gas, vast 01-11-2025 tot "), c.gas.periods[0].name);
  assert.equal(c.gas.price, 0);
});

proef("de catalogus: elk voorstel rust op een bron en een datum, en vult alleen bekende velden (v0.129.0)", async () => {
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  const VELDEN = new Set(["supplier_markup", "feed_in_costs", "feed_in_bonus", "feed_in_vat", "feed_in_bonus_percent",
    "bonus_daytime", "bonus_base", "energy_tax", "vat_percent", "feed_in_tariff", "all_in_price", "price", "netting_full",
    // De vorm van de terugleverkosten (v0.135.0).
    "feed_in_costs_mode", "feed_in_scales_until",
    // De vergoeding alleen overdag (v0.306.0).
    "fee_daytime",
    // Het minimum van de helft en de maandbodem (v0.308.0).
    "feed_in_half", "feed_in_month_floor",
    // De teruglevering van een vast of variabel contract vanaf 1-1-2027 (v0.306.0).
    "feed_in_tariff_after", "feed_in_costs_after"]);
  assert.ok(cat.LEVERANCIERS.length >= 1);
  const ids = new Set();
  for (const l of cat.LEVERANCIERS) {
    assert.ok(l.id && l.naam && /^\d{4}-\d{2}-\d{2}$/.test(l.peildatum), `${l.id}: id, naam en peildatum`);
    assert.ok(!ids.has(l.id), `${l.id} staat er twee keer in`);
    ids.add(l.id);
    for (const bron of ["stroom", "gas"]) {
      for (const [soort, deel] of Object.entries(l[bron] ?? {})) {
        assert.ok(["vast", "variabel", "dynamisch"].includes(soort), `${l.id} ${bron} ${soort}`);
        assert.ok(Array.isArray(deel.bronnen) && deel.bronnen.every((u) => /^https?:\/\//.test(u)), `${l.id} ${bron} ${soort}: bronnen`);
        for (const [veld, waarde] of Object.entries(deel.velden ?? {})) {
          assert.ok(VELDEN.has(veld), `${l.id} ${bron} ${soort}: onbekend veld ${veld}`);
          assert.ok(typeof waarde === "number" || typeof waarde === "boolean" || typeof waarde === "string", `${l.id}: ${veld}`);
        }
      }
    }
  }
  // Zonneplan: het eigen rekenvoorbeeld.
  const v = cat.voorstel("zonneplan", "dynamic", "stroom", 2026);
  assert.ok(Math.abs(v.velden.supplier_markup * 1.21 - 0.02) < 1e-5, "de € 0,02 met btw");
  assert.equal(v.velden.energy_tax, 0.09161, "de energiebelasting van dat jaar");
  assert.equal(cat.belastingStroom(2027), 0.08802);
  assert.ok(!cat.BELASTING[2027].voorlopig, "2027 is definitief (Belastingdienst)");
  assert.ok(cat.soortenVan("zonneplan", "stroom").includes("dynamic"));
  assert.equal(cat.sensorVan("zonneplan", { "sensor.zonneplan_current_electricity_tariff": {}, "sensor.x": {} }), "sensor.zonneplan_current_electricity_tariff");
  assert.equal(cat.nordPoolVan({ "sensor.nord_pool_nl_huidige_prijs": {} }), "sensor.nord_pool_nl_huidige_prijs");
});

// Salderen stopte op 1-1-2027. Een vast of variabel contract zonder bedragen voor daarna
// rekent stil door met die van 2026 (`_teruglevering` in coach.py, `vasteTeruglevering` in
// geld.js): bij Noord Energie -0,121 per kWh, bij schalen 0 kosten. De werkbon van
// 01-01-2027: wat gepubliceerd is in `feed_in_tariff_after` of `feed_in_costs_after`, en
// anders een regel in `onzeker` die het zegt.
proef("de catalogus: elk vast of variabel stroomcontract heeft de teruglevering vanaf 2027, of zegt dat die niet gepubliceerd is (v0.306.0)", async () => {
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  let met = 0;
  let zonder = 0;
  for (const l of cat.LEVERANCIERS) {
    for (const soort of ["vast", "variabel"]) {
      const deel = l.stroom?.[soort];
      if (!deel) continue;
      const v = deel.velden ?? {};
      if (v.feed_in_tariff_after !== undefined || v.feed_in_costs_after !== undefined) {
        for (const veld of ["feed_in_tariff_after", "feed_in_costs_after"]) {
          if (v[veld] !== undefined) assert.ok(typeof v[veld] === "number" && v[veld] >= 0 && v[veld] < 1, `${l.id} ${soort}: ${veld} is een bedrag per kWh`);
        }
        met += 1;
        continue;
      }
      const regel = (l.onzeker ?? []).find((zin) => zin.includes("2027") && zin.includes("niet gepubliceerd")
        && zin.toLowerCase().includes(soort));
      assert.ok(regel, `${l.id} ${soort}: geen bedragen voor 2027 en geen regel in onzeker die het zegt`);
      zonder += 1;
    }
  }
  assert.ok(met >= 10 && zonder >= 10, `${met} met bedragen, ${zonder} zonder`);
  // Noord Energie: netto € 0,01 per kWh vanaf 2027, niet de € 0,121 kosten van 2026.
  const noord = cat.voorstel("noord-energie", "fixed", "stroom", 2027);
  assert.equal(noord.velden.feed_in_tariff_after - noord.velden.feed_in_costs_after, 0.01);
  // Energiedirect dynamisch: de verkoopvergoeding is sinds 1 januari € 0.
  assert.equal(cat.voorstel("energiedirect", "dynamic", "stroom", 2027).velden.feed_in_bonus, 0);
  // Geen tekst die nog over salderen in de tegenwoordige tijd spreekt.
  const zinnen = cat.LEVERANCIERS.flatMap((l) => [
    ...Object.values(l.stroom ?? {}).flatMap((d) => [d.uitleg, d.terug]),
    ...(l.onzeker ?? []),
  ]).filter(Boolean);
  for (const woord of ["Tot 2027", "boven salderen", "Boven salderen", "op jaarbasis gesaldeerd"]) {
    const fout = zinnen.filter((zin) => zin.includes(woord));
    assert.deepEqual(fout, [], `nog "${woord}"`);
  }
});

// Sinds v0.130.1 op Contract, niet meer onder Voorkeuren. De eigenaar op
// 19-10-2026: "je energieprijs staat nu in voorkeuren maar dat moet onder
// contract", en bij "Kijk onder Voorkeuren": "voorkeuren ken ik niet".
proef("Contract toont de bewoner zijn prijs om te bevestigen, en het overzicht wijst erheen (v0.130.1)", async () => {
  await import("../custom_components/domotiapp_coach/frontend/src/views/strategy.js");
  const Voorkeuren = geregistreerd.get("dac-view-strategy");
  const vk = Object.create(Voorkeuren.prototype).render();
  assert.ok(!vk.includes('id="prijs"') && !vk.includes("Ja, dit klopt"), "niet meer onder Voorkeuren");
  const contractMod = await import("../custom_components/domotiapp_coach/frontend/src/views/contract.js");
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Object.create(Contract.prototype).render();
  assert.ok(html.includes('class="primary vrij" id="bevestig"'), "Ja, dit klopt mag de bewoner zelf");
  assert.ok(html.includes('id="opbouw"') && html.includes("bewoner-uitleg"));
  // Wat de bewoner niet ziet: elke sensor en elk bedrag is van de installateur.
  const zonderInstallateur = html.replace(/<(div|label)[^>]*data-installateur[^>]*>[\s\S]*?<\/\1>/g, "");
  assert.ok(!/<dac-entity-picker/.test(html.split("data-installateur").slice(-1)[0]), "geen sensorkiezer na het laatste installateursblok");
  for (const id of ["dyn-allin", "dyn-market", "fx-price", "gas-entity", "water-price"]) {
    const plek = html.indexOf(`id="${id}"`);
    const ervoor = html.lastIndexOf("data-installateur", plek);
    assert.ok(plek > 0 && ervoor > 0, `${id} staat in een blok van de installateur`);
  }
  assert.ok(zonderInstallateur.length > 0);
  const css = Contract.css;
  assert.ok(css.includes(":host([readonly]) [data-installateur] { display: none !important; }"));
  const basis = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/editor-base.js", import.meta.url), "utf8");
  assert.ok(basis.includes(":not(.sheet-close):not(.vrij)"), "de leesstand laat een vrije knop met rust");
  // De eerdere contracten leest de bewoner als regels, zonder velden.
  const lezen = contractMod.periodesLezen("stroom", [
    { name: "Elektra 2025", from: "2025-01-01", to: "2025-12-31", type: "fixed", all_in_price: 0.31 },
    { name: "", from: "2026-01-01", to: "", type: "dynamic", supplier: "" },
  ]);
  assert.ok(lezen.includes("Elektra 2025") && lezen.includes("01-01-2025 tot 31-12-2025") && lezen.includes("€ 0,31 per kWh"), lezen);
  assert.ok(lezen.includes("Eerder contract") && lezen.includes("Dynamisch") && !lezen.includes("<input"), lezen);
  assert.ok(contractMod.periodesLezen("gas", []).includes("Geen eerdere contracten"));
  await import("../custom_components/domotiapp_coach/frontend/src/views/overview.js");
  const Overzicht = geregistreerd.get("dac-view-overview");
  const ov = Object.create(Overzicht.prototype).render();
  assert.ok(ov.includes('id="prijs-melding"') && ov.includes("Klopt je energieprijs?"));
  assert.ok(!ov.includes("</strong> Kijk onder") && ov.includes("</strong> Tik hier en zie hoe de coach hem opbouwt."), "geen tabblad in de tekst");
  const ovBron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(ovBron.includes('#prijs-melding").addEventListener("click", () => this.fire("dac-navigate", { id: "contract" })'));
  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  ds.zetCoachPrijzen({ bevestigd: false });
  assert.equal(ds.prijsBevestigd(), false);
  ds.zetCoachPrijzen({ bevestigd: true });
  assert.equal(ds.prijsBevestigd(), true);
  ds.zetCoachPrijzen({});
});

// Opgeleverd opnieuw uitrekenen onder de batterij (v0.130.1): eerst de som,
// dan Overnemen. Wat er staat komt van battery/recalculate (coach.py, proef 171).
proef("Apparaten: Opgeleverd opnieuw uitrekenen, eerst laten zien en dan overnemen (v0.130.1)", async () => {
  const mod = await import("../custom_components/domotiapp_coach/frontend/src/views/devices.js");
  const zin = mod.herrekenZin({ van: "2026-09-22", dagen: 27, kwartieren: 2592, zonder_prijs: 4, voor: 18.42, na: 9.87, toegepast: false, nordpool: true });
  assert.ok(zin.startsWith("Vanaf 22 september, 27 dagen: Opgeleverd was € 18,42, en wordt € 9,87."), zin);
  assert.ok(zin.includes("4 kwartieren hadden geen prijs") && zin.includes("Nord Pool") && !zin.includes("Overgenomen"), zin);
  assert.ok(mod.herrekenZin({ van: "2026-10-01", dagen: 1, voor: 1, na: 1, toegepast: true }).endsWith("Overgenomen."));
  assert.ok(mod.herrekenZin({ van: "2026-10-01", dagen: 1, voor: 1, na: 1 }).includes("statistiek van Home Assistant"));
  assert.equal(mod.herrekenZin({ fout: "Kies een dag in het verleden." }), "Kies een dag in het verleden.");
  assert.ok(mod.herrekenZin({ van: "2026-10-01", dagen: 0 }).includes("geen kwartieren"));
  const Apparaten = geregistreerd.get("dac-view-devices");
  const el = Object.create(Apparaten.prototype);
  el.herrekend_ = new Map();
  const leeg = el.herrekenHtml_({ id: "dev-b" }, 2);
  assert.ok(leeg.includes('data-herreken-van="2"') && leeg.includes('data-herreken="2"') && !leeg.includes("data-herreken-over"), "Overnemen pas na de som");
  el.herrekend_.set("dev-b", { van: "2026-09-22", uit: { van: "2026-09-22", dagen: 27, voor: 18.42, na: 9.87 } });
  assert.ok(el.herrekenHtml_({ id: "dev-b" }, 2).includes('data-herreken-over="2"'));
  el.herrekend_.set("dev-b", { van: "2026-09-22", uit: { van: "2026-09-22", dagen: 27, voor: 18.42, na: 9.87, toegepast: true } });
  assert.ok(!el.herrekenHtml_({ id: "dev-b" }, 2).includes("data-herreken-over"), "na Overnemen niet nog eens");
  const basis = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/editor-base.js", import.meta.url), "utf8");
  assert.ok(basis.includes('input[type="time"], input[type="date"], select {'), "een datumveld heeft de stijl van de andere velden");
});

proef("geld.js rekent teruglevering en de bonus zoals prijsopbouw.py (v0.129.0)", () => {
  const zp = { vat_percent: 21, feed_in_bonus: 0.02, feed_in_bonus_percent: 10, bonus_daytime: true, bonus_base: "market_plus_fee", feed_in_vat: true };
  assert.ok(Math.abs(geld.terugOp(0.08 / 1.21, null, zp, false, true) - 0.11) < 1e-9, "Zonneplan: € 0,08 + € 0,02 + 10%");
  assert.ok(Math.abs(geld.terugOp(0.08 / 1.21, null, zp, false, false) - 0.10) < 1e-9, "zonder bonus na zonsondergang");
  assert.equal(geld.bonusOp(-0.05, zp, true), 0, "niet als markt plus vergoeding negatief is");
  // Binnen salderen de hele all-in prijs terug (v0.129.1, Essent), zoals prijsopbouw.py.
  const es = { vat_percent: 21, supplier_markup: 0.02089, feed_in_bonus: -0.02089, netting_full: true };
  assert.equal(geld.terugOp(0.15, 0.40, es, true, false), 0.40);
  assert.ok(Math.abs(geld.terugOp(0.15, 0.40, es, false, false) - (0.15 - 0.02089)) < 1e-12);
  const zon = geld.zonOpOnder(new Date(Date.UTC(2026, 9, 18, 12)), 52.09, 5.12);
  const op = zon[0].getUTCHours() * 60 + zon[0].getUTCMinutes();
  assert.ok(Math.abs(op - (6 * 60 + 7)) <= 3, `zonsopkomst Utrecht 18-10-2026 rond 06:07 UTC, kreeg ${zon[0].toISOString()}`);
  const ligging = { lat: 52.09, lon: 5.12 };
  assert.ok(geld.overdag(new Date(Date.UTC(2026, 9, 18, 10)), new Date(Date.UTC(2026, 9, 18, 11)), ligging));
  assert.ok(!geld.overdag(new Date(Date.UTC(2026, 9, 18, 19)), new Date(Date.UTC(2026, 9, 18, 20)), ligging));
  // Historie per vak: de kale prijs uit de all-in prijs en de velden, en zonder salderen de bonus overdag.
  const contract = { type: "dynamic", netting: false, dynamic: { ...zp, source: "all_in", all_in_entity: "sensor.a",
    market_entity: "sensor.np", energy_tax: 0.09161, supplier_markup: 0.02 / 1.21 } };
  const middag = new Date(2026, 9, 18, 12);
  const koop = (0.15 + 0.09161) * 1.21 + 0.02;
  const p = geld.prijsOp(contract, { buy: null, feedIn: null }, new Map([[middag.getTime(), koop]]), middag, ligging);
  const verwacht = 0.15 * 1.21 + 0.02 + 0.1 * (0.15 * 1.21 + 0.02);
  assert.ok(Math.abs(p.terug - verwacht) < 1e-9, `${p.terug} tegen ${verwacht}`);
});

// Zonneplan vanaf 1-1-2027 (v0.306.0): in zonuren (kale marktprijs + € 0,02) x 1,10, buiten de
// zonuren de kale marktprijs, zonder btw. Dezelfde gevallen als test_prijsopbouw.py.
proef("een vergoeding alleen overdag en de teruglevering vanaf een datum, zoals prijsopbouw.py (v0.306.0)", async () => {
  const zp27 = { vat_percent: 21, feed_in_bonus: 0.02, fee_daytime: true, feed_in_vat: false, feed_in_bonus_percent: 10,
    bonus_daytime: true, bonus_base: "market_plus_fee", feed_in_costs: 0, netting_full: true };
  assert.ok(Math.abs(geld.terugOp(0.0465, null, zp27, false, false) - 0.0465) < 1e-9, "04:00: de kale marktprijs");
  assert.ok(Math.abs(geld.terugOp(0.0612, null, zp27, false, true) - 0.08932) < 1e-9, "12:00: (0,0612 + 0,02) x 1,10");
  assert.ok(Math.abs(geld.terugOp(-0.05, null, zp27, false, true) - -0.03) < 1e-9, "negatief overdag: geen 10%");
  assert.equal(geld.vergoedingOp(zp27, false), 0);
  assert.equal(geld.vergoedingOp({ ...zp27, fee_daytime: false }, false), 0.02);
  const alle = { ...zp27, bonus_daytime: false };
  assert.ok(Math.abs(geld.bonusOp(0.05, alle, false) - 0.005) < 1e-12 && Math.abs(geld.bonusOp(0.05, alle, true) - 0.007) < 1e-12);
  assert.ok(Math.abs(geld.terugOp(0.05, 0.25, { ...zp27, netting_full: false, supplier_markup: 0.016529 }, true, false)
    - (0.25 - 0.016529 * 1.21)) < 1e-9, "binnen salderen 's nachts ook geen vergoeding");
  const vanaf = await import("../custom_components/domotiapp_coach/frontend/src/vanaf.js");
  const zp26 = { ...zp27, feed_in_vat: true, fee_daytime: false, prices_from: [{ from: "2027-01-01", energy_tax: 0.08802,
    supplier_markup: null, feed_in_bonus: null, feed_in_vat: false, fee_daytime: true }] };
  const oud = vanaf.opDag(zp26, "dynamic", "2026-12-31");
  const nieuw = vanaf.opDag(zp26, "dynamic", "2027-01-01");
  assert.ok(oud.feed_in_vat === true && oud.fee_daytime === false && nieuw.feed_in_vat === false && nieuw.fee_daytime === true
    && nieuw.feed_in_bonus === 0.02 && nieuw.energy_tax === 0.08802);
  assert.ok(Math.abs(geld.terugOp(0.0465, null, oud, false, false) - (0.0465 * 1.21 + 0.02)) < 1e-9, "31-12 nog zoals 2026");
  assert.ok(["feed_in_bonus", "feed_in_vat", "fee_daytime"].every((v) => vanaf.VANAF_VELDEN.dynamic.includes(v)));
  // De catalogus van Zonneplan voor 2027.
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  const v = cat.voorstel("zonneplan", "dynamic", "stroom", 2027);
  assert.ok(v.velden.fee_daytime === true && v.velden.feed_in_vat === false && v.velden.feed_in_bonus === 0.02 && v.peildatum === "2027-01-01");
  assert.ok(v.onzeker.some((z) => z.includes("7.500 kWh")), "de grens van 7.500 kWh staat bij wat onzeker is");
  // Contract: het vinkje, en in een latere periode een vinkje voor de btw en overdag met wat dan geldt,
  // en een vergoeding die negatief mag (sinds v0.309.0 een blok per periode).
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Contract.prototype.render.call(Object.create(Contract.prototype));
  assert.ok(html.includes('id="dyn-feedag"'), "het vinkje Vergoeding alleen overdag");
  const el = Object.create(Contract.prototype);
  el.draft_ = { contract: { type: "dynamic", fixed: {}, dynamic: { fee_daytime: true, prices_from: [
    { from: "2027-01-01", energy_tax: null, supplier_markup: null, feed_in_bonus: -0.01, feed_in_vat: false, fee_daytime: null }] },
    gas: { type: "fixed", price: 1.54, periods: [] }, periods: [] } };
  const host = { innerHTML: "", querySelectorAll: () => [] };
  el.$ = () => host;
  el.vandaag_ = () => "2027-01-02";
  el.paintVanaf_("dyn");
  const h = host.innerHTML;
  assert.ok(/<input type="checkbox" id="dyn-vanaf-0-feed_in_vat"[^>]*data-janee>/.test(h), "nee: niet aangevinkt");
  assert.ok(/<input type="checkbox" id="dyn-vanaf-0-fee_daytime"[^>]*data-janee checked>/.test(h), "leeg toont wat ervoor gold: aan");
  assert.ok(!h.includes("Zoals ervoor") && !h.includes("<select"), "geen Zoals ervoor meer");
  const bonusVeld = h.slice(h.lastIndexOf("<input", h.indexOf('data-vanaf="dyn:0:feed_in_bonus"')), h.indexOf('data-vanaf="dyn:0:feed_in_bonus"'));
  assert.ok(!bonusVeld.includes('min="0"') && h.includes('data-vanaf="dyn:0:feed_in_bonus" value="-0.01"'), "de vergoeding mag negatief");
  const belasting = h.slice(h.lastIndexOf("<input", h.indexOf('data-vanaf="dyn:0:energy_tax"')), h.indexOf('data-vanaf="dyn:0:energy_tax"'));
  assert.ok(belasting.includes('min="0"'), "de belasting niet");
});

// Een blok per periode op Contract (v0.309.0, werkbon contract-blok-per-periode). Een bewoner van een
// klantwoning op 02-01-2027: "ik zou voor elk jaar een compleet nieuw blok maken met belastingen, opslag,
// bonussen, etc. Oude jaren inklapbaar". Die ochtend stond er een regel vanaf 2027 met alleen leeg.
proef("Contract: een blok per periode, het lopende open, alle bedragen ingevuld en een nieuwe periode die alles overneemt (v0.309.0)", async () => {
  const vanaf = await import("../custom_components/domotiapp_coach/frontend/src/vanaf.js");
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Contract.prototype.render.call(Object.create(Contract.prototype));
  for (const [prefix, ids] of [["fx", ["fx-price"]], ["dyn", ["dyn-tax", "dyn-markup", "dyn-feedbonus", "dyn-feedvat", "dyn-feedag"]], ["gas", ["gas-price"]]]) {
    const blok = html.indexOf(`id="${prefix}-periode-0"`);
    const lijst = html.indexOf(`id="${prefix}-vanaf"`);
    assert.ok(blok > 0 && lijst > blok, `${prefix}: het eerste blok voor de latere`);
    for (const id of ids) {
      const plek = html.indexOf(`id="${id}"`);
      assert.ok(plek > blok && plek < lijst, `${id} staat in het eerste blok`);
    }
    assert.equal(html.split(`id="${id0(ids)}"`).length, 2, `${ids[0]} één keer`);
  }
  function id0(ids) { return ids[0]; }
  assert.ok(html.includes("Opslag van je leverancier") && html.includes("(€ per kWh, zonder btw)") && html.includes("Vergoeding bij teruglevering (€ per kWh, met btw)")
    && html.includes("All-in prijs (€ per kWh, met btw)") && html.includes("Gasprijs, all-in (€ per m³, met btw)"), "bij elk bedrag met of zonder btw");
  assert.ok(html.includes("Geldt voor elke periode."), "wat voor elke periode geldt zegt dat");
  assert.ok(!html.includes("Datum toevoegen") && html.includes("Nieuwe periode"));

  // Het contract van de klantwoning: vanaf 2027 een regel met alles leeg.
  const maak = (contract, vandaag = "2027-01-02") => {
    const el = Object.create(Contract.prototype);
    el.draft_ = { contract };
    const delen = {};
    const host = { innerHTML: "", querySelectorAll: () => [] };
    el.$ = (sel) => (sel.endsWith("-vanaf") ? host : (delen[sel] ??= {}));
    el.vandaag_ = () => vandaag;
    return { el, host, delen };
  };
  const dyn = { energy_tax: 0.09161, supplier_markup: 0.016529, feed_in_bonus: 0.02, feed_in_vat: true, fee_daytime: false, vat_percent: 21,
    feed_in_bonus_percent: 10, prices_from: [{ from: "2027-01-01", energy_tax: null, supplier_markup: null, feed_in_bonus: null, feed_in_vat: null, fee_daytime: null }] };
  const contract = { type: "dynamic", start: "2026-01-01", fixed: {}, dynamic: dyn, gas: { type: "fixed", price: 1.54, periods: [] }, periods: [] };
  const voor = JSON.stringify(contract);
  const { el, host, delen } = maak(contract);
  el.paintVanaf_("dyn");
  assert.equal(delen["#dyn-periode-0-kop"].textContent, "Vanaf 1 januari 2026");
  assert.equal(delen["#dyn-periode-0-tot"].textContent, "tot en met 31 december 2026");
  assert.equal(delen["#dyn-periode-0"].open, false, "2026 ingeklapt");
  const h = host.innerHTML;
  assert.equal(h.split("<details").length, 2, "één blok erbij voor 2027");
  assert.ok(/<details class="circuit period vanaf-periode" data-vanaf-periode="dyn:2027-01-01" open>/.test(h), "2027 open");
  assert.ok(h.includes("Vanaf 1 januari 2027") && h.includes("geldt nu"));
  assert.ok(h.includes('data-vanaf="dyn:0:energy_tax" value="0.09161"') && h.includes('data-vanaf="dyn:0:supplier_markup" value="0.016529"')
    && h.includes('data-vanaf="dyn:0:feed_in_bonus" value="0.02"'), "alle bedragen ingevuld");
  assert.ok(/id="dyn-vanaf-0-feed_in_vat"[^>]*data-janee checked>/.test(h) && /id="dyn-vanaf-0-fee_daytime"[^>]*data-janee>/.test(h), "btw ja, overdag nee");
  assert.ok(h.includes("Opslag (€ per kWh, zonder btw)") && h.includes("Vergoeding bij teruglevering (€ per kWh, met btw)") && h.includes("In 2027 € 0,08802 zonder btw"), "de hint zegt wat 2027 hoort te zijn");
  assert.equal(JSON.stringify(contract), voor, "tekenen verandert niets: opslaan zonder wijziging geeft dezelfde opDag");

  // Wat de coach per dag neemt, voor en na een wijziging.
  const dagen = ["2026-06-01", "2026-12-31", "2027-01-02", "2027-12-31", "2028-06-01"];
  const velden = vanaf.VANAF_VELDEN.dynamic;
  const stand = (d) => dagen.map((dag) => velden.map((v) => vanaf.opDag(d, "dynamic", dag)[v]));
  const eerst = stand(dyn);
  // 2026 aanpassen (zoals het veld in het eerste blok doet): 2027 houdt wat het toonde.
  el.vastzetten_("dyn", 0, "energy_tax");
  dyn.energy_tax = 0.10154;
  assert.equal(dyn.prices_from[0].energy_tax, 0.09161, "de regel van 2027 kreeg zijn bedrag");
  assert.equal(vanaf.opDag(dyn, "dynamic", "2027-01-02").energy_tax, 0.09161, "2027 verandert niet mee");
  assert.equal(vanaf.opDag(dyn, "dynamic", "2026-06-01").energy_tax, 0.10154);
  assert.equal(dyn.prices_from[0].supplier_markup, null, "een ander veld blijft zoals het was");
  dyn.energy_tax = 0.09161;
  assert.deepEqual(stand(dyn), eerst);
  // Een nieuwe periode: 1 januari na vandaag en na de laatste, met alles van de laatste periode.
  const regel = el.nieuwePeriode_("dyn");
  assert.deepEqual(regel, { from: "2028-01-01", energy_tax: 0.09161, supplier_markup: 0.016529, feed_in_bonus: 0.02, feed_in_vat: true, fee_daytime: false });
  assert.deepEqual(stand(dyn), eerst, "een nieuwe periode verandert geen dag");
  assert.equal(el.vanafOpen_["dyn:2028-01-01"], true, "en staat open");
  el.paintVanaf_("dyn");
  assert.ok(host.innerHTML.includes("tot en met 31 december 2027, geldt nu") && host.innerHTML.includes('data-vanaf-periode="dyn:2028-01-01" open'));
  // 2027 weghalen: 2028 houdt wat het toont, ook met een leeg veld.
  dyn.prices_from[1].feed_in_bonus = null;
  el.vastzetten_("dyn", 1);
  dyn.prices_from.splice(0, 1);
  assert.equal(vanaf.opDag(dyn, "dynamic", "2028-06-01").feed_in_bonus, 0.02);
  // Nog een periode na 2028, vandaag of niet: 2029.
  assert.equal(el.nieuwePeriode_("dyn").from, "2029-01-01");

  // Een oude periode is dicht, die van later open; een tik blijft.
  const drie = { type: "dynamic", start: "2025-01-01", fixed: {}, gas: {}, periods: [], dynamic: { energy_tax: 0.1, prices_from: [
    { from: "2026-01-01", energy_tax: 0.2 }, { from: "2027-01-01", energy_tax: 0.3 }, { from: "2028-01-01", energy_tax: 0.4 }] } };
  const d3 = maak(drie);
  d3.el.paintVanaf_("dyn");
  const h3 = d3.host.innerHTML;
  assert.ok(/data-vanaf-periode="dyn:2026-01-01">/.test(h3) && h3.includes('data-vanaf-periode="dyn:2027-01-01" open')
    && h3.includes('data-vanaf-periode="dyn:2028-01-01" open'), "2026 dicht, 2027 en 2028 open");
  assert.ok(h3.includes('data-vanaf="dyn:0:energy_tax" value="0.2"') && !h3.includes('data-vanaf="dyn:0:supplier_markup" value="0'), "zonder opslag leeg");
  assert.equal(d3.delen["#dyn-periode-0"].open, false);
  d3.el.vanafOpen_ = { "dyn:2026-01-01": true, "dyn:begin": true };
  d3.el.paintVanaf_("dyn");
  assert.ok(d3.host.innerHTML.includes('data-vanaf-periode="dyn:2026-01-01" open') && d3.delen["#dyn-periode-0"].open === true, "open getikt blijft open");
  // Een contract dat pas later ingaat: het eerste blok is open.
  const later = maak({ type: "fixed", start: "2027-03-01", dynamic: {}, gas: {}, periods: [], fixed: { all_in_price: 0.25 } });
  later.el.paintVanaf_("fx");
  assert.equal(later.delen["#fx-periode-0"].open, true);
  assert.equal(later.delen["#fx-periode-0-tot"].textContent, "", "zonder latere periode geen einde");
  assert.equal(later.host.innerHTML, "");

  // Vast: all_in_price.
  const vast = { all_in_price: 0.28, feed_in_tariff: 0.07, prices_from: [{ from: "2027-01-01", all_in_price: null }] };
  const fx = maak({ type: "fixed", start: "2026-03-01", fixed: vast, dynamic: {}, gas: {}, periods: [] });
  fx.el.paintVanaf_("fx");
  assert.ok(fx.host.innerHTML.includes('data-vanaf="fx:0:all_in_price" value="0.28"') && fx.host.innerHTML.includes("All-in prijs (€ per kWh, met btw)"));
  assert.equal(fx.delen["#fx-periode-0-kop"].textContent, "Vanaf 1 maart 2026");
  fx.el.vastzetten_("fx", 0, "all_in_price");
  vast.all_in_price = 0.3;
  assert.equal(vanaf.opDag(vast, "fixed", "2027-01-02").all_in_price, 0.28);
  assert.deepEqual(fx.el.nieuwePeriode_("fx"), { from: "2028-01-01", all_in_price: 0.28 });
  // Gas: price, met de start van het gascontract.
  const gas = { type: "fixed", start: "2026-07-01", price: 1.540645, periods: [], prices_from: [{ from: "2027-01-01", price: 1.559545 }] };
  const g = maak({ type: "fixed", start: "2026-01-01", fixed: {}, dynamic: {}, gas, periods: [] });
  g.el.gas_ = () => gas;
  g.el.paintVanaf_("gas");
  assert.ok(g.host.innerHTML.includes('data-vanaf="gas:0:price" value="1.559545"') && g.host.innerHTML.includes("Gasprijs, all-in (€ per m³, met btw)"));
  assert.equal(g.delen["#gas-periode-0-kop"].textContent, "Vanaf 1 juli 2026");
  assert.deepEqual(g.el.nieuwePeriode_("gas"), { from: "2028-01-01", price: 1.559545 });
  assert.equal(vanaf.opDag(gas, "gas", "2026-12-31").price, 1.540645);
});

// In geld per uur, en de dag na de periode telt niet mee (v0.310.0, werkbon historie-geld-per-uur). Een bewoner van een
// klantwoning op 02-01-2027: "Bij afname net zie ik 473€ staan in december. De app van de leverancier zelf zegt €399,72". Per dag
// gerekend kostte december € 469,62, per uur € 399,75; de rest was 1 januari, dat de recorder bij `day` meegaf.
proef("In geld per uur bij Week, Maand en Jaar, en het vak op de eindtijd telt niet mee (v0.310.0)", async () => {
  const st = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const hist = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const dec = new Date(2026, 11, 1);
  const jan = new Date(2027, 0, 1);
  // De recorder zoals in de klantwoning: bij `day` ook het vak dat op end_time begint.
  const vragen = [];
  const hass = {
    callWS: async (msg) => {
      vragen.push(msg);
      const rijen = [];
      const stap = msg.period === "hour" ? 3600000 : 86400000;
      for (let t = new Date(msg.start_time).getTime(); t <= new Date(msg.end_time).getTime(); t += stap) {
        rijen.push({ start: t, change: 1, mean: 0.3 });
      }
      return Object.fromEntries(msg.statistic_ids.map((id) => [id, rijen]));
    },
  };
  const reeks = await st.fetchPeriod(hass, ["sensor.af"], "month", dec);
  assert.equal(reeks.get("sensor.af").length, 31, "december heeft 31 dagen, niet 32");
  assert.ok(reeks.get("sensor.af").every((r) => r.start < jan), "1 januari telt niet mee");
  assert.equal((await st.fetchPeriod(hass, ["sensor.af"], "week", new Date(2026, 11, 7))).get("sensor.af").length, 7, "een week heeft 7 dagen");
  assert.equal((await st.fetchPrices(hass, "sensor.prijs", "month", dec)).size, 31);
  const uren = await st.fetchPeriod(hass, ["sensor.af"], "month", dec, { van: dec, tot: jan, vak: "hour" });
  assert.equal(uren.get("sensor.af").length, 31 * 24, "per uur tot de eindtijd");
  const app = await st.fetchDevices(hass, [{ id: "a", energy: "sensor.a_kwh" }, { id: "b", power: "sensor.b_w" }], "month", dec);
  assert.equal(app.get("a").rows.size, 31 * 24);
  assert.ok([...app.get("a").rows.keys()].every((t) => t < jan.getTime()) && [...app.get("b").rows.keys()].every((t) => t < jan.getTime()));
  const accu = await st.fetchBattery(hass, [{ id: "bat", entities: { accu_in: "sensor.in", accu_out: "sensor.uit" } }], "year", new Date(2026, 0, 1));
  assert.equal(accu.get("bat")?.length, 365, "de batterij over een jaar per dag, zonder 1 januari erna");
  assert.ok(accu.get("bat").every((r) => r.start < jan.getTime()));
  assert.deepEqual(st.voorEinde({ x: [{ start: jan.getTime() - 1 }, { start: jan.getTime() }] }, jan), { x: [{ start: jan.getTime() - 1 }] });

  // Een december waarin alle afname in het goedkoopste uur valt: 03:00 kost € 0,10, de rest € 0,40.
  const Historie = geregistreerd.get("dac-view-history");
  const prijsVan = (t) => (new Date(t).getHours() === 3 ? 0.1 : 0.4);
  const dagGemiddeld = (0.1 + 23 * 0.4) / 24;
  const dagen = Array.from({ length: 31 }, (_, i) => new Date(2026, 11, 1 + i));
  const uurTijden = dagen.flatMap((d) => Array.from({ length: 24 }, (_, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h)));
  // Met een vergoeding alleen overdag (v0.306.0): een uur om 03:00 krijgt hem niet, een dag als vak wel.
  const contract = { type: "dynamic", netting: false, dynamic: { source: "all_in", all_in_entity: "sensor.prijs", market_entity: "sensor.markt",
    vat_percent: 21, feed_in_bonus: 0.02, fee_daytime: true } };
  const maak = (period) => {
    const el = Object.create(Historie.prototype);
    el.period_ = period;
    el.offset_ = -1;
    el.settings_ = { contract, sources: { meters: { import_low: "sensor.af" } }, devices: [{ id: "auto", type: "laadpaal", name: "Auto", entity: "sensor.auto_w" }] };
    const nu = new Date();
    el.feed_ = { get: (id) => (id === "sensor.prijs" ? { state: "0.3", attributes: { prices: [{ from: nu.toISOString(), till: new Date(nu.getTime() + 3600000).toISOString(), price: 0.3 }] } } : null) };
    el.beurten_ = [];
    el.ligging_ = () => ({ lat: 52.1, lon: 5.2 });
    return el;
  };
  const maand = maak("month");
  maand.periodeStart_ = () => dec;
  maand.rows_ = { solar: [], import: dagen.map((d) => ({ start: d, value: 5 })), export: dagen.map((d) => ({ start: d, value: 1 })), gas: [], water: [] };
  maand.prices_ = new Map(dagen.map((d) => [d.getTime(), dagGemiddeld]));
  const om3 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 3);
  maand.uren_ = { solar: [], import: dagen.map((d) => ({ start: om3(d), value: 5 })), export: dagen.map((d) => ({ start: om3(d), value: 1 })) };
  maand.uurPrijzen_ = new Map(uurTijden.map((u) => [u.getTime(), prijsVan(u.getTime())]));
  maand.rowsShown_ = maand.buckets_();
  assert.equal(maand.rowsShown_.length, 31);
  // `laadUren_` haalt de uren en de prijs per uur, tot de eindtijd; bij Dag niets.
  const ophaler = Object.assign(maak("month"), { hass_: hass, priceEntity_: () => "sensor.prijs", reserveEntity_: () => "" });
  ophaler.period_ = "month";
  const opgehaald = await ophaler.laadUren_({ solar: [], import: ["sensor.af"], export: [] }, dec);
  assert.equal(opgehaald.uren.import.length, 31 * 24);
  assert.equal(opgehaald.uurPrijzen.size, 31 * 24);
  assert.ok(vragen.slice(-2).every((v) => v.period === "hour"));
  ophaler.period_ = "day";
  assert.equal(await ophaler.laadUren_({ solar: [], import: ["sensor.af"], export: [] }, dec), null);
  const g = maand.geld_();
  assert.ok(Math.abs(g.stroom - 31 * 5 * 0.1) < 1e-9, `Maand per uur: ${g.stroom}`);
  assert.ok(Math.abs(g.terug - (31 * 0.1) / 1.21) < 1e-9, `teruglevering om 03:00 zonder de vergoeding van overdag: ${g.terug}`);
  // Een dag van die maand, zoals Dag hem rekent: de uren zijn de vakken.
  const dag = maak("day");
  dag.periodeStart_ = () => dagen[4];
  const dagUren = uurTijden.slice(4 * 24, 5 * 24);
  dag.rows_ = { solar: [], import: [{ start: dagUren[3], value: 5 }], export: [], gas: [], water: [] };
  dag.prices_ = new Map(dagUren.map((u) => [u.getTime(), prijsVan(u.getTime())]));
  dag.rowsShown_ = dag.buckets_();
  assert.ok(Math.abs(dag.geld_().stroom - 0.5) < 1e-9, "een dag: 5 kWh om 03:00");
  assert.ok(Math.abs(g.stroom - 31 * dag.geld_().stroom) < 1e-9, "Maand is de som van de dagen, en die van de uren");
  // Zonder uren (Dag, of als ze niet binnenkwamen) per vak, zoals het was: het daggemiddelde.
  const zonder = Object.assign(maak("month"), { periodeStart_: () => dec, rows_: maand.rows_, prices_: maand.prices_, rowsShown_: maand.rowsShown_ });
  assert.ok(Math.abs(zonder.geld_().stroom - 31 * 5 * dagGemiddeld) < 1e-9);

  // Per apparaat: de auto laadt elke nacht 2 kWh om 03:00.
  const autoRijen = new Map(dagen.map((d) => [new Date(d.getFullYear(), d.getMonth(), d.getDate(), 3).getTime(), 2]));
  maand.devices_ = new Map([["auto", { rows: autoRijen, exact: false }]]);
  const tijden = dagen.map((d) => d.getTime());
  const [reeksAuto] = hist.apparaatReeksen(maand.settings_.devices, maand.devices_, tijden, jan.getTime(), maand.uurKoopPrijs_());
  assert.ok(Math.abs(hist.reeksKosten(reeksAuto, tijden, () => null).euro - 31 * 2 * 0.1) < 1e-9, "de auto per uur");
  assert.ok(Math.abs(hist.reeksKosten(reeksAuto, tijden, () => null, 4).euro - 0.2) < 1e-9, "één dag van de auto");
  assert.ok(Math.abs(maand.deviceRows_()[0].euro - 31 * 2 * 0.1) < 1e-9, "het rapport rekent het apparaat net zo");
  const perVakAuto = hist.apparaatReeksen(maand.settings_.devices, maand.devices_, tijden, jan.getTime());
  assert.ok(Math.abs(hist.reeksKosten(perVakAuto[0], tijden, (t) => maand.prices_.get(t)).euro - 31 * 2 * dagGemiddeld) < 1e-9, "zonder uren per vak");
  // Het rapport: de kosten per dag uit de uren, en de prijs is wat een kWh die dag kostte.
  maand.vermogen_ = async () => ({ samenvatting: null, detail: null });
  maand.totals_ = {};
  maand.meters_ = () => ({ solar: [], import: ["sensor.af"], export: [] });
  maand.geenPanelen_ = () => false;
  const rap = await maand.reportData_(false);
  const kolom = rap.cijfers.kop.indexOf("Kosten");
  assert.ok(kolom > 0, rap.cijfers.kop.join(", "));
  assert.equal(rap.cijfers.rijen[0][kolom], "€ 0,50", "een dag: 5 kWh om 03:00");
  assert.equal(rap.cijfers.rijen[0][kolom - 1], "€ 0,10", "de prijs die een kWh die dag kostte");
  assert.equal(rap.cijfers.totaal[kolom], "€ 15,50", "de maand");
  // Een uur zonder prijs met verbruik: dat vak is niet compleet.
  const kort = hist.kostenPerVak([[tijden[0] + 3 * 3600000, 1], [tijden[1] + 3600000, 1]], tijden.slice(0, 2), tijden[2], (t) => (t < tijden[1] ? 0.2 : null));
  assert.deepEqual(kort, { euro: [0.2, 0], compleet: [true, false] });
});

// Na salderen (v0.308.0, werkbon leverancierslijst-2027): het minimum van de helft, de maandbodem, en een vast contract
// zonder bedragen voor 2027 dat het zegt. Dezelfde gevallen als test_prijsopbouw.py en test_coach.py.
proef("het minimum van de helft, de maandbodem en een contract zonder teruglevering voor 2027 (v0.308.0)", async () => {
  const helft = { vat_percent: 21, supplier_markup: 0.02, feed_in_half: true, feed_in_vat: false, feed_in_costs: 0 };
  const bedrag = (m) => geld.terugOp(m, null, helft, false, true);
  assert.ok(Math.abs(bedrag(0.10) - 0.10) < 1e-12 && Math.abs(bedrag(0.01) - 0.015) < 1e-12, "0,10 blijft, 0,01 wordt 0,015");
  assert.ok(Math.abs(bedrag(-0.10) - -0.04) < 1e-12 && Math.abs(bedrag(-0.01) - 0.005) < 1e-12, "negatief: hooguit de helft");
  assert.equal(geld.helftMinimum(0.01, { ...helft, feed_in_half: false }), null);
  assert.ok(Math.abs(geld.helftMinimum(0.01, { ...helft, feed_in_vat: true }) - 0.015 * 1.21) < 1e-12);
  // De maandbodem: november helemaal voorbij en negatief, december nog niet af, oktober maar voor een deel in beeld.
  const nu = new Date(2027, 0, 15, 12);
  const stukken = [
    { start: new Date(2026, 10, 1, 12), euro: -0.30 }, { start: new Date(2026, 10, 30, 12), euro: 0.10 },
    { start: new Date(2026, 11, 1, 12), euro: -0.50 }, { start: new Date(2026, 11, 14, 12), euro: 0.0 },
    { start: new Date(2026, 9, 10, 12), euro: -0.40 }, { start: new Date(2026, 9, 31, 12), euro: 0.0 },
  ];
  assert.ok(Math.abs(geld.maandBodem(stukken, nu) - 0.20) < 1e-12, `alleen november telt: ${geld.maandBodem(stukken, nu)}`);
  assert.equal(geld.maandBodem([{ start: new Date(2026, 10, 1), euro: 0.3 }, { start: new Date(2026, 10, 30), euro: -0.1 }], nu), 0,
    "een positieve maand blijft");
  // In balans: november, elke dag 1 kWh teruggeleverd tegen -0,01; met de bodem komt de maand op nul.
  const rijen = Array.from({ length: 30 }, (_, i) => ({ start: new Date(2026, 10, 1 + i, 12), bought: 0, sold: 1, own: 0, used: 0 }));
  const contract = { type: "dynamic", netting: false, dynamic: { feed_in_month_floor: true } };
  const met = geld.balans({ rijen, prijs: () => ({ koop: 0.25, terug: -0.01 }), contract });
  const zonder = geld.balans({ rijen, prijs: () => ({ koop: 0.25, terug: -0.01 }), contract: { ...contract, dynamic: {} } });
  assert.ok(Math.abs(zonder.terug - -0.30) < 1e-9 && Math.abs(met.terug) < 1e-9 && Math.abs(met.maandBodem - 0.30) < 1e-9,
    `${zonder.terug} ${met.terug} ${met.maandBodem}`);
  // Een vast contract zonder bedragen na salderen.
  const vast = { type: "fixed", start: "2026-01-01", end: "2027-12-31", fixed: { all_in_price: 0.25, feed_in_costs: 0.121 } };
  assert.equal(geld.naSalderenLeeg(vast, new Date(2027, 0, 2)), true, "kosten van 2026 en niets daarna");
  assert.equal(geld.naSalderenLeeg(vast, new Date(2026, 11, 31)), false, "voor 1 januari nog niet");
  assert.equal(geld.naSalderenLeeg({ ...vast, fixed: { ...vast.fixed, feed_in_tariff_after: 0.01 } }, new Date(2027, 0, 2)), false, "ingevuld");
  assert.equal(geld.naSalderenLeeg({ ...vast, fixed: { ...vast.fixed, feed_in_costs_after: 0 } }, new Date(2027, 0, 2)), false, "nul telt als ingevuld");
  assert.equal(geld.naSalderenLeeg({ ...vast, end: "2027-01-01" }, new Date(2027, 0, 2)), false, "afgelopen op die dag");
  assert.equal(geld.naSalderenLeeg({ ...vast, start: "2027-01-01" }, new Date(2027, 0, 2)), false, "begonnen na salderen");
  assert.equal(geld.naSalderenLeeg({ ...vast, fixed: { all_in_price: 0.25 } }, new Date(2027, 0, 2)), false, "zonder teruglevering");
  assert.equal(geld.naSalderenLeeg({ ...vast, type: "variable" }, new Date(2027, 0, 2)), true, "ook variabel");
  assert.equal(geld.naSalderenLeeg({ ...vast, type: "dynamic" }, new Date(2027, 0, 2)), false, "niet dynamisch");
  assert.equal(geld.naSalderenLeeg({ ...vast, country: "PT" }, new Date(2027, 0, 2)), false, "niet in Portugal");
  // Contract: de melding, en de twee vinkjes.
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Contract.prototype.render.call(Object.create(Contract.prototype));
  assert.ok(/<div class="notice" id="fx-na-leeg" hidden>/.test(html), "de melding staat er, verborgen");
  assert.ok(html.includes('id="dyn-feedhalf"') && html.includes('id="dyn-maandbodem"'));
  // De opbouw: het stuk dat het minimum erbij doet.
  const { opbouwHtml } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const ob = opbouwHtml({ soort: "dynamic", salderen: false, inkoop: { markt: 0.01, belasting: 0.08802, opslag: 0.02, subtotaal: 0.11802, btw_procent: 21, btw: 0.0248, totaal: 0.1428 },
    terug: { bedrag: 0.015, salderen: false, basis: 0.015, kosten: 0, vergoeding: 0, bonus: 0, met_btw: false, minimum: true },
    controle: { status: "onbekend", blokken: 0 } });
  assert.ok(ob.includes("Aangevuld tot de helft van marktprijs plus") && ob.includes("0,0050"), ob.slice(ob.indexOf("Teruglevering nu")));
  // De catalogus: het minimum bij de vijf, de bodem bij de twaalf.
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  for (const id of ["vattenfall", "delta-energie", "powerpeers", "shave-energy", "live-energy"]) {
    assert.equal(cat.voorstel(id, "dynamic", "stroom", 2027)?.velden.feed_in_half, true, id);
  }
  for (const id of ["oxxio", "eneco", "essent", "energiedirect", "pure-energie", "budget-thuis", "innova-energie"]) {
    assert.equal(cat.voorstel(id, "dynamic", "stroom", 2027)?.velden.feed_in_month_floor, true, id);
  }
});

// De eigenaar op 18-10-2026: "ik wil een soort berichtenbox met zo'n 1tje wat optelt en dat
// je dat kan wegvinken van is gelezen", en "een invulveld voor herinnering meterstanden
// doorgeven" (v0.130.0).
proef("de berichtenbox: het tellertje, de lijst met Gelezen, en de herinnering voor de meterstanden (v0.130.0)", async () => {
  const b = await import("../custom_components/domotiapp_coach/frontend/src/berichten-sheet.js");
  const items = [
    { id: "1", at: "2026-10-19T08:00:00", kind: "meterstanden", title: "Geef je meterstanden door", body: "Ze staan op het overzicht.", read: false },
    { id: "2", at: "2026-10-12T08:00:00", kind: "contract", title: "Je stroomcontract loopt af op 10 november 2026", body: "Kijk of je verlengt.", read: true },
  ];
  assert.equal(b.ongelezen(items), 1);
  const nu = new Date(2026, 9, 19, 12, 0);
  assert.equal(b.wanneerTekst("2026-10-19T08:00:00", nu), "vandaag 08:00");
  assert.equal(b.wanneerTekst("2026-10-18T21:30:00", nu), "gisteren 21:30");
  assert.equal(b.wanneerTekst("2026-10-12T08:00:00", nu), "12 oktober");
  const html = b.berichtenHtml(items, nu);
  assert.ok(html.indexOf("Geef je meterstanden door") < html.indexOf("Je stroomcontract"), "nieuwste bovenaan");
  assert.equal(html.split("data-gelezen=").length - 1, 1, "alleen een ongelezen bericht heeft de knop Gelezen");
  assert.ok(html.includes('class="bericht gelezen"'), "een gelezen bericht ziet er anders uit");
  assert.ok(b.berichtenHtml([], nu).includes("Geen berichten"));
  // Een prijsbericht wijst met een knop naar Contract, niet met een tabblad in de tekst (v0.130.1).
  const prijs = b.berichtenHtml([{ id: "3", at: "2026-10-19T09:00:00", kind: "prijs", title: "Je energieprijs klopt niet meer", body: "Kijk na hoe de coach hem opbouwt.", read: true }], nu);
  assert.ok(prijs.includes('data-naar="contract"') && prijs.includes("Bekijk je energieprijs"), prijs);
  assert.ok(!html.includes("data-naar"), "een bericht zonder bestemming heeft die knop niet");
  // Het belletje in de kop.
  const kop = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/header.js", import.meta.url), "utf8");
  assert.ok(kop.includes('id="berichten"') && kop.includes('id="teller"') && kop.includes("dac-berichten"));
  assert.ok(kop.includes('<i class="teller"'), "het getal is geen span, anders verdwijnt het op een telefoon");
  // De volgende keer meterstanden: dezelfde som als berichten.py (proef 170 in test_coach.py).
  const { volgendeMeterstand } = await import("../custom_components/domotiapp_coach/frontend/src/views/notifications.js");
  const dag = (d) => d && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const v = new Date(2026, 9, 19);
  assert.equal(dag(volgendeMeterstand(v, "2026-01-31", "month")), "2026-10-31");
  assert.equal(dag(volgendeMeterstand(v, "2026-10-15", "quarter")), "2027-01-15");
  assert.equal(dag(volgendeMeterstand(v, "2025-11-01", "year")), "2026-11-01");
  assert.equal(volgendeMeterstand(v, "2026-10-01", "once"), null);
  assert.equal(dag(volgendeMeterstand(v, "2026-11-01", "once")), "2026-11-01", "nog niet geweest: die dag");
  // De velden: onder Meldingen voor de bewoner, en de dagen vooraf bij Contract.
  const Meldingen = geregistreerd.get("dac-view-notifications");
  const m = Object.create(Meldingen.prototype).render();
  assert.ok(m.includes('id="meter-datum"') && m.includes('id="meter-herhaling"'));
  const c = Object.create(Contract.prototype).render();
  assert.ok(c.includes('id="stroom-dagen"') && c.includes('id="gas-dagen"'));
});

// De eerdere contracten (v0.136.0). De eigenaar op 19-10-2026: "weghalen staat niet lekker
// uitgelijnd" en "ook van tot etc staat niet mooi". Een <details> legt zijn kinderen niet als
// raster uit, dus de afstand van .circuit kwam er niet in.
proef("de eerdere contracten hebben hun inhoud in een eigen raster, en de beurten zijn opnieuw uit te rekenen (v0.136.0)", async () => {
  const contractMod = await import("../custom_components/domotiapp_coach/frontend/src/views/contract.js");
  const Contract = geregistreerd.get("dac-view-contract");
  const host = { innerHTML: "", querySelectorAll: () => [] };
  const nep = Object.create(Contract.prototype);
  nep.$ = () => host;
  nep.periodsVan_ = () => [{ name: "Gas 2023", from: "2023-09-01", to: "2023-12-31", price: 1.370204 }];
  nep.canEdit_ = () => true;
  Contract.prototype.paintPeriods_.call(nep, "gas");
  const binnen = host.innerHTML.split('<div class="p-inhoud">')[1] ?? "";
  assert.ok(binnen.includes("Van") && binnen.includes("Tot") && binnen.includes("Weghalen"), host.innerHTML);
  assert.ok(Contract.css.includes("details.period > .p-inhoud { display: grid; gap: 12px;"), "de afstand zit in de inhoud");
  // Opnieuw uitrekenen staat bij de installateur, met eerst laten zien.
  const html = Object.create(Contract.prototype).render();
  const plek = html.indexOf('id="beurten-van"');
  assert.ok(plek > 0 && html.lastIndexOf("data-installateur", plek) > html.lastIndexOf("</div>", plek - 400), "in een blok van de installateur");
  assert.ok(html.includes('id="beurten-over" hidden'), "Overnemen pas na het voorbeeld");
  const zin = contractMod.beurtenZin({ van: "2026-09-01", beurten: 30, overgeslagen: 0,
    voor: { paid: 6.12, saved: 1.31 }, na: { paid: 7.57, saved: 0.05 }, toegepast: false });
  assert.ok(zin.includes("Vanaf 1 september 2026, 30 beurten") && zin.includes("betaald was € 6,12 en wordt € 7,57")
    && zin.includes("bespaard was € 1,31 en wordt € 0,05") && !zin.includes("Overgenomen"), zin);
  assert.ok(contractMod.beurtenZin({ van: "2026-09-01", beurten: 1, overgeslagen: 1, voor: {}, na: {}, toegepast: true })
    .includes("1 beurt met een dynamische prijs blijft zoals hij was. Overgenomen."));
  assert.ok(contractMod.beurtenZin({ van: "2026-09-01", beurten: 0, overgeslagen: 0 }).includes("geen afgeronde beurt"));
  assert.equal(contractMod.beurtenZin({ fout: "Uitrekenen mislukt: x" }), "Uitrekenen mislukt: x");
});

// De schaal op Contract, "Jaar vanaf" in Historie en de accustand in de vooruitblik (v0.137.0).
proef("de schaal met en zonder thuisbatterij, het jaar vanaf een maand, en de accustand boven de 0-lijn (v0.137.0)", async () => {
  const { schaalNoot } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const schaal = { van: "2026-09-15", tot: "2027-01-01", terug: 193.2, terug_rest: 143, kwh: 336.2, accu_kwh: 172.8,
    rij: { vanaf: 0, tot: 500, per_jaar: 0 }, kosten_per_kwh: 0, zonder_accu: { kwh: 509, rij: { vanaf: 500, tot: 750, per_jaar: 70 } } };
  const zin = schaalNoot({ schaal });
  assert.ok(zin.includes("Tot 1 januari 2027 naar verwachting 336 kWh teruglevering: de schaal van 0 tot 500 kWh, € 0 per jaar.")
    && zin.includes("Zonder je thuisbatterij 509 kWh: 500 tot 750 kWh, € 70 per jaar.") && !zin.includes("scheelt nu"), zin);
  const duur = schaalNoot({ schaal: { ...schaal, kosten_per_kwh: 0.1375, rij: { vanaf: 500, tot: 750, per_jaar: 70 } } });
  assert.ok(duur.includes("Elke kWh die je minder teruglevert scheelt nu € 0,1375"), duur);
  assert.ok(!schaalNoot({ schaal: { ...schaal, accu_kwh: 0 } }).includes("Zonder je thuisbatterij"), "zonder wat de batterij opnam geen vergelijking");
  assert.equal(schaalNoot({}), "");

  // Historie: Jaar vanaf een maand, met de maand van het contract erbij.
  const hist = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  assert.equal(hist.jaarMaandContract({ start: "2026-09-01" }), 9);
  assert.equal(hist.jaarMaandContract({ start: "", gas: { start: "2025-07-01" } }), 7);
  assert.equal(hist.jaarMaandContract({}), null);
  const Historie = geregistreerd.get("dac-view-history");
  const html = Object.create(Historie.prototype).render();
  assert.ok(html.includes('id="jaar-vanaf-rij" hidden') && html.includes('id="jaar-vanaf"'), "alleen bij Jaar");
  assert.ok(Historie.css.includes(".keuze[hidden] { display: none; }"), "verborgen is ook echt weg");

  // De vooruitblik: 0% op de 0-lijn en 100% bovenaan.
  const vb = await import("../custom_components/domotiapp_coach/frontend/src/vooruitblik.js");
  const uur = (h, soc, kw) => ({ start: new Date(2026, 9, 19, h), prijs: 0.3, terug: null, zon: 0, huis: 0.4,
    apparaten: { acc: { kw, onbekend: false, zonKw: 0, accuKw: 0, wat: "", why: "", soc } } });
  const uren = [uur(15, 100, 0.5), uur(16, 0, -2.5)];
  const zichtbaar = { prijs: true, zon: true, huis: true, soc: true, acc: true };
  const s = vb.schalen(uren, { ids: ["acc"], zichtbaar });
  assert.ok(s.boven >= s.onder, `boven de lijn minstens zoveel als eronder: ${JSON.stringify(s)}`);
  const svg = vb.vooruitSvg(uren, { ids: ["acc"], soorten: new Map([["acc", "thuisbatterij"]]), zichtbaar, drempels: { low: 0.2, high: 0.3 }, gekozen: -1 });
  const nul = Number(/class="nul"[^>]*y1="([\d.]+)"/.exec(svg)?.[1]);
  const punten = /class="soc" points="([^"]+)"/.exec(svg)?.[1].split(" ").map((p) => Number(p.split(",")[1]));
  assert.ok(punten && Math.abs(punten[1] - nul) < 0.11, `0% op de 0-lijn: ${punten} tegen ${nul}`);
  assert.ok(punten && Math.abs(punten[0] - 68) < 0.11, `100% bovenaan: ${punten}`);
});

// Portugal (v0.137.0): tarifas.js rekent hetzelfde als tarifas.py, Historie rekent ermee, en
// Contract toont het land en de opbouw per tijdvak.
proef("Portugal: dezelfde tijdvakken als de coach, Historie per tijdvak, en de opbouw op Contract (v0.137.0)", async () => {
  const ta = await import("../custom_components/domotiapp_coach/frontend/src/tarifas.js");
  // Dezelfde gevallen als in test_prijsopbouw.py.
  const GEVALLEN = [
    [[2026, 1, 15, 21, 59], "bi", "diario", "fora_vazio"], [[2026, 1, 15, 22, 0], "bi", "diario", "vazio"],
    [[2026, 1, 16, 7, 59], "bi", "diario", "vazio"], [[2026, 1, 16, 8, 0], "bi", "diario", "fora_vazio"],
    [[2026, 7, 15, 20, 59], "bi", "diario", "fora_vazio"], [[2026, 7, 15, 21, 0], "bi", "diario", "vazio"],
    [[2026, 1, 15, 9, 0], "tri", "diario", "ponta"], [[2026, 1, 15, 10, 30], "tri", "diario", "cheias"],
    [[2026, 1, 15, 18, 0], "tri", "diario", "ponta"], [[2026, 7, 15, 9, 30], "tri", "diario", "ponta"],
    [[2026, 7, 15, 12, 0], "tri", "diario", "cheias"], [[2026, 1, 14, 6, 59], "bi", "semanal", "vazio"],
    [[2026, 1, 14, 7, 0], "bi", "semanal", "fora_vazio"], [[2026, 1, 14, 9, 30], "tri", "semanal", "ponta"],
    [[2026, 1, 14, 12, 0], "tri", "semanal", "cheias"], [[2026, 1, 14, 23, 0], "tri", "semanal", "cheias"],
    [[2026, 7, 15, 8, 15], "tri", "semanal", "ponta"], [[2026, 1, 17, 9, 30], "bi", "semanal", "fora_vazio"],
    [[2026, 1, 17, 13, 0], "tri", "semanal", "vazio"], [[2026, 1, 17, 18, 30], "tri", "semanal", "cheias"],
    [[2026, 1, 18, 12, 0], "bi", "semanal", "vazio"], [[2026, 1, 18, 12, 0], "simples", "diario", "simples"],
  ];
  const fout = GEVALLEN.filter(([[j, m, d, u, mi], tarifa, ciclo, verwacht]) => ta.periodo(Date.UTC(j, m - 1, d, u, mi), tarifa, ciclo) !== verwacht);
  assert.deepEqual(fout, [], "tarifas.js wijkt af van tarifas.py");
  assert.ok(!ta.zomertijd(Date.UTC(2026, 2, 29, 0, 59)) && ta.zomertijd(Date.UTC(2026, 2, 29, 1, 0))
    && ta.zomertijd(Date.UTC(2026, 9, 25, 0, 59)) && !ta.zomertijd(Date.UTC(2026, 9, 25, 1, 0)), "zomertijd");
  const pt = { tarifa: "bi", ciclo: "diario", energia: { vazio: 0.134, fora_vazio: 0.2198 }, iec: 0.001, iva: 23, excedente: { modo: "nenhum" } };
  assert.equal(ta.preco(pt, "vazio"), 0.16605);
  assert.equal(ta.preco(pt, "fora_vazio"), 0.271584);
  // Een uur dat in de daluren begint (22:00 in Lissabon is 21:00 UTC in de zomer).
  assert.deepEqual(ta.ptPrijsOp(pt, Date.UTC(2026, 9, 19, 21, 0)), { koop: 0.16605, terug: 0 });
  assert.equal(ta.ptPrijsOp(pt, Date.UTC(2026, 9, 19, 10, 0)).koop, 0.271584);
  // Historie: prijsOp rekent met de tijdvakken, en er is geen salderen.
  const contract = { type: "fixed", netting: true, country: "PT", pt };
  assert.equal(geld.salderen(contract, new Date(2026, 9, 19, 12)), false, "geen salderen in Portugal");
  const p = geld.prijsOp(contract, { buy: 0.3, feedIn: 0.1 }, new Map(), new Date(Date.UTC(2026, 9, 19, 21, 0)));
  assert.deepEqual(p, { koop: 0.16605, terug: 0 }, JSON.stringify(p));
  // Een eerder contract gaat voor.
  const eerder = { ...contract, periods: [{ from: "2026-01-01", to: "2026-12-31", type: "fixed", all_in_price: 0.3, feed_in_tariff: 0.05 }] };
  assert.equal(geld.prijsOp(eerder, { buy: 0.3, feedIn: 0.1 }, new Map(), new Date(2026, 5, 1, 12)).koop, 0.3);

  // De opbouw op Contract.
  const { opbouwHtml } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  const html = opbouwHtml({ soort: "pt", salderen: false, inkoop: 0.271584, terug: 0, controle: { status: "vast" },
    pt: { tarifa: "bi", ciclo: "diario", fornecedor: "EDP Comercial", nu: "fora_vazio", excedente: "nenhum", kva: 20.7, potencia_dia: 0.8543, servicos_mes: 8.89,
      periodos: [{ periodo: "vazio", energia: 0.134, iec: 0.001, iva: 23, all_in: 0.16605 }, { periodo: "fora_vazio", energia: 0.2198, iec: 0.001, iva: 23, all_in: 0.271584 }] } });
  assert.ok(html.includes("Stroom in Portugal, EDP Comercial") && html.includes("Daluren (vazio): € 0,1340 + IEC € 0,0010, plus 23% IVA")
    && html.includes("€ 0,1661") && html.includes("Buiten de daluren (fora do vazio), nu") && html.includes("€ 0,2716")
    && html.includes("Daluren elke dag van 22:00 tot 08:00") && html.includes("niet verkocht") && html.includes("20,7 kVA"), html);
  assert.ok(!html.includes("—"), "geen gedachtestreepjes");
  const onbekend = opbouwHtml({ soort: "pt", salderen: false, inkoop: 0.27, terug: null, controle: { status: "vast" },
    pt: { tarifa: "bi", ciclo: "diario", nu: "vazio", excedente: "onbekend", periodos: [] } });
  assert.ok(onbekend.includes("nog niet ingevuld, dus weet de coach niet wat het opbrengt"), onbekend);
  assert.equal(ta.terug({}), null, "nog niet gekozen is onbekend, niet nul");
  assert.equal(ta.terug({ excedente: { modo: "nenhum" } }), 0);

  // Het formulier: het land bovenaan, het Portugese blok voor de installateur.
  await import("../custom_components/domotiapp_coach/frontend/src/views/contract.js");
  const Contract = geregistreerd.get("dac-view-contract");
  const vorm = Object.create(Contract.prototype).render();
  // Sinds v0.138.0 een keuzelijst in plaats van twee knoppen.
  assert.ok(vorm.includes('<select id="land">') && vorm.includes('<option value="NL">Nederland</option>')
    && vorm.includes('<option value="PT">Portugal</option>') && !vorm.includes("data-land=")
    && vorm.includes('id="pt-fields" class="fields" data-installateur'));
  for (const id of ["pt-tarifa", "pt-ciclo", "pt-vazio", "pt-fora", "pt-iva", "pt-iec", "pt-excedente", "pt-omie", "pt-kva", "pt-potencia", "pt-servicos"]) {
    assert.ok(vorm.includes(`id="${id}"`), id);
  }
  assert.ok(vorm.indexOf('<select id="land">') < vorm.indexOf('id="soort-rij"'), "het land staat bovenaan");
});

// De eigenaar op 19-10-2026, bij de klant in Portugal: "ik wil een dropdown menu van het land",
// "ook onder contract staat gas etc maar dat heeft deze klant niet je moet het kunnen uitzetten",
// "portugal heeft geen meterstanden", "hij zegt gemiddeld tarief maar de grafiek is rood", en
// "ik wil op de prijs kunnen klikken ... hier heb je 2 prijzen".
proef("Portugal op het overzicht en op Contract: de prijs van nu, de grafiek, gas uit, geen meterstanden (v0.138.0)", async () => {
  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const ta = await import("../custom_components/domotiapp_coach/frontend/src/tarifas.js");
  const { level, prijsGrenzen } = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const pt = { tarifa: "bi", ciclo: "diario", energia: { vazio: 0.134, fora_vazio: 0.2198 }, iec: 0.001, iva: 23 };
  // Een Portugees contract is type fixed, met de Nederlandse standaard van 0,28 er nog in.
  const contract = { type: "fixed", country: "PT", fixed: { all_in_price: 0.28 }, pt };
  const leeg = { get: () => undefined };

  // De tegel: het tijdvak van nu, niet de vaste prijs van Nederland.
  ds.zetCoachPrijzen({});
  assert.equal(ds.priceNow(leeg, contract), ta.ptPrijsOp(pt, new Date(), 900000).koop);
  assert.notEqual(ds.priceNow(leeg, contract), 0.28);
  assert.equal(ds.priceNow(leeg, { ...contract, country: "NL" }), 0.28, "Nederland blijft zoals het was");

  // De lijst: die van de coach, zoals de vooruitblik, ook bij type fixed.
  const nu = new Date();
  nu.setMinutes(0, 0, 0);
  const uur = (h) => new Date(nu.getTime() + h * 3600000);
  const rijen = [
    { start: uur(0), end: uur(1), price: 0.271584, feedIn: null },
    { start: uur(1), end: uur(2), price: 0.16605, feedIn: null },
  ];
  ds.zetCoachPrijzen({ rows: rijen });
  assert.deepEqual(ds.priceForecast(leeg, contract).map((r) => r.price), [0.271584, 0.16605]);
  assert.deepEqual(ds.priceForecast(leeg, { ...contract, country: "NL" }), [], "een Nederlands vast contract heeft geen lijst");

  // Dezelfde kleur als de grafiek: met de grenzen uit dezelfde lijst is fora do vazio hoog
  // en vazio laag. Tot v0.138.0 kreeg de tegel geen lijst en zei hij bij 0,28 "Gemiddeld".
  const grens = prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, ds.priceForecast(leeg, contract))(new Date());
  assert.equal(level(0.271584, grens, true), "bad");
  assert.equal(level(0.16605, grens, true), "good");
  assert.equal(level(0.28, prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, [])(new Date()), true), "warn", "zo stond het er");
  ds.zetCoachPrijzen({});

  // Onder de grafiek: wanneer de daluren zijn, dezelfde zin als op Contract.
  const { ptTijden } = await import("../custom_components/domotiapp_coach/frontend/src/opbouw.js");
  assert.equal(ptTijden(pt), "Daluren elke dag van 22:00 tot 08:00, in de tijd van Portugal.");
  assert.equal(ptTijden({ ...pt, tarifa: "simples" }), "");
  const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.ok(bron.includes("new Set(this.forecast_.map((rij) => rij.price)).size > 1"), "klikbaar bij meer dan een prijs");
  assert.ok(bron.includes('this.settings_?.contract?.country === "PT" ? [] : meterReadings('), "geen kaart Je meter in Portugal");

  // Contract: gas en water uit te zetten, met dezelfde vinkjes als Installatie en alleen die.
  await import("../custom_components/domotiapp_coach/frontend/src/views/contract.js");
  const Contract = geregistreerd.get("dac-view-contract");
  const vorm = Object.create(Contract.prototype).render();
  for (const id of ["gas-aan", "gas-velden", "water-aan", "water-velden"]) assert.ok(vorm.includes(`id="${id}"`), id);
  const stuk = Object.create(Contract.prototype).slice_({
    contract: { type: "fixed" },
    sources: { solar: "sensor.zon", meters: { gas_enabled: true, gas: "sensor.gas", import_low: "sensor.in" } },
  });
  assert.deepEqual(stuk, { contract: { type: "fixed" }, sources: { meters: { gas_enabled: true, water_enabled: false } } },
    "alleen de twee vinkjes, zodat opslaan de sensoren van Installatie niet terugzet");

  // Meldingen: de herinnering voor de meterstanden niet in Portugal (hieronder verder).
  const meld = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/notifications.js", import.meta.url), "utf8");
  assert.ok(meld.includes(`this.$('details.groep[data-groep="herinnering"]').hidden = this.settings_?.contract?.country === "PT";`));
});

// Gemeten op 19-10-2026 bij de woning in Portugal, vanaf een pc op Nederlandse tijd: de
// vooruitblik zei "15:00 tot 16:00", de prijsgrafiek eronder "Nu 16:45 tot 17:00". De
// eigenaar: "bouw inderdaad een reparatie voor een installatie niet in NL".
proef("de klok van het huis: nu in de tijd van Home Assistant, niet van de browser (v0.138.1)", async () => {
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const MOMENT = new Date(Date.UTC(2026, 9, 19, 14, 57));
  try {
    // Lissabon is op 19-10-2026 UTC+1, wat de tijdzone van deze machine ook is.
    f.zetHuisZone("Europe/Lisbon");
    const h = f.alsHuis(MOMENT);
    assert.deepEqual([h.getFullYear(), h.getMonth(), h.getDate(), h.getHours(), h.getMinutes()], [2026, 9, 19, 15, 57]);
    // Een dag verder aan de andere kant van de wereld.
    f.zetHuisZone("Pacific/Kiritimati");
    const k = f.alsHuis(MOMENT);
    assert.deepEqual([k.getDate(), k.getHours()], [20, 4]);
    // Een tijd met een tijdzone wordt omgerekend, een tijd van de coach (zonder) niet.
    f.zetHuisZone("Europe/Lisbon");
    assert.equal(f.huisTijd("2026-10-19T14:57:00Z").getHours(), 15);
    assert.equal(f.huisTijd("2026-10-19T16:57:00+02:00").getHours(), 15);
    const naief = f.huisTijd("2026-10-19T15:45:00");
    assert.deepEqual([naief.getHours(), naief.getMinutes()], [15, 45]);
    assert.equal(f.huisTijd(MOMENT.getTime()).getHours(), 15, "milliseconden zijn een echt moment");

    // Nu: hetzelfde uur als de klok van het huis.
    const deel = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Kiritimati", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date()).map((p) => [p.type, p.value]));
    f.zetHuisZone("Pacific/Kiritimati");
    assert.equal(f.huisNu().getHours(), Number(deel.hour));

    // De prijs van nu uit de lijst van de coach: het kwartier van het huis.
    const begin = f.huisNu();
    begin.setMinutes(begin.getMinutes() - (begin.getMinutes() % 15), 0, 0);
    const rijen = [0, 1, 2].map((i) => ({ start: new Date(begin.getTime() + i * 900000), end: new Date(begin.getTime() + (i + 1) * 900000), price: 0.1 + i }));
    assert.equal(ds.priceAt(rijen).price, 0.1, "het kwartier van nu op de klok van het huis");
    // Laag 0,1 en hoog 2,1: zonder het kwartier van nu zou de grens bij 1,1 beginnen.
    assert.ok(Math.abs(f.prijsGrenzen({ low: 0.2, high: 0.3, relative: true }, rijen)().low - (0.1 + 2 / 3)) < 1e-9, "het kwartier van nu telt mee");

    // Een prijssensor met tijdzone (Nord Pool) komt op dezelfde klok.
    f.zetHuisZone("Europe/Lisbon");
    const feed = { get: () => ({ state: "0.25", attributes: { raw_today: [{ start: "2026-10-19T14:00:00+00:00", end: "2026-10-19T15:00:00+00:00", value: 0.25 }] } }) };
    const rij = ds.priceForecast(feed, { type: "dynamic", dynamic: { source: "all_in", all_in_entity: "sensor.p" } })[0];
    assert.deepEqual([rij.start.getHours(), rij.end.getHours()], [15, 16]);

    // Een tijdzone die niet bestaat, of geen: de klok van de browser.
    f.zetHuisZone("Nergens/Niets");
    assert.ok(Math.abs(f.huisNu() - new Date()) < 2000);
    f.zetHuisZone(null);
    assert.ok(Math.abs(f.huisNu() - new Date()) < 2000);
  } finally {
    f.zetHuisZone(null);
  }

  // Het paneel zet de tijdzone, en de plekken die "nu" naast een tijd van de coach leggen
  // gebruiken de klok van het huis.
  const lees = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/${pad}`, import.meta.url), "utf8");
  assert.ok(lees("domotiapp-coach-panel.js").includes("zetHuisZone(value?.config?.time_zone);"));
  for (const pad of ["src/components/price-chart.js", "src/plan-ahead-sheet.js", "src/tijdlijn.js", "src/views/notifications.js",
    "src/berichten-sheet.js", "src/schedule-sheet.js", "src/vooruitblik.js"]) {
    assert.ok(!/nu = new Date\(\)|now_ = new Date\(\)|from = new Date\(\)|new Date\(\)\.getDate\(\)/.test(lees(pad)), pad);
  }
  assert.ok(lees("src/views/overview.js").includes("Math.round((huisNu().getTime() - toen) / 60000)"), "De coach heeft N minuten niets beslist");
});

// De eigenaar op 19-10-2026: "ik wil ook dat het hele coach in het engels ingesteld kan worden".
proef("Engels: de taal kiezen, en elke zin heeft een vertaling (v0.139.0)", async () => {
  const i = await import("../custom_components/domotiapp_coach/frontend/src/i18n.js");
  const { EN } = await import("../custom_components/domotiapp_coach/frontend/src/i18n/en.js");
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  try {
    assert.equal(i.taal(), "nl", "Nederlands is de standaard");
    assert.equal(i.t("Klaar"), "Klaar");
    assert.equal(f.duration(105), "1 u 45 min");
    assert.equal(i.kiesTaal("auto", "en-GB"), true, "automatisch volgt Home Assistant");
    assert.equal(i.taal(), "en");
    assert.equal(i.t("Klaar"), "Done");
    assert.equal(f.duration(105), "1 h 45 min");
    assert.equal(i.t("nog {duur}", { duur: "5 min" }), "5 min left");
    assert.equal(i.t("Een zin die er niet is"), "Een zin die er niet is", "zonder vertaling blijft het Nederlands");
    assert.equal(i.getal(1.5), "1.5");
    assert.equal(i.tn(1, "{n} proefje", "{n} proefjes"), "1 proefje", "meervoud, zonder vertaling Nederlands");
    i.kiesTaal("nl");
    assert.equal(i.getal(1.5), "1,5");
    assert.equal(i.kiesTaal("auto", "nl"), false);
    assert.equal(i.kiesTaal("auto", "de"), false, "een andere taal dan Engels: Nederlands");
    assert.equal(i.taal(), "nl");
  } finally {
    i.kiesTaal("nl");
  }

  // Elke t("..."), tn(n, "...", "...") en nt("...") in het paneel heeft een Engelse zin, overal
  // dezelfde, met dezelfde waarden tussen accolades en zonder gedachtestreepje. Hetzelfde als
  // tools/vertaalcheck.mjs, dat per bestand zegt wat er mist.
  const { controle } = await import("../tools/vertaalcheck.mjs");
  const uit = await controle();
  const mist = Object.entries(uit.ontbreekt).map(([pad, zinnen]) => `${pad}: ${zinnen.length}`);
  assert.deepEqual(mist, [], `zinnen zonder Engels (node tools/vertaalcheck.mjs): ${mist.join(", ")}`);
  assert.deepEqual(uit.verschillend, [], "anders vertaald in twee delen");
  assert.deepEqual(uit.scheef, [], "andere waarden tussen accolades");
  assert.deepEqual(uit.streep, [], "gedachtestreepje in het Engels");
});

// "ja bouw het maar" (de eigenaar op 19-10-2026): ook Historie op de klok van het huis. En
// wat er bij een Nederlands huis vanuit Nederland niet mag veranderen, ook niet op de dag
// dat de wintertijd ingaat en 02:00 twee keer komt.
proef("Historie op de klok van het huis, en de wintertijd (v0.138.2)", async () => {
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const st = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const geld = await import("../custom_components/domotiapp_coach/frontend/src/geld.js");
  const eigen = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const opKlok = (iso, zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  try {
    // Dezelfde klok als de machine: het moment zelf, ook voor de twee uren van 02:00.
    f.zetHuisZone(eigen);
    const a = new Date(Date.UTC(2026, 9, 25, 0, 30));
    const b = new Date(Date.UTC(2026, 9, 25, 1, 30));
    assert.ok(f.alsHuis(a) === a && f.alsHuis(b) === b && f.vanHuis(a) === a, "dezelfde klok: niets omgerekend");

    for (const zone of ["Europe/Lisbon", "Pacific/Kiritimati", "America/New_York"]) {
      f.zetHuisZone(zone);
      // Heen en terug geeft hetzelfde moment.
      for (const t of [Date.UTC(2026, 9, 19, 14, 57), Date.UTC(2026, 0, 15, 23, 30), Date.UTC(2026, 6, 1, 0, 0)]) {
        assert.equal(f.vanHuis(f.alsHuis(t)).getTime(), t, `${zone} ${new Date(t).toISOString()}`);
      }
      // Een dag begint om middernacht in het huis, en zo vraagt het paneel het ook op.
      const van = st.periodStart("day", 0);
      const nuHuis = f.huisNu();
      assert.deepEqual([van.getFullYear(), van.getMonth(), van.getDate(), van.getHours()], [nuHuis.getFullYear(), nuHuis.getMonth(), nuHuis.getDate(), 0], zone);
      let gevraagd = null;
      const hass = { callWS: async (msg) => { gevraagd = msg; return {}; } };
      await st.fetchPeriod(hass, ["sensor.x"], "day", van);
      assert.ok(opKlok(gevraagd.start_time, zone).endsWith("00:00") && opKlok(gevraagd.end_time, zone).endsWith("00:00"), `${zone}: ${gevraagd.start_time}`);
      await st.quarters(hass, ["sensor.x"], van, st.periodEnd("day", van));
      assert.ok(opKlok(gevraagd.start, zone).endsWith("00:00"), `${zone}: kwartieren vanaf ${gevraagd.start}`);
      // Wat terugkomt staat op de klok van het huis.
      const moment = Date.UTC(2026, 9, 19, 14, 0);
      const terug = await st.quarters({ callWS: async () => ({ "sensor.x": [{ start: moment / 1000, laagste: 1, piek: 2, gemiddeld: 1.5, seconden: 900 }] }) }, ["sensor.x"], van, van);
      assert.equal(terug.get("sensor.x")[0].start.getTime(), f.alsHuis(moment).getTime(), zone);
    }

    // Portugal: een uur in Historie op de klok van het huis krijgt de prijs van dat tijdvak.
    f.zetHuisZone("Europe/Lisbon");
    const pt = { tarifa: "bi", ciclo: "diario", energia: { vazio: 0.134, fora_vazio: 0.2198 }, iec: 0.001, iva: 23, excedente: { modo: "nenhum" } };
    const tienUur = f.alsHuis(Date.UTC(2026, 9, 19, 21, 0));
    assert.equal(tienUur.getHours(), 22);
    assert.equal(geld.prijsOp({ type: "fixed", country: "PT", pt }, { buy: 0.3, feedIn: 0 }, new Map(), tienUur).koop, 0.16605, "22:00 in Lissabon is vazio");
  } finally {
    f.zetHuisZone(null);
  }
});

// De eigenaar op 19-10-2026: lange namen in de energiestroom ("Anker Solix Solarbank Max AC"
// liep over de rand) over twee regels, en anders afgekapt.
proef("de energiestroom: een lange naam over twee regels, anders met … (v0.141.0)", async () => {
  const { naamRegels } = await import("../custom_components/domotiapp_coach/frontend/src/components/energy-flow.js");
  assert.deepEqual(naamRegels("Batterij", 12), ["Batterij"]);
  assert.deepEqual(naamRegels("Anker Solix Solarbank Max AC", 18), ["Anker Solix", "Solarbank Max AC"]);
  const smal = naamRegels("Anker Solix Solarbank Max AC", 12);
  assert.equal(smal.length, 2);
  assert.ok(smal.every((r) => r.length <= 12), JSON.stringify(smal));
  assert.ok(smal[1].endsWith("…"), JSON.stringify(smal));
  const woord = naamRegels("Warmtepompboilerinstallatie", 12);
  assert.deepEqual(woord, ["Warmtepompb…"]);
  assert.deepEqual(naamRegels("", 12), []);
});

// De eigenaar op 21-10-2026, met schermafdrukken van Contract op een iPhone: de datumvelden
// liepen rechts buiten de kaart, een leeg datumveld was hoger, en de datum stond in het midden.
// iOS geeft een datumveld een eigen minimale breedte en centreert de waarde met de flexbox van
// het veld zelf; in Chrome is daar niets van te zien, dus deze proef leest de stijl zelf.
proef("datum en tijd op een iPhone: niet breder dan het vak, links, en even hoog (v0.141.2)", async () => {
  const { baseCss } = await import("../custom_components/domotiapp_coach/frontend/src/theme.js");
  const regel = baseCss.slice(baseCss.indexOf('input[type="date"], input[type="time"]'));
  assert.match(regel, /appearance: none/);
  assert.match(regel, /min-width: 0; max-width: 100%/);
  assert.match(regel, /justify-content: flex-start/);
  assert.match(baseCss, /::-webkit-date-and-time-value[^}]*text-align: left/);
  const editor = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/editor-base.js", import.meta.url), "utf8");
  assert.match(editor, /input\[type="date"\], input\[type="time"\] \{[^}]*height: 44px/, "even hoog als de andere velden, ook leeg");
  // En de ring om vol of leeg laden: het binnenvlak is dicht, anders schijnt het verloop door.
  const ov = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/overview.js", import.meta.url), "utf8");
  assert.match(ov, /::after \{[^}]*var\(--dac-bg-raise\)/);
});

proef("één prijs voor elk uur: wat op een goedkoper uur wacht staat er niet (v0.149.0)", async () => {
  // De eigenaar op 22-10-2026: "als iemand een vast contract heeft ingesteld moeten er
  // opties verborgen worden voor opties die niet van toepassing zijn."
  const { vlakkePrijs } = await import("../custom_components/domotiapp_coach/frontend/src/geld.js");
  assert.equal(vlakkePrijs({ type: "fixed" }), true);
  assert.equal(vlakkePrijs({ type: "variable" }), true);
  assert.equal(vlakkePrijs({ type: "dynamic" }), false);
  assert.equal(vlakkePrijs(null), false, "zonder contract blijft alles staan");
  assert.equal(vlakkePrijs({ type: "fixed", country: "PT", pt: { tarifa: "simples" } }), true);
  assert.equal(vlakkePrijs({ type: "fixed", country: "PT", pt: { tarifa: "bi" } }), false, "tijdvakken");
  assert.equal(vlakkePrijs({ type: "fixed", country: "PT", pt: {} }), false, "zonder tarief rekent Portugal met bi-horário");
  assert.equal(vlakkePrijs({ type: "fixed", country: "PT", pt: { tarifa: "simples", excedente: { modo: "omie" } } }), false, "teruglevering op de marktprijs");

  // Instellen: Handelen en de keuze van de airco weg, Goedkoopst heet Slim; wat er stond blijft.
  const accu = { id: "b", type: "thuisbatterij", brand: "anker", battery: { trade: true, grid_charge: true } };
  const accuHtml = voorkeurHtml(accu);
  assert.ok(accuHtml.includes('data-vk-rij="handelen"'));
  const velden = nepVelden(accuHtml);
  const handelen = velden.rijen.find((r) => r.sleutel === "handelen");
  vulVoorkeuren(velden, accu, null, { type: "fixed" });
  assert.equal(handelen.hidden, true);
  assert.equal(velden.veld("data-vk-accu", "trade").checked, true, "niet gewist");
  vulVoorkeuren(velden, accu, null, { type: "dynamic" });
  assert.equal(handelen.hidden, false);
  const airco = { id: "a", type: "airco", airco: { run_on: "goedkoop" } };
  const aircoVelden = nepVelden(voorkeurHtml(airco));
  const aanOp = aircoVelden.rijen.find((r) => r.sleutel === "run_on");
  vulVoorkeuren(aircoVelden, airco, null, { type: "fixed" });
  assert.equal(aanOp.hidden, true);
  vulVoorkeuren(aircoVelden, airco, null, { type: "dynamic" });
  assert.equal(aanOp.hidden, false);
  const paalVelden = nepVelden(voorkeurHtml({ id: "p", type: "laadpaal", cars: [] }));
  const optie = { textContent: "" };
  const zoek = paalVelden.querySelector.bind(paalVelden);
  paalVelden.querySelector = (k) => (k === "[data-vk-goedkoopst]" ? optie : zoek(k));
  vulVoorkeuren(paalVelden, { id: "p", type: "laadpaal", charge_mode: "goedkoopst" }, null, { type: "fixed" });
  assert.equal(optie.textContent, "Slim: eerst zon, dan het net buiten de avondpiek");
  vulVoorkeuren(paalVelden, { id: "p", type: "laadpaal", charge_mode: "goedkoopst" }, null, { type: "dynamic" });
  assert.equal(optie.textContent, "Goedkoopst: de goedkoopste bekende uren");
  assert.equal(paalVelden.veld("data-vk", "charge_mode").value, "goedkoopst", "de waarde blijft goedkoopst");

  // Het overzicht: geen "duur" of "goedkoop moment" bij een vaste prijs.
  const drempels = { price: { high: 0.3, low: 0.25 }, self_use: { low: 20 } };
  const duur = { solar: 0, grid: 500, exportW: 0, importW: 500, load: 1, loadBasis: "phase", price: 0.31, selfUse: null };
  assert.equal(advise(duur, drempels, true, 80, null, [], null).title, "Stroom is nu duur");
  assert.notEqual(advise(duur, drempels, true, 80, null, [], null, true).title, "Stroom is nu duur");
  const goedkoop = { ...duur, price: 0.24 };
  assert.equal(advise(goedkoop, drempels, true, 80, null, [], null).title, "Goedkoop moment");
  assert.notEqual(advise(goedkoop, drempels, true, 80, null, [], null, true).title, "Goedkoop moment");

  // Voorkeuren: de prijskleuren hebben een eigen rij om te verbergen.
  const strategie = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/strategy.js", import.meta.url), "utf8");
  assert.ok(strategie.includes('id="prijs-kleuren"') && strategie.includes("vlakkePrijs(d?.contract)"));
});

// Een bewoner in een klantwoning op 29-10-2026: een kleinere aansluiting en een thuisbatterij
// doorrekenen. De datum bij Kwartier en Uur, de fasen per kwartier, en een bestand voor Excel.
proef("Historie: de datum bij kwartier en uur, de fasen en het bestand voor Excel (v0.180.0)", async () => {
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const i = await import("../custom_components/domotiapp_coach/frontend/src/i18n.js");
  const hist = await import("../custom_components/domotiapp_coach/frontend/src/views/history.js");
  const fasen = await import("../custom_components/domotiapp_coach/frontend/src/fasen.js");
  const csv = await import("../custom_components/domotiapp_coach/frontend/src/csv.js");
  try {
    f.zetHuisZone("Europe/Amsterdam");
    // De nacht van 25-10-2026: om 01:00 UTC gaat de klok van 03:00 terug naar 02:00. Van 00:00 tot
    // 04:00 op de klok zijn dat vijf echte uren, twintig kwartieren.
    const kwartieren = (waarde) => Array.from({ length: 20 }, (_, k) => {
      const utc = new Date(Date.UTC(2026, 9, 24, 22, 0) + k * 900000);
      return { start: f.alsHuis(utc), utc, laagste: waarde - 1, gemiddeld: waarde + k, piek: waarde + 2 * k, seconden: 900 };
    });
    const net = kwartieren(1000);

    // De datum: binnen een dag kort, over een week met de dag erbij.
    const kw = hist.korrelVakken(net, "quarter");
    assert.equal(kw.length, 20, "elk kwartier apart, ook het uur dat twee keer komt");
    assert.equal(hist.korrelLabel("quarter", kw[9].start, "day"), "02:15");
    assert.equal(hist.korrelLabel("quarter", kw[9].start, "week"), "zo 25 okt 02:15");
    assert.equal(hist.korrelLabel("hour", kw[9].start, "month"), "zo 25 okt 02:00");
    assert.equal(hist.korrelLabel("hour", kw[9].start, "day"), "02:00");
    const uren = hist.korrelVakken(net, "hour");
    assert.deepEqual(uren.map((u) => u.start.getHours()), [0, 1, 2, 2, 3], "twee uren van 02:00");
    assert.deepEqual(uren.map((u) => u.utc.toISOString().slice(11, 16)), ["22:00", "23:00", "00:00", "01:00", "02:00"]);
    assert.equal(uren[2].piek, 1000 + 2 * 11, "de piek is de hoogste van het uur, niet van twee uren");

    // De fasen: een stroom zoals hij is, een vermogen gedeeld door de spanning (of 230 V).
    const bronnen = fasen.faseBronnen({ phases_enabled: true, phases: {
      l1: { current: "sensor.l1_a", power: "sensor.l1_w" },
      l2: { power: "sensor.l2_w", voltage: "sensor.l2_v" },
      l3: { power: "sensor.l3_w" },
    } });
    assert.deepEqual(bronnen.map((b) => [b.label, b.current ?? b.power]), [["L1", "sensor.l1_a"], ["L2", "sensor.l2_w"], ["L3", "sensor.l3_w"]]);
    assert.deepEqual(fasen.faseEntiteiten(bronnen), ["sensor.l1_a", "sensor.l2_w", "sensor.l2_v", "sensor.l3_w"]);
    const rij = (utc, laagste, gemiddeld, piek) => ({ start: f.alsHuis(utc), utc, laagste, gemiddeld, piek, seconden: 900 });
    const t0 = new Date(Date.UTC(2026, 9, 27, 18, 0));
    const t1 = new Date(t0.getTime() + 900000);
    const gevonden = new Map([
      ["sensor.l1_a", [rij(t0, 10, 22, 31.5), rij(t1, 20, 26, 28)]],
      ["sensor.l2_w", [rij(t0, 2300, 4800, 6000)]],
      ["sensor.l2_v", [rij(t0, 238, 240, 241)]],
      ["sensor.l3_w", [rij(t0, 0, 4600, 5750)]],
    ]);
    const [l1, l2, l3] = bronnen.map((b) => fasen.faseKwartieren(b, gevonden));
    assert.equal(l1[0].piek, 31.5);
    assert.equal(l2[0].gemiddeld, 20, "4800 W bij 240 V");
    assert.equal(l3[0].gemiddeld, 20, "4600 W bij 230 V zonder spanning");
    assert.equal(l3[0].piek, 25);
    const over = fasen.overZekering(l1, 25);
    assert.deepEqual([over.kwartieren, over.gemiddeld, over.piek, over.hoogste.amps], [2, 1, 2, 31.5]);
    assert.equal(over.hoogste.op.getTime(), l1[0].start.getTime());
    assert.equal(fasen.overZekering(l1, 35).piek, 0);
    assert.equal(fasen.overZekering([{ ...l1[0], gemiddeld: -27, piek: -10, laagste: -30 }], 25).gemiddeld, 1, "teruglevering belast de zekering ook");
    assert.deepEqual(fasen.zekeringKeuzes(50).slice(0, 3), [16, 20, 25]);
    assert.ok(fasen.zekeringKeuzes(30).includes(30) && fasen.zekeringKeuzes(0).length === fasen.ZEKERINGEN.length);
    // Een installatie zonder fasen: geen kaart, geen kolommen.
    assert.deepEqual(fasen.faseBronnen({ phases_enabled: false, phases: { l1: { current: "sensor.l1_a" } } }), []);
    assert.deepEqual(fasen.faseBronnen({ phases_enabled: true, phases: {} }), []);
    const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
    assert.ok(bron.includes('card.hidden = this.onderwerp_ !== "energie" || !fasen.length;'), "zonder fasen blijft de kaart weg");
    assert.ok(bron.includes("...faseEntiteiten(fasen)") && bron.includes("...fasen.map((fase) => ({ naam: fase.label"), "de fasen in het bestand");

    // Het bestand: in het Nederlands een puntkomma en een komma, met een BOM; een uur dat twee keer
    // komt staat er twee keer, met elk zijn eigen UTC.
    const woorden = { datum: "Datum", tijd: "Tijd", laagste: "laagste", gemiddeld: "gemiddeld", piek: "piek" };
    const reeksen = [
      { naam: "Van het net", eenheid: "W", decimalen: 0, vakken: kw },
      { naam: "L1; hoofd", eenheid: "A", decimalen: 2, vakken: hist.korrelVakken(kwartieren(20.5).slice(0, 10), "quarter") },
    ];
    const nl = csv.csvOpmaak("nl");
    const tabel = csv.csvTabel(reeksen, nl, woorden);
    assert.deepEqual(tabel.kop.slice(0, 4), ["Datum", "Tijd", "UTC", "Van het net laagste (W)"]);
    assert.equal(tabel.kop.length, 3 + 6);
    assert.equal(tabel.rijen.length, 20);
    assert.deepEqual(tabel.rijen[9].slice(0, 3), ["2026-10-25", "02:15", "2026-10-25T00:15:00Z"]);
    assert.deepEqual(tabel.rijen[13].slice(0, 3), ["2026-10-25", "02:15", "2026-10-25T01:15:00Z"]);
    assert.deepEqual(tabel.rijen[9].slice(6), ["19,50", "29,50", "38,50"]);
    assert.deepEqual(tabel.rijen[12].slice(6), ["", "", ""], "een vak zonder fase blijft leeg");
    const tekst = csv.csvTekst(tabel.kop, tabel.rijen, nl);
    assert.ok(tekst.startsWith("﻿Datum;Tijd;UTC;Van het net laagste (W);"));
    assert.ok(tekst.includes('"L1; hoofd laagste (A)"'), "een naam met een puntkomma tussen aanhalingstekens");
    assert.ok(tekst.split("\r\n")[10].startsWith("2026-10-25;02:15;2026-10-25T00:15:00Z;999;1009;1018;19,50;"), tekst.split("\r\n")[10]);
    const en = csv.csvOpmaak("en");
    const engels = csv.csvTekst(tabel.kop, csv.csvTabel(reeksen, en, woorden).rijen, en);
    assert.ok(engels.split("\r\n")[10].startsWith("2026-10-25,02:15,2026-10-25T00:15:00Z,999,1009,1018,19.50,"), engels.split("\r\n")[10]);
    assert.equal(csv.csvGetal(-0.2, 0, nl), "0", "geen -0");
    assert.equal(csv.csvGetal(Number.NaN, 0, nl), "");

    // En in het Engels heet een tijdvak zoals de taal het schrijft.
    i.kiesTaal("en");
    try {
      assert.equal(hist.korrelLabel("quarter", kw[9].start, "week"), "Sun 25 Oct 02:15");
    } finally {
      i.kiesTaal("nl");
    }
  } finally {
    f.zetHuisZone(null);
  }
});

proef("Historie: de kaart Per fase en de knop CSV draaien echt (v0.180.0)", async () => {
  const nep = () => {
    const svg = { addEventListener() {}, querySelector: () => ({ setAttribute() {}, removeAttribute() {} }), getBoundingClientRect: () => ({ left: 0, width: 600 }) };
    return { hidden: true, innerHTML: "", textContent: "", value: "", disabled: false, getBoundingClientRect: () => ({ width: 600 }),
      querySelector: (k) => (k === "span" ? (this_span) : svg), setAttribute() {}, removeAttribute() {} };
  };
  const this_span = { textContent: "CSV" };
  const opslag = {
    "sensor.afname": kwartieren([{ laag: 100, gem: 500, piek: 900 }, { laag: 200, gem: 600, piek: 800 }]),
    "sensor.l1_a": kwartieren([{ laag: 10, gem: 27, piek: 34.2 }, { laag: 5, gem: 12, piek: 20 }]),
    "sensor.l2_a": kwartieren([{ laag: 1, gem: 8, piek: 12 }, { laag: 1, gem: 9, piek: 14 }]),
    "sensor.l3_w": kwartieren([{ laag: 230, gem: 2300, piek: 6900 }, { laag: 0, gem: 0, piek: 0 }]),
  };
  const el = weergave({
    grid_mode: "split", grid_import: "sensor.afname", phases_enabled: true,
    phases: { l1: { current: "sensor.l1_a" }, l2: { current: "sensor.l2_a" }, l3: { power: "sensor.l3_w" } },
  }, opslag);
  el.settings_.installation = { fuse_amps: 25 };
  el.onderwerp_ = "energie";
  const delen = new Map();
  el.$ = (k) => {
    if (!delen.has(k)) delen.set(k, nep());
    return delen.get(k);
  };
  await el.laadFasen_();
  const kaart = el.$("#fasen-card");
  assert.equal(kaart.hidden, false, "met fasen staat de kaart er");
  const svg = el.$("#fasen-stage").innerHTML;
  assert.equal((svg.match(/class="fase-lijn"/g) ?? []).length, 3, "drie lijnen");
  assert.ok(svg.includes('class="fase-zekering"') && svg.includes(">25 A<"), "de zekering van de installatie");
  const lijst = el.$("#fasen-lijst").innerHTML;
  assert.ok(lijst.includes("<b>L1</b><span>Eén kwartier gemiddeld boven 25 A, in één een piek erboven. Hoogste piek 34,2 A om 00:00.</span>"), lijst);
  assert.ok(lijst.includes("<b>L2</b><span>Nooit boven 25 A. Hoogste piek 14,0 A om 00:15.</span>"), lijst);
  assert.ok(lijst.includes("<b>L3</b><span>Gemiddeld nooit boven 25 A, in één kwartier een piek erboven. Hoogste piek 30,0 A om 00:00.</span>"),
    "6900 W bij 230 V is 30 A: " + lijst);
  assert.ok(el.$("#fasen-zekering").innerHTML.includes('<option value="25">25 A (je aansluiting)</option>'));
  assert.ok(el.$("#fasen-note").textContent.includes("Zonder stroomsensor rekent de coach de stroom uit het vermogen en de spanning."));
  // Een andere zekering proberen.
  el.zekering_ = 35;
  el.paintFasen_();
  assert.ok(el.$("#fasen-lijst").innerHTML.includes("<b>L1</b><span>Nooit boven 35 A."), el.$("#fasen-lijst").innerHTML);
  // Zonder fasen weg.
  el.settings_.sources = { ...el.settings_.sources, phases_enabled: false };
  await el.laadFasen_();
  assert.equal(kaart.hidden, true, "zonder fasen geen kaart");

  // De knop CSV: het net in W en de fasen in A, langs report/store.
  el.settings_.sources = { ...el.settings_.sources, phases_enabled: true };
  let bezorgd = null;
  el.bezorg_ = async (blob, naam, soort) => {
    bezorgd = { tekst: await blob.text(), naam, soort };
    return "gedownload";
  };
  await el.csv_();
  assert.equal(bezorgd?.soort, "csv");
  assert.ok(bezorgd.naam.endsWith(" kwartier.csv"), bezorgd.naam);
  const regels = bezorgd.tekst.replace("\uFEFF", "").split("\r\n");
  assert.equal(regels[0], "Datum;Tijd;UTC;Van het net laagste (W);Van het net gemiddeld (W);Van het net piek (W);"
    + "L1 laagste (A);L1 gemiddeld (A);L1 piek (A);L2 laagste (A);L2 gemiddeld (A);L2 piek (A);L3 laagste (A);L3 gemiddeld (A);L3 piek (A)");
  assert.ok(regels[1].endsWith(";100;500;900;10,00;27,00;34,20;1,00;8,00;12,00;1,00;10,00;30,00"), regels[1]);
  assert.equal(this_span.textContent, "CSV", "de knop zegt daarna weer CSV");
});

// De eigenaar op 30-10-2026, bij "Thuisbatterij te warm" bij een batterij zonder temperatuursensor:
// "Check dus de hele coach en maak dat zo dat klanten alleen instellingen zien waar het van toepassing
// is." Per installatievorm welke blokken er staan, zodat een nieuwe instelling zonder voorwaarde opvalt.
// Zonder browser: wat de browser toont is weg met `hidden` (elk zo'n element heeft een [hidden]-regel,
// zie onderaan) of met display none (`inBeeld`).
proef("alleen wat van toepassing is: per installatievorm welke blokken er staan (v0.186.0)", async () => {
  const tp = await import("../custom_components/domotiapp_coach/frontend/src/toepassing.js");
  const { canHaveDeadline } = await import("../custom_components/domotiapp_coach/frontend/src/devices.js");
  const { kentDoel } = await import("../custom_components/domotiapp_coach/frontend/src/schedule-sheet.js");
  await import("../custom_components/domotiapp_coach/frontend/src/views/strategy.js");
  const Voorkeuren = geregistreerd.get("dac-view-strategy");
  const inBeeld = (el) => Boolean(el) && el.hidden !== true && el.style?.display !== "none";
  const knoop = () => ({ hidden: false, style: {}, textContent: "", value: "", checked: false, attrs: {},
    setAttribute(n, v) { this.attrs[n] = v; }, classList: { toggle() {} } });
  const scherm = (Soort, ids, settings) => {
    const knopen = new Map(ids.map((id) => [id, knoop()]));
    const el = Object.create(Soort.prototype);
    el.$ = (id) => knopen.get(id) ?? null;
    el.settings_ = settings;
    el.draft_ = settings;
    el.rendered_ = true;
    el.hass_ = { user: { is_admin: true }, states: {} };
    return { el, knopen, zie: (id) => inBeeld(knopen.get(id)) };
  };
  const lees0 = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/src/${pad}`, import.meta.url), "utf8");
  const blokken = (html) => [...html.matchAll(/<div class="block-title">([^<]+)<\/div>/g)].map(([, kop]) => kop);

  const paal = { id: "p", type: "laadpaal", controllable: true, cars: [{ id: "a", name: "Auto", capacity_kwh: 58 }] };
  const growatt = { id: "g", type: "thuisbatterij", brand: "growatt", controllable: true, entities: {}, battery: {} };
  const anker = { id: "b", type: "thuisbatterij", brand: "anker", controllable: true,
    entities: { temperature: "sensor.t", fan: "switch.f" }, battery: {} };
  const ptNenhum = { country: "PT", pt: { tarifa: "bi", excedente: { modo: "nenhum" } } };
  const nlDynamisch = { type: "dynamic", dynamic: { source: "market", market_entity: "sensor.markt" } };

  const vormen = {
    // Geen zon, geen batterij: een laadpaal, een vast contract, één fase, alleen een slimme meter.
    kaal: { devices: [paal], sources: {}, installation: { phases: 1, fuse_amps: 25 }, contract: { type: "fixed" } },
    // Zoals de woning van 30-10-2026: een Growatt zonder temperatuur, Portugal zonder teruglevering,
    // de paal met Zonder accustand, geen gas en geen water.
    growatt: { devices: [{ ...paal, cars: [], goedkoop_blok: true }, growatt], sources: { solar: "sensor.pv" },
      installation: { phases: 3, fuse_amps: 25 }, contract: ptNenhum },
    // Dynamisch in Nederland met alles erop en eraan.
    alles: { devices: [paal, anker, { id: "v", type: "vaatwasser", controllable: true }, { id: "w", type: "boiler", controllable: true }],
      sources: { solar: "sensor.pv", phases_enabled: true, meters: { gas_enabled: true, gas: "sensor.gas",
        water_enabled: true, water: "sensor.water", water_flow: "sensor.debiet" } },
      installation: { phases: 3, fuse_amps: 25 }, contract: nlDynamisch },
  };

  // Voorkeuren.
  const ids = ["#niveau-kaart", "#zon-kaart", "#plan-kaart", "#nacht-kaart", "#zelf-kleuren"];
  const voorkeuren = (s) => { const v = scherm(Voorkeuren, ids, { ...s, strategy: {} }); v.el.paintToepassing_(); return v; };
  const kaal = voorkeuren(vormen.kaal);
  assert.deepEqual(ids.map(kaal.zie), [true, false, false, false, false],
    "kaal: alleen hoeveel de coach zelf doet; geen zon, één regel, geen batterij");
  const g = voorkeuren(vormen.growatt);
  assert.deepEqual(ids.map(g.zie), [true, true, true, true, true], "Growatt met zon: paal en accu, dus twee regels");
  const leeg = voorkeuren({ devices: [{ ...paal, controllable: false }], sources: {}, installation: {} });
  assert.equal(leeg.zie("#niveau-kaart"), false, "niets dat de coach stuurt: hoe ver hij mag gaan doet niets");

  // Instellen van de thuisbatterij: de vier blokken van de eigenaar weg bij de Growatt, niet bij een Anker.
  const vier = ["Noodstroom", "Balanceren", "Vakantiestand", "De auto"];
  const gHtml = voorkeurHtml(growatt);
  assert.deepEqual(vier.filter((kop) => blokken(gHtml).includes(kop)), [], "Growatt: geen Noodstroom, Balanceren, Vakantiestand, De auto");
  assert.ok(blokken(gHtml).includes("Handelen") && blokken(gHtml).includes("Afschrijving"), "laden van het net en de afschrijving blijven");
  assert.ok(!gHtml.includes("fan_above_c"), "geen ventilator");
  const aHtml = voorkeurHtml(anker);
  assert.deepEqual(vier.filter((kop) => blokken(aHtml).includes(kop)), vier, "een Anker houdt alle vier");
  assert.ok(aHtml.includes("fan_above_c"), "met ventilator en temperatuur de ventilator");
  const aVelden = nepVelden(aHtml);
  vulVoorkeuren(aVelden, { ...anker, battery: { car_above: null } }, null, nlDynamisch);
  assert.equal(aVelden.rijen.find((r) => r.sleutel === "car_above").hidden, true, "bij een Anker blijft De auto zonder grens uit");
  assert.equal(aVelden.rijen.find((r) => r.sleutel === "trade").hidden, false, "Anker in NL dynamisch: ontladen naar het net staat er");
  // Ontladen naar het net: niet bij de Growatt, en niet als teruglevering niets oplevert.
  const gVelden = nepVelden(gHtml);
  vulVoorkeuren(gVelden, { ...growatt, battery: { trade: true } }, null, nlDynamisch);
  assert.equal(gVelden.rijen.find((r) => r.sleutel === "trade").hidden, true, "Growatt: geen ontladen naar het net, ook als het aan stond");
  assert.equal(gVelden.rijen.find((r) => r.sleutel === "grid_charge_min_gain").hidden, false, "laden uit het net staat standaard aan");
  vulVoorkeuren(aVelden, anker, null, ptNenhum);
  assert.equal(aVelden.rijen.find((r) => r.sleutel === "trade").hidden, true, "Anker in Portugal zonder teruglevering: ook niet");
  assert.equal(tp.terugleveringBrengtOp({ country: "PT", pt: { excedente: { modo: "fixo", preco: 0 } } }), false, "een vaste prijs van nul");
  assert.equal(tp.terugleveringBrengtOp({ country: "PT", pt: { excedente: { modo: "fixo", preco: 0.05 } } }), true);
  assert.equal(tp.terugleveringBrengtOp({ country: "PT", pt: { excedente: { modo: "omie" } } }), true);
  assert.equal(tp.terugleveringBrengtOp(nlDynamisch), true);

  // De laadpaal: zonder zon geen modus Zon en geen "Zon: beginnen vanaf", tenzij Zon al gekozen was.
  const zonder = voorkeurHtml(paal, { zon: false });
  assert.ok(!zonder.includes('value="zon"') && !zonder.includes("solar_start_percent"), "zonder zon geen Zon");
  assert.ok(voorkeurHtml({ ...paal, charge_mode: "zon" }, { zon: false }).includes('value="zon"'), "wat gekozen is blijft te zien");
  assert.ok(voorkeurHtml(paal).includes("solar_start_percent"), "met zon (of onbekend) staat het er");
  // Het goedkope blok: geen schema en geen Laden tot; Goedkoopst heet het blok.
  const blok = { ...paal, goedkoop_blok: true };
  assert.equal(canHaveDeadline(paal), true);
  assert.equal(canHaveDeadline(blok), false, "met het goedkope blok geen schema, ook niet op de kaart");
  assert.equal(kentDoel(blok), false);
  assert.equal(kentDoel({ ...paal, cars: [] }), false, "zonder auto geen Laden tot in het schema");
  const bVelden = nepVelden(voorkeurHtml(blok));
  const optie = { textContent: "" };
  const zoek = bVelden.querySelector.bind(bVelden);
  bVelden.querySelector = (k) => (k === "[data-vk-goedkoopst]" ? optie : zoek(k));
  vulVoorkeuren(bVelden, blok, null, ptNenhum);
  assert.equal(optie.textContent, "Goedkoopst: het goedkoopste blok van het etmaal");
  assert.ok(!voorkeurHtml(blok).includes("Staat het schema aan"), "geen zin over een schema dat er niet is");

  // Meldingen.
  const meldingIds = ["#verbruik", "#verbruik-aan", "#verbruik-velden", "#verbruik-water", "#verbruik-factor", "#verbruik-water-rij",
    "#warmte", "#warmte-aan", "#warmte-velden", "#warmte-grens", "#warmte-grens-hint",
    "#belasting", "#belasting-aan", "#belasting-velden", "#belasting-grens", "#belasting-wacht", "#belasting-tussen", "#belasting-grens-hint"];
  const meldingen = (s) => {
    const m = scherm(Meldingen, meldingIds, { ...s, notifications: {} });
    m.el.paintVerbruik_();
    m.el.paintWarmte_();
    m.el.paintBelasting_();
    return m;
  };
  const mKaal = meldingen(vormen.kaal);
  assert.deepEqual(["#verbruik", "#warmte", "#belasting"].map(mKaal.zie), [false, false, false],
    "kaal: geen gas of water, geen batterij, en een fase zonder meting en zonder plafond");
  const mG = meldingen(vormen.growatt);
  assert.deepEqual(["#verbruik", "#warmte", "#belasting"].map(mG.zie), [false, false, false],
    "Growatt zonder temperatuur: geen Thuisbatterij te warm (wat de eigenaar zag)");
  const mAlles = meldingen(vormen.alles);
  assert.deepEqual(["#verbruik", "#verbruik-water-rij", "#warmte", "#belasting"].map(mAlles.zie), [true, true, true, true]);
  const alleenGas = meldingen({ ...vormen.alles, sources: { ...vormen.alles.sources, meters: { gas_enabled: true, gas: "sensor.gas" } } });
  assert.deepEqual(["#verbruik", "#verbruik-water-rij"].map(alleenGas.zie), [true, false], "gas zonder water: geen lopend water");
  const alleenDebiet = meldingen({ ...vormen.alles, sources: { meters: { water_enabled: true, water_flow: "sensor.debiet" } } });
  assert.deepEqual(["#verbruik", "#verbruik-water-rij"].map(alleenDebiet.zie), [true, true], "alleen het debiet: wel lopend water");
  assert.ok(lees0("voorkeur-velden.js").includes('<div data-vk-rij="trade" style="display: contents">'),
    "de rij om Ontladen naar het net houdt de tussenruimte van het blok");
  assert.equal(tp.belastingTeMeten({ installation: { max_grid_watts: 5750 } }), true, "of tegen een plafond");
  assert.equal(tp.belastingTeMeten({ installation: { circuits: [{ fuse_amps: 16 }] } }), true, "of een groep met een zekering");

  // Installatie, Apparaten en Contract.
  const inst = (s) => { const v = scherm(Installatie, ["#zonverwachting", "#terug-bewoner-rij"], s); v.el.paintToepassing_(); return v; };
  assert.deepEqual(["#zonverwachting", "#terug-bewoner-rij"].map(inst(vormen.kaal).zie), [false, false]);
  assert.deepEqual(["#zonverwachting", "#terug-bewoner-rij"].map(inst(vormen.growatt).zie), [true, true]);
  assert.equal(tp.drieFasen(vormen.kaal), false, "één fase: geen Hangt op fase");
  assert.equal(tp.drieFasen({ installation: {} }), true, "standaard drie, zoals de coach");
  assert.equal(tp.herrekenenKan(vormen.alles), false, "dynamisch in Nederland rekent elke beurt al met zijn kwartier");
  assert.equal(tp.herrekenenKan(vormen.kaal), true);
  assert.equal(tp.herrekenenKan({ ...vormen.kaal, devices: [anker] }), false, "zonder beurten niets uit te rekenen");
  assert.equal(tp.salderenTelt({ type: "fixed" }, "2026-10-30"), true);
  assert.equal(tp.salderenTelt({ type: "fixed", start: "2027-02-01" }, "2027-03-01"), false, "na 2027 met een contract van na 2027");
  assert.equal(tp.salderenTelt({ type: "fixed", start: "2026-02-01" }, "2027-03-01"), true, "Historie rekent 2026 nog met het vinkje");
  assert.equal(tp.salderenTelt(ptNenhum, "2026-10-30"), false);

  // De bron: elk scherm vraagt het aan toepassing.js, en een element met hidden heeft een [hidden]-regel.
  const lees = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/src/${pad}`, import.meta.url), "utf8");
  const contract = lees("views/contract.js");
  assert.ok(contract.includes('this.$("#gas").style.display = meters.gas_enabled') && contract.includes('this.$("#water").style.display = meters.water_enabled'),
    "geen gas of water: de hele kaart weg");
  assert.ok(contract.includes("salderenTelt(contract") && contract.includes("herrekenenKan(this.draft_)"));
  assert.ok(lees("views/devices.js").includes("if (!drieFasen(this.draft_)) return \"\";"));
  assert.ok(lees("views/notifications.js").includes(".veld[hidden] { display: none; }"), "het waterveld is een .veld met display grid");
  assert.ok(lees("views/notifications.js").includes('if (soort.id === "belasting" && !belastingTeMeten(this.settings_)) continue;'),
    "en geen schuif Zware belasting per persoon");
  assert.ok(lees("schedule-sheet.js").includes("[hidden] { display: none !important; }"), "Instellen: elke rij met hidden is weg");
});

proef("een venster open: de pagina erachter staat stil, en dicht weer zoals hij was (v0.222.0)", async () => {
  const { openSheet, scrollers, DacElement } = await import("../custom_components/domotiapp_coach/frontend/src/base.js");
  const el = (overflowY = "visible", inline = "") => ({ nodeType: 1, style: { overflow: inline }, cs: { overflowY, overflow: overflowY } });
  const html = el("visible"), body = el("visible", "");
  const houder = el("auto", "auto");            // wat in Home Assistant scrolt
  const vak = el("visible");                     // een gewoon blok ertussen
  const gast = el("visible");                    // het venster van de coach zelf
  html.parentNode = null; body.parentNode = html;
  houder.parentNode = body;
  const schaduwHA = { nodeType: 11, host: houder };
  vak.parentNode = schaduwHA;
  gast.parentNode = vak;
  const schaduw = { nodeType: 11, host: gast };
  const venster = () => {
    const luisteraars = [];
    return {
      nodeType: 1, open: false, parentNode: schaduw, style: {},
      getRootNode: () => schaduw,
      showModal() { if (this.open) throw new Error("al open"); this.open = true; },
      addEventListener: (soort, fn) => luisteraars.push(fn),
      close() { this.open = false; luisteraars.splice(0).forEach((fn) => fn()); },
    };
  };
  const oudDoc = globalThis.document, oudCs = globalThis.getComputedStyle;
  globalThis.document = { ...oudDoc, documentElement: html, body };
  globalThis.getComputedStyle = (x) => x.cs;
  try {
    const a = venster(), b = venster();
    assert.deepEqual(scrollers(a), [houder, html, body], "wat scrolt, door de schaduw heen, en het document");
    openSheet(a);
    assert.ok(a.open);
    assert.equal(houder.style.overflow, "hidden");
    assert.equal(html.style.overflow, "hidden");
    assert.equal(body.style.overflow, "hidden");
    assert.equal(vak.style.overflow, "", "een blok dat niet scrolt blijft van de coach af");
    openSheet(a);                                // nog eens: geen fout, niets dubbel
    openSheet(b);
    a.close();
    assert.equal(houder.style.overflow, "hidden", "het tweede venster is nog open");
    b.close();
    assert.equal(houder.style.overflow, "auto", "dicht: zijn eigen waarde terug");
    assert.equal(html.style.overflow, "");
    assert.equal(body.style.overflow, "");

    // Gaat het element weg terwijl het venster nog open is, dan komt de pagina ook weer los.
    const c = venster();
    openSheet(c);
    assert.equal(body.style.overflow, "hidden");
    const sheet = Object.create(DacElement.prototype);
    Object.defineProperty(sheet, "shadowRoot", { value: schaduw });
    sheet.disconnectedCallback();
    assert.equal(body.style.overflow, "");
    assert.equal(houder.style.overflow, "auto");
  } finally {
    globalThis.document = oudDoc;
    globalThis.getComputedStyle = oudCs;
  }

  // Elk venster opent zo, en de bot heeft de kleuren van de huisstijl.
  const bron = (pad) => readFileSync(new URL(`../custom_components/domotiapp_coach/frontend/src/${pad}`, import.meta.url), "utf8");
  for (const pad of ["accu-doel-sheet.js", "berichten-sheet.js", "tickets-sheet.js", "schedule-sheet.js",
    "plan-ahead-sheet.js", "views/devices.js", "views/overview.js", "views/editor-base.js", "header.js"]) {
    assert.ok(!bron(pad).includes("showModal"), `${pad} opent een venster met openSheet`);
  }
  assert.ok(!/250,\s*178,\s*25/.test(bron("tickets-sheet.js")), "geen waarschuwingsoranje in de bot");
  assert.ok(bron("tickets-sheet.js").includes("var(--dac-accent-soft)"));
  assert.ok(bron("theme.js").includes("overscroll-behavior: contain;"));
});
// Coach Assist is bezig (v0.243.0): drie puntjes onderaan, aan zijn kant, tot het antwoord er is of `tot` voorbij is.
proef("Coach Assist bezig: de puntjes komen en gaan (v0.243.0)", () => {
  const nu = Date.parse("2026-11-25T10:00:00+01:00");
  const vraag = { id: 1, van: "klant", naam: "Bewoner", tekst: "Waarom laadt de accu?", at: "2026-11-25T10:00:00+01:00" };
  const bezig = { sinds: "2026-11-25T10:00:30+01:00", tot: "2026-11-25T10:15:30+01:00" };
  const gesprek = { id: GESPREK, soort: "vraag", berichten: [vraag], gelezen: {}, bezig };
  assert.equal(bezigNu(gesprek, nu), true);
  const met = gesprekHtml(gesprek, new Date(2026, 10, 25, 10, 1), { userId: "u-1", bezigOp: nu });
  assert.ok(met.includes('class="bericht zij bezig-bubbel"') && met.includes('class="puntjes"'), "de puntjes aan de kant van Coach Assist");
  assert.ok(met.indexOf("bezig-bubbel") > met.indexOf("Waarom laadt"), "onderaan, na de vraag");
  assert.ok(met.includes('role="status"') && met.includes('aria-label="Coach Assist is bezig"'), "met een naam voor een schermlezer");
  const verlopen = gesprekHtml(gesprek, new Date(2026, 10, 25, 10, 20), { userId: "u-1", bezigOp: Date.parse("2026-11-25T10:16:00+01:00") });
  assert.ok(!verlopen.includes("bezig-bubbel"), "na tot weg, ook zonder antwoord");
  const zonder = gesprekHtml({ ...gesprek, bezig: undefined }, new Date(2026, 10, 25, 10, 1), { userId: "u-1", bezigOp: nu });
  assert.ok(!zonder.includes("bezig-bubbel"), "zonder bezig geen puntjes");
  const leeg = gesprekHtml({ id: GESPREK, berichten: [], bezig }, new Date(2026, 10, 25, 10, 1), { bezigOp: nu });
  assert.ok(leeg.includes("bezig-bubbel"), "ook in een leeg gesprek");
  const ticket = { id: 3, soort: "storing", stand: "nieuw", berichten: [vraag], bezig };
  assert.ok(gesprekHtml(ticket, new Date(2026, 10, 25, 10, 1), { bezigOp: nu }).includes("bezig-bubbel"), "en in een ticket");
  assert.equal(bezigNu({ bezig: { tot: "geen tijd" } }, nu), false, "een tijd die niet te lezen is telt niet");
});

proef("een prijs vanaf een datum: de tweeling, Historie, de catalogus en Contract (v0.272.0)", async () => {
  const vanaf = await import("../custom_components/domotiapp_coach/frontend/src/vanaf.js");
  const ds = await import("../custom_components/domotiapp_coach/frontend/src/data-source.js");
  const cat = await import("../custom_components/domotiapp_coach/frontend/src/leveranciers.js");
  // Dezelfde gevallen als test_prijsopbouw.py.
  const vast = { all_in_price: 0.24171, feed_in_tariff: 0.07, prices_from: [{ from: "2027-01-01", all_in_price: 0.237366 }] };
  assert.equal(vanaf.opDag(vast, "fixed", new Date(2026, 11, 31, 23, 59)).all_in_price, 0.24171);
  assert.equal(vanaf.opDag(vast, "fixed", new Date(2027, 0, 1, 0, 0)).all_in_price, 0.237366);
  assert.equal(vanaf.opDag(vast, "fixed", "2027-01-01").prices_from, undefined, "zonder regels in het antwoord");
  assert.deepEqual(vanaf.opDag({ all_in_price: 0.3 }, "fixed", "2027-01-01"), { all_in_price: 0.3 }, "zonder regels zoals het was");
  const dyn = { energy_tax: 0.09161, supplier_markup: 0.015, vat_percent: 21, prices_from: [
    { from: "2027-07-01", supplier_markup: 0.02, energy_tax: null }, { from: "2027-01-01", energy_tax: 0.08802, supplier_markup: null }] };
  assert.deepEqual(vanaf.opDag(dyn, "dynamic", "2027-03-01"), { energy_tax: 0.08802, supplier_markup: 0.015, vat_percent: 21 });
  assert.deepEqual(vanaf.opDag(dyn, "dynamic", "2027-07-01"), { energy_tax: 0.08802, supplier_markup: 0.02, vat_percent: 21 });
  // De reserve met Nord Pool, zoals `_all_in`.
  assert.ok(Math.abs(ds.allInFrom(0.10, dyn, new Date(2026, 11, 31, 23, 45)) - 0.2499981) < 1e-9);
  assert.ok(Math.abs(ds.allInFrom(0.10, dyn, new Date(2027, 0, 1, 0, 0)) - 0.2456542) < 1e-9);
  assert.ok(Math.abs(ds.allInFrom(0.10, dyn) - 0.2499981) < 1e-9, "zonder moment de velden zelf");
  const reserve = ds.allInPrijzen(new Map([[new Date(2026, 11, 31, 23).getTime(), 0.10], [new Date(2027, 0, 1, 0).getTime(), 0.10]]),
    null, { type: "dynamic", dynamic: { ...dyn, source: "market" } });
  assert.deepEqual([...reserve.values()].map((p) => Math.round(p * 1e7) / 1e7), [0.2499981, 0.2456542], "de prijzen voor Historie per uur");
  // Historie: een week over de jaarwisseling, stroom en gas.
  const contract = { type: "fixed", netting: false, fixed: vast,
    gas: { type: "fixed", price: 1.540645, periods: [], prices_from: [{ from: "2027-01-01", price: 1.559545 }] } };
  assert.equal(ds.contractAt(contract, new Date(2026, 11, 31, 23)).buy, 0.24171);
  assert.equal(ds.contractAt(contract, new Date(2027, 0, 1, 0)).buy, 0.237366);
  assert.equal(ds.contractAt(contract, new Date(2026, 11, 31, 23)).gas, 1.540645);
  assert.equal(ds.contractAt(contract, new Date(2027, 0, 1, 0)).gas, 1.559545);
  const nu = { buy: 0.24171, feedIn: 0.07 };
  assert.equal(geld.prijsOp(contract, nu, new Map(), new Date(2026, 11, 31, 23)).koop, 0.24171);
  assert.equal(geld.prijsOp(contract, nu, new Map(), new Date(2027, 0, 1, 0)).koop, 0.237366, "In geld volgt de dag, niet het tarief van nu");
  // Een eerder contract gaat nog steeds voor.
  const eerder = { ...contract, periods: [{ from: "2027-01-01", to: "2027-01-31", all_in_price: 0.3 }] };
  assert.equal(geld.prijsOp(eerder, nu, new Map(), new Date(2027, 0, 5)).koop, 0.3);
  // De catalogus: de energiebelasting van volgend jaar als regel vanaf 1 januari, en niet als die er niet is.
  const v26 = cat.voorstel("easyenergy", "dynamic", "stroom", 2026);
  assert.deepEqual(v26.velden.prices_from, [{ from: "2027-01-01", energy_tax: 0.08802, supplier_markup: null }]);
  assert.equal(cat.voorstel("easyenergy", "dynamic", "stroom", 2027).velden.prices_from, undefined);
  // Contract: het blok bij vast, dynamisch en gas, en de regels op datum.
  const Contract = geregistreerd.get("dac-view-contract");
  const html = Contract.prototype.render.call(Object.create(Contract.prototype));
  for (const prefix of ["fx", "dyn", "gas"]) {
    assert.ok(html.includes(`id="${prefix}-vanaf-blok"`) && html.includes(`data-vanaf-erbij="${prefix}"`), prefix);
  }
  assert.ok(html.includes('id="gas-vanaf-rij" data-installateur'), "alleen voor de installateur, net als de prijs");
  const el = Object.create(Contract.prototype);
  el.draft_ = { contract: { type: "dynamic", fixed: {}, dynamic: { energy_tax: 0.09161, prices_from: [
    { from: "2027-07-01", energy_tax: null, supplier_markup: 0.02 }, { from: "2027-01-01", energy_tax: 0.08802, supplier_markup: null }] },
    gas: { type: "fixed", price: 1.54, periods: [] }, periods: [] } };
  const host = { innerHTML: "", querySelectorAll: () => [] };
  el.$ = () => host;
  el.paintVanaf_("dyn");
  assert.deepEqual(el.draft_.contract.dynamic.prices_from.map((r) => r.from), ["2027-01-01", "2027-07-01"], "op datum");
  assert.ok(host.innerHTML.indexOf('value="2027-01-01"') < host.innerHTML.indexOf('value="2027-07-01"'));
  assert.ok(host.innerHTML.includes('data-vanaf="dyn:0:energy_tax" value="0.08802"') && host.innerHTML.includes('data-vanaf="dyn:0:supplier_markup" value=""')
    && host.innerHTML.includes('data-vanaf="dyn:1:energy_tax" value="0.08802"') && host.innerHTML.includes('data-vanaf="dyn:1:supplier_markup" value="0.02"'),
    "een leeg veld toont wat in die periode geldt, en zonder opslag in het contract blijft het leeg (v0.309.0)");
  assert.deepEqual(el.draft_.contract.dynamic.prices_from[1], { from: "2027-07-01", energy_tax: null, supplier_markup: 0.02 },
    "tekenen verandert de opslag niet");
  el.paintVanaf_("gas");
  assert.deepEqual(el.draft_.contract.gas.prices_from, [], "gas krijgt een lege lijst");
  // Een nieuw contract: het oude bij de eerdere met de prijs die gisteren gold; de energiebelasting
  // van later blijft, de opslag van de vorige leverancier niet.
  const nieuw = Object.create(Contract.prototype);
  const jaar = new Date().getFullYear();
  nieuw.draft_ = { contract: { type: "fixed", supplier: "x", start: "2025-01-01", periods: [],
    fixed: { all_in_price: 0.3, prices_from: [{ from: "2020-01-01", all_in_price: 0.25 }, { from: `${jaar + 1}-01-01`, all_in_price: 0.2 }] },
    dynamic: { energy_tax: 0.09, supplier_markup: 0.02, prices_from: [{ from: `${jaar + 1}-01-01`, energy_tax: 0.08, supplier_markup: 0.03 }] },
    gas: { type: "fixed", price: 1.5, periods: [], prices_from: [{ from: "2020-01-01", price: 1.4 }] } } };
  nieuw.paint_ = () => {}; nieuw.afterChange_ = () => {}; nieuw.vraagControle_ = () => {};
  nieuw.nieuwContract_("stroom");
  const c = nieuw.draft_.contract;
  assert.equal(c.periods[0].all_in_price, 0.25, "de prijs die gisteren gold");
  assert.deepEqual(c.fixed.prices_from, []);
  assert.deepEqual(c.dynamic.prices_from, [{ from: `${jaar + 1}-01-01`, energy_tax: 0.08, supplier_markup: null }]);
  nieuw.nieuwContract_("gas");
  assert.equal(c.gas.periods[0].price, 1.4);
  assert.deepEqual(c.gas.prices_from, []);
});

// Gedetailleerd in Historie (v0.273.0). Een bewoner van een klantwoning op 14-12-2026 over gas
// per uur: "Het verbruik per uur zegt me helemaal niks", en de eigenaar: "Je zou gebruikers de
// keuze kunnen laten maken, tussen gedetailleerde weergave en weergave per uur".
proef("Historie gedetailleerd: per vijf minuten, de hele dag, de keuze die blijft staan (v0.273.0)", async () => {
  const d = await import("../custom_components/domotiapp_coach/frontend/src/detail.js");
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const st = await import("../custom_components/domotiapp_coach/frontend/src/statistics.js");
  const store = {};
  const oudOpslag = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  try {
    // De keuze: per uur is de standaard, gedetailleerd blijft staan op dit scherm.
    assert.equal(d.weergave(), "uur");
    d.bewaarWeergave("detail");
    assert.equal(d.weergave(), "detail");
    assert.equal(store["dac-history-detail"], "detail");
    d.bewaarWeergave("uur");
    assert.equal(d.weergave(), "uur");
    assert.ok(!("dac-history-detail" in store), "per uur hoeft niet bewaard");
    globalThis.localStorage = { getItem: () => { throw new Error("privé"); }, setItem: () => { throw new Error("vol"); }, removeItem: () => {} };
    assert.equal(d.weergave(), "uur", "zonder opslag gewoon per uur");
    d.bewaarWeergave("detail");
    globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };

    // Het fijnste: vijf minuten uit de recorder, anders de kwartieren.
    const rij = (ms, gem, piek, laag = gem) => ({ utc: new Date(ms), start: new Date(ms), gemiddeld: gem, piek, laagste: laag });
    const t0 = Date.UTC(2026, 11, 14, 2, 0);
    const vijf = new Map([["sensor.net", [rij(t0, 9300, 11500)]]]);
    const kwart = new Map([["sensor.net", [rij(t0, 9000, 11000)]], ["sensor.oud", [rij(t0, 100, 200)]]]);
    assert.equal(d.fijnste(vijf, kwart, "sensor.net").stap, 5);
    assert.equal(d.fijnste(vijf, kwart, "sensor.oud").stap, 15);
    assert.equal(d.fijnste(vijf, kwart, "sensor.niets").stap, 0);

    // Het net: een meter met een teken, omgedraaid; en twee losse meters.
    const getekend = new Map([["sensor.p1", [rij(t0, -2000, 500, -3000), rij(t0 + 300000, 1500, 2500, 800)]]]);
    const n1 = d.netPunten({ grid_mode: "signed", grid_signed: "sensor.p1", grid_signed_invert: true }, (e) => d.fijnste(getekend, null, e));
    assert.deepEqual(n1.afname.map((p) => [p.v, p.piek]), [[2000, 3000], [0, 0]], "omgedraaid: min is afname, het laagste de piek");
    assert.deepEqual(n1.terug.map((p) => [p.v, p.piek]), [[0, 500], [1500, 2500]], "een korte teruglevering binnen een blok van afname is een piek naar het net");
    const los = new Map([["sensor.af", [rij(t0, 800, 900)]], ["sensor.op", [rij(t0, 50, 60)]]]);
    const n2 = d.netPunten({ grid_mode: "split", grid_import: "sensor.af", grid_export: "sensor.op" }, (e) => d.fijnste(null, los, e));
    assert.equal(n2.stap, 15);
    assert.deepEqual([n2.afname[0].v, n2.terug[0].v, n2.afname[0].duur], [800, 50, 900000]);
    // Na een nieuwe meter: de andere vorm als de gekozen niets heeft (zoals netReeks).
    const n3 = d.netPunten({ grid_mode: "signed", grid_signed: "sensor.nieuw", grid_import: "sensor.af" }, (e) => d.fijnste(null, los, e));
    assert.equal(n3.afname[0].v, 800);

    // Ketelpulsen per vijf minuten, zoals de recorder ze op 14-12-2026 gaf (03:00 tot 05:00).
    const pulsen = [0, .030, .017, 0, .028, .025, 0, .025, .027, 0, .026, .026, 0, .027, .026, 0, .025, .027, 0, .026, .026, 0, .027, .026];
    const begin = Date.UTC(2026, 11, 14, 2, 0);
    const blok = pulsen.map((m3, i) => ({ utc: new Date(begin + i * 300000), start: new Date(begin + i * 300000), waarde: m3 }));
    const punten = d.blokPunten(blok);
    assert.equal(punten.length, 24, "24 blokken van vijf minuten in twee uur");
    assert.equal(d.blokPunten(blok, 1000)[1].v, 30, "water in liters");
    const dagBegin = Date.UTC(2026, 11, 13, 23, 0);
    const dagEind = dagBegin + 24 * 3600000;
    const uren = [0, 6, 12, 18].map((u) => ({ ms: dagBegin + u * 3600000, label: `${String(u).padStart(2, "0")}:00` })).concat({ ms: dagEind, label: "24:00" });
    const gas = d.tekenDetail({ W: 280, H: 130, begin: dagBegin, eind: dagEind, uren, boven: [{ punten, kleur: "var(--dac-warn)", soort: "trap" }], eenheid: (v) => `${v} m³` });
    const trap = gas.svg.match(/class="d-vlak" d="([^"]+)"/)[1];
    // Een trede per blok: twee punten per blok, plus begin en eind van het stuk.
    assert.equal((trap.match(/L/g) ?? []).length, 24 * 2 + 1, "elk blok een eigen trede");
    assert.ok(gas.svg.includes('viewBox="0 0 280 130"'), "past op 280 px");
    const labels = [...gas.svg.matchAll(/class="tick" x="([\d.]+)"[^>]*>(\d\d:\d\d)</g)].map((m) => [m[2], Number(m[1])]);
    assert.deepEqual(labels.map((l) => l[0]), ["00:00", "06:00", "12:00", "18:00", "24:00"], "de as is altijd de hele dag");
    assert.ok(labels.every(([, x]) => x >= 0 && x <= 280), "geen bijschrift buiten beeld");
    // Een blok zonder verbruik is een nul, maar een blok dat ontbreekt is een gat, geen schuine lijn.
    const metGat = d.tekenDetail({ W: 390, H: 150, begin: dagBegin, eind: dagEind, uren, boven: [{ punten: [punten[0], punten[1], { ...punten[2], t: punten[2].t + 3600000 }], kleur: "x", soort: "vlak" }], eenheid: String });
    assert.equal((metGat.svg.match(/class="d-vlak" d="[^"]+"/)[0].match(/M/g) ?? []).length, 2, "twee stukken");

    // Aanwijzen: het moment onder de vinger geeft het blok waar het in valt.
    const px = gas.x(begin + 7 * 300000 + 60000);
    const p = d.bijTijd(punten, gas.moment(px));
    assert.equal(p.v, .025);
    assert.equal(d.bijTijd(punten, dagBegin), null, "om middernacht nog geen blok");

    // De schaal: ronde stappen, hoogstens drie lijnen, in de eenheid van de meter.
    assert.deepEqual([d.schaalStap(11500), d.schaalStap(0.03), d.schaalStap(12)], [5000, 0.01, 5]);
    assert.equal(d.mediaan([{ v: 200 }, { v: 9300 }, { v: 250 }]), 250, "het gewone verbruik, niet de piek");
    const net = d.tekenDetail({ W: 390, H: 200, begin: dagBegin, eind: dagEind, uren, boven: [{ punten: d.vermogenPunten([rij(begin, 9300, 11500)], 5), kleur: "x", soort: "vlak", piek: true }], eenheid: (v) => `${v / 1000} kW`, gewoon: 250, nu: begin + 3600000 });
    assert.ok(net.svg.includes(">5 kW<") && net.svg.includes(">10 kW<"), "de schaal in watt");
    assert.ok(net.svg.includes('class="d-piek"') && net.svg.includes('class="d-gewoon"') && net.svg.includes('class="d-nu"'), "de piek, het gewone verbruik en nu");
    const gisteren = d.tekenDetail({ W: 390, H: 200, begin: dagBegin, eind: dagEind, uren, boven: [], eenheid: String, nu: dagEind + 1000 });
    assert.ok(!gisteren.svg.includes('class="d-nu"'), "een andere dag heeft geen nu");

    // Gestapeld: een apparaat met kwartieren en een met vijf minuten op één raster.
    const lagen = d.stapel([
      { punten: [{ t: begin, duur: 900000, v: 1000 }] },
      { punten: [{ t: begin + 300000, duur: 300000, v: 2000 }] },
    ]);
    assert.deepEqual(lagen[0].map((q) => q.v), [1000, 1000, 1000]);
    assert.deepEqual(lagen[1].map((q) => [q.v, q.basis]), [[2000, 1000]], "boven op de eerste");
    assert.deepEqual(d.optellen([[{ t: begin, duur: 300000, v: 1 }], [{ t: begin, duur: 300000, v: 2 }]]).map((q) => q.v), [3]);

    // Zomer- en wintertijd: een dag van 25 uur. De twee uren van 02:00 staan elk op hun eigen plek.
    f.zetHuisZone("Europe/Amsterdam");
    const Hist = geregistreerd.get("dac-view-history");
    const el = Object.create(Hist.prototype);
    el.settings_ = {};
    el.period_ = "day";
    el.offset_ = 0;
    el.periodeStart_ = () => f.alsHuis(Date.UTC(2026, 9, 24, 22, 0));
    const lang = el.detailDag_(500);
    assert.equal(lang.eind - lang.begin, 25 * 3600000, "25 uur");
    assert.equal(lang.uren.at(-1).label, "24:00");
    assert.equal(lang.uren[1].ms - lang.begin, 4 * 3600000, "03:00 is vier echte uren na middernacht");
    const zomer = d.tekenDetail({ W: 390, H: 150, ...lang, boven: [], eenheid: String });
    assert.ok(zomer.x(Date.UTC(2026, 9, 25, 0, 30)) < zomer.x(Date.UTC(2026, 9, 25, 1, 30)), "het tweede 02:30 rechts van het eerste");
    el.periodeStart_ = () => f.alsHuis(Date.UTC(2026, 2, 28, 23, 0));
    const kort = el.detailDag_(280);
    assert.equal(kort.eind - kort.begin, 23 * 3600000, "23 uur");
    assert.deepEqual(kort.uren.map((u) => u.label), ["00:00", "06:00", "12:00", "18:00", "24:00"], "op 280 px om de zes uur");

    // Het ophalen: vijf minuten van de recorder in watt, de blokjes uit de eigen opslag.
    const gevraagd = [];
    const hass = { callWS: async (msg) => {
      gevraagd.push(msg);
      if (msg.type === "recorder/statistics_during_period") return { "sensor.net": [{ start: begin, mean: 9300, min: 9200, max: 11500 }, { start: begin + 300000, mean: null }] };
      return { "sensor.gas": [{ start: begin / 1000, verschil: 0.03 }, { start: begin / 1000 + 300, verschil: -1 }] };
    } };
    const vm = await st.vijfMinuten(hass, ["sensor.net"], new Date(dagBegin), new Date(dagEind));
    assert.equal(gevraagd[0].period, "5minute");
    assert.deepEqual(gevraagd[0].units, { power: "W" });
    assert.deepEqual(vm.get("sensor.net").map((r) => [r.gemiddeld, r.piek, r.laagste, r.utc.getTime()]), [[9300, 11500, 9200, begin]], "een blok zonder gemiddelde telt niet");
    const bl = await st.blokjes(hass, ["sensor.gas"], new Date(dagBegin), new Date(dagEind));
    assert.equal(gevraagd[1].type, "domotiapp_coach/history/blocks");
    assert.deepEqual(bl.get("sensor.gas").map((r) => [r.waarde, r.utc.getTime()]), [[0.03, begin], [0, begin + 300000]], "een teller die terugloopt is geen verbruik");
  } finally {
    f.zetHuisZone(null);
    globalThis.localStorage = oudOpslag;
  }
});

proef("Historie gedetailleerd in de kaarten: het net, gas, een dag van voor de blokjes, en het rapport (v0.273.0)", async () => {
  const f = await import("../custom_components/domotiapp_coach/frontend/src/format.js");
  const Hist = geregistreerd.get("dac-view-history");
  const html = Object.create(Hist.prototype).render();
  assert.ok(html.includes('id="weergave-rij" hidden') && html.includes('<option value="detail">'), "de keuze staat er, verborgen tot Dag");
  const oudTekst = globalThis.document.createTextNode;
  globalThis.document.createTextNode = (tekst) => ({ textContent: tekst });
  try {
    f.zetHuisZone("Europe/Amsterdam");
    const knopen = new Map();
    const svgNep = { getBoundingClientRect: () => ({ left: 0, width: 390 }), querySelector: () => null, querySelectorAll: () => [], addEventListener: (soort, fn) => { (svgNep.l ??= {})[soort] = fn; } };
    const el = Object.create(Hist.prototype);
    el.$ = (sel) => {
      if (!knopen.has(sel)) {
        const knoop = nepEl();
        knoop.getBoundingClientRect = () => ({ width: 390 });
        knoop.querySelector = () => svgNep;
        knopen.set(sel, knoop);
      }
      return knopen.get(sel);
    };
    el.$$ = () => [];
    const dag = f.alsHuis(Date.UTC(2026, 11, 13, 23, 0));
    el.periodeStart_ = () => dag;
    el.period_ = "day";
    el.offset_ = -2;
    el.weergave_ = "detail";
    el.settings_ = { sources: { grid_mode: "signed", grid_signed: "sensor.p1", meters: { gas_enabled: true, gas: "sensor.gas", water_enabled: true, water: "sensor.water" } } };
    const b = Date.UTC(2026, 11, 14, 1, 0);
    const blok = (i, m3) => ({ utc: new Date(b + i * 300000), start: f.alsHuis(b + i * 300000), waarde: m3 });
    const p1 = (i, w, piek) => ({ utc: new Date(b + i * 300000), start: f.alsHuis(b + i * 300000), gemiddeld: w, piek, laagste: w, seconden: 300 });
    el.detail_ = {
      sleutel: `${dag.getTime()}|x`,
      vijf: new Map([["sensor.p1", [p1(0, 9300, 11500), p1(1, 9400, 11491), p1(2, 205, 6926)]]]),
      kwart: new Map(),
      blok: new Map([["sensor.gas", [blok(0, 0), blok(1, 0.030), blok(2, 0.017)]]]),
    };
    // Het net: in watt, met de piek, en aanwijzen zet het tijdstip en de waarde boven de grafiek.
    assert.equal(el.tekenEnergieDetail_(el.$("#stage")), true);
    assert.ok(el.$("#stage").innerHTML.includes('class="d-piek"'), "de piek licht erboven");
    assert.match(el.$("#note").textContent, /^Per vijf minuten/);
    svgNep.l.pointerdown({ clientX: 4 + (382 * (2 * 60 + 7)) / (24 * 60), pointerType: "touch" });
    assert.match(el.$("#totals-title").textContent, /^02:05: van het net 9[.,]40? kW, piek 11[.,]49? kW$/);
    // Gas per vijf minuten als treden; het totaal erboven blijft de dag tot je aanwijst.
    el.rows_ = { gas: [{ start: dag, value: 2.1 }], water: [{ start: dag, value: 0.055 }] };
    el.meters_ = () => ({ solar: [], import: [], export: [], gas: ["sensor.gas"], water: ["sensor.water"] });
    el.paintVolume_("gas", "Gas");
    assert.ok(el.$("#gas-stage").innerHTML.includes('class="d-vlak"'), "treden");
    assert.match(el.$("#gas-note").textContent, /^Per vijf minuten/);
    assert.match(el.$("#gas-total").textContent, /verbruikt$/);
    // Water van een dag zonder blokjes: per uur, en dat gezegd.
    el.paintVolume_("water", "Water");
    assert.ok(!el.$("#water-stage").innerHTML.includes("d-vlak"), "per uur");
    assert.match(el.$("#water-note").textContent, /niets bewaard, dus per uur/);
    // Met blokjes: water in liters, ook bij aanwijzen (een tap van 6 L om 02:05).
    el.detail_ = { ...el.detail_, blok: new Map([...el.detail_.blok, ["sensor.water", [blok(0, 0), blok(1, 0.006)]]]) };
    el.paintVolume_("water", "Water");
    assert.ok(el.$("#water-stage").innerHTML.includes(" L<"), "de schaal in liters");
    svgNep.l.pointerdown({ clientX: 4 + (382 * (2 * 60 + 7)) / (24 * 60), pointerType: "touch" });
    assert.equal(el.$("#water-total").textContent, "6 L om 02:05");
    // Ouder dan tien dagen: kwartieren, en de zin zegt waarom.
    el.detail_ = { ...el.detail_, vijf: new Map(), kwart: new Map([["sensor.p1", [{ ...p1(0, 9000, 11000), seconden: 900 }]]]) };
    el.$("#note").textContent = "";
    assert.equal(el.tekenEnergieDetail_(el.$("#stage")), true);
    assert.match(el.$("#note").textContent, /^Per kwartier, want per vijf minuten bewaart Home Assistant tien dagen/);
    // Zonder vermogen van het net (alleen tellers) blijft het per uur.
    el.detail_ = { ...el.detail_, kwart: new Map() };
    assert.equal(el.tekenEnergieDetail_(el.$("#stage")), false);
    // Per uur gekozen, of een week: nooit gedetailleerd.
    el.weergave_ = "uur";
    assert.equal(el.detailAan_(), false);
    el.weergave_ = "detail";
    el.period_ = "week";
    assert.equal(el.detailAan_(), false);
    // Het rapport leest de vakken van de dag, ook als de grafiek gedetailleerd is.
    const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
    const voor = bron.slice(bron.indexOf("  paintChart_() {"), bron.indexOf("if (this.detailAan_() && this.tekenEnergieDetail_(stage)) return;"));
    assert.ok(voor.includes("this.rowsShown_ = rows;"), "rowsShown_ staat er vóór het gedetailleerde vertakken");
  } finally {
    f.zetHuisZone(null);
    globalThis.document.createTextNode = oudTekst;
  }
});

// Indelen in Historie (v0.273.0), zoals het overzicht: per kaart verbergen en de volgorde met
// pijltjes, niet slepen (de eigenaar op 14-12-2026, afvinklijst).
proef("Historie indelen: verbergen, de volgorde, een nieuwe kaart en wat er niet is (v0.273.0)", async () => {
  const layout = await import("../custom_components/domotiapp_coach/frontend/src/layout.js");
  const store = {};
  const oudOpslag = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  try {
    const H = layout.HISTORIE;
    const Hist = geregistreerd.get("dac-view-history");
    const html = Object.create(Hist.prototype).render();
    // Elke kaart van de lijst staat in Historie, en elke data-card in de lijst.
    const inBron = [...html.matchAll(/data-card="([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(inBron, layout.HISTORY_CARDS.map((c) => c.id));
    assert.ok(html.includes('id="arrange-open"') && !html.includes("draggable"), "pijltjes, niet slepen");
    assert.deepEqual(H.effectiveLayout().map((c) => c.id), ["energie", "fasen", "apparaten", "tijdlijn", "geld", "gas", "water"]);
    // Een eigen sleutel: het overzicht verandert er niet door.
    H.saveLayout([{ id: "gas" }, { id: "energie", hidden: true }]);
    assert.ok("dac-history-layout" in store && !("dac-overview-layout" in store));
    // Een kaart die er later bij kwam (hier: alles behalve gas en energie) na zijn voorganger.
    assert.deepEqual(H.effectiveLayout().map((c) => `${c.id}${c.hidden ? "-" : ""}`),
      ["gas", "water", "energie-", "fasen", "apparaten", "tijdlijn", "geld"]);
    // Onbekend en dubbel valt weg; rommel in de opslag geeft de standaard.
    store["dac-history-layout"] = JSON.stringify([{ id: "weg" }, { id: "water" }, { id: "water" }]);
    const schoon = H.effectiveLayout().map((c) => c.id);
    assert.ok(schoon.length === 7 && new Set(schoon).size === 7 && !schoon.includes("weg"), JSON.stringify(schoon));
    store["dac-history-layout"] = "{kapot";
    assert.equal(H.effectiveLayout().length, 7);
    // Schuiven slaat een kaart over die er niet is (geen fasen bij deze installatie).
    const lijst = H.defaultLayout();
    const zonderFasen = (id) => id !== "fasen";
    assert.deepEqual(layout.schuif(lijst, "apparaten", -1, zonderFasen).map((c) => c.id).slice(0, 3), ["apparaten", "fasen", "energie"]);
    assert.equal(layout.schuif(lijst, "energie", -1), null, "de bovenste kan niet hoger");
    assert.equal(layout.schuif(lijst, "fasen", 1, zonderFasen), null, "een kaart die er niet is schuift niet");

    // Op het scherm: de volgorde met order, verborgen met data-off, en balken alleen op wat er is.
    const knopen = new Map();
    const el = Object.create(Hist.prototype);
    el.$ = (sel) => {
      if (!knopen.has(sel)) {
        const k = nepEl();
        k.querySelector = () => k.balk ?? null;
        k.querySelectorAll = () => [];
        k.prepend = (kind) => { k.balk = kind; };
        knopen.set(sel, k);
      }
      return knopen.get(sel);
    };
    el.$$ = () => [];
    el.rendered_ = true;
    el.toggleAttribute = () => {};
    store["dac-history-layout"] = JSON.stringify([{ id: "gas" }, { id: "energie", hidden: true }]);
    el.paintIndeling_();
    assert.equal(el.$('[data-card="gas"]').style.order, "1");
    assert.ok("data-off" in el.$('[data-card="energie"]').attributen && !("data-off" in el.$('[data-card="gas"]').attributen));
    el.$('[data-card="fasen"]').hidden = true;
    el.$("#arrange-bar").hidden = true;
    const oudMaak = globalThis.document.createElement;
    globalThis.document.createElement = (tag) => {
      const balk = nepEl(tag);
      const delen = new Map();
      balk.querySelector = (sel) => {
        if (!delen.has(sel)) {
          const deel = nepEl();
          deel.classList = { toggle() {} };
          delen.set(sel, deel);
        }
        return delen.get(sel);
      };
      balk.querySelectorAll = () => [];
      return balk;
    };
    try {
      el.startIndelen_();
    } finally {
      globalThis.document.createElement = oudMaak;
    }
    assert.ok(!el.$('[data-card="fasen"]').balk, "geen balk op een kaart die er niet is");
    assert.ok(el.$('[data-card="gas"]').balk, "wel op de rest");
    el.wisselKaart_("energie");
    assert.ok(!JSON.parse(store["dac-history-layout"]).find((c) => c.id === "energie").hidden, "het oog zet hem terug");
    el.schuifKaart_("apparaten", -1);
    assert.ok(JSON.parse(store["dac-history-layout"]).map((c) => c.id).indexOf("apparaten") < JSON.parse(store["dac-history-layout"]).map((c) => c.id).indexOf("energie"), "over fasen heen, voor energie");
    // Het rapport staat los van wat er op het scherm verborgen is.
    const bron = readFileSync(new URL("../custom_components/domotiapp_coach/frontend/src/views/history.js", import.meta.url), "utf8");
    const rapport = bron.slice(bron.indexOf("  async reportData_("), bron.indexOf("  vermogenBronnen_() {"));
    assert.ok(!/indeling_|data-off|HISTORIE/.test(rapport), "reportData_ kijkt niet naar de indeling");
  } finally {
    globalThis.localStorage = oudOpslag;
  }
});

for (const [naam, fn] of proeven) {
  try {
    await fn();
    goed += 1;
    console.log(`  ${naam}`);
  } catch (error) {
    fout += 1;
    console.log(`  FOUT  ${naam}`);
    console.log(`        ${error.message.split("\n").slice(0, process.env.LANG_FOUT ? 14 : 1).join("\n")}`);
  }
}
console.log(`\n${goed} goed, ${fout} fout`);
process.exit(fout ? 1 : 0);
