"""Hoe een stroomprijs is opgebouwd, en of dat klopt. Kent Home Assistant niet.

De bewoner van de eerste woning op 18-10-2026, nadat de coach daar een maand
met een terugleverprijs van niets had gerekend: "Eigenlijk zou coach op de
achtergrond ingeregeld moeten hebben hoe de prijsopbouw is per
energieleverancier", en: "idealiter een all-in prijs én kale sensor +
additionele kosten/vergoedingen laten invullen. Indien het resultaat overeen
komt, krijg je automatisch de melding: de ingevoerde gegevens zijn correct."
De eigenaar: "Invullen, laten zien hoe de prijs tot stand is gekomen in woord
én cijfers, en het all-in resultaat tonen."

Drie dingen, en het paneel toont wat hier uitkomt in plaats van het zelf uit te
rekenen, zodat uitleg en controle niet uit elkaar kunnen lopen:

* **De opbouw** van de inkoopprijs uit de kale marktprijs en de velden van het
  contract (`inkoop`), zoals de leverancier hem op zijn eigen site uitlegt.
* **De controle** (`controleer`): die opbouw naast de all-in sensor van de
  leverancier, blok voor blok. Een leverancier die per uur afrekent tegenover een
  marktprijs per kwartier vergelijkt het uurgemiddelde; in de eerste woning op
  18-10-2026 klopte dat in elk uur tot op een honderdste cent.
* **Overdag** (`zon_op_onder`), voor een terugleverbonus die alleen van
  zonsopkomst tot zonsondergang geldt. Hetzelfde rekenwerk als `zonOpOnder` in
  geld.js, zodat Historie en de coach dezelfde uren tellen.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from math import acos, cos, degrees, pi, radians, sin, tan

# Hoeveel de opbouw van de all-in prijs mag afwijken om nog te kloppen, in euro
# per kWh: een tiende cent, dezelfde maat als `PRICE_MARGIN` in planner.py. Een
# leverancier rondt af op vijf decimalen, en de opbouw met een veld dat niet
# klopt zit er meteen ruim boven: bij een energiebelasting van een jaar eerder
# twee en een halve cent.
TOLERANTIE = 0.001

# Hoeveel decimalen een prijslijst hoogstens heeft voor ze telt als niet afgerond.
# Frank Energie geeft zijn toestand op vijf decimalen en zijn lijst `prices` op drie;
# bij een klant op 20-10-2026 kwam de opbouw daardoor € 0,00103 naast de lijst uit, en
# meldde de coach "Je energieprijs klopt niet meer" over een opbouw die tot op de
# vijfde decimaal klopte.
DECIMALEN = 6

# Over hoeveel tijd terug de controle kijkt. De prijslijsten reiken van
# vandaag tot morgen; wat de sensor van gisteren nog heeft telt ook.
TERUG = timedelta(hours=24)


def _getal(waarde, standaard: float = 0.0) -> float:
    try:
        return float(waarde)
    except (TypeError, ValueError):
        return standaard


def btw_factor(d: dict) -> float:
    return 1.0 + _getal(d.get("vat_percent")) / 100.0


def inkoop(markt: float, d: dict) -> dict:
    """De inkoopprijs uit de kale marktprijs en de velden van een dynamisch contract.

    `d` is `contract.dynamic`. De energiebelasting en de opslag staan daar
    zonder btw, zoals `_all_in` in coach.py ze altijd gelezen heeft.
    """
    belasting = _getal(d.get("energy_tax"))
    opslag = _getal(d.get("supplier_markup"))
    factor = btw_factor(d)
    subtotaal = markt + belasting + opslag
    totaal = subtotaal * factor
    return {
        "markt": markt,
        "belasting": belasting,
        "opslag": opslag,
        "subtotaal": subtotaal,
        "btw_procent": _getal(d.get("vat_percent")),
        "btw": totaal - subtotaal,
        "totaal": totaal,
        # Dezelfde som zoals een leverancier die zijn opslag na de btw optelt
        # hem laat zien: (markt + belasting) maal de btw, plus de opslag met btw.
        # Zonneplan op zijn eigen site: "(EB + EPEX) x 1,21 + 0,02".
        "zonder_opslag": markt + belasting,
        "btw_zonder_opslag": (markt + belasting) * (factor - 1.0),
        "opslag_met_btw": opslag * factor,
    }


# Een prijs vanaf een datum binnen het lopende contract (v0.272.0). De energiebelasting
# verandert elk jaar op 1 januari, en een leverancier rekent die door, ook bij een vaste
# leveringsprijs. Op 14-12-2026 bij een vast contract (de leverancier, incl. btw): stroom
# all-in 0,241710 tot en 0,237366 vanaf 1-1-2027, gas 1,540645 tot en 1,559545 vanaf; en bij
# een dynamisch contract de energiebelasting zonder btw 0,09161 tot en 0,08802 vanaf. Tot
# dan moest dat op oudejaarsavond met de hand. Per deel van het contract welke velden een
# regel mag zetten; een regel is `{"from": "JJJJ-MM-DD", veld: waarde, ...}` in `prices_from`.
VANAF_VELDEN = {
    "fixed": ("all_in_price",),
    "gas": ("price",),
    "dynamic": ("energy_tax", "supplier_markup", "feed_in_bonus", "feed_in_vat", "fee_daytime"),
}
# Sinds v0.306.0 ook de teruglevering: Zonneplan betaalt vanaf 1-1-2027 de kale marktprijs
# zonder btw, en de inkoopvergoeding terug alleen in zonuren. Met een regel vanaf die datum
# rekent Historie 2026 nog met de regels van 2026. Een ja/nee-veld dat leeg is (None) houdt,
# net als een leeg bedrag, de waarde van ervoor.


def _dag_tekst(dag) -> str:
    """De dag als JJJJ-MM-DD. Een datetime is de tijd van het huis, zonder tijdzone."""
    if isinstance(dag, datetime):
        return dag.date().isoformat()
    if isinstance(dag, date):
        return dag.isoformat()
    return str(dag or "")[:10]


def op_dag(deel: dict, soort: str, dag) -> dict:
    """Dit deel van het contract zoals het op die dag geldt (v0.272.0).

    De regels in `prices_from` met een datum tot en met die dag, op volgorde: elk
    ingevuld veld neemt het over, een leeg veld houdt de waarde van ervoor. Zonder
    regels het deel zelf. Het antwoord heeft geen `prices_from` meer, zodat het
    nog eens doorgeven niets verandert. `geldend` in vanaf.js doet hetzelfde.
    """
    regels = deel.get("prices_from") if isinstance(deel, dict) else None
    if not regels:
        return deel
    sleutel = _dag_tekst(dag)
    uit = {k: v for k, v in deel.items() if k != "prices_from"}
    gelden = [r for r in regels if isinstance(r, dict) and str(r.get("from") or "")[:10]
              and str(r["from"])[:10] <= sleutel]
    for regel in sorted(gelden, key=lambda r: str(r["from"])[:10]):
        for veld in VANAF_VELDEN.get(soort, ()):
            if regel.get(veld) is not None and regel.get(veld) != "":
                uit[veld] = regel[veld]
    return uit


def contract_op(contract: dict, dag) -> dict:
    """Het contract zoals het op die dag geldt: vast, gas en dynamisch met hun regels (v0.272.0)."""
    if not isinstance(contract, dict):
        return contract
    uit = dict(contract)
    for soort in VANAF_VELDEN:
        if isinstance(contract.get(soort), dict):
            uit[soort] = op_dag(contract[soort], soort, dag)
    return uit


def markt_terug(markt: float, d: dict) -> float:
    """De marktprijs zoals de leverancier hem voor teruglevering betaalt: met of zonder btw.

    Zonneplan betaalt in 2026 de kale prijs mét btw ("de geldende stroomprijs
    exclusief energiebelasting", productvoorwaarden art. 7.2); dat zegt het
    vinkje `feed_in_vat`.
    """
    return markt * btw_factor(d) if d.get("feed_in_vat") else markt


def helft_minimum(markt: float, d: dict) -> float | None:
    """Het wettelijke minimum voor teruglevering, per blok, of None als het contract het niet zegt (v0.308.0).

    Tot 2030 minstens de helft van wat de stroom kost zonder belastingen: "niet minder dan 50% van de voor de te
    leveren elektriciteit overeengekomen prijs" (art. 2.34 lid 8). Bij een dynamisch contract maken Vattenfall,
    DELTA, Powerpeers, Shave en Live Energy daar per uur of kwartier "het hoogste van de twee" van: de marktprijs, of
    50% van (marktprijs + inkoopvergoeding), zonder btw. Bij een negatieve prijs betaal je dan hooguit de helft. Met
    `feed_in_half`; met `feed_in_vat` komt de btw er net zo bij als over de marktprijs.
    """
    if not d.get("feed_in_half"):
        return None
    helft = 0.5 * (markt + _getal(d.get("supplier_markup")))
    return helft * btw_factor(d) if d.get("feed_in_vat") else helft


def vergoeding(d: dict, overdag: bool) -> float:
    """Wat de leverancier per teruggeleverde kWh bovenop de marktprijs betaalt, nu (v0.306.0).

    Met `fee_daytime` alleen van zonsopkomst tot zonsondergang: Zonneplan vanaf
    1-1-2027, "je krijgt hem dan, net als de 10% bonus, voor stroom die je tijdens
    zonuren teruglevert". Buiten die uren 0.
    """
    if d.get("fee_daytime") and not overdag:
        return 0.0
    return _getal(d.get("feed_in_bonus"))


def bonus(markt: float, d: dict, overdag: bool) -> float:
    """De terugleverbonus in procenten, per kWh, of 0 als hij niet geldt."""
    procent = _getal(d.get("feed_in_bonus_percent"))
    if procent <= 0:
        return 0.0
    if d.get("bonus_daytime") and not overdag:
        return 0.0
    basis = markt_terug(markt, d)
    over = basis + vergoeding(d, overdag) if d.get("bonus_base") == "market_plus_fee" else basis
    if over <= 0:
        return 0.0
    return procent / 100.0 * over


# Hoe een leverancier terugleverkosten rekent (v0.135.0). De catalogus
# (leveranciers-data.js) kent ze alle vier: per kWh over alle teruglevering
# (Eneco sinds juni 2024), alleen over wat er na salderen overblijft, in schalen
# met een vast bedrag naar de teruglevering over de afrekenperiode (Budget 26
# schalen, Energiedirect 42, Vattenfall 73), of niet (ANWB, Coolblue, easyEnergy).
KOSTEN_VORMEN = ("kwh", "overschot", "schalen", "geen")


def kosten_per_kwh(velden: dict, saldeert: bool) -> float:
    """Wat een extra teruggeleverde kWh aan terugleverkosten kost (v0.135.0).

    `kwh` (de standaard, en tot v0.135.0 de enige vorm): elke kWh het bedrag.
    `overschot`: alleen een kWh die niet wegstreept tegen inkoop. `schalen` en
    `geen`: niets per kWh; een schaal is een vast bedrag per jaar, en dat staat in
    Historie per dag (`schaal_per_jaar`). De eigenaar op 19-10-2026, bij een
    contract met schalen tot 2027: "ik wil het zo goed mogelijk hebben".
    """
    vorm = velden.get("feed_in_costs_mode") or "kwh"
    if vorm in ("schalen", "geen"):
        return 0.0
    if vorm == "overschot" and saldeert:
        return 0.0
    return _getal(velden.get("feed_in_costs"))


def schaal_per_jaar(schalen: list | None, kwh: float) -> float | None:
    """Het jaarbedrag van de schaal waar `kwh` teruglevering in valt (v0.135.0).

    `schalen` is de tabel van de leverancier: per rij vanaf hoeveel kWh hij geldt
    (`vanaf`) en het bedrag per jaar met btw (`per_jaar`). Onder de eerste rij
    kost het niets. None zonder tabel.
    """
    rijen = sorted(
        (_getal(r.get("vanaf")), _getal(r.get("per_jaar"))) for r in schalen or [] if isinstance(r, dict)
    )
    if not rijen:
        return None
    bedrag = 0.0
    for vanaf, per_jaar in rijen:
        if kwh < vanaf:
            break
        bedrag = per_jaar
    return bedrag


def schaal_rij(schalen: list | None, kwh: float) -> dict | None:
    """De schaal waar `kwh` in valt: vanaf, tot (of None voor de laatste) en het jaarbedrag (v0.137.0).

    Zoals `schaal_per_jaar`, maar met de grenzen erbij, voor de zin op Contract. Onder de
    eerste rij: vanaf 0 tot die rij, zonder bedrag.
    """
    rijen = sorted(
        (_getal(r.get("vanaf")), _getal(r.get("per_jaar"))) for r in schalen or [] if isinstance(r, dict)
    )
    if not rijen:
        return None
    vanaf, per_jaar, tot = 0.0, 0.0, rijen[0][0]
    for i, (begin, bedrag) in enumerate(rijen):
        if kwh < begin:
            break
        vanaf, per_jaar = begin, bedrag
        tot = rijen[i + 1][0] if i + 1 < len(rijen) else None
    return {"vanaf": vanaf, "tot": tot, "per_jaar": per_jaar}


def terug(markt: float | None, all_in: float | None, d: dict, salderen: bool, overdag: bool) -> dict:
    """Wat een teruggeleverde kWh opbrengt, en waaruit.

    Met salderen streept hij weg tegen een ingekochte: de all-in prijs min de
    opslag (die hangt aan de afname en komt niet terug), min de terugleverkosten,
    plus wat de leverancier per kWh vergoedt. Zonder salderen: de kale prijs
    min de kosten plus de vergoeding. Een bonus in procenten komt er in allebei
    bij, als het contract hem heeft. `bedrag` is None als de prijs waar hij op
    rust er niet is.
    """
    # Per kWh, in de vorm die het contract zegt (v0.135.0).
    kosten = kosten_per_kwh(d, salderen)
    # Alleen overdag als het contract dat zegt (v0.306.0, `fee_daytime`).
    erbij = vergoeding(d, overdag)
    opslag = _getal(d.get("supplier_markup")) * btw_factor(d)
    extra = bonus(markt, d, overdag) if markt is not None else 0.0
    if salderen:
        if all_in is None:
            return {"bedrag": None, "salderen": True}
        if d.get("netting_full"):
            # Sommige leveranciers geven binnen salderen de hele all-in prijs
            # terug, ook hun opslag (v0.129.1): Essent "per uur hetzelfde tarief
            # terug als je betaalt, inclusief btw, energiebelasting en
            # inkoopvergoeding". De vergoeding en de kosten gelden dan alleen
            # buiten salderen.
            return {"bedrag": all_in + extra, "salderen": True, "basis": all_in, "opslag": 0.0,
                    "kosten": 0.0, "vergoeding": 0.0, "bonus": extra, "vol": True}
        bedrag = all_in - opslag - kosten + erbij + extra
        return {"bedrag": bedrag, "salderen": True, "basis": all_in, "opslag": opslag,
                "kosten": kosten, "vergoeding": erbij, "bonus": extra}
    if d.get("feed_in_mode") == "fixed":
        # Een vaste terugleververgoeding naast een dynamische inkoop (v0.132.0):
        # dan telt de marktprijs niet, en een bonus in procenten daarover ook
        # niet. Wel de terugleverkosten.
        vast = _getal(d.get("feed_in_fixed"))
        return {"bedrag": vast - kosten, "salderen": False, "basis": vast, "opslag": 0.0,
                "kosten": kosten, "vergoeding": 0.0, "bonus": 0.0, "vast": True}
    if markt is None:
        return {"bedrag": None, "salderen": False}
    basis = markt_terug(markt, d)
    # Minstens de helft van marktprijs plus opslag (v0.308.0, `helft_minimum`).
    helft = helft_minimum(markt, d)
    minimum = helft is not None and helft > basis
    if minimum:
        basis = helft
    bedrag = basis - kosten + erbij + extra
    return {"bedrag": bedrag, "salderen": False, "basis": basis, "opslag": 0.0,
            "kosten": kosten, "vergoeding": erbij, "bonus": extra,
            "met_btw": bool(d.get("feed_in_vat")), "minimum": minimum}


Blokken = dict[datetime, tuple[datetime, float]]


def gemiddeld(blokken: Blokken, van: datetime, tot: datetime) -> float | None:
    """Het tijdgewogen gemiddelde over [van, tot), of None als dat niet helemaal bekend is."""
    som = 0.0
    gedekt = 0.0
    for start, (einde, prijs) in blokken.items():
        a, b = max(start, van), min(einde, tot)
        if b <= a:
            continue
        sec = (b - a).total_seconds()
        som += prijs * sec
        gedekt += sec
    lengte = (tot - van).total_seconds()
    if lengte <= 0 or gedekt < lengte - 1.0:
        return None
    return som / gedekt


def lengte(blokken: Blokken) -> timedelta:
    """De gewone lengte van een blok in deze lijst: de mediaan."""
    lengtes = sorted(einde - start for start, (einde, _) in blokken.items())
    return lengtes[len(lengtes) // 2] if lengtes else timedelta(hours=1)


def afronding(blokken: Blokken) -> float:
    """De grootste fout die de afronding van een prijslijst kan geven: een halve laatste decimaal.

    De lijst zegt het zelf: staat elke prijs op drie decimalen, dan is hij op drie
    afgerond. Een lijst met een prijs op meer dan `DECIMALEN` geeft nul.
    """
    fijnst = 0
    for _, prijs in blokken.values():
        for n in range(DECIMALEN + 1):
            if abs(prijs - round(prijs, n)) < 1e-9:
                fijnst = max(fijnst, n)
                break
        else:
            return 0.0
    return 0.5 * 10.0 ** -fijnst


def controleer(all_in: Blokken, markt: Blokken, d: dict, now: datetime) -> dict:
    """De opbouw naast de all-in sensor, over alle blokken die allebei kennen.

    Vergeleken wordt op de grofste van de twee: een leverancier die per uur
    afrekent tegenover een marktprijs per kwartier krijgt het uurgemiddelde.

    `status` is "correct", "afwijking" of "onbekend" (een van de twee mist, of
    ze hebben geen blok samen). Bij een afwijking zegt `vast` of het verschil
    in elk blok even groot is: dan zit het in een bedrag per kWh (de
    energiebelasting of de opslag), en niet in de btw.

    De tolerantie is `TOLERANTIE` plus wat de afronding van de twee lijsten kan
    schelen; die van de marktprijs gaat door de btw heen (`afronding`).
    """
    if not all_in or not markt:
        return {"status": "onbekend", "blokken": 0}
    stap = max(lengte(all_in), lengte(markt))
    begin = now - TERUG
    eerste = min(min(all_in), min(markt))
    laatste = min(max(e for e, _ in all_in.values()), max(e for e, _ in markt.values()))
    # Het raster op de grofste blokken, vanaf het begin van een uur.
    blok = max(eerste, begin).replace(minute=0, second=0, microsecond=0)
    verschillen: list[tuple[datetime, float, float, float]] = []
    while blok + stap <= laatste:
        a = gemiddeld(all_in, blok, blok + stap)
        m = gemiddeld(markt, blok, blok + stap)
        if a is not None and m is not None:
            verschillen.append((blok, a, m, a - inkoop(m, op_dag(d, "dynamic", blok))["totaal"]))
        blok += stap
    if not verschillen:
        return {"status": "onbekend", "blokken": 0}
    alle = [v for *_, v in verschillen]
    grootste = max(alle, key=abs)
    marge = afronding(all_in) + afronding(markt) * btw_factor(d)
    nu = next((v for v in verschillen if v[0] <= now < v[0] + stap), verschillen[-1])
    return {
        "status": "correct" if abs(grootste) <= TOLERANTIE + marge else "afwijking",
        "blokken": len(verschillen),
        "stap_minuten": int(stap.total_seconds() // 60),
        "grootste": grootste,
        "gemiddeld": sum(alle) / len(alle),
        "vast": max(alle) - min(alle) <= TOLERANTIE + 2 * marge,
        "afronding": marge,
        "blok": {"start": nu[0], "einde": nu[0] + stap, "all_in": nu[1], "markt": nu[2],
                 "verschil": nu[3]},
    }


def zon_op_onder(dag: date, lat: float, lon: float) -> tuple[datetime, datetime] | None:
    """Zonsopkomst en zonsondergang op die dag, in UTC, of None als de zon niet op of onder gaat.

    De vergelijking van de NOAA, met de zon 0,833 graad onder de horizon voor
    de breking in de lucht en de rand van de schijf. Op een minuut na wat de
    tabellen zeggen, en dat is genoeg voor een bonus die per uur of per
    kwartier telt. `zonOpOnder` in geld.js doet hetzelfde.
    """
    n = dag.timetuple().tm_yday
    hoek = 2.0 * pi / 365.0 * (n - 1)
    tijdvereffening = 229.18 * (
        0.000075 + 0.001868 * cos(hoek) - 0.032077 * sin(hoek)
        - 0.014615 * cos(2 * hoek) - 0.040849 * sin(2 * hoek)
    )
    declinatie = (
        0.006918 - 0.399912 * cos(hoek) + 0.070257 * sin(hoek) - 0.006758 * cos(2 * hoek)
        + 0.000907 * sin(2 * hoek) - 0.002697 * cos(3 * hoek) + 0.00148 * sin(3 * hoek)
    )
    breedte = radians(lat)
    x = cos(radians(90.833)) / (cos(breedte) * cos(declinatie)) - tan(breedte) * tan(declinatie)
    if x < -1.0 or x > 1.0:
        return None
    uurhoek = degrees(acos(x))
    middag = 720.0 - 4.0 * lon - tijdvereffening
    middernacht = datetime(dag.year, dag.month, dag.day, tzinfo=timezone.utc)
    return (
        middernacht + timedelta(minutes=middag - 4.0 * uurhoek),
        middernacht + timedelta(minutes=middag + 4.0 * uurhoek),
    )


def overdag(start: datetime, einde: datetime, lat: float | None, lon: float | None) -> bool:
    """Of dit blok (in UTC, of met een tijdzone) tussen zonsopkomst en zonsondergang valt.

    Een blok telt als het midden ervan erbinnen ligt. Zonder ligging van de
    woning is het niet te zeggen, en telt een bonus die alleen overdag geldt
    niet: liever te weinig dan een bedrag dat niet uitbetaald wordt.
    """
    if lat is None or lon is None:
        return False
    midden = start + (einde - start) / 2
    if midden.tzinfo is None:
        return False
    midden = midden.astimezone(timezone.utc)
    zon = zon_op_onder(midden.date(), lat, lon)
    return zon is not None and zon[0] <= midden < zon[1]


# Velden van een dynamisch contract die er later bij kwamen, met hun standaard
# (v0.132.0); zie `vingerafdruk`.
LATER = {"feed_in_mode": "market", "feed_in_fixed": 0.0, "feed_in_costs_mode": "kwh", "feed_in_scales": [],
         "feed_in_scales_until": "",
         # Een prijs vanaf een datum (v0.272.0): telt pas mee als er een regel staat.
         "prices_from": [],
         # De vergoeding alleen overdag (v0.306.0): pas als hij aan staat.
         "fee_daytime": False,
         # Het minimum van de helft en de maandbodem (v0.308.0): pas als ze aan staan.
         "feed_in_half": False, "feed_in_month_floor": False}
# En van een vast contract: wat er na salderen geldt (v0.134.0). Leeg is hetzelfde
# als ervoor, dus telt pas mee als het is ingevuld.
LATER_VAST = {"feed_in_tariff_after": None, "feed_in_costs_after": None,
              # De vorm van de terugleverkosten en de schalen (v0.135.0).
              "feed_in_costs_mode": "kwh", "feed_in_scales": [], "feed_in_scales_until": "",
              "prices_from": []}


def vingerafdruk(contract: dict) -> str:
    """Een korte handtekening van alles wat de prijs bepaalt, voor de bevestiging.

    De bewoner bevestigt deze waarden; verandert er daarna iets (een bedrag,
    een sensor, salderen, de leverancier), dan hoort hij opnieuw te kijken.
    Eerdere contracten tellen niet: die gaan over terugkijken.
    """
    def gewoon(waarde):
        # 21 en 21.0 zijn hetzelfde bedrag; het paneel stuurt soms het een en
        # soms het ander terug.
        if isinstance(waarde, bool) or not isinstance(waarde, (int, float)):
            return waarde if waarde is not None else ""
        return round(float(waarde), 6)

    def later(velden: dict, standaard: dict) -> dict:
        # Een veld dat later kwam telt pas mee als het iets anders zegt dan
        # zijn standaard: anders gold elke bevestiging van voor die uitgave
        # niet meer, terwijl er niets aan de prijs veranderde.
        return {k: gewoon(v) for k, v in velden.items() if standaard.get(k, object()) != v}

    deel = {
        "type": contract.get("type"),
        "netting": bool(contract.get("netting")),
        "supplier": contract.get("supplier") or "",
        "fixed": later(contract.get("fixed") or {}, LATER_VAST),
        "dynamic": later(contract.get("dynamic") or {}, LATER),
        "gas": {k: gewoon(v) for k, v in (contract.get("gas") or {}).items()
                if k != "periods" and not (k == "prices_from" and not v)},
        "water": {k: gewoon(v) for k, v in (contract.get("water") or {}).items() if k != "periods"},
    }
    # Het land en het Portugese contract (v0.137.0) tellen alleen in Portugal: een
    # bevestiging van een Nederlands contract van voor deze uitgave blijft gelden.
    if (contract.get("country") or "NL") != "NL":
        deel["country"] = contract.get("country")
        deel["pt"] = json.loads(json.dumps(contract.get("pt") or {}, default=str))
    tekst = json.dumps(deel, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha1(tekst.encode("utf-8")).hexdigest()[:16]


__all__ = [
    "DECIMALEN", "TOLERANTIE", "VANAF_VELDEN", "afronding", "bonus", "btw_factor", "contract_op", "controleer", "gemiddeld",
    "inkoop", "lengte", "markt_terug", "op_dag", "overdag",
    "terug",
    "vingerafdruk", "zon_op_onder",
]
