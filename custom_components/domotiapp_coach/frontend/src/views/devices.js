/**
 * Apparaten -- everything in the house that costs or produces energy.
 *
 * For now a device is a type, an optional name and a power sensor. That is the
 * minimum the energy flow needs to draw it. More per-device settings are coming
 * (what it may be switched on for, what it costs to run, when it is allowed to
 * start), so each device is its own card with room to grow downwards rather than
 * a row in a table.
 */

import { define, openSheet } from "../base.js";
import { icons } from "../icons.js";
import {
  CAR_BRANDS,
  CAR_PHASES,
  DEVICE_TYPES,
  PLUG_APPLIANCES,
  PLUG_SWITCH_FIELD,
  canAlwaysOn,
  plugFieldFor,
  PROGRAM_TYPES,
  hasOwnPrograms,
  defaultPrograms,
  isManualProgram,
  canSteer,
  measuredFor,
  programKey,
  programOptions,
  programRows,
  brandActions,
  brandButtons,
  brandDevice,
  brandEntityFields,
  brandFields,
  brandMeta,
  brandsFor,
  deviceIcon,
  deviceLabel,
  deviceLabelMap,
  hasCars,
  inTaal,
  isBattery,
  isReadOnly,
  isSchema,
  KOELWAREN,
  koelUitleg,
  alleenUitlezen,
  apparaatFase,
  faseKeuzes,
  growattVanzelf,
  MEET_VELDEN,
  meetVanzelf,
  isSmartPlug,
  kindLabel,
  plugAppliance,
  defaultBattery,
  missingForControl,
  releaseOnOwnPlug,
  releaseSwitchIsButton,
  PRESS_KEYS,
  needsRelease,
  typeMeta,
} from "../devices.js";
import { duration } from "../format.js";
import { drieFasen, fasetestKan, vasteGoedkopeTijden } from "../toepassing.js";
import { datum, getal, locale, t } from "../i18n.js";
import {
  DacEditorElement,
  adminNoticeHtml,
  editorCss,
  saveBarHtml,
} from "./editor-base.js";
import { sheetCss } from "../theme.js";
import { geleerdRendement } from "../data-source.js";
import "../components/entity-picker.js";

const uid = () => `dev-${Math.random().toString(36).slice(2, 9)}`;

/** "Status" / "Status, Programma en Starten", in de taal van nu. */
const missingList = (missing) =>
  missing.length > 1
    ? t("{rest} en {laatste}", { rest: missing.slice(0, -1).join(", "), laatste: missing.at(-1) })
    : missing.join("");

/** "Om te kunnen sturen ontbreekt nog: Status." / "... ontbreken nog: Status en Starten." */
const missingSentence = (missing) =>
  missing.length > 1
    ? t("Om te kunnen sturen ontbreken nog: {lijst}.", { lijst: missingList(missing) })
    : t("Om te kunnen sturen ontbreekt nog: {lijst}.", { lijst: missingList(missing) });

/** Tekst van de bewoner, veilig in een attribuut of tussen tags. */
const veilig = (tekst) =>
  String(tekst ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const euroKort = (n) => `€ ${getal(n || 0, 2)}`;

/**
 * Wat het opnieuw uitrekenen van "Opgeleverd" gaf (v0.130.1), in een paar zinnen.
 * `uit` komt van `battery/recalculate` (`async_herreken_batterij` in coach.py).
 */
export function herrekenZin(uit) {
  if (!uit) return "";
  if (uit.fout) return uit.fout;
  if (!uit.dagen) return t("Over die dagen staan er geen kwartieren van de meter en de batterij in de opslag van de coach.");
  const dag = datum(`${uit.van}T12:00:00`, { day: "numeric", month: "long" });
  const bedragen = { datum: dag, n: uit.dagen, voor: euroKort(uit.voor), na: euroKort(uit.na) };
  const zinnen = [
    uit.dagen === 1
      ? t("Vanaf {datum}, {n} dag: Opgeleverd was {voor}, en wordt {na}.", bedragen)
      : t("Vanaf {datum}, {n} dagen: Opgeleverd was {voor}, en wordt {na}.", bedragen),
  ];
  if (uit.zonder_prijs) zinnen.push(t("{n} kwartieren hadden geen prijs en tellen niet mee.", { n: uit.zonder_prijs }));
  zinnen.push(uit.nordpool ? t("De marktprijs van toen komt van Nord Pool.") : t("De prijzen van toen komen uit de statistiek van Home Assistant."));
  if (uit.toegepast) zinnen.push(t("Overgenomen."));
  return zinnen.join(" ");
}

class DacViewDevices extends DacEditorElement {
  // De ruimtes horen bij dit scherm en gaan met de apparaten mee (v0.105.0).
  static sections = ["devices", "rooms"];

  constructor() {
    super();
    /**
     * Which devices are open, by id.
     *
     * Kept on the id and not the position, because removing a device shifts
     * every index below it and would leave the wrong cards open. A device is
     * open while it is being worked on: straight after it is added, and after
     * its line is tapped. Saving closes them all -- the list is what this screen
     * is for, and a house has more than two appliances.
     */
    this.open_ = new Set();
    // Opgeleverd opnieuw uitrekenen (v0.130.1): per batterij de gekozen dag en
    // wat het gaf, zodat het een nieuwe tekening overleeft.
    this.herrekend_ = new Map();
    // De fasetest met de bewoner per apparaat (v0.301.0): de stand van de coach, en de klok die hem opvraagt.
    this.fasetest_ = new Map();
    this.fasetestKlok_ = null;
  }

  render() {
    return `
      <div class="wrap">
        <header class="intro">
          <div class="eyebrow">${t("Apparaten")}</div>
          <h1>${t("Wat er in huis energie vraagt")}</h1>
          <p>${t("Deze apparaten verschijnen als bollen in de energiestroom op het overzicht. Er staan er altijd hoogstens twee in beeld: draaien er meer, dan krijgt de zwaarste zijn eigen bol en worden de rest bij elkaar opgeteld in de tweede.")}</p>
        </header>

        ${adminNoticeHtml}

        <div id="device-list"></div>

        <div class="adds">
          <button class="add" type="button" id="add-device">${icons.plus} ${t("Apparaat toevoegen")}</button>
          <button class="add" type="button" id="add-room">${icons.plus} ${t("Ruimte toevoegen")}</button>
        </div>
      </div>

      <dialog class="sheet" id="confirm" aria-labelledby="confirm-title">
        <div class="sheet-head">
          <div>
            <div class="eyebrow">${t("Verwijderen")}</div>
            <h3 id="confirm-title"></h3>
          </div>
          <button class="sheet-close" type="button" id="confirm-close" aria-label="${t("Sluiten")}">${icons.close}</button>
        </div>
        <p class="sheet-sub" id="confirm-sub"></p>
        <div class="sheet-buttons">
          <button type="button" id="confirm-no">${t("Laat staan")}</button>
          <button type="button" class="danger" id="confirm-yes">${t("Verwijderen")}</button>
        </div>
      </dialog>

      ${saveBarHtml}
    `;
  }

  afterRender() {
    this.$("#add-device").addEventListener("click", () => {
      const device = {
        id: uid(),
        type: "laadpaal",
        name: "",
        entity: "",
        energy_entity: "",
        brand: "",
        controllable: false,
        entities: {},
        device_id: "",
        actions: {},
        // Een nieuwe laadpaal laadt zonder planning alleen op zon (v0.87.0),
        // zoals evcc; een paal die er al stond houdt "goedkoopst".
        charge_mode: "zon",
        continuous_amps: 6,
        solar_start_percent: 90,
        // Onder een contract met vaste goedkope tijden (bi- of tri-horário) hoeft de bewoner geen accustand door te
        // geven (v0.259.0). De eigenaar op 12-11-2026: behalve "met vaste tijden van goedkope prijzen".
        goedkoop_blok: vasteGoedkopeTijden(this.draft_?.contract),
      };
      this.draft_.devices.push(device);
      // A new device has nothing filled in yet, so it opens on its fields.
      this.open_.add(device.id);
      this.paintDevices_();
      this.syncSaveBar_();
      // A device added from the bottom of a long list is off screen otherwise.
      this.$$(".device").at(-1)?.scrollIntoView({ block: "center", behavior: "smooth" });
    });

    // Een eigen ruimte om de lijst in te delen (v0.105.0). De eigenaar op
    // 30-09-2026: "Stel dat iemand 25 apparaten heeft, dan is ie snel het
    // overzicht kwijt." En op 01-10-2026: "eigen ruimtes in de coach. Alleen in
    // lijst apparaten." Hij komt onderaan, leeg, met de cursor in zijn naam.
    this.$("#add-room").addEventListener("click", () => {
      this.draft_.rooms = [...(this.draft_.rooms ?? []), { id: uid(), name: "" }];
      this.paintDevices_();
      this.syncSaveBar_();
      const veld = this.$$("[data-room-name]").at(-1);
      veld?.scrollIntoView({ block: "center", behavior: "smooth" });
      veld?.focus();
    });

    const confirm = this.$("#confirm");
    this.$("#confirm-yes").addEventListener("click", () => this.confirmRemove_());
    for (const id of ["#confirm-no", "#confirm-close"]) {
      this.$(id).addEventListener("click", () => confirm.close());
    }
    confirm.addEventListener("close", () => {
      this.removing_ = null;
    });

    this.wireSaveBar_();
    this.paint_();
  }

  paint_() {
    if (!this.draft_ || !this.rendered_) return;
    this.paintDevices_();
    this.syncSaveBar_();
  }

  onDisconnect() {
    super.onDisconnect();
    // A modal that is detached loses its place in the top layer, so it would
    // come back as a panel stuck in the middle of the page.
    this.$("#confirm")?.close();
  }

  onHass_() {
    this.loadIntegrationDevices_();
  }

  onConnect() {
    this.loadIntegrationDevices_();
  }

  /**
   * Home Assistant's device registry, fetched once.
   *
   * Newer frontends hand the panel `hass.devices` outright; older ones do not,
   * so the websocket is the fallback. Either way a failure is not fatal -- the
   * dropdown says so and everything else on the screen keeps working.
   */
  async loadIntegrationDevices_() {
    if (this.haDevices_ || this.loadingDevices_ || !this.hass_) return;
    this.loadingDevices_ = true;

    try {
      const known = Object.values(this.hass_.devices ?? {});
      this.haDevices_ = known.length
        ? known
        : await this.hass_.callWS({ type: "config/device_registry/list" });
    } catch (error) {
      console.warn("[COACH] kon de apparaten van Home Assistant niet lezen", error);
      this.haDevices_ = [];
    }

    this.loadingDevices_ = false;
    if (this.rendered_ && this.draft_) this.paintDevices_();
  }

  /** The registry devices belonging to one integration. */
  integrationDevices_(domain) {
    return (this.haDevices_ ?? [])
      .filter((device) =>
        (device.identifiers ?? []).some(([owner]) => owner === domain)
      )
      .map((device) => ({
        id: device.id,
        label: device.name_by_user || device.name || device.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "nl"));
  }

  /**
   * A device may not be marked steerable without the means to steer it.
   *
   * Saving it worked before, and then nothing happened: the box stayed ticked,
   * the device turned up on the overview with a vrijgaveknop, and the commands
   * it needed were never there. Better to refuse the save and say which field
   * is missing, on the card that is missing it.
   */
  blockers_() {
    if ((this.draft_?.rooms ?? []).some((ruimte) => !String(ruimte.name ?? "").trim())) {
      return [t("Geef elke ruimte een naam, of verwijder hem.")];
    }
    const broken = (this.draft_?.devices ?? [])
      .map((device) => ({ device, missing: missingForControl(device) }))
      .filter((entry) => entry.missing.length);

    if (!broken.length) return [];

    const [first] = broken;
    if (broken.length === 1) {
      const naam = this.labelFor_(first.device);
      const lijst = missingList(first.missing);
      return [first.missing.length > 1
        ? t("{naam}: om te kunnen sturen ontbreken nog: {lijst}.", { naam, lijst })
        : t("{naam}: om te kunnen sturen ontbreekt nog: {lijst}.", { naam, lijst })];
    }
    return [
      t("{n} apparaten kunnen nog niet gestuurd worden, om te beginnen {naam}.", { n: broken.length, naam: this.labelFor_(first.device) }),
    ];
  }

  /**
   * De kop boven een ruimte in de lijst (v0.105.0): de naam om te veranderen,
   * hoeveel er in staat, verschuiven en verwijderen. "Zonder ruimte" heeft
   * alleen een naam.
   */
  ruimteKop_(groep, ruimtes) {
    const n = groep.leden.length;
    const aantal = n === 1 ? t("{n} apparaat", { n }) : t("{n} apparaten", { n });
    if (!groep.ruimte) {
      return `
        <div class="room-head vast">
          <span class="room-title">${t("Zonder ruimte")}</span>
          <span class="room-count">${aantal}</span>
        </div>`;
    }
    const plek = ruimtes.indexOf(groep.ruimte);
    return `
        <div class="room-head">
          <input class="room-name" type="text" data-room-name="${plek}" value="${veilig(groep.ruimte.name)}"
                 placeholder="${t("Naam van de ruimte")}" maxlength="40" autocomplete="off" aria-label="${t("Naam van de ruimte")}">
          <span class="room-count">${aantal}</span>
          ${
            ruimtes.length > 1
              ? `<span class="move" role="group" aria-label="${t("Volgorde van de ruimtes")}">
            <button type="button" data-move-room="${plek}" data-step="-1" aria-label="${t("Ruimte omhoog")}"${plek === 0 ? " disabled" : ""}>${icons.arrowLeft}</button>
            <button type="button" data-move-room="${plek}" data-step="1" aria-label="${t("Ruimte omlaag")}"${plek === ruimtes.length - 1 ? " disabled" : ""}>${icons.arrowRight}</button>
          </span>`
              : ""
          }
          <button class="remove" type="button" data-remove-room="${plek}" aria-label="${t("Ruimte verwijderen")}">${icons.trash}</button>
        </div>
        ${n ? "" : `<p class="room-empty">${t("Nog niets in deze ruimte. Kies hem bij een apparaat, onder Ruimte.")}</p>`}`;
  }

  /** Everything is filled in and stored, so the list goes back to being a list. */
  afterSave_() {
    if (!this.open_.size) return;
    this.open_.clear();
    this.paintDevices_();
  }

  /**
   * The entity fields for one device.
   *
   * Anything with brands is asked for its brand first and nothing else: which
   * entities it has is a brand question, and a screen full of fields that only
   * apply to somebody else's appliance helps nobody. Everything else goes
   * straight to its power sensor, which every device has -- it is what puts it
   * on the energy flow at all.
   */
  /**
   * Het merk en wat erbij hoort. `deel` is "kop" (alleen de keuze van het merk, voor het
   * blok Apparaat bovenaan de kaart), "rest" (de blokken eronder) of "alles".
   */
  brandHtml_(device, index, deel = "alles") {
    if (isSmartPlug(device)) return this.plugHtml_(device, index, deel);
    const uit = (kop, rest) => (deel === "kop" ? kop : deel === "rest" ? rest : kop + rest);
    const brands = brandsFor(device.type);
    const brand = brandMeta(device);
    const what = typeMeta(device.type).label.toLowerCase();

    const brandRow = !brands.length
      ? ""
      : `
        <div class="row">
          <label for="brand-${index}">${t("Merk")}</label>
          <select id="brand-${index}" data-field="brand" data-index="${index}">
            <option value=""${device.brand ? "" : " selected"}>${t("Kies een merk…")}</option>
            ${brands.map(
              (b) => `<option value="${b.id}"${b.id === device.brand ? " selected" : ""}>${t(b.label)}</option>`
            ).join("")}
          </select>
          <span class="sub">${t("Welke gegevens een {wat} levert, hangt van het merk af. Kies er een en de bijbehorende velden verschijnen.", { wat: what })}${brands.some((b) => b.note) ? ` ${brands.filter((b) => b.note).map((b) => inTaal(b).note).join(" ")}` : ""}</span>
        </div>`;

    // Something with brands but none picked has nothing to ask for yet.
    if (brands.length && !brand) return uit(brandRow, "");

    // Een merk dat alleen uitgelezen wordt (Growatt, v0.123.0) heeft geen
    // vermogenssensor met een teken: laden en ontladen staan in zijn velden.
    const power = brand?.noPower
      ? ""
      : `
      <div class="row">
        <label>${t("Vermogenssensor")}</label>
        <dac-entity-picker data-power data-index="${index}"></dac-entity-picker>
      </div>${this.meetHtml_(device, index)}`;

    const extra = brandFields(device)
      .map(
        (field) => `
        <div class="row">
          <label>${field.label}</label>
          <dac-entity-picker data-entity-key="${field.key}" data-index="${index}"></dac-entity-picker>
          <span class="sub">${field.hint}${field.needed ? ` ${t("Nodig zodra de coach mag sturen.")}` : ""}</span>
        </div>${PRESS_KEYS[field.key] ? this.pressHtml_(device, index, field.key) : ""}`
      )
      .join("");

    const note =
      brands.length && !extra
        ? `<p class="sub">${t("Voor dit merk zijn de velden nog niet uitgewerkt. Het vermogen wordt wel meegenomen.")}</p>`
        : "";

    // Wat de coach uit Home Assistant leest in een eigen blok, onder het merk.
    const koppeling = `${this.integrationHtml_(device, index)}${power}${extra}`;
    const koppelBlok = koppeling.trim()
      ? `
      <div class="block">
        <div class="block-title">${t("Koppeling")}</div>${koppeling}
      </div>`
      : "";

    return uit(brandRow, `${koppelBlok}${this.buttonsHtml_(device, index)}${this.actionsHtml_(device, index)}${this.programsHtml_(device, index)}${note}${this.appliancePlugHtml_(device, index)}`);
  }

  /**
   * Een smart plug (v0.120.0): eerst wat eraan hangt, dan de schakelaar, wat
   * hij meet en of hij altijd aan moet staan. In de volgorde waarin de eigenaar
   * het op 15-10-2026 opsomde: "een hele lijst met apparaten ... Dan de optie
   * energieteller, vermogensteller en een belangrijke optie, dit apparaat moet
   * altijd aan staan." Wat de coach daarmee doet: `_async_altijd_aan` in coach.py.
   */
  plugHtml_(device, index, deel = "alles") {
    const uit = (kop, rest) => (deel === "kop" ? kop : deel === "rest" ? rest : kop + rest);
    const gekozen = plugAppliance(device);
    // Op naam in de taal van nu, met "Iets anders" onderaan; in het Nederlands de volgorde
    // van de tabel zelf.
    const opNaam = (lijst) => lijst.map(inTaal).sort((a, b) => a.label.localeCompare(b.label, locale()));
    const keuzes = [
      ...opNaam(PLUG_APPLIANCES.filter((a) => a.id !== "overig")),
      ...PLUG_APPLIANCES.filter((a) => a.id === "overig").map(inTaal),
    ];
    const keuze = `
        <div class="row">
          <label for="appliance-${index}">${t("Wat eraan hangt")}</label>
          <select id="appliance-${index}" data-field="appliance" data-index="${index}">
            <option value=""${gekozen ? "" : " selected"}>${t("Kies wat eraan hangt…")}</option>
            ${keuzes.map(
              (a) => `<option value="${a.id}"${a.id === gekozen?.id ? " selected" : ""}>${a.label}</option>`
            ).join("")}
          </select>
          <span class="sub">${
            ["vaatwasser", "wasmachine", "droger"].includes(gekozen?.id)
              ? t("Op een smart plug meet de coach hem alleen. Moet hij hem plannen, voeg hem dan toe als {soort}.", { soort: t(gekozen.label) })
              : t("Daarmee krijgt hij zijn naam en zijn icoon.")
          }</span>
        </div>`;
    if (!gekozen) return uit(keuze, "");
    const schakelaar = inTaal(PLUG_SWITCH_FIELD);
    return uit(keuze, `
      <div class="block">
        <div class="block-title">${t("Stekker")}</div>
        <div class="row">
          <label>${schakelaar.label}</label>
          <dac-entity-picker data-entity-key="${schakelaar.key}" data-index="${index}"></dac-entity-picker>
          <span class="sub">${schakelaar.hint}</span>
        </div>
        <div class="row">
          <label>${t("Vermogenssensor")}</label>
          <dac-entity-picker data-power data-index="${index}"></dac-entity-picker>
        </div>${this.meetHtml_(device, index)}
        ${this.energyHtml_(device, index)}
        ${this.alwaysOnHtml_(device, index)}
      </div>`);
  }

  /**
   * Het vinkje "altijd aan" met de waarschuwing eronder (v0.120.0), bij een smart
   * plug en sinds v0.122.0 bij een vaatwasser.
   */
  alwaysOnHtml_(device, index) {
    return `
        <label class="check" for="always-on-${index}">
          <input type="checkbox" id="always-on-${index}" data-field="always_on" data-index="${index}"
                 ${device.always_on ? "checked" : ""}>
          <span>
            <strong>${t("Dit apparaat moet altijd aan staan")}</strong>
            ${t("Gaat de stekker uit, om wat voor reden ook, dan zet de coach hem meteen weer aan. Lukt dat na 2 minuten nog niet, dan krijg je een melding als je die aanzet onder Meldingen. Bij Alleen uitlezen en Adviseren zet hij hem niet zelf aan, maar meldt hij het wel.")}
          </span>
        </label>
        <div class="notice"${this.plugMissing_(device) ? "" : " hidden"} data-plug-missing="${index}">
          ${icons.warning}
          <span>${t("Kies de schakelaar, anders kan de coach hem niet aanhouden.")}</span>
        </div>`;
  }

  /**
   * Een vaatwasser aan een smart plug (v0.122.0): de schakelaar van die stekker en
   * het vinkje. De eigenaar op 15-10-2026: "bij het apparaat vaatwasser ook de optie
   * kunnen aanzetten dat hij nooit uit mag." Sinds v0.177.0 ook bij een vriezer,
   * koelkast, wasmachine en droger; het vermogen en de teller van de stekker gaan in
   * de gewone velden.
   */
  appliancePlugHtml_(device, index) {
    if (!canAlwaysOn(device) || isSmartPlug(device)) return "";
    const stekker = inTaal(plugFieldFor(device.type));
    return `
        <div class="block">
          <div class="block-title">${t("Stekker")}</div>
          <div class="row">
            <label>${stekker.label}</label>
            <dac-entity-picker data-entity-key="${stekker.key}" data-index="${index}"></dac-entity-picker>
            <span class="sub">${stekker.hint}</span>
          </div>
          ${this.alwaysOnHtml_(device, index)}
        </div>`;
  }

  /** Wat er over een entiteitveld bekend is: van het merk, of de schakelaar van een smart plug. */
  /**
   * Stroom en spanning van een apparaat (v0.168.0), allebei optioneel. Sven, 27-10-2026: "Bij losse
   * apparaten (smart plugs) evt ook spanning en stroom laten ingeven, welke je vervolgens op het dashboard
   * bij de nieuwe groep ook weer kunt laten weergeven." Niet bij een laadpaal en een thuisbatterij: die
   * telt de coach al zelf.
   */
  meetHtml_(device, index) {
    if (device?.type === "laadpaal" || device?.type === "thuisbatterij") return "";
    return MEET_VELDEN.map((veld) => {
      const v = inTaal(veld);
      return `
      <div class="row">
        <label>${v.label}</label>
        <dac-entity-picker data-entity-key="${v.key}" data-index="${index}"></dac-entity-picker>
        <span class="sub">${v.hint}</span>
      </div>`;
    }).join("");
  }

  entityField_(device, key) {
    const meet = MEET_VELDEN.find((veld) => veld.key === key);
    if (meet && device?.type !== "laadpaal" && device?.type !== "thuisbatterij") return meet;
    if (isSmartPlug(device)) return key === PLUG_SWITCH_FIELD.key ? PLUG_SWITCH_FIELD : undefined;
    if (canAlwaysOn(device) && key === PLUG_SWITCH_FIELD.key) return plugFieldFor(device.type);
    return brandEntityFields(device).find((field) => field.key === key);
  }

  /** Altijd aan zonder schakelaar: dan valt er niets aan te houden. */
  plugMissing_(device) {
    return canAlwaysOn(device) && Boolean(device.always_on) && !device.entities?.switch;
  }

  /** De energieteller; bij een smart plug in zijn eigen blok, anders onder de naam. */
  energyHtml_(device, index) {
    const stekker = isSmartPlug(device);
    // Met een vermogenssensor (die van een smart plug, v0.177.0) telt de coach daaruit.
    const machine = brandMeta(device)?.energyCounter && !device.entity;
    return `
            <div class="row">
              <label>${machine ? t("Energieteller") : t("Energieteller (optioneel)")}</label>
              <dac-entity-picker data-energy="${index}"></dac-entity-picker>
              <span class="sub">${
                stekker
                  ? t("De teller van de smart plug in kWh, als die er een heeft. Daarmee klopt het verbruik in je rapport tot op de komma; zonder wordt het afgeleid uit het gemiddelde vermogen.")
                  : machine
                  ? t("In kWh: de sensor Energieverbruik van de machine, of de teller van de smart plug waar hij aan hangt. Zonder vermogenssensor telt de coach hieruit wat een programma verbruikt en wat het kost; zonder allebei plant hij alleen op de duur.")
                  : t("De teller van dit apparaat in kWh, als die er is. Bij een laadpaal is dat de teller van alles wat hij ooit geladen heeft. Daarmee klopt het verbruik in je rapport tot op de komma en klopt het aantal kWh in het verslag na een laadbeurt; zonder wordt allebei afgeleid uit het gemiddelde vermogen.")
              }</span>
            </div>`;
  }

  /**
   * The entities this brand is steered through.
   *
   * Separate from the readings above: these are the ones that make something
   * happen, and the customer picking them should know that is what they are.
   */
  buttonsHtml_(device, index) {
    const buttons = brandButtons(device);
    if (!buttons.length) return "";

    const rows = buttons
      .map(
        (button) => `
        <div class="row">
          <label>${button.label}</label>
          <dac-entity-picker data-entity-key="${button.key}" data-index="${index}"></dac-entity-picker>
          <span class="sub">${button.hint}${button.needed ? ` ${t("Nodig zodra de coach mag sturen.")}` : ""}</span>
        </div>`
      )
      .join("");

    return `
      <div class="block">
        <div class="block-title">${t("Bediening")}</div>
        <p class="sub">${t("Wat er ingedrukt wordt om dit apparaat te laten lopen. Dit is wat de knoppen onder Handmatige besturing op het overzicht doen; de coach doet het nog niet uit zichzelf.")}</p>
        ${rows}
      </div>`;
  }

  /**
   * De programmatabel van dit apparaat, om aan te passen.
   *
   * De opgave van de fabrikant staat er als uitgangspunt; elke cel is te
   * wijzigen, een rij is weg te halen of toe te voegen, en "Opgaven
   * terugzetten" maakt het weer de fabriekstabel. Ernaast wat de coach bij
   * een echte beurt mat: dat wint van de tabel zodra het er is, en is per rij
   * te wissen als er met het verkeerde programma gemeten is. De eigenaar op
   * 06-09-2026: "ik wil dat kunnen aanpassen, wel moet hij dit als uitgangspunt
   * hebben", en "dat gaan meten en dan die waardes in kunnen vullen."
   *
   * Een gemeten rij staat op slot. De eigenaar op 07-09-2026, na de eerste echte
   * beurt: "er staan nog wel mijn dingen in; moeten we niet iets maken dat
   * als hij het gemeten heeft, dat dan geblokkeerd wordt tot je het wist, en
   * dat je het zelf kan invullen of toch iets overschrijven?" De velden tonen
   * dan wat er gemeten is en zijn niet te bewerken, want dat is waar de coach
   * mee rekent; "wissen" haalt de meting weg en geeft de eigen getallen terug,
   * "overnemen" maakt de meting de eigen opgave en haalt hem dan weg.
   */
  programsHtml_(device, index) {
    if (!PROGRAM_TYPES.includes(device.type) || !brandMeta(device)) return "";
    if (brandMeta(device).programOnMachine) return this.machineProgramsHtml_(device, index);

    const measured = measuredFor(this.draft_, device);
    const own = hasOwnPrograms(device);
    const manual = isManualProgram(device);
    const attr = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    const text = (value) => attr(value).replace(/>/g, "&gt;");

    // Bij een machine die haar programma's zelf noemt staan de namen vast en
    // komen de rijen van de machine; bij een domme vaatwasser typ je ze zelf.
    // De eigenaar op 06-09-2026: "bij Home Connect moet de naam geblokkeerd worden."
    const options = manual ? [] : programOptions(device, this.feed_);
    const vast = !manual;
    const rows = programRows(device, options)
      .map((program, row) => {
        const key = program.key || programKey(program.label);
        const meting = measured.get(key);
        const gemeten = meting
          ? [`${duration(meting.minutes)}`, `${getal(meting.kwh, 2)} kWh`,
             ...(Number(meting.peak_w) > 0 ? [t("piek {w} W", { w: Math.round(Number(meting.peak_w)) })] : [])].join(", ")
            + (Number(meting.runs) > 1 ? ` (${t("{n} beurten", { n: meting.runs })})` : "")
          : "";
        // De naam van de machine of uit de tabel, en dan alleen ter weergave vertaald: wat
        // de bewoner zelf typt en wat er bewaard wordt blijft zoals het is.
        const naam = vast
          ? `<span class="name">${text(t(program.label))}</span>`
          : `<input type="text" data-prog-field="label" data-index="${index}" data-row="${row}"
                   value="${attr(program.label)}" placeholder="${t("Naam")}" autocomplete="off" spellcheck="false">`;
        // Gemeten: de velden tonen de meting en staan op slot.
        const slot = meting ? " disabled" : "";
        const minuten = meting ? Math.round(Number(meting.minutes)) : program.minutes;
        const energie = meting ? Math.round(Number(meting.kwh) * 100) / 100 : program.kwh;
        const piek = meting ? Math.round(Number(meting.peak_w) || 0) : (program.peak_w ?? "");
        return `
      <tr${meting ? ' class="locked"' : ""}>
        <td>${naam}</td>
        <td class="tnum"><input type="number" min="1" max="1440" step="1" inputmode="numeric"${slot}
                   data-prog-field="minutes" data-index="${index}" data-row="${row}" value="${attr(minuten)}"> min</td>
        <td class="tnum"><input type="number" min="0" max="50" step="0.01" inputmode="decimal"${slot}
                   data-prog-field="kwh" data-index="${index}" data-row="${row}" value="${attr(energie)}"> kWh</td>
        <td class="tnum"><input type="number" min="0" max="20000" step="10" inputmode="numeric"${slot}
                   data-prog-field="peak_w" data-index="${index}" data-row="${row}" value="${attr(piek)}"> W</td>
        <td class="measured">${gemeten
          ? `<span>${gemeten}</span>
             <button type="button" class="link" data-prog-take="${key}" data-index="${index}" title="${t("De meting wordt je eigen opgave")}">${t("overnemen")}</button>
             <button type="button" class="link" data-prog-forget="${key}" data-index="${index}" title="${t("Terug naar je eigen getallen")}">${t("wissen")}</button>`
          : `<span class="none">${t("nog niet gemeten")}</span>`}</td>
        ${vast ? "" : `<td><button type="button" class="remove small" data-prog-remove="${row}" data-index="${index}" aria-label="${t("Programma verwijderen")}">${icons.trash}</button></td>`}
      </tr>`;
      })
      .join("");

    const gemetenUitleg = measured.size
      ? ` ${t("Een gemeten programma staat op slot en toont de meting, want daar rekent de coach mee. \"Wissen\" geeft je eigen getallen terug, \"overnemen\" maakt de meting je eigen opgave.")}`
      : "";
    const opgave = defaultPrograms(device).length > 0;
    const uitleg = (manual
      ? opgave
        ? t("Deze programma's kun je op de kaart kiezen; typ de namen zoals ze op je machine heten. Duur en verbruik zijn opgaven van de fabrikant als uitgangspunt; pas ze aan als je ze beter weet. Zodra een programma een keer gedraaid heeft op de vermogenssensor, rekent de coach met wat er gemeten is.")
        // Een wasmachine of droger heeft geen opgave vooraf (v0.124.0).
        : t("Deze programma's kun je op de kaart kiezen. Voeg de programma's toe die je gebruikt, met hoe lang ze duren en wat ze ongeveer verbruiken. Zodra een programma een keer gedraaid heeft op de vermogenssensor, rekent de coach met wat er gemeten is.")
      : options.length
        ? t("De programma's van je machine, zoals de select-entiteit ze noemt. De opgaven van de fabrikant zijn het uitgangspunt; pas ze aan als je ze beter weet. Zodra een programma een keer gedraaid heeft, rekent de coach met wat er bij jou gemeten is.")
        : t("Vul hierboven \"Programma kiezen\" in, dan komen hier de programma's van je machine te staan. Tot die tijd rekent de coach met de opgaven van de fabrikant hieronder.")) + gemetenUitleg;

    return `
      <div class="block">
        <div class="block-title">${t("Programma's")}</div>
        <p class="sub">${uitleg}</p>
        <div class="table-scroll">
          <table class="programs edit">
            <thead><tr><th>${t("Programma")}</th><th>${t("Duur")}</th><th>${t("Energie")}</th><th>${t("Piek")}</th><th>${t("Gemeten")}</th>${vast ? "" : "<th></th>"}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="prog-actions">
          ${vast ? "" : `<button type="button" data-prog-add="${index}">${icons.plus} ${t("Programma toevoegen")}</button>`}
          <button type="button" data-prog-reset="${index}"${own && opgave ? "" : " hidden"}>${t("Opgaven terugzetten")}</button>
        </div>
      </div>`;
  }

  /**
   * De programma's van een machine die ze zelf noemt en de duur zelf geeft (Miele,
   * v0.124.0): geen tabel vooraf, alleen wat de coach gemeten heeft, per
   * programma te wissen. De eigenaar op 15-10-2026 koos: plannen op de duur van
   * de machine, en na een beurt met de meting.
   */
  machineProgramsHtml_(device, index) {
    const measured = [...measuredFor(this.draft_, device).entries()];
    const text = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const uitleg = t("Het programma kies je op de machine. Zolang het klaarstaat geeft de machine de duur, en daarmee plant de coach; het verbruik weet hij dan nog niet. Na een beurt staat het programma hieronder met wat hij gemeten heeft, en dan rekent hij daarmee.");
    if (!measured.length) {
      return `
      <div class="block">
        <div class="block-title">${t("Programma's")}</div>
        <p class="sub">${uitleg} ${t("Er is nog niets gemeten.")}</p>
      </div>`;
    }
    const rows = measured
      .map(([key, meting]) => `
      <tr class="locked">
        <td><span class="name">${text(meting.label || key)}</span></td>
        <td class="tnum">${duration(Number(meting.minutes))}</td>
        <td class="tnum">${getal(meting.kwh, 2)} kWh</td>
        <td class="measured"><span>${Number(meting.runs) > 1 ? t("{n} beurten", { n: meting.runs }) : t("1 beurt")}</span>
          <button type="button" class="link" data-prog-forget="${text(key)}" data-index="${index}" title="${t("Deze meting weggooien")}">${t("wissen")}</button></td>
      </tr>`)
      .join("");
    return `
      <div class="block">
        <div class="block-title">${t("Programma's")}</div>
        <p class="sub">${uitleg}</p>
        <div class="table-scroll">
          <table class="programs">
            <thead><tr><th>${t("Programma")}</th><th>${t("Duur")}</th><th>${t("Energie")}</th><th>${t("Gemeten")}</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  }

  /** De rijen zoals ze nu op het scherm staan, als beginpunt voor een eigen tabel. */
  rowsFor_(device) {
    return programRows(device, isManualProgram(device) ? [] : programOptions(device, this.feed_));
  }

  /**
   * De opties van een select-entiteit komen met de feed, meestal net na de
   * eerste tekening. Verandert de lijst, dan de tabel opnieuw; anders niets,
   * want een herschildering gooit de cursor uit een veld.
   */
  onFeed_() {
    super.onFeed_();
    if (!this.draft_ || !this.rendered_) return;
    const sleutel = (this.draft_.devices ?? [])
      .filter((device) => PROGRAM_TYPES.includes(device.type) && !isManualProgram(device))
      .map((device) => programOptions(device, this.feed_).map((option) => option.value).join(","))
      .join("|");
    if (sleutel !== this.optiesSleutel_) {
      this.optiesSleutel_ = sleutel;
      this.paintDevices_();
    }
  }

  /**
   * Een meting wissen, meteen op de server: metingen zijn van de coach en
   * niet van dit concept, dus ze reizen niet mee met Opslaan.
   */
  async forgetMeasurement_(index, key) {
    const device = this.draft_?.devices?.[index];
    if (!device || !this.hass_) return;
    try {
      const saved = await this.hass_.callWS({
        type: "domotiapp_coach/device/measurements/clear",
        device_id: device.id,
        program: key,
      });
      this.draft_.program_measured = saved?.program_measured ?? [];
      this.saved_.program_measured = this.draft_.program_measured;
      this.paintDevices_();
    } catch (error) {
      console.warn("[COACH] kon de meting niet wissen", error);
    }
  }

  /**
   * Wat er naar de server gaat: een rij zonder naam of zonder duur is er een
   * die iemand half invulde, en die hoort het opslaan niet te blokkeren.
   */
  payload_(sections) {
    const clean = super.payload_(sections);
    const devices = Array.isArray(clean) ? clean : clean?.devices;
    for (const device of devices ?? []) {
      // De server wil bij een batterij een getal of niets, geen lege tekst.
      if (device.battery && typeof device.battery === "object") {
        for (const key of ["capacity_kwh", "max_charge_w", "max_discharge_w", "rte_percent"]) {
          const waarde = device.battery[key];
          device.battery[key] = waarde === "" || waarde === undefined || !Number.isFinite(Number(waarde)) || waarde === null
            ? null
            : Number(waarde);
        }
        device.battery.reserve_percent = Number(device.battery.reserve_percent) || 0;
      }
      if (!Array.isArray(device.programs)) continue;
      device.programs = device.programs
        .filter((program) => String(program.label ?? "").trim() && Number(program.minutes) >= 1)
        .map((program) => ({
          key: program.key || "",
          label: String(program.label).trim(),
          minutes: Math.round(Number(program.minutes)),
          kwh: Math.max(0, Number(program.kwh) || 0),
          peak_w: Math.max(0, Math.round(Number(program.peak_w) || 0)),
        }));
    }
    return clean;
  }

  /**
   * The Home Assistant device behind a brand that is steered per device.
   *
   * Easee's `action_command` takes a device id, not an entity, so the
   * integration's own device is picked here. The list comes from Home
   * Assistant's device registry, filtered to that integration -- typing a
   * device id by hand is not something to ask of anybody.
   */
  integrationHtml_(device, index) {
    const wanted = brandDevice(device);
    if (!wanted) return "";

    const found = this.integrationDevices_(wanted.domain);
    const options = found
      .map(
        (d) =>
          `<option value="${d.id}"${d.id === device.device_id ? " selected" : ""}>${d.label}</option>`
      )
      .join("");

    const empty = !found.length
      ? `<span class="sub warn">${t("Home Assistant kent nog geen {naam}. Installeer die integratie eerst.", { naam: wanted.label })}</span>`
      : "";

    return `
      <div class="row">
        <label for="hadev-${index}">${wanted.label}</label>
        <select id="hadev-${index}" data-field="device_id" data-index="${index}"${found.length ? "" : " disabled"}>
          <option value=""${device.device_id ? "" : " selected"}>${t("Kies je laadpaal…")}</option>
          ${options}
        </select>
        <span class="sub">${wanted.hint}</span>
        ${empty}
      </div>`;
  }

  /**
   * The words this brand wants for start, stop and reboot.
   *
   * Alleen de opdrachten die echt een woord zijn. Pauzeren en hervatten
   * schrijven een getal in de dynamische laderlimiet en hebben hier dus niets
   * te zoeken: een invulveld voor een woord dat nergens heen gaat, is een veld
   * waar iemand ooit iets in typt en zich afvraagt waarom er niets gebeurt.
   */
  actionsHtml_(device, index) {
    const actions = brandActions(device).filter((action) => action.fallback);
    if (!actions.length) return "";

    const brand = brandMeta(device);
    const fields = actions
      .map(
        (action) => `
        <div class="row">
          <label for="act-${index}-${action.key}">${action.label}</label>
          <input type="text" id="act-${index}-${action.key}"
                 data-action="${action.key}" data-index="${index}"
                 value="${(device.actions?.[action.key] ?? action.fallback).replace(/"/g, "&quot;")}"
                 placeholder="${action.fallback}" autocomplete="off"
                 autocapitalize="off" spellcheck="false">
        </div>`
      )
      .join("");

    return `
      <div class="block">
        <div class="block-title">${t("Opdrachten")}</div>
        <p class="sub">${t("Wat er naar <code>{dienst}</code> gestuurd wordt als <code>{veld}</code>. De ingevulde woorden zijn wat Easee vandaag gebruikt; wijkt jouw paal af, dan pas je ze hier aan. Pauzeren en hervatten staan er niet bij: die schrijven een getal in de dynamische laderlimiet en hebben geen woord nodig.", { dienst: brand.service, veld: brand.field })}</p>
        <div class="two commands">${fields}</div>
      </div>`;
  }

  /** Whether the coach may act on this device once it can. */
  /**
   * "Hangt op fase" (v0.169.0), bij elk apparaat behalve een laadpaal: die laadt op de fasen van de
   * auto. De eigenaar op 27-10-2026: "Zou bij álle apparaten er dus voor kiezen om handmatig de
   * betreffende fase in te vullen." Standaard Weet ik niet; de coach vult niets in. Tot dan had alleen
   * de batterij dit veld, en kreeg een apparaat bij een groep stil L1.
   */
  faseHtml_(device, index) {
    if (device.type === "laadpaal") return "";
    // In een huis met één fase is er niets te kiezen (v0.186.0, `drieFasen` in toepassing.js).
    if (!drieFasen(this.draft_)) return "";
    const fase = apparaatFase(device);
    return `
      <div class="row">
        <label for="phase-${index}">${t("Hangt op fase")}</label>
        <select id="phase-${index}" data-field="phase" data-index="${index}">
          ${faseKeuzes().map(([id, label]) => `<option value="${id}"${fase === id ? " selected" : ""}>${label}</option>`).join("")}
        </select>
        <span class="sub">${isBattery(device)
          ? t("Voor de zekeringbewaking: laadt de auto tegelijk, dan blijft de batterij onder wat die fase nog overlaat. Weet je het niet, dan telt de zwaarste fase.")
          : t("Voor de zekeringbewaking, en op de kaart Belastingen in je huis. Weet je het niet, dan telt de zwaarste fase.")}</span>
        ${this.fasetestHtml_(device, index, fase)}
      </div>`;
  }

  /**
   * De fasetest (v0.301.0): wat de coach mat, met Overnemen, en Meet de fase met de bewoner. De coach zet de fase
   * nooit zelf: Overnemen zet hem in het concept, en Opslaan doet de bewoner.
   */
  fasetestHtml_(device, index, fase) {
    if (!fasetestKan(this.draft_)) return "";
    const rij = (this.draft_.phase_measured ?? []).find((r) => r?.device === device.id);
    const stand = this.fasetest_.get(device.id) ?? {};
    const naam = (f) => (f === "drie" ? t("drie fasen") : String(f).toUpperCase());
    const delen = [];
    if (rij?.voorstel && !fase) {
      delen.push(`<span class="sub" data-fase-voorstel="${index}">${t("Gemeten: {fase}.", { fase: naam(rij.voorstel) })}</span>
        <button type="button" class="add" data-fase-over="${index}" data-fase="${rij.voorstel}">${t("Overnemen")}</button>`);
    } else if (rij?.voorstel && rij.voorstel !== fase) {
      delen.push(`<span class="sub" data-fase-voorstel="${index}">${t("Gemeten op {fase}", { fase: naam(rij.voorstel) })}</span>`);
    }
    const tekst = {
      aan: t("Zet hem nu aan."),
      uit: t("En zet hem nu weer uit."),
      klaar: stand.fasen?.length ? t("Gemeten: {fase}.", { fase: naam(stand.fasen[stand.fasen.length - 1]) }) : "",
      mislukt: t("Geen sprong gezien. Probeer het nog eens, en zet intussen niets anders aan of uit."),
    }[stand.stap];
    const bezig = stand.stap === "aan" || stand.stap === "uit";
    delen.push(`<button type="button" class="add" data-fase-test="${index}"${bezig ? " disabled" : ""}>${bezig ? t("Bezig…") : t("Meet de fase")}</button>`);
    if (tekst) delen.push(`<span class="sub" data-fase-stand="${index}">${tekst}</span>`);
    return `<div class="fasetest">${delen.join("")}</div>`;
  }

  /** De fasetest met de bewoner: starten, en elke seconde de stand opvragen tot hij klaar of mislukt is. */
  async fasetest_(index, start) {
    const device = this.draft_?.devices?.[index];
    if (!device || !this.hass_) return;
    try {
      const stand = await this.hass_.callWS({ type: "domotiapp_coach/phase_test", device_id: device.id, ...(start ? { action: "start" } : {}) });
      this.fasetest_.set(device.id, stand ?? {});
      if (stand?.rij) {
        const rijen = (this.draft_.phase_measured ?? []).filter((r) => r?.device !== device.id);
        this.draft_.phase_measured = [...rijen, stand.rij];
        if (this.saved_) this.saved_.phase_measured = this.draft_.phase_measured;
      }
      this.paintDevices_();
      clearTimeout(this.fasetestKlok_);
      if (stand?.stap === "aan" || stand?.stap === "uit") {
        this.fasetestKlok_ = setTimeout(() => this.fasetest_(index, false), 1000);
      }
    } catch (error) {
      console.warn("[COACH] fasetest", error);
    }
  }

  controlHtml_(device, index) {
    // Nothing to decide yet on an appliance whose brand is still unknown.
    if (brandsFor(device.type).length && !brandMeta(device)) return "";
    if (isSmartPlug(device) && !plugAppliance(device)) return "";
    // Alleen uitlezen (Growatt, v0.123.0; een vriezer, v0.125.0): geen vinkje,
    // maar wel zeggen waarom.
    if (isReadOnly(device)) {
      const wat = koelUitleg(device.type)
        || t("De coach leest deze batterij alleen uit: hoe vol hij is, wat hij laadt en ontlaadt, en zijn tellers. Sturen doet hij hem niet.");
      return `
      <div class="block">
        <div class="block-title">${t("Sturen")}</div>
        <p class="sub" data-read-only="${index}">${wat}</p>${this.faseHtml_(device, index)}
      </div>`;
    }

    const missing = missingForControl(device);
    // Eén vinkje, drie woorden. De eigenaar op 07-09-2026: "er is een verschil tussen
    // de coach mag aansturen en adviseren, want een domme vaatwasser kan de
    // coach helemaal niet aansturen maar wel adviseren." Wat de coach kan
    // bedienen stuurt hij; een programma-apparaat zonder startknop plant hij
    // en zegt hij wanneer; alles wat alleen op een meetstekker zit kan hij
    // hooguit noemen als er overschot is of de stroom goedkoop is. Staat het
    // vinkje uit, dan doet hij geen van drie en noemt hij het apparaat nergens.
    const manual = isManualProgram(device);
    const stuurbaar = canSteer(device);
    const kop = stuurbaar
      ? t("De coach mag dit apparaat aansturen")
      : manual
        ? t("De coach mag over dit apparaat adviseren")
        : t("De coach mag dit apparaat noemen");
    const uitleg = stuurbaar
      ? needsRelease(device)
        ? t("Hij komt dan op het overzicht te staan, met een vrijgaveknop en handmatige besturing, en de coach bedient hem zelf op het gunstigste moment.")
        : t("Hij komt dan op het overzicht te staan, met handmatige besturing, en de coach bedient hem zelf op het gunstigste moment.")
      : manual
        ? t("Hij heeft geen startknop, dus sturen kan de coach niet. Hij zegt op de kaart en op je telefoon wanneer je hem aan moet zetten, en meet via de vermogenssensor hoe lang een programma duurt en wat het verbruikt. Het apparaat komt dan op het overzicht te staan, met de vrijgaveknop en de programmakeuze.")
        : isSmartPlug(device)
          ? t("De coach plant dit apparaat niet. Met dit vinkje aan noemt hij het wel als je overschot hebt of de stroom goedkoop is; uit, dan volgt hij alleen het verbruik.")
          : t("Dit apparaat zit alleen op een meetstekker: de coach kan het niet sturen en niet plannen. Met dit vinkje aan noemt hij het wel als je overschot hebt of de stroom goedkoop is; uit, dan volgt hij alleen het verbruik.");
    // De groep waar het apparaat aan hangt, als er groepen zijn (Installatie).
    // De eerste woning, 22-09-2026: de paal en de batterij in de garage, op
    // een onderverdeelkast van 3x16 A onder een aansluiting van 3x25 A.
    // Sinds v0.101.5 onderverdeelkasten en groepen; `kind` staat er van
    // daarvoor nog niet bij, en dan heet het gewoon een groep.
    const groepen = (this.draft_?.installation?.circuits ?? []).filter((g) => g?.id);
    const soort = (g) => (g.kind === "kast" ? t("onderverdeelkast") : t("groep"));
    // Staat het apparaat bij een groep onder Groepen (Installatie), dan hangt het daaraan, en kiest de
    // bewoner dat daar (v0.168.0): één plek. Tot dan zei "Hangt aan" soms Hoofdkast voor de droger in
    // de groep Wasmachine & Droger.
    const viaGroep = groepen.find((g) => (g.devices ?? []).some((r) => r?.device === device.id));
    const groepHtml = viaGroep
      ? `
      <div class="row">
        <label>${t("Hangt aan")}</label>
        <span class="text">${String(viaGroep.name || viaGroep.id).replace(/&/g, "&amp;").replace(/</g, "&lt;")} (${soort(viaGroep)})</span>
        <span class="sub">${t("Gekozen bij Groepen, onder Installatie: daar staat dit apparaat bij deze groep.")}</span>
      </div>`
      : groepen.length
      ? `
      <div class="row">
        <label for="circuit-${index}">${t("Hangt aan")}</label>
        <select id="circuit-${index}" data-field="circuit" data-index="${index}">
          <option value=""${device.circuit ? "" : " selected"}>${t("Hoofdkast")}</option>
          ${groepen
            .map((g) => `<option value="${g.id}"${device.circuit === g.id ? " selected" : ""}>${g.name || g.id} (${soort(g)})</option>`)
            .join("")}
        </select>
        <span class="sub">${t("Voor de zekeringbewaking: de coach blijft onder deze zekering én onder alles wat erboven hangt, tot de hoofdkast.")}</span>
      </div>`
      : "";
    // Hoe een laadpaal laadt zonder planning, continu laden op en zon beginnen
    // vanaf stonden hier tot v0.114.0. Ze zijn van de bewoner en staan nu op de
    // kaart, onder Instellen (`voorkeur-velden.js`).
    // "Moet eerst vrijgegeven worden" stond hier tot v0.114.0 en staat nu op de
    // kaart, onder Instellen: de eigenaar op 12-10-2026, "Klopt helemaal".
    // Fasen wisselen, alleen bij een Alfen (v0.104.0). De eigenaar op
    // 30-09-2026: "alfen zegt zelf dat je fase wissel mag doen. Dus Easee houden
    // we zo en alfen passen we aan."
    const faseHtml = device.type === "laadpaal" && device.brand === "alfen" && stuurbaar
      ? `
      <label class="check" for="phases-${index}">
        <input type="checkbox" id="phases-${index}" data-field="phase_switching" data-index="${index}"
               ${device.phase_switching ? "checked" : ""}>
        <span>
          <strong>${t("Fasen wisselen")}</strong>
          ${t("Op zon laadt hij op één fase zolang het dak minder geeft dan drie fasen op hun laagst (4,1 kW), dus al vanaf 1,4 kW. Van het net laadt hij op drie fasen. Wisselen doet hij alleen als de auto stilstaat, en tijdens een beurt hooguit eens per tien minuten. Vul hiervoor ook Bruikbare fasen in. Alleen voor een auto die drie fasen kan.")}
        </span>
      </label>`
      : "";
    // Zonder accustand, in de goedkope uren (v0.185.0). De eigenaar op 30-10-2026: "De klant wilt
    // niet telkens de accustand doorgeven. gewoon vol vermogen laden in de goedkope uren. Dat moet
    // een instelling worden in de coach." Standaard uit.
    const blokHtml = device.type === "laadpaal" && stuurbaar
      ? `
      <label class="check" for="blok-${index}">
        <input type="checkbox" id="blok-${index}" data-field="goedkoop_blok" data-index="${index}"
               ${device.goedkoop_blok ? "checked" : ""}>
        <span>
          <strong>${t("Zonder accustand, in de goedkope uren")}</strong>
          ${t("Voor een auto die zijn accustand niet doorgeeft. De coach vraagt er nooit om, en laadt van het net alleen in het goedkoopste blok van het komende etmaal, op vol vermogen tot de auto zelf stopt. Zon gaat er altijd in, en Snel ook. De klaar-tijd telt dan niet: is de auto 's ochtends niet vol, dan is dat zo gekozen. Bij een dynamisch contract is het blok het goedkoopste uur, en dat is minder precies dan met een accustand.")}
        </span>
      </label>`
      : "";
    return `
      <div class="block">
      <div class="block-title">${t("Sturen")}</div>${groepHtml}${this.faseHtml_(device, index)}${faseHtml}${blokHtml}
      <label class="check" for="control-${index}">
        <input type="checkbox" id="control-${index}" data-field="controllable" data-index="${index}"
               ${device.controllable ? "checked" : ""}>
        <span>
          <strong>${kop}</strong>
          ${uitleg}
        </span>
      </label>
      <div class="notice"${missing.length ? "" : " hidden"} data-missing="${index}">
        ${icons.warning}
        <span>${missingSentence(missing)}</span>
      </div>
      </div>`;
  }

  /** Say on the spot what steering this device would still need. */
  paintMissing_(index) {
    const plug = this.$(`[data-plug-missing="${index}"]`);
    if (plug) plug.hidden = !this.plugMissing_(this.draft_.devices[index]);
    const notice = this.$(`[data-missing="${index}"]`);
    if (!notice) return;
    const missing = missingForControl(this.draft_.devices[index]);
    notice.hidden = !missing.length;
    if (missing.length) {
      notice.querySelector("span").textContent = missingSentence(missing);
    }
  }

  /** Keep the folded-shut line in step while the card is open. */
  paintSummary_(index) {
    const line = this.$(`[data-summary="${index}"]`);
    if (!line) return;
    const { text, warn } = this.summary_(this.draft_.devices[index]);
    line.textContent = text;
    line.classList.toggle("warn", warn);
  }

  /**
   * This device's name, with two of a kind told apart.
   *
   * Two dishwashers added without names are both "Vaatwasser", and this list is
   * where you would be deleting one of them.
   */
  labelFor_(device) {
    return deviceLabelMap(this.draft_?.devices).get(device.id) ?? deviceLabel(device);
  }

  /** Whether another device would read exactly the same on a list. */
  sharesLabel_(device) {
    const label = deviceLabel(device);
    return (this.draft_?.devices ?? []).some(
      (other) => other !== device && deviceLabel(other) === label
    );
  }

  /** Whether another device is already reading the same power sensor. */
  sharesSensor_(device) {
    return (this.draft_?.devices ?? []).some(
      (other) => other !== device && other.entity && other.entity === device.entity
    );
  }

  /**
   * Welke druk op de vrijgaveknop telt (v0.102.0), en sinds v0.204.0 op de
   * nu-startknop (`PRESS_KEYS`). De soorten komen van de knop zelf: een
   * event-entiteit zegt ze in `event_types`, een actiesensor in `options`. Leeg
   * is elke druk. Zonder knop geen keuze.
   */
  pressHtml_(device, index, key = "release_button") {
    const knop = device.entities?.[key];
    if (!knop) return "";
    const veld = PRESS_KEYS[key];
    const attr = this.hass_?.states?.[knop]?.attributes ?? {};
    const soorten = [...new Set([...(attr.event_types ?? attr.options ?? []), device[veld]].filter(Boolean))];
    const gekozen = device[veld] ?? "";
    return `
        <div class="row">
          <label for="press-${key}-${index}">${t("Welke druk")}</label>
          <select id="press-${key}-${index}" data-release-press="${veld}" data-index="${index}">
            <option value=""${gekozen ? "" : " selected"}>${t("Elke druk")}</option>
            ${soorten.map((s) => `<option value="${s}"${s === gekozen ? " selected" : ""}>${s}</option>`).join("")}
          </select>
          <span class="sub">${t("Bijvoorbeeld alleen een enkele druk, zodat dubbel drukken iets anders kan doen.")}</span>
        </div>`;
  }

  /** How a device reads when it is folded shut. */
  summary_(device) {
    // Whatever is missing outranks everything else: a device that cannot be
    // steered while it is set to be steered is the one thing worth saying on a
    // folded-shut line.
    const missing = missingForControl(device);
    if (missing.length) {
      const lijst = missingList(missing);
      return {
        text: missing.length > 1
          ? t("om te kunnen sturen ontbreken nog: {lijst}", { lijst })
          : t("om te kunnen sturen ontbreekt nog: {lijst}", { lijst }),
        warn: true,
      };
    }
    // De schakelaar van de eigen stekker als vrijgave: na de beurt zou de
    // stroom van de machine eraf gaan. De coach laat hem met rust, en dat hoort
    // de bewoner hier te lezen in plaats van te merken aan een dode vaatwasser.
    if (releaseOnOwnPlug(device, this.hass_?.entities).length) {
      return { text: t("de vrijgaveschakelaar is de stekker zelf en haalt de stroom eraf; de coach gebruikt hem niet"), warn: true };
    }
    // Een knop bij een schakelaar doet niets (v0.204.0): die hoort bij Vrijgaveknop of Nu-startknop.
    if (releaseSwitchIsButton(device).length) {
      return { text: t("bij een vrijgaveschakelaar staat een knop; zet die bij Vrijgaveknop of Nu-startknop"), warn: true };
    }
    if (brandsFor(device.type).length && !device.brand) {
      return { text: t("nog geen merk gekozen"), warn: true };
    }
    if (isSmartPlug(device) && !plugAppliance(device)) {
      return { text: t("nog niet gekozen wat eraan hangt"), warn: true };
    }
    if (this.plugMissing_(device)) {
      return { text: t("altijd aan, maar zonder schakelaar"), warn: true };
    }
    // Two devices on one power sensor means the energy flow counts those watts
    // twice, and the second bubble is a copy of the first. Almost always a
    // sensor picked in a hurry.
    if (device.entity && this.sharesSensor_(device)) {
      return { text: t("{entiteit} zit al op een ander apparaat", { entiteit: device.entity }), warn: true };
    }

    // The sensor is the one thing worth checking without opening the card: it is
    // what decides whether this device shows up in the energy flow. Not having
    // one is a fair choice rather than a mistake -- plenty of appliances are
    // worth steering without being metered -- so it is stated plainly and not
    // in the warning colour. The type only earns a place when the heading above
    // it is a name of the customer's own, otherwise it would say the same word
    // twice.
    // Een merk dat alleen uitgelezen wordt heeft geen vermogenssensor (v0.123.0).
    const what = device.entity
      || (isReadOnly(device) ? (KOELWAREN[device.type] ? t("meldingen") : t("alleen uitlezen"))
        : isSchema(device) ? t("laadschema") : t("geen vermogenssensor"));
    const merk = brandMeta(device)?.label;
    const brand = merk === undefined ? undefined : t(merk);
    const prefix = brand ?? ((device.name ?? "").trim() ? kindLabel(device) : "");
    const altijd = canAlwaysOn(device) && device.always_on ? ` · ${t("altijd aan")}` : "";
    return {
      text: `${prefix ? `${prefix} · ${what}` : what}${altijd}`,
      warn: false,
    };
  }

  /**
   * The cars that charge at this point.
   *
   * Their own little list rather than fields on the device, because a household
   * has one car or two and the coach needs different sums for each: a battery
   * of 58 kWh is not one of 77, and a car that can drop to one phase can follow
   * the sun far more closely than one that cannot.
   */
  /**
   * Wat de bewoner over zijn thuisbatterij zegt.
   *
   * Alles hier is van hem: hoe groot, hoeveel reserve, of er gehandeld mag
   * worden. Wat een sensor al zegt hoeft hij niet in te vullen, en wat niemand
   * zegt weet de coach niet: een leeg veld blijft leeg en wordt geen aanname.
   */
  /**
   * Wat de installateur over een airco invult (v0.119.0): wat hij trekt, van
   * het typeplaatje, voor wie geen vermogenssensor heeft. De temperatuur en
   * "alleen op zon" zijn van de bewoner, in Instellen achter de kaart.
   */
  aircoHtml_(device, index) {
    if (device?.type !== "airco" || !brandMeta(device)) return "";
    const waarde = device.airco?.power_w ?? "";
    return `
      <div class="block">
        <div class="block-title">${t("De airco")}</div>
        <div class="row">
          <label>${t("Vermogen van het typeplaatje (W)")}</label>
          <input type="number" inputmode="decimal" min="0" step="50" data-airco-field="power_w" data-index="${index}"
                 value="${waarde}" placeholder="${t("alleen zonder vermogenssensor")}">
          <span class="sub">${t("Wat de airco trekt als hij draait. Daaraan ziet de coach of er genoeg zon over is om hem aan te zetten. Met een vermogenssensor meet hij het zelf, en dan wint de meting. Staan er twee getallen op het plaatje, voor koelen en verwarmen, neem dan het hoogste.")}</span>
        </div>
      </div>`;
  }

  /** Het zelf geleerde rendement per vermogen (v0.191.0), dat tot dan in de pop-up van de batterij stond. */
  geleerdHtml_(device) {
    const geleerd = geleerdRendement(device, this.saved_?.battery_state);
    if (!geleerd) return "";
    return `
        <p class="sub">${t("Zelf geleerd: {pct}% heen en terug.", { pct: geleerd.rte })}</p>
        ${geleerd.laden ? `<p class="sub">${t("Laden: {punten}.", { punten: geleerd.laden })}</p>` : ""}
        ${geleerd.ontladen ? `<p class="sub">${t("Ontladen: {punten}.", { punten: geleerd.ontladen })}</p>` : ""}`;
  }

  batteryHtml_(device, index) {
    if (!isBattery(device) || !brandMeta(device)) return "";
    const b = { ...defaultBattery(device.brand), ...(device.battery ?? {}) };
    const getal = (key, attrs, placeholder) => `
      <input type="number" inputmode="decimal" ${attrs} data-bat-field="${key}" data-index="${index}"
             value="${b[key] ?? ""}" placeholder="${placeholder}">`;
    // Een Growatt (v0.123.0, sturen met een schema sinds v0.150.0): de capaciteit en
    // het laadvermogen. De integratie heeft er geen sensor voor, en de coach leert ze
    // allebei zelf; tot dan rekent hij met wat hier staat.
    if (isReadOnly(device) || isSchema(device)) {
      return `
      <div class="block">
        <div class="block-title">${t("De batterij")}</div>
        <div class="row">
          <label>${t("Capaciteit (kWh)")}</label>
          ${getal("capacity_kwh", 'min="0" step="0.1"', t("de inhoud van de accu"))}
          <span class="sub">${t("De integratie geeft hem niet door, dus vul hem hier in.")}</span>
        </div>
        ${isSchema(device) ? `
        <div class="two">
          <div class="row">
            <label>${t("Hoogste laadvermogen (W)")}</label>
            ${getal("max_charge_w", 'min="0" step="50"', t("bijvoorbeeld {n}", { n: 7500 }))}
          </div>
          <div class="row">
            <label>${t("Hoogste ontlaadvermogen (W)")}</label>
            ${getal("max_discharge_w", 'min="0" step="50"', t("bijvoorbeeld {n}", { n: 7500 }))}
          </div>
        </div>
        <p class="sub">${t("Het laadvermogen is wat hij van het net laadt op 100% in het laadschema. Leeg mag: de coach meet allebei zelf, en rekent met wat hij meet zodra hij genoeg heeft.")}</p>` : ""}
      </div>`;
    }
    const vink = (key, kop, uitleg) => `
      <label class="check" for="bat-${key}-${index}">
        <input type="checkbox" id="bat-${key}-${index}" data-bat-field="${key}" data-index="${index}"
               ${b[key] ? "checked" : ""}>
        <span><strong>${kop}</strong> ${uitleg}</span>
      </label>`;
    const tekst = (key, placeholder) => `
      <input type="text" data-bat-field="${key}" data-index="${index}" autocomplete="off"
             value="${String(b[key] ?? "").replace(/"/g, "&quot;")}" placeholder="${placeholder}">`;

    return `
      <div class="block">
        <div class="block-title">${t("De batterij")}</div>
        <div class="two">
          <div class="row">
            <label>${t("Capaciteit (kWh)")}</label>
            ${getal("capacity_kwh", 'min="0" step="0.1"', t("alleen zonder sensor"))}
          </div>
          <div class="row">
            <label>${t("Rendement heen en terug (%)")}</label>
            ${getal("rte_percent", 'min="30" max="100" step="0.1"', t("alleen zonder kWh-meter"))}
          </div>
        </div>
        <p class="sub">${t("Met het rendement rekent de coach uit of laden van het net loont: bij 75% moet het dure uur een derde duurder zijn dan het goedkope. Bij een vast contract zonder dal- en piektarief loont laden van het net nooit; dan bepaalt het rendement alleen of zon opslaan meer oplevert dan terugleveren. Met een kWh-meter op de batterij meet hij het zelf, en anders leert hij het uit wat de batterij laadt en ontlaadt; wat hij meet wint. Zonder rendement houdt hij alleen de meter op nul.")}</p>${this.geleerdHtml_(device)}
        <div class="two">
          <div class="row">
            <label>${t("Hoogste laadvermogen (W)")}</label>
            ${getal("max_charge_w", 'min="0" step="50"', t("bijvoorbeeld {n}", { n: 3500 }))}
          </div>
          <div class="row">
            <label>${t("Hoogste ontlaadvermogen (W)")}</label>
            ${getal("max_discharge_w", 'min="0" step="50"', t("bijvoorbeeld {n}", { n: 2500 }))}
          </div>
        </div>
        <p class="sub">${t("Wat de bewoner wil (de reserve, handelen, een keer per week vol, de vakantiestand, de auto helpen en de ventilator) staat sinds v0.114.0 op de kaart van de batterij, onder Instellen.")}</p>
      </div>
      <div class="block">
        <div class="block-title">${t("Hoe de coach hem aanstuurt")}</div>
        ${vink("power_invert", t("De vermogenssensor is positief bij ontladen."), t("Standaard leest de coach plus als laden."))}
        ${device.entities?.direction ? "" : vink("setpoint_invert", t("Het stuurgetal is positief bij ontladen."), t("Alleen van belang zonder aparte richting."))}
        <div class="two">
          <div class="row">
            <label>${t("Modus als de coach stuurt")}</label>
            ${tekst("control_mode", t("de keuze in de bedrijfsmodus"))}
          </div>
          <div class="row">
            <label>${t("Modus als de coach stopt")}</label>
            ${tekst("idle_mode", t("de keuze in de bedrijfsmodus"))}
          </div>
        </div>
        <p class="sub">${t("Stopt de coach, dan zet hij het vermogen op nul en geeft hij de batterij terug aan zijn eigen modus, zodat hij nooit op zijn laatste opdracht blijft staan.")}</p>
        ${vink("self_zero", t("De batterij doet zelf nul op de meter."), t("Staat standaard aan. Zet hem alleen uit bij een batterij zonder eigen meter in de meterkast; dan regelt de coach de meter via Home Assistant, en dat is trager. De coach zet hem in zijn eigen modus (hierboven: als de coach stopt) en kijkt mee. Hij neemt het alleen over voor laden van het net, handelen, als de laadpaal laadt, in de vakantiestand, bij de reserve en als de zekering krap wordt, en geeft hem na vijf rustige minuten terug. Stilstaan of alleen ontladen plant hij dan niet, want dat kan de batterij in zijn eigen stand niet."))}
      </div>
      ${this.herrekenHtml_(device, index)}`;
  }

  /**
   * "Opgeleverd" opnieuw uitrekenen vanaf een dag (v0.130.1). In de eerste
   * woning telde het kasboek van 22-09 tot 19-10-2026 teruglevering als € 0,
   * omdat de terugleverprijs onbekend was, en stond Opgeleverd te hoog. Eerst
   * laten zien wat het wordt, pas met Overnemen verandert er iets.
   */
  herrekenHtml_(device, index) {
    const stand = this.herrekend_?.get(device.id) ?? {};
    const kan = Boolean(stand.uit && !stand.uit.fout && stand.uit.dagen && !stand.uit.toegepast);
    return `
      <div class="block">
        <div class="block-title">${t("Opgeleverd opnieuw uitrekenen")}</div>
        <p class="sub">${t("Stond de terugleverprijs een tijd verkeerd of leeg, dan klopt Opgeleverd over die dagen niet. De coach rekent het opnieuw vanaf de dag die je kiest, met het contract zoals het nu is: uit de kwartieren van de meter en de batterij in zijn eigen opslag, en de accustand en de prijzen van toen. Eerst zie je wat het wordt; pas met Overnemen verandert er iets.")}</p>
        <div class="row">
          <label for="herreken-van-${index}">${t("Vanaf")}</label>
          <input type="date" id="herreken-van-${index}" data-herreken-van="${index}" value="${veilig(stand.van ?? "")}">
        </div>
        <div class="herreken-knoppen">
          <button type="button" class="add" data-herreken="${index}"${stand.bezig ? " disabled" : ""}>${stand.bezig ? t("Bezig…") : t("Uitrekenen")}</button>
          ${kan ? `<button type="button" class="add" data-herreken-over="${index}">${t("Overnemen")}</button>` : ""}
        </div>
        ${stand.uit ? `<p class="sub herreken-uit">${veilig(herrekenZin(stand.uit))}</p>` : ""}
      </div>`;
  }

  /** Vraag de coach om de herberekening; met `toepassen` neemt hij hem over. */
  async herreken_(index, toepassen) {
    const device = this.draft_?.devices?.[index];
    if (!device || !this.hass_) return;
    const stand = this.herrekend_.get(device.id) ?? {};
    if (!stand.van) {
      this.toast_(t("Kies eerst een dag."), false);
      return;
    }
    this.herrekend_.set(device.id, { ...stand, bezig: true });
    this.paintDevices_();
    try {
      const uit = await this.hass_.callWS({
        type: "domotiapp_coach/battery/recalculate", device_id: device.id, from: stand.van, apply: toepassen,
      });
      this.herrekend_.set(device.id, { van: stand.van, uit });
      if (uit?.toegepast) this.toast_(t("Opgeleverd is opnieuw uitgerekend"), true);
    } catch (error) {
      this.herrekend_.set(device.id, { van: stand.van, uit: { fout: t("Uitrekenen mislukt: {fout}", { fout: error?.message ?? error }) } });
    }
    this.paintDevices_();
  }

  carsHtml_(device, index) {
    if (!hasCars(device)) return "";

    const cars = device.cars ?? [];
    const rows = cars
      .map((car, slot) => {
        // Eerst het merk, dan de rest: het merk kiest welke velden er horen.
        // Een profiel van voor er merken waren heeft al een naam of een accu
        // en houdt zijn velden gewoon.
        const merkKeuze = `
          <div class="row">
            <label>${t("Merk")}</label>
            <select data-car-field="brand" data-car-index="${index}:${slot}">
              <option value=""${car.brand ? "" : " selected"}>${t("Kies een merk…")}</option>
              ${CAR_BRANDS.map((b) => `<option value="${b.id}"${car.brand === b.id ? " selected" : ""}>${b.label}</option>`).join("")}
            </select>
          </div>`;
        const bekend = Boolean(car.brand) || Boolean(car.name) || Number(car.capacity_kwh) > 0;
        if (!bekend) {
          return `
        <div class="car" data-car="${index}:${slot}">
          <div class="car-head">
            ${merkKeuze}
            <button type="button" class="remove" data-car-remove="${index}:${slot}" aria-label="${t("Auto verwijderen")}">${icons.trash}</button>
          </div>
        </div>`;
        }
        const tesla = car.brand === "tesla";
        const wekken = tesla
          ? `
          <div class="row">
            <label>${t("Wekknop")}</label>
            <dac-entity-picker data-car-wake="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${t("De knop \"Wake up\" van de Tesla-integratie. Een Tesla slaapt als hij niet laadt en meldt dan geen accustand; met deze knop kan de coach hem wekken. Bij het inpluggen doet hij dat altijd één keer, anders weet hij niet hoeveel er nog in moet.")}</span>
          </div>
`
          : "";
        return `
        <div class="car" data-car="${index}:${slot}">
          <div class="car-head">
            <input type="text" data-car-field="name" data-car-index="${index}:${slot}"
                   value="${(car.name ?? "").replace(/"/g, "&quot;")}"
                   placeholder="${t("Bijvoorbeeld: de blauwe")}" autocomplete="off">
            <button type="button" class="remove" data-car-remove="${index}:${slot}" aria-label="${t("Auto verwijderen")}">${icons.trash}</button>
          </div>
          ${merkKeuze}
          <div class="row">
            <label>${t("Accu (kWh)")}</label>
            <input type="number" min="0" max="500" step="1" inputmode="decimal"
                   data-car-field="capacity_kwh" data-car-index="${index}:${slot}"
                   value="${car.capacity_kwh || ""}" placeholder="${t("bijvoorbeeld {n}", { n: 58 })}">
            <span class="sub">${t("Tot hoever hij laadt staat op de kaart van de laadpaal, onder Instellen.")}</span>
          </div>
          <div class="row">
            <label>${t("Hoogste stroom (A)")}</label>
            <input type="number" min="0" max="100" step="1" inputmode="numeric"
                   data-car-field="max_amps" data-car-index="${index}:${slot}"
                   value="${car.max_amps || ""}" placeholder="${t("optioneel")}">
            <span class="sub">${t("Alleen invullen als de auto zelf lager blijft dan je paal aankan.")}</span>
          </div>
          <div class="row">
            <label>${t("Accupercentage van de auto")}</label>
            <dac-entity-picker data-car-entity="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${tesla
              ? t("De sensor \"Battery level\" van de Tesla-integratie. Daarmee weet de coach zelf hoeveel er nog in moet.")
              : t("Optioneel. Staat de auto in Home Assistant, wijs dan de sensor aan die zegt hoe vol hij is; dan weet de coach zelf hoeveel er nog in moet. Zonder deze vraagt hij het aan jou.")}</span>
          </div>
          <div class="row">
            <label>${t("Actieradius (optioneel)")}</label>
            <dac-entity-picker data-car-range="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${tesla
              ? t("De sensor \"Battery range\" van de Tesla-integratie. Dan staat er op de kaart hoeveel kilometer er in de accu zit in plaats van hoeveel kWh, en wat een laadbeurt aan kilometers opleverde.")
              : t("Zegt de auto in Home Assistant hoe ver hij nog komt, wijs die sensor dan aan. Dan staat er op de kaart hoeveel kilometer er in de accu zit in plaats van hoeveel kWh, en wat een laadbeurt aan kilometers opleverde. Werkt samen met het accupercentage hierboven.")}</span>
          </div>
          ${wekken}
          <div class="row">
            <label>${t("Laadstatus (optioneel)")}</label>
            <dac-entity-picker data-car-status="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${t("Zegt de auto in Home Assistant of hij laadt of in storing staat, wijs die sensor dan aan. Meldt hij een storing terwijl hij wacht, dan start de coach het laden even om hem eruit te halen.")}</span>
          </div>
          <div class="row">
            <label>${t("Locatie (optioneel)")}</label>
            <dac-entity-picker data-car-location="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${t("Zegt de auto waar hij is, dan gelooft de coach een paal niet die een auto meldt terwijl de auto ver van huis is: meer dan 250 m van het midden van Thuis, of de straal van de zone als die groter is. Leeg: de locatie van hetzelfde apparaat als het accupercentage.")}</span>
          </div>
          <div class="row">
            <label>${t("Kabel in de auto (optioneel)")}</label>
            <dac-entity-picker data-car-plug="${index}:${slot}"></dac-entity-picker>
            <span class="sub">${t("Zegt de auto zelf of er een kabel in zit, wijs die aan: een binaire sensor, of een sensor met tekst zoals Connected en Disconnected. Dan gelooft de coach een paal niet die een auto meldt terwijl er geen kabel in de auto zit. Leeg: een kabelsensor van hetzelfde apparaat als het accupercentage, als dat er een heeft.")}</span>
          </div>
          <label class="check" for="proef-${index}-${slot}">
            <input type="checkbox" id="proef-${index}-${slot}" data-car-proef="${index}:${slot}"
                   ${car.proefladen === false ? "" : "checked"}>
            <span>
              <strong>${t("Proefladen bij inpluggen")}</strong>
              ${t("Wacht de coach op een goedkoper uur, dan laadt hij eerst even om te zien of de auto stroom aanneemt. Lukt dat niet, dan probeert hij het opnieuw en meldt hij het als het niet lukt. Kost een paar cent.")}
            </span>
          </label>
          <div class="row">
            <label>${t("Laadt op")}</label>
            <div class="segmented three">
              ${CAR_PHASES.map(inTaal).map(
                (item) => `
                <button type="button" data-car-phases="${index}:${slot}:${item.id}"
                        aria-pressed="${(car.phases ?? "three") === item.id}">
                  <strong>${item.label}</strong>
                  ${item.blurb}
                </button>`
              ).join("")}
            </div>
          </div>
        </div>`;
      })
      .join("");

    return `
      <div class="block">
        <div class="block-title">${t("Auto's")}</div>
        <p class="sub">${t("Welke auto's hier laden. Op het overzicht kies je welke er op dat moment aan hangt, en de coach rekent met de accu en het aantal fasen van die auto. Een gast hoef je niet toe te voegen; die staat er altijd bij en laadt meteen.")}</p>
        <div class="cars">${rows}</div>
        <button class="add" type="button" data-car-add="${index}">${icons.plus} ${t("Auto toevoegen")}</button>
      </div>`;
  }

  paintDevices_() {
    const list = this.$("#device-list");
    const devices = this.draft_.devices ?? [];

    if (!devices.length) {
      list.innerHTML = `
        <section class="card empty">
          <div class="empty-mark">${icons.devices}</div>
          <h2>${t("Nog geen apparaten")}</h2>
          <p>${t("Voeg je laadpaal, warmtepomp of vaatwasser toe om te zien wanneer ze draaien en wat ze op dat moment vragen.")}</p>
        </section>`;
      return;
    }

    // De ruimtes (v0.105.0). Een apparaat hoort bij de ruimte die het aanwijst,
    // en anders bij "Zonder ruimte". Zonder ruimtes blijft de lijst zoals hij was.
    const ruimtes = this.draft_.rooms ?? [];
    const groepVan = (device) => (ruimtes.some((ruimte) => ruimte.id === device.room) ? device.room : "");
    // De pijltjes schuiven binnen de eigen groep: daar staan de buren op het scherm.
    const buur = (index, stap) => {
      let i = index + stap;
      while (i >= 0 && i < devices.length && groepVan(devices[i]) !== groepVan(devices[index])) i += stap;
      return i >= 0 && i < devices.length ? i : -1;
    };
    const kaarten = devices
      .map((device, index) => {
        const open = this.open_.has(device.id);
        const summary = this.summary_(device);
        return `
        <section class="card device${open ? " open" : ""}" data-index="${index}">
          <div class="device-head">
            <button class="toggle" type="button" data-toggle="${index}" aria-expanded="${open}">
              <span class="chip">${icons[deviceIcon(device)]}</span>
              <span class="head-body">
                <span class="name" data-title="${index}"></span>
                <span class="sub${summary.warn ? " warn" : ""}" data-summary="${index}"></span>
              </span>
              <span class="chev">${icons.chevronRight}</span>
            </button>
            ${
              devices.length > 1
                ? `<span class="move" role="group" aria-label="${t("Volgorde")}">
                <button type="button" data-move-dev="${index}" data-step="-1" aria-label="${t("Omhoog")}"${buur(index, -1) < 0 ? " disabled" : ""}>${icons.arrowLeft}</button>
                <button type="button" data-move-dev="${index}" data-step="1" aria-label="${t("Omlaag")}"${buur(index, 1) < 0 ? " disabled" : ""}>${icons.arrowRight}</button>
              </span>`
                : ""
            }
            <button class="remove" type="button" data-remove="${index}" aria-label="${t("Verwijderen")}">${icons.trash}</button>
          </div>
          <div class="fields"${open ? "" : " hidden"}>
            <div class="block">
            <div class="block-title">${t("Apparaat")}</div>
            <div class="two">
              <div class="row">
                <label>${t("Type")}</label>
                <select data-field="type" data-index="${index}">
                  ${DEVICE_TYPES.map(
                    (soort) => `<option value="${soort.id}"${soort.id === device.type ? " selected" : ""}>${t(soort.label)}</option>`
                  ).join("")}
                </select>
              </div>
              <div class="row">
                <label>${t("Eigen naam")}</label>
                <input type="text" data-field="name" data-index="${index}"
                       value="${(device.name ?? "").replace(/"/g, "&quot;")}"
                       placeholder="${device.type === "overig" || plugAppliance(device)?.id === "overig" ? t("Bijvoorbeeld: serverkast") : t("optioneel")}"
                       autocomplete="off">
                ${
                  this.sharesLabel_(device)
                    ? `<span class="sub">${t("Er staan er twee van dit type. Zonder eigen naam heten ze hier en op het overzicht \"{soort} 1\" en \"{soort} 2\"; met een naam weet je meteen welke welke is.", { soort: kindLabel(device) })}</span>`
                    : ""
                }
              </div>
            </div>
            ${
              ruimtes.length
                ? `<div class="row">
              <label>${t("Ruimte")}</label>
              <select data-field="room" data-index="${index}">
                <option value="">${t("Geen ruimte")}</option>
                ${ruimtes.map((ruimte) => `<option value="${veilig(ruimte.id)}"${ruimte.id === device.room ? " selected" : ""}>${veilig(ruimte.name || t("Nieuwe ruimte"))}</option>`).join("")}
              </select>
            </div>`
                : ""
            }
            ${isSmartPlug(device) ? "" : this.energyHtml_(device, index)}
            ${this.brandHtml_(device, index, "kop")}
            </div>
            ${this.brandHtml_(device, index, "rest")}
            ${this.carsHtml_(device, index)}
            ${this.batteryHtml_(device, index)}
            ${this.aircoHtml_(device, index)}
            ${this.controlHtml_(device, index)}
          </div>
        </section>`;
      });

    if (!ruimtes.length) {
      list.innerHTML = kaarten.join("");
    } else {
      const groepen = [...ruimtes.map((ruimte) => ({ ruimte, leden: [] })), { ruimte: null, leden: [] }];
      for (const [index, device] of devices.entries()) {
        (groepen.find((groep) => groep.ruimte?.id === groepVan(device)) ?? groepen.at(-1)).leden.push(index);
      }
      list.innerHTML = groepen
        .filter((groep) => groep.ruimte || groep.leden.length)
        .map((groep) => this.ruimteKop_(groep, ruimtes) + groep.leden.map((index) => kaarten[index]).join(""))
        .join("");
    }

    // Names are the customer's own text and the entity id comes from Home
    // Assistant, so neither goes in through innerHTML.
    for (const [index, device] of devices.entries()) {
      list.querySelector(`[data-title="${index}"]`).textContent = this.labelFor_(device);
      list.querySelector(`[data-summary="${index}"]`).textContent = this.summary_(device).text;
    }

    for (const input of list.querySelectorAll("[data-car-field]")) {
      const [index, slot] = input.dataset.carIndex.split(":").map(Number);
      const key = input.dataset.carField;
      input.addEventListener(input.tagName === "SELECT" ? "change" : "input", () => {
        const car = this.draft_.devices[index].cars[slot];
        if (key === "name") car[key] = input.value;
        else if (key === "brand") {
          car[key] = input.value;
          // Het merk kiest de velden, dus de kaart wordt opnieuw getekend.
          this.paintDevices_();
        }
        // Een leeg doel is geen doel van nul maar gewoon vol. Zonder deze regel
        // wordt het veld tijdens het wissen even 0, en dat weigert de server
        // (10 tot 100) met een foutmelding over iets wat de klant niet deed.
        else car[key] = Number(input.value) || 0;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-energy]")) {
      const index = Number(picker.dataset.energy);
      picker.filter = "all";
      picker.placeholder = t("Zoek een energieteller…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].energy_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].energy_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-entity]")) {
      const [index, slot] = picker.dataset.carEntity.split(":").map(Number);
      picker.filter = "all";
      picker.placeholder = t("Zoek het accupercentage…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].soc_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].soc_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-range]")) {
      const [index, slot] = picker.dataset.carRange.split(":").map(Number);
      picker.filter = "distance";
      picker.placeholder = t("Zoek de actieradius…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].range_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].range_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-status]")) {
      const [index, slot] = picker.dataset.carStatus.split(":").map(Number);
      picker.filter = "all";
      picker.placeholder = t("Zoek de laadstatus…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].status_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].status_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-location]")) {
      const [index, slot] = picker.dataset.carLocation.split(":").map(Number);
      picker.filter = "all";
      picker.placeholder = t("Zoek de locatie van de auto…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].location_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].location_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-plug]")) {
      const [index, slot] = picker.dataset.carPlug.split(":").map(Number);
      picker.filter = "all";
      picker.placeholder = t("Zoek de kabelsensor van de auto…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].plug_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].plug_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const box of list.querySelectorAll("[data-car-proef]")) {
      const [index, slot] = box.dataset.carProef.split(":").map(Number);
      box.addEventListener("change", () => {
        this.draft_.devices[index].cars[slot].proefladen = box.checked;
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("[data-car-wake]")) {
      const [index, slot] = picker.dataset.carWake.split(":").map(Number);
      picker.filter = "all";
      picker.placeholder = t("Zoek de wekknop…");
      picker.stateFeed = this.feed_;
      picker.value = this.draft_.devices[index].cars[slot].wake_entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        this.draft_.devices[index].cars[slot].wake_entity = ev.detail.value;
        this.syncSaveBar_();
      });
    }

    for (const button of list.querySelectorAll("[data-car-phases]")) {
      const [index, slot, phases] = button.dataset.carPhases.split(":");
      button.addEventListener("click", () => {
        this.draft_.devices[Number(index)].cars[Number(slot)].phases = phases;
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }

    for (const button of list.querySelectorAll("[data-car-add]")) {
      button.addEventListener("click", () => {
        const device = this.draft_.devices[Number(button.dataset.carAdd)];
        device.cars ??= [];
        device.cars.push({
          id: `car-${Math.random().toString(36).slice(2, 9)}`,
          name: "",
          capacity_kwh: 0,
          target_percent: 100,
          phases: "three",
          max_amps: 0,
          soc_entity: "",
          range_entity: "",
          brand: "",
          wake_entity: "",
          wake_mode: "manual",
          status_entity: "",
          location_entity: "",
          plug_entity: "",
          proefladen: true,
        });
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }

    for (const button of list.querySelectorAll("[data-car-remove]")) {
      const [index, slot] = button.dataset.carRemove.split(":").map(Number);
      button.addEventListener("click", () => {
        this.draft_.devices[index].cars.splice(slot, 1);
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }

    for (const veld of list.querySelectorAll("[data-herreken-van]")) {
      const device = devices[Number(veld.dataset.herrekenVan)];
      veld.addEventListener("change", () => {
        // Een andere dag: wat er stond hoort bij de vorige.
        this.herrekend_.set(device.id, { van: veld.value });
        this.paintDevices_();
      });
    }
    for (const knop of list.querySelectorAll("[data-herreken]")) {
      knop.addEventListener("click", () => this.herreken_(Number(knop.dataset.herreken), false));
    }
    for (const knop of list.querySelectorAll("[data-herreken-over]")) {
      knop.addEventListener("click", () => this.herreken_(Number(knop.dataset.herrekenOver), true));
    }
    for (const knop of list.querySelectorAll("[data-fase-test]")) {
      knop.addEventListener("click", () => this.fasetest_(Number(knop.dataset.faseTest), true));
    }
    for (const knop of list.querySelectorAll("[data-fase-over]")) {
      knop.addEventListener("click", () => {
        const device = devices[Number(knop.dataset.faseOver)];
        device.phase = knop.dataset.fase;
        if (device.battery) {
          device.battery = { ...device.battery, phase: ["l1", "l2", "l3"].includes(device.phase) ? device.phase : "" };
        }
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }

    for (const toggle of list.querySelectorAll("[data-toggle]")) {
      toggle.addEventListener("click", () => {
        const { id } = devices[Number(toggle.dataset.toggle)];
        if (this.open_.has(id)) this.open_.delete(id);
        else this.open_.add(id);
        this.paintDevices_();
      });
    }

    for (const picker of list.querySelectorAll("dac-entity-picker[data-power]")) {
      const index = Number(picker.dataset.index);
      picker.filter = "power";
      picker.placeholder = t("Zoek een vermogenssensor…");
      picker.stateFeed = this.feed_;
      picker.value = devices[index].entity ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        const device = this.draft_.devices[index];
        device.entity = ev.detail.value;
        // Stroom en spanning van hetzelfde apparaat erbij, als die er zijn en nog niets gekozen is (v0.168.0).
        const erbij = device.type === "laadpaal" || device.type === "thuisbatterij"
          ? {} : meetVanzelf(device, this.hass_?.entities, this.hass_?.states);
        if (Object.keys(erbij).length) {
          device.entities = { ...(device.entities ?? {}), ...erbij };
          this.paintDevices_();
        }
        this.paintSummary_(index);
        this.syncSaveBar_();
      });
    }

    for (const picker of list.querySelectorAll("dac-entity-picker[data-entity-key]")) {
      const index = Number(picker.dataset.index);
      const key = picker.dataset.entityKey;
      // Not a power filter: a status or a limit is anything but watts, and the
      // filter is a ranking rather than a restriction anyway. Een veld dat om
      // een select vraagt zet die bovenaan.
      picker.filter = this.entityField_(this.draft_.devices[index], key)?.filter ?? "all";
      picker.placeholder = t("Zoek een entiteit…");
      picker.stateFeed = this.feed_;
      // A charger reports its status in English keys whatever the language Home
      // Assistant is set to, so the check "is this the right sensor?" is only
      // useful if it reads the same here as on the overview.
      const meta = this.entityField_(devices[index], key);
      picker.values = meta?.values;
      picker.format = meta?.format;
      picker.value = devices[index].entities?.[key] ?? "";
      picker.addEventListener("dac-entity-change", (ev) => {
        const device = this.draft_.devices[index];
        device.entities = { ...(device.entities ?? {}), [key]: ev.detail.value };
        this.paintMissing_(index);
        this.paintSummary_(index);
        this.syncSaveBar_();
        // Een andere knop heeft andere soorten druk.
        if (PRESS_KEYS[key]) {
          device[PRESS_KEYS[key]] = "";
          this.paintDevices_();
        }
        // De accustand van een Growatt: de rest van hetzelfde apparaat erbij (v0.123.0).
        if (key === "soc" && device.brand === "growatt") {
          const erbij = growattVanzelf(device, this.hass_?.entities);
          if (Object.keys(erbij).length) {
            device.entities = { ...device.entities, ...erbij };
            this.paintDevices_();
          }
        }
      });
    }

    for (const keuze of list.querySelectorAll("select[data-release-press]")) {
      const index = Number(keuze.dataset.index);
      keuze.addEventListener("change", () => {
        this.draft_.devices[index][keuze.dataset.releasePress || "release_press"] = keuze.value;
        this.syncSaveBar_();
      });
    }

    for (const input of list.querySelectorAll("[data-action]")) {
      const index = Number(input.dataset.index);
      const key = input.dataset.action;
      input.addEventListener("input", () => {
        const device = this.draft_.devices[index];
        device.actions = { ...(device.actions ?? {}), [key]: input.value.trim() };
        this.syncSaveBar_();
      });
    }

    for (const el of list.querySelectorAll("[data-field]")) {
      const index = Number(el.dataset.index);
      const field = el.dataset.field;
      const event = el.type === "checkbox" ? "change" : el.tagName === "SELECT" ? "change" : "input";

      el.addEventListener(event, () => {
        const device = this.draft_.devices[index];

        if (field === "controllable") {
          device.controllable = el.checked;
        } else if (field === "always_on") {
          device.always_on = el.checked;
        } else if (field === "phase_switching") {
          device.phase_switching = el.checked;
        } else if (field === "goedkoop_blok") {
          device.goedkoop_blok = el.checked;
        } else {
          device[field] = el.value;
        }
        // De fase van een batterij stond tot v0.169.0 in `battery.phase`; die volgt mee, anders telt
        // een oude L3 nog na "Weet ik niet".
        if (field === "phase" && device.battery) {
          device.battery = { ...device.battery, phase: ["l1", "l2", "l3"].includes(el.value) ? el.value : "" };
        }
        // Een batterij krijgt bij het kiezen van zijn merk de woorden mee die
        // in zijn bedrijfsmodus horen. Wat de bewoner zelf al invulde blijft.
        if (isBattery(device) && (field === "brand" || field === "type")) {
          device.battery = { ...defaultBattery(device.brand), ...(device.battery ?? {}) };
          const merk = defaultBattery(device.brand);
          if (!device.battery.control_mode) device.battery.control_mode = merk.control_mode;
          if (!device.battery.idle_mode) device.battery.idle_mode = merk.idle_mode;
          // Alleen uitlezen (Growatt, v0.123.0): niet sturen, en geen sensor
          // laten staan die hier geen veld heeft.
          Object.assign(device, alleenUitlezen(device));
        }
        // Een vriezer of koelkast stuurt de coach niet (v0.125.0): dan ook niet op het
        // overzicht als iets om te sturen.
        if (!isBattery(device) && isReadOnly(device) && (field === "brand" || field === "type")) {
          device.controllable = false;
        }

        if (field === "controllable" || field === "device_id" || field === "always_on") {
          this.paintMissing_(index);
          this.paintSummary_(index);
        }

        if (field === "type" || field === "brand" || field === "room" || field === "appliance") {
          // Both decide which fields belong here at all, so the card is redrawn.
          // The name field is not: redrawing on every keystroke would throw the
          // caret away.
          this.paintDevices_();
        } else if (field === "name") {
          list.querySelector(`[data-title="${index}"]`).textContent = this.labelFor_(device);
          this.paintSummary_(index);
        }

        this.syncSaveBar_();
      });
    }

    for (const button of list.querySelectorAll("[data-remove]")) {
      button.addEventListener("click", () => this.askRemove_(Number(button.dataset.remove)));
    }

    // De volgorde van de lijst, met pijltjes (v0.103.0). De bewoner van de eerste
    // woning op 30-09-2026: "zelf slepen op de volgorde die je wil." Pijltjes en
    // geen slepen, zoals op het overzicht sinds v0.102.1 (docs/paneel.md).
    for (const button of list.querySelectorAll("[data-move-dev]")) {
      button.addEventListener("click", () => {
        const van = Number(button.dataset.moveDev);
        const naar = buur(van, Number(button.dataset.step));
        if (naar < 0) return;
        [devices[van], devices[naar]] = [devices[naar], devices[van]];
        this.paintDevices_();
        this.syncSaveBar_();
        // De focus blijft bij het apparaat dat schoof, zodat nog een tik hem verder zet.
        this.$(`#device-list [data-move-dev="${naar}"][data-step="${button.dataset.step}"]`)?.focus();
      });
    }

    // De koppen van de ruimtes (v0.105.0): de naam verandert bij elke toets,
    // zonder de lijst opnieuw te tekenen (dan was de cursor weg); de keuzelijsten
    // bij de apparaten krijgen de nieuwe naam meteen mee.
    for (const veld of list.querySelectorAll("[data-room-name]")) {
      veld.addEventListener("input", () => {
        const ruimte = ruimtes[Number(veld.dataset.roomName)];
        ruimte.name = veld.value;
        for (const optie of list.querySelectorAll(`select[data-field="room"] option[value="${CSS.escape(ruimte.id)}"]`)) {
          optie.textContent = ruimte.name || t("Nieuwe ruimte");
        }
        this.syncSaveBar_();
      });
    }
    for (const knop of list.querySelectorAll("[data-move-room]")) {
      knop.addEventListener("click", () => {
        const van = Number(knop.dataset.moveRoom);
        const naar = van + Number(knop.dataset.step);
        if (naar < 0 || naar >= ruimtes.length) return;
        [ruimtes[van], ruimtes[naar]] = [ruimtes[naar], ruimtes[van]];
        this.paintDevices_();
        this.syncSaveBar_();
        this.$(`#device-list [data-move-room="${naar}"][data-step="${knop.dataset.step}"]`)?.focus();
      });
    }
    // Een ruimte weg: de apparaten erin blijven, zonder ruimte. Niets om te
    // bevestigen, want er gaat niets verloren dat Ongedaan maken niet terugzet.
    for (const knop of list.querySelectorAll("[data-remove-room]")) {
      knop.addEventListener("click", () => {
        const [weg] = ruimtes.splice(Number(knop.dataset.removeRoom), 1);
        for (const device of devices) if (device.room === weg.id) device.room = "";
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }

    // De instellingen van een thuisbatterij. Een leeg getal is "niet ingevuld"
    // en geen nul: de coach rekent nooit met een capaciteit of een rendement
    // dat niemand heeft opgegeven.
    for (const el of list.querySelectorAll("[data-bat-field]")) {
      const index = Number(el.dataset.index);
      const key = el.dataset.batField;
      const vink = el.type === "checkbox";
      el.addEventListener(vink || el.tagName === "SELECT" ? "change" : "input", () => {
        const device = this.draft_.devices[index];
        device.battery = { ...defaultBattery(device.brand), ...(device.battery ?? {}) };
        if (vink) device.battery[key] = el.checked;
        else if (el.type === "number") device.battery[key] = el.value === "" ? null : Number(el.value);
        else device.battery[key] = el.value;
        this.syncSaveBar_();
      });
    }

    // Het typeplaatje van een airco (v0.119.0). Leeg is "niet ingevuld", geen nul.
    for (const el of list.querySelectorAll("[data-airco-field]")) {
      const index = Number(el.dataset.index);
      el.addEventListener("input", () => {
        const device = this.draft_.devices[index];
        device.airco = { ...(device.airco ?? {}), [el.dataset.aircoField]: el.value === "" ? null : Number(el.value) };
        this.syncSaveBar_();
      });
    }

    // De programmatabel. De eerste wijziging aan een fabriekstabel maakt er
    // een eigen tabel van; "Opgaven terugzetten" maakt hem weer leeg.
    for (const el of list.querySelectorAll("[data-prog-field]")) {
      const index = Number(el.dataset.index);
      const row = Number(el.dataset.row);
      const field = el.dataset.progField;
      el.addEventListener("input", () => {
        const device = this.draft_.devices[index];
        if (!hasOwnPrograms(device)) device.programs = this.rowsFor_(device);
        const program = device.programs[row];
        if (!program) return;
        if (field === "label") {
          program.label = el.value;
        } else {
          const n = Number(el.value);
          program[field] = Number.isFinite(n) ? n : 0;
        }
        // Zichtbaar zodra er iets van de opgave afwijkt.
        list.querySelector(`[data-prog-reset="${index}"]`)?.removeAttribute("hidden");
        this.syncSaveBar_();
      });
    }
    for (const button of list.querySelectorAll("[data-prog-remove]")) {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.index);
        const row = Number(button.dataset.progRemove);
        const device = this.draft_.devices[index];
        device.programs = this.rowsFor_(device).filter((_, i) => i !== row);
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }
    for (const button of list.querySelectorAll("[data-prog-add]")) {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.progAdd);
        const device = this.draft_.devices[index];
        device.programs = [
          ...this.rowsFor_(device),
          { key: "", label: "", minutes: 120, kwh: 1, peak_w: 2000 },
        ];
        this.paintDevices_();
        this.syncSaveBar_();
        list.querySelector(`[data-prog-field="label"][data-index="${index}"][data-row="${device.programs.length - 1}"]`)?.focus();
      });
    }
    for (const button of list.querySelectorAll("[data-prog-reset]")) {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.progReset);
        this.draft_.devices[index].programs = [];
        this.paintDevices_();
        this.syncSaveBar_();
      });
    }
    for (const button of list.querySelectorAll("[data-prog-forget]")) {
      button.addEventListener("click", () =>
        this.forgetMeasurement_(Number(button.dataset.index), button.dataset.progForget)
      );
    }
    for (const button of list.querySelectorAll("[data-prog-take]")) {
      button.addEventListener("click", () =>
        this.takeMeasurement_(Number(button.dataset.index), button.dataset.progTake)
      );
    }
  }

  /**
   * De meting wordt de eigen opgave: duur, energie en piek in de rij, en dan
   * de meting weg. Het verloop per vijf minuten gaat daarbij verloren; dat
   * kent de tabel niet. De rij gaat mee met Opslaan, de meting is meteen weg.
   */
  async takeMeasurement_(index, key) {
    const device = this.draft_?.devices?.[index];
    if (!device) return;
    const meting = measuredFor(this.draft_, device).get(key);
    if (!meting) return;
    if (!hasOwnPrograms(device)) device.programs = this.rowsFor_(device);
    const program = device.programs.find((p) => (p.key || programKey(p.label)) === key);
    if (!program) return;
    program.minutes = Math.max(1, Math.round(Number(meting.minutes) || 0));
    program.kwh = Math.round((Number(meting.kwh) || 0) * 100) / 100;
    if (Number(meting.peak_w) > 0) program.peak_w = Math.round(Number(meting.peak_w));
    await this.forgetMeasurement_(index, key);
    this.syncSaveBar_();
  }

  /**
   * Ask before a device disappears.
   *
   * The bin sits right next to the line you tap to open a device, so the tap
   * that removes something is exactly the tap you make by accident -- and a
   * device carries a screen full of entities somebody sat down to fill in.
   *
   * The question is asked once and then it is done: a confirmation followed by
   * a save bar is the same question twice, and it leaves the customer looking at
   * a screen that still lists what they just deleted.
   */
  askRemove_(index) {
    const device = this.draft_.devices[index];
    // The bin is already unclickable for a customer; this is the second lock,
    // because from here removal goes straight through to Home Assistant.
    if (!device || !this.canEdit_()) return;

    this.removing_ = device.id;
    this.$("#confirm-title").textContent = this.labelFor_(device);
    this.$("#confirm-sub").textContent = this.storedDevices_().some(
      (stored) => stored.id === device.id
    )
      ? t("Dit apparaat verdwijnt uit de lijst, met alles wat je eraan gekoppeld hebt en met zijn schema. Verwijderen gaat meteen door en is niet terug te draaien.")
      : t("Dit apparaat is nog niet opgeslagen, dus het verdwijnt gewoon weer uit de lijst.");
    openSheet(this.$("#confirm"));
  }

  /** The devices as Home Assistant has them, without anything unsaved. */
  storedDevices_() {
    return this.saved_?.devices ?? [];
  }

  /** Remove the device the dialog was opened for, by id rather than position. */
  confirmRemove_() {
    const id = this.removing_;
    const index = this.draft_.devices.findIndex((device) => device.id === id);
    this.$("#confirm").close();
    this.removing_ = null;
    if (index < 0) return;

    this.draft_.devices.splice(index, 1);
    this.paintDevices_();
    this.syncSaveBar_();

    // A device that was never saved has nothing to remove on the other end --
    // dropping it from the draft is the whole job, and there is nothing left to
    // press a save button for.
    const stored = this.storedDevices_();
    if (!stored.some((device) => device.id === id)) return;

    // Built from what is stored rather than from the draft, so a half-filled
    // entity somewhere else on the screen does not get saved along with it.
    this.persist_(
      { devices: stored.filter((device) => device.id !== id) },
      t("Apparaat verwijderd")
    );
  }
}

DacViewDevices.css = /* css */ `
  /* Het blok zelf staat in editorCss (editor-base.js), voor elk scherm. */
  .block button.add { margin-top: 4px; }
  .herreken-knoppen { display: flex; flex-wrap: wrap; gap: 8px; }
  /* De fasetest bij Hangt op fase (v0.301.0): wat de coach mat, Overnemen en Meet de fase op een regel. */
  .fasetest { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
  .fasetest .sub { margin: 0; }
  .herreken-uit { color: var(--dac-ink-2) !important; }

  /* ---- auto's bij een laadpaal ----
     Elk profiel in een eigen kader, want het zijn losse dingen met dezelfde
     velden; zonder kader lopen twee auto's in elkaar over. */
  .cars { display: grid; gap: 12px; margin-top: 12px; }
  .car {
    display: grid;
    gap: 12px;
    padding: 14px;
    border-radius: var(--dac-radius-sm);
    border: 1px solid var(--dac-border);
    background: rgba(var(--dac-veil),0.022);
  }
  .car-head { display: flex; align-items: center; gap: 10px; }
  .car-head input { flex: 1 1 auto; min-width: 0; }
  .car-head button.remove {
    flex: 0 0 auto;
    width: 40px; height: 40px;
    display: grid; place-items: center;
    border-radius: var(--dac-radius-sm);
    border: 1px solid var(--dac-border);
    background: transparent;
    color: var(--dac-ink-3);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .car-head button.remove:hover { color: var(--dac-bad); border-color: rgba(208,59,59,0.5); }
  .car-head button.remove .icon { width: 16px; height: 16px; }

  .segmented.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  @media (max-width: 720px) { .segmented.three { grid-template-columns: minmax(0, 1fr); } }

  ${editorCss}
  ${sheetCss}

  #device-list { display: flex; flex-direction: column; gap: 12px; }

  /* The programme table is wider than a phone; it scrolls inside its own box
     rather than making the page scroll sideways. */
  .table-scroll { overflow-x: auto; overscroll-behavior-x: contain; margin-top: 8px; }
  table.programs {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    white-space: nowrap;
  }
  table.programs th, table.programs td {
    padding: 7px 14px 7px 0;
    text-align: left;
    border-bottom: 1px solid var(--dac-border);
  }
  table.programs th {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--dac-ink-3);
  }
  table.programs td { color: var(--dac-ink-2); }
  table.programs td:first-child { color: var(--dac-ink); font-weight: 500; }
  table.programs tr:last-child td { border-bottom: 0; }
  /* De bewerkbare tabel: kleine velden, want er staan er zes op een rij. */
  table.programs.edit input, table.programs.edit select {
    padding: 6px 8px; min-height: 36px; font-size: 13px; width: 5.5em;
  }
  table.programs.edit input[data-prog-field="label"] { width: 11em; }
  table.programs.edit .name { color: var(--dac-ink); font-weight: 500; }
  table.programs.edit td.measured { color: var(--dac-ink-3); }
  /* Een gemeten rij: de velden tonen de meting en staan op slot. */
  table.programs.edit tr.locked input[disabled] {
    opacity: 0.65; color: var(--dac-ink-2); cursor: not-allowed;
  }
  table.programs.edit td.measured .none { font-style: italic; }
  table.programs.edit button.link {
    background: none; border: 0; padding: 0 4px; color: var(--dac-accent-hi);
    font: inherit; font-size: 12.5px; cursor: pointer; text-decoration: underline;
  }
  table.programs.edit button.remove.small {
    width: 32px; height: 32px; display: grid; place-items: center;
    border-radius: var(--dac-radius-sm); border: 1px solid var(--dac-border);
    background: transparent; color: var(--dac-ink-3); cursor: pointer;
  }
  table.programs.edit button.remove.small svg { width: 16px; height: 16px; }
  .prog-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .prog-actions button {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 8px 12px; border-radius: var(--dac-radius-sm);
    border: 1px solid var(--dac-border-hi); background: rgba(var(--dac-veil),0.04);
    color: var(--dac-ink); font: inherit; font-size: 13px; cursor: pointer;
  }
  .prog-actions button svg { width: 14px; height: 14px; }
  .prog-actions button[hidden] { display: none; }

  /* Folded shut a device is one line, so the card is only as tall as that line;
     open, it gets the room its fields need. */
  section.card.device { padding: 12px 12px 12px 14px; }
  section.card.device.open { padding-bottom: 20px; }
  .device .fields[hidden] { display: none; }
  /* De rijen onder een vinkje van de batterij (reserve, de dag van de volle
     beurt, de vakantiestand). Zonder deze regel won display: grid van .row
     het van hidden, en stond "Hoogste accustand in vakantiestand" in beeld
     terwijl de vakantiestand uit stond (gemeten 10-10-2026). */
  .row[hidden] { display: none; }

  .device-head { display: flex; align-items: center; gap: 8px; }

  .device-head button.toggle {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 4px 2px;
    border: 0;
    background: transparent;
    color: var(--dac-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .device-head .head-body { flex: 1 1 auto; min-width: 0; display: grid; gap: 2px; }
  .device-head .sub {
    font-size: 12px;
    color: var(--dac-ink-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .device-head .sub.warn { color: var(--dac-warn); }

  .device-head .chev { flex: 0 0 auto; display: grid; color: var(--dac-ink-3); }
  .device-head .chev .icon {
    width: 18px; height: 18px;
    transition: transform 220ms cubic-bezier(0.22,0.61,0.36,1);
  }
  .device.open .chev .icon { transform: rotate(90deg); }
  .device-head button.toggle:hover .chev { color: var(--dac-ink-2); }

  /* The notice sits in the field grid, which already spaces its rows. */
  .device .fields .notice { margin-top: 0; }
  .sub.warn { color: var(--dac-warn); }
  .commands { margin-top: 2px; }
  .commands input { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.94em;
    color: var(--dac-ink-2);
  }
  .device .fields > .sub { margin: 0; font-size: 12px; color: var(--dac-ink-3); line-height: 1.45; }

  .device-head .chip {
    width: 36px; height: 36px; flex: 0 0 auto;
    display: grid; place-items: center;
    border-radius: 11px;
    color: var(--dac-accent-hi);
    background: var(--dac-accent-soft);
    border: 1px solid rgba(25,143,217,0.28);
  }
  .device-head .chip .icon { width: 19px; height: 19px; }
  .device-head .name {
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .device-head button.remove,
  .room-head button.remove {
    flex: 0 0 auto;
    width: 36px; height: 36px;
    display: grid; place-items: center;
    border-radius: 10px;
    border: 1px solid var(--dac-border);
    background: transparent;
    color: var(--dac-ink-3);
    cursor: pointer;
  }
  .device-head button.remove:hover,
  .room-head button.remove:hover { color: var(--dac-bad); border-color: rgba(208,59,59,0.5); }
  .device-head button.remove .icon,
  .room-head button.remove .icon { width: 16px; height: 16px; }

  /* Omhoog en omlaag: de pijlen van links en rechts, een kwart gedraaid, net als
     op het overzicht. Samen even hoog als de knop ernaast. */
  .device-head .move,
  .room-head .move {
    flex: 0 0 auto;
    display: grid;
    grid-template-rows: 1fr 1fr;
    width: 36px; height: 36px;
    border-radius: 10px;
    border: 1px solid var(--dac-border);
    overflow: hidden;
  }
  .device-head .move button,
  .room-head .move button {
    display: grid; place-items: center;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--dac-ink-3);
    cursor: pointer;
  }
  .device-head .move button + button,
  .room-head .move button + button { border-top: 1px solid var(--dac-border); }
  .device-head .move button:hover:not(:disabled),
  .room-head .move button:hover:not(:disabled) { color: var(--dac-ink); background: var(--dac-accent-soft); }
  .device-head .move button:disabled,
  .room-head .move button:disabled { opacity: 0.35; cursor: default; }
  .device-head .move .icon,
  .room-head .move .icon { width: 14px; height: 14px; transform: rotate(90deg); }

  /* De kop van een ruimte (v0.105.0): geen kaart maar een tussenkop, met de
     naam als invulveld dat pas een rand krijgt als je erop komt. */
  .room-head {
    display: flex; align-items: center; gap: 8px;
    margin-top: 14px;
    padding: 0 2px;
  }
  #device-list > .room-head:first-child { margin-top: 0; }
  .room-head .room-name,
  .room-head .room-title {
    flex: 1 1 auto; min-width: 0;
    font: inherit; font-size: 13px; font-weight: 600;
    letter-spacing: 0.06em; text-transform: uppercase;
    color: var(--dac-ink-2);
  }
  .room-head .room-name {
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid transparent;
    background: transparent;
  }
  .room-head .room-name::placeholder { color: var(--dac-warn); text-transform: none; letter-spacing: 0; }
  .room-head .room-name:hover { border-color: var(--dac-border); }
  .room-head .room-name:focus { border-color: var(--dac-accent-hi); background: rgba(var(--dac-veil),0.03); outline: none; color: var(--dac-ink); }
  .room-head.vast { min-height: 36px; }
  .room-head.vast .room-title { padding: 0 10px; }
  .room-head .room-count { flex: 0 0 auto; font-size: 12px; color: var(--dac-ink-3); }
  .room-empty { margin: 0; padding: 0 12px; font-size: 13px; color: var(--dac-ink-3); }
  /* Op een telefoon gaat de ruimte naar de naam: gemeten op 320 px hield
     "Keuken en bijkeuken" er 124 px over, op 280 px 84. */
  @media (max-width: 360px) {
    .room-head .room-count { display: none; }
    .room-head .room-name, .room-head .room-title { letter-spacing: 0.02em; }
  }

  .adds { display: flex; flex-wrap: wrap; gap: 10px; }
  /* Op een smal scherm kost de volgorde ruimte van de naam. De hele kop opent het
     apparaat al, dus het pijltje ernaast mag daar weg. Gemeten op 280 px: de naam
     ging van 45 naar ruim 80 px. */
  @media (max-width: 360px) {
    .device-head .chev { display: none; }
    .device-head button.toggle { gap: 8px; }
    .device-head .chip { width: 30px; height: 30px; border-radius: 9px; }
  }

  button.add {
    align-self: flex-start;
    display: inline-flex; align-items: center; gap: 8px;
    padding: 12px 18px;
    border-radius: var(--dac-radius-pill);
    border: 1px dashed var(--dac-border-hi);
    background: transparent;
    color: var(--dac-ink-2);
    font: inherit; font-size: 14px; font-weight: 500;
    cursor: pointer;
    min-height: 44px;
  }
  button.add:hover { color: var(--dac-ink); border-color: var(--dac-accent-hi); background: var(--dac-accent-soft); }
  button.add .icon { width: 17px; height: 17px; }

  .empty { text-align: center; padding: 40px 22px 42px; }
  .empty-mark {
    width: 56px; height: 56px; margin: 0 auto 18px;
    display: grid; place-items: center;
    border-radius: 18px;
    color: var(--dac-accent-hi);
    background: var(--dac-accent-soft);
    border: 1px solid rgba(25,143,217,0.28);
  }
  .empty-mark .icon { width: 27px; height: 27px; }
  .empty h2 { display: block; font-size: 18px; }
  .empty p { margin: 10px auto 0; max-width: 46ch; font-size: 13.5px; line-height: 1.6; color: var(--dac-ink-2); }

  @media (max-width: 560px) {
    button.add { align-self: stretch; justify-content: center; }
  }
`;

define("dac-view-devices", DacViewDevices);
