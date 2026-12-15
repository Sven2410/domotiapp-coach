/**
 * How this screen shows the overview.
 *
 * Per screen, deliberately, and not per person. Hanging it on the Home
 * Assistant user sounds tidier until you look at a real household: everybody
 * shares one account, or one person has the panel open on three devices at
 * once. Then rearranging the dashboard on your own laptop silently rearranges
 * the phone in somebody else's pocket. A wall tablet in the hall is a screen
 * with a job rather than a person, and the kitchen tablet should stay the way
 * the kitchen wants it.
 *
 * So it lives in this browser and nowhere else. Nothing to save on the server,
 * nothing that can reach another device, and nothing to ask the customer about.
 */

import { nt } from "./i18n.js";

/**
 * The cards on the overview, in the order a fresh install shows them.
 *
 * Order matters here: it is the default arrangement, and it is also where a
 * card added in a later version ends up. `label` is what the customer sees
 * while rearranging, so it names the card rather than the code behind it.
 * Dutch here, marked with `nt`; overview.js translates it where it is shown
 * (v0.139.0), because the language is not known yet when this module loads.
 */
export const OVERVIEW_CARDS = [
  { id: "coach", label: nt("Energiecoach") },
  // Sinds v0.133.0: wat er de komende uren gebeurt (vooruitblik.js).
  { id: "vooruit", label: nt("Vooruitblik") },
  { id: "tiles", label: nt("Meetwaarden") },
  { id: "phases", label: nt("Belastingen in je huis") },
  { id: "meters", label: nt("Je meter") },
  { id: "steerable", label: nt("Aanstuurbare apparaten") },
  { id: "flow", label: nt("Energiestroom") },
];

/**
 * De kaarten van Historie (v0.273.0), in de volgorde van een nieuwe installatie. Een bewoner van
 * een klantwoning op 14-12-2026: "En ook in historie velden aan en uit zetten [...] Net zoals je
 * in overzicht kunt." De eigenaar die dag: "met pijltjes zoals het overzicht, niet slepen."
 * De id is `data-card` van de kaart in views/history.js.
 */
export const HISTORY_CARDS = [
  { id: "energie", label: nt("Energie") },
  { id: "fasen", label: nt("Per fase") },
  { id: "apparaten", label: nt("Per apparaat") },
  { id: "tijdlijn", label: nt("Tijdlijn") },
  { id: "geld", label: nt("In geld") },
  { id: "gas", label: nt("Gas") },
  { id: "water", label: nt("Water") },
];

/**
 * Eén indeling: een lijst kaarten en de sleutel waaronder dit scherm hem onthoudt
 * (v0.273.0; tot dan alleen voor het overzicht, met dezelfde regels).
 */
export function indeling(kaarten, key) {
  const known = new Set(kaarten.map((card) => card.id));

  /** De standaard: alles, in de volgorde van de lijst. */
  const standaard = () => kaarten.map((card) => ({ id: card.id, hidden: false }));

  /**
   * Clean up a stored arrangement and fill in whatever it does not mention.
   *
   * A card added in a later version is in nobody's stored layout, and dropping it
   * would mean a new feature silently never appears for existing customers. So
   * unknown ids are thrown away and missing ones are put in, visible, right after
   * the card that comes before them by default (sinds v0.133.0; tot dan achteraan,
   * en dan stond de vooruitblik onder de energiestroom).
   */
  const reconcile = (cards) => {
    const seen = new Set();
    const out = [];

    for (const card of Array.isArray(cards) ? cards : []) {
      if (!known.has(card?.id) || seen.has(card.id)) continue;
      seen.add(card.id);
      out.push({ id: card.id, hidden: Boolean(card.hidden) });
    }

    kaarten.forEach((card, index) => {
      if (seen.has(card.id)) return;
      const voorganger = index > 0 ? kaarten[index - 1].id : null;
      const plek = voorganger === null ? -1 : out.findIndex((c) => c.id === voorganger);
      out.splice(plek + 1, 0, { id: card.id, hidden: false });
      seen.add(card.id);
    });

    return out;
  };

  return {
    kaarten,
    reconcile,
    defaultLayout: standaard,
    /** The arrangement to draw on this screen. */
    effectiveLayout() {
      try {
        const raw = localStorage.getItem(key);
        return reconcile(raw ? JSON.parse(raw) : null);
      } catch {
        // Private mode, a full quota, a half-written value: none of it is worth
        // breaking the dashboard over.
        return standaard();
      }
    },
    /** Remember this arrangement on this screen. */
    saveLayout(cards) {
      try {
        localStorage.setItem(key, JSON.stringify(reconcile(cards)));
      } catch {
        // Nothing to be done, and nothing worth interrupting the customer for.
      }
    },
    /** Forget it, back to the arrangement this panel ships with. */
    resetLayout() {
      try {
        localStorage.removeItem(key);
      } catch {
        // As above.
      }
    },
  };
}

const OVERZICHT = indeling(OVERVIEW_CARDS, "dac-overview-layout");

/** Historie, met een eigen sleutel (v0.273.0). */
export const HISTORIE = indeling(HISTORY_CARDS, "dac-history-layout");

/** The default: everything, in the order above. */
export const defaultLayout = OVERZICHT.defaultLayout;
/** The arrangement to draw on this screen. */
export const effectiveLayout = () => OVERZICHT.effectiveLayout();
/** Remember this arrangement on this screen. */
export const saveLayout = (cards) => OVERZICHT.saveLayout(cards);
/** Forget it, back to the arrangement this panel ships with. */
export const resetLayout = () => OVERZICHT.resetLayout();

/**
 * Een kaart een plek opschuiven tussen de kaarten die in beeld zijn (v0.273.0).
 *
 * Een kaart die er bij deze periode of deze installatie niet is (geen gas, geen fasen) staat
 * niet in beeld en krijgt geen pijltjes; een pijltje slaat hem over, anders lijkt een tik
 * niets te doen. Geeft een nieuwe lijst, of null als het niet verder kan.
 */
export function schuif(layout, id, delta, inBeeld = () => true) {
  const zichtbaar = layout.filter((card) => inBeeld(card.id)).map((card) => card.id);
  const plek = zichtbaar.indexOf(id);
  const doel = zichtbaar[plek + delta];
  if (plek < 0 || doel === undefined) return null;
  const uit = layout.map((card) => ({ ...card }));
  const van = uit.findIndex((card) => card.id === id);
  const naar = uit.findIndex((card) => card.id === doel);
  [uit[van], uit[naar]] = [uit[naar], uit[van]];
  return uit;
}

// --- de volgorde van de apparaten -------------------------------------------
//
// De bewoner van de eerste woning op 23-09-2026, bij de rij met aanstuurbare
// apparaten: "deze zouden ook drag & drop mogen. Apparaten die ik veel gebruik
// wil ik vooraan kunnen zetten." Om dezelfde reden als de kaarten per scherm
// en niet per persoon (v0.91.0).

const DEVICE_KEY = "dac-device-order";

/**
 * Een lijst apparaten in de volgorde die op dit scherm gekozen is.
 *
 * Wat in de gekozen volgorde staat komt vooraan, in die volgorde; een apparaat
 * dat er later bij kwam staat erachter, in de volgorde van de instellingen.
 * Een id van een apparaat dat er niet meer is doet niets. Los van de opslag,
 * zodat test_rapport.mjs het kan nameten.
 */
export function orderDevices(list, order) {
  const plek = new Map((order ?? []).map((id, i) => [id, i]));
  return [...(list ?? [])]
    .map((device, i) => ({ device, i }))
    .sort((a, b) => {
      const pa = plek.has(a.device.id) ? plek.get(a.device.id) : Infinity;
      const pb = plek.has(b.device.id) ? plek.get(b.device.id) : Infinity;
      return pa === pb ? a.i - b.i : pa - pb;
    })
    .map(({ device }) => device);
}

/** De gekozen volgorde op dit scherm, als lijst van ids. */
export function deviceOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEVICE_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Deze volgorde onthouden op dit scherm. */
export function saveDeviceOrder(ids) {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify(ids));
  } catch {
    // Zoals bij de kaarten: niets aan te doen en niets om over te beginnen.
  }
}

/** Terug naar de volgorde van de instellingen. */
export function resetDeviceOrder() {
  try {
    localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Idem.
  }
}
