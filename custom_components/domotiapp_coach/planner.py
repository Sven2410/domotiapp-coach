"""What the coach decides to do with a charging point, and why.

Deliberately free of Home Assistant. Everything in here is arithmetic on plain
numbers, which is what makes it possible to run a whole day of somebody's real
history through it and read the outcome before a single relay is switched. The
layer that reads sensors and sends commands lives next door in coach.py and
stays as thin as it can be.

Three ideas run through all of it.

**Never disappoint.** A deadline outranks a cheap hour and it outranks the sun.
Somebody who cannot drive to work does not care that the electricity was cheap.

**Own sun beats everything else on price.** A kilowatt-hour off the roof that
would otherwise be exported is worth what it costs to buy, minus the little that
exporting pays. In this country that is often thirty cents against two, so using
it is not a preference but simply the cheaper sum.

**Coarse is fine.** A kettle switches on, a cloud passes, and the charger is a
minute behind. A fuse carries a small overshoot for far longer than that, so
there is no reason to chase every watt, and every reason not to: a car that is
re-commanded every second stops charging altogether.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace
from datetime import date, datetime, time, timedelta, timezone, tzinfo
from typing import Any, Callable

try:
    from .taal import getal, t, tn
except ImportError:
    # Los ingeladen, zoals tests/test_planner.py dit bestand laadt, zonder pakket: dan
    # taal.py ernaast zelf inladen. Die kent Home Assistant ook niet.
    import importlib.util as _iu
    import sys as _sys
    from pathlib import Path as _Path

    _taal = _sys.modules.get("taal")
    if _taal is None:
        _spec = _iu.spec_from_file_location("taal", _Path(__file__).with_name("taal.py"))
        _taal = _iu.module_from_spec(_spec)
        _sys.modules["taal"] = _taal
        _spec.loader.exec_module(_taal)
    getal, t, tn = _taal.getal, _taal.t, _taal.tn

# --- De klok van het huis: zomer- en wintertijd (v0.140.1) -------------------
#
# De eigenaar op 19-10-2026: "ik wil dat je sowieso rekening houd met de zomer en
# wintertijd. Dat moet allemaal vanzelf gaan." Het denkwerk rekent in lokale tijd
# zonder tijdzone, op de klok van het huis, want daar staan de klaar-tijd en de
# avondpiek op. Maar een uur op die klok is niet altijd een echt uur. Op de dag van
# de zomertijd (28-03-2027) bestaat 02:00 tot 03:00 niet: een prijsblok van 01:00 tot
# 03:00 duurt één echt uur, en op de klok gerekend telde het als twee. Dat is een uur
# laden dat er niet is, en dus een uur reserve voor de klaar-tijd minder (eis 2). Bij de
# wintertijd (25-10-2026) is het omgekeerd: het blok van 02:00 tot 03:00 duurt twee
# echte uren (`_naast_elkaar` in coach.py).
#
# Daarom hier de tijdzone van het huis, een keer voor het hele proces zoals de taal in
# taal.py; de coach zet hem bij elke ronde (`zet_zone`). Elke duur en elke capaciteit
# die uit een begin en een einde komt gaat via UTC (`echte_duur`, `echt_verder`); wat
# op de klok staat blijft op de klok. Zonder zone (de proeven, en een coach die nog
# geen ronde deed) is alles zoals het was: gewoon het verschil op de klok.

_zone: tzinfo | None = None


def zet_zone(zone: tzinfo | None) -> None:
    """De tijdzone van het huis, of None: dan rekent alles op de klok, zoals vóór v0.140.1."""
    global _zone
    _zone = zone


def huiszone() -> tzinfo | None:
    """De tijdzone waarmee het denkwerk nu rekent."""
    return _zone


def _echt(moment: datetime) -> datetime:
    """Het echte moment, om te vergelijken en af te trekken: in UTC, of zonder zone zichzelf.

    Twee lokale tijden vergelijkt Python op de klok, ook met `fold`: de tweede keer 02:10
    (`fold=1`) komt dan vóór de eerste keer 02:50. In UTC niet.
    """
    if _zone is None:
        return moment
    if moment.tzinfo is None:
        return moment.replace(tzinfo=_zone).astimezone(timezone.utc)
    return moment.astimezone(timezone.utc)


def echte_duur(van: datetime, tot: datetime) -> timedelta:
    """Hoe lang het echt duurt van `van` tot `tot`, ook over de klokwissel heen.

    Via UTC, en niet door twee tijden met dezelfde tijdzone af te trekken: dat geeft in
    Python het verschil op de klok. Zonder zone is het dat verschil (`tot - van`).
    """
    if _zone is None:
        return tot - van
    return _echt(tot) - _echt(van)


def echte_uren(van: datetime, tot: datetime) -> float:
    """`echte_duur` in uren."""
    return echte_duur(van, tot).total_seconds() / 3600.0


def echt_verder(moment: datetime, duur: timedelta) -> datetime:
    """De tijd op de klok van het huis die `duur` echte tijd na `moment` komt.

    Een uur vóór 03:00 op 28-03-2027 is 01:00, niet 02:00 (dat bestaat niet). En een uur na
    02:30 op 25-10-2026 is de tweede keer 02:30 (`fold=1`). Zonder zone: `moment + duur`.
    """
    if _zone is None:
        return moment + duur
    if moment.tzinfo is not None:
        return (moment.astimezone(timezone.utc) + duur).astimezone(moment.tzinfo)
    return (_echt(moment) + duur).astimezone(_zone).replace(tzinfo=None)


def _klokuren(van: datetime, tot: datetime) -> list[tuple[datetime, datetime]]:
    """De uren op de klok van het huis, van het uur van `van` tot `tot`: (begin, einde).

    Elk is een echt uur, met twee uitzonderingen die de klok zelf maakt. Bij de zomertijd
    is er geen uur van 02:00: het uur van 01:00 loopt tot 03:00. Bij de wintertijd komt
    02:00 twee keer, en dat is één uur op de klok dat twee echte uren duurt, zoals een
    prijssensor het dan geeft (`_naast_elkaar` in coach.py). Zo heeft elk uur een eigen
    begintijd, en dat moet, want het plan houdt de uren bij op hun begin.
    """
    uur = van.replace(minute=0, second=0, microsecond=0)
    stap = timedelta(hours=1)
    uit: list[tuple[datetime, datetime]] = []
    if _zone is None:
        while uur < tot:
            uit.append((uur, uur + stap))
            uur += stap
        return uit
    echt, eind = _echt(uur), _echt(tot)
    while echt < eind:
        begin = echt.astimezone(_zone).replace(tzinfo=None)
        einde = (echt + stap).astimezone(_zone).replace(tzinfo=None)
        if uit and uit[-1][0] == begin:
            # Hetzelfde uur op de klok, de tweede keer: het eerste duurt een uur langer.
            uit[-1] = (uit[-1][0], einde)
        else:
            uit.append((begin, einde))
        echt += stap
    return uit


def _klokuur_verder(moment: datetime, uren: int = 1) -> datetime:
    """Het begin van het uur dat `uren` uur verder (of terug) op de klok staat.

    Op de klok en niet in echte tijd, want het plan houdt zijn uren bij op hun begin op
    de klok: na 02:00 op 25-10-2026 komt 03:00, ook al duurt dat uur er twee. Alleen
    het uur dat niet bestaat slaat hij over: op 28-03-2027 komt na 01:00 meteen 03:00,
    en voor 03:00 ligt 01:00. Zonder zone: `moment + uren` uur.
    """
    uur = moment + timedelta(hours=uren)
    if _zone is None:
        return uur
    # In het gat van de zomertijd telt `fold=0` met de tijd van ervoor en `fold=1` met
    # die van erna (PEP 495): vooruit landt hij zo op 03:00, terug op 01:00.
    uur = uur.replace(fold=0 if uren > 0 else 1)
    return _echt(uur).astimezone(_zone).replace(tzinfo=None)


# --- The hard limits ------------------------------------------------------

# Below this a charging point cannot deliver at all. Every brand lands on the
# same number because it is in the standard the cars speak.
MIN_AMPS = 6

# Room left under the fuse, als ondergrens. A minute of overshoot is harmless,
# but a household that switches on an oven while the car is at the ceiling
# should not be the thing that trips it.
#
# Twee ampère dekt trouwens geen oven; een oven is er tien tot zestien. Wat de
# marge werkelijk redt is dat een smeltveiligheid bij een overschrijding van een
# paar procent uren doet voordat hij komt, en de coach binnen een minuut heeft
# teruggeregeld. Dat werkt, maar het maakt die minuut wel veiligheidskritisch, en
# daarom staat er een snellere weg naast (zie `HAAST_SECONDEN` in coach.py).
FUSE_MARGIN_AMPS = 2.0

# En als aandeel van de zekering, want twee ampère betekent niet overal
# hetzelfde. Op een aansluiting van 25 A is dat acht procent en ruim genoeg; op
# 80 A is het nog maar twee en een half procent en dus veel te krap voor een
# huis dat in één klap een paar kilowatt bijschakelt. De marge is daarom het
# grootste van de twee.
FUSE_MARGIN_SHARE = 0.08

# The margin to keep when the installation has a load balancer of its own, such
# as an Easee Equalizer. Such a box guards the very same fuse, from the hardware
# side, and it cannot be switched off or argued with. Two regulators on one fuse
# is only a problem when they both act at the same moment, so the coach takes
# the wider margin and steps back first. The balancer then stays what it was
# meant to be: a net that never has to catch anything.
BALANCER_MARGIN_AMPS = 3.0

# A charger that has just been told to charge takes a moment to get there, and
# the car ramps up as well. Before this has passed, what is measured says
# nothing about what the session will do.
RAMP_MINUTES = 3

# Hoe ver vooruit er naar de eerstvolgende klaar-tijd wordt gezocht. Een week,
# want een schema herhaalt zich per week: staat er dan nog niets, dan staat er
# helemaal niets.
LOOKAHEAD_DAYS = 8

# Mains voltage per phase, the same figure the rest of the panel reckons with.
VOLTS = 230

# How much may be bought in on top of the surplus before "charging on surplus"
# stops being an honest description of it. On three phases the smallest step is
# over four kilowatts, so demanding an exact match would mean never charging on
# the sun at all.
SURPLUS_SLACK = 0.9

# Hoeveel van een uur de zon minstens moet dragen voordat het een zonuur heet
# en er tot de ondergrens van de paal bij gekocht wordt. Een kwart, de keuze
# van 17-09-2026.
#
# Hiervoor stond er `SCHIJF_MINIMUM`: tien wattuur verwacht overschot maakte
# een heel uur tot zonuur. In die woning was dat die middag 0,24 kWh voorspelde zon
# die 3,90 kWh van het net meesleepte, en dat vóór 20:00, terwijl bij een vast
# contract juist geldt dat er voor de avond niets van het net bij hoort te
# komen (eis 4). De eigenaar: "om 20 uur gaat hij meer laden maar dan is er geen zon
# toch? Dan is het nu toch sowieso met een beetje eigen zon goedkoper?" Het
# eerlijke antwoord was nee, want zijn meter leverde niets terug; maar een uur
# dat voor zes procent op zon draait hoort ook niet als zonuur op de kaart.
#
# **Dit raakt allebei de contracten, maar het bijt alleen bij een vast.** Bij
# een dynamisch contract bestaat er voor datzelfde uur gewoon een netschijf
# tegen de prijs van dat uur, en die blijft: valt de zonvloer weg, dan doet het
# uur nog steeds mee en wint het als het goedkoop is. Bij een vast contract is
# de zonvloer vóór 20:00 de enige deur naar dat uur (`netto_vanaf`), en die
# hoort niet open te gaan voor een kruimel. Eis 6 blijft overeind: een uur mét
# zon telt, ook als het dak te weinig geeft om alleen op te laden. Alleen heet
# het nu pas zon als de zon er ook echt is.
ZON_AANDEEL = 0.25

# Onder welk deel de kaart erbij zegt dat de zonverwachting bijgesteld is. Zie
# `solar_measured_note`.
ZON_NOTE_ONDER = 0.8

# Once charging, keep going at least this long. Cars dislike being interrupted,
# and a few of them stop asking for current altogether after a handful of
# cycles.
MIN_RUN_MINUTES = 10

# De stroom waarmee een auto wakker wordt gemaakt. Gemeten bij een Ford aan een
# Easee op 18-08-2026: op 6 A aangeboden bleef de paal minutenlang op
# `awaiting_start` staan met nul watt, en binnen twintig seconden na een ruimer
# aanbod liep hij. Terugzakken naar 6 A daarna was geen probleem, dus het is het
# wakker worden dat meer vraagt, niet het laden zelf.
#
# Eén ronde lang, en één poging per sessie. Twee keer heen en weer is precies het
# pendelen dat een auto na een stuk of wat pogingen helemaal laat afhaken, en de
# paar minuten bijkopen die dit hooguit kost wegen niet op tegen een auto die de
# hele middag stilstaat.
#
# Zestien en niet tien, sinds 17-09-2026. Een Easee in automatische fasemodus
# kiest het aantal fasen bij elke start opnieuw, en hij kiest naar wat er
# aangeboden wordt. Thuis stopte de coach die middag om 14:10 om op de zon van
# 15:00 te wachten, wekte om 14:14 met tien ampère, en de paal begon op één
# fase: 5,875 A bij 1323 W is 225 V per ampère. Om 14:05 was het op hetzelfde
# aanbod nog 5,900 A bij 4070 W, dus 690, en om 14:24 op zestien ampère weer
# 687. De eigenaar: "die 10 A wekstroom, doe dat gewoon 16 A maken." De paal wisselt
# dus wél van fase, de coach niet, en wekken op het plafond is wat die keuze de
# goede kant op stuurt. Dit blijft begrensd door `ceiling_amps`, dus onder de
# zekering en onder de lastbewaker komt hij niet uit.
WAKE_AMPS = 16

# Proefladen bij het inpluggen (v0.153.0). Bij welke besluiten om te wachten de
# coach eerst even kijkt of de auto stroom aanneemt. Alleen wachten op een
# prijs, op zon of op de bewoner; nooit bij een auto die vol is, een bewoner die
# pauzeert of een zekering die vol zit. Een regel die hier niet staat krijgt
# geen proef, en dat is de veilige kant: dan doet hij wat hij altijd deed.
#
# In de klantwoning op 23-10-2026 ging de Ford om 19:30, een halve minuut na
# het inpluggen, in storing terwijl de coach tot 00:45 wachtte. Om 21:24 kwam
# er stroom (de bewoner zette Snel aan) en om 21:25 laadde hij. Pas op het
# goedkope uur hadden de coach en de bewoner het geweten.
PROEF_REGELS = frozenset({
    "too-early", "no-soc", "no-prices", "wait-for-prices", "wait-for-price",
    "wait-for-sun", "fixed-tariff", "zon-wacht", "blok-wacht",
})

# Zonder accustand, in de goedkope uren (v0.185.0): een instelling van de laadpaal. Van het net
# laadt hij dan alleen in het goedkoopste blok van het komende etmaal, op het plafond, tot de auto
# zelf stopt. De eigenaar op 30-10-2026, over een klant met twee tarieven: "De klant wilt niet
# telkens de accustand doorgeven. gewoon vol vermogen laden in de goedkope uren. Dat moet een
# instelling worden in de coach." En: "het zou kunnen dat de auto niet vol is in de ochtend maar dat
# is dan aan de klant." Het blok is de laagste prijs van het etmaal, en minstens een uur: bij twee of
# drie tarieven het hele goedkope tijdvak, bij een dynamisch contract het goedkoopste uur. Zie
# `_goedkoop_blok`.
BLOK_ETMAAL = timedelta(hours=24)
BLOK_MINIMUM = timedelta(hours=1)

# Hoe lang een auto de tijd krijgt voordat de kaart zegt dat hij niets afneemt.
# In seconden en niet in ronden, want een ronde is niet altijd een minuut: een
# statuswissel van de paal start er ook een. Op ronden geteld stond er drie
# seconden na het aanbod al "de auto neemt nog niets af", terwijl hij twintig
# seconden later gewoon begon.
WAITING_SECONDS = 60

# Hoeveel ronden achtereen de ladder "stoppen" moet zeggen voordat er echt
# gestopt wordt. Een wolk duurt een paar minuten, en daarvoor hoort een sessie
# niet af te breken.
#
# Dit staat los van de minimale looptijd hierboven en dat is geen dubbelop. De
# minimale looptijd beschermt alleen het bégin van een sessie; daarna kon één
# meting een sessie afbreken die al een uur liep. Samen begrenzen ze ook meteen
# hoe vaak er geschakeld kan worden: tien minuten draaien plus tien minuten
# uitstel plus een ronde maakt eenentwintig minuten per cyclus, dus hooguit
# drie per uur. Een aparte teller daarvoor zou een mechanisme zijn dat zijn werk
# al gedaan ziet.
#
# Tien, en niet drie. De eigenaar op 05-09-2026, na een ochtend wisselend weer bij
# de klantwoning waarin de Ford om 10:10 en om 10:37 stopte en telkens opnieuw
# gewekt moest worden: "wekken doe maar per 10 min." Elke minuut vasthouden
# kost hooguit de ondergrens van de paal van het net; elke wekpoging is een
# auto die op een dag ophoudt met luisteren.
STOP_ROUNDS = 10
# Begint het volgende laadblok binnen zoveel tijd, dan stopt een lopende sessie
# niet eerst (v0.99.0). Zie `_keep_alive`.
DOORLADEN_BINNEN = timedelta(minutes=5)

# De grenzen van een pauze die met een houdbaarheidsduur wordt weggeschreven.
# Korter dan een kwartier is niet de moeite en zou kunnen verlopen tussen twee
# ronden door; langer dan achttien uur neemt de laadpaal niet aan.
MIN_HOLD_MINUTES = 15
MAX_HOLD_MINUTES = 1080

# Only bother re-commanding when the difference is worth it; anything smaller is
# below what a car itself regulates to.
STEP_AMPS = 1

# Charging is never perfectly efficient: this much of what the charger delivers
# actually lands in the battery.
CHARGE_EFFICIENCY = 0.9

# Vanaf welke accustand "vol" ook echt vol heet. Een paal die `completed` meldt
# zegt alleen dat de auto niets meer aanneemt, en dat is iets anders: een auto
# met een laadgrens op 80% stopt daar ook. Onder deze grens noemt de coach het
# percentage in plaats van het woord vol.
FULL_PERCENT = 99.0

# Hoeveel een accustand onder het doel mag staan en toch als bereikt tellen.
# Een procent, want een accusensor is nooit fijner dan dat: die van de eigenaar springt
# per tien procent, en een auto die op 79,6 blijft staan is op zijn 80 procent.
# Dit is dezelfde marge die `FULL_PERCENT` altijd al had (100 min 1), nu ook
# voor een doel dat de bewoner zelf koos. Zie `doel_bereikt`.
DOEL_MARGE = 100.0 - FULL_PERCENT

# Hoeveel goedkoper het ene moment moet zijn dan het andere voordat het meetelt.
# Een tiende cent per kWh, want dat is ook de fijnheid waarmee het paneel prijzen
# opschrijft: is het verschil kleiner, dan staan er twee gelijke bedragen op het
# scherm en zou de klant een keuze lezen die nergens op slaat.
#
# Dit is geen verfijning maar een reparatie. Bij een vast contract is de prijs
# van nu en de prijs van straks hetzelfde getal, en dan hangt "is dit goedkoper"
# af van de laatste cijfers achter de komma van een deling die wiskundig precies
# nul verschil oplevert. Viel dat de verkeerde kant op, dan besloot de coach dat
# hij op zon laadde terwijl er geen zon was, en pakte hij de zuinige zonstroom in
# plaats van het volle vermogen.
PRICE_MARGIN = 0.001

# Hoeveel duurder het uur waar een lopende beurt in zit mag zijn dan de uren
# van het plan voordat hij ervoor stopt. Een halve cent per kilowattuur: een
# hele cent is wel een reden om te stoppen (proef 40 in test_planner.py), een
# paar tiende cent niet. Een stop is niet gratis: een auto die uitgezet wordt
# komt daar niet altijd zelf weer uit (de Ford van 30-08-2026), en in het virtuele
# huis stopte en startte hij op een zondagochtend vier keer omdat het uur van
# dat moment steeds een paar tiende cent duurder was dan het volgende zonuur.
STOP_MARGIN = 0.005


# --- What the coach is told -----------------------------------------------


@dataclass
class Circuit:
    """Een groep onder de aansluiting met een eigen zekering (v0.75.0).

    De bewoner van de eerste woning op 22-09-2026: een meterkast met 3x25 A
    achter de P1, en in de garage een onderverdeelkast van 3x16 A met een eigen
    kWh-meter, waar de laadpaal en de thuisbatterij aan hangen. De
    hoofdzekering zegt dan niets over wat er in de garage nog past. Zoals de
    circuits van evcc: een naam, een zekering, een meter, en een groep erboven.

    Hier staan alleen de groepen waar déze paal aan hangt, van onder naar
    boven; de hoofdaansluiting zelf is `Grid`. Zonder meter is het
    huisverbruik op de groep onbekend en telt alleen wat er in deze ronde aan
    andere apparaten op dezelfde groep is toegezegd.
    """

    name: str = ""
    phase_amps: list[float] = field(default_factory=list)
    fuse_amps: float = 16.0
    margin_amps: float = FUSE_MARGIN_AMPS
    reserved_amps: float = 0.0
    # Hoe hij in een zin heet: "groep" of "onderverdeelkast" (v0.101.5).
    soort: str = "groep"
    # Per fase de hoogste meting van het venster; zie `Grid.phase_peak_amps`.
    phase_peak_amps: list[float] = field(default_factory=list)
    # Zonder meter: wat de apparaten die de bewoner bij de groep koos samen trekken, op de
    # zwaarste fase (v0.165.0). Een deel van het huis op die groep, de rest ziet de coach niet.
    known_amps: float = 0.0


@dataclass
class Grid:
    """What the house is doing right now."""

    # Positive while feeding back into the grid, in watts.
    surplus_w: float = 0.0
    # Current per phase, of which the heaviest is what a fuse cares about.
    phase_amps: list[float] = field(default_factory=list)
    # Per fase de hoogste meting van het venster waar `phase_amps` de mediaan
    # van is. Leeg als de coach die niet bijhoudt; dan telt de mediaan. Alleen
    # voor de vraag of de limiet omhoog mag, zie `ruimten_nu` (v0.102.2).
    phase_peak_amps: list[float] = field(default_factory=list)
    fuse_amps: float = 25.0
    # How much of the charger's own draw is already in those phase readings.
    # Subtracted before working out what is left, or the coach would take its
    # own charging for household load and keep turning itself down.
    charger_amps: float = 0.0
    # How much room to leave under the fuse. Wider when a load balancer guards
    # the same fuse, so the coach is the one that gives way.
    margin_amps: float = FUSE_MARGIN_AMPS
    # Ruimte die in dezelfde ronde al aan een ánder laadpunt is toegezegd en die
    # nog niet in de fasemeting zit. Bij twee palen op één zekering rekenden ze
    # allebei dezelfde ampères als vrij, en samen namen ze dus twee keer wat er
    # één keer was.
    reserved_amps: float = 0.0
    # Wat de paal kort geleden nog trok, voor het geval hij net gestopt is. De
    # fasemeting van het huis loopt achter, dus die draagt die stroom nog even
    # terwijl de paal zelf al op nul staat. Zonder dit wordt dat aan het huis
    # toegerekend en denkt de coach dat de aansluiting vol zit. Zie
    # `meter_loopt_achter`.
    recent_charger_amps: float = 0.0
    # Hoeveel seconden de paal al onafgebroken meer dan een stap onder zijn
    # limiet trekt, sinds de laatste keer dat die limiet omhoog ging. Langer
    # dan de aanloop is het geen naijl meer maar een auto die minder neemt. Zie
    # `meter_loopt_achter`.
    achter_s: float = 0.0
    # Hoeveel de lastbewaker van de installatie op dit moment vrijgeeft voor
    # het laden, als hij dat meldt. Zie `beschikbaar_van_bewaker`.
    balancer_amps: float | None = None
    # De groepen waar deze paal aan hangt, elk met een eigen zekering. Zie
    # `Circuit`; de ruimte onder elke zekering telt, en de krapste wint.
    circuits: list[Circuit] = field(default_factory=list)


@dataclass
class Car:
    """The profile of the car that is plugged in."""

    capacity_kwh: float = 0.0
    # 1 of 3, en dat staat vast: het is een keuze in het autoprofiel en geen
    # meting. Er was een derde mogelijkheid, "allebei", en die maakte elke som
    # hieronder het traagste geval.
    phases: int = 3
    # What the car itself accepts, 0 when unknown.
    max_amps: float = 0.0
    # 0 to 100, or None when nobody knows.
    soc_percent: float | None = None
    # A guest charges straight away and until the cable comes out.
    guest: bool = False
    # Hoe de bewoner deze auto genoemd heeft. Alleen om erover te praten, nooit
    # om mee te rekenen. Zonder dit was een naam die je invulde nergens meer te
    # zien: de kaart toont de laadpaal en de meldingen zeiden "de auto".
    name: str = ""
    # Of de accustand een schatting is: opgegeven door de bewoner of onthouden
    # van eerder, en daarna bijgeteld uit de teller van de paal. Zo'n auto krijgt
    # meer speling naar de klaar-tijd. De eigenaar op 06-09-2026: "een auto die niet in
    # HA kan moet langer speling hebben. Liever iets eerder vol dan niet vol."
    soc_estimated: bool = False
    # Wat deze auto per band van tien procent aankan, in kW, zoals dat bij
    # eerdere beurten gemeten is. Alleen banden waarin de auto zélf de rem was.
    # Leeg zolang er niets gemeten is; dan rekent de coach met de paal. Zie
    # `hours_needed` en `_tempo_leren` in coach.py.
    tempo_per_band: dict[int, float] = field(default_factory=dict)
    # Vanaf welke accustand de auto in die band zelf begon te remmen (v0.128.0).
    # Daaronder nam hij alles wat de paal gaf, daarboven gemiddeld het tempo
    # van `tempo_per_band`. Een band zonder deze grens remt over zijn hele
    # breedte. Zie `_uren_met_afbouw`.
    tempo_vanaf: dict[int, float] = field(default_factory=dict)
    # Of het aantal fasen hierboven van een meting komt en niet uit het profiel.
    # In de klantwoning koos de Easee op 06-09-2026 om 04:17 in zijn automatische
    # fasemodus zelf één fase, terwijl het profiel drie zegt. Dan hoort de coach
    # met die ene te rekenen zolang die beurt loopt.
    phases_measured: bool = False
    # Tot hoever deze auto geladen hoort te worden, 10 tot 100. Een keuze van de
    # bewoner in het autoprofiel, want de auto zegt het niet: de laadgrens staat
    # in het scherm van de auto of in zijn app, en geen enkele integratie geeft
    # hem door. De eigenaar op 16-09-2026: "ik wil een optie hebben op de kaart dat ik
    # kan aangeven tot hoever de bus laadt. Mijne laadt tot 80% namelijk maar ik
    # kan hem ook op 100% instellen." Zonder die keuze rekende de coach tot 100,
    # vroeg hij die ochtend om 10:46 een herstart voor een auto die precies deed
    # wat hij moest doen, en stuurde hij een kritieke melding over 70%.
    #
    # Dit is niet hetzelfde als de grens in de auto: die stuurt de auto, deze
    # stuurt de coach. Staan ze gelijk, dan weet de coach wanneer hij klaar is
    # in plaats van het achteraf te merken. Staat het doel lager dan de auto,
    # dan stopt de coach eerder. Staat het hoger, dan merkt hij dat de auto niet
    # verder wil en zegt hij dat, zoals altijd al.
    target_percent: float = 100.0
    # Hoeveel van wat de paal levert er in de accu komt, gemeten aan deze auto
    # (v0.94.0), of None: dan `CHARGE_EFFICIENCY`, en dat is een aanname. De
    # bewoner van de eerste woning op 23-09-2026 rekende 78 kWh x (90 - 60)% =
    # 23,4 kWh, en de kaart zei 26,0: dat is 23,4 / 0,9. Zie `_rendement_meten`
    # in coach.py.
    efficiency: float | None = None


def rendement_van(car: Car) -> float:
    """Het laadrendement waarmee voor deze auto gerekend wordt."""
    return car.efficiency if car.efficiency else CHARGE_EFFICIENCY


@dataclass
class Charger:
    """The charging point, as it reports itself."""

    max_amps: float = 16.0
    connected: bool = False
    charging: bool = False
    # When the current session started, to honour the minimum run.
    started_at: datetime | None = None
    # What is really flowing. Not the same thing as what was asked for: a load
    # balancer on the connection, or the car itself, can hold the charger below
    # the limit the coach set.
    actual_amps: float = 0.0
    # De auto is vol. De kabel hangt er nog, maar er valt niets meer te laden en
    # dus ook niets meer te beslissen. Zonder deze viel een volle auto door naar
    # de zon- of prijsregel en stond er op de kaart dat hij nu het goedkoopst
    # laadt terwijl er niets gebeurt.
    complete: bool = False
    # De bewoner heeft gezegd dat het nu moet, hoe duur het ook is. Voor wie
    # eerder weg moet dan gepland; makkelijker dan een schema omgooien.
    boost: bool = False
    # Hoe er geladen wordt zolang er geen planning aanstaat (v0.87.0), zoals de
    # modi van evcc. "zon": alleen op zonoverschot. "continu": altijd op een
    # vast vermogen (`continu_amps`), met de zon erbovenop. "goedkoopst": de
    # goedkoopste uren van wat er aan prijzen bekend is, zon en net samen; zo
    # deed de coach het zonder schema tot v0.87.0. Snel is `boost`. Een
    # planning (schema met klaar-tijd) wint altijd; zie `_modus_zonder_planning`.
    modus: str = "goedkoopst"
    continu_amps: int = 6
    # Vanaf welk deel van het kleinste laadvermogen de modus zon begint
    # (v0.103.0). De eigenaar op 30-09-2026, over evcc: "Stel je hebt een 3F
    # lader en je wil zoveel mogelijk op de zon laden. Dan start de lader pas
    # bij 4,1 kW zonopbrengst. In evcc kun je nu instellen dat de lader al mag
    # starten bij bijv 50% van die 4,1 kW ... en vult 2,1 kW aan uit het net."
    # Standaard `SURPLUS_SLACK`, zoals het tot dan vast stond.
    zon_start: float = SURPLUS_SLACK
    # En het omgekeerde: de bewoner heeft zelf op pauze gedrukt. Dat is geen
    # advies maar een opdracht, dus de coach houdt zijn handen thuis tot het
    # weer uit gaat of de kabel eruit komt.
    paused_by_user: bool = False
    # Zonder accustand, in de goedkope uren (v0.185.0): zie `BLOK_ETMAAL` en `_goedkoop_blok`.
    goedkoop_blok: bool = False
    # A load balancer has put the session on hold. Asking again changes nothing;
    # only waiting does.
    paused_by_balancer: bool = False
    # Why the charger is not drawing what it could, in the brand's own wording.
    # Empty when the installation has no sensor for it.
    no_current_reason: str = ""
    # The limit that is standing on the charger right now, as it reads back.
    # Needed to tell the coach's own throttle apart from anything else that
    # holds the charger down; see `throttled_by_coach`. None when the
    # installation has no sensor for it.
    limit_amps: float | None = None
    # De grens van de groep waar de paal op zit, zoals de paal die zelf meldt
    # (bij Easee de dynamische circuitlimiet). None zonder die sensor. Zie
    # `circuit_ceiling`: de auto trekt soms meer dan er gevraagd is, en boven
    # deze grens grijpt de paal zelf in.
    circuit_amps: float | None = None
    # De paal heeft de limiet van de coach, en geeft toch niets vrij aan de auto (v0.241.0): een Alfen
    # die op B1 blijft staan ("aangesloten, geen aanbod") terwijl hij de stroom aannam. Dan ligt het
    # aan de paal en niet aan de auto. Onwaar voor een paal zonder modus 3-toestand, zoals een Easee.
    paal_houdt_tegen: bool = False
    # Wat er sinds het inpluggen gemiddeld voor deze paal overbleef, in ampère:
    # het plafond van elke ronde (zekering, lastbewaker, wat het huis trok)
    # gemiddeld over de tijd. Een meting van déze beurt en geen patroon over
    # dagen; zie `structural_ceiling`. None zolang er niets gemeten is.
    expected_amps: float | None = None
    # Het meeste dat deze paal onder zijn zekeringen ooit krijgt: de krapste
    # zekering in zijn keten min haar marge, zonder het huis erbij (v0.98.0).
    # Vast, dus ook na een herstart meteen bekend, anders dan `expected_amps`.
    # None zonder bewaakte zekering. Zie `zekering_plafond`.
    zekering_amps: float | None = None
    # En welke zekering dat is, voor de zin op de kaart: "" is de
    # hoofdaansluiting, anders de naam van de groep.
    zekering_naam: str = ""


@dataclass
class DayWindow:
    """Wat er op één weekdag is afgesproken."""

    enabled: bool = True
    not_before: time | None = None
    start_by: time | None = None
    done_by: time | None = None
    # Tot hoeveel procent de auto op deze klaar-tijd geladen moet zijn, of None:
    # dan de algemene limiet (v0.96.0). Alleen bij een laadpaal.
    target: float | None = None
    # Meer klaar-tijden op dezelfde dag (v0.269.0): warm om 07:00 én om 18:00. Een bewoner van een
    # klantwoning op 13-12-2026: "Ik wil dat hij om 7.00 én 18.00 klaar is." Sinds v0.270.0 ook bij
    # een laadpaal, en dat blijft "klaar om" (eis 5): dezelfde bewoner, "moet op dinsdag om 7u én 19u
    # vol zijn". Welke typen het mogen: `MEER_KLAAR_TYPES`.
    also_done_by: tuple[time, ...] = ()
    # Tot wanneer een programma mag uitlopen na de klaar-tijd (v0.281.0), of None: dan is de klaar-tijd hard. Binnen
    # de uitloop kiest de som vrij, bijvoorbeeld de accu na de laadpaal. De eigenaar op 07-11-2026: "In principe zijn
    # de planningen voor alle apparaten niet anders, behalve of de stroom wel of niet uit de accu moet komen."
    overrun: time | None = None


# De typen met meer klaar-tijden op een dag (`also_done_by`), zoals `meerKlaar` in schedule-sheet.js.
MEER_KLAAR_TYPES = ("boiler", "laadpaal")


@dataclass
class Window:
    """Wanneer dit apparaat mag draaien, als momenten en niet als kloktijden.

    Momenten, want de vraag "welke herhaling van elf uur" is niet te
    beantwoorden zonder het hele schema erbij. Met elke dag hetzelfde is het die
    van vanavond. Met een schema per dag kan het die van overmorgen zijn: wie
    zaterdag inplugt terwijl er pas maandag om zes uur iets klaar hoeft te zijn,
    heeft een deadline die twee dagen verderop ligt en een heel weekend om de
    goedkoopste uren uit te zoeken.
    """

    enabled: bool = False
    # Vanaf wanneer er geladen mag worden, of None als er geen ondergrens is.
    opens: datetime | None = None
    # Wanneer hij hoe dan ook begint, ook als het dan duur is. Dit stond in het
    # schemascherm, werd opgeslagen, en werd door niemand gelezen: `start_by`
    # zat wel in `DayWindow` maar kwam nooit in een `Window` terecht en dus
    # nooit in een besluit. Gevonden op 30-08-2026 bij het herbouwen van de
    # sturing. Het scherm belooft "op deze tijd start hij hoe dan ook", en dat
    # doet hij nu.
    start_by: datetime | None = None
    # Wanneer het klaar moet zijn.
    deadline: datetime | None = None
    # De dagen die de klant heeft uitgezet tussen nu en de klaar-tijd, bij hun
    # naam. Alleen voor de uitleg op de kaart: "zaterdag staat in je schema
    # uit, dus hij moet zondag om 06:00 vol zijn." Zonder dat las de eigenaar op
    # 04-09-2026 "de prijzen tot 06:00 zijn nog niet bekend" als morgenochtend,
    # en die prijzen waren er wel; de klaar-tijd was zondag.
    skipped: tuple[str, ...] = ()
    # De klaar-tijd van vandaag, als die al voorbij is en dit venster dus bij
    # een volgende dag hoort. De eigenaar op 12-09-2026 gaf de vaatwasser om 16:33
    # vrij bij klaar om 16:30; de coach plande hem voor de volgende middag en
    # zei "hij start om 13:00". Voor een programma-apparaat is dat het moment
    # om te vragen: morgen, of toch nu.
    missed: datetime | None = None
    # Het doel van de dag waarvan de klaar-tijd geldt, of None (v0.96.0). De
    # bewoner van de eerste woning op 23-09-2026, naar evcc: "op maandag werk ik
    # in Arnhem (50%), op dinsdag in Groningen (100%). De algemene limiet geldt
    # voor snelladen, continu en zon; stel je een planning in, dan is de
    # laadlimiet van de planning leidend."
    target: float | None = None
    # Tot wanneer hij mag uitlopen na de klaar-tijd (v0.281.0, `DayWindow.overrun`), of None.
    overrun: datetime | None = None


@dataclass
class Sun:
    """Wat de verwachting zegt dat er aan zon aankomt.

    Niet wat er nu gemeten wordt, dat staat in `Grid`. Dit is de voorspelling,
    en die beantwoordt een andere vraag: niet "hoeveel is er" maar "is wachten
    de moeite". Alles mag None zijn; zonder verwachting kijkt de coach gewoon
    alleen naar het heden, zoals hij altijd deed.
    """

    # Verwacht gemiddeld vermogen dit uur en het uur erna, in watt.
    now_w: float | None = None
    next_w: float | None = None
    # Wat er vandaag nog aan komt, in kWh.
    remaining_kwh: float | None = None


@dataclass
class Tariff:
    """Wat een kWh kost en opbrengt, als de prijslijst het niet zegt.

    Bij een vast contract staat het hele jaar hetzelfde getal en is er geen
    lijst. Bij een dynamisch contract staat de inkoopprijs per uur in de lijst
    en is `feed_in` wat teruglevering opbrengt.

    Allebei mogen None zijn en dat betekent "niet bekend", niet "nul". Het
    verschil is groot: nul zou zeggen dat teruglevering niets opbrengt, en dan
    lijkt bijkopen om de zon te gebruiken aantrekkelijker dan het is.
    """

    buy: float | None = None
    feed_in: float | None = None
    # Wat er vanaf een middernacht verandert (v0.284.0): (vanaf, buy, feed_in), op tijd, op de klok
    # van het huis. Op 31-12 houdt salderen op en op 1 januari verandert de energiebelasting; een
    # lijst die over middernacht loopt rekende de uren daarna tot dan met de prijs van nu.
    later: tuple = ()

    def op(self, moment: datetime) -> tuple[float | None, float | None]:
        """(buy, feed_in) voor een blok dat op `moment` begint (v0.284.0)."""
        buy, feed_in = self.buy, self.feed_in
        for vanaf, b, f in self.later:
            if moment >= vanaf:
                buy, feed_in = b, f
        return buy, feed_in


@dataclass
class Decision:
    """What to do, and what to tell the customer."""

    charge: bool
    amps: int = 0
    # Short, in the customer's terms. Shown on the card and in the log.
    reason: str = ""
    # What the coach intends beyond this minute, when it can say.
    plan: str = ""
    # Which of the rules got us here, for the log rather than for the screen.
    rule: str = ""
    # Of dit een sessie is die tegen de ladder in wordt aangehouden. Alleen om
    # te tellen hoe lang dat al duurt; de klant leest het in `reason`.
    holding: bool = False
    # Hoe lang de coach van plan is deze pauze vast te houden, in minuten, of
    # None voor "tot nader order". Dat is geen tekst maar een getal dat de
    # laadpaal meekrijgt: valt de coach weg, dan bepaalt dit of de auto blijft
    # staan of vanzelf weer gaat laden. Bij wachten op een goedkoop uur mag hij
    # verlopen, want doorladen is dan hooguit duur. Bij een volle aansluiting
    # niet, want dan is doorladen gevaarlijk.
    hold_minutes: int | None = None
    # Of dit besluit genomen is zonder te weten hoe vol de auto is. Dan is er
    # gerekend met het slechtste geval, een lege accu, en kan de bewoner het
    # beter maken door zijn accustand door te geven. De kaart en de melding
    # hangen hieraan.
    needs_soc: bool = False
    # Of een opdracht van de bewoner zelf op het punt staat de klaar-tijd te
    # kosten. De coach zet die opdracht niet opzij, want het is zijn huis, maar
    # zwijgen hoort hier ook niet: dan staat de auto morgen leeg en is er niets
    # kapot om naar te wijzen.
    deadline_risk: bool = False
    # Voor een apparaat met een programma: wanneer hij gepland staat om te
    # beginnen, als dat later is dan nu. Tekst (ISO), want dit gaat zo het
    # paneel in. Zie `plan_programma`.
    starts_at: str | None = None
    # De blokken die het plan koos, voor de vooruitblik op het overzicht
    # (v0.133.0): [{"start", "end", "kwh"}], momenten als tekst. Alleen bij een
    # boiler; zie `plan_boiler` en `vooruitblik` in coach.py.
    blokken: list[dict] | None = None


# --- The sums -------------------------------------------------------------


def amps_for(watts: float, phases: int) -> float:
    """Turn a power into a current, on one phase or on three."""
    return watts / (VOLTS * max(1, phases))


def watts_for(amps: float, phases: int) -> float:
    """And back again."""
    return amps * VOLTS * max(1, phases)


def meter_loopt_achter(grid: Grid, charger: Charger) -> bool:
    """Of de eigen meter van de paal nog niet bij is met wat er gevraagd is.

    Wat er in die woning op 20-08-2026 misging. Hij zette snelladen aan, de coach
    schreef 16 A, de paal trok op, en de fasemeting van het huis stond al op 16
    terwijl de paal zelf nog 2,7 A meldde. Het verschil van 13,3 A werd toen aan
    het huis toegerekend terwijl het de auto zelf was, en er kwam 8 A uit. Een
    ronde later klopte het weer.

    Alleen waar terwijl de paal optrekt: er is meer gevraagd dan hij zegt af te
    nemen, en dat verschil is groter dan een stap. Zonder de sensor die de
    staande limiet teruggeeft is er niets om mee te vergelijken, en dan blijft
    het zoals het was.

    **En dezelfde na-ijl bestaat bij het afbouwen.** Die kant stond er niet in.
    Stopt de paal, dan staat zijn eigen meter meteen op nul terwijl de
    fasemeting van het huis zijn stroom nog een halve minuut meedraagt. Dat
    verschil werd dan aan het huis toegerekend, en de coach meldde dat de
    aansluiting te zwaar belast was terwijl er niets liep. Gezien in de klantwoning
    op 29-08-2026 om 11:27:06, met de kabel er al uit: `regel=no-room`.

    **En een naijl duurt niet eeuwig** (v0.113.1). Een auto die blijvend meer
    dan een stap onder zijn limiet blijft, leek hier altijd een meter die nog
    moest bijkomen, en dan hield de rail van `ceiling_amps` het plafond vast
    op wat er stond. Bij de eigenaar op 30-09-2026 gaf de Easee 13 A door op
    een limiet van 14, en snelladen bleef tien minuten op 14 terwijl er 16
    paste. Blijft het verschil langer staan dan de aanloop (`RAMP_MINUTES`),
    dan is het de auto en niet de meter, en telt wat de paal zelf meet. Elke
    stap omhoog begint die klok opnieuw, want daarna loopt de meter echt even
    achter (`achter_s`, bijgehouden in coach.py).
    """
    if charger.limit_amps is None:
        return False
    if not charger.charging:
        return grid.recent_charger_amps > STEP_AMPS
    if grid.achter_s >= RAMP_MINUTES * 60:
        return False
    return charger.limit_amps - grid.charger_amps > STEP_AMPS


def gevraagde_amps(grid: Grid, charger: Charger) -> float:
    """Het getal waarvan zeker is dat het van de paal komt en niet van het huis.

    Terwijl hij optrekt is dat de limiet die de coach erop gezet heeft. Is hij
    net gestopt, dan staat die limiet op nul terwijl de fasemeting zijn stroom
    nog draagt, en dan is het wat hij zojuist nog trok. Zonder dat onderscheid
    knijpt de rail in `ceiling_amps` op een nul die niets betekent.
    """
    if charger.charging and charger.limit_amps is not None:
        return charger.limit_amps
    return grid.recent_charger_amps


def charger_share(grid: Grid, charger: Charger) -> float:
    """Hoeveel ampère van de zwaarste fase van de laadpaal zelf is.

    Normaal is dat gewoon wat de paal meet. Loopt zijn meter achter, dan telt
    wat de coach zelf gevraagd heeft, want dat is het enige getal waarvan hij
    zeker weet dat het niet van het huis komt. Nooit meer dan er op die fase
    werkelijk loopt: meer aan de paal toerekenen dan er stroomt zou het huis
    stroom teruggeven die er niet is.
    """
    if not meter_loopt_achter(grid, charger):
        return grid.charger_amps
    zwaarste = max(grid.phase_amps) if grid.phase_amps else 0.0
    return max(grid.charger_amps, min(gevraagde_amps(grid, charger), zwaarste))


def ruimten(
    grid: Grid, charger: Charger, marge: bool = True, piek: bool = False
) -> list[tuple[str, float]]:
    """Wat er onder elke zekering nog past, op naam: "" is de hoofdaansluiting.

    Per zekering dezelfde som: de zwaarste fase min wat daarvan van de paal
    zelf is, dat is het huis; de zekering min het huis min de marge min wat er
    deze ronde al aan een ander laadpunt onder dezelfde zekering is toegezegd.
    Een groep zonder meter heeft geen huis: daar telt alleen de toezegging.

    Met `piek` dezelfde som op de hoogste meting van het venster in plaats van
    op de mediaan, waar de coach die bijhoudt; zie `ruimten_nu`.
    """
    uit: list[tuple[str, float]] = []
    fasen = (grid.phase_peak_amps if piek else []) or grid.phase_amps
    if fasen:
        household = max(fasen) - charger_share(grid, charger)
        ruimte = grid.fuse_amps - max(0.0, household) - grid.reserved_amps
        if marge:
            ruimte -= fuse_margin(grid)
        uit.append(("", ruimte))
    for groep in grid.circuits:
        fasen = (groep.phase_peak_amps if piek else []) or groep.phase_amps
        if fasen:
            # De paal zit ook in de meting van zijn eigen groep, en nooit voor
            # meer dan er op die groep werkelijk loopt.
            aandeel = min(charger_share(grid, charger), max(fasen))
            household = max(fasen) - aandeel
            ruimte = groep.fuse_amps - max(0.0, household) - groep.reserved_amps
        else:
            ruimte = groep.fuse_amps - groep.known_amps - groep.reserved_amps
        if marge:
            ruimte -= fuse_margin_van(groep.fuse_amps, groep.margin_amps)
        uit.append((groep.name, ruimte))
    return uit


def ruimten_nu(grid: Grid, charger: Charger) -> list[tuple[str, float]]:
    """`ruimten`, maar omhoog alleen als de hoogste meting van het venster ook past.

    Omlaag gaat op de mediaan, zoals altijd: één sample dat nergens bij hoort
    mag een laadbeurt niet knijpen. Omhoog is iets anders. Bij de eigenaar op
    30-09-2026 stond er tijdens het laden een apparaat van zo'n 10 A op één
    fase dat om de tien tot twintig seconden aan en uit ging. De coach zakte
    van 16 naar 12 A, en ging een minuut later terug naar 16 op één meting die
    in een dal viel (12:46:28: de fase op 10 A, twaalf seconden later weer op
    21); met de auto terug op 16 A stond die fase daarna telkens op 24 A, en
    dat vier keer in een kwartier: 16, 13, 12, 16.

    Dus: wat er boven de staande limiet bij zou komen, komt er alleen bij als
    het ook past naast de hoogste meting van het venster. Nooit lager dan wat
    er al stond, want dat is de vraag van de mediaan. Alleen voor een paal die
    laadt en zijn limiet teruggeeft; een beurt die begint telt zoals altijd.
    De metingen van vóór een stap omlaag dragen de oude stroom van de paal
    nog, dus na zo'n stap blijft hij het venster lang staan. Dat is de bedoeling.
    """
    alle = ruimten(grid, charger)
    staand = charger.limit_amps if charger.charging else None
    if staand is None or staand < MIN_AMPS:
        return alle
    pieken = ruimten(grid, charger, piek=True)
    return [
        (naam, ruimte if ruimte <= staand else max(float(staand), min(ruimte, top)))
        for (naam, ruimte), (_naam, top) in zip(alle, pieken)
    ]


def knelpunt(grid: Grid, car: Car, charger: Charger) -> str | None:
    """De naam van de groep waarvan de zekering het laden tegenhoudt.

    "" als het de hoofdaansluiting is, None als het de paal of de auto is en
    niet een zekering. Voor de zin op de kaart: "meer past er nu niet onder de
    zekering van de garage" is een antwoord, "onder je zekering" is dat bij een
    hoofdzekering van 25 A en een garage van 16 A niet.
    """
    if not fuse_limited(grid, car, charger):
        return None
    alle = ruimten_nu(grid, charger)
    return min(alle, key=lambda paar: paar[1])[0] if alle else None


def _soort(grid: Grid | None, naam: str) -> str:
    """"groep" of "onderverdeelkast", voor een kast of groep met deze naam."""
    for groep in (grid.circuits if grid is not None else []):
        if groep.name == naam:
            return groep.soort or "groep"
    return "groep"


FASEN = ("l1", "l2", "l3")


def apparaat_fase(apparaat: dict | None, rij: dict | None = None, groep: dict | None = None) -> str:
    """Op welke fase een apparaat hangt (v0.169.0): "l1", "l2", "l3", "drie" of "" (weet ik niet).

    De eigenaar op 27-10-2026: "hoe weet de coach dat dit fase 1 is? Die heb ik bij mijn apparaten
    namelijk nooit ingevuld." Tot dan vulde de coach L1 in. Nu de keuze van de bewoner bij het
    apparaat (`phase`), en anders wat er van daarvoor stond: de fase van een batterij
    (`battery.phase`), of die bij een groep van drie fasen (`rij`), waar een keuzelijst voor was. Die
    bij een groep van één fase was nooit te kiezen en telt niet. Dezelfde regel als `apparaatFase` in
    devices.js.
    """
    apparaat = apparaat or {}
    eigen = apparaat.get("phase")
    if eigen in (*FASEN, "drie"):
        return str(eigen)
    batterij = (apparaat.get("battery") or {}).get("phase")
    if batterij in FASEN:
        return str(batterij)
    if rij and groep is not None and int(groep.get("phases") or 3) != 1 and rij.get("phase") in FASEN:
        return str(rij["phase"])
    return ""


def groepen_keten(circuits: list, apparaat: dict) -> list[dict]:
    """De groepen waar dit apparaat aan hangt, van onder naar boven.

    Een apparaat wijst naar één groep (`circuit`), en een groep naar de groep erboven (`parent`). De
    hoofdaansluiting staat er niet in: die is er altijd. Een kring of een groep die niet bestaat
    eindigt de keten. Staat het apparaat bij een groep onder Groepen (v0.165.0), dan hangt het
    daaraan: één plek (v0.168.0). Tot dan kon "Hangt aan" iets anders zeggen dan de groep.
    """
    groepen = {g.get("id"): g for g in circuits or [] if isinstance(g, dict) and g.get("id")}
    keten: list[dict] = []
    volgende = apparaat.get("circuit") or ""
    for groep in groepen.values():
        if any(isinstance(r, dict) and r.get("device") == apparaat.get("id") for r in groep.get("devices") or []):
            volgende = groep.get("id")
            break
    while volgende and volgende in groepen and len(keten) < 12:
        groep = groepen[volgende]
        if any(g is groep for g in keten):
            break
        keten.append(groep)
        volgende = groep.get("parent") or ""
    return keten


def groep_fase(groep: dict, apparaten: list[dict], circuits: list) -> tuple[str, list[str]]:
    """Op welke fase een groep van één fase zit (v0.169.0), en wie dat tegenspreekt.

    De keuze "Op fase" bij de groep, en anders de fase van de apparaten waarvan de keten door deze
    groep loopt, als die het met elkaar eens zijn. Anders "": fase onbekend, en dat zegt het paneel
    ook. De tweede waarde zijn de namen van de apparaten met een andere fase; die horen er niet te
    zijn. Dezelfde regel als `groepFase` in devices.js.
    """
    fasen: dict[str, list[str]] = {}
    for apparaat in apparaten or []:
        if not isinstance(apparaat, dict) or not any(g is groep or g.get("id") == groep.get("id")
                                                     for g in groepen_keten(circuits, apparaat)):
            continue
        rij = next((r for r in groep.get("devices") or [] if isinstance(r, dict) and r.get("device") == apparaat.get("id")), None)
        fase = apparaat_fase(apparaat, rij, groep)
        if fase in FASEN:
            fasen.setdefault(fase, []).append(str(apparaat.get("name") or apparaat.get("id") or ""))
    gekozen = groep.get("phase") if groep.get("phase") in FASEN else ""
    if not gekozen and len(fasen) == 1:
        gekozen = next(iter(fasen))
    anders = [naam for fase, namen in fasen.items() if fase != gekozen for naam in namen] if gekozen else []
    if not gekozen and len(fasen) > 1:
        anders = [naam for namen in fasen.values() for naam in namen]
    return gekozen, anders


def groep_apparaten_amps(
    groep: dict, apparaten: list[dict], watts: Callable[[str], float | None],
    getal: Callable[[str], float | None] | None = None,
) -> dict[str, float] | None:
    """Wat de apparaten die bij een groep zonder meter gekozen zijn per fase trekken (v0.165.0).

    De bewoner van een klantwoning op 26-10-2026: wasmachine en droger samen op één groep, elk op
    een eigen plug, en een eigen meter past niet meer in de kast. Sven: "Onder Groepen laat je het
    vinkje van aparte kWh-meter dan uit, maar voeg je per groep een of meerdere apparaten toe."

    None als de groep een meter heeft (die wint), als er niets gekozen is, of als één van de sensoren
    niets zegt: een som zonder een van de apparaten is geen som. `watts` leest een vermogenssensor in
    watt. Een groep op één fase telt alles op L1, de plek van zijn sensoren, welke fase het ook is.

    Op een groep van drie fasen telt een apparaat op zijn eigen fase (`apparaat_fase`, v0.169.0), een
    apparaat op drie fasen op elke fase (zijn gemeten stroom, of een derde van zijn vermogen), en een
    apparaat waarvan de fase onbekend is op de zwaarste fase van de rest. Zo doet de batterij het al:
    "Weet je het niet, dan telt de zwaarste fase."

    Sinds v0.168.0 met de stroom en de spanning van een plug als die er zijn (`entities.current`,
    `entities.voltage`, gelezen met `getal`): een gemeten stroom telt zoals hij is, een apparaat zonder
    telt als vermogen gedeeld door de gemeten spanning van de groep, en zonder spanning door 230 V.
    Dezelfde som als `readCircuits` in data-source.js.
    """
    if any(((groep.get("sensors") or {}).get(k) or {}).get("current") for k in ("l1", "l2", "l3")):
        return None
    rijen = [r for r in groep.get("devices") or [] if isinstance(r, dict) and r.get("device")]
    if not rijen:
        return None
    op_id = {a.get("id"): a for a in apparaten if isinstance(a, dict)}
    een = int(groep.get("phases") or 3) == 1
    uit = {k: 0.0 for k in (("l1",) if een else ("l1", "l2", "l3"))}
    lees = getal or (lambda _e: None)
    spanningen = [
        v for r in rijen
        if (e := ((op_id.get(r["device"]) or {}).get("entities") or {}).get("voltage"))
        and (v := lees(e)) is not None and v > 0
    ]
    volt = spanningen[0] if spanningen else VOLTS
    onbekend = 0.0
    for rij in rijen:
        apparaat = op_id.get(rij["device"]) or {}
        entity = apparaat.get("entity") or ""
        w = watts(entity) if entity else None
        if w is None:
            return None
        stroom_e = (apparaat.get("entities") or {}).get("current")
        stroom = lees(stroom_e) if stroom_e else None
        if een:
            uit["l1"] += abs(stroom) if stroom is not None else max(0.0, w) / volt
            continue
        fase = apparaat_fase(apparaat, rij, groep)
        if fase == "drie":
            for key in uit:
                uit[key] += abs(stroom) if stroom is not None else max(0.0, w) / volt / 3
        elif fase in uit:
            uit[fase] += abs(stroom) if stroom is not None else max(0.0, w) / volt
        else:
            onbekend += abs(stroom) if stroom is not None else max(0.0, w) / volt
    if onbekend:
        zwaarste = max(uit, key=lambda k: uit[k])
        uit[zwaarste] += onbekend
    return uit


def zekering_van(naam: str | None, grid: Grid | None = None) -> str:
    """Hoe de zekering heet in een zin: "je zekering" of "de zekering van de groep Garage"."""
    if not naam:
        return t("je zekering")
    return t("de zekering van de {soort} {naam}", soort=t(_soort(grid, naam)), naam=naam)


def ceiling_amps(grid: Grid, car: Car, charger: Charger) -> int:
    """The most this charger may draw right now, whatever the reason to charge.

    Three ceilings at once, and the lowest wins: what the charging point can
    deliver, what the car accepts, and what is left under the fuse on the
    heaviest phase. The charger's own current is taken out of that phase
    reading first, otherwise it reads its own charging as household load and
    walks itself down to the floor. Sinds v0.75.0 telt elke zekering waar de
    paal onder hangt, de hoofdaansluiting en elke groep; zie `ruimten`.
    """
    limits = [charger.max_amps]
    if car.max_amps:
        limits.append(car.max_amps)
    # En wat de lastbewaker vrijgeeft, als hij dat meldt. Dat is een eigen
    # plafond en geen tweede zekering: het huisverbruik zit er al af. Zie
    # `beschikbaar_van_bewaker`.
    bewaker = beschikbaar_van_bewaker(grid)
    if bewaker is not None:
        limits.append(bewaker)
    groep = circuit_ceiling(charger)
    if groep is not None:
        limits.append(groep)

    for _naam, ruimte in ruimten_nu(grid, charger):
        if meter_loopt_achter(grid, charger):
            # De veiligheidsrail. Zolang de meter achterloopt is een deel van
            # deze som een aanname, en op een aanname mag er nooit méér gevraagd
            # worden dan er al gevraagd wás. Zo kan de correctie een onnodige
            # stap terug voorkomen, maar nooit een stap vooruit rechtvaardigen;
            # opschroeven wacht tot de paal het zelf bevestigt, en dat is één
            # ronde later. De marge blijft dus onaangeroerd, zoals afgesproken
            # met de eigenaar op 26-08-2026.
            #
            # Sinds v0.113.1 heeft hij een einde: na de aanloop is een verschil
            # dat blijft staan de auto en niet de meter, en dan rekent deze som
            # met wat de paal meet. Zie `meter_loopt_achter`.
            #
            # **Maar hij mag nooit onder de ondergrens duwen.** Deze rail zegt
            # "niet meer dan je al vroeg", en dat is iets anders dan "stop".
            # Stopt een paal die op 5,5 A liep, dan is `gevraagde_amps` 5,5, en
            # zonder deze grens komt het plafond op 5 uit: onder `MIN_AMPS`, dus
            # `no-room`, dus "je aansluiting is te zwaar belast" terwijl het huis
            # zeven ampère trok en de zekering 25 A is.
            #
            # Precies dat gebeurde in de klantwoning op 30-08-2026 om 12:47:36 en
            # om 15:02:58. Beide keren stond er een ronde lang dat de aansluiting
            # vol zat, met de fasen op 5, 5 en 7. Ik heb er die dag twee keer
            # naar gezocht in de meting terwijl het de rail zelf was.
            #
            # Of er werkelijk geen ruimte is, beslist de som over de fasen
            # hierboven. Die staat er nog en wint gewoon als hij lager uitkomt.
            ruimte = min(ruimte, max(gevraagde_amps(grid, charger), float(MIN_AMPS)))
        limits.append(ruimte)

    return int(max(0, min(limits)))


def _aansluiting(grid: Grid, car: Car, charger: Charger) -> str:
    """Het onderwerp van de zin over een volle zekering: de aansluiting of een groep."""
    alle = ruimten(grid, charger)
    krapste = min(alle, key=lambda paar: paar[1])[0] if alle else ""
    if not krapste:
        return t("Je aansluiting")
    return t("De {soort} {naam}", soort=t(_soort(grid, krapste)), naam=krapste)


def circuit_ceiling(charger: Charger) -> float | None:
    """Wat er gevraagd mag worden zonder dat de paal zijn eigen groep overschrijdt.

    Een auto trekt niet precies wat er gevraagd is. In de klantwoning op
    06-09-2026 om 04:18:30: limiet 16 A, de Ford trok 16,9 A op één fase, en
    de groep van de paal staat op 16 A. Om 04:25:57 hield de paal ermee op,
    startte opnieuw op drie fasen, en daar haakte de Ford op af met een
    storing. De coach had dat niet kunnen zien: hij rekende met drie fasen en
    kende de grens van de groep niet.

    Dus: zoveel als de auto boven de limiet uitkomt, zoveel blijft de coach
    onder de groep. Dat getal is gemeten en niet aangenomen, en het is nul
    zolang de auto netjes onder zijn limiet blijft, zoals dezelfde Ford op drie
    fasen doet (14,4 A op 16).
    """
    if charger.circuit_amps is None:
        return None
    overschot = 0.0
    if charger.charging and charger.limit_amps:
        overschot = max(0.0, charger.actual_amps - charger.limit_amps)
    return charger.circuit_amps - overschot


def fuse_limited(grid: Grid, car: Car, charger: Charger) -> bool:
    """Whether the fuse is what is holding the charge down, not the charger or the car.

    Worth telling apart, because they read completely differently. "Snelladen
    staat aan, dus hij laadt op 8 A" sounds like a broken button; "meer past er
    nu niet onder je zekering" is an answer. De eigenaar op 20-08-2026, die precies dat
    vroeg toen hij snelladen aanzette en er 8 A uit kwam.
    """
    hardware = [charger.max_amps] + ([car.max_amps] if car.max_amps else [])
    return any(ruimte < min(hardware) for _naam, ruimte in ruimten_nu(grid, charger))


def plafond_zin(grid: Grid, car: Car, charger: Charger, ceiling: int) -> str:
    """Waarom er minder gevraagd wordt dan de paal en de auto kunnen, of "".

    De eigenaar op 30-09-2026 las tien minuten "Snelladen staat aan, dus hij
    laadt op 14 A, ongeacht de prijs" bij een paal van 16 A. Wat hem op 14
    hield was de rail van `ceiling_amps`: de auto nam minder dan er gevraagd
    was, en dan vraagt de coach niet meer. `fuse_limited` kent alleen de
    zekering, en alles wat het plafond verder laag houdt viel in de zin die
    zegt dat er niets aan de hand is. Eén reden, de eerste die past.
    """
    hardware = min([charger.max_amps] + ([car.max_amps] if car.max_amps else []))
    if ceiling >= int(hardware):
        return ""
    if fuse_limited(grid, car, charger):
        return t(
            "Meer past er nu niet onder {zekering}. Zodra je huis minder vraagt, gaat hij omhoog.",
            zekering=zekering_van(knelpunt(grid, car, charger), grid),
        )
    bewaker = beschikbaar_van_bewaker(grid)
    if bewaker is not None and int(bewaker) <= ceiling:
        return t("Meer geeft je lastbewaker nu niet vrij.")
    groep = circuit_ceiling(charger)
    if groep is not None and int(groep) <= ceiling:
        return t("Meer past er niet op de groep van de lader.")
    if meter_loopt_achter(grid, charger):
        return t("Hoger gaat hij zodra de auto dat ook neemt.")
    return ""


def beschikbaar_van_bewaker(grid: Grid) -> float | None:
    """Wat de lastbewaker op dit moment vrijgeeft voor het laden.

    **Dit is geen grens van de aansluiting maar een restwaarde**, en dat verschil
    is precies waar v0.44.0 de fout in ging. Daar werd dit getal als een tweede
    zekering behandeld, en dan gaat het huisverbruik er twee keer vanaf.

    Nagemeten in de klantwoning op 30-08-2026, met `sensor.1_equalizer_limiet`:

    | moment | bewaker meldt | paal trok | huis zelf |
    |---|---|---|---|
    | 29-08 16:50 | 18 A | 15,0 A | ongeveer 5 A |
    | 29-08 17:20 | 20 A | 3,7 A | ongeveer 0 A |
    | 30-08 11:15 | 17 A | 0 A | ongeveer 5 A |

    Twee dingen staan daarmee vast. Het getal beweegt mee met wat het huis
    trekt, dus het huisverbruik zit er al af. En de paal zelf telt er niet in
    mee: om 16:50 trok hij vijftien ampère terwijl er achttien beschikbaar
    stond. Dat tweede is het belangrijkst, want het betekent dat er geen
    kringetje ontstaat waarin de coach zijn eigen laden voor huisverbruik
    aanziet en zichzelf naar beneden praat. Dezelfde valkuil als bij het
    overschot; zie `_read` in coach.py.

    Er gaat geen marge af. De bewaker rekent zelf al over de zekering en past
    zijn getal live aan, dus vragen wat hij vrijgeeft is per definitie niet meer
    dan hij toestaat. De marge in `fuse_margin` gaat over het huis dat zo meteen
    iets bijschakelt, en die staat er nog gewoon naast.
    """
    if grid.balancer_amps is None or grid.balancer_amps <= 0:
        return None
    return grid.balancer_amps


def fuse_margin(grid: Grid) -> float:
    """Hoeveel ruimte er onder de zekering vrij blijft.

    Een vast aantal ampère of een aandeel van de zekering, en het grootste van
    de twee wint. Zie `FUSE_MARGIN_SHARE` voor waarom een vast getal alleen niet
    volstaat.
    """
    return fuse_margin_van(grid.fuse_amps, grid.margin_amps)


def fuse_margin_van(fuse_amps: float, margin_amps: float) -> float:
    """Dezelfde marge voor elke zekering, ook die van een groep."""
    return max(margin_amps, fuse_amps * FUSE_MARGIN_SHARE)


def hoofd_marge(fuse_amps: float, lastbewaker: bool = False, ingesteld: Any = None) -> float:
    """De marge onder de hoofdzekering, in ampère (v0.192.0).

    De ondergrens is wat de coach altijd aanhield: `FUSE_MARGIN_AMPS` of `FUSE_MARGIN_SHARE` van de
    zekering, het grootste van de twee, en `BALANCER_MARGIN_AMPS` met een eigen lastbewaker. Daarboven
    kiest de bewoner of de installateur zelf (`strategy.fuse_margin_amps`); lager kan niet. De eigenaar
    op 02-11-2026: "marge stel ik zelf in dat moet de klant ook kunnen instellen tot een minimum
    veiligheidsmarge hard gecodeerd". Elke plek die de marge van de hoofdzekering nodig heeft, gaat
    hierlangs: de paal (`Grid.margin_amps`), de batterij en de grenzen in coach.py.
    """
    ondergrens = fuse_margin_van(fuse_amps, BALANCER_MARGIN_AMPS if lastbewaker else FUSE_MARGIN_AMPS)
    try:
        gekozen = float(ingesteld) if ingesteld not in (None, "") else 0.0
    except (TypeError, ValueError):
        gekozen = 0.0
    return max(ondergrens, gekozen)


# The words the Easee reports when something other than the coach is holding the
# charger down. Kept as a set of the brand's own strings rather than translated,
# because this is read from a sensor and never shown as it is.
HELD_BACK_REASONS = frozenset(
    {
        "limited_by_equalizer",
        "eq_too_low_current",
        "limited_by_load_balancing",
        "limited_by_circuit_dynamic_limit",
        "limited_by_circuit_fuse",
        "limited_by_circuit_max_limit",
        "max_circuit_current_too_low",
        "max_dynamic_circuit_current_too_low",
        "awaiting_load_balancing",
    }
)


# En welke daarvan over de lastbewaker van de aansluiting gaan en niet over de
# eigen groep van de lader. Alleen bij deze eerste zegt de bewakersensor iets
# over dezelfde vraag, en kan hij dus tegenspreken wat de paal meldt.
BALANCER_REASONS = frozenset(
    {
        "limited_by_equalizer",
        "eq_too_low_current",
        "limited_by_load_balancing",
        "awaiting_load_balancing",
    }
)


def held_back(charger: Charger) -> bool:
    """Whether something outside the coach is keeping this charger down."""
    return charger.no_current_reason in HELD_BACK_REASONS


# Wat een paal meldt zolang de laadbeurt nog goedgekeurd moet worden. Dit staat
# bewust níet in HELD_BACK_REASONS: dat zou de coach op de rustige herhaalklok
# zetten, en juist het elke ronde opnieuw sturen is wat de paal in de klantwoning
# op 29-08-2026 aan de praat kreeg. Het is alleen bedoeld om het goede te zeggen.
AUTHORISATION_REASONS = frozenset({"pending_authorization", "awaiting_authorization"})


# The word the Easee reports when the coach's own dynamic limit is the binding
# one. Only used as a fallback: reading the limit itself is brand independent.
OWN_LIMIT_REASON = "limited_by_charger_dynamic_limit"


def throttled_by_coach(charger: Charger) -> bool:
    """Whether the coach's own limit is the thing keeping this charger down.

    This is the difference between "it cannot go faster" and "I am not asking
    for faster", and mixing the two up is expensive. Op 20-08-2026 stond er om
    15:48 een auto op 12% aan de paal, zonvolgend op 6 A. De klaar-tijdsom
    rekende met die gemeten 6 A, zag dat 06:00 zo niet gehaald werd en zette hem
    tot de volgende ochtend op vol vermogen. Op 14 A had hij pas om 23:46 hoeven
    beginnen: ruim acht uur later, en al die tijd was er zon of een goedkoop uur
    te pakken geweest.

    Reading the limit that stands on the charger settles it without knowing the
    brand: draw it to within a step and nothing else is in the way, because the
    only thing the charger is respecting is what the coach put there. Without
    that sensor the brand's own wording is the next best answer, and without
    that too the caller falls back on the measured current, which is what it
    always did.
    """
    if charger.limit_amps is not None:
        return charger.actual_amps >= charger.limit_amps - STEP_AMPS
    return charger.no_current_reason == OWN_LIMIT_REASON


def charging_pace(now: datetime, charger: Charger, wanted: int) -> int:
    """What this charger is really going to draw, not what it was asked for.

    Asking is not the same as getting. A load balancer on the connection holds
    the charger under the limit the coach set, and a car that is nearly full
    tapers off by itself. Either way the deadline sum goes wrong in the one
    direction that matters: the coach believes it has hours in hand, waits for a
    cheaper one, and the car is not full in the morning.

    So once a session has settled, the measured current is what counts. During
    the first few minutes it is not: everything is still ramping up and reading
    that as the pace would have the coach charge far earlier than it needs to.

    And neither does it count while the coach is its own brake. A charging point
    that is following the sun draws six amps because it was told to, not because
    that is all it can do, and reading that back as the pace is how the coach
    talks itself into charging at full power all afternoon. See
    `throttled_by_coach`.
    """
    if not charger.charging or charger.started_at is None or charger.actual_amps <= 0:
        return wanted
    if echte_duur(charger.started_at, now) < timedelta(minutes=RAMP_MINUTES):
        return wanted
    if charger.actual_amps >= wanted - STEP_AMPS:
        return wanted
    if throttled_by_coach(charger):
        return wanted
    return max(MIN_AMPS, int(charger.actual_amps))


def doel_van(car: Car) -> float:
    """Tot hoever deze auto geladen hoort te worden, 10 tot 100.

    Eén plek, want het staat in het profiel van de klant en dat kan leeg zijn,
    nul, of een getal waar niemand iets aan heeft. Alles buiten bereik leest als
    "gewoon vol": een doel van nul zou een auto opleveren die nooit laadt, en
    dat is de ene fout die een klant niet vergeeft.
    """
    waarde = car.target_percent
    if not waarde or waarde <= 0 or waarde > 100:
        return 100.0
    return max(10.0, float(waarde))


def doel_bereikt(car: Car) -> bool:
    """Of de accustand zegt dat deze auto is waar hij wezen moet.

    Met `DOEL_MARGE` speling, want een accusensor is nooit fijner dan een
    procent. Zonder accustand valt er niets te zeggen en is het antwoord onwaar:
    dan is "klaar" van de paal het enige dat er is.

    Bij een doel van 100 is dit precies wat `FULL_PERCENT` altijd deed, dus een
    installatie zonder ingevuld doel merkt er niets van.
    """
    if car.soc_percent is None:
        return False
    return car.soc_percent >= doel_van(car) - DOEL_MARGE


def klaar_zin(car: Car, volgens_accu: bool = False) -> str:
    """Waarom er niets meer gebeurt, in de woorden die op dat moment kloppen.

    Drie gevallen, en het verschil doet ertoe. Staat de auto op zijn doel, dan
    is er niets aan de hand en hoort dat er ook zo te staan: "vol" bij een doel
    van 100, en anders het percentage met de reden erbij, want wie 80% instelt
    wil niet elke beurt lezen dat zijn auto niet vol is. Stopt hij eronder, dan
    is er wél iets aan de hand en blijft de hint over de laadgrens staan: dat
    was op 16-09-2026 precies de goede gok, alleen stond het doel toen nog
    nergens.

    `volgens_accu` is voor het geval dat de accustand het zegt en de paal nog
    niets gemeld heeft. Dat is een ander bericht dan hetzelfde nieuws van de
    paal, want wie 80% instelt terwijl zijn auto tot 100 laadt hoort te lezen
    dat de coach ermee ophoudt en niet dat de auto niet meer wil.
    """
    if car.soc_percent is None:
        return t("De auto is vol.")
    # Afgerond en niet afgekapt, net als "de accu ging van ... naar ...%" in het
    # verslag: op 25-09-2026 stond er "staat op 92%" en "naar 93%" in één bericht.
    stand = round(car.soc_percent)
    if not doel_bereikt(car):
        return t(
            "De auto laadt niet verder en staat op {stand}%. Mogelijk staat er een laadgrens in de auto.",
            stand=stand,
        )
    if doel_van(car) >= FULL_PERCENT:
        return (
            t("De auto is vol volgens zijn accustand.")
            if volgens_accu
            else t("De auto is vol.")
        )
    return (
        t("De auto staat op {stand}% en dat is waar je hem wilde hebben.", stand=stand)
        if volgens_accu
        else t("De auto staat op {stand}% en verder hoeft hij niet.", stand=stand)
    )


def energy_needed_kwh(car: Car) -> float | None:
    """How much still has to go into this car, when that is knowable.

    Needs both a battery size and a state of charge. Without them the coach
    charges the cheapest hours until the car stops by itself, which is not as
    clever but never wrong.

    Tot het doel uit het profiel en niet tot vol: laadt de bus tot 80%, dan is
    er boven de 80 niets meer nodig en hoeft er ook geen uur voor gepland te
    worden.
    """
    if car.guest or not car.capacity_kwh or car.soc_percent is None:
        return None

    missing = max(0.0, (doel_van(car) - car.soc_percent) / 100.0 * car.capacity_kwh)
    return missing / rendement_van(car)


def worst_case_kwh(car: Car) -> float | None:
    """Hoeveel er in moet als niemand weet hoe vol de auto is.

    Het slechtste geval, en dat is hier het enige eerlijke antwoord: een lege
    accu. Daarmee kan de coach wél uitrekenen hoe laat hij uiterlijk moet
    beginnen, zonder één verzonnen getal, want de capaciteit staat gewoon in het
    autoprofiel.

    Dat is geen reden om vroeg te gaan laden. Het is een uiterste
    startmoment, meer niet: tot dat moment wacht hij, en ondertussen vraagt hij
    de bewoner om de accustand, waarmee het meteen scherper wordt.
    """
    if car.guest or not car.capacity_kwh:
        return None
    return doel_van(car) / 100.0 * car.capacity_kwh / rendement_van(car)


def charge_cost(watts: float, surplus_w: float, buy: float, feed_in: float) -> float:
    """Wat een kWh in de auto kost als je nu laadt, alles meegerekend.

    Twee posten. De zon die je zelf gebruikt kost je wat je er anders voor had
    gekregen: de terugleververgoeding, na aftrek van de kosten die je
    leverancier daarover rekent. Wat er aan die zon tekortkomt koop je in tegen
    de prijs van dit moment.

    Zo wordt "laden op de zon" een bedrag per kWh dat je naast andere uren kunt
    leggen, en dat is de enige eerlijke manier om te beslissen. Levert de zon
    genoeg, dan komt er de terugleververgoeding uit en dat is bijna altijd het
    goedkoopste moment van de dag. Levert hij bijna niets, dan komt de
    inkoopprijs eruit en wint een goedkoop nachtuur vanzelf.
    """
    power = max(watts, 1.0) / 1000.0
    eigen = min(max(0.0, surplus_w) / 1000.0, power)
    gekocht = power - eigen
    return (eigen * feed_in + gekocht * buy) / power


def cheapest_price(prices: list[dict], since: datetime, until: datetime | None) -> float | None:
    """De laagste prijs die er tussen nu en de klaar-tijd nog aankomt."""
    usable = [
        row["price"]
        for row in prices
        if row["end"] > since and (until is None or row["start"] < until)
    ]
    return min(usable) if usable else None


def hours_needed(car: Car, amps: int, assume_empty: bool = False) -> float | None:
    """Hoe lang dat duurt bij deze stroom.

    Het aantal fasen staat in het autoprofiel en is geen aanname meer, dus deze
    som rekent er gewoon mee. Dat was anders zolang "allebei" bestond: dan werd
    hier het traagste geval genomen, want een auto die kan wisselen verraadt zich
    pas als hij laadt, en drie fasen aannemen die er één blijken te zijn levert
    een auto op die 's ochtends halfvol staat.

    De prijs daarvan was hoog. In de klantwoning stond op 29-08-2026 een bus van
    65 kWh op 12%: met "allebei" rekende deze som 17,2 uur en sloeg de
    klaar-tijdregel om 11:13 al aan, waarna hij op 16 A van het net laadde
    terwijl er zon lag. Met driefasig is het 5,7 uur en had hij tot 01:07 de tijd.

    Klopt de keuze in het profiel niet met wat er werkelijk gebeurt, dan is dat
    te zien zodra er stroom loopt en zegt `_fasetip` in coach.py het.

    Met `assume_empty` wordt gerekend alsof de accu leeg is. Dat is wat er
    overblijft als de accustand onbekend is, en het levert het uiterste
    startmoment op.
    """
    energy = worst_case_kwh(car) if assume_empty else energy_needed_kwh(car)
    if energy is None or amps <= 0:
        return None
    kw = watts_for(amps, car.phases) / 1000.0
    if assume_empty:
        return energy / kw
    uren = _uren_met_afbouw(car, kw, energy)
    # Een geschatte accustand krijgt een uur extra. De eigenaar op 06-09-2026: "liever
    # iets eerder vol dan niet vol." Een lege accu aannemen (hierboven) is al
    # het slechtste geval en krijgt dat uur niet nog eens.
    if car.soc_estimated:
        uren += ESTIMATED_SOC_EXTRA_HOURS
    return uren


def _uren_met_afbouw(car: Car, kw: float, energy: float) -> float:
    """Hoe lang `energy` duurt als de auto bovenin zelf gas terugneemt.

    De eigenaar op 06-09-2026: "bepaalde auto's schroeven vanaf een bepaald procent
    zelf hun doorlaatbaarheid in ampère terug, zodat de accu het laatste stuk
    niet volle bak geladen wordt." Wat zo'n auto per band van tien procent
    aankan staat in `Car.tempo_per_band`, gemeten bij eerdere beurten; zonder
    die meting is het gewoon energie gedeeld door vermogen.

    Per band: tot de accustand waar de auto begon te remmen (`Car.tempo_vanaf`)
    wat de paal geeft, daarboven het laagste van wat de paal geeft en wat de
    auto daar gemiddeld aannam (v0.128.0). Tot dan gold het laagste punt voor
    de hele band. De eigenaar op 16-10-2026: "ik wil een gemiddelde hebben en
    niet de laagste band kiezen." In de eerste woning stond 1,69 kW voor 90 tot
    100 procent, gemeten vlak voor 100%. Dat werd 4,85 uur, terwijl de auto op
    10-10-2026 tot 96% op 9,15 kW bleef en van 90 naar 100 in 70 minuten ging;
    de klaar-tijdregel liet hem daardoor om 20:17 laden voor € 0,39 in plaats
    van om 01:00.
    """
    if not car.tempo_per_band or car.soc_percent is None or not car.capacity_kwh:
        return energy / kw
    uren = 0.0
    soc = car.soc_percent
    grens = doel_van(car)

    def kwh(van: float, tot: float) -> float:
        # Dezelfde verhouding als `energy_needed_kwh`: wat er aan de stekker in
        # moet is wat er in de accu bij moet, gedeeld door het rendement.
        return max(0.0, tot - van) / 100.0 * car.capacity_kwh / rendement_van(car)

    # Tot het doel, want banden daarboven worden nooit geladen en hun trage
    # tempo hoort de klaar-tijd dus ook niet naar voren te halen.
    while soc < grens:
        band = int(soc // 10)
        tot = min(grens, (band + 1) * 10.0)
        tempo = car.tempo_per_band.get(band)
        if tempo is None or tempo <= 0:
            uren += kwh(soc, tot) / kw
        else:
            rem = min(tot, max(soc, car.tempo_vanaf.get(band, band * 10.0)))
            uren += kwh(soc, rem) / kw + kwh(rem, tot) / min(kw, tempo)
        soc = tot
    return uren


def _at(day: datetime, moment: time | None) -> datetime | None:
    """A time of day on the day of `day`."""
    if moment is None:
        return None
    return day.replace(hour=moment.hour, minute=moment.minute, second=0, microsecond=0)


def resolve_window(now: datetime, days: dict[int, DayWindow]) -> Window:
    """Het schema omrekenen naar twee momenten: vanaf wanneer, en waarvoor.

    `days` is per weekdag (0 is maandag) wat er die dag moet gebeuren. Staat er
    elke dag hetzelfde, dan zitten er zeven dezelfde in; is het per dag
    ingesteld, dan staan alleen de dagen erin die de klant heeft aangezet.

    **De klaar-tijd hoort bij zijn eigen dag.** "Maandag klaar om 06:00" is
    maandagochtend zes uur. De coach zoekt vooruit naar de eerstvolgende
    klaar-tijd die nog moet komen, tot een week ver. Daarmee is het antwoord op
    zaterdag inpluggen met alleen maandag als eis: maandag 06:00, en dus een
    heel weekend om de goedkoopste uren uit te kiezen.

    **Vanaf-wanneer bindt alleen als zijn eigen dag aan staat.** Dat is het
    enige stukje dat niet rechtstreeks uit de instelling volgt, en het is de
    kern van wat hier gevraagd werd. "Niet voor elf uur" hoort bij de avond waar
    het op staat. Ligt die avond op een dag die de klant heeft uitgezet, dan is
    er die dag niets afgesproken en geldt de ondergrens dus ook niet. Zonder die
    regel lag het hele weekend dicht en stond de auto tot zondagavond elf uur
    stil, terwijl er juist twee dagen waren om het goedkoopste moment te zoeken.

    Zonder ingeschakelde dag met een klaar-tijd komt er geen venster uit, en dan
    laadt de coach gewoon op de goedkoopste uren die hij ziet.
    """
    if not days:
        return Window()

    overgeslagen: list[str] = []
    gemist: datetime | None = None
    for offset in range(LOOKAHEAD_DAYS):
        basis = now + timedelta(days=offset)
        day = days.get(basis.weekday())
        if day is not None and not day.enabled:
            overgeslagen.append(DAGNAMEN[basis.weekday()])
        if day is None or not day.enabled or day.done_by is None:
            continue

        # De eerste klaar-tijd van die dag die nog moet komen; bij een boiler (v0.269.0) en een
        # laadpaal (v0.270.0) kunnen het er meer zijn, en na die van 07:00 is het die van 18:00.
        # "Gemist" blijft wat het was: de klaar-tijd van vandaag is voorbij en de volgende ligt op een
        # andere dag.
        deadline = None
        verlopen = None
        for tijd in sorted({day.done_by, *day.also_done_by}):
            moment = _at(basis, tijd)
            if moment is None:
                continue
            if moment <= now:
                verlopen = moment
                continue
            deadline = moment
            break
        if deadline is None:
            if offset == 0 and verlopen is not None:
                gemist = verlopen
            continue

        opens = _at(basis, day.not_before)
        # Ligt "vanaf" na "klaar om", dan gaat het over de avond ervoor: niet
        # voor elf uur, klaar om zeven, is de nacht ertussen.
        if opens is not None and opens >= deadline:
            opens -= timedelta(days=1)
        # En hij bindt alleen als er op die dag iets is afgesproken.
        if opens is not None:
            avond = days.get(opens.weekday())
            if avond is None or not avond.enabled:
                opens = None

        # "Uiterlijk starten om" hoort bij dezelfde nacht als de klaar-tijd, dus
        # precies zoals "niet eerder dan": ligt hij erna, dan gaat hij over de
        # avond ervoor.
        uiterlijk = _at(basis, day.start_by)
        if uiterlijk is not None and uiterlijk >= deadline:
            uiterlijk -= timedelta(days=1)

        # De uitloop hoort bij dezelfde klaar-tijd, en telt alleen als hij erna ligt (v0.281.0).
        uitloop = _at(basis, day.overrun)
        if uitloop is not None and uitloop <= deadline:
            uitloop = None

        return Window(
            enabled=True, opens=opens, start_by=uiterlijk, deadline=deadline,
            skipped=tuple(overgeslagen), missed=gemist, target=day.target, overrun=uitloop,
        )

    return Window()


def cheapest_hours(
    prices: list[dict],
    since: datetime,
    until: datetime | None,
    hours: float,
) -> list[dict]:
    """The cheapest slots between `since` and the deadline, enough to fill `hours`.

    Both ends matter and leaving one out is expensive. Without a lower bound the
    cheapest hours of the whole published list get picked, which at eleven in the
    evening are this afternoon's -- hours that have already gone. The coach then
    finds nothing to do all night and ends up charging on the dearest hours at
    dawn because the deadline forces it. That is the exact opposite of the job.

    Sorted back into time order afterwards, because what comes out of here is
    read as a plan and a plan runs forwards.
    """
    usable = [
        row
        for row in prices
        if row["end"] > since and (until is None or row["start"] < until)
    ]
    if not usable:
        return []

    slot_hours = echte_uren(usable[0]["start"], usable[0]["end"])
    if _zone is not None and hours:
        # Met de klok van het huis duurt niet elk blok even lang: op de dag van de
        # zomertijd is het blok van 01:00 tot 03:00 een echt uur, op die van de
        # wintertijd dat van 02:00 tot 03:00 twee. Dus tellen tot de echte uren
        # er zijn, met dezelfde speling als hieronder.
        chosen, som = [], 0.0
        for row in sorted(usable, key=lambda row: row["price"]):
            if chosen and som >= hours - 0.001 * slot_hours:
                break
            chosen.append(row)
            som += echte_uren(row["start"], row["end"])
        return sorted(chosen, key=lambda row: _echt(row["start"]))
    wanted = max(1, int(hours / slot_hours + 0.999)) if hours else len(usable)

    chosen = sorted(usable, key=lambda row: row["price"])[:wanted]
    return sorted(chosen, key=lambda row: row["start"])



# --- de tijdlijn ------------------------------------------------------------


# --- alle manieren om een kilowattuur in de auto te krijgen -----------------

# Onder deze hoeveelheid is een schijf het rekenen niet waard. Een honderdste
# kilowattuur is drie seconden laden.
SCHIJF_MINIMUM = 0.01


@dataclass
class Schijf:
    """Eén manier om kilowattuur in de auto te krijgen, met wat die kost.

    Elk uur levert er twee: wat er uit de eigen zon kan, en wat er daarboven van
    het net moet komen. Ze staan los omdat ze verschillend kosten, en juist die
    twee prijzen naast elkaar leggen is het hele idee.
    """

    start: datetime
    end: datetime
    # Wat een kilowattuur via deze manier kost.
    price: float
    # Hoeveel er via deze manier past.
    kwh: float
    # Welke van de drie dit is:
    #
    #   "zon"   het dak geeft genoeg om er op eigen kracht op te laden
    #   "vloer" het dak geeft wél iets maar te weinig voor de ondergrens van de
    #           paal, dus de prijs is een mengsel van zon en bijkopen
    #   "net"   alles boven de zon, tegen de prijs van dat uur
    kind: str = "net"
    # Hoeveel van `kwh` werkelijk van het dak komt. Bij "zon" alles, bij
    # "vloer" alleen wat er over is (de rest is bijkopen), bij "net" niets.
    # Voor de tijdlijn: die zei "4,1 kWh zon" over een uur waarin het dak 2,4
    # gaf en het huis een deel opat. De eigenaar op 04-09-2026: "dat weet je toch
    # niet." De 4,1 was wat er in de auto ging, zon plus net.
    zon_kwh: float = 0.0

    @property
    def solar(self) -> bool:
        """Of hier eigen zon in zit, in welke verhouding dan ook."""
        return self.kind in ("zon", "vloer")


@dataclass
class Forecast:
    """Wat er van de komende uren verwacht wordt.

    Twee dingen, allebei uit metingen en niet uit een aanname. De zon komt uit de
    voorspelling die aan het energiedashboard van Home Assistant hangt, en het
    huisverbruik uit de eigen meters van de woning. Zie `_zonkromme` en
    `_huisverbruik` in coach.py.

    Allebei mogen leeg zijn. Dan zijn er geen zonschijven voor de uren die nog
    moeten komen en kiest de coach op prijs alleen, precies zoals hij deed
    voordat dit bestond. Het uur waar we nú in zitten heeft de voorspelling niet
    nodig: daar wordt gemeten.
    """

    # De verwachte opbrengst per uur, in kWh, met het beginmoment als sleutel.
    solar_kwh: dict[datetime, float] = field(default_factory=dict)
    # Wat het huis zelf gebruikt, per uur van de dag, in kWh.
    house_kwh: dict[int, float] = field(default_factory=dict)
    # Of de zon per uur uit een echte uurkromme komt of over de dag verdeeld is.
    estimated: bool = False
    # Welk deel van de voorspelde opbrengst het dak de afgelopen uren werkelijk
    # gaf, 0 tot 1, of niets als er te weinig gemeten is. Zie `_zon_gemeten` in
    # coach.py en `overschot_kwh` hieronder.
    solar_factor: float | None = None
    # De dag waarop dat gemeten is. De correctie geldt alleen voor uren van die
    # dag: wat je dak vanmiddag deed zegt iets over vanavond en niets over
    # morgenmiddag. Zie `overschot_kwh`.
    solar_day: date | None = None
    # Hoeveel zon de coach rekent waar hij nog niets gemeten heeft: de nacht en de
    # ochtend van vandaag, en morgen (v0.193.0, alleen voor de thuisbatterij). Uit de
    # gemeten fout van de verwachting en de prijs van een vergissing, zie `zon_marge`
    # in batterij.py. Nooit onder één; niets is de verwachting zelf.
    solar_prior: float | None = None
    # De thuisbatterij als derde bron (v0.281.0): per blok wat ze kan geven voor een programma, en tegen welke prijs.
    # Leeg is geen accu, of een apparaat dat er niet uit mag; zie `AccuUur`.
    accu: tuple["AccuUur", ...] = ()
    # De zon die een apparaat hoger in de voorrang bij zon al krijgt (v0.302.0): (van, tot, kWh) per blok van zijn plan,
    # voor de boiler. `overschot_tussen` haalt het eraf. Een bewoner van een klantwoning op 28-12-2026: "Ik zie dat je
    # de boiler morgen om 12u ingepland hebt, wanneer er veel zonopwek is. Toch gaat dan ook de accu laden." Leeg is
    # zoals het was.
    zon_bezet: tuple[tuple[datetime, datetime, float], ...] = ()


@dataclass(frozen=True)
class AccuUur:
    """Wat de thuisbatterij in een blok kan geven aan een programma, en wat een kWh daaruit kost (v0.281.0).

    `kwh`: wat ze in dat blok kan geven boven haar eigen grens (de ondergrens, en met de nachtstrategie wat de nacht
    nodig heeft), aan de wisselstroomkant. Alleen in blokken waarin ze het huis dekt, en niet als de paal laadt.
    `prijs`: wat die kWh later had vervangen (`Besluit.waarde`); met een accu die toch vol raakt van de zon bijna
    niets. Een bewoner van een klantwoning op 07-11-2026: de vaatwasser startte om 02:59 van het net, en om 08:47
    zat er nog 2,6 kWh in de accu toen de zon hem weer begon te laden.
    """

    start: datetime
    end: datetime
    kwh: float
    prijs: float


def zon_factor(forecast: Forecast, uur: datetime) -> float:
    """Waar de verwachting van dit uur mee vermenigvuldigd wordt.

    Wat het dak vandaag deed (`solar_factor`) voor de uren van die dag, en anders de
    marge uit de dagen ervoor (`solar_prior`), of één.
    """
    if forecast.solar_factor is not None and uur.date() == forecast.solar_day:
        return forecast.solar_factor
    return forecast.solar_prior or 1.0


def overschot_kwh(
    forecast: Forecast, uur: datetime, deel: float = 1.0, heel: float = 1.0
) -> float:
    """Wat er van dit uur aan eigen zon over verwacht wordt, in kWh.

    De voorspelde opbrengst maal wat het dak de afgelopen uren van zo'n
    voorspelling waarmaakte (`solar_factor`), en dan pas het huisverbruik
    eraf. Die volgorde doet ertoe: voorspeld wordt de opbrengst, dus daar hoort
    de belofte tegenaan gelegd te worden, en het huisverbruik wordt al apart
    gemeten. Dat laatste is geen tweede voorspelling maar een meting, dezelfde
    soort correctie als `structural_ceiling` op het plafond van de paal doet:
    wat er beloofd werd en wat er kwam, naast elkaar.

    De eigenaar op 17-09-2026 om 16:33: "waarom ging hij niet laden om 16 uur terwijl
    hij net zei ik ga laden om 16 uur, nu gaat hij om 17 uur." De voorspeller
    zei die middag 1,552 kWh voor het uur van 16:00; het dak deed 0,58 en het
    huis at het op, dus de meter leverde vanaf 15:41 geen seconde terug. Voor
    het lópende uur zag de coach dat (daar telt de meter, sinds v0.57.0), maar
    voor het uur erna geloofde hij de voorspelling weer, en zo schoof de
    belofte elk uur op.

    **Alleen voor uren van de dag waarop gemeten is** (`solar_day`). In een echte woning
    liep de zin op 17-09-2026 tussen 17:46 en 20:00 op van "50% minder" naar
    "86% minder", en dat klopte voor die uren: de voorspeller zei 769 Wh voor
    19:00 en 406 voor 20:00 terwijl het dak op nul stond. Maar zonder deze
    grens zou zo'n meting bij zonsondergang ook de uren van de volgende dag
    inkrimpen, en dat is geen meting meer maar een weersvoorspelling. Het gaat
    mis bij een klaar-tijd die over een dag heen loopt: zaterdagavond om 20:00
    met klaar-tijd maandag 06:00 zou zondagmiddag op 14% komen te staan.

    Het deel en het hele uur zijn er voor het uur waar we in zitten: dat is
    korter dan een uur en levert dus ook minder.
    """
    zon = max(0.0, forecast.solar_kwh.get(uur, 0.0)) * zon_factor(forecast, uur)
    over = max(0.0, zon - forecast.house_kwh.get(uur.hour, 0.0))
    return over * (deel / heel if heel else 1.0)


def _zon_uur(forecast: Forecast, uur: datetime) -> float:
    """De zon van één uur op de klok in kWh, bijgesteld zoals `overschot_kwh` dat doet."""
    return max(0.0, forecast.solar_kwh.get(uur, 0.0)) * zon_factor(forecast, uur)


def zon_tussen(forecast: Forecast, van: datetime, tot: datetime) -> float:
    """De zon tussen twee momenten in kWh, en binnen het uur oplopend of aflopend (v0.160.0).

    Tot v0.160.0 was een kwartier een kwart van het uur. In het eerste zonuur loopt de zon
    op, dus het tekort aan het begin van de dag leek kleiner dan het was. In de klantwoning
    op 26-10-2026 zag de batterij in het dure uur van 08:00 0,1 kWh tekort (zon 2,95, huis
    3,06); er kwam 0,8 van het net, en zonder het apparaat van 08:45 ongeveer 0,3.

    Nu loopt het vermogen binnen een uur recht op of af, met de helling van het uur ervoor
    naar het uur erna, en houdt het uur zijn eigen opbrengst: over een heel uur is de som
    dezelfde als voorheen. De helling gaat nooit zo ver dat het vermogen onder nul komt. Een
    paal met kwartierprijzen kreeg daarvoor de hele zon van het uur in het eerste kwartier,
    want de verwachting staat per uur (`overschot_kwh` met het begin van het kwartier).
    """
    totaal = 0.0
    for uur, volgend in _klokuren(van, tot):
        e = _zon_uur(forecast, uur)
        if e <= 0:
            continue
        lengte = echte_uren(uur, volgend)
        if lengte <= 0:
            continue
        a = max(0.0, echte_uren(uur, van)) / lengte
        b = min(lengte, echte_uren(uur, tot)) / lengte
        if b <= a:
            continue
        helling = (_zon_uur(forecast, uur + timedelta(hours=1)) - _zon_uur(forecast, uur - timedelta(hours=1))) / 2.0
        helling = max(-2.0 * e, min(2.0 * e, helling))
        totaal += e * (b - a) + helling * ((b * b - a * a) / 2.0 - 0.5 * (b - a))
    return totaal


def overschot_tussen(forecast: Forecast, van: datetime, tot: datetime) -> float:
    """Wat er tussen twee momenten aan eigen zon over verwacht wordt, in kWh (v0.160.0).

    Dezelfde som als `overschot_kwh`, met de zon uit `zon_tussen`: per uur op de klok de zon
    van dat stuk min het huis van dat stuk, nooit onder nul.
    """
    totaal = 0.0
    for uur, volgend in _klokuren(van, tot):
        begin, einde = max(uur, van, key=_echt), min(volgend, tot, key=_echt)
        stuk = echte_uren(begin, einde)
        if stuk <= 0:
            continue
        over = max(0.0, zon_tussen(forecast, begin, einde) - forecast.house_kwh.get(uur.hour, 0.0) * stuk)
        if forecast.zon_bezet:
            over = max(0.0, over - _bezet_tussen(forecast.zon_bezet, begin, einde))
        totaal += over
    return totaal


def _bezet_tussen(bezet: tuple[tuple[datetime, datetime, float], ...], van: datetime, tot: datetime) -> float:
    """Wat er van de zon tussen twee momenten al naar een apparaat hoger in de voorrang gaat, in kWh (v0.302.0).

    Elk blok naar rato van de tijd die het met dit stuk deelt.
    """
    totaal = 0.0
    for begin, einde, kwh in bezet:
        lengte = echte_uren(begin, einde)
        if lengte <= 0 or kwh <= 0:
            continue
        a, b = max(begin, van, key=_echt), min(einde, tot, key=_echt)
        samen = echte_uren(a, b)
        if samen > 0:
            totaal += kwh * samen / lengte
    return totaal


def solar_measured_note(forecast: Forecast) -> str:
    """Eén zin over een zonverwachting die de meter niet waarmaakt, of niets."""
    if forecast.solar_factor is None or forecast.solar_factor > ZON_NOTE_ONDER:
        return ""
    return t(
        "Je dak gaf de afgelopen uren {procent}% minder dan de zonverwachting zei, dus hij rekent verder met wat hij mat.",
        procent=round((1 - forecast.solar_factor) * 100),
    )


def _vlakke_blokken(
    now: datetime, end: datetime | None, tariff: Tariff
) -> list[dict]:
    """Uurblokken tegen één vaste prijs, voor een contract zonder prijslijst.

    Zo hoeft er maar één som te bestaan. Bij een vast tarief kost elk uur
    hetzelfde en is de zon het enige dat de ene keuze van de andere onderscheidt,
    en dat komt er vanzelf uit: de zonschijven zijn dan de goedkoopste van
    allemaal en worden het eerst gepakt. De avondregel die hier vroeger voor
    stond is daarmee overbodig geworden in plaats van weggehaald.
    """
    if tariff.buy is None:
        return []
    grens = end or echt_verder(now, PLAN_HORIZON)
    # Per uur op de klok van het huis (`_klokuren`): bij de zomertijd geen uur van
    # 02:00, want dat bestaat niet, en bij de wintertijd één uur van 02:00 dat twee
    # echte uren duurt, zoals een prijssensor het dan ook geeft.
    # Na middernacht wat dan geldt (v0.284.0, `Tariff.later`): op 31-12 de uren van 1 januari
    # zonder salderen en met de prijs van het nieuwe jaar.
    return [
        {
            "start": begin,
            "end": einde,
            "price": tariff.op(begin)[0],
            "feed_in": tariff.op(begin)[1],
        }
        for begin, einde in _klokuren(now, grens)
    ]


def zekering_plafond(grid: Grid | None) -> tuple[float, str] | None:
    """De krapste zekering waar de paal onder hangt, min haar marge, met haar naam.

    Zonder het huis erbij: dit is het meeste dat de paal er ooit krijgt, ook als
    verder alles uit staat. In de eerste woning hangt de paal op een groep van
    3x16 A met twee ampère marge; op 25-09-2026 om 00:42 stond er na een herstart
    "16 A, wat paal en auto kunnen" en "van plan te laden tussen 01:00 en 06:00",
    terwijl de coach een uur eerder op 12 A gemeten had moeten beginnen en de
    paal daar nooit meer dan 14 A krijgt. De hoofdaansluiting telt alleen als de
    coach hem bewaakt (fasesensoren); een groep altijd, want die staat er juist
    om in de instellingen.
    """
    if grid is None:
        return None
    grenzen: list[tuple[float, str]] = []
    if grid.phase_amps:
        grenzen.append((grid.fuse_amps - fuse_margin(grid), ""))
    for groep in grid.circuits:
        grenzen.append((groep.fuse_amps - fuse_margin_van(groep.fuse_amps, groep.margin_amps), groep.name))
    return min(grenzen, key=lambda paar: paar[0]) if grenzen else None


def vast_plafond(car: Car, charger: Charger) -> int:
    """Wat paal, auto en zekeringen samen ooit toelaten: geen meting, geen huis."""
    plafond = float(physical_ceiling(car, charger))
    if charger.zekering_amps is not None:
        plafond = min(plafond, charger.zekering_amps)
    return int(max(0, plafond))


def structural_ceiling(car: Car, charger: Charger) -> int:
    """Wat deze paal en deze auto samen kunnen, los van dit moment.

    Het plafond van `ceiling_amps` is van nú: de zekering, de lastbewaker, wat
    het huis op dit moment trekt. Dat hoort niet in de uren die nog komen. Toen
    dat wel zo was, knijpte een Equalizer om 13:30 de paal naar 9 A, rekende de
    coach met die 9 A voor de hele nacht, zag dat het dan niet meer paste en
    zette de klaar-tijdregel aan terwijl er tijd zat was. Gezien in het
    virtuele huis op 04-09-2026.

    **Maar wat er sinds het inpluggen gemiddeld overbleef telt wél mee.** Bij
    de klantwoning ging in de nacht van 09 op 10-09-2026 om het kwartier een
    warmtepomp aan op één fase, tot 22 A; de paal kreeg 8 A waar het plan met
    16 rekende, en de klaar-tijdregel zag dat pas om 03:01. De eigenaar: "er zit geen
    patroon in", dus voorspellen mag niet. Meten in deze beurt wel: de coach
    houdt vanaf het inpluggen bij hoeveel er elke ronde onder de zekering
    overbleef (`Charger.expected_amps`), en rekent voor de uren die komen met
    dat gemiddelde. Een rustig huis geeft het volle plafond en verandert niets;
    een huis met een warmtepomp begint eerder. De eigenaar op 10-09-2026: "bouw maar."
    """
    plafond = vast_plafond(car, charger)
    if charger.expected_amps is not None:
        plafond = min(plafond, charger.expected_amps)
    return int(max(0, plafond))


def physical_ceiling(car: Car, charger: Charger) -> int:
    """Wat deze paal en deze auto samen kunnen, zonder enige meting erbij."""
    plafond = charger.max_amps
    if car.max_amps:
        plafond = min(plafond, car.max_amps)
    return int(max(0, plafond))


def measured_ceiling_note(car: Car, charger: Charger) -> str:
    """Eén zin over het gemeten plafond, of niets als het niet lager uitkomt."""
    gemeten = structural_ceiling(car, charger)
    if charger.expected_amps is None or gemeten >= vast_plafond(car, charger):
        return ""
    return t(
        "De afgelopen uren bleef er gemiddeld {gemeten} A over voor de paal, en daarmee rekent hij voor de uren die komen.",
        gemeten=gemeten,
    )


def schijven(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    ceiling: int,
    start: datetime | None,
    end: datetime | None,
    tariff: Tariff = Tariff(),
    forecast: Forecast = Forecast(),
    ceiling_later: int | None = None,
    alleen_zon: bool = False,
) -> list[Schijf]:
    """Alle manieren om tussen nu en de klaar-tijd te laden, met hun prijs.

    Per uurblok twee schijven. De eerste is wat er uit de eigen zon kan, en die
    kost wat je er anders voor gekregen had; bij salderen is dat de inkoopprijs
    min wat je leverancier houdt. De tweede is de rest tot het plafond van de
    paal, en die kost de prijs van dat uur.

    Voor het blok waar we nú in zitten is de zon geen voorspelling maar de
    meting van dit moment. Dat is het verschil tussen sturen en gokken: wat er
    werkelijk uit het dak komt weegt zwaarder dan wat er verwacht werd.

    Buiten je begintijd bestaat er niets, en na de klaar-tijd ook niet. Zo zit
    het schema in dezelfde som en niet in een sport ernaast.
    """
    blokken = prices or _vlakke_blokken(now, end, tariff)
    vermogen_kw = watts_for(ceiling, car.phases) / 1000.0
    # Voor de uren die nog komen geldt wat paal en auto kunnen, niet wat er op
    # dit moment onder de zekering of de lastbewaker past. Zie `structural_ceiling`.
    vermogen_later_kw = watts_for(
        ceiling if ceiling_later is None else ceiling_later, car.phases
    ) / 1000.0
    if not blokken or vermogen_kw <= 0:
        return []

    vanaf = max(now, start, key=_echt) if start else now

    # De avondregel, en die gaat niet over prijs.
    #
    # De eigenaar op 20-08-2026: "op een vast contract is een kwartier speling niet
    # voldoende. Ik wil dat wanneer het niet meer rendabel is van de zon, hij
    # vanaf 20 uur gaat laden. Dan heb je de grote pieken van het koken achter
    # de rug en belast je het ook niet zo veel."
    #
    # Bij een vast tarief kost elk uur hetzelfde, dus de vergelijking is
    # onverschillig tussen zes uur en acht uur en pakt het vroegste. Daarmee zou
    # deze afspraak verdwijnen, en het is er een over de aansluiting en niet over
    # geld. Hij staat er dus als voorwaarde in: vóór de avond komt er niets van
    # het net bij.
    #
    # **Alleen voor het net.** Zon die er nú is blijft gewoon beschikbaar, want
    # die belast de aansluiting niet en kost niets. Dat is precies het verschil
    # dat de oude sport ook maakte.
    #
    # Bij een dynamisch contract is dit overbodig: daar is de avondpiek vanzelf
    # het duurste uur van de dag en kiest de som hem toch al niet.
    netto_vanaf = vanaf
    if not prices:
        avond = _evening_before(end)
        if avond is not None and avond > vanaf:
            netto_vanaf = avond

    # Reiken de prijzen niet tot de klaar-tijd (`alleen_zon`), dan komt er
    # van het net alleen iets bij in een uur dat goedkoper is dan het
    # gemiddelde van alle uren die wél bekend zijn. Een bekend uur van vandaag
    # is geen gok over morgen; de onbekende uren zijn bij een klaar-tijd in de
    # vroege ochtend nachturen, en die zijn zelden goedkoper dan een goedkoop
    # daguur. De eigenaar op 05-09-2026, nadat de coach in de klantwoning van 08:00
    # (0,184) tot 13:24 op de prijzen van zondag wachtte en de laatste 11 kWh
    # daardoor 's nachts tegen 0,304 moest halen: "nu hebben we dus niks
    # bespaard", en de regel mocht eraan. Een uur boven het gemiddelde wacht
    # nog steeds op de prijzen van morgen.
    gemiddeld_bekend = _gemiddeld_bekend(prices)
    uit: list[Schijf] = []
    for rij in blokken:
        if _echt(rij["end"]) <= _echt(vanaf) or (end is not None and _echt(rij["start"]) >= _echt(end)):
            continue
        van = max(rij["start"], vanaf, key=_echt)
        tot = min(rij["end"], end, key=_echt) if end is not None else rij["end"]
        # Echte uren, niet die op de klok: op de dag van de zomertijd past er in het
        # blok van 01:00 tot 03:00 maar een uur laden (`echte_uren`).
        deel = echte_uren(van, tot)
        if deel <= 0:
            continue
        nu_blok = _echt(rij["start"]) <= _echt(now) < _echt(rij["end"])
        plafond_kwh = (vermogen_kw if nu_blok else vermogen_later_kw) * deel

        if nu_blok:
            over = max(0.0, grid.surplus_w) / 1000.0 * deel
        else:
            over = overschot_tussen(forecast, van, tot)

        terug = rij.get("feed_in")
        if terug is None:
            terug = tariff.feed_in

        # Zonder een terugleverwaarde is niet te zeggen dat de zon goedkoper is,
        # en dan gaat het hele blok als net de lijst in. Liever geen voorkeur dan
        # een verzonnen voorkeur.
        # Een paal levert niets onder `MIN_AMPS`. Geeft het dak minder dan dat,
        # dan bestaat "op die zon laden" niet: je koopt er onvermijdelijk bij.
        # Dat is geen reden om die zon weg te gooien maar om hem in de prijs te
        # verwerken, en dat is precies wat `charge_cost` doet. Een uur met 0,9 kW
        # zon en een vast tarief komt zo op 0,19 uit in plaats van op 0,24, en
        # dat is het eerlijke getal om naast een nachtuur te leggen.
        #
        # Zonder terugleverwaarde valt er niets te mengen en gaat alles als net
        # de lijst in. Liever geen voorkeur dan een verzonnen voorkeur.
        vloer_kwh = watts_for(MIN_AMPS, car.phases) / 1000.0 * deel
        gedekt = 0.0
        if terug is not None and over > SCHIJF_MINIMUM:
            if over >= vloer_kwh * SURPLUS_SLACK:
                gedekt = min(over, plafond_kwh)
                if gedekt > SCHIJF_MINIMUM:
                    uit.append(
                        Schijf(rij["start"], rij["end"], terug, gedekt, "zon", gedekt)
                    )
            elif (piek_dicht(prices) and in_evening_peak(rij["start"])) or (
                not nu_blok and over < vloer_kwh * ZON_AANDEEL
            ) or (
                not prices and rij["end"] <= netto_vanaf and over < vloer_kwh * ZON_AANDEEL
            ):
                # Bijkopen tot de ondergrens is ook net, en in de avondpiek
                # komt er niets van het net bij. De zon van dat uur is dan te
                # weinig om alleen op te laden, dus dat uur bestaat niet.
                #
                # En hetzelfde zodra de zon minder dan `ZON_AANDEEL` van dat
                # uur draagt: dan is het geen zonuur maar een netuur met een
                # kruimel zon erin, en dan hoort de zon het niet open te maken.
                #
                # **Alleen voor de uren die nog moeten komen.** Voor het uur
                # waar we in zitten meet de meter wat er werkelijk over is, en
                # een meting is nooit een gok: 0,9 kW echte zon onder de
                # ondergrens van een driefasige paal maakt dat uur nog steeds
                # goedkoper dan een avonduur, en dat is de som van 30-08-2026
                # die de eigenaar toen goedkeurde. Wat hij op 17-09-2026 aanwees was
                # een belofte over een uur dat nog moest komen.
                #
                # Buiten de avondpiek telt zo'n uur wél, ook als de prijzen
                # tot de klaar-tijd nog niet bekend zijn (`alleen_zon`). De eigenaar
                # op 05-09-2026: "het kan toch zijn dat je wel wat opwekt om
                # 14 uur en dan is vaak de prijs ook goedkoop; dat weegt
                # zwaarder dan op een iets goedkopere prijs laden in de
                # nacht." Een uur met zon is een zonuur, ook als er net bij
                # moet; een uur zonder zon wacht op de prijzen.
                #
                # **Bij een vast contract vóór de avond ook voor het uur van nu**
                # (v0.109.0). Daar kost elk uur van het net hetzelfde, dus maakte
                # elke kruimel gemeten zon het lopende uur goedkoper dan 20:00,
                # en ging de avondregel (eis 4) open voor bijna alles van het
                # net. Bij de eigenaar op 11-10-2026 drie keer: om 15:22 en 17:05
                # 510 en 520 W, en dat was de thuisbatterij die in zijn eigen
                # stand van het dak laadde (12% van de ondergrens van 4,14 kW;
                # na het overnemen was het weg), en om 16:06 vrijwel niets. Elke
                # keer de bus wekken op 16 A en laden van het net. Het geval
                # van 30-08-2026 hierboven (0,9 kW, 22%) valt daarmee ook onder
                # de grens; de eigenaar koos dat bewust: "25%, je regel van
                # 17-09". Bij een dynamisch contract beslist de prijs van het uur,
                # en na 20:00 mag het net toch al.
                pass
            else:
                gedekt = min(vloer_kwh, plafond_kwh)
                gemengd = charge_cost(
                    watts_for(MIN_AMPS, car.phases),
                    over / deel * 1000.0 if deel else 0.0,
                    rij["price"],
                    terug,
                )
                if gedekt > SCHIJF_MINIMUM:
                    uit.append(
                        Schijf(rij["start"], rij["end"], gemengd, gedekt, "vloer",
                               min(over, gedekt))
                    )

        if (
            plafond_kwh - gedekt > SCHIJF_MINIMUM
            and rij["end"] > netto_vanaf
            and not (piek_dicht(prices) and in_evening_peak(rij["start"]))
            and (
                not alleen_zon
                or (gemiddeld_bekend is not None and rij["price"] < gemiddeld_bekend)
            )
        ):
            uit.append(
                Schijf(rij["start"], rij["end"], rij["price"], plafond_kwh - gedekt)
            )
    return uit


def _gemiddeld_bekend(prices: list[dict]) -> float | None:
    """Het gemiddelde van alle bekende uurprijzen: de grens die `schijven` bij
    `alleen_zon` legt, en die de tijdlijn gebruikt om te zeggen waarom een uur
    leeg blijft."""
    return sum(rij["price"] for rij in prices) / len(prices) if prices else None


def capaciteit_kwh(
    now: datetime,
    start: datetime | None,
    end: datetime | None,
    grid: Grid,
    car: Car,
    ceiling_later: int,
    forecast: Forecast = Forecast(),
    vast: bool = False,
) -> float:
    """Hoeveel er tot `end` nog in kan, wat de prijzen ook zijn.

    Voor de klaar-tijdregel. Die mag niet afhangen van welke prijzen al bekend
    zijn: een weekend waarin er alleen op zon geladen wordt omdat de prijzen
    van maandag er nog niet zijn (zie `alleen_zon` in `_decide`) is geen reden
    om zaterdagochtend al op vol vermogen te gaan. Wel afhankelijk van wat er
    wérkelijk dicht is: de avondpiek, en bij een vast contract de avond voor
    de klaar-tijd. Daar telt alleen de zon die er dan verwacht wordt.
    """
    if end is None:
        return float("inf")
    vanaf = max(now, start, key=_echt) if start else now
    avond = _evening_before(end) if vast else None
    vermogen = watts_for(ceiling_later, car.phases) / 1000.0
    som = 0.0
    # Per uur op de klok, met de echte duur: de nacht van de zomertijd heeft een uur
    # minder om in te laden, die van de wintertijd een uur meer (`_klokuren`).
    for uur, volgend in _klokuren(now, end):
        van = max(uur, vanaf, key=_echt)
        tot = min(volgend, end, key=_echt)
        deel = echte_uren(van, tot)
        if deel > 0:
            net_mag = not (vast and in_evening_peak(uur)) and (avond is None or volgend > avond)
            if net_mag:
                som += vermogen * deel
            else:
                if _echt(uur) <= _echt(now) < _echt(volgend):
                    over = max(0.0, grid.surplus_w) / 1000.0 * deel
                else:
                    over = overschot_kwh(forecast, uur) * deel
                som += min(over, vermogen * deel)
    return som


def vlakke_prijzen(alle: list[Schijf]) -> bool:
    """Of elk uur van het net even duur is.

    Dan valt er met haasten niets te winnen en is het rustigste tempo dat de
    klaar-tijd nog haalt het beste voor de aansluiting. Zowel het besluit
    (`easy-pace` in `_decide`) als de tijdlijn hangt hieraan; ze horen
    hetzelfde te zien, dus staat de vraag hier één keer.
    """
    prijzen = {round(schijf.price, 6) for schijf in alle if not schijf.solar}
    return len(prijzen) == 1


def rustig_tempo(
    netschijven: list[Schijf], nodig_kwh: float, car: Car, ceiling: int
) -> int | None:
    """Het rustigste tempo waarop alles er nog op tijd in gaat.

    Hoeveel uur er nog van het net te laden valt komt uit de inhoud van de
    schijven en niet uit hun begin- en eindtijd, want die zijn van het hele
    uurblok, ook voor het blok waar we nu middenin zitten. Op de tijden
    gerekend telde 00:52 nog als een vol uur, dus zakte het tempo door het uur
    heen van 8 naar 6 A en sprong het op het hele uur weer op; het tekort dat
    zo opliep moest de klaar-tijdregel met een sprint goedmaken.

    Naar boven afronden, want naar beneden is elke ronde net iets te langzaam.
    Dat tekort stapelt op tot het laatste uur op vol vermogen moet, en dan was
    het geen rustig tempo maar een sprint met een aanloop. Een tiende ampère is
    de nauwkeurigheid waarmee een paal een limiet volgt; die hoort geen hele
    ampère extra te kosten.

    De schijven lopen al tot een uur vóór de klaar-tijd (zie `plan_end`), dus
    dit tempo is er een dat met dat uur speling klaar is.
    """
    vermogen_kw = watts_for(ceiling, car.phases) / 1000.0
    if vermogen_kw <= 0:
        return None
    beschikbaar = sum(schijf.kwh for schijf in netschijven) / vermogen_kw
    if beschikbaar <= 0:
        return None
    rustig = amps_for(nodig_kwh / beschikbaar * 1000.0, car.phases)
    return max(MIN_AMPS, min(ceiling, math.ceil(rustig - 0.1)))


def goedkoopste(alle: list[Schijf], nodig_kwh: float) -> list[tuple[Schijf, float]]:
    """De goedkoopste manier om `nodig_kwh` binnen te krijgen.

    Sorteren op prijs en van onder af vullen. Dat is niet zomaar een redelijke
    aanpak maar aantoonbaar de beste: elke schijf is deelbaar en kost overal
    hetzelfde per kilowattuur, en dan is dit het gebroken-knapzakprobleem. Daar
    is gulzig van goedkoop naar duur bewijsbaar optimaal.

    Wat eruit komt staat op tijd gesorteerd, want het wordt gelezen als een plan
    en een plan loopt vooruit.
    """
    rest = max(0.0, nodig_kwh)
    uit: list[tuple[Schijf, float]] = []
    for schijf in sorted(alle, key=lambda s: (s.price, s.start)):
        if rest <= SCHIJF_MINIMUM:
            break
        pak = min(schijf.kwh, rest)
        rest -= pak
        uit.append((schijf, pak))
    return sorted(uit, key=lambda paar: paar[0].start)


def _rustig_spreiden(
    alle: list[Schijf],
    kwh: float,
    car: Car,
    ceiling: int,
    now: datetime,
    grens: datetime | None,
) -> dict[datetime, float] | None:
    """Wat er per uur in gaat als elk uur even duur is.

    De knapzak is dan onverschillig en pakt de vroegste uren helemaal vol. Dat
    is niet wat de coach doet: bij gelijke prijzen levert haasten geen cent op
    en laadt hij rustig door over alle uren die hij heeft (`easy-pace` in
    `_decide`). De tijdlijn hoorde dat ook te doen en deed het niet, en dan
    staat er op de kaart een ampèrage die nooit op de paal komt: bij een vast
    contract met vier en een halve kilowattuur te gaan zei de kaart "14 A,
    laden op 9,4 kW" terwijl de paal op 6 A liep, en beloofde hij "vol rond
    15:00" terwijl het een half uur later werd.

    Geeft None terug als er niets te spreiden valt: dan is vol vermogen het
    antwoord en doet de knapzak het goed.
    """
    netschijven = [schijf for schijf in alle if not schijf.solar]
    tempo = rustig_tempo(netschijven, kwh, car, ceiling)
    if tempo is None or tempo >= ceiling:
        return None
    kw = watts_for(tempo, car.phases) / 1000.0
    if kw <= 0:
        return None

    ruimte: dict[datetime, float] = {}
    duren: dict[datetime, float] = {}
    for schijf in alle:
        ruimte[schijf.start] = ruimte.get(schijf.start, 0.0) + schijf.kwh
        tot = min(schijf.end, grens, key=_echt) if grens is not None else schijf.end
        duren[schijf.start] = max(
            0.0, echte_uren(max(schijf.start, now, key=_echt), tot)
        )
    # Nooit langzamer dan het dak op dit moment geeft. Diezelfde regel staat in
    # `_decide`: die zon is er nu en is straks weg, en rustig aan doen is goed
    # voor de aansluiting maar niet ten koste van zon die anders het net op gaat.
    nu_zon = sum(
        schijf.zon_kwh
        for schijf in alle
        if schijf.solar and schijf.start <= now < schijf.end
    )

    uit: dict[datetime, float] = {}
    rest = kwh
    for start in sorted(ruimte):
        if rest <= SCHIJF_MINIMUM:
            break
        tempo_kwh = kw * duren[start]
        if start <= now < _klokuur_verder(start):
            tempo_kwh = max(tempo_kwh, nu_zon)
        hoeveel = min(rest, tempo_kwh, ruimte[start])
        if hoeveel > SCHIJF_MINIMUM:
            uit[start] = hoeveel
            rest -= hoeveel
    return uit


def _restje_naar_achteren(
    genomen: dict[datetime, float], alle: list[Schijf]
) -> dict[datetime, float]:
    """Wat er werkelijk gebeurt met een restje vóór een vol uur.

    De knapzak vult van goedkoop naar duur, en het duurste uur dat hij nog
    aanraakt is vaak maar voor een deel nodig: 0,2 kWh om 03:00 naast een vol
    uur om 04:00. De coach begint dat uur toch op vol vermogen, en stopt daarna
    niet meer: stoppen zou te weinig speling overlaten voor de klaar-tijd
    (`cheap-hour+reserve`), en de eigenaar op 04-09-2026: "een uur daarvoor moet hij
    altijd klaar zijn." Het restje schuift dus naar het eind van de reeks: het
    uur van 03:00 gaat vol, en van 04:00 blijft een paar minuten over. Zo
    zegt de tijdlijn wat de coach gaat doen, en niet een gemiddelde van 0 A.
    De eigenaar op 05-09-2026: "waarom staat er bij 3 uur geen A maar is wel groen",
    en later "nu staat er ineens 2 A, dat is helemaal niet de bedoeling".

    Alleen voor uren zonder zon: overdag is het tempo van de zon en niet van
    de paal.
    """
    uit = dict(genomen)
    ruimte = {}
    for schijf in alle:
        ruimte[schijf.start] = ruimte.get(schijf.start, 0.0) + schijf.kwh
    zon_uren = {schijf.start for schijf in alle if schijf.solar}

    for start in sorted(uit):
        # `sorted(uit)` is een momentopname en de lus hieronder wist uren uit
        # `uit`: een uur dat al naar voren geschoven is bestaat niet meer en
        # heeft ook niets meer te schuiven. Zonder deze regel viel de tijdlijn
        # om met een KeyError, gezien op 15-09-2026 in `warmtepomp-nacht`.
        if start not in uit or start in zon_uren or uit[start] <= SCHIJF_MINIMUM:
            continue
        vol = ruimte.get(start, 0.0)
        tekort = vol - uit[start]
        # Het volgende uur op de klok; op de dag van de zomertijd komt na 01:00 03:00.
        volgende = _klokuur_verder(start)
        volgende_vol = (
            uit.get(volgende, 0.0) > SCHIJF_MINIMUM
            and uit[volgende] >= ruimte.get(volgende, 0.0) - SCHIJF_MINIMUM
        )
        if tekort <= SCHIJF_MINIMUM or not volgende_vol:
            continue
        # Dit uur gaat vol; het verschil komt van het eind van de reeks af.
        uit[start] = vol
        laatste = volgende
        while uit.get(_klokuur_verder(laatste), 0.0) > SCHIJF_MINIMUM and _klokuur_verder(laatste) not in zon_uren:
            laatste = _klokuur_verder(laatste)
        while tekort > SCHIJF_MINIMUM and laatste > start:
            weg = min(tekort, uit.get(laatste, 0.0))
            uit[laatste] = uit.get(laatste, 0.0) - weg
            tekort -= weg
            if uit[laatste] <= SCHIJF_MINIMUM:
                uit.pop(laatste, None)
                laatste = _klokuur_verder(laatste, -1)
    return uit


def _uren_van(gekozen: list[tuple[Schijf, float]]) -> list[dict]:
    """De gekozen schijven als uren, voor `_describe`.

    Twee schijven van hetzelfde uur zijn één uur op het scherm, en de prijs die
    erbij hoort is wat dat uur gemiddeld kost.
    """
    per_uur: dict[datetime, list[tuple[Schijf, float]]] = {}
    for schijf, kwh in gekozen:
        per_uur.setdefault(schijf.start, []).append((schijf, kwh))

    uit = []
    for start in sorted(per_uur):
        rijen = per_uur[start]
        totaal = sum(kwh for _, kwh in rijen)
        prijs = (
            sum(schijf.price * kwh for schijf, kwh in rijen) / totaal
            if totaal
            else rijen[0][0].price
        )
        uit.append({"start": start, "end": rijen[0][0].end, "price": prijs})
    return uit



def _uren_gespreid(gespreid: dict[datetime, float], alle: list[Schijf]) -> list[dict]:
    """De uren van `_rustig_spreiden` in de vorm van `_uren_van`, voor `_describe`.

    Per uur eerst de goedkoopste schijf, net als de knapzak: zon voor het net.
    """
    per_uur: dict[datetime, list[Schijf]] = {}
    for schijf in alle:
        per_uur.setdefault(schijf.start, []).append(schijf)
    gekozen: list[tuple[Schijf, float]] = []
    for start in sorted(gespreid):
        rest = gespreid[start]
        for schijf in sorted(per_uur.get(start, []), key=lambda s: s.price):
            if rest <= SCHIJF_MINIMUM:
                break
            pak = min(schijf.kwh, rest)
            gekozen.append((schijf, pak))
            rest -= pak
    return _uren_van(gekozen)

def _kwh(waarde: float) -> str:
    """Kilowattuur zoals het paneel ze schrijft."""
    return f"{getal(waarde, 1)} kWh"


def _kw(watt: float) -> str:
    """Watt als kilowatt, zoals het paneel ze schrijft."""
    return f"{getal(watt / 1000.0, 1)} kW"


def _duur(minuten: float) -> str:
    """Een tijdsduur in woorden: twintig minuten, of anderhalf uur."""
    minuten = max(0, int(round(minuten)))
    if minuten < 60:
        # "1 minuten" is wat hier altijd stond; in het Engels "1 minute".
        return t("1 minuten") if minuten <= 1 else t("{n} minuten", n=minuten)
    uren, rest = divmod(minuten, 60)
    if rest == 0:
        return t("een uur") if uren == 1 else t("{n} uur", n=uren)
    return t("{uren} uur en {rest} minuten", uren=uren, rest=rest)


@dataclass
class Blok:
    """Eén blok in de tijdlijn, meestal een uur lang."""

    start: datetime
    end: datetime
    # De all-in prijs van dat blok, of None bij een vast contract.
    price: float | None = None
    # Of de coach van plan is er in te laden.
    charging: bool = False
    # In één woord waarom, voor de kolom ernaast.
    why: str = ""
    # Hoeveel er in dit uur werkelijk van het dak verwacht wordt, na het huis,
    # en hoeveel hij er in totaal van plan is te laden. Bij een vloer-uur is
    # het tweede meer dan het eerste: de rest is bijkopen.
    solar_kwh: float = 0.0
    kwh: float = 0.0
    # En hoe hard dat is, gemiddeld over het blok: de stroom en het vermogen.
    # De eigenaar op 04-09-2026: "laat sowieso zien hoeveel ampère hij laadt en kW."
    amps: int = 0
    kw: float = 0.0
    # Wat daarvan uit de thuisbatterij komt en dus niet van het net (v0.95.0).
    # Zie `accu_in_plan`.
    accu_kwh: float = 0.0


@dataclass
class Plan:
    """Wat de coach van plan is tot de auto vol moet zijn.

    Alles hieronder komt uit dezelfde sommen als het besluit van deze minuut.
    Dat is de eis: een tijdlijn die iets anders zegt dan wat de coach doet is
    erger dan geen tijdlijn, want dan gaat de bewoner op het verkeerde wachten.
    Vandaar dat `blocks` uit `cheapest_hours` komt, met precies dezelfde grenzen
    als in `decide`.
    """

    # Wanneer de auto vol moet zijn, en het moment waarop de coach dan uiterlijk
    # begint. Dat laatste heeft de speling er al af; zie `DEADLINE_SLACK_HOURS`.
    deadline: datetime | None = None
    latest_start: datetime | None = None
    # Wat er nog in moet en hoe lang dat duurt op de stroom die er nu past.
    kwh_needed: float | None = None
    hours_needed: float | None = None
    amps: int = 0
    # Het einde van het laatste blok waarin hij van plan is te laden. Alleen
    # een belofte als `planned_kwh` het hele tekort dekt; zie daar.
    expected_done: datetime | None = None
    # Hoeveel er in de blokken hieronder gepland staat. Is dat minder dan
    # `kwh_needed`, dan is `expected_done` niet het moment waarop hij vol is
    # maar het einde van wat hij nú al kan plannen. In de alleen-zon-stand is
    # dat de helft: in de klantwoning stond op 04-09-2026 "Vol rond 17:00" boven
    # acht zonblokken van samen 33 van de 66 kWh, en de eigenaar las dat als een
    # belofte. Het scherm zegt sindsdien wat er gepland is en niet wanneer hij
    # vol is, zolang die twee niet hetzelfde zijn.
    planned_kwh: float = 0.0
    # Of de blokken alleen zon bevatten omdat de prijzen tot de klaar-tijd nog
    # niet bekend zijn. Dan komt de rest van het plan rond 13:00, en dat is een
    # andere uitleg dan "meer past er niet".
    solar_only: bool = False
    blocks: list[Blok] = field(default_factory=list)
    # Waarom er geen blokken zijn, als die er niet zijn.
    note: str = ""
    # Of `amps` lager is dan wat paal en auto kunnen, omdat er sinds het
    # inpluggen gemiddeld minder overbleef. Zie `structural_ceiling`.
    measured: bool = False
    # Welke zekering `amps` onder wat paal en auto kunnen houdt, als dat zo is:
    # "" de hoofdaansluiting, anders de naam van de groep; None als het de paal
    # of de auto is (v0.98.0). Zie `zekering_plafond`.
    fuse_name: str | None = None
    # Of de zon per uur een meting is of een schatting. Zie `_zonkromme` in
    # coach.py: staat er geen uurkromme klaar, dan wordt de dagverwachting over
    # de daglichturen verdeeld, en dat hoort het scherm te zeggen.
    estimated: bool = False
    # Eén zin als de zonverwachting bijgesteld is met wat de meter de afgelopen
    # uren werkelijk teruglegde, anders leeg. Zie `solar_measured_note`.
    solar_note: str = ""
    # Wat de thuisbatterij er deze beurt naar verwachting aan geeft, en tot
    # welke accustand (v0.95.0). Zie `accu_in_plan`.
    accu_kwh: float = 0.0
    accu_to: float | None = None


# Hoe ver een tijdlijn vooruit kijkt als er geen klaar-tijd is. Dan is er geen
# einde om naartoe te rekenen en zijn de blokken alleen nog "wat kost het per
# uur"; een etmaal is dan wat er aan prijzen bekend is en niet meer.
PLAN_HORIZON = timedelta(hours=24)


def timeline(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    charger: Charger,
    window: Window,
    ceiling: int,
    tariff: Tariff = Tariff(),
    forecast: Forecast = Forecast(),
    doorladen: bool = False,
    waarom_vol: str | None = None,
) -> Plan:
    """De hele tijdlijn tot de auto vol moet zijn.

    Bedoeld voor het scherm en niet voor een besluit: hier wordt niets gestuurd.
    **Maar hij rekent met precies dezelfde schijven als het besluit van deze
    minuut**, dus wat er staat is wat er gebeurt. Een tijdlijn die iets anders
    zegt dan wat de coach doet laat de bewoner op het verkeerde wachten, en dat
    is erger dan geen tijdlijn.

    De eigenaar op 30-08-2026: "ik wil zien wat de coach van plan is met hele tijdlijn
    tot dat hij vol moet zijn."

    `doorladen`: de klaar-tijdregel laadt (v0.128.0). Dan volgt de tijdlijn die
    en niet de goedkoopste uren, zie `_doorladen`. Sinds v0.252.0 ook Snelladen en
    een klaar-tijd die voorbij is, met `waarom_vol` als de reden bij elk uur.
    """
    klaar = window.deadline if window.enabled else None
    # De tijdlijn eindigt waar het plan eindigt: een uur voor de klaar-tijd.
    einde = plan_end(klaar)
    begin = window.opens if window.enabled else None
    amps = max(MIN_AMPS, ceiling if ceiling >= MIN_AMPS else int(charger.max_amps or 0))
    # De sommen in de kop, "op vol vermogen" en "uiterlijk beginnen", rekenen
    # met wat paal en auto kunnen en niet met wat er op dit moment onder de
    # zekering past: dat is wat de klaar-tijdregel zelf ook doet (zie
    # `structural_ceiling`). In de klantwoning trok fase 3 op 04-09-2026 om 21:21
    # zestien ampère door het huis, en toen stond er "op vol vermogen 15 u 58 m
    # op 6 A, uiterlijk beginnen zaterdag 13:02" boven een plan dat om 09:00
    # begon. Het plafond van nu blijft wél gelden voor het uur waar we in
    # zitten; dat gaat via `amps` naar `schijven`.
    structureel = structural_ceiling(car, charger) or amps

    kwh = energy_needed_kwh(car)
    plan = Plan(
        deadline=klaar,
        latest_start=_latest_start(klaar, hours_needed(car, structureel)),
        kwh_needed=kwh,
        hours_needed=hours_needed(car, structureel),
        amps=structureel,
        measured=bool(measured_ceiling_note(car, charger)),
        fuse_name=(
            charger.zekering_naam
            if charger.zekering_amps is not None and vast_plafond(car, charger) < physical_ceiling(car, charger)
            else None
        ),
        estimated=forecast.estimated,
        solar_note=solar_measured_note(forecast),
    )
    if doorladen and kwh is not None:
        _doorladen(plan, now, prices, tariff, car, amps, structureel, kwh, einde, waarom_vol)
        return plan

    horizon = max((rij["end"] for rij in prices), default=None)
    alleen_zon = bool(prices) and einde is not None and horizon < einde
    # Dezelfde grens die `schijven` hanteert, zodat de tijdlijn kan zeggen
    # waaróm een uur leeg is. Bij een vast contract komt er voor de avond niets
    # van het net bij; zonder die uitleg stond er "buiten je tijden" boven een
    # uur dat gewoon binnen het schema valt, en dat klopte niet. De eigenaar op
    # 17-09-2026: "hij zegt nu 14:00 wachten buiten je tijden, maar dat klopt
    # ook niet."
    netto_vanaf = _evening_before(einde) if not prices else None
    # En zolang de prijzen niet tot de klaar-tijd reiken komt er van het net
    # alleen iets bij in een uur onder het gemiddelde van wat bekend is. Bij
    # de klantwoning stond op 18-09-2026 de hele vrijdagavond "buiten je tijden",
    # terwijl die uren gewoon in het schema vielen en alleen duurder waren.
    gemiddeld = _gemiddeld_bekend(prices) if alleen_zon else None
    alle = schijven(
        now, prices, grid, car, amps, begin, einde, tariff, forecast,
        ceiling_later=structureel, alleen_zon=alleen_zon,
    )
    plan.solar_only = alleen_zon
    if alleen_zon and klaar is not None:
        plan.note = t(
            "{begin}. Tot die binnenkomen, meestal {dag} tussen 13:00 en 15:00, laadt hij alleen "
            "op je eigen zon en op uren die goedkoper zijn dan het gemiddelde van wat hij al kent; "
            "daarna plant hij de rest.",
            begin=_prijzen_onbekend(window, klaar, now),
            dag=_dagnaam(klaar - timedelta(days=1), now),
        )
    if not alle and alleen_zon:
        return plan
    if not alle:
        plan.note = t(
            "Er zijn nog geen prijzen bekend, en er is ook geen vast bedrag "
            "ingevuld. Kijk de prijssensor na bij Installatie."
        )
        return plan
    if kwh is None:
        plan.note = t(
            "Zonder accustand weet de coach niet hoeveel er nog in moet. Geef hem "
            "door, dan staat hier het plan."
        )
        return plan

    gekozen = goedkoopste(alle, kwh)
    genomen: dict[datetime, float] = {}
    for schijf, hoeveel in gekozen:
        genomen[schijf.start] = genomen.get(schijf.start, 0.0) + hoeveel
    # Kost elk uur hetzelfde, dan spreidt de coach en propt hij de vroegste
    # uren niet vol. Zie `_rustig_spreiden`; zonder dit zei de kaart 14 A boven
    # een paal die op 6 A liep.
    vlak = vlakke_prijzen(alle)
    gespreid = (
        _rustig_spreiden(alle, kwh, car, amps, now, einde) if vlak else None
    )
    if gespreid is not None:
        genomen = gespreid
    else:
        genomen = _restje_naar_achteren(genomen, alle)
    ruimte_per_uur: dict[datetime, float] = {}
    for schijf in alle:
        ruimte_per_uur[schijf.start] = ruimte_per_uur.get(schijf.start, 0.0) + schijf.kwh
    klaar_om: datetime | None = None

    # Eén regel per uur, want dat is hoe je het leest. Over de blokken en niet
    # over de schijven, want een uur waar helemaal geen schijf van bestaat is
    # juist het interessante geval: dat ligt voor je begintijd, en dat hoort er
    # met die reden bij te staan in plaats van gewoon te ontbreken.
    per_uur: dict[datetime, list[Schijf]] = {}
    for schijf in alle:
        per_uur.setdefault(schijf.start, []).append(schijf)

    blokken = prices or _vlakke_blokken(now, einde, tariff)
    grens = einde or echt_verder(now, PLAN_HORIZON)
    for rij in blokken:
        if _echt(rij["end"]) <= _echt(now) or _echt(rij["start"]) >= _echt(grens):
            continue
        start = rij["start"]
        schijven_hier = per_uur.get(start, [])
        laadt = genomen.get(start, 0.0) > SCHIJF_MINIMUM
        zonschijf = next((s for s in schijven_hier if s.solar), None)
        netschijf = next((s for s in schijven_hier if not s.solar), None)
        if laadt:
            if zonschijf is not None and netschijf is None:
                waarom = (
                    t("wat zon, aangevuld tot de ondergrens van je paal")
                    if zonschijf.kind == "vloer"
                    else t("je eigen zon is hier het goedkoopst")
                )
            else:
                waarom = t("een van de goedkoopste manieren")
        elif begin is not None and rij["end"] <= begin:
            waarom = t("voor je begintijd")
        elif not schijven_hier and piek_dicht(prices) and in_evening_peak(start):
            waarom = t("de avondpiek, daar komt niets van het net bij")
        elif not schijven_hier and netto_vanaf is not None and rij["end"] <= netto_vanaf:
            waarom = t("geen zon over, en voor {klok} geen net", klok=_clock(netto_vanaf))
        elif not schijven_hier and gemiddeld is not None and rij["price"] >= gemiddeld:
            waarom = t("duurder dan gemiddeld, dus hij wacht eerst op de nieuwe prijzen")
        elif not schijven_hier:
            waarom = t("buiten je tijden")
        elif vlak:
            # Bij gelijke prijzen is geen enkel uur duurder dan een ander; het
            # enige dat er aan de hand is, is dat de auto dan al vol is. "Duurder
            # dan wat hij nodig heeft" stond er boven drie uren van € 0,242 naast
            # een uur van € 0,242.
            waarom = t("hij is dan al klaar")
        else:
            waarom = t("duurder dan wat hij nodig heeft")

        # Het tempo over het deel van het blok dat nog komt: het uur waar we
        # in zitten is korter dan een uur.
        vloer_kw = watts_for(MIN_AMPS, car.phases) / 1000.0
        van = max(start, now, key=_echt)
        tot = min(rij["end"], grens, key=_echt)
        duur = max(0.0, echte_uren(van, tot))
        kwh_blok = genomen.get(start, 0.0)
        kw = kwh_blok / duur if duur > 0 else 0.0
        blok_amps = int(round(amps_for(kw * 1000.0, car.phases))) if laadt else 0
        # Het staartje van een reeks neturen (zie `_restje_naar_achteren`): de
        # paal laadt dan niet het hele uur zachtjes, wat hij onder de
        # ondergrens niet eens kan, maar op vol vermogen tot hij vol is. Dus
        # de stroom die hij dan vraagt, en wanneer hij klaar is.
        uur_ervoor = _klokuur_verder(start, -1)
        vorige = genomen.get(uur_ervoor, 0.0)
        laatste = not any(u > start and v > SCHIJF_MINIMUM for u, v in genomen.items())
        if (
            laadt and zonschijf is None and netschijf is not None
            and kwh_blok < ruimte_per_uur.get(start, 0.0) - SCHIJF_MINIMUM
            and vorige >= ruimte_per_uur.get(uur_ervoor, 0.0) - SCHIJF_MINIMUM
            and vorige > SCHIJF_MINIMUM
        ):
            blok_ceiling = amps if start <= now < rij["end"] else structureel
            blok_amps = blok_ceiling
            kw = watts_for(blok_ceiling, car.phases) / 1000.0
            klaar_om = echt_verder(van, timedelta(hours=kwh_blok / kw)) if kw > 0 else rij["end"]
            klaar_om = klaar_om.replace(second=0, microsecond=0)
            waarom = t("nog {kwh}, vol rond {klok}", kwh=_kwh(kwh_blok), klok=_clock(klaar_om))
        elif laadt and zonschijf is None and kw < vloer_kw - 0.01:
            # Een uur waarin de paal minder dan zijn ondergrens zou leveren
            # bestaat niet. Hij levert de ondergrens en is dus eerder klaar;
            # het gemiddelde over het uur is een getal dat nooit op de paal
            # komt te staan.
            #
            # Op het vermogen getoetst en niet op de afgeronde stroom: 2,19 kWh
            # over vierendertig minuten is 3,86 kW, en dat rondt af naar 6 A
            # terwijl het 4,14 kW hoort te zijn. Dan stond er wel de goede
            # stroom maar het verkeerde vermogen en een verkeerd "vol rond".
            #
            # Dit is het uur waar we ín zitten, en dat is korter dan een uur:
            # de restant-regel hierboven kan er niet bij, want die vraagt een
            # vol uur ervóór en dat ligt in het verleden. De eigenaar op 17-09-2026 om
            # 22:10, met 2,2 kWh te gaan: op de kaart stond "4 A, laden op 2,8
            # kW, vol rond 23:00" terwijl de paal 5,92 A en 4,08 kW trok en om
            # 22:42 klaar zou zijn. Dezelfde klacht als op 05-09-2026: "nu
            # staat er ineens 2 A, dat is helemaal niet de bedoeling."
            blok_amps = MIN_AMPS
            kw = watts_for(MIN_AMPS, car.phases) / 1000.0
            if laatste and kw > 0:
                klaar_om = echt_verder(van, timedelta(hours=kwh_blok / kw)).replace(
                    second=0, microsecond=0
                )
                waarom = t("nog {kwh}, vol rond {klok}", kwh=_kwh(kwh_blok), klok=_clock(klaar_om))
        plan.blocks.append(
            Blok(
                start=start,
                end=rij["end"],
                price=rij["price"],
                charging=laadt,
                why=waarom,
                solar_kwh=zonschijf.zon_kwh if zonschijf is not None else 0.0,
                kwh=kwh_blok,
                amps=blok_amps,
                kw=round(kw, 2) if laadt else 0.0,
            )
        )

    geladen = [blok for blok in plan.blocks if blok.charging]
    plan.expected_done = geladen[-1].end if geladen else None
    if klaar_om is not None and geladen and _echt(geladen[-1].start) <= _echt(klaar_om) <= _echt(geladen[-1].end):
        plan.expected_done = klaar_om
    plan.planned_kwh = sum(genomen.values())
    if not plan.blocks:
        plan.note = t("Er is niets te plannen voor deze periode.")
    return plan


def _doorladen(
    plan: Plan,
    now: datetime,
    prices: list[dict],
    tariff: Tariff,
    car: Car,
    amps: int,
    structureel: int,
    kwh: float,
    einde: datetime | None,
    waarom_vol: str | None = None,
) -> None:
    """De tijdlijn als de klaar-tijdregel laadt: vanaf nu op vol vermogen tot vol.

    Tot v0.128.0 rekende de tijdlijn ook dan de goedkoopste uren uit. In de
    eerste woning stond er op 16-10-2026 om 21:33 "Wachten, duurder dan wat hij
    nodig heeft" voor de uren tot 01:00, terwijl de paal sinds 20:17 op 13 A
    laadde. De eigenaar: "Sterker nog, hij is NU aan t laden tegen 0,394." En de
    batterij leest deze blokken om te weten wanneer de auto laadt
    (`_auto_laden` in coach.py).

    Hoe lang het duurt komt uit dezelfde som als de klaar-tijdregel
    (`hours_needed`, met de afbouw bovenin), en de kilowatturen gaan naar rato
    van de tijd over de blokken.

    Sinds v0.252.0 ook met Snelladen aan en na de klaar-tijd (`waarom_vol` zegt
    dan waarom). Thuis op 27-11-2026 laadde de Ford met Snelladen van 16:07 tot
    17:25 op 10,5 kW, terwijl de vooruitblik "wacht, voor 20:00 geen net" zei,
    `expected_done` op 23:15 stond en de batterij op een blok om 20:00 rekende.
    """
    kw_vol = watts_for(structureel, car.phases) / 1000.0
    uren = hours_needed(car, structureel) or (kwh / kw_vol if kw_vol > 0 else 0.0)
    # Echte uren vanaf nu: wie om 01:00 begint met vijf uur te gaan is op de dag van
    # de zomertijd om 07:00 vol, niet om 06:00 (`echt_verder`).
    vol = echt_verder(now, timedelta(hours=uren))
    klaar_om = vol.replace(second=0, microsecond=0)
    grens = max(einde or vol, vol, key=_echt)
    blokken = prices or _vlakke_blokken(now, grens, tariff)
    for rij in blokken:
        if _echt(rij["end"]) <= _echt(now) or _echt(rij["start"]) >= _echt(grens):
            continue
        van = max(rij["start"], now, key=_echt)
        tot = min(rij["end"], vol, key=_echt)
        laadt = _echt(tot) > _echt(van) and uren > 0
        stroom = amps if rij["start"] <= now < rij["end"] else structureel
        kwh_blok = kwh * echte_duur(van, tot).total_seconds() / 3600.0 / uren if laadt else 0.0
        if not laadt:
            waarom = t("hij is dan al klaar")
        elif _echt(rij["start"]) <= _echt(klaar_om) <= _echt(rij["end"]):
            waarom = t("nog {kwh}, vol rond {klok}", kwh=_kwh(kwh_blok), klok=_clock(klaar_om))
        else:
            waarom = waarom_vol or t("op vol vermogen, anders is hij niet op tijd vol")
        plan.blocks.append(
            Blok(
                start=rij["start"],
                end=rij["end"],
                price=rij["price"],
                charging=laadt,
                why=waarom,
                kwh=kwh_blok,
                amps=stroom if laadt else 0,
                kw=round(watts_for(stroom, car.phases) / 1000.0, 2) if laadt else 0.0,
            )
        )
    plan.expected_done = klaar_om
    plan.planned_kwh = kwh



def accu_in_plan(
    plan: Plan,
    hulp: list[tuple[datetime, datetime, float]],
    now: datetime,
    tot: float | None = None,
) -> Plan:
    """Welk deel van de laaduren uit de thuisbatterij komt (v0.95.0).

    De bewoner van de eerste woning op 23-09-2026: "de EV-laadplanning zou nu
    moeten weten dat de accu mee gaat helpen." `hulp` is wat het uurplan van de
    batterij de auto per blok geeft (`auto_hulp` in batterij.py), en dat komt
    hier bij de blokken van de paal waarmee het samenvalt, nooit meer dan wat
    er in dat blok van het net zou komen.

    Welke uren de auto kiest verandert er niet door. De batterij helpt zodra
    de paal laadt, tot zijn grens, in welk uur dat ook is (`_met_paal` in
    batterij.py), dus hij maakt geen uur goedkoper dan een ander. Wat
    verandert is hoeveel er van het net komt.
    """
    if not hulp:
        return plan
    totaal = 0.0
    for blok in plan.blocks:
        if not blok.charging:
            continue
        van = max(blok.start, now, key=_echt)
        erbij = 0.0
        for begin, eind, kwh in hulp:
            lengte = echte_duur(begin, eind).total_seconds()
            overlap = echte_duur(max(begin, van, key=_echt), min(eind, blok.end, key=_echt)).total_seconds()
            if lengte > 0 and overlap > 0:
                erbij += max(0.0, kwh) * overlap / lengte
        blok.accu_kwh = round(min(erbij, max(0.0, blok.kwh - blok.solar_kwh)), 3)
        totaal += blok.accu_kwh
    plan.accu_kwh = round(totaal, 2)
    plan.accu_to = tot if totaal > SCHIJF_MINIMUM else None
    return plan


def price_now(prices: list[dict], now: datetime) -> dict | None:
    """The slot `now` falls in."""
    for row in prices:
        if row["start"] <= now < row["end"]:
            return row
    return None


def _euro(value: float) -> str:
    """A price the way the panel writes it."""
    return f"€ {getal(value, 3)}"


def _clock(moment: datetime) -> str:
    return moment.strftime("%H:%M")


DAGNAMEN = ("maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag")


def _dagnaam(moment: datetime, now: datetime) -> str:
    """Vandaag, morgen, of de naam van de dag."""
    verschil = (moment.date() - now.date()).days
    if verschil <= 0:
        return t("vandaag")
    if verschil == 1:
        return t("morgen")
    return t(DAGNAMEN[moment.weekday()])


def _wanneer(moment: datetime, now: datetime) -> str:
    """Een tijdstip zoals je het op de kaart leest: "06:00", of "zondag 06:00".

    Vandaag en morgen krijgen alleen de klok, want "06:00" leest vanzelf als
    de eerstvolgende zes uur. Verder weg hoort de dag erbij. Op vrijdagavond
    04-09-2026 stond er in de klantwoning "de prijzen tot 06:00 zijn nog niet
    bekend" terwijl zaterdag uit stond en de klaar-tijd zondag was; de prijzen
    van zaterdag 06:00 waren er wel, en de eigenaar las het als een fout.
    """
    if (moment.date() - now.date()).days <= 1:
        return _clock(moment)
    return t("{dag} {klok}", dag=t(DAGNAMEN[moment.weekday()]), klok=_clock(moment))


def _dag_klok(moment: datetime, now: datetime) -> str:
    """"13:00", "morgen 13:00" of "zondag 13:00": voor een programma-apparaat.

    Anders dan bij `_wanneer` hoort "morgen" er hier wel bij. Een vaatwasser
    die na de klaar-tijd wordt vrijgegeven schuift een dag op, en om 16:33
    las "hij start om 13:00" als een tijd die al voorbij was (de eigenaar,
    12-09-2026).
    """
    if (moment.date() - now.date()).days == 1:
        return t("morgen {klok}", klok=_clock(moment))
    return _wanneer(moment, now)


def _dag_om(moment: datetime, now: datetime) -> str:
    """"om 13:00", "vannacht om 00:00", "morgen om 13:00" of "zondag om 13:00".

    "vannacht" voor een moment morgen vóór 06:00 als het nu middag of later is (v0.304.0): "morgen om 00:00" leest 's
    avonds als morgenavond. In een klantwoning zei de boiler op 29-12-2026 om 19:40 "Hij verwarmt morgen om 00:00",
    terwijl dezelfde nacht om 17:05 nog "vannacht om 00:00" heette.
    """
    verschil = (moment.date() - now.date()).days
    if verschil <= 0:
        return t("om {klok}", klok=_clock(moment))
    if verschil == 1 and moment.hour < 6 and now.hour >= 12:
        return t("vannacht om {klok}", klok=_clock(moment))
    if verschil == 1:
        return t("morgen om {klok}", klok=_clock(moment))
    return t("{dag} om {klok}", dag=t(DAGNAMEN[moment.weekday()]), klok=_clock(moment))


def _prijzen_komen(end: datetime | None, now: datetime) -> str:
    """Wanneer de prijzen tot de klaar-tijd er zijn: de middag ervoor."""
    if end is None:
        return t("Plant de rest zodra de prijzen er zijn, meestal tussen 13:00 en 15:00.")
    # De prijzen van een dag komen de middag ervoor. Een klaar-tijd van
    # zondag 06:00 valt in de dag die zaterdag rond 13:00 bekend wordt; bij
    # de klantwoning kwamen ze op 05-09-2026 om 13:24, en de eigenaar: "op internet
    # staat dat de energieprijzen tussen 13 en 15 bekend kunnen worden."
    dag = _dagnaam(end - timedelta(days=1), now)
    return t("Plant de rest zodra de prijzen er zijn, meestal {dag} tussen 13:00 en 15:00.", dag=dag)


def _prijzen_onbekend(window: Window, end: datetime, now: datetime) -> str:
    """Het begin van de wachtzin: tot wanneer de prijzen ontbreken, en waarom
    de klaar-tijd zo ver weg ligt als er dagen uit staan.

    Met een uitgezette dag: "Zaterdag staat in je schema uit, dus hij moet
    zondag om 06:00 vol zijn. De prijzen tot dan zijn nog niet bekend". Zonder:
    "De prijzen tot zondag 06:00 zijn nog niet bekend". Niet twee keer "zondag
    06:00" in één adem.
    """
    uitleg = _uitgezet(window, now)
    if uitleg:
        return uitleg + t("De prijzen tot dan zijn nog niet bekend")
    return t("De prijzen tot {wanneer} zijn nog niet bekend", wanneer=_wanneer(end, now))


def _uitgezet(window: Window, now: datetime) -> str:
    """Waarom de klaar-tijd zo ver weg ligt, als er dagen uit staan."""
    if not window.skipped or window.deadline is None:
        return ""
    # De namen in `skipped` zijn Nederlands (DAGNAMEN) en worden pas hier
    # vertaald. Een hoofdletter vooraan en niet `capitalize`, want dat maakt in
    # het Engels "Saturday and sunday".
    dagen = [t(dag) for dag in window.skipped]
    welke = dagen[0] if len(dagen) == 1 else t("{a} en {b}", a=", ".join(dagen[:-1]), b=dagen[-1])
    return tn(
        len(dagen),
        "{welke} staat in je schema uit, dus hij moet {dag} om {klok} vol zijn.",
        "{welke} staan in je schema uit, dus hij moet {dag} om {klok} vol zijn.",
        welke=welke[:1].upper() + welke[1:],
        dag=_dagnaam(window.deadline, now),
        klok=_clock(window.deadline),
    ) + " "


# Hoeveel tijd er bovenop de laadtijd over moet blijven voordat de coach het
# nog verantwoord vindt om te wachten. Onder deze speling gaat hij door tot de
# auto vol is. Staat hier met een naam omdat zowel de regel als de tekst op de
# kaart hem gebruikt, en die twee mogen nooit uit elkaar lopen.
#
# Een uur, altijd. De eigenaar op 04-09-2026: "De eindtijd is heel belangrijk. Een
# uur daarvoor moet hij altijd klaar zijn." Daarvoor was het een half uur 's
# nachts en een uur overdag, en daarvoor een kwartier; elk van die getallen was
# te krap voor wat er in de praktijk tussen komt: een auto die niet meteen
# opstart, een lastbewaker die knijpt, een integratie die even wegvalt.
#
# Dit ene getal doet twee dingen die bij elkaar horen. Het plan (`schijven`)
# eindigt een uur vóór de klaar-tijd, dus de coach rekent nooit op het laatste
# uur. En de klaar-tijdregel grijpt in zodra er minder dan dit uur over is
# bovenop wat er nog nodig is. Zo kunnen die twee elkaar niet tegenspreken;
# toen het plan tot de klaar-tijd liep en de regel een half uur eiste, stopte
# de coach om 00:13 voor een goedkoper uur en zette de regel hem om 00:17 weer
# aan.
DEADLINE_SLACK_HOURS = 1.0

# Hoeveel speling er bovenop die van hierboven moet zijn voordat een sessie die
# al op vol vermogen staat er weer vanaf mag. Grijpen bij een uur, loslaten bij
# vier: dat verschil is er met opzet, want zonder dat zou de regel om de minuut
# aan en uit gaan. Zie `must_finish` in `_decide`.
#
# Dat vasthouden was zelf een reparatie (18-08-2026, twintig minuten lang om de
# minuut wisselen tussen 14 en 6 A), en het had een gat: het vroeg nooit meer
# of de reden er nog was. Op 17-09-2026 thuis sloeg de klaar-tijdregel aan op
# een tempo van 0,1 kW dat uit een halve meting kwam, en daarna bleef de paal
# op 16 A staan terwijl hij tot 03:24 die nacht had kunnen wachten; de eigenaar zag
# 11,2 kW van het net bij 452 W zon. Eén verkeerd getal hoort geen hele nacht
# te duren.
DEADLINE_RELEASE_HOURS = 3.0

# Hoeveel uur een auto met een geschatte accustand extra krijgt in de
# klaar-tijdsom. Dezelfde maat als de speling zelf: het afgesproken uur.
ESTIMATED_SOC_EXTRA_HOURS = DEADLINE_SLACK_HOURS

# Wanneer het huis tot rust komt. Bij een vast contract kost elk uur hetzelfde,
# dus zodra de zon niets meer oplevert is er niets om nog langer op te wachten.
# Wachten tot het laatste moment dat nog past levert dan geen cent op en laat
# een kwartier speling over, en dat is te weinig. Acht uur 's avonds is de tijd
# waarop koken, wassen en douchen achter de rug zijn, dus dan belast het laden
# de aansluiting ook het minst. De eigenaar op 20-08-2026.
EVENING_START = time(20, 0)

# En wanneer die avondpiek begint. Tussen deze twee tijden komt er bij geen
# enkel contract iets van het net bij, ook niet bij een dynamisch contract
# waar de som het toch al zelden zou kiezen. De eigenaar op 04-09-2026, over een auto
# die om tien uur 's ochtends aan de kabel gaat: "dan ergens stoppen voor de
# avondpiek, want we hadden gezegd dat hij pas na 20 uur weer mag laden." De
# klaar-tijdregel staat hier nog boven: past het anders niet meer, dan laadt
# hij. Zon blijft in de avondpiek gewoon beschikbaar, want die belast de
# aansluiting niet.
#
# Zes uur, en niet vijf. Vijf was een aanname van mij; op 05-09-2026 kostte
# die in de klantwoning 1,65 euro: het uur van 17:00 stond op 0,186 en mocht
# niet, dus moesten de laatste 11,6 kWh 's nachts tegen 0,328. De eigenaar koos
# toen 18:00, want de kookpiek zit ná zes uur en de prijs van 17:00 is bij
# een dynamisch contract meestal nog een middagprijs.
EVENING_PEAK_START = time(18, 0)


def in_evening_peak(moment: datetime) -> bool:
    """Of dit blok in de avondpiek valt."""
    return EVENING_PEAK_START <= moment.time() < EVENING_START


def piek_dicht(prices: list[dict]) -> bool:
    """Of de avondpiek dicht is voor het net: alleen bij een vast contract (v0.79.0).

    De bewoner van de eerste woning op 22-09-2026: "zou geen harde blokkade
    hoeven zijn als je al met laagste prijzen werkt; dan vermijd je die uren
    automatisch." De eigenaar: "bouw dat maar." Bij een dynamisch contract is
    de avondpiek dus een gewoon uur op zijn eigen prijs: bijna altijd het
    duurste van de dag, en dan kiest de som hem toch niet; is hij een keer
    goedkoop of negatief, dan mag hij. Bij een vast contract is er geen
    prijssignaal en is deze blokkade het enige dat de avond vrijhoudt (eis 4).
    Een dynamisch contract zonder prijzen is hier een vast contract: zonder
    prijs geen keuze.
    """
    return not prices

# Hoe lang een klaar-tijd na die avond nog mag liggen om er nog bij te horen.
# Meer dan een halve dag betekent dat er een hele daglichtperiode tussen zit, en
# dan is er wel degelijk zon om op te wachten en gaat de avondregel niet op.
EVENING_NIGHT_HOURS = 12


def _slack_hours(end: datetime | None) -> float:
    """Hoeveel speling deze klaar-tijd krijgt: een uur, zie `DEADLINE_SLACK_HOURS`.

    Tot 04-09-2026 hing dit af van of er een avond bij de klaar-tijd hoorde.
    De eigenaar wil het overal hetzelfde, en de functie blijft staan omdat elke plek
    die met de klaar-tijd rekent hierlangs hoort te gaan en niet langs het getal.
    """
    return DEADLINE_SLACK_HOURS


def plan_end(end: datetime | None) -> datetime | None:
    """Het moment waarop het plan af hoort te zijn: de klaar-tijd min de speling.

    Alles wat vooruit plant rekent hiermee en niet met de klaar-tijd zelf. Het
    laatste uur is van de bewoner, niet van de coach.
    """
    if end is None:
        return None
    # Een echt uur: op 28-03-2027 is een uur voor 03:00 01:00 (`echt_verder`).
    return echt_verder(end, -timedelta(hours=_slack_hours(end)))


def _latest_start(end: datetime | None, needed: float | None) -> datetime | None:
    """Het moment waarop de coach uiterlijk begint om op tijd vol te zijn."""
    if end is None or needed is None:
        return None
    return echt_verder(end, -timedelta(hours=needed + _slack_hours(end)))


def _evening_before(end: datetime | None) -> datetime | None:
    """De avond die hoort bij deze klaar-tijd, of niets als die er niet is.

    De laatste acht uur 's avonds vóór de klaar-tijd, en alleen als die
    klaar-tijd in dezelfde nacht valt. Klaar om zes uur 's ochtends hoort bij de
    avond ervoor; klaar om zeven uur 's avonds hoort bij niets, want tussen die
    twee ligt een hele dag zon.
    """
    if end is None:
        return None
    avond = _at(end, EVENING_START)
    if avond is None:
        return None
    if avond >= end:
        avond -= timedelta(days=1)
    if (end - avond) > timedelta(hours=EVENING_NIGHT_HOURS):
        return None
    return avond


def blok_van(now: datetime, prices: list[dict], tot: datetime) -> list[dict]:
    """Het goedkoopste blok tussen `now` en `tot` (v0.185.0): de rijen op de laagste prijs, en
    minstens `BLOK_MINIMUM`, aangevuld met de goedkoopste rijen daarboven. Op volgorde van tijd.

    Bij twee of drie tarieven staat het hele goedkope tijdvak op één prijs, en dan is dat het
    blok. Bij een dynamisch contract is de laagste prijs een enkel uur of kwartier, en dan is
    het het goedkoopste uur. Leeg als er geen prijzen zijn.
    """
    rijen = sorted(
        (r for r in prices if r["end"] > now and r["start"] < tot and r.get("price") is not None),
        key=lambda r: (r["price"], r["start"]),
    )
    if not rijen:
        return []
    laagste = rijen[0]["price"]
    blok: list[dict] = []
    duur = timedelta(0)
    for rij in rijen:
        if rij["price"] > laagste + PRICE_MARGIN and duur >= BLOK_MINIMUM:
            break
        blok.append(rij)
        duur += echte_duur(max(rij["start"], now), min(rij["end"], tot))
    return sorted(blok, key=lambda r: r["start"])


def _goedkoop_blok(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    tariff: Tariff,
    ceiling: int,
) -> Decision:
    """Zonder accustand, in de goedkope uren (v0.185.0); zie `BLOK_ETMAAL`.

    Zon gaat er altijd in. Van het net alleen in het goedkoopste blok van het komende etmaal
    (`blok_van`), op het plafond, tot de auto zelf stopt. Een klaar-tijd telt niet: is de auto
    dan niet vol, dan is dat de keuze van de klant. Het etmaal is een etmaal en niet de tijd
    tot de klaar-tijd, want het goedkope blok komt elke dag; met de klaar-tijd erbij zou een
    klaar-tijd vlak voor het blok een duurder uur het goedkoopste maken.

    Zonder prijslijst: bij een vast contract kost elk uur hetzelfde, dus laadt hij meteen,
    behalve in de avondpiek (eis 4). Bij een dynamisch contract zonder prijzen wacht hij (eis 6).
    """
    if grid.surplus_w >= watts_for(MIN_AMPS, car.phases) * SURPLUS_SLACK:
        return Decision(
            True,
            max(MIN_AMPS, min(ceiling, int(amps_for(grid.surplus_w, car.phases)))),
            t("Er is {hoeveel} kW zon over, dus die gaat nu in de auto.", hoeveel=getal(grid.surplus_w / 1000, 1)),
            plan=t("Loopt mee met wat de zon geeft."),
            rule="surplus",
        )
    if not prices:
        if tariff.buy is None:
            return Decision(
                False,
                0,
                t("Er komen geen prijzen binnen, dus hij wacht met laden uit het net. "
                  "Controleer de prijssensor bij Installatie."),
                rule="no-prices",
            )
        if in_evening_peak(now):
            open_om = datetime.combine(now.date(), EVENING_START)
            return Decision(
                False,
                0,
                t("In de avondpiek laadt hij niet van het net, dus hij begint om {klok}.", klok=_clock(open_om)),
                plan=t("Laadt daarna op vol vermogen tot de auto zelf stopt."),
                rule="blok-wacht",
                hold_minutes=max(1, int(echte_duur(now, open_om).total_seconds() // 60)),
                starts_at=open_om.isoformat(),
            )
        return Decision(
            True,
            ceiling,
            t("Je stroom kost elk uur hetzelfde, dus hij laadt nu op vol vermogen tot de auto zelf stopt."),
            plan=t("Laadt tot de auto zelf stopt."),
            rule="blok",
        )
    blok = blok_van(now, prices, echt_verder(now, BLOK_ETMAAL))
    nu = next((r for r in blok if r["start"] <= now < r["end"]), None)
    if nu is not None:
        # Tot waar het blok aaneengesloten doorloopt.
        tot = nu["end"]
        for rij in blok:
            if rij["start"] == tot:
                tot = rij["end"]
        return Decision(
            True,
            ceiling,
            t("Dit is het goedkoopste blok van het komende etmaal, dus hij laadt op vol vermogen tot {klok}, "
              "of tot de auto zelf stopt.", klok=_clock(tot)),
            plan=t("Laadt tot de auto zelf stopt."),
            rule="blok",
        )
    straks = next((r["start"] for r in blok if r["start"] > now), None)
    if straks is None:
        return Decision(
            False,
            0,
            t("Er komen geen prijzen binnen, dus hij wacht met laden uit het net. "
              "Controleer de prijssensor bij Installatie."),
            rule="no-prices",
        )
    return Decision(
        False,
        0,
        t("Hij laadt alleen in het goedkoopste blok van het etmaal, en dat begint om {wanneer}.",
          wanneer=_wanneer(straks, now)),
        plan=t("Laadt dan op vol vermogen tot de auto zelf stopt."),
        rule="blok-wacht",
        hold_minutes=max(1, int(echte_duur(now, straks).total_seconds() // 60)),
        starts_at=straks.isoformat(),
    )


def _hold_until_start(now: datetime, end: datetime | None, needed: float | None) -> int:
    """Hoe lang een pauze mag staan als de coach zelf zou wegvallen.

    Dit is het vangnet voor het geval dat Home Assistant niet meer terugkomt.
    Een 0 in de laadpaal met een houdbaarheid blijft precies zo lang staan als
    hier staat; daarna valt de paal terug op zijn eigen maximum en laadt de auto
    gewoon door.

    Laten aflopen op de klaar-tijd zou daarom fout zijn: dan begint de auto pas
    te laden op het moment dat hij vol had moeten zijn. Het hoort af te lopen op
    het laatste moment dat nog past, want dat is precies wanneer de coach zelf
    zou zijn begonnen als hij er nog was geweest.
    """
    if end is None:
        return MIN_HOLD_MINUTES
    laatste = _latest_start(end, needed) or end
    return _hold_until(now, laatste)


def _hold_until(now: datetime, moment: datetime | None) -> int:
    """Hoeveel minuten een pauze mee moet gaan om tot `moment` te reiken.

    Binnen de grenzen die een laadpaal aanneemt. Zonder moment wordt het de
    ondergrens: dan is er geen plan om op te wachten en is een korte pauze die
    elke ronde opnieuw beoordeeld wordt eerlijker dan een lange die niemand
    onderbouwd heeft.
    """
    if moment is None:
        return MIN_HOLD_MINUTES
    # De paal telt echte minuten: van 01:30 tot 03:30 op 28-03-2027 is een uur.
    minuten = int(echte_duur(now, moment).total_seconds() // 60)
    return max(MIN_HOLD_MINUTES, min(MAX_HOLD_MINUTES, minuten))


# --- The decision ---------------------------------------------------------


def decide(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    charger: Charger,
    window: Window,
    tariff: Tariff = Tariff(),
    sun: Sun = Sun(),
    forecast: Forecast = Forecast(),
    holding: int = 0,
    waking: bool = False,
    asking_seconds: float = 0.0,
    must_finish: bool = False,
    overdue: bool = False,
    proef: str = "",
) -> Decision:
    """What to do with this charging point, and how to say it.

    The rules are in `_decide`. What happens here is the last word about them:
    a load balancer on the connection can overrule the coach without asking, and
    when it does, the customer should read that rather than a plan that is not
    being carried out.

    En hier staat ook het omgekeerde: een lopende sessie wordt niet meteen
    afgebroken als de ladder van gedachten verandert. Dat is met opzet geen
    sport in de ladder maar een filter erna, want het gaat over de vraag óf er
    gestopt wordt en niet over hoe hard er geladen wordt. Toen het wel een sport
    was, greep hij bij een verse zonnesessie het volle plafond en werd er tien
    minuten lang bijgekocht terwijl het dak vol zon lag.

    `holding` is hoeveel ronden er al tegen de ladder in wordt doorgeladen; de
    laag die de sensoren leest houdt dat bij. `waking` en `asking_seconds` gaan
    over hetzelfde soort geheugen: of de wekpoging van deze sessie nog openstaat,
    en hoe lang de coach al stroom aanbiedt zonder dat de auto iets afneemt.

    `proef` gaat over het proefladen bij het inpluggen (v0.153.0): "laden" als
    de coach nog moet zien dat de auto stroom aanneemt, "klaar" in de ronde
    nadat dat gelukt is (dan stopt hij meteen, zonder het vasthouden van een
    sessie die net begon), en leeg voor al het andere. De coach houdt bij
    waar een beurt staat; zie `_proef_stand` in coach.py.

    Note what is *not* done here. The coach never withdraws its request when it
    is being held back. It keeps asking, because the balancer works on the
    lowest of all the limits and the moment it lets go, the request has to be
    standing already. Lowering it would mean charging slowly for another minute
    for no reason at all.
    """
    decision = _decide(
        now, prices, grid, car, charger, window, tariff, sun, forecast,
        must_finish, overdue,
    )

    if not decision.charge:
        if proef == "laden":
            proef_besluit = _proefladen(now, prices, grid, car, charger, decision)
            if proef_besluit is not None:
                return proef_besluit
        if proef == "klaar":
            return decision
        return _keep_alive(now, grid, car, charger, decision, holding, piek=piek_dicht(prices))

    if charger.paused_by_balancer:
        return Decision(
            True,
            decision.amps,
            t(
                "De lastbewaking van je aansluiting heeft het laden stilgelegd. "
                "Zodra er ruimte is, gaat hij vanzelf verder."
            ),
            plan=decision.plan,
            rule="balancer-paused",
        )

    if held_back(charger) and charger.charging and charger.actual_amps > 0:
        # Zegt de bewaker zélf dat hij ruimer staat dan de coach vraagt, dan kan
        # hij niet degene zijn die knijpt en is de reden die de paal meldt ouder
        # dan het getal ernaast. Zwijgen is dan beter dan een zin met twee
        # getallen die elkaar tegenspreken.
        #
        # De eigenaar op 30-08-2026, tijdens een herstart: "de equalizer staat op 18 A
        # maar de coach zegt dat de lastbewaking op 7 A zit?" Allebei waar en
        # toch onzin. De 7 was de gemeten stroom van dat moment; de reden
        # `limited_by_equalizer` kwam van een sensor die er vijf minuten over
        # deed om bij te werken. Dezelfde fout als bij de fasemeting: twee
        # metingen uit twee momenten in één zin.
        #
        # Alleen voor de redenen die over de bewaker gaan. Een groep die vol
        # zit is iets anders en daar zegt die sensor niets over.
        vrij = beschikbaar_van_bewaker(grid)
        zwijgen = (
            charger.no_current_reason in BALANCER_REASONS
            and vrij is not None
            and vrij >= decision.amps
        )
        held = int(charger.actual_amps)
        if not zwijgen and held < decision.amps - STEP_AMPS:
            return Decision(
                True,
                decision.amps,
                t(
                    "De lastbewaking houdt het laden op {held} A, want je aansluiting "
                    "zit vol. De coach vraagt {amps} A en pakt die zodra het kan.",
                    held=held,
                    amps=decision.amps,
                ),
                plan=decision.plan,
                rule=f"{decision.rule}+held-back",
                needs_soc=decision.needs_soc,
            )

    if charger.connected and not charger.charging:
        return _wake(grid, car, charger, decision, waking, asking_seconds)

    return decision


def _proefladen(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    charger: Charger,
    decision: Decision,
) -> Decision | None:
    """Even laden om te zien of de auto stroom aanneemt, of niets.

    Op het wekaanbod (`WAKE_AMPS`), want een auto die niet wakker wordt van het
    minimum zou anders als een auto in storing tellen. Begrensd door het
    plafond, dus nooit boven de zekering, de groep of de lastbewaker. Een paal
    die door de lastbewaking stilgelegd is krijgt geen proef: daar valt niets
    aan de auto te zien. In de avondpiek bij een vast contract alleen als de
    zon het draagt (eis 4); anders blijft de proef staan tot na de piek.
    """
    if decision.rule not in PROEF_REGELS or not charger.connected or charger.paused_by_balancer:
        return None
    ceiling = ceiling_amps(grid, car, charger)
    if ceiling < MIN_AMPS:
        return None
    if piek_dicht(prices) and in_evening_peak(now) and amps_for(grid.surplus_w, car.phases) < MIN_AMPS:
        return None
    return Decision(
        True,
        min(ceiling, WAKE_AMPS),
        t("Even proefladen: de coach kijkt of de auto stroom aanneemt, en wacht daarna weer."),
        plan=decision.reason,
        rule=f"{decision.rule}+proef",
        needs_soc=decision.needs_soc,
        starts_at=decision.starts_at,
    )


def _wake(
    grid: Grid,
    car: Car,
    charger: Charger,
    decision: Decision,
    waking: bool,
    asking_seconds: float,
) -> Decision:
    """De auto staat stil terwijl de coach stroom aanbiedt.

    Twee dingen horen daarbij, en ze volgen op elkaar. Eerst één ronde een
    ruimer aanbod, want een aantal auto's wordt niet wakker van het minimum.
    Werkt dat niet, dan hoort de kaart dat te zeggen in plaats van te beloven
    dat er met de zon wordt meegelopen terwijl er nul watt loopt.
    """
    if waking:
        amps = min(ceiling_amps(grid, car, charger), max(decision.amps, WAKE_AMPS))
        if amps > decision.amps:
            return Decision(
                True,
                amps,
                t(
                    "De auto is nog niet begonnen, dus hij biedt even {amps} A aan om hem "
                    "wakker te maken.",
                    amps=amps,
                ),
                plan=t("Zakt terug naar het zuinige tempo zodra de auto laadt."),
                rule=f"{decision.rule}+wake",
                holding=decision.holding,
                needs_soc=decision.needs_soc,
            )

    # Hier komt alleen een besluit om te laden langs, want een besluit om niet te
    # laden is hierboven al afgehandeld.
    if asking_seconds >= WAITING_SECONDS:
        # Een paal die op goedkeuring staat te wachten is iets anders dan een
        # auto die niets afneemt, en het advies eronder verschilt ook: bij het
        # eerste valt er in de auto niets na te kijken. De coach blijft het in
        # allebei de gevallen elke ronde opnieuw proberen, want juist dat kreeg
        # de paal in de klantwoning op 29-08-2026 alsnog aan de praat; alleen de
        # tekst stuurde je toen de verkeerde kant op.
        if charger.no_current_reason in AUTHORISATION_REASONS:
            return Decision(
                True,
                decision.amps,
                t(
                    "De paal wacht op goedkeuring en biedt nog niets aan. Hij vraagt "
                    "om {amps} A zodra hij mag.",
                    amps=decision.amps,
                ),
                plan=t(
                    "De coach blijft het proberen. Staat de paal op privé, dan "
                    "hoort hij dit zelf goed te keuren."
                ),
                rule=f"{decision.rule}+waiting-for-auth",
                holding=decision.holding,
                needs_soc=decision.needs_soc,
            )
        # En een paal die de stroom van de coach wel heeft, maar hem zelf niet aan de auto geeft
        # (v0.241.0). Een Alfen in een klantwoning bleef op 04-11, 21-11 en 23-11-2026 uren op B1 met
        # 13 A aangenomen en 0 A toegepast, en de kaart zei dat de auto niets nam. Wat hem tegenhield
        # is niet gevonden: de paal kwam twee keer vanzelf los, één keer pas na een herstart.
        if charger.paal_houdt_tegen:
            return Decision(
                True,
                decision.amps,
                t("De coach biedt {amps} A aan, maar de paal geeft niets vrij aan de auto.", amps=decision.amps),
                plan=t(
                    "De paal houdt de stroom zelf tegen. Kijk in de app van de paal of daar iets het laden "
                    "tegenhoudt; helpt dat niet, herstart de paal."
                ),
                rule=f"{decision.rule}+paal-houdt-tegen",
                holding=decision.holding,
                needs_soc=decision.needs_soc,
            )
        return Decision(
            True,
            decision.amps,
            t("De paal biedt {amps} A aan, maar de auto neemt nog niets af.", amps=decision.amps),
            plan=t("Kijk of het laden in de auto zelf is uitgesteld of geblokkeerd."),
            rule=f"{decision.rule}+waiting-for-car",
            holding=decision.holding,
            needs_soc=decision.needs_soc,
        )

    return decision


def _decide(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    charger: Charger,
    window: Window,
    tariff: Tariff = Tariff(),
    sun: Sun = Sun(),
    forecast: Forecast = Forecast(),
    must_finish: bool = False,
    overdue: bool = False,
) -> Decision:
    """What to do with this charging point, this minute.

    Eerst een handvol sporten die niet over geld gaan, want die overrulen elke
    som. Ze staan in volgorde en de eerste die past wint, en juist dat maakt de
    uitkomst uit te leggen: er is altijd precies één reden.

    1. Geen kabel, niets te beslissen.
    2. De auto is vol.
    3. De bewoner heeft zelf gepauzeerd.
    4. De aansluiting zit vol.
    5. Snelladen: de bewoner weet iets wat de coach niet weet.
    6. Een gast laadt meteen.
    7. Voor de begintijd blijft hij eraf.
    8. De klaar-tijd komt in gevaar, of is al voorbij.

    En daaronder geen sporten meer maar één vergelijking: alle manieren om de
    resterende kilowattuur binnen te krijgen, van goedkoop naar duur. Zie
    `schijven` en `goedkoopste`.

    Boven alles staat het plafond, dus geen enkele uitkomst kan meer vragen dan
    de zekering, de paal of de auto toestaat.
    """
    ceiling = ceiling_amps(grid, car, charger)

    if not charger.connected:
        # Geen spreektaal (v0.130.1). De eigenaar op 19-10-2026, bij "Er hangt geen
        # auto aan de lader": "iets teveel spreektaal".
        return Decision(False, 0, t("Er is geen auto aangesloten op de laadpaal."), rule="disconnected")

    if charger.complete:
        # Er hangt nog een kabel, maar de auto neemt niets meer af. Zonder deze
        # sport viel dat door naar de zon- of prijsregel en stond er op de kaart
        # dat dit het goedkoopste moment is om te laden, terwijl er niets
        # gebeurde. Dat ondermijnt precies het vertrouwen dat één reden per
        # besluit moet opbouwen.
        return Decision(
            False,
            0,
            klaar_zin(car),
            rule="complete",
            hold_minutes=MIN_HOLD_MINUTES,
        )

    # Wat de accustand zegt telt net zo goed als wat de paal zegt. Een auto die
    # op zijn doel staat hoeft niets meer, en zonder deze sport viel dat door
    # naar de prijsregel: die pakt bij "niets nodig" alle uren als goedkoop en
    # zet dus vol vermogen op een auto die niets meer aanneemt. Met een doel
    # onder de 100 is dit de sport die als eerste vuurt: de accustand is er
    # eerder dan het "completed" van de paal, en dan stopt de coach uit zichzelf
    # in plaats van het achteraf te merken.
    #
    # Ook een rest onder de kleinste schijf (`SCHIJF_MINIMUM`, tien wattuur) is
    # klaar (v0.99.0). Daar kiest `goedkoopste` niets meer uit, en dan stond er in
    # de eerste woning op 24-09-2026 om 02:48 een minuut "het is nu niet het
    # goedkoopste moment" met 6 A vastgehouden, voor een auto die op zijn doel stond.
    rest = energy_needed_kwh(car)
    if rest is not None and rest <= SCHIJF_MINIMUM:
        return Decision(
            False,
            0,
            klaar_zin(car, volgens_accu=True),
            rule="complete",
            hold_minutes=MIN_HOLD_MINUTES,
        )

    if charger.paused_by_user:
        # Een pauze is een opdracht en geen advies, dus die blijft staan. Maar
        # als hij de klaar-tijd gaat kosten, hoort dat er wel bij te staan: hij
        # is de enige die de auto morgen leeg kan laten staan zonder dat er iets
        # kapot is.
        eind = window.deadline if window.enabled else None
        tempo = charging_pace(now, charger, ceiling)
        uren = hours_needed(car, tempo)
        if uren is None:
            uren = hours_needed(car, tempo, assume_empty=True)
        krap = bool(
            eind
            and uren is not None
            and echte_duur(now, eind).total_seconds() / 3600 - uren <= _slack_hours(eind)
        )
        return Decision(
            False,
            0,
            t("Je hebt het laden zelf gepauzeerd.")
            + (
                " " + t(
                    "Zo haalt de auto {klok} niet meer: hervat het laden of verzet je klaar-tijd.",
                    klok=_clock(eind),
                )
                if krap
                else ""
            ),
            plan=t("Blijft stilstaan tot je het hervat of de kabel eruit gaat."),
            rule="user-hold",
            deadline_risk=krap,
        )

    if ceiling < MIN_AMPS:
        # Ook een auto die al laadt gaat uit als de marge op is (v0.192.0). Tot dan hield de coach
        # hem op de laagste stand zolang dat zonder de marge nog paste (`nood_ruimte`, de regel
        # `tight`), omdat de Ford in de klantwoning na 0 A op 30-08-2026 niet meer opkwam. De
        # eigenaar op 02-11-2026: "Auto gewoon stop zetten. veiligheid voorop". Komt hij daarna
        # niet zelf terug, dan start de coach de paal opnieuw (`_niet_vol` in coach.py).
        return Decision(
            False,
            0,
            t(
                "{wie} is te zwaar belast om te laden. Zodra er ruimte is, gaat hij verder.",
                wie=_aansluiting(grid, car, charger),
            ),
            rule="no-room",
        )

    if charger.boost:
        # Boven de prijs en boven het schema, want de bewoner weet iets wat de
        # coach niet weet: dat hij zo weg moet. Wel onder de zekering, want die
        # weet iets wat de bewoner niet weet.
        waarom_minder = plafond_zin(grid, car, charger, ceiling)
        return Decision(
            True,
            ceiling,
            (
                t("Snelladen staat aan, dus hij laadt op {amps} A.", amps=ceiling) + " " + waarom_minder
                if waarom_minder
                else t("Snelladen staat aan, dus hij laadt op {amps} A, ongeacht de prijs.", amps=ceiling)
            ),
            plan=t("Blijft op vol vermogen tot je het uitzet of de kabel eruit gaat."),
            rule="boost",
        )

    if car.guest:
        return Decision(
            True,
            ceiling,
            t("Er is een gastauto aangesloten op de laadpaal, die laadt meteen."),
            plan=t("Laadt door tot de kabel eruit gaat."),
            rule="guest",
        )

    # Zonder planning bepaalt de modus hoe er geladen wordt (v0.87.0). Een
    # planning wint: staat het schema aan, dan rekent hij hieronder zoals
    # altijd naar de klaar-tijd. "Goedkoopst" valt ook door naar die som.
    # Met Zonder accustand, in de goedkope uren telt het schema niet, ook niet als het nog aan
    # staat; het paneel laat het dan weg (v0.186.0). Dan beslist de modus.
    if (not window.enabled or charger.goedkoop_blok) and charger.modus in MODI_ZONDER_SOM:
        return _modus_zonder_planning(now, prices, grid, car, charger, ceiling)

    start = window.opens if window.enabled else None
    end = window.deadline if window.enabled else None
    # Alles wat vooruit plant mikt een uur vóór de klaar-tijd. De regels die
    # over de klaar-tijd zelf gaan rekenen hieronder met `end`.
    einde_plan = plan_end(end)

    if window.enabled and start and now < start:
        return Decision(
            False,
            0,
            t("Laden mag vanaf {klok}.", klok=_clock(start)),
            plan=t("Begint na {klok}, op het goedkoopste moment dat past.", klok=_clock(start)),
            rule="too-early",
            hold_minutes=_hold_until(now, start),
        )

    # De bewoner heeft gezegd: op deze tijd begint hij, wat het ook kost. Dat is
    # een afspraak en geen som, dus die staat boven de vergelijking en niet erin.
    # Onder de zekering en onder een eigen pauze, want die gaan nog steeds voor.
    if (
        window.enabled
        and window.start_by is not None
        and now >= window.start_by
        and (window.deadline is None or now < window.deadline)
    ):
        return Decision(
            True,
            ceiling,
            t(
                "Je hebt ingesteld dat hij uiterlijk om {klok} begint, dus hij laadt nu.",
                klok=_clock(window.start_by),
            ),
            plan=t("Laadt door tot de auto vol is."),
            rule="start-by",
        )

    # Zonder accustand, in de goedkope uren (v0.185.0). Hierboven staat wat de bewoner zelf
    # kiest en wat de aansluiting beschermt; hieronder de klaar-tijd en de som, en die tellen
    # met deze instelling niet. Dat is de keuze van de klant.
    if charger.goedkoop_blok:
        return _goedkoop_blok(now, prices, grid, car, tariff, ceiling)

    # --- the deadline outranks everything ---------------------------------
    # Reckoned with what the charger really manages, not with what it is about
    # to be asked for. Being held back by a load balancer makes charging take
    # longer, and the only sound answer to that is to begin sooner.
    #
    # Weet niemand hoe vol de auto is, dan wordt er gerekend alsof hij leeg is.
    # Dat verandert niets aan de volgorde van de ladder en het is geen reden om
    # eerder te gaan laden; het levert alleen een uiterste startmoment op, zodat
    # een vergeten accustand nooit een lege auto oplevert. Elke sport die
    # hieronder staat weet dat het een aanname is en zegt dat ook.
    # Het tempo waarmee de klaar-tijdsom rekent is wat paal en auto kunnen,
    # niet het plafond van deze minuut: een lastbewaker die even knijpt of een
    # oven die even aanstaat zegt niets over de uren die nog komen. Wat de paal
    # werkelijk trekt telt wel mee, zie `charging_pace`.
    structureel = structural_ceiling(car, charger)
    pace = charging_pace(now, charger, structureel)
    needed = hours_needed(car, pace)
    soc_unknown = needed is None
    if soc_unknown:
        needed = hours_needed(car, pace, assume_empty=True)

    # De klaar-tijd is verstreken en de auto is niet vol. Dan is er niets meer te
    # plannen: de afspraak is al gebroken en het enige dat nog telt is dat hij vol
    # raakt. De eigenaar op 18-08-2026: "de auto moet wel vol zitten, dat wint altijd. De
    # coach plant alleen in om geld te besparen."
    #
    # Dit staat bewust onder de pauze, snelladen en de zekering: een opdracht van
    # de bewoner en de veiligheid van de aansluiting gaan hier nog steeds voor.
    if overdue:
        return Decision(
            True,
            ceiling,
            t("De klaar-tijd is voorbij en de auto is nog niet vol, dus hij laadt door."),
            plan=t("Blijft op vol vermogen tot de auto vol is."),
            rule="overdue",
        )

    # `must_finish` betekent: deze sessie is al eerder tegen de klaar-tijd
    # aangelopen en blijft daarom op vol vermogen. Zonder dat sloeg hij elke
    # minuut om, en dat is geen theorie: op 18-08-2026 wisselde hij twintig
    # minuten lang om de minuut tussen 14 en 6 A.
    #
    # De oorzaak is een kringetje. Op vol vermogen meet de coach een snel tempo,
    # dus lijkt er tijd zat en valt hij terug op de zonregel; op 6 A meet hij een
    # traag tempo, dus lijkt de klaar-tijd in gevaar en gaat hij weer vol. Beide
    # metingen kloppen, en juist daarom is het antwoord niet nog een som maar een
    # besluit dat blijft staan: wie op het laatste moment begonnen is, kan niet
    # halverwege gas terugnemen zonder alsnog te laat te zijn.
    if window.enabled and end and needed is not None:
        # In echte uren: op de dag van de zomertijd heeft de nacht er een minder.
        slack = echte_duur(now, end).total_seconds() / 3600 - needed
        # Vasthouden zolang het krap is, en loslaten zodra het ruim is. De twee
        # grenzen verschillen (`DEADLINE_RELEASE_HOURS`), anders wisselt hij om
        # de minuut; ze zijn er allebei, anders blijft een sessie op vol
        # vermogen staan omdat hij dat een keer was.
        if slack <= _slack_hours(end) or (
            must_finish and slack <= _slack_hours(end) + DEADLINE_RELEASE_HOURS
        ):
            return Decision(
                True,
                ceiling,
                (
                    t(
                        "Je hebt niet doorgegeven hoe vol de auto is, dus hij gaat uit "
                        "van een lege accu en laadt nu door om {wanneer} te halen.",
                        wanneer=_wanneer(end, now),
                    )
                    if soc_unknown
                    else t("Nu doorladen, anders is de auto om {wanneer} niet vol.", wanneer=_wanneer(end, now))
                ) + (" " + gemeten if (gemeten := measured_ceiling_note(car, charger)) else ""),
                plan=t("Laadt op vol vermogen tot de auto klaar is."),
                rule="deadline",
                needs_soc=soc_unknown,
            )

    # --- alle manieren tegen elkaar ---------------------------------------
    #
    # Hieronder stond een ladder: eerst de zon, dan wachten-op-zon, dan de
    # avondregel, dan het goedkope uur, dan wachten-op-prijs. Elke sport gaf
    # voor zich een verdedigbaar antwoord en ze zijn stuk voor stuk uit een
    # echte waarneming ontstaan. Maar ze vergeleken niets met elkaar: welke
    # sport won hing af van de volgorde en niet van wat het goedkoopst was.
    #
    # Op 30-08-2026 om 13:06 kwam dat eruit. De zonsport stond boven de
    # prijssport, dus 0,7 kW zon nam een uur over dat de prijssport net op vol
    # vermogen had gezet: 6 A waar 16 A hoorde. De eigenaar daarop: "het eindoel is
    # altijd lage kosten, dus alle scenario's moeten vergeleken worden met
    # elkaar."
    #
    # Dat is wat hier gebeurt. Zie `schijven` voor de opzet en `goedkoopste`
    # voor waarom van goedkoop naar duur vullen niet alleen redelijk maar
    # aantoonbaar optimaal is.
    nodig_kwh = energy_needed_kwh(car)

    # Zon die er nú is gaat er altijd in, ook als niemand weet hoe vol de auto
    # is. Dat was al zo en het blijft zo: gratis stroom benutten kan niet
    # verkeerd zijn, en de sport hieronder wacht juist omdat er ingekocht zou
    # worden. Zie `no-soc`.
    amps_zon = max(MIN_AMPS, min(ceiling, int(amps_for(grid.surplus_w, car.phases))))
    genoeg_zon = grid.surplus_w >= watts_for(MIN_AMPS, car.phases) * SURPLUS_SLACK

    if nodig_kwh is None:
        if genoeg_zon:
            hoeveel = getal(grid.surplus_w / 1000, 1)
            return Decision(
                True,
                amps_zon,
                t("Er is {hoeveel} kW zon over, dus die gaat nu in de auto.", hoeveel=hoeveel),
                plan=t("Loopt mee met wat de zon geeft."),
                rule="surplus",
                needs_soc=soc_unknown,
            )

        # --- niemand weet hoe vol de auto is -------------------------------
        #
        # Vanaf hier zou er stroom uit het net gekocht worden, en dat mag niet
        # op een aanname. Wachten kan alleen als er een klaar-tijd is om op
        # terug te vallen; die is er, want de klaar-tijdsport hierboven rekent
        # met een lege accu uit wanneer hij uiterlijk moet beginnen.
        if soc_unknown and needed is not None and window.enabled and end:
            return Decision(
                False,
                0,
                t(
                    "Hij weet niet hoe vol de auto is, dus hij wacht met laden uit het "
                    "net. Geef je accustand door, dan kiest hij het gunstigste moment."
                ),
                plan=t(
                    "Begint hoe dan ook op tijd voor {wanneer}, uitgaand van een lege accu.",
                    wanneer=_wanneer(end, now),
                ),
                rule="no-soc",
                hold_minutes=_hold_until_start(now, end, needed),
                needs_soc=True,
            )

        # Geen accustand, geen capaciteit en geen klaar-tijd: dan is er niets om
        # mee te rekenen en is stilstaan erger dan duur laden.
        return Decision(
            True,
            ceiling,
            t("Hij weet niet hoeveel er nog in moet, dus hij laadt gewoon binnen je tijden."),
            plan=t("Laadt tot de auto zelf stopt."),
            rule="fixed-tariff",
            needs_soc=soc_unknown,
        )

    # Reiken de bekende prijzen niet tot het einde van het plan, dan komt er tot
    # ze er zijn alleen zon in. De eigenaar op 04-09-2026, over een zondag die in het
    # schema uitgevinkt is en een klaar-tijd op maandag 06:00: "dan moet hij
    # echt puur op zonne-energie laden totdat de prijzen ook bekend zijn." Geen
    # geschatte prijzen dus; die stonden hier een middag lang en zijn er weer
    # uit. De prijzen van morgen komen rond 13:00, en vanaf dat moment plant
    # hij de nacht gewoon. De klaar-tijdregel hierboven en `capaciteit_kwh`
    # blijven het vangnet.
    #
    # "Zon" is hier elk uur waarin het dak iets geeft, ook als dat te weinig is
    # om zonder net op te laden: de bijmenging tot de ondergrens hoort erbij,
    # tegen de bekende prijs van dat uur. Zie de vloer in `schijven`.
    horizon = max((rij["end"] for rij in prices), default=None)
    alleen_zon = bool(prices) and einde_plan is not None and horizon < einde_plan
    alle = schijven(
        now, prices, grid, car, ceiling, start, einde_plan, tariff, forecast,
        ceiling_later=structureel, alleen_zon=alleen_zon,
    )
    if not alle and alleen_zon:
        return Decision(
            False,
            0,
            t(
                "{begin}, dus tot die binnenkomen laadt hij alleen op je eigen zon en op uren "
                "die goedkoper zijn dan het gemiddelde van wat hij al kent, en die zijn "
                "er nu niet.",
                begin=_prijzen_onbekend(window, end, now),
            ),
            plan=_prijzen_komen(end, now),
            rule="wait-for-prices",
            hold_minutes=_hold_until_start(now, end, needed),
        )
    if not alle:
        # Geen prijzen en geen vast bedrag: dan weet de coach niet wat stroom
        # kost. Dat is geen vast contract maar een gat, en het hoort niet
        # stilletjes te lijken op een gewone beslissing.
        #
        # Is er een klaar-tijd en tijd genoeg, dan wacht hij, net als bij een
        # onbekende accustand: kopen zonder te weten wat het kost is precies
        # wat een dynamisch contract niet wil. Een prijssensor die bij het
        # inpluggen even niets zegt zette de auto anders meteen op vol vermogen,
        # en dat is wat de eigenaar zag: "wanneer ik de auto inplugde ging hij gelijk
        # laden." Sinds 04-09-2026.
        if window.enabled and end and needed is not None:
            slack = echte_duur(now, end).total_seconds() / 3600 - needed
            if slack > _slack_hours(end):
                return Decision(
                    False,
                    0,
                    t(
                        "Er komen geen prijzen binnen, dus hij wacht met laden uit het "
                        "net. Controleer de prijssensor bij Installatie."
                    ),
                    plan=t("Begint hoe dan ook op tijd voor {wanneer}.", wanneer=_wanneer(end, now)),
                    rule="no-prices",
                    hold_minutes=_hold_until_start(now, end, needed),
                )
        return Decision(
            True,
            ceiling,
            t(
                "Er komen geen prijzen binnen, dus hij laadt gewoon binnen je tijden. "
                "Controleer de prijssensor bij Installatie."
            ),
            plan=t("Laadt door tot de auto vol is."),
            rule="fixed-tariff",
        )

    # Past het niet meer in wat er nog aan uren over is, dan is er niets te
    # kiezen. Dit is dezelfde vraag als de klaar-tijdregel hierboven, maar dan
    # met wat het plan wél weet: dat de avondpiek dicht is en dat het plan een
    # uur vóór de klaar-tijd af moet zijn. Zonder deze regel rekende hij bij een
    # kabel om 17:00 alsof hij tot 23:00 vol vermogen had en wachtte hij tot
    # het te laat was.
    if end is not None and capaciteit_kwh(
        now, start, einde_plan, grid, car, structureel, forecast, vast=not prices
    ) < nodig_kwh:
        return Decision(
            True,
            ceiling,
            t(
                "Wat er nog in moet past niet meer in de uren die overblijven, dus hij "
                "laadt nu door om {wanneer} te halen.",
                wanneer=_wanneer(end, now),
            ),
            plan=t("Laadt op vol vermogen tot de auto klaar is."),
            rule="deadline",
        )

    gekozen = goedkoopste(alle, nodig_kwh)
    nu_net = next(
        (s for s, _ in gekozen if not s.solar and s.start <= now < s.end), None
    )
    nu_zon = next((s for s, _ in gekozen if s.solar and s.start <= now < s.end), None)
    nu_vloer = nu_zon is not None and nu_zon.kind == "vloer"
    uren = _uren_van(gekozen)
    # De zin noemt de uren van de tijdlijn (v0.117.1). Bij gelijke prijzen laadt
    # de coach rustig (`easy-pace`) en spreidt de tijdlijn (`_rustig_spreiden`),
    # maar de zin nam de knapzak op vol vermogen. De eigenaar op 14-10-2026: "Van
    # plan te laden tussen 20:00 en 22:00" boven een tijdlijn die tot 22:57 op
    # 6 A laadde. Alleen de zin: wanneer hij begint blijft uit `uren` komen.
    gespreid = (
        _rustig_spreiden(alle, nodig_kwh, car, ceiling, now, einde_plan)
        if vlakke_prijzen(alle) and nodig_kwh is not None
        else None
    )
    plan_zin = _describe(_uren_gespreid(gespreid, alle) if gespreid else uren)

    if nu_net is not None:
        # Dit uur zit met zijn netschijf in het plan, dus er is geen goedkopere
        # manier om deze kilowattuur binnen te krijgen.
        #
        # Hoe hard hangt af van of er iets te winnen is met haasten. Kosten alle
        # uren hetzelfde, dan levert vol vermogen geen cent op en is het
        # rustigste tempo dat de klaar-tijd nog haalt beter voor de aansluiting.
        # De eigenaar op 20-08-2026, over de avond: "dan belast je het ook niet zo
        # veel." Verschillen de uren wel, dan is elk uur dat je in een goedkoop
        # blok wegneemt er een die je duurder terugkrijgt, en gaat hij vol.
        netschijven = [schijf for schijf in alle if not schijf.solar]
        vlak = vlakke_prijzen(alle)
        amps = ceiling
        if vlak:
            # Dezelfde som die de tijdlijn gebruikt, zodat wat er op de kaart
            # staat is wat de paal doet. Stond hier tot v0.72.0 los, en toen
            # zei de kaart 14 A boven een paal die op 6 A liep.
            rustig = rustig_tempo(netschijven, nodig_kwh, car, ceiling)
            if rustig is not None:
                amps = rustig
                # En niet elke minuut een ampère op en neer. De auto volgt de
                # limiet met een minuut vertraging, en een tempo dat elke ronde
                # opnieuw uit de meting komt, jaagt daar achteraan: 14, 15, 14,
                # 15, drieëndertig opdrachten in één uur naar de paal. Gezien in
                # het virtuele huis met de klantwoning zijn cijfers op 04-09-2026.
                # Scheelt het nieuwe tempo één ampère met wat er al staat, dan
                # blijft staan wat er staat; naar boven afronden vangt de rest.
                # Twee ampère speling, want de slingering is er een van twee:
                # op 14 A loopt hij achter en zegt de som 16, op 16 A loopt hij
                # voor en zegt de som 14. Het tempo dat werkelijk klopt zit
                # ertussen, en dat haalt de afronding naar boven eruit.
                huidig = int(charger.limit_amps or 0)
                if (
                    charger.charging
                    and abs(amps - huidig) <= 2
                    and MIN_AMPS <= huidig <= ceiling
                ):
                    amps = huidig

        # Nooit langzamer dan het dak op dit moment geeft. Rustig aan doen is
        # goed voor de aansluiting, maar niet ten koste van zon die anders het
        # net op gaat: die is nu gratis en straks weg.
        if nu_zon is not None:
            amps = max(amps, amps_zon)

        if vlak and amps < ceiling:
            return Decision(
                True,
                amps,
                t(
                    "Elk uur kost hetzelfde, dus haasten levert niets op. Hij laadt "
                    "rustig door en is op tijd klaar; zo belast hij je aansluiting "
                    "het minst."
                ),
                plan=plan_zin,
                # Een eigen naam, want dit is niet "dit uur is goedkoop" maar
                # "alle uren zijn even duur". Op het scherm leest dat als een
                # coach die bewust rustig aan doet in plaats van een die niet
                # doorheeft dat hij harder kan.
                rule="easy-pace",
            )

        return Decision(
            True,
            amps,
            t(
                "Dit uur kost {prijs} per kWh en dat is een van de "
                "goedkoopste manieren om de {kwh} erin te krijgen.",
                prijs=_euro(nu_net.price),
                kwh=_kwh(nodig_kwh),
            ),
            plan=plan_zin,
            rule="cheap-hour",
        )

    # Een beurt die loopt wordt niet afgebroken voor een verschil dat er niet is.
    # Wordt de auto voller, dan krimpt het plan mee en kan het uur waar hij net
    # in begon eruit vallen terwijl het praktisch evenveel kost als de uren die
    # overblijven. In de klantwoning scheelde dat op 30-08-2026 drie tienden van
    # een cent per kWh, en daarvoor ging de paal uit en straks weer aan. Een auto
    # stopt niet graag steeds; zie ook `MIN_RUN_MINUTES` en `_keep_alive`.
    if nu_net is None and charger.charging:
        netprijzen = [s.price for s, _ in gekozen if not s.solar]
        hier = next((s for s in alle if s.start <= now < s.end and not s.solar), None)
        if netprijzen and hier is not None and hier.price <= max(netprijzen) + STOP_MARGIN:
            return Decision(
                True,
                ceiling,
                t(
                    "Dit uur kost {prijs} per kWh en dat scheelt niets met "
                    "de uren die hij gepland had, dus hij laadt door in plaats van te "
                    "stoppen en zo weer te beginnen.",
                    prijs=_euro(hier.price),
                ),
                plan=plan_zin,
                rule="cheap-hour+near",
            )

        # En hij stopt ook niet als de uren die overblijven maar nét genoeg
        # zijn. Een plan zonder reserve is een plan dat bij de eerste oven
        # omvalt: om 00:12 stopte hij voor een uur dat 0,6 cent goedkoper was,
        # om 01:00 zette de klaar-tijdregel hem weer aan, en toen om 02:00 de
        # oven aanging was de speling op en was hij om 05:18 vol in plaats van
        # om 05:00. Blijft er na dit uur minder dan een uur laden over aan
        # ruimte, dan laadt hij door. Gezien in het virtuele huis, 04-09-2026.
        if hier is not None and end is not None:
            later = sum(s.kwh for s in alle if s.start >= hier.end or s.solar)
            uur_kwh = watts_for(structureel, car.phases) / 1000.0
            if later - nodig_kwh < uur_kwh:
                return Decision(
                    True,
                    ceiling,
                    t(
                        "Dit uur kost {prijs} per kWh, iets meer dan de uren "
                        "die hij gepland had, maar stoppen laat te weinig speling over "
                        "voor {wanneer}. Dus hij laadt door.",
                        prijs=_euro(hier.price),
                        wanneer=_wanneer(end, now),
                    ),
                    plan=plan_zin,
                    rule="cheap-hour+reserve",
                )

    # Een lopende beurt op zon stopt evenmin voor een verschil dat er niet is.
    # Het uur waar hij in zit is dan net iets duurder dan het volgende zonuur,
    # bijvoorbeeld omdat de ochtend nog weinig geeft; dat is geen reden om de
    # auto uit te zetten en over een uur weer te wekken.
    if nu_zon is None and charger.charging:
        hier_zon = next((s for s in alle if s.solar and s.start <= now < s.end), None)
        duurste = max((s.price for s, _ in gekozen), default=None)
        if hier_zon is not None and duurste is not None and hier_zon.price <= duurste + STOP_MARGIN:
            hoeveel = getal(grid.surplus_w / 1000, 1)
            return Decision(
                True,
                MIN_AMPS if hier_zon.kind == "vloer" else amps_zon,
                t(
                    "Er is {hoeveel} kW zon over, en dit uur scheelt bijna niets met de "
                    "uren die hij gepland had, dus hij laadt door in plaats van te stoppen "
                    "en zo weer te beginnen.",
                    hoeveel=hoeveel,
                ),
                plan=plan_zin,
                rule="surplus+near",
            )

    if nu_zon is not None:
        # De zon van dit uur is goedkoop genoeg. Geeft het dak genoeg om er zelf
        # op te laden, dan loopt hij daarmee mee; geeft het minder, dan is de
        # ondergrens van de paal het antwoord en zit het bijkopen al in de prijs
        # waarop dit uur gekozen is.
        hoeveel = getal(grid.surplus_w / 1000, 1)
        # "Er is 0,0 kW zon over. ... goedkoper" zei de kaart bij de eigenaar op
        # 11-10-2026 om 16:06 en 17:09. Is het overschot te klein om in een
        # tiende kW te noemen, dan noemt hij het niet.
        zon_zin = t("Er is {hoeveel} kW zon over.", hoeveel=hoeveel) + " " if hoeveel != getal(0.0, 1) else ""
        return Decision(
            True,
            MIN_AMPS if nu_vloer else amps_zon,
            (
                zon_zin + t("Met de ondergrens van je paal erbij is dit uur goedkoper dan wachten op het net.")
                if nu_vloer
                else t(
                    "Er is {hoeveel} kW zon over en die is goedkoper dan het net. "
                    "De rest haalt hij op een uur dat minder kost.",
                    hoeveel=hoeveel,
                )
            ),
            plan=plan_zin,
            rule="surplus",
        )

    # Waarom hij wacht hangt af van wat er straks goedkoper is, en dat verschil
    # hoort op de kaart te staan. "Niet het goedkoopste moment" is bij een vast
    # tarief onzin: daar kost elk uur hetzelfde en wacht hij op de avond of op
    # de zon.
    begint = uren[0]["start"] if uren else None
    eerste = gekozen[0][0] if gekozen else None
    if alleen_zon:
        if begint is None:
            straks = ""
        elif eerste is not None and eerste.solar:
            straks = " " + t("De volgende zon verwacht hij om {klok}.", klok=_clock(begint))
        else:
            straks = " " + t("Het eerstvolgende goedkope uur is {klok}.", klok=_clock(begint))
        reden = t(
            "{begin}, dus tot die binnenkomen laadt hij alleen op je eigen zon en op uren "
            "die goedkoper zijn dan het gemiddelde van wat hij al kent.",
            begin=_prijzen_onbekend(window, end, now),
        ) + straks
        regel = "wait-for-prices"
    elif begint is None:
        reden, regel = t("Het is nu niet het goedkoopste moment om te laden."), "wait-for-price"
    elif eerste is not None and eerste.solar:
        reden = t(
            "Hij wacht op je eigen zon van {klok}; die is goedkoper dan "
            "wat het net op dit moment kost.",
            klok=_clock(begint),
        )
        regel = "wait-for-sun"
    elif not prices:
        reden = t(
            "Hij wacht tot {klok}. Elk uur kost hetzelfde, en dan zijn "
            "de pieken van koken en wassen voorbij en belast het laden je "
            "aansluiting het minst.",
            klok=_clock(begint),
        )
        regel = "wait-for-sun"
    else:
        reden = t("Stroom is straks goedkoper dan nu, dus hij wacht tot {klok}.", klok=_clock(begint))
        regel = "wait-for-price"

    # Wacht hij op zon, dan hoort erbij te staan of hij de voorspelling nog
    # gelooft. De eigenaar op 17-09-2026 zag hem "ik laad om 16:00" zeggen en daarna
    # "ik laad om 17:00", zonder een woord over waarom.
    if regel == "wait-for-sun" and (zonnote := solar_measured_note(forecast)):
        reden += " " + zonnote

    return Decision(
        False,
        0,
        reden,
        plan=plan_zin,
        rule=regel,
        # Tot het eerste uur dat hij van plan is te gebruiken. Verloopt de pauze
        # doordat de coach wegvalt, dan laadt de auto vanaf dat moment gewoon
        # door, en dat is precies het goede antwoord: duurder, maar wel vol.
        hold_minutes=_hold_until(now, begint),
        # En wanneer dat is, voor `_keep_alive` (v0.99.0).
        starts_at=begint.isoformat() if begint is not None else None,
    )

# Hoeveel beter het volgende uur moet zijn voordat wachten de moeite is. Onder
# deze verhouding is het verschil kleiner dan de onzekerheid van de verwachting
# zelf, en dan is een uur stilstaan puur verlies.
FORECAST_BETTER = 1.4


def _zon_dekt_vandaag(
    surplus_w: float,
    trekt_w: float,
    sun: Sun,
    car: Car,
    koop: float | None,
    terug: float | None,
    now: datetime,
    end: datetime | None,
    needed: float | None,
) -> bool:
    """Of de zon van vandaag alles nog dekt, zodat bijkopen nu zonde is.

    `_beter_straks` hierboven kijkt één uur vooruit en eist dat dat ene uur de
    laadstroom bijna helemaal dekt. Dat is te kort door de bocht voor een auto
    die er de hele dag over mag doen: om negen uur is een halve kilowatt zon
    genoeg om de coach te laten beginnen, waarna hij er drie kilowatt uit het net
    bij koopt terwijl diezelfde kilowatturen om één uur gratis van het dak waren
    gekomen. De eigenaar op 25-08-2026: "zo goedkoop mogelijk".

    De som is die van de klant zelf. Komt er vandaag nog meer zon dan er in de
    auto moet, dan is elke kWh die hij nu bijkoopt een kWh die hij straks voor
    niets had gehad. Dan is wachten het goedkoopst. Blijft de zon achter bij wat
    er nog in moet, dan is het omgekeerde waar: dan is elke kWh die nu niet
    gebruikt wordt teruggeleverd voor een fractie van wat hij kost, en dan hoort
    hij te pakken wat er is, ook met bijkopen.

    Vier redenen om het niet te doen, en ze zijn er allemaal een van "dan valt er
    niets te winnen":

    Er wordt niet noemenswaardig bijgekocht. Dekt de zon het laden zo goed als
    helemaal, dan valt er niets te winnen. `SURPLUS_SLACK` is dezelfde marge
    waarmee hierboven bepaald wordt of het overschot genoeg is om op te laden:
    een lopende sessie stilzetten omdat er twintig watt bijgekocht wordt, kost
    meer dan het opbrengt.

    Eigen zon is niet meer waard dan teruglevering. Bij saldering krijg je voor
    een teruggeleverde kWh net zoveel als een gekochte kost, en dan maakt het
    niet uit of hij hem nu gebruikt of straks. `PRICE_MARGIN` is dezelfde
    ondergrens die de prijsvergelijking hierboven gebruikt.

    Er is geen klaar-tijd. Wachten mag alleen als er iets is om op terug te
    vallen; zonder afgesproken moment is er geen regel die hem alsnog aanzet.

    Er is geen verwachting, of de tijd is te krap. Zonder verwachting is er niets
    om op te wachten, en `_zon_verwacht` is dezelfde meetlat als bij het vaste
    contract: geen tweede definitie van "genoeg zon".
    """
    if surplus_w >= trekt_w * SURPLUS_SLACK:
        return False

    if koop is None or terug is None or koop - terug <= PRICE_MARGIN:
        return False

    if end is None or needed is None or not _zon_verwacht(sun, car):
        return False

    over = echte_duur(now, end).total_seconds() / 3600
    return over >= needed + _slack_hours(end)


def _beter_straks(
    surplus_w: float,
    trekt_w: float,
    sun: Sun,
    now: datetime,
    end: datetime | None,
    needed: float | None,
) -> bool:
    """Of wachten op de zon van het volgende uur beter is dan nu bijkopen.

    Drie voorwaarden, en ze moeten alle drie kloppen.

    Er moet nu écht bijgekocht worden. Dekt de zon het al, dan valt er niets te
    winnen door te wachten; dan is laden nu al zo goedkoop als het wordt.

    Het volgende uur moet duidelijk beter zijn, niet een beetje. Een verwachting
    is geen meting, en een uur stilstaan voor tien procent meer zon is een uur
    stilstaan voor niets.

    En er moet tijd zijn. Een uur wachten mag de klaar-tijd niet in gevaar
    brengen, dus na dat uur moet er nog ruim genoeg over zijn om vol te laden.
    """
    if sun.next_w is None or surplus_w >= trekt_w:
        return False

    beter = sun.next_w >= max(surplus_w, sun.now_w or 0.0) * FORECAST_BETTER
    if not beter or sun.next_w < trekt_w * SURPLUS_SLACK:
        return False

    if end is not None and needed is not None:
        over = echte_duur(now, end).total_seconds() / 3600 - 1.0
        if over < needed + _slack_hours(end):
            return False

    return True


# De uitkomsten waarbij een lopende sessie wél meteen mag stoppen. Drie ervan
# omdat er niets te beschermen valt, en één omdat wachten daar gevaarlijk is:
# een aansluiting die vol zit, zit vol.
# Regels waar een lopende beurt niet tegenin wordt vastgehouden. De laatste
# twee zijn de zesde eis, nooit blind laden: valt de prijssensor of de
# accustand weg, dan is elke minuut doorladen een minuut zonder te weten wat
# het kost of of het nog past. Met tien ronden uitstel was dat te veel.
# De modi die geen som over de prijzen maken maar het nu volgen. Zie
# `Charger.modus`.
MODI_ZONDER_SOM = frozenset({"zon", "continu"})


# --- Voorrang bij zonoverschot (v0.92.0) --------------------------------------
#
# De bewoner van de eerste woning op 23-09-2026, naar evcc: "bepalen prioriteit
# auto of accu; wie moet als eerste vol zijn, of tot hoeveel procent. Bijvoorbeeld
# eerst moet de accu 40% vol zijn, daarna mag het zonoverschot naar de auto. Niet
# automatisch de auto voorrang geven op alles dus." Met een tabelletje:
#
#     1. accu tot 50%   2. auto tot 60%   3. boiler   4. ...
#
# De eigenaar: "helemaal juist." Een regel is een apparaat met een grens in procent
# (de accustand van de auto of van de batterij), of zonder grens: tot vol. Een
# boiler heeft altijd geen grens, want de coach kent zijn temperatuur niet.

# Welke soorten apparaten in de voorrang staan, in de volgorde van de standaard:
# de auto laadt op zon zonder verlies, de boiler ook, en de batterij verliest
# een kwart, dus die krijgt wat er daarna over is. Zo deed de coach het tot v0.92.0.
ZON_SOORTEN = ("laadpaal", "boiler", "thuisbatterij")


def zon_regels(opgeslagen: list[dict] | None, apparaten: list[dict]) -> list[dict]:
    """De voorrang zoals hij geldt: wat er is opgeslagen, aangevuld tot alles erin staat.

    Alleen apparaten die de coach mag sturen en die zon kunnen opnemen. Een
    regel voor een apparaat dat er niet meer is valt weg; een apparaat zonder
    regel komt achteraan zonder grens, in de volgorde van `ZON_SOORTEN`. Zo
    verschijnt een nieuw apparaat vanzelf, en is een lege lijst de standaard.
    """
    mag = {
        a.get("id"): a.get("type")
        for a in apparaten
        if a.get("controllable") and a.get("type") in ZON_SOORTEN and a.get("id")
    }
    uit: list[dict] = []
    for rij in opgeslagen or []:
        if not isinstance(rij, dict) or rij.get("device") not in mag:
            continue
        grens = rij.get("limit")
        if mag[rij["device"]] == "boiler":
            grens = None
        try:
            grens = None if grens in (None, "") else max(0.0, min(100.0, float(grens)))
        except (TypeError, ValueError):
            grens = None
        uit.append({"device": rij["device"], "limit": grens})
    gezien = {rij["device"] for rij in uit}
    for soort in ZON_SOORTEN:
        for apparaat_id, type_ in mag.items():
            if type_ == soort and apparaat_id not in gezien:
                uit.append({"device": apparaat_id, "limit": None})
    return uit


def zon_rang(regels: list[dict], stand: dict[str, float | None]) -> dict[str, int]:
    """Per apparaat zijn plek in de voorrang op dit moment: lager is eerder.

    Een apparaat staat op de eerste regel waarvan de grens nog niet gehaald
    is. "Accu tot 50%" geldt zolang de batterij onder de 50% zit, daarna zijn
    volgende regel. Een regel zonder grens is nooit gehaald: tot vol, en wat
    vol is merkt het apparaat zelf. Een onbekende stand telt als niet gehaald.
    Heeft een apparaat al zijn grenzen gehaald, dan staat het achter alles.
    """
    rang: dict[str, int] = {}
    alle = []
    for plek, rij in enumerate(regels):
        apparaat_id = rij["device"]
        if apparaat_id not in alle:
            alle.append(apparaat_id)
        if apparaat_id in rang:
            continue
        grens = rij.get("limit")
        nu = stand.get(apparaat_id)
        if grens is None or nu is None or nu < grens:
            rang[apparaat_id] = plek
    for apparaat_id in alle:
        rang.setdefault(apparaat_id, len(regels))
    return rang


# --- Voorrang bij planningen (v0.93.0) ----------------------------------------
#
# De bewoner van de eerste woning op 23-09-2026: "stel, er is geen zonoverschot.
# Dan wil ik apparaten laden op basis van dynamische tarieven. Eerst de auto
# (volgens laadplanning); dan kijk ik naar de accu volgens laadplanning; laadt de
# accu maar met 3500 W en heb ik nog ruimte op mijn aansluiting, dan kan ik ook
# mijn boiler nog vol laden." En: "het kan zijn dat de prioriteit bij planningen
# totaal anders is dan bij zonoverschot." De eigenaar koos als standaard auto,
# accu, boiler, en het keuzelijstje "wie gaat voor" op de kaart van de paal
# verviel: de volgorde staat nu alleen op Strategie.
#
# Het gaat hier om de ruimte op de aansluiting: wie hoger staat krijgt eerst wat
# er onder de zekeringen past, en wie lager staat krijgt wat er dan over is.

PLAN_SOORTEN = ("laadpaal", "thuisbatterij", "boiler")
_OUDE_VOORRANG = {"high": 0, "mid": 1, "low": 2}


def plan_regels(
    opgeslagen: list | None, apparaten: list[dict], oude_voorrang: dict[str, str] | None = None
) -> list[str]:
    """De volgorde bij planningen: een lijst van apparaat-ids, van eerst naar laatst.

    Wat er is opgeslagen, zonder wat er niet meer is of niet gestuurd wordt,
    aangevuld met de rest in de volgorde auto, accu, boiler. Palen onderling
    in de voorrang die tot v0.93.0 op de kaart stond (hoog, midden, laag), zodat
    wie die ooit instelde dezelfde volgorde houdt.
    """
    mag = [
        a for a in apparaten
        if a.get("controllable") and a.get("type") in PLAN_SOORTEN and a.get("id")
    ]
    ids = {a["id"] for a in mag}
    uit: list[str] = []
    for rij in opgeslagen or []:
        apparaat_id = rij.get("device") if isinstance(rij, dict) else rij
        if apparaat_id in ids and apparaat_id not in uit:
            uit.append(apparaat_id)
    oud = oude_voorrang or {}
    for soort in PLAN_SOORTEN:
        van_soort = [a for a in mag if a["type"] == soort and a["id"] not in uit]
        van_soort.sort(key=lambda a: _OUDE_VOORRANG.get(oud.get(a["id"], "mid"), 1))
        uit.extend(a["id"] for a in van_soort)
    return uit


def plan_rang(volgorde: list[str]) -> dict[str, int]:
    """Per apparaat zijn plek in de voorrang bij planningen: lager is eerder."""
    return {apparaat_id: plek for plek, apparaat_id in enumerate(volgorde)}


def zon_grens(regels: list[dict], rang: dict[str, int], apparaat_id: str) -> float | None:
    """De grens van de regel waar een apparaat nu op staat, of None: tot vol."""
    plek = rang.get(apparaat_id)
    if plek is None or plek >= len(regels):
        return None
    return regels[plek].get("limit")


def _modus_zonder_planning(
    now: datetime,
    prices: list[dict],
    grid: Grid,
    car: Car,
    charger: Charger,
    ceiling: int,
) -> Decision:
    """Laden zonder planning, in de modus van de bewoner: zon of continu.

    De eigenaar op 23-09-2026, naar het voorbeeld van evcc: "de modus is
    leidend (snel, continu of zon), tenzij er een planning ingesteld is. Geen
    planning, standaard terug naar zon." Hier valt niets te plannen, dus er is
    ook geen accustand nodig; een bekende accustand stopt hem wel op zijn doel,
    maar dat staat al hoger in `_decide`.

    **Zon**: alleen wat er aan overschot is, en pas vanaf een deel van de
    ondergrens van de paal (`Charger.zon_start`, standaard `SURPLUS_SLACK` net
    als de zonregel; de bewoner kiest het per paal). Wat er onder de ondergrens
    ontbreekt komt van het net. Zakt het overschot eronder
    terwijl hij laadt, dan houdt `_keep_alive` hem nog even op de ondergrens,
    want een auto stopt niet graag steeds; bij een wolk kan er dan een paar
    minuten wat van het net bijkomen.

    **Continu**: altijd op het ingestelde vermogen, en meer als de zon meer
    geeft. In de avondpiek van een vast contract komt er niets van het net bij
    (eis 4), dan is het een uur lang zon; alleen Snel gaat daaroverheen.
    """
    zon_amps = min(ceiling, int(amps_for(grid.surplus_w, car.phases)))
    vanaf_w = watts_for(MIN_AMPS, car.phases) * charger.zon_start
    genoeg_zon = grid.surplus_w >= vanaf_w
    hoeveel = _kw(grid.surplus_w) if grid.surplus_w > 0 else t("geen zon")
    drempel = _kw(vanaf_w)

    piek = piek_dicht(prices) and in_evening_peak(now)
    if charger.modus == "continu" and not piek:
        vast = max(MIN_AMPS, min(ceiling, int(charger.continu_amps or MIN_AMPS)))
        amps = max(vast, zon_amps)
        if amps > vast:
            reden = t("Continu laden op {vast} A, en de zon geeft meer, dus {amps} A.", vast=vast, amps=amps)
        elif grid.surplus_w > 0:
            reden = t("Continu laden op {vast} A, met {hoeveel} zon erin.", vast=vast, hoeveel=hoeveel)
        else:
            reden = t("Continu laden op {vast} A.", vast=vast)
        return Decision(
            True,
            amps,
            reden,
            plan=t("Laadt door tot de auto vol is of de kabel eruit gaat."),
            rule="continu",
        )

    if genoeg_zon:
        amps = max(MIN_AMPS, zon_amps)
        bij = watts_for(amps, car.phases) - grid.surplus_w
        return Decision(
            True,
            amps,
            (
                t("Er is {hoeveel} zon over, dus die gaat in de auto, met {bij} van het net erbij.", hoeveel=hoeveel, bij=_kw(bij))
                if bij >= 100
                else t("Er is {hoeveel} zon over, dus die gaat in de auto.", hoeveel=hoeveel)
            ),
            plan=(
                t("Loopt mee met wat het dak geeft; tot de ondergrens van de paal vult het net aan.")
                if bij >= 100 else t("Laadt alleen op je eigen zon en loopt mee met wat het dak geeft.")
            ),
            rule="zon-modus",
        )

    if piek and charger.modus == "continu":
        reden = t(
            "Continu laden, maar in de avondpiek komt er niets van het net bij. "
            "Er is nu {hoeveel} over, en hij begint vanaf {drempel}.",
            hoeveel=hoeveel,
            drempel=drempel,
        )
        plan = t("Gaat om {klok} weer verder.", klok=f"{EVENING_START:%H:%M}")
    else:
        reden = t(
            "Hij laadt alleen op zon, en er is nu {hoeveel} over. Hij begint vanaf {drempel}."
            if charger.zon_start >= 1.0
            else "Hij laadt op zon, en er is nu {hoeveel} over. Hij begint vanaf {drempel}.",
            hoeveel=hoeveel,
            drempel=drempel,
        )
        plan = t("Begint vanzelf zodra het dak genoeg geeft. Wil je nu laden, kies dan Snel of Continu.")
    return Decision(False, 0, reden, plan=plan, rule="zon-wacht")


# --- de fasewissel van een Alfen (v0.104.0) -------------------------------------
# Eis 3 zei tot 30-09-2026 voor elke paal: de coach wisselt nooit van fasen. De
# eigenaar die avond, over evcc: "Wat wel top zou zijn, is als je nog kunt kiezen
# voor phase-switching. De Alfen ondersteunt 't namelijk gewoon ... op die manier
# kan ik wel al op 1,4 kW zon beginnen met laden iig. Easee gaan we phase
# switching niet doen." En daarna: "alfen zegt zelf dat je fase wissel mag doen.
# Dus Easee houden we zo en alfen passen we aan."
#
# Het plan rekent met het profiel van de auto, drie fasen, want dat is wat de
# paal kan als het moet. Alleen het besluit van deze ronde kiest: op zon één fase
# zolang het dak minder geeft dan drie fasen op hun laagst, en anders drie. De
# wissel zelf staat in coach.py (`_async_fasen`): alleen stilstaand, eerst 0 A,
# net als evcc het in de eerste woning deed (30-09-2026, 01:00:29 0 A, 01:00:59
# "1 Phase").

# Hoe lang de wens voor het andere aantal fasen moet blijven staan voordat een
# lopende beurt ervoor stopt, en hoe lang er minstens tussen twee wissels zit.
# Een wissel is de auto stilzetten en opnieuw laten beginnen; een wolk is dat niet
# waard. Een paal die stilstaat wisselt meteen, want daar valt niets te onderbreken.
FASE_WACHT = timedelta(minutes=5)
FASE_RUST = timedelta(minutes=10)

# De besluiten waarbij het vermogen de zon volgt. De rest (een goedkoop uur, de
# klaar-tijd, Snel, Continu) is laden van het net, en dat gaat op drie fasen.
ZON_REGELS = frozenset({"surplus", "zon-modus"})


def op_zon(decision: Decision) -> bool:
    """Of een besluit om te laden op de zon draait, ook met wekken of doorladen erachter."""
    return decision.charge and decision.rule.split("+")[0] in ZON_REGELS


def kies_fasen(drie: Decision, een: Decision, surplus_w: float, nu_fasen: int) -> int:
    """Op hoeveel fasen deze ronde hoort te laden, of 0 als er niets te kiezen is.

    `drie` en `een` zijn hetzelfde besluit voor dezelfde auto op drie en op één
    fase; `nu_fasen` is waar de paal nu op staat. Een besluit dat een lopende
    beurt vasthoudt (`+hold`) houdt ook zijn fasen, want wisselen is stoppen.

    Op zon is de grens het laagste vermogen op drie fasen (6 A, 4,1 kW), met
    speling tegen heen en weer: van één naar drie pas als het dak dat hele
    vermogen geeft, van drie naar één zodra het onder `SURPLUS_SLACK` ervan zakt.
    """
    if drie.rule.endswith("+hold") or een.rule.endswith("+hold"):
        return nu_fasen
    drie_min = watts_for(MIN_AMPS, 3)
    if drie.charge and not op_zon(drie):
        return 3
    genoeg_een = een.rule.split("+")[0] == "zon-modus" or surplus_w >= watts_for(MIN_AMPS, 1) * SURPLUS_SLACK
    if op_zon(drie):
        grens = drie_min if nu_fasen == 1 else drie_min * SURPLUS_SLACK
        if surplus_w >= grens:
            return 3
        return 1 if op_zon(een) and genoeg_een else 3
    if op_zon(een) and genoeg_een:
        return 1
    return 0


NEVER_HOLD = frozenset(
    {"disconnected", "complete", "user-hold", "no-room", "no-prices", "no-soc", "blok-wacht"}
)


def _zon_verwacht(sun: Sun, car: Car) -> bool:
    """Of er vandaag genoeg zon aankomt om überhaupt op te wachten.

    Dit is een poortje en geen som. Zegt de verwachting dat er vandaag minder
    opgewekt wordt dan er nog in de auto moet, dan valt er niets te halen en is
    wachten alleen maar uitstel: dan kan hij net zo goed nu laden, op een moment
    dat de rest van het huis nog rustig is.

    Er wordt bewust niet geprobeerd te schatten hoeveel daarvan overblijft nadat
    het huis zijn deel heeft gehad. Dat zou een verzonnen getal zijn, en het is
    niet nodig: waar het echt om gaat, namelijk of de auto op tijd vol is, wordt
    door de klaar-tijd bewaakt en niet door deze schatting.

    **Zonder verwachting wordt er niet gewacht.** Wachten moet een reden hebben,
    en "ik weet het niet" is er geen. Wie geen zonverwachting heeft ingevuld
    houdt dus precies het gedrag dat hij gewend was. Dat scheelt bovendien een
    vervelend randgeval: 's nachts om twee uur is er niets om op te wachten, en
    dan is het beter om te laden terwijl het huis nog rustig is dan om tot het
    laatste moment te blijven staan.
    """
    if sun.remaining_kwh is None:
        return False
    nodig = energy_needed_kwh(car)
    return nodig is None or sun.remaining_kwh >= nodig


def _keep_alive(
    now: datetime,
    grid: Grid,
    car: Car,
    charger: Charger,
    decision: Decision,
    holding: int,
    piek: bool = True,
) -> Decision:
    """Een sessie die loopt niet meteen afbreken omdat de ladder omslaat.

    Twee redenen om door te laden, en ze staan naast elkaar.

    **Net begonnen.** Cars dislike being interrupted, and a few of them stop
    asking for current altogether after a handful of cycles.

    **Even geduld.** Daarna kon één meting een sessie afbreken die al een uur
    liep. Bij half bewolkt weer stopt en start hij dan om de paar minuten, en dat
    is precies het gedrag waar de minimale looptijd voor bedoeld was. Dus moet de
    ladder het een paar ronden achter elkaar volhouden voordat er echt gestopt
    wordt.

    **Op de laagste stand die kan.** Doorladen gebeurt hier niet om op te
    schieten maar om de sessie in leven te houden, en dan is het goedkoopste
    genoeg: wat het overschot draagt, met de ondergrens van de lader eronder.
    """
    if decision.rule in NEVER_HOLD:
        return decision
    if not charger.charging or charger.started_at is None:
        return decision

    net_begonnen = echte_duur(charger.started_at, now) < timedelta(minutes=MIN_RUN_MINUTES)
    # **Zo weer verder** (v0.99.0). Begint het volgende laadblok binnen
    # `DOORLADEN_BINNEN`, dan is stoppen zinloos: in de eerste woning liep het
    # vasthouden op 25-09-2026 om 01:58:57 af, een minuut voor het blok van
    # 02:00, en stond de auto die minuut stil om daarna weer gewekt te worden.
    try:
        straks = datetime.fromisoformat(decision.starts_at) if decision.starts_at else None
    except ValueError:
        straks = None
    zo_verder = straks is not None and timedelta(0) <= echte_duur(now, straks) <= DOORLADEN_BINNEN
    if not net_begonnen and holding >= STOP_ROUNDS and not zo_verder:
        return decision

    ceiling = ceiling_amps(grid, car, charger)
    if ceiling < MIN_AMPS:
        return decision

    # In de avondpiek komt er niets van het net bij, ook niet om een sessie
    # in leven te houden: met tien minuten uitstel zou dat elke avond om 17:00
    # een kilowattuur uit de piek zijn. Draagt de zon de ondergrens, dan mag
    # het wel, want die belast de aansluiting niet.
    if piek and in_evening_peak(now) and amps_for(grid.surplus_w, car.phases) < MIN_AMPS:
        return decision

    amps = max(MIN_AMPS, min(ceiling, int(amps_for(grid.surplus_w, car.phases))))
    reason = (
        t("Net begonnen met laden, dus hij houdt het nog even vol op de laagste stand.")
        if net_begonnen
        else t(
            "Om {klok} begint het volgende laaduur, dus hij laadt tot dan door op de laagste stand.",
            klok=_clock(straks),
        )
        if zo_verder
        else t("Hij laadt nog even door op de laagste stand. Een auto stopt niet graag steeds.")
    )
    return Decision(
        True,
        amps,
        reason,
        plan=decision.plan,
        rule=f"{decision.rule}+hold",
        holding=True,
    )


def _describe(hours: list[dict]) -> str:
    """The plan in one sentence, or nothing when there is nothing to say."""
    if not hours:
        return ""

    first = hours[0]["start"]
    last = hours[-1]["end"]
    total = sum(row["price"] for row in hours) / len(hours)
    return t(
        "Van plan te laden tussen {van} en {tot}, gemiddeld {prijs} per kWh.",
        van=_clock(first),
        tot=_clock(last),
        prijs=_euro(total),
    )


def should_send(previous: Decision | None, decision: Decision) -> bool:
    """Whether this decision is worth acting on at all.

    The dead band lives here rather than in the caller, so the rule that a
    charger is not re-commanded for a fraction of an amp is written down in one
    place. Starting and stopping always get through; only the size of a step is
    up for debate.
    """
    if previous is None:
        return True
    if previous.charge != decision.charge:
        return True
    if not decision.charge:
        return False
    return abs(previous.amps - decision.amps) >= STEP_AMPS


# --- Een apparaat met een programma: de vaatwasser ---------------------------
#
# De eigenaar op 06-09-2026: "omdat de bus vol zit gaan we de laadpaal even parkeren
# en nu verder met de vaatwasser sturing." Eerst alleen de vaatwasser; de
# wasmachine en de droger komen erbij als dit werkt.
#
# Een programma-apparaat is anders dan een laadpaal: hij moduleert niet maar
# start één keer en draait dan zijn programma af. De enige vraag is dus
# wanneer hij begint. Dat is dezelfde afweging als bij de paal, alle manieren
# tegen elkaar: elk startmoment tussen nu en de klaar-tijd kost iets, uit de
# prijzen per uur en uit wat er dan aan eigen zon over is, en het goedkoopste
# wint. De avondpiek blijft dicht (eis 4), de klaar-tijd is heilig (eis 2),
# en zonder bekende prijzen wordt er niets geraden (eis 6).

# Hoeveel eerder dan de klaar-tijd een programma af hoort te zijn. De duur in
# de tabel hieronder is een opgave van de fabrikant en geen meting; een half
# uur speling vangt een programma dat wat langer doorspoelt.
PROGRAMMA_SPELING = timedelta(minutes=30)

# Hoe fijn de startmomenten liggen die tegen elkaar gezet worden.
PROGRAMMA_STAP = timedelta(minutes=15)

# Hoe fijn een gemeten verbruiksprofiel is: één gemiddeld vermogen per zoveel
# minuten vanaf de start. Vijf minuten is fijn genoeg om de opwarmpiek aan het
# begin en het drogen aan het eind op het juiste uur te leggen, en grof genoeg
# om een meetstekker die eens per minuut iets zegt niet na te praten.
PROFIEL_STAP_MIN = 5


@dataclass(frozen=True)
class Programma:
    """Wat een programma meekrijgt: duur en verbruik.

    De opgaven van de fabrikant staan in `PROGRAMMAS`, dezelfde tabel als
    `DISHWASHER_PROGRAMS` in devices.js van het paneel; `test_rapport.mjs`
    legt ze naast elkaar. Sinds 06-09-2026 is dat alleen het uitgangspunt:
    de klant past de tabel per apparaat aan (`tabel_van`), en wat de coach bij
    een echte beurt meet komt eroverheen (`met_metingen`). De eigenaar: "ik wil dat
    kunnen aanpassen, wel moet hij dit als uitgangspunt hebben."
    """

    key: str
    label: str
    minutes: int
    kwh: float
    peak_w: int
    # Elk programma is te verschuiven. De eigenaar op 06-09-2026 's avonds: "het
    # hoofddoel is slim wassen, en als je het clean programma wilt doen gaat
    # dat waarschijnlijk toch handmatig." Dus geen beleid per programma meer.
    # Het gemeten verloop: gemiddeld vermogen in watt per PROFIEL_STAP_MIN
    # minuten vanaf de start. Leeg is: gelijkmatig over de duur, want meer
    # weet een opgave niet. Een vaatwasser trekt bijna alles in de eerste
    # twintig minuten (opwarmen) en bij het drogen, en met zon telt dat.
    profile: tuple[float, ...] = ()
    # Of duur en verbruik gemeten zijn bij de klant thuis, of opgaven zijn.
    measured: bool = False
    # Of het verbruik bekend is (v0.124.0). Een Miele-programma dat de coach nog
    # niet gemeten heeft kent alleen de duur, die de machine zelf geeft. De
    # eigenaar op 15-10-2026 koos: plannen op die duur, alsof het verbruik gelijk
    # over de duur valt, zonder kWh; na de eerste beurt met de meting. Dan is
    # `kwh` 1,0 als gewicht en zegt de coach geen bedrag (`programma_kosten`).
    kwh_bekend: bool = True


PROGRAMMAS: tuple[Programma, ...] = (
    Programma("eco_50", "Eco 50 °C", 225, 0.8, 2100),
    Programma("auto_2", "Auto 45 tot 65 °C", 135, 1.15, 2100),
    Programma("intensiv_70", "Intensief 70 °C", 145, 1.4, 2100),
    Programma("kurz_60", "Express 60 °C", 60, 1.05, 2200),
    Programma("night_wash", "Nacht Was", 210, 1.0, 1600),
    Programma("machine_care", "Machine Onderhoud", 120, 1.3, 2100),
    Programma("pre_rinse", "Voorspoelen", 15, 0.05, 0),
)


def _plat(raw: str) -> str:
    return "".join(ch for ch in str(raw or "").lower() if ch.isalnum())


def programma_van(raw: str | None, tabel: tuple[Programma, ...] = PROGRAMMAS) -> Programma | None:
    """Het programma achter een sensorwaarde, hoe een integratie hem ook spelt.

    Home Assistant zegt `dishcare_dishwasher_program_eco_50`, de andere
    integratie `Dishcare.Dishwasher.Program.Eco50`; zie `valueLabel` in
    devices.js. Alles wat geen letter of cijfer is gaat eruit en het stuk na
    de laatste punt telt, dan komen ze op hetzelfde uit. Een programma dat de
    klant zelf toevoegde heeft een sleutel uit zijn naam (`sleutel_van`), dus
    ook de naam zelf telt mee.
    """
    if not raw:
        return None
    heel = _plat(raw)
    staart = _plat(str(raw).split(".")[-1])
    for programma in tabel:
        sleutel = _plat(programma.key)
        if heel.endswith(sleutel) or staart == sleutel:
            return programma
    for programma in tabel:
        if heel == _plat(programma.label) or staart == _plat(programma.label):
            return programma
    return None


def sleutel_van(label: str) -> str:
    """Een sleutel voor een programma dat de klant zelf toevoegt: `Glas 40 °C` wordt `glas_40_c`."""
    woorden = "".join(ch.lower() if ch.isalnum() else " " for ch in str(label or "")).split()
    return "_".join(woorden) or "programma"


def tabel_van(
    rows: list[dict] | None, standaard: tuple[Programma, ...] = PROGRAMMAS
) -> tuple[Programma, ...]:
    """De programmatabel van één apparaat, uit de instellingen.

    Leeg of ontbrekend is de opgave van de fabrikant: de vaatwasser heeft er een
    (`PROGRAMMAS`), een wasmachine en een droger niet (v0.124.0, `standaard`
    leeg). Wat de klant invulde wordt genomen zoals het er staat: een rij
    zonder bruikbare duur of verbruik telt niet mee, want daar valt niets mee
    te plannen.
    """
    uit: list[Programma] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        try:
            minutes = int(float(row.get("minutes") or 0))
            kwh = float(row.get("kwh") or 0)
            peak_w = int(float(row.get("peak_w") or 0))
        except (TypeError, ValueError):
            continue
        label = str(row.get("label") or "").strip()
        if minutes <= 0 or kwh < 0 or not label:
            continue
        key = str(row.get("key") or "").strip() or sleutel_van(label)
        uit.append(Programma(key, label, minutes, kwh, peak_w))
    return tuple(uit) if uit else standaard


def met_metingen(
    tabel: tuple[Programma, ...], metingen: list[dict] | None, device_id: str, ook_nieuw: bool = False
) -> tuple[Programma, ...]:
    """De tabel met de metingen van dit apparaat eroverheen.

    Een meting wint van een opgave zodra hij er is: duur, verbruik en de piek
    komen dan van de meetstekker, en het profiel erbij. De naam blijft van de
    tabel.

    Met `ook_nieuw` komen gemeten programma's die niet in de tabel staan erbij,
    met de naam uit de meting (v0.124.0): een Miele noemt zijn programma's zelf,
    en heeft geen tabel vooraf.
    """
    per_key: dict[str, dict] = {}
    for row in metingen or []:
        if isinstance(row, dict) and row.get("device") == device_id and row.get("key"):
            per_key[str(row["key"])] = row
    if not per_key:
        return tabel
    uit: list[Programma] = []
    for programma in tabel:
        meting = per_key.get(programma.key)
        if meting is None:
            uit.append(programma)
            continue
        try:
            minutes = int(float(meting.get("minutes") or programma.minutes))
            kwh = float(meting.get("kwh") if meting.get("kwh") is not None else programma.kwh)
            peak_w = int(float(meting.get("peak_w") or programma.peak_w))
            profiel = tuple(float(w) for w in (meting.get("profile") or []))
        except (TypeError, ValueError):
            uit.append(programma)
            continue
        if minutes <= 0:
            uit.append(programma)
            continue
        uit.append(replace(programma, minutes=minutes, kwh=kwh, peak_w=peak_w, profile=profiel, measured=True))
    if ook_nieuw:
        bekend = {programma.key for programma in tabel}
        for key, meting in per_key.items():
            if key in bekend:
                continue
            try:
                minutes = int(float(meting.get("minutes") or 0))
                kwh = float(meting.get("kwh") or 0.0)
                peak_w = int(float(meting.get("peak_w") or 0))
                profiel = tuple(float(w) for w in (meting.get("profile") or []))
            except (TypeError, ValueError):
                continue
            if minutes <= 0:
                continue
            label = str(meting.get("label") or "").strip() or key.replace("_", " ").capitalize()
            uit.append(Programma(key, label, minutes, kwh, peak_w, profiel, measured=True))
    return tuple(uit)


def profiel_van(punten: list[tuple[float, float]], stap_min: int = PROFIEL_STAP_MIN) -> tuple[float, ...]:
    """Van losse metingen (minuten sinds de start, watt) naar een profiel per stap.

    Het gemiddelde per stap; een stap zonder meting neemt de vorige over, en
    de laatste stap eindigt waar de laatste meting zat.
    """
    if not punten:
        return ()
    laatste = max(m for m, _ in punten)
    stappen = int(laatste // stap_min) + 1
    som = [0.0] * stappen
    tel = [0] * stappen
    for minuut, watt in punten:
        i = min(stappen - 1, max(0, int(minuut // stap_min)))
        som[i] += max(0.0, float(watt))
        tel[i] += 1
    uit: list[float] = []
    vorige = 0.0
    for s, t in zip(som, tel):
        vorige = round(s / t, 1) if t else vorige
        uit.append(vorige)
    return tuple(uit)


def profiel_gemiddeld(oud: tuple[float, ...], oud_n: int, nieuw: tuple[float, ...]) -> tuple[float, ...]:
    """Het lopende gemiddelde van twee profielen, gewogen met hoe vaak het oude gemeten is.

    Verschillen ze in lengte, dan telt het langere door met zijn eigen staart:
    een beurt die een kwartier langer duurde is daarmee niet weg.
    """
    if not oud or oud_n <= 0:
        return tuple(nieuw)
    if not nieuw:
        return tuple(oud)
    lengte = max(len(oud), len(nieuw))
    uit = []
    for i in range(lengte):
        if i < len(oud) and i < len(nieuw):
            uit.append(round((oud[i] * oud_n + nieuw[i]) / (oud_n + 1), 1))
        elif i < len(oud):
            uit.append(round(oud[i] * oud_n / (oud_n + 1), 1))
        else:
            uit.append(round(nieuw[i] / (oud_n + 1), 1))
    return tuple(uit)


@dataclass
class Apparaat:
    """Een programma-apparaat zoals de coach hem deze ronde ziet."""

    # De toestand van Home Connect, plat: ready, run, finished, ...
    status: str = ""
    # Of de bewoner hem heeft vrijgegeven: ingeruimd en dicht.
    released: bool = False
    program: Programma | None = None
    # Of de deur open staat, als dat te zien is.
    door_open: bool | None = None
    # Een apparaat zonder startknop, op een meetstekker: de coach zegt
    # wanneer, de bewoner drukt zelf. De eigenaar op 06-09-2026: "adviseren en
    # meten, met zet hem aan." De teksten zeggen dan "zet hem aan" in plaats
    # van "hij start".
    manual: bool = False
    # De bewoner koos "ingeruimd en nu starten": geen goedkoopste moment, geen
    # avondpiek, nu. De eigenaar op 13-09-2026, na een vrijgave om 16:33 bij klaar om
    # 16:30: "de keuze ingeruimd en morgen starten of ingeruimd en nu starten."
    start_now: bool = False
    # Zonder vrijgave (v0.102.0): klep dicht is vrijgegeven. Waarom hij dan
    # toch nog niet vrij is: "open", "remote" (starten op afstand staat uit),
    # "unload" (na een beurt nog niet uitgeruimd) of "unknown" (geen
    # deurstand). Leeg bij een apparaat dat op een vrijgave wacht.
    door_release: str = ""
    # Hoe de vrijgave heet (v0.124.0): "ingeruimd" bij een vaatwasser, en niets
    # bij een wasmachine of droger, waar de knop "Mag draaien" heet
    # (`VRIJGAVE_WOORD`).
    vrijgave: str = "ingeruimd"
    # Het apparaat is even van het netwerk (v0.242.0): zijn status zegt `unavailable`. Dan plant de coach
    # met wat hij weet en drukt hij niet; zie `plan_programma`.
    offline: bool = False


# Hoe de vrijgave per soort apparaat heet, in de teksten van de coach. Dezelfde
# woorden als `releaseCopy` in devices.js: "Ingeruimd en dicht" bij een
# vaatwasser, en bij de rest "Mag draaien", zoals de kaart van DomotiApp
# Lovelace (0.70.0) het ook zegt.
VRIJGAVE_WOORD = {"vaatwasser": "ingeruimd"}


# Wat Home Connect meldt zolang er een programma loopt of klaarstaat.
DRAAIT = frozenset({"run", "delayedstart", "pause", "aborting"})
KLAAR = frozenset({"finished"})


def _en_nu(vrijgave: str) -> str:
    """De keuze "nu starten" zoals de knop heet: "ingeruimd en nu starten", of "nu starten"."""
    # `vrijgave` is het Nederlandse woord uit `VRIJGAVE_WOORD`, vertaald pas hier.
    return t("{vrijgave} en nu starten", vrijgave=t(vrijgave)) if vrijgave else t("nu starten")


def _in_avondpiek(start: datetime, einde: datetime) -> bool:
    """Of een programma tussen `start` en `einde` de avondpiek raakt."""
    dag = start.replace(hour=0, minute=0, second=0, microsecond=0)
    for offset in range(0, 3):
        piek_van = datetime.combine((dag + timedelta(days=offset)).date(), EVENING_PEAK_START)
        piek_tot = datetime.combine((dag + timedelta(days=offset)).date(), EVENING_START)
        if start < piek_tot and einde > piek_van:
            return True
    return False


def programma_kosten(
    start: datetime,
    programma: Programma,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    *,
    now: datetime | None = None,
    surplus_w: float | None = None,
    meter_overal: bool = False,
) -> float | None:
    """Wat dit programma kost als het op `start` begint, of None als de prijs van een deel van die uren niet bekend
    is. De som staat in `_programma_som`."""
    som = _programma_som(start, programma, prices, tariff, forecast, now=now, surplus_w=surplus_w,
                         meter_overal=meter_overal)
    return None if som is None else som[0]


def programma_bronnen(
    start: datetime,
    programma: Programma,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    *,
    now: datetime | None = None,
    surplus_w: float | None = None,
) -> list[dict] | None:
    """Waar elk stuk van dit programma vandaan komt als het op `start` begint (v0.299.0): per stuk `start`, `end`,
    `kwh`, `zon_kwh`, `accu_kwh`, met dezelfde som als `programma_kosten`. Voor de vooruitblik, die laat zien welk
    deel uit de accu komt (de accu als derde bron, v0.281.0). None zonder verbruik (dan is de som een gewicht, geen
    hoeveelheid) of als de prijs van een deel niet bekend is.
    """
    if not programma.kwh_bekend:
        return None
    som = _programma_som(start, programma, prices, tariff, forecast, now=now, surplus_w=surplus_w)
    return None if som is None else som[1]


def programma_zon(start: datetime, programma: Programma, forecast: Forecast) -> float:
    """Hoeveel verwachte zon er samenvalt met het verbruik van dit programma als het op `start` begint, in kWh (v0.311.0).

    Per stuk de zon van dat uur (`_zon_uur`, bijgesteld met wat het dak vandaag waarmaakte) naar het deel van het uur,
    tot wat het stuk verbruikt; het huis gaat er niet af. Alleen om te kiezen tussen momenten die even veel kosten: bij de eigenaar
    op 02-01-2027 lag de verwachting (0,47 en 0,54 kWh per uur) onder het huis (0,8 kWh), dus elk moment kostte even veel
    en de vaatwasser startte om 11:39 meteen na de vrijgave. Om 12:00 en 13:00 kwam er 0,55 en 0,95 kWh zon. Zonder
    verbruik (een gewicht) de zon over de hele duur.
    """
    einde = echt_verder(start, timedelta(minutes=programma.minutes))
    som = 0.0
    for moment, volgend, kwh in _programma_stukken(start, einde, programma):
        uur = moment.replace(minute=0, second=0, microsecond=0)
        zon = _zon_uur(forecast, uur) * echte_uren(moment, volgend)
        som += min(kwh, zon) if programma.kwh_bekend else zon
    return som


def _programma_som(
    start: datetime,
    programma: Programma,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    *,
    now: datetime | None = None,
    surplus_w: float | None = None,
    meter_overal: bool = False,
) -> tuple[float, list[dict]] | None:
    """Wat dit programma kost als het op `start` begint, of None als de prijs
    van een deel van die uren niet bekend is.

    Het uur waar we nú in zitten wordt gemeten en niet voorspeld: `surplus_w`
    is wat er op dit moment werkelijk naar het net gaat, en dat telt voor elk
    stuk dat in dit uur valt. Precies zoals `schijven` dat voor een laadpaal
    doet. De eigenaar op 07-09-2026, toen de coach om 10:22 op 11:00 wachtte terwijl
    zijn meter 3,5 kW teruglevering zag: "ik lever nu 3,5 kW terug, dat is
    toch gunstig? Je weet niet hoeveel je om 11 uur terug gaat leveren." De
    verwachting zei voor dat uur 2,2 kW en het dak gaf 4,3.

    Met `meter_overal` telt de meting van nu voor elk uur, alsof de zon blijft
    wat hij is. Dat is geen verwachting maar een vraag: als het zo blijft, kan
    het dan ergens goedkoper? Zie `plan_programma`.

    Met een gemeten profiel gaat het per stap van dat profiel: de opwarmpiek
    aan het begin en het drogen aan het eind vallen dan op het uur waar ze
    horen, en met zon maakt dat het verschil. Zonder profiel gaat het hele
    verbruik op de piek van de opgave, vanaf de start, tot de kilowatturen op
    zijn; zie `_programma_stukken` voor waarom niet uitgesmeerd. Per stuk gaat
    wat er aan eigen zon over is (de verwachting min het huis) tegen de
    terugleverprijs, want dat is wat je er anders voor gekregen had, en de
    rest tegen de inkoopprijs van dat uur. Precies zoals `schijven` dat voor
    een laadpaal doet.
    """
    # Echte minuten: een programma van twee uur dat om 01:30 begint is op 28-03-2027
    # om 04:30 klaar, niet om 03:30.
    einde = echt_verder(start, timedelta(minutes=programma.minutes))
    kosten = 0.0
    stukken: list[dict] = []
    # Wat de accu per blok al gaf aan een eerder stuk van dit programma (v0.281.0).
    accu_gebruikt: dict[int, float] = {}
    for moment, volgend, kwh in _programma_stukken(start, einde, programma):
        uur = moment.replace(minute=0, second=0, microsecond=0)
        deel_uur = echte_uren(moment, volgend)

        rij = price_now(prices, moment) if prices else None
        koop = rij["price"] if rij is not None else (tariff.buy if not prices else None)
        if koop is None:
            return None
        terug = rij.get("feed_in") if rij is not None else None
        if terug is None:
            terug = tariff.feed_in

        nu_uur = now is not None and uur == now.replace(minute=0, second=0, microsecond=0)
        if (nu_uur or meter_overal) and surplus_w is not None:
            over = max(0.0, surplus_w) / 1000.0
        else:
            # Ook hier de bijgestelde verwachting: een vaatwasser die op zon
            # van 13:00 wacht heeft niets aan een voorspelling die de meter de
            # hele ochtend al tegenspreekt. Zie `overschot_kwh`.
            over = overschot_kwh(forecast, uur)
        over *= deel_uur
        zon = min(kwh, over) if terug is not None else 0.0
        if not programma.kwh_bekend and terug is not None:
            # Zonder verbruik weet de coach niet hoeveel zon hij nodig heeft:
            # een stuk met overschot telt als zon, een stuk zonder als net
            # (v0.124.0). Een gewicht, geen bedrag; zie `kwh_bekend`.
            zon = kwh if over > 0 else 0.0
        # De accu als derde bron (v0.281.0): wat de zon niet draagt, uit de accu als dat goedkoper is dan het net.
        # Zonder verbruik niet: dan is het een gewicht, geen bedrag.
        uit_accu = 0.0
        if programma.kwh_bekend and kwh > zon:
            for i, blok in enumerate(forecast.accu):
                if _echt(blok.start) <= _echt(moment) < _echt(blok.end) and blok.prijs < koop:
                    uit_accu = max(0.0, min(kwh - zon, blok.kwh - accu_gebruikt.get(i, 0.0)))
                    accu_gebruikt[i] = accu_gebruikt.get(i, 0.0) + uit_accu
                    kosten += uit_accu * blok.prijs
                    break
        kosten += (zon * terug if zon > 0 else 0.0) + (kwh - zon - uit_accu) * koop
        stukken.append({"start": moment, "end": volgend, "kwh": kwh, "zon_kwh": zon, "accu_kwh": uit_accu})
    return kosten, stukken


def _accu_uitloop_zin(
    start: datetime, duur: timedelta, kosten: float, kandidaten: list[tuple[float, datetime]], programma: Programma,
    prices: list[dict], tariff: Tariff, forecast: Forecast, klaar: datetime | None, einde: datetime | None,
    now: datetime, surplus_w: float | None,
) -> str:
    """Wat de accu en de uitloop aan deze keuze doen, als zin achter de reden, of niets (v0.281.0).

    Na de klaar-tijd (binnen de uitloop): hoe laat hij klaar is in plaats van wanneer, en wat dat scheelt tegenover
    het beste moment dat vóór de klaar-tijd klaar was. Anders, als de accu de kosten van deze keuze verlaagt: dat een
    deel uit de accu komt. Zonder verbruik niets, want dan is het een gewicht.
    """
    if not programma.kwh_bekend:
        return ""
    klaar_om = echt_verder(start, duur)
    if klaar is not None and einde is not None and _echt(klaar_om) > _echt(klaar):
        laatste = echt_verder(klaar, -(duur + PROGRAMMA_SPELING))
        op_tijd = [k for k, m in kandidaten if _echt(m) <= _echt(laatste)]
        if op_tijd and min(op_tijd) - kosten >= 0.005:
            return " " + t("Hij is om {klaar} klaar in plaats van {tijd}: zo scheelt het {euro}.",
                           klaar=_clock(klaar_om), tijd=_clock(klaar), euro=_euro(min(op_tijd) - kosten))
    if forecast.accu:
        zonder = programma_kosten(start, programma, prices, tariff, replace(forecast, accu=()), now=now,
                                  surplus_w=surplus_w)
        if zonder is not None and zonder - kosten >= 0.005:
            return " " + t("Een deel komt uit de accu: dat scheelt {euro}.", euro=_euro(zonder - kosten))
    return ""


def _programma_stukken(
    start: datetime, einde: datetime, programma: Programma
) -> list[tuple[datetime, datetime, float]]:
    """Het programma in stukken die elk binnen één uur vallen: (van, tot, kWh).

    Met een profiel: elke stap van het profiel, gesplitst op de uurgrens.

    Zonder profiel: alle kilowatturen op de piek van de opgave, vanaf de
    start, en daarna niets meer tot het eind. Tot 08-09-2026 werd het
    verbruik gelijkmatig over de duur uitgesmeerd, en dat maakte van Eco 50
    (225 minuten, 0,8 kWh) een apparaat van 213 W. In die woning thuis zag de
    meter om 09:12 iets meer dan dat aan teruglevering, en de coach besloot
    dat het hele programma op eigen zon kon: "start nu". In het echt trekt
    een vaatwasser zijn stroom bij het opwarmen, drie keer 1,3 tot 2,2 kW,
    en die pieken kwamen van het net terwijl het dak drie uur later 4 kW
    gaf. Een opgave kent alleen het totaal en de piek, en het eerlijkste dat
    daarvan te zeggen is: de energie gaat erin op piekvermogen, en dat begint
    bij het opwarmen aan het begin. Zo weegt een stuk zon pas mee als het de
    piek ook echt kan dragen, en valt de piek in het uur waarvan de zon het
    meest belooft. Wat er in werkelijkheid gebeurt komt na de eerste beurt
    uit de meting (`met_metingen`), en die wint dan.
    """
    stukken: list[tuple[datetime, datetime, float]] = []

    def knip(moment: datetime, tot: datetime, watt: float) -> None:
        # Op de uurgrens knippen, want de prijs en de zon zijn per uur. Op de klok,
        # met de echte duur per stuk (`_klokuur_verder`, `echte_duur`).
        binnen = moment
        while _echt(binnen) < _echt(tot):
            grens = _klokuur_verder(binnen.replace(minute=0, second=0, microsecond=0))
            volgend = min(grens, tot, key=_echt)
            stukken.append((binnen, volgend, watt / 1000.0 * echte_duur(binnen, volgend).total_seconds() / 3600.0))
            binnen = volgend

    if programma.profile:
        stap = timedelta(minutes=PROFIEL_STAP_MIN)
        moment = start
        for watt in programma.profile:
            tot = min(echt_verder(moment, stap), einde, key=_echt)
            if _echt(tot) <= _echt(moment):
                break
            knip(moment, tot, watt)
            moment = tot
        return stukken
    duur_uren = programma.minutes / 60.0 if programma.minutes else 0.0
    piek_uren = programma.kwh / (programma.peak_w / 1000.0) if programma.peak_w > 0 else duur_uren
    if 0 < piek_uren < duur_uren:
        piek_tot = echt_verder(start, timedelta(hours=piek_uren))
        knip(start, piek_tot, float(programma.peak_w))
        # De staart trekt niets meer, maar hoort er wel bij: de prijs van
        # elk uur waarin hij draait moet bekend zijn.
        knip(piek_tot, einde, 0.0)
        return stukken
    # Een opgave zonder piek, of een piek die de hele duur nodig heeft: dan
    # is gelijkmatig het enige dat er te zeggen is.
    kwh_per_uur = programma.kwh / duur_uren if duur_uren else 0.0
    knip(start, einde, kwh_per_uur * 1000.0)
    return stukken


def plan_programma(
    now: datetime,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    window: Window,
    apparaat: Apparaat,
    surplus_w: float | None = None,
) -> Decision:
    """Wanneer een programma-apparaat begint.

    `surplus_w` is wat er nu werkelijk naar het net gaat; dat weegt in het
    lopende uur zwaarder dan de verwachting. Bij gelijke kosten wint het
    vroegste moment, dus een meting van nu wint van een even goede
    verwachting van straks.

    Van boven naar beneden: vrijgave, wat hij al doet, het programma, de
    knoppen van het schema, en dan pas de vergelijking van alle startmomenten.
    `charge` betekent hier: nu starten (of: hij draait).
    """
    if apparaat.status in KLAAR:
        return Decision(False, 0, t("Het programma is klaar."), rule="finished")
    if apparaat.status in DRAAIT:
        return Decision(
            True, 0, t("Hij draait."), plan=t("De coach doet niets tot het programma af is."),
            rule="running",
        )
    if not apparaat.released and apparaat.door_release:
        # De eigenaar op 29-09-2026: "als die optie uit staat dan is het klep
        # dicht van de vaatwasser en dan is die al vrijgegeven."
        waarom = {
            "open": t("Wacht tot de klep dicht is."),
            "remote": t("De klep is dicht, maar starten op afstand staat uit. Zet dat aan op de machine."),
            "unload": t("Het programma is klaar. Hij start pas weer als de klep open en weer dicht is geweest."),
        }.get(apparaat.door_release) or t("Wacht tot de klep dicht is; de coach ziet de deurstand nu niet.")
        return Decision(
            False, 0, waarom,
            plan=t("Daarna kiest de coach het goedkoopste moment binnen je schema."),
            rule="not-released",
        )
    if not apparaat.released:
        gemist = window.missed if window.enabled and window.deadline is not None else None
        return Decision(
            False, 0,
            (
                t(
                    "Wacht tot je hem vrijgeeft. {klok} is vandaag voorbij: kies of hij "
                    "{dag} op het goedkoopste moment start, of nu.",
                    klok=_clock(gemist),
                    dag=_dagnaam(window.deadline, now),
                )
                if gemist is not None
                else t("Wacht tot je hem vrijgeeft: {vrijgave} en dicht.", vrijgave=t(apparaat.vrijgave))
                if apparaat.vrijgave
                else t("Wacht tot je hem vrijgeeft.")
            ),
            plan=t("Daarna kiest de coach het goedkoopste moment binnen je schema."),
            rule="not-released",
        )

    # Even van het netwerk (v0.242.0): het plan van een bereikbaar apparaat, maar niet drukken, en op de kaart
    # zeggen waarom. In een klantwoning in de nacht van 15 op 16-11-2026 viel een vaatwasser zeventien keer
    # weg, en elke keer stond er "kies een programma", terwijl het programma er gewoon op stond.
    if apparaat.offline:
        besluit = plan_programma(now, prices, tariff, forecast, window, replace(apparaat, offline=False), surplus_w)
        if besluit.rule == "no-program":
            # Wat erop staat is niet te zien zolang hij weg is: dat is geen programma dat ontbreekt.
            return Decision(False, 0, t("Hij is even niet bereikbaar. De coach plant hem zodra hij terug is."),
                            rule="offline")
        return replace(
            besluit,
            charge=False,
            reason=t("Hij is even niet bereikbaar.") + " " + (
                t("De coach start hem zodra hij terug is.") if besluit.charge else besluit.reason
            ),
            rule="offline",
        )

    # Een apparaat zonder startknop: de coach zegt het, de bewoner drukt.
    hand = apparaat.manual
    start_nu = t("zet hem nu aan") if hand else t("hij start nu")

    programma = apparaat.program

    # "Ingeruimd en nu starten": de bewoner koos, dus geen goedkoopste moment
    # en geen avondpiek, net als snelladen bij de paal.
    if apparaat.start_now:
        return Decision(
            True, 0,
            t("Zet hem nu aan: je koos {keuze}.", keuze=_en_nu(apparaat.vrijgave)) if hand
            else t("Je koos {keuze}, dus hij start nu.", keuze=_en_nu(apparaat.vrijgave)),
            plan=(
                t("Klaar rond {wanneer}.", wanneer=_dag_klok(echt_verder(now, timedelta(minutes=programma.minutes)), now))
                if programma is not None and programma.minutes else ""
            ),
            rule="start-now",
        )

    # Met een uitloop (v0.281.0) is die het laatste moment; de klaar-tijd zelf blijft voor de uitleg.
    klaar = window.deadline if window.enabled else None
    einde = (window.overrun or window.deadline) if window.enabled else None
    uiterlijk = window.start_by if window.enabled else None
    vanaf = window.opens if window.enabled else None

    if uiterlijk is not None and now >= uiterlijk:
        return Decision(
            True, 0,
            t(
                "Je hebt ingesteld dat hij uiterlijk om {wanneer} begint, dus {start}.",
                wanneer=_wanneer(uiterlijk, now),
                start=start_nu,
            ),
            rule="start-by",
        )

    if programma is None:
        # Zonder duur valt er niets te plannen. Niet raden: zeggen, en de
        # klaar-tijd niet laten verlopen.
        if einde is not None and echte_duur(now, einde) <= PROGRAMMA_SPELING + timedelta(hours=1):
            return Decision(
                True, 0,
                t(
                    "De coach kent het gekozen programma niet en {wanneer} komt dichtbij, dus {start}.",
                    wanneer=_wanneer(einde, now),
                    start=start_nu,
                ),
                rule="deadline",
            )
        return Decision(
            False, 0,
            t("De coach herkent het gekozen programma niet en weet dus niet hoe lang het duurt.")
            + " "
            + (t("Kies hieronder welk programma erop staat.") if hand
               else t("Kies een programma op het apparaat, of zet 'uiterlijk starten' in het schema.")),
            plan=t("Zonder programma start hij pas op de uiterste starttijd."),
            rule="no-program",
        )

    duur = timedelta(minutes=programma.minutes)
    # In echte tijd tot de klaar-tijd: op de dag van de zomertijd heeft de nacht een
    # uur minder (`echte_duur`); de klaar-tijd zelf staat op de klok.
    if einde is not None and echte_duur(now, einde) <= duur + PROGRAMMA_SPELING:
        haalt = echte_duur(now, einde) >= duur
        return Decision(
            True, 0,
            (
                (t("Zet hem nu aan, anders is hij om {wanneer} niet klaar.", wanneer=_wanneer(einde, now)) if hand
                 else t("Nu starten, anders is hij om {wanneer} niet klaar.", wanneer=_wanneer(einde, now)))
                if haalt
                else t("Hij haalt {wanneer} niet meer, dus zet hem meteen aan.", wanneer=_wanneer(einde, now)) if hand
                else t("Hij haalt {wanneer} niet meer, dus hij start meteen.", wanneer=_wanneer(einde, now))
            ),
            rule="deadline",
        )

    # Alle startmomenten tussen nu en het laatste moment dat nog past.
    laatste = None
    if einde is not None:
        laatste = echt_verder(einde, -(duur + PROGRAMMA_SPELING))
    if uiterlijk is not None:
        laatste = uiterlijk if laatste is None else min(laatste, uiterlijk, key=_echt)
    if laatste is None:
        # Geen klaar-tijd: tot waar de prijzen reiken, of een etmaal bij een
        # vast contract.
        laatste = (
            echt_verder(max((rij["end"] for rij in prices), key=_echt), -duur)
            if prices else echt_verder(now, timedelta(hours=24))
        )
    eerste = now if vanaf is None else max(now, vanaf, key=_echt)
    if _echt(eerste) > _echt(laatste):
        # Het venster is al dicht: starten zolang het nog kan.
        return Decision(True, 0, t("Later past het niet meer, dus {start}.", start=start_nu), rule="deadline")

    kandidaten: list[tuple[float, datetime]] = []
    onbekend = 0
    moment = eerste
    while _echt(moment) <= _echt(laatste):
        kosten = programma_kosten(
            moment, programma, prices, tariff, forecast, now=now, surplus_w=surplus_w
        )
        if kosten is None:
            onbekend += 1
        else:
            kandidaten.append((kosten, moment))
        # Per echt kwartier: het kwartier van 02:00 op 28-03-2027 bestaat niet, en dat
        # van 02:00 op 25-10-2026 komt twee keer (`echt_verder`).
        if moment == eerste:
            # Van nu naar het eerstvolgende kwartier, daarna per kwartier.
            rest = (PROGRAMMA_STAP - timedelta(minutes=moment.minute % 15, seconds=moment.second, microseconds=moment.microsecond))
            moment = echt_verder(moment, rest if rest < PROGRAMMA_STAP else PROGRAMMA_STAP)
        else:
            moment = echt_verder(moment, PROGRAMMA_STAP)

    if not kandidaten:
        return Decision(
            False, 0,
            (
                t(
                    "De prijzen tot {wanneer} zijn nog niet bekend. Tot die binnenkomen, "
                    "meestal tussen 13:00 en 15:00, wacht hij.",
                    wanneer=_wanneer(einde, now),
                )
                if einde is not None
                else t("De prijzen zijn nog niet bekend, dus hij wacht.")
            ),
            plan=t("Zodra de prijzen er zijn kiest hij het goedkoopste moment."),
            rule="wait-for-prices",
        )

    # Buiten de avondpiek als het kan (eis 4): niets van het net tussen
    # EVENING_PEAK_START en EVENING_START. Past alleen de piek, dan de piek.
    buiten = [k for k in kandidaten if not _in_avondpiek(k[1], echt_verder(k[1], duur))]
    # Bij een dynamisch contract telt de piek gewoon mee op zijn prijs; zie
    # `piek_dicht`.
    keuze = (buiten or kandidaten) if piek_dicht(prices) else kandidaten
    goedkoopst, start = min(keuze, key=lambda k: (round(k[0], 4), _echt(k[1])))
    # Kosten meerdere momenten even veel, dan het moment met de meeste verwachte zon in het programma (v0.311.0,
    # `programma_zon`); bij even veel zon het eerste. Met een dynamisch contract kost een ander uur bijna altijd iets
    # anders, en dan blijft het goedkoopste winnen.
    gelijk = [k for k in keuze if round(k[0], 4) == round(goedkoopst, 4)]
    zon_gekozen = False
    if len(gelijk) > 1:
        zonnigst = max(gelijk, key=lambda k: (round(programma_zon(k[1], programma, forecast), 3), -_echt(k[1]).timestamp()))
        if zonnigst[1] != start and programma_zon(zonnigst[1], programma, forecast) >= 0.0005:
            goedkoopst, start = zonnigst
            zon_gekozen = True
    kosten_nu = next((k for k, m in kandidaten if m == eerste), None)
    # Laat de meter genoeg zon zien om het hele programma nu op eigen zon te
    # draaien, en is dat op geen enkel later moment goedkoper, dan nu. Het
    # beste moment van straks is een verwachting; wat de meter nu ziet is
    # zeker, en zon later is niet goedkoper dan zon nu. De eigenaar op 07-09-2026 om
    # 10:51: de coach wachtte tot 12:00 omdat de verwachting voor 11:00 net te
    # weinig zei, terwijl de meter 3,4 kW zag en de verwachting die ochtend al
    # drie keer te laag was gebleken. Bij een dynamisch contract met een
    # goedkoper uur later blijft dat uur winnen, want dat is een prijs en geen
    # gok. Niet in de avondpiek, want daar gaat het niet om geld.
    #
    # En "genoeg zon" is: genoeg voor de piek, niet voor het gemiddelde.
    # Op 08-09-2026 om 09:12 zag de meter in die woning 250 W teruglevering, en
    # dat was meer dan de uitgesmeerde 213 W van Eco 50; de coach startte,
    # en de opwarmpiek van 2,2 kW kwam van het net terwijl het dak drie uur
    # later 4 kW gaf. Een vaatwasser trekt zijn piek hoe dan ook, dus de
    # meter moet die piek laten zien voor de meting van nu een verwachting
    # van straks mag verslaan.
    if (
        surplus_w is not None
        and surplus_w > 0
        and surplus_w >= programma.peak_w
        and kosten_nu is not None
        and any(m == eerste for _, m in buiten)
    ):
        als_het_zo_blijft = programma_kosten(
            eerste, programma, prices, tariff, forecast, now=now, surplus_w=surplus_w, meter_overal=True
        )
        if als_het_zo_blijft is not None and round(als_het_zo_blijft, 4) <= round(goedkoopst, 4):
            goedkoopst, start = kosten_nu, eerste

    # Reiken de prijzen niet tot het laatste startmoment, dan is de goedkoopste
    # bekende kandidaat misschien niet de goedkoopste van de nacht. Dezelfde
    # afspraak als bij de paal (eis 6, de eigenaar op 05-09-2026): een bekend moment
    # dat goedkoper is dan het gemiddelde van alle bekende prijzen mag, de rest
    # wacht op de prijzen. De klaar-tijdregel hierboven blijft het vangnet.
    if onbekend and prices:
        # Over álle bekende uren, ook die van vandaag al voorbij zijn: dat is de
        # maat die de paal ook gebruikt (`gemiddeld_bekend`).
        bekend = [rij["price"] for rij in prices]
        gemiddeld = sum(bekend) / len(bekend) if bekend else None
        per_kwh = goedkoopst / programma.kwh if programma.kwh else None
        if gemiddeld is not None and per_kwh is not None and per_kwh >= gemiddeld:
            return Decision(
                False, 0,
                t(
                    "De prijzen tot {wanneer} zijn nog niet allemaal bekend, en wat bekend is "
                    "is niet goedkoop. Tot de rest binnenkomt, meestal tussen 13:00 en 15:00, wacht hij.",
                    wanneer=_wanneer(einde, now),
                )
                if einde is not None
                else t("De prijzen zijn nog niet allemaal bekend, en wat bekend is is niet goedkoop, dus hij wacht."),
                plan=t("Zodra de prijzen er zijn kiest hij het goedkoopste moment."),
                rule="wait-for-prices",
            )

    # Een minuut speling voor een ronde die net voor het kwartier valt, maar
    # niet over "niet eerder dan" heen: vanaf 08:00 is vanaf 08:00.
    if echte_duur(now, start) <= timedelta(minutes=1) and (vanaf is None or now >= vanaf):
        kop = (
            t("Zet hem nu aan: dit is het goedkoopste moment") if hand else t("Dit is het goedkoopste moment")
        ) + (" " + t("tot {wanneer}", wanneer=_wanneer(einde, now)) if einde is not None else "")
        return Decision(
            True, 0,
            (
                t("{kop}: {programma} kost nu ongeveer {euro}.", kop=kop, programma=t(programma.label), euro=_euro(goedkoopst))
                if programma.kwh_bekend
                # Zonder verbruik geen bedrag (v0.124.0): het is een gewicht.
                else t("{kop} voor {programma}.", kop=kop, programma=t(programma.label))
            ),
            plan=t("Klaar rond {wanneer}.", wanneer=_wanneer(echt_verder(now, duur), now)),
            rule="cheapest-start",
        )

    verschil = ""
    # Wat echt nu starten kost. Opent het venster later (na de klaar-tijd is
    # dat morgen 08:00), dan is het eerste moment niet nu; op 12-09-2026 om
    # 16:33 stond hier de prijs van 08:00 de volgende ochtend als "nu".
    kosten_echt_nu = kosten_nu if eerste == now else programma_kosten(
        now, programma, prices, tariff, forecast, now=now, surplus_w=surplus_w
    )
    if kosten_echt_nu is not None and kosten_echt_nu - goedkoopst >= 0.005 and programma.kwh_bekend:
        verschil = " " + t(
            "Nu starten zou ongeveer {nu} kosten, dan {dan}.",
            nu=_euro(kosten_echt_nu),
            dan=_euro(goedkoopst),
        )
    # Even duur als nu en toch later: dan is het de avondpiek die nu dichtzit, of de zon (v0.311.0).
    waarom = (
        t("na de avondpiek")
        if kosten_nu is not None and kosten_nu - goedkoopst < 0.005 and _in_avondpiek(eerste, echt_verder(eerste, duur))
        else t("alle momenten kosten volgens de verwachting ongeveer even veel, en dan is er de meeste zon")
        if zon_gekozen
        else t("dan is {programma} het goedkoopst", programma=t(programma.label))
    )
    # Na de klaar-tijd van vandaag schuift hij een dag op; dat hoort er dan
    # met zoveel woorden bij, met de weg terug.
    gemist = window.missed if window.enabled and start.date() > now.date() else None
    tekst = t(
        "{kop} {wanneer}: {waarom}.",
        kop=t("Zet hem aan") if hand else t("Hij start"),
        wanneer=_dag_om(start, now),
        waarom=waarom,
    ) + verschil + _accu_uitloop_zin(start, duur, goedkoopst, kandidaten, programma, prices, tariff, forecast,
                                     klaar, einde, now, surplus_w)
    if gemist is not None:
        tekst = t("{klok} is vandaag voorbij, dus {rest}", klok=_clock(gemist), rest=tekst[0].lower() + tekst[1:])
    return Decision(
        False, 0,
        tekst,
        plan=(
            t("Klaar rond {wanneer}, binnen je uitloop tot {einde}.", wanneer=_dag_klok(echt_verder(start, duur), now),
              einde=_dag_klok(einde, now))
            if klaar is not None and einde is not None and _echt(echt_verder(start, duur)) > _echt(klaar)
            else t("Klaar rond {wanneer}, ruim voor {einde}.", wanneer=_dag_klok(echt_verder(start, duur), now), einde=_dag_klok(klaar, now))
            if klaar is not None
            else t("Klaar rond {wanneer}.", wanneer=_dag_klok(echt_verder(start, duur), now))
        )
        + (" " + t("Liever nu? Kies dan nu starten.") if gemist is not None else ""),
        rule="wait-for-start",
        starts_at=start.isoformat(),
    )


# --- De boiler ---------------------------------------------------------------
#
# De eigenaar op 19-09-2026: "ik wil gewoon een sturing maken op een boiler waar je
# alleen stroom op moet zetten, met een smart plug bijvoorbeeld. Als je er
# stroom op zet en de boiler is warm moet de coach detecteren dat hij warm
# genoeg is omdat de boiler dan onder een bepaald vermogen zit. Ik wil dit
# zelflerend hebben. Alleen de switch invullen en power invullen."
#
# Een boiler is geen programma-apparaat maar een buffer, en staat daarmee
# dichter bij de auto dan bij de vaatwasser: er moet een hoeveelheid energie in
# vóór een moment, hij mag onderbroken worden, en de goedkoopste uren mogen er
# zelf uit gekozen worden. Twee dingen zijn anders dan bij de auto. Hij
# moduleert niet, dus elk blok is aan of uit op één vermogen. En er is geen
# accustand: hoe vol het vat is blijkt alleen uit wat hij trekt terwijl er
# stroom op staat. Dat laatste is meteen de veiligheid: de coach kiest het
# moment, de thermostaat van de boiler kiest de temperatuur, en die twee kunnen
# elkaar niet in de weg zitten.

# Hoeveel eerder dan de klaar-tijd het vat vol hoort te zijn. Een half uur,
# net als bij een programma: de opwarmduur is een gemiddelde van metingen en
# geen garantie.
BOILER_SPELING = timedelta(minutes=30)

# Hoeveel ruimer hij blokken vastlegt dan de schatting zegt. Een blok te veel
# kost niets, want de boiler slaat zelf af zodra het vat vol is; een blok te
# weinig kost een koude douche. De eigenaar op 19-09-2026 koos "klaar om", en de
# klaar-tijd is heilig (eis 2).
BOILER_RUIM = 1.2

# Hoe lang een gemeten vol vat meetelt zolang de coach nog niet weet hoe snel
# het leegloopt. Met de stroom eraf kan de boiler niets zeggen, dus na een
# volle beurt gelooft hij die meting een tijdje, en daarna kijkt hij opnieuw.
# Hetzelfde getal als waarmee de coach proefdraait, want het is dezelfde
# vraag: hoe lang mag een meting van het vat oud zijn.
BOILER_KIJKEN = timedelta(hours=3)

# Onder welk deel van een vol vat er niets te verwarmen valt. Een thermostaat
# heeft speling: hij vraagt pas warmte als het vat een paar graden gezakt is,
# en de coach die daarvoor een keer aan en uit zet krijgt niets terug behalve
# een schakeling. Gevonden op 19-09-2026 in de proeven: vijf minuten na een
# volle beurt rekende hij 0,08 kWh en zette hem aan omdat de klaar-tijd
# dichtbij was.
BOILER_KRUIMEL = 0.05

# Hoeveel liter er sinds een vol vat getapt moet zijn voordat dat vat niet meer vers vol telt (v0.302.0), met een
# watermeter. Een bewoner van een klantwoning op 27-12-2026, die net gedoucht had: "Ik wil dus aanraden om vaker te
# controleren wat de staat is van de boiler. Niet 3 uur wachten." Een handenwasser of een glas water haalt dit niet.
BOILER_TAP_L = 10.0

# Hoe vaak de coach een vol vat op de zon laat proberen (v0.302.0, `zon-poging`): de thermostaat beslist, en een vat dat
# niets vraagt kost alleen een schakeling. Hooguit eens per half uur.
BOILER_ZON_POGING = timedelta(minutes=30)

# Hoe vaak de coach vergeefs stroom mag geven voordat hij ermee ophoudt: er
# stond stroom op, er moest verwarmd worden, en er liep niets. Dan is er iets
# met de stekker of de schakelaar en heeft doorproberen geen zin. Elk
# kijkmoment (`BOILER_KIJKEN`) is een nieuwe kans.
BOILER_VERGEEFS = 3

# Wanneer "hij vraagt niets" niet meer als een vol vat te verklaren is.
#
# Dit is het lastigste onderscheid van de hele boilersturing: een boiler die
# niets trekt terwijl er stroom op staat is een vol vat óf een stekker die
# niets doet, en aan één meting zijn die twee niet te zien. Wat ze wel uit
# elkaar houdt is de tijd. Een vat loopt leeg, dus na `vol_kwh / verbruik` uur
# móet elke werkende boiler een keer warmte gevraagd hebben. Is er in die hele
# tijd geen watt gelopen, dan is het de stekker.
#
# Geteld vanaf de laatste keer dat hij werkelijk iets trok, en niet vanaf de
# laatste keer dat de coach "vol" concludeerde: dat laatste schuift bij elke
# vergeefse poging mee op en dan komt dat moment nooit. Op 19-09-2026 zweeg de
# coach daardoor de hele nacht in `boiler-stekker-stuk`, en meldde hij het
# juist wél in `boiler-leert`, waar niets aan de hand was.
BOILER_VERDACHT = 1.0

# En nooit binnen een etmaal na de laatste keer dat hij werkelijk iets trok (v0.269.0). In een
# klantwoning kwam op 13-12-2026 elke paar uur de kritieke melding dat er geen stroom liep, terwijl
# de thermostaat elke 3 à 4 uur gewoon verwarmde: het geleerde verbruik per uur was 1,66 kWh in
# plaats van ongeveer 0,1, en dan "moest" een vat van 5,3 kWh na drie uur leeg zijn. Met deze grens
# richt een verkeerd geleerd getal geen schade aan, en een stekker die echt stuk is merk je nog
# dezelfde dag.
BOILER_STIL_MIN = timedelta(hours=24)

# Eén keer per week helemaal heet, tegen legionella (v0.276.0, `legionella_voor`). Een bewoner van een klantwoning op
# 15-12-2026: "Wel een functie (welke je zwaar moet aanbevelen!) om het boilervat 1x per week naar 60 graden te brengen
# als legionella-run." Met het schema aan, de zondrempel en straks een grens voor het net staat een vat dagen lauw, en
# daar groeit legionella. Na `LEGIONELLA_NA` zonder heet vat warmt de coach hem helemaal op, op het goedkoopste moment
# binnen `LEGIONELLA_RUIMTE` daarna.
LEGIONELLA_NA = timedelta(days=7)
LEGIONELLA_RUIMTE = timedelta(days=1)
# Vanaf welke temperatuur een vat met een temperatuursensor helemaal heet is, en onder welke hij het na een beurt
# meldt. Zonder sensor is een vol vat heet: de thermostaat nam niets meer aan.
LEGIONELLA_C = 60.0
# Hoe lang een beurt tegen legionella minstens duurt in de som: anders kiest hij geen enkel blok als de som zegt dat het
# vat al vol is, en dan meet hij nooit of het echt zo is. Een vol vat vraagt niets, dus dat kost niets.
LEGIONELLA_MIN = timedelta(minutes=15)

# Hoeveel kWh warmte er in een m³ aardgas zit: de verbrandingswaarde in Nederland (v0.277.0). Voor de rekenhulp bij de
# grens voor het net: wat een kWh warm water uit de ketel kost is de gasprijs gedeeld door dit maal het rendement.
GAS_KWH_M3 = 9.77


@dataclass
class Boiler:
    """Een boiler zoals de coach hem deze ronde ziet.

    Alles wat geleerd is mag None zijn, en dat betekent "nog niet gemeten" en
    niet "nul". Zolang er iets van None is doet de coach niet alsof hij het
    weet: hij zet de boiler aan, kijkt wat er gebeurt, en zegt wat hij eruit
    opmaakte (eis: nooit verzonnen getallen).
    """

    # Staat er stroom op, volgens de schakelaar in Home Assistant.
    on: bool = False
    # Wat de meetstekker nu zegt, in watt. None is "geen meting".
    power_w: float | None = None
    # Of het vat vol is. Gemeten: er stond stroom op en hij trok niets meer.
    # None is "weet hij niet", en dat is de gewone toestand zodra de stroom
    # eraf gaat.
    full: bool | None = None

    # --- wat hij geleerd heeft ---------------------------------------------
    # Wat hij trekt terwijl hij opwarmt, in watt.
    heat_w: float | None = None
    # De grootste volle beurt die hij zag, in kWh: het vat van koud naar vol.
    vol_kwh: float | None = None
    # Wat er per uur uit het vat gaat, in kWh: afkoeling plus douchen samen,
    # gemeten over de tijd tussen twee volle beurten.
    verbruik_kwh_h: float | None = None

    # Sinds wanneer het vat niet meer vol is: het moment van de laatste volle
    # beurt. None is "nooit gezien".
    vol_sinds: datetime | None = None
    # Wat er sinds dat moment al in ging, in kWh.
    kwh_sinds_vol: float = 0.0
    # Of de coach nu even mag proefdraaien: de stroom staat eraf en hij heeft
    # al een tijd niet gezien of het vat nog warm is. Het tellen zit in
    # coach.py, de beslissing hier.
    proef_nodig: bool = False
    # Hoe vaak hij achter elkaar stroom gaf terwijl er warmte bij moest en er
    # niets liep. Zie `BOILER_VERGEEFS`.
    vergeefs: int = 0

    # --- aan op zonoverschot vanaf een eigen drempel (v0.271.0, `boiler_zon`) ---
    # Vanaf hoeveel watt overschot hij aan mag, of None: het element zelf, dus alleen zon.
    zon_drempel_w: float | None = None
    # Hoeveel het overschot onder de drempel mag zakken voor hij weer uit gaat, in watt.
    zon_hysterese_w: float = 0.0
    # Hoe lang hij nog doorloopt als het overschot daaronder zakt.
    zon_naloop: timedelta = timedelta(0)
    # Of de coach hem deze beurt voor de zon aanzette en hij nog aan staat (coach.py).
    zon_draait: bool = False
    # Tot wanneer een naloop die al liep duurt; in de opslag, zodat een herstart hem afmaakt.
    zon_naloop_tot: datetime | None = None

    # --- Nu opwarmen en de beurt tegen legionella (v0.276.0) ----------------
    # De bewoner koos Nu opwarmen: stroom erop tot het vat vol is, over alles heen.
    nu_vol: bool = False
    # De beurt tegen legionella: vanaf wanneer hij mag en vóór wanneer het vat helemaal heet hoort te zijn, of None
    # (uit, of nog niet aan de beurt; `legionella_voor`).
    heet_vanaf: datetime | None = None
    heet_voor: datetime | None = None
    # Of er een beurt tegen legionella loopt: die gaat door tot het vat vol is.
    heet_loopt: bool = False
    # Of de coach hem aanzette op een van de goedkoopste uren en hij nog aan staat (v0.307.0, coach.py). Dan maakt hij
    # de beurt af zolang een later uur niet echt goedkoper is (`_boiler_echt_goedkoper`).
    net_loopt: bool = False
    # Van het net alleen onder deze prijs per kWh (v0.277.0, `boiler_net_grens`), of None. Daarboven maakt de ketel het
    # warme water goedkoper; zon mag altijd.
    net_grens: float | None = None
    # De som klopte niet (v0.280.0): een proef trok stroom terwijl hij "genoeg" zei. Dan rekent hij met een heel vat, min
    # wat er sindsdien in ging (`kwh_sinds_vol` telt dan vanaf dat moment), tot hij weer een vol vat meet.
    vat_onbekend: bool = False
    # Hoeveel liter er sinds het laatste volle vat getapt is (v0.302.0), met een watermeter; None is geen meter.
    getapt_l: float | None = None
    # Of de coach het vat nu op de zon mag laten proberen (v0.302.0, `BOILER_ZON_POGING`): de vorige poging is lang
    # genoeg geleden.
    zon_poging_mag: bool = False


# De regels waarmee de coach een boiler op de zon aanzet (v0.271.0), en de poging op een vol vat (v0.302.0).
BOILER_ZON_REGELS = ("zon", "zon-drempel", "zon-naloop", "zon-poging")


def boiler_vers_vol(now: datetime, boiler: "Boiler") -> bool:
    """Of het vat net gemeten vol is, zodat er niets bij hoeft (`BOILER_KIJKEN`).

    Sinds v0.302.0 niet meer na `BOILER_TAP_L` liter uit de watermeter: wie net gedoucht heeft, wacht geen drie uur.
    """
    if boiler.vol_sinds is None or echte_duur(boiler.vol_sinds, now) >= BOILER_KIJKEN:
        return False
    return not (boiler.getapt_l is not None and boiler.getapt_l >= BOILER_TAP_L)


def _boiler_zon_poging(now: datetime, boiler: "Boiler", surplus_w: float | None, piek: bool) -> Decision | None:
    """Een vol vat op de zon laten proberen, of None (v0.302.0, werkbon boiler-zon-na-tappen).

    De som zegt "genoeg", maar op de zon beslist de thermostaat: draagt het overschot het hele element, dan krijgt de
    boiler stroom. Vraagt hij niets, dan meet de coach een vol vat en gaat de stroom eraf; vraagt hij wel, dan gaat er
    zon in die anders naar het net ging. Een bewoner van een klantwoning op 27-12-2026, na het douchen met 3 kW
    teruglevering: "Toch heb ik net gedoucht, maar laadt de boiler nog niet bij." Hooguit eens per half uur
    (`zon_poging_mag`), en niet in de avondpiek van een vast contract (`piek`).
    """
    heat = boiler.heat_w
    if not heat or piek:
        return None
    loopt = boiler.zon_draait and boiler.on
    # Zonder meting (net na een herstart) loopt een poging die liep door tot de meter er weer is, zoals een naloop.
    if surplus_w is None and loopt:
        return Decision(
            True, 0,
            t("Hij warmt op de zon; na de herstart wacht de coach op de meter."),
            plan=t("Vraagt hij niets, dan gaat de stroom er meteen weer af."),
            rule="zon-poging",
        )
    if surplus_w is None or surplus_w < heat:
        return None
    if not (boiler.zon_poging_mag or loopt):
        return None
    return Decision(
        True, 0,
        t("Er is {kw} zon over, genoeg voor het hele element. Wat de boiler nog aanneemt, komt uit de zon.",
          kw=_kw(surplus_w)),
        plan=t("Vraagt hij niets, dan gaat de stroom er meteen weer af."),
        rule="zon-poging",
    )


def boiler_zon_instelling(device: dict) -> dict:
    """De zondrempel van een boiler uit zijn instellingen (`boiler` bij het apparaat, v0.271.0).

    Leeg is zoals het was: geen eigen drempel, geen hysterese, geen naloop. Nul of negatief telt als leeg.
    """
    bron = device.get("boiler") if isinstance(device.get("boiler"), dict) else {}

    def getal(sleutel: str) -> float | None:
        try:
            waarde = float(bron.get(sleutel))
        except (TypeError, ValueError):
            return None
        return waarde if waarde > 0 else None

    naloop = getal("sun_overrun_min")
    return {
        "drempel_w": getal("sun_from_w"),
        "hysterese_w": getal("sun_hysteresis_w") or 0.0,
        "naloop": timedelta(minutes=naloop) if naloop else timedelta(0),
    }


def boiler_legionella_aan(device: dict) -> bool:
    """Of de beurt tegen legionella aan staat (v0.276.0): standaard aan, ook voor een boiler die er al stond."""
    bron = device.get("boiler") if isinstance(device.get("boiler"), dict) else {}
    return bron.get("legionella") is not False


def _euro2(value: float) -> str:
    """Een prijs per kWh in twee cijfers, zoals de bewoner zijn grens invult: "€ 0,14"."""
    return f"€ {getal(value, 2)}"


def gas_grens(gas_m3: float | None, rendement_pct: float | None, factor: float = 1.0) -> float | None:
    """Wat een kWh warm water uit de ketel kost, per kWh stroom in de boiler (v0.277.0), of None.

    De gasprijs per m³ gedeeld door `GAS_KWH_M3` maal het rendement van de ketel. `factor` is het verbruik gedeeld
    door verbruik plus stilstandverlies: in de boiler gaat meer dan er warm water uitkomt, en een ketel die direct
    verwarmt verliest dat niet. Zonder gasprijs of rendement niets; de coach vult geen rendement in.
    """
    if not gas_m3 or gas_m3 <= 0 or not rendement_pct or not 1 <= rendement_pct <= 110:
        return None
    return gas_m3 / (GAS_KWH_M3 * rendement_pct / 100.0) * max(0.0, min(1.0, factor))


def boiler_net_grens(device: dict, gas_m3: float | None, dynamisch: bool, factor: float = 1.0) -> float | None:
    """Van het net alleen onder deze prijs per kWh, of None (v0.277.0).

    Een bewoner van een klantwoning op 15-12-2026, via de eigenaar: "Bij laden van de boiler uit het net zou ik aan
    moeten kunnen geven wat het break-even punt is (€) tussen het opladen van de boiler en warm water maken met de
    cv-ketel." Alleen met een gascontract (`gas_m3`; zonder gas staat er geen ketel achter de boiler). Bij dynamisch
    gas met een rendement elke dag de gasprijs van die dag (`gas_grens`), anders de grens die de bewoner invulde. De
    coach past de grens nooit zelf aan.
    """
    if not gas_m3 or gas_m3 <= 0:
        return None
    bron = device.get("boiler") if isinstance(device.get("boiler"), dict) else {}

    def getal(sleutel: str) -> float | None:
        try:
            waarde = float(bron.get(sleutel))
        except (TypeError, ValueError):
            return None
        return waarde if waarde > 0 else None

    if dynamisch and (dag := gas_grens(gas_m3, getal("gas_efficiency"), factor)) is not None:
        return dag
    return getal("grid_below")


def boiler_zon(now: datetime, boiler: Boiler, surplus_w: float | None, piek: bool = False) -> Decision | None:
    """Aan op de zon van nu, of None als de zon het niet beslist (v0.271.0).

    Zonder eigen drempel alleen als de zon het hele element draagt, zoals het altijd was. Een bewoner
    van een klantwoning op 13-12-2026: "Als teruglevering minimaal x is, boiler aanzetten", met "een
    nalooptijd (als de teruglevering door een wolk onder de drempel komt, een bepaalde tijd door
    blijven gaan) en een hysterese op het drempelpunt." Met een lagere drempel komt de rest van het net.

    `surplus_w` is wat er naar het net zou gaan als deze boiler niet liep, dus zonder zijn eigen
    verbruik: anders at hij zijn eigen drempel op. Aan vanaf de drempel; draait hij al op de zon, dan
    pas uit onder de drempel min de hysterese, en dan nog de nalooptijd. In de avondpiek van een vast
    contract (`piek`, eis 4) komt er niets van het net bij: dan alleen het hele element op zon, zonder
    naloop.
    """
    heat = boiler.heat_w
    if not heat:
        return None
    # Zonder meting (net na een herstart) beslist de zon niets, behalve een naloop die al liep: die maakt
    # hij af, tot de tijd die in de opslag stond.
    if surplus_w is None:
        tot = boiler.zon_naloop_tot
        if tot is None or now >= tot or piek:
            return None
        return Decision(
            True, 0,
            t("De zon zakte onder je drempel; hij loopt nog tot {klok} door (nalooptijd).", klok=f"{tot:%H:%M}"),
            plan=t("Komt de zon voor die tijd terug boven je drempel, dan loopt hij gewoon door."),
            rule="zon-naloop",
        )
    drempel = float(boiler.zon_drempel_w) if boiler.zon_drempel_w else float(heat)
    if piek:
        drempel = max(drempel, float(heat))
    uit_grens = max(0.0, drempel - max(0.0, boiler.zon_hysterese_w))
    if surplus_w >= heat:
        return Decision(
            True, 0,
            t("Je levert op dit moment {kw} terug, genoeg om de boiler er helemaal op te laten draaien.",
              kw=_kw(surplus_w)),
            plan=t("Hij gaat uit zodra de boiler vol is of de zon wegvalt."),
            rule="zon",
        )
    if surplus_w >= drempel:
        return Decision(
            True, 0,
            t("Er is {kw} zon over, boven je drempel van {drempel} W, dus hij gaat aan. De rest komt van het net.",
              kw=_kw(surplus_w), drempel=f"{drempel:.0f}"),
            plan=t("Hij gaat uit zodra de boiler vol is of de zon onder je drempel zakt."),
            rule="zon-drempel",
        )
    if boiler.zon_draait and surplus_w >= uit_grens and not piek:
        return Decision(
            True, 0,
            t("Er is {kw} zon over. Hij blijft aan tot het onder {grens} W zakt.",
              kw=_kw(max(0.0, surplus_w)), grens=f"{uit_grens:.0f}"),
            plan=t("De rest komt van het net."),
            rule="zon-drempel",
        )
    if piek or not (boiler.zon_draait or boiler.zon_naloop_tot is not None):
        return None
    tot = boiler.zon_naloop_tot
    if tot is None and boiler.zon_naloop > timedelta(0):
        tot = echt_verder(now, boiler.zon_naloop)
    if tot is None or now >= tot:
        return None
    return Decision(
        True, 0,
        t("De zon zakte onder je drempel; hij loopt nog tot {klok} door (nalooptijd).", klok=f"{tot:%H:%M}"),
        plan=t("Komt de zon voor die tijd terug boven je drempel, dan loopt hij gewoon door."),
        rule="zon-naloop",
    )


def legionella_voor(now: datetime, aan: bool, heet_op: datetime | None) -> tuple[datetime, datetime] | None:
    """Van wanneer tot wanneer de beurt tegen legionella loopt, of None (v0.276.0).

    Aan de beurt na `LEGIONELLA_NA` sinds het vat voor het laatst helemaal heet was, en dan vóór het eind van
    `LEGIONELLA_RUIMTE` daarna. Elke keer dat het vat tussendoor vol was telt ook, dus wie de boiler gewoon gebruikt,
    merkt er niets van. Nooit heet gezien: nog niets, want dan zet de coach hem toch aan om te leren.
    """
    if not aan or heet_op is None:
        return None
    vanaf = echt_verder(heet_op, LEGIONELLA_NA)
    if _echt(now) < _echt(vanaf):
        return None
    return vanaf, echt_verder(vanaf, LEGIONELLA_RUIMTE)


def _boiler_legionella(
    now: datetime, prices: list[dict], tariff: Tariff, forecast: Forecast, boiler: Boiler,
    surplus_w: float | None,
) -> Decision | None:
    """De beurt tegen legionella (v0.276.0): aan op het goedkoopste moment binnen de ruimte, en dan tot vol.

    Boven de zondrempel, de voorrang bij zon en de avondpiek, zoals Nu opwarmen: wat er nodig is voor de gezondheid
    gaat voor. De avondpiek kiest hij alleen als de tijd anders te kort is, net als de klaar-tijd.
    """
    if boiler.heet_loopt:
        return Decision(
            True, 0,
            t("Het vat was een week niet helemaal heet. Hij warmt nu op tot het vat vol is, tegen legionella."),
            plan=t("Hij gaat uit zodra de boiler zelf afslaat."),
            rule="legionella",
        )
    if boiler.heet_voor is None or not boiler.heat_w or not boiler.vol_kwh:
        return None
    nodig = boiler_nodig(now, boiler, boiler.heet_voor, vers_telt=False) or 0.0
    nodig = max(nodig, boiler.heat_w / 1000.0 * LEGIONELLA_MIN.total_seconds() / 3600.0)
    duur = timedelta(hours=nodig / (boiler.heat_w / 1000.0))
    zin = t("Het vat was een week niet helemaal heet. Hij warmt nu op tot het vat vol is, tegen legionella.")
    if echte_duur(now, boiler.heet_voor) <= duur + BOILER_SPELING:
        return Decision(True, 0, zin, plan=t("Hij gaat uit zodra de boiler zelf afslaat."), rule="legionella")
    # Over de grens voor het net heen (v0.277.0): dit is voor de gezondheid, niet voor de prijs.
    alle = boiler_schijven(now, prices, tariff, forecast, replace(boiler, net_grens=None), surplus_w=surplus_w,
                           vanaf=boiler.heet_vanaf, tot=boiler.heet_voor)
    gekozen = goedkoopste(alle, nodig * BOILER_RUIM) if alle else []
    if gekozen and gekozen[0][0].start <= now < gekozen[0][0].end:
        return Decision(True, 0, zin, plan=t("Hij gaat uit zodra de boiler zelf afslaat."), rule="legionella")
    return None


def boiler_nodig(
    now: datetime, boiler: Boiler, deadline: datetime | None, vers_telt: bool = True
) -> float | None:
    """Hoeveel kWh er nog in moet om op de klaar-tijd vol te zijn.

    None zodra er iets ontbreekt dat gemeten hoort te zijn. Dan valt er niets
    te plannen en zegt `plan_boiler` dat, in plaats van met een aanname te
    gaan rekenen.

    Met `vers_telt` uit telt een net gemeten vol vat niet mee en komt eruit
    wat de som zégt dat er uit het vat is. Dat is de vraag die coach.py stelt
    als de boiler niets vroeg terwijl er stroom op stond: hoort dat zo, of is
    er iets met de stekker?

    De som: wat er uit het vat gaat sinds het voor het laatst vol was tot aan
    de klaar-tijd, begrensd op een heel vat, min wat er ondertussen al in ging.
    Zo telt zowel het douchen van gisteravond als de afkoeling van vannacht
    mee, en meer dan vol kan het nooit worden.
    """
    if boiler.vol_kwh is None:
        return None
    vanaf = boiler.vol_sinds or now
    al_in = max(0.0, boiler.kwh_sinds_vol)

    # Net gemeten dat het vat vol is: dan hoeft er niets bij, hoe de som ook
    # uitpakt. Een thermostaat heeft speling en neemt een bijvulling van een
    # paar procent toch niet aan; de coach die het tóch probeert ziet een
    # boiler die niets vraagt, noemt dat "vol", en begint opnieuw. Gezien op
    # 19-09-2026 in `boiler-nacht`: drie keer aan en uit binnen tien minuten,
    # met een valse melding dat er geen stroom liep. Bij het volgende
    # kijkmoment telt de som weer.
    if vers_telt and boiler_vers_vol(now, boiler):
        return 0.0

    # De som klopte niet (v0.280.0): een proef trok stroom terwijl hij "genoeg" zei. Dan een heel vat, zoals hieronder
    # zonder verbruik, tot er weer een vol vat gemeten is.
    if boiler.vat_onbekend:
        return max(0.0, boiler.vol_kwh - al_in)
    # Er ging meer in dan er in past (v0.280.0): dan was het vat ertussen vol, en weet de som niet meer waar hij staat.
    # Geen 0 maar een heel vat; de thermostaat neemt niet meer dan er past. In een klantwoning op 15-12-2026 gaf het
    # afkappen vóór het aftrekken twee dagen 0, bij een vat dat leegliep.
    if al_in > boiler.vol_kwh:
        return boiler.vol_kwh

    if boiler.verbruik_kwh_h is None:
        # Eén volle beurt gezien, maar nog niet hoe snel het vat leegloopt.
        # Dan het slechtste geval, een heel vat, want te vroeg opwarmen kost
        # een paar cent en te laat kost iemand zijn douche (eis 7). De
        # volgende volle beurt leert hem het echte getal.
        return max(0.0, boiler.vol_kwh - al_in)

    tot = deadline if deadline is not None and _echt(deadline) > _echt(now) else now
    uren = max(0.0, echte_uren(vanaf, tot))
    leeg = min(boiler.vol_kwh, uren * boiler.verbruik_kwh_h)
    return max(0.0, leeg - al_in)


def boiler_schijven(
    now: datetime,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    boiler: Boiler,
    *,
    surplus_w: float | None = None,
    vanaf: datetime | None = None,
    tot: datetime | None = None,
) -> list[Schijf]:
    """Elk blok tussen nu en de klaar-tijd, met wat een kWh erin kost.

    Eén schijf per blok en niet twee zoals bij de paal, want een boiler
    moduleert niet: hij staat aan op zijn eigen vermogen of hij staat uit. Wat
    er aan eigen zon onder valt maakt dat blok goedkoper en de rest komt van
    het net, en dat is precies wat `charge_cost` uitrekent.

    In de avondpiek telt alleen het deel dat de zon draagt (eis 4). Draagt de
    zon er niets, dan bestaat dat blok niet; de klaar-tijdregel in
    `plan_boiler` staat daar nog boven.
    """
    if boiler.heat_w is None or boiler.heat_w <= 0:
        return []
    blokken = prices or _vlakke_blokken(now, tot, tariff)
    if not blokken:
        return []

    begin = max(now, vanaf, key=_echt) if vanaf else now
    vermogen_kw = boiler.heat_w / 1000.0
    uit: list[Schijf] = []
    for rij in blokken:
        if _echt(rij["end"]) <= _echt(begin) or (tot is not None and _echt(rij["start"]) >= _echt(tot)):
            continue
        van = max(rij["start"], begin, key=_echt)
        tot_blok = min(rij["end"], tot, key=_echt) if tot is not None else rij["end"]
        # Echte uren, zoals bij de paal (`schijven`).
        deel = echte_uren(van, tot_blok)
        if deel <= 0:
            continue

        past_kwh = vermogen_kw * deel
        nu_blok = _echt(rij["start"]) <= _echt(now) < _echt(rij["end"])
        if nu_blok and surplus_w is not None:
            over = max(0.0, surplus_w) / 1000.0 * deel
        else:
            over = overschot_tussen(forecast, van, tot_blok)

        terug = rij.get("feed_in")
        if terug is None:
            terug = tariff.feed_in

        boven_grens = boiler.net_grens is not None and rij["price"] > boiler.net_grens
        # De speling hoogstens de helft van het blok (v0.288.0): met een restje van seconden (om xx:59:53) was
        # `past_kwh - SCHIJF_MINIMUM` negatief, en telde een blok zonder zon als zon. In een klantwoning op 20-12-2026
        # ging de boiler zo elk uur een minuut aan, boven de grens voor het net, en de batterij mee naar standby.
        speling = min(SCHIJF_MINIMUM, past_kwh / 2.0)
        if (piek_dicht(prices) and in_evening_peak(rij["start"])) or boven_grens:
            # Alleen zon, en alleen als die het hele vermogen draagt: een
            # boiler die voor de helft van het net loopt belast de aansluiting
            # in het uur waarin dat niet hoort. Boven de grens voor het net (v0.277.0) net zo: daar maakt de ketel
            # het warme water goedkoper, en zon mag altijd.
            if over < past_kwh - speling or (terug is None and not boven_grens):
                continue
            if terug is None:
                terug = 0.0
            uit.append(Schijf(rij["start"], rij["end"], terug, past_kwh, "zon", past_kwh))
            continue

        if terug is None:
            prijs, zon_kwh = rij["price"], 0.0
        else:
            prijs = charge_cost(
                boiler.heat_w, over / deel * 1000.0 if deel else 0.0, rij["price"], terug
            )
            zon_kwh = min(over, past_kwh)
        soort = "zon" if zon_kwh >= past_kwh - speling else ("vloer" if zon_kwh > SCHIJF_MINIMUM else "net")
        uit.append(Schijf(rij["start"], rij["end"], prijs, past_kwh, soort, zon_kwh))
    return uit


def _boiler_echt_goedkoper(later: Schijf, nu: Schijf, prices: list[dict], tariff: Tariff,
                           now: datetime, tot: datetime | None) -> bool:
    """Of een later blok echt goedkoper is dan het blok van nu, voor een boiler die al loopt (v0.307.0).

    Echt goedkoper is: de som vindt hem goedkoper, en dat komt door het net (zijn prijs van het net is lager) of door
    zon die er echt is, minstens `ZON_AANDEEL` van wat in het blok past. Een restje verwachte zon is geen reden om een
    lopende beurt te stoppen.
    """
    if later.price >= nu.price:
        return False
    if later.zon_kwh >= ZON_AANDEEL * later.kwh:
        return True
    rijen = prices or _vlakke_blokken(now, tot, tariff)
    net = {_echt(r["start"]): r.get("price") for r in rijen}
    p_later, p_nu = net.get(_echt(later.start)), net.get(_echt(nu.start))
    if p_later is None or p_nu is None:
        return True
    return p_later < p_nu


def plan_boiler(
    now: datetime,
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    window: Window,
    boiler: Boiler,
    surplus_w: float | None = None,
) -> Decision:
    """Of er nu stroom op de boiler hoort te staan.

    Van boven naar beneden: het schema, wat hij op dit moment meet, wat hij
    nog niet weet, de klaar-tijd, de zon van nu, en dan pas de vergelijking
    van alle blokken tot de klaar-tijd.

    `charge` betekent hier: stroom erop.
    """
    # Zonder schema stuurt de coach niet, en dan hoort de stroom erop te
    # blijven staan. Een boiler die uit blijft omdat niemand hem aanstuurt is
    # het ergste wat er kan gebeuren; dan is de eigen thermostaat weer de baas,
    # precies zoals vóór de coach.
    if not window.enabled:
        return Decision(
            True, 0,
            t("Het schema van deze boiler staat uit, dus de coach stuurt hem niet en laat de stroom erop staan."),
            plan=t("Zet het schema aan met een tijd waarop er warm water moet zijn, dan zoekt hij de goedkoopste uren."),
            rule="schema-uit",
        )

    einde = window.deadline

    # Gemeten: er staat stroom op en hij trekt niets meer. Dan is het vat vol,
    # en dat is het enige moment waarop de coach dat zeker weet.
    if boiler.full:
        return Decision(
            False, 0,
            t("Het vat is vol: er stond stroom op en hij vroeg niets meer."),
            plan=(
                t("De volgende keer verwarmt hij op de goedkoopste uren vóór {wanneer}.", wanneer=_dag_klok(einde, now))
                if einde is not None else t("Hij houdt in de gaten wanneer er weer warmte bij moet.")
            ),
            rule="full",
        )

    # Nu opwarmen (v0.276.0): de bewoner wil nu warm water. Stroom erop tot het vat vol is, over de prijs, de voorrang,
    # de zondrempel en de avondpiek heen, zoals Snelladen bij de auto. De eigenaar op 15-12-2026: "Nu vol laden is
    # gewoon direct gas erop."
    if boiler.nu_vol:
        return Decision(
            True, 0,
            t("Je vroeg om nu op te warmen. Hij blijft aan tot het vat vol is."),
            plan=t("Daarna volgt hij weer het schema."),
            rule="nu-opwarmen",
        )

    nodig = boiler_nodig(now, boiler, einde)

    # Boven de grens voor het net (v0.277.0): geen proef, geen klaar-tijd en geen drempelbeurt van het net; alleen zon
    # die het hele element draagt. Daar maakt de ketel het warme water goedkoper.
    rij_nu = price_now(prices, now)
    prijs_nu = rij_nu["price"] if rij_nu is not None else tariff.buy
    duur_net = boiler.net_grens is not None and prijs_nu is not None and prijs_nu > boiler.net_grens

    # Net gekeken en het vat was vol: dan hoeft er niets, ook niet als de coach
    # verder nog weinig van deze boiler weet. Zonder deze regel stond een
    # boiler die bij het installeren toevallig vol was elke vijf minuten aan en
    # uit; gezien op 19-09-2026 in `boiler-leert`.
    vers_vol = boiler_vers_vol(now, boiler)
    piek_nu = piek_dicht(prices) and in_evening_peak(now)

    # De eerste keer weet hij niets: geen vermogen en geen vol vat. Dan niet
    # rekenen maar meten. Zodra er één volle beurt in zit kan hij plannen,
    # ook zonder te weten hoe snel het leegloopt; zie `boiler_nodig`.
    if boiler.heat_w is None or nodig is None:
        if vers_vol:
            if (poging := _boiler_zon_poging(now, boiler, surplus_w, piek_nu)) is not None:
                return poging
            return Decision(
                False, 0,
                t("Het vat was net nog vol, dus er hoeft niets bij. Zodra er een keer warmte in moet meet de coach hoeveel hij trekt."),
                plan=t("Tot die tijd kijkt hij af en toe of het vat nog warm is."),
                rule="genoeg",
            )
        return Decision(
            True, 0,
            t("De coach weet nog niet hoeveel deze boiler trekt en hoe lang hij erover doet, dus hij zet hem aan en meet het."),
            plan=t("Zodra het vat een keer vol is geweest kent hij de opwarmtijd en kiest hij zelf de goedkoopste uren."),
            rule="leren",
        )

    # Even kijken of het vat nog warm is. Kost niets zolang het vol is: dan
    # vraagt de boiler geen stroom. Dit staat boven het plannen omdat het
    # het antwoord geeft waar dat plan op rekent: met de stroom eraf weet de
    # coach niets, en dan is kijken het eerste wat je doet.
    if boiler.proef_nodig and not duur_net:
        return Decision(
            True, 0,
            t("Even kijken of er nog warm water is: met de stroom eraf kan de boiler niet zeggen dat hij warmte wil."),
            plan=t("Vraagt hij niets, dan gaat de stroom er meteen weer af."),
            rule="proef",
        )

    # Er staat stroom op en er komt niets: dan is er iets met de stekker of de
    # schakelaar, en dan heeft aanzetten geen zin. De coach zegt het (in
    # coach.py) en probeert het bij het volgende kijkmoment opnieuw, in plaats
    # van elke vijf minuten een relais om te gooien.
    if boiler.vergeefs >= BOILER_VERGEEFS:
        return Decision(
            False, 0,
            t("De coach zet de boiler wel aan, maar er loopt geen stroom. Kijk of de stekker en de schakelaar doen wat ze horen te doen."),
            plan=t("Hij probeert het over een paar uur opnieuw."),
            rule="geen-stroom",
        )

    # Een week niet helemaal heet: de beurt tegen legionella (v0.276.0), ook als er genoeg warm water in zit.
    legionella = _boiler_legionella(now, prices, tariff, forecast, boiler, surplus_w)
    if legionella is not None:
        return legionella

    if nodig <= max(SCHIJF_MINIMUM, BOILER_KRUIMEL * boiler.vol_kwh):
        # Te weinig om voor aan te zetten: het vat is zo goed als vol en de
        # thermostaat zou de warmte niet eens aannemen. Behalve op de zon (v0.302.0): dan beslist de thermostaat.
        if (poging := _boiler_zon_poging(now, boiler, surplus_w, piek_nu)) is not None:
            return poging
        return Decision(
            False, 0,
            t("Er zit genoeg warm water in voor {wanneer}.", wanneer=_wanneer(einde, now)) if einde is not None
            else t("Er zit genoeg warm water in."),
            plan=t("Hij kijkt af en toe of dat nog zo is."),
            rule="genoeg",
        )

    minuten = (nodig / (boiler.heat_w / 1000.0)) * 60.0 if boiler.heat_w else 0.0
    duur = timedelta(minutes=minuten)

    # De klaar-tijd is heilig (eis 2), en gaat over de avondpiek en over de
    # prijs heen.
    # Behalve boven de grens voor het net (v0.277.0): dan maakt de ketel het warme water.
    if einde is not None and echte_duur(now, einde) <= duur + BOILER_SPELING and not duur_net:
        return Decision(
            True, 0,
            t(
                "Er moet nog ongeveer {duur} verwarmd worden en om {wanneer} "
                "hoort er warm water te zijn, dus hij gaat nu aan.",
                duur=_duur(minuten),
                wanneer=_wanneer(einde, now),
            ),
            plan=t("Hij gaat uit zodra de boiler zelf afslaat."),
            rule="deadline",
        )

    # De zon van nu. De eigenaar op 19-09-2026: vullen met wat er over is, want het
    # vat is de goedkoopste plek om overschot in te stoppen en hij slaat zelf
    # af zodra hij vol is. Sinds v0.271.0 ook vanaf een eigen drempel, met hysterese en naloop.
    zon = boiler_zon(now, boiler, surplus_w, piek=piek_nu or duur_net)
    if zon is not None:
        return zon

    alle = boiler_schijven(
        now, prices, tariff, forecast, boiler,
        surplus_w=surplus_w,
        vanaf=window.opens,
        tot=einde,
    )
    if boiler.net_grens is not None and (duur_net or not alle):
        # Geen uur onder de grens (v0.277.0), of het uur van nu erboven en niet gekozen: de ketel.
        gekozen_grens = goedkoopste(alle, nodig * BOILER_RUIM) if alle else []
        nu_gekozen = bool(gekozen_grens) and gekozen_grens[0][0].start <= now < gekozen_grens[0][0].end
        if not nu_gekozen and (duur_net or boiler_schijven(
                now, prices, tariff, forecast, replace(boiler, net_grens=None), surplus_w=surplus_w,
                vanaf=window.opens, tot=einde)):
            later = [s for s, _kwh in gekozen_grens if s.start > now]
            return Decision(
                False, 0,
                (t("Stroom kost nu {prijs}, boven je grens van {grens}. De ketel maakt het warme water.",
                   prijs=_euro2(prijs_nu), grens=_euro2(boiler.net_grens)) if duur_net
                 else t("Er is geen uur onder je grens van {grens}. De ketel maakt het warme water.",
                        grens=_euro2(boiler.net_grens))),
                plan=(t("Hij verwarmt {wanneer}, voor {klaar}: dan is stroom goedkoper dan je grens.",
                        wanneer=_dag_om(later[0].start, now), klaar=_dag_klok(einde, now)) if later and einde is not None
                      else t("Hij verwarmt {wanneer}, als stroom goedkoper is dan je grens.", wanneer=_dag_om(later[0].start, now))
                      if later else t("Met zon die het hele element draagt gaat hij wel aan.")),
                rule="gasgrens",
                starts_at=later[0].start.isoformat() if later else None,
                # Voor de vooruitblik (v0.295.0): de uren onder de grens die hij al koos. Zonder die blokken stond er
                # niets zolang het uur van nu boven de grens zat, ook als de nacht al gekozen was.
                blokken=[{"start": s.start.isoformat(), "end": s.end.isoformat(), "kwh": round(kwh, 3)}
                         for s, kwh in gekozen_grens if s.end > now] or None,
            )
    if not alle:
        return Decision(
            False, 0,
            (
                t("De prijzen tot {wanneer} zijn nog niet bekend, dus hij wacht.", wanneer=_wanneer(einde, now))
                if einde is not None else t("De prijzen zijn nog niet bekend, dus hij wacht.")
            ),
            plan=t("Zodra ze er zijn kiest hij de goedkoopste uren. De klaar-tijd blijft het vangnet."),
            rule="wait-for-prices",
        )

    gekozen = goedkoopste(alle, nodig * BOILER_RUIM)
    if not gekozen:
        return Decision(
            False, 0, t("Er hoeft niets bij."), rule="genoeg",
        )

    eerste = gekozen[0][0]
    # Het hele plan, voor de vooruitblik (v0.133.0).
    blokken = [{"start": s.start.isoformat(), "end": s.end.isoformat(), "kwh": round(kwh, 3)} for s, kwh in gekozen]
    if eerste.start <= now < eerste.end:
        return Decision(
            True, 0,
            t("Dit is een van de goedkoopste uren tot {wanneer}, dus hij verwarmt nu.", wanneer=_wanneer(einde, now))
            if einde is not None else t("Dit is een van de goedkoopste uren, dus hij verwarmt nu."),
            plan=t("Hij gaat uit zodra de boiler zelf afslaat."),
            rule="cheapest-hour",
            blokken=blokken,
        )

    # Een beurt die op een goedkoop uur loopt maakt hij af zolang het uur dat de som nu kiest niet echt goedkoper is
    # (v0.307.0). Bij een vast contract kost elk uur van het net hetzelfde, en hing de keuze aan een restje verwachte
    # zon van een honderdste kWh die de ene minuut wel overbleef en de volgende niet: in het virtuele huis ging de
    # boiler zo tussen 09:44 en 12:16 twaalf keer aan en uit. De eigenaar op 01-01-2027: "Het relais hoort niet om de
    # paar minuten te schakelen".
    if boiler.net_loopt and boiler.on:
        nu_schijf = next((s for s in alle if s.start <= now < s.end), None)
        if nu_schijf is not None and not _boiler_echt_goedkoper(eerste, nu_schijf, prices, tariff, now, einde):
            return Decision(
                True, 0,
                t("Hij verwarmt al, en later is het niet echt goedkoper, dus hij maakt deze beurt af."),
                plan=t("Hij gaat uit zodra de boiler zelf afslaat."),
                rule="cheapest-hour",
                blokken=blokken,
            )

    return Decision(
        False, 0,
        t("Hij verwarmt {wanneer}: dan is het het goedkoopst.", wanneer=_dag_om(eerste.start, now))
        + (" " + t("Er moet ongeveer {duur} bij.", duur=_duur(minuten)) if minuten >= 1 else ""),
        plan=(
            t("Op tijd vol voor {wanneer}.", wanneer=_dag_klok(einde, now)) if einde is not None
            else t("Hij houdt het vat op peil.")
        ),
        rule="wait-for-cheap",
        starts_at=eerste.start.isoformat(),
        blokken=blokken,
    )


# Hoeveel klaar-tijden na deze de vooruitblik nog vooruit rekent (v0.295.0).
BOILER_LATER_MAX = 4


def boiler_later(
    prices: list[dict],
    tariff: Tariff,
    forecast: Forecast,
    boiler: Boiler,
    deadline: datetime,
    days: dict[int, DayWindow],
    vol_op_deadline: bool = True,
) -> list[dict]:
    """De beurten voor de klaar-tijden na `deadline`, alleen voor de vooruitblik (v0.295.0).

    Het plan van nu loopt tot de eerstvolgende klaar-tijd. Een bewoner met 09:00 en 17:30 zag om 14:00 dus niets van de
    goedkope nacht, die bij 09:00 hoort. Hier per volgende klaar-tijd dezelfde som als in `plan_boiler`: wat er tot de
    volgende uit gaat (`boiler_nodig`), op de goedkoopste uren ertussen (`boiler_schijven`, met de grens voor het net).
    Het vat is op de vorige klaar-tijd vol als daar een beurt voor gepland is (`vol_op_deadline`); zo niet, zoals boven de
    grens voor het net, dan staat het er zoals nu, en moet er voor de volgende meer bij. Zolang er prijzen zijn, en hooguit `BOILER_LATER_MAX` klaar-tijden.
    Het besluit van nu verandert hier niet door. Elk blok zegt voor welke klaar-tijd het is (`voor`).
    """
    if boiler.vol_kwh is None or not boiler.heat_w or not prices:
        return []
    eind_prijzen = max((_echt(r["end"]) for r in prices), default=None)
    uit: list[dict] = []
    vorige = deadline
    for _ in range(BOILER_LATER_MAX):
        if eind_prijzen is None or _echt(vorige) >= eind_prijzen:
            break
        volgend = resolve_window(vorige + timedelta(minutes=1), days)
        if not volgend.enabled or volgend.deadline is None or volgend.deadline <= vorige:
            break
        vol = replace(boiler, full=None, on=False, proef_nodig=False, vergeefs=0, nu_vol=False, zon_draait=False,
                      zon_naloop_tot=None)
        if vol_op_deadline or vorige != deadline:
            vol = replace(vol, vol_sinds=vorige, kwh_sinds_vol=0.0, vat_onbekend=False)
        nodig = boiler_nodig(vorige, vol, volgend.deadline, vers_telt=False)
        if nodig is not None and nodig > max(SCHIJF_MINIMUM, BOILER_KRUIMEL * boiler.vol_kwh):
            alle = boiler_schijven(vorige, prices, tariff, forecast, vol, vanaf=volgend.opens, tot=volgend.deadline)
            for s, kwh in goedkoopste(alle, nodig * BOILER_RUIM) if alle else []:
                uit.append({"start": s.start.isoformat(), "end": s.end.isoformat(), "kwh": round(kwh, 3),
                            "voor": volgend.deadline.isoformat()})
        vorige = volgend.deadline
    return uit


def boiler_later_zin(decision: Decision, later: list[dict], now: datetime) -> Decision:
    """De zin van `gasgrens` als er voor deze klaar-tijd niets onder de grens ligt, maar wel voor een latere (v0.303.0).

    In een klantwoning stond op 29-12-2026 om 17:05 "Met zon die het hele element draagt gaat hij wel aan.", terwijl de
    vooruitblik zes blokken van de nacht toonde voor 06:45 de volgende ochtend. Dan noemt de zin het eerste daarvan.
    `later` is wat `boiler_later` gaf. Elk ander besluit blijft zoals het is.
    """
    if decision.rule != "gasgrens" or decision.blokken or not later:
        return decision
    blokken = sorted(
        ((datetime.fromisoformat(b["start"]), datetime.fromisoformat(b["voor"]) if b.get("voor") else None)
         for b in later if b.get("start")),
        key=lambda paar: _echt(paar[0]),
    )
    blokken = [(start, voor) for start, voor in blokken if _echt(start) > _echt(now)]
    if not blokken:
        return decision
    start, voor = blokken[0]
    # "vannacht om 00:00" en niet "morgen om 00:00" als het nu avond is: sinds v0.304.0 in `_dag_om` zelf.
    wanneer = _dag_om(start, now)
    plan = (t("Hij verwarmt {wanneer}, voor {klaar}: dan is stroom goedkoper dan je grens.",
              wanneer=wanneer, klaar=_dag_klok(voor, now)) if voor is not None
            else t("Hij verwarmt {wanneer}, als stroom goedkoper is dan je grens.", wanneer=wanneer))
    return replace(decision, plan=plan)


# --- De airco (v0.119.0) ------------------------------------------------------
#
# De eigenaar op 14-10-2026: "hij moet de airco aan zetten als er overschot is en
# als de temperatuur nog niet bereikt is. Hij mag trouwens wel de temperatuur
# instellen en de modus wijzigen van verwarmen en koelen. De klant stelt gewoon op
# de kaart in welke temperatuur het moet zijn." En na v0.119.0, die hem ook op een
# goedkoop uur aanzette: "de airco moet alleen bijverwarmen of koelen bij
# overschot he! niet gewoon aan om de temperatuur te regelen", en meteen daarna:
# "goedkoop uur mag de bewoner zelf kiezen dus 3 opties of op zon of goedkope uren
# of beide." Standaard dus alleen op zon (`AIRCO_AAN_OP`, v0.119.1). Goedkoop is
# elk uur onder het gemiddelde van die dag. Zet de bewoner hem zelf aan of uit,
# dan blijft de coach er de rest van de dag vanaf (dat laatste in coach.py,
# `_one_airco`).
#
# De coach verzint geen temperatuur en schuift er niet mee: hij zet de
# temperatuur die de bewoner koos op de airco, kiest verwarmen of koelen, en zet
# hem aan of uit. Hoe hard hij draait en wanneer hij op temperatuur stilvalt is
# aan de airco zelf. Zie docs/airco.md.

# De marge rond de gewenste temperatuur als de airco zelf geen stap noemt
# (`target_temp_step`): de stap die Home Assistant zelf neemt voor een
# thermostaat in graden Celsius. Binnen die marge is de kamer op temperatuur, en
# zo wisselt hij niet tussen verwarmen en koelen om een tiende graad.
AIRCO_STAP_C = 0.5

# De standen van een airco, zoals de kaart ze leest (het contract, entiteit.py).
AIRCO_STANDEN = ("zon", "goedkoop", "op_temperatuur", "uit", "bewoner", "pauze", "geen_meting")

# Waarop de bewoner hem aan laat gaan; de eerste is de standaard.
AIRCO_AAN_OP = ("zon", "goedkoop", "beide")


@dataclass
class Airco:
    """Hoe een airco er deze ronde bij staat, voor `plan_airco`."""

    # Staat hij aan, en in welke stand ("heat", "cool", ...). Uit is `modus` None.
    aan: bool
    modus: str | None
    # De temperatuur in de kamer en wat de bewoner wil, in graden.
    kamer_c: float | None
    doel_c: float | None
    stap_c: float = AIRCO_STAP_C
    # Wat hij trekt als hij draait: van het typeplaatje, of gemeten.
    vermogen_w: float | None = None
    kan_verwarmen: bool = True
    kan_koelen: bool = True
    # Waarop de bewoner hem aan laat gaan: "zon", "goedkoop" of "beide".
    aan_op: str = "zon"
    # Sinds wanneer de coach hem aanzette, en waarom ("zon" of "goedkoop"). None
    # als de coach hem niet aanzette: dan zet de coach hem ook niet uit.
    coach_sinds: datetime | None = None
    coach_reden: str | None = None


@dataclass
class AircoBesluit:
    """Wat de coach met een airco doet.

    `aan` True is aanzetten (in `modus`), False is uitzetten, None is niets doen.
    """

    aan: bool | None
    modus: str | None
    stand: str
    reason: str
    rule: str


def _graden(waarde: float) -> str:
    """Een temperatuur zoals het paneel hem schrijft: 21 °C, 21,5 °C."""
    tekst = getal(waarde, 1).rstrip("0").rstrip(".,")
    return f"{tekst} °C"


def _kw(watt: float) -> str:
    return f"{getal(watt / 1000, 1)} kW"


def airco_goedkoop(prices: list[dict], now: datetime) -> tuple[bool, float | None, float | None]:
    """Of dit uur onder het gemiddelde van vandaag ligt, met de prijs en dat gemiddelde.

    Alleen bij een prijslijst (een dynamisch contract); een vast contract heeft
    er geen (`_prices` in coach.py) en dan is geen enkel uur goedkoper. Ook een
    dag waarop elk uur even duur is heeft geen uur onder het gemiddelde.
    """
    vandaag = [float(rij["price"]) for rij in prices if rij["start"].date() == now.date()]
    rij = price_now(prices, now)
    if not vandaag or rij is None:
        return False, None, None
    gemiddeld = sum(vandaag) / len(vandaag)
    prijs = float(rij["price"])
    return prijs < gemiddeld - 1e-9, prijs, gemiddeld


def airco_nodig(airco: Airco) -> str | None:
    """Welke stand de kamer nodig heeft: "heat", "cool", of None als hij op temperatuur is.

    Loopt hij al, dan geldt zijn eigen stand tot de gewenste temperatuur, zonder
    marge: de coach wisselt nooit terwijl hij draait. Staat hij uit, dan pas
    buiten de marge van één stap.
    """
    if airco.kamer_c is None or airco.doel_c is None:
        return None
    if airco.aan and airco.modus in ("heat", "cool"):
        if airco.modus == "heat":
            return "heat" if airco.kamer_c < airco.doel_c else None
        return "cool" if airco.kamer_c > airco.doel_c else None
    if airco.doel_c - airco.kamer_c >= airco.stap_c and airco.kan_verwarmen:
        return "heat"
    if airco.kamer_c - airco.doel_c >= airco.stap_c and airco.kan_koelen:
        return "cool"
    return None


def plan_airco(
    now: datetime, prices: list[dict], airco: Airco, surplus_w: float | None = None
) -> AircoBesluit:
    """Of de airco nu aan hoort: met zon over of op een goedkoop uur, zoals de bewoner koos.

    Alleen als de kamer het nodig heeft, en nooit "gewoon aan" om de temperatuur
    te houden: zonder zon over (of een goedkoop uur, als de bewoner dat koos) gaat
    hij niet aan, wat het in de kamer ook is. `surplus_w` is wat er naar het net
    zou gaan als deze airco uit stond (valkuil 2 bij de boiler: anders eet hij
    zijn eigen overschot op en zet hij zichzelf uit). De bewoner die zelf
    schakelde en de pauze staan in coach.py, want die gaan over wat er gebeurde
    en niet over de som.
    """
    eigen = airco.coach_sinds is not None and airco.aan
    if airco.kamer_c is None or airco.doel_c is None:
        return AircoBesluit(
            aan=False if eigen else None, modus=None, stand="geen_meting", rule="geen-meting",
            reason=t("De coach weet de temperatuur in de kamer niet, dus hij laat de airco met rust."),
        )

    nodig = airco_nodig(airco)
    op_zon = airco.aan_op in ("zon", "beide")
    op_prijs = airco.aan_op in ("goedkoop", "beide")
    zon = (
        op_zon and airco.vermogen_w is not None and airco.vermogen_w > 0
        and surplus_w is not None and surplus_w >= airco.vermogen_w
    )
    goedkoop, prijs, gemiddeld = airco_goedkoop(prices, now) if op_prijs else (False, None, None)
    doel = _graden(airco.doel_c)
    kamer = _graden(airco.kamer_c)

    def waarom(werk: str) -> str:
        if zon:
            return t(
                "Er is {kw} zon over. Hij {werk} naar {doel}; het is nu {kamer}.",
                kw=_kw(surplus_w), werk=werk, doel=doel, kamer=kamer,
            )
        return t(
            "Stroom kost nu {prijs}, onder het gemiddelde van vandaag ({gemiddeld}). "
            "Hij {werk} naar {doel}; het is nu {kamer}.",
            prijs=_euro(prijs), gemiddeld=_euro(gemiddeld), werk=werk, doel=doel, kamer=kamer,
        )

    if eigen:
        if zon or goedkoop:
            stand = "zon" if zon else "goedkoop"
            if not nodig:
                return AircoBesluit(
                    aan=None, modus=airco.modus, stand="op_temperatuur", rule="op-temperatuur",
                    reason=t("Het is {kamer}, en je wilt {doel}. De airco houdt het zo.", kamer=kamer, doel=doel),
                )
            return AircoBesluit(
                aan=None, modus=airco.modus, stand=stand, rule=stand,
                reason=waarom(t("verwarmt") if airco.modus == "heat" else t("koelt")),
            )
        # Een wolk: hij blijft even aan, want een airco gaat niet graag steeds
        # aan en uit. Dezelfde tien minuten als de paal (`MIN_RUN_MINUTES`).
        if echte_duur(airco.coach_sinds, now) < timedelta(minutes=MIN_RUN_MINUTES):
            stand = airco.coach_reden if airco.coach_reden in ("zon", "goedkoop") else "zon"
            return AircoBesluit(
                aan=None, modus=airco.modus, stand=stand, rule="hold",
                reason=(
                    t("Er is even minder zon. Hij blijft nog even aan: een airco gaat niet graag steeds aan en uit.")
                    if stand == "zon" else
                    t("Hij blijft nog even aan: een airco gaat niet graag steeds aan en uit.")
                ),
            )
        return AircoBesluit(
            aan=False, modus=None, stand="uit", rule="uit",
            reason=(
                t("Het goedkope uur is voorbij, dus de coach zet hem uit.")
                if airco.coach_reden == "goedkoop" else
                t("Er is geen zon meer over, dus de coach zet hem uit.")
            ),
        )

    if nodig is None:
        return AircoBesluit(
            aan=None, modus=None, stand="op_temperatuur", rule="op-temperatuur",
            reason=t("Het is {kamer}, en je wilt {doel}. Er hoeft niets te gebeuren.", kamer=kamer, doel=doel),
        )
    werk = t("verwarmen") if nodig == "heat" else t("koelen")
    if zon or goedkoop:
        # Niet "hij gaat verwarmen": dat klopt pas als hij aan is, en een
        # opdracht kan in de cloud blijven hangen (v0.205.0).
        stand = "zon" if zon else "goedkoop"
        if zon:
            reden = t(
                "Er is {kw} zon over. De coach zet hem aan om te {werk} naar {doel}; het is nu {kamer}.",
                kw=_kw(surplus_w), werk=werk, doel=doel, kamer=kamer,
            )
        else:
            reden = t(
                "Stroom kost nu {prijs}, onder het gemiddelde van vandaag ({gemiddeld}). "
                "De coach zet hem aan om te {werk} naar {doel}; het is nu {kamer}.",
                prijs=_euro(prijs), gemiddeld=_euro(gemiddeld), werk=werk, doel=doel, kamer=kamer,
            )
        return AircoBesluit(aan=True, modus=nodig, stand=stand, rule=stand, reason=reden)
    if not op_zon:
        return AircoBesluit(
            aan=None, modus=None, stand="uit", rule="wacht",
            reason=(
                t(
                    "Het is {kamer}, en je wilt {doel}. Hij gaat {werk} op een uur onder het gemiddelde van vandaag.",
                    kamer=kamer, doel=doel, werk=werk,
                )
                if prices else
                t(
                    "Het is {kamer}, en je wilt {doel}. Je koos goedkope uren, maar bij een vast contract "
                    "kost elk uur hetzelfde. Kies zon of beide, dan gaat hij aan als er zon over is.",
                    kamer=kamer, doel=doel,
                )
            ),
        )
    if airco.vermogen_w is None or airco.vermogen_w <= 0:
        return AircoBesluit(
            aan=None, modus=None, stand="geen_meting", rule="geen-vermogen",
            reason=t(
                "De coach weet niet hoeveel de airco trekt, dus ook niet wanneer er genoeg zon voor is. "
                "Vul het vermogen van het typeplaatje in bij Apparaten; met een vermogenssensor ziet hij "
                "het ook zodra de airco een keer gedraaid heeft."
            ),
        )
    wanneer = (
        t("zodra er {kw} zon over is, of op een uur onder het gemiddelde van vandaag", kw=_kw(airco.vermogen_w))
        if op_prijs and prices
        else t("zodra er {kw} zon over is", kw=_kw(airco.vermogen_w))
    )
    return AircoBesluit(
        aan=None, modus=None, stand="uit", rule="wacht",
        reason=t("Het is {kamer}, en je wilt {doel}. Hij gaat {werk} {wanneer}.", kamer=kamer, doel=doel, werk=werk, wanneer=wanneer),
    )


# --- De herinnering om de auto aan te sluiten (v0.212.0) ---------------------------------------------
#
# In een klantwoning werd de bus op 08-11-2026 vergeten aan te sluiten. De eigenaar op 09-11-2026: "altijd
# om x uur een notificatie sturen als auto onder x% is", en een slimme: "zelflerend obv rij- of laadgedrag".
# Twee standen per paal: vast (een tijd en een drempel) en slim (de drempel is wat de auto op die weekdag
# meestal verbruikt, plus een reserve). Standaard uit.

HERINNERING_STANDEN = ("uit", "vast", "slim")
HERINNERING_STANDAARD: dict[str, Any] = {"mode": "uit", "time": "21:00", "below_percent": 50, "reserve_percent": 10}
# Over hoeveel dagen het verbruik onthouden wordt: acht weken, dus acht van elke weekdag.
HERINNERING_DAGEN = 56
# Onder zoveel gemeten dagen geldt ook in de slimme stand de vaste drempel.
HERINNERING_LEREN = 7
# Een weekdag met minder metingen dan dit neemt alle dagen samen.
HERINNERING_PER_WEEKDAG = 2
# Een dag telt als de accustand er zo lang van te lezen was. Een dag waarop de integratie van de auto
# halverwege wegviel, zegt niets over wat hij reed.
HERINNERING_HELE_DAG = timedelta(hours=18)
# Een stijging van zoveel procent of meer is laden, aan de paal of ergens anders. Wat minder stijgt is ruis
# van de auto (49, 50, 49) en telt niet als laden en niet nog eens als verbruik.
HERINNERING_LADEN = 2.0
# Een drukke dag: het 80e percentiel van wat de auto op die weekdag verbruikte.
HERINNERING_PERCENTIEL = 0.8
# Haalt de coach de klaar-tijd niet meer vanaf de gewone tijd, dan een half uur vóór het laatste moment.
HERINNERING_VOOR = timedelta(minutes=30)
# Na zoveel tijd na het moment geen herinnering meer, zoals na een herstart midden in de nacht.
HERINNERING_TE_LAAT = timedelta(hours=3)


def herinnering_instelling(device: dict[str, Any] | None) -> dict[str, Any]:
    """De herinnering van een paal, met de standaard voor wat er niet staat."""
    eigen = (device or {}).get("reminder")
    uit = dict(HERINNERING_STANDAARD)
    if isinstance(eigen, dict):
        if eigen.get("mode") in HERINNERING_STANDEN:
            uit["mode"] = eigen["mode"]
        if isinstance(eigen.get("time"), str) and eigen["time"]:
            uit["time"] = eigen["time"]
        for sleutel, laag, hoog in (("below_percent", 1, 100), ("reserve_percent", 0, 100)):
            try:
                uit[sleutel] = max(laag, min(hoog, float(eigen[sleutel])))
            except (KeyError, TypeError, ValueError):
                pass
    return uit


def autoverbruik_bij(rec: dict[str, Any] | None, soc: float, nu: datetime) -> dict[str, Any]:
    """Het verbruik van de auto van vandaag bijwerken met de accustand van nu.

    Elke daling telt, elke stijging van `HERINNERING_LADEN` of meer is laden en telt niet. Zo slaat hij het
    laden over, ook als de auto ergens anders laadt. Een nieuwe dag zet die van gisteren in `dagen`, als de
    accustand er lang genoeg van te lezen was (`HERINNERING_HELE_DAG`). Wat ouder is dan
    `HERINNERING_DAGEN` valt eraf. `rec` blijft zoals hij was; het resultaat is een nieuwe.
    """
    oud = rec or {}
    dagen = {str(d): float(v) for d, v in (oud.get("dagen") or {}).items()}
    dag = nu.date().isoformat()
    ref = oud.get("ref")
    if oud.get("dag") != dag:
        eerste, laatst = oud.get("eerste"), oud.get("laatst")
        if oud.get("dag") and eerste is not None and laatst is not None and echte_duur(eerste, laatst) >= HERINNERING_HELE_DAG:
            dagen[str(oud["dag"])] = round(float(oud.get("verbruik") or 0.0), 1)
        nieuw: dict[str, Any] = {"dag": dag, "eerste": nu, "verbruik": 0.0}
    else:
        nieuw = {"dag": dag, "eerste": oud.get("eerste") or nu, "verbruik": float(oud.get("verbruik") or 0.0)}
    if ref is None:
        ref = soc
    elif soc < ref:
        nieuw["verbruik"] += ref - soc
        ref = soc
    elif soc - ref >= HERINNERING_LADEN:
        ref = soc
    grens = (nu.date() - timedelta(days=HERINNERING_DAGEN)).isoformat()
    nieuw.update({
        "laatst": nu, "ref": float(ref), "soc": float(soc),
        "dagen": {d: v for d, v in sorted(dagen.items()) if d >= grens},
    })
    return nieuw


def _percentiel(waarden: list[float], deel: float) -> float:
    """Het percentiel met lineaire interpolatie, zoals een rekenblad het doet."""
    rij = sorted(waarden)
    plek = (len(rij) - 1) * deel
    onder = math.floor(plek)
    boven = min(onder + 1, len(rij) - 1)
    return rij[onder] + (rij[boven] - rij[onder]) * (plek - onder)


def verbruik_op(dagen: dict[str, float], weekdag: int) -> float | None:
    """Wat de auto op deze weekdag op een drukke dag verbruikt, of None zolang er te weinig gemeten is.

    Het 80e percentiel van die weekdag over de laatste acht weken. Heeft die weekdag minder dan
    `HERINNERING_PER_WEEKDAG` metingen, dan van alle dagen samen.
    """
    if len(dagen) < HERINNERING_LEREN:
        return None
    waarden = [v for d, v in dagen.items() if date.fromisoformat(d).weekday() == weekdag]
    if len(waarden) < HERINNERING_PER_WEEKDAG:
        waarden = list(dagen.values())
    return round(_percentiel(waarden, HERINNERING_PERCENTIEL), 1)


def herinnering_drempel(
    instelling: dict[str, Any], dagen: dict[str, float], weekdag: int
) -> tuple[float, float | None]:
    """De accustand waaronder de herinnering gaat, en het verbruik waar die op rust (of None: vast)."""
    if instelling.get("mode") == "slim":
        verbruik = verbruik_op(dagen, weekdag)
        if verbruik is not None:
            return min(100.0, verbruik + float(instelling.get("reserve_percent") or 0)), verbruik
    return float(instelling.get("below_percent") or 0), None


def herinnering_moment(
    deadline: datetime, tijd: time, nodig_uren: float | None, vorige: datetime | None = None
) -> datetime:
    """Wanneer de herinnering gaat voor deze klaar-tijd.

    Op de gekozen tijd, de laatste keer vóór de klaar-tijd. Haalt de coach de klaar-tijd vanaf dan niet
    meer, met zijn uur reserve (eis 2, `_latest_start`), dan een half uur vóór het laatste moment.

    `vorige` is de klaar-tijd die ervoor kwam (v0.270.0, meer klaar-tijden op een dag). Ligt de gekozen
    tijd daar niet na, dan hoort die tijd bij de vorige: om 21:00 gaat het over 07:00, niet over 19:00. Dan
    alleen het half uur vóór het laatste moment, en ligt ook dat niet na de vorige, dan geen herinnering
    (de klaar-tijd zelf, en die komt nooit): anders kwam hij meteen nadat de auto om 07:10 wegreed.
    """
    om = datetime.combine(deadline.date(), tijd, tzinfo=deadline.tzinfo)
    if om >= deadline:
        om = datetime.combine(deadline.date() - timedelta(days=1), tijd, tzinfo=deadline.tzinfo)
    laatste = _latest_start(deadline, nodig_uren)
    krap = echt_verder(laatste, -HERINNERING_VOOR) if laatste is not None else None
    if vorige is not None and om <= vorige:
        return krap if krap is not None and krap > vorige else deadline
    if krap is not None:
        om = min(om, krap)
    return om
