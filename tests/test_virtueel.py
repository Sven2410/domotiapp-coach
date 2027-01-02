"""Controles op hele laadbeurten in het virtuele huis.

Elk scenario uit `scenarios.py` draait één keer helemaal door, en daarna wordt
er gekeken of de coach deed wat er van hem verwacht wordt: op tijd vol, geen
zekering over de kop, zon vóór net bij een vast contract, de goedkoopste uren
bij een dynamisch contract, en de juiste meldingen op het juiste moment.

Wat hier gemeten wordt is wat de bewoner merkt. Niet welke regel er in de
planner won, maar hoeveel kilowattuur er wanneer uit welk bron kwam, en of de
klaar-tijd gehaald is.

    python tests/test_virtueel.py             # alles, met de samenvatting per scenario
    python tests/test_virtueel.py vast        # alleen de scenario's met "vast" in de naam
    VIRTUEEL_KERNEN=4 python tests/test_virtueel.py   # hooguit vier scenario's tegelijk
"""

import datetime as dt
import multiprocessing
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor

import scenarios
import virtueel
from virtueel import draai, samenvatting

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

FOUT = 0
GOED = 0


def controle(naam, gelukt, uitleg=""):
    global FOUT, GOED
    if gelukt:
        GOED += 1
    else:
        FOUT += 1
        print(f"  FOUT  {naam}: {uitleg}")


filter_ = sys.argv[1] if len(sys.argv) > 1 else ""
gekozen = [sc for sc in scenarios.ALLE if not filter_ or filter_ in sc.naam]


def _kernen():
    """Hoeveel scenario's tegelijk: `VIRTUEEL_KERNEN`, anders elke kern.

    Sinds 25-10-2026 naast elkaar. De scenario's hangen niet van elkaar af, en één voor
    één duurde een ronde op een machine met twaalf kernen 35 minuten op één ervan. Alleen
    met `fork` (Linux, macOS): `spawn` laadt dit bestand opnieuw in elk proces en draait
    dan alles daar nog eens. Elders, of met `VIRTUEEL_KERNEN=1`, één voor één zoals vroeger.
    """
    try:
        gevraagd = int(os.environ.get("VIRTUEEL_KERNEN") or 0)
    except ValueError:
        gevraagd = 0
    if "fork" not in multiprocessing.get_all_start_methods():
        return 1
    return max(1, gevraagd or os.cpu_count() or 1)


V = {}
kernen = min(_kernen(), len(gekozen))
if kernen > 1:
    with ProcessPoolExecutor(kernen, mp_context=multiprocessing.get_context("fork")) as pool:
        # Elk scenario apart ingediend, zodat een vrije kern meteen het volgende pakt; de
        # uitkomsten in de volgorde van `scenarios.ALLE`, dus dezelfde uitvoer als één voor één.
        # De batterijscenario's eerst: die rekenen tot vier minuten per stuk (de rest een paar
        # seconden), en achteraan in de lijst werden ze een staart van minuten op een paar kernen.
        zwaar = sorted(gekozen, key=lambda sc: sc.batterij is None)
        lopend = {sc.naam: pool.submit(draai, sc) for sc in zwaar}
        for sc in gekozen:
            V[sc.naam] = lopend[sc.naam].result()
            print(samenvatting(V[sc.naam]), flush=True)
else:
    for sc in gekozen:
        V[sc.naam] = draai(sc)
        print(samenvatting(V[sc.naam]))
print()


def v(naam):
    return V.get(naam)


def gehaald(verloop):
    if verloop.klaar_tijd is None:
        return True
    grens = min(verloop.scenario.auto.laadgrens, virtueel.planner.FULL_PERCENT)
    return verloop.soc_bij_klaar_tijd is not None and verloop.soc_bij_klaar_tijd >= grens


def meldingen(verloop, tekst):
    return [m for _, m in verloop.meldingen if tekst in m]


def regels_in(verloop, van, tot):
    """De regels tussen twee kloktijden, elke dag van de proef."""
    return [
        r for r in verloop.regels
        if virtueel._uur(van) <= r.tijd.hour + r.tijd.minute / 60 < virtueel._uur(tot)
    ]


def laadt_tussen(verloop, van, tot):
    return any(r.paal_w > 0 for r in regels_in(verloop, van, tot))


# Sinds 05-09-2026 mag een bekend uur dat goedkoper is dan het gemiddelde van
# alle bekende uren ook van het net, zolang de prijzen tot de klaar-tijd er nog
# niet zijn. De eigenaar, na een ochtend wachten in de klantwoning: "nu hebben we dus
# niks bespaard." De coach middelt over alles wat hij kent; hier benaderd als
# alle uren tot en met de dag van de regel.
def gemiddelde_tot(verloop, datum):
    per_uur = {}
    for r in verloop.regels:
        if r.tijd.date() <= datum and r.prijs is not None:
            per_uur.setdefault((r.tijd.date(), r.tijd.hour), r.prijs)
    return sum(per_uur.values()) / len(per_uur) if per_uur else None


def onder_gemiddelde(verloop, r):
    g = gemiddelde_tot(verloop, r.tijd.date())
    return g is not None and r.prijs is not None and r.prijs < g


def net_onder_gemiddelde(verloop, regels):
    """Meer van het net dan de ondergrens alleen in uren onder het gemiddelde."""
    return all(onder_gemiddelde(verloop, r) for r in regels
               if r.paal_w > r.over_w + 50 and r.paal_amps > 6.01)


# --- voor elk scenario --------------------------------------------------------

print("=== elk scenario: geen valse meldingen, geen onbekende regel, zekering heel ===")
for naam, vl in V.items():
    s = vl.scenario
    controle(f"{naam}: elke ronde gaf een besluit",
             not [r for r in vl.regels if r.regel in ("?", "")], "")
    controle(f"{naam}: geen fouten in het harnas", not vl.fouten, "; ".join(vl.fouten))
    # Een auto die vol is, is niet te laat. Tot 04-09-2026 kwam er elke ochtend
    # "was om 06:00 nog niet vol, hij staat nu op 100%".
    if gehaald(vl) and vl.klaar_tijd is not None:
        controle(f"{naam}: geen 'nog niet vol' over een auto die op tijd vol was",
                 not meldingen(vl, "nog niet vol"), f"{meldingen(vl, 'nog niet vol')}")
    # Nooit "100%" naast "nog niet vol" (v0.287.0): de accustand gaat naar beneden afgerond.
    controle(f"{naam}: geen 100% in een melding over niet vol",
             not [m for m in meldingen(vl, "nog niet vol") if "100%" in m], f"{meldingen(vl, 'nog niet vol')}")
    # Hooguit een minuut boven de zekering. Dat is wat de coach nodig heeft:
    # de fasemeting wordt over anderhalve minuut gladgestreken (zie
    # `_gladde_fase` in coach.py), dus een echte sprong in het huisverbruik
    # heeft daar pas na een halve minuut de meerderheid. Een zekering houdt
    # dat; een coach die het langer laat lopen is fout.
    # Elke beurt staat in de opslag met wat hij kostte en bespaarde (de eigenaar op
    # 05-09-2026: "het belangrijkste voor de klant"). De kilowatturen erin
    # zijn dezelfde als het huis mat, en het geld is nooit verzonnen: zonder
    # prijs staat er geen besparing.
    if vl.geladen_kwh > 1:
        # Alleen de laadbeurten: een vaatwasser die dezelfde nacht draait, staat er ook in (v0.281.0,
        # `vaatwasser-accu-uitloop`: 17,5 kWh in de auto en 0,9 in de vaatwasser).
        kwh_beurten = sum(b["kwh"] for b in vl.beurten if b.get("kind", "laden") == "laden")
        controle(f"{naam}: de beurten in de opslag tellen op tot wat er geladen is",
                 vl.beurten and abs(kwh_beurten - vl.geladen_kwh) <= max(0.5, 0.03 * vl.geladen_kwh),
                 f"{kwh_beurten:.1f} in {len(vl.beurten)} beurt(en) tegen {vl.geladen_kwh:.1f} geladen")
        controle(f"{naam}: zon in de beurten is niet meer dan het huis aan zon zag",
                 sum(b["solar_kwh"] for b in vl.beurten) <= vl.uit_zon_kwh + max(0.5, 0.05 * vl.geladen_kwh),
                 f"{sum(b['solar_kwh'] for b in vl.beurten):.1f} tegen {vl.uit_zon_kwh:.1f}")
        # Het verslag noemt nooit minder dan het geld telt (v0.193.0). In een klantwoning
        # op 03-11-2026 zei het "15,7 kWh" en rekende het geld met 17,75: de teller van
        # de paal liep achter. Meer mag wel, tot wat er werkelijk in ging: de geijkte
        # teller wint als hij hoger is (warmtepomp-nacht: 42,6 in het verslag, 41,8 in
        # het geld, 42,8 in de auto), of het geld als dat er zelf al iets boven zit
        # (easee-fasekeuze: 51,55 tegen 51,36). Alleen bij één laadbeurt, want dan is duidelijk
        # welke regel bij welk verslag hoort. Met 0,15 kWh speling sinds v0.234.0: zonder de valse
        # herstart komt het verslag vóór de volgende stap van de teller, en dan telt `_geladen` de
        # teller plus de eigen staart (groep-paal-en-batterij-los: 51,47 tegen 51,35 in het geld).
        laden = [b for b in vl.beurten if b.get("kind", "laden") == "laden"]
        vol = [m for m in meldingen(vl, "is vol") if " kWh, " in m]
        if len(laden) == 1 and len(vol) == 1:
            getal = re.search(r"(\d+(?:,\d+)?) kWh, ", vol[0])
            gezegd = float(getal.group(1).replace(",", ".")) if getal else None
            controle(f"{naam}: het verslag noemt minstens de kWh van het geld, en niet meer dan geld of auto",
                     gezegd is not None and laden[0]["kwh"] - 0.05 <= gezegd <= max(laden[0]["kwh"], vl.geladen_kwh) + 0.15,
                     f"verslag {gezegd} tegen {laden[0]['kwh']:.2f} in de beurt, {vl.geladen_kwh:.2f} geladen")
        # Bespaard is de maat (vanaf het inpluggen op vol vermogen) min wat er
        # betaald is, en nooit onder nul. De eigenaar: "een min getal bij besparen
        # kan helemaal niet."
        controle(f"{naam}: bespaard is de maat min betaald, nooit onder nul, of onbekend",
                 all((b["saved"] is None and b["ref_cost"] is None)
                     or abs(b["saved"] - max(0.0, b["ref_cost"] - b["paid"])) < 0.001 for b in vl.beurten), "")
        # Het zondeel is wat de eigen zon scheelde tegenover inkopen: nooit meer
        # dan de zon-kilowatturen maal het verschil tussen inkoop en teruglevering.
        controle(f"{naam}: het zondeel van bespaard past bij de zon-kilowatturen",
                 all(0.0 <= b["solar_saved"] <= b["solar_kwh"] * 1.0 + 0.001 for b in vl.beurten),
                 f"{[(b['device'], b['solar_kwh'], b['solar_saved']) for b in vl.beurten]}")
    # Een minuut per keer dat er iets groots aangaat: `warmtepomp-nacht` zet
    # negenenveertig keer 22 A op één fase, en elke keer volgt de auto de
    # lagere limiet met zijn eigen aanloop van een halve minuut.
    over = [r for r in vl.regels if max(r.fase_amps) > s.zekering]
    sprongen = sum(1 for g in s.gebeurtenissen if g[1] == "oven")
    # Een last die hooguit eens per tien minuten kort aangaat telt net zo (v0.221.0, `uitschieter-hele-amps`): die
    # eerste meting staat er al voor de coach hem ziet. Een puls van om de paar seconden niet, die is één last.
    if s.huis.puls is not None and s.huis.puls[2] >= 10:
        sprongen += int(s.duur_uren * 60 // s.huis.puls[2])
    sprongen = max(1, sprongen)
    controle(f"{naam}: de zekering wordt hooguit een minuut per sprong overschreden",
             len(over) * vl.stap_uur * 60 <= 1.0 * sprongen, f"{len(over) * vl.stap_uur * 60:.1f} minuten boven "
             f"{s.zekering} A, hoogste {vl.hoogste_fase:.1f} A, {sprongen} sprongen")
    # Alleen als de auto zijn accustand zelf meldt. Met een opgegeven stand
    # rekent de coach met de teller van de paal, en die loopt bij een Easee
    # tot een uur achter; dan zegt het verslag "staat op 87%" over een auto
    # die vol is. Dat staat open, zie waar-gebleven.md van 04-09-2026.
    # Een auto die al vol was toen de proef begon heeft geen beurt en dus geen
    # verslag; dat zijn de vaatwasserscenario's.
    if vl.klaar_op is not None and s.auto.laadgrens >= 100 and s.auto.meldt_soc and vl.geladen_kwh > 0.1:
        # Een gastauto aan dezelfde paal (v0.208.0) is een eigen beurt, met een eigen verslag.
        # En een auto die terugkomt na een paal die bleef hangen (v0.216.0) ook.
        gasten = sum(1 for g in s.gebeurtenissen if g[1] in ("gast_in", "auto_terug"))
        controle(f"{naam}: precies één keer 'is vol' gemeld per auto",
                 len(meldingen(vl, "is vol")) == 1 + gasten, f"{meldingen(vl, 'is vol')}")
    # De eigenaar op 04-09-2026: "De eindtijd is heel belangrijk. Een uur daarvoor
    # moet hij altijd klaar zijn." Vijf minuten speling voor de aanloop.
    # `afbouw-krap` is met opzet de beurt waarin de coach nog niet weet dat de
    # auto bovenin afbouwt: hij wordt vol in het laatste uur, en juist daarom
    # leert hij het; zie `afbouw-krap-geleerd`. `warmtepomp-nacht` is het huis
    # waar dat uur voor bedoeld is: een warmtepomp zonder patroon eet er een
    # deel van op, en het gemeten plafond (v0.61.0) ziet het opnieuw aanlopen
    # na elke onderbreking niet voordat er geladen wordt. Vol vóór de
    # klaar-tijd, en dat staat in zijn eigen controle. `ford-geen-ruimte` (v0.192.0) laadt na het koken
    # onafgebroken op 16 A; de negen minuten die de auto na de herstart nodig heeft zijn er niet in te
    # halen. Zonder `tight` stopt hij voor de zekering, en dat wilde de eigenaar: "veiligheid voorop".
    # `afbouw-laatste-procent` (v0.287.0) komt met opzet te laat aan de paal en laadt vanaf de kabel op vol
    # vermogen: hij gaat over de melding om de klaar-tijd, niet over het uur.
    if (gehaald(vl) and vl.klaar_tijd is not None and vl.klaar_op is not None
            and naam not in ("afbouw-krap", "warmtepomp-nacht", "ford-geen-ruimte", "afbouw-laatste-procent")):
        controle(f"{naam}: een uur voor de klaar-tijd al vol",
                 vl.klaar_op <= vl.klaar_tijd - virtueel.dt.timedelta(minutes=55),
                 f"vol om {vl.klaar_op:%H:%M}, klaar-tijd {vl.klaar_tijd:%H:%M}")
    # En nooit van het net in de avondpiek, welk contract ook. Alleen snelladen
    # en een klaar-tijd die anders niet gehaald wordt gaan daar overheen. Een
    # halve kilowattuur speling: de coach houdt een lopende beurt drie ronden
    # op de ondergrens aan voordat hij stopt (`_keep_alive`), en dat is bij een
    # driefasige auto 0,4 kWh over de grens heen.
    # Sinds v0.79.0 alleen bij een vast contract: bij dynamisch is de piek een
    # gewoon uur op zijn prijs (de bewoner van de eerste woning, 22-09-2026).
    if (naam not in ("snelladen", "snelladen-avond", "accustand-herstart", "vast-onhaalbare-klaar-tijd",
                     "eenfase-krappe-zekering", "ford-geen-ruimte",
                     # Om 18:00 thuis en om 19:00 klaar: de klaar-tijdregel mag erdoor (eis 4, v0.270.0).
                     "auto-twee-tijden-vast")
            and vl.scenario.contract.startswith("vast")):
        controle(f"{naam}: niets van het net in de avondpiek",
                 vl.net_kwh_tussen("18:00", "20:00") < 0.6,
                 f"{vl.net_kwh_tussen('18:00', '20:00'):.2f} kWh tussen 18:00 en 20:00")

# --- vast contract: zon voor net, net pas na de avondpiek ---------------------

print("=== vast contract ===")
if (vl := v("vast-zonnig")):
    controle("zonnig: alles uit de zon", vl.uit_net_kwh < 0.3, f"net {vl.uit_net_kwh:.2f} kWh")
    controle("zonnig: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("zonnig: één keer aan, één keer uit", vl.wissels() <= 2, f"{vl.wissels()} wissels")
    controle("zonnig: niet duurder dan het optimum plus een cent",
             vl.optimum is not None and vl.kosten <= vl.optimum + 0.02,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")
    controle("zonnig: de coach begint zodra er genoeg zon over is, zonder eerst bij te kopen",
             not laadt_tussen(vl, "07:00", "08:30"), "laadde al voor 08:30")

# Dezelfde dag aan een Alfen (23-09-2026): dezelfde uitkomst, maar via een
# number zonder houdbaarheid en zonder startwoord. Wat hier bewaakt wordt is
# dat de coach de limiet elke minuut opnieuw schrijft, want anders valt de
# paal na zijn geldigheidsduur terug op zijn veilige stroom en laadt de auto
# op 16 A door terwijl de coach 0 zei.
if (va := v("alfen-vast-zonnig")) and (vz := v("vast-zonnig")):
    controle("alfen: dezelfde kilowatturen als aan een Easee",
             abs(va.geladen_kwh - vz.geladen_kwh) < 0.3, f"alfen {va.geladen_kwh:.2f}, easee {vz.geladen_kwh:.2f}")
    controle("alfen: dezelfde kosten als aan een Easee",
             abs(va.kosten - vz.kosten) < 0.03, f"alfen {va.kosten:.2f}, easee {vz.kosten:.2f}")
    controle("alfen: op tijd vol", gehaald(va), f"{va.soc_bij_klaar_tijd}")
    controle("alfen: er gaat nooit een startwoord of een Easee-dienst heen",
             not any(d in ("action_command", "set_charger_dynamic_limit") for _, d, _ in va.opdrachten),
             f"{sorted({d for _, d, _ in va.opdrachten})}")
    controle("alfen: de paal viel nooit terug op zijn veilige stroom", va.paal_terugvallen == 0, f"{va.paal_terugvallen} keer")
    schrijf = [t for t, d, _ in va.opdrachten if d == "set_value"]
    gaten = [(b - a).total_seconds() for a, b in zip(schrijf, schrijf[1:])]
    controle("alfen: zolang er een auto hangt gaat de limiet elke minuut opnieuw de number in",
             schrijf and max(gaten) <= 61, f"grootste gat {max(gaten) if gaten else None} s over {len(schrijf)} opdrachten")

if (va := v("alfen-dynamisch-zonnig")) and (vz := v("dynamisch-zonnig")):
    controle("alfen dynamisch: dezelfde kosten als aan een Easee",
             abs(va.kosten - vz.kosten) < 0.03, f"alfen {va.kosten:.2f}, easee {vz.kosten:.2f}")
    controle("alfen dynamisch: de pauze op 0 A wordt elke minuut opnieuw geschreven en de paal valt niet terug",
             va.paal_terugvallen == 0 and not laadt_tussen(va, "07:00", "10:59"),
             f"{va.paal_terugvallen} keer teruggevallen")

if (va := v("alfen-doel-80")) and (vz := v("doel-80")):
    controle("alfen doel 80: stopt rond 80% en blijft daar, want de 0 wordt elke minuut opnieuw geschreven",
             va.soc_bij_klaar_tijd is not None and 79 <= va.soc_bij_klaar_tijd <= 84 and va.paal_terugvallen == 0,
             f"soc {va.soc_bij_klaar_tijd}, {va.paal_terugvallen} keer teruggevallen")
    controle("alfen doel 80: evenveel geladen als aan een Easee",
             abs(va.geladen_kwh - vz.geladen_kwh) < 0.3, f"alfen {va.geladen_kwh:.2f}, easee {vz.geladen_kwh:.2f}")

# De auto stopt zelf op 80% aan een Alfen. Met v0.98.0 in het virtuele huis: vanaf 13:00
# de hele nacht elke zeventien minuten een kwartier 16 A aanbieden en een minuut 0, zoals
# in de eerste woning op 25-09-2026 met de Tesla. Nu: een kwartier, één herstart, het
# verslag, en dan klaar tot de ochtend. Net als aan een Easee.
if (va := v("alfen-laadgrens-80")) and (ve := v("laadgrens-80")):
    verslag_al = next((t for t, m in va.meldingen if "laadt niet verder" in m), None)
    na_al = [r for r in va.regels if verslag_al is not None and r.tijd > verslag_al]
    print(f"  alfen-laadgrens-80: verslag {verslag_al}, daarna {sum(1 for r in na_al if r.amps > 0)} minuten aanbod")
    controle("alfen laadgrens: na het verslag biedt hij niets meer aan, klaar blijft klaar",
             verslag_al is not None and na_al and all(r.amps == 0 for r in na_al),
             f"{sorted({(r.regel, r.amps) for r in na_al if r.amps > 0})}")
    controle("alfen laadgrens: één herstart, één verslag, en geen 'neemt al 20 minuten niets'",
             len(meldingen(va, "binnen een kwartier verder")) == 1 and len(meldingen(va, "laadt niet verder")) == 1
             and not meldingen(va, "neemt al"), f"{[m for _, m in va.meldingen]}")
    controle("alfen laadgrens: evenveel geladen als aan een Easee",
             abs(va.geladen_kwh - ve.geladen_kwh) < 0.3, f"alfen {va.geladen_kwh:.2f}, easee {ve.geladen_kwh:.2f}")

# De fasewissel van een Alfen (v0.104.0). De eigenaar op 30-09-2026: "op die manier
# kan ik wel al op 1,4 kW zon beginnen met laden iig." En eis 3: nooit wisselen
# terwijl de auto trekt; eerst 0 A, zoals evcc het in de eerste woning deed.
if (vf := v("alfen-fasen-zon-bewolkt")) and (vd := v("alfen-drie-zon-bewolkt")):
    print(f"  bewolkt, driefasige auto in de modus zon: zonder wisselen {vd.geladen_kwh:.1f} kWh, "
          f"met {vf.geladen_kwh:.1f} kWh (zon {vf.uit_zon_kwh:.1f}), {len(vf.fase_wissels)} wissels")
    controle("fasen: op een bewolkte dag laadt hij op één fase waar drie fasen niets deden",
             vf.geladen_kwh > vd.geladen_kwh + 5 and vf.uit_zon_kwh > vf.uit_net_kwh * 10,
             f"{vf.geladen_kwh:.1f} tegen {vd.geladen_kwh:.1f}, zon {vf.uit_zon_kwh:.1f} net {vf.uit_net_kwh:.1f}")
    controle("fasen: de paal die niet mag wisselen krijgt nooit een wissel",
             not vd.fase_wissels and not vd.regels_met("fasewissel"), f"{vd.fase_wissels}")
for naam in ("alfen-fasen-zon-bewolkt", "alfen-fasen-wisselend", "alfen-fasen-helder", "alfen-fasen-dynamisch"):
    if (vl := v(naam)):
        tijden = [t for t, *_ in vl.fase_wissels]
        gaten = [(b - a).total_seconds() / 60 for a, b in zip(tijden, tijden[1:])]
        controle(f"{naam}: nooit wisselen terwijl de auto trekt",
                 vl.fase_wissels and not any(trok for *_, trok in vl.fase_wissels), f"{vl.fase_wissels}")
        controle(f"{naam}: minstens tien minuten tussen twee wissels",
                 all(g >= 10 for g in gaten), f"{[round(g) for g in gaten]}")
        controle(f"{naam}: de paal valt nooit terug op zijn veilige stroom",
                 vl.paal_terugvallen == 0, f"{vl.paal_terugvallen}")
if (vl := v("alfen-fasen-wisselend")):
    controle("fasen, wolkenvelden: niet heen en weer (hooguit zes wissels per dag)",
             len(vl.fase_wissels) <= 12, f"{len(vl.fase_wissels)}")
if (vl := v("alfen-fasen-helder")):
    controle("fasen, helder: 's ochtends op één fase, midden op de dag op drie, 's middags weer één",
             [f for _, f, _ in vl.fase_wissels] == [1, 3, 1], f"{vl.fase_wissels}")
if (vf := v("alfen-fasen-dynamisch")) and (vd := v("alfen-drie-dynamisch")):
    print(f"  dynamisch met planning: zonder wisselen €{vd.kosten:.2f}, met €{vf.kosten:.2f}, "
          f"wissels {[(f'{t:%H:%M}', f) for t, f, _ in vf.fase_wissels]}")
    controle("fasen, dynamisch: op tijd vol, net als zonder wisselen", gehaald(vf) and gehaald(vd),
             f"{vf.soc_bij_klaar_tijd} / {vd.soc_bij_klaar_tijd}")
    controle("fasen, dynamisch: niet duurder dan zonder wisselen", vf.kosten <= vd.kosten + 0.02,
             f"€{vf.kosten:.2f} tegen €{vd.kosten:.2f}")
    eerste_net = next((r.tijd for r in vf.regels if r.regel.startswith("cheap-hour")), None)
    naar_drie = next((t for t, f, _ in vf.fase_wissels if f == 3), None)
    controle("fasen, dynamisch: vóór het eerste goedkope uur van het net staat hij op drie fasen",
             eerste_net is not None and naar_drie is not None and naar_drie <= eerste_net, f"{naar_drie} / {eerste_net}")
# Een ronde zonder fasemeting laat de gemeten fase staan (v0.106.1). In de eerste
# woning op 03-10-2026 ging de paal met 4,3 kW zon om de paar minuten van 13 naar
# 6 A, omdat de stroom van de Alfen niet opnieuw meldt als hij gelijk blijft. Met
# v0.106.0 hier 16 en 6 A om de zeven minuten, en vol om 16:25 in plaats van 13:32.
if (vs := v("alfen-een-fase-zon")) and (vv := v("alfen-een-fase-zon-vers")):
    terug = [r for r in regels_in(vs, "11:00", "15:00")
             if r.tijd.date() == vs.regels[0].tijd.date() and r.regel.startswith("zon-modus") and r.amps <= 8]
    print(f"  driefasig profiel op 1 Phase, helder: vol om {vs.klaar_op:%a %H:%M} "
          f"(met een stroom die elke ronde meldt {vv.klaar_op:%a %H:%M}), {len(terug)} rondes op 8 A of minder tussen 11 en 15")
    controle("een fase: midden op een heldere dag nooit terug naar de ondergrens", not terug,
             f"{[(f'{r.tijd:%H:%M}', r.amps) for r in terug[:6]]}")
    controle("een fase: even snel vol als met een stroom die elke ronde meldt",
             vs.klaar_op is not None and vv.klaar_op is not None
             and abs((vs.klaar_op - vv.klaar_op).total_seconds()) <= 600, f"{vs.klaar_op} / {vv.klaar_op}")
    controle("een fase: de bewoner hoort één keer dat het profiel niet klopt",
             len(meldingen(vs, "één fase geladen")) == 1, f"{[m for _, m in vs.meldingen]}")

# Easee wisselt nooit, ook niet met de vink: die hoort alleen bij een Alfen.
fout_easee = [naam for naam, vl in V.items()
              if vl.scenario.paal.merk != "alfen" and (vl.fase_wissels or vl.regels_met("fasewissel"))]
controle("fasen: geen enkel scenario aan een Easee wisselt", not fout_easee, f"{fout_easee}")

# Een Alfen die de stroom aanneemt en op B1 blijft (v0.241.0): de kaart en beide meldingen noemen de paal,
# en niets zegt meer dat de kabel eruit moet. Ook na een herstart halverwege maar één keer.
for naam in ("alfen-houdt-tegen", "alfen-houdt-tegen-herstart"):
    if (vl := v(naam)):
        controle(f"{naam}: de kaart zegt dat de paal de stroom tegenhoudt",
                 bool(vl.regels_met("paal-houdt-tegen")) and not [r for r in vl.regels_met("waiting-for-car")
                                                                    if r.tijd.hour < 11], "")
        controle(f"{naam}: de melding na het proefladen noemt de paal, één keer",
                 len(meldingen(vl, "geeft geen stroom vrij aan Bus. De coach probeerde het 3 keer.")) == 1,
                 f"{[m for _, m in vl.meldingen]}")
        controle(f"{naam}: de melding na 20 minuten aanbod noemt de paal, één keer",
                 len(meldingen(vl, "geeft al 20 minuten geen stroom vrij aan Bus")) == 1, f"{[m for _, m in vl.meldingen]}")
        controle(f"{naam}: geen melding over de kabel of de auto die niets neemt",
                 not meldingen(vl, "kabel") and not meldingen(vl, "geen stroom af"), f"{[m for _, m in vl.meldingen]}")
        controle(f"{naam}: daarna op zon en op tijd vol", gehaald(vl) and vl.kosten < 1.5,
                 f"{vl.soc_bij_klaar_tijd} {vl.kosten:.2f}")
if (vl := v("alfen-auto-wordt-niet-wakker")):
    controle("alfen, auto neemt niets (B2): het blijft de auto, niet de paal",
             not vl.regels_met("paal-houdt-tegen") and not meldingen(vl, "vrij aan"), f"{[m for _, m in vl.meldingen]}")
fout_tegen = [naam for naam, vl in V.items()
              if not naam.startswith("alfen-houdt-tegen") and vl.regels_met("paal-houdt-tegen")]
controle("geen ander scenario, Easee of Alfen, houdt de stroom tegen", not fout_tegen, f"{fout_tegen}")

if (vl := v("vast-bewolkt")):
    controle("bewolkt: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    # Vóór acht uur komt er alleen net bij als aanvulling onder de ondergrens
    # van de paal: er is zon, alleen niet genoeg voor 6 A, en dan is bijkopen
    # tot die 6 A goedkoper dan die zon weggeven en 's nachts alles kopen. Zie
    # `charge_cost` en de "vloer" in `schijven`. Nooit méér dan dat.
    controle("bewolkt: vóór de avondpiek hooguit de ondergrens bijgekocht",
             all(r.paal_amps <= 6.01 for r in regels_in(vl, "00:00", "20:00") if r.paal_w > r.over_w + 50),
             f"{vl.net_kwh_tussen('00:00', '20:00'):.2f} kWh van het net voor acht uur")
    controle("bewolkt: de zon die er was is gebruikt", vl.uit_zon_kwh > 5, f"{vl.uit_zon_kwh:.1f}")
    controle("bewolkt: na acht uur rustig aan", bool(vl.regels_met("easy-pace")), "geen easy-pace")
    # De wekronde telt niet mee: die biedt met opzet het hele plafond aan en
    # duurt één ronde, zie `WAKE_AMPS` in planner.py.
    controle("bewolkt: rustig aan is nooit vol vermogen",
             all(r.amps < 16 for r in vl.regels_met("easy-pace") if "+wake" not in r.regel),
             "16 A in easy-pace")

if (vl := v("vast-geen-panelen")):
    controle("geen panelen: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("geen panelen: niets voor acht uur 's avonds",
             not laadt_tussen(vl, "07:00", "20:00"), "laadde overdag")
    controle("geen panelen: rustig tempo", bool(vl.regels_met("easy-pace")), "geen easy-pace")
    controle("geen panelen: rustig aan haalt de klaar-tijd zonder sprint",
             not vl.regels_met("deadline"), "de klaar-tijdregel moest het redden")

if (vl := v("vast-wisselend")):
    controle("wisselend: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("wisselend: niet elke wolk een stop", vl.wissels() <= 8, f"{vl.wissels()} wissels")
    controle("wisselend: nauwelijks van het net", vl.uit_net_kwh < 1.5, f"{vl.uit_net_kwh:.2f}")

if (vl := v("vast-salderen")):
    controle("salderen: eigen zon blijft goedkoper dan het net", vl.uit_net_kwh < 0.3,
             f"net {vl.uit_net_kwh:.2f}")
    controle("salderen: op tijd vol", gehaald(vl), "")

# Portugal (v0.137.0): een contract met tijdvakken laadt in de daluren, en zonder salderen.
if (vp := v("pt-bihorario")):
    dal = round((0.1340 + 0.001) * 1.23, 6)
    print(f"  portugal: €{vp.kosten:.2f} voor {vp.geladen_kwh:.1f} kWh, daltarief {dal}")
    controle("portugal: niets van het net voor de daluren", not laadt_tussen(vp, "18:30", "23:00"), "")
    controle("portugal: op tijd vol", gehaald(vp), f"{vp.soc_bij_klaar_tijd}")
    controle("portugal: alles tegen het daltarief", abs(vp.kosten - vp.geladen_kwh * dal) < 0.02,
             f"€{vp.kosten:.2f} tegen €{vp.geladen_kwh * dal:.2f}")

# Zonder accustand, in de goedkope uren (v0.185.0): een vinkje bij de paal, standaard uit. Van het net
# alleen in het goedkoopste blok, op vol vermogen; de klaar-tijd telt niet, en de coach vraagt nooit om
# de accustand. `pt-bihorario` is dezelfde avond zonder het vinkje.
if (vz := v("pt-bi-zonder-accustand")):
    dal = round((0.1340 + 0.001) * 1.23, 6)
    print(f"  zonder accustand: €{vz.kosten:.2f} voor {vz.geladen_kwh:.1f} kWh, vol om {vz.klaar_op}")
    controle("zonder accustand: niets van het net voor de daluren", not laadt_tussen(vz, "18:30", "23:00"), "")
    controle("zonder accustand: om 23:00 op vol vermogen",
             any(r.regel == "blok" and r.amps == 16 for r in regels_in(vz, "23:00", "23:05")), "")
    controle("zonder accustand: na de herstart van 23:30 laadt hij door",
             all(r.paal_w > 0 for r in regels_in(vz, "23:35", "23:59")), "")
    controle("zonder accustand: alles tegen het daltarief", abs(vz.kosten - vz.geladen_kwh * dal) < 0.02,
             f"€{vz.kosten:.2f} tegen €{vz.geladen_kwh * dal:.2f}")
    controle("zonder accustand: nooit gevraagd om de accustand, en niets kritieks",
             not meldingen(vz, "accustand") and not [g for g in vz.geschiedenis if g.get('kind') == 'kritiek'], f"{vz.meldingen}")
if (vg := v("pt-bi-zonder-accustand-groot")):
    # Op het besluit, niet op het vermogen: in de minuut van een wissel meet de paal nog wat ervoor kwam.
    buiten = [r for r in vg.regels if r.amps > 0 and not (r.tijd.hour >= 23 or r.tijd.hour < 9)]
    print(f"  groot: {vg.geladen_kwh:.1f} kWh, net {vg.uit_net_kwh:.1f}, buiten de daluren {len(buiten)} minuten, "
          f"allemaal {sorted({r.regel for r in buiten})}")
    controle("grote auto zonder accustand: buiten de daluren alleen op zon",
             buiten and all(r.regel == "surplus" for r in buiten), f"{sorted({r.regel for r in buiten})}")
    controle("grote auto zonder accustand: om 09:00 niet vol, en daar geen melding over",
             all(r.soc < 100 for r in vg.regels if r.tijd.hour == 8) and not meldingen(vg, "niet vol")
             and not [g for g in vg.geschiedenis if g.get('kind') == 'kritiek'], f"{vg.meldingen}")
    controle("grote auto zonder accustand: de volgende nacht verder, tot hij vol is",
             any(r.regel == "blok" and r.tijd.day == vg.regels[0].tijd.day + 1 and r.tijd.hour == 23 for r in vg.regels)
             and vg.klaar_op is not None, f"{vg.klaar_op}")
if (vd := v("dynamisch-zonder-accustand-donker")):
    net = [r for r in vd.regels if r.amps > 0]
    uren = sorted({r.tijd.replace(minute=0, second=0, microsecond=0) for r in net})
    print(f"  dynamisch zonder accustand, donker: {vd.uit_net_kwh:.1f} kWh in {[f'{u:%a %H}' for u in uren]}")
    controle("dynamisch zonder accustand: van het net in één uur, het goedkoopste dat hij kende",
             len(uren) == 1 and all(r.regel.startswith("blok") for r in net)
             and all(r.prijs <= min(q.prijs for q in vd.regels if q.prijs is not None) + 1e-6 for r in net),
             f"{uren}")
    controle("dynamisch zonder accustand: de klaar-tijd telt niet, en geen melding dat hij niet vol is",
             not any(r.regel in ("deadline", "overdue") for r in vd.regels) and not meldingen(vd, "niet vol"),
             f"{vd.meldingen}")

# Na 1-1-2027 de terugleverprijs van na salderen, ook met het vinkje aan (v0.134.0).
if (vn := v("vast-na-salderen")) and (vl := v("vast-na-salderen-leeg")):
    print(f"  na salderen: €{vn.kosten:.2f}, zonder bedragen €{vl.kosten:.2f}, zon {vn.uit_zon_kwh:.1f} kWh")
    controle("na 1-1-2027: de zon kost de vergoeding min de kosten van na salderen",
             abs(vn.kosten - vn.betaald - vn.uit_zon_kwh * (0.0721 - 0.052756)) < 0.01, f"€{vn.kosten:.2f}")
    controle("zonder bedragen voor na salderen de vergoeding en de kosten van ervoor",
             abs(vl.kosten - vl.betaald - vl.uit_zon_kwh * 0.124) < 0.01, f"€{vl.kosten:.2f}")
    controle("na 1-1-2027: op tijd vol, van de zon", gehaald(vn) and vn.uit_net_kwh < 0.3,
             f"net {vn.uit_net_kwh:.2f}")

# Terugleverkosten in vier vormen (v0.135.0): wat de zon in de bus kost is wat hij anders
# had opgebracht, in de vorm van het contract.
for naam, waard in (("vast-kosten-per-kwh", 0.25 - 0.05), ("vast-kosten-schalen", 0.25),
                    ("vast-kosten-overschot", 0.25), ("vast-kosten-overschot-netto-terug", 0.12 - 0.05)):
    if (vk := v(naam)):
        per_kwh = (vk.kosten - vk.betaald) / vk.uit_zon_kwh if vk.uit_zon_kwh else None
        print(f"  {naam}: zon {vk.uit_zon_kwh:.1f} kWh, kost {vk.kosten - vk.betaald:.2f}, per kWh {per_kwh}")
        controle(f"{naam}: de zon kost {waard:.2f} per kWh",
                 vk.uit_zon_kwh > 1 and abs(vk.kosten - vk.betaald - vk.uit_zon_kwh * waard) < 0.01,
                 f"€{vk.kosten - vk.betaald:.2f} voor {vk.uit_zon_kwh:.1f} kWh")
        controle(f"{naam}: op tijd vol", gehaald(vk), "")
if (vv := v("dynamisch-salderen-vol")) and (vg := v("dynamisch-salderen")):
    print(f"  salderen vol: misgelopen €{vv.misgelopen:.2f}, gewoon €{vg.misgelopen:.2f}, zon {vv.uit_zon_kwh:.1f} kWh")
    controle("met de hele all-in prijs terug is de zon meer waard dan zonder", vv.misgelopen > vg.misgelopen,
             f"€{vv.misgelopen:.2f} tegen €{vg.misgelopen:.2f}")

if (vl := v("vast-avond-erin")):
    controle("avond erin: wacht tot acht uur", not laadt_tussen(vl, "18:30", "20:00"), "")
    controle("avond erin: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("vast-grote-auto")):
    controle("grote auto: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("grote auto: de zon van de hele dag gebruikt", vl.uit_zon_kwh > 30, f"{vl.uit_zon_kwh:.1f}")
    controle("grote auto: vóór de avond hooguit de ondergrens bijgekocht",
             all(r.paal_amps <= 6.01 for r in regels_in(vl, "00:00", "20:00") if r.paal_w > r.over_w + 50),
             f"{vl.net_kwh_tussen('00:00', '20:00'):.2f} kWh van het net voor acht uur")

for naam in ("vast-zonder-voorspelling", "vast-sensor-voorspelling"):
    if (vl := v(naam)):
        controle(f"{naam}: alles uit de zon", vl.uit_net_kwh < 0.3, f"net {vl.uit_net_kwh:.2f}")
        controle(f"{naam}: op tijd vol", gehaald(vl), "")

if (vl := v("vast-voorspelling-mis")):
    controle("voorspelling mis: de klaar-tijd wordt toch gehaald", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# Forecast.Solar zet een uurwaarde op het eind van het uur (v0.100.0). Met de
# sleutels zoals die voorspeller ze levert moet dezelfde dag precies hetzelfde
# lopen als met een kromme die het begin van het uur gebruikt. Oud kostte
# deze dag € 2,68 met 7,7 kWh zon, en startte de vaatwasser om 09:35.
if (vl := v("forecast-solar-vast")) and (vd := v("vast-voorspelling-mis")):
    controle("Forecast.Solar: dezelfde kosten en dezelfde zon als met de kromme op het begin van het uur",
             abs(vl.kosten - vd.kosten) < 0.005 and abs(vl.uit_zon_kwh - vd.uit_zon_kwh) < 0.05,
             f"forecast.solar €{vl.kosten:.2f} zon {vl.uit_zon_kwh:.1f}, begin €{vd.kosten:.2f} zon {vd.uit_zon_kwh:.1f}")
    controle("Forecast.Solar: en de klaar-tijd gehaald", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
# Forecast.Solar zonder energiedashboard (v0.100.1): de kromme via de
# integratie van de ingevulde sensoren. Oud rekende met die sensoren zelf, een
# uur achter: € 2,59 met 8,1 kWh zon.
if (vl := v("forecast-solar-sensoren")) and (vd := v("vast-voorspelling-mis")):
    controle("Forecast.Solar alleen als sensoren: dezelfde kosten en zon als via het energiedashboard",
             abs(vl.kosten - vd.kosten) < 0.005 and abs(vl.uit_zon_kwh - vd.uit_zon_kwh) < 0.05,
             f"sensoren €{vl.kosten:.2f} zon {vl.uit_zon_kwh:.1f}, dashboard €{vd.kosten:.2f} zon {vd.uit_zon_kwh:.1f}")
if (vl := v("vaatwasser-forecast-solar")) and (vd := v("vaatwasser-zon")):
    controle("Forecast.Solar: de vaatwasser start op hetzelfde moment, 09:00",
             vl.vw_gestart is not None and vd.vw_gestart is not None
             and abs((vl.vw_gestart - vd.vw_gestart).total_seconds()) <= 60,
             f"forecast.solar {vl.vw_gestart}, begin {vd.vw_gestart}")

if (vl := v("vast-geen-klaar-tijd")):
    controle("geen klaar-tijd: toch vol op zon", vl.klaar_op is not None and vl.uit_net_kwh < 0.3,
             f"vol {vl.klaar_op}, net {vl.uit_net_kwh:.2f}")

if (vl := v("vast-krappe-klaar-tijd")):
    controle("krap: meteen vol vermogen", vl.regels[6].amps == 16, f"{vl.regels[6].regel} {vl.regels[6].amps} A")
    controle("krap: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("vast-onhaalbare-klaar-tijd")):
    controle("onhaalbaar: laadt door na de klaar-tijd", bool(vl.regels_met("overdue")), "")
    controle("onhaalbaar: zegt één keer dat het niet gehaald is",
             len(meldingen(vl, "17:00 nog niet vol")) == 1, f"{meldingen(vl, 'nog niet vol')}")
    controle("onhaalbaar: en daarna dat hij vol is", len(meldingen(vl, "is vol")) == 1, "")

# --- dynamisch contract: zon, prijs, teruglevering en salderen tegen elkaar ---

print("=== dynamisch contract ===")
for naam in ("dynamisch-zonnig", "dynamisch-markt", "dynamisch-negatief-middag",
             "dynamisch-prijzen-laat", "dynamisch-salderen"):
    if (vl := v(naam)):
        controle(f"{naam}: alles uit de zon", vl.uit_net_kwh < 0.3, f"net {vl.uit_net_kwh:.2f}")
        controle(f"{naam}: op tijd vol", gehaald(vl), "")
        controle(f"{naam}: binnen twee cent van het optimum",
                 vl.optimum is not None and vl.kosten <= vl.optimum + 0.02,
                 f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

if (vl := v("dynamisch-zonnig")) and (vm := v("dynamisch-markt")):
    controle("kale marktprijs en all-in geven hetzelfde besluit",
             abs(vl.kosten - vm.kosten) < 0.01, f"{vl.kosten:.3f} tegen {vm.kosten:.3f}")

# De marge op het optimum is wat de regel "alleen zon tot de prijzen bekend
# zijn" kost: om 07:00 kent de coach alleen vandaag, dus het goedkope uur van
# 12:00 laat hij liggen en hij plant pas om 13:00. Het optimum kent alles. Bij
# de bus is dat drie dubbeltjes, bij de grote auto anderhalve euro. De eigenaar kent
# die getallen (notities 04-09-2026) en koos de regel.
for naam, marge in (("dynamisch-bewolkt", 0.35), ("dynamisch-geen-panelen", 0.35),
                    ("dynamisch-avond-erin", 0.10), ("dynamisch-grote-auto", 1.50)):
    if (vl := v(naam)):
        controle(f"{naam}: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
        controle(f"{naam}: niets van het net in de dure avonduren",
                 vl.net_kwh_tussen("18:00", "21:00") < 0.6, f"{vl.net_kwh_tussen('18:00', '21:00'):.2f} kWh")
        controle(f"{naam}: niet duurder dan het optimum plus wat de prijsregel kost",
                 vl.optimum is not None and vl.kosten <= vl.optimum + marge,
                 f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

if (vl := v("dynamisch-bewolkt")):
    controle("dynamisch bewolkt: de zon die er was is gebruikt", vl.uit_zon_kwh > 5, f"{vl.uit_zon_kwh:.1f}")

if (vl := v("dynamisch-geen-klaar-tijd")):
    controle("dynamisch zonder klaar-tijd: wordt uiteindelijk vol op zon",
             vl.klaar_op is not None and vl.uit_net_kwh < 0.3, f"vol {vl.klaar_op}")

# --- de meter en de aansluiting ----------------------------------------------

print("=== meter en aansluiting ===")
if (vz := v("vast-zonnig")):
    for naam in ("meter-met-teken", "meter-teken-omgekeerd", "met-lastbewaker"):
        if (vl := v(naam)):
            controle(f"{naam}: zelfde uitkomst als met een gesplitste meter",
                     abs(vl.geladen_kwh - vz.geladen_kwh) < 0.2 and vl.uit_net_kwh < 0.3,
                     f"{vl.geladen_kwh:.1f} tegen {vz.geladen_kwh:.1f}, net {vl.uit_net_kwh:.2f}")

# Sinds v0.192.0 gaat ook een auto die laadt uit als de marge op is; tot dan hield de coach hem op 6 A
# (`tight`). De eigenaar op 02-11-2026: "Auto gewoon stop zetten. veiligheid voorop".
if (vl := v("eenfase-krappe-zekering")):
    controle("krappe zekering: tijdens het koken uit, want de marge is op",
             all(r.paal_amps == 0 for r in regels_in(vl, "17:35", "19:00")),
             f"hoogste {max(r.paal_amps for r in regels_in(vl, '17:35', '19:00')):.0f} A")
    controle("krappe zekering: en de fase blijft onder de zekering min de marge (23 A)",
             all(max(r.fase_amps) <= 23.05 for r in regels_in(vl, "17:35", "19:00")),
             f"hoogste {max(max(r.fase_amps) for r in regels_in(vl, '17:35', '19:00')):.1f} A")
    controle("krappe zekering: niet heen en weer tussen 0 en 16 A", vl.wissels() <= 6, f"{vl.wissels()} wissels")
    controle("krappe zekering: daarna weer verder", laadt_tussen(vl, "19:05", "22:00"), "")
    controle("krappe zekering: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
if (vl := v("ford-geen-ruimte")):
    controle("ford geen ruimte: uit tijdens het koken",
             all(r.paal_amps == 0 for r in regels_in(vl, "17:35", "19:00")), "")
    controle("ford geen ruimte: de coach start de paal één keer opnieuw, en de auto laadt weer",
             len(meldingen(vl, "opnieuw gestart")) == 1 and laadt_tussen(vl, "19:15", "22:00"),
             f"{[m for m in vl.meldingen]}")
    controle("ford geen ruimte: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
if (vl := v("eigen-marge")):
    controle("eigen marge: met 6 A blijft de drukste fase tijdens de oven onder 19 A",
             all(max(r.fase_amps) <= 19.05 for r in regels_in(vl, "02:01", "02:30")),
             f"hoogste {max(max(r.fase_amps) for r in regels_in(vl, '02:01', '02:30')):.1f} A")
    controle("eigen marge: en hij laadt door op wat er past", laadt_tussen(vl, "02:05", "02:30"), "")
    controle("eigen marge: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("oven-tijdens-laden")):
    controle("oven: binnen een meetstap terug",
             all(max(r.fase_amps) <= vl.scenario.zekering for r in regels_in(vl, "02:01", "02:30")),
             f"hoogste {max(max(r.fase_amps) for r in regels_in(vl, '02:01', '02:30')):.1f} A")
    controle("oven: na de oven weer verder", laadt_tussen(vl, "02:35", "04:00"), "")
    controle("oven: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# de klantwoning, nacht van 09 op 10-09-2026: een warmtepomp die om het kwartier
# aangaat. Zonder de meting van het plafond (v0.61.0) begon de coach om 01:02
# op de goedkoopste uren en stond de auto om 06:00 op 84%.
if (vl := v("warmtepomp-nacht")):
    controle("warmtepomp: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    # Sinds v0.218.0 gaat hij sneller omlaag voor de warmtepomp en meet hij daardoor meer ruimte over: hij begint
    # om 23:05 op het goedkopere uur in plaats van om 22:06, en is om 05:43 vol (€ 10,20 tegen € 10,30, 52 wissels
    # tegen 58). Wat telt is dat hij niet pas om 01:02 begint, zoals zonder de meting van het plafond.
    controle("warmtepomp: begint vóór 23:30, ruim voor de goedkoopste uren van de nacht",
             laadt_tussen(vl, "22:00", "23:30"), "")
# de klantwoning, nacht van 18 op 19-09-2026: na een verlaging voor de zekering
# bleef de Ford nog tien minuten op de oude stroom, en de coach schreef dat op
# als zijn tempo (5,52 kW voor band 6 waar hij 10 kW trok). Tot v0.69.0 leerde
# hij hier {7: 6,9, 9: 6,9}, en bleven de oude rijen staan.
if (vl := v("ford-bijkomen")):
    controle("ford bijkomen: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("ford bijkomen: de minuten na een verlaging worden geen tempo", not vl.geleerd,
             f"{vl.geleerd}")
if (vl := v("ford-oude-opslag")):
    controle("ford oude opslag: een te laag bewaard tempo vervalt zodra hij meer trekt",
             not vl.geleerd, f"{vl.geleerd}")
if (vl := v("warmtepomp-uit")):
    controle("warmtepomp uit: een rustig huis wacht gewoon op de nacht",
             not laadt_tussen(vl, "20:00", "00:30") and gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("warmtepomp uit: en betaalt het optimum",
             vl.optimum is not None and vl.betaald <= vl.optimum + 0.02, f"{vl.betaald:.2f} tegen {vl.optimum:.2f}")

# --- de auto -----------------------------------------------------------------

print("=== de auto ===")
if (vl := v("accustand-onbekend")):
    controle("accustand onbekend: vraagt er één keer om",
             len(meldingen(vl, "Geef de accustand door")) == 1, f"{meldingen(vl, 'accustand')}")
    controle("accustand onbekend: koopt niets van het net zonder te weten",
             vl.uit_net_kwh < 0.3, f"{vl.uit_net_kwh:.2f}")
    controle("accustand onbekend: zon gaat er wel in", vl.uit_zon_kwh > 10, f"{vl.uit_zon_kwh:.1f}")

if (vl := v("accustand-opgegeven")):
    controle("accustand opgegeven: daarna geen no-soc meer",
             not [r for r in regels_in(vl, "07:31", "23:59") if "no-soc" in r.regel], "")
    controle("accustand opgegeven: op tijd vol", gehaald(vl), "")

if (vl := v("accustand-traag")):
    controle("trage app: geen extra wissels", vl.wissels() <= 2, f"{vl.wissels()}")
    controle("trage app: op tijd vol", gehaald(vl), "")

if (vl := v("laadgrens-80")):
    controle("laadgrens: zegt dat de auto niet verder laadt op 80%",
             bool(meldingen(vl, "staat op 80%")), f"{[m for _, m in vl.meldingen]}")
    controle("laadgrens: zegt niet dat hij vol is", not meldingen(vl, "is vol"), "")
    controle("laadgrens: geen 'nog niet vol' in de ochtend", not meldingen(vl, "nog niet vol"), "")

# Dezelfde auto met de 80% ook in het profiel. het gemeten geval van
# 16-09-2026: de coach hoort zelf op te houden, zonder herstart en zonder
# kritieke melding over een auto die precies deed wat hem gevraagd was.
if (vl := v("laadgrens-80-ingesteld")):
    controle("doel gelijk aan de laadgrens: zegt dat verder niet hoeft",
             bool(meldingen(vl, " geladen van ")), f"{[m for _, m in vl.meldingen]}")
    controle("doel gelijk aan de laadgrens: geen laadgrens-gok",
             not meldingen(vl, "Mogelijk staat er een laadgrens"), "")
    controle("doel gelijk aan de laadgrens: geen herstart",
             not meldingen(vl, "opnieuw gestart"), "")
    controle("doel gelijk aan de laadgrens: zegt niet dat hij vol is",
             not meldingen(vl, "is vol"), "")
    controle("doel gelijk aan de laadgrens: stopt rond 80%",
             vl.soc_bij_klaar_tijd is not None and 79 <= vl.soc_bij_klaar_tijd <= 82,
             f"{vl.soc_bij_klaar_tijd}")

# En het omgekeerde: de auto zou doorladen, de bewoner wil op 80 stoppen. Dan is
# de coach degene die ophoudt, en hij laadt dus minder dan tot vol.
if (vl := v("doel-80")):
    controle("doel onder de auto: stopt rond 80%",
             vl.soc_bij_klaar_tijd is not None and 79 <= vl.soc_bij_klaar_tijd <= 84,
             f"{vl.soc_bij_klaar_tijd}")
    controle("doel onder de auto: geen herstart",
             not meldingen(vl, "opnieuw gestart"), "")
    controle("doel onder de auto: laadt minder dan tot vol",
             vl.geladen_kwh < 11.5, f"{vl.geladen_kwh:.2f}")

# de eigen Ford meldt zijn accustand per tien procent, ongeveer elk half uur.
# Tussen twee stappen stond het beeld van de coach stil terwijl de bus voller
# werd: op 17-09-2026 om 22:26 zei de kaart "nog 2,2 kWh, vol rond 23:00"
# terwijl er 0,18 kWh in ging en de bus om 22:29 op zijn doel stond. Sinds
# v0.68.0 telt hij op wat de paal sinds die stap geleverd heeft. Gemiddeld over
# de beurt zat hij er 0,63 kWh naast, nu 0,19.
if (vl := v("accustand-per-tien")):
    auto70 = vl.scenario.auto
    fouten = [
        r.nodig_kwh - max(0.0, (auto70.doel - r.soc) / 100 * auto70.capaciteit_kwh / 0.9)
        for r in vl.regels if r.nodig_kwh is not None
    ]
    gemiddeld = sum(fouten) / len(fouten) if fouten else 0.0
    controle("accustand per tien: 'nog te laden' klopt gemiddeld binnen 0,3 kWh",
             fouten and gemiddeld < 0.3, f"gemiddeld {gemiddeld:+.2f} kWh ernaast")
    controle("accustand per tien: en hij rekent nooit te laag",
             all(f > -0.5 for f in fouten), f"laagste {min(fouten):+.2f} kWh")
    controle("accustand per tien: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("bijna-vol")):
    controle("bijna vol: laadt het restje", 0.5 < vl.geladen_kwh < 2.0, f"{vl.geladen_kwh:.2f}")
    controle("bijna vol: één melding", len(meldingen(vl, "is vol")) == 1, "")

if (vl := v("auto-wordt-niet-wakker")):
    controle("slapende auto: meldt dat hij geen stroom afneemt",
             bool(meldingen(vl, "geen stroom af")), "")
    # Sinds 17-09-2026 biedt de coach het hele plafond aan om te wekken, dus een
    # auto die hier nog stilstaat wordt door niets meer wakker. Dan is het enige
    # dat telt dat de bewoner het weet en dat de coach het blijft proberen.
    controle("slapende auto: hij blijft stroom aanbieden tot het laatst",
             vl.regels and vl.regels[-1].amps >= 6, f"{vl.regels[-1].amps if vl.regels else None}")
    controle("slapende auto: en hij meldt dat de klaar-tijd gemist is",
             bool(meldingen(vl, "nog niet vol")), "")

# --- de nacht van 05 op 06-09-2026 in de klantwoning ---------------------------
#
# De Easee koos één fase, de Ford trok 16,9 A op een groep van 16 A, de paal
# herstartte, de Ford ging in storing en bleef op 86% staan tot een start met
# de hand. De eigenaar: de fasemodus blijft, dus de coach rekent met wat er loopt,
# blijft onder de groep, en start een auto die niet vol is zelf opnieuw.

print("=== storing, één fase, de groep, en een auto die bovenin afbouwt ===")
if (vl := v("ford-storing")):
    controle("storing: de coach start de paal één keer opnieuw en zegt dat",
             len(meldingen(vl, "opnieuw gestart")) == 1, f"{[m for _, m in vl.meldingen]}")
    controle("storing: de auto komt daarna gewoon vol", gehaald(vl) and vl.klaar_op is not None,
             f"{vl.klaar_op}")
    controle("storing: geen 'laadt niet verder' over een auto die weer ging",
             not meldingen(vl, "laadt niet verder"), f"{meldingen(vl, 'laadt niet verder')}")
    controle("storing: precies een verslag", len(meldingen(vl, "is vol")) == 1, "")

# De klantwoning op 10-10-2026 (v0.108.1): de Ford kwam pas 27 minuten na de herstart
# terug. Met v0.108.0 bleef "laadt niet verder ... zonder gevolg" het enige verslag,
# ook toen hij vijf uur later vol was.
if (vl := v("ford-storing-traag")):
    controle("storing traag: eerst 'laadt niet verder', want na een kwartier deed hij nog niets",
             len(meldingen(vl, "laadt niet verder")) == 1, f"{[m for _, m in vl.meldingen]}")
    controle("storing traag: en als hij later toch vol is, een verslag dat dat zegt",
             len(meldingen(vl, "is vol")) == 1 and gehaald(vl), f"{[m for _, m in vl.meldingen]}")
    controle("storing traag: dat verslag zegt niet dat de herstart zonder gevolg was",
             not any("zonder gevolg" in m for m in meldingen(vl, "is vol")), f"{meldingen(vl, 'is vol')}")

# Proefladen bij het inpluggen (v0.153.0): de Ford in de klantwoning op 23-10-2026.
def avond_kwh(vl, tot_uur=24):
    return sum(r.paal_w for r in vl.regels if r.tijd.day == vl.regels[0].tijd.day and r.tijd.hour < tot_uur) / 60000


if (vl := v("ford-storing-inpluggen")):
    proef = [r for r in vl.regels if r.regel.endswith("+proef")]
    controle("storing bij inpluggen: meteen een proef", bool(proef) and proef[0].tijd.strftime("%H:%M") == "19:30",
             f"{[r.tijd.strftime('%H:%M') for r in proef]}")
    controle("storing bij inpluggen: binnen vijf minuten laadt de auto",
             any(r.paal_w > 0 and r.tijd.strftime("%H:%M") <= "19:35" for r in vl.regels), "")
    controle("storing bij inpluggen: de proef kost hooguit een halve kWh, daarna wacht hij op de nacht",
             avond_kwh(vl) < 0.5, f"{avond_kwh(vl):.2f} kWh voor middernacht")
    controle("storing bij inpluggen: op tijd vol, dicht bij het optimum",
             gehaald(vl) and vl.optimum is not None and vl.kosten <= vl.optimum + 0.15,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")
    controle("storing bij inpluggen: geen melding behalve het verslag",
             [m for _, m in vl.meldingen if "is vol" not in m] == [], f"{[m for _, m in vl.meldingen]}")

if (vl := v("ford-storing-inpluggen-zonder-proef")):
    controle("zonder proef: geen proef, en de auto laadt pas op het goedkope uur",
             not [r for r in vl.regels if r.regel.endswith("+proef")] and avond_kwh(vl) == 0, f"{avond_kwh(vl):.2f}")

if (vl := v("ford-storing-kabel")):
    kabel = meldingen(vl, "neemt geen stroom aan")
    controle("alleen de kabel helpt: één melding, binnen het uur na het inpluggen",
             len(kabel) == 1 and any("neemt geen stroom aan" in m and t.strftime("%H:%M") < "20:30"
                                     for t, m in vl.meldingen), f"{[(t.strftime('%H:%M'), m) for t, m in vl.meldingen]}")
    controle("alleen de kabel helpt: na het opnieuw insteken een nieuwe proef die lukt",
             any(r.regel.endswith("+proef") and r.tijd.strftime("%H:%M") >= "21:02" for r in vl.regels)
             and any(r.paal_w > 0 and "21:02" <= r.tijd.strftime("%H:%M") <= "21:06" for r in vl.regels), "")
    controle("alleen de kabel helpt: op tijd vol, en de proeven zetten de klaar-tijdregel niet aan",
             gehaald(vl) and not [r for r in vl.regels if r.regel.startswith("deadline")],
             f"{sorted({r.regel for r in vl.regels})}")

if (vl := v("vast-avond-proef")) and (vo := v("vast-avond-erin")):
    controle("vast contract, 18:30 erin: geen proef in de avondpiek",
             not [r for r in vl.regels if r.regel.endswith("+proef") and r.tijd.strftime("%H:%M") < "20:00"], "")
    piek = sum(r.paal_w for r in vl.regels if "18:00" <= r.tijd.strftime("%H:%M") < "20:00") / 60000
    controle("vast contract, 18:30 erin: de paal neemt niets in de avondpiek", piek == 0, f"{piek:.2f} kWh")
    controle("vast contract, 18:30 erin: de proef kost hooguit tien cent",
             vl.kosten <= vo.kosten + 0.10 and gehaald(vl), f"{vl.kosten:.2f} tegen {vo.kosten:.2f}")

if (vl := v("ford-storing-wachtend")):
    controle("storing terwijl hij wacht: de laadstatus geeft om 22:00 een proef",
             any(r.regel.endswith("+proef") and r.tijd.strftime("%H:%M") == "22:00" for r in vl.regels), "")
    controle("storing terwijl hij wacht: daarna laadt hij gewoon in de nacht en is hij op tijd vol",
             gehaald(vl) and avond_kwh(vl) < 1.0, f"{avond_kwh(vl):.2f}")
    controle("storing terwijl hij wacht: niets kritieks naar de telefoon",
             [m for _, m in vl.meldingen if "is vol" not in m] == [], f"{[m for _, m in vl.meldingen]}")

if (vl := v("easee-een-fase-groep")):
    controle("één fase, groep zichtbaar: de paal hoeft nooit zelf te herstarten",
             vl.paal_herstarts == 0, f"{vl.paal_herstarts}")
    controle("één fase, groep zichtbaar: geen storing en geen herstart door de coach",
             not meldingen(vl, "opnieuw gestart"), f"{meldingen(vl, 'opnieuw gestart')}")
    # De eerste minuten vraagt hij 16, tot hij ziet dat de auto 16,9 trekt. De
    # nachtsessie begint de paal weer op drie fasen, en daar is 16 gewoon goed.
    een_fase = [r for r in vl.regels if r.paal_w > 0 and r.paal_w / (r.paal_amps * 230) < 1.5]
    controle("één fase, groep zichtbaar: op één fase vraagt hij daarna hooguit 15 A, de groep min het overschot",
             len([r for r in een_fase if r.amps > 15]) <= 5,
             f"{len([r for r in een_fase if r.amps > 15])} ronden boven 15 A op één fase")
    controle("één fase, groep zichtbaar: de tip zegt dat hij met één fase rekent",
             bool(meldingen(vl, "rekent deze beurt met die ene fase")), "")
    controle("één fase, groep zichtbaar: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# v0.200.0: dezelfde beurt, maar de auto laadde hier eerder op drie fasen. Dan is één fase de keuze van de paal: geen
# kritiek met het advies het profiel te wijzigen, en hij rekent net zo met één fase.
if (vl := v("easee-een-fase-drie-eerder")) and (vg := v("easee-een-fase-groep")):
    controle("één fase, eerder drie: geen melding dat het profiel niet klopt",
             not meldingen(vl, "Dit profiel staat op driefasig"), f"{[m for _, m in vl.meldingen]}")
    controle("één fase, eerder drie: even snel vol en op tijd",
             gehaald(vl) and vl.klaar_op is not None and vg.klaar_op is not None
             and abs((vl.klaar_op - vg.klaar_op).total_seconds()) <= 600, f"{vl.klaar_op} / {vg.klaar_op}")

if (vl := v("easee-een-fase-blind")):
    controle("één fase, groep onzichtbaar: de paal herstart zelf, zoals in de klantwoning",
             vl.paal_herstarts >= 1, f"{vl.paal_herstarts}")
    controle("één fase, groep onzichtbaar: de auto gaat in storing en de coach start hem opnieuw",
             len(meldingen(vl, "opnieuw gestart")) >= 1, f"{[m for _, m in vl.meldingen]}")
    controle("één fase, groep onzichtbaar: en zo komt hij alsnog vol", gehaald(vl),
             f"{vl.soc_bij_klaar_tijd}")

if (vl := v("afbouw-boven-80")):
    controle("afbouw: de coach leert wat de bus boven 80% aanneemt, 8 A op één fase",
             all(abs(vl.geleerd.get(b, 0) - 1.84) < 0.05 for b in (8, 9)), f"{vl.geleerd}")
    controle("afbouw: en niets over de banden waar de paal de rem was",
             not [b for b in vl.geleerd if b < 8], f"{vl.geleerd}")

if (vk := v("afbouw-krap")) and (vg := v("afbouw-krap-geleerd")):
    eerste = lambda vl: next((r.tijd for r in vl.regels if r.paal_w > 0), None)
    controle("afbouw krap: zonder te weten pas na middernacht begonnen en tot in het laatste uur bezig",
             eerste(vk) is not None and eerste(vk).hour == 0 and vk.klaar_op is not None
             and vk.klaar_op.hour == 5 and vk.klaar_op.minute > 5,
             f"begin {eerste(vk)}, vol {vk.klaar_op}")
    controle("afbouw krap: met de geleerde banden begint hij meteen en is hij voor 05:00 vol",
             eerste(vg) is not None and eerste(vg) < eerste(vk) and vg.klaar_op is not None
             and vg.klaar_op <= vg.klaar_tijd - virtueel.dt.timedelta(hours=1) + virtueel.dt.timedelta(minutes=5),
             f"begin {eerste(vg)}, vol {vg.klaar_op}, klaar-tijd {vg.klaar_tijd}")
    controle("afbouw krap: allebei op tijd vol", gehaald(vk) and gehaald(vg), "")

# v0.128.0: per band het gemiddelde en vanaf waar de auto remt, in plaats van het
# laagste punt voor de hele band. De eerste woning op 16-10-2026: de
# klaar-tijdregel liet hem om 20:17 laden in plaats van om 01:00.
# v0.287.0: een auto die op 99% nog zelf afbouwt als de klaar-tijd komt. In een klantwoning op 18-12-2026 kwam er
# een kritieke melding "nog niet vol. Hij staat nu op 100%" over een bus op 99,5%.
if (vl := v("afbouw-laatste-procent")):
    om6 = next((r for r in vl.regels if r.tijd >= vl.klaar_tijd), None)
    print(f"  afbouw laatste procent: om {om6.tijd:%H:%M} {om6.soc:.1f}% en {om6.paal_w / 1000:.1f} kW, vol {vl.klaar_op}, "
          f"meldingen {[m for _, m in vl.meldingen]}")
    controle("afbouw laatste procent: om de klaar-tijd op de laatste procent en nog aan het laden",
             om6 is not None and 99.0 <= om6.soc < 100.0 and om6.paal_w > 0, f"{om6}")
    controle("afbouw laatste procent: geen melding dat hij niet vol is, en niets kritieks",
             not meldingen(vl, "nog niet vol") and not [g for g in vl.geschiedenis if g.get("kind") == "kritiek"],
             f"{vl.meldingen}")
    controle("afbouw laatste procent: het verslag als hij vol is", len(meldingen(vl, "is vol")) == 1,
             f"{vl.meldingen}")

if (vb := v("afbouw-bovenin")) and (vo := v("afbouw-bovenin-oud")):
    eerste = lambda vl: next((r.tijd for r in vl.regels if r.paal_w > 0), None)
    print(f"  afbouw bovenin: begin {eerste(vb)}, vol {vb.klaar_op}, € {vb.betaald:.2f}; "
          f"oud: begin {eerste(vo)}, vol {vo.klaar_op}, € {vo.betaald:.2f}; geleerd {vb.geleerd} vanaf {vb.geleerd_van}")
    controle("afbouw bovenin: met de grens begint hij later dan met het tempo van bovenin over de hele band",
             eerste(vb) is not None and eerste(vo) is not None and eerste(vb) > eerste(vo),
             f"{eerste(vb)} tegen {eerste(vo)}")
    controle("afbouw bovenin: en dat is goedkoper", vb.betaald < vo.betaald - 0.1,
             f"€ {vb.betaald:.2f} tegen € {vo.betaald:.2f}")
    controle("afbouw bovenin: en toch een uur voor de klaar-tijd vol",
             gehaald(vb) and vb.klaar_op is not None
             and vb.klaar_op <= vb.klaar_tijd - virtueel.dt.timedelta(minutes=55),
             f"vol {vb.klaar_op}, klaar-tijd {vb.klaar_tijd}")
    controle("afbouw bovenin: de coach leert het gemiddelde vanaf 96%, niet de hele band",
             abs(vb.geleerd.get(9, 0) - 4.14) < 0.1 and abs(vb.geleerd_van.get(9, 0) - 96.0) < 0.6,
             f"{vb.geleerd} vanaf {vb.geleerd_van}")

# --- 17-09-2026 thuis: de wekstroom en de fasekeuze van de paal ---------------
#
# De Easee koos bij een wekstroom van tien ampère één fase. Sinds de wekstroom
# op zestien staat kiest hij er drie, en dan is er niets aan de hand: geen
# melding, geen klaar-tijdregel, en een beurt die vlak tegen het optimum aan
# zit. Oud: één fase vanaf 08:31, vol pas dinsdag 04:47, € 10,30. Nieuw: vol
# maandag 22:50, € 9,60, optimum € 9,59.
if (vl := v("easee-fasekeuze")):
    controle("fasekeuze: de paal begint op drie fasen, dus geen fasemelding",
             not meldingen(vl, "op één fase geladen"), "")
    controle("fasekeuze: de wekstroom is het hele plafond",
             any(r.regel.endswith("+wake") and r.amps == 16 for r in vl.regels),
             f"{[r.amps for r in vl.regels if r.regel.endswith('+wake')]}")
    controle("fasekeuze: de klaar-tijdregel hoeft er niet aan te pas te komen",
             not any(r.regel.startswith("deadline") for r in vl.regels),
             f"{[r.regel for r in vl.regels if r.regel.startswith('deadline')][:3]}")
    controle("fasekeuze: vol ruim voor de klaar-tijd, en dicht bij het optimum",
             gehaald(vl) and vl.kosten <= vl.optimum * 1.02,
             f"{vl.kosten:.2f} tegen optimum {vl.optimum:.2f}")

# --- 17-09-2026 thuis: de zonbelofte die opschoof ----------------------------
#
# De voorspeller beloofde 1,552 kWh voor het uur van 16:00, het dak deed 0,58 en
# het huis at het op. De coach zei om 15:42 "ik laad om 16:00", om 16:03 "ik
# laad om 17:00", en zou dat om 17:00 weer verschoven hebben. De eigenaar: "waarom ging
# hij niet laden om 16 uur terwijl hij net zei ik ga laden om 16 uur?"
#
# Allebei de contracten, want dat was zijn tweede vraag: "je weet ook dat dit
# thuis een vast contract is, dus ik weet niet hoe het met een dynamisch moet."
if (vl := v("zonbelofte-vast")):
    na15 = [r for r in vl.regels if r.tijd.hour >= 15 and r.tijd.hour < 20]
    # Oud: 15:05 "wacht op je eigen zon van 16:00", 16:05 "van 17:00".
    controle("zonbelofte vast: hij belooft geen zonuur meer dat zijn meter tegenspreekt",
             not any("eigen zon van" in r.reden for r in na15),
             f"{next((r.reden[:80] for r in na15 if 'eigen zon van' in r.reden), '')}")
    controle("zonbelofte vast: en hij zegt erbij dat hij de verwachting bijgesteld heeft",
             any("Je dak gaf" in r.reden for r in na15), "")
    controle("zonbelofte vast: het kost hem niets, hij zit op het optimum",
             vl.optimum is not None and vl.kosten <= vl.optimum * 1.02,
             f"{vl.kosten:.2f} tegen optimum {vl.optimum:.2f}")
    controle("zonbelofte vast: en op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("zonbelofte-dynamisch")):
    # Bij een dynamisch contract houdt zo'n uur zijn eigen netschijf, dus er
    # gaat niets verloren; wat verdwijnt is de korting die op een voorspelling
    # rustte. Oud: € 3,12 en vol om 02:18. Nieuw: € 2,99, optimum € 2,95.
    controle("zonbelofte dynamisch: dichter bij het optimum dan de 3,12 van v0.66.0",
             vl.optimum is not None and vl.kosten <= vl.optimum * 1.02,
             f"{vl.kosten:.2f} tegen optimum {vl.optimum:.2f}")
    controle("zonbelofte dynamisch: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# Een meting van zaterdag hoort zondag met rust te laten. In die woning liep de zin
# op 17-09-2026 tussen 17:46 en 20:00 op van "50% minder" naar "86% minder", en
# dat klopte voor die uren: de voorspeller zei 769 Wh voor 19:00 en 406 voor
# 20:00 terwijl het dak op nul stond. Zonder `solar_day` zou zo'n meting bij
# zonsondergang ook de volgende dag inkrimpen, en bij een klaar-tijd die over
# een dag heen loopt is dat duur. Oud: 23,0 kWh zon en € 10,80. Nieuw: 37,6 kWh
# zon en € 9,35, bij een optimum van € 8,00.
if (vl := v("weekend-voorspelling-mis")):
    controle("weekend: de zon van zondag wordt niet weggestreept door zaterdag",
             vl.uit_zon_kwh > 30, f"{vl.uit_zon_kwh:.1f} kWh uit zon")
    controle("weekend: en dat scheelt tegenover de 10,80 van v0.67.1",
             vl.kosten < 10.0, f"{vl.kosten:.2f}")
    controle("weekend: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# --- de vaatwasser (06-09-2026) ----------------------------------------------
#
# De eigenaar: "nu verder met de vaatwasser sturing." De bewoner geeft vrij, de coach
# kiest het goedkoopste startmoment binnen het schema, drukt op de knop en
# meldt één keer dat hij klaar is.

print("=== de vaatwasser ===")
def vw_klok(moment):
    return None if moment is None else moment.strftime("%a %H:%M")

if (vl := v("vaatwasser-avond")):
    # Het goedkoopste uur van de nacht is 02:00 (0,060, gelijk aan 03:00, en
    # van twee gelijke wint de vroegste). Tot 08-09-2026 was het 01:00, want
    # uitgesmeerd over 225 minuten telde het gemiddelde van vier uur.
    controle("vaatwasser avond: om 19:00 vrijgegeven, gestart om 02:00, het goedkoopste uur van de nacht",
             vl.vw_gestart is not None and vl.vw_gestart.hour == 2 and vl.vw_gestart.minute <= 1,
             f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vaatwasser avond: niets in de avondpiek", not (vl.vw_gestart and 17 <= vl.vw_gestart.hour < 20), "")
    controle("vaatwasser avond: klaar voor 07:00", vl.vw_klaar is not None and vl.vw_klaar.hour < 7,
             f"klaar {vw_klok(vl.vw_klaar)}")
    controle("vaatwasser avond: één keer gedrukt", len(vl.vw_gedrukt) == 1, f"{vl.vw_gedrukt}")
    controle("vaatwasser avond: precies een verslag, met kWh en wat er bespaard is",
             len(meldingen(vl, "Vaatwasser is klaar")) == 1 and "Bespaard €" in meldingen(vl, "Vaatwasser is klaar")[0],
             f"{[m for _, m in vl.meldingen]}")
    controle("vaatwasser avond: geen kritieke melding", not meldingen(vl, "niet gaan draaien"), "")
    controle("vaatwasser avond: de beurt staat in de opslag met een besparing",
             any(b["device"] == "vaatwasser" and (b["saved"] or 0) > 0 for b in vl.beurten),
             f"{[(b['device'], b['kwh'], b['paid'], b['saved']) for b in vl.beurten]}")

if (vl := v("vaatwasser-zon")):
    # Om 08:00 belooft de verwachting 0,5 kW over, om 09:00 2,2 kW: het eerste
    # uur dat de opwarmpiek van 2,1 kW draagt. Tot 08-09-2026 startte hij om
    # 08:00, want uitgesmeerd paste Eco (213 W) in die 0,5 kW.
    controle("vaatwasser zon: bij een vast contract start hij op het eerste uur waarvan de zon de piek draagt, 09:00",
             vl.vw_gestart is not None and virtueel.dt.time(8, 58) <= vl.vw_gestart.time() <= virtueel.dt.time(9, 1),
             f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vaatwasser zon: klaar voor 18:00", vl.vw_klaar is not None and vl.vw_klaar.hour < 18, f"{vw_klok(vl.vw_klaar)}")
    controle("vaatwasser zon: een verslag", len(meldingen(vl, "Vaatwasser is klaar")) == 1, "")

if (vl := v("vaatwasser-winter")):
    # Vast contract, de zon (0,6 kW op zijn hoogst) onder het huis (0,8 kW): elk moment kost even veel. Tot v0.311.0 startte
    # hij dan meteen om 11:30; nu bij de meeste zon, in het venster tot 12:15 (16:30 min Eco 50 en een half uur).
    controle("vaatwasser winter: bij gelijke kosten start hij bij de meeste zon, om 12:00, niet meteen om 11:30, ook na een herstart om 11:45",
             vl.vw_gestart is not None and virtueel.dt.time(11, 59) <= vl.vw_gestart.time() <= virtueel.dt.time(12, 2),
             f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vaatwasser winter: tot de start wacht hij op 12:00 (wait-for-start)",
             any(r == "wait-for-start" for _, r in vl.vw_regels), f"{vl.vw_regels}")
    controle("vaatwasser winter: klaar voor 16:30", vl.vw_klaar is not None and vl.vw_klaar.time() <= virtueel.dt.time(16, 30),
             f"{vw_klok(vl.vw_klaar)}")

if (vl := v("vaatwasser-krap")):
    controle("vaatwasser krap: om 03:00 vrijgegeven met klaar om 07:00 start hij meteen",
             vl.vw_gestart is not None and vl.vw_gestart.hour == 3 and vl.vw_gestart.minute <= 2,
             f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vaatwasser krap: en is nog net op tijd klaar", vl.vw_klaar is not None and vl.vw_klaar.hour < 7,
             f"{vw_klok(vl.vw_klaar)}")

if (vl := v("vaatwasser-afstand-uit")):
    controle("afstand uit: de coach drukt twee keer, niet vaker", len(vl.vw_gedrukt) == 2, f"{vl.vw_gedrukt}")
    controle("afstand uit: en zegt na drie minuten dat hij niet gaat draaien",
             len(meldingen(vl, "niet gaan draaien")) == 1 and "starten op afstand" in meldingen(vl, "niet gaan draaien")[0],
             f"{[m for _, m in vl.meldingen]}")
    controle("afstand uit: hij draait niet en er komt geen verslag",
             vl.vw_gestart is None and not meldingen(vl, "is klaar"), "")

# Home Connect Local (thuis sinds 23-09-2026): een knop die er niet altijd
# is, het programma in twee entiteiten, de resterende tijd in uren.
if (vl := v("vaatwasser-lokaal")) and (vz := v("vaatwasser-zon")):
    controle("lokaal: dezelfde start als aan de cloud (09:00 op zon)",
             vl.vw_gestart is not None and vz.vw_gestart is not None and abs((vl.vw_gestart - vz.vw_gestart).total_seconds()) <= 60,
             f"lokaal {vw_klok(vl.vw_gestart)}, cloud {vw_klok(vz.vw_gestart)}")
    controle("lokaal: dezelfde kilowatturen en kosten", abs(vl.vw_kwh - vz.vw_kwh) < 0.01 and abs(vl.vw_betaald - vz.vw_betaald) < 0.005,
             f"lokaal {vl.vw_kwh:.2f} kWh €{vl.vw_betaald:.3f}, cloud {vz.vw_kwh:.2f} kWh €{vz.vw_betaald:.3f}")
    controle("lokaal: één druk, en het programma herkend aan de spelling eco50",
             len(vl.vw_gedrukt) == 1 and any("Eco 50" in m for _, m in vl.meldingen), f"{vl.vw_gedrukt} {[m for _, m in vl.meldingen]}")
    controle("lokaal: 'is gestart' met een klaar-tijd uit de uren van de sensor",
             any("is gestart" in m and "klaar rond" in m for _, m in vl.meldingen), f"{[m for _, m in vl.meldingen]}")

if (vl := v("vaatwasser-lokaal-deur-open")):
    controle("lokaal, deur open: de coach drukt niet op een knop die er niet is",
             not [t for t in vl.vw_gedrukt if t.hour == 3 and t.minute < 8], f"{[vw_klok(t) for t in vl.vw_gedrukt]}")
    controle("lokaal, deur open: na drie minuten één keer dat de deur open staat",
             len(meldingen(vl, "neemt nu geen start aan")) == 1 and "deur staat open" in meldingen(vl, "neemt nu geen start aan")[0],
             f"{[m for _, m in vl.meldingen]}")
    controle("lokaal, deur open: zodra de deur dichtgaat drukt hij, één keer, en de beurt loopt",
             len(vl.vw_gedrukt) == 1 and vl.vw_gestart is not None and vl.vw_gestart.hour == 3 and 8 <= vl.vw_gestart.minute <= 10,
             f"gedrukt {[vw_klok(t) for t in vl.vw_gedrukt]}, gestart {vw_klok(vl.vw_gestart)}")
    controle("lokaal, deur open: geen 'niet gaan draaien', wel een verslag",
             not meldingen(vl, "niet gaan draaien") and len(meldingen(vl, "is klaar")) == 1, f"{[m for _, m in vl.meldingen]}")

# Een Miele-wasmachine (v0.124.0): de duur van de machine, geen vermogen, een teller
# per programma. De eigenaar op 15-10-2026: "Starten, zoals vaatwasser".
def besluiten_vw(vl):
    return [g["message"] for g in vl.geschiedenis if g.get("kind") == "besluit" and g.get("device") == "vaatwasser"]

if (vl := v("wasmachine-miele")):
    controle("miele: in de goedkope nacht gestart, één druk, op tijd klaar",
             vl.vw_gestart is not None and 0 <= vl.vw_gestart.hour < 6 and len(vl.vw_gedrukt) == 1
             and vl.vw_klaar is not None and vl.vw_klaar.hour < 7,
             f"gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, gedrukt {vl.vw_gedrukt}")
    controle("miele: een programma dat hij nog niet kent plant hij zonder bedrag",
             besluiten_vw(vl) and not any("€" in b for b in besluiten_vw(vl)), f"{besluiten_vw(vl)}")
    controle("miele: 'is gestart' met de naam en een klaar-tijd van de machine",
             any(m.startswith("Wasmachine is gestart (Cottons), klaar rond") for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")
    verslag = meldingen(vl, "Wasmachine is klaar")
    controle("miele: het verslag noemt wat de teller zegt, en 's nachts alles van het net",
             len(verslag) == 1 and "0,9 kWh" in verslag[0] and "Alles van het net" in verslag[0], f"{verslag}")
    controle("miele: de meting staat er, met de duur van de beurt, de kWh van de teller en zonder verloop",
             len(vl.vw_gemeten) == 1 and vl.vw_gemeten[0]["key"] == "cottons" and vl.vw_gemeten[0]["kwh"] == 0.9
             and vl.vw_gemeten[0]["profile"] == [] and abs(vl.vw_gemeten[0]["minutes"] - 225) <= 2,
             f"{vl.vw_gemeten}")

if (vl := v("wasmachine-miele-gemeten")):
    controle("miele gemeten: met een meting noemt hij wel een bedrag",
             any("Katoen kost nu ongeveer €" in b for b in besluiten_vw(vl)), f"{besluiten_vw(vl)}")
    controle("miele gemeten: de naam uit de meting, en de meting loopt door (twee beurten)",
             any("(Katoen)" in m for _, m in vl.meldingen) and vl.vw_gemeten and vl.vw_gemeten[0]["runs"] == 2,
             f"{vl.vw_gemeten}")

# Een onderbreking midden in de beurt is een pauze (v0.127.0). In de klantwoning op
# 16-10-2026 las de coach 16 seconden program_interrupted als klaar.
if (vl := v("wasmachine-miele-onderbroken")):
    verslag = meldingen(vl, "Wasmachine is klaar")
    controle("miele onderbroken: een minuut stilstaan is een pauze: één verslag, geen tweede start, niets afgebroken",
             len(verslag) == 1 and not meldingen(vl, "Wasmachine draait") and not meldingen(vl, "afgebroken"),
             f"{[m for _, m in vl.meldingen]}")
    controle("miele onderbroken: één druk, en de meting over de hele beurt, met de minuut erbij",
             len(vl.vw_gedrukt) == 1 and len(vl.vw_gemeten) == 1 and abs(vl.vw_gemeten[0]["minutes"] - 226) <= 2
             and vl.vw_gemeten[0]["kwh"] == 0.9, f"{vl.vw_gedrukt} {vl.vw_gemeten}")

if (vk := v("vaatwasser-klep-dicht")):
    controle("klep dicht: één druk, in de goedkope nacht en niet in de avondpiek",
             len(vk.vw_gedrukt) == 1 and vk.vw_gestart is not None and 1 <= vk.vw_gestart.hour < 6,
             f"gedrukt {[vw_klok(t) for t in vk.vw_gedrukt]}, gestart {vw_klok(vk.vw_gestart)}")
    controle("klep dicht: na de beurt niet opnieuw, ook niet na uit- en inruimen voor de klaar-tijd van morgen",
             len(meldingen(vk, "is klaar")) == 1 and not meldingen(vk, "neemt nu geen start aan"),
             f"{[m for _, m in vk.meldingen]}")
    controle("klep dicht: na het inruimen om 07:40 staat hij weer vrij", vk.vw_vrij_eind, f"{vk.vw_vrij_eind}")

if (vl := v("vaatwasser-lokaal-afstand-uit")):
    controle("lokaal, afstand uit: de coach drukt geen enkele keer", not vl.vw_gedrukt, f"{vl.vw_gedrukt}")
    controle("lokaal, afstand uit: en zegt één keer wat er aan moet",
             len(meldingen(vl, "starten op afstand")) == 1 and not meldingen(vl, "niet gaan draaien"), f"{[m for _, m in vl.meldingen]}")

if (vl := v("vaatwasser-uiterlijk-starten")):
    controle("uiterlijk starten om 22:00: hij start om 22:00, ook al is de nacht goedkoper",
             vl.vw_gestart is not None and vl.vw_gestart.hour == 22 and vl.vw_gestart.minute <= 1,
             f"gestart {vw_klok(vl.vw_gestart)}")

# De domme vaatwasser op een meetstekker (06-09-2026 's avonds). De eigenaar: "wel
# adviseren en meten, met zet hem aan", en zijn schema: vanaf 08:00, klaar
# om 16:30, nooit in de nacht.
if (vl := v("vaatwasser-dom-zon")):
    vraag = vl.vw_gevraagd[0] if vl.vw_gevraagd else None
    print(f"  dom zon: gevraagd {vw_klok(vraag)}, aangezet {[vw_klok(t) for t in vl.vw_gedrukt]}, klaar {vw_klok(vl.vw_klaar)}")
    controle("dom zon: 's avonds vrijgegeven, en de coach vraagt niets in de nacht",
             vraag is not None and vraag.date() > virtueel.dt.date(2026, 9, 7), f"{vw_klok(vraag)}")
    controle("dom zon: hij vraagt tussen 08:00 en 12:15, in de zon",
             vraag is not None and virtueel.dt.time(8, 0) <= vraag.time() <= virtueel.dt.time(12, 15), f"{vw_klok(vraag)}")
    controle("dom zon: de vraag komt op de telefoon, één keer",
             len(meldingen(vl, "Zet Vaatwasser nu aan")) == 1, f"{meldingen(vl, 'Zet Vaatwasser')}")
    controle("dom zon: de bewoner zet hem vijf minuten later aan en de coach ziet dat aan het vermogen",
             len(vl.vw_gedrukt) == 1 and vl.vw_gestart is not None and vl.vw_gestart == vl.vw_gedrukt[0], f"{vl.vw_gedrukt} {vl.vw_gestart}")
    controle("dom zon: klaar voor 16:30", vl.vw_klaar is not None and vl.vw_klaar.time() < virtueel.dt.time(16, 30), f"{vw_klok(vl.vw_klaar)}")
    controle("dom zon: één verslag, met de tijden erin", len(meldingen(vl, "Vaatwasser is klaar")) == 1
             and "Eco 50" in meldingen(vl, "Vaatwasser is klaar")[0], f"{meldingen(vl, 'is klaar')}")
    controle("dom zon: geen herinnering nodig", not meldingen(vl, "nog steeds uit"), "")
    m = vl.vw_gemeten[0] if vl.vw_gemeten else {}
    print(f"  dom zon: gemeten {m.get('minutes')} min, {m.get('kwh')} kWh, piek {m.get('peak_w')} W, profiel {len(m.get('profile') or [])} stappen: {(m.get('profile') or [])[:5]} ... {(m.get('profile') or [])[-3:]}")
    controle("dom zon: de beurt is gemeten: duur, verbruik, piek",
             len(vl.vw_gemeten) == 1 and 215 <= m.get("minutes", 0) <= 240 and 0.9 <= m.get("kwh", 0) <= 1.1
             and 1100 <= m.get("peak_w", 0) <= 1300 and m.get("runs") == 1, f"{m}")
    profiel = m.get("profile") or []
    controle("dom zon: het profiel laat de opwarmpiek aan het begin en het drogen aan het eind zien",
             40 <= len(profiel) <= 48 and profiel[0] >= 1000 and profiel[2] >= 1000 and profiel[len(profiel) // 2] < 100
             and profiel[-2] >= 1000, f"{profiel}")

if (vl := v("vaatwasser-dom-leert")):
    print(f"  dom leert: beurten {[(vw_klok(a), vw_klok(b), g) for a, b, g in vl.vw_beurten]}")
    controle("dom leert: twee beurten, elk op zijn eigen dag", len(vl.vw_beurten) == 2
             and vl.vw_beurten[0][0].date() != vl.vw_beurten[1][0].date(), f"{vl.vw_beurten}")
    controle("dom leert: de eerste met de opgave, de tweede met de meting",
             len(vl.vw_beurten) == 2 and vl.vw_beurten[0][2] is False and vl.vw_beurten[1][2] is True, f"{vl.vw_beurten}")
    controle("dom leert: na twee beurten telt de meting twee beurten",
             vl.vw_gemeten and vl.vw_gemeten[0].get("runs") == 2, f"{vl.vw_gemeten}")
    controle("dom leert: allebei klaar voor 16:30 en allebei na 08:00 gevraagd",
             all(b[1] is not None and b[1].time() < virtueel.dt.time(16, 30) for b in vl.vw_beurten)
             and all(virtueel.dt.time(8, 0) <= t.time() for t in vl.vw_gevraagd), f"{vl.vw_gevraagd}")

if (vl := v("vaatwasser-dom-negeert")):
    print(f"  dom negeert: {[m for _, m in vl.meldingen]}")
    controle("dom negeert: één vraag en één herinnering, en verder niets",
             len(meldingen(vl, "Zet Vaatwasser nu aan")) == 1 and len(meldingen(vl, "nog steeds uit")) == 1
             and vl.vw_gestart is None and not meldingen(vl, "is klaar"), f"{[m for _, m in vl.meldingen]}")
    controle("dom negeert: de herinnering komt drie kwartier na de vraag",
             len(vl.meldingen) >= 2
             and virtueel.dt.timedelta(minutes=45) <= (vl.meldingen[1][0] - vl.meldingen[0][0])
             < virtueel.dt.timedelta(minutes=45, seconds=60),
             f"{[t for t, _ in vl.meldingen]}")

if (vl := v("vaatwasser-dom-zelf")):
    print(f"  dom zelf: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, meldingen {[m for _, m in vl.meldingen]}")
    controle("dom zelf: zonder vrijgave vraagt de coach niets", not vl.vw_gevraagd and not meldingen(vl, "Zet Vaatwasser"), "")
    controle("dom zelf: maar hij ziet de beurt aan het vermogen, meldt hem en meet hem",
             vl.vw_gestart is not None and vl.vw_gestart.hour == 6 and len(meldingen(vl, "Vaatwasser is klaar")) == 1
             and len(vl.vw_gemeten) == 1, f"{vl.vw_gemeten}")

if (vl := v("vaatwasser-eigen-tabel")):
    print(f"  eigen tabel: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}")
    controle("eigen tabel: met Eco op 150 minuten past 03:30 nog voor 07:00, dus de gewone regel en geen paniekstart",
             vl.vw_gestart is not None and vl.vw_klaar is not None and vl.vw_klaar.time() < virtueel.dt.time(7, 0)
             and not any("niet klaar" in m or "haalt" in m for _, m in vl.meldingen), f"{[m for _, m in vl.meldingen]}")
    controle("eigen tabel: de beurt is gemeten met de echte 150 minuten",
             vl.vw_gemeten and 140 <= vl.vw_gemeten[0].get("minutes", 0) <= 160, f"{vl.vw_gemeten}")

if (vl := v("vaatwasser-gemeten")):
    print(f"  gemeten: gestart {vw_klok(vl.vw_gestart)}, beurten {[(vw_klok(a), vw_klok(b), g) for a, b, g in vl.vw_beurten]}")
    controle("gemeten: de coach plant met het gemeten programma", vl.vw_beurten and vl.vw_beurten[0][2] is True, f"{vl.vw_beurten}")
    controle("gemeten: hij start pas als de zon er is, niet om 08:00 op het net",
             vl.vw_gestart is not None and vl.vw_gestart.hour >= 9, f"{vw_klok(vl.vw_gestart)}")
    controle("gemeten: na de beurt telt de meting twee beurten", vl.vw_gemeten and vl.vw_gemeten[0].get("runs") == 2, f"{vl.vw_gemeten}")

if (vl := v("vaatwasser-meter-wint")):
    print(f"  meter wint: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}")
    controle("meter wint: met 3 kW teruglevering op de meter start hij om 10:20, niet op de verwachting van later",
             vl.vw_gestart is not None and (vl.vw_gestart.hour, vl.vw_gestart.minute) <= (10, 22), f"gestart {vw_klok(vl.vw_gestart)}")
    controle("meter wint: klaar rond 11:20, ruim voor 16:30",
             vl.vw_klaar is not None and (vl.vw_klaar.hour, vl.vw_klaar.minute) <= (11, 30), f"{vw_klok(vl.vw_klaar)}")

if (vl := v("vaatwasser-vroeg")):
    vw_beurt = [b for b in vl.beurten if b["device"] == "vaatwasser"]
    print(f"  vroeg: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, beurt {[(b['kwh'], b['solar_kwh'], b['paid'], b['ref_cost'], b['saved']) for b in vw_beurt]}")
    # Hij start pas als de meter van het lopende uur op de som wint van wat de
    # voorspeller (de helft) voor de middag belooft, na 10:00. Tot 08-09-2026
    # startte hij om 09:12: uitgesmeerd paste Eco in 250 W.
    controle("vroeg (08-09): met 250 W over om 09:12 start hij niet, want de opwarmpiek past daar niet in",
             vl.vw_gestart is not None and vl.vw_gestart.hour >= 10, f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vroeg: en hij is voor 16:30 klaar", vl.vw_klaar is not None and vl.vw_klaar < vl.vw_klaar.replace(hour=16, minute=30), f"{vw_klok(vl.vw_klaar)}")
    # Om 10:22 zag de meter 1,2 kW en droeg de eerste opwarmpiek voor de helft;
    # de rest van de beurt is zon. Met een kloppende verwachting (hieronder)
    # wacht hij tot 12:00 en is het alles.
    controle("vroeg: de beurt draait grotendeels op eigen zon",
             len(vw_beurt) == 1 and vw_beurt[0]["solar_kwh"] >= 0.75 * vw_beurt[0]["kwh"], f"{vw_beurt}")
    # De maat is alles van het net bij het vrijgeven (de eigenaar op 09-09-2026), en
    # wat de zon scheelde staat apart in het zondeel van bespaard.
    controle("vroeg: de maat is alles van het net bij het vrijgeven, en het zondeel is de zon tegen het verschil",
             len(vw_beurt) == 1 and vw_beurt[0]["ref_cost"] is not None
             and abs(vw_beurt[0]["ref_cost"] - vw_beurt[0]["kwh"] * vl.scenario.vast_prijs) < 0.01 * vw_beurt[0]["ref_cost"]
             and vw_beurt[0]["solar_saved"] > 0
             and vw_beurt[0]["solar_saved"] <= vw_beurt[0]["saved"] + 0.001, f"{vw_beurt}")

if (vl := v("vaatwasser-vroeg-verwacht")):
    vw_beurt = [b for b in vl.beurten if b["device"] == "vaatwasser"]
    print(f"  vroeg, verwachting klopt: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, beurt {[(b['kwh'], b['solar_kwh'], b['paid'], b['saved']) for b in vw_beurt]}")
    controle("vroeg met een kloppende verwachting: hij wacht tot de zon de piek draagt, niet voor 11:30",
             vl.vw_gestart is not None and (vl.vw_gestart.hour, vl.vw_gestart.minute) >= (11, 30), f"gestart {vw_klok(vl.vw_gestart)}")
    controle("vroeg met een kloppende verwachting: klaar voor 16:30 en helemaal op zon",
             vl.vw_klaar is not None and vl.vw_klaar < vl.vw_klaar.replace(hour=16, minute=30)
             and len(vw_beurt) == 1 and vw_beurt[0]["solar_kwh"] >= 0.95 * vw_beurt[0]["kwh"], f"{vw_klok(vl.vw_klaar)} {vw_beurt}")

if (vl := v("vaatwasser-zonpiek")):
    vw_beurt = [b for b in vl.beurten if b["device"] == "vaatwasser"]
    print(f"  zonpiek: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, beurt {[(b['kwh'], b['solar_kwh'], b['paid'], b['saved']) for b in vw_beurt]}")
    # Tot 11-09-2026 startte hij om 09:32, op de opklaring: 2,4 kW over was
    # meer dan de piek van 2264 W, en de opwarmpieken kwamen daarna van het
    # net. Nu telt de laagste teruglevering van tien minuten (METER_VENSTER).
    controle("zonpiek (11-09): op een opklaring van zes minuten start hij niet",
             vl.vw_gestart is not None and not (9 <= vl.vw_gestart.hour < 10), f"gestart {vw_klok(vl.vw_gestart)}")
    controle("zonpiek: hij start op zon die blijft, en de beurt is grotendeels zon",
             len(vw_beurt) == 1 and vw_beurt[0]["solar_kwh"] >= 0.9 * vw_beurt[0]["kwh"], f"{vw_beurt}")
    controle("zonpiek: en hij is voor 16:30 klaar",
             vl.vw_klaar is not None and (vl.vw_klaar.hour, vl.vw_klaar.minute) < (16, 30), f"{vw_klok(vl.vw_klaar)}")

if (vl := v("vaatwasser-eindtijd")):
    gestart_m = [(t, m) for t, m in vl.meldingen if "Vaatwasser is gestart" in m]
    print(f"  eindtijd: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, melding {[(f'{t:%H:%M}', m) for t, m in gestart_m]}")
    # Tot 11-09-2026 zei de melding "klaar rond 10:45": de eindtijd die Home
    # Connect om 09:45 bij het kiezen zette.
    controle("eindtijd (11-09): de melding noemt de eindtijd van de beurt, niet die van het kiezen",
             len(gestart_m) == 1 and vl.vw_klaar is not None and f"klaar rond {vl.vw_klaar:%H:%M}." in gestart_m[0][1],
             f"{gestart_m} klaar {vw_klok(vl.vw_klaar)}")
    controle("eindtijd: en de melding komt binnen twee minuten na de start",
             len(gestart_m) == 1 and vl.vw_gestart is not None
             # Twee rondes, en een ronde loopt een fractie uit (`UITLOOP_S` in virtueel.py).
             and (gestart_m[0][0] - vl.vw_gestart).total_seconds() <= 121, f"{gestart_m} gestart {vw_klok(vl.vw_gestart)}")

if (vl := v("vaatwasser-eindtijd-bijstellen")):
    gestart_m = [(t, m) for t, m in vl.meldingen if "Vaatwasser is gestart" in m]
    print(f"  eindtijd bijstellen: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, melding {[(f'{t:%H:%M}', m) for t, m in gestart_m]}")
    # Tot 15-09-2026 zei de melding de eindtijd die Home Connect bij de start
    # neerzette, en die stelde hij een minuut later twaalf minuten bij.
    controle("eindtijd bijstellen (15-09): de melding noemt de bijgestelde eindtijd, niet die van de start",
             len(gestart_m) == 1 and vl.vw_klaar is not None and f"klaar rond {vl.vw_klaar:%H:%M}." in gestart_m[0][1],
             f"{gestart_m} klaar {vw_klok(vl.vw_klaar)}")
    controle("eindtijd bijstellen: en hij wacht daar hooguit EINDTIJD_WACHT op",
             len(gestart_m) == 1 and vl.vw_gestart is not None
             and (gestart_m[0][0] - vl.vw_gestart).total_seconds() <= 240, f"{gestart_m} gestart {vw_klok(vl.vw_gestart)}")

if (vl := v("vaatwasser-na-klaartijd")):
    print(f"  na de klaar-tijd, morgen: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, {vl.vw_kwh:.2f} kWh, {len(vl.vw_gedrukt)} keer gedrukt")
    # De eigenaar op 12-09-2026: om 16:33 vrijgegeven bij klaar om 16:30.
    controle("na de klaar-tijd (12-09): ingeruimd en morgen starten start niet meer vandaag, maar morgen tussen 08:00 en 15:00",
             vl.vw_gestart is not None and "2026-09-08 08:00" <= f"{vl.vw_gestart:%Y-%m-%d %H:%M}" < "2026-09-08 15:00",
             f"{vl.vw_gestart}")
    controle("na de klaar-tijd: en morgen klaar voor 16:30",
             vl.vw_klaar is not None and f"{vl.vw_klaar:%Y-%m-%d %H:%M}" <= "2026-09-08 16:30", f"{vl.vw_klaar}")
    controle("na de klaar-tijd: één keer gedrukt en één verslag",
             len(vl.vw_gedrukt) == 1 and len(meldingen(vl, "Vaatwasser is klaar")) == 1, f"{vl.vw_gedrukt}")

if (vl := v("vaatwasser-na-klaartijd-nu")):
    print(f"  na de klaar-tijd, nu: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, {vl.vw_kwh:.2f} kWh, meldingen {[m for _, m in vl.meldingen if 'Vaatwasser' in m]}")
    # De eigenaar op 13-09-2026: "of ingeruimd en nu starten."
    controle("nu starten (13-09): hij start binnen twee minuten na 16:33, dezelfde dag",
             vl.vw_gestart is not None and "2026-09-07 16:33" <= f"{vl.vw_gestart:%Y-%m-%d %H:%M}" <= "2026-09-07 16:35",
             f"{vl.vw_gestart}")
    controle("nu starten: één keer gedrukt, één keer 'is gestart' en één verslag",
             len(vl.vw_gedrukt) == 1 and len(meldingen(vl, "Vaatwasser is gestart")) == 1
             and len(meldingen(vl, "Vaatwasser is klaar")) == 1, f"{vl.vw_gedrukt} {[m for _, m in vl.meldingen]}")

# Een vaatwasser die even van het netwerk is (v0.242.0).
def _vw_m(vl, tekst):
    return [m for _, m in vl.meldingen if tekst in m]


for naam in ("vaatwasser-offline-bij-start", "vaatwasser-lokaal-offline-bij-start"):
    if (vl := v(naam)):
        regels = [r for _, r in vl.vw_regels]
        controle(f"{naam}: een start die niet aankomt is geen fout in het systeemlog", not vl.log_fouten,
                 f"{vl.log_fouten}")
        controle(f"{naam}: zolang hij weg is 'even niet bereikbaar', nooit 'kies een programma'",
                 "offline" in regels and "no-program" not in regels, f"{vl.vw_regels}")
        controle(f"{naam}: daarna start hij alsnog, één beurt, en vóór 07:00 klaar",
                 len(vl.vw_beurten) == 1 and vl.vw_klaar is not None and vl.vw_klaar.hour < 7, f"{vl.vw_beurten}")
        controle(f"{naam}: twee keer gedrukt (de mislukte en de goede), geen kritieke melding",
                 len(vl.vw_gedrukt) == 2 and not _vw_m(vl, "neemt nu geen start aan") and not _vw_m(vl, "kwam niet aan"),
                 f"{vl.vw_gedrukt} {[m for _, m in vl.meldingen]}")
for naam in ("vaatwasser-offline-midden", "vaatwasser-offline-midden-herstart"):
    if (vl := v(naam)):
        controle(f"{naam}: weg midden in het programma: één druk, geen tweede start",
                 len(vl.vw_gedrukt) == 1 and len(vl.vw_beurten) == 1, f"{vl.vw_gedrukt} {vl.vw_beurten}")
        controle(f"{naam}: geen melding over een start, en één verslag",
                 not _vw_m(vl, "neemt nu geen start aan") and not _vw_m(vl, "niet gaan draaien")
                 and len(_vw_m(vl, "is klaar")) == 1, f"{[m for _, m in vl.meldingen]}")
        controle(f"{naam}: na het einde staat de vrijgave eraf", not vl.vw_vrij_eind, "")
        klaar_om = [t for t, m in vl.meldingen if "is klaar" in m]
        controle(f"{naam}: het verslag komt pas als hij echt klaar is, niet als hij wegvalt",
                 klaar_om and vl.vw_beurten and vl.vw_beurten[0][1] is not None and klaar_om[0] >= vl.vw_beurten[0][1],
                 f"{klaar_om} {vl.vw_beurten}")
# Wat de coach zelf opvangt, zegt de sensorwacht alleen in de geschiedenis (v0.250.0).
for naam in ("vaatwasser-offline-bij-start", "vaatwasser-lokaal-offline-bij-start", "vaatwasser-offline-midden",
             "vaatwasser-offline-midden-herstart", "vaatwasser-offline-nacht", "vaatwasser-offline-nacht-herstart",
             "vaatwasser-onbekend-midden"):
    if (vl := v(naam)):
        kritiek = [r.get("message") for r in vl.geschiedenis if r.get("kind") == "kritiek"]
        controle(f"{naam}: geen kritieke melding, en niets van de sensorwacht op de telefoon",
                 not kritiek and not _vw_m(vl, "meldt al") and not _vw_m(vl, "doet het weer"),
                 f"{kritiek} {[m for _, m in vl.meldingen]}")
        if naam.startswith("vaatwasser-offline-midden"):
            controle(f"{naam}: wel een regel in de geschiedenis",
                     [r for r in vl.geschiedenis if "meldt al 10 minuten niets" in (r.get("message") or "")] != [],
                     f"{[r.get('message') for r in vl.geschiedenis]}")
        if "nacht" not in naam:
            controle(f"{naam}: geen melding 'niet bereikbaar' over een machine die draait of zo terug is",
                     not _vw_m(vl, "niet bereikbaar"), f"{[m for _, m in vl.meldingen]}")
for naam in ("vaatwasser-offline-nacht", "vaatwasser-offline-nacht-herstart"):
    if (vl := v(naam)):
        weg = [(t, m) for t, m in vl.meldingen if "niet bereikbaar" in m]
        controle(f"{naam}: twee uur voor de klaar-tijd één melding dat hij sinds 00:30 niet bereikbaar is, ook na een herstart",
                 len(weg) == 1 and weg[0][0].hour == 5 and weg[0][0].minute <= 1
                 and weg[0][1] == "Vaatwasser is vrijgegeven, maar al sinds 00:30 niet bereikbaar. "
                                  "De coach start hem zodra hij terug is.", f"{weg}")
        controle(f"{naam}: zolang hij weg is drukt de coach niet", not vl.vw_gedrukt, f"{vl.vw_gedrukt}")
if (vl := v("vaatwasser-onbekend-midden")):
    controle("een seconde unknown na het terugkomen: geen melding 'geen programma', één druk, één beurt, één verslag",
             not _vw_m(vl, "laat geen programma zien") and len(vl.vw_gedrukt) == 1 and len(vl.vw_beurten) == 1
             and len(_vw_m(vl, "is klaar")) == 1, f"{vl.vw_gedrukt} {[m for _, m in vl.meldingen]}")
    controle("en tijdens het unknown blijft het besluit 'draait'",
             not [r for t, r in vl.vw_regels if t.hour == 22 and t.minute < 5 and r != "running"], f"{vl.vw_regels}")
# Een herstart vóór het ijkpunt (v0.298.0): het verslag en het geld tellen de hele beurt. Bij de bouw: oud 15,1 kWh en
# € 4,22 waar 15,3 kWh in ging (€ 4,29, zoals zonder herstart), nu 15,3 en € 4,29.
if (vl := v("vast-avond-herstart-vroeg")):
    laden = [b for b in vl.beurten if b.get("kind", "laden") == "laden"]
    vol = [m for m in meldingen(vl, "is vol") if " kWh, " in m]
    getal = re.search(r"(\d+(?:,\d+)?) kWh, ", vol[0]) if vol else None
    gezegd = float(getal.group(1).replace(",", ".")) if getal else None
    print(f"  vast-avond-herstart-vroeg: verslag {gezegd}, beurt {[round(b['kwh'], 3) for b in laden]}, geladen {vl.geladen_kwh:.3f}")
    controle("vast-avond-herstart-vroeg: met twee herstarts in het eerste uur telt de beurt alles wat er in ging",
             len(laden) == 1 and abs(laden[0]["kwh"] - vl.geladen_kwh) <= 0.05, f"{laden} {vl.geladen_kwh}")
    controle("vast-avond-herstart-vroeg: en het verslag zegt het ook",
             gezegd is not None and abs(gezegd - vl.geladen_kwh) <= 0.05, f"{gezegd} {vl.geladen_kwh}")
if (vl := v("vaatwasser-keuze-weg")):
    regels = [r for _, r in vl.vw_regels]
    controle("keuze weg: plant met het laatst bekende programma, geen 'kies een programma'",
             "no-program" not in regels and "wait-for-start" in regels, f"{vl.vw_regels}")
    controle("keuze weg: om de geplande start één melding dat de machine aan moet, geen over het programma",
             len(_vw_m(vl, "neemt nu geen start aan")) == 1 and not _vw_m(vl, "laat geen programma zien"),
             f"{[m for _, m in vl.meldingen]}")
    controle("keuze weg: met de knop terug draait hij en is hij voor 07:00 klaar",
             len(vl.vw_beurten) == 1 and vl.vw_klaar is not None and vl.vw_klaar.hour < 7, f"{vl.vw_beurten}")
# De machine zelf aanzetten als de startknop weg is (v0.294.0). Een klantwoning van 22 tot 25-12-2026: de keuzelijst en de
# startknop kwamen na een beurt pas terug toen de stroom aanging, en de vaatwasser draaide in de nacht van 25-12 niet.
for naam_vw in ("vaatwasser-keuze-weg-aanzetten", "vaatwasser-keuze-weg-aanzetten-lokaal"):
    if (vl := v(naam_vw)):
        aangezet = [g.get("message") for g in vl.geschiedenis if "aan om hem te kunnen starten" in (g.get("message") or "")]
        print(f"  {naam_vw}: stroom {vl.vw_stroom}, gedrukt {vl.vw_gedrukt}, geschiedenis {aangezet}")
        controle(f"{naam_vw}: de coach zet hem één keer aan, rond de geplande start",
                 len(vl.vw_stroom) == 1 and vl.vw_stroom[0][1] == "turn_on" and vl.vw_stroom[0][0].hour < 6, f"{vl.vw_stroom}")
        controle(f"{naam_vw}: en dan draait hij en is hij voor 07:00 klaar, zonder kritieke melding",
                 len(vl.vw_beurten) == 1 and vl.vw_klaar is not None and vl.vw_klaar.hour < 7
                 and not _vw_m(vl, "neemt nu geen start aan")
                 and not [g for g in vl.geschiedenis if g.get("kind") == "kritiek"], f"{vl.vw_beurten} {vl.meldingen}")
        controle(f"{naam_vw}: met één regel in de geschiedenis, niet op de telefoon",
                 len(aangezet) == 1 and not _vw_m(vl, "aan om hem te kunnen starten"), f"{aangezet}")
if (vl := v("vaatwasser-keuze-weg-bewoner-uit")):
    controle("bewoner zette hem uit: de coach zet hem niet zelf aan, en zegt één keer dat hij geen start aanneemt",
             not vl.vw_stroom and len(_vw_m(vl, "neemt nu geen start aan")) == 1, f"{vl.vw_stroom} {vl.meldingen}")
if (vl := v("vaatwasser-keuze-weg-aanzetten-fout")):
    controle("schakelaar met een fout: één melding dat aanzetten op afstand niet lukte",
             len(_vw_m(vl, "Aanzetten op afstand lukte niet")) == 1 and len(_vw_m(vl, "neemt nu geen start aan")) == 1,
             f"{vl.meldingen}")
if (vl := v("vaatwasser-keuze-weg-onbekend")):
    gemeld = [t for t, m in vl.meldingen if "laat geen programma zien" in m]
    controle("geen programma te zien: één melding een uur na de vrijgave, ook na een herstart niet nog eens",
             len(gemeld) == 1 and gemeld[0].hour == 20 and gemeld[0].minute <= 1, f"{gemeld}")

if (vl := v("vaatwasser-herstart")):
    print(f"  herstart: gestart {vw_klok(vl.vw_gestart)}, klaar {vw_klok(vl.vw_klaar)}, {vl.vw_kwh:.2f} kWh, meldingen {[m for _, m in vl.meldingen if 'Vaatwasser' in m]}")
    controle("herstart: gestart om 02:00, en na de herstart om 03:00 zegt hij niet nog eens dat hij draait",
             vl.vw_gestart is not None and vl.vw_gestart.hour == 2 and len(meldingen(vl, "Vaatwasser is gestart")) == 1
             and not meldingen(vl, "Vaatwasser draait"), f"{[m for _, m in vl.meldingen]}")
    controle("herstart: één verslag, over de hele beurt vanaf 02:00",
             len(meldingen(vl, "Vaatwasser is klaar")) == 1 and "kWh, 02:0" in meldingen(vl, "Vaatwasser is klaar")[0]
             and "Bespaard €" in meldingen(vl, "Vaatwasser is klaar")[0], f"{meldingen(vl, 'is klaar')}")
    controle("herstart: de beurt staat één keer in de opslag, afgerond, met bijna alle kWh en een besparing",
             len([b for b in vl.beurten if b["device"] == "vaatwasser"]) == 1
             and all(b["complete"] and 0.9 <= b["kwh"] <= 1.1 and (b["saved"] or 0) > 0 for b in vl.beurten if b["device"] == "vaatwasser"),
             f"{[(b['device'], b['complete'], b['kwh'], b['saved']) for b in vl.beurten]}")

# --- de bewoner --------------------------------------------------------------

print("=== de bewoner ===")
if (vl := v("pauze-van-bewoner")):
    controle("pauze: niets tussen twaalf en drie", not laadt_tussen(vl, "12:01", "15:00"), "")
    controle("pauze: daarna weer verder", laadt_tussen(vl, "15:02", "17:00"), "")
    controle("pauze: op tijd vol", gehaald(vl), "")

if (vl := v("pauze-vergeten")):
    controle("pauze vergeten: blijft staan", not laadt_tussen(vl, "12:01", "23:59"), "")
    controle("pauze vergeten: waarschuwt dat de klaar-tijd in gevaar komt",
             len(meldingen(vl, "pauze")) >= 1, f"{meldingen(vl, 'pauze')}")
    controle("pauze vergeten: en meldt om zes uur dat hij niet vol is",
             len(meldingen(vl, "06:00 nog niet vol")) == 1, f"{meldingen(vl, 'nog niet vol')}")

if (vl := v("snelladen")):
    controle("snelladen: vanaf negen uur vol vermogen",
             all(r.amps == 16 for r in regels_in(vl, "09:02", "12:00") if r.status != "completed"), "")
    controle("snelladen: ongeacht de zon", vl.uit_net_kwh > 0.5, f"{vl.uit_net_kwh:.2f}")

# Snelladen in de tijdlijn (v0.252.0): de vooruitblik, de eindtijd en de batterij lezen hem, en thuis zeiden ze op
# 27-11-2026 "wacht tot 20:00" en 23:15 terwijl de Ford op 10,5 kW laadde.
if (vl := v("snelladen-avond")):
    boost = [r for r in vl.regels if r.regel == "boost"]
    controle("snelladen-avond: de tijdlijn laadt in elke ronde met Snelladen",
             boost and all(r.plan_laadt_nu for r in boost),
             f"{[(f'{r.tijd:%H:%M}', r.plan_laadt_nu) for r in boost if not r.plan_laadt_nu][:5]}")
    verschil = [abs((virtueel.dt.datetime.fromisoformat(r.verwacht_klaar) - vl.klaar_op).total_seconds()) / 60
                for r in boost if r.tijd >= boost[0].tijd + virtueel.dt.timedelta(minutes=5) and r.verwacht_klaar]
    controle("snelladen-avond: de eindtijd van de tijdlijn is wanneer hij vol is, op twintig minuten na",
             vl.klaar_op is not None and len(verschil) > len(boost) / 2 and max(verschil) <= 20,
             f"vol om {vl.klaar_op}, {len(verschil)} van {len(boost)} ronden, grootste verschil "
             f"{max(verschil, default=0):.0f} min")
    controle("snelladen-avond: de batterij rekent op de auto zolang hij laadt, en daarna niet meer",
             any((r.bat_auto_plan_kwh or 0) > 0.1 for r in boost)
             and all((r.bat_auto_plan_kwh or 0) < 1e-6 for r in vl.regels if r.regel == "complete"),
             f"{[(f'{r.tijd:%H:%M}', r.bat_auto_plan_kwh) for r in vl.regels if r.regel == 'complete'][:3]}")

# De accustand over een herstart heen (v0.252.0).
if (vl := v("accustand-herstart")):
    laden = [r for r in vl.regels if r.status == "charging" and r.soc_coach is not None and r.regel == "boost"]
    zakt = [(f"{a.tijd:%H:%M:%S}", round(a.soc_coach, 1), round(b.soc_coach, 1))
            for a, b in zip(laden, laden[1:]) if b.soc_coach < a.soc_coach - 0.2]
    controle("accustand-herstart: de stand van de coach zakt niet als de sensor even niets geeft", not zakt, f"{zakt}")
    klaar = next((r for r in vl.regels if r.status == "completed"), None)
    controle("accustand-herstart: bij klaar van de paal staat de coach op een procent na waar de auto staat",
             klaar is not None and klaar.soc_coach is not None and klaar.soc_coach >= klaar.soc - 1.5,
             f"{klaar and (f'{klaar.tijd:%H:%M}', klaar.soc, klaar.soc_coach)}")
    controle("accustand-herstart: geen kritieke melding en geen herstart van de paal",
             not [g for g in vl.geschiedenis if g.get("kind") == "kritiek"] and vl.paal_herstarts == 0,
             f"{[g.get('message') for g in vl.geschiedenis if g.get('kind') == 'kritiek']}")
    verslag = meldingen(vl, "geladen van")
    kwh = [float(m.split("\n")[1].split(" kWh")[0].replace(",", ".")) for m in verslag]
    controle("accustand-herstart: het verslag telt niets dubbel na de herstart",
             len(kwh) == 1 and vl.geladen_kwh - 0.5 <= kwh[0] <= vl.geladen_kwh + 0.1,
             f"verslag {kwh}, geladen {vl.geladen_kwh:.2f}")

if (vl := v("kabel-eruit-middenin")):
    controle("kabel eruit: verslag met wat er in ging",
             bool(meldingen(vl, "afgekoppeld om 13:10")), f"{[m for _, m in vl.meldingen]}")
    controle("kabel eruit: de tweede beurt telt alleen zichzelf",
             any("8," in m for m in meldingen(vl, "is vol")), f"{meldingen(vl, 'is vol')}")
    controle("kabel eruit: op tijd vol", gehaald(vl), "")

if (vl := v("oude-begintijd-genegeerd")) and (vz := v("vast-zonnig")):
    controle("oude tijden: een laadpaal kent alleen 'klaar om', dus zelfde dag als zonder",
             abs(vl.geladen_kwh - vz.geladen_kwh) < 0.2 and vl.klaar_op == vz.klaar_op,
             f"vol om {vl.klaar_op}, zonder oude tijden {vz.klaar_op}")
    controle("oude tijden: geen too-early of start-by",
             not vl.regels_met("too-early") and not vl.regels_met("start-by"), "")

# --- het voorbeeld van 04-09-2026 ----------------------------------------------

print("=== om tien uur erin, klaar om zes ===")
if (vl := v("tien-uur-erin-dynamisch")):
    # 10:00 en 11:00 liggen boven het gemiddelde van de dag, 12:00 eronder.
    controle("tien uur: niet meteen laden bij het inpluggen",
             not laadt_tussen(vl, "10:00", "12:00"), "laadde tussen 10:00 en 12:00")
    controle("tien uur: voor de prijzen alleen uren onder het gemiddelde",
             net_onder_gemiddelde(vl, [r for r in vl.regels if r.tijd.hour < 13]), "")
    controle("tien uur: de goedkope middag pakken", laadt_tussen(vl, "13:05", "17:00"), "")
    controle("tien uur: stoppen voor de avondpiek", not laadt_tussen(vl, "18:05", "20:00"), "")
    controle("tien uur: en 's nachts de rest", laadt_tussen(vl, "00:00", "05:00"), "")
    controle("tien uur: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    # Zestig cent: het uur van 12:00 ligt onder het gemiddelde van de dag maar
    # boven de nacht die hij nog niet kende. Dat is de prijs van de regel; bij
    # de klantwoning bespaarde dezelfde regel op 05-09-2026 twee euro.
    # Zeventig sinds de avondpiek om 18:00 begint (05-09-2026): het uur van
    # 17:00 mag nu mee en ligt onder het daggemiddelde, maar boven de nacht.
    controle("tien uur: binnen zeventig cent van het optimum",
             vl.optimum is not None and vl.kosten <= vl.optimum + 0.70,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

if (vl := v("tien-uur-erin-zon")):
    controle("tien uur met zon: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("tien uur met zon: de zon van de middag gebruikt", vl.uit_zon_kwh > 25, f"{vl.uit_zon_kwh:.1f}")
    # Vijftien cent op 68 kWh: de ochtendzon gaat er op de ondergrens in, met
    # een beetje dure ochtendstroom erbij; het optimum weet dat de middag alles
    # gedekt had.
    controle("tien uur met zon: binnen veertig cent van het optimum",
             vl.optimum is not None and vl.kosten <= vl.optimum + 0.40,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

if (vl := v("tien-uur-zon-valt-tegen")) and (vz := v("tien-uur-erin-zon")):
    controle("zon valt tegen: toch op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("zon valt tegen: meer van het net dan bij een dak dat het wel doet",
             vl.uit_net_kwh > vz.uit_net_kwh + 5, f"{vl.uit_net_kwh:.1f} tegen {vz.uit_net_kwh:.1f}")

if (vl := v("tien-uur-erin-vast")):
    controle("tien uur vast: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("tien uur vast: de zon gebruikt", vl.uit_zon_kwh > 25, f"{vl.uit_zon_kwh:.1f}")
    controle("tien uur vast: vóór acht uur hooguit de ondergrens bijgekocht",
             all(r.paal_amps <= 6.01 for r in regels_in(vl, "00:00", "20:00") if r.paal_w > r.over_w + 50),
             f"{vl.net_kwh_tussen('10:00', '20:00'):.2f} kWh van het net voor acht uur")

if (vl := v("equalizer-knijpt")):
    geknepen = regels_in(vl, "13:35", "15:00")
    # De bewaker meldt wat hij vrijgeeft, en de coach vraagt niet meer dan dat:
    # dan valt er niets als "geknepen" te melden, want de coach knijpt zelf mee.
    controle("equalizer: de coach vraagt niet meer dan de bewaker vrijgeeft",
             all(r.amps <= 10 for r in geknepen), f"hoogste vraag {max(r.amps for r in geknepen)} A")
    controle("equalizer: de paal blijft onder wat de bewaker vrijgeeft",
             all(r.paal_amps <= 10 for r in geknepen), f"hoogste {max(r.paal_amps for r in geknepen):.0f} A")
    controle("equalizer: en daarna weer vol",
             any(r.paal_amps >= 15 for r in regels_in(vl, "15:05", "16:00")), "")
    controle("equalizer: de coach vecht er niet tegen",
             len([o for o in vl.opdrachten if virtueel.dt.time(13, 35) <= o[0].time() < virtueel.dt.time(15, 0)]) <= 6,
             f"{len(vl.opdrachten)} opdrachten")
    controle("equalizer: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

ZATERDAG = virtueel.dt.date(2026, 9, 12)
ZONDAG_13 = virtueel.dt.datetime(2026, 9, 13, 13, 0)
if (vl := v("weekend-zondag-uit")):
    zaterdag = [r for r in vl.regels if r.tijd.date() == ZATERDAG]
    voor_de_prijzen = [r for r in vl.regels if r.tijd < ZONDAG_13]
    # Zon, en net alleen als aanvulling tot de ondergrens van de paal in een
    # uur waarin het dak iets geeft. De eigenaar op 05-09-2026: een uur met wat zon en
    # een goedkope prijs weegt zwaarder dan een iets goedkopere nacht.
    controle("weekend: zaterdag zon, net als aanvulling tot 6 A of in een uur onder het gemiddelde",
             all((r.paal_amps <= 6.01 and r.over_w > 50) or onder_gemiddelde(vl, r)
                 for r in zaterdag if r.paal_w > r.over_w + 50),
             "net zonder zon of boven de ondergrens in een uur boven het gemiddelde")
    controle("weekend: 's nachts niets", not any(r.paal_w > 0 for r in zaterdag if r.tijd.hour >= 20), "")
    controle("weekend: tot zondag 13:00 van het net alleen als aanvulling of onder het gemiddelde",
             all((r.paal_amps <= 6.01 and r.over_w > 50) or onder_gemiddelde(vl, r)
                 for r in voor_de_prijzen if r.paal_w > r.over_w + 50),
             "net zonder zon voor zondag 13:00 in een uur boven het gemiddelde")
    controle("weekend: de zon van zaterdag is wel gebruikt",
             sum(min(r.paal_w, r.over_w) for r in zaterdag) * vl.stap_uur / 1000 > 20,
             f"{sum(min(r.paal_w, r.over_w) for r in zaterdag) * vl.stap_uur / 1000:.1f} kWh zon op zaterdag")
    controle("weekend: zegt 's avonds dat hij op de prijzen wacht",
             any(r.regel == "wait-for-prices" for r in zaterdag), f"{sorted({r.regel for r in zaterdag})}")
    # Acht wissels: hij stopt op zondagochtend twee keer voor een zonuur dat
    # vier cent goedkoper is (09:36 en 10:47, een half uur elk). Dat is de
    # kostenregel; een stop voor minder dan een halve cent doet hij niet meer.
    controle("weekend: niet steeds aan en uit", vl.wissels() <= 8, f"{vl.wissels()} wissels")
    controle("weekend: maandag een uur voor zes vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

if (vl := v("weekend-zondag-uit-geen-zon")):
    controle("weekend zonder zon: voor zondag 13:00 alleen uren onder het gemiddelde",
             net_onder_gemiddelde(vl, [r for r in vl.regels if r.tijd < ZONDAG_13]), "")
    controle("weekend zonder zon: daarna de goedkope uren", vl.geladen_kwh > 60, f"{vl.geladen_kwh:.1f}")
    controle("weekend zonder zon: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    # Een euro: het optimum kent zaterdagmiddag al, de coach mag die van de eigenaar
    # niet gebruiken zolang de prijzen van maandag er niet zijn.
    controle("weekend zonder zon: het optimum plus wat de prijsregel kost",
             vl.optimum is not None and vl.kosten <= vl.optimum + 1.10,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

if (vl := v("prijzen-weg-bij-inpluggen")):
    controle("prijzen weg: niet blind gaan laden", not laadt_tussen(vl, "10:00", "10:20"), "")
    controle("prijzen weg: zegt dat hij wacht op prijzen",
             any(r.regel == "no-prices" for r in regels_in(vl, "10:00", "10:20")),
             f"{sorted({r.regel for r in regels_in(vl, '10:00', '10:20')})}")
    controle("prijzen weg: op tijd vol", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# --- de klantwoning, het weekend van 04-09-2026 -----------------------------------
#
# De eerste echte laadbeurt met v0.47.x, nagebouwd met zijn eigen cijfers (zie
# scenarios.py). Dit zijn de vijf dingen die in de notities staan om in het
# echt vast te stellen, plus wat de varianten laten zien.

KLANT_ZATERDAG = virtueel.dt.date(2026, 9, 5)
KLANT_ZATERDAG_13 = virtueel.dt.datetime(2026, 9, 5, 13, 0)
KLANT_ZONDAG_05 = virtueel.dt.datetime(2026, 9, 6, 5, 0)


def klant_basis(vl, naam):
    """Wat in elke de klantwoning-variant hoort te gelden."""
    # Eén beurt, ingeplugd vrijdag 19:00 tegen de avondprijs, en die bespaart:
    # de middag en de zon zijn goedkoper dan het ijkpunt.
    controle(f"{naam}: één laadbeurt in de opslag, afgesloten of nog lopend",
             len(vl.beurten) == 1, f"{len(vl.beurten)}")
    if vl.beurten:
        b = vl.beurten[0]
        controle(f"{naam}: ingeplugd vrijdagavond tegen de prijs van dat uur",
                 b["plugged_at"].startswith("2026-09-04T19:0") and b["ref_price"] is not None
                 and b["ref_price"] > 0.3, f"{b['plugged_at']} op {b['ref_price']}")
        controle(f"{naam}: en bespaart tegen dat ijkpunt",
                 b["saved"] is not None and b["saved"] > 5, f"bespaard {b['saved']}, betaald {b['paid']}")
    vrijdagnacht = [r for r in vl.regels if r.tijd < virtueel.dt.datetime(2026, 9, 5, 7, 0)]
    controle(f"{naam}: vrijdagnacht 0 A", not any(r.paal_w > 0 for r in vrijdagnacht),
             f"{[r.tijd.strftime('%H:%M') for r in vrijdagnacht if r.paal_w > 0][:3]}")
    controle(f"{naam}: en zegt waarom, met zaterdag en zondag erin",
             any(r.regel == "wait-for-prices" and "Zaterdag staat in je schema uit" in r.reden
                 and "zondag om 06:00" in r.reden for r in vrijdagnacht),
             f"{next((r.reden for r in vrijdagnacht if r.regel == 'wait-for-prices'), '')}")
    # De avondpiek begint sinds 05-09-2026 om 18:00 (de keuze, 17:00 kostte
    # die dag 1,65 euro). Een paar minuten nalopen hoort erbij: de auto volgt de limiet
    # met een minuut vertraging. Sinds 05-09-2026 houdt de coach een lopende
    # beurt in de avondpiek niet meer vast (`_keep_alive`), want met tien
    # ronden `STOP_ROUNDS` was dat een kilowattuur uit de piek.
    controle(f"{naam}: niets van het net in de avondpiek",
             vl.net_kwh_tussen("18:03", "20:00") < 0.1,
             f"{vl.net_kwh_tussen('18:03', '20:00'):.2f} kWh tussen 18:03 en 20:00")
    controle(f"{naam}: onder de zekering", vl.hoogste_fase <= 25.0, f"{vl.hoogste_fase:.1f} A")
    controle(f"{naam}: een uur voor zondag 06:00 vol",
             gehaald(vl) and vl.klaar_op is not None and vl.klaar_op <= KLANT_ZONDAG_05,
             f"vol om {vl.klaar_op}, {vl.soc_bij_klaar_tijd}")
    controle(f"{naam}: geen valse 'nog niet vol'", not meldingen(vl, "nog niet vol"),
             f"{meldingen(vl, 'nog niet vol')}")
    controle(f"{naam}: precies een verslag", len(meldingen(vl, "is vol")) == 1,
             f"{meldingen(vl, 'is vol')}")


if (vl := v("klantwoning")):
    klant_basis(vl, "klantwoning")
    zaterdag = [r for r in vl.regels if r.tijd.date() == KLANT_ZATERDAG]
    ochtend = [r for r in zaterdag if r.tijd < KLANT_ZATERDAG_13]
    controle("klantwoning: zaterdagochtend begint pas als het dak iets overhoudt",
             all(r.over_w > 0 for r in ochtend if r.paal_w > 0), "laadde zonder overschot")
    controle("klantwoning: en dan op de ondergrens van 6 A, of vol in een uur onder het gemiddelde",
             ochtend and all(r.paal_amps <= 10.01 or onder_gemiddelde(vl, r) for r in ochtend),
             f"hoogste {max((r.paal_amps for r in ochtend), default=0):.0f} A")
    controle("klantwoning: om 13:00 komen de prijzen en gaat hij vol",
             any(r.regel == "cheap-hour" and r.paal_amps >= 15
                 for r in zaterdag if 13 <= r.tijd.hour < 17),
             f"{sorted({r.regel for r in zaterdag if 13 <= r.tijd.hour < 17})}")
    # De eigenaar op 04-09-2026: "check inderdaad of na 13 uur de coach de prijzen
    # binnenhaalt." De prijssensor krijgt om 13:00 de dag van morgen, en de
    # eerstvolgende ronde hoort er al naar te handelen.
    eerste_net = next((r for r in zaterdag if r.regel == "cheap-hour"), None)
    controle("klantwoning: en handelt binnen een minuut na 13:00 naar de nieuwe prijzen",
             eerste_net is not None and eerste_net.tijd <= KLANT_ZATERDAG_13 + virtueel.dt.timedelta(minutes=1),
             f"{eerste_net.tijd if eerste_net else None}")
    controle("klantwoning: de coach vraagt nooit meer dan de Equalizer vrijgeeft",
             all(r.amps <= 16 for r in vl.regels), f"{max(r.amps for r in vl.regels)} A")
    controle("klantwoning: nooit in no-room gevallen", not any(r.regel.startswith("no-room") for r in vl.regels), "")
    controle("klantwoning: een handvol opdrachten, geen gehamer op de Easee",
             len(vl.opdrachten) <= 25, f"{len(vl.opdrachten)} opdrachten")
    controle("klantwoning: niet ver van het optimum",
             vl.optimum is not None and vl.kosten <= vl.optimum + 0.60,
             f"kosten {vl.kosten:.2f}, optimum {vl.optimum}")

for naam in ("klantwoning-bewolkt", "klantwoning-geen-zon"):
    if (vl := v(naam)):
        klant_basis(vl, naam[12:])
        controle(f"{naam[12:]}: zonder overschot voor 13:00 alleen uren onder het gemiddelde",
                 net_onder_gemiddelde(vl, [r for r in vl.regels if r.tijd < KLANT_ZATERDAG_13]), "")
        controle(f"{naam[12:]}: daarna de goedkope middag en nacht", vl.geladen_kwh > 60,
                 f"{vl.geladen_kwh:.1f} kWh")

if (vl := v("klantwoning-dure-zondagnacht")):
    klant_basis(vl, "dure zondag")
    zaterdag = [r for r in vl.regels if r.tijd.date() == KLANT_ZATERDAG]
    controle("dure zondag: zaterdag doet het werk",
             sum(r.paal_w for r in zaterdag if 8 <= r.tijd.hour < 17) * vl.stap_uur / 1000 > 40,
             f"{sum(r.paal_w for r in zaterdag if 8 <= r.tijd.hour < 17) * vl.stap_uur / 1000:.1f} kWh")
    controle("dure zondag: en de dure nacht wordt niet gebruikt",
             sum(r.paal_w for r in vl.regels if r.tijd.date() > KLANT_ZATERDAG and r.tijd.hour >= 1) * vl.stap_uur / 1000 < 1,
             "laadde in de dure zondagnacht")

if (vl := v("klantwoning-ford-wekken")):
    klant_basis(vl, "wekken")
    # Zestien sinds 17-09-2026, en niet tien: een Easee in automatische
    # fasemodus kiest bij elke start naar wat er aangeboden wordt. Zie
    # `WAKE_AMPS` in planner.py en het scenario `easee-fasekeuze`.
    controle("wekken: op 16 A gewekt en daarna terug naar 6 A",
             any(r.regel.endswith("+wake") and r.amps == 16 for r in vl.regels)
             and any(r.regel == "surplus" and r.amps == 6 for r in vl.regels), "")

if (vl := v("klantwoning-oven")):
    klant_basis(vl, "oven")
    # De oven gaat om 12:30 aan; de coach houdt de beurt eerst `STOP_ROUNDS`
    # ronden op de ondergrens vast (tien sinds 05-09-2026, de eigen "wekken doe
    # maar per 10 min") en de auto volgt met een minuut. Daarna niets meer.
    # Het uur van 12:00 ligt onder het gemiddelde van de dag, dus sinds
    # 05-09-2026 mag hij daar gewoon van het net; de oven maakt dat niet anders.
    controle("oven: tijdens de oven van het net alleen in een uur onder het gemiddelde",
             net_onder_gemiddelde(vl, [r for r in regels_in(vl, "12:42", "13:00")
                                       if r.tijd.date() == KLANT_ZATERDAG]),
             f"{vl.net_kwh_tussen('12:42', '13:00'):.2f} kWh")
    # Sinds v0.102.2 in de geschiedenis en op de kaart, niet op de telefoon:
    # dat de lastbewaker het tempo bepaalt is uitleg, niets om op te lossen.
    bewaker = [m for m in vl.geschiedenis if "lastbewaker" in (m.get("message") or "")]
    controle("oven: de Equalizer wordt gemeld, niet bevochten",
             bool(bewaker) and len(vl.opdrachten) <= 60, f"{len(vl.opdrachten)} opdrachten, {len(bewaker)} keer gemeld")
    controle("oven: en dat is een gewone melding in de geschiedenis, niet een kritieke op de telefoon",
             all(m.get("kind") == "melding" for m in bewaker) and not meldingen(vl, "lastbewaker"),
             f"{[m.get('kind') for m in bewaker]} {meldingen(vl, 'lastbewaker')}")

if (vl := v("klantwoning-p1-weg")):
    klant_basis(vl, "p1 weg")
    controle("p1 weg: melding over de netmeting", bool(meldingen(vl, "netmeting")), "")
    controle("p1 weg: en daarna gewoon verder",
             any(r.paal_w > 0 and r.regel.split("+")[0] in ("surplus", "cheap-hour")
                 for r in regels_in(vl, "11:15", "12:00")), "")

if (vl := v("klantwoning-prijzen-laat")):
    klant_basis(vl, "prijzen laat")
    controle("prijzen laat: tot 15:30 alleen zon en uren onder het gemiddelde",
             all(r.paal_amps <= 6.01 or onder_gemiddelde(vl, r) for r in vl.regels
                 if r.tijd.date() == KLANT_ZATERDAG and r.tijd < virtueel.dt.datetime(2026, 9, 5, 15, 30)), "")
    controle("prijzen laat: daarna vol tot de avondpiek",
             any(r.paal_amps >= 15 for r in regels_in(vl, "15:30", "17:00")), "")
    # Het laatste uur, zondag 04:00 tot 05:00, moet op een rustig tempo en niet
    # met een opdracht per minuut. Gezien op 04-09-2026: 33 opdrachten in dat
    # uur, 14 en 15 A om en om, omdat de auto een minuut achterloopt op de
    # limiet en het tempo elke ronde opnieuw uit de meting werd uitgerekend.
    laatste_uur = [o for o in vl.opdrachten if o[0] >= virtueel.dt.datetime(2026, 9, 6, 4, 0)]
    controle("prijzen laat: geen opdracht per minuut in het laatste uur",
             len(laatste_uur) <= 8, f"{len(laatste_uur)} opdrachten na 04:00")

if (vl := v("klantwoning-geen-accustand-antwoord")) and (basis := v("klantwoning")):
    # De bewoner geeft de stand door in de melding (v0.232.0); de vraag gaat dan van elke telefoon weg (v0.259.0).
    print(f"  klantwoning-geen-accustand-antwoord: € {vl.kosten:.2f} tegen € {basis.kosten:.2f} met een accustand")
    controle("geen accustand, antwoord in de melding: dezelfde beurt als met een accustand, zonder vangnet",
             abs(vl.kosten - basis.kosten) < 0.10 and gehaald(vl) and not meldingen(vl, "nog steeds niet doorgegeven"),
             f"{vl.kosten:.2f} {basis.kosten:.2f}")
    controle("en de vraag gaat van de telefoons weg", len(meldingen(vl, "clear_notification")) == 1,
             f"{[m[:40] for _t, m in vl.meldingen]}")
if (vl := v("klantwoning-geen-accustand")):
    controle("geen accustand: vraagt erom", bool(meldingen(vl, "weet niet hoe vol")), "")
    controle("geen accustand: en laadt op tijd toch vol via het vangnet", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")

# Onverwachte herstarten van Home Assistant. De coach begint elke keer met een
# leeg geheugen en dezelfde opslag, en de laadbeurt hoort daar niets van te
# merken: geen dubbele meldingen, geen andere beslissing, op tijd vol.
if (vl := v("klantwoning-herstart")) and (basis := v("klantwoning")):
    klant_basis(vl, "herstart")
    controle("herstart: dezelfde laadbeurt als zonder herstarts",
             abs(vl.kosten - basis.kosten) < 0.10 and abs(vl.geladen_kwh - basis.geladen_kwh) < 0.5,
             f"kosten {vl.kosten:.2f} tegen {basis.kosten:.2f}, {vl.geladen_kwh:.1f} tegen {basis.geladen_kwh:.1f} kWh")
    na_10_30 = regels_in(vl, "10:30", "10:34")
    controle("herstart tijdens het laden: binnen drie minuten weer aan het laden",
             any(r.paal_w > 0 and r.amps >= 6 for r in na_10_30 if r.tijd.date() == KLANT_ZATERDAG),
             f"{[(r.tijd.strftime('%H:%M'), r.regel, r.amps) for r in na_10_30]}")
    na_13_05 = regels_in(vl, "13:05", "13:08")
    controle("herstart net na de prijzen: meteen weer op de goedkope middag",
             any(r.regel == "cheap-hour" and r.amps >= 15 for r in na_13_05 if r.tijd.date() == KLANT_ZATERDAG),
             f"{[(r.tijd.strftime('%H:%M'), r.regel, r.amps) for r in na_13_05]}")
    controle("herstart: geen enkele valse melding",
             not meldingen(vl, "niet lezen") and not meldingen(vl, "meldt al") and not meldingen(vl, "niets meer beslist"),
             f"{[m for _, m in vl.meldingen]}")
    # Tot v0.98.0 kende de coach na de herstart van 04:20 het begin van de beurt
    # niet meer en telde het verslag vanaf dat moment ("sinds ..."). Nu bewaart hij
    # de beurt en is het verslag hetzelfde als zonder herstarts; alleen de
    # verloren tijd mist per herstart wat er sinds de laatste opslag gebeurde,
    # hooguit vijf minuten.
    import re as _re_kh
    met_kh, zonder_kh = meldingen(vl, "is vol"), meldingen(basis, "is vol")
    # Sinds v0.101.0 staat bespaard in het verslag; een herstart mist hooguit vijf
    # minuten telling, dus dat bedrag mag net zo ver afwijken als de kosten.
    # Sinds v0.102.1 staat de verloren tijd niet meer in het verslag; de rest wel.
    kern_kh = lambda m: _re_kh.sub(r"Bespaard [^.]*\.", "Bespaard X.", m)
    bespaard_kh = lambda m: float((_re_kh.search(r"Bespaard € ([\d,]+)", m) or [0, "0"])[1].replace(",", "."))
    controle("herstart: het verslag gaat over de hele beurt, net als zonder herstarts",
             len(met_kh) == 1 and len(zonder_kh) == 1 and _re_kh.search(r"kWh, \d\d:\d\d tot \d\d:\d\d\.", met_kh[0])
             and kern_kh(met_kh[0]) == kern_kh(zonder_kh[0])
             and abs(bespaard_kh(met_kh[0]) - bespaard_kh(zonder_kh[0])) <= 0.10,
             f"{met_kh} tegen {zonder_kh}")

# Een sensor die wegvalt wordt na tien minuten gemeld, en als hij terug is ook.
# De eigenaar op 04-09-2026: "wat als een sensor ineens niet meer beschikbaar is. Dat
# moet wel gemeld worden." Ondertussen laadt de coach gewoon door op wat hij
# het laatst wist. De accustand van een auto krijgt een uur (22-09-2026: "bij
# ford zet dat maar op een uur polling").
for naam, sensor, wat, van, tot in (
    ("klantwoning-accustand-weg", "accustand van Ford", "cheap-hour", "13:30", "14:45"),
    ("klantwoning-status-weg", "status van Laadpaal", "cheap-hour", "11:00", "11:20"),
    ("klantwoning-zonsensor-weg", "zonnesensor", "cheap-hour", "10:03", "10:20"),
    ("klantwoning-equalizer-weg", "lastbewaker", "cheap-hour", "14:00", "14:30"),
):
    if not (vl := v(naam)):
        continue
    kort = naam[12:]
    klant_basis(vl, kort)
    stil = meldingen(vl, "meldt al 10 minuten niets") + meldingen(vl, "meldt al 60 minuten niets")
    controle(f"{kort}: na tien minuten (een uur voor een auto) één melding dat de sensor niets zegt",
             len(stil) == 1 and sensor in stil[0], f"{stil}")
    # Sinds 06-09-2026 gaat "doet het weer" alleen nog in de geschiedenis en
    # niet naar de telefoon: per beurt één verslag plus wat kritiek is.
    weer = meldingen(vl, "doet het weer")
    controle(f"{kort}: en niets op de telefoon als hij terug is", not weer, f"{weer}")
    tijdens = [r for r in regels_in(vl, van, tot) if r.tijd.date() == KLANT_ZATERDAG]
    controle(f"{kort}: ondertussen laadt hij gewoon door",
             tijdens and all(r.paal_w > 0 for r in tijdens[3:])
             and any(r.regel.split("+")[0] == wat for r in tijdens),
             f"{sorted({r.regel for r in tijdens})}, laagste {min((r.paal_w for r in tijdens), default=0):.0f} W")
    controle(f"{kort}: en is even goedkoop uit als zonder storing",
             (basis := v("klantwoning")) is not None and abs(vl.kosten - basis.kosten) < 0.10,
             f"{vl.kosten:.2f}")

# De accustand van een auto die niet aan de paal hangt (v0.211.0): de klok begint pas bij het inpluggen. Weg
# van 17:30 tot 20:15, de kabel erin om 19:01: één melding, rond 20:01, over een uur.
if (vl := v("klantwoning-accustand-weg-zonder-auto")):
    stil = [(t, m) for t, m in vl.meldingen if "ccustand" in m and "niets" in m]
    controle("accustand-weg-zonder-auto: geen melding zolang de auto niet aan de paal hangt, één een uur na het inpluggen",
             len(stil) == 1 and "60 minuten" in stil[0][1]
             and dt.time(20, 0) <= stil[0][0].time() <= dt.time(20, 5), f"{stil}")
    controle("accustand-weg-zonder-auto: en de auto is op tijd klaar",
             vl.klaar_op is not None and vl.klaar_op <= vl.klaar_tijd, f"klaar {vl.klaar_op}")

# De herinnering om de auto aan te sluiten (v0.212.0): om 21:00 één, en niets als hij er al aan hangt.
if (vl := v("vast-vergeten-aan-te-sluiten")):
    her = [(t, m) for t, m in vl.meldingen if "hangt niet aan de paal" in m]
    controle("vergeten-aan-te-sluiten: om 21:00 één herinnering met de accustand",
             len(her) == 1 and her[0][0].strftime("%H:%M") == "21:00" and her[0][1] == "Bus staat op 30% en hangt niet aan de paal.",
             f"{her}")
    controle("vergeten-aan-te-sluiten: en daarna gewoon op tijd vol",
             vl.klaar_op is not None and vl.klaar_op <= vl.klaar_tijd, f"klaar {vl.klaar_op}")
if (vl := v("vast-op-tijd-aangesloten")):
    controle("op-tijd-aangesloten: geen herinnering", not meldingen(vl, "hangt niet aan de paal"),
             f"{meldingen(vl, 'hangt niet aan de paal')}")

# Een paal die even geen opdrachten aanneemt (v0.163.3): zes minuten zegt niets, twaalf wel, één keer.
if (vl := v("vast-zonnig-paal-weg")):
    controle("vast-zonnig-paal-weg: de paal weigerde echt opdrachten", vl.paal_geweigerd > 0, f"{vl.paal_geweigerd}")
    controle("vast-zonnig-paal-weg: zes minuten is geen melding", not meldingen(vl, "niet bereikbaar"),
             f"{meldingen(vl, 'niet bereikbaar')}")
    controle("vast-zonnig-paal-weg: en is even goedkoop uit als zonder storing",
             (basis := v("vast-zonnig")) is not None and abs(vl.kosten - basis.kosten) < 0.10, f"{vl.kosten:.2f}")
if (vl := v("alfen-paal-weg")):
    weg = meldingen(vl, "niet bereikbaar")
    controle("alfen-paal-weg: de paal weigerde echt opdrachten", vl.paal_geweigerd > 0, f"{vl.paal_geweigerd}")
    controle("alfen-paal-weg: na tien minuten één melding", len(weg) == 1 and "10 minuten" in weg[0], f"{weg}")
    controle("alfen-paal-weg: en even goedkoop uit als zonder storing",
             (basis := v("alfen-dynamisch-zonnig")) is not None and abs(vl.kosten - basis.kosten) < 0.10
             and abs(vl.uit_zon_kwh + vl.uit_net_kwh - basis.uit_zon_kwh - basis.uit_net_kwh) < 0.2,
             f"{vl.kosten:.2f} {vl.uit_zon_kwh + vl.uit_net_kwh:.1f}")

# Een paal en een batterij op dezelfde kast (v0.164.0): de kast blijft heel, de batterij laadt in de
# goedkope uren die de paal overlaat, en het plan belooft niet wat er niet past.
if (vl := v("groep-paal-en-batterij")):
    controle("groep-paal-en-batterij: de kast komt niet boven 16 A", vl.groep_max_a <= 16.0 + 0.5 and vl.paal_herstarts == 0,
             f"{vl.groep_max_a:.1f} A, {vl.paal_herstarts} herstarts")
    los = v("groep-paal-en-batterij-los")
    controle("groep-paal-en-batterij: de auto is even vol als met de batterij buiten de kast",
             los is not None and vl.klaar_op is not None and vl.klaar_op <= vl.klaar_tijd,
             f"klaar {vl.klaar_op}")
    print(f"  groep-paal-en-batterij: kast hoogstens {vl.groep_max_a:.1f} A")
if (vl := v("groep-paal-en-batterij-zonder-meter")):
    print(f"  groep-paal-en-batterij-zonder-meter: kast hoogstens {vl.groep_max_a:.1f} A")
    controle("groep-paal-en-batterij-zonder-meter: ook zonder meter komt de kast niet boven 16 A",
             vl.groep_max_a <= 16.0 + 0.5 and vl.paal_herstarts == 0, f"{vl.groep_max_a:.1f} A, {vl.paal_herstarts} herstarts")
    controle("groep-paal-en-batterij-zonder-meter: en de auto is op tijd vol",
             vl.klaar_op is not None and vl.klaar_op <= vl.klaar_tijd, f"klaar {vl.klaar_op}")

if (vl := v("klantwoning-prijssensor-weg-om-13")):
    klant_basis(vl, "prijssensor weg om 13")
    controle("prijssensor weg: gemeld na tien minuten, om 13:00",
             any(t.strftime("%H:%M") == "13:00" and "prijssensor" in m for t, m in vl.meldingen),
             f"{[(t.strftime('%H:%M'), m[:40]) for t, m in vl.meldingen]}")
    controle("prijssensor weg: zonder prijzen niets van het net",
             not laadt_tussen(vl, "12:54", "13:39"), "laadde zonder prijzen")
    na = [r for r in regels_in(vl, "13:40", "13:43") if r.tijd.date() == KLANT_ZATERDAG]
    controle("prijssensor weg: zodra hij terug is, meteen de prijzen van zondag en vol",
             any(r.regel == "cheap-hour" and r.amps >= 15 for r in na),
             f"{[(r.tijd.strftime('%H:%M'), r.regel, r.amps) for r in na]}")
    controle("prijssensor weg: en niets op de telefoon als hij het weer doet",
             not any("prijssensor doet het weer" in m for _, m in vl.meldingen), "")

# --- storingen ---------------------------------------------------------------

print("=== storingen ===")
if (vl := v("p1-valt-weg")):
    controle("P1 drie minuten weg: laadt gewoon door", vl.wissels() <= 2, f"{vl.wissels()} wissels")
    controle("P1 drie minuten weg: geen melding", not meldingen(vl, "netmeting"), "")

if (vl := v("p1-lang-weg")):
    # De laatste meting was om 11:59. Met rondes van precies een minuut kwam de melding om 12:05 ("6 minuten");
    # een ronde loopt een fractie uit (`UITLOOP_S`), en dan komt hij om 12:04:00,6 ("5 minuten"). Allebei juist.
    p1_m = [(t, m) for t, m in vl.meldingen if "netmeting" in m]
    controle("P1 lang weg: zegt het, met de juiste duur",
             len(p1_m) >= 1 and f"{int((p1_m[0][0] - p1_m[0][0].replace(hour=11, minute=59, second=0, microsecond=0)).total_seconds() // 60)} minuten" in p1_m[0][1],
             f"{[(t.strftime('%H:%M:%S'), m) for t, m in p1_m]}")
    controle("P1 lang weg: gaat verder zodra de meter terug is", laadt_tussen(vl, "12:25", "13:30"), "")
    controle("P1 lang weg: op tijd vol", gehaald(vl), "")

if (vl := v("teller-per-uur")):
    controle("teller per uur: op tijd vol", gehaald(vl), "")
    controle("teller per uur: het verslag noemt de echte hoeveelheid",
             any("\n15," in m for m in meldingen(vl, "is vol")), f"{[m for _, m in vl.meldingen]}")


# --- de boiler ---------------------------------------------------------------
#
# De eigenaar op 19-09-2026: een boiler op een smart plug, zelflerend, klaar om 07:00.
# Wat de bewoner ervan merkt is dit: er is warm water als hij onder de douche
# stapt, en het is op de goedkoopste uren verwarmd.

print("=== de boiler ===")

if (vl := v("boiler-leert")):
    geleerd = vl.boiler_geleerd
    print(f"  boiler-leert: {vl.boiler_kwh:.2f} kWh, geleerd {geleerd}")
    controle("boiler leert: na één nacht weet hij wat het element trekt",
             geleerd.get("heat_w") is not None and abs(float(geleerd["heat_w"]) - 2000) < 100,
             f"{geleerd}")
    controle("boiler leert: en hoeveel er in een volle beurt ging",
             (geleerd.get("vol_kwh") or 0) > 0.5, f"{geleerd}")
    controle("boiler leert: geen valse melding over de stekker",
             not any("geen stroom" in m for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")
    controle("boiler leert: en er is warm water om 07:00",
             (vl.boiler_bij_klaar or 0) > 2.0, f"{vl.boiler_bij_klaar}")

if (vl := v("boiler-nacht")):
    aan = [t for t, a in vl.boiler_schakels if a]
    lang = [(t, e) for t, e in zip(aan, [e for e, a in vl.boiler_schakels if not a])
            if (e - t).total_seconds() > 900]
    print(f"  boiler-nacht: {vl.boiler_kwh:.2f} kWh €{vl.boiler_betaald:.2f}, "
          f"aan om {[t.strftime('%H:%M') for t in aan]}, vat {vl.boiler_bij_klaar:.1f} kWh om 07:00")
    controle("boiler nacht: er is warm water om 07:00", (vl.boiler_bij_klaar or 0) > 4.0,
             f"{vl.boiler_bij_klaar}")
    controle("boiler nacht: het vat raakt onderweg niet leeg", (vl.boiler_laagste or 0) > 0.5,
             f"{vl.boiler_laagste}")
    controle("boiler nacht: hij verwarmt in de goedkope nacht en niet in de avondpiek",
             lang and all(t.hour < 6 or t.hour >= 23 for t, _ in lang),
             f"{[(t.strftime('%H:%M'), e.strftime('%H:%M')) for t, e in lang]}")
    controle("boiler nacht: niet in de avondpiek van het net",
             not any(18 <= t.hour < 20 for t, _ in lang),
             f"{[t.strftime('%H:%M') for t, _ in lang]}")
    controle("boiler nacht: hij schakelt een handvol keren, niet honderd",
             len(vl.boiler_schakels) <= 20, f"{len(vl.boiler_schakels)} schakelingen")
    beurt = next((b for b in vl.beurten if b.get("device") == "boiler"), None)
    controle("boiler nacht: de beurt staat onder Bespaard, met wat het wachten opleverde",
             beurt is not None and beurt.get("kind") == "boiler" and (beurt.get("saved") or 0) > 0,
             f"{beurt}")

if (vl := v("boiler-zon")):
    print(f"  boiler-zon: {vl.boiler_kwh:.2f} kWh waarvan {vl.boiler_zon_kwh:.2f} uit eigen zon")
    controle("boiler zon: het grootste deel komt uit eigen zon",
             vl.boiler_zon_kwh >= 0.4 * vl.boiler_kwh,
             f"{vl.boiler_zon_kwh:.2f} van {vl.boiler_kwh:.2f}")
    controle("boiler zon: hij verwarmt overdag en niet 's nachts",
             all(8 <= t.hour < 20 for t, a in vl.boiler_schakels if a),
             f"{[t.strftime('%H:%M') for t, a in vl.boiler_schakels if a]}")

if (vl := v("boiler-stekker-stuk")):
    print(f"  boiler-stekker-stuk: {len(vl.boiler_schakels)} schakelingen, "
          f"meldingen {[m[:40] for _, m in vl.meldingen]}")
    controle("stekker stuk: na een etmaal zonder één watt zegt hij het",
             any("geen stroom" in m for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")
    controle("stekker stuk: en hij zegt het één keer",
             sum("geen stroom" in m for _, m in vl.meldingen) == 1,
             f"{[m for _, m in vl.meldingen]}")
    controle("stekker stuk: hij blijft niet eindeloos schakelen",
             len(vl.boiler_schakels) <= 20, f"{len(vl.boiler_schakels)} schakelingen")

if (vl := v("boiler-schema-uit")):
    uit_b = [t for t, a in vl.boiler_schakels if not a]
    print(f"  boiler-schema-uit: {vl.boiler_kwh:.2f} kWh, {len(vl.boiler_schakels)} schakelingen, "
          f"geleerd {vl.boiler_geleerd.get('verbruik_kwh_h')} kWh/u over {vl.boiler_geleerd.get('verbruik_uren')} u, "
          f"laagste {vl.boiler_laagste:.1f} kWh")
    controle("boiler schema uit: twee dagen met een bad en een herstart, geen melding dat er geen stroom loopt",
             not any("geen stroom" in m for _, m in vl.meldingen), f"{[m for _, m in vl.meldingen]}")
    controle("boiler schema uit: de coach zet de stroom er nooit af",
             not uit_b, f"{[t.strftime('%d %H:%M') for t in uit_b]}")
    controle("boiler schema uit: eruit per uur opnieuw geleerd, van vol tot vol (0,05 tot 0,3 kWh)",
             0.05 < float(vl.boiler_geleerd.get("verbruik_kwh_h") or 0) < 0.3, f"{vl.boiler_geleerd}")
    controle("boiler schema uit: het vat raakt niet leeg", (vl.boiler_laagste or 0) > 3.0, f"{vl.boiler_laagste}")

# Een gebeurtenis na het einde gebeurt nooit; tot v0.270.0 stonden er zo zes herstarts in scenario's (v0.270.0).
try:
    draai(scenarios.vast_zonnig.kopie(naam="te-laat", duur_uren=2, gebeurtenissen=[("+1 02:00", "herstart", None)]))
    te_laat = "liep"
except ValueError as fout:
    te_laat = str(fout)
controle("een scenario met een gebeurtenis na het einde weigert", "na het einde" in te_laat, te_laat)
controle("en geen enkel scenario heeft er een", all(
    virtueel._moment_op(dt.datetime.fromisoformat(sc.begin), tijd)
    <= dt.datetime.fromisoformat(sc.begin) + dt.timedelta(hours=sc.duur_uren)
    for sc in scenarios.ALLE for tijd, _a, _g in sc.gebeurtenissen), "")

# Een prijs vanaf een datum (v0.272.0): de energiebelasting van 2027 bij een vast contract.
if (vl := v("vast-nieuwjaar")) and (vz := v("vast-nieuwjaar-zonder")):
    def _prijs_om(verloop, dag, tijd):
        return next((r.prijs for r in verloop.regels if r.tijd.day == dag and r.tijd.strftime("%H:%M") == tijd), None)
    na_kwh = sum(r.paal_w for r in vl.regels if r.tijd.year == 2027) * vl.stap_uur / 1000
    print(f"  vast-nieuwjaar: {_prijs_om(vl, 31, '23:59')} om 23:59, {_prijs_om(vl, 1, '00:00')} om 00:00, "
          f"{_prijs_om(vl, 1, '01:11')} na de herstart; €{vl.betaald:.3f} tegen €{vz.betaald:.3f} zonder, {na_kwh:.1f} kWh na middernacht")
    controle("vast nieuwjaar: om 23:59 0,24171, om 00:00 0,237366, en na de herstart van 01:10 ook",
             _prijs_om(vl, 31, "23:59") == 0.24171 and _prijs_om(vl, 1, "00:00") == 0.237366
             and _prijs_om(vl, 1, "01:11") == 0.237366 and _prijs_om(vz, 1, "01:11") == 0.24171, "")
    # Sinds v0.284.0 (`Tariff.later`) ziet hij de goedkopere uren al vóór middernacht en laadt hij alles daarna; de
    # nacht zonder de nieuwe prijs laadt vanaf 20:00, met iets andere verliezen. Dus per kWh tegen de prijs van zijn dag.
    voor_kwh = sum(r.paal_w for r in vl.regels if r.tijd.year == 2026) * vl.stap_uur / 1000
    controle("vast nieuwjaar: elke kWh tegen de prijs van zijn dag, en na middernacht laden is goedkoper",
             na_kwh > 5 and abs(vl.betaald - (voor_kwh * 0.24171 + na_kwh * 0.237366)) < 0.002 and vl.betaald < vz.betaald,
             f"{vl.betaald} {voor_kwh} {na_kwh} {vz.betaald}")
    controle("vast nieuwjaar: dezelfde laadbeurt, op tijd vol, en het verslag noemt wat het kostte",
             vl.wissels() == vz.wissels() and gehaald(vl) and any(f"€ {vl.betaald:.2f}".replace(".", ",") in m for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")

if (vl := v("auto-twee-tijden")):
    print(f"  auto-twee-tijden: accu {', '.join(f'{k[5:]} {w:.0f}%' for k, w in sorted(vl.soc_om.items()))}")
    controle("auto twee tijden: om 07:00 vol tot 80%", (vl.soc_om.get("2026-09-08 07:00") or 0) >= 79, f"{vl.soc_om}")
    controle("auto twee tijden: om 17:00 terug op 40% en om 19:00 weer op 80%, met een herstart om 17:30",
             (vl.soc_om.get("2026-09-08 19:00") or 0) >= 79, f"{vl.soc_om}")
    controle("auto twee tijden: een uur ervoor al klaar (eis 2), om 18:00",
             (vl.soc_om.get("2026-09-08 18:00") or 0) >= 79, f"{vl.soc_om}")
    controle("auto twee tijden: twee verslagen, en geen melding over een gemiste klaar-tijd",
             sum("geladen van" in m for _, m in vl.meldingen) == 2
             and not any("niet vol" in m or "niet gehaald" in m for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")

if (vl := v("auto-twee-tijden-vast")):
    laadt_piek = [r for r in vl.regels if r.amps and dt.time(18, 0) <= r.tijd.time() < dt.time(19, 0)
                  and r.tijd.date() == dt.date(2026, 9, 8)]
    print(f"  auto-twee-tijden-vast: accu {', '.join(f'{k[5:]} {w:.0f}%' for k, w in sorted(vl.soc_om.items()))}, "
          f"regels in de piek {sorted({r.regel for r in laadt_piek})}")
    controle("auto twee tijden vast: om 18:00 thuis op 40%, om 19:00 op 80%",
             (vl.soc_om.get("2026-09-08 19:00") or 0) >= 79, f"{vl.soc_om}")
    controle("auto twee tijden vast: in de avondpiek alleen de klaar-tijdregel (eis 4)",
             laadt_piek and all(r.regel.startswith("deadline") for r in laadt_piek),
             f"{sorted({r.regel for r in laadt_piek})}")

# Nu opwarmen en een keer per week helemaal heet (v0.276.0).
if (vn := v("boiler-nu-vol")):
    aan_n = [(t.replace(second=0, microsecond=0), a) for t, a in vn.boiler_schakels]
    print(f"  boiler-nu-vol: {vn.boiler_kwh:.2f} kWh, €{vn.boiler_betaald:.2f}, schakels "
          f"{[(t.strftime('%a %H:%M'), a) for t, a in aan_n]}")
    controle("boiler nu vol: om 15:00 meteen aan, op een duur uur", aan_n and aan_n[0] == (dt.datetime(2026, 9, 7, 15, 0), True),
             f"{aan_n[:2]}")
    uit_n = next((t for t, a in aan_n if not a), None)
    controle("boiler nu vol: door de herstart van 15:30 heen tot het vat vol is, dan uit",
             uit_n is not None and uit_n > dt.datetime(2026, 9, 7, 16, 0)
             and [r for t, r, _o in vn.boiler_regels if dt.datetime(2026, 9, 7, 15, 0) <= t < uit_n] == ["nu-opwarmen"],
             f"{uit_n} {[(t, r) for t, r, _o in vn.boiler_regels][:6]}")
    controle("boiler nu vol: daarna voor 07:00 alleen wat er weer uit ging, niet nog een heel vat",
             vn.boiler_kwh < 3.0 + 1.5, f"{vn.boiler_kwh}")
    controle("boiler nu vol: op 07:00 warm water", (vn.boiler_bij_klaar or 0) > 5.0, f"{vn.boiler_bij_klaar}")
# Met de hand aan is Nu opwarmen (v0.279.0, werkbon boiler-hand-aan).
if (vh := v("boiler-hand-aan")):
    schakel_h = [(t.replace(second=0, microsecond=0), a) for t, a in vh.boiler_schakels]
    regels_h = [(t.replace(second=0, microsecond=0), r) for t, r, _o in vh.boiler_regels]
    uit_h = next((t for t, a in schakel_h if not a), None)
    print(f"  boiler-hand-aan: {vh.boiler_kwh:.2f} kWh, €{vh.boiler_betaald:.2f}, de coach schakelde "
          f"{[(t.strftime('%a %H:%M'), a) for t, a in schakel_h]}, regels {[(t.strftime('%H:%M'), r) for t, r in regels_h][:6]}")
    controle("boiler hand aan: de coach zet hem niet uit, door de herstart van 17:45 heen tot het vat vol is",
             uit_h is not None and uit_h > dt.datetime(2026, 9, 7, 18, 0)
             and [r for t, r in regels_h if dt.datetime(2026, 9, 7, 17, 15) <= t < uit_h] == ["nu-opwarmen"],
             f"{uit_h} {regels_h[:6]}")
    controle("boiler hand aan: daarna voor 07:00 alleen wat er weer uit ging, niet nog een heel vat",
             vh.boiler_kwh < 3.0 + 1.5, f"{vh.boiler_kwh}")
    controle("boiler hand aan: op 07:00 warm water", (vh.boiler_bij_klaar or 0) > 5.0, f"{vh.boiler_bij_klaar}")
    controle("boiler hand aan: geen melding op de telefoon", not [m for _, m in vh.meldingen if "zelf" in m],
             f"{[m for _, m in vh.meldingen]}")
if (az := v("vaatwasser-accu-zomer")) and (au := v("vaatwasser-accu-zomer-uit")):
    # Werkbon accu-als-bron (v0.281.0): op een dag dat de accu toch vol raakt, draait de vaatwasser uit de accu.
    print(f"  vaatwasser accu: zomer {az.vw_gestart:%H:%M}-{az.vw_klaar:%H:%M}, uit {au.vw_gestart:%H:%M}-{au.vw_klaar:%H:%M}")
    controle("vaatwasser accu zomer: meteen uit de accu, niet wachten op het goedkoopste uur van het net",
             az.vw_gestart is not None and az.vw_gestart.hour == 22 and az.vw_klaar is not None, f"{az.vw_gestart}")
    controle("vaatwasser accu zomer: met Mag uit de accu uit het goedkoopste uur van het net, vóór 07:00",
             au.vw_gestart is not None and au.vw_gestart > az.vw_gestart and au.vw_klaar is not None
             and au.vw_klaar <= dt.datetime(2026, 9, 8, 7, 0), f"{au.vw_gestart} {au.vw_klaar}")
if (ul := v("vaatwasser-accu-uitloop")) and (hd := v("vaatwasser-accu-hard")):
    print(f"  vaatwasser uitloop: {ul.vw_gestart:%H:%M}-{ul.vw_klaar:%H:%M}, hard {hd.vw_gestart:%H:%M}-{hd.vw_klaar:%H:%M}")
    controle("vaatwasser uitloop: na de paal uit de accu, na 07:00 klaar maar vóór 10:00, door een herstart heen",
             ul.vw_gestart is not None and ul.vw_gestart >= dt.datetime(2026, 9, 8, 4, 30) and ul.vw_klaar is not None
             and dt.datetime(2026, 9, 8, 7, 0) < ul.vw_klaar <= dt.datetime(2026, 9, 8, 10, 0), f"{ul.vw_gestart} {ul.vw_klaar}")
    controle("vaatwasser hard: zonder uitloop vóór 07:00 klaar", hd.vw_klaar is not None
             and hd.vw_klaar <= dt.datetime(2026, 9, 8, 7, 0), f"{hd.vw_klaar}")
    controle("vaatwasser uitloop: de auto haalt zijn klaar-tijd net zo goed (eis 2)",
             ul.geladen_kwh >= hd.geladen_kwh - 0.5, f"{ul.geladen_kwh} {hd.geladen_kwh}")
    # Werkbon accu-als-bron stap 3 (v0.299.0): de vooruitblik zegt welk deel uit de accu komt, om 03:00 (de paal laadt
    # nog) en om 04:30, met dezelfde som als het plan.
    def _vw_blokken(vl):
        return [[b for a in d["apparaten"] if a["type"] == "vaatwasser" for b in a["blokken"]] for _t, d in vl.vooruit]
    def _vw_kwh(blokken, sleutel):
        return sum(float(b.get(sleutel) or 0) * (dt.datetime.fromisoformat(b["end"])
                                                  - dt.datetime.fromisoformat(b["start"])).total_seconds() / 3600
                   for b in blokken)
    vb_ul = _vw_blokken(ul)
    print(f"  vaatwasser uitloop, vooruitblik: {[(round(_vw_kwh(b, 'kw'), 2), round(_vw_kwh(b, 'accu_kw'), 2)) for b in vb_ul]}")
    controle("vaatwasser uitloop: de vooruitblik toont om 03:00 en 04:30 het hele programma uit de accu, na de paal",
             len(vb_ul) == 2 and all(b and _vw_kwh(b, "kw") > 0.5 and abs(_vw_kwh(b, "accu_kw") - _vw_kwh(b, "kw")) < 0.01
                                     and b[0]["start"] >= "2026-09-08T04:30" for b in vb_ul), f"{vb_ul}")
if au := v("vaatwasser-accu-zomer-uit"):
    vb_au = [[b for a in d["apparaten"] if a["type"] == "vaatwasser" for b in a["blokken"]] for _t, d in au.vooruit]
    controle("vaatwasser accu uit: de vooruitblik toont om 22:30 het plan van het net, niets uit de accu",
             len(vb_au) == 1 and vb_au[0] and all(b.get("accu_kw") == 0 for b in vb_au[0])
             and any((b.get("kw") or 0) > 0 for b in vb_au[0]), f"{vb_au}")
if fm := v("boiler-fase-meten"):
    # Werkbon fasetest-per-apparaat (v0.301.0): het element op L2; de coach ziet het aan en uit springen en stelt L2 voor.
    fasen_fm = [w["fase"] for w in fm.fase_gemeten.get("waarnemingen") or []]
    print(f"  boiler-fase-meten: {fasen_fm}, voorstel {fm.fase_gemeten.get('voorstel')}")
    controle("boiler fase meten: het voorstel L2, en geen waarneming die iets anders zegt, door een herstart heen",
             fm.fase_gemeten.get("voorstel") == "l2" and len(fasen_fm) >= 2 and set(fasen_fm) == {"l2"}, f"{fm.fase_gemeten}")
    regels_fm = [g.get("message") for g in fm.geschiedenis if "volgens de meting" in (g.get("message") or "")]
    controle("boiler fase meten: één regel in de geschiedenis, niet op de telefoon",
             regels_fm == ["Boiler hangt volgens de meting op L2. Overnemen kan bij Hangt op fase."]
             and not [m for _, m in fm.meldingen if "volgens de meting" in m], f"{regels_fm}")
# En nergens anders een voorstel: daar valt de boiler over de fasen zoals het huis, en zegt geen fase evenveel.
controle("fasetest: geen voorstel waar de boiler niet op één fase hangt",
         not [n for n, x in V.items() if n != "boiler-fase-meten" and x is not None and getattr(x, "fase_gemeten", {}).get("voorstel")],
         f"{[(n, x.fase_gemeten) for n, x in V.items() if n != 'boiler-fase-meten' and x is not None and x.fase_gemeten]}")
if vg := v("boiler-vol-gemist"):
    # Werkbon boiler-vol-gemist (v0.280.0): elke ochtend minstens een half vat, en het volle vat gezien.
    om_g = {k: round(w, 2) for k, w in sorted(vg.boiler_om.items())}
    regels_g = [r for _t, r, _o in vg.boiler_regels]
    print(f"  boiler-vol-gemist: {vg.boiler_kwh:.2f} kWh €{vg.boiler_betaald:.2f}, op de klaar-tijd {om_g}, "
          f"laagste {vg.boiler_laagste:.2f}, {regels_g.count('full')}x vol, {regels_g.count('vol-meten')}x vol-meten")
    controle("boiler vol gemist: elke ochtend op de klaar-tijd minstens een half vat (3,4 kWh)",
             len(om_g) >= 2 and all(w >= 3.4 for w in om_g.values()), f"{om_g}")
    controle("boiler vol gemist: het volle vat gezien, elke dag", regels_g.count("full") >= 2, f"{regels_g}")
    controle("boiler vol gemist: geen melding op de telefoon over de boiler",
             not [m for _, m in vg.meldingen if "oiler" in m], f"{[m for _, m in vg.meldingen]}")
if (vl := v("boiler-legionella")) and (vu := v("boiler-legionella-uit")):
    # De regels staan er alleen bij een wissel in; de schakelaar zegt hoe lang de beurt liep.
    leg = [t.replace(second=0, microsecond=0) for t, r, _o in vl.boiler_regels if r == "legionella"]
    schakel_l = [(t.replace(second=0, microsecond=0), a) for t, a in vl.boiler_schakels]
    leg_uit = next((t for t, a in schakel_l if not a and leg and t > leg[0]), None)
    print(f"  boiler-legionella: {vl.boiler_kwh:.2f} kWh €{vl.boiler_betaald:.2f}, beurt van {leg[0] if leg else None} "
          f"tot {leg_uit}; uit: {vu.boiler_kwh:.2f} kWh €{vu.boiler_betaald:.2f}")
    # Sinds v0.280.0 wint een proef die warmte vraagt van de som. In deze week vraagt het lauwe vat bij de eerste proef
    # warmte, en dan plant de coach een heel vat in de goedkoopste uren; een vol vat zonder temperatuursensor is ook
    # helemaal heet, dus een aparte beurt tegen legionella is niet meer nodig. Tot v0.280.0 zei hij "genoeg" en bleef het
    # vat lauw tot de beurt tegen legionella; die beurt zelf beproeft test_coach.py (proef 307, v0.276.0).
    vol_l = [t.replace(second=0, microsecond=0) for t, r, _o in vl.boiler_regels if r == "full"]
    na_proef = [r for t, r, _o in vl.boiler_regels if t > dt.datetime(2026, 9, 7, 20, 0)][:1]
    controle("boiler legionella: de proef vraagt warmte en wint van de som, geen 'genoeg'",
             na_proef and na_proef[0] != "genoeg", f"{na_proef}")
    controle("boiler legionella: een heel vat vóór de klaar-tijd, en dan is een aparte beurt niet nodig",
             vol_l and vol_l[0] < dt.datetime(2026, 9, 8, 6, 0) and not leg and (vl.boiler_bij_klaar or 0) > 5.0,
             f"{vol_l[:2]} {leg} {vl.boiler_bij_klaar}")
    controle("boiler legionella: met de beurt uit net zo goed een vol vat",
             abs(vl.boiler_kwh - vu.boiler_kwh) < 0.3 and (vu.boiler_bij_klaar or 0) > 5.0,
             f"{vl.boiler_kwh} {vu.boiler_kwh}")
    controle("boiler legionella: geen melding op de telefoon", not [m for _, m in vl.meldingen if "legionella" in m],
             f"{[m for _, m in vl.meldingen]}")

# De boiler: van het net alleen onder een eigen grens (v0.277.0).
if (vg := v("boiler-gasgrens")) and (vgn := v("boiler-gasgrens-nacht")) and (vbn := v("boiler-nacht")):
    print(f"  boiler-gasgrens: {vg.boiler_kwh:.2f} kWh €{vg.boiler_betaald:.2f}; -nacht {vgn.boiler_kwh:.2f} kWh "
          f"€{vgn.boiler_betaald:.2f} {[(t.strftime('%a %H:%M'), a) for t, a in vgn.boiler_schakels]}; "
          f"zonder grens €{vbn.boiler_betaald:.2f}")
    controle("boiler gasgrens: geen uur onder de grens, dus niets van het net, ook niet voor de klaar-tijd",
             vg.boiler_kwh < 0.01 and not vg.boiler_schakels, f"{vg.boiler_kwh} {vg.boiler_schakels}")
    controle("boiler gasgrens: de regel zegt het, en geen kritieke melding of melding over de stekker",
             {r for _, r, _o in vg.boiler_regels} == {"gasgrens"}
             and not [m for _, m in vg.meldingen if "boiler" in m.lower() or "stroom" in m.lower()],
             f"{[m for _, m in vg.meldingen]}")
    controle("boiler gasgrens nacht: alleen in uren onder € 0,24, en het vat is om 07:00 warm",
             vgn.boiler_kwh > 4.0 and all(dt.time(1, 0) <= t.time() < dt.time(4, 0) for t, a in vgn.boiler_schakels)
             and (vgn.boiler_bij_klaar or 0) > 5.0, f"{vgn.boiler_schakels}")
    controle("boiler gasgrens nacht: niet duurder dan zonder grens, en geen proef op een duur uur",
             vgn.boiler_betaald <= vbn.boiler_betaald + 0.005
             and sum(1 for _, a in vgn.boiler_schakels if a) < sum(1 for _, a in vbn.boiler_schakels if a),
             f"{vgn.boiler_betaald} {vbn.boiler_betaald}")

# v0.288.0: met de ronden op xx:59:53 telde het restje van een uur boven de grens als zon (in een klantwoning op
# 20-12-2026 elk uur een minuut aan). Tot nu 14 keer aan en 0,47 kWh van het net, nu niets.
# Werkbon boiler-vooruitblik-onder-grens (v0.295.0): om 14:00, met klaar om 17:30 en een grens, toont de vooruitblik
# de nacht onder de grens, voor de klaar-tijd van 09:00; ook na de herstart van 15:00. Bij de bouw: oud om 14:00 en 15:30
# niets, nu 00:00 tot 03:00 (7,2 kWh), precies wat hij om 18:00 zelf plant. De beurt zelf blijft gelijk.
if (vl := v("boiler-vooruitblik-grens")):
    def _vb(d):
        b = [x for x in d["apparaten"] if x["type"] == "boiler"]
        return b[0]["blokken"] if b else []
    vb = {f"{t:%H:%M}": _vb(d) for t, d in vl.vooruit}
    print(f"  boiler-vooruitblik-grens: {[(k, [(x['start'][11:16], x['wat']) for x in b]) for k, b in vb.items()]}; "
          f"boiler {vl.boiler_kwh:.2f} kWh €{vl.boiler_betaald:.2f}")

    def _nacht(b):
        return [x for x in b if "2026-09-08T00:00:00" <= x["start"] < "2026-09-08T09:00:00"]
    controle("boiler-vooruitblik-grens: om 14:00 staat de nacht erin, voor de klaar-tijd van 09:00",
             _nacht(vb.get("14:00", [])) and all("09:00" in x["wat"] for x in _nacht(vb["14:00"])), f"{vb.get('14:00')}")
    controle("boiler-vooruitblik-grens: ook na de herstart, en dezelfde uren als hij om 18:00 zelf plant",
             _nacht(vb.get("18:00", []))
             and [x["start"] for x in _nacht(vb.get("15:30", []))] == [x["start"] for x in _nacht(vb["18:00"])], f"{vb}")
    controle("boiler-vooruitblik-grens: alleen uren onder de grens",
             all(scenarios.NACHT_ONDER_GRENS[int(x["start"][11:13])] <= 0.16 for b in vb.values() for x in b), f"{vb}")
# Werkbonnen boiler-zon-na-tappen en boiler-zon-na-voorrang (v0.302.0). Bij de bouw, oud tegen nieuw:
# boiler-zon-na-douche: oud uit tot 13:25 en dan van het net, 2,32 kWh (0,97 zon) voor € 0,38; nu 2,12 kWh, alles zon.
# boiler-accu-voorrang: oud om 17:00 11:00 tot 13:00 op de zon van de batterij, 1,30 kWh, het vat leeg om 18:00; nu de nacht.
for _n in ("boiler-zon-na-douche", "boiler-zon-na-douche-salderen"):
    if (vd := v(_n)):
        aan_d = [t for t, a in vd.boiler_schakels if a]
        print(f"  {_n}: aan om {[f'{t:%H:%M}' for t in aan_d]}, {vd.boiler_kwh:.2f} kWh (zon {vd.boiler_zon_kwh:.2f}) "
              f"€{vd.boiler_betaald:.2f}, regels {[(f'{t:%H:%M}', r) for t, r, _o in vd.boiler_regels][:8]}")
        # Met een watermeter binnen een paar minuten; zonder weet de coach niets van de douche, en dan is het de
        # volgende poging, een half uur na het laatste volle vat (10:59).
        laatst_d = dt.time(11, 5) if _n == "boiler-zon-na-douche" else dt.time(11, 31)
        controle(f"{_n}: na de douche van 11:00 aan op de zon, niet pas na drie uur",
                 any(dt.time(11, 0) <= t.time() <= laatst_d for t in aan_d), f"{aan_d}")
        controle(f"{_n}: wat er na het douchen bij moest komt uit de zon", vd.boiler_zon_kwh >= 1.8
                 and vd.boiler_zon_kwh >= vd.boiler_kwh - 0.05 and vd.boiler_betaald < 0.01,
                 f"{vd.boiler_kwh} {vd.boiler_zon_kwh} {vd.boiler_betaald}")
        controle(f"{_n}: niet aan op de opklaring van een minuut om 14:00",
                 not any(dt.time(13, 59) <= t.time() <= dt.time(14, 5) for t in aan_d), f"{aan_d}")
        # Een poging komt pas een half uur na de vorige, en na het laatste volle vat.
        poging_d = sorted({t for t, r, _o in vd.boiler_regels if r == "zon-poging" and any(abs((t - a).total_seconds()) < 5
                                                                                           for a in aan_d)})
        vol_d = [t for t, r, _o in vd.boiler_regels if r == "full"]
        controle(f"{_n}: een poging op een vol vat hooguit eens per half uur, en niet vlak na een vol vat",
                 all((b - a) >= dt.timedelta(minutes=29) for a, b in zip(poging_d, poging_d[1:]))
                 and not [p for p in poging_d if any(dt.timedelta(0) <= p - f < dt.timedelta(minutes=29) for f in vol_d)],
                 f"{[f'{t:%H:%M}' for t in poging_d]} vol {[f'{t:%H:%M}' for t in vol_d]}")
        controle(f"{_n}: geen kritieke melding", not [g for g in vd.geschiedenis if g.get("kind") == "kritiek"],
                 f"{vd.meldingen}")
if (vd := v("boiler-zon-na-douche")):
    controle("boiler-zon-na-douche: met de watermeter beëindigt de douche de wachttijd (om 11:00 de regel zon, geen poging)",
             any(f"{t:%H:%M}" == "11:00" and r == "zon" for t, r, _o in vd.boiler_regels), f"{vd.boiler_regels}")
    controle("boiler-zon-na-douche: de herstart om 11:40 midden in de beurt breekt hem niet af",
             not any(dt.time(11, 39) <= t.time() <= dt.time(11, 45) and not a for t, a in vd.boiler_schakels),
             f"{vd.boiler_schakels}")
if (va := v("boiler-accu-voorrang")):
    def _blok_a(d):
        b = [x for x in d["apparaten"] if x["type"] == "boiler"]
        return [x["start"][11:16] for x in (b[0]["blokken"] if b else []) if x["start"].startswith("2026-09-08")]
    vb_a = {f"{t:%H:%M}": _blok_a(d) for t, d in va.vooruit}
    print(f"  boiler-accu-voorrang: vooruitblik {vb_a}; {va.boiler_kwh:.2f} kWh €{va.boiler_betaald:.2f}, "
          f"vat om 18:00 {va.boiler_om}")
    controle("boiler-accu-voorrang: de vooruitblik van 17:00 zet de boiler niet op de zon die de batterij krijgt",
             vb_a.get("17:00") and not [u for u in vb_a["17:00"] if "09:00" <= u < "16:00"], f"{vb_a}")
    controle("boiler-accu-voorrang: hij warmt in de nacht onder de grens, ook met een herstart om 03:30",
             va.boiler_kwh >= 5.0 and all(t.hour < 7 for t, a in va.boiler_schakels if a and t.day == 8), f"{va.boiler_schakels}")
    controle("boiler-accu-voorrang: om 18:00 zit er warm water in", (va.boiler_om.get("2026-09-08 18:00") or 0) >= 2.0,
             f"{va.boiler_om}")
# Werkbon boiler-vermogen-zakt (v0.296.0): drie dagen wisselende zon met een element van 2400 W en een geleerd 1745,8 W.
# Bij de bouw: oud zakte het naar 1468,3 W, nu 2400,0 W (en € 0,36 tegen € 0,39 voor de boiler).
if (vl := v("boiler-zon-wolken")):
    w = float(vl.boiler_geleerd.get("heat_w") or 0)
    print(f"  boiler-zon-wolken: geleerd {w:.1f} W, {sum(1 for _, a in vl.boiler_schakels if a)}x aan, "
          f"{vl.boiler_kwh:.2f} kWh (zon {vl.boiler_zon_kwh:.2f}) €{vl.boiler_betaald:.2f}")
    controle("boiler-zon-wolken: het geleerde vermogen komt terug bij het element, ook met onderbroken beurten en een herstart",
             abs(w - 2400.0) <= 0.05 * 2400.0, f"{w}")
if (vr := v("boiler-gasgrens-restje")):
    print(f"  boiler-gasgrens-restje: {vr.boiler_kwh:.2f} kWh, {sum(1 for _, a in vr.boiler_schakels if a)}x aan, "
          f"regels {sorted({r for _, r, _o in vr.boiler_regels})}")
    controle("boiler gasgrens restje: ook met de ronden zeven seconden voor de minuut niets van het net",
             vr.boiler_kwh < 0.01 and not vr.boiler_schakels and {r for _, r, _o in vr.boiler_regels} == {"gasgrens"},
             f"{vr.boiler_kwh} {vr.boiler_schakels}")

# De accu mag de boiler helpen, of staat stil als de boiler van het net warmt (v0.278.0).
if (vs := v("boiler-accu-standby")) and (vh := v("boiler-accu-helpt")):
    def soc_om(vl, uur, minuut=0):
        moment = dt.datetime(2026, 9, 7, uur, minuut)
        return min(vl.bat_verloop, key=lambda r: abs((r[0] - moment).total_seconds()))[3]
    print(f"  boiler-accu-standby: accu 20:00 {soc_om(vs, 20):.1f}% 22:20 {soc_om(vs, 22, 20):.1f}% eind "
          f"{vs.bat_verloop[-1][3]:.1f}%; -helpt 20:00 {soc_om(vh, 20):.1f}% 22:20 {soc_om(vh, 22, 20):.1f}% eind "
          f"{vh.bat_verloop[-1][3]:.1f}%")
    controle("boiler accu standby: tijdens de avondbeurt van het net geeft de batterij (vrijwel) niets af, ook na de herstart van 20:30",
             soc_om(vs, 20, 5) - soc_om(vs, 22, 20) < 1.0, f"{soc_om(vs, 20, 5)} {soc_om(vs, 22, 20)}")
    controle("boiler accu standby: de batterij zegt waarom", any("De batterij staat stil en bewaart haar stroom" in r
                                                                 for _, r in vs.bat_redenen), "")
    controle("boiler accu standby: het vat haalt zijn klaar-tijd", (vs.boiler_bij_klaar or 0) > 5.0, f"{vs.boiler_bij_klaar}")
    laagst_h = min(r[3] for r in vh.bat_verloop if r[0] < dt.datetime(2026, 9, 7, 22, 20))
    controle("boiler accu helpt: met het vinkje helpt hij tot zijn grens van 30% (niet al bij de marge van 35%), en niet verder",
             soc_om(vh, 22, 20) < soc_om(vs, 22, 20) - 10 and 29.0 <= laagst_h <= 32.0,
             f"{soc_om(vh, 22, 20)}")
    controle("boiler accu: zonder vinkje heeft de batterij 's ochtends meer over",
             vs.bat_verloop[-1][3] > vh.bat_verloop[-1][3] + 10, f"{vs.bat_verloop[-1][3]} {vh.bat_verloop[-1][3]}")
if (vz := v("boiler-accu-zomer")):
    print(f"  boiler-accu-zomer: boiler {vz.boiler_kwh:.2f} kWh €{vz.boiler_betaald:.2f}, {vz.bat_richtingen()} "
          f"richtingwissels, accu op 18:00 {min(vz.bat_verloop, key=lambda r: abs((r[0] - dt.datetime(2026, 9, 7, 18)).total_seconds()))[3]:.1f}%")
    # Sinds v0.302.0 gaat de boiler pas aan als het overschot twee minuten bleef (`_meter_vast`): in deze dag twee minuten
    # later, en dan zet de batterij drie keer eerst 0 W voor ze omdraait (21 werd 24). Van richting wisselt ze even vaak.
    controle("boiler accu zomer: met wolkjes hooguit 24 wissels in twaalf uur (zonder het vinkje 8)",
             vz.bat_wissels() <= 24, f"{vz.bat_wissels()}")
    controle("boiler accu zomer: en hooguit 18 keer van laden naar ontladen of terug", vz.bat_richtingen() <= 18,
             f"{vz.bat_richtingen()}")
    controle("boiler accu zomer: boven 50% helpt de batterij ook op de drempel, en zakt niet onder haar grens",
             any("helpt hij de boiler" in r for _, r in vz.bat_redenen) and min(r[3] for r in vz.bat_verloop) >= 49.0,
             f"{min(r[3] for r in vz.bat_verloop)}")

# Een beurt van het net afmaken zolang later niet echt goedkoper is (v0.307.0, afvinklijst 784e55). Tot dan ging de
# boiler in deze dag tussen 09:44 en 12:16 twaalf keer aan, om de paar minuten, op een restje verwachte zon.
if (va := v("boiler-vast-afmaken")):
    aan_va = [t for t, a in va.boiler_schakels if a and dt.time(9, 30) <= t.time() <= dt.time(12, 30)]
    print(f"  boiler-vast-afmaken: {len(aan_va)}x aan tussen 09:30 en 12:30, {sum(1 for _, a in va.boiler_schakels if a)}x in "
          f"totaal, {va.boiler_kwh:.2f} kWh waarvan zon {va.boiler_zon_kwh:.2f}, van het net €{va.boiler_betaald:.3f}, "
          f"vat op 18:00 {va.boiler_bij_klaar:.1f} kWh")
    controle("boiler vast afmaken: tussen 09:30 en 12:30 één keer aan, over de herstart van 10:30 heen", len(aan_va) == 1,
             f"{[t.strftime('%H:%M') for t in aan_va]}")
    controle("boiler vast afmaken: geen wait-for-cheap meer midden in een beurt van het net",
             not any(r == "wait-for-cheap" and dt.time(9, 45) <= t.time() <= dt.time(12, 0) for t, r, _o in va.boiler_regels),
             f"{[(t.strftime('%H:%M'), r) for t, r, _o in va.boiler_regels]}")
    controle("boiler vast afmaken: om 18:00 warm water", (va.boiler_bij_klaar or 0) > 5.0, f"{va.boiler_bij_klaar}")

# De boiler aan op zon vanaf een eigen drempel, met hysterese en naloop (v0.271.0).
zd = {naam: v(naam) for naam in ("boiler-zon-drempel-zonder", "boiler-zon-drempel-kaal", "boiler-zon-drempel",
                                  "boiler-zon-drempel-accu")}
for naam, vl in zd.items():
    if vl is None:
        continue
    aan_b = [t for t, a in vl.boiler_schakels if a]
    print(f"  {naam}: {len(aan_b)}x aan, {vl.boiler_kwh:.2f} kWh waarvan zon {vl.boiler_zon_kwh:.2f}, "
          f"van het net €{vl.boiler_betaald:.2f}, vat op 18:00 {vl.boiler_bij_klaar:.1f} kWh")
    controle(f"{naam}: om 18:00 warm water", (vl.boiler_bij_klaar or 0) > 5.0, f"{vl.boiler_bij_klaar}")
if (vz := zd["boiler-zon-drempel-zonder"]):
    controle("boiler zon zonder drempel: zoals het was, alleen als de zon het hele element draagt",
             not any(r in ("zon-drempel", "zon-naloop") for _, r, _o in vz.boiler_regels),
             f"{sorted({r for _, r, _o in vz.boiler_regels})}")
if (vk := zd["boiler-zon-drempel-kaal"]) and (vd := zd["boiler-zon-drempel"]):
    controle("boiler zon drempel: vanaf 1000 W aan, ook als de zon het element niet draagt",
             any(r == "zon-drempel" and o < 2000 for _, r, o in vd.boiler_regels), f"{vd.boiler_regels[:6]}")
    kaal_aan = sum(1 for _, a in vk.boiler_schakels if a)
    drempel_aan = sum(1 for _, a in vd.boiler_schakels if a)
    controle("boiler zon drempel: met hysterese en naloop minder vaak aan dan met alleen de drempel",
             drempel_aan < kaal_aan, f"{drempel_aan} tegen {kaal_aan}")
    naloop = [t for t, r, _o in vd.boiler_regels if r == "zon-naloop"]
    controle("boiler zon drempel: de naloop overbrugt een wolk", len(naloop) >= 3, f"{naloop}")
    # De herstart om 10:30 valt in de naloop van 10:28: die eindigt om 10:33, niet om 10:35 en niet om 10:30.
    uit_b = [t.strftime("%H:%M") for t, a in vd.boiler_schakels if not a]
    controle("boiler zon drempel: een herstart midden in de naloop maakt hem af, om 10:33",
             "10:33" in uit_b and "10:30" not in uit_b and "10:35" not in uit_b, f"{uit_b}")
    controle("boiler zon drempel: in de zinnen staat de drempel",
             any("boven je drempel van 1000 W" in str(b.get("reason")) for b in vd.besluiten if b.get("device") == "boiler")
             if hasattr(vd, "besluiten") else True, "")
if (va := zd["boiler-zon-drempel-accu"]) and (vaz := v("boiler-zon-drempel-accu-zonder")):
    print(f"  boiler-zon-drempel-accu: {va.bat_richtingen()} richtingwissels van de batterij, zonder drempel "
          f"{vaz.bat_richtingen()}")
    # Tot v0.278.0 dekte de batterij zonder drempel de boiler als huisverbruik: 10 wissels, en met de drempel 8. Sinds
    # v0.278.0 staat ze ook zonder drempel stil als de boiler van het net warmt, en dan zijn het er 4; de drempel zelf
    # bleef op 8. De vergelijking is daarom met het getal van v0.271.0.
    controle("boiler zon drempel met een batterij erboven: de batterij wisselt niet vaker van richting dan met v0.271.0 (8)",
             va.bat_richtingen() <= 8 and vaz.bat_richtingen() <= 10, f"{va.bat_richtingen()} tegen {vaz.bat_richtingen()}")
    houdt = [(t, r) for t, r in va.bat_redenen if "zondrempel" in r]
    controle("boiler zon drempel met een batterij erboven: op de drempel geeft de batterij niets af, en zegt dat",
             bool(houdt), f"{[r for _, r in va.bat_redenen][-5:]}")
if va:
    zon_b = [t for t, r, _o in va.boiler_regels if r in ("zon", "zon-drempel")]
    soc_op = lambda moment: min(va.bat_verloop, key=lambda r: abs((r[0] - moment).total_seconds()))[3]  # noqa: E731
    controle("boiler zon drempel met een batterij erboven: pas zon als de batterij vol is",
             zon_b and soc_op(zon_b[0]) >= 90, f"{zon_b[:1]} bij {soc_op(zon_b[0]) if zon_b else None}%")

if (vl := v("boiler-twee-tijden")):
    aan_b = [t for t, a in vl.boiler_schakels if a]
    print(f"  boiler-twee-tijden: vat {', '.join(f'{k} {w:.1f}' for k, w in vl.boiler_om.items())}, "
          f"aan om {[t.strftime('%d %H:%M') for t in aan_b]}")
    controle("boiler twee tijden: om 07:00 warm", (vl.boiler_om.get("2026-09-08 07:00") or 0) > 4.5, f"{vl.boiler_om}")
    controle("boiler twee tijden: en om 18:00 weer warm, na de douche van 07:30",
             (vl.boiler_om.get("2026-09-08 18:00") or 0) > 4.5, f"{vl.boiler_om}")
    controle("boiler twee tijden: tussen de douche en 18:00 verwarmt hij, met een herstart ertussen",
             any(dt.datetime(2026, 9, 8, 7, 30) <= t < dt.datetime(2026, 9, 8, 18, 0) for t in aan_b),
             f"{[t.strftime('%d %H:%M') for t in aan_b]}")
    controle("boiler twee tijden: geen melding over de stekker", not any("geen stroom" in m for _, m in vl.meldingen),
             f"{[m for _, m in vl.meldingen]}")
    # Beurten die de coach afbrak tellen mee voor de volgende meting van eruit per uur (v0.269.0,
    # `kwh_sinds_echt`): zonder een echte volle beurt is dat alles wat erin ging.
    echt_b = float(vl.boiler_geleerd.get("kwh_sinds_echt") or 0)
    controle("boiler twee tijden: wat de afgebroken beurten erin deden telt mee voor eruit per uur",
             (abs(echt_b - vl.boiler_kwh) < 0.1) if not vl.boiler_geleerd.get("vol_echt") else 0 <= echt_b <= vl.boiler_kwh + 0.01,
             f"{echt_b} van {vl.boiler_kwh:.2f} kWh, vol_echt {vl.boiler_geleerd.get('vol_echt')}")

# --- de airco (v0.119.0) -------------------------------------------------------
#
# De eigenaar op 14-10-2026: aan bij zon over of op een uur onder het gemiddelde van
# vandaag, wat de bewoner kiest (standaard zon, v0.119.1), zolang de kamer de
# temperatuur van de bewoner nog niet heeft; de coach zet die temperatuur en kiest
# verwarmen of koelen; zet de bewoner hem zelf aan of uit, dan blijft de coach er de
# rest van de dag vanaf. Wat de bewoner merkt: een koele kamer op eigen zon, en de
# coach die niet terugvecht en geen thermostaat speelt.

print("=== de airco ===")


def airco_klok(rij):
    return [(a.strftime("%H:%M"), b.strftime("%H:%M") if b else None, m) for a, b, m in rij]


for naam in ("airco-zon", "airco-plaatje"):
    if (vl := v(naam)):
        print(f"  {naam}: {vl.airco_kwh:.2f} kWh, zon {vl.airco_zon_kwh:.2f}, kamer {vl.airco_laagste:.1f} tot "
              f"{vl.airco_hoogste:.1f}, aan {airco_klok(vl.airco_aan)}")
        controle(f"{naam}: hij koelt, en alleen op eigen zon",
                 vl.airco_kwh > 1.0 and vl.airco_zon_kwh >= 0.95 * vl.airco_kwh, f"{vl.airco_zon_kwh:.2f} van {vl.airco_kwh:.2f}")
        controle(f"{naam}: overdag aan, nooit verwarmen",
                 vl.airco_aan and all(8 <= a.hour < 20 and m == "cool" for a, _, m in vl.airco_aan),
                 f"{airco_klok(vl.airco_aan)}")
        controle(f"{naam}: de kamer haalt de 23 graden van de bewoner, en niet lager",
                 abs((vl.airco_laagste or 0) - 23.0) < 0.05, f"{vl.airco_laagste}")
        # Aanzetten is sinds v0.205.0 de stand en dan de temperatuur: twee opdrachten.
        controle(f"{naam}: met de temperatuur van de bewoner, in een handvol opdrachten",
                 len([s for _, s, _ in vl.airco_opdrachten if s]) <= 6
                 and all(tp in (None, 23.0) for _, _, tp in vl.airco_opdrachten),
                 f"{vl.airco_opdrachten}")
        controle(f"{naam}: en als de zon op is gaat hij uit",
                 vl.airco_aan and vl.airco_aan[-1][1] is not None and vl.airco_aan[-1][1].hour < 20,
                 f"{airco_klok(vl.airco_aan)}")

if (vl := v("airco-bewoner")):
    print(f"  airco-bewoner: opdrachten {[(t.strftime('%H:%M'), s) for t, s, _ in vl.airco_opdrachten]}, "
          f"standen {[(t.strftime('%H:%M'), s) for t, s in vl.airco_standen]}")
    controle("airco bewoner: na 13:30 stuurt de coach hem die dag niet meer aan",
             not any(t.hour * 60 + t.minute >= 13 * 60 + 30 for t, _, _ in vl.airco_opdrachten),
             f"{vl.airco_opdrachten}")
    controle("airco bewoner: de kaart zegt dat de bewoner hem bedient",
             any(s == "bewoner" for _, s in vl.airco_standen), f"{vl.airco_standen}")

if (vl := v("airco-goedkoop")):
    prijzen = vl.scenario.prijzen
    dag = vl.airco_opdrachten[0][0].date() if vl.airco_opdrachten else None
    per_uur = {u: prijzen.all_in(dt.datetime.combine(dag, dt.time(u))) for u in range(24)} if dag else {}
    gemiddeld = sum(per_uur.values()) / 24 if per_uur else 0.0
    print(f"  airco-goedkoop: {vl.airco_kwh:.2f} kWh, €{vl.airco_betaald:.2f}, gemiddeld €{gemiddeld:.3f}, "
          f"aan {airco_klok(vl.airco_aan)}")
    controle("airco goedkoop: hij verwarmt, en koelt nooit",
             vl.airco_aan and all(m == "heat" for _, _, m in vl.airco_aan), f"{airco_klok(vl.airco_aan)}")
    aan = [(t, per_uur.get(t.hour)) for t, s, _ in vl.airco_opdrachten if s == "heat" and t.date() == dag]
    controle("airco goedkoop: hij gaat alleen aan op een uur onder het daggemiddelde",
             aan and all(p is not None and p < gemiddeld for _, p in aan),
             f"{[(t.strftime('%H:%M'), round(p, 3)) for t, p in aan]} tegen {gemiddeld:.3f}")
    uit = [(t, per_uur.get(t.hour)) for t, s, _ in vl.airco_opdrachten if s == "off" and t.date() == dag]
    controle("airco goedkoop: en uit op het eerste uur dat niet goedkoop is",
             uit and all(p is not None and p >= gemiddeld for _, p in uit),
             f"{[(t.strftime('%H:%M'), round(p, 3)) for t, p in uit]}")
    controle("airco goedkoop: niet in de avondpiek, want die is niet goedkoop",
             not any(17 <= a.hour < 21 for a, _, _ in vl.airco_aan), f"{airco_klok(vl.airco_aan)}")

for naam in ("airco-goedkoop", "airco-cozytouch"):
    if (vl := v(naam)):
        print(f"  {naam}: {vl.airco_kwh:.2f} kWh, kamer {vl.airco_laagste:.1f} tot {vl.airco_hoogste:.1f}, "
              f"opdrachten {[(t.strftime('%H:%M'), s, tp) for t, s, tp in vl.airco_opdrachten][:4]}")
        controle(f"{naam}: hij gaat echt aan en de kamer wordt warmer, ook als de stand alleen via set_hvac_mode gaat",
                 vl.airco_kwh > 0.5 and (vl.airco_hoogste or 0) >= 19.5, f"{vl.airco_kwh:.2f} kWh, {vl.airco_hoogste}")
        controle(f"{naam}: eerst de stand, dan de temperatuur",
                 vl.airco_opdrachten[:2] and vl.airco_opdrachten[0][1] == "heat" and vl.airco_opdrachten[1][2] == 20.0,
                 f"{vl.airco_opdrachten[:2]}")
        controle(f"{naam}: geen melding dat hij niet reageert",
                 not meldingen(vl, "reageert niet"), f"{meldingen(vl, 'reageert niet')}")

if (vl := v("airco-leren")):
    g = vl.airco_geleerd
    print(f"  airco-leren: {g}")
    controle("airco leren: het verlies binnen 10% van de nagebouwde kamer (0,12 per uur per graad)",
             g.get("k_n", 0) >= 5 and abs(float(g.get("k") or 0) - 0.12) <= 0.012, f"{g}")
    controle("airco leren: een graad verwarmen binnen 10% van de nagebouwde airco (2,5 graad per uur op 1,2 kW)",
             g.get("heat_n", 0) >= 5 and abs(float(g.get("heat") or 0) - 2.5 / 1.2) <= 0.1 * 2.5 / 1.2, f"{g}")
    controle("airco leren: niet koelen, want hij koelde niet", not g.get("cool_n"), f"{g}")

if (vl := v("airco-geen-zon")):
    print(f"  airco-geen-zon: {len(vl.airco_opdrachten)} opdrachten, kamer {vl.airco_laagste:.1f} tot "
          f"{vl.airco_hoogste:.1f}, standen {sorted({s for _, s in vl.airco_standen})}")
    controle("airco standaard op zon: zonder zon geen enkele opdracht, ook in een koude kamer",
             vl.airco_opdrachten == [] and vl.airco_kwh == 0.0, f"{vl.airco_opdrachten}")

print("=== de thuisbatterij ===")
# De eigenaar op 21-09-2026: "Laden, ontladen, blokkeren als de laadpaal laadt.
# Laden op goedkope tarieven. Laden op overschot zonne-energie." En over de
# regelaar: "Hoe zorgen we dat we niet gaan pendelen?"


def bat_moment(vl, tijd, dag=0):
    """Een tijdstip in dit scenario; met seconden erbij mag ook ("19:00:45")."""
    delen = tijd.split(":")
    moment = virtueel._moment_op(vl.regels[0].tijd, ":".join(delen[:2]))
    seconden = int(delen[2]) if len(delen) > 2 else 0
    return moment + virtueel.dt.timedelta(days=dag, seconds=seconden)


def bat_stand_om(vl, tijd, dag=0):
    doel = bat_moment(vl, tijd, dag)
    return next((r[4] for r in vl.bat_verloop if r[0] >= doel), None)


def bat_tussen(vl, van, tot, dag=0):
    a, b = bat_moment(vl, van, dag), bat_moment(vl, tot, dag)
    return [r for r in vl.bat_verloop if a <= r[0] < b]


# Geen handelen zonder terugleverprijs (v0.106.2). De eerste woning op 03-10-2026:
# de marktsensor is de all-in sensor, en de batterij stond de hele ochtend op
# "handelen, terugleveren brengt nu € 0,000 op" terwijl de zon naar het net ging.
# Met v0.106.1 hier 5,6 uur handelen, 9,7% om 12:00 en 41% om 22:00.
if (vz := v("batterij-zonder-terugleverprijs")):
    s09, s12, s22 = vz.bat_soc_op("09:00"), vz.bat_soc_op("12:00"), vz.bat_soc_op("22:00")
    print(f"  zonder terugleverprijs: {s09:.0f}% om 09:00, {s12:.0f}% om 12:00, {s22:.0f}% om 22:00, "
          f"{vz.bat_minuten('handelen'):.0f} min handelen")
    controle("zonder terugleverprijs: nooit handelen", vz.bat_minuten("handelen") == 0,
             f"{vz.bat_minuten('handelen'):.0f} min")
    controle("zonder terugleverprijs: de ochtendzon gaat in de batterij", s12 >= s09 + 40, f"{s09:.0f} -> {s12:.0f}")
    controle("zonder terugleverprijs: 's avonds zit er meer in dan met handelen voor niets (41%)", s22 >= 60,
             f"{s22:.0f}%")


for naam, vl in V.items():
    if vl.scenario.batterij is None:
        continue
    bat = vl.scenario.batterij
    print(f"  {naam}: {len(vl.bat_opdrachten)} opdrachten, {vl.bat_wissels()} wissels, "
          f"net {vl.bat_afname_kwh:.1f} kWh erin en {vl.bat_levering_kwh:.1f} eruit, "
          f"kosten {vl.bat_kosten_met:.2f} tegen {vl.bat_kosten_zonder:.2f} zonder")
    uren = max(1.0, len(vl.bat_verloop) * vl.stap_uur)
    # Doet de batterij zelf nul op de meter (v0.97.0), dan zet de coach hem pas
    # in de externe stand als hij het moet overnemen; zie hieronder.
    # Een Growatt heeft geen modus: die stuurt de coach met een laadschema (v0.150.0).
    if not bat.zelf_nul and not bat.growatt:
        controle(f"{naam}: de coach zette de batterij in de modus voor externe sturing",
                 bool(vl.bat_modi) and vl.bat_modi[0][1] == "third_party_control", f"{vl.bat_modi}")
    # Het antwoord op "hoe zorgen we dat we niet gaan pendelen": in de eerste
    # woning stuurde de oude regelaar 1.700 keer per dag bij en wisselde de
    # batterij 233 keer van toestand.
    # Een last die elke twintig seconden klappert vraagt per puls een opdracht
    # en een terug; dat scenario meet zijn eigen grens hieronder.
    # En een auto die de hele dag meeloopt met de zon: de paal schuift elke paar
    # minuten een ampère, en de batterij op nul op de meter volgt elke stap. In
    # `voorrang-auto-eerst` 171 opdrachten in veertien uur, met en zonder de
    # voorrang bij zon precies evenveel (gemeten 23-09-2026): dat is volgen en
    # geen pendelen, want het zijn er zes richtingwissels.
    grens_per_uur = 15 if naam.startswith("voorrang-") else 10
    # `batterij-kwartier-voorloper` is er voor het vasthouden (zie daar). Hij begint
    # midden in de nacht op 47% en eindigt om 10:30 met 41% die pas later iets
    # oplevert, dus een dag sluit niet. En hij laadt rustig verdeeld met een
    # accustand in hele procenten: het vermogen loopt elke minuut op tot de stand
    # tikt, 03:00-05:30 zo'n 50 opdrachten per uur en 20 keer aan en uit, met
    # v0.108.0 precies zo (171 opdrachten). Dat staat open.
    nalopen = naam == "batterij-kwartier-voorloper"
    # `boiler-accu-zomer` (v0.278.0): met wolkjes om de vier minuten, een drempel van 1000 W en helpen boven 50% helpt
    # hij op de drempel en laadt hij bij zon weer op: 21 richtingwissels en 10,8 opdrachten per uur in twaalf uur (zonder
    # het vinkje 8). Dat is volgen van de wolken, zoals bij `boiler-zon-drempel-accu`; de scenario's meten het zelf.
    # `boiler-vast-afmaken` (v0.307.0) is dezelfde dag met de batterij op 18%: 17 wissels, met de code van v0.306.0 49.
    wolkjes = naam.startswith("boiler-zon-drempel-accu") or naam in ("boiler-accu-zomer", "boiler-vast-afmaken")
    if naam != "batterij-klapperlast" and not nalopen and not wolkjes:
        controle(f"{naam}: hooguit {grens_per_uur} opdrachten per uur",
                 len(vl.bat_opdrachten) / uren <= grens_per_uur, f"{len(vl.bat_opdrachten) / uren:.1f} per uur")
    # Zes mag altijd: ontladen, laden bij een negatieve prijs, vol, en weer
    # ontladen is er al drie, en dat is geen pendelen.
    # Bij de voorrang telt alleen de richting, niet aan en uit. Daar schuift de paal elke tien minuten een ampère
    # bij, en zakt de wens van de batterij soms net onder `STOP_W`: dan staat hij stil tot er weer `BEGIN_W` over
    # is. Met rondes van precies 60 s viel dat zo dat het nooit gebeurde; met rondes die een fractie uitlopen,
    # zoals in Home Assistant (v0.235.0), 16 keer aan en uit tussen 09:05 en 10:40, bij evenveel opdrachten.
    # `batterij-volle-beurt-vast` liet tot v0.263.0 op de heldere woensdag om 08:30 elke minuut een wissel zien tussen nul
    # op de meter en ontladen: zon opladen gold als een lopende beurt van het net (`_laadt_van_net` in batterij.py).
    # Met wolkjes om de vier minuten (v0.271.0) volgt een batterij die nul op de meter doet de wolken; daar meet
    # `boiler-zon-drempel-accu` zelf of de drempel het niet erger maakt.
    if not nalopen and not wolkjes:
        wissels_b = vl.bat_richtingen() if naam.startswith("voorrang-") else vl.bat_wissels()
        controle(f"{naam}: hooguit een richtingwissel per twee uur",
                 wissels_b <= max(6, uren / 2), f"{wissels_b} in {uren:.0f} uur")
    # De laadgrens mag hoger staan als de coach hem voor de volle beurt schreef.
    hoogste = max([bat.soc_max] + [g for _, g in vl.bat_grenzen])
    # Een batterij die zelf doorlaadt tot 100% (`laatste_zelf`, v0.297.0) gaat over zijn eigen laadgrens heen: dat is de
    # batterij, niet de coach.
    if bat.laatste_zelf and naam.startswith("batterij-laadt-zelf-door"):
        hoogste = 100.0
    # Een batterij die zelf iets gebruikt dat in geen sensor staat (`eigen_w`, v0.255.0) zakt stil onder zijn vloer; dat
    # is wat die scenario's laten zien. De coach ziet het niet, dus ook het kasboek, de vergelijking zonder batterij en
    # de optimizer rekenen zonder die 130 W (in 30 uur 3,9 kWh, met de coach van v0.254.0 net zo duur: € 7,08).
    eigen = bool(bat.eigen_w)
    controle(f"{naam}: de accustand blijft tussen zijn eigen grenzen",
             all((eigen or bat.soc_min - 0.5 <= r[3]) and r[3] <= hoogste + 0.5 for r in vl.bat_verloop),
             f"{min(r[3] for r in vl.bat_verloop):.1f} tot {max(r[3] for r in vl.bat_verloop):.1f}%")
    # De wekelijkse volle beurt is de uitzondering: die is er voor de cellen en
    # niet voor de rekening, en kost dus geld.
    # De zon die de verwachting niet zag (v0.194.0): zonder gemeten dagen, of met een reeks die te hoog zat, laadt
    # hij 's nachts van het net voor een zon die toch komt, en dan maakt de batterij de dag duurder (€ 1,59 tegen
    # € 1,45). Dat is precies wat die twee scenario's laten zien; met de gemeten dagen wordt het € 1,34.
    # En een zonvoorspeller die na een herstart niet terugkomt (v0.217.0): dan de schatting uit een donkere week.
    # Sinds v0.274.0 rekent hij na een herstart met de laatste kromme van de voorspeller (`_zon_laatste`), en zijn
    # `opstart-growatt-nooit` en `opstart-batterij-nooit` hier niet meer uitgezonderd.
    zon_fout = naam in ("growatt-zon-onzeker-zonder", "growatt-zon-te-hoog", "growatt-opstart-nooit")
    # `uitschieter-hele-amps` (v0.221.0) gaat over de paal. Met de puls van 3,5 kW om het half uur laadt de batterij
    # 's nachts tot 76% voor een ochtend die maar 400 W vraagt (€ 21,90 tegen € 19,64; met de code van voor v0.221.0
    # € 21,77): elke puls wekt een ronde die hem ziet. Dat staat open; zonder de puls klopt het (€ 19,49 tegen 19,56).
    zon_fout = zon_fout or naam == "uitschieter-hele-amps"
    # Nu vol laden (v0.297.0, `batterij-laadt-zelf-door`): de bewoner vraagt hem nu vol, wat de prijs ook is.
    zon_fout = zon_fout or naam.startswith("batterij-laadt-zelf-door")
    if bat.wekelijks_vol_dag is None and not nalopen and not zon_fout and not eigen:
        controle(f"{naam}: de batterij maakt de dag niet duurder",
                 vl.bat_kosten_met <= vl.bat_kosten_zonder + 0.02,
                 f"{vl.bat_kosten_met:.2f} tegen {vl.bat_kosten_zonder:.2f}")
    # Wat de coach in zijn kasboek schreef is wat het huis werkelijk scheelde.
    # De laatste minuten staan nog niet in de opslag: die gaat om de vijf minuten.
    geboekt = float(vl.bat_stand.get("earned_total") or 0.0)
    # Een Growatt in de schaduw stuurt de coach niet, en dan boekt hij niets, net als bij
    # elke batterij die hij niet stuurt.
    if bat.growatt and not bat.growatt_vinkje:
        continue
    if not eigen:
        controle(f"{naam}: het kasboek klopt met wat de dag werkelijk scheelde",
                 abs(geboekt - (vl.bat_kosten_zonder - vl.bat_kosten_met)) <= 0.10,
                 f"geboekt {geboekt:.2f}, werkelijk {vl.bat_kosten_zonder - vl.bat_kosten_met:.2f}")
    # Laden is inkopen (v0.107.0): opgeleverd min wat er nog in zit is het kasboek,
    # en "Opgeleverd" op de kaart zakt niet terwijl de batterij laadt. De eigenaar
    # op 05-10-2026: "dat geld fluctueert telkens en klopt niet."
    opgeleverd = float(vl.bat_stand.get("realized_total") or 0.0)
    voorraad = float(vl.bat_stand.get("stock_euro") or 0.0)
    controle(f"{naam}: opgeleverd min wat er nog in zit is het kasboek",
             abs(opgeleverd - voorraad - geboekt) <= 0.001,
             f"opgeleverd {opgeleverd:.4f}, voorraad {voorraad:.4f}, kasboek {geboekt:.4f}")
    zakt = [
        (f"{vl.bat_verloop[i][0]:%H:%M}", vorige, nu)
        for i, ((_, vorige, _), (_, nu, _)) in enumerate(zip(vl.bat_kaart, vl.bat_kaart[1:]), start=1)
        if vl.bat_verloop[i][2] > 0 and vorige is not None and nu is not None and nu < vorige - 0.005
    ]
    # In de drie scenario's van v0.194.0 zakt Opgeleverd om 10:01 van 0,22 naar 0,21: het zware apparaat in het
    # huis houdt op, en de batterij gaat van 2,3 kW ontladen naar 1 kW laden op zon. Dat deed main al; het hoort
    # niet bij netladen, en staat als open punt in docs/batterij.md.
    if not naam.startswith("growatt-zon-onzeker") and naam not in ("growatt-zon-te-hoog", "growatt-zon-soort"):
        controle(f"{naam}: Opgeleverd op de kaart zakt niet terwijl de batterij laadt", not zakt, f"{zakt[:3]}")
    # De optimizer (v0.132.0): wat de dag gekost had met alles vooraf bekend, per
    # kwartier (`bat_optimizer` in virtueel.py). Gemeten op 19-10-2026 over de 36
    # scenario's met een batterij: 28 binnen € 0,06 of beter (de coach volgt het
    # huis per minuut, de optimizer per kwartier), het grootste verschil € 0,70 in
    # batterij-kwartier-zelf. De volle beurt kost bewust geld (€ 0,40) en telt hier
    # niet. Dit is een grens tegen achteruitgang, geen doel; zie docs/batterij.md.
    if vl.bat_optimizer is not None:
        print(f"  {naam}: coach €{vl.bat_kosten_met:.2f}, optimizer €{vl.bat_optimizer:.2f}, "
              f"zonder batterij €{vl.bat_kosten_zonder:.2f}")
        # Een batterij met een vast verlies (v0.142.0) kent de optimizer niet: die rekent
        # met de wortel van `rte` per richting, en dan is zijn uitkomst geen optimum.
        # Een voorspeller die niet terugkomt (v0.217.0) laat zien wat de schatting kost; die kent de optimizer niet.
        # Een accu die zelf nul doet bijna vol op een dag met een dure avond (v0.254.0): de som kent voor hem geen
        # stilstaan, dus voedt hij het huis 's ochtends en 's middags en haalt de avond van het net. Met v0.253.0 € 1,06
        # boven de optimizer, met v0.254.0 € 0,84; stilstaan overal in de som toestaan gaf € 0,07, maar in
        # batterij-kwartier-zelf 18 wissels van de modus in plaats van 8 en over twee dagen niet goedkoper. De eigenaar
        # koos op 01-12-2026 om dat niet te doen; zie docs/batterij.md.
        # En een auto die de hele nacht laadt (v0.281.0, `vaatwasser-accu-uitloop`): de batterij staat dan stil
        # (`paal-laadt`), en dat kent de optimizer niet. Op v0.280.0 net zo (€ 6,40 tegen € 5,37).
        if (bat.wekelijks_vol_dag is None and not bat.vast_ontladen_w and not eigen and naam != "growatt-opstart-nooit"
                and not naam.startswith("batterij-zaagtand-zelf") and naam not in ("vaatwasser-accu-uitloop", "vaatwasser-accu-hard")):
            controle(f"{naam}: niet verder dan € 0,75 boven de optimizer",
                     vl.bat_kosten_met <= vl.bat_optimizer + 0.75,
                     f"coach {vl.bat_kosten_met:.2f}, optimizer {vl.bat_optimizer:.2f}")

if (vl := v("batterij-vast-zon")):
    controle("vast met zon: de hele dag nul op de meter, of vol",
             all(r[4] in ("nul", "ontladen") for r in vl.bat_verloop[5:]),
             f"{sorted({r[4] for r in vl.bat_verloop})}")
    controle("vast met zon: overdag komt hij vol", max(r[3] for r in vl.bat_verloop) >= 93.0,
             f"{max(r[3] for r in vl.bat_verloop):.0f}%")
    controle("vast met zon: er komt bijna niets meer van het net",
             vl.bat_afname_kwh <= 0.5, f"{vl.bat_afname_kwh:.2f} kWh")
    avond = bat_tussen(vl, "21:00", "23:00")
    controle("vast met zon: 's avonds staat de meter rond nul",
             sum(abs(r[1]) <= 60 for r in avond) / len(avond) >= 0.95,
             f"{sum(abs(r[1]) <= 60 for r in avond) / len(avond):.2f}")

if (vl := v("batterij-vast-salderen")):
    controle("salderen: er gaat geen zon in de batterij",
             all(r[2] <= 1 for r in vl.bat_verloop), f"{max(r[2] for r in vl.bat_verloop):.0f} W")
    controle("salderen: eenmaal leeg staat hij stil", bat_stand_om(vl, "22:00") == "standby",
             bat_stand_om(vl, "22:00"))

if (vl := v("batterij-dynamisch-winter")):
    net = [r for r in vl.bat_verloop if r[4] == "netladen"]
    controle("winter: hij laadt bij van het net", len(net) * vl.stap_uur >= 1.0,
             f"{len(net) * vl.stap_uur:.1f} uur")
    prijzen = vl.scenario.prijzen
    # De dure avond is 0,41; met 73,6% rendement loont alles onder de 0,30.
    # Hij pakt daarvan de goedkoopste: de middag, niet de nacht van 0,23.
    controle("winter: en alleen in de goedkoopste uren van de dag",
             all(prijzen.all_in(r[0]) <= 0.21 for r in net),
             f"{sorted({round(prijzen.all_in(r[0]), 3) for r in net})}")
    controle("winter: niet in de avondpiek", not [r for r in net if 18 <= r[0].hour < 20], "")
    duur = bat_tussen(vl, "18:00", "20:00")
    controle("winter: op de dure avond voedt hij het huis",
             sum(r[2] < -100 for r in duur) / len(duur) >= 0.9, "")
    # In de nacht van maandag op dinsdag is 0,228 gedeeld door 73,6% duurder
    # dan wat hij dinsdagmiddag voor 0,156 kan kopen: dan laadt hij 's nachts
    # niet, ook al is de batterij leeg.
    nacht = bat_tussen(vl, "00:00", "05:00")
    controle("winter: een nacht die het rendement niet goedmaakt laat hij liggen",
             not [r for r in nacht if r[4] == "netladen"], "")

if (vl := v("batterij-dynamisch-zon")):
    controle("zomer: van het net laden hoeft niet",
             not [r for r in vl.bat_verloop if r[4] == "netladen"], "")
    controle("zomer: de zon vult hem", max(r[3] for r in vl.bat_verloop) >= 85.0,
             f"{max(r[3] for r in vl.bat_verloop):.0f}%")
    # De ochtendzon levert elf tot dertien cent op en de middagzon bijna niets:
    # hij wacht met opslaan tot de middag, want vol komt hij toch.
    ochtend = bat_tussen(vl, "08:00", "10:30")
    controle("zomer: dure ochtendzon gaat naar het net, goedkope middagzon de batterij in",
             sum(r[2] for r in ochtend) / len(ochtend) < 100,
             f"{sum(r[2] for r in ochtend) / len(ochtend):.0f} W gemiddeld")

if (vl := v("batterij-handelen")):
    piek = bat_tussen(vl, "19:00", "21:00")
    controle("handelen: op de avond van tachtig cent levert hij aan het net",
             sum(r[1] < -500 for r in piek) / len(piek) >= 0.8,
             f"{sum(r[1] for r in piek) / len(piek):.0f} W gemiddeld op de meter")
    # Twee metingen mag: een huis dat minder gaat vragen wordt een stap later
    # gevolgd, en dat is geen handelen.
    controle("handelen: en daarbuiten niet",
             len([r for r in bat_tussen(vl, "21:05", "23:55") if r[1] < -200]) <= 2, "")



def _handelbeurten(vl):
    standen = [r[4] for r in vl.bat_verloop]
    return sum(1 for a, b in zip(standen, standen[1:]) if b == "handelen" and a != "handelen")


def _naar_net(vl):
    return sum(-r[1] for r in vl.bat_verloop if r[1] < -200) * vl.stap_uur / 1000


if (vl := v("batterij-handelen")):
    controle("handelen: één beurt op de dure avond, geen aan en uit", _handelbeurten(vl) == 1, f"{_handelbeurten(vl)}")
if (met_h := v("batterij-handelen-krap")) and (zonder_h := v("batterij-handelen-krap-zonder-grens")):
    print(f"  handelen op een avond van 0,40: met grens {_naar_net(met_h):.2f} kWh naar het net in "
          f"{_handelbeurten(met_h)} beurten, zonder {_naar_net(zonder_h):.2f} kWh in {_handelbeurten(zonder_h)}")
    controle("handelen krap: zonder grens levert hij voor een paar cent", _handelbeurten(zonder_h) == 1 and _naar_net(zonder_h) > 1,
             f"{_handelbeurten(zonder_h)} {_naar_net(zonder_h):.2f}")
    controle("handelen krap: met de grens van € 0,05 niet", _handelbeurten(met_h) == 0 and _naar_net(met_h) < 0.2,
             f"{_handelbeurten(met_h)} {_naar_net(met_h):.2f}")
    controle("handelen krap: en hij houdt het voor het huis", met_h.bat_verloop[-1][3] > zonder_h.bat_verloop[-1][3] + 10,
             f"{met_h.bat_verloop[-1][3]:.0f}% tegen {zonder_h.bat_verloop[-1][3]:.0f}%")

if (vl := v("growatt-herstart")):
    weg_h = [r[0] for r in vl.bat_verloop if not r[4] and r[0].strftime("%H:%M") >= "20:59"]
    terug_h = next((r[0] for r in vl.bat_verloop if r[4] and r[0].strftime("%H:%M") >= "21:00"), None)
    print(f"  growatt-herstart: weg {len(weg_h) * vl.stap_uur * 60:.0f} minuten, terug om "
          f"{terug_h.strftime('%H:%M') if terug_h else '-'}, schrijfacties {[w[0].strftime('%H:%M') for w in vl.gw_schrijf]}")
    controle("growatt-herstart: de batterij is binnen een paar minuten na de integratie terug, niet na een uur",
             terug_h is not None and terug_h.strftime("%H:%M") <= "21:06", f"{terug_h}")
    # Sinds v0.285.0 weet hij na de herstart wat erin staat: het nachtvak van 18:00 blijft, zonder nieuwe opdracht.
    voor_h = [w for w in vl.gw_schrijf if w[0] <= bat_moment(vl, "21:10")]
    controle("growatt-herstart: en het nachtvak staat er meteen", voor_h and voor_h[-1][1] is True,
             f"{[(w[0].strftime('%H:%M'), w[1]) for w in vl.gw_schrijf]}")

if (vl := v("growatt-herstart-vak")):
    # De klantwoning op 20-12-2026 om 23:30: na de herstart schreef de coach meteen opnieuw, weigerde de cloud
    # (10001), heette het besluit "nul" en kwam "volgt de coach niet" (v0.285.0).
    na_hv = [(w[0].strftime("%H:%M"), w[2], w[3], w[4]) for w in vl.gw_schrijf
             if bat_moment(vl, "03:00") <= w[0] < bat_moment(vl, "09:00")]
    redenen_hv = [(t.strftime("%H:%M"), r[:60]) for t, r in vl.bat_redenen
                  if bat_moment(vl, "03:00") <= t < bat_moment(vl, "09:00")]
    meld_hv = [m for _, m in vl.meldingen if "volgt de coach niet" in m or "laadschema" in m]
    soc_hv = [r[3] for r in vl.bat_verloop if bat_moment(vl, "03:00") <= r[0] < bat_moment(vl, "03:30")]
    print(f"  growatt-herstart-vak: na 03:00 geschreven {na_hv}, geweigerd {vl.gw_gefaald}, redenen {redenen_hv}, "
          f"meldingen {meld_hv}, accu 03:00-03:30 {soc_hv[0]:.0f}-{soc_hv[-1]:.0f}%")
    controle("growatt-herstart-vak: na de herstart midden in het vak schrijft hij niets, dus weigert de cloud niets",
             na_hv == [] and vl.gw_gefaald == 0, f"{na_hv} {vl.gw_gefaald}")
    controle("growatt-herstart-vak: het besluit blijft laden van het net, nooit nul op de meter in het vak",
             not any("nul" in r for _, r in redenen_hv), f"{redenen_hv}")
    controle("growatt-herstart-vak: geen melding dat hij de coach niet volgt of het schema niet aanneemt",
             meld_hv == [], f"{meld_hv}")
    controle("growatt-herstart-vak: en de accu laadt door", soc_hv[-1] > soc_hv[0] + 5, f"{soc_hv[0]} {soc_hv[-1]}")
    # De lezing van 03:00 hoort bij de opstart zelf; het teruglezen van het onthouden schema komt daarna.
    lees_hv = [w.strftime("%H:%M") for w in vl.gw_lees if bat_moment(vl, "03:01") <= w < bat_moment(vl, "03:30")]
    controle("growatt-herstart-vak: wat er van voor de herstart staat leest hij binnen een kwartier terug",
             lees_hv and lees_hv[0] <= "03:15", f"{lees_hv}")

if (vl := v("growatt-weigert")):
    schrijf_w = [(w[0].strftime("%H:%M"), w[2]) for w in vl.gw_schrijf]
    print(f"  growatt-weigert: {schrijf_w}")
    voor_nacht = [w for w in vl.gw_schrijf if w[0].strftime("%H:%M") < "23:59" and w[0].day == vl.gw_schrijf[0][0].day]
    controle("growatt-weigert: een geweigerd vermogen leert hij, en hij herhaalt het niet",
             len(voor_nacht) <= 4 and vl.gw_gefaald == 0, f"{schrijf_w}")
    controle("growatt-weigert: daarna staat er een vermogen dat hij aanneemt",
             any(w[2] >= 30 and w[1] for w in vl.gw_schrijf), f"{schrijf_w}")
for naam_vn in ("batterij-volgt-niet", "batterij-volgt-niet-zelf"):
    if (vl := v(naam_vn)):
        tel_vn = [(t.strftime("%H:%M"), m) for t, m in vl.meldingen if "volgt de coach niet" in m]
        gesch_vn = [g.get("message") or "" for g in vl.geschiedenis]
        print(f"  {naam_vn}: {tel_vn}")
        controle(f"{naam_vn}: na tien minuten één melding op de telefoon", len(tel_vn) == 1
                 and "19:09" <= tel_vn[0][0] <= "19:12", f"{tel_vn}")
        controle(f"{naam_vn}: het besluit zegt het na drie minuten, en daarna dat hij weer volgt",
                 any("probeert het opnieuw" in g for g in gesch_vn) and any("volgt de coach weer" in g for g in gesch_vn),
                 f"{[g for g in gesch_vn if 'volgt' in g]}")
if (vl := v("growatt-levert-niets")):
    tel_ln = [(t.strftime("%H:%M"), m) for t, m in vl.meldingen if "levert niets terwijl" in m]
    print(f"  growatt-levert-niets: {tel_ln}")
    controle("growatt-levert-niets: een half uur niets en tien minuten later één melding",
             len(tel_ln) == 1 and "19:05" <= tel_ln[0][0] <= "19:15", f"{tel_ln}")
    controle("growatt-levert-niets: daarna zegt de geschiedenis dat hij weer volgt",
             any("volgt de coach weer" in (g.get("message") or "") for g in vl.geschiedenis), "")
controle("een batterij die levert krijgt nooit 'levert niets'",
         not [n for n, vl in V.items() if n != "growatt-levert-niets"
              and any("levert niets terwijl" in (g.get("message") or "") for g in vl.geschiedenis)],
         f"{[n for n, vl in V.items() if n != 'growatt-levert-niets' and any('levert niets terwijl' in (g.get('message') or '') for g in vl.geschiedenis)]}")
if (vl := v("growatt-neemt-niets")):
    # De rondes lopen in het virtuele huis een fractie uit, zoals in Home Assistant (`UITLOOP_S`): tot v0.235.0 kwam
    # deze melding dan nooit, net als in de klantwoning in de nacht van 16 op 17-11-2026.
    vak_nn = next((nu for nu, _n, _w, _s, stand in vl.bat_verloop if stand == "netladen"), None)
    tel_nn = [(t, m) for t, m in vl.meldingen if "neemt niets op" in m]
    print(f"  growatt-neemt-niets: vak vanaf {vak_nn}, {[(f'{t:%H:%M:%S}', m) for t, m in tel_nn]}")
    controle("growatt-neemt-niets: een half uur na het begin van het vak één melding",
             vak_nn is not None and len(tel_nn) == 1
             and dt.timedelta(minutes=30) <= tel_nn[0][0] - vak_nn <= dt.timedelta(minutes=32), f"{vak_nn} {tel_nn}")
controle("een batterij die opneemt krijgt nooit 'neemt niets op'",
         not [n for n, vl in V.items() if n != "growatt-neemt-niets"
              and any("neemt niets op" in (g.get("message") or "") for g in vl.geschiedenis)],
         f"{[n for n, vl in V.items() if n != 'growatt-neemt-niets' and any('neemt niets op' in (g.get('message') or '') for g in vl.geschiedenis)]}")
if (vl := v("growatt-vloer-omhoog")):
    # De installateur zet de vloer van 10 naar 20% (v0.249.0). Tot dan bleef de coach op 10 staan.
    stil_vo = next((nu for nu, _n, w, soc, _s in vl.bat_verloop if soc <= 20.05 and abs(w) < 1.0), None)
    print(f"  growatt-vloer-omhoog: stil op 20% vanaf {stil_vo}, vloer {vl.bat_stand.get('growatt_vloer')}")
    controle("growatt-vloer-omhoog: hij stopt op 20%, en de coach leert 20",
             stil_vo is not None and vl.bat_stand.get("growatt_vloer") == 20, f"{stil_vo} {vl.bat_stand}")
    controle("growatt-vloer-omhoog: zonder melding dat hij niets levert",
             not [m for _t, m in vl.meldingen if "levert niets" in m], f"{vl.meldingen}")
if (vl := v("growatt-vloer-van-nul")):
    stil_vn = next((nu for nu, _n, w, soc, _s in vl.bat_verloop if soc <= 21.05 and abs(w) < 1.0), None)
    niets_vn = [(t, m) for t, m in vl.meldingen if "levert niets" in m]
    print(f"  growatt-vloer-van-nul: stil op 21% vanaf {stil_vn}, vloer {vl.bat_stand.get('growatt_vloer')}, {niets_vn}")
    controle("growatt-vloer-van-nul: van vloer 0 naar 21, en op die eerste avond geen melding dat hij niets levert",
             stil_vn is not None and vl.bat_stand.get("growatt_vloer") == 21 and not niets_vn, f"{stil_vn} {niets_vn}")
# Een accu die stil op zijn vloer leegloopt (v0.255.0): de vloer zakt niet mee, ook niet met een herstart halverwege.
for naam_wz in ("growatt-vloer-wegzakken", "growatt-vloer-wegzakken-herstart"):
    if (vl := v(naam_wz)):
        laagste_wz = min(soc for _nu, _n, _w, soc, _s in vl.bat_verloop)
        vloeren_wz = [(f"{t:%d %H:%M}", w) for t, w in vl.bat_vloeren]
        print(f"  {naam_wz}: laagste stand {laagste_wz:.1f}%, vloeren {vloeren_wz}, kosten {vl.bat_kosten_met:.3f}")
        controle(f"{naam_wz}: hij zakt stil onder zijn vloer van 21%, en de vloer blijft 21",
                 laagste_wz < 19.5 and {w for _t, w in vl.bat_vloeren} == {21}, f"{laagste_wz} {vloeren_wz}")
        controle(f"{naam_wz}: zonder melding dat hij niets levert",
                 not [m for _t, m in vl.meldingen if "levert niets" in m], f"{vl.meldingen}")
# Geen Growatt leert een vloer die hij niet heeft (v0.249.0): een losse waarde of een vak telt niet.
scheef_vo = []
for sc_vo in gekozen:
    vl_vo = V.get(sc_vo.naam)
    if vl_vo is None or sc_vo.batterij is None or not sc_vo.batterij.growatt:
        continue
    vloer_vo = vl_vo.bat_stand.get("growatt_vloer")
    eind_vo = 20.0 if sc_vo.naam == "growatt-vloer-omhoog" else sc_vo.batterij.soc_min
    if vloer_vo is not None and vloer_vo != (sc_vo.batterij_stand or {}).get("growatt_vloer") \
            and abs(float(vloer_vo) - eind_vo) > 1.0:
        scheef_vo.append((sc_vo.naam, vloer_vo, eind_vo))
controle("een Growatt leert alleen de vloer die hij heeft", not scheef_vo, f"{scheef_vo}")
if (vl := v("batterij-volgt-even-niet")):
    controle("batterij-volgt-even-niet: twee minuten is geen storing",
             not any("volgt de coach" in (g.get("message") or "") for g in vl.geschiedenis), "")
controle("een batterij die gewoon volgt krijgt nooit 'volgt de coach niet'",
         not [n for n, vl in V.items() if not n.startswith("batterij-volgt-niet")
              and any("volgt de coach niet" in (g.get("message") or "") for g in vl.geschiedenis)],
         f"{[n for n, vl in V.items() if not n.startswith('batterij-volgt-niet') and any('volgt de coach niet' in (g.get('message') or '') for g in vl.geschiedenis)]}")
if (vl := v("growatt-terug-100")):
    schrijf_t = [(w[0].strftime("%H:%M"), w[2]) for w in vl.gw_schrijf if w[1]]
    print(f"  growatt-terug-100: {schrijf_t}")
    basis_t = v("growatt-ochtend-zonder-grens")
    hoogst_b = max((w[2] for w in basis_t.gw_schrijf if w[1]), default=0) if basis_t else 100
    controle("growatt-terug-100: een teruggelezen 100 laat het vermogen niet oplopen",
             schrijf_t and max(w[1] for w in schrijf_t) <= max(hoogst_b, 10), f"{schrijf_t}, zonder: {hoogst_b}")
    controle("growatt-terug-100: en hij schrijft hetzelfde hoogstens één keer opnieuw",
             len(schrijf_t) <= 2 * len({w[1] for w in schrijf_t}) and vl.gw_gefaald == 0, f"{schrijf_t}")
if (vl := v("growatt-ochtend-zonder-grens")):
    controle("growatt: nooit een laadvermogen onder de 10%",
             all(w[2] >= 10 for w in vl.gw_schrijf if w[1]), f"{[(w[0].strftime('%H:%M'), w[2]) for w in vl.gw_schrijf]}")

if (vl := v("batterij-reserve")):
    controle("reserve: onder de veertig procent komt er niets uit",
             min(r[3] for r in vl.bat_verloop) >= 39.0, f"{min(r[3] for r in vl.bat_verloop):.1f}%")
    controle("reserve: en daarna staat hij op alleen zonneladen",
             bat_stand_om(vl, "03:00") == "zonneladen", bat_stand_om(vl, "03:00"))

if (vl := v("batterij-negatieve-prijs")):
    neg = bat_tussen(vl, "12:02", "14:30")
    controle("negatieve prijs: maximaal laden", all(r[4] == "max-laden" for r in neg),
             f"{sorted({r[4] for r in neg})}")
    controle("negatieve prijs: op vol vermogen",
             sum(r[2] >= 3400 for r in neg) / len(neg) >= 0.95, "")
    controle("negatieve prijs: ervoor laadt hij niet van het net",
             not [r for r in bat_tussen(vl, "11:00", "11:59") if r[4] in ("netladen", "max-laden")], "")

if (vl := v("batterij-volle-beurt")):
    # De keuze van de eigenaar op 22-09-2026: de coach zet de laadgrens die dag
    # zelf op 100 en daarna terug, want een volle beurt tot 95% balanceert niets.
    print(f"  volle beurt: laadgrens {[(t.strftime('%H:%M'), g) for t, g in vl.bat_grenzen]}, "
          f"hoogste stand {max(r[3] for r in vl.bat_verloop):.1f}%")
    controle("volle beurt: de laadgrens gaat aan het begin van de dag naar 100",
             bool(vl.bat_grenzen) and vl.bat_grenzen[0][1] == 100.0, f"{vl.bat_grenzen}")
    controle("volle beurt: voor middernacht een keer echt vol",
             max(r[3] for r in vl.bat_verloop) >= 98.0, f"{max(r[3] for r in vl.bat_verloop):.0f}%")
    controle("volle beurt: en dan gaat de laadgrens terug naar 95",
             len(vl.bat_grenzen) == 2 and vl.bat_grenzen[-1][1] == 95.0, f"{vl.bat_grenzen}")
    controle("volle beurt: dat staat in de opslag, zodat hij morgen niet opnieuw begint",
             bool(vl.bat_stand.get("full_at")) and vl.bat_stand.get("limit_restore") is None, f"{vl.bat_stand}")

# De volle beurt mag drie dagen schuiven (v0.262.0): naar de zon, en anders op de laatste dag.
if ((sch_vb := v("batterij-volle-beurt-schuift")) and (vast_vb := v("batterij-volle-beurt-vast"))
        and (don_vb := v("batterij-volle-beurt-donker"))):
    def _eerst_vol(vl):
        return next((nu for nu, _n, _w, soc, _s in vl.bat_verloop if soc >= 98.0), None)
    print(f"  volle beurt schuift: vol {_eerst_vol(sch_vb)} (€ {sch_vb.bat_kosten_met:.2f}), vast vol {_eerst_vol(vast_vb)} "
          f"(€ {vast_vb.bat_kosten_met:.2f}), donker vol {_eerst_vol(don_vb)}")
    controle("volle beurt schuift: vol op de heldere woensdag, uit de zon, en de vier dagen goedkoper dan op maandag",
             _eerst_vol(sch_vb) is not None and _eerst_vol(sch_vb).weekday() == 2
             and sch_vb.bat_kosten_met < vast_vb.bat_kosten_met - 1.0, f"{_eerst_vol(sch_vb)}")
    controle("volle beurt vast: is maandag de laatste dag, dan maandag voor middernacht, zoals tot nu toe",
             _eerst_vol(vast_vb) is not None and _eerst_vol(vast_vb).weekday() == 0, f"{_eerst_vol(vast_vb)}")
    controle("volle beurt donker: zonder zon op de laatste dag, voor middernacht, en niet eerder dan nodig",
             _eerst_vol(don_vb) is not None and _eerst_vol(don_vb).weekday() == 3, f"{_eerst_vol(don_vb)}")
    controle("volle beurt: na vol gaat de laadgrens terug, in alle drie",
             all(len(vl.bat_grenzen) == 2 and vl.bat_grenzen[-1][1] == 95.0 for vl in (sch_vb, vast_vb, don_vb)), "")

if (vl := v("batterij-paal-laadt")):
    laadt = [r for r, regel in zip(vl.bat_verloop, vl.regels) if regel.paal_w > 1000]
    controle("paal laadt: er is werkelijk geladen", len(laadt) * vl.stap_uur > 3, "")
    # De eerste minuut na het begin mag hij nog ontladen: de coach ziet de paal
    # pas bij zijn volgende ronde.
    controle("paal laadt: de batterij geeft dan niets af",
             sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60 <= 2.0,
             f"{sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60:.1f} minuten")
    controle("paal laadt: daarvoor en daarna voedt hij het huis wel",
             bat_stand_om(vl, "19:00") == "nul" and bat_stand_om(vl, "05:30") == "nul",
             f"{bat_stand_om(vl, '19:00')} en {bat_stand_om(vl, '05:30')}")
    controle("paal laadt: de auto haalt zijn klaar-tijd", gehaald(vl), "")

if (vl := v("batterij-sprong")):
    na = bat_tussen(vl, "19:00", "19:01")
    controle("sprong: binnen tien seconden levert de batterij wat hij kan",
             any(r[2] <= -2490 for r in na[:3]), f"{[round(r[2]) for r in na[:4]]}")
    uit = bat_tussen(vl, "19:20", "19:22")
    controle("sprong: gaat het weer uit, dan schiet hij niet door naar terugleveren",
             sum(r[1] < -100 for r in uit) <= 3, f"{[round(r[1]) for r in uit[:6]]}")
    controle("sprong: een handvol opdrachten in het hele uur", len(vl.bat_opdrachten) <= 8,
             f"{len(vl.bat_opdrachten)}")

if (vl := v("batterij-meter-weg")):
    stil = bat_tussen(vl, "19:00:45", "19:03:55")
    controle("meter weg: binnen drie kwartier van een minuut staat de batterij op nul",
             bool(stil) and all(abs(r[2]) < 1 for r in stil), f"{[round(r[2]) for r in stil[:4]]}")
    terug = bat_tussen(vl, "19:04:30", "19:06:00")
    controle("meter weg: is hij terug, dan pakt hij het weer op",
             bool(terug) and all(r[2] < -100 for r in terug), f"{[round(r[2]) for r in terug[:4]]}")

if (vl := v("batterij-herstart")):
    na = bat_tussen(vl, "19:06", "19:15")
    controle("herstart: de nieuwe coach neemt de batterij over zonder hem los te laten",
             bool(na) and all(r[2] <= -2400 for r in na), f"{sorted({round(r[2]) for r in na})}")

# Gemeten op 22-09-2026 in de eerste woning: de vermogenssensor van de Anker
# loopt vijf tot tien seconden achter op de kWh-meter, toont onderweg een
# aanloop die er niet is en vlak na een opdracht de opdracht zelf. De sturing
# die daar draaide slingerde daarop, en de regelaar van v0.73.0 deed dat in dit
# scenario ook: 241 opdrachten en 118 wissels in een uur, tegen 3 en 0 met een
# eerlijke sensor. Sinds v0.74.0 rekent hij met zijn eigen opdracht.
if (vl := v("batterij-anker-sensor")):
    na = bat_tussen(vl, "19:00", "19:01")
    controle("anker-sensor: binnen tien seconden levert de batterij wat hij kan",
             any(r[2] <= -2490 for r in na[:3]), f"{[round(r[2]) for r in na[:4]]}")
    uit = bat_tussen(vl, "19:20", "19:22")
    controle("anker-sensor: gaat het weer uit, dan schiet hij niet door naar terugleveren",
             sum(r[1] < -100 for r in uit) <= 3, f"{[round(r[1]) for r in uit[:6]]}")
    controle("anker-sensor: een handvol opdrachten, net als met een eerlijke sensor",
             len(vl.bat_opdrachten) <= 8, f"{len(vl.bat_opdrachten)}")
    controle("anker-sensor: en geen enkele richtingwissel", vl.bat_wissels() == 0, f"{vl.bat_wissels()}")

# Elk uur veertig seconden 2,5 kW, dag en nacht (de eerste woning, 22-09-2026;
# een boiler of een warmtepomp, zei de eigenaar). Met de regelaar van v0.73.0
# en de sensor van de Anker: 180 opdrachten in drie uur, slingerend tussen 357
# en 3.500 W. Wat er van het net komt is de aanloop van elke puls: tien
# seconden voordat de batterij hem opvangt.
if (vl := v("batterij-uurlast")):
    pulsen = [t for t, *_ in vl.bat_verloop if (t.hour * 60 + t.minute) % 54 == 0 and t.second == 0]
    per_puls = [sum(1 for o, _ in vl.bat_opdrachten if t <= o < t + virtueel.dt.timedelta(seconds=90))
                for t in pulsen]
    print(f"  uurlast: {len(pulsen)} pulsen, opdrachten per puls {per_puls}, "
          f"net {vl.bat_afname_kwh:.3f} kWh erin over de dag")
    controle("uurlast: per puls hooguit drie opdrachten (omlaag, en weer omhoog)",
             pulsen and max(per_puls) <= 3, f"{per_puls}")
    controle("uurlast: over de hele dag komt er hooguit een kwart kWh van het net",
             vl.bat_afname_kwh <= 0.25, f"{vl.bat_afname_kwh:.3f}")
    controle("uurlast: overdag nul op de meter en niet meer dan een handvol richtingwissels",
             vl.bat_wissels() <= 8, f"{vl.bat_wissels()}")

# De nacht van 22-09-2026 in de eerste woning, met de coach aan het stuur: een
# last van vijf seconden elke twintig seconden, een batterij die pas na tien
# seconden volgt, en een P1 die om :03 en :08 meldt terwijl de sensor van de
# batterij om :09 al de nieuwe stand toont. Met de regelaar van v0.81.0: 286
# opdrachten en 143 richtingwissels in een uur, 0,86 kWh van het net op 30%
# midden in de nacht. Nu: één opdracht per puls en terug, geen enkele wissel.
if (vl := v("batterij-klapperlast")):
    print(f"  klapperlast: {len(vl.bat_opdrachten)} opdrachten, {vl.bat_wissels()} wissels, "
          f"net {vl.bat_afname_kwh:.3f} kWh erin, {vl.bat_levering_kwh:.3f} eruit")
    controle("klapperlast: 's nachts op 30% gaat er geen enkele opdracht de laadkant op",
             vl.bat_wissels() == 0 and all(w <= 0 for _, w in vl.bat_opdrachten), f"{vl.bat_wissels()}")
    controle("klapperlast: hooguit twee opdrachten per puls (omlaag en weer omhoog)",
             len(vl.bat_opdrachten) <= 2 * 181, f"{len(vl.bat_opdrachten)}")
    # Sinds v0.97.0 heeft hij geduld met een last die korter duurt dan zijn lus:
    # de pulsen zelf komen van het net (181 keer 2 kW vijf seconden is 0,50 kWh),
    # en er gaat bijna niets uit de batterij naar het net. Met v0.96.0 ging er
    # 0,51 kWh uit de batterij naar het net voor 0,25 kWh minder inkoop.
    controle("klapperlast: van het net komen hooguit de pulsen zelf",
             vl.bat_afname_kwh <= 0.52, f"{vl.bat_afname_kwh:.3f}")
    controle("klapperlast: en uit de batterij gaat bijna niets naar het net",
             vl.bat_levering_kwh <= 0.05, f"{vl.bat_levering_kwh:.3f}")

# De nacht van 23 op 24-09-2026 in de eerste woning: om de dertig seconden tien
# seconden 490 W. Met v0.96.0 in het virtuele huis 240 opdrachten in een uur,
# de P1 43% van de tijd binnen 50 W en 0,20 kWh uit de batterij naar het net; in
# het echt 210 per uur en ook 43%. Nu geduld: de basis dekken en de last laten gaan.
if (vl := v("batterij-wisselende-last")):
    print(f"  wisselende last: {len(vl.bat_opdrachten)} opdrachten, {vl.bat_wissels()} wissels, "
          f"net {vl.bat_afname_kwh:.3f} kWh erin, {vl.bat_levering_kwh:.3f} eruit")
    controle("wisselende last: een handvol opdrachten in het uur",
             len(vl.bat_opdrachten) <= 4, f"{len(vl.bat_opdrachten)}")
    controle("wisselende last: uit de batterij gaat bijna niets naar het net",
             vl.bat_levering_kwh <= 0.03, f"{vl.bat_levering_kwh:.3f}")
    gaf = sum(-r[2] for r in vl.bat_verloop if r[2] < 0) * vl.stap_uur / 1000
    controle("wisselende last: en de basis van het huis komt wel uit de batterij",
             gaf >= 0.2, f"{gaf:.3f} kWh")

# De nacht van 24 op 25-09-2026 in de eerste woning, met twee herstarts (v0.98.0).
# Met v0.97.0 in het virtuele huis: om 23:30 tien minuten 6 A "net begonnen", van
# 23:40 tot 00:22 niets ("wacht tot 01:00", met 16 A gerekend), om 00:23 weer de
# klaar-tijdregel, vol om 05:33, en een verslag "sinds 23:30 ging er 48,3 kWh in, de
# accu ging van 44 naar 94%" met "mogelijk staat er een laadgrens in de auto".
if (vl := v("herstart-groep")) and (zonder := v("herstart-groep-zonder")):
    import re as _re_hg
    laden = [r for r in vl.regels if r.paal_w > 1000]
    eerst, laatst = (laden[0].tijd, laden[-1].tijd) if laden else (None, None)
    tussen = [r for r in vl.regels if eerst and eerst <= r.tijd <= laatst]
    print(f"  herstart-groep: laden {eerst} tot {laatst}, vol {vl.klaar_op} (zonder herstarts {zonder.klaar_op}), "
          f"{vl.wissels()} wissels (zonder {zonder.wissels()}), € {vl.kosten:.2f} (zonder € {zonder.kosten:.2f})")
    # Naast dezelfde nacht zonder herstarts, en niet "nooit": sinds v0.234.0 telt de opgegeven stand ook wat de
    # teller nog niet zag, en wacht hij van 23:16 tot 00:07 op de goedkopere uren na middernacht. Dat doet hij
    # zonder herstarts net zo.
    z_op = {r.tijd: r for r in zonder.regels}
    hold_hg = [r.tijd for r in tussen if "hold" in r.regel and "hold" not in getattr(z_op.get(r.tijd), "regel", "")]
    controle("herstart-groep: na een herstart laadt hij gewoon door, geen 6 A 'net begonnen'", not hold_hg, f"{hold_hg[:5]}")
    stil_hg = [r.tijd for r in tussen if r.paal_w <= 1000 and r.regel.split('+')[0] != 'complete'
               and getattr(z_op.get(r.tijd), "paal_w", 0.0) > 1000]
    controle("herstart-groep: de paal staat tussendoor niet stil waar hij zonder herstarts laadt", not stil_hg,
             f"{stil_hg[:5]}")
    controle("herstart-groep: vol op hetzelfde moment als zonder herstarts",
             vl.klaar_op is not None and zonder.klaar_op is not None
             and abs((vl.klaar_op - zonder.klaar_op).total_seconds()) <= 300, f"{vl.klaar_op} {zonder.klaar_op}")
    controle("herstart-groep: en voor dezelfde prijs", abs(vl.kosten - zonder.kosten) <= 0.10,
             f"€ {vl.kosten:.2f} tegen € {zonder.kosten:.2f}")
    controle("herstart-groep: de opgegeven accustand blijft, ook als de paal na de herstart even niets zegt",
             not [r for r in vl.regels if r.regel.startswith("no-soc") and r.tijd.hour != 22], "")
    verslag = next((m for _, m in vl.meldingen if "is vol" in m or " geladen " in m or "laadt niet verder" in m), "")
    geladen_hg = _re_hg.search(r"([\d,]+) kWh, \d\d:\d\d tot \d\d:\d\d\.", verslag)
    # "X kWh net", of "Alles van het net" als er niets anders was (v0.101.0, korter sinds v0.102.1).
    net_hg = _re_hg.search(r"([\d,]+) kWh net", verslag) or (
        geladen_hg if "Alles van het net" in verslag else None)
    controle("herstart-groep: het verslag gaat over de hele beurt, vanaf het begin",
             " kWh, 22:3" in verslag and "van 40 naar" in verslag, verslag)
    controle("herstart-groep: en de getallen in het verslag kloppen met elkaar",
             geladen_hg is not None and net_hg is not None
             and abs(float(geladen_hg.group(1).replace(",", ".")) - float(net_hg.group(1).replace(",", "."))) <= 0.3,
             verslag)

# "Anker mag zelf nul op de meter doen" (de eigenaar, 24-09-2026; v0.97.0).
basis_zelf = v("batterij-paal-laadt")
if (vl := v("batterij-zelf-nul")):
    begin_paal = next((regel.tijd for regel in vl.regels if regel.paal_w > 1000), None)
    eind_paal = next((regel.tijd for regel in reversed(vl.regels) if regel.paal_w > 1000), None)
    over = next((t for t, m in vl.bat_modi if m == "third_party_control"), None)
    terug = next((t for t, m in vl.bat_modi if m == "self_consumption" and over and t > over), None)
    print(f"  zelf-nul: paal {begin_paal} tot {eind_paal}, modi {[(t.strftime('%H:%M:%S'), m) for t, m in vl.bat_modi]}, "
          f"{len(vl.bat_opdrachten)} opdrachten")
    controle("zelf-nul: tot de paal laadt doet de batterij het zelf",
             begin_paal is not None and (over is None or over >= begin_paal), f"{over} {begin_paal}")
    controle("zelf-nul: laadt de paal, dan neemt de coach het binnen twee minuten over",
             over is not None and over - begin_paal <= virtueel.dt.timedelta(minutes=2), f"{over} {begin_paal}")
    laadt = [r for r, regel in zip(vl.bat_verloop, vl.regels) if regel.paal_w > 1000]
    controle("zelf-nul: en dan geeft de batterij niets af, net als zonder de eigen stand",
             sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60 <= 2.0,
             f"{sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60:.1f} minuten")
    # Twee minuten sinds v0.102.1 (de eigenaar op 30-09-2026: "zet die 5 min terug naar 2 min").
    controle("zelf-nul: is de auto vol, dan krijgt de batterij het na twee rustige minuten terug",
             terug is not None and virtueel.dt.timedelta(minutes=2) <= terug - eind_paal <= virtueel.dt.timedelta(minutes=4),
             f"{terug} {eind_paal}")
    controle("zelf-nul: de coach schrijft bijna niets", len(vl.bat_opdrachten) <= 5, f"{len(vl.bat_opdrachten)}")
    controle("zelf-nul: de auto haalt zijn klaar-tijd", gehaald(vl), "")
    if basis_zelf:
        controle("zelf-nul: de avond kost hetzelfde als wanneer de coach alles regelt",
                 abs(vl.bat_kosten_met - basis_zelf.bat_kosten_met) <= 0.05
                 and abs(vl.bat_verloop[-1][3] - basis_zelf.bat_verloop[-1][3]) <= 2.0,
                 f"€{vl.bat_kosten_met:.2f} tegen €{basis_zelf.bat_kosten_met:.2f}, "
                 f"{vl.bat_verloop[-1][3]:.0f}% tegen {basis_zelf.bat_verloop[-1][3]:.0f}%")

# De knop van de Anker is weg in zijn eigen stand (de eigenaar, 28-09-2026; v0.100.2).
# Met de 0 W vóór het omzetten bleef de oude 2500 W ontladen in het register staan: de
# hele nacht in de auto, van 80 naar 5%.
if (vl := v("batterij-zelf-knop-weg")):
    laadt = [r for r, regel in zip(vl.bat_verloop, vl.regels) if regel.paal_w > 1000]
    ontlaad_min = sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60
    print(f"  zelf-knop-weg: modi {[(t.strftime('%H:%M:%S'), m) for t, m in vl.bat_modi]}, "
          f"{len(vl.bat_opdrachten)} opdrachten, {ontlaad_min:.1f} min ontladen terwijl de paal laadt, "
          f"eindigt op {vl.bat_verloop[-1][3]:.0f}%")
    controle("zelf-knop-weg: na het overnemen staat de batterij op 0 W, niet op de oude opdracht",
             ontlaad_min <= 2.0, f"{ontlaad_min:.1f} minuten")
    if (zelf := v("batterij-zelf-nul")):
        controle("zelf-knop-weg: en de avond loopt als met een knop die er altijd is",
                 abs(vl.bat_verloop[-1][3] - zelf.bat_verloop[-1][3]) <= 2.0
                 and abs(vl.bat_kosten_met - zelf.bat_kosten_met) <= 0.05,
                 f"{vl.bat_verloop[-1][3]:.0f}% tegen {zelf.bat_verloop[-1][3]:.0f}%, "
                 f"€{vl.bat_kosten_met:.2f} tegen €{zelf.bat_kosten_met:.2f}")

# Doet de batterij zelf nul, dan grijpt de coach alleen in om goedkoop bij te laden
# (v0.101.9, de eigenaar op 29-09-2026). Gemeten bij het bouwen: bewolkt € 1,48 met
# 161 opdrachten als de coach alles stuurt, € 1,49 met 14 als de batterij het zelf doet;
# een zonnige dag € -1,01 tegen € -0,54, maar dan eindigt hij op 48% in plaats van 39%.
if (vl := v("batterij-dynamisch-zelf")) and (heel := v("batterij-dynamisch-winter")):
    standen = {r[4] for r in vl.bat_verloop}
    print(f"  dynamisch-zelf: {len(vl.bat_opdrachten)} opdrachten, standen {sorted(standen)}, "
          f"€ {vl.bat_kosten_met:.2f} tegen € {heel.bat_kosten_met:.2f} als de coach alles stuurt")
    controle("dynamisch-zelf: de coach neemt hem alleen over om van het net te laden",
             standen <= {"nul", "netladen"} and "netladen" in standen, f"{sorted(standen)}")
    controle("dynamisch-zelf: en geeft hem daarna terug",
             [m for _, m in vl.bat_modi][-1:] == ["self_consumption"], f"{vl.bat_modi}")
    controle("dynamisch-zelf: een handvol opdrachten in plaats van honderden",
             len(vl.bat_opdrachten) <= 30, f"{len(vl.bat_opdrachten)}")
    controle("dynamisch-zelf: en het kost hooguit een paar cent meer dan alles sturen",
             vl.bat_kosten_met <= heel.bat_kosten_met + 0.05, f"€ {vl.bat_kosten_met:.2f} tegen € {heel.bat_kosten_met:.2f}")
# Handelen in twee (v0.141.0): laden van het net alleen onder een prijs, of helemaal niet.
if (vl := v("batterij-netladen-onder")):
    geladen = sorted({(r[0].strftime("%d %H"), round(vl.scenario.prijzen.all_in(r[0]), 3))
                      for r in vl.bat_verloop if r[4] == "netladen"})
    print(f"  netladen-onder 0,16: van het net in {geladen}, € {vl.bat_kosten_met:.2f}")
    controle("netladen-onder: van het net alleen in uren onder de grens",
             geladen and all(p < 0.16 for _, p in geladen), f"{geladen}")
if (vl := v("batterij-netladen-uit")):
    standen = {r[4] for r in vl.bat_verloop}
    controle("netladen-uit: nooit van het net", "netladen" not in standen and "max-laden" not in standen, f"{sorted(standen)}")
if (vl := v("batterij-dynamisch-zon-zelf")):
    standen = {r[4] for r in vl.bat_verloop}
    controle("dynamisch-zon-zelf: op een zonnige dag doet de batterij alles zelf",
             standen == {"nul"} and not [m for _, m in vl.bat_modi if m == "third_party_control"],
             f"{sorted(standen)} {vl.bat_modi}")

# De zondag van de volle beurt in een klantwoning, 25-10-2026, met een Anker die zelf nul
# doet (v0.158.0). Zonder vol blijven bij het bouwen: 13 richtingwissels, vijf keer de modus
# om, bovenin blijven hangen op 98,3%, € 5,21. Met: 3 wissels, twee keer de modus om, om 17:00
# op 99% en daarna het huis voeden in de dure avond, € 4,07.
if (vl := v("batterij-volle-beurt-zelf")):
    top = max(r[3] for r in vl.bat_verloop if r[0].hour < 18)
    print(f"  volle-beurt-zelf: {vl.bat_wissels()} wissels, {len(vl.bat_modi)} keer de modus om, "
          f"voor 18:00 hooguit {top:.1f}%")
    controle("volle-beurt-zelf: bovenin slaat hij niet om tussen laden en nul op de meter",
             vl.bat_wissels() <= 10, f"{vl.bat_wissels()}")
    controle("volle-beurt-zelf: de modus gaat niet heen en weer", len(vl.bat_modi) <= 3, f"{vl.bat_modi}")
    controle("volle-beurt-zelf: de beurt is af voor de dure avond", top >= 99.0, f"{top:.1f}")

# De wekelijkse volle beurt met laden uit het net uit (v0.246.0). De eigen woning: van 04-10 tot 23-11-2026 niet
# een keer vol, want het mocht alleen met zon. Zonder het stoppen van het uitsmeren bij `vol_voor` laadde hij om
# 20:30 op 93,6% met 47 W en kwam hij niet rond.
for naam in ("batterij-volle-beurt-zonder-net", "batterij-volle-beurt-zonder-net-herstart"):
    if (vl := v(naam)):
        vol = vl.bat_stand.get("full_at")
        print(f"  {naam}: vol om {vol}, {vl.bat_afname_kwh:.1f} kWh van het net, meldingen {[m for _, m in vl.meldingen]}")
        controle(f"{naam}: voor middernacht vol, en dat staat in de opslag",
                 bool(vol) and vol < "2026-11-23T00:00" and vl.bat_stand.get("limit_restore") is None, f"{vol}")
        controle(f"{naam}: van het net, maar niet in de avondpiek",
                 any(r[4] == "netladen" and r[2] > 100 for r in vl.bat_verloop)
                 and not [r for r in vl.bat_verloop if r[4] == "netladen" and r[2] > 1 and 18 <= r[0].hour < 20],
                 f"{[r[0] for r in vl.bat_verloop if r[4] == 'netladen' and 18 <= r[0].hour < 20][:3]}")
        controle(f"{naam}: geen melding dat het niet lukt", not [m for _, m in vl.meldingen if "volle beurt" in m],
                 f"{[m for _, m in vl.meldingen]}")
# De laatste procent maakt de batterij zelf af (v0.290.0). De eigen woning op 23-12-2026: de coach rekende 99% als vol,
# probeerde het opnieuw en gaf om 14:30:36 een kritieke melding, 23 seconden voor de Anker zelf op 100% stond.
# Boven zijn eigen laadgrens laadt de batterij zelf (v0.297.0). Bij de bouw: oud om 10:39 de kritieke melding "volgt de coach
# niet", nu één regel om 10:30 en geen kritiek; van het net evenveel (€ 0,958).
for naam in ("batterij-laadt-zelf-door", "batterij-laadt-zelf-door-herstart"):
    if (vl := v(naam)):
        regels = [(str(g.get("at"))[11:16], g.get("kind"), g.get("message") or "") for g in vl.geschiedenis
                  if "Thuisbatterij" in (g.get("message") or "") and g.get("kind") in ("kritiek", "melding")]
        boven = max((r[3] for r in vl.bat_verloop), default=0.0)
        print(f"  {naam}: tot {boven:.1f}%, {regels}")
        controle(f"{naam}: de batterij laadt zelf door tot 100%, en daar komt geen kritiek over",
                 boven >= 99.5 and not [r for r in regels if r[1] == "kritiek"], f"{boven} {regels}")
        controle(f"{naam}: wel één regel in de geschiedenis dat hij zelf doorlaadt",
                 len([r for r in regels if "zelf door" in r[2]]) == 1, f"{regels}")
for naam in ("batterij-volle-beurt-laatste", "batterij-volle-beurt-laatste-herstart"):
    if (vl := v(naam)):
        terug = next((t_ for t_, g in vl.bat_grenzen if g < 100.0
                      and any(t2 < t_ and g2 >= 100.0 for t2, g2 in vl.bat_grenzen)), None)
        soc_terug = next((r[3] for r in vl.bat_verloop if terug is not None and r[0] >= terug), None)
        top = max(r[3] for r in vl.bat_verloop)
        regels = [g.get("message") or "" for g in vl.geschiedenis]
        zelf = [r for r in regels if "laatste procent" in r]
        volgt = [m for _, m in vl.meldingen if "volgt de coach niet" in m] + [r for r in regels if "volgt de coach niet" in r]
        print(f"  {naam}: laadgrens terug om {terug} op {soc_terug}, hoogste {top:.1f}%, {zelf}, {volgt}")
        controle(f"{naam}: de batterij maakt de laatste procent af tot 100%", top >= 99.99, f"{top}")
        # Hier laadt de coach hem op 99% nog zelf van het net, en dan is 99% vol, zoals altijd; daarna maakt hij het af.
        controle(f"{naam}: de laadgrens gaat pas terug als de accustand 99% zegt",
                 terug is not None and soc_terug is not None and soc_terug >= 98.5, f"{terug} {soc_terug}")
        controle(f"{naam}: geen nieuwe poging en geen kritieke melding dat hij de coach niet volgt", not volgt, f"{volgt}")
        controle(f"{naam}: één regel in de geschiedenis, en niet op de telefoon",
                 len(zelf) == 1 and not [m for _, m in vl.meldingen if "laatste procent" in m], f"{zelf}")
if (vl := v("batterij-volle-beurt-zonder-net-zaterdag")):
    controle("volle beurt zonder net, de zaterdag: niets van het net",
             not [r for r in vl.bat_verloop if r[4] == "netladen"] and not vl.bat_stand.get("full_at"),
             f"{[r[0] for r in vl.bat_verloop if r[4] == 'netladen'][:3]}")
if (vl := v("batterij-volle-beurt-te-traag")):
    gemeld = [(t, m) for t, m in vl.meldingen if "volle beurt" in m]
    controle("te traag voor de volle beurt: één melding op de dag zelf, ook na de herstart niet nog eens",
             len(gemeld) == 1 and gemeld[0][0].day == 22, f"{gemeld}")

# De klantwoning op 30-09-2026, in kwartieren, met een Anker die zelf nul doet
# (v0.102.3). Met v0.102.2 in dit scenario: 44 keer de modus om, elk kwartier terug
# en een minuut later weer over, 160 opdrachten, en in tien kwartieren laden én
# ontladen; 's nachts dekte hij de warmtepomp uit de batterij terwijl hij inkocht.
# Gemeten bij het bouwen: 8 wissels (vier echte beurten), 73 opdrachten, één
# kwartier met allebei, aan het eind van de nachtbeurt.
if (vl := v("batterij-kwartier-zelf")):
    per_kwartier = {}
    for r in vl.bat_verloop:
        k = r[0].replace(minute=r[0].minute // 15 * 15, second=0)
        erin, eruit = per_kwartier.get(k, (0.0, 0.0))
        per_kwartier[k] = (erin + max(0.0, r[2]) * vl.stap_uur / 1000, eruit + max(0.0, -r[2]) * vl.stap_uur / 1000)
    beide = [k.strftime("%H:%M") for k, (a, b) in sorted(per_kwartier.items()) if a > 0.02 and b > 0.02]
    over = [t_.strftime("%H:%M:%S") for t_, m in vl.bat_modi if m == "third_party_control"]
    nacht = [t_ for t_, m in vl.bat_modi if t_.hour < 7]
    print(f"  kwartier-zelf: {len(vl.bat_modi)} wissels van de modus, overgenomen om {over}, "
          f"{len(vl.bat_opdrachten)} opdrachten, laden en ontladen in {beide}")
    controle("kwartier-zelf: geen wissel van de modus per kwartier, alleen voor een echte beurt",
             len(vl.bat_modi) <= 10, f"{len(vl.bat_modi)}: {vl.bat_modi}")
    controle("kwartier-zelf: de nachtbeurt is één stuk, één keer over en één keer terug",
             len(nacht) == 2, f"{nacht}")
    controle("kwartier-zelf: laden en ontladen in hetzelfde kwartier hooguit aan het eind van een beurt",
             len(beide) <= 2, f"{beide}")
    controle("kwartier-zelf: en hij geeft hem aan het eind terug",
             [m for _, m in vl.bat_modi][-1:] == ["self_consumption"], f"{vl.bat_modi[-1:]}")

# De klantwoning in de nacht van 05 op 06-10-2026 (v0.108.1). Met v0.108.0 in dit
# scenario: 12 keer de modus om, en laden én ontladen in zes kwartieren (23:45,
# 00:45, 01:30, 02:15, 02:30 en 05:30), elke keer dat de accustand een tik voorliep
# op het plan. Gemeten bij het bouwen: 8 keer, alleen nog aan het eind van de
# nachtbeurt (05:30), en de kosten tot 10:30 gelijk (€ 2,89 en € 2,91, met een
# procent meer in de batterij).
if (vl := v("batterij-kwartier-voorloper")):
    per_kwartier = {}
    for r in vl.bat_verloop:
        k = r[0].replace(minute=r[0].minute // 15 * 15, second=0)
        erin, eruit = per_kwartier.get(k, (0.0, 0.0))
        per_kwartier[k] = (erin + max(0.0, r[2]) * vl.stap_uur / 1000, eruit + max(0.0, -r[2]) * vl.stap_uur / 1000)
    beide = [k.strftime("%H:%M") for k, (a, b) in sorted(per_kwartier.items()) if a > 0.02 and b > 0.02]
    print(f"  kwartier-voorloper: {len(vl.bat_modi)} wissels van de modus, laden en ontladen in {beide}")
    controle("kwartier-voorloper: een tik voor op het plan is geen reden om de batterij terug te geven",
             len(vl.bat_modi) <= 8, f"{len(vl.bat_modi)}: {vl.bat_modi}")
    controle("kwartier-voorloper: laden en ontladen in hetzelfde kwartier hooguit aan het eind van de nacht",
             len(beide) <= 1, f"{beide}")

# Een klantwoning op 11-11-2026 (v0.254.0): een batterij die zelf nul doet bijna vol, en de prijzen lopen 's ochtends op.
# Met v0.253.0 in dit scenario: van 06:30 tot 07:00 het huis uit de batterij (92,6 naar 87,2%), van 07:00 tot 07:30
# terugkopen tegen € 0,448 en € 0,474, vier wissels van de modus, € 17,54. Bij het bouwen: vasthouden en daarna
# afgeven zonder terugkopen, twee wissels, € 17,32 (met de herstart om 07:10 ook).
for naam in ("batterij-zaagtand-zelf", "batterij-zaagtand-zelf-herstart"):
    if not (vl := v(naam)):
        continue
    ochtend = [r for r in vl.bat_verloop if r[0].hour < 9]
    eerst_af = next((r[0] for r in ochtend if r[2] < -100), None)
    terug = [r[0].strftime("%H:%M") for r in ochtend if eerst_af and r[0] > eerst_af and r[2] > 100]
    modi = [(t_.strftime("%H:%M"), m) for t_, m in vl.bat_modi if t_.hour < 9]
    print(f"  {naam}: eerst afgegeven om {eerst_af and eerst_af.strftime('%H:%M')}, daarna van het net "
          f"{terug[:1]}..{terug[-1:]}, modi voor 09:00 {modi}, € {vl.bat_kosten_met:.2f}")
    controle(f"{naam}: na het afgeven koopt hij 's ochtends niets terug", not terug, f"{terug[:3]}")
    controle(f"{naam}: één keer overnemen en één keer teruggeven", len(modi) <= 2, f"{modi}")
    controle(f"{naam}: en het kost niet meer dan met de zaagtand (€ 17,54)", vl.bat_kosten_met <= 17.54,
             f"€ {vl.bat_kosten_met:.3f}")

for naam in ("batterij-vasthouden-flakkert", "batterij-vasthouden-flakkert-herstart"):
    if not (vl := v(naam)):
        continue
    # Vasthouden voor een kleine terugkoop springt niet aan en uit (v0.265.0). Vóór die versie in dit huis twaalf keer
    # de modus om tussen 14:30 en 15:17, voor € 11,916; nu één keer vast en één keer los.
    modi = [(t_.strftime("%H:%M"), m) for t_, m in vl.bat_modi]
    print(f"  {naam}: modi {modi}, € {vl.bat_kosten_met:.3f}")
    controle(f"{naam}: één keer overnemen en één keer teruggeven, ook met een herstart", len(modi) <= 2, f"{modi}")
    controle(f"{naam}: en het kost hooguit € 0,05 meer dan met het wisselen (€ 11,916)",
             vl.bat_kosten_met <= 11.966, f"€ {vl.bat_kosten_met:.3f}")

# Salderen per blok (v0.284.0). Op oudjaar telde de coach de uren van 1 januari nog met salderen: een nacht van 32 cent
# was dan 29,6 cent waard in plaats van 13,6. Met de code van v0.283.0 bleef de volle accu (20 kWh) hier tot 23:00 op 95%
# staan, voor een verkoop op 1 januari, en stond hij om 10:00 nog op 61%; nu verkoopt hij wat over is op oudjaarsavond.
def _naar_net_tussen(vl, van, tot, dag=0):
    return sum(-r[1] for r in bat_tussen(vl, van, tot, dag) if r[1] < -200) * vl.stap_uur / 1000


for naam in ("batterij-oudjaar", "batterij-oudjaar-herstart"):
    if not (vl := v(naam)):
        continue
    avond, nacht = _naar_net_tussen(vl, "17:00", "23:59"), _naar_net_tussen(vl, "00:00", "07:00")
    print(f"  {naam}: oudjaarsavond {avond:.2f} kWh naar het net, nieuwjaarsnacht {nacht:.2f} kWh, "
          f"accu om 23:00 {vl.bat_soc_op('23:00'):.0f}%, € {vl.bat_kosten_met:.2f} tegen € {vl.bat_kosten_zonder:.2f} zonder")
    controle(f"{naam}: wat over is gaat op oudjaarsavond naar het net, met salderen", avond > 3.0, f"{avond:.2f}")
    controle(f"{naam}: niet vasthouden voor een verkoop op 1 januari", vl.bat_soc_op("23:00") < 50, f"{vl.bat_soc_op('23:00')}")
    controle(f"{naam}: en op nieuwjaarsnacht niet verkopen (zonder salderen 13,6 cent)", nacht < 0.2, f"{nacht:.2f}")
if (vl := v("batterij-4-januari")):
    avond = _naar_net_tussen(vl, "17:00", "23:59")
    print(f"  batterij-4-januari: avond {avond:.2f} kWh naar het net, accu om 23:00 {vl.bat_soc_op('23:00'):.0f}%")
    controle("4 januari: 's avonds niet verkopen, de belasting telt mee (11,8 cent)", avond < 0.3, f"{avond:.2f}")
    controle("4 januari: wat erin zit blijft voor het huis", vl.bat_soc_op("23:00") > 50, f"{vl.bat_soc_op('23:00')}")
if (vl := v("batterij-4-januari-piek")):
    avond, piek = _naar_net_tussen(vl, "17:00", "23:59"), _naar_net_tussen(vl, "07:00", "10:00")
    print(f"  batterij-4-januari-piek: avond {avond:.2f} kWh, ochtendpiek {piek:.2f} kWh naar het net")
    controle("4 januari met een piek van 80 cent: op de piek verkopen (kaal 53,2 cent)", piek > 3.0, f"{piek:.2f}")
    controle("4 januari met een piek: en de avond ervoor niet", avond < 0.3, f"{avond:.2f}")

for naam in ("batterij-handelen-pendelt", "batterij-handelen-pendelt-herstart"):
    if not (vl := v(naam)):
        continue
    # Handelen voor een kleine verkoop pendelt niet (v0.266.0). Vóór die versie in dit huis om 17:25, 17:40 en 18:00
    # overgenomen voor handelen, en er tussendoor twee keer teruggegeven, na 11 en 4 minuten weer overgenomen: vijf
    # moduswissels, 124 opdrachten, € -0,622; nu 27 opdrachten en € -0,745 (de regelaar mikt bij handelen op de meter).
    # Het huis vraagt hier 350 W minder dan verwacht, zoals in de klantwoning die avond, dus er komt elke minuut iets
    # te verkopen bij; een tweede beurt een uur na de eerste is dan een nieuwe beurt.
    modi = [(t_, m) for t_, m in vl.bat_modi]
    over = [t_ for t_, m in modi if m == "third_party_control"]
    terug = [t_ for t_, m in modi if m == "self_consumption"]
    gauw = [(a.strftime("%H:%M"), o.strftime("%H:%M")) for a in terug for o in over
            if a < o < a + dt.timedelta(minutes=30)]
    print(f"  {naam}: modi {[(t_.strftime('%H:%M'), m) for t_, m in modi]}, € {vl.bat_kosten_met:.3f}")
    controle(f"{naam}: niet binnen een half uur na het teruggeven opnieuw overnemen", not gauw, f"{gauw}")
    controle(f"{naam}: hooguit twee keer overnemen voor handelen", len(over) <= 2, f"{len(over)}")
    controle(f"{naam}: en het levert minstens evenveel op als met het pendelen (€ -0,622)",
             vl.bat_kosten_met <= -0.622, f"€ {vl.bat_kosten_met:.3f}")

# De knop kwam in de klantwoning op 29-09-2026 pas veertien seconden na het omzetten
# terug (v0.101.8). Met v0.101.7 gaf het overnemen het na tien seconden op: in dit
# scenario 160 minuten 2500 W uit de batterij in de bus, 6,67 kWh, en om 04:30 op 5%.
for naam, basis in (("batterij-zelf-knop-traag", "batterij-zelf-nul"),
                    ("batterij-knop-traag-start", "batterij-paal-laadt")):
    if (vl := v(naam)) and (zo := v(basis)):
        laadt = [r for r, regel in zip(vl.bat_verloop, vl.regels) if regel.paal_w > 1000]
        ontlaad_min = sum(r[2] < -50 for r in laadt) * vl.stap_uur * 60
        print(f"  {naam}: eerste opdrachten {[(t.strftime('%H:%M:%S'), round(w)) for t, w in vl.bat_opdrachten[:3]]}, "
              f"{ontlaad_min:.1f} min ontladen terwijl de paal laadt, eindigt op {vl.bat_verloop[-1][3]:.0f}%")
        controle(f"{naam}: de eerste opdracht is 0 W, zodra de knop er is",
                 bool(vl.bat_opdrachten) and vl.bat_opdrachten[0][1] == 0.0, f"{vl.bat_opdrachten[:1]}")
        controle(f"{naam}: de batterij gaat niet in de auto", ontlaad_min <= 2.0, f"{ontlaad_min:.1f} minuten")
        controle(f"{naam}: en de avond eindigt als met een knop die meteen terug is",
                 abs(vl.bat_verloop[-1][3] - zo.bat_verloop[-1][3]) <= 2.0,
                 f"{vl.bat_verloop[-1][3]:.0f}% tegen {zo.bat_verloop[-1][3]:.0f}%")

if (vl := v("batterij-zelf-wisselend")):
    binnen = sum(abs(r[1]) <= 50 for r in vl.bat_verloop) / len(vl.bat_verloop)
    print(f"  zelf-wisselend: modi {vl.bat_modi}, {len(vl.bat_opdrachten)} opdrachten, P1 {100 * binnen:.0f}% binnen 50 W")
    controle("zelf-wisselend: stond hij nog in de externe stand, dan zet de coach hem in zijn eigen",
             [m for _, m in vl.bat_modi] == ["self_consumption"], f"{vl.bat_modi}")
    controle("zelf-wisselend: en geeft daarna geen enkele opdracht meer", len(vl.bat_opdrachten) <= 1,
             f"{vl.bat_opdrachten}")

if (vl := v("batterij-rendement-leren")):
    # Het rendement per vermogen (v0.142.0): de batterij verliest bij ontladen 68 W
    # vast en laadt met 92%; geen kWh-meter, niets opgegeven.
    macht = vl.bat_stand.get("rte_power") or {}
    print(f"  rendement-leren: {macht}")
    controle("rendement leren: zonder kWh-meter geleerd, laden 92%",
             macht and all(abs(e - 0.92) < 0.01 for _, e in macht["in"]), f"{macht}")
    controle("rendement leren: ontladen per vermogen zoals de batterij het doet (68 W vast verlies)",
             macht and len(macht["out"]) >= 3 and all(
                 abs(e - (kw - 0.068) / kw) < 0.02 for kw, e in macht["out"]), f"{macht}")
    controle("rendement leren: op laag vermogen een lager rendement",
             macht and macht["out"][0][1] < macht["out"][-1][1] - 0.1, f"{macht}")

if (vl := v("batterij-rendement-onbekend")):
    controle("rendement onbekend: alleen nul op de meter",
             {r[4] for r in vl.bat_verloop[5:]} <= {"nul"}, f"{sorted({r[4] for r in vl.bat_verloop})}")
    controle("rendement onbekend: en er staat geen rendement in de opslag",
             not vl.bat_stand.get("rte"), f"{vl.bat_stand}")

# --- de laadmodus zonder planning (v0.87.0) ---------------------------------
# De eigenaar op 23-09-2026: "de modus is leidend (snel, continu of zon), tenzij er
# een planning ingesteld is. Geen planning, standaard terug naar zon."
if (vl := v("modus-zon")):
    controle("modus zon, helder: vol op zon en niets van het net", vl.klaar_op is not None and vl.uit_net_kwh < 0.1,
             f"vol {vl.klaar_op}, net {vl.uit_net_kwh:.2f}")
    controle("modus zon: nooit een besluit om van het net te laden",
             not any(r.regel.split("+")[0] in ("cheap-hour", "cheapest-hour", "fixed-tariff", "continu")
                     for r in vl.regels if r.amps > 0),
             f"{sorted({r.regel for r in vl.regels if r.amps > 0})}")
if (vl := v("modus-zon-bewolkt")):
    controle("modus zon, bewolkt: hooguit het korte doorladen bij een wolk van het net",
             vl.uit_net_kwh < 0.5, f"net {vl.uit_net_kwh:.2f}")
    controle("modus zon, bewolkt: hij zegt vanaf hoeveel zon hij begint",
             any("Hij begint vanaf" in (r.reden or "") for r in vl.regels), "")
    controle("modus zon: geen melding om de accustand, want er valt niets te plannen",
             not meldingen(vl, "hoe vol hij is"), f"{meldingen(vl, 'hoe vol')}")
# v0.103.0: Zon vanaf 50% van de ondergrens, zoals evcc het nu kan. Dezelfde bewolkte
# dagen: hij begint eerder, haalt meer zon binnen en het net vult aan tot 6 A.
if (vl := v("modus-zon-half")) and (vb := v("modus-zon-bewolkt")):
    eerste_h = next((r.tijd for r in vl.regels if r.amps > 0), None)
    eerste_b = next((r.tijd for r in vb.regels if r.amps > 0), None)
    print(f"  zon vanaf 50%: begint {eerste_h:%H:%M} (standaard {eerste_b:%H:%M}), zon {vl.uit_zon_kwh:.1f} kWh "
          f"(standaard {vb.uit_zon_kwh:.1f}), net {vl.uit_net_kwh:.1f} kWh, vol {vl.klaar_op}")
    controle("zon vanaf 50%: hij begint eerder dan op 90%", eerste_h is not None and eerste_b is not None
             and eerste_h < eerste_b, f"{eerste_h} tegen {eerste_b}")
    controle("zon vanaf 50%: meer zon in de auto, en de auto wordt vol",
             vl.uit_zon_kwh > vb.uit_zon_kwh + 1.0 and vl.klaar_op is not None,
             f"zon {vl.uit_zon_kwh:.1f} tegen {vb.uit_zon_kwh:.1f}, vol {vl.klaar_op}")
    controle("zon vanaf 50%: het net vult aan, maar het blijft vooral zon",
             0.3 < vl.uit_net_kwh < vl.uit_zon_kwh / 3, f"net {vl.uit_net_kwh:.2f}, zon {vl.uit_zon_kwh:.2f}")
    controle("zon vanaf 50%: de reden zegt wat er van het net bij komt",
             any("van het net erbij" in (r.reden or "") for r in vl.regels), "")
if (vl := v("modus-continu")):
    eerste = next((r for r in vl.regels if r.amps > 0), None)
    controle("modus continu: meteen bij het inpluggen laden", eerste is not None and eerste.tijd.hour == 7,
             f"{eerste.tijd if eerste else None}")
    controle("modus continu: vol op de eerste dag, met de zon erbovenop",
             vl.klaar_op is not None and vl.klaar_op.day == 7 and vl.uit_zon_kwh > 10,
             f"vol {vl.klaar_op}, zon {vl.uit_zon_kwh:.1f}")

# --- de batterij helpt de auto met wat er over is (v0.90.0) -----------------
# De bewoner van de eerste woning op 23-09-2026, naar evcc; de eigenaar: de nacht gaat
# voor, want "drie keer verlies".
def bat_eind(vl):
    return vl.bat_verloop[-1][3] if vl.bat_verloop else None


basis_bat = v("batterij-paal-laadt")
if (vl := v("batterij-helpt-auto")) and basis_bat:
    controle("helpen boven 40%: de accu gaf aan de auto, en de dag kostte minder",
             bat_eind(vl) < bat_eind(basis_bat) - 10 and vl.bat_kosten_met < basis_bat.bat_kosten_met,
             f"eind {bat_eind(vl):.0f}% tegen {bat_eind(basis_bat):.0f}%, €{vl.bat_kosten_met:.2f} tegen €{basis_bat.bat_kosten_met:.2f}")
    controle("helpen boven 40%: de auto is op tijd vol, zoals zonder", vl.klaar_op is not None and gehaald(vl), f"{vl.klaar_op}")
if (met := v("batterij-helpt-auto-nacht")) and (zonder := v("batterij-helpt-auto-zonder-nacht")):
    # Sinds v0.142.0 rekent de nachtbalans met het verlies van het ontladen alleen, en
    # niet meer met het hele verlies heen en terug; daarvoor hield hij ruim 2% te veel
    # over. Wat de strategie belooft: de accu haalt de ochtend zonder de bodem te raken.
    bodem_met = next((r[0] for r in met.bat_verloop if r[3] <= 5.5), None)
    bodem_zonder = next((r[0] for r in zonder.bat_verloop if r[3] <= 5.5), None)
    controle("nachtstrategie aan: de accu haalt de ochtend, met de strategie uit niet",
             bodem_met is None and bodem_zonder is not None and bat_eind(met) >= bat_eind(zonder),
             f"bodem {bodem_met} tegen {bodem_zonder}, eind {bat_eind(met):.1f}% tegen {bat_eind(zonder):.1f}%")
    controle("nachtstrategie aan: geen slinger rond de grens die 's nachts zakt",
             met.bat_wissels() <= 8, f"{met.bat_wissels()} wissels")
    controle("nachtstrategie uit: tot de eigen ondergrens en niet eronder",
             bat_eind(zonder) >= 4.5, f"{bat_eind(zonder):.1f}%")


# --- de batterij in het plan van de auto (v0.95.0) -----------------------------
# De bewoner van de eerste woning op 23-09-2026: "'wat gaat hij doen' zou moeten
# zien dat hij om 23 uur mee moet gaan helpen laden; de EV-laadplanning zou moeten
# weten dat de accu mee gaat helpen."
def naar_auto(vl):
    """Wat de batterij werkelijk aan de auto gaf: wat hij boven het huis afgaf terwijl de paal laadde."""
    return sum(max(0.0, min(r.paal_w, -bat_w - r.huis_w)) * vl.stap_uur / 1000
               for (_t, _n, bat_w, _s, _st), r in zip(vl.bat_verloop, vl.regels) if r.paal_w > 0 and bat_w < 0)


def plan_voor_laden(vl):
    eerste = next((i for i, r in enumerate(vl.regels) if r.paal_w > 0), None)
    return vl.regels[eerste - 1] if eerste else None


for naam in ("batterij-helpt-auto", "batterij-helpt-auto-nacht", "batterij-helpt-auto-zonder-nacht"):
    if not (vl := v(naam)):
        continue
    voor = plan_voor_laden(vl)
    echt = naar_auto(vl)
    print(f"  {naam}: plan vlak voor het laden {voor.accu_plan_kwh} kWh uit de accu, werkelijk {echt:.2f}")
    controle(f"{naam}: de paal en de batterij zeggen elke minuut hetzelfde",
             all(abs((r.accu_plan_kwh or 0.0) - (r.bat_auto_plan_kwh or 0.0)) < 0.02 for r in vl.regels
                 if r.accu_plan_kwh is not None),
             "")
    controle(f"{naam}: het plan wist het vooraf", (voor.accu_plan_kwh or 0.0) > 1.0, f"{voor.accu_plan_kwh}")
    if naam.endswith("nacht") and not naam.endswith("zonder-nacht"):
        # Met de nachtstrategie zakt de grens 's nachts als het huis minder vraagt
        # dan verwacht; het plan belooft dan minder dan er komt, nooit meer.
        controle(f"{naam}: het plan belooft niet meer dan er komt",
                 voor.accu_plan_kwh <= echt + 0.1, f"{voor.accu_plan_kwh} tegen {echt:.2f}")
    else:
        controle(f"{naam}: het plan klopt binnen tien procent met wat de auto kreeg",
                 abs(voor.accu_plan_kwh - echt) <= 0.1 * echt, f"{voor.accu_plan_kwh} tegen {echt:.2f}")

# --- voorrang bij zonoverschot (v0.92.0) --------------------------------------
# De bewoner van de eerste woning op 23-09-2026: "eerst moet de accu 40% vol zijn,
# daarna mag het zonoverschot naar de auto."
def auto_op(vl, tijd):
    uur, minuut = (int(x) for x in tijd.split(":"))
    return next((r.soc for r in vl.regels if r.tijd.hour == uur and r.tijd.minute == minuut), None)


if (auto_eerst := v("voorrang-auto-eerst")) and (accu_eerst := v("voorrang-accu-eerst")):
    print(f"  11:00 auto eerst: auto {auto_op(auto_eerst, '11:00'):.0f}%, accu {auto_eerst.bat_soc_op('11:00'):.0f}%; "
          f"accu eerst: auto {auto_op(accu_eerst, '11:00'):.0f}%, accu {accu_eerst.bat_soc_op('11:00'):.0f}%")
    controle("standaard: om 11:00 heeft de auto de ochtendzon gehad en de accu niet",
             auto_op(auto_eerst, "11:00") >= 50 and auto_eerst.bat_soc_op("11:00") <= 25,
             f"auto {auto_op(auto_eerst, '11:00')}, accu {auto_eerst.bat_soc_op('11:00')}")
    controle("accu eerst: om 11:00 zit de accu tegen de 50% en heeft de auto nog niets",
             accu_eerst.bat_soc_op("11:00") >= 40 and auto_op(accu_eerst, "11:00") <= 32,
             f"auto {auto_op(accu_eerst, '11:00')}, accu {accu_eerst.bat_soc_op('11:00')}")
    controle("accu eerst: daarna krijgt de auto de zon, en is hij dezelfde dag vol op zon",
             accu_eerst.klaar_op is not None and accu_eerst.klaar_op.day == 7 and accu_eerst.uit_net_kwh < 0.2,
             f"vol {accu_eerst.klaar_op}, net {accu_eerst.uit_net_kwh:.2f}")

# --- voorrang bij planningen (v0.93.0) ----------------------------------------
# De bewoner van de eerste woning op 23-09-2026: "eerst de auto volgens laadplanning,
# dan de accu; laadt de accu maar met 3500 W en heb ik nog ruimte op mijn
# aansluiting?" Twee goedkope uren, en auto en accu passen er samen niet in.
def auto_amps_op(vl, tijd):
    uur, minuut = (int(x) for x in tijd.split(":"))
    return next((r.amps for r in vl.regels if r.tijd.hour == uur and r.tijd.minute == minuut), None)


def accu_op(vl, tijd):
    uur, minuut = (int(x) for x in tijd.split(":"))
    return next((r[3] for r in vl.bat_verloop if r[0].hour == uur and r[0].minute == minuut and r[0].day == 8), None)


if (auto_eerst := v("planning-auto-eerst")) and (accu_eerst := v("planning-accu-eerst")):
    print(f"  00:30 auto eerst: {auto_amps_op(auto_eerst, '00:30')} A, accu om 02:00 {accu_op(auto_eerst, '02:00'):.0f}%; "
          f"accu eerst: {auto_amps_op(accu_eerst, '00:30')} A, accu om 02:00 {accu_op(accu_eerst, '02:00'):.0f}%")
    controle("auto eerst: in het goedkope uur laadt de auto op vol vermogen",
             auto_amps_op(auto_eerst, "00:30") == 16, f"{auto_amps_op(auto_eerst, '00:30')} A")
    controle("accu eerst: dan krijgt de accu de ruimte en de auto wat er over is",
             auto_amps_op(accu_eerst, "00:30") < 10 and accu_op(accu_eerst, "02:00") > accu_op(auto_eerst, "02:00") + 10,
             f"{auto_amps_op(accu_eerst, '00:30')} A, accu {accu_op(accu_eerst, '02:00'):.0f}% tegen {accu_op(auto_eerst, '02:00'):.0f}%")
    for vl in (auto_eerst, accu_eerst):
        naam = vl.scenario.naam
        controle(f"{naam}: de klaar-tijd blijft heilig, ook met de accu bovenaan", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
        l3 = max((r.fase_amps[2] for r in vl.regels if r.fase_amps and len(r.fase_amps) > 2), default=0.0)
        controle(f"{naam}: fase 3 blijft onder de zekering min de marge", l3 <= 23.5, f"{l3:.1f} A")

# --- een apparaat dat aan en uit gaat terwijl de auto laadt (v0.102.2) ----------

print("=== een apparaat dat aan en uit gaat, en een paal die stopt naast een batterij ===")
# De eigenaar op 30-09-2026: een apparaat van zo'n 10 A op één fase dat om de tien
# tot twintig seconden aan en uit ging. De coach zakte van 16 naar 12 A en ging
# een minuut later op één meting in een dal terug naar 16, en dat bleef hij doen:
# in dit huis achttien keer in twintig minuten. Omhoog gaat nu alleen als de
# hoogste meting van het venster ook past.
if (vl := v("puls-tijdens-snelladen")):
    limieten = [(t, d.get("current")) for t, dienst, d in vl.opdrachten if dienst == "set_charger_dynamic_limit"]
    tijdens = [(t, a) for t, a in limieten if "12:20" <= f"{t:%H:%M}" < "12:40"]
    na = [(t, a) for t, a in limieten if f"{t:%H:%M}" >= "12:40"]
    print(f"  puls: limieten {[(f'{t:%H:%M:%S}', a) for t, a in limieten if f'{t:%H:%M}' >= '12:20']}")
    controle("puls: hij zakt één keer voor de zekering, en daar blijft het bij",
             len(tijdens) == 1 and tijdens[0][1] < 16, f"{[(f'{t:%H:%M:%S}', a) for t, a in tijdens]}")
    controle("puls: is het apparaat uit, dan staat hij binnen drie minuten weer op 16 A",
             bool(na) and na[0][1] == 16 and f"{na[0][0]:%H:%M}" <= "12:43", f"{[(f'{t:%H:%M:%S}', a) for t, a in na]}")
    # Na de eerste keer hoort de fase onder de zekering min de marge te blijven:
    # 25 A min 3 A, en een halve ampère voor de meter die hele ampères meldt.
    top = max((max(r.fase_amps) for r in vl.regels if "12:21" <= f"{r.tijd:%H:%M}" < "12:40"), default=0.0)
    controle("puls: en de zware fase blijft intussen onder de zekering min de marge", top <= 22.5, f"{top:.1f} A")
    redenen = sorted({r.reden for r in vl.regels if "12:22" <= f"{r.tijd:%H:%M}" < "12:40" and r.regel == "boost"})
    controle("puls: de kaart zegt dat de zekering het is, niet 'ongeacht de prijs'",
             bool(redenen) and all("onder je zekering" in reden for reden in redenen), f"{redenen}")
    controle("puls: de auto raakt gewoon vol", vl.klaar_op is not None, f"{vl.klaar_op}")

# Een auto die blijvend 1,5 A minder neemt dan de limiet (v0.113.1). Vóór die
# uitgave bleef hij na de oven de hele beurt op 12 A, en tijdens de oven stond
# de zware fase op 22,9 A: boven de zekering min de marge, omdat de rail de
# paal 1,5 A meer toerekende dan hij trok.
if (vl := v("snelladen-stekker-eruit")):
    # Een klantwoning op 20-11-2026 (v0.257.0): klaar en twee tellen later de kabel eruit is geen auto die niet vol is.
    stekker_se = [(f"{t:%H:%M:%S}", m[:60]) for t, m in vl.meldingen]
    print(f"  snelladen-stekker-eruit: {stekker_se}")
    controle("snelladen-stekker-eruit: geen melding over een herstart, wel dat hij afgekoppeld is",
             not meldingen(vl, "opnieuw gestart") and len(meldingen(vl, "afgekoppeld")) == 1, f"{stekker_se}")
for naam_hk in ("batterij-handkeuze", "batterij-handkeuze-herstart"):
    if (vl := v(naam_hk)):
        # De bewoner zet de Anker zelf op Custom Mode (v0.258.0): laten staan, één keer zeggen, en weer als hij terugzet.
        zelf_hk = meldingen(vl, "zelf op Custom mode")
        weer_hk = meldingen(vl, "stuurt Thuisbatterij weer")
        tussen_hk = [(t, m) for t, m in vl.bat_modi if t.strftime("%H:%M") >= "19:48" and t.strftime("%H:%M") < "21:30"]
        print(f"  {naam_hk}: {len(zelf_hk)} keer 'zelf op', {len(weer_hk)} keer 'weer', geschreven ertussen {tussen_hk}")
        controle(f"{naam_hk}: de keuze van de bewoner blijft staan, één melding, en hij zegt het als hij weer stuurt",
                 len(zelf_hk) == 1 and len(weer_hk) == 1 and not tussen_hk
                 and not meldingen(vl, "Iets anders stuurt"), f"{[m[:60] for _t, m in vl.meldingen]} {tussen_hk}")
if (vl := v("auto-neemt-minder")):
    limieten = [(t, d.get("current")) for t, dienst, d in vl.opdrachten if dienst == "set_charger_dynamic_limit"]
    print(f"  neemt minder: limieten {[(f'{t:%H:%M:%S}', a) for t, a in limieten]}")
    na = [(t, a) for t, a in limieten if f"{t:%H:%M}" >= "12:30"]
    controle("neemt minder: na de oven staat hij binnen drie minuten weer op 16 A",
             bool(na) and na[0][1] == 16 and f"{na[0][0]:%H:%M}" <= "12:33", f"{[(f'{t:%H:%M:%S}', a) for t, a in na]}")
    top = max((max(r.fase_amps) for r in vl.regels if "12:17" <= f"{r.tijd:%H:%M}" < "12:30"), default=0.0)
    controle("neemt minder: tijdens de oven blijft de zware fase onder de zekering min de marge",
             top <= 22.0, f"{top:.1f} A")

# De zekering: omlaag snel (v0.218.0). In een klantwoning op 05-11-2026 stond fase 3 bijna een minuut boven de grens;
# de meter meldde elke 14 s, en de mediaan over anderhalve minuut had pas na de helft van het venster de meerderheid.
# Voor v0.218.0 hier 70 s per sprong; nu twee metingen. Met hele ampères sinds v0.221.0 hoogstens 15 s: de eerste
# meting telt niet meer zonder een tweede of een stand die anderhalf tempo van de meter (5 s) blijft staan, en het
# huis rekent in stappen van 5 s. Tot dan telde de eerste meting rauw, en dat zette de paal ook op een uitschieter
# omlaag (`uitschieter-hele-amps`).
for naam, per_sprong in (("zekering-sprong", 28), ("zekering-sprong-hele-amps", 15)):
    if (vl := v(naam)):
        boven = [r.tijd for r in vl.regels if max(r.fase_amps) > vl.scenario.zekering]
        blokken = []
        for t in boven:
            if not blokken or (t - blokken[-1][-1]).total_seconds() > 60:
                blokken.append([])
            blokken[-1].append(t)
        duur = [round(len(b) * vl.stap_uur * 3600) for b in blokken]
        print(f"  {naam}: boven de zekering per sprong {duur} s")
        controle(f"{naam}: per sprong hoogstens {per_sprong} s boven de zekering, en het laden gaat door",
                 len(duur) == 2 and max(duur) <= per_sprong and vl.geladen_kwh > 5, f"{duur} {vl.geladen_kwh:.1f} kWh")

# Eén meting is geen sprong (v0.221.0). In een klantwoning in de nacht van 12 op 13-11-2026 ging de paal twaalf keer op
# één meting van 16 naar 9 A, en de bus klom daarna steeds pas na tien minuten weer op: om 07:00 op 91%. Alleen bij
# de herstart van 03:00 mag de eerste meting nog tellen, want dan weet de coach niets van daarvoor.
if (vl := v("uitschieter-hele-amps")) and (zonder := v("uitschieter-hele-amps-zonder")):
    lim = [(t, d.get("current")) for t, dienst, d in vl.opdrachten if dienst == "set_charger_dynamic_limit"]
    # Elke stap omlaag in de minuut na een uitschieter (om het hele en het halve uur), behalve bij de herstart.
    omlaag = [f"{t:%H:%M:%S}" for (t, a), (_, b) in zip(lim[1:], lim)
              if a is not None and b is not None and 0 < a < b and b >= 14 and t.minute % 30 == 0
              and f"{t:%H:%M}" != "03:00"]
    print(f"  uitschieter: omlaag {omlaag}, vol om {vl.klaar_op:%H:%M:%S} (zonder uitschieter {zonder.klaar_op:%H:%M:%S})")
    controle("uitschieter: de paal gaat niet omlaag op één meting, behalve vlak na de herstart",
             not omlaag, f"{omlaag}")
    controle("uitschieter: de bus is een uur voor de klaar-tijd vol, zoals zonder de uitschieters (eis 2)",
             gehaald(vl) and vl.klaar_op is not None and f"{vl.klaar_op:%H:%M}" <= "06:00", f"{vl.klaar_op}")

# De voorzichtige zon (v0.219.0) neemt alleen laden weg dat er voor de zon van straks was. Op de ochtend van 11-11
# laadt de Anker hier in het goedkope uur voor 06:00 voor de avond; dat blijft, met en zonder gemeten dagen.
if (vl := v("anker-ochtend")) and (zonder := v("anker-ochtend-zonder")) and (helder := v("anker-ochtend-helder")):
    def na_zes(x):
        return sum(1 for r in x.bat_verloop if r[0].hour >= 6 and r[2] > 100 and r[1] > 100)
    print(f"  anker-ochtend: net in de accu {vl.bat_afname_kwh:.2f} kWh (zonder dagen {zonder.bat_afname_kwh:.2f}, "
          f"helder {helder.bat_afname_kwh:.2f}); stappen van het net na 06:00: {na_zes(vl)}")
    controle("anker-ochtend: het laden voor de avond in het goedkope uur blijft, met en zonder gemeten dagen",
             abs(vl.bat_afname_kwh - zonder.bat_afname_kwh) < 0.2 and vl.bat_afname_kwh > 3 and na_zes(vl) <= na_zes(zonder),
             f"{vl.bat_afname_kwh:.2f} {zonder.bat_afname_kwh:.2f}")

# Dezelfde dag om 13:39:54: de auto was klaar, de laatste meterwaarde zei nog
# 7,3 kW afname, en de regelaar zette de batterij daarop in dezelfde seconde op
# ontladen op vol vermogen: een paar seconden 4,2 kW het net op. In dit huis
# acht seconden 2,25 kW. De batterij wacht nu op een meting van na het stoppen.
if (vl := v("batterij-paal-stopt")):
    klaar = next((r.tijd for r in vl.regels if r.regel == "complete"), None)
    erna = [(t, w) for t, w in vl.bat_opdrachten if klaar is not None and t >= klaar - virtueel.dt.timedelta(seconds=5)]
    naar_net = min((rij[1] for rij in vl.bat_verloop if klaar is not None and rij[0] >= klaar), default=0.0)
    print(f"  paal stopt om {klaar:%H:%M:%S}: opdrachten {[(f'{t:%H:%M:%S}', round(w)) for t, w in erna[:3]]}, "
          f"laagste meterstand daarna {naar_net:.0f} W")
    controle("paal stopt: de batterij ontlaadt niet op de meterwaarde van voor het stoppen",
             bool(erna) and all(w > -1000 for _, w in erna), f"{[(f'{t:%H:%M:%S}', round(w)) for t, w in erna[:4]]}")
    controle("paal stopt: er gaat daarna niets van de batterij het net op", naar_net > -100, f"{naar_net:.0f} W")
    controle("paal stopt: binnen een kwartminuut voedt hij het huis weer",
             bool(erna) and erna[0][1] < -100 and erna[0][0] - klaar <= virtueel.dt.timedelta(seconds=15),
             f"{[(f'{t:%H:%M:%S}', round(w)) for t, w in erna[:2]]}")

# De eigenaar op 11-10-2026: een paar honderd watt zon, die de thuisbatterij in zijn eigen
# stand van het dak laadde, opende bij een vast contract drie keer een uur van het net
# en liet de bus steeds wekken. Sinds v0.109.0 telt het lopende uur pas vanaf een
# kwart van de ondergrens (`ZON_AANDEEL`). Met v0.108.4 gaf dit scenario 4 wissels,
# 1,1 kWh zon en 12,0 kWh van het net, € 3,62, 10,9 A op de zwaarste fase; nu 2
# wissels, alles na 20:00, € 3,68, 7,4 A.
if (vl := v("vast-kruimelzon")):
    voor_avond = vl.net_kwh_tussen("15:00", "20:00")
    print(f"  kruimelzon: {vl.wissels()} wissels, {voor_avond:.2f} kWh van het net voor 20:00, "
          f"€{vl.kosten:.2f} tegen optimum €{vl.optimum or 0:.2f}, zware fase {vl.hoogste_fase:.1f} A")
    controle("kruimelzon: een paar honderd watt zon wekt de bus niet: hij gaat één keer aan en uit",
             vl.wissels() <= 2, f"{vl.wissels()} wissels")
    controle("kruimelzon: vóór 20:00 niets van het net (eis 4)", voor_avond < 0.1, f"{voor_avond:.2f} kWh")
    controle("kruimelzon: de klaar-tijd gehaald", gehaald(vl), f"{vl.soc_bij_klaar_tijd}")
    controle("kruimelzon: en het kost niet meer dan het optimum met een dubbeltje marge",
             vl.optimum is not None and vl.kosten <= vl.optimum + 0.10, f"€{vl.kosten:.2f} tegen €{vl.optimum}")

# Een Growatt met een laadschema (v0.150.0). De eigenaar op 22-10-2026: de Growatt sturen
# vanuit de coach, universeel en zelflerend; in de klantwoning eerst in de schaduw. Wat de
# bewoner merkt: één schema per nacht, rustig laden in vazio, en overdag het huis uit de
# batterij. Bij de bouw gaf dit scenario eerst 49 schrijfacties in 38 uur (het eind schoof
# elk kwartier, de stopgrens zette hem uit en weer aan); nu drie.
if (vl := v("growatt-bihorario")):
    # Vol in zijn vak (v0.285.0): tot het eind van het vak vasthouden, niet "nul op de meter" (de klantwoning, 18-12-2026).
    vak_bh = [(t.strftime("%H:%M"), r[:40]) for t, r in vl.bat_redenen
              if bat_moment(vl, "02:00") <= t < bat_moment(vl, "09:01")]
    print(f"  growatt-bihorario: in en na het vak {vak_bh}")
    controle("growatt-bihorario: vol in het vak heet vasthouden tot 09:00, en pas daarna nul op de meter",
             any(r.startswith("Hij is vol tot 100%") for _, r in vak_bh)
             and not any("nul" in r for k, r in vak_bh if k < "09:00") and vak_bh[-1][0] == "09:00"
             and "nul" in vak_bh[-1][1], f"{vak_bh}")
    print(f"  growatt: {len(vl.gw_schrijf)} schrijfacties, {vl.gw_gefaald} gefaald: "
          f"{[(f'{t:%a %H:%M}', aan, pct, stop, vak) for t, aan, pct, stop, vak in vl.gw_schrijf]}")
    # Van het net: hij laadt terwijl het huis van het net haalt.
    laden = [r for r in vl.bat_verloop if r[2] > 100 and r[1] > 100]
    buiten = [r for r in laden if 9 <= r[0].hour < 23]
    print(f"  growatt: geladen {sum(r[2] for r in laden) * vl.stap_uur / 1000:.1f} kWh, waarvan buiten vazio "
          f"{sum(r[2] for r in buiten) * vl.stap_uur / 1000:.2f}; kosten €{vl.bat_kosten_met:.2f} tegen "
          f"€{vl.bat_kosten_zonder:.2f} zonder batterij")
    controle("growatt: hooguit vier schrijfacties in een dag en een nacht, en geen die faalt",
             len(vl.gw_schrijf) <= 4 and vl.gw_gefaald == 0, f"{len(vl.gw_schrijf)} {vl.gw_gefaald}")
    # Sinds v0.152.0 aan het eind van vazio, zo laat als het kan (de eigenaar op 23-10-2026: "de
    # laatste 2 uur van de goedkope uren de accu vol laden"), en een vak dat loopt blijft lopen.
    controle("growatt: het schema voor de nacht ligt aan het eind van vazio, tot 09:00, en begint na 23:00",
             any(aan and len(vak) == 1 and vak[0][1] == "09:00" and vak[0][0] < "09:00" for _, aan, _, _, vak in vl.gw_schrijf),
             f"{vl.gw_schrijf}")
    ontladen = [r for r in vl.bat_verloop if r[2] < -100 and (r[0].hour >= 23 or r[0].hour < 9)]
    controle("growatt: in vazio geeft de batterij het huis (bijna) niets",
             sum(-r[2] for r in ontladen) * vl.stap_uur / 1000 < 0.2, f"{len(ontladen)} minuten")
    controle("growatt: hij laadt alleen in vazio", not buiten, f"{len(buiten)} minuten")
    controle("growatt: rustig, op hooguit de helft van zijn vermogen",
             max((r[2] for r in laden), default=0) <= 0.5 * 7800, f"{max((r[2] for r in laden), default=0):.0f} W")
    om9 = next((r[3] for r in vl.bat_verloop if r[0] >= bat_moment(vl, "09:00")), None)
    controle("growatt: om 09:00 is hij vol voor de dure dag", om9 is not None and om9 >= 95, f"{om9}")
    controle("growatt: het kost minder dan zonder batterij", vl.bat_kosten_met < vl.bat_kosten_zonder - 0.5,
             f"€{vl.bat_kosten_met:.2f} tegen €{vl.bat_kosten_zonder:.2f}")
    controle("growatt: geen melding naar de telefoon", not vl.meldingen, f"{vl.meldingen}")
# Een laadschema van iemand anders (v0.215.0): om 23:30 zet iemand een vak 01:00-07:00 tot 100% in de Growatt.
if (vr := v("growatt-vreemd")) and (gz := v("growatt-zon")):
    schrijf_vr = [(w[0].strftime("%a %H:%M"), w[1]) for w in vr.gw_schrijf]
    print(f"  growatt-vreemd: {schrijf_vr}, net in de accu {vr.bat_afname_kwh:.2f} kWh tegen {gz.bat_afname_kwh:.2f}")
    controle("growatt-vreemd: binnen het uur weer uit, voor het vak om 01:00 begint",
             any(not aan and w[0].strftime("%a") == "Thu" and "23:30" <= w[0].strftime("%H:%M") <= "23:59"
                 for w, aan in zip(vr.gw_schrijf, [x[1] for x in vr.gw_schrijf])), f"{schrijf_vr}")
    controle("growatt-vreemd: de accu laadt niet meer van het net dan zonder dat vak",
             abs(vr.bat_afname_kwh - gz.bat_afname_kwh) < 0.05, f"{vr.bat_afname_kwh:.2f} tegen {gz.bat_afname_kwh:.2f}")

# Eerst herstellen, dan sturen (v0.217.0): na een herstart om 23:00 is de zonvoorspeller er een minuut later.
# Bij de bouw: 5,95 kWh van het net in de accu en € 1,10, net als zonder herstart; komt hij niet terug,
# dan rekende de coach tot v0.274.0 met de schatting uit een donkere week: 14,88 kWh en € 2,52. Nu met de
# laatste kromme van de voorspeller: 5,95 kWh en € 1,10.
if (vo := v("growatt-opstart")) and (vn := v("growatt-opstart-nooit")):
    voor5 = [w for w in vo.gw_schrijf if w[0] < bat_moment(vo, "05:00")]
    print(f"  growatt-opstart: {vo.bat_afname_kwh:.2f} kWh €{vo.bat_kosten_met:.2f}, nooit terug: "
          f"{vn.bat_afname_kwh:.2f} kWh €{vn.bat_kosten_met:.2f}; {[(f'{w[0]:%a %H:%M}', w[2], w[3]) for w in voor5]}")
    controle("growatt-opstart: de voorspeller een minuut later terug, dus voor het vak van 05:00 het plan met zijn zon",
             voor5 and voor5[-1][3] == 32 and voor5[-1][4] == [("07:00", "09:00")], f"{voor5[-1:]}")
    # Komt hij niet terug, dan sinds v0.274.0 de laatste kromme van de voorspeller van voor de herstart
    # (`_zon_laatste`), en niet de schatting uit de donkere week. Tot dan: 14,88 kWh en € 2,52.
    controle("growatt-opstart-nooit: met de laatste kromme van de voorspeller net zo weinig van het net als wanneer hij terugkomt",
             vn.bat_afname_kwh <= vo.bat_afname_kwh + 0.2 and vn.bat_kosten_met <= vo.bat_kosten_met + 0.02,
             f"{vn.bat_afname_kwh:.2f} kWh €{vn.bat_kosten_met:.2f} tegen {vo.bat_afname_kwh:.2f} kWh €{vo.bat_kosten_met:.2f}")
    # Punt 2 (v0.253.0): niets in de Growatt op de schatting zolang de voorspeller eraan komt. Tot v0.252.0 stond er om
    # 23:00 een vak 05:00-09:00 tot 64% in, een minuut later vervangen.
    # Sinds v0.285.0 weet hij na de herstart wat er om 22:30 in kwam (tot 32%): dat laat hij staan, in plaats van het om
    # 23:01 opnieuw te schrijven. Wat hij vóór het vak nog schrijft, is pas na de voorspeller en ook tot 32%.
    na = [w for w in vo.gw_schrijf if bat_moment(vo, "23:00") <= w[0] < bat_moment(vo, "05:00")]
    controle("growatt-opstart: na de herstart niets op de schatting: het schema van 22:30 blijft, of een nieuw na 23:01 tot 32%",
             all(w[0] >= bat_moment(vo, "23:01") and w[3] == 32 for w in na), f"{na[:1]}")
    na = [w for w in vn.gw_schrijf if bat_moment(vn, "23:00") <= w[0] < bat_moment(vn, "05:00")]
    controle("growatt-opstart-nooit: komt hij niet, dan niets op de schatting (64%): het schema van 22:30 blijft, of na de "
             "wachttijd een schema met de laatste kromme van de voorspeller, tot 32%",
             all(w[0] >= bat_moment(vn, "23:05") and w[3] == 32 for w in na)
             and [w[3] for w in vn.gw_schrijf if w[0] < bat_moment(vn, "05:00")][-1] == 32, f"{na[:1]}")

# Het raster na een herstart (v0.253.0, `OPSTART` in scenarios.py): wachten op de voorspeller kost niets en de
# klaar-tijd blijft gehaald, met de voorspeller na 5 minuten terug of nooit, in vier vormen.
for vorm in ("growatt", "batterij", "paal", "vaatwasser"):
    if not (vz := v(f"opstart-{vorm}-zonder")):
        continue
    for later in ("5min", "nooit"):
        if not (vl := v(f"opstart-{vorm}-{later}")):
            continue
        kosten = vl.betaald + vl.bat_kosten_met + vl.vw_betaald
        zonder = vz.betaald + vz.bat_kosten_met + vz.vw_betaald
        # Een batterij met een voorspeller die nooit terugkomt rekent sinds v0.274.0 met de laatste kromme van die
        # voorspeller (`_zon_laatste`), niet met de schatting uit een donkere week. Tot dan: € 2,52 tegen € 1,10
        # (growatt) en € 0,17 tegen € -0,32 (batterij).
        print(f"  opstart-{vorm}-{later}: €{kosten:.2f} tegen €{zonder:.2f} zonder herstart")
        controle(f"opstart-{vorm}-{later}: niet duurder dan zonder herstart",
                 kosten <= zonder + 0.02, f"€{kosten:.2f} tegen €{zonder:.2f}")
        controle(f"opstart-{vorm}-{later}: de klaar-tijd gehaald",
                 gehaald(vl) and (vl.scenario.vaatwasser is None or (vl.vw_klaar is not None
                                                                     and vl.vw_klaar <= bat_moment(vl, "17:00"))),
                 f"{vl.soc_bij_klaar_tijd} {vl.vw_klaar}")

if (vl := v("growatt-zon")):
    print(f"  growatt-zon: {[(f'{t:%a %H:%M}', aan, pct, stop, vak) for t, aan, pct, stop, vak in vl.gw_schrijf]}")
    nacht = [r for r in vl.bat_verloop if r[2] > 100 and r[1] > 100 and r[0] < bat_moment(vl, "09:00")]
    controle("growatt-zon: de zon van morgen vult hem, dus de eerste nacht niets van het net",
             not nacht, f"{len(nacht)} minuten")
    # De volgende avond houdt hij vast wat de zon erin stopte (v0.155.0); dat is de nacht erna.
    controle("growatt-zon: en daarvoor hooguit twee schrijfacties",
             len([w for w in vl.gw_schrijf if w[0] < bat_moment(vl, "09:00")]) <= 2, f"{vl.gw_schrijf}")
# Zonder zonvoorspeller, alleen het weer van Home Assistant (v0.151.0): de zon van morgen uit
# de eigen opwek. Bij de bouw: de eerste nacht niets van het net, € 0,63 tegen € 2,62 zonder
# batterij; dezelfde dag als `growatt-zon`, waar de voorspeller van het dashboard het zei.
if (vl := v("growatt-eigen-zon")):
    nacht = [r for r in vl.bat_verloop if r[2] > 100 and r[1] > 100 and r[0] < bat_moment(vl, "09:00")]
    print(f"  growatt-eigen-zon: {[(f'{t:%a %H:%M}', aan, pct) for t, aan, pct, _, _ in vl.gw_schrijf]}, "
          f"€{vl.bat_kosten_met:.2f} tegen €{vl.bat_kosten_zonder:.2f}")
    controle("growatt-eigen-zon: zonder voorspeller ziet hij de zon van morgen in zijn eigen opwek, en laadt hij "
             "de eerste nacht niets van het net", not nacht, f"{len(nacht)} minuten")
    controle("growatt-eigen-zon: en dat kost minder dan zonder batterij", vl.bat_kosten_met < vl.bat_kosten_zonder,
             f"€{vl.bat_kosten_met:.2f} tegen €{vl.bat_kosten_zonder:.2f}")
# Vasthouden (v0.155.0). De eigenaar op 23-10-2026: "pas als het dure uur in gaat dan pas
# ontladen", en bij twee prijzen "op de dure prijs weer nul op de meter". Bij de bouw: € 1,75
# tegen € 1,82 zonder vasthouden, in vazio 0,0 kWh uit de batterij tegen 2,3 kWh.
if (vl := v("growatt-vasthouden")):
    vazio = [r for r in vl.bat_verloop if bat_moment(vl, "23:00") <= r[0] < bat_moment(vl, "09:00")]
    uit = sum(-r[2] for r in vazio if r[2] < -100) * vl.stap_uur / 1000
    duur = [r for r in vl.bat_verloop if bat_moment(vl, "21:30") <= r[0] < bat_moment(vl, "23:00")]
    print(f"  growatt-vasthouden: {uit:.2f} kWh uit de batterij in vazio, €{vl.bat_kosten_met:.2f} tegen "
          f"€{vl.bat_kosten_zonder:.2f}; {[(f'{t:%a %H:%M}', aan, pct, stop, vak) for t, aan, pct, stop, vak in vl.gw_schrijf]}")
    controle("growatt-vasthouden: in vazio geeft de batterij het huis niets", uit < 0.1, f"{uit:.2f} kWh")
    controle("growatt-vasthouden: voor vazio, op de dure prijs, voedt hij het huis wel",
             any(r[2] < -100 for r in duur), f"{len(duur)} minuten")
    controle("growatt-vasthouden: hooguit vijf schrijfacties en geen die faalt",
             len(vl.gw_schrijf) <= 5 and vl.gw_gefaald == 0, f"{len(vl.gw_schrijf)} {vl.gw_gefaald}")
    controle("growatt-vasthouden: en het kost minder dan zonder batterij",
             vl.bat_kosten_met < vl.bat_kosten_zonder - 0.5, f"€{vl.bat_kosten_met:.2f} tegen €{vl.bat_kosten_zonder:.2f}")
# Vasthouden tot het laadvak begint (v0.293.0). Bij de bouw, de tweede avond: oud zes opdrachten tussen 22:31 en 23:00,
# om en om vasthouden en laden vanaf 05:45, en 0,35 kWh uit de accu in vazio; nu één, en 0,01 kWh.
if (vl := v("growatt-houden-tot-laden")):
    vazio = [r for r in vl.bat_verloop if bat_moment(vl, "+1 23:00") <= r[0] < bat_moment(vl, "+1 09:00")]
    uit = sum(-r[2] for r in vazio if r[2] < -100) * vl.stap_uur / 1000
    avond = [(f"{t:%a %H:%M}", aan, stop, vak) for t, aan, _, stop, vak in vl.gw_schrijf
             if bat_moment(vl, "+1 21:30") <= t < bat_moment(vl, "+1 05:30")]
    print(f"  growatt-houden-tot-laden: {uit:.2f} kWh uit de accu in de tweede vazio; de tweede avond {avond}")
    controle("growatt-houden-tot-laden: de tweede avond één opdracht, vasthouden, en niet om en om met laden",
             len(avond) == 1 and avond[0][2] < 30, f"{avond}")
    controle("growatt-houden-tot-laden: in de tweede vazio voedt de accu het huis niet, ook na de herstart", uit < 0.1,
             f"{uit:.2f} kWh")
    controle("growatt-houden-tot-laden: en daarna laadt hij vanaf het laadvak, zonder een opdracht die faalt",
             any(aan and stop >= 90 and t >= bat_moment(vl, "+1 05:00") for t, aan, _, stop, _ in vl.gw_schrijf)
             and vl.gw_gefaald == 0, f"{vl.gw_schrijf} {vl.gw_gefaald}")
for naam_gw in ("growatt-bihorario", "growatt-vasthouden"):
    if (vl := v(naam_gw)):
        # De klantwoning op 24-10-2026: elk kwartier wisselde het besluit tussen laden en vasthouden,
        # terwijl de Growatt gewoon zijn schema volgde. Het besluit volgt nu het schema (v0.156.0).
        stand_gw = [g for g in vl.geschiedenis if g.get("kind") == "besluit"
                    and g.get("rule") in ("netladen", "vasthouden", "nul")]
        print(f"  {naam_gw}: {len(stand_gw)} besluiten over de batterij: "
              f"{[(str(g.get('at'))[11:16], g.get('rule')) for g in stand_gw]}")
        controle(f"{naam_gw}: het besluit wisselt niet elk kwartier", len(stand_gw) <= 8, f"{len(stand_gw)}")
# Na het vak het schema eruit, ook als de stopgrens niet gehaald is (v0.174.0): het herhaalt zich
# elke dag. In de klantwoning stond het op 28-10-2026 na een vak dat op 98 eindigde bij stop 100
# nog bijna twee uur in de Growatt; hier bleef het in `growatt-bihorario` tot de volgende avond.
def _schema_na_vak(vl):
    """Elk vak dat langer dan een kwartier na zijn eind nog in de Growatt stond."""
    if not vl.gw_schrijf or not vl.bat_verloop:
        return []
    einde_run = vl.bat_verloop[-1][0]
    uit = []
    for i, (op, aan, _, _, vakken) in enumerate(vl.gw_schrijf):
        tot = vl.gw_schrijf[i + 1][0] if i + 1 < len(vl.gw_schrijf) else einde_run
        einden = [e for _, e in vakken if e != "23:59"]
        if not aan or not einden:
            continue
        laatste = max(einden)
        dag = op.replace(hour=0, minute=0, second=0, microsecond=0)
        while dag <= tot:
            eind = dag.replace(hour=int(laatste[:2]), minute=int(laatste[3:]))
            if op < eind and eind + dt.timedelta(minutes=15) < tot:
                uit.append((f"{eind:%a %H:%M}", f"{tot:%a %H:%M}"))
            dag += dt.timedelta(days=1)
    return uit


for naam_gw in ("growatt-bihorario", "growatt-herstart", "growatt-herstart-vak", "growatt-vasthouden", "growatt-ochtend",
                "growatt-ochtend-zonder-grens", "growatt-weigert", "growatt-terug-100", "growatt-zon"):
    if (vl := v(naam_gw)):
        blijft = _schema_na_vak(vl)
        controle(f"{naam_gw}: na het vak staat er binnen een kwartier niets van het net meer in de Growatt",
                 not blijft, f"{blijft}")
if (vl := v("growatt-schaduw")):
    zou = [g.get("message") or "" for g in vl.geschiedenis if "zou dit schrijven" in (g.get("message") or "")]
    print(f"  growatt-schaduw: {zou}")
    controle("growatt-schaduw: zonder het vinkje schrijft hij niets", not vl.gw_schrijf, f"{vl.gw_schrijf}")
    controle("growatt-schaduw: en zegt in de geschiedenis wat hij zou schrijven, kort voor vazio",
             any(re.search(r"laden van het net \d\d:\d\d-09:00,", m) for m in zou) and len(zou) <= 3, f"{zou}")

# De zon binnen het uur en een ondergrens aan bijladen (v0.160.0). De klantwoning op 26-10-2026:
# leeg om 21:30, een zonnige ochtend die het eerste dure uur bijna dekt. Bijladen levert dan een
# paar cent op; met de ondergrens van € 0,05 laat hij het, en hij schrijft het schema minder vaak.
def _nacht_net(vl):
    return sum(r[2] for r in vl.bat_verloop if r[0] < bat_moment(vl, "09:00") and r[2] > 0 and r[1] > 0) * vl.stap_uur / 1000


if (met_gr := v("growatt-ochtend")) and (zonder_gr := v("growatt-ochtend-zonder-grens")):
    print(f"  growatt-ochtend: met grens {_nacht_net(met_gr):.2f} kWh bijgeladen, €{met_gr.bat_kosten_met:.3f}, "
          f"{len(met_gr.gw_schrijf)} schrijfacties; zonder {_nacht_net(zonder_gr):.2f} kWh, "
          f"€{zonder_gr.bat_kosten_met:.3f}, {len(zonder_gr.gw_schrijf)} schrijfacties")
    controle("growatt-ochtend: zonder grens laadt hij 's nachts bij voor het dure uur", _nacht_net(zonder_gr) > 0.5,
             f"{_nacht_net(zonder_gr):.2f} kWh")
    controle("growatt-ochtend: met de grens van € 0,05 niet", _nacht_net(met_gr) < 0.05, f"{_nacht_net(met_gr):.2f} kWh")
    controle("growatt-ochtend: en dat kost minder dan de grens", met_gr.bat_kosten_met - zonder_gr.bat_kosten_met < 0.05,
             f"€{met_gr.bat_kosten_met:.3f} tegen €{zonder_gr.bat_kosten_met:.3f}")
    controle("growatt-ochtend: met de grens hooguit twee schrijfacties", len(met_gr.gw_schrijf) <= 2 and met_gr.gw_gefaald == 0,
             f"{len(met_gr.gw_schrijf)}")

# De zon die de verwachting niet zag (v0.193.0). Een klantwoning op 03-11-2026: de accu ging 's nachts van het net
# naar 100% op een verwachting van 16,6 kWh, het dak gaf er ruim twee keer zoveel. Met de gemeten dagen in de
# opslag laadt hij minder van het net, en is de dag goedkoper; met een reeks die te hoog zat precies als zonder.
if ((zonder_zo := v("growatt-zon-onzeker-zonder")) and (met_zo := v("growatt-zon-onzeker"))
        and (hoog_zo := v("growatt-zon-te-hoog"))):
    print(f"  zon onzeker: van het net 's nachts zonder {_nacht_net(zonder_zo):.2f} kWh (€{zonder_zo.bat_kosten_met:.2f}), "
          f"met de gemeten dagen {_nacht_net(met_zo):.2f} kWh (€{met_zo.bat_kosten_met:.2f}), "
          f"met een verwachting die te hoog zat {_nacht_net(hoog_zo):.2f} kWh (€{hoog_zo.bat_kosten_met:.2f})")
    controle("zon onzeker: zonder gemeten dagen laadt hij 's nachts van het net", _nacht_net(zonder_zo) > 3.0,
             f"{_nacht_net(zonder_zo):.2f} kWh")
    controle("zon onzeker: met de gemeten dagen minstens 1 kWh minder van het net",
             _nacht_net(met_zo) < _nacht_net(zonder_zo) - 1.0, f"{_nacht_net(met_zo):.2f} tegen {_nacht_net(zonder_zo):.2f}")
    controle("zon onzeker: en de dag kost minder", met_zo.bat_kosten_met < zonder_zo.bat_kosten_met - 0.10,
             f"€{met_zo.bat_kosten_met:.3f} tegen €{zonder_zo.bat_kosten_met:.3f}")
    controle("zon onzeker: zat de verwachting te hoog, dan laadt hij niet minder dan zonder",
             abs(_nacht_net(hoog_zo) - _nacht_net(zonder_zo)) < 0.01, f"{_nacht_net(hoog_zo):.2f} tegen {_nacht_net(zonder_zo):.2f}")

if (zonder_zs := v("growatt-zon-onzeker-zonder")) and (soort_zs := v("growatt-zon-soort")):
    # Een marge per soort dag (v0.260.0): morgen is bewolkt voorspeld, dus telt hij de bewolkt voorspelde dagen, die twee
    # keer zoveel gaven. Met één marge over alle dagen (v0.259.0) laadde hij hier 3,58 kWh voor € 1,235.
    zin_zs = [r for _t, r in soort_zs.bat_redenen if "dagen met een verwachting als deze" in r]
    print(f"  zon per soort dag: 's nachts {_nacht_net(soort_zs):.2f} kWh (€{soort_zs.bat_kosten_met:.3f}), zonder gemeten "
          f"dagen {_nacht_net(zonder_zs):.2f} kWh (€{zonder_zs.bat_kosten_met:.3f}); {zin_zs[:1]}")
    controle("zon per soort dag: minder van het net dan zonder gemeten dagen, en goedkoper",
             _nacht_net(soort_zs) < _nacht_net(zonder_zs) - 1.0 and soort_zs.bat_kosten_met < 1.15,
             f"{_nacht_net(soort_zs):.2f} {soort_zs.bat_kosten_met:.3f}")
    controle("zon per soort dag: de kaart zegt dat hij met de dagen met een verwachting als deze rekent", bool(zin_zs), "")

if (vl := v("growatt-paal-laadt")):
    # Een batterij met een laadschema helpt de auto zelf mee (v0.261.0): de kaart zegt dat, en niet "geeft niets af".
    uit_pl = sum(max(0.0, -w) * vl.stap_uur / 1000 for nu, _n, w, _s, _st in vl.bat_verloop if nu.hour >= 14)
    niets_pl = [(t, r) for t, r in vl.bat_redenen if "geeft niets af" in r]
    eerlijk_pl = [(t, r) for t, r in vl.bat_redenen if "laadschema helpt de batterij de auto zelf mee" in r]
    print(f"  growatt-paal-laadt: na 14:00 {uit_pl:.2f} kWh uit de batterij, {len(eerlijk_pl)} keer de eerlijke zin")
    controle("growatt-paal-laadt: de Growatt helpt de auto, en de kaart zegt nergens dat hij niets afgeeft",
             uit_pl > 1.0 and eerlijk_pl and not niets_pl, f"{niets_pl[:2]}")

# De paal meldt een auto die weg is (v0.208.0). Een Alfen in een klantwoning op 07-11-2026 bleef "auto
# aangesloten" melden nadat de Tesla wegreed; om 02:20 kwam de kritieke melding dat hij geen stroom afnam.
if (weg_a := v("alfen-auto-weg")) and (gast_a := v("alfen-auto-weg-gast")):
    print(f"  auto weg: {weg_a.geladen_kwh:.1f} kWh, meldingen {[m for _, m in weg_a.meldingen]}")
    print(f"  gastauto: {gast_a.geladen_kwh:.1f} kWh, meldingen {[m for _, m in gast_a.meldingen]}")
    controle("alfen-auto-weg: geen kritieke 'geen stroom af' over een auto die er niet is",
             not meldingen(weg_a, "geen stroom af"), f"{meldingen(weg_a, 'geen stroom af')}")
    controle("alfen-auto-weg: één gewone melding dat hij niet thuis is", len(meldingen(weg_a, "is niet thuis")) == 1,
             f"{meldingen(weg_a, 'is niet thuis')}")
    na_weg = [r for r in weg_a.regels if r.tijd >= weg_a.regels[0].tijd.replace(hour=15, minute=40)]
    controle("alfen-auto-weg: na het wegrijden trekt de paal niets", na_weg and all(r.paal_w < 50 for r in na_weg),
             f"{max((r.paal_w for r in na_weg), default=None)}")
    controle("alfen-auto-weg: het besluit zegt waarom", any("is niet thuis" in r.reden for r in na_weg), "")
    controle("alfen-auto-weg: de paal niet opnieuw gestart voor een auto die wegreed",
             not meldingen(weg_a, "en dat is niet vol"), f"{meldingen(weg_a, 'en dat is niet vol')}")
    controle("alfen-auto-weg-gast: de gastauto laadt", gast_a.geladen_kwh > weg_a.geladen_kwh + 5,
             f"{gast_a.geladen_kwh:.1f} tegen {weg_a.geladen_kwh:.1f}")
    # Twee keer "niet thuis": om 15:48 de paal die hangt, en om 22:10 de gastauto die tien minuten op het
    # goedkope uur wacht terwijl op de kaart de eigen auto gekozen is. Dat is wat de melding zegt: kies hem.
    controle("alfen-auto-weg-gast: één melding per aansluiting, geen kritiek, 'laadt weer' niet op de telefoon",
             [t.strftime("%H:%M") for t, m in gast_a.meldingen if "is niet thuis" in m] == ["15:48", "22:10"]
             and not meldingen(gast_a, "laadt weer") and not meldingen(gast_a, "geen stroom af"),
             f"{[(t.strftime('%H:%M'), m[:40]) for t, m in gast_a.meldingen]}")

# Weg is ver weg (v0.213.0): een tracker die op de oprit al `not_home` zegt, telt als thuis.
if (oprit_a := v("alfen-auto-oprit")) and (weg_a := v("alfen-auto-weg")):
    print(f"  oprit: {oprit_a.geladen_kwh:.1f} kWh, meldingen {[(t.strftime('%H:%M'), m[:50]) for t, m in oprit_a.meldingen]}")
    voor_weg = [r for r in oprit_a.regels if r.tijd < oprit_a.regels[0].tijd.replace(hour=15, minute=38)]
    controle("alfen-auto-oprit: op de oprit zegt het besluit nooit 'niet thuis'",
             voor_weg and not any("is niet thuis" in r.reden for r in voor_weg), "")
    controle("alfen-auto-oprit: hij laadt net zoveel als met een tracker die thuis zegt",
             abs(oprit_a.geladen_kwh - weg_a.geladen_kwh) < 0.05, f"{oprit_a.geladen_kwh:.2f} tegen {weg_a.geladen_kwh:.2f}")
    controle("alfen-auto-oprit: 5 km weg geeft dezelfde ene melding als bij alfen-auto-weg",
             [t.strftime("%H:%M") for t, m in oprit_a.meldingen if "is niet thuis" in m]
             == [t.strftime("%H:%M") for t, m in weg_a.meldingen if "is niet thuis" in m],
             f"{[(t.strftime('%H:%M'), m[:40]) for t, m in oprit_a.meldingen]}")

# De auto komt terug na een paal die bleef hangen (v0.216.0): een nieuwe beurt, in de goedkope nacht.
if (terug_a := v("alfen-auto-terug")):
    dinsdag = terug_a.regels[0].tijd + dt.timedelta(days=1)
    na_terug = [r for r in terug_a.regels if r.tijd >= dinsdag.replace(hour=18, minute=10)]
    avond = [r for r in na_terug if r.tijd < dinsdag.replace(hour=22, minute=0)]
    print(f"  terug: {sorted({r.regel for r in na_terug})}, avond max {max((r.paal_w for r in avond), default=0):.0f} W,"
          f" eind {na_terug[-1].soc if na_terug else None:.0f}%")
    controle("alfen-auto-terug: terug om 18:10 laadt hij niet door op vol vermogen ('overdue')",
             na_terug and not any(r.regel.startswith("overdue") for r in na_terug), f"{sorted({r.regel for r in na_terug})}")
    controle("alfen-auto-terug: de avond na het terugkomen trekt de paal niets", avond and all(r.paal_w < 50 for r in avond),
             f"{max((r.paal_w for r in avond), default=None)}")
    controle("alfen-auto-terug: en voor de klaar-tijd van woensdag is hij vol",
             any("van 27 naar 100%" in m and tijd < dinsdag.replace(hour=6) + dt.timedelta(days=1)
                 for tijd, m in terug_a.meldingen), f"{[(t.strftime('%a %H:%M'), m[:30]) for t, m in terug_a.meldingen]}")

# De paal is offline (v0.209.0). Een Easee in een klantwoning op 08-11-2026: de automaat ging uit, de integratie
# bleef geladen, en de coach bleef "Laadt" zeggen en elke minuut een start sturen die nergens aankwam.
if (off_v := v("paal-offline")) and (nacht_v := v("paal-offline-nacht")):
    print(f"  paal offline: {off_v.geladen_kwh:.1f} kWh, meldingen {[(t.strftime('%H:%M'), m[:50]) for t, m in off_v.meldingen]}")
    print(f"  's nachts: {nacht_v.geladen_kwh:.1f} kWh, meldingen {[(t.strftime('%a %H:%M'), m[:50]) for t, m in nacht_v.meldingen]}")
    begin_off = off_v.regels[0].tijd.replace(hour=11, minute=2)
    eind_off = off_v.regels[0].tijd.replace(hour=15, minute=0)
    stil_off = [r for r in off_v.regels if begin_off <= r.tijd < eind_off]
    controle("paal-offline: na twee minuten offline, tot hij terug is",
             stil_off and all(r.regel == "offline" for r in stil_off),
             f"{sorted({r.regel for r in stil_off})}")
    controle("paal-offline: geen opdrachten naar een paal die offline is",
             not [o for o in off_v.paal_offline_opdrachten if o[0] >= begin_off], f"{off_v.paal_offline_opdrachten[-3:]}")
    controle("paal-offline: het besluit zegt sinds wanneer",
             any("Laadpaal is offline sinds 11:00." in r.reden for r in stil_off), "")
    controle("paal-offline: één melding, een kwartier nadat hij offline ging",
             [(t.strftime("%H:%M"), m) for t, m in off_v.meldingen if "offline" in m]
             == [("11:15", "Laadpaal is sinds 11:00 offline. Staat de automaat aan en heeft hij internet?")],
             f"{off_v.meldingen}")
    controle("paal-offline: geen kritieke melding", not [g for g in off_v.geschiedenis if g.get("kind") == "kritiek"],
             f"{[g.get('message') for g in off_v.geschiedenis if g.get('kind') == 'kritiek']}")
    controle("paal-offline: terug om 15:00, meteen weer laden, en 'weer online' alleen in de geschiedenis",
             any(eind_off <= r.tijd < eind_off + dt.timedelta(seconds=60) and r.regel != "offline" and r.amps > 0
                 for r in off_v.regels)
             and not meldingen(off_v, "weer online")
             and any("Laadpaal is weer online." in str(g.get("message")) for g in off_v.geschiedenis),
             f"{[(r.tijd, r.regel) for r in off_v.regels if r.tijd == eind_off]}")
    controle("paal-offline: de auto wordt nog vol", off_v.klaar_op is not None, "")
    controle("paal-offline-nacht: 's nachts geen melding, om 07:00 wel",
             [(t.strftime("%a %H:%M"), m.startswith("Laadpaal is sinds maandag om 21:50 offline."))
              for t, m in nacht_v.meldingen if "offline" in m] == [("Tue 07:00", True)], f"{nacht_v.meldingen}")
    controle("paal-offline-nacht: en geen kritieke 'neemt al ... geen stroom af' over de auto",
             not meldingen(nacht_v, "minuten geen stroom af"), f"{meldingen(nacht_v, 'minuten geen stroom af')}")

# Online na herladen is nog niet terug (v0.210.0). In een klantwoning op 09-11-2026 zei de Easee-integratie na elke
# herstart en elke herlaadbeurt 18 minuten online met de oude stand; de coach laadde dan weer, herlaadde opnieuw, en
# de melding kwam nooit.
for naam_h, terug_h, melding_h in (
    ("paal-offline-herladen", (0, 15, 0), ("Mon 11:15", "Laadpaal is sinds 11:00 offline en komt niet terug na herladen.")),
    ("alfen-offline-herladen", (0, 15, 0), ("Mon 11:15", "Laadpaal is sinds 11:00 offline en komt niet terug na herladen.")),
    ("paal-offline-herladen-nacht", (1, 8, 0),
     ("Tue 07:00", "Laadpaal is sinds maandag om 21:50 offline en komt niet terug na herladen.")),
):
    if not (h_v := v(naam_h)):
        continue
    begin_h = h_v.regels[0].tijd
    uit_h = min(r.tijd for r in h_v.regels if r.regel == "offline")
    terug_t = (begin_h + dt.timedelta(days=terug_h[0])).replace(hour=terug_h[1], minute=terug_h[2])
    stil_h = [r for r in h_v.regels if uit_h <= r.tijd < terug_t]
    opdr_h = sorted({o[0].strftime("%a %H:%M") for o in h_v.paal_offline_opdrachten if o[0] >= uit_h})
    print(f"  {naam_h}: herladen {[t.strftime('%a %H:%M') for t in h_v.paal_herladen]}, opdrachten offline {opdr_h}, "
          f"meldingen {[(t.strftime('%a %H:%M'), m[:60]) for t, m in h_v.meldingen]}")
    controle(f"{naam_h}: offline tot de automaat weer aan gaat, ook terwijl de integratie online zegt",
             stil_h and all(r.regel == "offline" for r in stil_h), f"{sorted({r.regel for r in stil_h})}")
    controle(f"{naam_h}: één herlaadbeurt", len(h_v.paal_herladen) == 1, f"{h_v.paal_herladen}")
    controle(f"{naam_h}: hooguit één keer schrijven per keer dat de integratie online zegt",
             len(opdr_h) <= (2 if "nacht" in naam_h else 1), f"{opdr_h}")
    controle(f"{naam_h}: één melding, met 'komt niet terug na herladen'",
             [(t.strftime("%a %H:%M"), m[:len(melding_h[1])]) for t, m in h_v.meldingen if "offline" in m] == [melding_h],
             f"{h_v.meldingen}")
    controle(f"{naam_h}: één keer 'weer online', pas als hij echt terug is, en alleen in de geschiedenis",
             sum("weer online" in str(g.get("message")) for g in h_v.geschiedenis) == 1
             and not meldingen(h_v, "weer online")
             and any(r.tijd >= terug_t and r.tijd <= terug_t + dt.timedelta(minutes=1) and r.regel != "offline"
                     for r in h_v.regels), f"{[(r.tijd, r.regel) for r in h_v.regels if r.tijd >= terug_t][:3]}")
    # Na de storing mag "was om 06:00 nog niet vol" wel: de paal had de hele nacht geen stroom.
    controle(f"{naam_h}: geen kritieke melding in de storing",
             not [t for t, m in h_v.meldingen if t < terug_t and "offline" not in m],
             f"{[(t, m) for t, m in h_v.meldingen if t < terug_t]}")

# Herladen tijdens een internetstoring (v0.240.0): de paal na het herladen in de storing nog eens zodra de auto in de
# cloud terug is, en dan laadt de bus die om 15:30 erin gaat.
for naam_i in ("internet-storing", "internet-storing-herstart", "alfen-internet-storing"):
    if not (i_v := v(naam_i)):
        continue
    dag_i = i_v.regels[0].tijd
    internet_i = dag_i.replace(hour=14, minute=56)
    herladen_i = [t.strftime("%H:%M") for t in i_v.paal_herladen]
    print(f"  {naam_i}: paal herladen {herladen_i}, terug {i_v.paal_terug and f'{i_v.paal_terug:%H:%M}'}, "
          f"meldingen {[(t.strftime('%a %H:%M'), m[:60]) for t, m in i_v.meldingen]}")
    controle(f"{naam_i}: één keer herladen in de storing, en één keer nadat het internet terug is",
             len(herladen_i) == 2 and herladen_i[0] < "13:00" and "14:56" <= herladen_i[1] <= "15:16", f"{herladen_i}")
    controle(f"{naam_i}: de paal is binnen twintig minuten na het internet terug",
             i_v.paal_terug is not None and i_v.paal_terug <= internet_i + dt.timedelta(minutes=20), f"{i_v.paal_terug}")
    controle(f"{naam_i}: de bus die om 15:30 erin gaat, laadt en is op tijd vol", gehaald(i_v) and i_v.geladen_kwh > 1.0,
             f"{i_v.geladen_kwh}")
    controle(f"{naam_i}: per integratie hoogstens één melding dat hij niet opkomt, en niets over de paal na zijn terugkeer",
             len(meldingen(i_v, "komt niet op")) <= 2
             and not [m for t, m in i_v.meldingen if i_v.paal_terug and t >= i_v.paal_terug and "offline" in m],
             f"{i_v.meldingen}")

# Klaar blijft klaar (v0.209.0). In een klantwoning sprong een Easee na een dip van de Equalizer van completed naar
# awaiting_start, en plande de coach de beurt opnieuw.
if (eq_v := v("klaar-equalizer-dip")):
    dip = eq_v.regels[0].tijd.replace(hour=13, minute=39) + dt.timedelta(days=1)
    na_dip = [r for r in eq_v.regels if r.tijd >= dip]
    print(f"  na de dip: {sorted({r.regel for r in na_dip})}, status {sorted({r.status for r in na_dip})}")
    controle("klaar-equalizer-dip: de paal zegt awaiting_start", na_dip and all(r.status == "awaiting_start" for r in na_dip),
             f"{sorted({r.status for r in na_dip})}")
    controle("klaar-equalizer-dip: klaar blijft klaar, geen nieuw plan en geen wekstroom",
             all(r.regel == "complete" and r.amps == 0 for r in na_dip), f"{sorted({(r.regel, r.amps) for r in na_dip})}")
    controle("klaar-equalizer-dip: geen melding na de dip", not [m for t, m in eq_v.meldingen if t >= dip],
             f"{[m for t, m in eq_v.meldingen if t >= dip]}")

# Een opgegeven accustand loopt niet achter op de teller (v0.234.0). Thuis op 16-11-2026 stopte een auto zonder
# accusensor om 23:35 op zijn doel van 80%, tussen twee stappen van de teller; de coach zei 70%, herstartte de paal,
# bood 16 A om te wekken en stuurde om 23:39 en 23:54 een melding.
for naam_o in ("opgegeven-doel-80", "opgegeven-doel-80-herstart", "opgegeven-grens-60"):
    if not (o_v := v(naam_o)):
        continue
    geschat = [(r.tijd, r.soc_coach, r.soc) for r in o_v.regels if r.soc_coach is not None]
    hoogst = max((c - e for _, c, e in geschat), default=0.0)
    print(f"  {naam_o}: de coach hooguit {hoogst:+.2f} procentpunt boven de auto; {[m for _, m in o_v.meldingen][1:]}")
    controle(f"{naam_o}: de geschatte stand komt nooit boven de echte", hoogst < 0.5, f"{hoogst}")
    stop_o = next((r for r in o_v.regels if r.status == "completed"), None)
    controle(f"{naam_o}: bij het stoppen kent de coach de stand op hooguit 2 procentpunt",
             stop_o is not None and abs(stop_o.soc_coach - stop_o.soc) <= 2.0, f"{stop_o}")
    verslag_o = [m for _, m in o_v.meldingen if "kWh," in m]
    controle(f"{naam_o}: het verslag eindigt op het moment dat hij stopte",
             stop_o is not None and len(verslag_o) == 1 and f"tot {stop_o.tijd:%H:%M}." in verslag_o[0], f"{verslag_o}")
if (o_v := v("opgegeven-doel-80")):
    stop_o = next(r for r in o_v.regels if r.status == "completed")
    na_o = [r for r in o_v.regels if r.tijd >= stop_o.tijd]
    controle("opgegeven-doel-80: geen melding 'niet vol', alleen het verslag",
             [m.split(chr(10))[0] for t, m in o_v.meldingen if t >= stop_o.tijd] == ["Bus geladen van 30 naar 80% (geschat)."],
             f"{o_v.meldingen}")
    controle("opgegeven-doel-80: geen herstart van de paal en geen wekstroom na het stoppen",
             all(r.amps == 0 and "wake" not in r.regel for r in na_o), f"{sorted({(r.regel, r.amps) for r in na_o})}")
if (o_v := v("opgegeven-grens-60")):
    # Eerst de herstart, dan pas het verslag (eis 7), en allebei met 60%.
    na_o = [m for _, m in o_v.meldingen][1:]
    controle("opgegeven-grens-60: een auto die echt eerder stopt krijgt eerst één herstart en dan het verslag, met 60%",
             len(na_o) == 2 and "opnieuw gestart" in na_o[0] and "laadt niet verder" in na_o[1]
             and all("staat op 60%" in m for m in na_o), f"{na_o}")

print(f"\n{GOED} goed, {FOUT} fout")
sys.exit(1 if FOUT else 0)
