"""Een virtueel huis waarin de coach een hele laadbeurt kan draaien.

De proeven in `test_coach.py` zijn foto's: een sensor krijgt een waarde, de
coach doet één ronde, en er wordt gekeken wat hij zei. Dit is de film. Er is
een zon die opkomt en ondergaat, een huis dat kookt, een auto die voller wordt
van wat de paal hem geeft, een meter die dat allemaal ziet, en een prijslijst
die om één uur 's middags de dag van morgen leert. De coach draait er elke
minuut een gewone ronde in, met zijn echte code, en krijgt alleen terug wat
zijn opdrachten in dat huis teweegbrengen.

Waarom dit bestaat: tot 04-09-2026 kon een laadbeurt alleen beproefd worden
met een lege bus aan een echte paal, in die woning of bij een klant. De eigenaar: "ik wil
nu echt een werkend product maken." Hier draait een nacht in seconden.

Wat er wél echt is: `coach.py`, `planner.py`, `storage.py` en de vertaling van
sensoren naar besluiten. Wat er nagemaakt is: Home Assistant (zie
`harnas.py`), en de wereld eromheen (dit bestand).

    python tests/virtueel.py                  # lijst van scenario's
    python tests/virtueel.py vast-zonnig      # één scenario, met tijdlijn per minuut
    python tests/virtueel.py vast-zonnig kort # dezelfde tijdlijn in blokken
    python tests/virtueel.py alles            # alle scenario's, alleen de uitkomst

De scenario's zelf staan in `scenarios.py`; de controles erop in
`test_virtueel.py`.
"""

import asyncio
import calendar
import copy
import dataclasses
import datetime as dt
import logging
import math
import random
import sys
import types
from dataclasses import dataclass, field

from harnas import *  # noqa: F401,F403

VOLT = 230
MIN_AMPS = planner.MIN_AMPS


# --- de zon -----------------------------------------------------------------


@dataclass
class Zon:
    """Wat het dak doet, en wat de voorspeller ervan zegt.

    `wolken` is het weer dat er werkelijk is; `voorspeld` is wat de voorspeller
    de dag ervoor dacht. Zijn ze gelijk, dan klopt de voorspelling. Het verschil
    ertussen is precies wat een coach die op een verwachting plant moet kunnen
    hebben.
    """

    piek_kw: float = 6.0        # een helder middaguur, aan de omvormer
    opkomst: float = 7.0        # uur van de dag, september
    onder: float = 19.75
    wolken: str = "helder"      # helder | bewolkt | wisselend | wolkjes | middag-dicht | geen
    voorspeld: str | None = None  # None: de voorspelling klopt
    # Het echte weer per dag, geteld vanaf de eerste dag van het scenario:
    # {0: "bewolkt", 1: "helder"}. Waar niets staat geldt `wolken`. De
    # voorspelling blijft `voorspeld`, dus hiermee is een dag te maken waarop de
    # voorspeller er flink naast zat en een dag waarop hij klopt. Dat is nodig
    # om te zien of een meting van gisteren de zon van vandaag met rust laat;
    # zie `solar_day` in planner.py.
    wolken_per_dag: dict = field(default_factory=dict)
    zaad: int = 1
    # Een echte uurkromme, kWh per uur van de dag, zoals het energiedashboard
    # hem geeft. Dan is dit het heldere dak en niet de sinus; `wolken` en
    # `voorspeld` werken er net zo op. Voor een scenario dat een echte woning
    # nabouwt, zoals de klantwoning op 04-09-2026.
    kromme: dict[int, float] | None = None
    # Een opklaring van een paar minuten die de voorspeller niet ziet: (van,
    # tot, kW aan de omvormer). In die woning op 11-09-2026 ging het dak om 09:35
    # van 1,1 naar 3,0 kW, en twee minuten later weer naar 1,2.
    pieken: list[tuple[str, str, float]] = field(default_factory=list)
    # De eerste dag van het scenario, gezet door `Wereld`; alleen nodig om
    # `wolken_per_dag` te kunnen tellen.
    eerste_dag: dt.date | None = None

    # "half": de voorspeller zag de helft van wat het dak deed, zoals in een echte woning
    # op 08-09-2026 (Forecast.Solar 1,0 tot 1,7 kWh per uur, het dak 1,9 tot 4,4).
    PATRONEN = {"helder": 1.0, "half": 0.5, "bewolkt": 0.3, "geen": 0.0}

    def helder_kw(self, moment: dt.datetime) -> float:
        u = moment.hour + moment.minute / 60 + moment.second / 3600
        if self.kromme is not None:
            # Het gemiddelde van een uur hoort in het midden van dat uur; daar
            # tussen rechtdoor, zodat de minuten geen trap zijn.
            links = int(u - 0.5) if u >= 0.5 else -1
            a = self.kromme.get(links, 0.0) if links >= 0 else 0.0
            b = self.kromme.get(links + 1, 0.0) if links + 1 <= 23 else 0.0
            f = u - 0.5 - links
            return max(0.0, a + (b - a) * f)
        if not self.opkomst < u < self.onder:
            return 0.0
        x = (u - self.opkomst) / (self.onder - self.opkomst)
        return self.piek_kw * math.sin(math.pi * x) ** 1.6

    def factor(self, moment: dt.datetime, patroon: str, verwacht: bool = False) -> float:
        if patroon in self.PATRONEN:
            return self.PATRONEN[patroon]
        if patroon == "middag-dicht":
            return 1.0 if moment.hour < 13 else 0.25
        if patroon == "wolkjes":
            # Kleine wolken die om de paar minuten voor de zon schuiven (v0.271.0): per vier minuten
            # zon of een wolk die tweederde wegneemt. De voorspeller ziet het gemiddelde.
            if verwacht:
                return 0.75
            blok = (moment.toordinal(), moment.hour, moment.minute // 4)
            return 1.0 if random.Random(f"{self.zaad}-w-{blok}").random() < 0.6 else 0.35
        if patroon == "wisselend":
            # De voorspeller ziet een gemiddelde; de werkelijkheid wisselt per
            # twintig minuten tussen zon en wolk, vast per dag en per blok.
            if verwacht:
                return 0.7
            blok = (moment.toordinal(), moment.hour, moment.minute // 20)
            return 1.0 if random.Random(f"{self.zaad}-{blok}").random() < 0.6 else 0.3
        raise ValueError(f"onbekend weer: {patroon}")

    def weer_op(self, moment: dt.datetime) -> str:
        """Het echte weer op deze dag; `wolken` als er niets per dag staat."""
        if not self.wolken_per_dag or self.eerste_dag is None:
            return self.wolken
        return self.wolken_per_dag.get((moment.date() - self.eerste_dag).days, self.wolken)

    def nu_kw(self, moment: dt.datetime) -> float:
        u = moment.hour + moment.minute / 60 + moment.second / 3600
        for van, tot, kw in self.pieken:
            if _uur(van) <= u < _uur(tot):
                return kw
        return self.helder_kw(moment) * self.factor(moment, self.weer_op(moment))

    def verwacht_kwh(self, uur: dt.datetime) -> float:
        """Wat de voorspeller voor dit hele uur zegt, in kWh."""
        patroon = self.voorspeld or self.wolken
        stappen = 12
        som = 0.0
        for i in range(stappen):
            t = uur + dt.timedelta(minutes=60 * i / stappen)
            som += self.helder_kw(t) * self.factor(t, patroon, verwacht=True)
        return som / stappen

    def piek_moment(self, dag: dt.date) -> dt.datetime:
        if self.kromme:
            top = max(self.kromme, key=self.kromme.get)
            return dt.datetime.combine(dag, dt.time(0)) + dt.timedelta(hours=top + 0.5)
        midden = (self.opkomst + self.onder) / 2
        return dt.datetime.combine(dag, dt.time(0)) + dt.timedelta(hours=midden)


# --- het huis ----------------------------------------------------------------


@dataclass
class Huis:
    """Wat het huis zelf gebruikt, per moment van de dag."""

    basis_w: float = 250.0
    ochtend_w: float = 800.0    # 07:00-08:30
    koken_w: float = 2000.0     # 17:30-19:00
    avond_w: float = 400.0      # 19:00-23:00
    # Extra verbruik alleen op de dag van de proef: ("10:00", "11:00", 1500).
    extra: list[tuple[str, str, float]] = field(default_factory=list)
    # Hoe het verbruik over de fasen valt. Koken zit op de eerste.
    verdeling: tuple[float, float, float] = (0.5, 0.3, 0.2)
    # Een echt profiel, watt per uur van de dag, in plaats van basis, ochtend,
    # koken en avond. Uit de mediaan van een echte woning; zie de klantwoning in
    # scenarios.py.
    profiel: dict[int, float] | None = None
    # Een last die elke zoveel minuten kort aanstaat: (watt, seconden, elke
    # minuten). In de eerste woning op 22-09-2026 elk uur 1,7 tot 5,3 kW, 30
    # tot 50 s lang, ook 's nachts, ongeveer 54 minuten uit elkaar; een boiler
    # of een warmtepomp, zei de eigenaar. Elke sturing op de meter schiet daar
    # op door als hij niet oppast.
    puls: tuple[float, float, float] | None = None
    # Tussen welke tijden die last er is, ("12:40", "12:50"); None is de hele
    # dag. Een kookplaat die tien minuten pendelt en dan uit gaat.
    puls_venster: tuple[str, str] | None = None

    def watt(self, moment: dt.datetime, dag_offset: int = 0) -> float:
        u = moment.hour + moment.minute / 60
        puls_w = 0.0
        if self.puls is not None and (
            self.puls_venster is None or _uur(self.puls_venster[0]) <= u < _uur(self.puls_venster[1])
        ):
            watt_p, seconden, elke = self.puls
            minuut = moment.hour * 60 + moment.minute + moment.second / 60
            if (minuut % elke) * 60 < seconden:
                puls_w = watt_p
        if self.profiel is not None:
            w = self.profiel.get(moment.hour, self.basis_w)
        else:
            w = self.basis_w
            if 7.0 <= u < 8.5:
                w += self.ochtend_w
            if 17.5 <= u < 19.0:
                w += self.koken_w
            if 19.0 <= u < 23.0:
                w += self.avond_w
        if dag_offset == 0:
            for van, tot, extra in self.extra:
                if _uur(van) <= u < _uur(tot):
                    w += extra
        else:
            # Andere dagen wijken wat af, anders is een mediaan geen mediaan.
            w *= 1.0 + 0.15 * math.sin(dag_offset * 1.7 + u)
        return w + puls_w

    def per_fase(self, watt: float, fasen: int) -> list[float]:
        if fasen == 1:
            return [watt]
        return [watt * deel for deel in self.verdeling]


def _uur(tekst: str) -> float:
    h, m = tekst.split(":")
    return int(h) + int(m) / 60


# --- de auto -----------------------------------------------------------------


@dataclass
class Auto:
    """Een auto aan de kabel, met de eigenaardigheden die er in het echt zijn."""

    naam: str = "Bus"
    capaciteit_kwh: float = 19.7
    soc: float = 30.0
    fasen: int = 1
    max_amps: float = 16.0
    # Onder deze stroom komt hij niet op gang. de eigen Ford wil 10 A om wakker te
    # worden en doet daarna op 6 A gewoon mee; zie `WAKE_AMPS` in planner.py.
    wek_amps: float = 6.0
    laadgrens: float = 100.0
    # Tot hoever de bewoner deze auto wil laden: `target_percent` in het
    # autoprofiel. Iets anders dan `laadgrens` hierboven, dat is wat de auto
    # zelf doet. Staan ze gelijk, dan weet de coach waar de beurt eindigt in
    # plaats van het achteraf te merken; staat het doel hoger, dan loopt hij
    # tegen de grens van de auto aan zoals altijd.
    doel: float = 100.0
    meldt_soc: bool = True
    rendement: float = 0.9
    aanloop_s: int = 60
    # Zo lang doet zijn app erover om een nieuw percentage te laten zien.
    soc_vertraging_min: int = 0
    # In stappen van zoveel procent meldt hij zijn accustand. de eigen Ford doet
    # tien: 31, 40, 50, 60, 70, 80, ongeveer elk half uur. Tussen twee stappen
    # staat het beeld van de coach stil terwijl de auto voller wordt; zie
    # `_soc_bijgeteld` in coach.py.
    soc_stap: float = 1.0
    # Vanaf dit percentage neemt de auto zelf gas terug: daarboven neemt hij
    # nog `afbouw_deel` van zijn maximum. De eigenaar op 06-09-2026: "bepaalde auto's
    # schroeven vanaf een bepaald procent zelf hun doorlaatbaarheid terug."
    afbouw_vanaf: float | None = None
    afbouw_deel: float = 0.5
    # Zoveel ampère trekt hij bóven de limiet die hij krijgt. De Ford in de
    # klantwoning trok op 06-09-2026 16,9 A op een limiet van 16 op één fase.
    overschot_amps: float = 0.0
    # En zoveel neemt hij mínder dan de limiet, op hoeveel fasen ook: de auto
    # van de eigenaar trok op 30-09-2026 15,4 A op een limiet van 16 en 11,9 op 12.
    tekort_amps: float = 0.0
    # Een auto die een herstart van de paal midden in de sessie niet verdraagt:
    # hij gaat in storing en laat de paal "completed" melden. Uit die storing
    # komt hij alleen met een nieuw startcommando, en daar doet hij zo veel
    # minuten over (de Ford: negen, van 05:18 tot 05:27).
    storing_bij_herstart: bool = False
    storing_herstel_min: int = 9
    # Een auto die bij het inpluggen in storing gaat terwijl de paal nog niets
    # aanbiedt. De Ford in de klantwoning op 23-10-2026: kabel erin om 19:29,
    # FAULT om 19:30, de paal bleef op "wacht" staan (niet "completed"), en om
    # 21:24 haalde een start met stroom hem er binnen een minuut uit.
    storing_bij_inpluggen: bool = False
    # En een die er met een start niet uit komt, alleen met de kabel eruit.
    storing_alleen_kabel: bool = False
    # Een auto die midden in het laden 0 A krijgt en zijn beurt beëindigt: storing, de paal zegt
    # "completed". De Ford in de klantwoning op 30-08-2026, 78 seconden op 0 A om 04:28:56.
    storing_bij_nul: bool = False
    # Of de auto zijn laadstatus aan Home Assistant meldt (`status_entity`),
    # en of het proefladen bij het inpluggen in zijn profiel aanstaat.
    meldt_status: bool = False
    # Of de auto zijn locatie en zijn eigen kabel aan Home Assistant meldt (v0.208.0, `location_entity` en
    # `plug_entity`). Een Tesla doet dat.
    meldt_plek: bool = False
    # Met coördinaten (v0.213.0): de auto staat zoveel meter van het midden van Thuis, en de zone Thuis is maar
    # 13 m, dus de tracker zegt ook thuis `not_home`. Weg is 5 km verderop. Een Ford in een klantwoning op 09-11-2026.
    oprit_m: float | None = None
    # Uit in het virtuele huis: de scenario's van voor v0.153.0 meten de planregels, en
    # die proef zou elk "niets bijkopen na het inpluggen" een minuut breken. De
    # `ford-storing-*`- en `*-proef`-scenario's zetten hem aan, zoals in het echt.
    proefladen: bool = False
    # Een auto die na een lange verlaging niet meteen terugkomt. De Ford in de
    # klantwoning, nacht van 18 op 19-09-2026: na negen en na zestien minuten op
    # 7 tot 9 A bleef hij op 16 A nog negen (01:35 tot 01:44) en elf minuten
    # (03:33 tot 03:44) op de oude stroom hangen; na een dip van een minuut
    # kwam hij binnen een halve minuut terug. Nul is een auto die meteen volgt.
    bijkomen_min: int = 0
    bijkomen_na_min: int = 5

    # toestand
    trekt_amps: float = 0.0
    wakker: bool = False
    klaar: bool = False
    aanloop: int = 0
    soc_gemeld: list = field(default_factory=list)
    storing: bool = False
    herstel_op: dt.datetime | None = None
    inplug_storingen: int = 0
    vorig_aanbod: float = 0.0
    # De auto is weggereden terwijl de paal een auto blijft melden (v0.208.0): hij neemt niets.
    afwezig: bool = False
    laag_sinds: dt.datetime | None = None
    vast_tot: dt.datetime | None = None
    vast_amps: float = 0.0

    def stap(self, aanbod_amps: float, gestart: bool, stap_s: int = 60,
             nu: dt.datetime | None = None, fasen: int = 3) -> None:
        if self.afwezig:
            self.trekt_amps = 0.0
            self.wakker = False
            return
        if self.storing:
            self.trekt_amps = 0.0
            if self.herstel_op is not None and nu is not None and nu >= self.herstel_op:
                self.storing = False
                self.herstel_op = None
                self.wakker = False
            else:
                return
        if self.soc >= self.laadgrens - 1e-9:
            self.klaar = True
        if self.klaar:
            self.trekt_amps = 0.0
            return
        if not gestart or aanbod_amps < MIN_AMPS:
            if self.storing_bij_nul and self.trekt_amps > 0:
                self.ga_in_storing()
                return
            self.trekt_amps = 0.0
            self.wakker = False
            return
        if not self.wakker:
            if aanbod_amps < self.wek_amps:
                self.trekt_amps = 0.0
                return
            self.wakker = True
            self.aanloop = -(-self.aanloop_s // stap_s)
        if self.aanloop > 0:
            self.aanloop -= 1
            self.trekt_amps = 0.0
            return
        kan = self.max_amps
        if self.afbouw_vanaf is not None and self.soc >= self.afbouw_vanaf:
            kan = max(MIN_AMPS, self.max_amps * self.afbouw_deel)
        # Het overschot komt bovenop wat hij krijgt, ook boven zijn eigen
        # maximum: de Ford trok 16,9 A waar 16 het maximum van de paal was.
        # Alleen op één fase; op drie bleef dezelfde Ford met 14,4 A onder de 16.
        doel = min(aanbod_amps, kan)
        if self.bijkomen_min and nu is not None:
            if aanbod_amps < self.vorig_aanbod - 0.5:
                self.laag_sinds = nu
            elif aanbod_amps > self.vorig_aanbod + 0.5:
                if (self.laag_sinds is not None and self.trekt_amps > 0
                        and nu - self.laag_sinds >= dt.timedelta(minutes=self.bijkomen_na_min)):
                    self.vast_tot = nu + dt.timedelta(minutes=self.bijkomen_min)
                    self.vast_amps = self.trekt_amps
                self.laag_sinds = None
            self.vorig_aanbod = aanbod_amps
            if self.vast_tot is not None and nu < self.vast_tot:
                doel = min(doel, self.vast_amps)
            else:
                self.vast_tot = None
        self.trekt_amps = max(0.0, doel + (self.overschot_amps if fasen == 1 else 0.0) - self.tekort_amps)

    def start_ontvangen(self, nu: dt.datetime) -> None:
        """De paal stuurde een start. In storing telt vanaf nu het herstel."""
        if self.storing_alleen_kabel:
            return
        if self.storing and self.herstel_op is None:
            self.herstel_op = nu + dt.timedelta(minutes=self.storing_herstel_min)

    def ga_in_storing(self) -> None:
        self.storing = True
        self.herstel_op = None
        self.trekt_amps = 0.0
        self.wakker = False

    def laad(self, kwh_aan_de_stekker: float) -> None:
        self.soc = min(
            100.0,
            self.soc + kwh_aan_de_stekker * self.rendement / self.capaciteit_kwh * 100,
        )

    def gemelde_soc(self, nu: dt.datetime) -> float | None:
        if not self.meldt_soc:
            return None
        stap = max(1.0, self.soc_stap)
        self.soc_gemeld.append((nu, int(self.soc // stap * stap)))
        grens = nu - dt.timedelta(minutes=self.soc_vertraging_min)
        oud = [s for t, s in self.soc_gemeld if t <= grens]
        return oud[-1] if oud else self.soc_gemeld[0][1]


# --- de laadpaal -------------------------------------------------------------

# De gemelde stroom van de Tesla aan de Alfen in de eerste woning, 03-10-2026
# 12:30 tot 12:36 op een limiet van 13 A, per minuut: 13,03 / 13,07 / 13,09 /
# 13,13 / 13,01 / 13,09 en nog eens 13,09, hier rond het gemiddelde. Eén ronde op
# de zeven is hij gelijk aan de vorige; zie `Paal.stroom_meldt_wissel`.
STROOM_RUIS = (-0.04, 0.0, 0.02, 0.06, -0.06, 0.02, 0.02)


@dataclass
class Paal:
    """Een Easee-achtige paal: een dynamische limiet met houdbaarheid, en
    start/pauze als opdracht.

    Met `merk="alfen"` een Alfen zoals de integratie alfen_modbus hem laat
    zien (23-09-2026): de limiet is een number-entiteit zonder houdbaarheid,
    er is geen start- of stopwoord (een limiet boven de ondergrens is de
    start), en de paal vergeet zijn limiet na `geldig_s` en valt dan terug op
    zijn veilige stroom, zoals de echte na zijn "Modbus slave max current
    valid time". De status komt niet uit één sensor maar uit "auto
    aangesloten", "auto laadt" en de modus 3-toestand.
    """

    merk: str = "easee"
    geldig_s: int = 300
    veilig_amps: float = 16.0
    geschreven_op: dt.datetime | None = None
    max_amps: float = 16.0
    fasen: int = 3
    dyn_limit: float = 16.0
    ttl_tot: dt.datetime | None = None
    gestart: bool = False
    kabel: bool = False
    # De auto stopt de sessie omdat de bewoner gaat loskoppelen (v0.257.0): de paal zegt dan `completed` tot de kabel
    # eruit is, in een klantwoning op 20-11-2026 twee tellen.
    sessie_gestopt: bool = False
    # De groep waar de paal op zit (bij Easee de dynamische circuitlimiet), en
    # of de coach die sensor heeft. Trekt de auto er langer dan een minuut
    # overheen, dan pauzeert de paal en start hij de sessie opnieuw, zoals de
    # Easee in de klantwoning op 06-09-2026 om 04:25:57 deed.
    circuit_amps: float | None = None
    circuit_zichtbaar: bool = True
    # Een Easee in automatische fasemodus kiest bij het starten zelf. Met dit
    # aan kiest hij bij de eerstvolgende start één fase, zoals om 04:17.
    kiest_een_fase: bool = False
    # En zo kiest hij als er niets aan de hand is: onder deze stroom wordt het
    # één fase, erboven drie, en dat opnieuw bij elke start. Thuis op
    # 17-09-2026 stopte de coach om 14:10 om op de zon van 15:00 te wachten,
    # wekte om 14:14 met tien ampère, en de paal begon op één fase: 5,875 A bij
    # 1323 W is 225 V per ampère, waar het om 14:05 nog 690 was. Zie
    # `WAKE_AMPS` in planner.py.
    fase_drempel: float | None = None
    fasen_nu: int = 3
    # Een Alfen met de keuzelijst "bruikbare fasen" (v0.104.0): 1 of 3, of None
    # voor een paal zonder. Een nieuwe keuze geldt vanaf de volgende start. Een
    # wissel terwijl de auto trekt telt in `wissels_onder_last`, en hoort nul te
    # zijn: de coach zet eerst 0 A, zoals evcc in de eerste woning op 30-09-2026.
    fasen_keuze: int | None = None
    wissels_onder_last: int = 0
    # Zoals de Alfen in de eerste woning op 03-10-2026: de integratie schrijft een
    # sensor alleen als zijn waarde verandert. Het vermogen schommelt met de
    # spanning en is elke poll nieuw; een stroom die gelijk bleef houdt zijn oude
    # tijd. Met dit aan krijgen stroom en vermogen de tijd van de wereld, en
    # schommelt de gemelde stroom zoals daar gemeten (`STROOM_RUIS`).
    stroom_meldt_wissel: bool = False
    boven_groep_sinds: dt.datetime | None = None
    herstarts: int = 0
    terugvallen: int = 0
    teller_kwh: float = 100.0
    # De echte Easee werkt zijn levensduurteller maar af en toe bij, in
    # sprongen. Zie `_geladen` in coach.py voor wat dat kostte.
    teller_interval_min: int = 60
    # En die stap brengt een stand van een tijdje terug, niet die van het moment zelf.
    # In een klantwoning op 03-11-2026 eindigde de beurt om 00:12 en kwam de teller pas om
    # 01:08 bij; het verslag zei 15,7 kWh waar het geld 17,75 telde (v0.193.0).
    teller_achter_min: int = 0
    teller_reeks: list = field(default_factory=list)
    teller_zichtbaar: float = 100.0
    teller_bij: dt.datetime | None = None
    ontvangen: list = field(default_factory=list)
    # De automaat van de paal staat uit (v0.209.0, `automaat`): geen stroom, geen netwerk. De integratie
    # houdt de laatste waarden en alleen de sensor online gaat uit, zoals een Easee in een klantwoning op
    # 08-11-2026; de cloud neemt een opdracht aan en die komt nergens.
    uit: bool = False
    # Een Easee die klaar is en van de Equalizer 0 A krijgt, springt naar `awaiting_start` (v0.209.0,
    # `equalizer_nul`). Tot de kabel eruit gaat.
    wacht_na_klaar: bool = False
    # Een Alfen die de limiet wel aanneemt en hem niet aan de auto geeft (v0.241.0): modus 3 blijft op B1,
    # en er gaat geen stroom in, tot dit moment. Zoals in een klantwoning op 21-11-2026 van 12:00 tot de
    # volgende ochtend 06:00.
    houdt_tegen_tot: dt.datetime | None = None

    def opdracht(self, dienst: str, data: dict, nu: dt.datetime) -> None:
        self.ontvangen.append((nu, dienst, dict(data)))
        if dienst == "set_charger_dynamic_limit":
            self.dyn_limit = float(data.get("current") or 0)
            ttl = int(data.get("time_to_live") or 0)
            self.ttl_tot = nu + dt.timedelta(minutes=ttl) if ttl else None
        elif dienst == "action_command":
            woord = data.get("action_command")
            if woord in ("start", "resume"):
                self.gestart = True
            elif woord in ("stop", "pause"):
                self.gestart = False
        elif dienst == "set_value":
            # Alfen: het getal is alles. Boven de ondergrens laadt de auto,
            # op nul staat hij stil.
            self.dyn_limit = float(data.get("value") or 0)
            self.geschreven_op = nu
            self.gestart = self.dyn_limit >= MIN_AMPS

    def stap(self, nu: dt.datetime) -> None:
        if self.houdt_tegen_tot is not None and nu >= self.houdt_tegen_tot:
            self.houdt_tegen_tot = None
        # Een limiet met houdbaarheid vervalt: dan staat er weer het maximum.
        if self.ttl_tot is not None and nu >= self.ttl_tot:
            self.dyn_limit = self.max_amps
            self.ttl_tot = None
        # Een Alfen die niets meer hoort valt terug op zijn veilige stroom.
        if (
            self.merk == "alfen"
            and self.geschreven_op is not None
            and nu - self.geschreven_op >= dt.timedelta(seconds=self.geldig_s)
        ):
            self.dyn_limit = self.veilig_amps
            self.gestart = True
            self.geschreven_op = None
            self.terugvallen += 1

    def aanbod(self) -> float:
        if self.houdt_tegen_tot is not None:
            return 0.0
        return min(self.dyn_limit, self.max_amps) if self.kabel and not self.uit else 0.0

    def status(self, auto: Auto) -> str:
        if not self.kabel:
            return "disconnected"
        if self.sessie_gestopt:
            return "completed"
        if auto.klaar and self.wacht_na_klaar:
            return "awaiting_start"
        if auto.klaar or (auto.storing and not auto.storing_bij_inpluggen):
            return "completed"
        if auto.trekt_amps > 0:
            return "charging"
        return "awaiting_start"

    def teller(self, nu: dt.datetime) -> float:
        self.teller_reeks.append((nu, self.teller_kwh))
        grens = nu - dt.timedelta(minutes=self.teller_achter_min)
        self.teller_reeks = [r for r in self.teller_reeks if r[0] >= grens - dt.timedelta(minutes=5)]
        if self.teller_bij is None or (nu - self.teller_bij) >= dt.timedelta(
            minutes=self.teller_interval_min
        ):
            self.teller_bij = nu
            oud = [stand for moment, stand in self.teller_reeks if moment <= grens]
            self.teller_zichtbaar = max(self.teller_zichtbaar, oud[-1] if oud else self.teller_reeks[0][1])
        return self.teller_zichtbaar


# --- de vaatwasser -------------------------------------------------------------


@dataclass
class Vaatwasser:
    """Een Home Connect-vaatwasser: een programma dat je start en dat afdraait.

    Het verbruik loopt in twee bulten, verwarmen aan het begin en drogen aan
    het eind, met daartussen een pomp. De opgaven van de fabrikant zijn de
    tabel in planner.py; hier is het een profiel dat op dezelfde kWh uitkomt.
    """

    programma: str = "dishcare_dishwasher_program_eco_50"
    minuten: int = 225
    kwh: float = 0.8
    piek_w: float = 1200.0
    piek_minuten: int = 40
    pomp_w: float = 60.0
    # Of "starten op afstand" op het apparaat aan staat. Staat het uit, dan
    # doet een druk op de knop niets, zoals bij een echte Home Connect.
    afstand_aan: bool = True
    deur_open: bool = False
    # Hoe lang Home Connect erover doet om na de knop "run" te melden.
    aanloop_min: int = 1
    # Home Connect geeft de eindtijd als tijdstip, en die staat er al voor de
    # start: het moment waarop het programma gekozen werd plus de duur. Pas
    # `eindtijd_na_min` na de start rekent hij hem opnieuw uit. In die woning op
    # 11-09-2026: om 09:01 gekozen (eindtijd 10:56), om 09:36 gestart, om
    # 09:37:05 de echte eindtijd 11:31. False: de minuten die nog resten, en
    # alleen zolang hij draait.
    eindtijd_tijdstip: bool = False
    gekozen: str | None = None      # "HH:MM" op de eerste dag; None is het begin van de proef
    eindtijd_na_min: int = 1
    # De eindtijd die hij meteen bij de start neerzet, als duur in minuten:
    # wel van na de start, maar nog niet de goede. In die woning op 15-09-2026 gaf
    # Home Connect bij Run 11:33 en een minuut later 11:41; klaar was hij om
    # 11:45. None: bij de start blijft de eindtijd van het kiezen staan.
    eindtijd_eerst_min: int | None = None
    # Een domme vaatwasser op een meetstekker (merk "overig"): geen status,
    # geen programma, geen knop; alleen het vermogen. De coach zegt wanneer
    # en de bewoner drukt zelf, zoveel minuten later. None: hij doet het niet.
    # De eigenaar op 06-09-2026: "wel adviseren en meten, met zet hem aan."
    slim: bool = True
    # Moet hij eerst vrijgegeven worden (v0.102.0)? Uit: klep dicht is de
    # vrijgave, en de coach start hem zelf.
    vrijgave: bool = True
    bewoner_reageert_min: int | None = 5
    # Home Connect Local (thuis sinds 23-09-2026) in plaats van de cloud: de
    # startknop is er alleen als de machine een start aanneemt (deur dicht,
    # niet aan het draaien), anders `unavailable`, en Home Assistant slaat een
    # druk op een onbeschikbare knop stilzwijgend over; het programma zit in
    # een sensor die alleen tijdens de beurt iets zegt en een select die
    # juist dan wegvalt; de resterende tijd staat in uren; en "starten op
    # afstand" is een eigen sensor.
    lokaal: bool = False
    # Een Miele-wasmachine (v0.124.0, de integratie `miele` van Home Assistant)
    # in plaats van een Home Connect-vaatwasser: de standen van Miele
    # ("programmed", "in_use", "program_ended"), het programma als sensor met de
    # sleutel van de machine, de resterende tijd in minuten die al de duur geeft
    # zolang het programma klaarstaat, een energieteller per programma in
    # stappen van een tiende kWh, en geen vermogenssensor. De knop Starten is er
    # alleen als de machine een start aanneemt, zoals bij Home Connect Local.
    miele: bool = False
    # Even van het netwerk (v0.242.0): tot dit moment zegt elke entiteit van de machine `unavailable`, behalve
    # de stekker. De machine zelf doet wat hij deed. Zoals een vaatwasser met Home Connect Local in een
    # klantwoning in de nacht van 15 op 16-11-2026.
    offline_tot: dt.datetime | None = None
    # Zoveel drukken op start gaan nog mis met een verbinding die dichtgaat (`Cannot write to closing
    # transport`, 16-11-2026 om 02:44).
    druk_fout: int = 0
    # De keuzelijst van het programma en de startknop zijn weg, de status niet (21 tot 24-11-2026).
    keuze_weg: bool = False
    # Een schakelaar voor de stroom (v0.294.0, Home Connect `power_state`): uit na een beurt, en met `keuze_weg` komen de
    # keuzelijst en de startknop pas terug als hij aangaat. Zoals in een klantwoning van 22 tot 25-12-2026.
    stroom_schakelaar: bool = False
    stroom_aan: bool = True
    # Zet de coach de stroom aan, dan geeft de dienst een fout (`HomeAssistantError`).
    stroom_fout: bool = False
    # Net terug, en nog niet ingevuld (v0.245.0): tot dit moment zegt elke entiteit van de machine `unknown`, zoals
    # Home Connect het een seconde doet na het terugkomen (26-11-2026, 15:07:04). Hier een paar minuten, zodat een
    # ronde erin valt.
    onbekend_tot: dt.datetime | None = None

    # toestand
    status: str = "ready"
    gestart_op: dt.datetime | None = None
    gedrukt_op: dt.datetime | None = None
    kwh_geleverd: float = 0.0
    # De energieteller van Miele: begint bij elke start op nul.
    teller_kwh: float = 0.0
    vorige_stap: dt.datetime | None = None
    # Een onderbreking (v0.127.0): Miele zegt dan "program_interrupted", de
    # machine staat stil, en daarna loopt het programma verder waar het was.
    onderbroken_tot: dt.datetime | None = None

    def onderbreek(self, nu: dt.datetime, minuten: int) -> bool:
        """De bewoner onderbreekt het programma, bijvoorbeeld om de temperatuur bij te stellen."""
        if self.status != "run":
            return False
        self.status = "interrupted"
        self.onderbroken_tot = nu + dt.timedelta(minutes=minuten)
        if self.gestart_op is not None:
            self.gestart_op += dt.timedelta(minutes=minuten)
        return True

    def druk_start(self, nu: dt.datetime) -> None:
        if self.afstand_aan and not self.deur_open and self.status in ("ready", "inactive"):
            self.gedrukt_op = nu

    def zet_aan(self, nu: dt.datetime) -> bool:
        """De bewoner drukt zelf op de knop van de machine."""
        if self.status in ("ready", "inactive", "finished"):
            self.status = "run"
            self.gestart_op = nu
            self.gedrukt_op = None
            return True
        return False

    def stap(self, nu: dt.datetime) -> float:
        """Eén stap; geeft het vermogen van dit moment in watt."""
        watt = self._watt(nu)
        # De teller van Miele: wat er sinds de vorige stap in ging.
        if self.vorige_stap is not None and watt > 0:
            self.teller_kwh += watt / 1000.0 * (nu - self.vorige_stap).total_seconds() / 3600.0
        self.vorige_stap = nu
        return watt

    def _watt(self, nu: dt.datetime) -> float:
        if self.status == "interrupted":
            if self.onderbroken_tot is not None and nu < self.onderbroken_tot:
                return 0.0
            self.status = "run"
            self.onderbroken_tot = None
        if self.gedrukt_op is not None and self.status != "run":
            if nu - self.gedrukt_op >= dt.timedelta(minutes=self.aanloop_min):
                self.status = "run"
                self.gestart_op = nu
                self.gedrukt_op = None
                self.teller_kwh = 0.0
        if self.status != "run" or self.gestart_op is None:
            return 0.0
        verstreken = (nu - self.gestart_op).total_seconds() / 60
        if verstreken >= self.minuten:
            self.status = "finished"
            if self.stroom_schakelaar:
                self.stroom_aan = False
            return 0.0
        helft = self.piek_minuten / 2
        if verstreken < helft or verstreken >= self.minuten - helft:
            return self.piek_w
        return self.pomp_w

    def resterend(self, nu: dt.datetime) -> int | None:
        if self.status != "run" or self.gestart_op is None:
            return None
        return max(0, int(self.minuten - (nu - self.gestart_op).total_seconds() / 60))

    def eindtijd(self, nu: dt.datetime, gekozen_op: dt.datetime) -> dt.datetime | None:
        """Wat Home Connect als eindtijd laat zien; zie `eindtijd_tijdstip`."""
        if self.status == "finished":
            return None
        if self.status == "run" and self.gestart_op is not None \
                and nu - self.gestart_op >= dt.timedelta(minutes=self.eindtijd_na_min):
            return self.gestart_op + dt.timedelta(minutes=self.minuten)
        if self.status == "run" and self.gestart_op is not None and self.eindtijd_eerst_min is not None:
            return self.gestart_op + dt.timedelta(minutes=self.eindtijd_eerst_min)
        return gekozen_op + dt.timedelta(minutes=self.minuten)


# --- de prijzen --------------------------------------------------------------

# Een gewone dag op de Nederlandse markt, kaal, per uur. Goedkoop in de nacht
# en rond het middaguur, duur bij het koken.
MARKT = [
    0.070, 0.065, 0.060, 0.060, 0.065, 0.080, 0.095, 0.110,
    0.130, 0.100, 0.060, 0.030, 0.010, 0.000, 0.010, 0.040,
    0.080, 0.140, 0.190, 0.210, 0.160, 0.120, 0.100, 0.085,
]


@dataclass
class Boiler:
    """Een elektrische boiler op een smart plug.

    Een vat met een thermostaat ervoor. Staat er stroom op en is het water
    kouder dan de thermostaat wil, dan trekt het element zijn vermogen; is het
    vat op temperatuur, dan trekt hij niets, ook al staat de stekker erin. Dat
    laatste is precies wat de coach meet om te zien dat het vat vol is.

    Wat er uit het vat gaat is afkoeling plus douchen. De thermostaat heeft
    speling: hij vraagt pas warmte als er een stuk uit is, en houdt die vraag
    vast tot het vat weer vol is. Zo gedraagt een echte zich ook, en zo kan de
    coach niet elke minuut een kruimel bijverwarmen.
    """

    element_w: float = 2000.0
    vat_kwh: float = 6.0
    verlies_kwh_h: float = 0.08
    # Wanneer er warm water getapt wordt en hoeveel: {"07:15": 2.0}.
    tappen: dict = field(default_factory=lambda: {"07:20": 2.2, "21:30": 1.4})
    # Hoeveel er uit moet zijn voor de thermostaat warmte vraagt.
    speling_kwh: float = 0.5
    # Of de stekker het doet. Uit: er komt nooit stroom, wat de coach ook zegt.
    stekker_werkt: bool = True
    # Op welke fase het element hangt (0, 1, 2; v0.301.0, de fasetest). None: over de fasen zoals de rest van het huis.
    fase: int | None = None
    # Een watermeter (v0.302.0): zoveel liter per kWh die er getapt wordt, of None: geen meter. Een douche van 50 liter
    # haalt in een klantwoning ongeveer 2 kWh uit het vat.
    liter_per_kwh: float | None = None
    water_l: float = 75274.0

    # toestand
    aan: bool = False
    inhoud_kwh: float | None = None
    vraagt: bool = False
    getapt: set = field(default_factory=set)
    laagste_kwh: float | None = None
    begonnen: dt.datetime | None = None

    def stap(self, nu: dt.datetime, seconden: float) -> float:
        """Eén stap; geeft het vermogen van dit moment in watt."""
        if self.inhoud_kwh is None:
            self.inhoud_kwh = self.vat_kwh
        if self.begonnen is None:
            self.begonnen = nu
        uren = seconden / 3600.0
        self.inhoud_kwh = max(0.0, self.inhoud_kwh - self.verlies_kwh_h * uren)
        for tijd, kwh in self.tappen.items():
            moment = nu.replace(hour=int(tijd[:2]), minute=int(tijd[3:5]), second=0, microsecond=0)
            sleutel = (nu.date(), tijd)
            # Een douche van vóór het begin van de proef is al geweest; die
            # hoort niet in de eerste minuut alsnog het vat leeg te trekken.
            if moment < self.begonnen:
                self.getapt.add(sleutel)
            if sleutel not in self.getapt and nu >= moment:
                self.getapt.add(sleutel)
                self.inhoud_kwh = max(0.0, self.inhoud_kwh - kwh)
                if self.liter_per_kwh:
                    self.water_l += kwh * self.liter_per_kwh

        watt = 0.0
        if self.aan and self.stekker_werkt and self.vraagt:
            watt = self.element_w
            self.inhoud_kwh = min(self.vat_kwh, self.inhoud_kwh + watt / 1000.0 * uren)

        # De thermostaat: vol is vol, en daarna vraagt hij pas weer warmte als
        # er een stuk uit is. De marge is er omdat het vat elke stap ook een
        # beetje afkoelt; zonder die marge stond hij een haar onder vol en
        # bleef hij eeuwig bijverwarmen.
        if self.inhoud_kwh >= self.vat_kwh - 0.005:
            self.vraagt = False
        elif self.inhoud_kwh <= self.vat_kwh - self.speling_kwh:
            self.vraagt = True
        self.laagste_kwh = (
            self.inhoud_kwh if self.laagste_kwh is None else min(self.laagste_kwh, self.inhoud_kwh)
        )
        return watt


@dataclass
class Airco:
    """Een airco in één kamer, via een climate in de cloud (v0.119.0).

    De kamer trekt elk uur een stuk naar de buitentemperatuur (`lek_per_uur`).
    Draait hij, dan koelt of verwarmt hij `graden_per_uur` tot hij op de
    temperatuur staat die hij kreeg, en trekt hij `vermogen_w`; op temperatuur
    trekt hij niets, zoals een echte thermostaat. Wat de coach vraagt doet en
    laat hij pas `vertraging_s` later zien, zoals een airco in de cloud (in de
    klantwoning op 13-10-2026: elke ~60 s een nieuwe stand). Wat de bewoner doet
    is meteen.
    """

    vermogen_w: float = 1200.0
    kamer_c: float = 26.5
    # De buitentemperatuur per uur van de dag; daartussen recht.
    buiten: dict = field(default_factory=lambda: {0: 18.0, 6: 16.0, 10: 23.0, 14: 30.0, 17: 29.0, 20: 24.0, 23: 19.0})
    lek_per_uur: float = 0.12
    graden_per_uur: float = 2.5
    hvac: str = "off"
    doel_c: float = 24.0
    vertraging_s: float = 60.0
    # Leest de integratie `hvac_mode` in `set_temperature`? MELCloud wel, Atlantic
    # Cozytouch niet: daar gaat de stand alleen via `set_hvac_mode` (v0.205.0).
    stand_in_temperatuur: bool = True

    # toestand
    wachtrij: list = field(default_factory=list)
    laagste_c: float | None = None
    hoogste_c: float | None = None

    def buiten_c(self, nu: dt.datetime) -> float:
        u = nu.hour + nu.minute / 60.0
        punten = sorted(self.buiten.items())
        # Rond de klok: het laatste punt van gisteren en het eerste van morgen erbij.
        punten = [(punten[-1][0] - 24, punten[-1][1])] + punten + [(punten[0][0] + 24, punten[0][1])]
        for (a, ta), (b, tb) in zip(punten, punten[1:]):
            if a <= u <= b:
                return ta + (tb - ta) * (u - a) / (b - a)
        return punten[0][1]

    def opdracht(self, nu: dt.datetime, hvac: str | None = None, temperatuur: float | None = None) -> None:
        self.wachtrij.append((nu + dt.timedelta(seconds=self.vertraging_s), hvac, temperatuur))

    def stap(self, nu: dt.datetime, seconden: float) -> float:
        """Eén stap; geeft het vermogen van dit moment in watt."""
        for item in [w for w in self.wachtrij if w[0] <= nu]:
            self.wachtrij.remove(item)
            if item[1] is not None:
                self.hvac = item[1]
            if item[2] is not None:
                self.doel_c = float(item[2])
        uren = seconden / 3600.0
        self.kamer_c += (self.buiten_c(nu) - self.kamer_c) * self.lek_per_uur * uren
        watt = 0.0
        # Bij de temperatuur regelt hij terug, zoals een airco met een inverter: alleen
        # wat er nog bij moet, en het vermogen naar rato (v0.207.0). Tot dan trok hij
        # de hele stap vol en verloor hij wat boven het doel uitkwam, en dat kan een
        # coach die leert wat een kWh doet niet uit elkaar houden.
        stap = self.graden_per_uur * uren
        if self.hvac == "cool" and self.kamer_c > self.doel_c and stap > 0:
            deel = min(1.0, (self.kamer_c - self.doel_c) / stap)
            self.kamer_c -= stap * deel
            watt = self.vermogen_w * deel
        elif self.hvac == "heat" and self.kamer_c < self.doel_c and stap > 0:
            deel = min(1.0, (self.doel_c - self.kamer_c) / stap)
            self.kamer_c += stap * deel
            watt = self.vermogen_w * deel
        self.laagste_c = self.kamer_c if self.laagste_c is None else min(self.laagste_c, self.kamer_c)
        self.hoogste_c = self.kamer_c if self.hoogste_c is None else max(self.hoogste_c, self.kamer_c)
        return watt


@dataclass
class Batterij:
    """Een thuisbatterij die precies doet wat hem gezegd wordt, een paar tellen later.

    Gebouwd naar wat er op 21-09-2026 in de eerste woning gemeten is: 14,6 kWh,
    3,5 kW erin en 2,5 kW eruit, grenzen op 5 en 95 procent, 73,6% rendement
    heen en terug, en een opdracht die na ongeveer vijf seconden in het
    vermogen te zien is. In de stand voor externe sturing regelt hij zelf niets:
    hij houdt zijn laatste opdracht vast tot er een nieuwe komt. Dat is precies
    wat de coach gevaarlijk zou maken als zijn lus stilvalt, en dus wat hier
    nagemeten wordt.
    """

    capaciteit_kwh: float = 14.6
    soc: float = 50.0
    max_laden_w: float = 3500.0
    max_ontladen_w: float = 2500.0
    soc_min: float = 5.0
    soc_max: float = 95.0
    rte: float = 0.736
    volgt_na_s: float = 5.0
    # Op welke fase hij hangt (0 is L1).
    fase: int = 2
    # Een kWh-meter op de batterij, met standen die samen 73,6% geven: daar
    # leest de coach het rendement uit. Zonder meter moet de bewoner het
    # opgeven (`rte_opgegeven`), en anders weet de coach het niet.
    meter: bool = True
    rte_opgegeven: float | None = None
    # Een rendement dat van het vermogen afhangt (v0.142.0), zoals gemeten in de
    # eerste woning op 19-10-2026: laden 92%, ontladen een vast verlies van 68 W
    # bovenop wat er aan de wisselstroomkant uitkomt. Nul is het oude model, de
    # wortel van `rte` per richting.
    vast_ontladen_w: float = 0.0
    laden_eta: float = 0.92
    # Wat de bewoner instelt.
    reserve: float | None = None
    handelen: bool = False
    # Handelen in twee (v0.141.0): laden van het net mag, en alleen onder deze all-in prijs.
    net_laden: bool = True
    net_laden_onder: float | None = None
    # Hoeveel bijladen van het net minstens oplevert (v0.160.0); None is de standaard van de coach.
    min_winst: float | None = None
    # Boven welke accustand hij de auto mag helpen (v0.90.0), of None: nooit.
    auto_boven: float | None = None
    # Boven welke accustand hij de boiler mag helpen (v0.278.0), of None: dan staat hij stil als de boiler van het net
    # warmt.
    boiler_boven: float | None = None
    wekelijks_vol_dag: int | None = None
    # --- de sensor ---
    # Gemeten aan de Anker van de eerste woning op 22-09-2026, naast een
    # kWh-meter op dezelfde batterij: het vermogen dat de integratie meldt loopt
    # vijf tot tien seconden achter, toont onderweg een aanloop die er niet is
    # (1040, 1020, 1010, 1000, 940 en dan pas 2500, terwijl de meter meteen
    # 2580 zag), en vlak na een opdracht soms de opdracht zelf in plaats van de
    # meting (0 W terwijl er 2215 liep). Standaard staat dit uit, zodat de
    # oudere scenario's blijven wat ze waren; `ANKER_SENSOR` in scenarios.py
    # zet het aan.
    sensor_na_s: float = 0.0
    sensor_aanloop: bool = False
    sensor_echo_s: float = 0.0
    # --- de meter ---
    # De P1 meldt eens per zoveel seconden en houdt daartussen zijn waarde vast,
    # met de tijd van die melding als stempel; `meter_fase_s` zegt op welke
    # seconde van die vijf hij meldt. In de eerste woning op 22-09-2026 's
    # nachts: de P1 om :08 nog de oude stand, de sensor van de batterij om :09
    # al de nieuwe, en de regelaar die om :09 met die twee rekende. Alleen met
    # stappen van een seconde te zien; standaard uit.
    meter_tik_s: float = 0.0
    meter_fase_s: float = 0.0
    # --- zijn eigen nul op de meter ---
    # De Anker van de eerste woning heeft een eigen P1 die alleen met de batterij
    # praat. In zijn eigen stand (`self_consumption`) houdt hij daarmee zelf de
    # meter op nul; gemeten op 22-09-2026 om 21:24:39: een sprong van 1438 W en
    # binnen vier seconden 812 W uit de batterij. Een opdracht aan de knop doet
    # hij in die stand niet. Standaard uit: dan doet hij in zijn eigen stand niets,
    # zoals de oudere scenario's dat verwachten.
    eigen_nul: bool = False
    eigen_tik_s: float = 2.0
    eigen_na_s: float = 2.0
    # De Anker van de eigenaar (28-09-2026): in zijn eigen stand zijn het
    # stuurgetal en de richting `unavailable`, en Home Assistant slaat een
    # opdracht daaraan stil over. Wat er dan in het register staat blijft staan
    # (`opdracht_w`), en dat voert hij uit zodra hij weer extern gestuurd wordt.
    knop_weg: bool = False
    # En na het omzetten naar de externe stand komt de knop pas na zoveel seconden
    # terug: in de klantwoning op 29-09-2026 veertien (15:51:42 omgezet, 15:51:56
    # terug). Nul is meteen, zoals de oudere scenario's.
    knop_terug_s: float = 0.0
    extern_op: dt.datetime | None = None
    # En wat de bewoner bij de coach instelt: "de batterij doet zelf nul op de meter".
    zelf_nul: bool = False
    # Een batterij die de coach een tijd niet volgt (v0.167.0): tussen deze twee klokuren laadt hij op
    # vol vermogen, wat er ook gezegd wordt, zoals in een klantwoning op 27-10-2026 van 16:00 tot 16:17.
    eigenwijs: tuple[str, str] | None = None
    # En een die tussen deze klokuren niets levert (v0.202.0), zoals de Growatt in een klantwoning op
    # 05-11-2026 van 17:06 tot 22:00 op 95%, terwijl het huis van het net haalde.
    staakt: tuple[str, str] | None = None
    # En een die helemaal niets opneemt (v0.228.0), zoals de Growatt in een klantwoning vanaf 13-11-2026, en weer in
    # de nacht van 16 op 17-11-2026: een netlaadvak tot 100% waar niets in ging.
    neemt_niet: bool = False
    # Een batterij die bovenin zelf de laatste procent laadt (v0.290.0): komt hij laden op deze accustand, dan laadt hij
    # met dit vermogen door tot 100%, wat de coach ook zegt. Zoals de Anker van de eigenaar op 23-12-2026: in
    # de volle beurt op 98% stand-by, en toch tien minuten 3,5 tot 1,6 kW door tot 100%, het balanceren.
    laatste_zelf: tuple[float, float] | None = None
    laatste_bezig: bool = False
    # Wat hij zelf gebruikt, in watt, ook stil op zijn vloer, en dat in geen van zijn sensoren staat (v0.255.0). De Growatt
    # in een klantwoning liep in de nacht van 29 op 30-11-2026 zo in zes uur van 21 naar 18%, met 0 tot 6 W eruit.
    eigen_w: float = 0.0
    # --- een Growatt (v0.150.0) ---
    # Een SPH op het API-token: geen stuurgetal, wel een laadschema met drie vakken,
    # een vermogen in procent, een accustand om te stoppen en of hij van het net mag
    # laden. Daarbuiten doet hij zelf nul op de meter. Zijn sensoren komen eens per
    # vijf minuten uit de cloud, en een tweede schrijfactie binnen een minuut faalt
    # (de klantwoning, 22-10-2026). Of hij zelf bij de stopgrens stopt is daar niet
    # zeker: het teruglezen gaf een ander getal dan er stond. Hier standaard niet, zodat
    # te zien is dat de coach het zelf bewaakt.
    growatt: bool = False
    growatt_stopt_zelf: bool = False
    growatt_vinkje: bool = True
    # Het laagste laadvermogen in procent dat de API aanneemt (v0.163.0). Lager houdt hij het
    # oude getal en zet hij de rest wel, zoals in de klantwoning op 26-10-2026 (8 geweigerd, 10 niet).
    growatt_min_pct: int = 0
    # Minuten na een schrijfopdracht waarna het teruglezen 100 vermogen en 100 stopgrens geeft, terwijl
    # het geschreven schema blijft gelden (v0.165.1), zoals in de klantwoning in de nacht van 26 op 27-10-2026.
    growatt_terug_100: int = 0
    # Minuten na een herstart waarin de cloud elke schrijfopdracht weigert (v0.285.0), zoals in de klantwoning op
    # 20-12-2026 om 23:30 ("error_Set Parameter Failure (Code: 10001)") en op 16-12-2026 drie keer na 18:19.
    growatt_weigert_na_start: int = 0
    schema: dict = field(default_factory=lambda: {
        "charge_power": 100, "charge_stop_soc": 100, "mains_enabled": False,
        "periods": [{"period_id": i, "start_time": "00:00", "end_time": "00:00", "enabled": i == 1}
                    for i in (1, 2, 3)]})
    schema_op: dt.datetime | None = None
    # --- toestand ---
    modus: str = "self_consumption"
    richting: str = "charge"
    vermogen_w: float = 0.0
    wachtrij: list = field(default_factory=list)
    teller_in: float = 250.0
    teller_uit: float = 184.0
    # Wat hij werkelijk deed, per stap: (tijd, watt). Voor de sensor.
    sensor_verloop: list = field(default_factory=list)
    opdracht_op: dt.datetime | None = None
    opdracht_w: float = 0.0
    eigen_op: dt.datetime | None = None

    @property
    def zelf(self) -> bool:
        return self.growatt or (self.eigen_nul and self.modus == "self_consumption")

    def schema_vak(self, nu: dt.datetime) -> bool:
        """Of een Growatt nu in een vak van zijn laadschema zit, met laden van het net aan.

        In zo'n vak ontlaadt hij niet: het huis haalt van het net. Hij laadt op het deel van
        zijn vermogen, en stopt hij zelf op de stopgrens (`growatt_stopt_zelf`), dan staat hij
        daar stil tot het vak om is (v0.155.0, vasthouden). Tot v0.155.0 deed hij op de
        stopgrens hier weer nul op de meter, alsof het vak er niet was.
        """
        if not self.growatt or not self.schema.get("mains_enabled"):
            return False
        klok = nu.strftime("%H:%M")
        return any(p.get("enabled") and p["start_time"] <= klok < p["end_time"]
                   for p in self.schema.get("periods") or [])

    def opdracht(self, watt: float, nu: dt.datetime) -> None:
        # In zijn eigen stand onthoudt hij het getal wel (het staat in het
        # register), maar hij doet er pas iets mee als hij weer extern gestuurd wordt.
        if not self.zelf:
            self.wachtrij.append((nu + dt.timedelta(seconds=self.volgt_na_s), watt))
        self.opdracht_op, self.opdracht_w = nu, watt

    def zet_modus(self, modus: str, nu: dt.datetime) -> None:
        if modus != self.modus:
            self.extern_op = nu
        self.modus = modus
        self.wachtrij = []
        if not self.zelf:
            # Terug naar externe sturing: hij voert uit wat er in het register staat.
            self.wachtrij.append((nu + dt.timedelta(seconds=self.volgt_na_s), self.opdracht_w))

    def eigen_regel(self, nu: dt.datetime, rest_w: float) -> None:
        """Zijn eigen lus: de meter zonder hem op nul, op zijn eigen tempo."""
        if not self.zelf:
            return
        if self.eigen_op is not None and (nu - self.eigen_op).total_seconds() < self.eigen_tik_s:
            return
        self.eigen_op = nu
        doel = max(-self.max_ontladen_w, min(self.max_laden_w, -rest_w))
        if self.schema_vak(nu):
            # In een vak van het net: laden op het deel van zijn vermogen, het huis van het net.
            vol = self.growatt_stopt_zelf and self.soc >= float(self.schema.get("charge_stop_soc") or 100)
            doel = 0.0 if vol else self.max_laden_w * float(self.schema.get("charge_power") or 0) / 100.0
        laatste = self.wachtrij[-1][1] if self.wachtrij else self.vermogen_w
        if abs(doel - laatste) > 20.0:
            self.wachtrij.append((nu + dt.timedelta(seconds=self.eigen_na_s), doel))

    def sensor_w(self, nu: dt.datetime) -> float:
        """Wat de vermogenssensor van de batterij nu meldt."""
        echt = self.sensor_verloop[-1][1] if self.sensor_verloop else 0.0
        if self.sensor_na_s <= 0 and self.sensor_echo_s <= 0:
            return echt
        if (self.opdracht_op is not None
                and 0 <= (nu - self.opdracht_op).total_seconds() < self.sensor_echo_s):
            return self.opdracht_w
        toen = nu - dt.timedelta(seconds=self.sensor_na_s)
        oud = echt
        for t, w in reversed(self.sensor_verloop):
            oud = w
            if t <= toen:
                break
        if self.sensor_aanloop and abs(echt - oud) > 1.0:
            return oud + 0.4 * (echt - oud)
        return oud

    def stap(self, nu: dt.datetime, seconden: float) -> float:
        """Wat hij deze stap doet, in watt aan de wisselstroomkant, laden positief."""
        klaar = [w for t, w in self.wachtrij if t <= nu]
        if klaar:
            self.vermogen_w = klaar[-1]
            self.wachtrij = [(t, w) for t, w in self.wachtrij if t > nu]
        w = max(-self.max_ontladen_w, min(self.max_laden_w, self.vermogen_w))
        if self.modus not in ("self_consumption", "third_party_control"):
            # Een stand die de bewoner zelf koos (v0.258.0), zoals Custom Mode van de Anker zonder schema: niets. Bij de
            # eigenaar op 29-11-2026 gaf de Anker daarin 26 minuten 0 W, op 75%.
            w = 0.0
        if (w > 0 and self.soc >= self.soc_max) or (w < 0 and self.soc <= self.soc_min):
            w = 0.0
        if self.eigenwijs and self.eigenwijs[0] <= nu.strftime("%H:%M") < self.eigenwijs[1] and self.soc < 100.0:
            w = self.max_laden_w
        if self.staakt and self.staakt[0] <= nu.strftime("%H:%M") < self.staakt[1] and w < 0:
            w = 0.0
        if self.neemt_niet and w > 0:
            w = 0.0
        if self.laatste_zelf:
            vanaf, zelf_w = self.laatste_zelf
            # Tot 100%, ook als de laadgrens intussen terug is: de Anker van de eigenaar laadde na de laadgrens van 95 door.
            if self.soc < vanaf or self.soc >= 100.0:
                self.laatste_bezig = False
            elif w > 0:
                self.laatste_bezig = True
            if self.laatste_bezig:
                w = zelf_w
        self.sensor_verloop.append((nu, w))
        grens = nu - dt.timedelta(seconds=self.sensor_na_s + 60)
        while len(self.sensor_verloop) > 2 and self.sensor_verloop[0][0] < grens:
            self.sensor_verloop.pop(0)
        eta = math.sqrt(self.rte)
        kwh = w / 1000 * seconden / 3600
        if self.vast_ontladen_w and w:
            if kwh >= 0:
                self.soc += kwh * self.laden_eta / self.capaciteit_kwh * 100
                self.teller_in += kwh
            else:
                self.soc += (kwh - self.vast_ontladen_w / 1000 * seconden / 3600) / self.capaciteit_kwh * 100
                self.teller_uit += -kwh
        elif kwh >= 0:
            self.soc += kwh * eta / self.capaciteit_kwh * 100
            self.teller_in += kwh
        else:
            self.soc += kwh / eta / self.capaciteit_kwh * 100
            self.teller_uit += -kwh
        if self.eigen_w:
            self.soc -= self.eigen_w / 1000 * seconden / 3600 / self.capaciteit_kwh * 100
        self.soc = max(0.0, min(100.0, self.soc))
        return w


@dataclass
class Prijzen:
    markt: list[float] = field(default_factory=lambda: list(MARKT))
    bekend_om: str = "13:00"     # vanaf dan is de dag van morgen bekend
    energiebelasting: float = 0.1088
    opslag: float = 0.02
    btw: float = 21.0
    terugleverkosten: float = 0.0
    # Echte all-in prijzen per dag, "2026-09-05": [24 prijzen]. Een dag die
    # hier niet in staat valt terug op `markt`. Zo draait een scenario op
    # precies de prijzen die een klant op dat moment zag. Met 96 prijzen is het
    # een dag in kwartieren, zoals Frank en Nord Pool ze sinds 2025 geven.
    per_dag: dict[str, list[float]] | None = None

    @staticmethod
    def _plek(dag: list[float], moment: dt.datetime) -> int:
        if len(dag) == 96:
            return moment.hour * 4 + moment.minute // 15
        return moment.hour

    def blok_min(self, dag: dt.date) -> int:
        """Hoe lang een prijsblok op die dag duurt, in minuten."""
        rij = (self.per_dag or {}).get(dag.isoformat())
        return 15 if rij is not None and len(rij) == 96 else 60

    def kaal(self, moment: dt.datetime) -> float:
        dag = (self.per_dag or {}).get(moment.date().isoformat())
        if dag is not None:
            return dag[self._plek(dag, moment)] / (1 + self.btw / 100) - self.energiebelasting - self.opslag
        return self.markt[moment.hour]

    def all_in(self, moment: dt.datetime) -> float:
        dag = (self.per_dag or {}).get(moment.date().isoformat())
        if dag is not None:
            return dag[self._plek(dag, moment)]
        return (self.kaal(moment) + self.energiebelasting + self.opslag) * (1 + self.btw / 100)

    def lijst(self, nu: dt.datetime, all_in: bool, tot_dag: dt.date | None = None) -> list[dict]:
        dagen = [nu.date()]
        if nu.hour + nu.minute / 60 >= _uur(self.bekend_om):
            dagen.append(nu.date() + dt.timedelta(days=1))
        # Voor het optimum: alles tot en met een dag, alsof alles al bekend was.
        while tot_dag is not None and dagen[-1] < tot_dag:
            dagen.append(dagen[-1] + dt.timedelta(days=1))
        uit = []
        for dag in dagen:
            blok = dt.timedelta(minutes=self.blok_min(dag))
            van = dt.datetime.combine(dag, dt.time(0))
            while van.date() == dag:
                prijs = self.all_in(van) if all_in else self.kaal(van)
                uit.append({
                    "from": van.isoformat(),
                    "till": (van + blok).isoformat(),
                    "price": round(prijs, 5),
                })
                van += blok
        return uit


# --- het scenario ------------------------------------------------------------


@dataclass
class Scenario:
    naam: str
    uitleg: str = ""
    contract: str = "vast"   # vast | vast-salderen | dynamisch | dynamisch-markt | dynamisch-salderen
    # Een vast gascontract met deze prijs per m³ (v0.277.0), of None: geen gas.
    gas_prijs: float | None = None
    # De marktsensor is dezelfde als de all-in sensor, zoals in de eerste woning: dan
    # is de opbrengst van teruglevering onbekend (`_prices` in coach.py).
    markt_is_all_in: bool = False
    zon: Zon = field(default_factory=Zon)
    huis: Huis = field(default_factory=Huis)
    auto: Auto = field(default_factory=Auto)
    paal: Paal = field(default_factory=Paal)
    prijzen: Prijzen = field(default_factory=Prijzen)
    begin: str = "2026-09-07 06:55"     # een maandag
    duur_uren: float = 24.0
    # Hoe fijn de wereld tikt. De coach draait hoe dan ook elke minuut een
    # ronde; met een fijnere stap ziet hij ook wat er tússen twee ronden
    # gebeurt, zoals een oven die aangaat, en luistert hij mee op de fasen.
    stap_seconden: int = 60
    kabel_erin: str | None = "07:00"    # op de eerste dag; None: hangt er al
    klaar_om: str | None = "06:00"
    # Meer klaar-tijden op een dag voor de paal (v0.270.0, `also_done_by`): klaar om 07:00 én 19:00.
    ook_klaar_om: list = field(default_factory=list)
    # Weekdagen (0 is maandag) die in het schema uitgevinkt zijn. Dan schuift de
    # klaar-tijd naar de eerstvolgende dag die wel aan staat.
    dagen_uit: tuple = ()
    niet_voor: str | None = None
    uiterlijk_starten: str | None = None
    schema_aan: bool = True
    # De laadmodus zonder planning (v0.87.0): "zon", "continu" of "goedkoopst".
    # Alle scenario's van voor die tijd zijn "goedkoopst", zoals de coach toen deed.
    laadmodus: str = "goedkoopst"
    # De nachtstrategie op Strategie (v0.90.0).
    nachtstrategie: bool = True
    # De voorrang bij zonoverschot (v0.92.0): regels {device, limit}, met de
    # ids van het virtuele huis ("paal", "batterij", "boiler"). Leeg is de standaard.
    zon_voorrang: list = field(default_factory=list)
    # De voorrang bij planningen (v0.93.0): ids van eerst naar laatst.
    plan_voorrang: list = field(default_factory=list)
    continu_amps: int = 6
    # Vanaf welk deel van de ondergrens de modus zon begint, in procent (v0.103.0).
    zon_start: int = 90
    # Of de coach een Alfen van fasen mag laten wisselen (v0.104.0); de paal heeft
    # daarvoor `fasen_keuze` nodig.
    fasen_wisselen: bool = False
    # Zonder accustand, in de goedkope uren (v0.185.0): het vinkje bij de paal.
    goedkoop_blok: bool = False
    net: str = "split"                  # split | signed | signed-omgekeerd
    aansluiting_fasen: int = 3
    zekering: float = 25.0
    lastbewaker: bool = False
    # De marge onder de hoofdzekering die de bewoner koos (`strategy.fuse_margin_amps`, v0.192.0).
    marge: float | None = None
    # Een Easee Equalizer: houdt de som van huis en paal zelf onder de zekering,
    # meldt hoeveel hij vrijgeeft, en de paal zegt waarom hij geknepen wordt.
    equalizer: bool = False
    # dashboard | forecast_solar | forecast_solar_sensoren | sensoren | geen.
    # "forecast_solar" is ook het energiedashboard, maar met de sleutels zoals
    # Forecast.Solar ze zet: op het eind van het uur (v0.100.0, zie
    # `zonkromme_uit` in coach.py). "forecast_solar_sensoren" is Forecast.Solar
    # zonder energiedashboard: de kromme alleen via de integratie van de
    # ingevulde sensoren, en die sensoren zelf een uur achter (v0.100.1).
    voorspeller: str = "dashboard"
    # Een weerentiteit met een uurverwachting en een plek op de kaart (v0.151.0), voor de
    # zon uit eigen opwek: de bewolking volgt het weer van `zon` (`Wereld.bewolking`). Een woord uit
    # `Wereld.BEWOLKING` (of "regen", 100%) is een weerbericht dat iets anders zegt dan het dak doet (v0.217.0).
    weer: bool | str = False
    # Welk deel van een heldere dag het dak de zeven dagen vóór de proef gaf, in de kwartieropslag (v0.217.0).
    # Zonder: twee bewolkte dagen en vijf heldere.
    opwek_eerder: float | None = None
    # Wat de coach bij een eerdere beurt over deze auto leerde: kW per band van
    # tien procent, zoals `car_pace` in de instellingen, of (kW, vanaf welke
    # accustand hij remde). Zie `_tempo_leren`.
    geleerd_tempo: dict = field(default_factory=dict)
    # Hoeveel eerdere beurten de auto aan deze paal alleen op één fase laadde, en nooit op drie (`car_phases`,
    # v0.200.0). Pas vanaf de tweede zulke beurt zegt de coach dat het profiel niet klopt.
    een_fase_eerder: int = 0
    # Of de auto hier eerder op drie fasen laadde: dan is één fase de keuze van de paal (v0.200.0).
    drie_eerder: bool = False
    # Een vaatwasser in huis, met haar eigen schema ("klaar om"); None is geen.
    vaatwasser: Vaatwasser | None = None
    vaatwasser_klaar_om: str | None = "07:00"
    vaatwasser_uiterlijk: str | None = None
    vaatwasser_niet_eerder: str | None = None
    # Mag uitlopen tot (v0.281.0), of None: de klaar-tijd is hard. En of hij uit de accu mag (standaard ja).
    vaatwasser_uitloop: str | None = None
    vaatwasser_accu: bool = True
    # De eigen programmatabel van de klant (rijen zoals `programs` in de
    # instellingen); None is de opgave van de fabrikant.
    vaatwasser_tabel: list | None = None
    # Welk programma erop staat bij een domme vaatwasser (de sleutel).
    vaatwasser_programma: str = "eco_50"
    # Wat de coach bij een eerdere beurt al mat (rijen zoals `program_measured`).
    vaatwasser_gemeten: list = field(default_factory=list)
    # Een boiler op een smart plug, met zijn eigen "klaar om"; None is geen.
    boiler: Boiler | None = None
    boiler_klaar_om: str | None = "07:00"
    # Meer klaar-tijden op een dag (v0.269.0, `also_done_by`): warm om 07:00 én om 18:00.
    boiler_ook_klaar_om: list = field(default_factory=list)
    # Op deze momenten de vooruitblik bewaren (v0.295.0), zoals het paneel hem vraagt: "14:00", "+1 02:00".
    vooruitblik_om: list = field(default_factory=list)
    # Aan op zonoverschot vanaf een eigen drempel (v0.271.0): `boiler` bij het apparaat, zoals
    # {"sun_from_w": 1000, "sun_hysteresis_w": 200, "sun_overrun_min": 5}.
    boiler_instelling: dict = field(default_factory=dict)
    # Wat de coach van deze boiler al geleerd had (een rij zoals
    # `boiler_learned` in de instellingen); leeg is: hij begint met meten.
    boiler_geleerd: dict = field(default_factory=dict)
    # Een airco (v0.119.0); None is geen. De temperatuur die de bewoner wil,
    # waarop hij aan mag ("zon", "goedkoop" of "beide", v0.119.1), en of er
    # alleen een typeplaatje is (geen vermogenssensor). Het typeplaatje vult de
    # installateur altijd in.
    airco: Airco | None = None
    airco_doel: float = 23.0
    airco_aan_op: str = "zon"
    airco_plaatje: bool = False
    # Een thuisbatterij; None is geen. En of de coach de paal stuurt: in de
    # eerste woning deed iets anders dat, en dan ziet de coach alleen zijn
    # vermogen.
    batterij: Batterij | None = None
    paal_stuurbaar: bool = True
    # Wat de coach van de batterij al bijhield (een rij zoals `battery_state`).
    batterij_stand: dict = field(default_factory=dict)
    vast_prijs: float = 0.28
    vast_teruglevering: float = 0.07
    vast_terugleverkosten: float = 0.0
    # Wat een vast contract vanaf 1 januari 2027 zegt (v0.134.0); None houdt het
    # bedrag erboven, zoals `_teruglevering` in coach.py.
    vast_teruglevering_na: float | None = None
    vast_terugleverkosten_na: float | None = None
    # Een prijs vanaf een datum binnen het contract (v0.272.0): (("2027-01-01", 0.237366),),
    # zoals `fixed.prices_from`.
    vast_vanaf: tuple = ()
    # Een contract in Portugal (v0.137.0): `contract.pt` zoals in const.py. None is Nederland.
    pt: dict | None = None
    # Hoe de leverancier terugleverkosten rekent (v0.135.0): "kwh", "overschot",
    # "schalen" of "geen"; zie `kosten_per_kwh` in prijsopbouw.py.
    kosten_vorm: str = "kwh"
    # Of het huis over de afrekenperiode netto teruglevert (v0.135.0); None is
    # onbekend, en dan telt het vinkje. Het virtuele huis heeft geen recorder,
    # dus de coach krijgt de balans die hij anders uit de meter had gehaald.
    netto_terug: bool | None = None
    # Een dynamisch contract dat binnen salderen de hele all-in prijs teruggeeft.
    salderen_vol: bool = False
    # (tijd, actie, argument): ("13:10", "kabel_uit", None), ("18:00", "pauze", True),
    # ("12:00", "snelladen", True), ("09:30", "soc_opgeven", 40), ("11:00", "p1_weg", 3),
    # ("20:00", "oven", 30)
    gebeurtenissen: list[tuple] = field(default_factory=list)
    # Een integratie die na herladen of een herstart zoveel minuten online zegt met de oude stand, terwijl de
    # automaat van de paal uit staat (v0.210.0). Een Easee in een klantwoning op 09-11-2026: 17:59. Met 0 is er
    # geen integratie om te herladen.
    paal_cache_min: int = 0
    # De integraties van de paal en van de auto, voor een internetstoring (v0.240.0, `internet_weg`): een paal die
    # zonder internet herladen wordt, blijft dood tot hij met internet herladen wordt, zoals een Easee.
    internet_integraties: bool = False
    # De herinnering om de auto aan te sluiten bij de paal (v0.212.0), zoals `reminder` in de instellingen, of None.
    herinnering: dict | None = None
    # Wat "oven" aanzet, in watt; valt over de fasen zoals `Huis.verdeling`.
    # 5,5 kW met 80% op één fase is een warmtepomp zoals in de klantwoning.
    oven_w: float = 3000.0
    # Een groep met een eigen zekering waar de paal op hangt (v0.75.0 in de
    # coach, sinds v0.98.0 ook hier): de zekering in ampère, en wat de rest van
    # die groep trekt, in watt op L1. Zoals de garage van de eerste woning: 3x16 A
    # met een eigen kWh-meter. None is geen groep.
    groep_amps: float | None = None
    groep_last_w: float = 0.0
    # De thuisbatterij hangt ook in die groep, op haar eigen fase (v0.164.0).
    batterij_in_groep: bool = False
    # Of die groep een eigen meter heeft (v0.164.1). Zonder kent de coach alleen de toezeggingen.
    groep_meter: bool = True
    # De meter meldt de fasestromen in hele ampères, en Home Assistant geeft
    # alleen door wat verandert: zo doet een slimme meter op de P1-poort het.
    # De coach krijgt dan alleen de wissels, niet elke stap een meting, en een
    # last die aan en uit gaat telt in zijn mediaan even vaak hoog als laag.
    # Standaard uit: dan meldt de meter elke stap, met twee decimalen.
    fase_hele_amps: bool = False
    # Een paal die van toestand wisselt wekt de coach meteen, zoals in Home
    # Assistant: de ronde valt dan in de seconde waarin de auto stopt, met de
    # meterwaarde van daarvoor. Standaard uit, zodat de oudere scenario's hun
    # ronden houden waar ze waren.
    ronde_bij_status: bool = False

    def kopie(self, **wijzigingen) -> "Scenario":
        return dataclasses.replace(self, **wijzigingen)


# --- wat er gebeurde ---------------------------------------------------------


@dataclass
class Regel:
    tijd: dt.datetime
    regel: str
    amps: int
    reden: str
    plan: str
    paal_w: float
    paal_amps: float
    soc: float
    zon_w: float
    huis_w: float
    over_w: float
    inkoop_w: float
    terug_w: float
    prijs: float | None
    fase_amps: list[float]
    status: str
    # Wat de coach zelf zegt nog te moeten laden, uit `plan_ahead`. Dat is het
    # getal dat de bewoner op de kaart leest, en het hangt aan de accustand
    # zoals de coach die kent; zie `_soc_bijgeteld` in coach.py.
    nodig_kwh: float | None = None
    # De accustand zoals de coach hem kent (`_auto_soc`), naast de echte in `soc` (v0.234.0).
    soc_coach: float | None = None
    # Wat het plan van de paal uit de thuisbatterij verwacht, en wat het uurplan
    # van de batterij de auto denkt te geven (v0.95.0). Die twee horen gelijk
    # op te lopen, en in de buurt te komen van wat er werkelijk gebeurt.
    accu_plan_kwh: float | None = None
    bat_auto_plan_kwh: float | None = None
    # Wat de tijdlijn van de paal zegt over het uur van nu (laadt of niet) en wanneer hij klaar is
    # (`expected_done`), zoals de vooruitblik en de batterij het lezen (v0.252.0).
    plan_laadt_nu: bool | None = None
    verwacht_klaar: str | None = None


def _plan_laadt_nu(plan: dict | None, nu: dt.datetime) -> bool | None:
    """Of het blok van de tijdlijn waar `nu` in valt laadt, of None zonder tijdlijn of blok."""
    for blok in (plan or {}).get("blocks") or []:
        try:
            van, tot = dt.datetime.fromisoformat(blok["start"]), dt.datetime.fromisoformat(blok["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if van <= nu < tot:
            return bool(blok.get("charging")) and float(blok.get("kwh") or 0.0) > 0
    return None


@dataclass
class Verloop:
    scenario: Scenario
    regels: list[Regel] = field(default_factory=list)
    meldingen: list[tuple[dt.datetime, str]] = field(default_factory=list)
    opdrachten: list = field(default_factory=list)
    geladen_kwh: float = 0.0
    uit_zon_kwh: float = 0.0
    uit_net_kwh: float = 0.0
    betaald: float = 0.0          # aan het net, tegen de inkoopprijs
    misgelopen: float = 0.0       # zon die anders teruggeleverd was
    optimum: float | None = None  # met de hele dag vooraf bekend
    klaar_op: dt.datetime | None = None
    soc_bij_klaar_tijd: float | None = None
    klaar_tijd: dt.datetime | None = None
    hoogste_fase: float = 0.0
    # Hoe lang één regel duurt, in uren. Energie is vermogen maal dit getal.
    stap_uur: float = 1 / 60
    fouten: list[str] = field(default_factory=list)
    # De laadbeurten zoals de coach ze in de opslag zette: kWh, betaald, bespaard.
    beurten: list = field(default_factory=list)
    # Alles wat er in het tabje Meldingen staat, ook wat niet naar de telefoon
    # ging: rijen met `message` en `kind` (kritiek, melding, besluit).
    geschiedenis: list = field(default_factory=list)
    # Hoe vaak de paal zelf de sessie herstartte omdat de auto over de groep ging.
    paal_herstarts: int = 0
    # De hoogste stroom op een fase van de groep, gemeten (v0.164.0).
    groep_max_a: float = 0.0
    groep_boven: list = field(default_factory=list)
    # Opdrachten aan de paal die niet aankwamen (`paal_onbereikbaar`, v0.163.3).
    paal_geweigerd: int = 0
    # Opdrachten die de coach stuurde terwijl de automaat van de paal uit stond (v0.209.0). Hoort na de
    # eerste twee minuten nul te zijn.
    paal_offline_opdrachten: list = field(default_factory=list)
    # Wanneer de coach de integratie van de paal herlaadde (v0.210.0, `paal_cache_min`).
    paal_herladen: list = field(default_factory=list)
    # En wanneer de paal na een internetstoring weer iets zei (v0.240.0, `internet_weg`).
    paal_terug: dt.datetime | None = None
    # Hoe vaak een Alfen op zijn veilige stroom terugviel omdat de coach
    # zijn limiet niet op tijd opnieuw schreef. Hoort nul te zijn.
    paal_terugvallen: int = 0
    # Wat de coach aan het eind over de auto geleerd had: kW per band, en per
    # band vanaf welke accustand de auto remde (v0.128.0).
    geleerd: dict = field(default_factory=dict)
    geleerd_van: dict = field(default_factory=dict)
    # De vaatwasser: wanneer de coach op start drukte, wanneer hij draaide,
    # wanneer hij klaar was, en wat hij aan energie en geld kostte.
    vw_gedrukt: list = field(default_factory=list)
    # Wat de coach met de stroomschakelaar deed (v0.294.0): (moment, dienst).
    vw_stroom: list = field(default_factory=list)
    # De vooruitblik op de momenten van `vooruitblik_om` (v0.295.0): (moment, wat `vooruitblik` gaf).
    vooruit: list = field(default_factory=list)
    vw_gestart: dt.datetime | None = None
    vw_klaar: dt.datetime | None = None
    vw_kwh: float = 0.0
    vw_betaald: float = 0.0
    # Elke beurt apart: (gestart, klaar, met een gemeten programma gepland).
    vw_beurten: list = field(default_factory=list)
    # Wat de coach aan het eind over de programma's gemeten had.
    vw_gemeten: list = field(default_factory=list)
    # Wanneer de coach de bewoner vroeg om hem aan te zetten (domme machine).
    vw_gevraagd: list = field(default_factory=list)
    # Of de vaatwasser aan het eind vrijgegeven stond (ready_devices).
    vw_vrij_eind: bool = False
    # De regel van de vaatwasser per ronde, als hij veranderde (v0.242.0), en de ERROR-regels van de coach.
    vw_regels: list = field(default_factory=list)
    log_fouten: list = field(default_factory=list)
    # De boiler: wanneer de stroom erop en eraf ging, wat erin ging en wat dat
    # kostte, hoe leeg het vat onderweg werd en hoe vol het was op de
    # klaar-tijd. Dat laatste is waar het om gaat: er hoort warm water te zijn
    # als de bewoner onder de douche stapt.
    boiler_schakels: list = field(default_factory=list)
    # Elke wissel van de regel: (tijd, regel, overschot in W) (v0.271.0).
    boiler_regels: list = field(default_factory=list)
    boiler_kwh: float = 0.0
    boiler_betaald: float = 0.0
    boiler_zon_kwh: float = 0.0
    boiler_bij_klaar: float | None = None
    # Wat er in het vat zat op elke klaar-tijd, per dag: {"2026-09-08 18:00": 5.8} (v0.269.0).
    boiler_om: dict = field(default_factory=dict)
    # De accustand op elke klaar-tijd van de paal en een uur ervoor, per dag: {"2026-09-08 19:00": 80.0}
    # (v0.270.0, alleen met `ook_klaar_om`).
    soc_om: dict = field(default_factory=dict)
    boiler_laagste: float | None = None
    # Wat de coach aan het eind van deze boiler geleerd had.
    boiler_geleerd: dict = field(default_factory=dict)
    # De airco (v0.119.0): elke opdracht van de coach (tijd, stand), wat de
    # bewoner deed, wat hij trok en hoeveel daarvan zon was, en de kamer.
    airco_opdrachten: list = field(default_factory=list)
    airco_bewoner: list = field(default_factory=list)
    airco_kwh: float = 0.0
    airco_zon_kwh: float = 0.0
    airco_betaald: float = 0.0
    airco_aan: list = field(default_factory=list)
    airco_laagste: float | None = None
    airco_hoogste: float | None = None
    airco_standen: list = field(default_factory=list)
    # Wat de coach van de kamer leerde (v0.207.0), `airco_learned` aan het eind.
    airco_geleerd: dict = field(default_factory=dict)
    # Wat de coach aan het eind over de fase van de boiler mat (v0.301.0, `phase_measured`).
    fase_gemeten: dict = field(default_factory=dict)
    # De thuisbatterij: elke opdracht die de coach gaf, het verloop per stap
    # (tijd, meter, batterij, accustand, stand), wat het huis van het net nam en
    # eraan gaf, en wat de dag kostte met en zonder batterij.
    bat_opdrachten: list = field(default_factory=list)
    bat_modi: list = field(default_factory=list)
    # De laadgrens die de coach schreef, voor de wekelijkse volle beurt.
    bat_grenzen: list = field(default_factory=list)
    # De fasewissels van een Alfen (v0.104.0): (tijd, fasen, trok de auto toen).
    fase_wissels: list = field(default_factory=list)
    bat_verloop: list = field(default_factory=list)
    # Wat de kaart van de batterij per stap zei: (tijd, opgeleverd, voorraad).
    bat_kaart: list = field(default_factory=list)
    bat_afname_kwh: float = 0.0
    bat_levering_kwh: float = 0.0
    bat_kosten_met: float = 0.0
    bat_kosten_zonder: float = 0.0
    # Per stap wat het huis zonder batterij van het net vroeg (W), en de prijs en
    # de terugleverprijs van dat moment: de invoer voor de optimizer (v0.132.0).
    bat_stappen: list = field(default_factory=list)
    # Wat de dag met de batterij gekost had als een optimizer hem had gestuurd
    # die alles vooraf wist, per kwartier; zie `bat_optimizer`.
    bat_optimizer: float | None = None
    bat_stand: dict = field(default_factory=dict)
    # De reden op de kaart van de batterij, bij elke wijziging (tijd, reden); v0.260.0.
    bat_redenen: list = field(default_factory=list)
    # De vloer van een Growatt zoals de coach hem bewaarde, bij elke wijziging (tijd, vloer); v0.255.0.
    bat_vloeren: list = field(default_factory=list)
    # Een Growatt (v0.150.0): elke schrijfactie (tijd, mains, vermogen, stop, vakken), en
    # hoeveel er faalden omdat ze te snel na de vorige kwamen.
    gw_schrijf: list = field(default_factory=list)
    gw_gefaald: int = 0
    # Wanneer de coach het laadschema teruglas (v0.285.0).
    gw_lees: list = field(default_factory=list)

    def bat_wissels(self) -> int:
        """Hoe vaak de batterij van richting wisselde of aan- en uitging."""
        tekens = [0 if abs(w) < 1 else (1 if w > 0 else -1) for _, w in self.bat_opdrachten]
        return sum(1 for a, b in zip(tekens, tekens[1:]) if a != b)

    def bat_richtingen(self) -> int:
        """Hoe vaak de batterij van laden naar ontladen ging of terug; aan en uit telt niet."""
        tekens = [1 if w > 0 else -1 for _, w in self.bat_opdrachten if abs(w) >= 1]
        return sum(1 for a, b in zip(tekens, tekens[1:]) if a != b)

    def bat_minuten(self, stand: str) -> float:
        return sum(1 for r in self.bat_verloop if r[4] == stand) * self.stap_uur * 60

    def bat_soc_op(self, tijd: str, dag: int = 0) -> float | None:
        doel = _moment_op(self.regels[0].tijd, tijd) + dt.timedelta(days=dag)
        for r in self.bat_verloop:
            if r[0] >= doel:
                return r[3]
        return None

    @property
    def kosten(self) -> float:
        return self.betaald + self.misgelopen

    def wissels(self) -> int:
        """Hoe vaak de paal aan of uit ging."""
        n = 0
        vorige = None
        for r in self.regels:
            laadt = r.paal_amps > 0
            if vorige is not None and laadt != vorige:
                n += 1
            vorige = laadt
        return n

    def net_kwh_tussen(self, van: str, tot: str) -> float:
        """Uit het net geladen tussen twee kloktijden, elke dag van de proef."""
        som = 0.0
        for r in self.regels:
            u = r.tijd.hour + r.tijd.minute / 60
            if _uur(van) <= u < _uur(tot):
                som += max(0.0, r.paal_w - max(0.0, r.zon_w - r.huis_w)) / 1000 * self.stap_uur
        return som

    def zon_kwh_tussen(self, van: str, tot: str) -> float:
        som = 0.0
        for r in self.regels:
            u = r.tijd.hour + r.tijd.minute / 60
            if _uur(van) <= u < _uur(tot):
                som += min(r.paal_w, max(0.0, r.zon_w - r.huis_w)) / 1000 * self.stap_uur
        return som

    def regels_met(self, naam: str) -> list[Regel]:
        return [r for r in self.regels if naam in r.regel]


# --- de instellingen van de coach --------------------------------------------

# Alles wat de integratie van de paal geeft (v0.240.0): in een internetstoring valt dat samen stil.
PAAL_SENSOREN = ("online", "status", "stroom", "vermogen", "teller", "dyn", "max", "circuit", "alfen_charging",
                 "alfen_connected", "alfen_fasen", "alfen_limit", "alfen_mode3")
E = {
    "status": "sensor.v_paal_status",
    "stroom": "sensor.v_paal_stroom",
    "vermogen": "sensor.v_paal_vermogen",
    "max": "sensor.v_paal_max",
    "dyn": "sensor.v_paal_dyn",
    "circuit": "sensor.v_paal_circuit",
    "g_l1": "sensor.v_groep_stroom_l1",
    "g_l2": "sensor.v_groep_stroom_l2",
    "g_l3": "sensor.v_groep_stroom_l3",
    "teller": "sensor.v_paal_teller",
    "zon": "sensor.v_zon",
    "afname": "sensor.v_afname",
    "teruglevering": "sensor.v_teruglevering",
    "net": "sensor.v_net",
    "l1": "sensor.v_l1", "l2": "sensor.v_l2", "l3": "sensor.v_l3",
    "soc": "sensor.v_auto_soc",
    "auto_status": "sensor.v_auto_laadstatus",
    "auto_plek": "device_tracker.v_auto",
    "auto_kabel": "binary_sensor.v_auto_kabel",
    "online": "binary_sensor.v_paal_online",
    "equalizer": "sensor.v_equalizer",
    "reden": "sensor.v_paal_reden",
    "prijs": "sensor.v_prijs",
    "markt": "sensor.v_markt",
    "zon_rest": "sensor.v_zon_rest",
    "zon_dit_uur": "sensor.v_zon_dit_uur",
    "zon_volgend_uur": "sensor.v_zon_volgend_uur",
    "zon_piek": "sensor.v_zon_piek",
    "vw_status": "sensor.v_vaatwasser_status",
    "vw_programma": "select.v_vaatwasser_programma",
    "vw_rest": "sensor.v_vaatwasser_rest",
    "vw_deur": "binary_sensor.v_vaatwasser_deur",
    "vw_start": "button.v_vaatwasser_start",
    "vw_stop": "button.v_vaatwasser_stop",
    "vw_actief": "sensor.v_vaatwasser_actief",
    "vw_afstand": "binary_sensor.v_vaatwasser_afstand",
    "vw_stroom": "switch.v_vaatwasser_stroom",
    "vw_vermogen": "sensor.v_vaatwasser_vermogen",
    "vw_teller": "sensor.v_vaatwasser_teller",
    "boiler_vermogen": "sensor.v_boiler_vermogen",
    "boiler_switch": "switch.v_boiler",
    "water": "sensor.v_water",
    "airco_klimaat": "climate.v_airco",
    "airco_vermogen": "sensor.v_airco_vermogen",
    "airco_buiten": "sensor.v_buiten",
    "bat_soc": "sensor.v_batterij_soc",
    "bat_vermogen": "sensor.v_batterij_vermogen",
    "bat_stuur": "number.v_batterij_vermogen",
    "bat_richting": "select.v_batterij_richting",
    "bat_modus": "select.v_batterij_modus",
    "bat_cap": "sensor.v_batterij_capaciteit",
    "bat_hoog": "number.v_batterij_laadgrens",
    "bat_laag": "number.v_batterij_ontlaadgrens",
    "bat_in": "sensor.v_batterij_meter_in",
    "gw_laden": "sensor.v_growatt_accu_laden",
    "gw_ontladen": "sensor.v_growatt_accu_ontladen",
    "gw_in": "sensor.v_growatt_accu_geladen_levenslang",
    "gw_uit": "sensor.v_growatt_accu_ontladen_levenslang",
    "bat_uit": "sensor.v_batterij_meter_uit",
    "alfen_limit": "number.v_paal_limiet",
    "alfen_connected": "sensor.v_paal_auto_aangesloten",
    "alfen_charging": "sensor.v_paal_auto_laadt",
    "alfen_mode3": "sensor.v_paal_modus3",
    "alfen_fasen": "select.v_paal_fasen",
}


def instellingen(s: Scenario) -> dict:
    auto = s.auto
    fasen = {"l1": {"current": E["l1"]}, "l2": {"current": E["l2"]}, "l3": {"current": E["l3"]}}
    if s.aansluiting_fasen == 1:
        fasen = {"l1": {"current": E["l1"]}, "l2": {}, "l3": {}}
    bronnen = {
        "solar": E["zon"],
        "grid_mode": "signed" if s.net.startswith("signed") else "split",
        "grid_import": E["afname"],
        "grid_export": E["teruglevering"],
        "grid_signed": E["net"],
        "grid_signed_invert": s.net == "signed-omgekeerd",
        "phases_enabled": True,
        "phases": fasen,
        "solar_forecast": {
            "remaining_today": E["zon_rest"],
            "this_hour": E["zon_dit_uur"],
            "next_hour": E["zon_volgend_uur"],
            "peak_today": E["zon_piek"],
        } if s.voorspeller != "geen" else {},
    }
    if s.boiler is not None and s.boiler.liter_per_kwh:
        # De watermeter bij Contract (v0.302.0).
        bronnen["meters"] = {"water_enabled": True, "water": E["water"]}
    salderen = s.contract.endswith("salderen")
    if s.pt is not None:
        contract = {"type": "fixed", "netting": False, "country": "PT", "pt": s.pt}
    elif s.contract.startswith("vast"):
        contract = {
            "type": "fixed",
            "netting": salderen,
            "fixed": {
                "all_in_price": s.vast_prijs,
                "feed_in_tariff": s.vast_teruglevering,
                "feed_in_costs": s.vast_terugleverkosten,
                "feed_in_tariff_after": s.vast_teruglevering_na,
                "feed_in_costs_after": s.vast_terugleverkosten_na,
                "feed_in_costs_mode": s.kosten_vorm,
                "prices_from": [{"from": datum, "all_in_price": prijs} for datum, prijs in s.vast_vanaf],
            },
        }
    else:
        markt = s.contract == "dynamisch-markt"
        contract = {
            "type": "dynamic",
            "netting": salderen,
            "dynamic": {
                "source": "market" if markt else "all_in",
                "interval": "hour",
                "all_in_entity": "" if markt else E["prijs"],
                "market_entity": E["prijs"] if s.markt_is_all_in else E["markt"],
                "energy_tax": s.prijzen.energiebelasting,
                "supplier_markup": s.prijzen.opslag,
                "vat_percent": s.prijzen.btw,
                "feed_in_costs": s.prijzen.terugleverkosten,
                "feed_in_costs_mode": s.kosten_vorm,
                "netting_full": s.salderen_vol,
            },
        }
    if s.gas_prijs is not None:
        contract["gas"] = {"type": "fixed", "price": s.gas_prijs}
    apparaten = []
    schemas = []
    if s.vaatwasser is not None:
        if s.vaatwasser.miele:
            # Een Miele-wasmachine (v0.124.0): geen vermogenssensor, wel een teller.
            apparaten.append({
                "id": "vaatwasser",
                "type": "wasmachine",
                "name": "Wasmachine",
                "brand": "miele",
                "controllable": True,
                "release_required": s.vaatwasser.vrijgave,
                "entity": "",
                "energy_entity": E["vw_teller"],
                "entities": {
                    "status": E["vw_status"],
                    "program": E["vw_actief"],
                    "remaining": E["vw_rest"],
                    "door": E["vw_deur"],
                    "start": E["vw_start"],
                    "remote_start": E["vw_afstand"],
                },
                "programs": list(s.vaatwasser_tabel or []),
            })
        elif s.vaatwasser.slim:
            apparaten.append({
                "id": "vaatwasser",
                "type": "vaatwasser",
                "name": "Vaatwasser",
                "brand": "home_connect",
                "controllable": True,
                "release_required": s.vaatwasser.vrijgave,
                "entity": E["vw_vermogen"],
                "entities": {
                    "status": E["vw_status"],
                    "program": E["vw_actief"] if s.vaatwasser.lokaal else E["vw_programma"],
                    "remaining": E["vw_rest"],
                    "door": E["vw_deur"],
                    "start": E["vw_start"],
                    "stop": E["vw_stop"],
                    **({"program_select": E["vw_programma"], "remote_start": E["vw_afstand"]}
                       if s.vaatwasser.lokaal else {}),
                    **({"power": E["vw_stroom"]} if s.vaatwasser.stroom_schakelaar else {}),
                },
                "programs": list(s.vaatwasser_tabel or []),
            })
        else:
            # Een domme vaatwasser: alleen een meetstekker, en het programma
            # zoals de bewoner het op de kaart koos.
            apparaten.append({
                "id": "vaatwasser",
                "type": "vaatwasser",
                "name": "Vaatwasser",
                "brand": "overig",
                "controllable": True,
                "entity": E["vw_vermogen"],
                "entities": {},
                "programs": list(s.vaatwasser_tabel or []),
                "program": s.vaatwasser_programma,
            })
        # Of hij uit de accu mag (v0.281.0), voor elke vaatwasser.
        apparaten[-1]["battery_source"] = s.vaatwasser_accu
        schemas.append({
            "device": "vaatwasser",
            "enabled": bool(s.vaatwasser_klaar_om or s.vaatwasser_uiterlijk or s.vaatwasser_niet_eerder),
            "priority": "mid",
            "per_day": False,
            "window": {"not_before": s.vaatwasser_niet_eerder or "", "start_by": s.vaatwasser_uiterlijk or "",
                       "done_by": s.vaatwasser_klaar_om or "", "may_overrun": s.vaatwasser_uitloop or ""},
            "days": [],
        })
    if s.boiler is not None:
        apparaten.append({
            "id": "boiler",
            "type": "boiler",
            "name": "Boiler",
            "controllable": True,
            "entity": E["boiler_vermogen"],
            "entities": {"switch": E["boiler_switch"]},
            "boiler": dict(s.boiler_instelling),
        })
        schemas.append({
            "device": "boiler",
            "enabled": bool(s.boiler_klaar_om),
            "priority": "mid",
            "per_day": False,
            "window": {"not_before": "", "start_by": "", "done_by": s.boiler_klaar_om or "",
                       "also_done_by": list(s.boiler_ook_klaar_om)},
            "days": [],
        })
    if s.airco is not None:
        apparaten.append({
            "id": "airco",
            "type": "airco",
            "name": "Airco",
            "brand": "mitsubishi_electric",
            "controllable": True,
            "entity": "" if s.airco_plaatje else E["airco_vermogen"],
            "entities": {"climate": E["airco_klimaat"], "outdoor": E["airco_buiten"]},
            "airco": {"power_w": s.airco.vermogen_w, "target_c": s.airco_doel,
                      "run_on": s.airco_aan_op, "paused": False},
        })
    if s.batterij is not None and s.batterij.growatt:
        bat = s.batterij
        apparaten.append({
            "id": "batterij", "type": "thuisbatterij", "name": "Thuisbatterij", "brand": "growatt",
            "controllable": bat.growatt_vinkje, "entity": "",
            "entities": {"soc": E["bat_soc"], "charge_power": E["gw_laden"], "discharge_power": E["gw_ontladen"],
                         "accu_in": E["gw_in"], "accu_out": E["gw_uit"]},
            "battery": {"capacity_kwh": bat.capaciteit_kwh, "max_charge_w": None, "max_discharge_w": None,
                        "reserve_enabled": bat.reserve is not None, "reserve_percent": bat.reserve or 0,
                        "grid_charge": bat.net_laden, "grid_charge_below": bat.net_laden_onder,
                        "grid_charge_min_gain": bat.min_winst},
        })
    elif s.batterij is not None:
        bat = s.batterij
        apparaten.append({
            "id": "batterij",
            "type": "thuisbatterij",
            "name": "Thuisbatterij",
            "brand": "anker",
            "controllable": True,
            **({"circuit": "garage"} if s.groep_amps is not None and s.batterij_in_groep else {}),
            "entity": E["bat_vermogen"],
            "entities": {
                "soc": E["bat_soc"],
                "setpoint": E["bat_stuur"],
                "direction": E["bat_richting"],
                "mode": E["bat_modus"],
                "capacity": E["bat_cap"],
                "charge_limit": E["bat_hoog"],
                "discharge_limit": E["bat_laag"],
                **({"energy_in": E["bat_in"], "energy_out": E["bat_uit"]} if bat.meter else {}),
            },
            "battery": {
                "max_charge_w": bat.max_laden_w,
                "max_discharge_w": bat.max_ontladen_w,
                "rte_percent": None if bat.rte_opgegeven is None else bat.rte_opgegeven * 100,
                "phase": ("l1", "l2", "l3")[bat.fase],
                "reserve_enabled": bat.reserve is not None,
                "reserve_percent": bat.reserve or 0,
                "trade": bat.handelen,
                "grid_charge": bat.net_laden,
                "grid_charge_below": bat.net_laden_onder,
                "grid_charge_min_gain": bat.min_winst,
                "car_above": bat.auto_boven,
                "boiler_above": bat.boiler_boven,
                "weekly_full": bat.wekelijks_vol_dag is not None,
                "weekly_full_day": bat.wekelijks_vol_dag or 0,
                "control_mode": "third_party_control",
                "idle_mode": "self_consumption",
                "self_zero": bat.zelf_nul,
            },
        })
    return {
        "battery_state": [{"device": "batterij", **s.batterij_stand}] if s.batterij_stand else [],
        "devices": [*apparaten, {
            "id": "paal",
            "type": "laadpaal",
            "name": "Laadpaal",
            "reminder": s.herinnering or {},
            "brand": s.paal.merk,
            **({"circuit": "garage"} if s.groep_amps is not None else {}),
            "controllable": s.paal_stuurbaar,
            "charge_mode": s.laadmodus,
            "continuous_amps": s.continu_amps,
            "phase_switching": s.fasen_wisselen,
            "goedkoop_blok": s.goedkoop_blok,
            "solar_start_percent": s.zon_start,
            "device_id": "" if s.paal.merk == "alfen" else "virtueel",
            "entity": E["vermogen"],
            "entities": {
                **(
                    {"status": E["status"]}
                    if s.paal.merk != "alfen"
                    else {
                        "limit": E["alfen_limit"],
                        "connected": E["alfen_connected"],
                        "charging": E["alfen_charging"],
                        "mode3": E["alfen_mode3"],
                        **({"phases": E["alfen_fasen"]} if s.paal.fasen_keuze is not None else {}),
                    }
                ),
                "current": E["stroom"],
                "max_limit": E["max"],
                "dynamic_limit": E["dyn"],
                "lifetime_energy": E["teller"],
                "no_current_reason": E["reden"] if s.equalizer else "",
                "circuit_limit": E["circuit"]
                if s.paal.circuit_amps is not None and s.paal.circuit_zichtbaar else "",
                "online": E["online"],
            },
            "cars": [{
                "id": "auto",
                "name": auto.naam,
                "capacity_kwh": auto.capaciteit_kwh,
                "phases": "one" if auto.fasen == 1 else "three",
                "max_amps": auto.max_amps,
                "target_percent": auto.doel,
                "soc_entity": E["soc"] if auto.meldt_soc else "",
                "status_entity": E["auto_status"] if auto.meldt_status else "",
                "location_entity": E["auto_plek"] if auto.meldt_plek else "",
                "plug_entity": E["auto_kabel"] if auto.meldt_plek else "",
                "proefladen": auto.proefladen,
            }],
        }],
        "installation": {
            "phases": s.aansluiting_fasen,
            "fuse_amps": s.zekering,
            "load_balancer": s.lastbewaker or s.equalizer,
            "balancer_entity": E["equalizer"] if s.equalizer else "",
            "circuits": [] if s.groep_amps is None else [{
                "id": "garage", "name": "Garage", "fuse_amps": s.groep_amps, "phases": 3, "parent": "",
                "sensors": {f: {"current": E[f"g_{f}"]} for f in ("l1", "l2", "l3")} if s.groep_meter else {},
            }],
        },
        "sources": bronnen,
        "contract": contract,
        "strategy": {
            "level": "steer",
            "night_strategy": s.nachtstrategie,
            "fuse_margin_amps": s.marge,
            "solar_priority": s.zon_voorrang,
            "plan_priority": s.plan_voorrang,
            "schedules": [*schemas, {
                "device": "paal",
                "enabled": s.schema_aan,
                "priority": "high",
                "per_day": bool(s.dagen_uit),
                "window": {
                    "not_before": s.niet_voor or "",
                    "start_by": s.uiterlijk_starten or "",
                    "done_by": s.klaar_om or "",
                    "also_done_by": list(s.ook_klaar_om),
                },
                "days": [
                    {"day": dag, "enabled": dag not in s.dagen_uit,
                     "not_before": "", "start_by": "", "done_by": s.klaar_om or "",
                     "also_done_by": list(s.ook_klaar_om)}
                    for dag in range(7)
                ] if s.dagen_uit else [],
            }],
        },
        "active_cars": [{"device": "paal", "car": "auto"}],
        # Eén bewoner die alles wil horen behalve de besluiten, net als in het echt.
        "notifications": {
            "people": [{"id": "p-1", "name": "Bewoner", "target": "virtueel", "user_id": "",
                        "kinds": {"kritiek": True, "melding": True, "besluit": False, "belasting": True}}],
            "load_alert": {"enabled": False, "threshold_percent": 80,
                           "min_interval_minutes": 30, "min_duration_seconds": 60},
        },
        "car_soc": [],
        "car_phases": ([{"device": "paal", "car": "auto", "three": "2026-10-01T10:00:00" if s.drie_eerder else None,
                         "one": s.een_fase_eerder}] if s.een_fase_eerder or s.drie_eerder else []),
        # Wat een eerdere beurt over deze auto leerde, per band van tien procent.
        # Een getal is een band waarin de auto over de hele breedte remde; een
        # paar (kW, vanaf) een auto die pas vanaf die accustand remde (v0.128.0).
        "car_pace": [{"device": "paal", "car": "auto", "band": band,
                      "kw": kw[0] if isinstance(kw, tuple) else kw,
                      "van": kw[1] if isinstance(kw, tuple) else band * 10.0, "at": ""}
                     for band, kw in sorted(s.geleerd_tempo.items())],
        "ready_devices": [],
        "sessions": [],
        # Wat een eerdere beurt over de programma's van de vaatwasser mat.
        "program_measured": [dict(r) for r in s.vaatwasser_gemeten],
        # En wat de coach van de boiler geleerd had.
        "boiler_learned": [{"device": "boiler", **s.boiler_geleerd}] if s.boiler_geleerd else [],
    }


# --- de wereld zelf ----------------------------------------------------------


class Wereld:
    """Alles buiten de coach, en de klok."""

    def __init__(self, s: Scenario):
        self.s = s
        self.zon = dataclasses.replace(s.zon)
        self.huis = dataclasses.replace(s.huis)
        self.vaatwasser = dataclasses.replace(s.vaatwasser) if s.vaatwasser is not None else None
        self.boiler = dataclasses.replace(s.boiler, getapt=set()) if s.boiler is not None else None
        self.boiler_w = 0.0
        self.airco = dataclasses.replace(s.airco, wachtrij=[]) if s.airco is not None else None
        self.airco_w = 0.0
        self.batterij = (dataclasses.replace(s.batterij, wachtrij=[], sensor_verloop=[],
                                             schema=copy.deepcopy(s.batterij.schema))
                         if s.batterij is not None else None)
        self.bat_w = 0.0
        self.groep_max_a = 0.0
        # Elke meting boven de zekering van de groep: tijd, fase, ampère (v0.164.1).
        self.groep_boven: list = []
        self.vw_w = 0.0
        self.vw_gevraagd: dt.datetime | None = None
        self.auto = dataclasses.replace(s.auto, soc_gemeld=[])
        self.paal = dataclasses.replace(s.paal, ontvangen=[])
        self.prijzen = dataclasses.replace(s.prijzen)
        self.nu = dt.datetime.fromisoformat(s.begin)
        # Wie de bedrijfsmodus van de batterij het laatst zette, als dat een bewoner was (v0.258.0).
        self.modus_door: dict | None = None
        # De locatie en de kabel van de gekozen auto (v0.208.0): sinds wanneer ze zo staan.
        self.plek_weg = False
        self.plek_sinds: dt.datetime | None = None
        # Vanaf welke dag `Zon.wolken_per_dag` telt.
        self.zon.eerste_dag = self.nu.date()
        # Wanneer het programma op de vaatwasser gekozen werd, en de eindtijd
        # zoals Home Connect hem laat zien met sinds wanneer: Home Assistant
        # zet `last_changed` alleen als de waarde verandert. Zie
        # `Vaatwasser.eindtijd`.
        vw = s.vaatwasser
        self.vw_gekozen_op = (
            self.nu.replace(hour=int(vw.gekozen[:2]), minute=int(vw.gekozen[3:5]), second=0)
            if vw is not None and vw.gekozen else self.nu
        )
        self.vw_eind_waarde: str | None = None
        self.vw_eind_sinds: dt.datetime | None = None
        self.p1_weg_tot: dt.datetime | None = None
        # De laatste melding van een P1 die niet elke stap meldt: (tijd, netto).
        self.meter_melding: tuple[dt.datetime, float] | None = None
        # Wanneer de Growatt zijn sensoren voor het laatst uit de cloud kreeg.
        self.gw_gemeld: dt.datetime | None = None
        self.stroom_gemeld: tuple[str, dt.datetime | None] = ("", None)
        self.prijzen_weg_tot: dt.datetime | None = None
        # Tot wanneer de zonvoorspeller niets geeft, zoals na een opstart (`voorspeller_weg`, v0.217.0).
        self.voorspeller_weg_tot: dt.datetime | None = None
        self.oven_tot: dt.datetime | None = None
        self.equalizer_vrij: float | None = None
        # Sensoren die tijdelijk `unavailable` zijn, met tot wanneer.
        self.weg: dict[str, dt.datetime] = {}
        # Tot wanneer een opdracht aan de paal niet aankomt (`paal_onbereikbaar`, v0.163.3).
        self.paal_weg_tot: dt.datetime | None = None
        self.online_sinds: dt.datetime | None = None
        # Tot wanneer de integratie na herladen of een herstart online zegt (v0.210.0, `paal_cache_min`).
        self.cache_online_tot: dt.datetime | None = None
        # Wanneer Home Assistant voor het laatst herstartte (v0.285.0, `growatt_weigert_na_start`).
        self.herstart_op: dt.datetime | None = None
        # Een internetstoring (v0.240.0): tot wanneer, sinds wanneer, en of de integratie van de paal dood is.
        self.internet_tot: dt.datetime | None = None
        self.internet_sinds: dt.datetime | None = None
        self.paal_dood_sinds: dt.datetime | None = None
        self.online_was = True
        self.reden = ""
        self.oven_w = s.oven_w
        if s.kabel_erin is None:
            self.paal.kabel = True
        # wat er deze minuut gebeurde
        self.zon_w = 0.0
        self.huis_w = 0.0
        self.paal_w = 0.0
        self.paal_fasen = 1

    # Het weer en het huis zoals ze op dit moment zijn.
    def meet(self) -> None:
        nu = self.nu
        if getattr(self, "stekker_om", None) is not None and nu >= self.stekker_om:
            self.gebeurtenis("kabel_uit", None, None, {})
        self.zon_w = self.zon.nu_kw(nu) * 1000
        self.huis_w = self.huis.watt(nu)
        # De rest van de groep telt gewoon als huis: de meter ziet hem.
        if self.s.groep_amps is not None:
            self.huis_w += self.s.groep_last_w
        if self.oven_tot is not None and nu < self.oven_tot:
            self.huis_w += self.oven_w
        # De vaatwasser hangt op de eerste fase en telt bij het huis: de meter
        # ziet hem, de coach leest hem apart via zijn eigen vermogenssensor.
        if self.vaatwasser is not None:
            self.vw_w = self.vaatwasser.stap(nu)
            self.huis_w += self.vw_w
        # De boiler hangt net zo in huis: de meter ziet hem, de coach leest
        # hem apart via zijn eigen meetstekker.
        if self.boiler is not None:
            self.boiler_w = self.boiler.stap(nu, self.s.stap_seconden)
            self.huis_w += self.boiler_w
        # En de airco net zo.
        if self.airco is not None:
            self.airco_w = self.airco.stap(nu, self.s.stap_seconden)
            self.huis_w += self.airco_w
        if self.batterij is not None:
            # Zijn eigen meter ziet het huis, de paal van de vorige stap en de zon.
            self.batterij.eigen_regel(nu, self.huis_w + self.paal_w - self.zon_w)
            self.bat_w = self.batterij.stap(nu, self.s.stap_seconden)
        self.paal.stap(nu)
        aanbod = self.paal.aanbod()
        # De Equalizer zit tussen de paal en de auto: hij laat nooit meer door
        # dan er naast het huis onder de zekering past, en zegt dat erbij.
        self.reden = ""
        if self.s.equalizer:
            huis = self.huis.per_fase(self.huis_w, self.s.aansluiting_fasen)
            vrij = self.s.zekering - max(huis) / VOLT
            self.equalizer_vrij = max(0.0, vrij)
            if vrij < MIN_AMPS:
                if aanbod >= MIN_AMPS:
                    self.reden = "eq_too_low_current"
                aanbod = 0.0
            elif aanbod > vrij:
                self.reden = "limited_by_equalizer"
                aanbod = math.floor(vrij)
        trok = self.auto.trekt_amps
        # Op hoeveel fasen deze sessie loopt, of gaat lopen als hij nu begint.
        # Met een drempel kiest de paal naar wat hem op dat moment aangeboden
        # wordt; zie `fase_drempel`.
        if self.paal.fasen_keuze is not None:
            volgende = min(self.paal.fasen, self.paal.fasen_keuze)
        elif self.paal.fase_drempel is not None:
            volgende = 1 if aanbod < self.paal.fase_drempel else self.paal.fasen
        else:
            volgende = 1 if self.paal.kiest_een_fase else self.paal.fasen
        fasen_nu = self.paal.fasen_nu if trok > 0 else volgende
        self.auto.stap(aanbod, self.paal.gestart, self.s.stap_seconden, nu,
                       fasen=min(self.auto.fasen, fasen_nu))
        # De paal kiest zijn fasen bij het begin van een sessie, niet
        # halverwege. Een Easee in automatische modus pakt er soms één.
        if self.auto.trekt_amps > 0 and trok <= 0:
            self.paal.fasen_nu = volgende
            self.paal.kiest_een_fase = False
        self.paal_fasen = min(self.auto.fasen, self.paal.fasen_nu)
        self.paal_w = self.auto.trekt_amps * VOLT * self.paal_fasen
        # Boven de groep: de paal grijpt na een minuut zelf in, met een
        # herstart van de sessie. Een auto die daar niet tegen kan gaat in
        # storing en de paal meldt "completed".
        groep = self.paal.circuit_amps
        if groep is not None and self.auto.trekt_amps > groep + 1e-9:
            if self.paal.boven_groep_sinds is None:
                self.paal.boven_groep_sinds = nu
            elif nu - self.paal.boven_groep_sinds >= dt.timedelta(minutes=1):
                self.paal.boven_groep_sinds = None
                self.paal.herstarts += 1
                self.paal.fasen_nu = self.paal.fasen
                if self.auto.storing_bij_herstart:
                    self.auto.ga_in_storing()
                else:
                    self.auto.wakker = False
                self.auto.trekt_amps = 0.0
                self.paal_w = 0.0
        else:
            self.paal.boven_groep_sinds = None

    def verstrijk(self, seconden: float) -> None:
        """Een stap energie laten stromen."""
        kwh = self.paal_w / 1000 * seconden / 3600
        if kwh > 0:
            self.auto.laad(kwh)
            self.paal.teller_kwh += kwh
        self.nu += dt.timedelta(seconds=seconden)

    def fase_amps(self) -> list[float]:
        boiler_fase = self.boiler.fase if self.boiler is not None and self.s.aansluiting_fasen == 3 else None
        eigen = self.boiler_w if boiler_fase is not None else 0.0
        huis = self.huis.per_fase(self.huis_w - eigen, self.s.aansluiting_fasen)
        uit = []
        for i, w in enumerate(huis):
            a = w / VOLT
            if i == boiler_fase:
                a += eigen / VOLT
            if i < self.paal_fasen:
                a += self.auto.trekt_amps
            if self.batterij is not None and i == self.batterij.fase:
                a += self.bat_w / VOLT
            uit.append(a)
        return uit

    def bat_knoppen(self, hass) -> None:
        """De stuurknop en de richting van de batterij, zoals Home Assistant ze toont."""
        bat = self.batterij
        nog_weg = (bat.knop_terug_s > 0 and bat.extern_op is not None
                   and (self.nu - bat.extern_op).total_seconds() < bat.knop_terug_s)
        if bat.knop_weg and (bat.modus != "third_party_control" or nog_weg):
            hass.states.zet(E["bat_richting"], "unavailable")
            hass.states.zet(E["bat_stuur"], "unavailable")
            return
        hass.states.zet(E["bat_richting"], {"state": bat.richting,
                                             "attributes": {"options": ["charge", "discharge"]}})
        # Zoals de echte: deze knop leest niet terug wat erin staat.
        hass.states.zet(E["bat_stuur"], {"state": "0", "attributes": {
            "unit_of_measurement": "W", "max_charge_power": 7000, "max_discharge_power": 2500}})

    def publiceer_paal(self, hass, z, w) -> None:
        """Wat de paal zelf meldt. Met de automaat uit blijft het staan zoals het was (v0.209.0)."""
        nu = self.nu
        status = self.paal.status(self.auto)
        z(E["status"], status)
        if self.paal.merk == "alfen":
            # Zoals alfen_modbus het meldt: twee aan/uit-sensoren en de modus
            # 3-toestand. "Completed" kent een Alfen niet: een volle auto is
            # een auto met aanbod die niets neemt, B2.
            z(E["alfen_connected"], "off" if status == "disconnected" else "on")
            z(E["alfen_charging"], "on" if status == "charging" else "off")
            z(E["alfen_mode3"], {"disconnected": "A", "charging": "C2"}.get(
                status, "B2" if self.paal.dyn_limit >= MIN_AMPS and self.paal.houdt_tegen_tot is None else "B1"))
            z(E["alfen_limit"], w(f"{self.paal.dyn_limit:.1f}", "A"))
            if self.paal.fasen_keuze is not None:
                z(E["alfen_fasen"], {"state": "1 Phase" if self.paal.fasen_keuze == 1 else "3 Phases",
                                     "attributes": {"options": ["1 Phase", "3 Phases"]}})
        if self.paal.stroom_meldt_wissel:
            amps = self.auto.trekt_amps
            if amps > 0:
                amps += STROOM_RUIS[(nu.hour * 60 + nu.minute) % len(STROOM_RUIS)]
            if f"{amps:.2f}" != self.stroom_gemeld[0]:
                self.stroom_gemeld = (f"{amps:.2f}", nu)
            z(E["stroom"], w(self.stroom_gemeld[0], "A"),
              last_updated=self.stroom_gemeld[1].replace(tzinfo=dt.timezone.utc))
            z(E["vermogen"], w(f"{self.paal_w:.0f}", "W"), last_updated=nu.replace(tzinfo=dt.timezone.utc))
        else:
            z(E["stroom"], w(f"{self.auto.trekt_amps:.2f}", "A"))
            z(E["vermogen"], w(f"{self.paal_w:.0f}", "W"))
        z(E["max"], w(f"{self.paal.max_amps:.0f}", "A"))
        z(E["dyn"], w(f"{self.paal.dyn_limit:.0f}", "A"))
        if self.paal.circuit_amps is not None:
            z(E["circuit"], w(f"{self.paal.circuit_amps:.0f}", "A"))
        z(E["teller"], w(f"{self.paal.teller(nu):.3f}", "kWh"))

    def publiceer(self, hass) -> None:
        """Alle sensoren zetten zoals Home Assistant ze nu zou tonen."""
        nu = self.nu
        z = hass.states.zet
        netto = self.huis_w + self.paal_w + self.bat_w - self.zon_w   # + is inkoop
        p1_weg = self.p1_weg_tot is not None and nu < self.p1_weg_tot
        weg = "unavailable"
        # De meter krijgt de tijd van de wereld mee: de regelaar van de batterij
        # kijkt hoe oud een meting is, en de klok van deze computer zegt daar
        # niets over.
        stempel = nu.replace(tzinfo=dt.timezone.utc) if self.batterij is not None else None
        gemeld = netto
        if self.batterij is not None and self.batterij.meter_tik_s > 0:
            tik, fase = self.batterij.meter_tik_s, self.batterij.meter_fase_s
            if self.meter_melding is None or (nu.second + nu.minute * 60) % tik == fase:
                self.meter_melding = (nu, netto)
            gemeld = self.meter_melding[1]
            stempel = self.meter_melding[0].replace(tzinfo=dt.timezone.utc)

        def w(waarde, eenheid):
            return {"state": waarde, "attributes": {"unit_of_measurement": eenheid}}

        z(E["zon"], weg if p1_weg else w(f"{self.zon_w:.0f}", "W"))
        if self.s.weer:
            z("weather.v_weer", {"state": "cloudy", "attributes": {"cloud_coverage": self.bewolking(nu)}})
        z(E["afname"], weg if p1_weg else w(f"{max(0.0, gemeld):.0f}", "W"), last_updated=stempel)
        z(E["teruglevering"], weg if p1_weg else w(f"{max(0.0, -gemeld):.0f}", "W"), last_updated=stempel)
        teken = -1 if self.s.net == "signed-omgekeerd" else 1
        z(E["net"], weg if p1_weg else w(f"{teken * gemeld:.0f}", "W"), last_updated=stempel)
        if self.batterij is not None and self.batterij.growatt:
            # Eens per vijf minuten uit de cloud, in kW, zoals `growatt_server`.
            bat = self.batterij
            if self.gw_gemeld is None or (nu - self.gw_gemeld).total_seconds() >= 300:
                self.gw_gemeld = nu
                stempel_gw = nu.replace(tzinfo=dt.timezone.utc)
                z(E["bat_soc"], w(f"{bat.soc:.0f}", "%"), last_updated=stempel_gw)
                z(E["gw_laden"], w(f"{max(0.0, self.bat_w) / 1000:.3f}", "kW"), last_updated=stempel_gw)
                z(E["gw_ontladen"], w(f"{max(0.0, -self.bat_w) / 1000:.3f}", "kW"), last_updated=stempel_gw)
                z(E["gw_in"], w(f"{bat.teller_in:.1f}", "kWh"), last_updated=stempel_gw)
                z(E["gw_uit"], w(f"{bat.teller_uit:.1f}", "kWh"), last_updated=stempel_gw)
        elif self.batterij is not None:
            bat = self.batterij
            z(E["bat_soc"], w(f"{bat.soc:.0f}", "%"))
            z(E["bat_vermogen"], w(f"{bat.sensor_w(nu):.0f}", "W"))
            z(E["bat_cap"], w(f"{bat.capaciteit_kwh:.1f}", "kWh"))
            z(E["bat_hoog"], w(f"{bat.soc_max:.0f}", "%"))
            z(E["bat_laag"], w(f"{bat.soc_min:.0f}", "%"))
            z(E["bat_in"], w(f"{bat.teller_in:.3f}", "kWh"))
            z(E["bat_uit"], w(f"{bat.teller_uit:.3f}", "kWh"))
            # Met wie hem zette (v0.258.0): een bewoner in Home Assistant, of niemand (de coach, een integratie).
            z(E["bat_modus"], {"state": bat.modus, "context": self.modus_door} if self.modus_door else bat.modus)
            self.bat_knoppen(hass)
        if self.s.groep_amps is not None:
            # De meter van de groep: de paal op zijn fasen, en de rest van de
            # groep op L1.
            for i, naam in enumerate(("l1", "l2", "l3")):
                a = (self.auto.trekt_amps if i < self.paal_fasen else 0.0)
                if i == 0:
                    a += self.s.groep_last_w / VOLT
                if self.s.batterij_in_groep and self.batterij is not None and i == self.batterij.fase:
                    a += abs(self.bat_w) / VOLT
                self.groep_max_a = max(self.groep_max_a, a)
                if a > self.s.groep_amps + 1e-9:
                    self.groep_boven.append((nu, naam, round(a, 1)))
                z(E[f"g_{naam}"], weg if p1_weg else w(f"{a:.2f}", "A"))
        cijfers = 0 if self.s.fase_hele_amps else 2
        for naam, a in zip(("l1", "l2", "l3"), self.fase_amps()):
            z(E[naam], weg if p1_weg else w(f"{a:.{cijfers}f}", "A"))

        online = not self.paal.uit or (self.cache_online_tot is not None and nu < self.cache_online_tot)
        if online != self.online_was:
            self.online_sinds = nu
            self.online_was = online
        z(E["online"], "on" if online else "off",
          last_updated=(self.online_sinds or nu).replace(tzinfo=dt.timezone.utc))
        if not self.paal.uit:
            self.publiceer_paal(hass, z, w)
        soc = self.auto.gemelde_soc(nu)
        z(E["soc"], "unavailable" if soc is None else w(str(soc), "%"))
        # De laadstatus in de woorden van de Ford-integratie.
        z(E["auto_status"], "NOT_READY" if not self.paal.kabel else "FAULT" if self.auto.storing
          else "IN_PROGRESS" if self.auto.trekt_amps > 0 else "PAUSED")
        if self.auto.meldt_plek:
            # De gekozen auto, niet wat er aan de paal hangt: met een gastauto blijft hij weg.
            sinds = (self.plek_sinds or nu).replace(tzinfo=dt.timezone.utc)
            if self.auto.oprit_m is not None:
                meter = 5000.0 if self.plek_weg else self.auto.oprit_m
                z("zone.home", {"state": "0", "attributes": {"latitude": 52.0, "longitude": 5.0, "radius": 13}})
                z(E["auto_plek"], {"state": "not_home", "attributes": {
                    "latitude": 52.0 + meter / 111195.0, "longitude": 5.0, "gps_accuracy": 0}}, last_updated=sinds)
            else:
                z(E["auto_plek"], "not_home" if self.plek_weg else "home", last_updated=sinds)
            z(E["auto_kabel"], "on" if self.paal.kabel and not self.plek_weg else "off", last_updated=sinds)
        if self.vaatwasser is not None and self.vaatwasser.miele:
            vw = self.vaatwasser
            draait = vw.status == "run"
            z(E["vw_status"], {"ready": "programmed", "run": "in_use", "finished": "program_ended",
                               "inactive": "off", "interrupted": "program_interrupted"}.get(vw.status, vw.status))
            z(E["vw_actief"], vw.programma)
            rest = vw.resterend(nu) if draait else (None if vw.status in ("finished", "interrupted") else vw.minuten)
            z(E["vw_rest"], "unknown" if rest is None else w(str(rest), "min"))
            z(E["vw_afstand"], "on" if vw.afstand_aan else "off")
            z(E["vw_start"], "unavailable" if (vw.deur_open or draait) else "unknown")
            z(E["vw_deur"], "on" if vw.deur_open else "off")
            # In stappen van een tiende, zoals Miele hem geeft.
            z(E["vw_teller"], w(f"{int(vw.teller_kwh * 10) / 10:.1f}", "kWh"))
        elif self.vaatwasser is not None:
            vw = self.vaatwasser
            z(E["vw_status"], vw.status)
            if vw.lokaal:
                draait = vw.status == "run"
                z(E["vw_programma"], "unavailable" if draait else vw.programma)
                z(E["vw_actief"], vw.programma if draait else "unknown")
                z(E["vw_afstand"], "on" if vw.afstand_aan else "off")
                z(E["vw_start"], "unavailable" if (vw.deur_open or draait) else "unknown")
            else:
                z(E["vw_programma"], vw.programma)
                # De knop van de cloud is er altijd (v0.242.0: tenzij `keuze_weg`, hieronder).
                z(E["vw_start"], "unknown")
            if vw.lokaal and not vw.eindtijd_tijdstip:
                rest = vw.resterend(nu)
                z(E["vw_rest"], "unknown" if rest is None else w(f"{rest / 60:.4f}", "h"))
            elif vw.eindtijd_tijdstip:
                eind = vw.eindtijd(nu, self.vw_gekozen_op)
                waarde = "unavailable" if eind is None else eind.isoformat()
                if waarde != self.vw_eind_waarde:
                    self.vw_eind_waarde, self.vw_eind_sinds = waarde, nu
                z(E["vw_rest"], waarde, last_updated=self.vw_eind_sinds)
            else:
                rest = vw.resterend(nu)
                z(E["vw_rest"], "unknown" if rest is None else w(str(rest), "min"))
            z(E["vw_deur"], "on" if vw.deur_open else "off")
            z(E["vw_vermogen"], w(f"{self.vw_w:.0f}", "W"))
            if vw.stroom_schakelaar:
                z(E["vw_stroom"], "on" if vw.stroom_aan else "off")
        if self.vaatwasser is not None and (self.vaatwasser.keuze_weg or (
                self.vaatwasser.offline_tot is not None and nu < self.vaatwasser.offline_tot)):
            vw = self.vaatwasser
            weg = ["vw_programma", "vw_start"] if not (vw.offline_tot and nu < vw.offline_tot) else [
                "vw_status", "vw_programma", "vw_actief", "vw_rest", "vw_deur", "vw_afstand", "vw_start", "vw_teller"]
            if vw.keuze_weg and vw.lokaal:
                weg.append("vw_actief")
            for naam in weg:
                z(E[naam], "unavailable")
        if self.vaatwasser is not None and self.vaatwasser.onbekend_tot is not None and nu < self.vaatwasser.onbekend_tot:
            for naam in ("vw_status", "vw_programma", "vw_actief", "vw_rest", "vw_deur", "vw_afstand", "vw_start", "vw_teller"):
                z(E[naam], "unknown")
        if self.boiler is not None:
            z(E["boiler_switch"], "on" if self.boiler.aan else "off")
            z(E["boiler_vermogen"], w(f"{self.boiler_w:.0f}", "W"))
            if self.boiler.liter_per_kwh:
                z(E["water"], w(f"{self.boiler.water_l / 1000.0:.3f}", "m³"))
        if self.airco is not None:
            z(E["airco_klimaat"], {"state": self.airco.hvac, "attributes": {
                "hvac_modes": ["off", "heat", "cool", "dry", "fan_only"],
                "current_temperature": round(self.airco.kamer_c, 1), "temperature": self.airco.doel_c,
                "min_temp": 16, "max_temp": 31, "target_temp_step": 0.5,
            }})
            z(E["airco_vermogen"], w(f"{self.airco_w:.0f}", "W"))
            # Om te leren hoe snel de kamer afkoelt (v0.207.0): buiten, en of de zon op is.
            z(E["airco_buiten"], w(f"{self.airco.buiten_c(nu):.1f}", "°C"))
            uur = nu.hour + nu.minute / 60.0
            z("sun.sun", "above_horizon" if self.zon.opkomst <= uur < self.zon.onder else "below_horizon")
        if self.s.equalizer:
            z(E["equalizer"], w(f"{self.equalizer_vrij:.1f}", "A"))
            z(E["reden"], self.reden or "none")

        # Een sensor die even niets zegt, wat de rest ook doet. Na de andere
        # sensoren, zodat dit wint.
        for naam, tot in list(self.weg.items()):
            if nu < tot:
                z(E[naam], weg)
            else:
                del self.weg[naam]
        # Het internet weg (v0.240.0): de auto in de cloud zegt niets, en een paal waarvan de integratie zijn server
        # niet vond ook niet. De auto komt vanzelf terug, de paal pas na herladen met internet.
        if self.internet_tot is not None and nu < self.internet_tot:
            for naam in ("soc", "auto_status"):
                z(E[naam], weg, last_updated=self.internet_sinds.replace(tzinfo=dt.timezone.utc))
        if self.paal_dood_sinds is not None:
            for naam in PAAL_SENSOREN:
                z(E[naam], weg, last_updated=self.paal_dood_sinds.replace(tzinfo=dt.timezone.utc))

        prijzen_weg = self.prijzen_weg_tot is not None and nu < self.prijzen_weg_tot
        if self.s.contract.startswith("dynamisch") and prijzen_weg:
            z(E["prijs"], weg)
            z(E["markt"], weg)
        elif self.s.contract.startswith("dynamisch"):
            z(E["prijs"], {"state": f"{self.prijzen.all_in(nu):.5f}",
                           "attributes": {"unit_of_measurement": "€/kWh",
                                          "prices": self.prijzen.lijst(nu, True)}})
            z(E["markt"], {"state": f"{self.prijzen.kaal(nu):.5f}",
                           "attributes": {"unit_of_measurement": "€/kWh",
                                          "prices": self.prijzen.lijst(nu, False)}})

        if self.s.voorspeller != "geen" and self.voorspeller_weg():
            for naam in ("zon_rest", "zon_dit_uur", "zon_volgend_uur", "zon_piek"):
                z(E[naam], weg)
        elif self.s.voorspeller != "geen":
            uur = nu.replace(minute=0, second=0, microsecond=0)
            rest = sum(self.zon.verwacht_kwh(uur + dt.timedelta(hours=i))
                       for i in range(24 - uur.hour))
            z(E["zon_rest"], w(f"{rest:.2f}", "kWh"))
            # De sensoren van Forecast.Solar lezen de lijst als begin van het
            # uur, en die zet zijn waarden op het eind: "dit uur" is dan het
            # vorige uur (thuis op 26-09-2026 gemeten).
            achter = dt.timedelta(hours=1 if self.s.voorspeller == "forecast_solar_sensoren" else 0)
            z(E["zon_dit_uur"], w(f"{self.zon.verwacht_kwh(uur - achter):.3f}", "kWh"))
            z(E["zon_volgend_uur"], w(f"{self.zon.verwacht_kwh(uur + dt.timedelta(hours=1) - achter):.3f}", "kWh"))
            z(E["zon_piek"], self.zon.piek_moment(nu.date()).isoformat())

    # --- wat de coach van buiten krijgt ---

    def voorspeller_weg(self) -> bool:
        return self.voorspeller_weg_tot is not None and self.nu < self.voorspeller_weg_tot

    async def voorspellers(self, settings=None) -> list:
        """Welke voorspeller er is ingesteld (v0.217.0); ook als hij nog niets geeft."""
        return [] if self.s.voorspeller == "geen" else ["forecast_solar"]

    async def zonkromme(self) -> dict:
        """Wat het energiedashboard zou geven: een uurkromme, vandaag en morgen."""
        if self.s.voorspeller not in ("dashboard", "forecast_solar") or self.voorspeller_weg():
            return {}
        uit = {}
        vandaag = dt.datetime.combine(self.nu.date(), dt.time(0))
        for i in range(48):
            uur = vandaag + dt.timedelta(hours=i)
            kwh = self.zon.verwacht_kwh(uur)
            if kwh > 0:
                uit[uur] = kwh
        if self.s.voorspeller == "forecast_solar":
            return self._als_forecast_solar(uit)
        return uit

    def _als_forecast_solar(self, uit: dict) -> dict:
        """Zoals Forecast.Solar het levert: de waarde van 12:00 tot 13:00 staat
        bij 13:00, in Wh. De coach legt hem zelf terug."""
        return coachmod.zonkromme_uit(
            "forecast_solar",
            {(uur + dt.timedelta(hours=1)).isoformat(): kwh * 1000 for uur, kwh in uit.items()},
        )

    async def zonkromme_via_sensor(self, settings=None) -> dict:
        """Wat de integratie achter de ingevulde zonsensoren geeft (v0.100.1)."""
        if self.s.voorspeller != "forecast_solar_sensoren" or self.voorspeller_weg():
            return {}
        vandaag = dt.datetime.combine(self.nu.date(), dt.time(0))
        uit = {}
        for i in range(48):
            uur = vandaag + dt.timedelta(hours=i)
            kwh = self.zon.verwacht_kwh(uur)
            if kwh > 0:
                uit[uur] = kwh
        return self._als_forecast_solar(uit)

    # Hoeveel bewolking bij elk weer van `Zon` hoort, in procent, zoals een weerbericht het zegt.
    BEWOLKING = {"helder": 10.0, "half": 50.0, "wisselend": 50.0, "bewolkt": 75.0, "geen": 100.0,
                 "middag-dicht": 60.0}

    def bewolking(self, moment: dt.datetime) -> float:
        if isinstance(self.s.weer, str):
            return self.BEWOLKING.get(self.s.weer, 100.0)
        return self.BEWOLKING.get(self.zon.weer_op(moment), 50.0)

    def archief(self):
        """Zeven dagen kwartieren van vóór de proef, zoals archive.py ze bewaart."""
        wereld = self

        class NepArchief:
            async def async_lees(self, ids, start, einde):
                uit = {e: [] for e in ids}
                dag0 = dt.datetime.combine(wereld.nu.date(), dt.time(0))
                for d in range(1, 8):
                    for k in range(96):
                        t = dag0 - dt.timedelta(days=d) + dt.timedelta(minutes=15 * k)
                        huis = wereld.huis.watt(t, dag_offset=-d)
                        # Twee van de zeven dagen bewolkt, de rest helder; of een week die maar een deel gaf
                        # (`opwek_eerder`, v0.217.0).
                        deel = wereld.s.opwek_eerder if wereld.s.opwek_eerder is not None else (0.3 if d in (3, 6) else 1.0)
                        zon = wereld.zon.helder_kw(t) * deel * 1000
                        netto = huis - zon
                        stempel = calendar.timegm(t.timetuple())
                        rij = {
                            E["zon"]: zon,
                            E["afname"]: max(0.0, netto),
                            E["teruglevering"]: max(0.0, -netto),
                            E["net"]: (-1 if wereld.s.net == "signed-omgekeerd" else 1) * netto,
                            E["vermogen"]: 0.0,
                            E["bat_vermogen"]: 0.0,
                        }
                        for e in ids:
                            if e in rij:
                                uit[e].append({"start": stempel, "gemiddeld": rij[e]})
                return uit

        return NepArchief()

    # --- gebeurtenissen ---

    def gebeurtenis(self, actie: str, arg, coach, inst: dict) -> str:
        if actie in ("kabel_uit", "kabel_in") and not self.plek_weg:
            self.plek_sinds = self.nu
        if actie == "auto_weg":
            # De auto rijdt weg, en de paal blijft "auto aangesloten" melden (een Alfen op 07-11-2026).
            self.auto.afwezig = True
            self.plek_weg = True
            self.plek_sinds = self.nu
            if arg is not None:
                self.auto.soc = float(arg)
                self.auto.klaar = False
            return "de auto rijdt weg, de paal blijft een auto melden"
        if actie == "auto_terug":
            # De auto komt thuis en de kabel gaat erin; de paal meldde de hele tijd al een auto (v0.216.0).
            self.auto.afwezig = False
            self.plek_weg = False
            self.plek_sinds = self.nu
            return "de auto komt terug en de kabel gaat erin; de paal meldde al die tijd een auto"
        if actie == "gast_in":
            # Een andere auto aan dezelfde paal (na een kabel_uit); de gekozen auto blijft weg.
            self.paal.kabel = True
            self.auto.afwezig = False
            self.auto.wakker = False
            if arg is not None:
                self.auto.soc = float(arg)
                self.auto.klaar = False
            return f"een gastauto aan de paal op {self.auto.soc:.0f}%"
        if actie == "bewoner_modus":
            # De bewoner zet de bedrijfsmodus van de batterij zelf om, in Home Assistant (v0.258.0).
            self.batterij.zet_modus(str(arg), self.nu)
            self.modus_door = {"user_id": "u-bewoner", "id": f"ctx-{self.nu:%H%M%S}"}
            return f"de bewoner zet de batterij zelf op {arg}"
        if actie == "stekker_eruit":
            # De bewoner trekt de stekker eruit: eerst stopt de auto de sessie, `arg` seconden later is de kabel los.
            self.paal.sessie_gestopt = True
            self.paal.gestart = False
            # En meldt bij het stoppen een verse accustand, zoals de Ford om 11:25:36: de volgende stap van `soc_stap`.
            stap = self.auto.soc_stap or 1.0
            self.auto.soc = (math.floor(self.auto.soc / stap) + 1) * stap + 0.01
            self.stekker_om = self.nu + dt.timedelta(seconds=float(arg or 2))
            return "de auto stopt de sessie, de bewoner trekt de stekker eruit"
        if actie == "kabel_uit":
            self.stekker_om = None
            self.paal.sessie_gestopt = False
            self.auto.storing = False
            self.auto.herstel_op = None
            self.paal.kabel = False
            self.paal.gestart = False
            self.paal.wacht_na_klaar = False
            self.auto.wakker = False
            self.auto.klaar = False
            return "de kabel gaat eruit"
        if actie == "kabel_in":
            self.paal.kabel = True
            if arg is not None:
                self.auto.soc = float(arg)
                self.auto.klaar = False
            # Alleen de eerste keer: daarna is het de kabel die hem eruit haalde.
            if self.auto.storing_bij_inpluggen and not self.auto.inplug_storingen:
                self.auto.inplug_storingen += 1
                self.auto.ga_in_storing()
            return f"de kabel gaat erin, auto op {self.auto.soc:.0f}%"
        if actie == "pauze":
            coach.async_pause("paal", bool(arg))
            return "pauze aan" if arg else "pauze uit"
        if actie == "snelladen":
            coach.async_boost("paal", bool(arg))
            return "snelladen aan" if arg else "snelladen uit"
        if actie == "boiler_hand":
            # De bewoner zet de stekker van de boiler zelf om, met de knop of de app, buiten de coach om (v0.279.0).
            self.boiler.aan = bool(arg)
            return "de boiler met de hand aan" if arg else "de boiler met de hand uit"
        if actie == "batterij_vol_laden":
            # Nu vol laden op de batterijkaart (v0.297.0).
            coach.async_boost("batterij", bool(arg))
            return "Nu vol laden aan" if arg else "Nu vol laden uit"
        if actie == "boiler_opwarmen":
            # Nu opwarmen op de boilerkaart (v0.276.0).
            coach.async_boost("boiler", bool(arg))
            return "Nu opwarmen aan" if arg else "Nu opwarmen uit"
        if actie == "melding_antwoord":
            # De bewoner tikt in de melding met de vraag op een knop of typt de stand (v0.232.0, v0.259.0). Met "echt" de
            # stand die de auto werkelijk heeft.
            pct = round(self.auto.soc) if arg == "echt" else float(arg)
            coach.hass.async_create_task(coach._async_actie(
                types.SimpleNamespace(data={"action": f"COACH_ACCU::paal::auto::{pct}"})))
            return f"de bewoner geeft in de melding {pct}% door"
        if actie == "soc_opgeven":
            inst["car_soc"] = [{"device": "paal", "car": "auto", "percent": float(arg),
                                "meter": self.paal.teller(self.nu)}]
            return f"bewoner geeft {arg}% op"
        if actie == "p1_weg":
            self.p1_weg_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de P1-meter valt {arg} minuten weg"
        if actie == "prijzen_weg":
            self.prijzen_weg_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de prijssensor valt {arg} minuten weg"
        if actie == "oven":
            self.oven_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de oven gaat {arg} minuten aan ({self.oven_w:.0f} W)"
        if actie == "paal_max":
            self.paal.max_amps = float(arg)
            return f"de paal staat nu op maximaal {arg} A"
        if actie == "storing_wachtend":
            # In storing terwijl de paal niets aanbiedt: de paal blijft op wacht.
            self.auto.storing_bij_inpluggen = True
            self.auto.ga_in_storing()
            return "de auto gaat wachtend in storing"
        if actie == "storing":
            self.auto.ga_in_storing()
            return "de auto gaat in storing, de paal meldt 'completed'"
        if actie == "vaatwasser_vrijgeven":
            klaar = set(inst.get("ready_devices") or [])
            klaar.add("vaatwasser")
            inst["ready_devices"] = sorted(klaar)
            if self.vaatwasser is not None and self.vaatwasser.status == "finished":
                self.vaatwasser.status = "ready"
                self.vaatwasser.gestart_op = None
            return "de bewoner geeft de vaatwasser vrij: ingeruimd en dicht"
        if actie == "vaatwasser_nu_starten":
            # "Ingeruimd en nu starten" (de eigenaar, 13-09-2026).
            for sleutel in ("ready_devices", "ready_now"):
                inst[sleutel] = sorted(set(inst.get(sleutel) or []) | {"vaatwasser"})
            if self.vaatwasser is not None and self.vaatwasser.status == "finished":
                self.vaatwasser.status = "ready"
                self.vaatwasser.gestart_op = None
            return "de bewoner geeft de vaatwasser vrij: ingeruimd en nu starten"
        if actie == "vaatwasser_offline":
            # De vaatwasser is `arg` minuten van het netwerk (v0.242.0).
            self.vaatwasser.offline_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de vaatwasser is {arg} minuten van het netwerk"
        if actie == "vaatwasser_onbekend":
            # Net terug: `arg` minuten zegt alles van de machine `unknown` (v0.245.0).
            self.vaatwasser.onbekend_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de vaatwasser is terug, en zegt {arg} minuten alleen unknown"
        if actie == "vaatwasser_druk_fout":
            self.vaatwasser.druk_fout = int(arg)
            return f"de volgende {arg} keer drukken op start gaat mis: de verbinding gaat dicht"
        if actie == "vaatwasser_stroom":
            # De bewoner zet de machine aan of uit (v0.294.0); aan brengt de keuzelijst en de knop terug.
            self.vaatwasser.stroom_aan = bool(arg)
            if arg:
                self.vaatwasser.keuze_weg = False
            return "de bewoner zet de vaatwasser " + ("aan" if arg else "uit")
        if actie == "vaatwasser_keuze_weg":
            self.vaatwasser.keuze_weg = bool(arg)
            return "de keuzelijst en de startknop van de vaatwasser zijn " + ("weg" if arg else "terug")
        if actie == "vaatwasser_deur":
            self.vaatwasser.deur_open = bool(arg)
            # Home Connect staat na een beurt op "finished" tot de deur opengaat.
            if arg and self.vaatwasser.status == "finished":
                self.vaatwasser.status = "ready"
                self.vaatwasser.gestart_op = None
            return "de deur van de vaatwasser gaat " + ("open" if arg else "dicht")
        if actie == "vaatwasser_aan":
            self.vaatwasser.zet_aan(self.nu)
            return "de bewoner zet de vaatwasser zelf aan"
        if actie == "vaatwasser_onderbreek":
            # Een Miele die even stilstaat (v0.127.0); `arg` is hoeveel minuten.
            self.vaatwasser.onderbreek(self.nu, int(arg))
            return f"de bewoner onderbreekt het programma {arg} minuut"
        if actie == "airco_bewoner":
            self.airco.hvac = str(arg)
            return f"de bewoner zet de airco zelf op {arg}"
        if actie == "airco_temp":
            self.airco.doel_c = float(arg)
            return f"de bewoner zet de airco zelf op {arg} graden"
        if actie == "voorspeller_weg":
            # De zonvoorspeller is er na een opstart nog niet (v0.217.0): geen kromme, en zijn sensoren
            # unavailable.
            self.voorspeller_weg_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de zonvoorspeller geeft {arg} minuten niets"
        if actie == "internet_weg":
            # Het internet ligt `arg` minuten weg (v0.240.0); de paal en de auto in de cloud vallen stil.
            self.internet_sinds = self.paal_dood_sinds = self.nu
            self.internet_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"het internet valt {arg} minuten weg"
        if actie == "sensor_weg":
            naam, minuten = arg
            self.weg[naam] = self.nu + dt.timedelta(minutes=int(minuten))
            return f"de sensor {E[naam]} ({naam}) valt {minuten} minuten weg"
        if actie == "automaat":
            # De automaat van de paal gaat uit (False) of weer aan (True), v0.209.0.
            self.paal.uit = not bool(arg)
            self.online_sinds = self.nu
            self.online_was = not self.paal.uit
            self.cache_online_tot = None
            return "de automaat van de paal gaat " + ("aan" if arg else "uit")
        if actie == "paal_houdt_tegen":
            # Een Alfen die `arg` minuten niets vrijgeeft, ook met de limiet erop (v0.241.0).
            self.paal.houdt_tegen_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de paal geeft {arg} minuten niets vrij aan de auto"
        if actie == "equalizer_nul":
            # Een klare auto: de Equalizer zet de paal even op 0 A, en de Easee springt naar awaiting_start.
            self.paal.wacht_na_klaar = True
            return "de Equalizer zet de paal even op 0 A; de paal zegt nu awaiting_start"
        if actie == "batterij_vloer":
            # De installateur zet de vloer van de batterij anders (v0.249.0): in een Growatt staat die in geen entiteit.
            oud = self.batterij.soc_min
            self.batterij.soc_min = float(arg)
            return f"de installateur zet de vloer van de batterij van {oud:.0f} naar {float(arg):.0f}%"
        if actie == "growatt_vreemd":
            # Iemand zet een eigen vak in de Growatt, uit de app (v0.215.0): 01:00-07:00 tot 100%, laden van het net aan.
            bat = self.batterij
            bat.schema = {
                "charge_power": 100, "charge_stop_soc": 100, "mains_enabled": True,
                "periods": [{"period_id": 1, "start_time": "01:00", "end_time": "07:00", "enabled": True},
                            {"period_id": 2, "start_time": "00:00", "end_time": "00:00", "enabled": False},
                            {"period_id": 3, "start_time": "00:00", "end_time": "00:00", "enabled": False}],
            }
            return "iemand zet een vak 01:00-07:00 tot 100% in de Growatt, met laden van het net"
        if actie == "paal_onbereikbaar":
            # Een paal die zichzelf herstart: elke opdracht faalt, en hij doet wat hij deed.
            self.paal_weg_tot = self.nu + dt.timedelta(minutes=int(arg))
            return f"de paal neemt {arg} minuten geen opdrachten aan"
        raise ValueError(f"onbekende gebeurtenis {actie}")


# --- de diensten die de coach aanroept ---------------------------------------


class Diensten:
    def __init__(self, wereld: Wereld, hass, verloop: Verloop):
        self.wereld = wereld
        self.hass = hass
        self.verloop = verloop
        self.verstuurd = []

    def has_service(self, domein, dienst):
        bat = self.wereld.batterij
        # Na een herstart is de Growatt-integratie soms later klaar dan de coach: zolang de
        # accustand weg is (`sensor_weg` met "bat_soc") zijn haar acties er ook niet (v0.162.0).
        if "bat_soc" in self.wereld.weg:
            return False
        return domein == "growatt_server" and bat is not None and bat.growatt and dienst in (
            "read_ac_charge_times", "write_ac_charge_times", "read_ac_discharge_times", "write_ac_discharge_times")

    async def async_call(self, domein, dienst, data, blocking=False, return_response=False):
        if domein == "growatt_server":
            return self._growatt(dienst, data)
        if domein == "weather" and dienst == "get_forecasts" and self.wereld.s.weer:
            nu = self.wereld.nu.replace(minute=0, second=0, microsecond=0)
            return {data.get("entity_id"): {"forecast": [
                {"datetime": (nu + dt.timedelta(hours=i)).replace(tzinfo=dt.timezone.utc).isoformat(),
                 "cloud_coverage": self.wereld.bewolking(nu + dt.timedelta(hours=i))}
                for i in range(48)]}}
        # Home Assistant slaat een dienst aan een onbereikbare entiteit stil
        # over: de stuurknop van een Anker in zijn eigen stand (`knop_weg`).
        if data.get("entity_id") in (E["bat_stuur"], E["bat_richting"]):
            staat = self.hass.states.get(data.get("entity_id"))
            if staat is not None and staat.state == "unavailable":
                return
        if (((self.wereld.paal_weg_tot is not None and self.wereld.nu < self.wereld.paal_weg_tot)
             or self.wereld.paal_dood_sinds is not None)
                and (domein == "easee" or (domein == "number" and data.get("entity_id") == E["alfen_limit"]))):
            self.verloop.paal_geweigerd += 1
            raise OSError("Failed to connect")
        if self.wereld.paal.uit and (domein == "easee" or (domein == "number" and data.get("entity_id") == E["alfen_limit"])):
            # De cloud neemt hem aan, en hij komt nergens: de limiet blijft staan zoals hij was.
            self.verloop.paal_offline_opdrachten.append((self.wereld.nu, dienst, dict(data)))
            return
        self.verstuurd.append((domein, dienst, dict(data)))
        if domein == "easee":
            self.wereld.paal.opdracht(dienst, data, self.wereld.nu)
            if dienst == "action_command" and data.get("action_command") == "start":
                self.wereld.auto.start_ontvangen(self.wereld.nu)
            self.verloop.opdrachten.append((self.wereld.nu, dienst, dict(data)))
            # De paal meldt zijn nieuwe limiet meteen terug; de coach leest die
            # om te zien of zijn opdracht is aangenomen.
            self.hass.states.zet(E["dyn"], {"state": f"{self.wereld.paal.dyn_limit:.0f}",
                                            "attributes": {"unit_of_measurement": "A"}})
        elif domein == "number" and dienst == "set_value" and data.get("entity_id") == E["alfen_limit"]:
            self.wereld.paal.opdracht("set_value", data, self.wereld.nu)
            self.verloop.opdrachten.append((self.wereld.nu, dienst, dict(data)))
            self.hass.states.zet(E["dyn"], {"state": f"{self.wereld.paal.dyn_limit:.0f}",
                                            "attributes": {"unit_of_measurement": "A"}})
            self.hass.states.zet(E["alfen_limit"], {"state": f"{self.wereld.paal.dyn_limit:.1f}",
                                                    "attributes": {"unit_of_measurement": "A"}})
        elif domein == "select" and dienst == "select_option" and data.get("entity_id") == E["alfen_fasen"]:
            paal = self.wereld.paal
            fasen = 1 if str(data.get("option", "")).startswith("1") else 3
            trekt = self.wereld.auto.trekt_amps > 0
            if trekt:
                paal.wissels_onder_last += 1
            paal.fasen_keuze = fasen
            self.verloop.fase_wissels.append((self.wereld.nu, fasen, trekt))
            self.hass.states.zet(E["alfen_fasen"], {"state": data.get("option"),
                                                    "attributes": {"options": ["1 Phase", "3 Phases"]}})
        elif domein == "notify":
            self.verloop.meldingen.append((self.wereld.nu, data.get("message", "")))
        elif domein == "climate" and data.get("entity_id") == E["airco_klimaat"]:
            if self.wereld.airco is not None:
                stand = data.get("hvac_mode")
                if dienst == "set_temperature" and not self.wereld.airco.stand_in_temperatuur:
                    stand = None
                self.wereld.airco.opdracht(self.wereld.nu, stand, data.get("temperature"))
                self.verloop.airco_opdrachten.append((self.wereld.nu, stand, data.get("temperature")))
        elif data.get("entity_id") == E["vw_stroom"] and dienst in ("turn_on", "turn_off"):
            vw = self.wereld.vaatwasser
            if vw is not None and vw.stroom_fout:
                raise HomeAssistantError("Error setting power state")
            self.verloop.vw_stroom.append((self.wereld.nu, dienst))
            if vw is not None:
                vw.stroom_aan = dienst == "turn_on"
                if vw.stroom_aan:
                    vw.keuze_weg = False
        elif data.get("entity_id") == E["boiler_switch"] and dienst in ("turn_on", "turn_off"):
            if self.wereld.boiler is not None:
                self.wereld.boiler.aan = dienst == "turn_on"
                self.verloop.boiler_schakels.append((self.wereld.nu, dienst == "turn_on"))
            self.hass.states.zet(E["boiler_switch"], "on" if dienst == "turn_on" else "off")
        elif data.get("entity_id") == E["bat_stuur"] and dienst == "set_value":
            bat = self.wereld.batterij
            watt = float(data.get("value") or 0.0) * (1 if bat.richting == "charge" else -1)
            bat.opdracht(watt, self.wereld.nu)
            self.verloop.bat_opdrachten.append((self.wereld.nu, watt))
        elif data.get("entity_id") == E["bat_hoog"] and dienst == "set_value":
            self.wereld.batterij.soc_max = float(data.get("value") or 0.0)
            self.verloop.bat_grenzen.append((self.wereld.nu, self.wereld.batterij.soc_max))
            self.hass.states.zet(E["bat_hoog"], {"state": f"{self.wereld.batterij.soc_max:.0f}",
                                                 "attributes": {"unit_of_measurement": "%", "min": 80, "max": 100}})
        elif data.get("entity_id") == E["bat_richting"] and dienst == "select_option":
            self.wereld.batterij.richting = data.get("option")
            self.hass.states.zet(E["bat_richting"], {"state": data.get("option"),
                                                     "attributes": {"options": ["charge", "discharge"]}})
        elif data.get("entity_id") == E["bat_modus"] and dienst == "select_option":
            self.wereld.modus_door = None
            self.wereld.batterij.zet_modus(data.get("option"), self.wereld.nu)
            self.verloop.bat_modi.append((self.wereld.nu, data.get("option")))
            self.hass.states.zet(E["bat_modus"], data.get("option"))
            # De integratie laat de knop meteen volgen; de echte doet dat binnen een tel.
            self.wereld.bat_knoppen(self.hass)
        elif domein == "button" and data.get("entity_id") == E["vw_start"]:
            vw = self.wereld.vaatwasser
            if vw is not None and vw.druk_fout > 0:
                # De verbinding gaat dicht terwijl de coach drukt (v0.242.0); de druk komt nergens.
                vw.druk_fout -= 1
                self.verloop.vw_gedrukt.append(self.wereld.nu)
                raise ConnectionResetError("Cannot write to closing transport")
            self.verloop.vw_gedrukt.append(self.wereld.nu)
            # Home Assistant slaat een dienst op een onbeschikbare entiteit
            # stilzwijgend over; de druk telt wel, want hij was vergeefs.
            knop = self.hass.states.get(E["vw_start"])
            if self.wereld.vaatwasser is not None and not (knop is not None and knop.state == "unavailable"):
                self.wereld.vaatwasser.druk_start(self.wereld.nu)


    def _growatt(self, dienst: str, data: dict):
        """De acties van `growatt_server` voor een SPH, met het schema in de omvormer."""
        bat = self.wereld.batterij
        nu = self.wereld.nu
        self.verstuurd.append(("growatt_server", dienst, dict(data)))
        if dienst == "read_ac_charge_times":
            self.verloop.gw_lees.append(nu)
            terug = {**bat.schema, "periods": [dict(p) for p in bat.schema["periods"]]}
            if (bat.growatt_terug_100 and bat.schema_op is not None
                    and (nu - bat.schema_op).total_seconds() >= bat.growatt_terug_100 * 60):
                terug.update(charge_power=100, charge_stop_soc=100)
            return terug
        if dienst != "write_ac_charge_times":
            return None
        if (bat.growatt_weigert_na_start and self.wereld.herstart_op is not None
                and (nu - self.wereld.herstart_op).total_seconds() < bat.growatt_weigert_na_start * 60):
            self.verloop.gw_gefaald += 1
            raise RuntimeError("API error: error_Set Parameter Failure (Code: 10001)")
        # Een tweede opdracht binnen een minuut faalt, zoals in de klantwoning op 22-10-2026.
        if bat.schema_op is not None and (nu - bat.schema_op).total_seconds() < 60:
            self.verloop.gw_gefaald += 1
            raise RuntimeError("Growatt API error: Error during writing AC charge time periods")
        bat.schema_op = nu
        vermogen = int(data["charge_power"])
        if vermogen < bat.growatt_min_pct:
            vermogen = int(bat.schema["charge_power"])
        bat.schema = {
            "charge_power": vermogen, "charge_stop_soc": int(data["charge_stop_soc"]),
            "mains_enabled": bool(data["mains_enabled"]),
            "periods": [{"period_id": i, "start_time": data[f"period_{i}_start"], "end_time": data[f"period_{i}_end"],
                         "enabled": bool(data[f"period_{i}_enabled"])} for i in (1, 2, 3)],
        }
        self.verloop.gw_schrijf.append((nu, bat.schema["mains_enabled"], bat.schema["charge_power"],
                                        bat.schema["charge_stop_soc"],
                                        [(p["start_time"], p["end_time"]) for p in bat.schema["periods"] if p["enabled"]]))
        return None


# --- draaien -----------------------------------------------------------------


def plek_voor(zon: Zon, nu: dt.datetime) -> tuple[float, float]:
    """Een plek waar de echte zon op deze dag opkomt en ondergaat zoals `Zon` hem tekent.

    De wereld rekent lokaal en in UTC tegelijk, en zijn zon komt op om `opkomst` en gaat
    onder om `onder`. De zon uit eigen opwek (v0.151.0) rekent met de stand van de echte zon;
    op die plek valt die samen met de zon van de wereld.
    """
    hoogte = sys.modules["domotiapp_coach.zon"].zonhoogte
    dag = dt.datetime.combine(nu.date(), dt.time(0), tzinfo=dt.timezone.utc)
    middag = (zon.opkomst + zon.onder) / 2

    def boog(breedte: float, lengte: float) -> float:
        # Hoe lang de zon boven de horizon staat, in uren, per minuut geteld.
        return sum(hoogte(dag + dt.timedelta(minutes=m), breedte, lengte) > 0 for m in range(1440)) / 60

    lengte = 0.0
    for _ in range(3):
        top = max(range(1440), key=lambda m: hoogte(dag + dt.timedelta(minutes=m), 0.0, lengte)) / 60
        lengte += (top - middag) * 15
    laag, hoog = -60.0, 60.0
    nodig = zon.onder - zon.opkomst
    stijgt = boog(30.0, lengte) > boog(-30.0, lengte)
    for _ in range(20):
        midden = (laag + hoog) / 2
        if (boog(midden, lengte) < nodig) == stijgt:
            laag = midden
        else:
            hoog = midden
    return round((laag + hoog) / 2, 2), round(lengte, 2)


def _prijs_nu(coach, inst, nu) -> tuple[float | None, float | None]:
    """Wat een kWh op dit moment kost en opbrengt, zoals de coach het ziet.

    Met `_tarief` en niet `_tariff` (v0.135.0): ook wat de coach weet van de
    afrekenperiode, of het huis netto teruglevert (`_saldeert`).
    """
    prijzen = coach._prices(inst)
    if prijzen:
        rij = planner.price_now(prijzen, nu)
        if rij is None:
            return None, None
        return rij["price"], rij.get("feed_in")
    tarief = coach._tarief(inst)
    return tarief.buy, tarief.feed_in


def optimum(s: Scenario, coach, inst, kabel_in: dt.datetime) -> float | None:
    """Wat de laadbeurt had gekost met de hele dag vooraf bekend.

    Dezelfde som als de coach zelf maakt (`schijven` en `goedkoopste`), maar
    met de werkelijke zon en het werkelijke huisverbruik in plaats van een
    voorspelling, en met álle prijzen bekend. Dus geen andere maatstaf, maar
    dezelfde met perfecte kennis. Alleen als ondergrens te lezen: hij kent de
    aanloop van de auto niet en telt geen wekstroom.
    """
    w = Wereld(s)
    auto = s.auto
    nodig = planner.energy_needed_kwh(planner.Car(
        capacity_kwh=auto.capaciteit_kwh, phases=auto.fasen, soc_percent=auto.soc,
        target_percent=auto.doel))
    if nodig is None:
        return None
    einde = klaar_tijd_na(s, kabel_in)
    grens = einde or (kabel_in + dt.timedelta(hours=s.duur_uren))
    zon = {}
    huis = {}
    t = kabel_in.replace(minute=0, second=0)
    while t < grens:
        zon[t] = sum(w.zon.nu_kw(t + dt.timedelta(minutes=m)) for m in range(0, 60, 5)) / 12
        huis[t.hour] = sum(w.huis.watt(t + dt.timedelta(minutes=m)) for m in range(0, 60, 5)) / 12 / 1000
        t += dt.timedelta(hours=1)
    if s.contract.startswith("dynamisch"):
        # Alle prijzen bekend, tot en met de dag van de klaar-tijd.
        for sleutel, all_in in ((E["prijs"], True), (E["markt"], False)):
            coach.hass.states.zet(sleutel, {"state": "0", "attributes": {
                "prices": w.prijzen.lijst(kabel_in.replace(hour=23), all_in, grens.date())}})
    prijzen = coach._prices(inst)
    tarief = coach._tarief(inst)
    fasen = min(auto.fasen, s.paal.fasen)
    ceiling = int(min(s.paal.max_amps, auto.max_amps))
    car = planner.Car(capacity_kwh=auto.capaciteit_kwh, phases=fasen,
                      soc_percent=auto.soc, max_amps=auto.max_amps,
                      target_percent=auto.doel)
    uur0 = kabel_in.replace(minute=0, second=0)
    grid = planner.Grid(surplus_w=max(0.0, zon.get(uur0, 0.0) * 1000 - huis.get(uur0.hour, 0.0) * 1000))
    alle = planner.schijven(kabel_in, prijzen, grid, car, ceiling, None, einde, tarief,
                            planner.Forecast(solar_kwh=zon, house_kwh=huis))
    gekozen = planner.goedkoopste(alle, nodig)
    if sum(k for _, k in gekozen) < nodig - 0.05:
        return None   # het paste niet, dan is er geen eerlijk optimum
    return sum(schijf.price * kwh for schijf, kwh in gekozen)


def jaarbalans(coach, s: Scenario) -> None:
    """De balans over de afrekenperiode die de coach anders uit de meter haalt (v0.135.0).

    Het virtuele huis heeft geen statistiek van Home Assistant. Met `netto_terug`
    krijgt de coach de uitkomst van `_async_jaarsaldo` vooraf, en haalt hij hem
    die dag niet opnieuw.
    """
    if s.netto_terug is None:
        return
    coach._jaarsaldo = {"van": "2026-01-01", "afname": 3000.0, "terug": 4200.0 if s.netto_terug else 2000.0,
                        "afname_rest": 0.0, "terug_rest": 0.0, "compleet": True}
    coach._jaarsaldo_tot = dt.datetime(2100, 1, 1)


# Elke stap loopt een fractie uit, zoals de rondes van Home Assistant: in een klantwoning op 17-11-2026 duurde
# een ronde 60,0005 tot 60,05 s, nooit precies 60. Een venster dat alleen bij precies 60 s ooit vol raakt,
# valt zo in de proeven op en niet pas in het echt.
UITLOOP_S = 0.002


def draai(s: Scenario, toon: bool = False) -> Verloop:
    wereld = Wereld(s)
    inst = instellingen(s)
    stap_s = s.stap_seconden
    verloop = Verloop(scenario=s, stap_uur=stap_s / 3600)
    hass = NepHass({})
    if s.weer:
        hass.config.latitude, hass.config.longitude = plek_voor(wereld.zon, wereld.nu)
        hass.states.async_all = lambda domein: (
            [types.SimpleNamespace(entity_id="weather.v_weer")] if domein == "weather" else [])
    hass.services = Diensten(wereld, hass, verloop)
    store = NepStore(inst)
    hass.data["domotiapp_coach"] = {"store": store}
    coach = coachmod.ChargerCoach(hass)
    hass.data.setdefault("domotiapp_coach", {})["coach"] = coach
    coach._sleep = lambda seconds: asyncio.sleep(0)
    coach._async_zon_uit_dashboard = wereld.zonkromme
    coach._async_zon_uit_integratie = wereld.zonkromme_via_sensor
    coach._async_voorspeller = wereld.voorspellers
    coachmod.async_get_archive = lambda hass: wereld.archief()
    # De klokken van `async_call_later` lopen op de klok van de wereld (v0.218.0), zoals in Home Assistant.
    klokken: list = []

    def later(_hass, wacht, actie):
        klok = [wereld.nu + dt.timedelta(seconds=float(getattr(wacht, "total_seconds", lambda: wacht)())), actie]
        klokken.append(klok)
        return lambda: klok in klokken and klokken.remove(klok)
    coachmod.async_call_later = later
    jaarbalans(coach, s)
    # Het register van Home Assistant: de sensoren van de Growatt hangen aan zijn omvormer.
    register = types.ModuleType("homeassistant.helpers.entity_registry")
    paal_ids = {E[naam] for naam in PAAL_SENSOREN} if s.internet_integraties else {E["online"]}
    register.async_get = lambda _hass: types.SimpleNamespace(
        async_get=lambda entity_id: types.SimpleNamespace(device_id="v-growatt-omvormer")
        if entity_id in (E["bat_soc"], E["gw_laden"], E["gw_ontladen"], E["gw_in"], E["gw_uit"])
        else types.SimpleNamespace(device_id="virtueel", config_entry_id="v-paal-integratie", platform=s.paal.merk)
        if entity_id in paal_ids and (s.paal_cache_min or s.internet_integraties)
        else types.SimpleNamespace(device_id="virtueel-auto", config_entry_id="v-auto-integratie", platform="auto")
        if entity_id in (E["soc"], E["auto_status"]) and s.internet_integraties else None)
    sys.modules["homeassistant.helpers.entity_registry"] = register
    if s.paal_cache_min or s.internet_integraties:
        # De integratie van de paal (v0.210.0). Met de automaat uit zegt hij na herladen nog `paal_cache_min`
        # minuten online, met de oude stand, zoals een Easee. De titel is een e-mailadres, zoals bij een Easee.
        paal_integratie = types.SimpleNamespace(
            domain=s.paal.merk, title="iemand@voorbeeld.nl", state="loaded", disabled_by=None,
            entry_id="v-paal-integratie")

        auto_integratie = types.SimpleNamespace(
            domain="auto", title="Auto", state="loaded", disabled_by=None, entry_id="v-auto-integratie")

        async def herlaad_paal(entry_id):
            if entry_id != "v-paal-integratie":
                return
            verloop.paal_herladen.append(wereld.nu)
            if wereld.paal.uit and s.paal_cache_min:
                wereld.cache_online_tot = wereld.nu + dt.timedelta(minutes=s.paal_cache_min)
            # Herladen met internet brengt een dode paal meteen terug, zonder blijft hij dood (v0.240.0).
            if wereld.paal_dood_sinds is not None and not (wereld.internet_tot is not None and wereld.nu < wereld.internet_tot):
                wereld.paal_dood_sinds = None
                verloop.paal_terug = wereld.nu
        hass.config_entries = types.SimpleNamespace(
            async_get_entry=lambda eid: paal_integratie if eid == "v-paal-integratie"
            else auto_integratie if eid == "v-auto-integratie" and s.internet_integraties else None,
            async_reload=herlaad_paal, flow=types.SimpleNamespace(async_progress=lambda: []))

    # De klok van Home Assistant is de klok van de wereld.
    dtutil.now = lambda: wereld.nu
    dtutil.utcnow = lambda: wereld.nu.replace(tzinfo=dt.timezone.utc)

    einde = wereld.nu + dt.timedelta(hours=s.duur_uren)
    gebeurtenissen = [
        (_moment_op(wereld.nu, tijd), actie, arg) for tijd, actie, arg in s.gebeurtenissen
    ]
    vooruit_om = sorted(_moment_op(wereld.nu, tijd) for tijd in s.vooruitblik_om)
    # Een gebeurtenis na het einde gebeurt nooit, en dan beproeft het scenario niet wat het zegt. Tot
    # v0.270.0 stonden er zo zes herstarts "+1 02:00" in scenario's die 's avonds begonnen: "+1" telt
    # vanaf de eerste keer dat de tijd nog komt, dus dat werd de nacht daarna, na het einde. De kabel
    # hoort er niet bij: een batterijscenario zet die met opzet na het einde, zonder auto aan de paal.
    te_laat = [(f"{moment:%a %d %H:%M}", actie) for moment, actie, _arg in gebeurtenissen if moment > einde]
    if te_laat:
        raise ValueError(f"{s.naam}: gebeurtenis na het einde ({einde:%a %d %H:%M}): {te_laat}")
    if s.kabel_erin:
        gebeurtenissen.append((_moment_op(wereld.nu, s.kabel_erin), "kabel_in", None))
    gebeurtenissen.sort(key=lambda g: g[0])
    kabel_in = wereld.nu if s.kabel_erin is None else _moment_op(wereld.nu, s.kabel_erin)
    verloop.klaar_tijd = klaar_tijd_na(s, kabel_in)
    boiler_klaar = None
    begin_b = wereld.nu
    if s.boiler is not None and s.boiler_klaar_om:
        boiler_klaar = _moment_op(wereld.nu, s.boiler_klaar_om)
        if boiler_klaar <= wereld.nu:
            boiler_klaar += dt.timedelta(days=1)

    vorige = (None, None)
    laatste_ronde = None
    fase_gemeld: dict[str, str] = {}
    paal_status = None

    class Fasemelding:
        """Wat de luisteraar van de coach van Home Assistant krijgt: één toestand."""

        def __init__(self, entity_id, state):
            self.entity_id = entity_id
            self.state = state

    def nieuwe_coach():
        """Zoals Home Assistant hem na een herstart neerzet: leeg geheugen,
        dezelfde opslag, dezelfde sensoren."""
        c = coachmod.ChargerCoach(hass)
        # Zoals `async_get_coach`: wat de kaart en de knoppen in een melding doen, komt bij deze coach (v0.259.0).
        hass.data.setdefault("domotiapp_coach", {})["coach"] = c
        c._sleep = lambda seconds: asyncio.sleep(0)
        c._async_zon_uit_dashboard = wereld.zonkromme
        c._async_zon_uit_integratie = wereld.zonkromme_via_sensor
        c._async_voorspeller = wereld.voorspellers
        jaarbalans(c, s)
        return c

    async def lus():
        nonlocal vorige, laatste_ronde, coach, paal_status
        while wereld.nu < einde:
            nu = wereld.nu
            while gebeurtenissen and gebeurtenissen[0][0] <= nu:
                _, actie, arg = gebeurtenissen.pop(0)
                if actie == "herstart":
                    # Een onverwachte herstart van Home Assistant: de coach
                    # verliest alles wat hij in zijn hoofd had en begint
                    # opnieuw uit de opslag. De eigenaar op 04-09-2026: "ook
                    # onverwachte herstarten."
                    coach = nieuwe_coach()
                    klokken.clear()
                    wereld.herstart_op = nu
                    # Home Assistant herstelt de toestanden met een nieuwe context, zonder gebruiker.
                    wereld.modus_door = None
                    laatste_ronde = None
                    tekst = "Home Assistant herstart: de coach begint met een leeg geheugen"
                    if s.paal_cache_min and wereld.paal.uit:
                        # Na een herstart zegt de integratie van de paal ook even online (v0.210.0).
                        wereld.cache_online_tot = nu + dt.timedelta(minutes=s.paal_cache_min)
                else:
                    tekst = wereld.gebeurtenis(actie, arg, coach, inst)
                if toon:
                    print(f"{nu:%a %H:%M}  >> {tekst}")
                # Een knop of een kabel wekt de coach meteen, net als in HA.
                if actie in ("pauze", "snelladen", "kabel_uit", "kabel_in", "boiler_opwarmen", "batterij_vol_laden"):
                    laatste_ronde = None
            wereld.meet()
            wereld.publiceer(hass)
            await hass.afmaken()
            if s.ronde_bij_status:
                status_nu = wereld.paal.status(wereld.auto)
                if paal_status is not None and status_nu != paal_status:
                    laatste_ronde = None
                paal_status = status_nu
            # De fasen komen bij de coach binnen op het tempo van de meter, en
            # een fase boven de grens wekt hem. Zie `_async_phase_changed`.
            for naam, a in zip(("l1", "l2", "l3"), wereld.fase_amps()):
                if E[naam] in coach._watched_phases and wereld.p1_weg_tot is None:
                    if s.fase_hele_amps:
                        # Alleen een wissel komt langs, zoals in Home Assistant.
                        if fase_gemeld.get(naam) == f"{a:.0f}":
                            continue
                        fase_gemeld[naam] = f"{a:.0f}"
                        coach._async_phase_changed(Fasemelding(E[naam], fase_gemeld[naam]))
                        continue
                    coach._async_phase_changed(Fasemelding(E[naam], f"{a:.2f}"))
            for klok in [k for k in klokken if k[0] <= nu]:
                klokken.remove(klok)
                klok[1](nu)
            gewekt = bool(hass.taken)
            await hass.afmaken()
            if gewekt:
                laatste_ronde = nu
            elif laatste_ronde is None or nu - laatste_ronde >= dt.timedelta(seconds=60):
                await coach._round(nu)
                while vooruit_om and nu >= vooruit_om[0]:
                    vooruit_om.pop(0)
                    verloop.vooruit.append((nu, coach.vooruitblik(inst, nu)))
                # Wat `_tick` na elke ronde doet: onthouden voor na een herstart (v0.240.0). Zonder dit verloor een
                # herstart hier alles sinds het laatste moment dat de coach zelf iets bewaarde, en meer dan in het echt.
                coach._meldingen_onthouden()
                await coachmod.async_get_geheugen(hass).async_bewaar(dtutil.utcnow(), coachmod.GEHEUGEN_ELKE)
                laatste_ronde = nu
            # De regelaar van de batterij loopt op het tempo van de meter, los
            # van de ronde. Zie `_async_regel_tik` in coach.py.
            if wereld.batterij is not None:
                await coach._async_regel_tik()
            besluit = coach.state.get("paal") or {}
            if wereld.vaatwasser is not None:
                regel = (coach.state.get("vaatwasser") or {}).get("rule")
                if regel and (not verloop.vw_regels or verloop.vw_regels[-1][1] != regel):
                    verloop.vw_regels.append((nu, regel))
            # Een domme vaatwasser: zegt de coach "zet hem aan", dan doet de
            # bewoner dat zoveel minuten later, als hij dat doet.
            if wereld.vaatwasser is not None and not wereld.vaatwasser.slim:
                vw_besluit = coach.state.get("vaatwasser") or {}
                vraagt = bool(vw_besluit.get("charge")) and not vw_besluit.get("running") \
                    and wereld.vaatwasser.status != "run"
                if vraagt and wereld.vw_gevraagd is None:
                    wereld.vw_gevraagd = nu
                    verloop.vw_gevraagd.append(nu)
                elif not vraagt:
                    wereld.vw_gevraagd = None
                reageert = wereld.vaatwasser.bewoner_reageert_min
                if (vraagt and reageert is not None and wereld.vw_gevraagd is not None
                        and nu - wereld.vw_gevraagd >= dt.timedelta(minutes=reageert)):
                    if wereld.vaatwasser.zet_aan(nu):
                        verloop.vw_gedrukt.append(nu)
                        if toon:
                            print(f"{nu:%a %H:%M}  >> de bewoner zet de vaatwasser aan, zoals de coach vroeg")
                    wereld.vw_gevraagd = None
            prijs, terug = _prijs_nu(coach, inst, nu)
            fasen = wereld.fase_amps()
            netto = wereld.huis_w + wereld.paal_w + wereld.bat_w - wereld.zon_w
            if wereld.batterij is not None:
                deel_b = verloop.stap_uur / 1000
                zonder = netto - wereld.bat_w
                stand = (coach.state.get("batterij") or {}).get("mode", "")
                verloop.bat_verloop.append((nu, netto, wereld.bat_w, wereld.batterij.soc, stand))
                reden_b = (coach.state.get("batterij") or {}).get("reason", "")
                if not verloop.bat_redenen or verloop.bat_redenen[-1][1] != reden_b:
                    verloop.bat_redenen.append((nu, reden_b))
                if wereld.batterij.growatt:
                    vloer = next((r.get("growatt_vloer") for r in inst.get("battery_state") or []
                                  if isinstance(r, dict) and r.get("device") == "batterij"), None)
                    if not verloop.bat_vloeren or verloop.bat_vloeren[-1][1] != vloer:
                        verloop.bat_vloeren.append((nu, vloer))
                kaart = (coach.state.get("batterij") or {}).get("earned") or {}
                verloop.bat_kaart.append((nu, kaart.get("euro"), kaart.get("stock_euro")))
                verloop.bat_stappen.append((zonder, prijs, terug))
                verloop.bat_afname_kwh += max(0.0, netto) * deel_b
                verloop.bat_levering_kwh += max(0.0, -netto) * deel_b
                if prijs is not None:
                    def _rekening(watt):
                        return watt * deel_b * (prijs if watt >= 0 else (terug or 0.0))
                    verloop.bat_kosten_met += _rekening(netto)
                    verloop.bat_kosten_zonder += _rekening(zonder)
            regel = Regel(
                tijd=nu, regel=besluit.get("rule", "?"), amps=int(besluit.get("amps") or 0),
                reden=besluit.get("reason", ""), plan=besluit.get("plan", ""),
                nodig_kwh=(besluit.get("plan_ahead") or {}).get("kwh_needed"),
                soc_coach=coach._auto_soc.get("paal"),
                accu_plan_kwh=(besluit.get("plan_ahead") or {}).get("accu_kwh"),
                bat_auto_plan_kwh=sum(float(u.get("car_kwh") or 0.0)
                                      for u in (coach.state.get("batterij") or {}).get("hours") or []),
                paal_w=wereld.paal_w, paal_amps=wereld.auto.trekt_amps, soc=wereld.auto.soc,
                zon_w=wereld.zon_w, huis_w=wereld.huis_w,
                over_w=max(0.0, wereld.zon_w - wereld.huis_w),
                inkoop_w=max(0.0, netto), terug_w=max(0.0, -netto), prijs=prijs,
                fase_amps=fasen, status=wereld.paal.status(wereld.auto),
                plan_laadt_nu=_plan_laadt_nu(besluit.get("plan_ahead"), nu),
                verwacht_klaar=(besluit.get("plan_ahead") or {}).get("expected_done"),
            )
            verloop.regels.append(regel)
            verloop.hoogste_fase = max(verloop.hoogste_fase, *fasen)

            # de boekhouding van deze minuut
            over = max(0.0, wereld.zon_w - wereld.huis_w)
            uit_zon = min(wereld.paal_w, over)
            uit_net = wereld.paal_w - uit_zon
            deel = verloop.stap_uur / 1000
            verloop.geladen_kwh += wereld.paal_w * deel
            verloop.uit_zon_kwh += uit_zon * deel
            verloop.uit_net_kwh += uit_net * deel
            if prijs is not None:
                verloop.betaald += uit_net * deel * prijs
            if terug is not None:
                verloop.misgelopen += uit_zon * deel * terug
            if verloop.klaar_op is None and wereld.auto.klaar and wereld.paal.kabel:
                verloop.klaar_op = nu
            if wereld.vaatwasser is not None:
                vw = wereld.vaatwasser
                if vw.status == "run" and verloop.vw_gestart is None:
                    verloop.vw_gestart = vw.gestart_op
                if vw.status == "finished" and verloop.vw_klaar is None and verloop.vw_gestart is not None:
                    verloop.vw_klaar = nu
                # En elke beurt apart, voor een proef die er meer dan één ziet.
                if vw.status == "run" and (not verloop.vw_beurten or verloop.vw_beurten[-1][1] is not None):
                    sessie = coach._programma.get("vaatwasser") or {}
                    programma = sessie.get("programma")
                    verloop.vw_beurten.append([vw.gestart_op, None, bool(programma is not None and programma.measured)])
                if vw.status == "finished" and verloop.vw_beurten and verloop.vw_beurten[-1][1] is None:
                    verloop.vw_beurten[-1][1] = nu
                if wereld.vw_w > 0:
                    verloop.vw_kwh += wereld.vw_w * deel
                    if prijs is not None:
                        verloop.vw_betaald += wereld.vw_w * deel * prijs
            if wereld.airco is not None:
                if wereld.airco_w > 0:
                    verloop.airco_kwh += wereld.airco_w * deel
                    vrij = max(0.0, wereld.zon_w - (wereld.huis_w - wereld.airco_w) - wereld.paal_w)
                    uit_zon_a = min(wereld.airco_w, vrij)
                    verloop.airco_zon_kwh += uit_zon_a * deel
                    if prijs is not None:
                        verloop.airco_betaald += (wereld.airco_w - uit_zon_a) * deel * prijs
                if wereld.airco.hvac != "off" and (not verloop.airco_aan or verloop.airco_aan[-1][1] is not None):
                    verloop.airco_aan.append([nu, None, wereld.airco.hvac])
                if wereld.airco.hvac == "off" and verloop.airco_aan and verloop.airco_aan[-1][1] is None:
                    verloop.airco_aan[-1][1] = nu
                verloop.airco_laagste = wereld.airco.laagste_c
                verloop.airco_hoogste = wereld.airco.hoogste_c
                stand = (coach.state.get("airco") or {}).get("stand")
                if stand and (not verloop.airco_standen or verloop.airco_standen[-1][1] != stand):
                    verloop.airco_standen.append((nu, stand))
            if wereld.boiler is not None:
                # Elke wissel van de regel van de boiler, met het overschot erbij (v0.271.0).
                regel_b = (coach.state.get("boiler") or {}).get("rule")
                if regel_b and (not verloop.boiler_regels or verloop.boiler_regels[-1][1] != regel_b):
                    verloop.boiler_regels.append((nu, regel_b, round(max(0.0, wereld.zon_w - (wereld.huis_w - wereld.boiler_w)))))
                if wereld.boiler_w > 0:
                    verloop.boiler_kwh += wereld.boiler_w * deel
                    # De zon die er zonder de boiler over was: `over` telt hem al als verbruik (`huis_w`). Tot
                    # v0.271.0 stond hier `over`, en dan kwam er in een boiler die liep bijna geen zon.
                    over_b = max(0.0, wereld.zon_w - (wereld.huis_w - wereld.boiler_w))
                    uit_zon_b = min(wereld.boiler_w, max(0.0, over_b - wereld.paal_w))
                    verloop.boiler_zon_kwh += uit_zon_b * deel
                    if prijs is not None:
                        verloop.boiler_betaald += (wereld.boiler_w - uit_zon_b) * deel * prijs
                verloop.boiler_laagste = wereld.boiler.laagste_kwh
                # De eerste klaar-tijd ná het begin van de proef: dáár hoort
                # er warm water te zijn. Valt hij op de begindag al achter ons,
                # dan is het die van de volgende dag.
                if boiler_klaar is not None and verloop.boiler_bij_klaar is None and nu >= boiler_klaar:
                    verloop.boiler_bij_klaar = wereld.boiler.inhoud_kwh
                for klok in ([s.boiler_klaar_om] if s.boiler_klaar_om else []) + list(s.boiler_ook_klaar_om):
                    uur_b, minuut_b = map(int, klok.split(":"))
                    moment = nu.replace(hour=uur_b, minute=minuut_b, second=0, microsecond=0)
                    sleutel = f"{moment:%Y-%m-%d %H:%M}"
                    if moment >= begin_b and nu >= moment and sleutel not in verloop.boiler_om:
                        verloop.boiler_om[sleutel] = wereld.boiler.inhoud_kwh

            if s.ook_klaar_om and s.klaar_om:
                for klok in [s.klaar_om, *s.ook_klaar_om]:
                    uur_k, minuut_k = map(int, klok.split(":"))
                    klaar_k = nu.replace(hour=uur_k, minute=minuut_k, second=0, microsecond=0)
                    for moment in (klaar_k - dt.timedelta(hours=1), klaar_k):
                        sleutel = f"{moment:%Y-%m-%d %H:%M}"
                        if moment >= begin_b and nu >= moment and sleutel not in verloop.soc_om:
                            verloop.soc_om[sleutel] = wereld.auto.soc

            if (verloop.klaar_tijd is not None and verloop.soc_bij_klaar_tijd is None
                    and nu >= verloop.klaar_tijd):
                verloop.soc_bij_klaar_tijd = wereld.auto.soc

            if toon:
                if (regel.regel, regel.amps) != vorige or (nu.minute == 0 and nu.second == 0):
                    _toon_regel(regel)
                for t, m in verloop.meldingen:
                    if t == nu:
                        print(f"           !! melding: {m}")
            vorige = (regel.regel, regel.amps)
            wereld.verstrijk(stap_s + UITLOOP_S)

    class _Fouten(logging.Handler):
        def emit(self, record):
            if record.levelno >= logging.ERROR:
                verloop.log_fouten.append((wereld.nu, record.getMessage()))
    vanger = _Fouten()
    coachmod._LOGGER.addHandler(vanger)
    try:
        asyncio.run(lus())
    finally:
        coachmod._LOGGER.removeHandler(vanger)
    asyncio.run(hass.afmaken())
    try:
        verloop.beurten = asyncio.run(coachmod.async_get_beurten(hass).async_list())
        verloop.geschiedenis = asyncio.run(coachmod.async_get_meldingen(hass).async_list())
        verloop.paal_herstarts = wereld.paal.herstarts
        verloop.groep_max_a = wereld.groep_max_a
        verloop.groep_boven = wereld.groep_boven
        verloop.paal_terugvallen = wereld.paal.terugvallen
        verloop.geleerd = {int(r["band"]): float(r["kw"]) for r in inst.get("car_pace") or []
                           if isinstance(r, dict) and r.get("car") == "auto"}
        verloop.geleerd_van = {int(r["band"]): float(r["van"]) for r in inst.get("car_pace") or []
                               if isinstance(r, dict) and r.get("car") == "auto" and "van" in r}
        verloop.vw_vrij_eind = "vaatwasser" in (inst.get("ready_devices") or [])
        verloop.vw_gemeten = [r for r in inst.get("program_measured") or []
                              if isinstance(r, dict) and r.get("device") == "vaatwasser"]
        verloop.boiler_geleerd = next(
            (r for r in inst.get("boiler_learned") or []
             if isinstance(r, dict) and r.get("device") == "boiler"), {}
        )
        verloop.fase_gemeten = next(
            (r for r in inst.get("phase_measured") or []
             if isinstance(r, dict) and r.get("device") == "boiler"), {}
        )
        verloop.airco_geleerd = next(
            (r for r in inst.get("airco_learned") or []
             if isinstance(r, dict) and r.get("device") == "airco"), {}
        )
        verloop.bat_stand = next(
            (r for r in inst.get("battery_state") or []
             if isinstance(r, dict) and r.get("device") == "batterij"), {}
        )
    except Exception as fout:  # noqa: BLE001
        verloop.fouten.append(f"beurten niet te lezen: {fout!r}")
    if verloop.klaar_tijd is not None and verloop.soc_bij_klaar_tijd is None:
        verloop.soc_bij_klaar_tijd = wereld.auto.soc
    try:
        verloop.optimum = optimum(s, coach, inst, kabel_in)
    except Exception as fout:  # noqa: BLE001 - het optimum is een maatstaf, geen proef
        verloop.fouten.append(f"optimum niet te bepalen: {fout!r}")
    if s.batterij is not None and verloop.bat_verloop:
        try:
            verloop.bat_optimizer = bat_optimizer(s.batterij, verloop)
        except Exception as fout:  # noqa: BLE001 - een maatstaf, geen proef
            verloop.fouten.append(f"optimizer niet te bepalen: {fout!r}")
    return verloop


def bat_optimizer(bat: Batterij, v: Verloop, kwartier_uur: float = 0.25, stap_kwh: float = 0.05) -> float:
    """Wat de batterij die dag had kunnen opleveren met alles vooraf bekend (v0.132.0).

    De bewoner van de eerste woning stuurde op 18-10-2026 het plan van de
    optimizer van evcc (bèta): per kwartier wat de batterij doet, met de
    verwachting van zon, huis en prijzen. Dit is zo'n optimizer, als maatstaf
    voor de coach en niet als onderdeel ervan: dynamisch programmeren over wat
    er in de batterij zit, per kwartier één vermogen, met hetzelfde huis,
    dezelfde zon, dezelfde prijzen en dezelfde grenzen van de batterij als de
    coach had (laden en ontladen, de accustand tussen zijn grenzen, het
    rendement gelijk over heen en terug). Een kwartier kost wat het per minuut
    kost, zoals de rekening van het virtuele huis (`bat_kosten_met`).

    Hij eindigt minstens op de accustand waar de coach eindigde, anders zou
    hij de batterij aan het eind gratis leegtrekken. Hij kent geen reserve,
    geen volle beurt en geen voorrang voor de auto: wat de coach daarvoor
    laat liggen is te zien als verschil.
    """
    stappen_per_kwartier = max(1, round(kwartier_uur / v.stap_uur))
    eta = math.sqrt(min(max(bat.rte, 0.05), 1.0))
    e_min = bat.capaciteit_kwh * bat.soc_min / 100.0
    e_max = bat.capaciteit_kwh * bat.soc_max / 100.0
    standen = int((e_max - e_min) / stap_kwh) + 1

    def stand(soc: float) -> int:
        return min(standen - 1, max(0, round((bat.capaciteit_kwh * soc / 100.0 - e_min) / stap_kwh)))

    begin = stand(bat.soc)
    eind_soc = v.bat_verloop[-1][3]
    eind = min(standen - 1, max(0, int((bat.capaciteit_kwh * eind_soc / 100.0 - e_min) / stap_kwh)))

    kwartieren = [v.bat_stappen[i:i + stappen_per_kwartier] for i in range(0, len(v.bat_stappen), stappen_per_kwartier)]
    # Per kwartier de mogelijke stappen in de batterij, en wat het kwartier dan kost.
    keuzes: list[list[tuple[int, float]]] = []
    for kw in kwartieren:
        duur = len(kw) * v.stap_uur
        hoogste_in = int(bat.max_laden_w / 1000.0 * duur * eta / stap_kwh + 1e-9)
        hoogste_uit = int(bat.max_ontladen_w / 1000.0 * duur / eta / stap_kwh + 1e-9)
        opties = []
        for k in range(-hoogste_uit, hoogste_in + 1):
            ac_kwh = k * stap_kwh / eta if k > 0 else k * stap_kwh * eta
            vermogen_w = ac_kwh / duur * 1000.0 if duur > 0 else 0.0
            kosten = 0.0
            for zonder, prijs, terug in kw:
                if prijs is None:
                    continue
                netto = zonder + vermogen_w
                kosten += netto * v.stap_uur / 1000.0 * (prijs if netto >= 0 else (terug or 0.0))
            opties.append((k, kosten))
        keuzes.append(opties)

    oneindig = float("inf")
    waarde = [0.0 if s >= eind else oneindig for s in range(standen)]
    for opties in reversed(keuzes):
        nieuw = [oneindig] * standen
        for s in range(standen):
            beste = oneindig
            for k, kosten in opties:
                t = s + k
                if 0 <= t < standen:
                    som = kosten + waarde[t]
                    if som < beste:
                        beste = som
            nieuw[s] = beste
        waarde = nieuw
    return waarde[begin]


def klaar_tijd_na(s: Scenario, moment: dt.datetime) -> dt.datetime | None:
    """De eerstvolgende klaar-tijd na dit moment, met de uitgevinkte dagen erin."""
    if not s.klaar_om or not s.schema_aan:
        return None
    h, m = map(int, s.klaar_om.split(":"))
    for offset in range(8):
        dag = moment.date() + dt.timedelta(days=offset)
        if dag.weekday() in s.dagen_uit:
            continue
        klaar = dt.datetime.combine(dag, dt.time(h, m))
        if klaar > moment:
            return klaar
    return None


def _moment_op(begin: dt.datetime, tijd: str) -> dt.datetime:
    """"13:10" op de eerste dag waarop dat nog komt; "+1 04:20" een dag later."""
    dagen = 0
    if " " in tijd:
        offset, tijd = tijd.split()
        dagen = int(offset)
    h, m = map(int, tijd.split(":"))
    moment = begin.replace(hour=h, minute=m, second=0, microsecond=0)
    if moment < begin:
        moment += dt.timedelta(days=1)
    return moment + dt.timedelta(days=dagen)


def _toon_regel(r: Regel) -> None:
    prijs = "  -  " if r.prijs is None else f"{r.prijs:.3f}"
    print(
        f"{r.tijd:%a %H:%M}  {r.regel:<26} {r.amps:2d}A  paal {r.paal_w/1000:4.1f}kW  "
        f"soc {r.soc:5.1f}%  zon {r.zon_w/1000:4.1f}  huis {r.huis_w/1000:3.1f}  "
        f"over {r.over_w/1000:4.1f}  €{prijs}  "
        f"L{'/'.join(f'{a:.0f}' for a in r.fase_amps)}"
    )
    print(f"           {r.reden}")


def samenvatting(v: Verloop) -> str:
    s = v.scenario
    klaar = "niet vol" if v.klaar_op is None else f"vol om {v.klaar_op:%a %H:%M}"
    kt = ""
    if v.klaar_tijd is not None:
        gehaald = (v.soc_bij_klaar_tijd is not None
                   and v.soc_bij_klaar_tijd >= min(s.auto.laadgrens, s.auto.doel,
                                                   planner.FULL_PERCENT))
        kt = (f"  klaar-tijd {v.klaar_tijd:%a %H:%M}: {'gehaald' if gehaald else 'GEMIST'}"
              f" ({v.soc_bij_klaar_tijd:.0f}%)")
    opt = "" if v.optimum is None else f"  optimum €{v.optimum:.2f}"
    if v.scenario.vaatwasser is not None:
        vw = (f"  vaatwasser {v.vw_gestart:%a %H:%M}-{v.vw_klaar:%H:%M} {v.vw_kwh:.2f} kWh €{v.vw_betaald:.2f}"
              if v.vw_gestart and v.vw_klaar else
              f"  vaatwasser {'draait nog' if v.vw_gestart else 'niet gestart'}")
        opt += vw
    if v.scenario.boiler is not None:
        vol = "" if v.boiler_bij_klaar is None else f", vat {v.boiler_bij_klaar:.1f} kWh op de klaar-tijd"
        opt += (f"  boiler {v.boiler_kwh:.2f} kWh (zon {v.boiler_zon_kwh:.2f}) €{v.boiler_betaald:.2f}"
                f", {sum(1 for _, aan in v.boiler_schakels if aan)}x aan{vol}")
    if v.scenario.paal.fasen_keuze is not None:
        opt += (f"  fasewissels {len(v.fase_wissels)}"
                f" (onder last {sum(1 for *_, trok in v.fase_wissels if trok)})")
    if v.scenario.batterij is not None:
        eind = v.bat_verloop[-1][3] if v.bat_verloop else 0.0
        opt += (f"  batterij: net {v.bat_afname_kwh:.1f} kWh erin en {v.bat_levering_kwh:.1f} eruit, "
                f"€{v.bat_kosten_met:.2f} tegen €{v.bat_kosten_zonder:.2f} zonder"
                f"{'' if v.bat_optimizer is None else f' en €{v.bat_optimizer:.2f} met de optimizer'}, "
                f"{len(v.bat_opdrachten)} opdrachten, {v.bat_wissels()} wissels, eindigt op {eind:.0f}%")
    return (
        f"{s.naam:<28} {v.geladen_kwh:5.1f} kWh (zon {v.uit_zon_kwh:4.1f}, net {v.uit_net_kwh:4.1f})"
        f"  kosten €{v.kosten:.2f} (betaald €{v.betaald:.2f}){opt}"
        f"  wissels {v.wissels():2d}  L-max {v.hoogste_fase:4.1f} A  {klaar}{kt}"
    )


def blokken(v: Verloop) -> list[str]:
    """De tijdlijn in blokken: van wanneer tot wanneer welke regel en stroom."""
    uit = []
    start = None
    vorige = None
    laatste = None
    for r in v.regels + [None]:
        sleutel = None if r is None else (r.regel, r.amps)
        if sleutel != vorige:
            if vorige is not None:
                uit.append(f"{start:%a %H:%M}-{laatste.tijd:%H:%M}  {vorige[0]:<26} {vorige[1]:2d} A")
            start = None if r is None else r.tijd
            vorige = sleutel
        laatste = r
    return uit


if __name__ == "__main__":
    import scenarios

    # Een Windows-console staat vaak nog op cp1252 en struikelt over een euroteken.
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    if len(sys.argv) < 2:
        print("scenario's:\n")
        for sc in scenarios.ALLE:
            print(f"  {sc.naam:<28} {sc.uitleg}")
        print("\npython tests/virtueel.py <naam>   of   python tests/virtueel.py alles")
        sys.exit(0)

    if sys.argv[1] == "alles":
        for sc in scenarios.ALLE:
            v = draai(sc)
            print(samenvatting(v))
            for fout in v.fouten:
                print(f"    ! {fout}")
        sys.exit(0)

    gekozen = [sc for sc in scenarios.ALLE if sc.naam == sys.argv[1]]
    if not gekozen:
        sys.exit(f"geen scenario {sys.argv[1]!r}; zie python tests/virtueel.py")
    sc = gekozen[0]
    kort = len(sys.argv) > 2 and sys.argv[2] == "kort"
    print(f"=== {sc.naam}: {sc.uitleg}\n")
    v = draai(sc, toon=not kort)
    if kort:
        for blok in blokken(v):
            print(f"  {blok}")
    print()
    print(samenvatting(v))
    if v.meldingen:
        print("\nmeldingen:")
        for t, m in v.meldingen:
            print(f"  {t:%a %H:%M}  {m}")
    for fout in v.fouten:
        print(f"  ! {fout}")
