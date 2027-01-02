/**
 * Historie -- what this house did per day, week, month or year.
 *
 * Reads Home Assistant's own long-term statistics and stores nothing of its
 * own; see statistics.js for why that is the whole point.
 *
 * The bars are the same drawing the energy dashboard makes, for a reason: above
 * the line is what the house used, split into the part that came from its own
 * roof and the part that was bought, and below the line is what went back to
 * the grid. In one shape that answers both "how much did I use" and "how much
 * of it was my own", and the second question is the one this panel exists for.
 *
 * Consumption is derived rather than measured, exactly as it is on Overzicht:
 * generation plus what came in, minus what went out, and since v0.101.2 minus
 * what a home battery took in net (`fetchBattery`). A separate house meter
 * would only add a way for them to disagree.
 */

import { DacElement, define } from "../base.js";
import { icons } from "../icons.js";
import { LOGO_URL } from "../theme.js";
import { alsHuis, energy, euro, geldBedrag, huisNu, percent, signedPower, vanHuis } from "../format.js";
import { deviceLabel, deviceLabelMap } from "../devices.js";
import { datum, getal, locale, nt, t, tijd, tn } from "../i18n.js";

/** Het merkteken op het rapport. */
import { accuRendement, allInPrijzen, contractAt, laadCoachPrijzen, tariff, volgCoach } from "../data-source.js";
import { ZOOM_MAX, balkSoort, legenda, metHerkomst, netReeks, stippen, tekenTijdlijn, tekenUitleg, tijdlijn, zoomStap } from "../tijdlijn.js";
import { afleveren, base64Van } from "../pdf.js";
import { reportPdf } from "../report.js";
import { faseBronnen, faseEntiteiten, faseKwartieren, overZekering, zekeringKeuzes } from "../fasen.js";
import { csvOpmaak, csvTabel, csvTekst } from "../csv.js";
import { beurtenIn, delen, opmerking, perApparaat, totalen, woorden } from "../savings.js";
import { SALDEREN_TOT, aandeelOp, accuVerdiend, accuZon, balans, prijsOp, salderen, schaalKosten, vlakkePrijs } from "../geld.js";
import {
  PERIODS,
  combine,
  fetchBattery,
  fetchDevices,
  fetchPeriod,
  fetchPrices,
  fetchSoc,
  periodEnd,
  periodLabel,
  periodStart,
  quarters,
  samenvatting,
  vijfMinuten,
  blokjes,
  withStatistics,
} from "../statistics.js";
import { WEERGAVEN, blokPunten, bijTijd, bewaarWeergave, fijnste, mediaan, netPunten, optellen, stapel as stapelLagen, tekenDetail, vermogenPunten, weergave } from "../detail.js";
import { HISTORIE, schuif } from "../layout.js";

/** De maand waarin het stroomcontract (of anders het gascontract) ingaat, 1 tot 12, of null (v0.137.0). */
export function jaarMaandContract(contract) {
  const start = contract?.start || contract?.gas?.start || "";
  const m = /^\d{4}-(\d{2})-\d{2}$/.exec(start);
  return m ? Number(m[1]) : null;
}

/** Waar de terugknop je heen brengt, per tijdvak; vertaald waar hij getoond wordt. */
const NOW_LABEL = {
  day: nt("Vandaag"),
  week: nt("Deze week"),
  month: nt("Deze maand"),
  year: nt("Dit jaar"),
};

/** Hoe oud de kwartieren van de tijdlijn van vandaag mogen zijn voor ze opnieuw komen. */
const TIJDLIJN_VERS_MS = 5 * 60 * 1000;

/**
 * Bij welke periodes de tijdlijn staat. Een dag sinds v0.115.0, een week sinds
 * v0.116.1: de eigenaar op 13-10-2026, bij Week, "waarom is de tijdlijn weg die
 * wil ik wel behouden". Een maand aan balken leest niemand meer.
 */
const TIJDLIJN_PERIODES = new Set(["day", "week"]);

/** Hoe ver vóór de periode de herkomst in de batterij begint te tellen (`laadHerkomst_`). */
const AANLOOP_MS = 2 * 24 * 3600 * 1000;

/** Tot welke accustand de laagste van de aanloop en de periode als leeg telt, in procent. */
const LEEG_HOOGSTENS = 25;

/** Drawing units; the chart measures itself in pixels like the price chart. */
const MIN_W = 240;
const TOP = 18;
const BOTTOM_PAD = 22;

/**
 * Getallen voor het rapport, in de taal van het paneel (v0.140.0). Met punt of komma bij
 * duizendtallen, zoals het rapport ze altijd schreef: een jaar gas is 1.234,5 m³.
 */
const aantal = (value, digits = 1) =>
  value.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });

/**
 * Een hoeveelheid van een m³-meter, zoals een mens hem leest (v0.264.0). Water in liters, zoals Home Assistant het
 * toont: een uur van 50 liter stond als "0,0 m³" (een bewoner op 02-12-2026, met de grafiek van Home Assistant ernaast
 * die 30 liter om 06:50 liet zien). De eigenaar: "Wellicht water op L zetten ipv m3". Gas blijft in m³, met twee
 * decimalen onder de 1 m³, anders is een uur van 0,04 m³ ook nul.
 */
const volume = (soort, m3) =>
  soort === "water"
    ? `${aantal(m3 * 1000, 0)} L`
    : `${aantal(m3, Math.abs(m3) < 1 && m3 !== 0 ? 2 : 1)} m³`;

/**
 * Wat het huis in één vak gebruikte, met de thuisbatterij erbij (v0.101.2).
 *
 * `battery` is wat de batterijen netto opnamen, laden positief. Verbruik is dan
 * de eigen zon plus wat er van het net kwam, min wat de batterij opnam: een
 * nacht op de batterij is verbruik, een middag laden niet. `zonInAccu` is de zon
 * die de batterij in ging, voor In geld over de tijd dat de coach dat nog niet
 * zelf telde (`voor`).
 *
 * Met `herk`, de som van `herkomst` over de uren van dit vak (v0.144.0), is wat
 * niet van het net kwam de zon die meteen het huis in ging plus het zondeel van
 * wat de batterij aan het huis gaf. De eigenaar op 22-10-2026: "Als mijn accu is
 * geladen met netstroom, kan dat nooit resultaat hebben in mijn
 * zelfvoorzienendheid." Daarvoor haalde dit alleen binnen één vak netladen eraf,
 * en telde alles wat de batterij gaf als eigen stroom: 's nachts van het net
 * geladen en 's ochtends ontladen stond als zelfvoorzienend. `own` is dan de zon
 * min wat er terugging, ook onder nul, want wat terugging kan uit de batterij
 * komen. Zonder batterij is er geen `herk` en blijft het zoals het was.
 */
export function huisMetAccu(own, bought, accu = { battery: 0, voor: 0 }, herk = null) {
  const battery = Number(accu?.battery) || 0;
  const used = Math.max(0, own + bought - battery);
  let fromGrid;
  let accuEigen;
  if (herk) {
    const eigen = Math.min(used, Math.max(0, (Number(herk.zonHuis) || 0) + (Number(herk.accuZon) || 0)));
    fromGrid = used - eigen;
    accuEigen = Math.min(Math.max(0, Number(herk.accuZon) || 0), eigen);
  } else {
    const vanNetInAccu = Math.max(0, Math.max(0, battery) - Math.max(0, own));
    fromGrid = Math.min(used, Math.max(0, bought - vanNetInAccu));
  }
  const uit = {
    used,
    fromGrid,
    ownUse: used - fromGrid,
    battery,
    zonInAccu: Math.min(Math.max(0, Number(accu?.voor) || 0), Math.max(0, own)),
  };
  if (accuEigen !== undefined) uit.accuEigen = accuEigen;
  return uit;
}

/**
 * Waar de stroom in de thuisbatterij vandaan kwam, uur voor uur (v0.144.0).
 *
 * De eigenaar op 22-10-2026: "Zelfvoorzienend kan alleen maar door gebruikte
 * stroom afkomstig van de zon die ik direct verbruik, óf eerst in de accu is
 * opgeslagen." Dus wordt bijgehouden wat er in de batterij zit (`E`) en hoeveel
 * daarvan zon is (`Z`), op volgorde van tijd en over de grenzen van een dag of
 * een week heen. Per uur:
 *
 * - Wat terugging is eerst zon, tot er geen zon meer is; de rest kwam uit de
 *   batterij (handelen) en is geen opwek. Ging er meer terug dan zon en batterij
 *   samen gaven in een uur waarin de opwekmeter niets meldde (een omvormer die er
 *   later bij kwam), dan telt dat deel als zon, zoals Opgewekt het zonder batterij
 *   ook altijd deed. Meldde de meter wel iets (`zonGemeten`), dan is het verschil
 *   ruis tussen twee meters die op andere momenten tellen, en geen opwek: thuis
 *   telde dat in oktober 2026 3,1 kWh bij (v0.144.2).
 * - De overige zon gaat eerst de batterij in, de rest naar het huis; wat de
 *   batterij verder opnam kwam van het net. Zo verdeelt het energiedashboard van
 *   Home Assistant het ook, en zo telde Historie het voor v0.144.0. In v0.144.0
 *   ging de zon eerst naar het huis en het net de batterij in, en dan steeg
 *   zelfvoorzienend op een dag met zon (in een klantwoning op 20-10-2026 van
 *   43,1 naar 46,4 %), terwijl er alleen netstroom bij hoort te komen die niet
 *   meer als eigen telt. Nu is eigen per uur nooit meer dan voorheen.
 * - Wat eruit kwam heeft de verhouding zon en net van wat erin zat. Wat eruit
 *   kwam zonder dat er iets bekend in zat (geen aanloop, een gat) telt als net:
 *   beter een procent te weinig dan stroom van het net als eigen zon.
 *
 * Het verlies in de batterij valt naar verhouding weg zodra hij boven de
 * opgegeven capaciteit zou komen (`capaciteit`, de som van de batterijen), en een
 * uur waarin hij leeg was (`leeg`) begint opnieuw. Meerdere batterijen zijn één
 * voorraad. Kent Home Assistant niet.
 *
 * Met `rte` (het rendement heen en terug, v0.147.0) haalt wat eruit komt er
 * `eruit / rte` uit: wat de batterij afgeeft kostte meer om erin te krijgen. Met
 * `prijs` (een functie van het begin van het uur naar `{koop, terug}`) rekent hij
 * ook wat het bespaarde, zoals de eigenaar en de bewoner van een klantwoning het op
 * 22-10-2026 vastlegden: zon die meteen het huis in ging scheelt de inkoopprijs van
 * dat uur (`zonEuro`). Zon die eerst de batterij in ging kost wat terugleveren op dat
 * moment had opgeleverd, en scheelt de inkoopprijs als hij later het huis in gaat
 * (`accuEuro`): "Dus de besparing bij vast is op dat moment nog €0. Besparing bij
 * dynamisch is op dat moment 0,20." Stroom die de batterij van het net kocht scheelt
 * alleen het verschil met de prijs als hij het huis in gaat ("Inkopen op €0,10, en
 * gebruiken op €0,30 levert een besparing op van €0,20"), en wat de batterij aan het
 * net verkocht levert op wat het opbracht min wat die stroom kostte (`handelEuro`,
 * bij de coach: "de acuu goedkoop laten inkopen en duur ontladen dat is wel besparen
 * door de coach"). Stroom waarvan niet bekend is wat erin ging telt niet mee.
 *
 * @param {{start: number, solar?: number, bought?: number, sold?: number, erin?: number,
 *   eruit?: number, leeg?: boolean, zonGemeten?: boolean}[]} uren op volgorde van tijd, in kWh
 * @param {{capaciteit?: number|null, rte?: number|null,
 *   prijs?: ((start: number) => {koop: number|null, terug: number|null})|null}} [opties]
 * @returns {Map<number, {opwek: number, zonHuis: number, accuZon: number, zonNet: number,
 *   zonAccuNet: number, zonEuro?: number, accuEuro?: number, handelEuro?: number}>} per uur
 *   de opwek, de zon die meteen het huis in ging, het zondeel van wat de batterij aan het
 *   huis gaf, de zon die meteen naar het net ging, het zondeel van wat de batterij aan het
 *   net gaf, en met `prijs` wat elk daarvan bespaarde in euro
 */
export function herkomst(uren, { capaciteit = null, rte = null, prijs = null } = {}) {
  const uit = new Map();
  const kwh = (waarde) => Math.max(0, Number(waarde) || 0);
  const rendement = rte > 0.3 && rte <= 1 ? rte : 1;
  // De inhoud, het zondeel ervan, en wat beide kostten om erin te krijgen (euro).
  let inhoud = 0;
  let zon = 0;
  let zonWaarde = 0;
  let netWaarde = 0;
  const neem = (deel) => {
    const weg = Math.min(deel, inhoud);
    if (weg <= 0 || inhoud <= 0) return [0, 0, 0, 0];
    const zonWeg = (weg * zon) / inhoud;
    const zw = zon > 0 ? (zonWaarde * zonWeg) / zon : 0;
    const net = inhoud - zon;
    const nw = net > 0 ? (netWaarde * (weg - zonWeg)) / net : 0;
    inhoud -= weg;
    zon = Math.max(0, zon - zonWeg);
    zonWaarde -= zw;
    netWaarde -= nw;
    return [weg, zonWeg, zw, nw];
  };
  for (const uur of uren ?? []) {
    if (uur.leeg) {
      inhoud = zon = zonWaarde = netWaarde = 0;
    }
    const erin = kwh(uur.erin);
    const eruit = kwh(uur.eruit);
    const terug = kwh(uur.sold);
    const opwek = uur.zonGemeten ? kwh(uur.solar) : Math.max(kwh(uur.solar), terug - eruit);
    const huis = Math.max(0, opwek + kwh(uur.bought) + eruit - terug - erin);
    const zonNet = Math.min(terug, opwek);
    const accuNet = Math.min(eruit, terug - zonNet);
    const zonIn = Math.min(erin, opwek - zonNet);
    const zonHuis = Math.min(opwek - zonNet - zonIn, huis);
    const p = prijs ? prijs(uur.start) : null;
    const koop = p?.koop ?? null;
    // Een onbekende terugleverprijs telt als nul, zoals de coach zelf plant (`_kosten` in
    // batterij.py). De eigenaar op 22-10-2026, bij een negatieve opgeslagen zon in een
    // woning met twee tijdvakken: "onbekende teruglevering 0 inderdaad" (v0.147.1).
    const terugPrijs = p?.terug ?? 0;

    // Eerst wat er al in zat, dan wat er dit uur bij kwam.
    const nodig = eruit / rendement;
    const [weg1, zon1, zw1, nw1] = neem(nodig);
    inhoud += erin;
    zon += zonIn;
    zonWaarde += zonIn * (terugPrijs ?? 0);
    netWaarde += (erin - zonIn) * (koop ?? 0);
    const [weg2, zon2, zw2, nw2] = neem(nodig - weg1);
    if (capaciteit > 0 && inhoud > capaciteit) {
      const deel = capaciteit / inhoud;
      zon *= deel;
      zonWaarde *= deel;
      netWaarde *= deel;
      inhoud = capaciteit;
    }
    zon = Math.min(zon, inhoud);

    const naarHuis = eruit - accuNet;
    // Wat eruit kwam als deel van wat er nodig was; de rest is onbekend en telt als net.
    const zonDeel = nodig > 0 ? (zon1 + zon2) / nodig : 0;
    const netDeel = nodig > 0 ? (weg1 + weg2 - zon1 - zon2) / nodig : 0;
    const accuZon = eruit > 0 ? Math.min(naarHuis * zonDeel, huis - zonHuis) : 0;
    const zonAccuNet = accuNet * zonDeel;
    const rij = { opwek, zonHuis, accuZon: Math.max(0, accuZon), zonNet, zonAccuNet };
    if (prijs && koop !== null) {
      const thuis = eruit > 0 ? naarHuis / eruit : 0;
      const weg = eruit > 0 ? accuNet / eruit : 0;
      const zw = zw1 + zw2;
      const nw = nw1 + nw2;
      rij.zonEuro = zonHuis * koop;
      rij.accuEuro = naarHuis * zonDeel * koop - thuis * zw;
      rij.handelEuro = naarHuis * netDeel * koop - thuis * nw + accuNet * (zonDeel + netDeel) * (terugPrijs ?? 0) - weg * (zw + nw);
    }
    uit.set(uur.start, rij);
  }
  return uit;
}

/**
 * Hoe één vak van de grafiek gestapeld wordt (v0.126.2), op het scherm en in het
 * rapport hetzelfde. Boven de lijn wat het huis gebruikte: eigen zon onderin,
 * dan wat uit de batterij kwam, dan wat van het net kwam, zodat onderaan staat
 * wat niets kostte of al betaald was. Onder de lijn wat het huis verliet: eerst
 * wat de batterij in ging, dan wat naar het net ging. De batterij heeft één
 * kleur; boven of onder de lijn zegt welke kant op. De eigenaar op 16-10-2026,
 * bij Historie met de tegels Batterij geladen en ontladen erboven: "ik zie geen
 * geschiedenis van de batterij?", en hij koos de grafiek zoals het
 * energiedashboard.
 *
 * Uit de batterij is hooguit wat het huis niet van het net kreeg (`ownUse`),
 * zodat de balk precies Verbruikt blijft. Sinds v0.144.0 staat er alleen het
 * zondeel van wat de batterij gaf (`accuEigen`, uit `herkomst`); wat er 's nachts
 * van het net in ging en later het huis in, staat bij van het net, net als in
 * Zelfvoorzienend.
 *
 * @returns {{boven: [string, number][], onder: [string, number][]}} per deel de
 *   klasse en de kWh, van de lijn af
 */
export function stapel(row) {
  const kwh = (waarde) => Math.max(0, Number(waarde) || 0);
  const nietNet = kwh(row.ownUse);
  const uit = Math.min(kwh(row.accuEigen ?? row.accuUit), nietNet);
  return {
    boven: [
      ["own", nietNet - uit],
      ["accu", uit],
      ["bought", kwh(row.fromGrid)],
    ],
    onder: [
      ["accu", kwh(row.accuIn)],
      ["sold", kwh(row.sold)],
    ],
  };
}

/** Hoeveel apparaten een eigen kleur krijgen (`--dac-app-1` tot en met 6); de rest is grijs. */
const APP_KLEUREN = 6;

/**
 * Wat er in elk vak van de grafiek valt, uit rijen van een uur, een dag of een
 * maand (v0.121.0). `tijden` zijn de begintijden van de vakken, `einde` het
 * eind van de periode; een rij erbuiten telt niet mee. Een teller geeft zijn
 * vakken al, een schatting uit het vermogen komt per uur (`fetchDevices`).
 */
export function perVak(rijen, tijden, einde) {
  const uit = tijden.map(() => 0);
  for (const [tijd, kwh] of rijen ?? []) {
    const i = vakVan(tijden, tijd, einde);
    if (i < 0) continue;
    uit[i] += Number(kwh) || 0;
  }
  return uit;
}

/** In welk vak een tijd valt, of -1 als hij ervoor of na het einde valt. */
export function vakVan(tijden, tijd, einde) {
  let i = tijden.length - 1;
  while (i >= 0 && tijden[i] > tijd) i -= 1;
  if (i < 0 || tijd >= (tijden[i + 1] ?? einde)) return -1;
  return i;
}

/**
 * Wat een reeks uren kostte, elk uur tegen zijn eigen prijs (v0.310.0), per vak van de grafiek.
 * Een bewoner van een klantwoning op 02-01-2027 laadt in de goedkope uren; per dag gerekend kostte
 * zijn december € 469,62, per uur € 399,75, en zijn leverancier zei € 399,72. `compleet` per vak is
 * false als een uur met verbruik geen prijs heeft.
 *
 * @param {Iterable<[number, number]>} rijen tijd en kWh per uur
 * @param {number[]} tijden het begin van elk vak
 * @param {number} einde het einde van het laatste vak
 * @param {(tijd: number) => number|null} prijsVan de inkoopprijs van dat uur
 */
export function kostenPerVak(rijen, tijden, einde, prijsVan) {
  const euro = tijden.map(() => 0);
  const compleet = tijden.map(() => true);
  for (const [tijd, kwh] of rijen ?? []) {
    if (!(Number(kwh) > 0)) continue;
    const i = vakVan(tijden, tijd, einde);
    if (i < 0) continue;
    const prijs = prijsVan(tijd);
    if (prijs === null || prijs === undefined || !Number.isFinite(Number(prijs))) {
      compleet[i] = false;
      continue;
    }
    euro[i] += Number(kwh) * Number(prijs);
  }
  return { euro, compleet };
}

/**
 * Het verbruik per apparaat over de vakken van de grafiek (v0.121.0), zoals
 * "Afzonderlijke apparaten" in het energiedashboard van Home Assistant. De
 * eigenaar op 15-10-2026: "ik wil ook het energieverbruik per apparaat kunnen
 * zien in historie zoals het HA energy dashboard", "per dag per jaar etc".
 *
 * De thuisbatterij hoort er niet bij: die verbruikt niet, die schuift op. Elk
 * apparaat houdt zijn kleur op de volgorde van Apparaten en niet op grootte,
 * zodat een andere periode hem niet overschildert; vanaf het zevende valt het
 * onder "Overige apparaten". Een vak telt nooit onder nul (een teller die
 * opnieuw begint).
 *
 * Sinds v0.268.0 houdt "Overige apparaten" elk apparaat apart bij in `leden`, zodat de lijst
 * eronder elk apparaat bij naam noemt (`alleApparaten`). Een bewoner van een klantwoning op
 * 13-12-2026, met negen apparaten: "Nu kun je in principe nergens zien wat een betreffend
 * apparaat heeft verbruikt die dag, tenzij die bij de eerste 6 hoort."
 *
 * @returns {{id: string, label: string, kleur: number|"rest", vakken: number[],
 *   totaal: number, exact: boolean, entity?: string, leden?: object[]}[]} op de volgorde van Apparaten
 */
export function apparaatReeksen(devices, stats, tijden, einde, prijsVan = null) {
  const labels = deviceLabelMap(devices ?? []);
  const reeksen = [];
  const overig = { id: "__overig__", label: t("Overige apparaten"), kleur: "rest", vakken: tijden.map(() => 0), totaal: 0, exact: true, leden: [] };
  // De kosten per uur (v0.310.0): met `prijsVan` krijgt elke reeks `euro` en `compleet` per vak.
  if (prijsVan) Object.assign(overig, { euro: tijden.map(() => 0), compleet: tijden.map(() => true) });
  let plek = 0;
  for (const device of devices ?? []) {
    if (!device || device.type === "thuisbatterij" || (!device.entity && !device.energy_entity)) continue;
    plek += 1;
    const gevonden = stats?.get(device.id);
    if (!gevonden) continue;
    const vakken = perVak(gevonden.rows, tijden, einde).map((kwh) => Math.max(0, kwh));
    const totaal = vakken.reduce((som, kwh) => som + kwh, 0);
    if (totaal < 0.01) continue;
    const reeks = {
      id: device.id,
      label: labels.get(device.id) ?? deviceLabel(device),
      kleur: plek > APP_KLEUREN ? "rest" : plek,
      vakken,
      totaal,
      exact: gevonden.exact !== false,
      entity: device.entity || null,
      ...(prijsVan ? kostenPerVak(gevonden.rows, tijden, einde, prijsVan) : {}),
    };
    if (plek > APP_KLEUREN) {
      vakken.forEach((kwh, i) => { overig.vakken[i] += kwh; });
      if (prijsVan) {
        reeks.euro.forEach((e, i) => { overig.euro[i] += e; });
        reeks.compleet.forEach((c, i) => { overig.compleet[i] &&= c; });
      }
      overig.totaal += totaal;
      overig.exact &&= reeks.exact;
      overig.leden.push(reeks);
      continue;
    }
    reeksen.push(reeks);
  }
  if (overig.totaal >= 0.01) reeksen.push(overig);
  return reeksen;
}

/** Elk apparaat apart (v0.268.0): "Overige apparaten" uit de balken weer in zijn leden. */
export const alleApparaten = (reeksen) => (reeksen ?? []).flatMap((reeks) => reeks.leden ?? [reeks]);

/**
 * Wat een apparaat kostte (v0.268.0): elk vak tegen de inkoopprijs van dat vak, ook wat uit de
 * eigen zon of de thuisbatterij kwam. Dezelfde som voor de lijst in Historie en de kolom Kosten
 * in het rapport (`deviceRows_`). `compleet` is false als een vak met verbruik geen prijs heeft.
 *
 * @param {number[]} kwhs het verbruik per vak
 * @param {number[]} tijden het begin van elk vak
 * @param {(tijd: number) => number|null} prijsVan de inkoopprijs van een vak
 */
export function vakKosten(kwhs, tijden, prijsVan) {
  let euro = 0;
  let compleet = true;
  kwhs.forEach((kwh, i) => {
    if (!(kwh > 0)) return;
    const prijs = prijsVan(tijden[i]);
    if (prijs === null || prijs === undefined || !Number.isFinite(Number(prijs))) {
      compleet = false;
      return;
    }
    euro += kwh * Number(prijs);
  });
  return { euro, compleet };
}

/**
 * Wat een reeks van Per apparaat kostte (v0.310.0): over alles of over één vak. Met de kosten per
 * uur (`euro` uit `apparaatReeksen`) die; anders elk vak tegen de prijs van dat vak (`vakKosten`).
 */
export function reeksKosten(reeks, tijden, prijsVan, index = null) {
  if (Array.isArray(reeks?.euro)) {
    if (index !== null) return { euro: reeks.euro[index] ?? 0, compleet: reeks.compleet?.[index] !== false };
    return { euro: reeks.euro.reduce((a, b) => a + b, 0), compleet: (reeks.compleet ?? []).every(Boolean) };
  }
  return index === null
    ? vakKosten(reeks.vakken, tijden, prijsVan)
    : vakKosten([reeks.vakken[index]], [tijden[index]], prijsVan);
}

/** How one bucket is named in the read-out above the chart. */
function bucketTitle(period, date) {
  if (period === "day") {
    return t("{van} tot {tot}", {
      van: `${String(date.getHours()).padStart(2, "0")}:00`,
      tot: `${String((date.getHours() + 1) % 24).padStart(2, "0")}:00`,
    });
  }
  if (period === "year") return datum(date, { month: "long", year: "numeric" });
  return datum(date, { weekday: "long", day: "numeric", month: "long" });
}

/**
 * Een vermogen als tekst, met de eenheid die er bij de grootte past.
 *
 * Met het teken erbij, anders dan op de meeste plekken in het paneel. In een
 * tabel staat er geen pijl en geen kleur naast, en bij een netmeter die met een
 * teken werkt is dat het enige verschil tussen zes kilowatt afnemen en zes
 * kilowatt terugleveren.
 */
function watt(value) {
  if (!Number.isFinite(value)) return "";
  const { value: getal, unit } = signedPower(value);
  return `${getal} ${unit}`;
}

/**
 * Hoe fijn het verloop per periode wordt getoond.
 *
 * Op een dag is dat het kwartier waarin het bewaard wordt; fijner bestaat niet
 * en grover zou de pieken uitsmeren. Over een maand zouden kwartieren bijna
 * drieduizend regels per apparaat opleveren, en dat is geen rapport meer maar
 * een gegevensbestand. De piek blijft in elk tijdvak de echte piek: bij het
 * samenvoegen wordt de hoogste van de kwartieren genomen en niet een nieuw
 * gemiddelde.
 *
 * De kop en de uitleg blijven Nederlands (`nt`) en worden vertaald waar het rapport
 * ze neerzet, want bij het laden van de module is de taal nog niet bekend.
 */
const KORRELS = {
  quarter: {
    kop: nt("Kwartier"),
    // Op het echte moment (v0.180.0), zodat de twee kwartieren van 02:15 bij de wintertijd er
    // allebei staan.
    sleutel: (rij) => (rij.utc ?? rij.start).getTime(),
    begin: (d) => d,
    label: (d, period) => metDag(d, period, tijd(d, { hour: "2-digit", minute: "2-digit" })),
    uitleg: [
      nt("Elk kwartier van deze dag, met het laagste, het gemiddelde en de piek."),
      nt("De piek is de hoogste waarde die de sensor binnen dat kwartier gemeld heeft, dus zo scherp als je meter meet."),
      nt("Kwartieren waarin de sensor niets liet horen staan er niet in."),
    ],
  },
  hour: {
    kop: nt("Uur"),
    // Het echte begin van het uur: het uur van 02:00 dat twee keer komt, zijn twee uren.
    sleutel: (rij) =>
      (rij.utc ?? rij.start).getTime() - (rij.start.getMinutes() * 60 + rij.start.getSeconds()) * 1000 - rij.start.getMilliseconds(),
    begin: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()),
    label: (d, period) => metDag(d, period, `${String(d.getHours()).padStart(2, "0")}:00`),
    uitleg: [
      nt("Elk uur van deze week, samengesteld uit de kwartieren eronder."),
      nt("De piek is de hoogste waarde binnen dat uur."),
      nt("Wil je het fijner of grover, kies dan een andere korrel boven de grafiek."),
    ],
  },
  day: {
    kop: nt("Dag"),
    sleutel: (rij) => KORRELS.day.begin(rij.start).getTime(),
    begin: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()),
    label: (d) => datum(d, { weekday: "short", day: "numeric", month: "short" })
      .replace(/\./g, ""),
    uitleg: [
      nt("Elke dag van deze maand, samengesteld uit de kwartieren eronder."),
      nt("De piek is de hoogste waarde die er die dag in een kwartier stond."),
      nt("Wil je het fijner of grover, kies dan een andere korrel boven de grafiek."),
    ],
  },
  month: {
    kop: nt("Maand"),
    sleutel: (rij) => KORRELS.month.begin(rij.start).getTime(),
    begin: (d) => new Date(d.getFullYear(), d.getMonth()),
    label: (d) => datum(d, { month: "long" }),
    uitleg: [
      nt("Elke maand van dit jaar, samengesteld uit de kwartieren eronder."),
      nt("De piek is de hoogste waarde die er die maand in een kwartier stond."),
    ],
  },
};

/**
 * Een tijd met de dag erbij zodra de periode langer is dan een dag (v0.180.0): "di 27 okt 14:15".
 * Een bewoner in een klantwoning op 29-10-2026: bij Kwartier stond over een week alleen "14:15", en
 * bij Uur over een maand "di 14:00", zonder te weten welke dinsdag.
 */
function metDag(d, period, klok) {
  if (period === "day") return klok;
  return `${datum(d, { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "")} ${klok}`;
}

/** Hoe een tijdvak van een korrel heet in het rapport, voor de proeven. */
export const korrelLabel = (id, d, period) => KORRELS[id].label(d, period);

/** Zinnen in de taal van het paneel, met een spatie ertussen. */
const alsZinnen = (lijst) => lijst.map((zin) => t(zin)).join(" ");

/** De knoppen waarmee de klant de fijnheid kiest, van fijn naar grof; vertaald waar ze getoond worden. */
const KORREL_KNOPPEN = [
  { id: "quarter", label: nt("Kwartier") },
  { id: "hour", label: nt("Uur") },
  { id: "day", label: nt("Dag") },
  { id: "month", label: nt("Maand") },
];

/** Wat er bij een periode past zolang de klant zelf niets aanwijst. */
const STANDAARD_KORREL = {
  day: "quarter",
  week: "hour",
  month: "day",
  year: "month",
};

/**
 * Hoeveel regels een keuze ongeveer oplevert, per apparaat.
 *
 * Ruwe getallen, want een maand heeft 28 tot 31 dagen en dat verschil doet er
 * hier niet toe: het gaat erom of het tien regels worden of tienduizend. Een
 * lege plek betekent dat die keuze bij die periode niets oplevert, en dan gaat
 * de knop uit; een jaar per maand is zinnig, een dag per maand is één regel.
 */
const REGELS = {
  day: { quarter: 96, hour: 24 },
  week: { quarter: 672, hour: 168, day: 7 },
  month: { quarter: 2976, hour: 744, day: 31 },
  year: { quarter: 35040, hour: 8760, day: 365, month: 12 },
};

/**
 * De netmeter, in de vorm waarin deze woning hem heeft.
 *
 * Twee soorten, en het rapport hoort ze allebei te kunnen. Serieel uitgelezen
 * geeft twee aparte meters, een voor wat er binnenkomt en een voor wat er
 * teruggaat, allebei altijd positief. Een P1 met een teken is er een: positief
 * is afname en negatief is teruglevering, en dan is een tweede regel er niet en
 * zou "Van het net" ook niet meer kloppen.
 *
 * Welke van de twee het is staat in `grid_mode`, dezelfde keuze die
 * `data-source.js` maakt voor het scherm. Zonder deze tak viel bij een meter
 * met een teken het net helemaal uit het rapport: `grid_import` en
 * `grid_export` zijn dan leeg, en die twee regels vielen weg zonder dat er iets
 * voor terugkwam.
 */
function netBronnen(bronnen) {
  if (bronnen.grid_mode === "signed") {
    return [
      {
        entity: bronnen.grid_signed,
        label: t("Het net"),
        omkeren: Boolean(bronnen.grid_signed_invert),
      },
    ];
  }
  return [
    { entity: bronnen.grid_import, label: t("Van het net") },
    { entity: bronnen.grid_export, label: t("Naar het net") },
  ];
}

/**
 * Een reeks kwartieren omdraaien, voor een meter die de andere kant op telt.
 *
 * `archive.py` bewaart wat de sensor zelf zei en past het vinkje van de klant
 * niet toe; dat gebeurt overal pas bij het lezen. Hier dus ook, anders staat
 * afname bij zo'n meter als teruglevering in het rapport.
 *
 * Het laagste en de piek wisselen daarbij van plek: het laagste van min wordt
 * de hoogste van plus.
 */
function omgekeerd(rows) {
  return (rows ?? []).map((row) => ({
    ...row,
    laagste: -row.piek,
    piek: -row.laagste,
    gemiddeld: -row.gemiddeld,
  }));
}

/**
 * Kwartieren samenvoegen tot de tijdvakken van deze korrel.
 *
 * Het laagste en de piek gaan mee zoals ze zijn: dat zijn gemeten waarden en
 * die worden niet opnieuw uitgerekend. Het gemiddelde weegt naar de tijd die
 * elk kwartier werkelijk gedekt heeft, dus een kwartier waarin de sensor tien
 * minuten weg was telt voor een derde mee.
 */
/** De velden van een Date als één getal, zonder zomertijd: om een verschil op de klok te meten. */
const klokVeld = (d) =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());

function vakken(rows, korrel) {
  const uit = new Map();
  for (const row of rows) {
    if (!Number.isFinite(row.gemiddeld) || row.seconden <= 0) continue;
    const sleutel = korrel.sleutel(row);
    const begin = korrel.begin(row.start);
    const vak = uit.get(sleutel) ?? {
      start: begin,
      // Het echte moment van het begin, voor de kolom UTC in het bestand (v0.180.0). Het verschil
      // op de klok, niet tussen de twee Dates: `begin` van het tweede uur van 02:00 is als Date
      // het eerste.
      utc: row.utc ? new Date(row.utc.getTime() - (klokVeld(row.start) - klokVeld(begin))) : null,
      laagste: Infinity,
      piek: -Infinity,
      gewogen: 0,
      seconden: 0,
    };
    vak.laagste = Math.min(vak.laagste, row.laagste);
    vak.piek = Math.max(vak.piek, row.piek);
    vak.gewogen += row.gemiddeld * row.seconden;
    vak.seconden += row.seconden;
    uit.set(sleutel, vak);
  }
  return [...uit.values()]
    .sort((a, b) => (a.utc ?? a.start) - (b.utc ?? b.start))
    .map((vak) => ({ ...vak, gemiddeld: vak.gewogen / vak.seconden }));
}

/** Kwartieren samenvoegen tot de tijdvakken van een korrel, voor de proeven. */
export const korrelVakken = (rows, id) => vakken(rows, KORRELS[id]);

/**
 * Wanneer een piek viel, zo kort als in deze periode nog eenduidig is.
 *
 * Op een dagrapport is de klok genoeg. Over een week of langer is het tijdstip
 * zonder de dag erbij niets waard: "19:45" zegt dan niet welke avond.
 */
function piekMoment(period, date) {
  const klok = tijd(date, { hour: "2-digit", minute: "2-digit" });
  if (period === "day") return klok;
  const dag = datum(date, { day: "numeric", month: "short" });
  return `${dag.replace(".", "")} ${klok}`;
}

/** Wat er onder de lijnen van Per fase staat (v0.180.0). */
function faseTick(period, date) {
  if (period === "day") return tijd(date, { hour: "2-digit", minute: "2-digit" });
  if (period === "week") return datum(date, { weekday: "short", day: "numeric" }).replace(/\./g, "");
  if (period === "year") return datum(date, { month: "short" }).replace(".", "");
  return String(date.getDate());
}

/** What each bucket is called under the chart. */
function bucketLabel(period, date) {
  if (period === "day") return String(date.getHours()).padStart(2, "0");
  if (period === "year") return datum(date, { month: "short" }).replace(".", "");
  return String(date.getDate());
}


class DacViewHistory extends DacElement {
  constructor() {
    super();
    // Vandaag, want dat is wat je meestal wilt zien; het is ook de eerste knop
    // van de rij, en een rij die op de tweede opent leest als een fout
    // (de eigenaar op 22-09-2026).
    this.period_ = "day";
    // Energie of Bespaard; de laadbeurten komen pas als iemand daarnaar kijkt.
    this.onderwerp_ = "energie";
    this.beurten_ = undefined;
    this.offset_ = 0;
    // Hoe fijn het verloop in het rapport komt te staan. Leeg betekent: kies
    // wat bij de periode past. Zodra de klant zelf iets aanwijst blijft die
    // keuze staan, ook als hij van periode wisselt: iemand die pieken per
    // kwartier wil zien, wil dat over een week net zo goed als over een dag.
    this.korrel_ = "";
    // Per uur of gedetailleerd bij Dag (v0.273.0), onthouden op dit scherm.
    this.weergave_ = weergave();
    this.indeling_ = HISTORIE.effectiveLayout();
  }

  set hass(value) {
    const first = !this.hass_;
    this.hass_ = value;
    if (first && this.rendered_) this.load_();
  }

  /** @param {import("../state-feed.js").StateFeed} value */
  set stateFeed(value) {
    this.feed_ = value;
    if (this.rendered_) this.paint_();
  }

  /**
   * Het begin van de periode die in beeld is, met de maand waarin een jaar
   * begint (v0.132.0, Voorkeuren).
   */
  periodeStart_() {
    return periodStart(this.period_, this.offset_, this.settings_?.history?.year_start_month ?? 1);
  }

  set settings(value) {
    // Een andere startmaand van het jaar is een andere periode.
    const jaarStart = value?.history?.year_start_month ?? 1;
    const jaarAnders = this.settings_ && jaarStart !== (this.settings_?.history?.year_start_month ?? 1);
    const before = JSON.stringify(value?.sources?.meters ?? {});
    const changed = before !== this.metersKey_;
    this.metersKey_ = before;
    this.settings_ = value;
    if (this.rendered_ && (changed || (jaarAnders && this.period_ === "year"))) this.load_();
  }

  render() {
    return `
      <div class="wrap">
        <header class="intro">
          <div class="eyebrow">${t("Historie")}</div>
          <h1>${t("Wat je huis heeft gedaan")}</h1>
          <p id="intro-lijn">${t("Boven de lijn wat je verbruikte, onder de lijn wat je teruggaf.")}</p>
        </header>

        <!-- De keuzes als uitklaplijst, en een knop Rapport. De eigenaar op
             13-10-2026: "periode onderwerp en verloop moet een drop down worden
             wat je kiest", en het moet overzichtelijk zijn: vier rijen knoppen
             en een regel over 768 rapportregels was te veel. -->
        <div class="controls">
          <label class="keuze">
            <span class="keuze-kop">${t("Onderwerp")}</span>
            <span class="kies"><select id="onderwerp">
              <option value="energie">Energie</option>
              <option value="bespaard">Sessies</option>
            </select></span>
          </label>
          <label class="keuze">
            <span class="keuze-kop">${t("Periode")}</span>
            <span class="kies"><select id="periode">
              ${PERIODS.map((item) => `<option value="${item.id}">${t(item.label)}</option>`).join("")}
            </select></span>
          </label>
          <!-- Per uur of gedetailleerd, bij Dag (v0.273.0). De eigenaar op 14-12-2026: "Je zou
               gebruikers de keuze kunnen laten maken, tussen gedetailleerde weergave en weergave
               per uur", één keuze voor heel Historie, onthouden op dit scherm (detail.js). -->
          <label class="keuze" id="weergave-rij" hidden>
            <span class="keuze-kop">${t("Weergave")}</span>
            <span class="kies"><select id="weergave">
              ${WEERGAVEN.map((item) => `<option value="${item.id}">${t(item.label)}</option>`).join("")}
            </select></span>
          </label>
          <!-- Waar een jaar begint, hier en niet alleen onder Voorkeuren (v0.137.0). De
               eigenaar op 19-10-2026: "ik kan niet van 1 sept tot 1 sept kiezen? En dat is
               wel handig als je je jaar contract periode wilt vergelijken." -->
          <label class="keuze" id="jaar-vanaf-rij" hidden>
            <span class="keuze-kop">${t("Jaar vanaf")}</span>
            <span class="kies"><select id="jaar-vanaf"></select></span>
          </label>
          <label class="keuze" title="${t("Hoe fijn het verloop in het rapport komt te staan")}">
            <span class="keuze-kop">${t("Verloop in het rapport")}</span>
            <span class="kies"><select id="korrel">
              ${KORREL_KNOPPEN.map((item) => `<option value="${item.id}">${t(item.label)}</option>`).join("")}
            </select></span>
          </label>
          <!-- Twee rapporten achter één knop. De bewoner van de eerste woning op
               22-09-2026: "omdat ie nu zó uitgebreid is downloaden consumenten m
               straks niet meer; dus twee varianten bieden, een onepager en een
               uitgebreide." -->
          <div class="rapport">
            <button type="button" class="download" id="rapport-knop" aria-haspopup="true" aria-expanded="false">
              ${icons.compass}<span>${t("Rapport")}</span>
            </button>
            <div class="rapport-menu" id="rapport-menu" hidden>
              <button type="button" id="report-short"><span>${t("Kort rapport")}</span><small>${t("Eén pagina: de cijfers, het geld en bespaard")}</small></button>
              <button type="button" id="report"><span>${t("Uitgebreid rapport")}</span><small>${t("Alles, met het verloop per apparaat")}</small></button>
            </div>
          </div>
          <!-- De kwartieren als bestand voor Excel (v0.180.0). Een bewoner in een klantwoning
               wilde op 29-10-2026 scenario's voor een thuisbatterij doorrekenen. Zo fijn als het
               verloop in het rapport. -->
          <button type="button" class="download" id="csv-knop" title="${t("Deze periode als bestand voor Excel, zo fijn als het verloop in het rapport")}">
            ${icons.arrowRight}<span>CSV</span>
          </button>
          <div class="stepper">
            <button type="button" class="now" id="now" hidden></button>
            <button type="button" id="prev" aria-label="${t("Vorige")}">${icons.arrowLeft}</button>
            <span id="period-label"></span>
            <button type="button" id="next" aria-label="${t("Volgende")}">${icons.arrowRight}</button>
          </div>
        </div>

        <section class="card" id="card" data-card="energie">
          <div class="totals-title" id="totals-title"></div>
          <div class="totals" id="totals"></div>
          <div id="stage"></div>
          <div class="legend" id="legend"></div>
          <p class="note" id="note"></p>
        </section>

        <!-- Per fase (v0.180.0). Of een kleinere aansluiting past, hangt af van elke fase
             apart; een bewoner in een klantwoning wilde op 29-10-2026 van 3x50 A naar 3x25 A.
             Alleen als de fasen bij Installatie ingevuld zijn. De som staat in fasen.js. -->
        <section class="card" id="fasen-card" data-card="fasen" hidden>
          <div class="panel-head fasen-kop">
            <div>
              <div class="eyebrow">${t("Per fase")}</div>
              <h2 id="fasen-titel">${t("Hoe zwaar elke fase belast werd")}</h2>
            </div>
            <label class="keuze">
              <span class="keuze-kop">${t("Zekering")}</span>
              <span class="kies"><select id="fasen-zekering"></select></span>
            </label>
          </div>
          <div id="fasen-stage"></div>
          <div class="legend" id="fasen-legenda"></div>
          <ul class="fasen-lijst" id="fasen-lijst"></ul>
          <p class="note" id="fasen-note"></p>
        </section>

        <!-- Per apparaat (v0.121.0), zoals het energiedashboard van Home
             Assistant. De eigenaar op 15-10-2026: "ik wil ook het energieverbruik
             per apparaat kunnen zien in historie", bij elke periode. -->
        <section class="card" id="apparaten-card" data-card="apparaten" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Per apparaat")}</div>
            <h2 id="apparaten-titel">${t("Wat je apparaten verbruikten")}</h2>
          </div>
          <div id="apparaten-stage"></div>
          <ul class="app-lijst" id="apparaten-lijst"></ul>
          <!-- Het verloop van één apparaat (v0.268.0): tik op een regel van de lijst. -->
          <div class="app-verloop" id="app-verloop" hidden>
            <div class="app-verloop-kop">
              <b id="app-verloop-naam"></b>
              <span id="app-verloop-cijfers"></span>
            </div>
            <div id="app-verloop-stage"></div>
            <div class="app-verloop-waarde" id="app-verloop-waarde"></div>
            <p class="note" id="app-verloop-note"></p>
          </div>
          <p class="note" id="apparaten-note"></p>
        </section>

        <!-- De tijdlijn (v0.115.0). De eigenaar op 11-10-2026: "Ik wil kunnen zien
             wat de coach en de aanstuurbare apparaten hebben gedaan", als tijdlijn,
             "en als je op de tijdlijn klikt een korte tekst". De som staat in
             tijdlijn.js. -->
        <section class="card" id="tijdlijn-card" data-card="tijdlijn" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Tijdlijn")}</div>
            <h2>${t("Wat de coach deed")}</h2>
          </div>
          <div id="tijdlijn"></div>
          <div class="legend" id="tijdlijn-legenda"></div>
          <div class="tl-uitleg" id="tijdlijn-uitleg" role="status" hidden></div>
          <p class="note" id="tijdlijn-note"></p>
        </section>

        <!-- In geld (v0.101.0). De eigenaar op 28-09-2026: "ik wil op het historie
             overzicht duidelijk hebben wat ik heb bespaard die dag, totaal
             uitgegeven en totaal bespaard. Maak een mooi overzicht." De som
             staat in geld.js, zodat het rapport precies hetzelfde zegt. -->
        <section class="card money" id="money-card" data-card="geld" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("In geld")}</div>
            <h2 id="money-title">${t("Wat deze periode kostte en opleverde")}</h2>
          </div>
          <div class="geld-kop" id="money-hero"></div>
          <div class="geld-delen" id="money-parts"></div>
          <p class="note" id="money-note"></p>
        </section>

        <section class="card gas" id="gas-card" data-card="gas" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Gas")}</div>
            <h2 id="gas-total"></h2>
          </div>
          <div id="gas-stage"></div>
          <p class="note" id="gas-note"></p>
        </section>

        <section class="card gas water" id="water-card" data-card="water" hidden>
          <div class="panel-head">
            <div class="eyebrow">${t("Water")}</div>
            <h2 id="water-total"></h2>
          </div>
          <div id="water-stage"></div>
          <p class="note" id="water-note"></p>
        </section>

        <section class="card saved" id="saved-card" hidden>
          <div class="panel-head">
            <div class="eyebrow">Sessies</div>
            <h2>${t("Wat de coach je bespaarde")}</h2>
          </div>
          <div class="totals" id="saved-totals"></div>
          <p class="note" id="saved-note"></p>
          <div class="tabel-wrap"><table class="beurten" id="saved-list"></table></div>
        </section>

        <!-- Indelen, zoals het overzicht (v0.273.0): per kaart verbergen en de volgorde met
             pijltjes, niet slepen (de eigenaar op 14-12-2026). Per scherm (layout.js). -->
        <button class="arrange-link" type="button" id="arrange-open">
          ${icons.sliders} ${t("Indeling aanpassen")}
        </button>
        <div class="arrange-bar" id="arrange-bar" hidden>
          <span class="where">${t("Deze indeling geldt op dit scherm.")}</span>
          <button type="button" id="arrange-reset">${t("Standaard terugzetten")}</button>
          <button type="button" class="primary" id="arrange-done">${t("Klaar")}</button>
        </div>
      </div>
    `;
  }

  afterRender() {
    // Deze drie staan letterlijk Nederlands in render(), want de proef "Energie en
    // Sessies" leest ze in de bron; hier krijgen ze de taal van het paneel.
    this.$('#onderwerp option[value="energie"]').textContent = t("Energie");
    this.$('#onderwerp option[value="bespaard"]').textContent = t("Sessies");
    this.$("#saved-card .eyebrow").textContent = t("Sessies");

    this.$("#onderwerp").addEventListener("change", (event) => {
      this.onderwerp_ = event.target.value;
      if (this.onderwerp_ === "bespaard") this.laadBeurten_();
      this.paint_();
    });
    this.$("#periode").addEventListener("change", (event) => {
      this.period_ = event.target.value;
      this.offset_ = 0;
      this.load_();
    });
    this.$("#jaar-vanaf").addEventListener("change", (event) => this.jaarVanaf_(Number(event.target.value)));
    this.$("#weergave").addEventListener("change", (event) => {
      this.weergave_ = event.target.value === "detail" ? "detail" : "uur";
      bewaarWeergave(this.weergave_);
      this.laadDetail_();
      this.paintDetailKaarten_();
    });
    this.$("#arrange-open").addEventListener("click", () => this.startIndelen_());
    this.$("#arrange-done").addEventListener("click", () => this.stopIndelen_());
    this.$("#arrange-reset").addEventListener("click", () => {
      HISTORIE.resetLayout();
      this.indeling_ = HISTORIE.defaultLayout();
      this.paintIndeling_();
    });
    this.$("#korrel").addEventListener("change", (event) => {
      this.korrel_ = event.target.value;
      this.paintKorrel_();
    });
    this.$("#csv-knop").addEventListener("click", () => this.csv_());
    this.$("#fasen-zekering").addEventListener("change", (event) => {
      this.zekering_ = Number(event.target.value) || null;
      this.paintFasen_();
    });

    // Rapport: één knop, en daaronder de keuze tussen kort en uitgebreid.
    const menu = this.$("#rapport-menu");
    const rapportKnop = this.$("#rapport-knop");
    const zetMenu = (open) => {
      menu.hidden = !open;
      rapportKnop.setAttribute("aria-expanded", String(open));
      menu.style.left = "";
      if (!open) return;
      // Op een telefoon past het menu niet altijd rechts van de knop; dan
      // schuift het naar links, anders scrolt de hele pagina opzij.
      const rand = (window.innerWidth || document.documentElement.clientWidth) - 12;
      const over = menu.getBoundingClientRect().right - rand;
      if (over > 0) menu.style.left = `${-over}px`;
    };
    rapportKnop.addEventListener("click", () => zetMenu(menu.hidden));
    this.$("#report").addEventListener("click", () => {
      zetMenu(false);
      this.report_(false);
    });
    this.$("#report-short").addEventListener("click", () => {
      zetMenu(false);
      this.report_(true);
    });
    this.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || menu.hidden) return;
      zetMenu(false);
      rapportKnop.focus();
    });
    this.addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !event.composedPath().some((node) => node?.classList?.contains?.("rapport"))) zetMenu(false);
    });
    this.$("#prev").addEventListener("click", () => this.step_(-1));
    this.$("#next").addEventListener("click", () => this.step_(1));
    this.$("#now").addEventListener("click", () => {
      if (this.offset_ === 0) return;
      this.offset_ = 0;
      this.load_();
    });

    // Een muis meldt zich af zodra hij de grafiek verlaat; een vinger niet. Dus
    // telt hier een tik ergens anders op het scherm als afmelden, anders blijft
    // er op een telefoon een dag geselecteerd staan die niemand meer bedoelde.
    this.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") return;
      const path = event.composedPath();
      if (!path.some((node) => ["stage", "gas-stage", "water-stage", "apparaten-stage", "fasen-stage", "apparaten-lijst", "app-verloop"].includes(node?.id))) {
        this.clearPick_();
        this.clearGasPick_();
        this.clearAppPick_();
        this.clearFasePick_();
      }
    });

    // Een tik op een stuk van de tijdlijn zet de korte tekst eronder; nog een
    // keer op hetzelfde stuk haalt hem weg.
    this.$("#tijdlijn").addEventListener("click", (event) => {
      const zoom = event.target.closest?.("button[data-zoom]");
      if (zoom) {
        this.zoomTijdlijn_(zoomStap(this.tlZoom_ ?? 1, Number(zoom.dataset.zoom)));
        this.paintTijdlijn_();
        return;
      }
      const knop = event.target.closest?.("button[data-rij], button[data-stip]");
      if (!knop) return;
      const sleutel = knop.dataset.stip !== undefined ? `stip:${knop.dataset.stip}` : `${knop.dataset.rij}:${knop.dataset.stuk}`;
      this.tlGekozen_ = this.tlGekozen_ === sleutel ? "" : sleutel;
      this.paintTijdlijn_();
      // Met het toetsenbord blijft de focus op het stuk staan, ook nu het
      // opnieuw getekend is.
      if (event.detail === 0) {
        const selector = knop.dataset.stip !== undefined
          ? `[data-stip="${knop.dataset.stip}"]`
          : `[data-rij="${knop.dataset.rij}"][data-stuk="${knop.dataset.stuk}"]`;
        this.$(`#tijdlijn ${selector}`)?.focus({ preventScroll: true });
      }
    });

    // Knijpen met twee vingers, of op een trackpad (dat geeft een wiel met ctrl), zoomt
    // rond de plek tussen de vingers. Tijdens het knijpen schuift alleen `--zoom`; de tijden
    // eronder komen erbij als het knijpen ophoudt (v0.154.0).
    const stage = this.$("#tijdlijn");
    const afstand = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    stage.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 2 || !event.target.closest?.(".tl-scroll")) return;
      const [a, b] = event.touches;
      this.tlKnijp_ = { afstand: afstand(a, b), zoom: this.tlZoom_ ?? 1 };
    }, { passive: true });
    stage.addEventListener("touchmove", (event) => {
      if (!this.tlKnijp_ || event.touches.length !== 2) return;
      event.preventDefault();
      const [a, b] = event.touches;
      this.zoomTijdlijn_(this.tlKnijp_.zoom * (afstand(a, b) / Math.max(1, this.tlKnijp_.afstand)), (a.clientX + b.clientX) / 2);
    }, { passive: false });
    const klaar = (event) => {
      if (!this.tlKnijp_ || event.touches.length >= 2) return;
      this.tlKnijp_ = null;
      this.paintTijdlijn_();
    };
    stage.addEventListener("touchend", klaar);
    stage.addEventListener("touchcancel", klaar);
    stage.addEventListener("wheel", (event) => {
      if (!event.ctrlKey || !event.target.closest?.(".tl-scroll")) return;
      event.preventDefault();
      this.zoomTijdlijn_((this.tlZoom_ ?? 1) * Math.exp(-event.deltaY / 100), event.clientX);
      clearTimeout(this.tlWiel_);
      this.tlWiel_ = setTimeout(() => this.paintTijdlijn_(), 200);
    }, { passive: false });

    this.load_();
  }

  onConnect() {
    // Redrawn on a resize because the chart is measured in pixels rather than
    // scaled: at phone width a scaled box takes 11px labels down to 3px.
    this.observer_ ??= new ResizeObserver(() => {
      const width = Math.round(this.getBoundingClientRect().width);
      if (!width || width === this.width_) return;
      this.width_ = width;
      this.paint_();
    });
    this.observer_.observe(this);

    // De tijdlijn van vandaag loopt mee: elke minuut schuift nu op, en om de
    // vijf minuten komen de kwartieren opnieuw.
    this.tlKlok_ ??= setInterval(() => {
      if (!TIJDLIJN_PERIODES.has(this.period_) || this.offset_ !== 0 || this.onderwerp_ !== "energie") return;
      if (this.tl_ && Date.now() - this.tl_.gehaald > TIJDLIJN_VERS_MS) this.laadTijdlijn_();
      else this.paintTijdlijn_();
    }, 60_000);
    this.volgMeldingen_();
  }

  onDisconnect() {
    this.observer_?.disconnect();
    clearInterval(this.tlKlok_);
    this.tlKlok_ = null;
    this.tlAf_?.();
    this.tlAf_ = null;
    this.tlVolg_ = false;
  }

  step_(direction) {
    // Never past today: there is nothing to see in a week that has not started.
    if (this.offset_ + direction > 0) return;
    this.offset_ += direction;
    this.load_();
  }

  /**
   * The entity whose price history to use, if there is one.
   *
   * Only for a dynamic contract: a fixed one is a number the customer typed in,
   * and that is exact for every day of the year without asking anybody.
   */
  priceEntity_() {
    const contract = this.settings_?.contract;
    if (contract?.type !== "dynamic") return "";
    const dynamic = contract.dynamic ?? {};
    return dynamic.source === "all_in" ? dynamic.all_in_entity : dynamic.market_entity;
  }

  /** De reserveprijssensor, voor de vakken waarin de eigen niets gaf (v0.101.3). */
  reserveEntity_() {
    const contract = this.settings_?.contract;
    if (contract?.type !== "dynamic") return "";
    const d = contract.dynamic ?? {};
    if (d.fallback_entity) return d.fallback_entity;
    // Sinds v0.129.0 is de kale marktprijs naast een all-in prijs vanzelf de
    // reserve, zoals `_prijsbron` in coach.py.
    return d.source === "all_in" && d.market_entity && d.market_entity !== d.all_in_entity ? d.market_entity : "";
  }

  /** Waar het huis staat, voor een terugleverbonus die alleen overdag geldt (v0.129.0). */
  ligging_() {
    const lat = Number(this.hass_?.config?.latitude);
    const lon = Number(this.hass_?.config?.longitude);
    return Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? { lat, lon } : null;
  }

  /**
   * Hoe lang een vak van de grafiek duurt, in ms (`bucket` in statistics.js).
   * Een dag of een maand als één vak telt overdag als het midden erin valt; de
   * bonus komt dan over het hele vak, en dat is bij teruglevering van zon ook
   * zo, want die is er alleen overdag.
   */
  vakLengte_() {
    const vak = PERIODS.find((p) => p.id === this.period_)?.bucket ?? "hour";
    return { hour: 3600000, day: 86400000, month: 30 * 86400000 }[vak] ?? 3600000;
  }

  /** De sensor met de gasprijs, bij dynamisch gas (v0.129.0). */
  gasEntity_() {
    const gas = this.settings_?.contract?.gas;
    return gas?.type === "dynamic" ? (gas.entity ?? "") : "";
  }

  /** Which counters this installation has, in the roles the chart needs. */
  /** Of er bewust geen zonnepanelen zijn, "nee" of "later" bij Installatie (v0.233.0), en dus ook geen opwekteller. */
  geenPanelen_() {
    const bronnen = this.settings_?.sources ?? {};
    return !this.meters_().solar.length && ["nee", "later"].includes(bronnen.solar_panels);
  }

  meters_() {
    const meters = this.settings_?.sources?.meters ?? {};
    return {
      solar: [meters.solar_total, ...(Array.isArray(meters.solar_total_extra) ? meters.solar_total_extra : [])].filter(Boolean),
      import: [meters.import_low, meters.import_high].filter(Boolean),
      export: [meters.export_low, meters.export_high].filter(Boolean),
      gas: meters.gas_enabled && meters.gas ? [meters.gas] : [],
      water: meters.water_enabled && meters.water ? [meters.water] : [],
    };
  }

  async load_() {
    const roles = this.meters_();
    const ids = [...roles.solar, ...roles.import, ...roles.export, ...roles.gas, ...roles.water];

    this.paintPeriod_();
    // Los van de meterstanden: de tijdlijn heeft die niet nodig, en de fasen ook niet.
    this.laadTijdlijn_();
    this.laadFasen_();
    this.laadDetail_();

    if (!ids.length) {
      this.rows_ = null;
      this.paint_();
      return;
    }

    // A run of its own, so a slow answer for last month cannot overwrite the
    // week somebody clicked on in the meantime.
    const run = (this.run_ = (this.run_ ?? 0) + 1);
    const start = this.periodeStart_();

    if (!this.checked_) {
      this.checked_ = true;
      this.have_ = await withStatistics(this.hass_, ids);
    }

    const apparaten = (this.settings_?.devices ?? []).map((device) => ({
      id: device.id,
      power: device.entity,
      energy: device.energy_entity,
    }));

    const batterijen = (this.settings_?.devices ?? []).filter((device) => device.type === "thuisbatterij");
    const [series, prices, reservePrijzen, devices, accu, , gasPrijzen, afrekening, herk, uren] = await Promise.all([
      fetchPeriod(this.hass_, ids, this.period_, start),
      fetchPrices(this.hass_, this.priceEntity_(), this.period_, start),
      fetchPrices(this.hass_, this.reserveEntity_(), this.period_, start),
      fetchDevices(this.hass_, apparaten, this.period_, start),
      fetchBattery(this.hass_, batterijen, this.period_, start),
      laadCoachPrijzen(this.hass_),
      fetchPrices(this.hass_, this.gasEntity_(), this.period_, start),
      this.laadAfrekening_(start, periodEnd(this.period_, start)),
      this.laadHerkomst_(roles, batterijen, start),
      this.laadUren_(roles, start),
    ]);
    if (run !== this.run_) return;
    // In geld per uur (v0.310.0): de uren van de periode en hun prijs.
    this.uren_ = uren?.uren ?? null;
    this.uurPrijzen_ = uren?.uurPrijzen ?? null;
    this.uurRijenVan_ = null;
    this.afrekening_ = afrekening;
    this.prices_ = allInPrijzen(prices, reservePrijzen, this.settings_?.contract);
    this.gasPrijzen_ = gasPrijzen;
    this.devices_ = devices;
    this.accu_ = accu;
    // De herkomst pas nu: de som in euro heeft de afrekenperiode nodig (v0.147.0).
    this.herkomst_ = herk ? this.rekenHerkomst_(herk) : null;
    // Voor In geld: wat de coach bespaarde. De kaart tekent zichzelf bij als
    // de beurten binnen zijn.
    this.laadBeurten_();

    this.rows_ = {
      solar: combine(series, roles.solar),
      import: combine(series, roles.import),
      export: combine(series, roles.export),
      gas: combine(series, roles.gas),
      water: combine(series, roles.water),
    };
    this.paint_();
  }

  /**
   * De uren van de periode bij Week, Maand en Jaar, met de prijs van elk uur (v0.310.0), voor In geld,
   * de kosten per apparaat en het rapport. Een dag in de grafiek is een vak, maar wie in de goedkope
   * uren laadt betaalt per kWh minder dan het daggemiddelde: in een klantwoning op 02-01-2027 kostte
   * december per dag gerekend € 469,62 en per uur € 399,75, en de leverancier zei € 399,72. Bij Dag
   * zijn de vakken al uren, en dan null.
   */
  async laadUren_(roles, start) {
    if (this.period_ === "day" || !this.hass_) return null;
    const tot = periodEnd(this.period_, start);
    const bereik = { van: start, tot, vak: "hour" };
    const [reeks, uurPrijs, uurReserve] = await Promise.all([
      fetchPeriod(this.hass_, [...roles.solar, ...roles.import, ...roles.export], this.period_, start, bereik),
      fetchPrices(this.hass_, this.priceEntity_(), this.period_, start, bereik),
      fetchPrices(this.hass_, this.reserveEntity_(), this.period_, start, bereik),
    ]);
    const uren = { solar: combine(reeks, roles.solar), import: combine(reeks, roles.import), export: combine(reeks, roles.export) };
    if (!uren.solar.length && !uren.import.length && !uren.export.length) return null;
    return { uren, uurPrijzen: allInPrijzen(uurPrijs, uurReserve, this.settings_?.contract) };
  }

  /** De uren van `laadUren_` als rijen zoals `buckets_`, of null bij Dag of zonder uren. */
  uurRijen_() {
    if (!this.uren_) return null;
    if (this.uurRijenVan_ !== this.uren_) {
      this.uurRijenVan_ = this.uren_;
      this.uurRijenCache_ = this.buckets_(this.uren_);
    }
    return this.uurRijenCache_.length ? this.uurRijenCache_ : null;
  }

  /**
   * De inkoopprijs van een uur (v0.310.0), zoals In geld hem neemt (`prijsOp`), voor de kosten per
   * apparaat. Null als er bij Week, Maand of Jaar geen uren zijn: dan per vak (`koopPrijs_`).
   */
  uurKoopPrijs_() {
    const uurPrijzen = this.period_ === "day" ? this.prices_ : this.uurPrijzen_;
    if (!uurPrijzen) return null;
    const contract = this.settings_?.contract;
    const rate = tariff(this.feed_, contract);
    const ligging = this.ligging_();
    return (tijd) => prijsOp(contract, rate, uurPrijzen, tijd, ligging, 3600000).koop ?? null;
  }

  /**
   * De herkomst in de thuisbatterij per uur (`herkomst`, v0.144.0), over de periode
   * plus een aanloop van twee dagen, zodat wat er de nacht ervoor van het net in
   * ging ook in de eerste uren als net telt. Leeg is een uur waarin elke batterij
   * met een accustand op zijn laagste stand van die dagen stond, als die laag is.
   * Zonder batterij of zonder één uur aan gegevens null, en dan rekent `huisMetAccu`
   * zoals voor v0.144.0.
   */
  async laadHerkomst_(roles, batterijen, start) {
    if (!batterijen.length || !this.hass_) return null;
    const van = new Date(start.getTime() - AANLOOP_MS);
    const tot = periodEnd(this.period_, start);
    const bereik = { van, tot, vak: "hour" };
    const [reeks, accu, soc, uurPrijs, uurReserve] = await Promise.all([
      fetchPeriod(this.hass_, [...roles.solar, ...roles.import, ...roles.export], this.period_, start, bereik),
      fetchBattery(this.hass_, batterijen, this.period_, start, bereik),
      fetchSoc(this.hass_, batterijen, van, tot),
      fetchPrices(this.hass_, this.priceEntity_(), this.period_, start, bereik),
      fetchPrices(this.hass_, this.reserveEntity_(), this.period_, start, bereik),
    ]);
    const uren = new Map();
    const uur = (tijd) => {
      if (!uren.has(tijd)) uren.set(tijd, { start: tijd, solar: 0, bought: 0, sold: 0, erin: 0, eruit: 0 });
      return uren.get(tijd);
    };
    for (const [sleutel, rol] of [["solar", "solar"], ["bought", "import"], ["sold", "export"]]) {
      for (const rij of combine(reeks, roles[rol])) {
        const u = uur(rij.start.getTime());
        u[sleutel] += rij.value;
        if (rol === "solar") u.zonGemeten = true;
      }
    }
    for (const rijen of accu.values()) {
      for (const rij of rijen) {
        const u = uur(rij.start);
        u.erin += rij.erin ?? 0;
        u.eruit += rij.eruit ?? 0;
      }
    }
    if (!uren.size) return null;
    // Leeg: elke batterij heeft een accustand, en die stond dit uur op zijn
    // laagste van deze dagen (op een procent na), en dat laagste is hooguit een
    // kwart. Een batterij die nooit onder de helft kwam is nooit leeg geweest.
    const bodems = new Map(
      [...soc].map(([id, per]) => {
        const laagst = Math.min(...per.values());
        return [id, laagst <= LEEG_HOOGSTENS ? laagst + 1 : -Infinity];
      })
    );
    const metStand = batterijen.every((device) => soc.has(device.id));
    const lijst = [...uren.values()].sort((a, b) => a.start - b.start);
    if (metStand) {
      for (const u of lijst) {
        u.leeg = batterijen.every((device) => (soc.get(device.id).get(u.start) ?? Infinity) <= bodems.get(device.id));
      }
    }
    const capaciteiten = batterijen.map((device) => Number(device.battery?.capacity_kwh));
    const capaciteit = capaciteiten.every((c) => c > 0) ? capaciteiten.reduce((a, b) => a + b, 0) : null;
    const rendementen = batterijen.map((device) => accuRendement(device, this.settings_?.battery_state)).filter((r) => r > 0);
    const rte = rendementen.length === batterijen.length
      ? rendementen.reduce((a, b) => a + b, 0) / rendementen.length
      : null;
    return { lijst, capaciteit, rte, uurPrijzen: allInPrijzen(uurPrijs, uurReserve, this.settings_?.contract) };
  }

  /**
   * De herkomst uit wat `laadHerkomst_` ophaalde, met de prijs van elk uur zoals In geld
   * die rekent (`prijsOp`), voor wat zon, batterij en handelen bespaarden (v0.147.0).
   */
  rekenHerkomst_({ lijst, capaciteit, rte, uurPrijzen }) {
    const contract = this.settings_?.contract;
    // De live toestanden kunnen er bij het eerste laden nog niet zijn; een vast tarief
    // staat in het contract, een dynamische prijs per uur in `uurPrijzen`.
    const rate = tariff(this.feed_ ?? { get: () => undefined }, contract);
    const prijs = rate.buy === null && !uurPrijzen?.size
      ? null
      : (start) => prijsOp(contract, rate, uurPrijzen, start, this.ligging_(), 3600000, aandeelOp(this.afrekening_, start));
    return herkomst(lijst, { capaciteit, rte, prijs });
  }

  /** Welke fijnheid er gekozen is, en wat dat aan regels gaat kosten. */
  korrel_id() {
    const eigen = this.korrel_;
    return eigen && REGELS[this.period_]?.[eigen] ? eigen : STANDAARD_KORREL[this.period_];
  }

  paintKorrel_() {
    const lijst = this.$("#korrel");
    if (!lijst) return;
    // Wat bij deze periode niet kan staat er wel, maar is niet te kiezen: een
    // dag per maand bestaat niet.
    for (const optie of lijst.options) optie.disabled = !REGELS[this.period_]?.[optie.value];
    lijst.value = this.korrel_id();
  }

  /**
   * Een jaar laten beginnen in een andere maand (v0.137.0): dezelfde instelling als
   * onder Voorkeuren (`year_start_month`, `display/set`), voor iedereen die kijkt.
   */
  async jaarVanaf_(maand) {
    if (!maand || !this.hass_?.callWS) return;
    this.settings_ = { ...(this.settings_ ?? {}), history: { ...(this.settings_?.history ?? {}), year_start_month: maand } };
    this.offset_ = 0;
    this.load_();
    try {
      await this.hass_.callWS({ type: "domotiapp_coach/display/set", year_start_month: maand });
    } catch (error) {
      console.warn("domotiapp coach: kon het begin van het jaar niet bewaren", error);
    }
  }

  paintPeriod_() {
    this.paintKorrel_();
    this.$("#periode").value = this.period_;
    this.$("#weergave-rij").hidden = this.period_ !== "day";
    this.$("#weergave").value = this.weergave_;
    const jaarRij = this.$("#jaar-vanaf-rij");
    jaarRij.hidden = this.period_ !== "year";
    if (!jaarRij.hidden) {
      const contractMaand = jaarMaandContract(this.settings_?.contract);
      // De namen van de maanden in de taal van het paneel: januari, January.
      this.$("#jaar-vanaf").innerHTML = Array.from({ length: 12 }, (_, i) =>
        `<option value="${i + 1}">${datum(new Date(2026, i, 1), { month: "long" })}${contractMaand === i + 1 ? ` (${t("je contract")})` : ""}</option>`).join("");
      this.$("#jaar-vanaf").value = String(this.settings_?.history?.year_start_month ?? 1);
    }
    this.$("#onderwerp").value = this.onderwerp_;
    this.$("#period-label").textContent = periodLabel(
      this.period_,
      this.periodeStart_()
    );
    this.$("#next").disabled = this.offset_ >= 0;

    // Terug naar nu, in één tik. Een datum vertelt je namelijk niet of het de
    // datum van vandaag is: wie een paar weken teruggebladerd heeft, moet
    // anders eerst uitrekenen hoe vaak hij op het pijltje moet drukken. De knop
    // draagt de naam van waar hij je heen brengt en verdwijnt zodra je er bent.
    const nu = this.$("#now");
    const terug = t(NOW_LABEL[this.period_] ?? "Nu");
    nu.textContent = terug;
    nu.title = t("Terug naar {waar}", { waar: terug.toLowerCase() });
    nu.hidden = this.offset_ === 0;
  }

  paint_() {
    if (!this.rendered_) return;
    this.paintPeriod_();

    // Bespaard is een eigen onderwerp met dezelfde periodeknoppen: de
    // energiekaarten gaan dicht en de besparingskaart open, of andersom.
    const bespaard = this.onderwerp_ === "bespaard";
    this.$("#saved-card").hidden = !bespaard;
    // De indeling geldt voor de kaarten van Energie, niet voor Sessies.
    this.$("#arrange-open").hidden = bespaard;
    if (bespaard && this.indelen_) this.stopIndelen_();
    this.paintIndeling_();
    // De zin over de lijn hoort bij de grafiek, en die staat bij Sessies niet.
    this.$("#intro-lijn").hidden = bespaard;
    this.$("#card").hidden = bespaard;
    if (bespaard) {
      this.$("#money-card").hidden = true;
      this.$("#apparaten-card").hidden = true;
      this.$("#gas-card").hidden = true;
      this.$("#water-card").hidden = true;
      this.$("#tijdlijn-card").hidden = true;
      this.$("#fasen-card").hidden = true;
      this.paintSaved_();
      return;
    }
    this.paintTijdlijn_();
    this.paintFasen_();

    const note = this.$("#note");
    const roles = this.meters_();

    if (!roles.import.length && !roles.export.length && !roles.solar.length) {
      this.$("#stage").innerHTML = "";
      this.$("#totals").replaceChildren();
      this.$("#legend").replaceChildren();
      this.$("#apparaten-card").hidden = true;
      this.$("#gas-card").hidden = true;
      this.$("#water-card").hidden = true;
      note.textContent = t(
        "Er zijn nog geen meterstanden gekozen. Onder Installatie bij Meterstanden wijs je de tellers aan; daarna staat hier je geschiedenis."
      );
      return;
    }

    if (!this.rows_) {
      note.textContent = t("Bezig met ophalen…");
      return;
    }

    const missing = [...roles.solar, ...roles.import, ...roles.export].filter(
      (id) => this.have_ && !this.have_.has(id)
    );

    const zinnen = [];
    // Zonder zonnepanelen is er geen omvormer om in te vullen (v0.236.0): bij "later" zegt hij dat, bij "nee" niets.
    if (this.geenPanelen_()) {
      if (this.settings_?.sources?.solar_panels === "later") {
        zinnen.push(t("Zonnepanelen komen later. Zodra ze er zijn, staan hier ook je opwek en je zelfbenutting."));
      }
    } else if (!roles.solar.length) {
      zinnen.push(t(
        "Je opwekteller staat nog niet ingesteld, dus je ziet hier alleen wat er van het net kwam en wat er naar het net ging. Vul bij Installatie onder Meterstanden de teller van je omvormer in, dan komen je opwek, je verbruik en je zelfbenutting er ook bij te staan."
      ));
    }
    if (missing.length) {
      zinnen.push(
        tn(missing.length, "Van één teller houdt Home Assistant geen geschiedenis bij.", "Van {n} tellers houdt Home Assistant geen geschiedenis bij."),
        t("Dat gebeurt alleen bij sensoren die zichzelf als oplopende totaalstand aanbieden.")
      );
    }
    note.textContent = zinnen.join(" ");

    this.paintChart_();
    this.paintApparaten_();
    this.paintMoney_();
    this.paintGas_();
    this.paintVolume_("water", t("Waterverbruik per periode"));
    if (this.indelen_) this.paintKaartBalken_();
  }

  /** De apparaten die een balk op de tijdlijn krijgen: wat de coach stuurt. */
  tijdlijnApparaten_() {
    return (this.settings_?.devices ?? []).filter((device) => balkSoort(device));
  }

  /**
   * Wat de tijdlijn van de gekozen dag of week nodig heeft (v0.115.0): de
   * besluiten uit Meldingen, en de kwartieren van de apparaten en van het net
   * voor de kleur.
   */
  async laadTijdlijn_() {
    if (!TIJDLIJN_PERIODES.has(this.period_) || !this.hass_?.callWS) return;
    const apparaten = this.tijdlijnApparaten_();
    if (!apparaten.length) return;
    const run = (this.tlRun_ = (this.tlRun_ ?? 0) + 1);
    const van = this.periodeStart_();
    const sleutel = `${this.period_}:${van.getTime()}`;
    if (this.tl_?.dag !== sleutel) this.tlGekozen_ = "";

    const bronnen = this.settings_?.sources ?? {};
    // Allebei de vormen van de meter: `netReeks` valt per kwartier terug op de andere (v0.170.0).
    const netIds = [bronnen.grid_signed, bronnen.grid_import].filter(Boolean);
    let meldingen = [];
    try {
      meldingen = (await this.hass_.callWS({ type: "domotiapp_coach/notifications/list" })) ?? [];
    } catch (error) {
      console.warn("[COACH] kon de meldingen voor de tijdlijn niet ophalen", error);
    }
    const kwartieren = await quarters(
      this.hass_,
      [...apparaten.map((device) => device.entity), ...netIds],
      van,
      periodEnd(this.period_, van)
    );
    if (run !== this.tlRun_) return;
    this.tl_ = { dag: sleutel, meldingen, kwartieren, gehaald: Date.now() };
    this.volgMeldingen_();
    this.paintTijdlijn_();
  }

  /** Nieuwe meldingen komen er meteen bij, zodat vandaag niet op een herlaad wacht. */
  async volgMeldingen_() {
    if (this.tlVolg_ || !this.hass_ || !this.isConnected) return;
    this.tlVolg_ = true;
    const af = await volgCoach(this.hass_, "notification", (item) => {
      if (!item?.at || !this.tl_) return;
      this.tl_.meldingen = [item, ...this.tl_.meldingen];
      if (TIJDLIJN_PERIODES.has(this.period_) && this.offset_ === 0) this.paintTijdlijn_();
    });
    if (!this.isConnected) {
      af?.();
      this.tlVolg_ = false;
      return;
    }
    this.tlAf_ = af;
  }

  /**
   * Zoom de tijdlijn naar `nieuw`, met het moment onder `kernX` (een x op het scherm; anders
   * het midden) op dezelfde plek. Alleen `--zoom` en de scrollplek: opnieuw tekenen doet
   * `paintTijdlijn_`, dat de tijden onder de banen bij de zoom zet.
   */
  zoomTijdlijn_(nieuw, kernX = null) {
    const oud = this.tlZoom_ ?? 1;
    nieuw = Math.min(ZOOM_MAX, Math.max(1, nieuw));
    this.tlZoom_ = nieuw;
    const scroll = this.$("#tijdlijn .tl-scroll");
    const doek = scroll?.firstElementChild;
    const baan = scroll?.querySelector(".baan");
    if (!scroll || !doek || !baan) return;
    const vak = scroll.getBoundingClientRect();
    const x = (kernX ?? vak.left + vak.width / 2) - vak.left;
    // Waar de banen beginnen: naast de namen, of op een telefoon helemaal links.
    const begin = baan.getBoundingClientRect().left - doek.getBoundingClientRect().left;
    const breed = Math.max(1, doek.getBoundingClientRect().width - begin);
    const deel = (scroll.scrollLeft + x - begin) / breed;
    this.$("#tijdlijn .tijdlijn")?.style.setProperty("--zoom", String(Math.round(nieuw * 100) / 100));
    scroll.scrollLeft = begin + deel * breed * (nieuw / oud) - x;
  }

  paintTijdlijn_() {
    const kaart = this.$("#tijdlijn-card");
    if (!kaart) return;
    const apparaten = this.tijdlijnApparaten_();
    kaart.hidden = this.onderwerp_ !== "energie" || !apparaten.length;
    if (kaart.hidden) return;

    const stage = this.$("#tijdlijn");
    const legendaVak = this.$("#tijdlijn-legenda");
    const uitleg = this.$("#tijdlijn-uitleg");
    const note = this.$("#tijdlijn-note");
    // Bij een maand of een jaar staat er één regel in plaats van niets, zodat de
    // kaart niet zomaar verdwijnt.
    if (!TIJDLIJN_PERIODES.has(this.period_)) {
      stage.innerHTML = "";
      legendaVak.replaceChildren();
      uitleg.hidden = true;
      note.textContent = t("De tijdlijn staat bij Dag en Week.");
      return;
    }
    const van = this.periodeStart_();
    const tot = periodEnd(this.period_, van);
    const tl = this.tl_;
    if (!tl || tl.dag !== `${this.period_}:${van.getTime()}`) {
      stage.innerHTML = "";
      legendaVak.replaceChildren();
      uitleg.hidden = true;
      note.textContent = t("Bezig met ophalen…");
      return;
    }

    const nu = huisNu();
    const alle = this.settings_?.devices ?? [];
    const namen = deviceLabelMap(alle);
    const bronnen = this.settings_?.sources ?? {};
    const metAccu = alle.some((device) => device.type === "thuisbatterij");
    const rijen = metHerkomst(
      tijdlijn(tl.meldingen, alle, van, tot, nu),
      (id) => tl.kwartieren.get(alle.find((device) => device.id === id)?.entity) ?? [],
      netReeks(bronnen, tl.kwartieren)
    );
    for (const rij of rijen) rij.naam = namen.get(rij.device) ?? rij.naam;
    const punten = stippen(tl.meldingen, van, tot);

    if (!rijen.length && !punten.length) {
      stage.innerHTML = "";
      legendaVak.replaceChildren();
      uitleg.hidden = true;
      const oudste = tl.meldingen.reduce((min, item) => (item?.at && item.at < min ? item.at : min), "9999");
      const dag = this.period_ === "day";
      const begin = oudste !== "9999" ? datum(oudste, { day: "numeric", month: "long" }) : "";
      note.textContent =
        oudste !== "9999" && new Date(oudste) >= tot
          ? dag
            ? t("Van deze dag heeft de coach niets bewaard. De tijdlijn begint op {datum}.", { datum: begin })
            : t("Van deze week heeft de coach niets bewaard. De tijdlijn begint op {datum}.", { datum: begin })
          : dag
            ? t("In deze dag heeft de coach geen apparaten gestuurd.")
            : t("In deze week heeft de coach geen apparaten gestuurd.");
      return;
    }

    const gekozen = this.tlGekozen_ ?? "";
    // Opnieuw tekenen zet de scrollplek op nul; ingezoomd blijft hij waar hij was.
    const scrollPlek = this.$("#tijdlijn .tl-scroll")?.scrollLeft ?? 0;
    stage.innerHTML = tekenTijdlijn({ rijen, stippen: punten, van, tot, nu, gekozen, metAccu, zoom: this.tlZoom_ ?? 1 });
    const scroll = this.$("#tijdlijn .tl-scroll");
    if (scroll) scroll.scrollLeft = scrollPlek;
    legendaVak.innerHTML = legenda(rijen, metAccu)
      .map((item) => `<span><i class="vlek ${item.klasse}"></i>${item.label}</span>`)
      .join("");
    const tekst = gekozen ? tekenUitleg({ rijen, stippen: punten, gekozen, van, tot, nu, metAccu }) : "";
    uitleg.innerHTML = tekst;
    uitleg.hidden = !tekst;
    note.textContent = tekst ? "" : t("Tik op een balk of een stip voor wat er gebeurde. Knijp, of tik op + en −, om in te zoomen.");
  }

  /** The buckets of this period, in order, with everything that belongs to one. */
  buckets_(bron = this.rows_) {
    const keys = new Set();
    // Per sleutel de waarde per tijd (v0.310.0): de uren van een jaar zoeken met `find` duurt te lang.
    const waarden = {};
    for (const key of ["solar", "import", "export"]) {
      const per = (waarden[key] = new Map());
      for (const row of bron[key] ?? []) {
        const tijd = row.start.getTime();
        keys.add(tijd);
        per.set(tijd, (per.get(tijd) ?? 0) + row.value);
      }
    }

    const at = (key, time) => waarden[key].get(time) ?? 0;
    const tijden = [...keys].sort((a, b) => a - b);
    const einde = periodEnd(this.period_, this.periodeStart_()).getTime();
    const vakEinde = (index) => tijden[index + 1] ?? einde;
    const accu = this.accuPerVak_(tijden, vakEinde);
    const herk = this.herkomstPerVak_(tijden, vakEinde);

    return tijden.map((time, index) => {
      const solar = at("solar", time);
      const bought = at("import", time);
      const sold = at("export", time);
      // Own use is what the roof made minus what went out. Never negative:
      // meters are read at slightly different moments and a rounding of a few
      // watt-hours must not turn into a negative bar.
      const own = Math.max(0, solar - sold);
      // Opgewekt is eigen zon plus wat er terugging. Met een batterij kan wat er
      // terugging uit de batterij komen (v0.144.0), en dat is geen opwek en geen
      // eigen zon; `herkomst` zegt per uur hoeveel zon er was.
      const opwek = herk ? herk[index].opwek : own + sold;
      return {
        start: new Date(time),
        own,
        bought,
        sold,
        solar: opwek,
        // Zon zelf gebruikt is zon die je huis in ging: meteen, of eerst via de batterij
        // (v0.147.0). Dezelfde twee als bij Bespaard; de bewoner van een klantwoning op
        // 22-10-2026: "Eigenlijk zouden die eerste twee exact overeen moeten komen met
        // zelf verbruikt." Zon die nog in de batterij zit, verloren ging of later naar het
        // net ging telt niet (de eigenaar op 22-10-2026 over handelen).
        zonZelf: herk ? herk[index].zonHuis + herk[index].accuZon : own,
        ...huisMetAccu(herk ? opwek - sold : own, bought, accu[index], herk?.[index]),
        accuIn: accu[index].erin,
        accuUit: accu[index].eruit,
        ...(herk && herk[index].zonEuro !== undefined
          ? { zonEuro: herk[index].zonEuro, accuEuro: herk[index].accuEuro, handelEuro: herk[index].handelEuro }
          : {}),
      };
    });
  }

  /** De uren van `herkomst` opgeteld per vak van de grafiek, of null zonder herkomst. */
  herkomstPerVak_(tijden, vakEinde) {
    if (!this.herkomst_?.size) return null;
    const uit = tijden.map(() => ({ opwek: 0, zonHuis: 0, accuZon: 0, zonNet: 0, zonAccuNet: 0 }));
    const euro = ["zonEuro", "accuEuro", "handelEuro"];
    let index = 0;
    for (const [tijd, uur] of this.herkomst_) {
      while (index < tijden.length && tijd >= vakEinde(index)) index += 1;
      if (index >= tijden.length) break;
      if (tijd < tijden[index]) continue;
      uit[index].opwek += uur.opwek;
      uit[index].zonHuis += uur.zonHuis;
      uit[index].accuZon += uur.accuZon;
      uit[index].zonNet += uur.zonNet;
      uit[index].zonAccuNet += uur.zonAccuNet;
      // Wat het bespaarde (v0.147.0), alleen als de prijs van dat uur bekend was.
      for (const sleutel of euro) {
        if (uur[sleutel] !== undefined) uit[index][sleutel] = (uit[index][sleutel] ?? 0) + uur[sleutel];
      }
    }
    return uit;
  }

  /**
   * Per vak wat de thuisbatterijen netto opnamen (`battery`), en welk deel
   * daarvan van batterijen is waarvan de coach toen nog niet bijhield hoeveel
   * zon erin ging (`voor`): daarvoor schat In geld het uit de vakken zelf. En
   * apart wat erin ging en eruit kwam (`erin`, `eruit`), voor de tegels.
   *
   * De uren of dagen van `fetchBattery` gaan in het vak waarin ze beginnen, met
   * de grenzen van de vakken zoals Home Assistant ze gaf, dus ook als die in
   * een andere tijdzone rekent dan deze browser.
   */
  accuPerVak_(tijden, vakEinde) {
    const uit = tijden.map(() => ({ battery: 0, voor: 0, erin: 0, eruit: 0 }));
    const vanaf = new Map(
      (this.settings_?.battery_state ?? []).map((rij) => [
        rij?.device,
        rij?.solar_stored_from ? new Date(rij.solar_stored_from).getTime() : null,
      ])
    );
    for (const [id, rijen] of this.accu_ ?? new Map()) {
      let index = 0;
      for (const rij of rijen) {
        while (index < tijden.length && rij.start >= vakEinde(index)) index += 1;
        if (index >= tijden.length) break;
        if (rij.start < tijden[index]) continue;
        uit[index].battery += rij.kwh;
        uit[index].erin += rij.erin ?? 0;
        uit[index].eruit += rij.eruit ?? 0;
        const sinds = vanaf.get(id);
        if (!Number.isFinite(sinds) || vakEinde(index) <= sinds) uit[index].voor += rij.kwh;
      }
    }
    return uit;
  }

  paintChart_() {
    const rows = this.buckets_();
    const stage = this.$("#stage");

    if (!rows.length) {
      stage.innerHTML = "";
      this.$("#totals").replaceChildren();
      this.$("#legend").replaceChildren();
      this.$("#note").textContent = t("Over deze periode is nog niets vastgelegd.");
      return;
    }

    const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
    // Zonder opwekteller is er geen opwek en dus ook geen verbruik: verbruik is
    // opwek plus inkoop min teruglevering, en die eerste term ontbreekt dan.
    // Eerder rekende dit toch door, waarmee "opgewekt" gelijk werd aan wat er
    // naar het net ging en zelfbenutting altijd op nul stond. Beter niets tonen
    // dan een getal dat nergens op slaat.
    const hasSolar = this.meters_().solar.length > 0;
    // Zonder zonnepanelen (v0.233.0, "nee" of "later" bij Installatie) is de opwek bekend: nul. Dan is het verbruik
    // gewoon inkoop min teruglevering, min wat de batterij opnam; alleen opgewekt en zelfbenutting blijven weg.
    const verbruikBekend = hasSolar || this.geenPanelen_();
    const totals = {
      solar: hasSolar ? sum("solar") : null,
      used: verbruikBekend ? sum("used") : null,
      bought: sum("bought"),
      sold: sum("sold"),
      accuIn: sum("accuIn"),
      accuUit: sum("accuUit"),
    };
    this.accuTegels_ = totals.accuIn + totals.accuUit >= 0.05;
    totals.selfUse =
      hasSolar && totals.solar > 0 ? (sum("zonZelf") / totals.solar) * 100 : null;
    // Zelfvoorzienend, zoals het energiedashboard van Home Assistant het noemt:
    // welk deel van je verbruik niet van het net kwam. De bewoner van de eerste
    // woning op 22-09-2026: "daar mag zelfvoorzienend nog wel bij."
    // Met een thuisbatterij telt wat er uit de batterij kwam alleen als eigen
    // stroom voor het deel dat zon was (`herkomst`, v0.144.0): wat er 's nachts
    // van het net in ging blijft van het net, ook als hij het pas later afgeeft.
    // Zonder zonnepanelen kwam alles van het net, en is dat altijd 0 %: dan staat het er niet (v0.236.0).
    totals.selfSufficient =
      hasSolar && totals.used > 0 ? Math.max(0, (1 - sum("fromGrid") / totals.used) * 100) : null;

    this.paintTotals_(totals);
    this.paintLegend_();
    this.$("#intro-lijn").textContent = this.accuTegels_
      ? t("Boven de lijn wat je verbruikte, onder de lijn wat naar de batterij of het net ging.")
      : t("Boven de lijn wat je verbruikte, onder de lijn wat je teruggaf.");

    // De breedte van het tekenvlak zelf, niet die van het scherm: de kaart
    // heeft eigen marges, en meten op het verkeerde element schaalt de hele
    // tekening inclusief de bijschriften mee omlaag.
    // Het rapport en In geld lezen de vakken van de dag, ook als de grafiek gedetailleerd is.
    this.totals_ = totals;
    this.rowsShown_ = rows;
    if (this.detailAan_() && this.tekenEnergieDetail_(stage)) return;

    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect().width) || MIN_W);
    const H = W < 420 ? 200 : 260;
    const BOTTOM = H - BOTTOM_PAD;

    const stapels = rows.map(stapel);
    const som = (delen) => delen.reduce((totaal, [, kwh]) => totaal + kwh, 0);
    const up = Math.max(...stapels.map((s) => som(s.boven)), 0.001);
    const down = Math.max(...stapels.map((s) => som(s.onder)), 0);
    const span = up + down || 1;
    const zero = TOP + ((up * 1.05) / (span * 1.05)) * (BOTTOM - TOP);
    const scale = (BOTTOM - TOP) / (span * 1.05);

    // Zeven dagen over een breed scherm zou zeven balken van anderhalve
    // centimeter geven. Een balk is een hoeveelheid, geen vlak, dus hij heeft
    // een bovengrens en de rij staat gecentreerd.
    const colW = Math.min(W / rows.length, 64);
    const inset = (W - colW * rows.length) / 2;
    const gap = colW < 9 ? 1 : Math.min(8, colW * 0.22);
    const barW = Math.max(1.5, colW - gap);
    const radius = Math.min(4, barW / 2);

    // Van de lijn af gestapeld (`stapel`); alleen het verste deel krijgt een
    // ronde kop.
    const bars = stapels
      .map(({ boven, onder }, index) => {
        const x = inset + index * colW + (colW - barW) / 2;
        const parts = [];
        const teken = (delen, down) => {
          const zichtbaar = delen.map(([soort, kwh]) => [soort, kwh * scale]).filter(([, h]) => h > 0.4);
          let rand = zero;
          zichtbaar.forEach(([soort, h], i) => {
            const kop = i === zichtbaar.length - 1 ? radius : 0;
            const y = down ? rand : rand - h;
            parts.push(`<path class="b ${soort}" data-index="${index}" d="${block(x, barW, y, h, kop, down)}"/>`);
            rand = down ? rand + h : rand - h;
          });
        };
        teken(boven, false);
        teken(onder, true);
        return parts.join("");
      })
      .join("");

    const every = Math.max(1, Math.ceil(rows.length / Math.max(4, Math.floor(W / 46))));
    const ticks = rows
      .map((row, index) =>
        index % every === 0
          ? `<text class="tick" x="${inset + index * colW + colW / 2}" y="${H - 6}" text-anchor="middle">${bucketLabel(
              this.period_,
              row.start
            )}</text>`
          : ""
      )
      .join("");

    const hits = rows
      .map(
        (row, index) =>
          `<rect class="hit" data-index="${index}" x="${inset + index * colW}" y="${TOP}"
                 width="${colW}" height="${BOTTOM - TOP}"/>`
      )
      .join("");

    stage.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Verbruik en teruglevering per periode")}">
        <line class="zero" x1="0" y1="${zero}" x2="${W}" y2="${zero}"/>
        ${bars}
        ${ticks}
        ${hits}
      </svg>
    `;

    // Wijs een balk aan en de cijfers erboven gaan over die ene dag. Dezelfde
    // ruimte, geen zwevend kaartje dat op een telefoon onder je vinger zit.
    this.totals_ = totals;
    this.rowsShown_ = rows;
    const svg = stage.querySelector("svg");
    const at = (event) => {
      const box = svg.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      return Math.min(rows.length - 1, Math.max(0, Math.floor((x - inset) / colW)));
    };
    const pick = (index) => {
      const row = rows[index];
      if (!row) return;
      this.paintTotals_(
        {
          // Dezelfde tegels als de hele periode (v0.236.0): zonder opwekteller geen opwek, en zonder
          // zonnepanelen wel het verbruik.
          solar: hasSolar ? row.solar : null,
          used: verbruikBekend ? row.used : null,
          bought: row.bought,
          sold: row.sold,
          accuIn: row.accuIn,
          accuUit: row.accuUit,
          selfUse: hasSolar && row.solar > 0 ? Math.min(100, (row.zonZelf / row.solar) * 100) : null,
          selfSufficient: hasSolar && row.used > 0 ? Math.max(0, (1 - row.fromGrid / row.used) * 100) : null,
        },
        bucketTitle(this.period_, row.start)
      );
      for (const bar of svg.querySelectorAll(".b")) bar.classList.remove("dim");
      for (const bar of svg.querySelectorAll(`.b:not([data-index="${index}"])`)) bar.classList.add("dim");
    };

    svg.addEventListener("pointerdown", (event) => {
      this.scrubbing_ = true;
      pick(at(event));
    });
    svg.addEventListener("pointermove", (event) => {
      if (this.scrubbing_ || event.pointerType === "mouse") pick(at(event));
    });
    for (const done of ["pointerup", "pointercancel"]) {
      svg.addEventListener(done, () => {
        this.scrubbing_ = false;
      });
    }
    svg.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      this.clearPick_();
    });
  }

  /**
   * Alles wat er in het rapport komt, uitgerekend en al opgemaakt als tekst.
   *
   * De opmaak zelf staat in report.js. Hier gebeurt het rekenwerk en verder
   * niets, zodat een verandering aan de bladspiegel nooit per ongeluk een getal
   * verandert en andersom.
   */
  async reportData_(beknopt = false) {
    const rows = this.rowsShown_ ?? [];
    if (!rows.length) return null;

    // Het beknopte rapport slaat het vermogensdeel over: dat is het lange
    // stuk, en het is niet nodig voor één pagina.
    const vermogen = beknopt ? { samenvatting: null, detail: null } : await this.vermogen_();
    const contract = this.settings_?.contract;

    const prices = this.prices_ ?? new Map();
    const rate = tariff(this.feed_, this.settings_?.contract);
    const hasSolar = this.meters_().solar.length > 0;
    // Zonder zonnepanelen wel het verbruik, zoals op het scherm (v0.236.0).
    const alleenVerbruik = !hasSolar && this.geenPanelen_();
    const gas = new Map((this.rows_?.gas ?? []).map((row) => [row.start.getTime(), row.value]));
    const totals = this.totals_ ?? {};

    const woning = (this.settings_?.installation?.home_name ?? "").trim();
    const periode = periodLabel(this.period_, this.periodeStart_());
    // Er staan twee fijnheden in dit rapport en die zijn niet hetzelfde: de
    // grafiek en Alle cijfers volgen de periode, het verloop volgt wat de klant
    // gekozen heeft. "Per uur" in de kop terwijl er Kwartier aanstond leest als
    // een fout, ook al klopte het over de grafiek. Dus staat er nu bij waar het
    // over gaat. Vergeleken op de korrel zelf, het woord is voor de lezer.
    const grafiekKorrel = { day: "hour", week: "day", month: "day", year: "month" }[
      this.period_
    ];
    const detailKorrel = this.korrel_id();
    const woord = (id) => t(KORRELS[id]?.kop ?? "").toLowerCase();
    const korrel =
      KORRELS[detailKorrel] && detailKorrel !== grafiekKorrel
        ? t("Grafiek per {grafiek}, verloop per {verloop}", { grafiek: woord(grafiekKorrel), verloop: woord(detailKorrel) })
        : t("Per {korrel}", { korrel: woord(grafiekKorrel) });

    // Een vakje vertaalt zijn naam zelf: de namen komen hier als Nederlandse tekst
    // binnen, ook die van geldDelen_ en voorraadRegel_ (`nt`), die het scherm deelt.
    const cel = (label, waarde) => ({ label: t(label), waarde });

    const kwh = (value) => {
      if (value === null || value === undefined) return "";
      const { value: getal, unit } = energy(value);
      return `${getal} ${unit}`;
    };

    const prijsBij = (row) => {
      const c = contractAt(contract, row.start);
      if (c.period?.all_in_price > 0) return c.buy;
      // Een vast contract: de prijs vanaf een datum die die dag gold (v0.272.0).
      const vast = contract?.type !== "dynamic" && contract?.country !== "PT" && !c.period ? c.buy : null;
      return prices.get(row.start.getTime()) ?? vast ?? rate.buy;
    };
    const water = new Map((this.rows_?.water ?? []).map((row) => [row.start.getTime(), row.value]));
    // Bij Week, Maand en Jaar de kosten per vak uit de uren (v0.310.0), zoals In geld; de prijs is dan
    // wat een kWh in dat vak gemiddeld kostte.
    const uren = this.uurRijen_();
    const prijsUur = uren ? this.uurKoopPrijs_() : null;
    const uurKosten = prijsUur
      ? kostenPerVak(uren.map((u) => [u.start.getTime(), u.bought]), rows.map((row) => row.start.getTime()),
        periodEnd(this.period_, this.periodeStart_()).getTime(), prijsUur).euro
      : null;
    const kostenVak = (row, i) => (uurKosten ? uurKosten[i] : row.bought * (prijsBij(row) ?? 0));
    const waarde = () => rows.reduce((total, row, i) => total + kostenVak(row, i), 0);

    // ---- de tabel per tijdvak ----
    const kop = [t("Periode")];
    if (hasSolar) kop.push(t("Opgewekt"), t("Verbruikt"), t("Eigen zon"));
    else if (alleenVerbruik) kop.push(t("Verbruikt"));
    kop.push(t("Van het net"), t("Naar het net"));
    if (gas.size) kop.push(t("Gas"));
    if (water.size) kop.push(t("Water"));
    if (rate.buy !== null) kop.push(t("Prijs"), t("Kosten"));

    const regels = rows.map((row, i) => {
      const prijs = uurKosten && row.bought > 0 ? uurKosten[i] / row.bought : prijsBij(row);
      const cellen = [bucketTitle(this.period_, row.start)];
      if (hasSolar) cellen.push(kwh(row.solar), kwh(row.used), kwh(row.zonZelf));
      else if (alleenVerbruik) cellen.push(kwh(row.used));
      cellen.push(kwh(row.bought), kwh(row.sold));
      if (gas.size) cellen.push(`${aantal(gas.get(row.start.getTime()) ?? 0, 2)} m³`);
      if (water.size) cellen.push(volume("water", water.get(row.start.getTime()) ?? 0));
      if (rate.buy !== null) {
        cellen.push(prijs === null ? "" : euro(prijs), euro(kostenVak(row, i)));
      }
      return cellen;
    });

    const som = (key) => rows.reduce((total, row) => total + row[key], 0);
    const totaalCellen = [t("Totaal")];
    if (hasSolar) totaalCellen.push(kwh(som("solar")), kwh(som("used")), kwh(som("zonZelf")));
    else if (alleenVerbruik) totaalCellen.push(kwh(som("used")));
    totaalCellen.push(kwh(som("bought")), kwh(som("sold")));
    if (gas.size) {
      totaalCellen.push(`${aantal([...gas.values()].reduce((a, b) => a + b, 0), 2)} m³`);
    }
    if (water.size) {
      totaalCellen.push(volume("water", [...water.values()].reduce((a, b) => a + b, 0)));
    }
    if (rate.buy !== null) totaalCellen.push("", euro(waarde()));

    // ---- de tabel per apparaat ----
    const apparaten = this.deviceRows_();
    const samen = apparaten.reduce((total, device) => total + device.kwh, 0);
    // Een aandeel heeft alleen betekenis als de delen in het geheel passen.
    // Schattingen uit gemiddeld vermogen kunnen te hoog uitvallen, en dan komt
    // er "172 %" te staan, wat niemand kan plaatsen. Dan liever geen kolom en
    // een zin die zegt waarom.
    const aandeelKlopt = Boolean(totals.used) && samen <= totals.used * 1.02;

    const apparaatKop = [t("Apparaat"), t("Verbruik")];
    if (rate.buy !== null) apparaatKop.push(t("Kosten"));
    if (aandeelKlopt) apparaatKop.push(t("Aandeel"));

    const apparaatRijen = apparaten.map((device) => {
      const cellen = [
        device.exact ? device.label : t("{naam} (bij benadering)", { naam: device.label }),
        kwh(device.kwh),
      ];
      if (rate.buy !== null) cellen.push(euro(device.euro));
      if (aandeelKlopt) cellen.push(`${Math.round((device.kwh / totals.used) * 100)} %`);
      return cellen;
    });

    const apparaatUitleg = [
      t("Van apparaten zonder eigen energieteller wordt het verbruik afgeleid uit het gemiddelde vermogen."),
      t("Dat is nauwkeurig genoeg om te zien waar je stroom heen gaat, maar het is geen meterstand."),
      t("Vul bij Apparaten een energieteller in als je die hebt, dan klopt het tot op de komma."),
      aandeelKlopt
        ? null
        : t("Deze schattingen tellen samen op tot meer dan het verbruik van de woning, dus staat er geen aandeel bij."),
    ].filter(Boolean).join(" ");

    const energieVakjes = [
      hasSolar ? cel("Opgewekt", kwh(totals.solar)) : null,
      hasSolar || alleenVerbruik ? cel("Verbruikt", kwh(totals.used)) : null,
      cel("Van het net", kwh(totals.bought)),
      cel("Naar het net", kwh(totals.sold)),
      this.accuTegels_ ? cel("Batterij geladen", kwh(totals.accuIn ?? 0)) : null,
      this.accuTegels_ ? cel("Batterij ontladen", kwh(totals.accuUit ?? 0)) : null,
      totals.selfUse === null || totals.selfUse === undefined
        ? null
        : cel("Zon zelf gebruikt", `${percent(totals.selfUse).value} %`),
      totals.selfSufficient === null || totals.selfSufficient === undefined
        ? null
        : cel("Zelfvoorzienend", `${percent(totals.selfSufficient).value} %`),
      gas.size
        ? cel("Gas", `${aantal([...gas.values()].reduce((a, b) => a + b, 0), 1)} m³`)
        : null,
      water.size
        ? cel("Water", volume("water", [...water.values()].reduce((a, b) => a + b, 0)))
        : null,
    ].filter(Boolean);

    // In geld: dezelfde som als de kaart op het scherm (geld.js), zodat het
    // rapport en Historie het nooit oneens zijn (v0.101.0).
    const g = this.geld_();
    const batterijRegel = g ? this.voorraadRegel_(g) : null;
    const geldVakjes = !g
      ? []
      : [
          cel(this.kostenNaam_(g.uitgegeven < 0), euro(Math.abs(g.uitgegeven))),
          cel("Bespaard", geldBedrag(g.bespaard)),
          cel("Stroom van het net", euro(g.stroom)),
          g.metTerug ? cel("Teruglevering", `− ${euro(g.terug)}`) : null,
          g.metGas ? cel("Gas", euro(g.gas)) : null,
          g.metWater ? cel("Water", euro(g.water)) : null,
          batterijRegel ? cel(batterijRegel.naam, batterijRegel.tekst) : null,
          ...this.geldDelen_(g).map((d) => cel(d.naam, geldBedrag(d.waarde))),
        ].filter(Boolean);

    const bespaard = this.bespaardRapport_();
    return {
      logoUrl: LOGO_URL,
      woning,
      periode,
      korrel: beknopt ? t("Beknopt") : korrel,
      beknopt,
      metZon: hasSolar,
      metAccu: Boolean(this.accuTegels_),
      gemaakt: datum(huisNu(), {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
      energie: energieVakjes,
      geld: geldVakjes,
      geldUitleg: g ? this.geldUitleg_(g) : "",
      // Beknopt: de tegels van Bespaard wel, de regels per beurt niet.
      bespaard: beknopt && bespaard ? { ...bespaard, rijen: [] } : bespaard,
      verloop: rows.map((row) => ({ label: bucketLabel(this.period_, row.start), ...stapel(row) })),
      apparaten: { kop: apparaatKop, rijen: apparaatRijen, uitleg: apparaatUitleg },
      vermogen: vermogen.samenvatting,
      vermogenDetail: vermogen.detail,
      cijfers: beknopt ? null : { kop, rijen: regels, totaal: totaalCellen },
    };
  }

  /**
   * Welke sensoren er in het vermogensdeel horen, met hun naam.
   *
   * Het net, de zon en elk apparaat dat de klant gekoppeld heeft. Precies wat
   * hij zelf heeft ingevuld, in de volgorde waarin hij ernaar kijkt.
   */
  vermogenBronnen_() {
    const bronnen = this.settings_?.sources ?? {};
    const namen = deviceLabelMap(this.settings_?.devices ?? []);
    return [
      ...netBronnen(bronnen),
      { entity: bronnen.solar, label: t("Zon") },
      ...(Array.isArray(bronnen.solar_extra) ? bronnen.solar_extra : [])
        .filter(Boolean)
        .map((entity, i) => ({ entity, label: t("Zon {n}", { n: i + 2 }) })),
      ...(this.settings_?.devices ?? []).map((device) => ({
        entity: device.entity,
        label: namen.get(device.id) ?? deviceLabel(device),
      })),
    ].filter((rij) => rij.entity);
  }

  /**
   * Het vermogensdeel van het rapport: een samenvatting en de tabellen erachter.
   *
   * Een som in kWh zegt hoeveel er door de meter ging; dit zegt hoe hard het op
   * zijn zwaarst ging, en dat is een andere vraag. Een huis dat over een dag
   * netjes binnen zijn aansluiting blijft kan er om zeven uur 's avonds vlak
   * tegenaan hebben gezeten, en dat is precies wat er niet in een dagtotaal te
   * zien is.
   *
   * Twee lagen, want dat zijn twee verschillende vragen. De samenvatting is
   * "hoe zwaar was deze periode": één regel per apparaat. Daarachter staat het
   * verloop: per tijdvak het laagste, het gemiddelde en de piek, per apparaat
   * een eigen tabel.
   *
   * De fijnheid volgt de gekozen periode, net als bij Alle cijfers. Op een dag
   * is dat het kwartier waarin het bewaard wordt; over een maand zouden dat
   * bijna drieduizend regels zijn en dat is geen rapport meer maar een
   * gegevensbestand.
   */
  async vermogen_() {
    const wilde = this.vermogenBronnen_();
    if (!wilde.length) return { samenvatting: null, detail: null };

    const start = this.periodeStart_();
    const gevonden = await quarters(
      this.hass_,
      wilde.map((rij) => rij.entity),
      start,
      periodEnd(this.period_, start)
    );

    // Een meter die andersom telt wordt hier rechtgezet, en niet verderop:
    // daarachter rekenen de samenvatting en het verloop allebei met dezelfde
    // rijen, en dan kan er maar een van de twee vergeten worden.
    for (const rij of wilde) {
      if (rij.omkeren) gevonden.set(rij.entity, omgekeerd(gevonden.get(rij.entity)));
    }

    return {
      samenvatting: this.vermogenSamenvatting_(wilde, gevonden),
      detail: this.vermogenDetail_(wilde, gevonden),
    };
  }

  /**
   * Wat het teken bij Het net betekent, als deze woning er een heeft.
   *
   * Bij twee losse meters staat het al in de namen: van het net en naar het
   * net. Bij een meter met een teken is er een regel en zegt het teken de
   * richting, en dan hoort er bij te staan welke.
   */
  tekenUitleg_() {
    return this.settings_?.sources?.grid_mode === "signed"
      ? ` ${t("Bij Het net is een plus wat er van het net kwam en een min wat er naartoe ging.")}`
      : "";
  }

  /** Eén regel per apparaat: hoe zwaar was deze periode. */
  vermogenSamenvatting_(wilde, gevonden) {
    const rijen = [];
    for (const { entity, label } of wilde) {
      const vat = samenvatting(gevonden.get(entity));
      if (!vat) continue;
      rijen.push([
        label,
        watt(vat.laagste),
        watt(vat.gemiddeld),
        watt(vat.piek),
        vat.piekOp ? piekMoment(this.period_, vat.piekOp) : "",
      ]);
    }
    if (!rijen.length) return null;

    return {
      kop: ["", t("Laagste"), t("Gemiddeld"), t("Piek"), t("Piek op")],
      rijen,
      uitleg:
        [
          t("Per kwartier wordt het laagste, het gemiddelde en de piek bewaard, twee jaar lang."),
          t("De piek is de hoogste waarde die de sensor zelf gemeld heeft, dus zo scherp als je meter meet."),
          t("Het gemiddelde weegt naar tijd en niet naar het aantal metingen."),
          t("Deze geschiedenis begint op de dag dat de coach hem is gaan bijhouden; wat daarvoor ligt is overgenomen uit Home Assistant voor zover dat er nog was."),
        ].join(" ") + this.tekenUitleg_(),
    };
  }

  /** Het verloop per tijdvak, met per apparaat een eigen tabel. */
  vermogenDetail_(wilde, gevonden) {
    const korrel = KORRELS[this.korrel_id()];
    if (!korrel) return null;

    const tabellen = [];
    for (const { entity, label } of wilde) {
      const rijen = [];
      for (const vak of vakken(gevonden.get(entity) ?? [], korrel)) {
        rijen.push([
          korrel.label(vak.start, this.period_),
          watt(vak.laagste),
          watt(vak.gemiddeld),
          watt(vak.piek),
        ]);
      }
      if (rijen.length) tabellen.push({ naam: label, rijen });
    }
    if (!tabellen.length) return null;

    return {
      korrel: t(korrel.kop),
      kop: [t(korrel.kop), t("Laagste"), t("Gemiddeld"), t("Piek")],
      tabellen,
      uitleg: alsZinnen(korrel.uitleg) + this.tekenUitleg_(),
    };
  }

  /**
   * Het rapport als pdf, en dan het bestand naar de klant toe.
   *
   * Het ging eerst via het afdrukvenster van de browser. Dat werkt op een pc,
   * maar op een telefoon niet: in de app van Home Assistant bestaat dat venster
   * niet en op iOS werkt afdrukken vanuit een frame sowieso niet. Nu wordt de
   * pdf zelf gemaakt, zie pdf.js, en gaat hij als bestand naar buiten. Daarmee
   * werkt het op elk apparaat op dezelfde manier.
   */
  async report_(beknopt = false) {
    const knop = this.$("#rapport-knop");
    if (knop?.disabled) return;

    const gegevens = await this.reportData_(beknopt);
    if (!gegevens) return;

    const label = knop?.querySelector("span");
    const oud = label?.textContent;
    if (knop) knop.disabled = true;
    if (label) label.textContent = t("Bezig");

    try {
      const blob = await reportPdf(gegevens);
      const naam = `COACH ${gegevens.periode}${beknopt ? ` (${t("beknopt")})` : ""}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
      const uitkomst = await this.bezorg_(blob, naam);
      if (label && uitkomst === "mislukt") label.textContent = t("Niet gelukt");
      else if (label) label.textContent = oud;
    } catch (fout) {
      console.error("[COACH] het rapport kon niet gemaakt worden", fout);
      if (label) label.textContent = t("Niet gelukt");
    } finally {
      if (knop) knop.disabled = false;
      // Een knop die "Niet gelukt" blijft zeggen is na een minuut alleen nog
      // maar in de weg, dus die komt vanzelf weer terug op zijn eigen woord.
      if (label && label.textContent !== oud) {
        setTimeout(() => {
          label.textContent = oud;
        }, 4000);
      }
    }
  }

  /**
   * De pdf bij de klant krijgen.
   *
   * Langs Home Assistant en niet rechtstreeks uit de browser. Het paneel maakt
   * de pdf hier ter plekke, dus een downloadkoppeling naar een `blob:` lag voor
   * de hand, en op een computer werkt dat ook. In de Home Assistant app niet:
   * dat is een webweergave en geen browser, en die kan zo'n adres niet zelf
   * ophalen. Er kwam dan wel een bestand uit, maar het ging niet open.
   *
   * Via de omweg wordt het een gewoon webadres met een gewone pdf erachter, en
   * dat kan elk apparaat aan. Lukt de omweg niet, dan alsnog rechtstreeks: op
   * een computer is dat prima, en een rapport dat je niet krijgt is slechter
   * dan een rapport dat langs de oude weg komt.
   *
   * Met een koppeling en niet met `location.assign`. Dat laatste navigeert de
   * hele pagina weg, en op een computer valt dat niet op omdat de download
   * meteen begint en de pagina blijft staan. In de Home Assistant app wel: daar
   * ging het paneel eraan en bleef het logo staan met "clean cache and reload"
   * eronder. Een koppeling die zijn eigen venster opent laat het paneel met
   * rust.
   */
  async bezorg_(blob, naam, soort = "pdf") {
    try {
      const { url } = await this.hass_.callWS({
        type: "domotiapp_coach/report/store",
        pdf: await base64Van(blob),
        filename: naam,
        // Sinds v0.180.0 ook het bestand voor Excel, langs dezelfde weg.
        ...(soort === "csv" ? { soort } : {}),
      });
      if (url) {
        const link = document.createElement("a");
        link.href = url;
        link.download = naam;
        link.target = "_blank";
        link.rel = "noopener";
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        return "gedownload";
      }
    } catch (fout) {
      console.warn("[COACH] rapport kon niet via Home Assistant, nu rechtstreeks", fout);
    }
    return afleveren(blob, naam, soort === "csv" ? "text/csv" : "application/pdf");
  }

  /**
   * De periode als bestand voor Excel (v0.180.0): per tijdvak van de korrel van het rapport het
   * laagste, het gemiddelde en de piek van het net, de zon, elk apparaat en de fasen. Uit de
   * kwartieropslag, dezelfde rijen als het verloop in het rapport (`vakken`).
   */
  async csv_() {
    const knop = this.$("#csv-knop");
    if (!knop || knop.disabled || !this.hass_) return;
    const label = knop.querySelector("span");
    const oud = label.textContent;
    knop.disabled = true;
    label.textContent = t("Bezig");
    try {
      const korrel = KORRELS[this.korrel_id()] ?? KORRELS.quarter;
      const bronnen = this.vermogenBronnen_();
      const fasen = faseBronnen(this.settings_?.sources);
      const start = this.periodeStart_();
      const gevonden = await quarters(
        this.hass_,
        [...bronnen.map((bron) => bron.entity), ...faseEntiteiten(fasen)],
        start,
        periodEnd(this.period_, start)
      );
      const reeksen = [
        ...bronnen.map((bron) => ({
          naam: bron.label,
          eenheid: "W",
          decimalen: 0,
          vakken: vakken(bron.omkeren ? omgekeerd(gevonden.get(bron.entity)) : gevonden.get(bron.entity) ?? [], korrel),
        })),
        ...fasen.map((fase) => ({ naam: fase.label, eenheid: "A", decimalen: 2, vakken: vakken(faseKwartieren(fase, gevonden), korrel) })),
      ].filter((reeks) => reeks.vakken.length);
      if (!reeksen.length) {
        label.textContent = t("Niets te bewaren");
        return;
      }
      const opmaak = csvOpmaak();
      const { kop, rijen } = csvTabel(reeksen, opmaak, {
        datum: t("Datum"),
        tijd: t("Tijd"),
        laagste: t("Laagste").toLowerCase(),
        gemiddeld: t("Gemiddeld").toLowerCase(),
        piek: t("Piek").toLowerCase(),
      });
      const blob = new Blob([csvTekst(kop, rijen, opmaak)], { type: "text/csv;charset=utf-8" });
      const naam = `COACH ${periodLabel(this.period_, start)} ${t(korrel.kop).toLowerCase()}.csv`.replace(/[\\/:*?"<>|]/g, "-");
      const uitkomst = await this.bezorg_(blob, naam, "csv");
      label.textContent = uitkomst === "mislukt" ? t("Niet gelukt") : oud;
    } catch (fout) {
      console.error("[COACH] het bestand kon niet gemaakt worden", fout);
      label.textContent = t("Niet gelukt");
    } finally {
      knop.disabled = false;
      if (label.textContent !== oud) setTimeout(() => { label.textContent = oud; }, 4000);
    }
  }

  /**
   * De fasen van deze periode, los van de rest (v0.180.0). Zonder fasen bij Installatie
   * niets, en blijft de kaart weg.
   */
  async laadFasen_() {
    const bronnen = faseBronnen(this.settings_?.sources);
    const run = (this.fasenRun_ = (this.fasenRun_ ?? 0) + 1);
    if (!bronnen.length || !this.hass_) {
      this.fasen_ = null;
      this.paintFasen_();
      return;
    }
    const start = this.periodeStart_();
    const gevonden = await quarters(this.hass_, faseEntiteiten(bronnen), start, periodEnd(this.period_, start));
    if (run !== this.fasenRun_) return;
    this.fasen_ = bronnen.map((bron) => ({ ...bron, rijen: faseKwartieren(bron, gevonden) }));
    this.paintFasen_();
  }

  /**
   * Per fase: een lijn per fase in ampère, een stippellijn op de zekering, en eronder per fase
   * hoe vaak hij erboven kwam. De lijn is het gemiddelde per tijdvak (een kwartier op een dag of
   * een week, een uur over een maand, een dag over een jaar); het tellen gebeurt altijd per
   * kwartier, want een zekering beslist op minuten en niet op een uur.
   */
  paintFasen_() {
    const card = this.$("#fasen-card");
    if (!card) return;
    const fasen = (this.fasen_ ?? []).filter((fase) => fase.rijen.length);
    card.hidden = this.onderwerp_ !== "energie" || !fasen.length;
    if (card.hidden) return;

    const eigen = Number(this.settings_?.installation?.fuse_amps) || 0;
    const zekering = this.zekering_ || eigen || 25;
    const keuze = this.$("#fasen-zekering");
    keuze.innerHTML = zekeringKeuzes(eigen)
      .map((a) => `<option value="${a}">${a === eigen ? t("{a} A (je aansluiting)", { a }) : `${a} A`}</option>`)
      .join("");
    keuze.value = String(zekering);

    const id = { day: "quarter", week: "quarter", month: "hour", year: "day" }[this.period_] ?? "quarter";
    const korrel = KORRELS[id];
    const reeksen = fasen.map((fase, i) => {
      const per = new Map(vakken(fase.rijen, korrel).map((vak) => [(vak.utc ?? vak.start).getTime(), vak]));
      return { ...fase, kleur: `var(--dac-app-${i + 1})`, per };
    });
    const tijden = [...new Set(reeksen.flatMap((reeks) => [...reeks.per.keys()]))].sort((a, b) => a - b);
    const begin = new Map();
    for (const reeks of reeksen) for (const [moment, vak] of reeks.per) if (!begin.has(moment)) begin.set(moment, vak.start);
    this.faseKaart_ = { reeksen, tijden, begin, korrel, zekering };

    const stage = this.$("#fasen-stage");
    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect().width) || MIN_W);
    const H = W < 420 ? 170 : 210;
    const BOTTOM = H - BOTTOM_PAD;
    const hoogste = Math.max(
      zekering,
      ...reeksen.flatMap((reeks) => [...reeks.per.values()].map((vak) => Math.abs(vak.gemiddeld)))
    );
    const schaal = (BOTTOM - TOP) / (hoogste * 1.1);
    const y = (amps) => BOTTOM - amps * schaal;
    const stap = W / Math.max(1, tijden.length);
    const x = (i) => stap * i + stap / 2;

    const lijnen = reeksen
      .map((reeks) => {
        let pad = "";
        let vorige = -2;
        tijden.forEach((moment, i) => {
          const vak = reeks.per.get(moment);
          if (!vak) return;
          pad += `${i === vorige + 1 ? "L" : "M"}${x(i).toFixed(1)} ${y(Math.abs(vak.gemiddeld)).toFixed(1)} `;
          vorige = i;
        });
        return `<path class="fase-lijn" d="${pad.trim()}" stroke="${reeks.kleur}"/>`;
      })
      .join("");
    const grens = `<line class="fase-zekering" x1="0" x2="${W}" y1="${y(zekering).toFixed(1)}" y2="${y(zekering).toFixed(1)}"/>`
      + `<text class="tick" x="${W - 4}" y="${(y(zekering) - 4).toFixed(1)}" text-anchor="end">${zekering} A</text>`;
    const every = Math.max(1, Math.ceil(tijden.length / Math.max(4, Math.floor(W / 70))));
    const ticks = tijden
      .map((moment, i) => (i % every === 0
        ? `<text class="tick" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${faseTick(this.period_, begin.get(moment))}</text>`
        : ""))
      .join("");
    stage.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Stroom per fase")}">${grens}${lijnen}${ticks}<line class="fase-cursor" id="fase-cursor" x1="0" x2="0" y1="${TOP}" y2="${BOTTOM}" hidden/></svg>`;

    const svg = stage.querySelector("svg");
    const at = (event) => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * W;
      return Math.min(tijden.length - 1, Math.max(0, Math.floor(px / stap)));
    };
    const pick = (index) => {
      const cursor = svg.querySelector("#fase-cursor");
      cursor.setAttribute("x1", x(index).toFixed(1));
      cursor.setAttribute("x2", x(index).toFixed(1));
      cursor.removeAttribute("hidden");
      this.paintFaseLijst_(index);
    };
    svg.addEventListener("pointerdown", (event) => {
      this.faseScrub_ = true;
      pick(at(event));
    });
    svg.addEventListener("pointermove", (event) => {
      if (this.faseScrub_ || event.pointerType === "mouse") pick(at(event));
    });
    for (const done of ["pointerup", "pointercancel"]) svg.addEventListener(done, () => { this.faseScrub_ = false; });
    svg.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") this.clearFasePick_();
    });

    this.$("#fasen-legenda").innerHTML = [
      ...reeksen.map((reeks) => `<span><i style="background:${reeks.kleur}"></i>${reeks.label}</span>`),
      `<span><i class="fase-streep"></i>${t("Zekering {a} A", { a: zekering })}</span>`,
    ].join("");
    this.paintFaseLijst_(null);

    const zinnen = [
      t("De lijn is het gemiddelde per {korrel}; geteld wordt per kwartier.", { korrel: t(korrel.kop).toLowerCase() }),
      t("Gemiddeld erboven zegt hoe lang een fase zwaar belast was; een piek is de hoogste stroom die minstens tien seconden aanhield."),
      t("Kies een andere zekering om te zien hoe vaak je erboven zou komen."),
    ];
    if (fasen.some((fase) => !fase.current)) zinnen.push(t("Zonder stroomsensor rekent de coach de stroom uit het vermogen en de spanning."));
    const eerste = Math.min(...fasen.map((fase) => fase.rijen[0].start.getTime()));
    if (eerste - this.periodeStart_().getTime() > 24 * 3600 * 1000) {
      zinnen.push(t("De fasen staan er pas vanaf {wanneer}: eerder bewaarde de coach ze niet.", {
        wanneer: datum(new Date(eerste), { day: "numeric", month: "long", year: "numeric" }),
      }));
    }
    this.$("#fasen-note").textContent = zinnen.join(" ");
  }

  /** De regels onder de lijnen: over de hele periode, of de stroom in één tijdvak. */
  paintFaseLijst_(index) {
    const kaart = this.faseKaart_;
    if (!kaart) return;
    const { reeksen, tijden, begin, korrel, zekering } = kaart;
    const lijst = this.$("#fasen-lijst");
    if (index === null) {
      this.$("#fasen-titel").textContent = t("Hoe zwaar elke fase belast werd");
      lijst.innerHTML = reeksen
        .map((reeks) => {
          const over = overZekering(reeks.rijen, zekering);
          // Een piek ligt nooit onder het gemiddelde, dus gemiddeld erboven is ook een piek erboven.
          let tekst;
          if (over.gemiddeld) {
            tekst = `${tn(over.gemiddeld, "Eén kwartier gemiddeld boven {a} A", "{n} kwartieren gemiddeld boven {a} A", { a: zekering })}, `
              + `${tn(over.piek, "in één een piek erboven.", "in {n} een piek erboven.")}`;
          } else if (over.piek) {
            tekst = tn(over.piek, "Gemiddeld nooit boven {a} A, in één kwartier een piek erboven.",
              "Gemiddeld nooit boven {a} A, in {n} kwartieren een piek erboven.", { a: zekering });
          } else {
            tekst = t("Nooit boven {a} A.", { a: zekering });
          }
          const wanneer = piekMoment(this.period_, over.hoogste.op);
          const piek = this.period_ === "day"
            ? t("Hoogste piek {piek} A om {wanneer}.", { piek: getal(over.hoogste.amps, 1), wanneer })
            : t("Hoogste piek {piek} A op {wanneer}.", { piek: getal(over.hoogste.amps, 1), wanneer });
          return `<li><i style="background:${reeks.kleur}"></i><b>${reeks.label}</b><span>${tekst} ${piek}</span></li>`;
        })
        .join("");
      return;
    }
    const moment = tijden[index];
    const start = begin.get(moment);
    const wanneer = korrel === KORRELS.day ? bucketTitle("month", start) : korrel.label(start, this.period_);
    this.$("#fasen-titel").textContent = t("Per fase op {wanneer}", { wanneer });
    lijst.innerHTML = reeksen
      .map((reeks) => {
        const vak = reeks.per.get(moment);
        const tekst = vak
          ? t("Gemiddeld {gem} A, piek {piek} A.", { gem: getal(Math.abs(vak.gemiddeld), 1), piek: getal(Math.max(Math.abs(vak.piek), Math.abs(vak.laagste)), 1) })
          : t("Niet gemeten.");
        return `<li><i style="background:${reeks.kleur}"></i><b>${reeks.label}</b><span>${tekst}</span></li>`;
      })
      .join("");
  }

  clearFasePick_() {
    if (!this.faseKaart_ || this.$("#fasen-card")?.hidden) return;
    this.$("#fase-cursor")?.setAttribute("hidden", "");
    this.paintFaseLijst_(null);
  }

  /** Wat elk apparaat deze periode verbruikte, van groot naar klein. */
  deviceRows_() {
    const stats = this.devices_ ?? new Map();
    if (!stats.size) return [];

    const labels = deviceLabelMap(this.settings_?.devices);
    // In de vakken van de grafiek, zodat elk vak zijn eigen prijs krijgt: een
    // schatting uit het vermogen komt sinds v0.121.0 per uur (`fetchDevices`).
    const tijden = this.rows_ ? this.buckets_().map((row) => row.start.getTime()) : [];
    const einde = periodEnd(this.period_, this.periodeStart_()).getTime();
    // Dezelfde prijs per vak en dezelfde som als de lijst in Historie (v0.268.0, `vakKosten`),
    // en sinds v0.310.0 per uur (`kostenPerVak`) als de uren er zijn.
    const prijsVan = this.koopPrijs_();
    const prijsUur = tijden.length ? this.uurKoopPrijs_() : null;

    return (this.settings_?.devices ?? [])
      .map((device) => {
        const found = stats.get(device.id);
        if (!found) return null;

        const paren = tijden.length
          ? perVak(found.rows, tijden, einde).map((value, i) => [tijden[i], Math.max(0, value)])
          : [...found.rows].map(([time, value]) => [time, Math.max(0, value)]);
        const kwh = paren.reduce((som, [, value]) => som + value, 0);
        const { euro: cost } = prijsUur
          ? reeksKosten(kostenPerVak(found.rows, tijden, einde, prijsUur), tijden, prijsVan)
          : vakKosten(paren.map(([, value]) => value), paren.map(([time]) => time), prijsVan);
        return { label: labels.get(device.id) ?? deviceLabel(device), kwh, euro: cost, exact: found.exact };
      })
      .filter((row) => row && row.kwh > 0.01)
      .sort((a, b) => b.kwh - a.kwh);
  }

  /**
   * De inkoopprijs van een vak van de grafiek (v0.268.0), zoals In geld hem neemt (`prijsOp`):
   * de prijs van dat vak bij een dynamisch contract, het tarief van het contract van toen bij
   * een vast, de tijdvakken in Portugal. Null als hij niet bekend is.
   */
  koopPrijs_() {
    const contract = this.settings_?.contract;
    const rate = tariff(this.feed_, contract);
    const prices = this.prices_ ?? new Map();
    const ligging = this.ligging_();
    const lengte = this.vakLengte_();
    return (tijd) => prijsOp(contract, rate, prices, tijd, ligging, lengte).koop ?? null;
  }

  /** Terug naar de cijfers van de hele periode. */
  clearPick_() {
    if (this.totals_) this.paintTotals_(this.totals_);
    for (const bar of this.$$("#stage .b")) bar.classList.remove("dim");
    this.$("#stage .d-cursor")?.setAttribute("hidden", "");
  }

  paintTotals_(totals, title) {
    this.$("#totals-title").textContent = title ?? "";

    const rows = [];
    if (totals.solar !== null && totals.solar !== undefined) {
      rows.push({ label: t("Opgewekt"), value: energy(totals.solar), tone: "var(--dac-solar)" });
    }
    // Zonder zonnepanelen is het verbruik er ook zonder opwek (v0.236.0).
    if (totals.used !== null && totals.used !== undefined) {
      rows.push({ label: t("Verbruikt"), value: energy(totals.used), tone: "var(--dac-house)" });
    }
    rows.push({ label: t("Van het net"), value: energy(totals.bought), tone: "var(--dac-grid-in)" });
    rows.push({ label: t("Naar het net"), value: energy(totals.sold), tone: "var(--dac-grid-out)" });
    // De thuisbatterij (v0.126.0), zoals het energiedashboard haar toont. De
    // eigenaar op 16-10-2026: "bij historie zie ik nu niet de thuisbatterij van
    // zoveel geladen en zoveel ontladen". Wat erin ging komt van je zon of van
    // het net, dus het staat naast die twee en telt nergens bij op.
    if (this.accuTegels_) {
      rows.push({ label: t("Batterij geladen"), value: energy(totals.accuIn ?? 0), tone: "var(--dac-good)" });
      rows.push({ label: t("Batterij ontladen"), value: energy(totals.accuUit ?? 0), tone: "var(--dac-good)" });
    }
    // Twee percentages, zoals het energiedashboard ze naast elkaar zet. Van
    // v0.116.0 tot v0.126.5 stond alleen Zelfvoorzienend er, omdat "Zelf
    // gebruikt" erop leek; de eigenaar op 16-10-2026: "ik wil zelf verbruikte
    // zonne-energie wel terug hebben weer." Vandaar "Zon" in de naam: dit is
    // het deel van je eigen zon dat je niet teruggaf (ook wat de batterij in
    // ging), Zelfvoorzienend het deel van je verbruik dat niet van het net kwam.
    if (totals.selfUse !== null && totals.selfUse !== undefined) {
      rows.push({ label: t("Zon zelf gebruikt"), value: percent(totals.selfUse), tone: "var(--dac-solar)" });
    }
    if (totals.selfSufficient !== null && totals.selfSufficient !== undefined) {
      rows.push({ label: t("Zelfvoorzienend"), value: percent(totals.selfSufficient), tone: "var(--dac-good)" });
    }

    this.$("#totals").replaceChildren(
      ...rows.map((row) => {
        const cell = document.createElement("div");
        cell.className = "total";
        cell.style.setProperty("--tone", row.tone);

        const label = document.createElement("span");
        label.className = "t-label";
        label.textContent = row.label;

        const value = document.createElement("span");
        value.className = "t-value";
        value.textContent = row.value.value;

        const unit = document.createElement("span");
        unit.className = "t-unit";
        unit.textContent = row.value.unit;

        value.append(unit);
        cell.append(label, value);
        return cell;
      })
    );
  }

  paintLegend_() {
    // De namen vertaald bij het tekenen; "Batterij" staat er letterlijk, want de proef
    // van de batterij in de grafiek (v0.126.2) zoekt `label: "Batterij"`.
    // Eigen zon alleen met een opwekteller, zoals in het rapport (`metZon`, v0.236.0).
    const entries = [
      ...(this.meters_().solar.length ? [{ tone: "var(--dac-solar)", label: nt("Eigen zon gebruikt") }] : []),
      ...(this.accuTegels_ ? [{ tone: "var(--dac-device-1)", label: "Batterij" }] : []),
      { tone: "var(--dac-grid-in)", label: nt("Van het net") },
      { tone: "var(--dac-grid-out)", label: nt("Naar het net") },
    ];

    this.$("#legend").replaceChildren(
      ...entries.map((entry) => {
        const item = document.createElement("span");
        const swatch = document.createElement("i");
        swatch.style.background = entry.tone;
        item.append(swatch, document.createTextNode(` ${t(entry.label)}`));
        return item;
      })
    );
  }

  /**
   * The same period in euros.
   *
   * Only the parts that can be worked out from what the customer filled in. The
   * big one is the sun they used themselves: every kilowatt-hour off their own
   * roof is one they did not have to buy, and it is worth far more than the
   * same kilowatt-hour exported, which is exactly what makes using it worth
   * anything at all.
   *
   * No tariff history is kept anywhere, so a dynamic contract is reckoned with
   * today's average and the screen says so. Guessing at what a kilowatt-hour
   * cost last February would put a precise-looking number on nothing.
   */
  /**
   * Bespaard voor in het rapport: de vakjes, de uitleg en een tabel per beurt.
   * Alleen als de beurten al opgehaald zijn en er iets in de periode valt;
   * anders komt het hoofdstuk niet in het rapport.
   */
  /**
   * Of "door te wachten" bij Sessies hoort (v0.149.0). Bij één prijs voor elk uur
   * levert wachten niets op, en een vakje dat altijd € 0,00 zegt laat hij weg. Wat
   * er in een eerdere periode met een dynamisch contract wel bespaard is blijft staan.
   */
  wachtenTelt_(totaal) {
    return !vlakkePrijs(this.settings_?.contract) || Math.abs(totaal?.wait_saved ?? 0) >= 0.005;
  }

  bespaardRapport_() {
    if (!Array.isArray(this.beurten_)) return null;
    const { items, totaal } = this.bespaard_();
    if (!items.length) return null;
    const kwh = (value) => {
      const { value: getal, unit } = energy(value);
      return `${getal} ${unit}`;
    };
    const wanneer = (b) => {
      const op = new Date(b.plugged_at);
      if (Number.isNaN(op.getTime())) return "";
      // 19-10 of 19/10, naar de taal, zoals in de lijst op het scherm.
      return `${datum(op, { day: "2-digit", month: "2-digit" })} ${String(op.getHours()).padStart(2, "0")}:${String(op.getMinutes()).padStart(2, "0")}`;
    };
    const w = woorden(items);
    const metAccu = totaal.battery_kwh >= 0.05;
    const wachten = this.wachtenTelt_(totaal);
    return {
      vakjes: [
        { label: t("Bespaard"), waarde: euro(totaal.saved) },
        { label: t("Door de zon"), waarde: euro(totaal.solar_saved) },
        ...(wachten ? [{ label: t("Door te wachten"), waarde: euro(totaal.wait_saved) }] : []),
        { label: t("Betaald"), waarde: euro(totaal.paid) },
        { label: t(w.hoeveel), waarde: kwh(totaal.kwh) },
        { label: t("Waarvan zon"), waarde: kwh(totaal.solar_kwh) },
        ...(metAccu ? [{ label: t("Uit je thuisbatterij"), waarde: kwh(totaal.battery_kwh) }] : []),
      ],
      uitleg:
        t(w.uitleg) +
        (totaal.onbekend
          ? ` ${tn(totaal.onbekend,
            "Eén sessie telt niet mee in het geld, omdat de prijs toen niet bekend was.",
            "{n} sessies tellen niet mee in het geld, omdat de prijs toen niet bekend was.")}`
          : ""),
      kop: [t(w.wanneer), t("Apparaat"), t(w.hoeveel), t("Zon"), ...(metAccu ? [t("Accu")] : []), t(w.vanaf), t("Betaald"), t("Bespaard"), t("Door zon")],
      rijen: items.map((b) => [
        wanneer(b),
        b.car ? `${b.name}, ${b.car}` : b.name,
        kwh(b.kwh),
        kwh(b.solar_kwh),
        ...(metAccu ? [kwh(Number(b.battery_kwh) || 0)] : []),
        b.ref_cost === null || b.ref_cost === undefined ? "" : euro(b.ref_cost),
        euro(b.paid),
        b.saved === null || b.saved === undefined ? "" : euro(b.saved),
        delen(b).zon === null ? "" : euro(delen(b).zon),
      ]),
      totaal: [
        t("Totaal"), "", kwh(totaal.kwh), kwh(totaal.solar_kwh), ...(metAccu ? [kwh(totaal.battery_kwh)] : []),
        euro(totaal.ref_cost), euro(totaal.paid), euro(totaal.saved), euro(totaal.solar_saved),
      ],
    };
  }

  /** De laadbeurten ophalen, één keer; daarna leeft de lijst mee met de periode. */
  async laadBeurten_() {
    if (this.beurten_ !== undefined || !this.hass_?.callWS) return;
    this.beurten_ = null;
    try {
      this.beurten_ = await this.hass_.callWS({ type: "domotiapp_coach/savings/list" });
    } catch (error) {
      console.warn("[COACH] kon de laadbeurten niet laden", error);
      this.beurten_ = [];
    }
    this.paint_();
  }

  /** De beurten van de gekozen periode en wat ze samen bespaarden. */
  bespaard_() {
    const start = this.periodeStart_();
    const end = periodEnd(this.period_, start);
    const items = beurtenIn(this.beurten_ ?? [], start, end);
    return { items, totaal: totalen(items), apparaten: perApparaat(items) };
  }

  /**
   * Sessies (heette Bespaard tot v0.116.0, Beurten tot v0.126.4): wat de coach
   * per sessie scheelde. De eigenaar op 16-10-2026: "maak daar Energie en Sessies van."
   *
   * De eigenaar op 13-10-2026: "Het moet niet zo zijn dat het gigantisch veel
   * wordt alle data dat mensen het niet meer snappen." Daarom drie tegels in
   * plaats van zeven, met de uitsplitsing eronder in kleine letters, en één lijst
   * met vijf kolommen in plaats van twee tabellen met acht. Wat zon, batterij en
   * het ijkpunt per beurt waren staat in het uitgebreide rapport.
   */
  paintSaved_() {
    const note = this.$("#saved-note");
    const tegels = this.$("#saved-totals");
    const lijst = this.$("#saved-list");
    tegels.replaceChildren();
    lijst.replaceChildren();

    if (this.beurten_ === undefined || this.beurten_ === null) {
      note.textContent = t("Bezig met ophalen…");
      return;
    }
    const { items, totaal } = this.bespaard_();
    if (!items.length) {
      note.textContent = this.beurten_.length
        ? t("Geen sessies in deze periode.")
        : t("Nog geen sessies. Vanaf de volgende sessie staat hier wat die kostte en bespaarde.");
      return;
    }

    const tegel = (label, value, tone, sub = "") => {
      const box = document.createElement("div");
      box.className = "total";
      if (tone) box.style.setProperty("--tone", tone);
      const l = document.createElement("span");
      l.className = "t-label";
      l.textContent = label;
      const v = document.createElement("span");
      v.className = "t-value";
      v.textContent = value;
      box.append(l, v);
      if (sub) {
        const o = document.createElement("span");
        o.className = "t-sub";
        o.textContent = sub;
        box.append(o);
      }
      return box;
    };
    const kwh = (value) => {
      const { value: getal, unit } = energy(value);
      return `${getal} ${unit}`;
    };
    // De woorden naar wat er in de lijst staat: een auto wordt ingeplugd en
    // geladen, een vaatwasser vrijgegeven en verbruikt. De eigenaar op 07-09-2026.
    const w = woorden(items);
    const metAccu = totaal.battery_kwh >= 0.05;
    // Wat er bespaard is, en daarvan wat de zon deed en wat het wachten op een
    // goedkoper moment (de eigenaar op 09-09-2026); waar de stroom vandaan kwam
    // (op 28-09-2026: "moet daar niet iets van de batterij bij?").
    tegels.append(
      tegel(t("Bespaard"), euro(totaal.saved), "var(--dac-solar)",
        this.wachtenTelt_(totaal)
          ? t("{zon} door zon, {wachten} door wachten", { zon: euro(totaal.solar_saved), wachten: euro(totaal.wait_saved) })
          : t("{zon} door zon", { zon: euro(totaal.solar_saved) })),
      tegel(t("Betaald"), euro(totaal.paid), "var(--dac-grid-in)"),
      tegel(t(w.hoeveel), kwh(totaal.kwh), "",
        metAccu
          ? t("{zon} zon, {accu} uit de batterij", { zon: kwh(totaal.solar_kwh), accu: kwh(totaal.battery_kwh) })
          : t("{zon} zon", { zon: kwh(totaal.solar_kwh) }))
    );

    // De eigenaar op 13-10-2026: "leg eens beurten uit dat snap ik niet."
    const zinnen = [t("Een sessie is één keer dat de coach een apparaat liet draaien, zoals de auto laden of de vaatwasser."), t(w.uitleg)];
    if (metAccu) zinnen.push(t("Stroom uit de batterij telt als netstroom, zodat niets dubbel telt."));
    if (totaal.onbekend) {
      zinnen.push(
        tn(totaal.onbekend, "Eén sessie telt niet mee: de prijs was niet bekend.", "{n} sessies tellen niet mee: de prijs was niet bekend.")
      );
    }
    if (totaal.lopend) zinnen.push(t("Een sessie die nog loopt telt mee tot nu."));
    note.textContent = zinnen.join(" ");

    const rij = (cellen, kop = false) => {
      const tr = document.createElement("tr");
      for (const cel of cellen) {
        const td = document.createElement(kop ? "th" : "td");
        td.textContent = cel;
        tr.append(td);
      }
      return tr;
    };
    const wanneer = (b) => {
      const op = new Date(b.plugged_at);
      if (Number.isNaN(op.getTime())) return "";
      // 19-10 of 19/10, naar de taal. Op een dag alleen de klok, behalve voor een
      // beurt die de dag ervoor ingeplugd werd (v0.193.0): die staat op de dag
      // dat hij laadde (`moment` in savings.js).
      const dag = datum(op, { day: "2-digit", month: "2-digit" });
      const klok = `${String(op.getHours()).padStart(2, "0")}:${String(op.getMinutes()).padStart(2, "0")}`;
      return this.period_ === "day" && op >= this.periodeStart_() ? klok : `${dag} ${klok}`;
    };
    lijst.append(rij([t(w.wanneer), t("Apparaat"), t(w.hoeveel), t("Betaald"), t("Bespaard")], true));
    for (const b of items) {
      const extra = opmerking(b);
      lijst.append(
        rij([
          wanneer(b),
          `${b.car ? `${b.name}, ${b.car}` : b.name}${extra ? ` (${extra})` : ""}`,
          kwh(b.kwh),
          euro(b.paid),
          b.saved === null || b.saved === undefined ? "" : euro(b.saved),
        ])
      );
    }
  }

  /**
   * Salderen per afrekenperiode en de schaal van de terugleverkosten (v0.135.0),
   * van de coach (`async_afrekening` in coach.py). Alleen met salderen aan en een
   * begindatum van de afrekenperiode; anders null, en rekent Historie met het
   * vinkje: elke teruggeleverde kWh gesaldeerd.
   */
  async laadAfrekening_(start, end) {
    const c = this.settings_?.contract;
    if (!c?.netting || !c?.billing_start || !this.hass_?.callWS) return null;
    const dag = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    try {
      return await this.hass_.callWS({ type: "domotiapp_coach/afrekening", van: dag(start), tot: dag(end) });
    } catch {
      // Een coach van voor v0.135.0 kent het commando niet.
      return null;
    }
  }

  /**
   * De som van In geld voor de getoonde periode, zoals het scherm en het rapport
   * hem allebei gebruiken. Zie geld.js.
   */
  geld_() {
    const rows = this.rowsShown_ ?? [];
    const contract = this.settings_?.contract;
    const rate = tariff(this.feed_, contract);
    if (!rows.length || rate.buy === null) return null;
    const prices = this.prices_ ?? new Map();
    const start = this.periodeStart_();
    const end = periodEnd(this.period_, start);
    // Bij Week, Maand en Jaar elk uur tegen zijn eigen prijs (v0.310.0, `laadUren_`).
    const uren = this.uurRijen_();
    const prijsLijst = uren ? (this.uurPrijzen_ ?? new Map()) : prices;
    const lengte = uren ? 3600000 : this.vakLengte_();
    const beurten = Array.isArray(this.beurten_) ? beurtenIn(this.beurten_, start, end) : [];
    const accu = accuVerdiend(this.settings_, start, end);
    const zonInAccu = accuZon(this.settings_, start, end);
    return {
      rate,
      start,
      end,
      prices,
      accuDagen: accu.dagen,
      metAccu: (this.settings_?.devices ?? []).some((d) => d.type === "thuisbatterij"),
      metCoach: (this.settings_?.devices ?? []).some((d) => d.controllable && d.type !== "thuisbatterij"),
      accuGestuurd: (this.settings_?.devices ?? []).some((d) => d.controllable && d.type === "thuisbatterij"),
      beurtenGeladen: Array.isArray(this.beurten_),
      ...balans({
        rijen: uren ?? rows,
        prijs: (when) => prijsOp(contract, rate, prijsLijst, when, this.ligging_(), lengte, aandeelOp(this.afrekening_, when)),
        gas: this.rows_?.gas ?? [],
        gasPrijzen: this.gasPrijzen_ ?? null,
        water: this.rows_?.water ?? [],
        contract,
        handelCoach: (this.settings_?.devices ?? []).some((d) => d.controllable && d.type === "thuisbatterij"),
        accu: accu.euro,
        accuVoorraad: accu.voorraad,
        accuZon: zonInAccu.euro,
        coach: totalen(beurten),
        vasteKosten: schaalKosten(this.afrekening_, start, end),
      }),
    };
  }

  /**
   * De delen van bespaard, in de volgorde en kleur van de balk. De namen blijven
   * Nederlands (`nt`), want het rapport neemt ze over; het scherm vertaalt ze, en
   * `kort` is het woord achter "door" bovenaan In geld.
   */
  geldDelen_(g) {
    const heeftZon = this.meters_().solar.length > 0;
    return [
      // De namen van de bewoner van een klantwoning op 22-10-2026: "direct verbruikte
      // zonnestroom, opgeslagen zonnestroom in je accu, bespaard door coach" (v0.147.0).
      heeftZon ? { naam: nt("Direct verbruikte zonnestroom"), kort: nt("directe zon"), waarde: g.delen.zon, tone: "var(--dac-solar)" } : null,
      g.metAccu ? { naam: nt("Opgeslagen zonnestroom, later verbruikt"), kort: nt("opgeslagen zon"), waarde: g.delen.accu, tone: "var(--dac-good)" } : null,
      // Met een batterij ook zonder ander apparaat: het handelen is van de coach (v0.147.0), maar
      // alleen als hij haar stuurt (v0.154.0). Anders deed de batterij het zelf, en staat het er
      // alleen als er iets was.
      g.metCoach || g.accuGestuurd ? { naam: nt("Door de coach"), kort: nt("de coach"), waarde: g.delen.coach, tone: "var(--dac-accent-hi)" } : null,
      g.metAccu && !g.accuGestuurd && Math.abs(g.delen.accuNet) >= 0.005
        ? { naam: nt("Goedkoop geladen, later verbruikt"), kort: nt("goedkoop laden"), waarde: g.delen.accuNet, tone: "var(--dac-device-1)" }
        : null,
    ].filter(Boolean);
  }

  paintMoney_() {
    const card = this.$("#money-card");
    const g = this.geld_();
    if (!g) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const vandaag = this.period_ === "day" && this.offset_ === 0;
    this.$("#money-title").textContent = vandaag
      ? t("Wat vandaag tot nu kostte en opleverde")
      : {
        day: t("Wat deze dag kostte en opleverde"),
        week: t("Wat deze week kostte en opleverde"),
        month: t("Wat deze maand kostte en opleverde"),
      }[this.period_] ?? t("Wat deze periode kostte en opleverde");

    // Twee getallen bovenaan.
    const kop = (label, waarde, uitleg, tone) => {
      const box = document.createElement("div");
      box.className = "geld-getal";
      box.style.setProperty("--tone", tone);
      const l = document.createElement("span");
      l.className = "t-label";
      l.textContent = label;
      const v = document.createElement("span");
      v.className = "geld-waarde";
      v.textContent = geldBedrag(waarde);
      const u = document.createElement("span");
      u.className = "geld-uitleg";
      u.textContent = uitleg;
      box.append(l, v, u);
      return box;
    };
    // Op het scherm in de taal van het paneel; geldDelen_ houdt de namen voor het rapport.
    const bespaardDelen = this.geldDelen_(g).map((d) => ({ ...d, naam: t(d.naam), kort: t(d.kort) }));
    const opbrengst = g.uitgegeven < 0;
    const kostenKop = t(this.kostenNaam_(opbrengst));
    const wat = [g.metGas ? t("gas") : null, g.metWater ? t("water") : null].filter(Boolean);
    const door = bespaardDelen.map((d) => d.kort);
    // "a en b", en bij meer "a, b en c".
    const opsomming = (lijst) => (lijst.length > 1 ? t("{a} en {b}", { a: lijst.slice(0, -1).join(", "), b: lijst.at(-1) }) : lijst[0]);
    const waaraan = wat.length ? t("stroom, {rest}", { rest: opsomming(wat) }) : t("stroom");
    // Twee losse sommen (v0.147.0): wat het kostte, en wat er bespaard werd. Tot dan
    // stond er een balk onder die ze optelde tot "zonder", en die las alsof ze bij
    // elkaar hoorden. De bewoner van een klantwoning op 22-10-2026: "Het zijn twee
    // opzichzelfstaande berekeningen." Levert teruglevering meer op dan de rest kost,
    // dan heet het opbrengst: een minteken voor een euroteken leest als een fout.
    const hero = [
      kop(
        kostenKop,
        Math.abs(g.uitgegeven),
        g.metTerug ? t("{wat}, min wat teruglevering opbracht", { wat: waaraan }) : waaraan,
        opbrengst ? "var(--dac-good)" : "var(--dac-grid-in)"
      ),
      kop(
        t("Bespaard"),
        g.bespaard,
        door.length ? t("door {wie}", { wie: opsomming(door) }) : "",
        "var(--dac-solar)"
      ),
    ];
    this.$("#money-hero").replaceChildren(...hero);

    // Twee kolommen: waar het geld heen ging, en waardoor er bespaard werd.
    const kolom = (kopTekst, regels) => {
      const box = document.createElement("div");
      box.className = "geld-kolom";
      const h = document.createElement("div");
      h.className = "t-label";
      h.textContent = kopTekst;
      box.append(h);
      for (const r of regels) {
        const rij = document.createElement("div");
        rij.className = "geld-regel";
        const bol = document.createElement("i");
        bol.style.setProperty("--tone", r.tone);
        const n = document.createElement("span");
        n.textContent = r.naam;
        const v = document.createElement("span");
        v.className = "geld-bedrag";
        v.textContent = r.tekst;
        rij.append(bol, n, v);
        box.append(rij);
      }
      return box;
    };
    const uit = [{ naam: t("Stroom van het net"), tekst: euro(g.stroom), tone: "var(--dac-grid-in)" }];
    if (g.metTerug) uit.push({ naam: t("Teruglevering"), tekst: `− ${euro(g.terug)}`, tone: "var(--dac-grid-out)" });
    if (g.metGas) uit.push({ naam: t("Gas"), tekst: euro(g.gas), tone: "var(--dac-warn)" });
    if (g.metWater) uit.push({ naam: t("Water"), tekst: euro(g.water), tone: "var(--dac-grid-in)" });
    const batterijRegel = this.voorraadRegel_(g);
    if (batterijRegel) uit.push({ ...batterijRegel, naam: t(batterijRegel.naam), tone: "var(--dac-ink-3)" });
    const bij = bespaardDelen.map((d) => ({ naam: d.naam, tekst: geldBedrag(d.waarde), tone: d.tone }));
    this.$("#money-parts").replaceChildren(
      kolom(kostenKop, uit),
      ...(bij.length ? [kolom(t("Bespaard"), bij)] : [])
    );

    this.$("#money-note").textContent = this.geldUitleg_(g);
  }

  /**
   * De naam van wat het kostte, per periode (v0.147.0). De bewoner van een klantwoning
   * op 22-10-2026: "kosten vandaag / de week / deze maand / dit jaar. Klinkt wat
   * informeler." Tot dan "Uitgegeven", of "Verdiend" als teruglevering meer opbracht, en
   * verdienen las als hetzelfde als besparen. Nederlands (`nt`), want het rapport neemt
   * hem over.
   */
  kostenNaam_(opbrengst) {
    const vandaag = this.period_ === "day" && this.offset_ === 0;
    const sleutel = vandaag ? "vandaag" : this.period_;
    return (opbrengst
      ? { vandaag: nt("Opbrengst vandaag"), day: nt("Opbrengst deze dag"), week: nt("Opbrengst deze week"),
          month: nt("Opbrengst deze maand"), year: nt("Opbrengst dit jaar") }
      : { vandaag: nt("Kosten vandaag"), day: nt("Kosten deze dag"), week: nt("Kosten deze week"),
          month: nt("Kosten deze maand"), year: nt("Kosten dit jaar") })[sleutel] ?? nt("Kosten");
  }

  /**
   * Wat er aan stroom in de thuisbatterij bij kwam of uit ging, als regel onder
   * Uitgegeven, of null. Laden is inkopen (v0.107.0): betaald, maar pas bij
   * Bespaard als ze ontlaadt.
   */
  voorraadRegel_(g) {
    if (!g.metAccu || Math.abs(g.voorraad) < 0.005) return null;
    // De naam blijft Nederlands voor het rapport; het scherm vertaalt hem (`paintMoney_`).
    return g.voorraad > 0
      ? { naam: nt("Waarvan nog in je batterij"), tekst: euro(g.voorraad) }
      : { naam: nt("En uit je batterij, eerder betaald"), tekst: euro(-g.voorraad) };
  }

  /** Hoe hard de getallen van In geld zijn, en waar ze vandaan komen. Ook voor het rapport. */
  /**
   * De uitleg onder In geld: per zin één ding, zo kort als het kan. De eigenaar
   * op 13-10-2026, na een alinea van zes zinnen waarin hij niet terugvond waarom
   * de batterij op € 0,00 stond: "ik wil alles zo duidelijk mogelijk hebben en
   * zo kort mogelijk." Met salderen staat erbij wat opslaan per kWh scheelt,
   * want dat is het antwoord op die vraag.
   */
  geldUitleg_(g) {
    const rate = g.rate;
    const perBucket = g.prices.size > 0;
    const vast = rate.basis === "je vaste tarief";
    const contract = this.settings_?.contract;
    const rijen = this.rowsShown_ ?? [];
    const zinnen = [t("Kosten is wat je betaalde. Bespaard is een aparte som: wat zon, batterij en coach scheelden tegenover inkopen op hetzelfde moment.")];
    // `rate.basis` is de Nederlandse tekst van `tariff` in data-source.js; de twee die
    // er naast het vaste tarief zijn hebben hier een eigen zin, zodat de taal klopt.
    const prijs = euro(rate.buy);
    zinnen.push(
      // Portugal (v0.147.1): de som rekent per tijdvak (`ptPrijsOp`), dus geen tarief van nu.
      contract?.country === "PT"
        ? t("Gerekend met de tijdvakken van je contract.")
        : vast
        ? t("Stroom kost {prijs} per kWh.", { prijs })
        : perBucket
          ? this.period_ === "day"
            ? t("Gerekend met de prijs van elk uur.")
            : this.period_ === "year"
              ? t("Gerekend met maandgemiddelden van de prijs, dus ongeveer.")
              : t("Gerekend met daggemiddelden van de prijs, dus ongeveer.")
          : rate.basis === "je tarief van nu"
            ? t("Gerekend met je tarief van nu, {prijs} per kWh.", { prijs })
            : rate.basis === "het gemiddelde tarief van vandaag"
              ? t("Gerekend met het gemiddelde tarief van vandaag, {prijs} per kWh.", { prijs })
              : t("Gerekend met {basis}, {prijs} per kWh.", { basis: rate.basis, prijs })
    );
    // Salderen per afrekenperiode (v0.135.0): hoeveel ervan wegstreept.
    const periode = (this.afrekening_?.perioden ?? []).find((p) => p.gesaldeerd !== null && p.gesaldeerd < 1);
    if (periode) {
      const dag = (iso) => datum(`${iso}T12:00:00`, { day: "numeric", month: "long", year: "numeric" });
      zinnen.push(t(
        "Van {van} tot {tot} lever je naar verwachting meer terug dan je afneemt: {procent}% van je teruglevering saldeert, de rest krijgt de vergoeding na saldering.",
        { van: dag(periode.van), tot: dag(periode.tot), procent: Math.round(periode.gesaldeerd * 100) }
      ));
    }
    // De maandbodem van de leverancier (v0.308.0, `maandBodem` in geld.js).
    if (g.maandBodem > 0.005) {
      zinnen.push(t("Teruglevering kwam over een hele maand onder nul uit. Je leverancier zet die maand op € 0, dus hier telt {bedrag} minder kosten.",
        { bedrag: euro(g.maandBodem) }));
    }
    if (g.vasteKosten > 0.005 && this.afrekening_?.schaal) {
      const s = this.afrekening_.schaal;
      zinnen.push(t(
        "Terugleverkosten in schalen: naar verwachting {kwh} kWh teruglevering, {jaar} per jaar, {periode} in deze periode.",
        { kwh: getal(Math.round(s.kwh), 0), jaar: euro(s.per_jaar), periode: euro(g.vasteKosten) }
      ));
    }
    if (rijen.some((r) => salderen(contract, r.start))) {
      const p = prijsOp(contract, rate, g.prices, g.start, null, 3600000, aandeelOp(this.afrekening_, g.start));
      const jaar = SALDEREN_TOT.slice(0, 4);
      zinnen.push(
        p.terug !== null && p.koop !== null
          ? t("Tot 1 januari {jaar} saldeer je: terugleveren levert {terug} per kWh op, dus zelf gebruiken of opslaan scheelt maar {verschil} per kWh.",
            { jaar, terug: euro(p.terug), verschil: euro(p.koop - p.terug) })
          : t("Tot 1 januari {jaar} saldeer je: zelf gebruiken of opslaan scheelt dan alleen de terugleverkosten.", { jaar })
      );
    }
    if (rijen.some((row) => contractAt(contract, row.start).period)) {
      zinnen.push(t("Dagen in een eerder contract rekenen met dat contract."));
    }
    if (g.metAccu) {
      zinnen.push(t("Opgeslagen zon: de prijs toen hij je huis in ging, min wat terugleveren had opgeleverd toen hij erin ging."));
    }
    if (g.metAccu && !g.accuGestuurd && Math.abs(g.delen.accuNet) >= 0.005) {
      zinnen.push(t("Goedkoop geladen: wat de batterij zelf van het net laadde en later gebruikte. Dat deed de batterij, niet de coach."));
    }
    if (g.metCoach || g.accuGestuurd) {
      zinnen.push(
        g.beurtenGeladen || !g.metCoach
          ? t("Coach: wachten op een goedkoper moment, en de batterij goedkoop laden om duur te gebruiken of te verkopen.")
          : t("Wat de coach bespaarde wordt nog opgehaald.")
      );
    }
    if (!g.metTerug) {
      zinnen.push(t("Wat terugleveren opbrengt ontbreekt: uit een all-in prijs is de marktprijs niet te halen."));
    }
    if (g.onbekend) zinnen.push(t("Van een deel van de periode is de prijs niet bekend; dat deel telt niet mee."));
    return zinnen.join(" ");
  }

  /**
   * Per apparaat (v0.121.0): gestapelde balken over dezelfde vakken als de
   * grafiek erboven, en een lijst met per apparaat zijn kWh en zijn deel van
   * wat het huis verbruikte. Aanwijzen zet de lijst op dat ene vak, zoals de
   * kop bij gas. Wat de apparaten samen niet verklaren staat onderaan als
   * "Rest van het huis", net als het niet-gemeten verbruik in Home Assistant.
   */
  paintApparaten_() {
    const card = this.$("#apparaten-card");
    if (!card) return;
    const vakken = this.buckets_();
    const tijden = vakken.map((row) => row.start.getTime());
    const einde = periodEnd(this.period_, this.periodeStart_()).getTime();
    const reeksen = apparaatReeksen(this.settings_?.devices, this.devices_, tijden, einde, this.uurKoopPrijs_());
    card.hidden = !tijden.length || !reeksen.length;
    if (card.hidden) return;

    // Het verbruik van het huis is er alleen met een opwekteller (`paintChart_`).
    const huis = this.meters_().solar.length > 0 || this.geenPanelen_() ? vakken.map((row) => row.used) : null;
    this.appReeksen_ = reeksen;
    this.appHuis_ = huis;
    this.appTijden_ = tijden;
    this.appPrijs_ = this.koopPrijs_();
    this.appPick_ = null;
    // Het gekozen apparaat blijft gekozen bij een andere periode, als het er dan ook is.
    if (this.appGekozen_ && !alleApparaten(reeksen).some((reeks) => reeks.id === this.appGekozen_)) this.appGekozen_ = null;
    this.$("#apparaten-titel").textContent = t("Wat je apparaten verbruikten");
    this.paintAppLijst_(null);

    const stage = this.$("#apparaten-stage");
    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect().width) || MIN_W);
    const H = W < 420 ? 160 : 200;
    const BOTTOM = H - BOTTOM_PAD;
    if (this.detailAan_() && this.tekenAppDetail_(stage, reeksen, W, H)) {
      this.laadVerloop_();
      return;
    }
    const som = tijden.map((_, i) => reeksen.reduce((totaal, reeks) => totaal + reeks.vakken[i], 0));
    const top = Math.max(...som, 0.001);
    const colW = Math.min(W / tijden.length, 64);
    const inset = (W - colW * tijden.length) / 2;
    const barW = Math.max(1.5, colW - (colW < 9 ? 1 : Math.min(8, colW * 0.22)));
    const schaal = (BOTTOM - 8) / (top * 1.05);
    // Twee pixels lucht tussen de stukken van een balk, zodat twee buren met
    // een kleur die op elkaar lijkt toch twee stukken blijven.
    const GAT = 2;

    const balken = tijden
      .map((_, i) => {
        const x = inset + i * colW + (colW - barW) / 2;
        let y = BOTTOM;
        const delen = reeksen.filter((reeks) => reeks.vakken[i] * schaal > 0.4);
        const stukken = delen.map((reeks, d) => {
          const h = reeks.vakken[i] * schaal;
          y -= h;
          const kleur = reeks.kleur === "rest" ? "var(--dac-app-rest)" : `var(--dac-app-${reeks.kleur})`;
          const zicht = h > GAT + 1 ? h - GAT : h;
          // Alleen de bovenste krijgt de ronde kop, de rest staat er recht op.
          return d === delen.length - 1
            ? `<path d="${block(x, barW, y, zicht, Math.min(4, barW / 2))}" fill="${kleur}"/>`
            : `<rect x="${x.toFixed(1)}" y="${(y + GAT).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0.5, zicht).toFixed(1)}" fill="${kleur}"/>`;
        });
        return stukken.length ? `<g class="b app">${stukken.join("")}</g>` : `<g class="b app"></g>`;
      })
      .join("");

    const every = Math.max(1, Math.ceil(tijden.length / Math.max(4, Math.floor(W / 46))));
    const ticks = vakken
      .map((row, index) =>
        index % every === 0
          ? `<text class="tick" x="${inset + index * colW + colW / 2}" y="${H - 6}" text-anchor="middle">${bucketLabel(this.period_, row.start)}</text>`
          : ""
      )
      .join("");
    const hits = tijden
      .map((_, index) => `<rect class="hit" data-index="${index}" x="${inset + index * colW}" y="0" width="${colW}" height="${BOTTOM}"/>`)
      .join("");

    stage.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Verbruik per apparaat")}">${balken}${ticks}${hits}</svg>`;

    const svg = stage.querySelector("svg");
    const at = (event) => {
      const box = svg.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      return Math.min(tijden.length - 1, Math.max(0, Math.floor((x - inset) / colW)));
    };
    const pick = (index) => {
      this.appPick_ = index;
      this.$("#apparaten-titel").textContent = t("Wat je apparaten verbruikten op {wanneer}", { wanneer: bucketTitle(this.period_, vakken[index].start) });
      this.paintAppLijst_(index);
      svg.querySelectorAll(".b").forEach((balk, i) => balk.classList.toggle("dim", i !== index));
    };
    svg.addEventListener("pointerdown", (event) => {
      this.appScrub_ = true;
      pick(at(event));
    });
    svg.addEventListener("pointermove", (event) => {
      if (this.appScrub_ || event.pointerType === "mouse") pick(at(event));
    });
    for (const done of ["pointerup", "pointercancel"]) {
      svg.addEventListener(done, () => {
        this.appScrub_ = false;
      });
    }
    svg.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") this.clearAppPick_();
    });

    this.laadVerloop_();
  }

  /**
   * De lijst onder de balken: per apparaat zijn kWh, wat het kostte en zijn deel van het huis,
   * van groot naar klein, over de hele periode of over één vak (`index`).
   * Een deel staat er alleen als de apparaten samen in het huis passen; een
   * schatting uit het vermogen kan te hoog uitvallen, en "112 %" kan niemand
   * plaatsen (dezelfde regel als in het rapport).
   *
   * Sinds v0.268.0 heeft elk apparaat een eigen regel, ook vanaf het zevende (dat in de balken
   * onder "Overige apparaten" valt), met de kosten erbij zoals het rapport ze rekent
   * (`vakKosten`). Tik op een regel voor het verloop van dat apparaat (`paintVerloop_`). Een
   * bewoner van een klantwoning op 13-12-2026 hield er een tweede app voor aan, "omdat ik daar
   * snel bepaalde pieken in gebruik kan zien, en kosten per apparaat inzichtelijk heb".
   */
  paintAppLijst_(index) {
    const reeksen = this.appReeksen_ ?? [];
    const apparaten = alleApparaten(reeksen);
    const waarde = (reeks) => (index === null ? reeks.totaal : reeks.vakken[index]);
    const huis = this.appHuis_ ? (index === null ? this.appHuis_.reduce((a, b) => a + b, 0) : this.appHuis_[index]) : null;
    const samen = apparaten.reduce((totaal, reeks) => totaal + waarde(reeks), 0);
    const deelKlopt = huis !== null && huis > 0 && samen <= huis * 1.02;
    const tijden = this.appTijden_ ?? [];
    const prijsVan = this.appPrijs_ ?? (() => null);
    const kosten = (reeks) => {
      const { euro: bedrag, compleet } = reeksKosten(reeks, tijden, prijsVan, index);
      return compleet ? bedrag : null;
    };

    const rijen = apparaten
      .filter((reeks) => waarde(reeks) >= 0.005)
      .sort((a, b) => waarde(b) - waarde(a))
      .map((reeks) => ({
        id: reeks.id,
        label: reeks.label,
        kleur: reeks.kleur === "rest" ? "var(--dac-app-rest)" : `var(--dac-app-${reeks.kleur})`,
        kwh: waarde(reeks),
        euro: kosten(reeks),
        exact: reeks.exact,
      }));
    const metKosten = rijen.some((rij) => rij.euro !== null);
    if (deelKlopt && huis - samen >= 0.05) {
      rijen.push({ label: t("Rest van het huis"), kleur: null, kwh: huis - samen, euro: null, exact: true, rest: true });
    }

    // Zonder deel geen lege kolom: op een smal scherm is dat ruimte voor de naam.
    const lijst = this.$("#apparaten-lijst");
    lijst.classList.toggle("zonder-deel", !deelKlopt);
    lijst.classList.toggle("zonder-kosten", !metKosten);
    lijst.replaceChildren(
      ...rijen.map((rij) => {
        const li = document.createElement("li");
        if (rij.rest) li.className = "rest";
        else {
          li.className = rij.id === this.appGekozen_ ? "app-kies gekozen" : "app-kies";
          li.dataset.id = rij.id;
          li.tabIndex = 0;
          li.setAttribute("role", "button");
          li.setAttribute("aria-expanded", String(rij.id === this.appGekozen_));
          li.addEventListener("click", () => this.kiesApparaat_(rij.id));
          li.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              this.kiesApparaat_(rij.id);
            }
          });
        }
        const vlak = document.createElement("i");
        if (rij.kleur) vlak.style.background = rij.kleur;
        const naam = document.createElement("span");
        naam.className = "app-naam";
        naam.textContent = rij.label;
        const kwh = document.createElement("span");
        kwh.className = "app-kwh";
        kwh.textContent = `${rij.exact ? "" : "≈ "}${getal(rij.kwh, rij.kwh < 10 ? 2 : 1)} kWh`;
        const prijs = document.createElement("span");
        prijs.className = "app-euro";
        prijs.textContent = rij.euro !== null ? euro(rij.euro) : "";
        const deel = document.createElement("span");
        deel.className = "app-deel";
        deel.textContent = deelKlopt ? `${Math.round((rij.kwh / huis) * 100)}%` : "";
        li.append(vlak, naam, kwh, prijs, deel);
        return li;
      })
    );

    const zinnen = [];
    if (!rijen.length) zinnen.push(t("In dit vak verbruikte geen van je apparaten iets."));
    if (rijen.some((rij) => !rij.exact)) zinnen.push(t("≈ is geschat uit het vermogen, voor een apparaat zonder energieteller."));
    if (huis !== null && !deelKlopt && samen > 0) {
      zinnen.push(t("Samen komen de schattingen boven wat het huis verbruikte, dus er staat geen deel bij."));
    }
    if (metKosten) {
      zinnen.push(vlakkePrijs(this.settings_?.contract)
        ? t("De kosten zijn tegen je tarief, ook voor wat uit je zon of je thuisbatterij kwam.")
        : t("De kosten zijn tegen de inkoopprijs van dat moment, ook voor wat uit je zon of je thuisbatterij kwam."));
    }
    if (rijen.some((rij) => !rij.rest)) zinnen.push(t("Tik op een apparaat voor zijn verloop."));
    this.$("#apparaten-note").textContent = zinnen.join(" ");
  }

  /** Een apparaat in de lijst aanwijzen of weer loslaten (v0.268.0). */
  kiesApparaat_(id) {
    this.appGekozen_ = this.appGekozen_ === id ? null : id;
    for (const li of this.$$("#apparaten-lijst li.app-kies")) {
      const aan = li.dataset.id === this.appGekozen_;
      li.classList.toggle("gekozen", aan);
      li.setAttribute("aria-expanded", String(aan));
    }
    this.laadVerloop_();
    if (this.appGekozen_) this.$("#app-verloop")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  /**
   * De kwartieren van het gekozen apparaat over deze periode (v0.268.0), uit de kwartieropslag:
   * het vermogen per kwartier met het laagste, het gemiddelde en de piek, zoals Per fase en het
   * verloop in het rapport. Eén keer per apparaat en periode.
   */
  async laadVerloop_() {
    const reeks = alleApparaten(this.appReeksen_).find((r) => r.id === this.appGekozen_);
    if (!reeks) {
      this.appVerloop_ = null;
      this.paintVerloop_();
      return;
    }
    const start = this.periodeStart_();
    const sleutel = `${reeks.id}|${reeks.entity}|${this.period_}|${start.getTime()}`;
    if (this.appVerloop_?.sleutel !== sleutel) {
      const run = (this.verloopRun_ = (this.verloopRun_ ?? 0) + 1);
      this.appVerloop_ = { sleutel, id: reeks.id, rijen: null };
      this.paintVerloop_();
      const gevonden = reeks.entity && this.hass_
        ? await quarters(this.hass_, [reeks.entity], start, periodEnd(this.period_, start))
        : new Map();
      if (run !== this.verloopRun_) return;
      this.appVerloop_ = { sleutel, id: reeks.id, rijen: gevonden.get(reeks.entity) ?? [] };
    }
    this.paintVerloop_();
  }

  /**
   * Het verloop van één apparaat (v0.268.0): zijn kWh, wat het kostte en zijn piek erboven, en
   * daaronder op een dag het vermogen per kwartier (het gemiddelde als lijn, de piek erboven
   * licht, de hoogste piek als stip), over een week of langer zijn kWh per vak. Zoals de app van
   * een energiemeter het per meter laat zien. Zonder bewaard vermogen (een apparaat met alleen
   * een energieteller) ook op een dag de kWh per uur.
   */
  paintVerloop_() {
    const vak = this.$("#app-verloop");
    if (!vak) return;
    const reeks = alleApparaten(this.appReeksen_).find((r) => r.id === this.appVerloop_?.id);
    vak.hidden = !reeks;
    if (!reeks) return;

    const tijden = this.appTijden_ ?? [];
    const { euro: bedrag, compleet } = reeksKosten(reeks, tijden, this.appPrijs_ ?? (() => null));
    const rijen = this.appVerloop_.rijen;
    const vat = rijen ? samenvatting(rijen) : null;
    const cijfers = [`${reeks.exact ? "" : "≈ "}${getal(reeks.totaal, reeks.totaal < 10 ? 2 : 1)} kWh`];
    if (compleet) cijfers.push(euro(bedrag));
    if (vat && vat.piek > 0) {
      cijfers.push(this.period_ === "day"
        ? t("piek {piek} om {wanneer}", { piek: watt(vat.piek), wanneer: piekMoment(this.period_, vat.piekOp) })
        : t("piek {piek} op {wanneer}", { piek: watt(vat.piek), wanneer: piekMoment(this.period_, vat.piekOp) }));
    }
    this.$("#app-verloop-naam").textContent = reeks.label;
    this.$("#app-verloop-cijfers").textContent = cijfers.join(" · ");
    this.$("#app-verloop-waarde").textContent = "";

    const stage = this.$("#app-verloop-stage");
    const kleur = reeks.kleur === "rest" ? "var(--dac-ink-2)" : `var(--dac-app-${reeks.kleur})`;
    if (rijen === null) {
      stage.innerHTML = "";
      this.$("#app-verloop-note").textContent = t("Even geduld, het verloop wordt opgehaald.");
      return;
    }
    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect?.().width ?? 0) || MIN_W);
    const H = W < 420 ? 140 : 170;
    const BOTTOM = H - BOTTOM_PAD;
    // Gedetailleerd: per vijf minuten als de recorder die nog heeft (v0.273.0).
    const vijf = this.detailAan_() && this.detailKlaar_() && reeks.entity ? this.detail_.vijf?.get(reeks.entity) ?? [] : [];
    const kwartieren = vijf.length ? vijf : this.period_ === "day" ? vakken(rijen, KORRELS.quarter) : [];

    if (kwartieren.length) {
      this.verloopLijn_(stage, kwartieren, kleur, W, H, BOTTOM);
      this.$("#app-verloop-note").textContent = vijf.length
        ? t("De lijn is het gemiddelde vermogen per vijf minuten, de lichte lijn erboven de piek in die vijf minuten.")
        : t("De lijn is het gemiddelde vermogen per kwartier, de lichte lijn erboven de piek in dat kwartier.");
      return;
    }
    this.verloopBalken_(stage, reeks, tijden, kleur, W, H, BOTTOM);
    const zinnen = [this.period_ === "day"
      ? t("Van dit apparaat is geen vermogen bewaard, dus dit is zijn verbruik per uur.")
      : this.period_ === "year" ? t("Zijn verbruik per maand.") : t("Zijn verbruik per dag.")];
    this.$("#app-verloop-note").textContent = zinnen.join(" ");
  }

  /** Op een dag: het vermogen per kwartier, met de piek licht erboven en de hoogste als stip. */
  verloopLijn_(stage, kwartieren, kleur, W, H, BOTTOM) {
    // Op het echte moment, zodat een dag van 23 of 25 uur (zomer- en wintertijd) klopt.
    const dag = this.periodeStart_();
    const begin = vanHuis(dag).getTime();
    const lengte = vanHuis(periodEnd(this.period_, dag)).getTime() - begin;
    const op = (moment) => 4 + Math.min(1, Math.max(0, (moment - begin) / lengte)) * (W - 8);
    const x = (vak) => op(vak.utc ? vak.utc.getTime() : vanHuis(vak.start).getTime());
    const hoogste = Math.max(1, ...kwartieren.map((vak) => vak.piek));
    const y = (w) => BOTTOM - (Math.max(0, w) / (hoogste * 1.1)) * (BOTTOM - TOP);
    const pad = (veld) => {
      let d = "";
      let vorige = null;
      for (const vak of kwartieren) {
        // Een gat van meer dan een kwartier (de sensor zweeg) wordt geen schuine lijn.
        const sprong = vorige === null || (vak.utc ?? vak.start) - (vorige.utc ?? vorige.start) > 16 * 60000;
        d += `${sprong ? "M" : "L"}${x(vak).toFixed(1)} ${y(vak[veld]).toFixed(1)} `;
        vorige = vak;
      }
      return d.trim();
    };
    const top = kwartieren.reduce((a, b) => (b.piek > a.piek ? b : a));
    const uren = [0, 6, 12, 18].map((uur) => {
      const px = op(vanHuis(new Date(dag.getFullYear(), dag.getMonth(), dag.getDate(), uur)).getTime());
      return `<text class="tick" x="${px.toFixed(1)}" y="${H - 6}" text-anchor="${uur ? "middle" : "start"}">${String(uur).padStart(2, "0")}:00</text>`;
    }).join("");
    stage.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Vermogen per kwartier")}">`
      + `<line class="verloop-as" x1="0" x2="${W}" y1="${BOTTOM}" y2="${BOTTOM}"/>`
      + `<path class="verloop-piek" d="${pad("piek")}" stroke="${kleur}"/>`
      + `<path class="verloop-lijn" d="${pad("gemiddeld")}" stroke="${kleur}"/>`
      + `<circle class="verloop-top" cx="${x(top).toFixed(1)}" cy="${y(top.piek).toFixed(1)}" r="3.5" fill="${kleur}"/>`
      + `<text class="tick" x="${Math.min(W - 4, Math.max(4, x(top))).toFixed(1)}" y="${Math.max(10, y(top.piek) - 7).toFixed(1)}" text-anchor="${x(top) > W * 0.8 ? "end" : x(top) < W * 0.2 ? "start" : "middle"}">${watt(top.piek)}</text>`
      + `${uren}<line class="fase-cursor" id="verloop-cursor" x1="0" x2="0" y1="${TOP}" y2="${BOTTOM}" hidden/></svg>`;

    const svg = stage.querySelector("svg");
    const pick = (event) => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * W;
      const vak = kwartieren.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
      const cursor = svg.querySelector("#verloop-cursor");
      cursor.setAttribute("x1", x(vak).toFixed(1));
      cursor.setAttribute("x2", x(vak).toFixed(1));
      cursor.removeAttribute("hidden");
      this.$("#app-verloop-waarde").textContent = t("{wanneer}: gemiddeld {gem}, piek {piek}", {
        wanneer: tijd(vak.start, { hour: "2-digit", minute: "2-digit" }),
        gem: watt(vak.gemiddeld),
        piek: watt(vak.piek),
      });
    };
    this.verloopAanwijzen_(svg, pick);
  }

  /** Over een week of langer, of zonder bewaard vermogen: de kWh per vak van de grafiek. */
  verloopBalken_(stage, reeks, tijden, kleur, W, H, BOTTOM) {
    const top = Math.max(0.001, ...reeks.vakken);
    const colW = Math.min(W / Math.max(1, tijden.length), 64);
    const inset = (W - colW * tijden.length) / 2;
    const barW = Math.max(1.5, colW - (colW < 9 ? 1 : Math.min(8, colW * 0.22)));
    const schaal = (BOTTOM - 8) / (top * 1.05);
    const balken = reeks.vakken
      .map((kwh, i) => {
        const h = kwh * schaal;
        if (h < 0.4) return "";
        return `<path d="${block(inset + i * colW + (colW - barW) / 2, barW, BOTTOM - h, h, Math.min(4, barW / 2))}" fill="${kleur}"/>`;
      })
      .join("");
    const every = Math.max(1, Math.ceil(tijden.length / Math.max(4, Math.floor(W / 46))));
    const ticks = tijden
      .map((tijdstip, i) => (i % every === 0
        ? `<text class="tick" x="${inset + i * colW + colW / 2}" y="${H - 6}" text-anchor="middle">${bucketLabel(this.period_, new Date(tijdstip))}</text>`
        : ""))
      .join("");
    stage.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t("Verbruik per apparaat")}">`
      + `<line class="verloop-as" x1="0" x2="${W}" y1="${BOTTOM}" y2="${BOTTOM}"/>${balken}${ticks}</svg>`;
    const svg = stage.querySelector("svg");
    const pick = (event) => {
      const box = svg.getBoundingClientRect();
      const px = ((event.clientX - box.left) / box.width) * W;
      const i = Math.min(tijden.length - 1, Math.max(0, Math.floor((px - inset) / colW)));
      const kwh = reeks.vakken[i];
      const { euro: bedrag, compleet } = reeksKosten(reeks, tijden, this.appPrijs_ ?? (() => null), i);
      const delen = [`${getal(kwh, kwh < 10 ? 2 : 1)} kWh`];
      if (compleet && kwh > 0) delen.push(euro(bedrag));
      this.$("#app-verloop-waarde").textContent = `${bucketTitle(this.period_, new Date(tijden[i]))}: ${delen.join(", ")}`;
    };
    this.verloopAanwijzen_(svg, pick);
  }

  /** Aanwijzen in het verloop: met de vinger slepen, of met de muis eroverheen. */
  verloopAanwijzen_(svg, pick) {
    if (!svg?.addEventListener) return;
    svg.addEventListener("pointerdown", (event) => {
      this.verloopScrub_ = true;
      pick(event);
    });
    svg.addEventListener("pointermove", (event) => {
      if (this.verloopScrub_ || event.pointerType === "mouse") pick(event);
    });
    for (const done of ["pointerup", "pointercancel"]) svg.addEventListener(done, () => { this.verloopScrub_ = false; });
  }

  clearAppPick_() {
    // Alleen als er een vak aangewezen stond: de lijst opnieuw tekenen midden in een tik op een
    // regel zou die tik laten verdwijnen (v0.268.0).
    if (!this.appReeksen_ || this.$("#apparaten-card")?.hidden || this.appPick_ === null || this.appPick_ === undefined) return;
    this.appPick_ = null;
    this.$("#apparaten-titel").textContent = t("Wat je apparaten verbruikten");
    this.paintAppLijst_(null);
    for (const balk of this.$$("#apparaten-stage .b")) balk.classList.remove("dim");
    this.$("#apparaten-stage .d-cursor")?.setAttribute("hidden", "");
  }

  paintGas_() {
    this.paintVolume_("gas", t("Gasverbruik per periode"));
  }

  /**
   * De grafiek van een m³-meter: gas, en sinds v0.81.0 ook water. Dezelfde
   * tekening, dezelfde schaal en hetzelfde aanwijzen, elk op zijn eigen kaart.
   */
  paintVolume_(soort, titel) {
    const rows = this.rows_?.[soort] ?? [];
    const card = this.$(`#${soort}-card`);
    if (!card) return;
    card.hidden = !rows.length;
    if (!rows.length) return;

    const total = rows.reduce((sum, row) => sum + row.value, 0);
    this.$(`#${soort}-total`).textContent = t("{hoeveel} verbruikt", { hoeveel: volume(soort, total) });
    (this.volumeWhole_ ??= {})[soort] = t("{hoeveel} verbruikt", { hoeveel: volume(soort, total) });
    const notitie = this.$(`#${soort}-note`);
    if (notitie) notitie.textContent = "";
    if (this.detailAan_() && this.tekenVolumeDetail_(soort, titel)) return;
    // Van een dag van voor de coach de blokjes bewaarde: per uur, en dat gezegd (v0.273.0).
    if (notitie && this.detailAan_() && this.detailKlaar_()) {
      notitie.textContent = t("Per vijf minuten is er van deze dag niets bewaard, dus per uur.");
    }

    const gasStage = this.$(`#${soort}-stage`);
    const W = Math.max(MIN_W, Math.round(gasStage.getBoundingClientRect().width) || MIN_W);
    // Ruimte onderaan voor de tijdschaal. Die stond er eerst niet, waardoor je
    // wel zag dat er een piek was maar niet wanneer, en dat is bij gas nu juist
    // de vraag: stookte ik 's ochtends of 's avonds. De stroomgrafiek erboven
    // heeft die schaal wel, dus zonder deze staan er twee grafieken onder
    // elkaar waarvan de x-as verschillend leest.
    const BOTTOM = 90;
    const H = BOTTOM + BOTTOM_PAD;
    const top = Math.max(...rows.map((row) => row.value), 0.001);
    const colW = Math.min(W / rows.length, 64);
    const inset = (W - colW * rows.length) / 2;
    const barW = Math.max(1.5, colW - (colW < 9 ? 1 : Math.min(8, colW * 0.22)));

    const bars = rows
      .map((row, index) => {
        const height = (row.value / (top * 1.05)) * (BOTTOM - 8);
        if (height <= 0.4) return "";
        const x = inset + index * colW + (colW - barW) / 2;
        return `<path class="b gas" data-index="${index}" d="${block(x, barW, BOTTOM - height, height, Math.min(4, barW / 2))}"/>`;
      })
      .join("");

    // Dezelfde overslagregel als bij stroom, zodat de bijschriften van de twee
    // grafieken op precies dezelfde momenten staan en je ze kunt vergelijken.
    const every = Math.max(1, Math.ceil(rows.length / Math.max(4, Math.floor(W / 46))));
    const ticks = rows
      .map((row, index) =>
        index % every === 0
          ? `<text class="tick" x="${inset + index * colW + colW / 2}" y="${H - 6}" text-anchor="middle">${bucketLabel(
              this.period_,
              row.start
            )}</text>`
          : ""
      )
      .join("");

    const hits = rows
      .map(
        (row, index) =>
          `<rect class="hit" data-index="${index}" x="${inset + index * colW}" y="0"
                 width="${colW}" height="${BOTTOM}"/>`
      )
      .join("");

    gasStage.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${titel}">${bars}${ticks}${hits}</svg>
    `;

    // Net als de stroomgrafiek: aanwijzen zet de kop erboven op die ene balk.
    const svg = gasStage.querySelector("svg");
    const heel = t("{hoeveel} verbruikt", { hoeveel: volume(soort, total) });
    const at = (event) => {
      const box = svg.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * W;
      return Math.min(rows.length - 1, Math.max(0, Math.floor((x - inset) / colW)));
    };
    const pick = (index) => {
      const row = rows[index];
      if (!row) return;
      this.$(`#${soort}-total`).textContent = t("{hoeveel} op {wanneer}", { hoeveel: volume(soort, row.value), wanneer: bucketTitle(this.period_, row.start) });
      for (const bar of svg.querySelectorAll(".b")) bar.classList.add("dim");
      // Op de plek, niet op de volgorde: een uur zonder verbruik krijgt geen balk, en dan was de n-de balk een latere
      // dan de n-de periode. Bij water, met veel uren zonder, lichtte zo een balk rechts van de muis op (v0.256.0).
      svg.querySelector(`.b[data-index="${index}"]`)?.classList.remove("dim");
    };

    svg.addEventListener("pointerdown", (event) => {
      this.gasScrub_ = true;
      pick(at(event));
    });
    svg.addEventListener("pointermove", (event) => {
      if (this.gasScrub_ || event.pointerType === "mouse") pick(at(event));
    });
    for (const done of ["pointerup", "pointercancel"]) {
      svg.addEventListener(done, () => {
        this.gasScrub_ = false;
      });
    }
    (this.volumeWhole_ ??= {})[soort] = heel;
    svg.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      this.clearGasPick_();
    });
  }

  clearGasPick_() {
    for (const soort of ["gas", "water"]) {
      const heel = this.volumeWhole_?.[soort];
      const kop = this.$(`#${soort}-total`);
      if (heel && kop) kop.textContent = heel;
      for (const bar of this.$$(`#${soort}-stage .b`)) bar.classList.remove("dim");
      this.$(`#${soort}-stage .d-cursor`)?.setAttribute("hidden", "");
    }
  }

  // --- Gedetailleerd (v0.273.0) -------------------------------------------

  /** Of de grafieken van deze dag per vijf minuten getekend worden. */
  detailAan_() {
    return this.period_ === "day" && this.weergave_ === "detail";
  }

  /** De vermogenssensoren die Gedetailleerd tekent: het net, de zon en elk apparaat. */
  detailVermogens_() {
    const bronnen = this.settings_?.sources ?? {};
    return [
      bronnen.grid_signed,
      bronnen.grid_import,
      bronnen.grid_export,
      bronnen.solar,
      ...(Array.isArray(bronnen.solar_extra) ? bronnen.solar_extra : []),
      ...(this.settings_?.devices ?? []).filter((device) => device?.type !== "thuisbatterij").map((device) => device?.entity),
    ].filter(Boolean);
  }

  /**
   * De gegevens voor Gedetailleerd: het vermogen per vijf minuten uit de recorder (tien dagen),
   * de kwartieren uit de eigen opslag voor wat ouder is, en de blokjes van gas en water.
   * Vandaag na vijf minuten opnieuw, want die groeit nog.
   */
  async laadDetail_() {
    if (!this.detailAan_() || !this.hass_) return;
    const start = this.periodeStart_();
    const einde = periodEnd(this.period_, start);
    const vermogens = [...new Set(this.detailVermogens_())];
    const roles = this.meters_();
    const tellers = [...roles.gas, ...roles.water];
    const sleutel = `${start.getTime()}|${vermogens.join(",")}|${tellers.join(",")}`;
    if (this.detail_?.sleutel === sleutel && (this.offset_ !== 0 || Date.now() - this.detail_.gehaald < 5 * 60000)) return;
    const run = (this.detailRun_ = (this.detailRun_ ?? 0) + 1);
    const [vijf, kwart, blok] = await Promise.all([
      vijfMinuten(this.hass_, vermogens, start, einde),
      quarters(this.hass_, vermogens, start, einde),
      blokjes(this.hass_, tellers, start, einde),
    ]);
    if (run !== this.detailRun_) return;
    this.detail_ = { sleutel, vijf, kwart, blok, gehaald: Date.now() };
    this.paintDetailKaarten_();
  }

  /** De kaarten met een grafiek per uur opnieuw, na een andere keuze of als de gegevens er zijn. */
  paintDetailKaarten_() {
    if (!this.rendered_) return;
    this.paintPeriod_();
    if (!this.rows_ || this.onderwerp_ === "bespaard") return;
    this.paintChart_();
    this.paintApparaten_();
    this.paintGas_();
    this.paintVolume_("water", t("Waterverbruik per periode"));
    if (this.indelen_) this.paintKaartBalken_();
  }

  /** Of de gegevens voor Gedetailleerd van de dag in beeld zijn. */
  detailKlaar_() {
    return Boolean(this.detail_) && this.detail_.sleutel.startsWith(`${this.periodeStart_().getTime()}|`);
  }

  /** Het fijnste van één sensor: vijf minuten, anders kwartieren. */
  reeksVan_(entity) {
    return fijnste(this.detail_?.vijf, this.detail_?.kwart, entity);
  }

  /** De as van de dag: het echte begin en einde, de uren eronder en nu (alleen vandaag). */
  detailDag_(W) {
    const dag = this.periodeStart_();
    const begin = vanHuis(dag).getTime();
    const eind = vanHuis(periodEnd(this.period_, dag)).getTime();
    const elk = W < 420 ? 6 : 3;
    const uren = [];
    for (let uur = 0; uur < 24; uur += elk) {
      uren.push({
        ms: vanHuis(new Date(dag.getFullYear(), dag.getMonth(), dag.getDate(), uur)).getTime(),
        label: `${String(uur).padStart(2, "0")}:00`,
      });
    }
    uren.push({ ms: eind, label: "24:00" });
    return { begin, eind, uren, nu: this.offset_ === 0 ? Date.now() : null };
  }

  /** Aanwijzen in een gedetailleerde grafiek: slepen met de vinger, of de muis eroverheen. */
  detailAanwijzen_(svg, W, moment, pick, los) {
    if (!svg?.addEventListener) return;
    let scrub = false;
    const op = (event) => {
      const box = svg.getBoundingClientRect();
      return moment(((event.clientX - box.left) / box.width) * W);
    };
    svg.addEventListener("pointerdown", (event) => {
      scrub = true;
      pick(op(event));
    });
    svg.addEventListener("pointermove", (event) => {
      if (scrub || event.pointerType === "mouse") pick(op(event));
    });
    for (const done of ["pointerup", "pointercancel"]) svg.addEventListener(done, () => { scrub = false; });
    svg.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") los();
    });
  }

  /** De streep op het aangewezen blok. */
  detailCursor_(svg, px) {
    const cursor = svg?.querySelector(".d-cursor");
    if (!cursor) return;
    cursor.setAttribute("x1", px.toFixed(1));
    cursor.setAttribute("x2", px.toFixed(1));
    cursor.removeAttribute("hidden");
  }

  /**
   * Energie gedetailleerd: het net in watt over de hele dag, afname boven de lijn en
   * teruglevering eronder, het gemiddelde als vlak met de piek licht erboven, de zon als lijn,
   * en een rustige lijn op het gewone verbruik van die dag (de mediaan). De tegels erboven
   * blijven de dag. Zonder vermogen van het net (alleen tellers) blijft het per uur.
   */
  tekenEnergieDetail_(stage) {
    if (!this.detailKlaar_()) return false;
    const bronnen = this.settings_?.sources ?? {};
    const net = netPunten(bronnen, (entity) => this.reeksVan_(entity));
    if (!net.afname.length && !net.terug.length) return false;
    const zonLagen = [bronnen.solar, ...(Array.isArray(bronnen.solar_extra) ? bronnen.solar_extra : [])]
      .filter(Boolean)
      .map((entity) => {
        const reeks = this.reeksVan_(entity);
        return vermogenPunten(reeks.rijen, reeks.stap);
      });
    const zon = optellen(zonLagen);
    const metZon = zon.some((p) => p.v > 0);
    const terug = net.terug.some((p) => p.v > 0 || p.piek > 0);
    const gewoon = mediaan(net.afname);

    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect().width) || MIN_W);
    const H = W < 420 ? 200 : 260;
    const { svg: tekening, x, moment } = tekenDetail({
      W,
      H,
      ...this.detailDag_(W),
      boven: [
        { punten: net.afname, kleur: "var(--dac-grid-in)", soort: "vlak", piek: true },
        ...(metZon ? [{ punten: zon, kleur: "var(--dac-solar)", soort: "lijn" }] : []),
      ],
      onder: terug ? [{ punten: net.terug, kleur: "var(--dac-grid-out)", soort: "vlak", piek: true }] : [],
      eenheid: schaalWatt,
      gewoon,
      label: t("Het net door de dag"),
    });
    stage.innerHTML = tekening;

    const entries = [
      { tone: "var(--dac-grid-in)", label: t("Van het net") },
      ...(terug ? [{ tone: "var(--dac-grid-out)", label: t("Naar het net") }] : []),
      ...(metZon ? [{ tone: "var(--dac-solar)", label: t("Zon") }] : []),
      ...(Number.isFinite(gewoon) && gewoon > 0 ? [{ streep: true, label: t("Gewoon verbruik {w}", { w: watt(gewoon) }) }] : []),
    ];
    this.$("#legend").replaceChildren(
      ...entries.map((entry) => {
        const item = document.createElement("span");
        const swatch = document.createElement("i");
        if (entry.streep) swatch.className = "fase-streep";
        else swatch.style.background = entry.tone;
        item.append(swatch, document.createTextNode(` ${entry.label}`));
        return item;
      })
    );
    const note = this.$("#note");
    const zin = net.stap === 5
      ? t("Per vijf minuten. Het vlak is het gemiddelde, de lichte lijn erboven de piek, de stippellijn het gewone verbruik van deze dag.")
      : t("Per kwartier, want per vijf minuten bewaart Home Assistant tien dagen. Het vlak is het gemiddelde, de lichte lijn erboven de piek.");
    note.textContent = [note.textContent, zin].filter(Boolean).join(" ");

    const svg = stage.querySelector("svg");
    this.detailAanwijzen_(svg, W, moment, (ms) => {
      const af = bijTijd(net.afname, ms);
      const op = bijTijd(net.terug, ms);
      const z = metZon ? bijTijd(zon, ms) : null;
      const p = af ?? op ?? z;
      if (!p) return;
      const delen = [];
      if (af) delen.push(t("van het net {gem}, piek {piek}", { gem: watt(af.v), piek: watt(af.piek) }));
      if (op && (op.v > 0 || op.piek > 0)) delen.push(t("naar het net {gem}", { gem: watt(op.v) }));
      if (z && z.v >= 1) delen.push(t("zon {gem}", { gem: watt(z.v) }));
      this.$("#totals-title").textContent = `${klok(p.t)}: ${delen.join(", ")}`;
      this.detailCursor_(svg, x(p.t + p.duur / 2));
    }, () => this.clearPick_());
    return true;
  }

  /**
   * Per apparaat gedetailleerd: het vermogen van elk apparaat gestapeld, in de kleuren van de
   * balken, over de hele dag. Een apparaat zonder bewaard vermogen (alleen een energieteller)
   * staat er niet in; zijn kWh staan in de lijst eronder.
   */
  tekenAppDetail_(stage, reeksen, W, H) {
    if (!this.detailKlaar_()) return false;
    const puntenVan = (reeks) => {
      if (!reeks.entity) return [];
      const gevonden = this.reeksVan_(reeks.entity);
      return vermogenPunten(gevonden.rijen, gevonden.stap);
    };
    const lagen = reeksen
      .map((reeks) => ({ reeks, punten: reeks.leden ? optellen(reeks.leden.map(puntenVan)) : puntenVan(reeks) }))
      .filter((laag) => laag.punten.length);
    if (!lagen.length) return false;
    const gestapeld = stapelLagen(lagen);
    const kleur = (reeks) => (reeks.kleur === "rest" ? "var(--dac-app-rest)" : `var(--dac-app-${reeks.kleur})`);
    const { svg: tekening, x, moment } = tekenDetail({
      W,
      H,
      ...this.detailDag_(W),
      boven: lagen.map((laag, i) => ({ punten: gestapeld[i], kleur: kleur(laag.reeks), soort: "vlak" })),
      eenheid: schaalWatt,
      label: t("Vermogen per apparaat"),
    });
    stage.innerHTML = tekening;
    const svg = stage.querySelector("svg");
    this.detailAanwijzen_(svg, W, moment, (ms) => {
      const nu = lagen
        .map((laag) => ({ laag, p: bijTijd(laag.punten, ms) }))
        .filter((rij) => rij.p);
      if (!nu.length) return;
      const p = nu[0].p;
      const wat = nu
        .filter((rij) => rij.p.v >= 1)
        .sort((a, b) => b.p.v - a.p.v)
        .slice(0, 3)
        .map((rij) => `${rij.laag.reeks.label} ${watt(rij.p.v)}`);
      this.appPick_ = "detail";
      this.$("#apparaten-titel").textContent = wat.length
        ? `${klok(p.t)}: ${wat.join(", ")}`
        : t("{wanneer}: niets gemeten", { wanneer: klok(p.t) });
      this.detailCursor_(svg, x(p.t + p.duur / 2));
    }, () => this.clearAppPick_());
    return true;
  }

  /**
   * Gas of water gedetailleerd: wat de meter per vijf minuten deed, als treden, over de hele
   * dag. Zo zie je wanneer de ketel brandde en hoe lang, of waar er getapt werd.
   */
  tekenVolumeDetail_(soort, titel) {
    if (!this.detailKlaar_()) return false;
    const entity = this.meters_()[soort]?.[0];
    const rijen = this.detail_?.blok?.get(entity) ?? [];
    if (!rijen.length) return false;
    const water = soort === "water";
    const punten = blokPunten(rijen, water ? 1000 : 1);
    // Op de schaal ronde getallen, bij aanwijzen de waarde zoals de meter hem gaf.
    const eenheid = (v) => (water ? `${aantal(v, v % 1 ? 1 : 0)} L` : `${aantal(v, 3)} m³`);
    const schaal = (v) => (water ? `${aantal(v, Number.isInteger(Math.round(v * 1000) / 1000) ? 0 : 1)} L` : `${aantal(v, v < 0.1 ? 2 : 1)} m³`);
    const stage = this.$(`#${soort}-stage`);
    const W = Math.max(MIN_W, Math.round(stage.getBoundingClientRect().width) || MIN_W);
    const H = W < 420 ? 130 : 150;
    const { svg: tekening, x, moment } = tekenDetail({
      W,
      H,
      ...this.detailDag_(W),
      boven: [{ punten, kleur: "var(--dac-warn)", soort: "trap" }],
      eenheid: schaal,
      label: titel,
    });
    stage.innerHTML = tekening;
    this.$(`#${soort}-note`).textContent = water
      ? t("Per vijf minuten: elke trede is wat er in die vijf minuten door de watermeter ging.")
      : t("Per vijf minuten: elke trede is wat er in die vijf minuten door de gasmeter ging.");
    const svg = stage.querySelector("svg");
    this.detailAanwijzen_(svg, W, moment, (ms) => {
      const p = bijTijd(punten, ms);
      if (!p) return;
      this.$(`#${soort}-total`).textContent = t("{hoeveel} om {wanneer}", { hoeveel: eenheid(p.v), wanneer: klok(p.t) });
      this.detailCursor_(svg, x(p.t + p.duur / 2));
    }, () => this.clearGasPick_());
    return true;
  }

  // --- Indelen (v0.273.0) -------------------------------------------------

  /** De kaarten in de gekozen volgorde, en wat verborgen is weg (tijdens het indelen half). */
  paintIndeling_() {
    if (!this.rendered_) return;
    if (!this.indelen_) this.indeling_ = HISTORIE.effectiveLayout();
    this.indeling_.forEach((card, index) => {
      const el = this.$(`[data-card="${card.id}"]`);
      if (!el) return;
      // Met `order` en niet door kaarten te verplaatsen: ze houden hun eigen stand
      // (een gekozen apparaat, de zoom van de tijdlijn), zoals op het overzicht.
      el.style.order = String(index + 1);
      el.toggleAttribute("data-off", card.hidden);
    });
    if (this.indelen_) this.paintKaartBalken_();
  }

  startIndelen_() {
    this.indelen_ = true;
    this.toggleAttribute("arranging", true);
    this.$("#arrange-bar").hidden = false;
    this.paintKaartBalken_();
  }

  stopIndelen_() {
    this.indelen_ = false;
    this.toggleAttribute("arranging", false);
    this.$("#arrange-bar").hidden = true;
    for (const bar of this.$$(".card-edit")) bar.remove();
  }

  /** Of een kaart nu in beeld is: er bij deze periode en installatie iets op staat. */
  kaartInBeeld_(id) {
    const el = this.$(`[data-card="${id}"]`);
    return Boolean(el) && !el.hidden;
  }

  /**
   * De balk op elke kaart tijdens het indelen: de naam, twee pijltjes en het oog, zoals op het
   * overzicht. Een kaart die er niet is (geen gas, geen fasen) krijgt er geen, en de pijltjes
   * slaan hem over (`schuif` in layout.js).
   */
  paintKaartBalken_() {
    const inBeeld = this.indeling_.filter((card) => this.kaartInBeeld_(card.id));
    for (const card of this.indeling_) {
      const el = this.$(`[data-card="${card.id}"]`);
      if (!el) continue;
      let bar = el.querySelector(":scope > .card-edit");
      const plek = inBeeld.findIndex((item) => item.id === card.id);
      if (plek < 0) {
        bar?.remove();
        continue;
      }
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "card-edit";
        bar.innerHTML = `
          <span class="name"></span>
          <button type="button" data-move="-1" aria-label="${t("Omhoog")}">${icons.arrowLeft}</button>
          <button type="button" data-move="1" aria-label="${t("Omlaag")}">${icons.arrowRight}</button>
          <button type="button" data-toggle-card aria-label="${t("Tonen of verbergen")}">${icons.check}</button>
        `;
        bar.querySelector('[data-move="-1"]').style.transform = "rotate(90deg)";
        bar.querySelector('[data-move="1"]').style.transform = "rotate(90deg)";
        el.prepend(bar);
        for (const button of bar.querySelectorAll("[data-move]")) {
          button.addEventListener("click", () => this.schuifKaart_(card.id, Number(button.dataset.move)));
        }
        bar.querySelector("[data-toggle-card]").addEventListener("click", () => this.wisselKaart_(card.id));
      }
      const meta = HISTORIE.kaarten.find((item) => item.id === card.id);
      bar.querySelector(".name").textContent = meta ? t(meta.label) : card.id;
      bar.querySelector('[data-move="-1"]').disabled = plek === 0;
      bar.querySelector('[data-move="1"]').disabled = plek === inBeeld.length - 1;
      const oog = bar.querySelector("[data-toggle-card]");
      oog.classList.toggle("off", card.hidden);
      oog.innerHTML = card.hidden ? icons.close : icons.check;
      oog.title = card.hidden ? t("Verborgen, tik om te tonen") : t("Zichtbaar, tik om te verbergen");
    }
  }

  schuifKaart_(id, delta) {
    const nieuw = schuif(this.indeling_, id, delta, (kaart) => this.kaartInBeeld_(kaart));
    if (!nieuw) return;
    this.indeling_ = nieuw;
    HISTORIE.saveLayout(nieuw);
    this.paintIndeling_();
  }

  wisselKaart_(id) {
    const card = this.indeling_.find((item) => item.id === id);
    if (!card) return;
    card.hidden = !card.hidden;
    HISTORIE.saveLayout(this.indeling_);
    this.paintIndeling_();
  }
}

/** Een waarde op de schaal van Gedetailleerd: ronde watt of kilowatt, zonder nullen erachter. */
function schaalWatt(v) {
  if (Math.abs(v) < 1000) return `${getal(v, 0)} W`;
  const kw = v / 1000;
  return `${getal(kw, Number.isInteger(Math.round(kw * 10) / 10) && Number.isInteger(kw) ? 0 : 1)} kW`;
}

/** Een tijd op de klok van het huis, voor een echt moment in ms. */
function klok(ms) {
  return tijd(alsHuis(new Date(ms)), { hour: "2-digit", minute: "2-digit" });
}

/** A block with its far end rounded, drawn downwards when `down` is set. */
function block(x, w, y, h, r, down = false) {
  const radius = Math.min(r, h, w / 2);
  const top = down ? y + h : y;
  const base = down ? y : y + h;
  const sign = down ? -1 : 1;

  return [
    `M${x.toFixed(1)} ${base.toFixed(1)}`,
    `L${x.toFixed(1)} ${(top + sign * radius).toFixed(1)}`,
    `Q${x.toFixed(1)} ${top.toFixed(1)} ${(x + radius).toFixed(1)} ${top.toFixed(1)}`,
    `L${(x + w - radius).toFixed(1)} ${top.toFixed(1)}`,
    `Q${(x + w).toFixed(1)} ${top.toFixed(1)} ${(x + w).toFixed(1)} ${(top + sign * radius).toFixed(1)}`,
    `L${(x + w).toFixed(1)} ${base.toFixed(1)}`,
    "Z",
  ].join(" ");
}

DacViewHistory.css = /* css */ `
  :host { display: block; }

  .wrap {
    max-width: var(--dac-maxw);
    margin: 0 auto;
    padding: 24px max(22px, var(--dac-safe-r)) calc(64px + var(--dac-safe-b)) max(22px, var(--dac-safe-l));
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .intro h1 { margin: 6px 0 0; font-size: 26px; font-weight: 600; letter-spacing: -0.01em; }
  .intro p { margin: 8px 0 0; font-size: 14px; line-height: 1.6; color: var(--dac-ink-2); max-width: 70ch; }

  /* Uitlijnen op de onderkant, want de knoppenrijen dragen nu een opschrift en
     de knop Rapport en de bladerpijlen niet. Op de bovenkant uitlijnen zou die
     laatste twee boven de knoppen laten zweven. */
  .controls { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }

  /* Elke keuze een uitklaplijst met een opschrift erboven (v0.116.0). */
  .keuze { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .keuze[hidden] { display: none; }
  .keuze-kop {
    font-size: 11px; font-weight: 600; letter-spacing: .02em;
    color: var(--dac-ink-3); text-transform: uppercase;
  }
  /* Zo breed als de lijst, niet als het opschrift erboven: anders stond het
     pijltje bij "Verloop in het rapport" naast de lijst (13-10-2026). */
  .kies { position: relative; display: block; align-self: flex-start; }
  /* Het pijltje van de lijst, want "appearance: none" haalt dat van de browser weg. */
  .kies::after {
    content: ""; position: absolute; right: 14px; top: 50%;
    width: 7px; height: 7px; margin-top: -5px;
    border-right: 1.5px solid var(--dac-ink-2); border-bottom: 1.5px solid var(--dac-ink-2);
    transform: rotate(45deg); pointer-events: none;
  }
  .kies select {
    appearance: none; -webkit-appearance: none;
    min-width: 128px; min-height: 40px; padding: 8px 36px 8px 14px;
    border-radius: var(--dac-radius-pill);
    border: 1px solid var(--dac-border-hi);
    background: rgba(var(--dac-veil), 0.04);
    color: var(--dac-ink);
    font: inherit; font-size: 13.5px;
    cursor: pointer;
    color-scheme: var(--dac-scheme);
  }
  .kies select:hover { border-color: var(--dac-ink-3); }
  .kies select:focus-visible { outline: none; border-color: var(--dac-accent-hi); }
  /* De lijst die opklapt tekent de browser zelf: zonder deze regel wit met
     lichte letters (zie proef "elke uitklaplijst" in test_rapport.mjs). */
  select option { background: var(--dac-bg-raise); color: var(--dac-ink); }
  /* Onder 16 px zoomt iOS in zodra je de lijst aantikt, en blijft daar. */
  @media (pointer: coarse) { .kies select { font-size: 16px; } }

  .rapport { position: relative; }
  .rapport-menu {
    position: absolute; z-index: 5; top: calc(100% + 6px); left: 0;
    display: flex; flex-direction: column; gap: 2px;
    width: max-content; max-width: min(300px, calc(100vw - 32px));
    padding: 6px;
    border-radius: var(--dac-radius-sm);
    border: 1px solid var(--dac-border-hi);
    background: var(--dac-popover);
    box-shadow: 0 18px 40px -20px rgba(0, 0, 0, var(--dac-shadow-deep));
  }
  .rapport-menu[hidden] { display: none; }
  .rapport-menu button {
    display: flex; flex-direction: column; gap: 2px; align-items: flex-start;
    padding: 9px 12px; border: 0; border-radius: 8px;
    background: transparent; color: var(--dac-ink);
    font: inherit; font-size: 13.5px; text-align: left; cursor: pointer;
  }
  .rapport-menu button:hover, .rapport-menu button:focus-visible {
    background: rgba(var(--dac-veil), 0.06); outline: none;
  }
  .rapport-menu small { font-size: 12px; color: var(--dac-ink-3); }

  button.download {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 9px 16px;
    border-radius: var(--dac-radius-pill);
    border: 1px solid var(--dac-border);
    background: transparent;
    color: var(--dac-ink-2);
    font: inherit; font-size: 13.5px;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button.download:hover { color: var(--dac-ink); border-color: var(--dac-border-hi); }
  /* Het pijltje wijst omlaag: het bestand komt naar je toe. */
  button.download .icon { width: 15px; height: 15px; transform: rotate(90deg); }

  .stepper { display: flex; align-items: center; gap: 6px; margin-left: auto; min-width: 0; }
  .stepper span {
    font-size: 13.5px;
    color: var(--dac-ink);
    min-width: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .stepper button {
    width: 38px; height: 38px; flex: 0 0 auto;
    display: grid; place-items: center;
    border-radius: var(--dac-radius-pill);
    border: 1px solid var(--dac-border);
    background: transparent;
    color: var(--dac-ink-2);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .stepper button.now {
    width: auto; height: 34px; padding: 0 14px;
    font: inherit; font-size: 12.5px; font-weight: 600;
    color: var(--dac-ink-2);
    white-space: nowrap;
  }
  .stepper button.now[hidden] { display: none; }
  .stepper button:hover:not(:disabled) { color: var(--dac-ink); border-color: var(--dac-border-hi); }
  .stepper button:disabled { opacity: 0.3; cursor: default; }
  .stepper .icon { width: 16px; height: 16px; }

  section.card { padding: 20px 22px 22px; }
  .panel-head .eyebrow { font-size: 11px; }
  .panel-head h2 { margin: 4px 0 0; font-size: 17px; font-weight: 600; }

  .totals-title {
    font-size: 12.5px;
    color: var(--dac-ink-2);
    margin-bottom: 10px;
    min-height: 1.2em;
  }

  .totals {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .total { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .t-label {
    font-size: 11px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase;
    color: var(--dac-ink-3);
  }
  .t-value {
    font-size: 22px; font-weight: 400; color: var(--dac-ink);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .t-unit { font-size: 12px; font-weight: 600; color: var(--dac-ink-3); margin-left: 5px; }
  .t-sub { font-size: 12px; line-height: 1.4; color: var(--dac-ink-3); }

  svg { width: 100%; height: auto; display: block; }
  .zero { stroke: var(--dac-border-hi); stroke-width: 1; }
  .b.own { fill: var(--dac-solar); }
  .b.bought { fill: var(--dac-grid-in); }
  .b.sold { fill: var(--dac-grid-out); }
  /* De batterij in haar eigen kleur, dezelfde als in de energiestroom en de
     tijdlijn; boven de lijn eruit, onder de lijn erin (v0.126.2). Groenblauw
     sinds v0.126.3, daarvoor roze. */
  .b.accu { fill: var(--dac-device-1); }
  .b.gas { fill: var(--dac-warn); }
  .b { transition: opacity 150ms ease; }
  /* Aanwijzen licht er één uit door de rest te dempen: de balk zelf verandert
     niet van kleur, want die kleur betekent iets. */
  .b.dim { opacity: 0.3; }
  .hit { fill: transparent; cursor: pointer; }
  svg { touch-action: pan-y; }
  .tick {
    font-family: var(--dac-font);
    font-size: 11px;
    fill: var(--dac-ink-3);
    font-variant-numeric: tabular-nums;
  }

  .legend { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 14px; }

  /* Per fase (v0.180.0): de lijnen in ampère, de zekering gestippeld, en per fase een regel. */
  .fasen-kop { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .fase-lijn { fill: none; stroke-width: 1.6; stroke-linejoin: round; stroke-linecap: round; }
  .fase-zekering { stroke: var(--dac-ink-2); stroke-width: 1; stroke-dasharray: 4 4; }
  .fase-cursor { stroke: var(--dac-border-hi); stroke-width: 1; }
  .fase-cursor[hidden] { display: none; }
  .legend i.fase-streep { height: 0; border-top: 2px dashed var(--dac-ink-2); border-radius: 0; }
  .fasen-lijst { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 2px; }
  .fasen-lijst li {
    display: grid;
    grid-template-columns: 12px 2.2em minmax(0, 1fr);
    align-items: baseline;
    gap: 10px;
    padding: 6px 0;
    border-top: 1px solid var(--dac-border);
    font-size: 13px;
  }
  .fasen-lijst i { width: 12px; height: 12px; border-radius: 3px; display: inline-block; align-self: center; }

  /* Per apparaat (v0.121.0): een regel per apparaat met zijn kleur, zijn naam,
     zijn kWh en zijn deel van het huis. De lijst is ook de legenda. */
  .app-lijst { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 2px; }
  .app-lijst li {
    display: grid;
    grid-template-columns: 12px minmax(0, 1fr) auto auto 3.2em;
    align-items: center;
    gap: 10px;
    padding: 6px 0;
    border-top: 1px solid var(--dac-border);
    font-size: 13px;
  }
  .app-lijst.zonder-deel li { grid-template-columns: 12px minmax(0, 1fr) auto auto; }
  .app-lijst.zonder-deel .app-deel { display: none; }
  .app-lijst.zonder-kosten li { grid-template-columns: 12px minmax(0, 1fr) auto 3.2em; }
  .app-lijst.zonder-kosten .app-euro { display: none; }
  .app-lijst.zonder-kosten.zonder-deel li { grid-template-columns: 12px minmax(0, 1fr) auto; }
  /* Een regel is een knop voor het verloop van dat apparaat (v0.268.0). */
  .app-lijst li.app-kies { cursor: pointer; border-radius: 6px; }
  .app-lijst li.app-kies:hover { background: var(--dac-surface-hi); }
  .app-lijst li.app-kies:focus-visible { outline: 2px solid var(--dac-border-hi); outline-offset: -2px; }
  .app-lijst li.gekozen { background: var(--dac-surface-hi); }
  .app-lijst li.gekozen .app-naam { font-weight: 600; }
  /* Op een smal scherm (280 tot 360 px) gaat het deel eruit, anders blijft er van de naam niets over. */
  @media (max-width: 360px) {
    .app-lijst li, .app-lijst.zonder-deel li { grid-template-columns: 12px minmax(0, 1fr) auto auto; gap: 8px; }
    .app-lijst.zonder-kosten li { grid-template-columns: 12px minmax(0, 1fr) auto; }
    .app-lijst .app-deel { display: none; }
  }
  .app-euro { color: var(--dac-ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
  .app-verloop { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--dac-border); }
  .app-verloop[hidden] { display: none; }
  .app-verloop-kop { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 13px; margin-bottom: 6px; }
  .app-verloop-kop b { color: var(--dac-ink); }
  .app-verloop-kop span { color: var(--dac-ink-2); font-variant-numeric: tabular-nums; }
  .app-verloop-waarde { min-height: 1.4em; font-size: 12px; color: var(--dac-ink-2); font-variant-numeric: tabular-nums; }
  .verloop-lijn { fill: none; stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round; }
  .verloop-piek { fill: none; stroke-width: 1; stroke-opacity: 0.35; stroke-linejoin: round; }

  /* Gedetailleerd (v0.273.0, detail.js): de schaal licht, het gemiddelde als vlak met een lijn,
     de piek licht erboven, de zon als lijn, gas en water als treden. */
  .d-raster { stroke: var(--dac-border); stroke-width: 1; }
  .d-schaal { text-anchor: start; }
  .d-vlak { fill-opacity: 0.55; stroke: none; }
  .d-lijn { fill: none; stroke-width: 1.4; stroke-linejoin: round; stroke-linecap: round; }
  .d-piek { fill: none; stroke-width: 1; stroke-opacity: 0.4; stroke-linejoin: round; }
  .d-nu { stroke: var(--dac-ink-3); stroke-width: 1; stroke-dasharray: 2 3; }
  .d-gewoon { stroke: var(--dac-ink-2); stroke-width: 1; stroke-dasharray: 4 4; }

  /* Indelen (v0.273.0), zoals op het overzicht: een stille knop onder de laatste kaart, en
     tijdens het indelen een balk op elke kaart. */
  .arrange-link {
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
  }
  .arrange-link[hidden] { display: none; }
  .arrange-link:hover { color: var(--dac-ink-2); border-color: var(--dac-border-hi); }
  .arrange-link .icon { width: 15px; height: 15px; }
  :host([arranging]) .arrange-link { display: none; }
  :host([arranging]) [data-card] { position: relative; padding-top: 54px; }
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
  .arrange-bar {
    position: fixed;
    left: 0; right: 0; bottom: 0;
    z-index: 30;
    padding: 12px max(22px, var(--dac-safe-r)) calc(12px + var(--dac-safe-b)) max(22px, var(--dac-safe-l));
    background: linear-gradient(0deg, rgba(var(--dac-bg-rgb),0.98) 60%, rgba(var(--dac-bg-rgb),0));
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  }
  .arrange-bar[hidden] { display: none; }
  :host([arranging]) .wrap { padding-bottom: calc(150px + var(--dac-safe-b)); }
  .arrange-bar .where { margin-right: auto; font-size: 12.5px; color: var(--dac-ink-2); min-width: 0; }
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
  .arrange-bar button.primary { border-color: transparent; background: var(--dac-accent); color: #fff; font-weight: 600; }
  @media (max-width: 560px) {
    .arrange-bar .where { flex-basis: 100%; margin: 0 0 2px; }
    .arrange-bar button { flex: 1 1 0; padding: 11px 12px; }
  }
  .verloop-as { stroke: var(--dac-border); stroke-width: 1; }
  .app-lijst li:first-child { border-top: 0; }
  .app-lijst i { width: 12px; height: 12px; border-radius: 3px; display: block; }
  .app-lijst li.rest i { border: 1px dashed var(--dac-border-hi); box-sizing: border-box; }
  .app-lijst li.rest .app-naam { color: var(--dac-ink-2); }
  .app-naam { color: var(--dac-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .app-kwh { color: var(--dac-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .app-deel { color: var(--dac-ink-3); font-variant-numeric: tabular-nums; text-align: right; }
  .legend span { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--dac-ink-2); }
  .legend i { width: 12px; height: 12px; border-radius: 3px; display: inline-block; flex: 0 0 auto; }

  /* De tijdlijn (v0.115.0): een baan per apparaat over de hele dag. Oranje is
     eigen stroom en blauw het net, net als in de grafiek erboven. De lijntjes in
     de baan staan om de drie uur. */
  .tijdlijn { position: relative; margin-top: 18px; }
  /* Inzoomen (v0.154.0): het doek is --zoom keer zo breed en scrolt opzij, de namen
     blijven staan. touch-action laat de browser schuiven maar het knijpen aan ons. */
  .tijdlijn .tl-scroll {
    overflow-x: auto; overflow-y: hidden; touch-action: pan-x pan-y;
    overscroll-behavior-x: contain; scrollbar-width: thin; padding-bottom: 4px;
  }
  .tijdlijn .tl-doek { width: calc(124px + (100% - 124px) * var(--zoom, 1)); }
  .tijdlijn .tl-zoom { display: flex; justify-content: flex-end; gap: 6px; margin: -6px 0 8px; }
  .tijdlijn .tl-zoom button {
    width: 32px; height: 28px; padding: 0; border-radius: 8px;
    border: 1px solid rgba(var(--dac-veil), 0.14); background: rgba(var(--dac-veil), 0.04);
    color: var(--dac-ink); font: inherit; font-size: 16px; line-height: 1; cursor: pointer;
  }
  .tijdlijn .tl-zoom button:disabled { opacity: 0.35; cursor: default; }
  .tijdlijn .rijen { position: relative; display: flex; flex-direction: column; gap: 10px; }
  .tijdlijn .rij { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: 12px; }
  .tijdlijn .naam {
    font-size: 13px; color: var(--dac-ink-2);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    position: sticky; left: 0; z-index: 3; align-self: stretch; display: flex; align-items: center;
    /* Dekkend: de kaart is een laagje over de achtergrond, en de banen schuiven eronder. */
    background: linear-gradient(var(--dac-surface), var(--dac-surface)), var(--dac-bg);
  }
  .tijdlijn .baan {
    position: relative; height: 28px; border-radius: 8px;
    background-color: rgba(var(--dac-veil), 0.035);
    background-image: repeating-linear-gradient(to right,
      transparent 0, transparent calc(var(--raster, 12.5%) - 1px),
      rgba(var(--dac-veil), 0.08) calc(var(--raster, 12.5%) - 1px), rgba(var(--dac-veil), 0.08) var(--raster, 12.5%));
  }
  .tijdlijn .stippen .baan { height: 18px; background: none; }
  .stuk {
    position: absolute; top: 0; bottom: 0; min-width: 3px;
    padding: 0; border: 0; border-radius: 6px;
    cursor: pointer; -webkit-tap-highlight-color: transparent;
    transition: opacity 150ms ease, box-shadow 150ms ease;
  }
  .stuk:focus, .stip:focus { outline: none; }
  .stuk:focus-visible, .stip:focus-visible { box-shadow: 0 0 0 2px var(--dac-accent); }
  .stuk.gekozen { box-shadow: 0 0 0 2px var(--dac-ink); z-index: 1; }
  /* Iets aangetikt: de rest gaat zachter, de kleur zelf blijft wat hij betekent. */
  .rijen:has(.gekozen) .stuk:not(.gekozen),
  .rijen:has(.gekozen) .stip:not(.gekozen) { opacity: 0.35; }
  .vlek { display: inline-block; width: 10px; height: 10px; border-radius: 3px; flex: 0 0 auto; }
  .stuk.zon, .vlek.zon { background: var(--dac-solar); }
  .stuk.net, .vlek.net { background: var(--dac-grid-in); }
  /* Allebei de kleur van de batterij (v0.126.3): nul op de meter is wat ze
     meestal doet en staat zachter, ontladen in de volle kleur. Nul had het
     tweede bolletje, en dat is nu roze. */
  .stuk.nul, .vlek.nul { background: color-mix(in srgb, var(--dac-device-1) 45%, transparent); }
  .stuk.ontladen, .vlek.ontladen { background: var(--dac-device-1); }
  .stuk.wacht, .vlek.wacht { background: rgba(var(--dac-veil), 0.16); }
  .stuk.stil, .vlek.stil { background: rgba(var(--dac-veil), 0.10); }
  .stuk.aan, .vlek.aan { background: rgba(var(--dac-veil), 0.28); }
  .stuk.leeg, .vlek.leeg { background: transparent; border: 1.5px dashed rgba(var(--dac-veil), 0.30); }
  .stuk.vol, .vlek.vol { background: color-mix(in srgb, var(--dac-good) 50%, transparent); }
  .stip {
    position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px;
    padding: 0; border: 2px solid var(--dac-surface); border-radius: 50%;
    background: var(--dac-ink-3);
    cursor: pointer; -webkit-tap-highlight-color: transparent;
    transition: opacity 150ms ease;
  }
  /* Een vinger is breder dan twaalf pixels. */
  .stip::before { content: ""; position: absolute; inset: -8px; }
  .stip.kritiek { background: var(--dac-bad); }
  .stip.gekozen { box-shadow: 0 0 0 2px var(--dac-ink); }
  .tijdlijn .nu {
    position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px;
    border-radius: 1px; background: var(--dac-accent); pointer-events: none; z-index: 2;
  }
  .tijdlijn .uren {
    position: relative; height: 16px; margin: 8px 0 0 124px;
    font-size: 11px; color: var(--dac-ink-3); font-variant-numeric: tabular-nums;
  }
  .tijdlijn .uren span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
  .tijdlijn .uren span:first-child { transform: none; }
  .tijdlijn .uren span:last-child { transform: translateX(-100%); }
  /* Bij een week staat de dag in het midden van zijn eigen vak. */
  .tijdlijn .uren span.dag { transform: translateX(-50%); }
  #tijdlijn-legenda:empty { display: none; }
  .tl-uitleg {
    margin-top: 14px; padding: 12px 14px;
    border-radius: var(--dac-radius-sm);
    border: 1px solid var(--dac-border);
    background: rgba(var(--dac-veil), 0.03);
  }
  .tl-uitleg[hidden] { display: none; }
  .tl-uitleg .tijd { font-size: 12.5px; color: var(--dac-ink-2); }
  .tl-uitleg .tijd strong { color: var(--dac-ink); font-weight: 600; }
  .tl-uitleg .wat {
    margin: 6px 0 0; font-size: 14px; line-height: 1.45; color: var(--dac-ink);
    white-space: pre-line;
  }
  .tl-uitleg .wat .vlek { margin-right: 8px; }
  .tl-uitleg .reden { margin: 4px 0 0; font-size: 13px; line-height: 1.5; color: var(--dac-ink-2); }

  .money .totals { margin: 16px 0 0; }
  .saved .totals { margin: 16px 0 0; }

  /* In geld (v0.101.0): drie getallen, een balk en twee kolommen. */
  .geld-kop {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 14px;
    margin: 18px 0 0;
  }
  .geld-getal {
    display: flex; flex-direction: column; gap: 4px; min-width: 0;
    padding: 14px 16px;
    border-radius: var(--dac-radius-sm);
    background: var(--dac-surface);
    border-left: 3px solid var(--tone, var(--dac-border-hi));
  }
  .geld-waarde {
    font-size: 30px; font-weight: 400; color: var(--dac-ink);
    font-variant-numeric: tabular-nums; white-space: nowrap; line-height: 1.15;
  }
  .geld-uitleg { font-size: 12.5px; line-height: 1.4; color: var(--dac-ink-2); }
  .geld-delen {
    display: grid;
    /* Nooit breder dan de kaart: op 280 px is er 211 px en liep hij 14 px over. */
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    gap: 10px 28px;
    margin: 16px 0 0;
  }
  .geld-kolom { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .geld-regel {
    display: grid; grid-template-columns: 10px 1fr auto; align-items: center; gap: 10px;
    font-size: 13.5px; color: var(--dac-ink-2);
    padding: 5px 0; border-bottom: 1px solid var(--dac-border);
  }
  .geld-regel i { width: 10px; height: 10px; border-radius: 3px; background: var(--tone); }
  .geld-bedrag { color: var(--dac-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }

  .tabel-wrap { overflow-x: auto; margin-top: 16px; }
  .tabel-wrap:has(table:empty) { display: none; }
  table.beurten { border-collapse: collapse; width: 100%; font-size: 13px; }
  table.beurten th, table.beurten td {
    text-align: left; padding: 6px 10px 6px 0; border-bottom: 1px solid var(--dac-border);
    white-space: nowrap; font-variant-numeric: tabular-nums;
  }
  table.beurten th { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dac-ink-3); }
  .note { margin: 12px 0 0; font-size: 13px; line-height: 1.5; color: var(--dac-ink-2); }
  .note:empty { display: none; }

  @media (max-width: 640px) {
    .wrap { padding: 16px max(12px, var(--dac-safe-r)) calc(48px + var(--dac-safe-b)) max(12px, var(--dac-safe-l)); }
    section.card { padding: 16px 14px 18px; }
    .stepper { margin-left: 0; flex-basis: 100%; }
    .t-value { font-size: 19px; }
    /* Op een telefoon de naam boven de baan: de baan krijgt de hele breedte. */
    .tijdlijn .rij { grid-template-columns: minmax(0, 1fr); gap: 4px; }
    .tijdlijn .naam { font-size: 12px; justify-self: start; max-width: calc(100vw - 48px); background: none; }
    .tijdlijn .tl-doek { width: calc(100% * var(--zoom, 1)); }
    .tijdlijn .uren { margin-left: 0; }
  }
`;

define("dac-view-history", DacViewHistory);
