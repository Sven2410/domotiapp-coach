/**
 * Een prijs vanaf een datum binnen het lopende contract (v0.272.0).
 *
 * De energiebelasting verandert elk jaar op 1 januari, en een leverancier rekent
 * die door, ook bij een vaste leveringsprijs. Elke regel in `prices_from` is
 * `{from: "JJJJ-MM-DD", veld: waarde}`; de regels met een datum tot en met die dag
 * gelden op volgorde, en een leeg veld houdt de waarde van ervoor.
 *
 * Dezelfde som als `op_dag` en `contract_op` in prijsopbouw.py, zodat Historie en
 * het rapport dezelfde prijs nemen als de coach. Kent Home Assistant niet.
 */

/** Per deel van het contract welke velden een regel mag zetten, zoals `VANAF_VELDEN`. */
export const VANAF_VELDEN = {
  fixed: ["all_in_price"],
  gas: ["price"],
  // Sinds v0.306.0 ook de teruglevering: de vergoeding, met btw en alleen overdag.
  dynamic: ["energy_tax", "supplier_markup", "feed_in_bonus", "feed_in_vat", "fee_daytime"],
};

/** De dag als JJJJ-MM-DD in de tijd van het huis: een Date, een getal (ms) of al een tekst. */
export function dagTekst(dag) {
  if (typeof dag === "string") return dag.slice(0, 10);
  const d = dag instanceof Date ? dag : new Date(dag);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const leeg = (v) => v === null || v === undefined || v === "";

/** Dit deel van het contract zoals het op die dag geldt, zonder `prices_from`. */
export function opDag(deel, soort, dag) {
  const regels = deel?.prices_from;
  if (!Array.isArray(regels) || !regels.length) return deel;
  const sleutel = dagTekst(dag);
  const { prices_from: _weg, ...uit } = deel;
  const gelden = regels
    .filter((r) => r && typeof r.from === "string" && r.from.slice(0, 10) && r.from.slice(0, 10) <= sleutel)
    .sort((a, b) => (a.from.slice(0, 10) < b.from.slice(0, 10) ? -1 : a.from.slice(0, 10) > b.from.slice(0, 10) ? 1 : 0));
  for (const regel of gelden) {
    for (const veld of VANAF_VELDEN[soort] ?? []) {
      if (!leeg(regel[veld])) uit[veld] = regel[veld];
    }
  }
  return uit;
}

/** Het contract zoals het op die dag geldt: vast, gas en dynamisch met hun regels. */
export function contractOp(contract, dag) {
  if (!contract || typeof contract !== "object") return contract;
  const uit = { ...contract };
  for (const soort of Object.keys(VANAF_VELDEN)) {
    if (contract[soort] && typeof contract[soort] === "object") uit[soort] = opDag(contract[soort], soort, dag);
  }
  return uit;
}
