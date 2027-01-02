"""Wanneer een herinnering aan de beurt is. Kent Home Assistant niet.

De eigenaar op 18-10-2026: "ik wil een soort berichtenbox met zo'n 1tje wat
optelt en dat je dat kan wegvinken van is gelezen bijvoorbeeld. Berichten zoals
denk aan je meterstanden doorgeven en contract loopt bijna af komen daar in. Ook
wil ik een invulveld voor herinnering meterstanden doorgeven." En de bewoner van
de eerste woning: "verschillende looptijden, dus ook een melding van contract
bijna verlopen."

Hier staat alleen wanneer iets aan de beurt is en wat erin staat. Bewaren
(`BerichtenStore` in storage.py) en versturen doet de coach. Elk bericht heeft
een `sleutel`; staat die er al, dan komt hij er niet nog eens bij, ook niet na
een herstart.
"""

from __future__ import annotations

from datetime import date, timedelta

from .taal import getal, t, taal

# Hoeveel dagen voor het einde van een vast contract het bericht komt, als de
# klant niets anders koos (v0.130.0). Een keuze en geen meting: een maand is
# genoeg om te vergelijken en over te stappen, en hij staat als veld bij de
# looptijd.
HERINNER_DAGEN = 30

# Hoe lang na het einde het bericht "is afgelopen" nog komt. Wie het een week
# na dato voor het eerst ziet, heeft er nog wat aan; daarna niet meer.
NA_AFLOOP = timedelta(days=7)

HERHALINGEN = {"once": 0, "month": 1, "quarter": 3, "year": 12}


def _datum(tekst) -> date | None:
    try:
        return date.fromisoformat(str(tekst)[:10]) if tekst else None
    except ValueError:
        return None


def _plus_maanden(dag: date, maanden: int) -> date:
    jaar = dag.year + (dag.month - 1 + maanden) // 12
    maand = (dag.month - 1 + maanden) % 12 + 1
    # De 31e van een maand met dertig dagen wordt de laatste.
    for d in (dag.day, 30, 29, 28):
        try:
            return date(jaar, maand, d)
        except ValueError:
            continue
    return date(jaar, maand, 28)


def _keer(vandaag: date, eerste: date, stap: int) -> int:
    """Hoeveel stappen na de eerste keer de laatste keer op of voor vandaag valt."""
    n = ((vandaag.year - eerste.year) * 12 + vandaag.month - eerste.month) // stap
    while n > 0 and _plus_maanden(eerste, n * stap) > vandaag:
        n -= 1
    return max(n, 0)


def meterstand_wanneer(vandaag: date, start, herhaling: str) -> date | None:
    """De laatste keer op of voor vandaag dat de meterstanden aan de beurt waren, of None.

    `start` is de eerste keer ("2026-11-01"), `herhaling` een van `HERHALINGEN`.
    Eenmalig is alleen die ene dag; daarna niets meer.
    """
    eerste = _datum(start)
    if eerste is None or eerste > vandaag:
        return None
    stap = HERHALINGEN.get(herhaling, 12)
    if stap == 0:
        return eerste
    return _plus_maanden(eerste, _keer(vandaag, eerste, stap) * stap)


def meterstand_volgende(vandaag: date, start, herhaling: str) -> date | None:
    """Wanneer de meterstanden de volgende keer aan de beurt zijn, voor het scherm."""
    eerste = _datum(start)
    if eerste is None:
        return None
    if eerste > vandaag:
        return eerste
    stap = HERHALINGEN.get(herhaling, 12)
    if stap == 0:
        return None
    return _plus_maanden(eerste, (_keer(vandaag, eerste, stap) + 1) * stap)


def meterstand_bericht(vandaag: date, herinnering: dict, land: str = "NL") -> dict | None:
    """Het bericht over de meterstanden als het aan de beurt is (op die dag of de week erna).

    Niet in Portugal (v0.138.0): daar leest de netbeheerder de slimme meter op afstand,
    en de afrekening kent geen jaarlijkse stand met laag en hoog. De eigenaar op
    19-10-2026: "portugal heeft geen meterstanden dit is iets in Nederland."
    """
    if land == "PT":
        return None
    wanneer = meterstand_wanneer(vandaag, herinnering.get("meter_date"), herinnering.get("meter_repeat") or "year")
    if wanneer is None or vandaag - wanneer > NA_AFLOOP:
        return None
    return {
        "sleutel": f"meterstanden:{wanneer.isoformat()}",
        "soort": "meterstanden",
        "titel": t("Geef je meterstanden door"),
        "tekst": t("Je leverancier vraagt je meterstanden. Ze staan op het overzicht onder Je meter."),
    }


MAANDEN = ("januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus",
           "september", "oktober", "november", "december")
MAANDEN_EN = ("January", "February", "March", "April", "May", "June", "July", "August",
              "September", "October", "November", "December")


def _lang(dag: date) -> str:
    """De datum voluit, "1 januari 2027", of in het Engels "1 January 2027"."""
    maanden = MAANDEN_EN if taal() == "en" else MAANDEN
    return f"{dag.day} {maanden[dag.month - 1]} {dag.year}"


def _contract_naam(bron: str, naam: str) -> str:
    """Je stroomcontract, of je gascontract, met de leverancier erbij als die bekend is."""
    if bron == "gas":
        return t("Je gascontract bij {naam}", naam=naam) if naam else t("Je gascontract")
    return t("Je stroomcontract bij {naam}", naam=naam) if naam else t("Je stroomcontract")


def contract_berichten(vandaag: date, contract: dict, namen: dict | None = None) -> list[dict]:
    """De berichten over een vast stroom- of gascontract dat bijna afloopt of is afgelopen.

    `namen` zet een id uit de catalogus om in een naam ("zonneplan" naar
    "Zonneplan"); de coach kent de catalogus niet, het paneel stuurt hem niet
    mee, dus zonder staat er gewoon "je stroomcontract".
    """
    uit = []
    for bron, deel in (("stroom", contract), ("gas", contract.get("gas") or {})):
        if (deel.get("type") or "fixed") != "fixed":
            continue
        einde = _datum(deel.get("end"))
        if einde is None:
            continue
        try:
            dagen = int(deel.get("reminder_days", HERINNER_DAGEN))
        except (TypeError, ValueError):
            dagen = HERINNER_DAGEN
        naam = (namen or {}).get(deel.get("supplier") or "", "")
        wat = _contract_naam(bron, naam)
        if dagen > 0 and einde - timedelta(days=dagen) <= vandaag < einde:
            uit.append({
                "sleutel": f"contract:{bron}:{einde.isoformat()}:voor",
                "soort": "contract",
                "titel": t("{wat} loopt af op {datum}", wat=wat, datum=_lang(einde)),
                "tekst": t("Kijk of je verlengt of overstapt. Een nieuw contract vul je in bij Contract."),
            })
        if einde <= vandaag <= einde + NA_AFLOOP:
            uit.append({
                "sleutel": f"contract:{bron}:{einde.isoformat()}:af",
                "soort": "contract",
                "titel": t("{wat} is afgelopen", wat=wat),
                "tekst": t("Vul je nieuwe contract in bij Contract, zodat de coach met de goede prijzen rekent."),
            })
    return uit


def controle_bericht(vandaag: date, oud: str | None, nieuw: dict) -> dict | None:
    """Het bericht als de prijscontrole omslaat van correct naar een afwijking.

    Eén keer per dag hooguit, en alleen bij een omslag: wie nooit een kloppende
    opbouw had, ziet dat al op Contract en Voorkeuren.
    """
    if oud != "correct" or nieuw.get("status") != "afwijking":
        return None
    verschil = abs(float(nieuw.get("grootste") or 0.0))
    return {
        "sleutel": f"controle:{vandaag.isoformat()}",
        "soort": "prijs",
        "titel": t("Je energieprijs klopt niet meer"),
        "tekst": t(
            "De opbouw in de coach wijkt {bedrag} per kWh af van wat je leverancier zegt. "
            "Kijk na hoe de coach hem opbouwt.",
            bedrag=f"€ {getal(verschil, 4)}",
        ),
    }


def gasprijs_bericht(gasmeter: bool, gas_m3: float | None, dynamisch: bool) -> dict | None:
    """Een herinnering als er een gasmeter is maar geen gasprijs bij Contract (v0.277.0).

    Een bewoner van een klantwoning op 16-12-2026: "Indien een gebruiker geen gasprijs heeft ingevuld, kun je hem
    hieraan herinneren." Zonder gasmeter en zonder prijs niets: dan is er geen gas. Eén keer (de sleutel), en zodra er
    een prijs staat haalt de coach hem weg (`GASPRIJS_SLEUTEL`).
    """
    if not gasmeter or dynamisch or (gas_m3 or 0) > 0:
        return None
    return {
        "sleutel": GASPRIJS_SLEUTEL,
        "soort": "gasprijs",
        "titel": t("Vul je gasprijs in"),
        "tekst": t("Je hebt een gasmeter, maar er staat geen gasprijs bij Contract. Vul hem in, dan rekent Historie je "
                   "gas in euro's en kan de boiler de prijs van de ketel gebruiken."),
    }


GASPRIJS_SLEUTEL = "gasprijs:ontbreekt"

# Salderen stopt op 1 januari 2027 (`NETTING_ENDS` in const.py; hier zonder de import, zodat berichten.py los draait).
SALDEREN_TOT = date(2027, 1, 1)
NA_SALDEREN_SLEUTEL = "na-salderen:leeg"


def na_salderen_leeg(vandaag: date, contract: dict) -> bool:
    """Of een vast of variabel contract na salderen nog de teruglevering van ervoor gebruikt (v0.308.0).

    Zonder `feed_in_tariff_after` en `feed_in_costs_after` rekent de coach na 1-1-2027 door met de vergoeding en de
    kosten van ervoor (`_teruglevering` in coach.py), en bij de vorm schalen met 0 kosten. In de catalogus van
    01-01-2027: bij een leverancier kosten van € 0,121 tegen € 0 vergoeding, bij een ander € 0,15 waar het netto
    € 0,01 werd. Alleen als daar iets stond: een contract zonder teruglevering rekent met 0, en dat verandert niet.
    Niet in Portugal, en niet voor een contract dat voor die dag afliep: daar is het bericht dat het afliep.
    """
    if contract.get("country") == "PT" or (contract.get("type") or "fixed") not in ("fixed", "variable"):
        return False
    if vandaag < SALDEREN_TOT:
        return False
    einde = _datum(contract.get("end"))
    if einde is not None and einde <= SALDEREN_TOT:
        return False
    # Begon het contract op of na die dag, dan zijn de gewone velden al die van na salderen.
    begin = _datum(contract.get("start"))
    if begin is not None and begin >= SALDEREN_TOT:
        return False
    vast = contract.get("fixed") or {}
    if vast.get("feed_in_tariff_after") is not None or vast.get("feed_in_costs_after") is not None:
        return False
    return bool(vast.get("feed_in_tariff") or vast.get("feed_in_costs") or vast.get("feed_in_costs_mode") == "schalen")


def na_salderen_bericht(vandaag: date, contract: dict) -> dict | None:
    """Het bericht bij `na_salderen_leeg`: één keer, en weg zodra de bedragen er staan (v0.308.0)."""
    if not na_salderen_leeg(vandaag, contract):
        return None
    return {
        "sleutel": NA_SALDEREN_SLEUTEL,
        "soort": "contract",
        "titel": t("Vul je teruglevering voor 2027 in"),
        "tekst": t("Salderen is gestopt. Je contract heeft nog geen vergoeding en kosten voor teruglevering vanaf "
                   "1 januari 2027, dus de coach rekent met die van ervoor. Vul de bedragen van je tariefblad in bij "
                   "Contract."),
    }


def boiler_grens_berichten(devices: list, gas_m3: float | None, dynamisch: bool,
                           factoren: dict | None = None) -> list[dict]:
    """Een bericht per boiler als de gasprijs anders is dan toen de grens voor het net gezet werd (v0.277.0).

    Een bewoner van een klantwoning op 16-12-2026: "Als een gebruiker de gasprijs verandert, moet de coach wel de
    suggestie geven om de drempelwaarde ook aan te passen." Met het rendement van de ketel precies (`gas_grens`), anders
    naar verhouding. Met een knop Overnemen (`actie`); de coach past de grens nooit zelf aan. Bij dynamisch gas niet:
    daar volgt de grens de gasprijs van elke dag al.
    """
    from .planner import gas_grens

    if dynamisch or not gas_m3 or gas_m3 <= 0:
        return []
    uit = []
    for device in devices or []:
        if not isinstance(device, dict) or device.get("type") != "boiler":
            continue
        bron = device.get("boiler") if isinstance(device.get("boiler"), dict) else {}
        try:
            grens = float(bron.get("grid_below"))
            toen = float(bron.get("grid_below_gas"))
        except (TypeError, ValueError):
            continue
        if grens <= 0 or toen <= 0 or abs(gas_m3 - toen) < 0.005:
            continue
        try:
            rendement = float(bron.get("gas_efficiency"))
        except (TypeError, ValueError):
            rendement = None
        nieuw = gas_grens(gas_m3, rendement, (factoren or {}).get(device.get("id"), 1.0)) if rendement else None
        if nieuw is None:
            nieuw = grens * gas_m3 / toen
        nieuw = round(nieuw, 3)
        naam = device.get("name") or t("de boiler")
        uit.append({
            "sleutel": f"boilergrens:{device.get('id')}:{gas_m3:.4f}",
            "soort": "boilergrens",
            "titel": t("Je gasprijs is anders: ook je grens voor {naam}?", naam=naam),
            "tekst": t(
                "Je gasprijs ging van {toen} naar {nu} per m³. De boiler warmt van het net alleen onder {grens} per kWh; "
                "met dezelfde ketel wordt dat {nieuw}.",
                toen=f"€ {getal(toen, 2)}", nu=f"€ {getal(gas_m3, 2)}", grens=f"€ {getal(grens, 2)}",
                nieuw=f"€ {getal(nieuw, 2)}",
            ),
            "actie": {"soort": "boiler_grens", "device": device.get("id"), "grid_below": nieuw,
                      "grid_below_gas": round(gas_m3, 4)},
        })
    return uit
