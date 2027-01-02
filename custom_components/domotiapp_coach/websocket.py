"""Websocket API the panel uses to read and write its settings.

The panel is a plain web component with no build step, so it talks to Home
Assistant over the connection HA already hands it. Reading is open to any signed
in user -- a customer needs the settings just to render the dashboard -- while
writing is admin-only, so a household member cannot silently repoint the meter.
"""

from __future__ import annotations

import base64
import binascii
import logging
import re
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from . import report
from .const import (
    PANEL_URL_PATH,
    EVENT_BERICHTEN,
    EVENT_TICKET,
    EVENT_TICKET_BIJGEWERKT,
    BONUS_OVER_MARKT,
    BONUS_OVER_MARKT_EN_VERGOEDING,
    ALL_BRANDS,
    FEED_IN_FIXED,
    FEED_IN_MARKET,
    LEVELS,
    CONTRACT_DYNAMIC,
    CONTRACT_FIXED,
    CONTRACT_VARIABLE,
    DEVICE_TYPES,
    DYNAMIC_ALL_IN,
    DYNAMIC_MARKET,
    EVENT_DECISION,
    EVENT_NOTIFICATION,
    EVENT_SETTINGS_UPDATED,
    GRID_MODE_SIGNED,
    GRID_MODE_SPLIT,
    PRICE_INTERVAL_HOUR,
    PRICE_INTERVAL_QUARTER,
    STEKKER_APPARATEN,
)
from .ontvangers import SOORTEN, huishouden_bijwerken, nieuwe_persoon, zet_eigen_soorten
from .entiteit import async_accustand
from .storage import async_get_store, instellingen_gewijzigd, met_soort, schema_bijwerken, voorkeuren_bijwerken
from .taal import t

_LOGGER = logging.getLogger(__name__)


def _schema(mapping: dict) -> vol.Schema:
    """A settings schema that drops fields it does not recognise.

    Rejecting them instead looks tidy until a setting is removed: the panel
    hands whole sections back when it saves, so a customer whose stored settings
    still carry a field from an older version could not save anything at all
    until the storage had been cleaned. Dropping is the forgiving half; the
    storage prunes the leftovers on load.
    """
    return vol.Schema(mapping, extra=vol.REMOVE_EXTRA)


# An entity id, or "" for "not configured yet".
_ENTITY = vol.Any("", vol.Match(r"^[a-z_]+\.[a-zA-Z0-9_]+$"))

# A euro amount per kWh. Negative is real: market prices go below zero.
_EURO = vol.All(vol.Coerce(float), vol.Range(-100, 100))
# Een schaal van terugleverkosten (v0.135.0): vanaf hoeveel kWh, en het bedrag per jaar.
_SCHAAL = {vol.Required("vanaf"): vol.All(vol.Coerce(float), vol.Range(0, 1_000_000)),
           vol.Required("per_jaar"): vol.All(vol.Coerce(float), vol.Range(0, 100_000))}

_PHASE = _schema(
    {
        vol.Optional("current"): _ENTITY,
        vol.Optional("power"): _ENTITY,
        vol.Optional("voltage"): _ENTITY,
    }
)

# One car that charges at this point. A household has one or two, and a guest
# is not one of them: that is a fixed profile the panel offers by itself.
_CAR = _schema(
    {
        vol.Required("id"): str,
        vol.Optional("name", default=""): str,
        # Battery size in kWh. What makes it possible to work out how many hours
        # are still needed, together with what the customer says is left in it.
        vol.Optional("capacity_kwh", default=0): vol.All(
            vol.Coerce(float), vol.Range(0, 500)
        ),
        # Whether the car charges on one phase, on three, or can do both. It
        # decides the floor: six amps is 1,4 kW on one phase and 4,1 on three.
        vol.Optional("phases", default="three"): vol.In(["one", "three"]),
        # Some cars stop at 16 A however thick the cable is.
        vol.Optional("max_amps", default=0): vol.All(vol.Coerce(float), vol.Range(0, 100)),
        # Tot hoever deze auto geladen hoort te worden. Honderd is gewoon vol en
        # daarmee verandert er niets; wie zijn accu spaart zet hem op 80. Niet
        # lager dan 10, want een doel onder de stand van een auto die net
        # binnenkomt zou een beurt opleveren die nooit begint. Zie `doel_van` in
        # planner.py, dat hetzelfde nog eens afdwingt voor oude instellingen.
        vol.Optional("target_percent", default=100): vol.All(
            vol.Coerce(float), vol.Range(10, 100)
        ),
        # The car's own state of charge, when Home Assistant knows it. With it
        # the coach works out how much still has to go in; without it the
        # customer says so, and without that it simply charges the cheapest
        # hours until the car stops by itself.
        vol.Optional("soc_entity", default=""): _ENTITY,
        # De actieradius volgens de auto zelf (v0.106.0). Alleen voor de kaart:
        # kilometers in plaats van kWh, en wat een beurt aan kilometers opleverde.
        vol.Optional("range_entity", default=""): _ENTITY,
        # Het merk kiest welke velden er bij de auto horen (v0.76.0). Leeg is
        # een profiel van voor het merk bestond, en dat blijft gewoon werken.
        vol.Optional("brand", default=""): vol.In(["", "ford", "tesla"]),
        # Een Tesla slaapt als hij niet laadt en meldt dan geen accustand. De
        # integratie heeft een knop die hem wekt; met die knop weet de coach
        # weer hoe vol hij is. De eigenaar op 22-09-2026.
        vol.Optional("wake_entity", default=""): _ENTITY,
        # "hourly": elk uur wekken als hij stilstaat en niets meldt. "manual":
        # alleen op de knop op de kaart, het zuinigst voor de accu.
        vol.Optional("wake_mode", default="manual"): vol.In(["manual", "hourly"]),
        # De laadstatus volgens de auto zelf (v0.153.0). Zegt die een storing
        # terwijl de auto wacht, dan haalt de coach hem eruit met een proef;
        # zie `_auto_storing` in coach.py.
        vol.Optional("status_entity", default=""): _ENTITY,
        # Waar de auto zegt dat hij is, en of er volgens hemzelf een kabel in zit (v0.208.0). Zegt hij
        # tien minuten dat hij weg is terwijl de paal een auto meldt, dan gelooft de coach de paal niet
        # meer; zie `_auto_zegt` in coach.py. Leeg is de locatie de device_tracker op het apparaat van
        # de accustand. Met coördinaten telt de afstand tot Thuis, en de kabel mag een sensor met tekst zijn, of
        # leeg een kabelsensor van dat apparaat (v0.213.0).
        vol.Optional("location_entity", default=""): _ENTITY,
        vol.Optional("plug_entity", default=""): _ENTITY,
        # Bij het inpluggen eerst even laden om te zien of de auto stroom
        # aanneemt (v0.153.0). De eigenaar op 23-10-2026: per auto in te stellen.
        vol.Optional("proefladen", default=True): bool,
    }
)

# Een programma in de tabel van één apparaat: wat de klant zelf invulde. De
# opgave van de fabrikant is het uitgangspunt (lege lijst); zie `tabel_van` in
# planner.py. Wat de coach meet staat er niet in maar in `program_measured`.
_PROGRAM = _schema(
    {
        vol.Optional("key", default=""): vol.Match(r"^[a-z0-9_]*$"),
        vol.Required("label"): str,
        vol.Required("minutes"): vol.All(vol.Coerce(int), vol.Range(1, 24 * 60)),
        vol.Required("kwh"): vol.All(vol.Coerce(float), vol.Range(0, 50)),
        vol.Optional("peak_w", default=0): vol.All(vol.Coerce(int), vol.Range(0, 20000)),
    }
)

_LEEG_OF = lambda soort, *grens: vol.Any(None, "", vol.All(vol.Coerce(soort), vol.Range(*grens)))  # noqa: E731

# Een datum als "2026-01-01", of leeg.
_DATUM = vol.Any("", vol.Match(r"^\d{4}-\d{2}-\d{2}$"))

# Een eerder contract; zie `contract.periods` in const.py.
_PERIOD = _schema(
    {
        # Een naam die de klant zelf geeft (v0.129.0), zoals "Zonneplan Elektra 2026".
        vol.Optional("name", default=""): vol.All(str, vol.Length(max=80)),
        vol.Optional("from", default=""): _DATUM,
        vol.Optional("to", default=""): _DATUM,
        vol.Optional("all_in_price", default=0.0): vol.All(vol.Coerce(float), vol.Range(-10, 10)),
        vol.Optional("feed_in_tariff", default=0.0): vol.All(vol.Coerce(float), vol.Range(-10, 10)),
        # Wat voor contract het was en bij wie (v0.129.0, "Ik heb een nieuw contract
        # afgesloten"). Bij een dynamisch contract neemt Historie de prijs van toen
        # uit de prijssensor.
        vol.Optional("type", default=CONTRACT_FIXED): vol.In([CONTRACT_FIXED, CONTRACT_VARIABLE, CONTRACT_DYNAMIC]),
        vol.Optional("supplier", default=""): vol.All(str, vol.Length(max=60)),
        # Tot v0.129.0 stonden gas en water in hetzelfde eerdere contract; een
        # paneel dat nog in de cache zit stuurt ze nog mee. De opslag zet ze
        # over (`_migrate` in storage.py).
        vol.Optional("gas_price"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
        vol.Optional("water_price"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
    }
)

# Een eerder gas- of watercontract (v0.129.0): van, tot en de prijs per m³.
_VOLUME_PERIOD = _schema(
    {
        vol.Optional("name", default=""): vol.All(str, vol.Length(max=80)),
        vol.Optional("from", default=""): _DATUM,
        vol.Optional("to", default=""): _DATUM,
        vol.Optional("price", default=0.0): vol.All(vol.Coerce(float), vol.Range(0, 100)),
    }
)

# Een prijs vanaf een datum binnen het lopende contract (v0.272.0): de datum en
# de velden die dan veranderen; een leeg veld houdt de waarde van ervoor. Zie
# `prijsopbouw.op_dag` en `VANAF_VELDEN`.
_VANAF_DATUM = vol.Match(r"^\d{4}-\d{2}-\d{2}$")
_VANAF_VAST = _schema({vol.Required("from"): _VANAF_DATUM, vol.Optional("all_in_price"): vol.Any(None, _EURO)})
_VANAF_GAS = _schema({vol.Required("from"): _VANAF_DATUM, vol.Optional("price"): vol.Any(None, _EURO)})
_VANAF_DYNAMISCH = _schema(
    {
        vol.Required("from"): _VANAF_DATUM,
        vol.Optional("energy_tax"): vol.Any(None, _EURO),
        vol.Optional("supplier_markup"): vol.Any(None, _EURO),
        # De teruglevering vanaf een datum (v0.306.0): de vergoeding, met btw en alleen overdag.
        vol.Optional("feed_in_bonus"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(-1, 1))),
        vol.Optional("feed_in_vat"): vol.Any(None, bool),
        vol.Optional("fee_daytime"): vol.Any(None, bool),
    }
)

# Een groep onder de aansluiting met een eigen zekering; zie `installation.circuits`
# in const.py en `Circuit` in planner.py.
_CIRCUIT = _schema(
    {
        vol.Required("id"): vol.Match(r"^[a-z0-9_-]+$"),
        vol.Optional("name", default=""): str,
        vol.Optional("fuse_amps", default=16): vol.All(vol.Coerce(float), vol.Range(1, 1000)),
        vol.Optional("phases", default=3): vol.In([1, 3]),
        # Op welke fase een groep van één fase zit (v0.168.0), voor het scherm. De sensoren van zo'n
        # groep blijven onder "l1" staan. Sinds v0.169.0 is leeg "weet ik niet": dan volgt hij de
        # apparaten die erop hangen, en zonder die "fase onbekend" (`groep_fase` in planner.py).
        vol.Optional("phase", default=""): vol.In(["", "l1", "l2", "l3"]),
        vol.Optional("parent", default=""): str,
        # Een onderverdeelkast of een groep, en of hij een eigen kWh-meter heeft
        # (v0.101.5). Alleen voor het scherm: de coach rekent met elke zekering
        # op dezelfde manier, en met de sensoren als die er zijn.
        vol.Optional("kind"): vol.In(["kast", "groep"]),
        vol.Optional("meter"): bool,
        vol.Optional("sensors", default=dict): _schema(
            {vol.Optional(phase): _PHASE for phase in ("l1", "l2", "l3")}
        ),
        # Zonder eigen meter: de apparaten met een vermogenssensor die op deze groep hangen (v0.165.0).
        # Hun som is wat de coach van de groep weet. De fase staat sinds v0.169.0 bij het apparaat
        # (`phase`); die hier is van daarvoor en telt alleen nog als het apparaat er zelf geen heeft.
        vol.Optional("devices", default=list): vol.All(
            [_schema({vol.Required("device"): str, vol.Optional("phase", default=""): vol.In(["", "l1", "l2", "l3"])})],
            vol.Length(max=12),
        ),
    }
)


def _apparaat_in_een_groep(groepen: list) -> list:
    """Een apparaat meet voor hooguit één groep (v0.165.0): anders telt het twee keer."""
    gezien: set[str] = set()
    for groep in groepen:
        for rij in groep.get("devices") or []:
            if rij["device"] in gezien:
                raise vol.Invalid("een apparaat hoort bij hooguit één groep")
            gezien.add(rij["device"])
    return groepen

# Een airco (v0.119.0). Het typeplaatje is van de installateur; de rest van de
# bewoner (`_AIRCO_VOORKEUREN`). De temperatuur binnen wat Home Assistant een
# thermostaat standaard laat kiezen (7 tot 35 graden); de airco zelf kan
# strenger zijn, en dan geldt die.
_AIRCO = _schema(
    {
        # Wat hij trekt als hij draait, van het typeplaatje, voor wie geen
        # vermogenssensor heeft. Met een sensor wint de meting.
        vol.Optional("power_w", default=None): _LEEG_OF(int, 0, 20000),
        vol.Optional("target_c", default=None): _LEEG_OF(float, 7, 35),
        # Waarop hij aan mag (v0.119.1): "zon", "goedkoop" of "beide". De
        # eigenaar op 14-10-2026: "goedkoop uur mag de bewoner zelf kiezen dus 3
        # opties of op zon of goedkope uren of beide." Standaard zon.
        vol.Optional("run_on", default="zon"): vol.In(["zon", "goedkoop", "beide"]),
        vol.Optional("paused", default=False): bool,
    }
)
_AIRCO_VOORKEUREN = vol.Schema(
    {
        vol.Optional("target_c"): _LEEG_OF(float, 7, 35),
        vol.Optional("run_on"): vol.In(["zon", "goedkoop", "beide"]),
        vol.Optional("paused"): bool,
    }
)

# Een boiler aan op zonoverschot vanaf een eigen drempel (v0.271.0, `boiler_zon` in planner.py). Alles leeg is
# zoals het was: aan als de zon het hele element draagt. Nul of negatief weigert hij; leeg mag.
_BOILER = _schema(
    {
        vol.Optional("sun_from_w", default=None): _LEEG_OF(int, 1, 20000),
        vol.Optional("sun_hysteresis_w", default=None): _LEEG_OF(int, 0, 20000),
        vol.Optional("sun_overrun_min", default=None): _LEEG_OF(int, 0, 240),
        # Eén keer per week helemaal heet, tegen legionella (v0.276.0); leeg is aan.
        vol.Optional("legionella", default=None): vol.Any(None, bool),
        # Van het net alleen onder deze prijs per kWh, de gasprijs toen, en het rendement van de ketel (v0.277.0).
        vol.Optional("grid_below", default=None): _LEEG_OF(float, 0.001, 5),
        vol.Optional("grid_below_gas", default=None): _LEEG_OF(float, 0, 100),
        vol.Optional("gas_efficiency", default=None): _LEEG_OF(float, 1, 110),
    }
)
_BOILER_VOORKEUREN = vol.Schema(
    {
        vol.Optional("sun_from_w"): _LEEG_OF(int, 1, 20000),
        vol.Optional("sun_hysteresis_w"): _LEEG_OF(int, 0, 20000),
        vol.Optional("sun_overrun_min"): _LEEG_OF(int, 0, 240),
        vol.Optional("legionella"): bool,
        vol.Optional("grid_below"): _LEEG_OF(float, 0.001, 5),
        vol.Optional("grid_below_gas"): _LEEG_OF(float, 0, 100),
        vol.Optional("gas_efficiency"): _LEEG_OF(float, 1, 110),
    }
)

_BATTERY = _schema(
    {
        # Alleen nodig waar geen sensor voor is ingevuld.
        vol.Optional("capacity_kwh", default=None): _LEEG_OF(float, 0.1, 1000),
        vol.Optional("max_charge_w", default=None): _LEEG_OF(int, 0, 100000),
        vol.Optional("max_discharge_w", default=None): _LEEG_OF(int, 0, 100000),
        # Het rendement heen en terug in procent, voor wie geen kWh-meter op de
        # batterij heeft. Met zo'n meter meet de coach het zelf en wint de meting.
        vol.Optional("rte_percent", default=None): _LEEG_OF(float, 30, 100),
        # De vermogenssensor van dit apparaat is positief bij laden, tenzij dit
        # aanstaat.
        vol.Optional("power_invert", default=False): bool,
        # Hetzelfde voor het getal waarmee hij gestuurd wordt, als daar geen
        # aparte richting naast staat.
        vol.Optional("setpoint_invert", default=False): bool,
        # Op welke fase hij hangt, voor de zekeringbewaking. Leeg is "weet ik
        # niet", en dan telt de zwaarste fase.
        vol.Optional("phase", default=""): vol.In(["", "l1", "l2", "l3"]),
        # De reserve voor noodstroom.
        vol.Optional("reserve_enabled", default=False): bool,
        vol.Optional("reserve_percent", default=20): vol.All(vol.Coerce(int), vol.Range(0, 100)),
        # Ontladen naar het net op dure uren.
        vol.Optional("trade", default=False): bool,
        # Handelen in twee (v0.141.0): laden van het net mag (standaard aan), en per
        # richting een grens in de all-in prijs in euro per kWh; leeg is "de coach bepaalt".
        vol.Optional("grid_charge", default=True): bool,
        vol.Optional("grid_charge_below", default=None): _LEEG_OF(float, -1, 2),
        # Hoeveel bijladen van het net minstens oplevert, in euro (v0.160.0); leeg is € 0,05.
        vol.Optional("grid_charge_min_gain", default=None): _LEEG_OF(float, 0, 5),
        vol.Optional("trade_above", default=None): _LEEG_OF(float, -1, 2),
        # De afschrijving (v0.146.0): wat een kWh uit de batterij aan slijtage kost, in
        # euro, of de aanschafprijs en het aantal laadcycli waar de coach dat uit rekent.
        vol.Optional("wear_per_kwh", default=None): _LEEG_OF(float, 0, 1),
        vol.Optional("wear_price", default=None): _LEEG_OF(float, 0, 100000),
        vol.Optional("wear_cycles", default=None): _LEEG_OF(float, 1, 100000),
        # Een keer per week helemaal vol, voor het balanceren van de cellen.
        vol.Optional("weekly_full", default=False): bool,
        vol.Optional("weekly_full_day", default=6): vol.All(vol.Coerce(int), vol.Range(0, 6)),
        # Vakantiestand: de coach houdt de batterij onder deze accustand, zodat
        # de cellen in een zomer met veel zon en weinig verbruik niet dagenlang
        # vol staan. De bewoner van de eerste woning op 22-09-2026.
        vol.Optional("holiday", default=False): bool,
        vol.Optional("holiday_max_percent", default=50): vol.All(vol.Coerce(int), vol.Range(10, 90)),
        # Vakantiestand: de coach houdt de batterij onder deze accustand, zodat
        # de cellen in een zomer met veel zon en weinig verbruik niet dagenlang
        # vol staan. De bewoner van de eerste woning op 22-09-2026.
        vol.Optional("holiday", default=False): bool,
        vol.Optional("holiday_max_percent", default=50): vol.All(vol.Coerce(int), vol.Range(10, 90)),
        # Boven welke accustand de batterij de auto mag helpen als de paal
        # laadt (v0.90.0); leeg is nooit. De nachtstrategie gaat voor.
        vol.Optional("car_above", default=None): _LEEG_OF(float, 0, 100),
        # De boiler mag de accu gebruiken boven deze accustand (v0.278.0); leeg is niet.
        vol.Optional("boiler_above", default=None): _LEEG_OF(float, 0, 100),
        # Boven welke temperatuur de coach de ventilator bij de batterij aanzet
        # (v0.108.0), met de plug in `entities.fan`; leeg is nooit.
        vol.Optional("fan_above_c", default=None): _LEEG_OF(float, 0, 100),
        # Welke keuze van de modus-entiteit "de coach stuurt" betekent, en welke
        # er terugkomt als de coach stopt.
        vol.Optional("control_mode", default=""): str,
        vol.Optional("idle_mode", default=""): str,
        # De batterij doet zelf nul op de meter, met een eigen meter in de
        # meterkast (v0.97.0); de coach neemt het alleen over voor de uitzonderingen.
        # Standaard aan sinds v0.101.10. De eigenaar op 29-09-2026: "de coach moet
        # niet meer de batterij sturen, dat vinkje moet gewoon standaard aan staan."
        vol.Optional("self_zero", default=True): bool,
    }
)


# De herinnering om de auto aan te sluiten (v0.212.0): uit, vast (een tijd en een drempel) of slim (wat de
# auto op die weekdag meestal verbruikt, plus een reserve). Standaard uit, om 21:00, onder 50%, 10% reserve.
_HERINNERING = _schema(
    {
        vol.Optional("mode", default="uit"): vol.In(["uit", "vast", "slim"]),
        vol.Optional("time", default="21:00"): vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$"),
        vol.Optional("below_percent", default=50): vol.All(vol.Coerce(int), vol.Range(1, 100)),
        vol.Optional("reserve_percent", default=10): vol.All(vol.Coerce(int), vol.Range(0, 100)),
    }
)
_DEVICE = _schema(
    {
        vol.Required("id"): str,
        vol.Required("type"): vol.In(DEVICE_TYPES),
        vol.Optional("name", default=""): str,
        # The power sensor. Every device has one, whatever it is -- it is what
        # puts the device on the energy flow at all.
        vol.Optional("entity", default=""): _ENTITY,
        # An energy counter for this device, in kWh. Optional: without one the
        # history is worked out from the average power, which is close enough
        # for a report but not a meter reading.
        vol.Optional("energy_entity", default=""): _ENTITY,
        # Types that have brands (chargers, dishwashers), "" until one is
        # picked. Which brands belong to which type is the panel's business.
        vol.Optional("brand", default=""): vol.In([*ALL_BRANDS, ""]),
        # Whether the coach may steer this device once steering exists. Plenty
        # of appliances sit on a smart plug that can only measure, so this is a
        # choice per device rather than a property of the type.
        vol.Optional("controllable", default=False): bool,
        # Whatever else the brand offers, keyed by the panel's own field names.
        # Free-form on purpose: adding a brand should not need a schema change
        # here as well as in the panel.
        vol.Optional("entities", default=dict): {vol.Match(r"^[a-z0-9_]+$"): _ENTITY},
        # The Home Assistant device this thing is, when its brand is steered
        # through a service that wants a device rather than an entity -- Easee's
        # action_command is one.
        vol.Optional("device_id", default=""): str,
        # What to send for start, stop, pause and resume. The words differ per
        # brand and even per firmware, so they are typed in rather than baked in.
        vol.Optional("actions", default=dict): {vol.Match(r"^[a-z0-9_]+$"): str},
        # The cars that charge here, for the device types that have them.
        vol.Optional("cars", default=list): vol.All([_CAR], vol.Length(max=8)),
        # De programmatabel van een apparaat met een programma (vaatwasser):
        # leeg is de opgave van de fabrikant, anders wat de klant invulde.
        vol.Optional("programs", default=list): vol.All([_PROGRAM], vol.Length(max=20)),
        # Welk programma erop staat, voor een apparaat zonder sensor die dat
        # zegt (merk "overig", op een meetstekker). De bewoner kiest het op de
        # kaart; de coach kiest nooit zelf een programma.
        vol.Optional("program", default=""): vol.Match(r"^[a-z0-9_]*$"),
        # Of een vaatwasser eerst vrijgegeven moet worden (v0.102.0). Uit: klep
        # dicht is vrijgegeven en de coach start hem zelf. Zonder waarde aan,
        # zoals het tot v0.102.0 altijd was.
        vol.Optional("release_required", default=True): bool,
        # Of een programma uit de thuisbatterij mag komen (v0.281.0, `_accu_uren`). Standaard aan.
        vol.Optional("battery_source", default=True): bool,
        # Een Alfen mag van de coach tussen een en drie fasen wisselen (v0.104.0),
        # met de keuzelijst `phases` bij de entiteiten. Standaard uit. De eigenaar
        # op 30-09-2026: "Easee houden we zo en alfen passen we aan."
        vol.Optional("phase_switching", default=False): bool,
        # Zonder accustand, in de goedkope uren (v0.185.0): van het net alleen in het goedkoopste
        # blok van het etmaal, en nooit om de accustand vragen. Standaard uit. Zie `_goedkoop_blok`
        # in planner.py.
        vol.Optional("goedkoop_blok", default=False): bool,
        # In welke eigen ruimte het apparaat staat (v0.105.0), het id uit `rooms`,
        # of "" voor geen. Alleen voor de indeling van de lijst Apparaten.
        vol.Optional("room", default=""): vol.All(str, vol.Length(max=40)),
        # Welke soort druk op de vrijgaveknop telt ("single", "double", ...);
        # leeg is elke druk.
        vol.Optional("release_press", default=""): vol.All(str, vol.Length(max=64)),
        # En op de nu-startknop (v0.204.0): vrijgegeven én nu starten.
        vol.Optional("release_now_press", default=""): vol.All(str, vol.Length(max=64)),
        # Wat de bewoner over zijn thuisbatterij invult. Alles mag leeg: wat
        # een sensor zegt gaat voor, en wat niemand zegt weet de coach niet.
        vol.Optional("battery", default=dict): _BATTERY,
        # En over een airco (v0.119.0).
        vol.Optional("airco", default=dict): _AIRCO,
        # En over een boiler (v0.271.0): de zondrempel.
        vol.Optional("boiler", default=dict): _BOILER,
        # Wat er aan een smart plug hangt (v0.120.0), uit `STEKKER_APPARATEN`,
        # of "" zolang er niets gekozen is.
        vol.Optional("appliance", default=""): vol.In([*STEKKER_APPARATEN, ""]),
        # Of de coach een smart plug aan houdt (v0.120.0), met de schakelaar in
        # `entities.switch`. Zie `_async_altijd_aan` in coach.py.
        vol.Optional("always_on", default=False): bool,
        # De groep waar dit apparaat aan hangt (`installation.circuits`), of ""
        # voor de hoofdaansluiting.
        vol.Optional("circuit", default=""): str,
        # Op welke fase het apparaat hangt (v0.169.0): "l1", "l2", "l3", "drie" voor drie fasen, of ""
        # voor "weet ik niet". De bewoner kiest het zelf; de coach vult niets in. Zie `apparaat_fase`.
        vol.Optional("phase", default=""): vol.In(["", "l1", "l2", "l3", "drie"]),
        # Hoe een laadpaal laadt zolang er geen planning aanstaat (v0.87.0):
        # "zon", "continu" of "goedkoopst". Zonder waarde "goedkoopst", want zo
        # deed hij het tot v0.87.0 en een klant hoort daar niets van te merken;
        # het paneel geeft een nieuwe paal "zon" mee. Zie `Charger.modus`.
        vol.Optional("charge_mode", default="goedkoopst"): vol.In(["zon", "continu", "goedkoopst"]),
        # Het vaste vermogen van de modus continu, in ampère.
        vol.Optional("continuous_amps", default=6): vol.All(vol.Coerce(int), vol.Range(6, 32)),
        # Vanaf welk deel van het kleinste laadvermogen de modus zon begint, in
        # procent (v0.103.0, naar het voorbeeld van evcc). Standaard 90, zoals
        # het tot dan vast stond (`SURPLUS_SLACK`). Zie `Charger.zon_start`.
        vol.Optional("solar_start_percent", default=90): vol.All(vol.Coerce(int), vol.Range(10, 100)),
        # De herinnering om de auto aan te sluiten (v0.212.0); zie `herinnering_instelling` in planner.py.
        vol.Optional("reminder", default=dict): _HERINNERING,
    }
)

# A time of day, or "" for "the customer does not care about this one" -- which
# is not the same as a schedule that is switched off.
_TIME = vol.Any("", vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$"))

_WINDOW = {
    vol.Optional("not_before", default=""): _TIME,
    vol.Optional("start_by", default=""): _TIME,
    vol.Optional("done_by", default=""): _TIME,
    # Tot hoeveel procent de auto op die klaar-tijd geladen moet zijn, of leeg
    # voor de algemene limiet (v0.96.0). Alleen een laadpaal leest het.
    vol.Optional("target", default=None): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(10, 100))),
    # Meer klaar-tijden op een dag, alleen bij een boiler (v0.269.0): warm om 07:00 én om 18:00.
    vol.Optional("also_done_by"): vol.All([_TIME], vol.Length(max=3)),
    # Tot wanneer een programma mag uitlopen na de klaar-tijd, of leeg (v0.281.0, `DayWindow.overrun`).
    vol.Optional("may_overrun"): _TIME,
}

# One weekday of a per-day schedule. 0 is Monday, the way a week is written
# down here.
_PLAN_DAY = _schema(
    {
        vol.Required("day"): vol.All(vol.Coerce(int), vol.Range(0, 6)),
        vol.Optional("enabled", default=True): bool,
        **_WINDOW,
    }
)

_STRATEGY = _schema(
    {
        vol.Optional("level"): vol.In(LEVELS),
        vol.Optional("night_strategy"): bool,
        vol.Optional("plan_priority"): vol.All([str], vol.Length(max=24)),
        # De marge onder de hoofdzekering (v0.192.0). Wat onder de ondergrens zit, trekt de coach
        # zelf op (`hoofd_marge`), want die hangt af van de zekering en de lastbewaker.
        vol.Optional("fuse_margin_amps"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(0, 100))),
        vol.Optional("solar_priority"): vol.All(
            [_schema({
                vol.Required("device"): str,
                vol.Optional("limit", default=None): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(0, 100))),
            })],
            vol.Length(max=24),
        ),
        # `load_alert` stond hier tot v0.52.0; zie `_NOTIFICATIONS`. Een oud
        # paneel dat hem nog meestuurt raakt hem hier kwijt, en dat is goed.
        #
        # `schedules` ook, sinds v0.114.0. Strategie stuurde de hele lijst mee,
        # en wie Strategie opsloeg met een oude kopie zette een schema terug dat
        # iemand net op een kaart had gewijzigd. Schema's gaan alleen nog via
        # `device/schedule`; wat hier niet staat valt weg, en de opslag voegt
        # samen, dus de bewaarde schema's blijven staan.
    }
)

# Een persoon die meldingen krijgt: een telefoon met een naam, eventueel
# gekoppeld aan een gebruiker van Home Assistant, en een schakelaar per soort.
_KINDS = _schema({vol.Optional(soort): bool for soort in SOORTEN})
_PERSON = _schema(
    {
        vol.Optional("id", default=""): str,
        vol.Required("name"): str,
        vol.Required("target"): vol.Match(r"^[a-z0-9_]+$"),
        vol.Optional("user_id", default=""): str,
        vol.Optional("kinds", default=dict): _KINDS,
    }
)

_NOTIFICATIONS = _schema(
    {
        vol.Optional("people"): vol.All([_PERSON], vol.Length(max=20)),
        vol.Optional("usage_alert"): _schema(
            {
                vol.Optional("enabled"): bool,
                vol.Optional("water_flow_minutes"): vol.All(vol.Coerce(int), vol.Range(5, 1440)),
                vol.Optional("factor"): vol.All(vol.Coerce(float), vol.Range(1.5, 20)),
                vol.Optional("min_days"): vol.All(vol.Coerce(int), vol.Range(2, 30)),
            }
        ),
        vol.Optional("load_alert"): _schema(
            {
                vol.Optional("enabled"): bool,
                vol.Optional("threshold_percent"): vol.All(
                    vol.Coerce(float), vol.Range(1, 200)
                ),
                vol.Optional("min_interval_minutes"): vol.All(
                    vol.Coerce(int), vol.Range(1, 1440)
                ),
                vol.Optional("min_duration_seconds"): vol.All(
                    vol.Coerce(int), vol.Range(0, 3600)
                ),
            }
        ),
        vol.Optional("temp_alert"): _schema(
            {
                vol.Optional("enabled"): bool,
                vol.Optional("max_c"): vol.Any(
                    None, vol.All(vol.Coerce(float), vol.Range(0, 100))
                ),
            }
        ),
        # Een apparaat dat altijd aan moet staan (v0.120.0).
        vol.Optional("always_on_alert"): _schema({vol.Optional("enabled"): bool}),
    }
)

# Waar de kleuren op het overzicht omslaan.
_THRESHOLDS = _schema(
    {
        vol.Optional("self_use"): _schema(
            {
                vol.Optional("low"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
                vol.Optional("high"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
            }
        ),
        vol.Optional("price"): _schema(
            {
                vol.Optional("low"): vol.All(vol.Coerce(float), vol.Range(0, 10)),
                vol.Optional("high"): vol.All(vol.Coerce(float), vol.Range(0, 10)),
                # De kleuren naar de bekende prijzen (v0.133.1).
                vol.Optional("relative"): bool,
            }
        ),
    }
)

_SETTINGS = _schema(
    {
        vol.Optional("navigation"): _schema({vol.Optional("home_path"): str}),
        vol.Optional("sources"): _schema(
            {
                vol.Optional("solar"): _ENTITY,
                vol.Optional("solar_extra"): vol.All([_ENTITY], vol.Length(max=8)),
                # Zijn er zonnepanelen (v0.231.0): "ja", "nee" of "later".
                vol.Optional("solar_panels"): vol.In(["ja", "nee", "later"]),
                vol.Optional("grid_mode"): vol.In([GRID_MODE_SPLIT, GRID_MODE_SIGNED]),
                vol.Optional("grid_import"): _ENTITY,
                vol.Optional("grid_export"): _ENTITY,
                vol.Optional("grid_signed"): _ENTITY,
                vol.Optional("grid_signed_invert"): bool,
                vol.Optional("phases_enabled"): bool,
                vol.Optional("phases_on_overview"): bool,
                vol.Optional("phases"): _schema(
                    {vol.Optional(phase): _PHASE for phase in ("l1", "l2", "l3")}
                ),
                vol.Optional("solar_forecast"): _schema(
                    {
                        vol.Optional("remaining_today"): _ENTITY,
                        vol.Optional("tomorrow"): _ENTITY,
                        vol.Optional("peak_today"): _ENTITY,
                        vol.Optional("this_hour"): _ENTITY,
                        vol.Optional("next_hour"): _ENTITY,
                    }
                ),
                vol.Optional("meters"): _schema(
                    {
                        vol.Optional("solar_total"): _ENTITY,
                vol.Optional("solar_total_extra"): vol.All([_ENTITY], vol.Length(max=8)),
                        vol.Optional("import_low"): _ENTITY,
                        vol.Optional("import_high"): _ENTITY,
                        vol.Optional("export_low"): _ENTITY,
                        vol.Optional("export_high"): _ENTITY,
                        vol.Optional("gas_enabled"): bool,
                        vol.Optional("gas"): _ENTITY,
                        vol.Optional("water_enabled"): bool,
                        vol.Optional("water"): _ENTITY,
                        vol.Optional("water_flow"): _ENTITY,
                    }
                ),
            }
        ),
        vol.Optional("strategy"): _STRATEGY,
        vol.Optional("installation"): _schema(
            {
                vol.Optional("home_name"): str,
                vol.Optional("language"): vol.In(["auto", "nl", "en"]),
                # Of de bewoner Terugverdiend ziet (v0.148.0).
                vol.Optional("payback_resident"): bool,
                vol.Optional("phases"): vol.In([1, 3]),
                vol.Optional("fuse_amps"): vol.All(vol.Coerce(float), vol.Range(1, 1000)),
                vol.Optional("max_grid_watts"): vol.All(vol.Coerce(float), vol.Range(0, 1_000_000)),
                vol.Optional("max_grid_auto"): bool,
                vol.Optional("load_balancer"): bool,
                vol.Optional("balancer_entity"): str,
                vol.Optional("circuits"): vol.All([_CIRCUIT], vol.Length(max=12), _apparaat_in_een_groep),
            }
        ),
        vol.Optional("contract"): _schema(
            {
                vol.Optional("type"): vol.In([CONTRACT_FIXED, CONTRACT_VARIABLE, CONTRACT_DYNAMIC]),
                vol.Optional("netting"): bool,
                # Het land en het Portugese contract (v0.137.0); zie tarifas.py.
                vol.Optional("country"): vol.In(["NL", "PT"]),
                vol.Optional("pt"): _schema(
                    {
                        vol.Optional("tarifa"): vol.In(["simples", "bi", "tri"]),
                        vol.Optional("ciclo"): vol.In(["diario", "semanal"]),
                        vol.Optional("fornecedor"): vol.All(str, vol.Length(max=60)),
                        vol.Optional("energia"): _schema({vol.Optional(k): _EURO for k in ("simples", "vazio", "fora_vazio", "cheias", "ponta")}),
                        vol.Optional("iec"): _EURO,
                        vol.Optional("iva"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
                        vol.Optional("kva"): vol.All(vol.Coerce(float), vol.Range(0, 1000)),
                        vol.Optional("potencia_dia"): _EURO,
                        vol.Optional("servicos_mes"): _EURO,
                        vol.Optional("excedente"): _schema({
                            vol.Optional("modo"): vol.In(["onbekend", "nenhum", "fixo", "omie"]),
                            vol.Optional("preco"): _EURO,
                            vol.Optional("fator"): vol.All(vol.Coerce(float), vol.Range(0, 200)),
                            vol.Optional("omie_entity"): _ENTITY,
                        }),
                    }
                ),
                # Het begin van de afrekenperiode, voor salderen (v0.134.0).
                vol.Optional("billing_start"): _DATUM,
                # De leverancier uit de catalogus en de bevestiging (v0.129.0).
                vol.Optional("supplier"): vol.All(str, vol.Length(max=60)),
                vol.Optional("start"): _DATUM,
                vol.Optional("end"): _DATUM,
                vol.Optional("reminder_days"): vol.All(vol.Coerce(int), vol.Range(0, 365)),
                vol.Optional("confirmed"): _schema(
                    {
                        vol.Optional("at"): vol.All(str, vol.Length(max=40)),
                        vol.Optional("by"): vol.All(str, vol.Length(max=120)),
                        vol.Optional("values"): vol.All(str, vol.Length(max=80)),
                    }
                ),
                vol.Optional("gas_price"): _EURO,
                vol.Optional("water_price"): _EURO,
                vol.Optional("periods"): vol.All([_PERIOD], vol.Length(max=24)),
                vol.Optional("gas"): _schema(
                    {
                        vol.Optional("type"): vol.In([CONTRACT_FIXED, CONTRACT_VARIABLE, CONTRACT_DYNAMIC]),
                        vol.Optional("supplier"): vol.All(str, vol.Length(max=60)),
                        vol.Optional("price"): _EURO,
                        vol.Optional("entity"): _ENTITY,
                        vol.Optional("start"): _DATUM,
                        vol.Optional("end"): _DATUM,
                        vol.Optional("reminder_days"): vol.All(vol.Coerce(int), vol.Range(0, 365)),
                        vol.Optional("periods"): vol.All([_VOLUME_PERIOD], vol.Length(max=24)),
                        # Een prijs vanaf een datum (v0.272.0).
                        vol.Optional("prices_from"): vol.All([_VANAF_GAS], vol.Length(max=12)),
                    }
                ),
                vol.Optional("water"): _schema(
                    {
                        # Het waterbedrijf, vrij in te vullen (v0.129.0).
                        vol.Optional("supplier"): vol.All(str, vol.Length(max=60)),
                        vol.Optional("price"): _EURO,
                        vol.Optional("periods"): vol.All([_VOLUME_PERIOD], vol.Length(max=24)),
                    }
                ),
                vol.Optional("fixed"): _schema(
                    {
                        vol.Optional("all_in_price"): _EURO,
                        vol.Optional("feed_in_tariff"): _EURO,
                        vol.Optional("feed_in_costs"): _EURO,
                        # Vanaf 1 januari 2027, als het contract dan iets anders
                        # zegt; None is hetzelfde als erboven (v0.134.0).
                        vol.Optional("feed_in_tariff_after"): vol.Any(None, _EURO),
                        vol.Optional("feed_in_costs_after"): vol.Any(None, _EURO),
                        # De vorm van de terugleverkosten en de schalen (v0.135.0).
                        vol.Optional("feed_in_costs_mode"): vol.In(["kwh", "overschot", "schalen", "geen"]),
                        vol.Optional("feed_in_scales"): [_SCHAAL],
                        vol.Optional("feed_in_scales_until"): _DATUM,
                        # Een prijs vanaf een datum (v0.272.0).
                        vol.Optional("prices_from"): vol.All([_VANAF_VAST], vol.Length(max=12)),
                    }
                ),
                vol.Optional("dynamic"): _schema(
                    {
                        vol.Optional("source"): vol.In([DYNAMIC_ALL_IN, DYNAMIC_MARKET]),
                        vol.Optional("interval"): vol.In(
                            [PRICE_INTERVAL_HOUR, PRICE_INTERVAL_QUARTER]
                        ),
                        vol.Optional("all_in_entity"): _ENTITY,
                        vol.Optional("market_entity"): _ENTITY,
                        vol.Optional("fallback_entity"): _ENTITY,
                        vol.Optional("fallback_source"): vol.In([DYNAMIC_ALL_IN, DYNAMIC_MARKET]),
                        vol.Optional("energy_tax"): _EURO,
                        vol.Optional("supplier_markup"): _EURO,
                        vol.Optional("vat_percent"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
                        vol.Optional("feed_in_costs"): _EURO,
                        vol.Optional("feed_in_costs_mode"): vol.In(["kwh", "overschot", "schalen", "geen"]),
                        vol.Optional("feed_in_scales"): [_SCHAAL],
                        vol.Optional("feed_in_scales_until"): _DATUM,
                        vol.Optional("feed_in_bonus"): vol.All(vol.Coerce(float), vol.Range(-1, 1)),
                        vol.Optional("feed_in_bonus_percent"): vol.All(vol.Coerce(float), vol.Range(0, 100)),
                        vol.Optional("bonus_daytime"): bool,
                        # De vergoeding alleen overdag (v0.306.0, `prijsopbouw.vergoeding`).
                        vol.Optional("fee_daytime"): bool,
                        # Het minimum van de helft en de maandbodem (v0.308.0).
                        vol.Optional("feed_in_half"): bool,
                        vol.Optional("feed_in_month_floor"): bool,
                        vol.Optional("bonus_base"): vol.In(
                            [BONUS_OVER_MARKT, BONUS_OVER_MARKT_EN_VERGOEDING]
                        ),
                        vol.Optional("feed_in_vat"): bool,
                        vol.Optional("netting_full"): bool,
                        vol.Optional("feed_in_mode"): vol.In([FEED_IN_MARKET, FEED_IN_FIXED]),
                        vol.Optional("feed_in_fixed"): _EURO,
                        # De energiebelasting en de opslag vanaf een datum (v0.272.0).
                        vol.Optional("prices_from"): vol.All([_VANAF_DYNAMISCH], vol.Length(max=12)),
                    }
                ),
            }
        ),
        vol.Optional("devices"): [_DEVICE],
        # De eigen ruimtes van de lijst Apparaten (v0.105.0). De eigenaar op
        # 01-10-2026: "eigen ruimtes in de coach. Alleen in lijst apparaten."
        vol.Optional("rooms"): vol.All(
            [_schema({vol.Required("id"): vol.All(str, vol.Length(min=1, max=40)),
                      vol.Required("name"): vol.All(str, vol.Length(max=40))})],
            vol.Length(max=50),
        ),
        vol.Optional("ready_devices"): [str],
        vol.Optional("ready_now"): [str],
        vol.Optional("active_cars"): [
            _schema({vol.Required("device"): str, vol.Required("car"): str})
        ],
        vol.Optional("thresholds"): _THRESHOLDS,
        vol.Optional("reminders"): _schema(
            {
                vol.Optional("meter_date"): _DATUM,
                vol.Optional("meter_repeat"): vol.In(["once", "month", "quarter", "year"]),
            }
        ),
    }
)


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/settings/get"})
@websocket_api.async_response
async def async_get_settings(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Send the current settings to the panel.

    Tot v0.114.0 zag een gewone bewoner van de personen alleen zichzelf (de
    eigenaar op 06-09-2026). Sinds 12-10-2026 beheert de bewoner de personen
    zelf en ziet hij iedereen: "Ja dat mag de bewoner." Zie
    `async_set_household`.
    """
    settings = await async_get_store(hass).async_load()
    connection.send_result(msg["id"], settings)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/notifications/set",
        vol.Required("notifications"): _NOTIFICATIONS,
    }
)
@websocket_api.async_response
async def async_set_notifications(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wie welke melding krijgt, en de zekeringmelding: alleen de admin.

    De personen komen als hele lijst; een persoon zonder id is nieuw en krijgt
    er hier een. De schakelaars van een persoon zet die persoon zelf, via
    `notifications/mine`.
    """
    wijziging = dict(msg["notifications"])
    if "people" in wijziging:
        mensen = []
        for row in wijziging["people"]:
            persoon = nieuwe_persoon(row["name"], row["target"], row.get("user_id", ""), row.get("kinds"))
            if row.get("id"):
                persoon["id"] = row["id"]
            mensen.append(persoon)
        wijziging["people"] = mensen
    settings = await async_get_store(hass).async_save({"notifications": wijziging})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/notifications/household",
        vol.Required("notifications"): _NOTIFICATIONS,
    }
)
@websocket_api.async_response
async def async_set_household(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De personen en de drempels van Meldingen, voor iedereen (v0.114.0).

    De eigenaar op 12-10-2026: de bewoner voegt personen toe en haalt ze weg,
    en stelt de drempels van Zware belasting, Lekkage en de temperatuur van de
    batterij zelf in. Alleen de koppeling aan een gebruiker van Home Assistant
    blijft van de admin (`notifications/set`): die lijst mag alleen een admin
    opvragen. Een `user_id` die hier toch meekomt telt niet.
    """
    wijziging = dict(msg["notifications"])
    if "people" in wijziging:
        settings = await async_get_store(hass).async_load()
        wijziging["people"] = huishouden_bijwerken(settings, wijziging["people"])
    settings = await async_get_store(hass).async_save({"notifications": wijziging})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/notifications/mine",
        vol.Required("kinds"): _KINDS,
    }
)
@websocket_api.async_response
async def async_set_my_notifications(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De eigen schakelaars, voor wie ook geen admin is.

    Alleen de persoon die aan deze gebruiker gekoppeld is verandert; naam,
    telefoon en koppeling blijven van de admin. Is er geen persoon voor deze
    gebruiker, dan is er niets om te zetten en zegt het antwoord dat.
    """
    settings = await async_get_store(hass).async_load()
    user = getattr(connection, "user", None)
    user_id = str(getattr(user, "id", "") or "")
    mensen = zet_eigen_soorten(settings, user_id, msg["kinds"])
    if mensen is None:
        connection.send_error(
            msg["id"], "not_found",
            t("Er is nog geen persoon aan jouw account gekoppeld. Vraag de beheerder om je toe te voegen bij Meldingen."),
        )
        return
    settings = await async_get_store(hass).async_save({"notifications": {"people": mensen}})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/settings/set",
        vol.Required("settings"): _SETTINGS,
    }
)
@websocket_api.async_response
async def async_set_settings(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Merge the given changes into the settings and persist them."""
    store = async_get_store(hass)
    oud = (await store.async_load()).get("devices") if "devices" in msg["settings"] else None
    settings = await store.async_save(msg["settings"])
    if oud is not None:
        # "Mag sturen" uit of aan: één regel in de geschiedenis, met wie het deed (v0.264.0).
        from .coach import async_get_coach
        gebruiker = getattr(connection, "user", None)
        try:
            await async_get_coach(hass).async_mag_sturen(
                oud, settings.get("devices"), getattr(gebruiker, "name", None) or None)
        except Exception:  # noqa: BLE001 - een regel in de geschiedenis mag het opslaan niet kosten
            _LOGGER.exception("kon mag sturen niet in de geschiedenis zetten")
    # Other open panels -- a tablet on the wall, a second phone -- pick the new
    # values up from this rather than having to be reloaded by hand.
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/ready",
        vol.Required("device_id"): str,
        vol.Required("ready"): bool,
        # "Ingeruimd en nu starten" in plaats van het goedkoopste moment.
        vol.Optional("now"): bool,
    }
)
@websocket_api.async_response
async def async_set_device_ready(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Release a device for steering, or take that release back.

    Deliberately not admin-only, unlike everything else that writes here. This
    is the customer saying "the dishwasher is loaded and shut" -- the one person
    who can know that is whoever is standing in the kitchen, and they are not
    the installer.

    The new list is worked out here rather than sent by the panel, so a stale
    dashboard cannot undo somebody else's release by handing back the list it
    happened to be holding.
    """
    # Dezelfde som als de knoppen van de vaatwasserkaart (v0.110.0).
    from .entiteit import async_vrijgave

    settings = await async_vrijgave(
        hass, msg["device_id"], msg["ready"], (bool(msg.get("now")) if "now" in msg else None)
    )
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/program",
        vol.Required("device_id"): str,
        vol.Required("program"): vol.Match(r"^[a-z0-9_]*$"),
    }
)
@websocket_api.async_response
async def async_set_device_program(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Welk programma er op een apparaat zonder programmasensor staat.

    De eigenaar op 06-09-2026: "de coach mag nooit een programma selecteren, dat
    doet de klant altijd zelf." Dit is de klant die het zegt, vanaf de kaart,
    voor een vaatwasser op een meetstekker. Niet admin-only, om dezelfde reden
    als de vrijgave: wie de knop op de machine indrukte weet wat erop staat.

    Alleen dat ene veld van dat ene apparaat; de rest van de apparaatlijst
    blijft zoals hij op schijf staat.
    """
    store = async_get_store(hass)
    settings = await store.async_load()
    devices = []
    gevonden = False
    for device in settings.get("devices") or []:
        if isinstance(device, dict) and device.get("id") == msg["device_id"]:
            device = {**device, "program": msg["program"]}
            gevonden = True
        devices.append(device)
    if not gevonden:
        connection.send_error(msg["id"], "not_found", t("Dat apparaat bestaat niet."))
        return
    settings = await store.async_save({"devices": devices})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/measurements/clear",
        vol.Required("device_id"): str,
        # Eén programma, of alles van dit apparaat als hij ontbreekt.
        vol.Optional("program"): vol.Match(r"^[a-z0-9_]*$"),
    }
)
@websocket_api.async_response
async def async_clear_measurements(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De metingen van een apparaat wissen, zodat de coach weer met de tabel rekent.

    Voor als er een beurt met het verkeerde programma gemeten is: een meting
    wint van de tabel, dus een verkeerde meting blijft anders meetellen.

    Hetzelfde commando wist wat er van een boiler geleerd is (v0.71.0). Daar is
    geen tabel om op terug te vallen: hij begint gewoon opnieuw met aanzetten
    en kijken. Voor een boiler die vervangen is door een grotere, of een
    stekker die maanden iets anders mat.
    """
    store = async_get_store(hass)
    settings = await store.async_load()
    rows = [
        row for row in (settings.get("program_measured") or [])
        if not (
            isinstance(row, dict)
            and row.get("device") == msg["device_id"]
            and (msg.get("program") in (None, "") or row.get("key") == msg.get("program"))
        )
    ]
    geleerd = [
        row for row in (settings.get("boiler_learned") or [])
        if not (isinstance(row, dict) and row.get("device") == msg["device_id"])
    ]
    # En van een thuisbatterij het gemeten rendement, ook dat per vermogen
    # (v0.142.0). Wat hij verdiend heeft
    # blijft staan: dat is geen meting die verkeerd kan zijn gegaan maar een
    # kasboek.
    # En wat er van de kamer van een airco geleerd is (v0.207.0).
    kamers = [
        row for row in (settings.get("airco_learned") or [])
        if not (isinstance(row, dict) and row.get("device") == msg["device_id"])
    ]
    batterijen = [
        {**row, "rte": None, "rte_accu": None, "rte_steps": None, "rte_power": None}
        if isinstance(row, dict) and row.get("device") == msg["device_id"]
        else row
        for row in (settings.get("battery_state") or [])
    ]
    settings = await store.async_save(
        {"program_measured": rows, "boiler_learned": geleerd, "battery_state": batterijen, "airco_learned": kamers}
    )
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/strategy/set",
        vol.Required("strategy"): _STRATEGY,
    }
)
@websocket_api.async_response
async def async_set_strategy(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Save the strategy, admin or not.

    Everything else about this installation is the installer's: which sensor
    measures what, how heavy the connection is, what the contract costs. The
    strategy is not. When the dishwasher has to be finished, which appliance
    goes first and who gets a notification are decisions of whoever lives in the
    house, and they are usually not an administrator in Home Assistant.

    Only this one section is accepted here. Everything else still goes through
    the admin-only command.
    """
    settings = await async_get_store(hass).async_save({"strategy": msg["strategy"]})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/schedule",
        vol.Required("device_id"): str,
        # Alleen wat er verandert wordt meegestuurd; de rest blijft staan.
        vol.Optional("enabled"): bool,
        vol.Optional("priority"): vol.In(["low", "mid", "high"]),
        vol.Optional("per_day"): bool,
        # Alle drie de tijden tegelijk, want `_WINDOW` vult een ontbrekende tijd
        # aan met een lege string en dat wist hem: een half venster sturen zou
        # de twee andere weggooien.
        vol.Optional("window"): _schema(dict(_WINDOW)),
        vol.Optional("days"): vol.All([_PLAN_DAY], vol.Length(max=7)),
    }
)
@websocket_api.async_response
async def async_set_device_schedule(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Het schema van één apparaat, vanaf zijn eigen kaart in Overzicht.

    Sinds 27-08-2026 staan de schema's niet meer in Strategie. De schuif en de
    voorrang staan op de kaart zelf, en de knop Schema opent een pop-up met de
    tijden en het per-dag-werk. Alles wat over één apparaat gaat komt dus langs
    dit commando.

    Uit betekent dat de coach zelf bepaalt wanneer er gedraaid wordt en puur
    naar het gunstigste moment kijkt: `_days` in coach.py slaat een schema dat
    uit staat over, waarna in planner.py de hele klaar-tijdtak vervalt.

    Geen beheerderswerk, om dezelfde reden als de twee commando's hieronder: wie
    weet dat de vaatwasser vanavond klaar moet zijn, is degene die hem heeft
    ingeruimd.

    Eén apparaat en verder niets, en alleen de velden die meegestuurd zijn. De
    nieuwe lijst wordt hier uitgerekend en niet door het paneel meegestuurd, zodat
    een dashboard dat een uur openstaat niet ongemerkt terugdraait wat er
    ondertussen op een telefoon veranderd is.
    """
    store = async_get_store(hass)
    settings = await store.async_load()
    strategy = schema_bijwerken(
        settings.get("strategy"),
        msg["device_id"],
        enabled=msg.get("enabled"),
        priority=msg.get("priority"),
        per_day=msg.get("per_day"),
        window=msg.get("window"),
        days=msg.get("days"),
    )
    settings = await store.async_save({"strategy": strategy})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


# Wat de bewoner aan zijn batterij mag zetten (`VOORKEUREN_ACCU` in storage.py):
# dezelfde velden en grenzen als in `_BATTERY`, zonder standaardwaarden, want
# alleen wat meekomt verandert. Proef 150 in test_coach.py legt ze naast elkaar.
_BATTERY_VOORKEUREN = vol.Schema(
    {
        vol.Optional("reserve_enabled"): bool,
        vol.Optional("reserve_percent"): vol.All(vol.Coerce(int), vol.Range(0, 100)),
        vol.Optional("trade"): bool,
        vol.Optional("grid_charge"): bool,
        vol.Optional("grid_charge_below"): _LEEG_OF(float, -1, 2),
        vol.Optional("grid_charge_min_gain"): _LEEG_OF(float, 0, 5),
        vol.Optional("trade_above"): _LEEG_OF(float, -1, 2),
        vol.Optional("wear_per_kwh"): _LEEG_OF(float, 0, 1),
        vol.Optional("wear_price"): _LEEG_OF(float, 0, 100000),
        vol.Optional("wear_cycles"): _LEEG_OF(float, 1, 100000),
        vol.Optional("weekly_full"): bool,
        vol.Optional("weekly_full_day"): vol.All(vol.Coerce(int), vol.Range(0, 6)),
        vol.Optional("holiday"): bool,
        vol.Optional("holiday_max_percent"): vol.All(vol.Coerce(int), vol.Range(10, 90)),
        vol.Optional("car_above"): _LEEG_OF(float, 0, 100),
        vol.Optional("boiler_above"): _LEEG_OF(float, 0, 100),
        vol.Optional("fan_above_c"): _LEEG_OF(float, 0, 100),
    }
)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/preferences",
        # Alleen wat er veranderde; de rest van de herinnering blijft staan (`voorkeuren_bijwerken`).
        vol.Optional("reminder"): vol.Schema({
            vol.Optional("mode"): vol.In(["uit", "vast", "slim"]),
            vol.Optional("time"): vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$"),
            vol.Optional("below_percent"): vol.All(vol.Coerce(int), vol.Range(1, 100)),
            vol.Optional("reserve_percent"): vol.All(vol.Coerce(int), vol.Range(0, 100)),
        }),
        vol.Required("device_id"): str,
        vol.Optional("charge_mode"): vol.In(["zon", "continu", "goedkoopst"]),
        vol.Optional("continuous_amps"): vol.All(vol.Coerce(int), vol.Range(6, 32)),
        vol.Optional("solar_start_percent"): vol.All(vol.Coerce(int), vol.Range(10, 100)),
        vol.Optional("release_required"): bool,
        vol.Optional("battery_source"): bool,
        vol.Optional("battery"): _BATTERY_VOORKEUREN,
        vol.Optional("airco"): _AIRCO_VOORKEUREN,
        vol.Optional("boiler"): _BOILER_VOORKEUREN,
        vol.Optional("cars"): vol.All(
            [vol.Schema({
                vol.Required("id"): str,
                vol.Optional("target_percent"): vol.All(vol.Coerce(float), vol.Range(10, 100)),
                vol.Optional("wake_mode"): vol.In(["manual", "hourly"]),
            })],
            vol.Length(max=8),
        ),
    }
)
@websocket_api.async_response
async def async_set_device_preferences(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De voorkeuren van één apparaat, uit de pop-up Instellen (v0.114.0).

    Voor iedereen, zoals `device/schedule`: hoe de bewoner zijn paal, zijn auto
    of zijn batterij wil hebben, nooit een entiteit, een merk of een grens van
    de hardware. Welke velden bij welk type horen staat in `VOORKEUREN` in
    storage.py.
    """
    store = async_get_store(hass)
    settings = await store.async_load()
    wijziging = {k: v for k, v in msg.items() if k not in ("id", "type", "device_id")}
    try:
        devices = voorkeuren_bijwerken(settings.get("devices"), msg["device_id"], wijziging)
    except KeyError:
        connection.send_error(msg["id"], "not_found", t("Dit apparaat of deze auto bestaat niet meer."))
        return
    except ValueError as fout:
        connection.send_error(msg["id"], "invalid_format", str(fout))
        return
    settings = await store.async_save({"devices": devices})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/display/set",
        vol.Optional("thresholds"): _THRESHOLDS,
        vol.Optional("phases_on_overview"): bool,
        # De maand waarin het jaar in Historie begint (v0.132.0).
        vol.Optional("year_start_month"): vol.All(int, vol.Range(min=1, max=12)),
    }
)
@websocket_api.async_response
async def async_set_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Hoe het overzicht eruitziet, voor iedereen (v0.114.0).

    De kleurdrempels en de kaart met de fasen stonden in Instellingen, dat alleen
    de admin zag. Het zijn geen instellingen van de installatie maar van wie
    ernaar kijkt, en ze staan nu onder Voorkeuren.
    """
    wijziging: dict[str, Any] = {}
    if "thresholds" in msg:
        wijziging["thresholds"] = msg["thresholds"]
    if "phases_on_overview" in msg:
        wijziging["sources"] = {"phases_on_overview": msg["phases_on_overview"]}
    if "year_start_month" in msg:
        wijziging["history"] = {"year_start_month": msg["year_start_month"]}
    settings = await async_get_store(hass).async_save(wijziging)
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/car",
        vol.Required("device_id"): str,
        vol.Required("car"): str,
    }
)
@websocket_api.async_response
async def async_set_active_car(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Say which car is on this charging point now.

    Not admin-only, for the same reason releasing a dishwasher is not: the
    person plugging a car in is whoever is standing in the driveway.

    The new list is worked out here rather than sent by the panel, so a
    dashboard that has been open all afternoon cannot undo a change somebody
    made on their phone five minutes ago.
    """
    store = async_get_store(hass)
    settings = await store.async_load()

    cars = [
        entry
        for entry in (settings.get("active_cars") or [])
        if isinstance(entry, dict) and entry.get("device") != msg["device_id"]
    ]
    if msg["car"]:
        cars.append({"device": msg["device_id"], "car": msg["car"]})

    settings = await store.async_save({"active_cars": cars})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/device/soc",
        vol.Required("device_id"): str,
        vol.Required("car"): str,
        # None wist de opgave weer.
        vol.Required("percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(0, 100))),
    }
)
@websocket_api.async_response
async def async_set_car_soc(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Doorgeven hoe vol de auto is die eraan hangt.

    Net als het kiezen van een auto geen beheerderswerk: degene die het weet is
    degene die naast de auto staat. Zie `async_accustand` in entiteit.py, die de
    number `accustand` van de laadpaalkaart ook gebruikt (v0.117.0).
    """
    settings = await async_accustand(hass, msg["device_id"], msg["car"], msg["percent"])
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/history/quarters",
        vol.Required("entity_ids"): [str],
        vol.Required("start"): str,
        vol.Required("end"): str,
    }
)
@websocket_api.async_response
async def async_history_quarters(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Het laagste, de piek en het gemiddelde per kwartier, uit de eigen opslag.

    De recorder van Home Assistant bewaart fijner dan een uur maar tien dagen.
    Dit gaat twee jaar terug, en dat is precies waarvoor `archive.py` bestaat.
    """
    from .archive import async_get_archive

    start = dt_util.parse_datetime(msg["start"])
    einde = dt_util.parse_datetime(msg["end"])
    if start is None or einde is None:
        connection.send_error(msg["id"], "invalid_format", t("start of end is geen tijd"))
        return

    rijen = await async_get_archive(hass).async_lees(
        msg["entity_ids"],
        dt_util.as_local(start).replace(tzinfo=None),
        dt_util.as_local(einde).replace(tzinfo=None),
    )
    connection.send_result(msg["id"], rijen)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/history/blocks",
        vol.Required("entity_ids"): [str],
        vol.Required("start"): str,
        vol.Required("end"): str,
    }
)
@websocket_api.async_response
async def async_history_blocks(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Wat de tellers van gas en water per vijf minuten opliepen, uit de eigen opslag (v0.273.0).

    Voor Gedetailleerd in Historie. De recorder heeft ze tien dagen; `archive.py` houdt ze
    zo lang als de kwartieren.
    """
    from .archive import async_get_archive

    start = dt_util.parse_datetime(msg["start"])
    einde = dt_util.parse_datetime(msg["end"])
    if start is None or einde is None:
        connection.send_error(msg["id"], "invalid_format", t("start of end is geen tijd"))
        return

    rijen = await async_get_archive(hass).async_lees_blokjes(msg["entity_ids"], start, einde)
    connection.send_result(msg["id"], rijen)


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/savings/list"})
@websocket_api.async_response
async def async_savings_list(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Elke laadbeurt met wat hij kostte en bespaarde, de nieuwste eerst.

    Het paneel telt zelf op per dag, week, maand, jaar en per apparaat; hier
    komen alleen de beurten vandaan. Zie `BeurtenStore`.
    """
    from .storage import async_get_beurten

    items = await async_get_beurten(hass).async_list()
    settings = await async_get_store(hass).async_load()
    # Een beurt van voor v0.57.2 zegt zijn soort niet; het apparaat wel.
    items = met_soort(items, settings.get("devices"))
    connection.send_result(msg["id"], list(reversed(items)))


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/notifications/list"})
@websocket_api.async_response
async def async_notifications_list(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Alles wat de coach ooit gemeld heeft, de nieuwste eerst."""
    from .storage import async_get_meldingen

    items = await async_get_meldingen(hass).async_list()
    connection.send_result(msg["id"], list(reversed(items)))


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/prices"})
@websocket_api.async_response
async def async_prices(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De prijslijst waar de coach mee rekent, en of dat de reserve is (v0.101.3).

    Het paneel leest een prijslijst zelf uit de sensor. Van de ingebouwde Nord
    Pool staat die daar niet, en als de reserve invalt hoort het paneel te
    tekenen wat de coach gebruikt.
    """
    from .coach import async_get_coach

    settings = await async_get_store(hass).async_load()
    connection.send_result(msg["id"], async_get_coach(hass)._prijzen_voor_paneel(settings))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/contract/check",
        # Een concept van Contract dat nog niet is opgeslagen; alleen voor de
        # installateur, de bewoner krijgt het opgeslagen contract.
        vol.Optional("contract"): dict,
    }
)
@websocket_api.async_response
async def async_contract_check(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De opbouw van de stroomprijs van nu en of die klopt (v0.129.0).

    De eigenaar op 18-10-2026: "Invullen, laten zien hoe de prijs tot stand is
    gekomen in woord én cijfers, en het all-in resultaat tonen." Het paneel
    toont wat hier uitkomt; zie `async_prijscontrole` in coach.py.
    """
    from .coach import async_get_coach

    settings = await async_get_store(hass).async_load()
    concept = None
    user = getattr(connection, "user", None)
    if msg.get("contract") is not None and getattr(user, "is_admin", False):
        try:
            concept = _merge_contract(settings.get("contract") or {}, _SETTINGS({"contract": msg["contract"]})["contract"])
        except vol.Invalid as err:
            connection.send_error(msg["id"], "invalid_format", str(err))
            return
    connection.send_result(msg["id"], await async_get_coach(hass).async_prijscontrole(settings, concept))


def _merge_contract(oud: dict[str, Any], nieuw: dict[str, Any]) -> dict[str, Any]:
    """Het concept over het opgeslagen contract heen, per onderdeel."""
    uit = {**oud, **nieuw}
    for deel in ("fixed", "dynamic", "gas", "water", "confirmed", "pt"):
        if isinstance(oud.get(deel), dict) or isinstance(nieuw.get(deel), dict):
            uit[deel] = {**(oud.get(deel) or {}), **(nieuw.get(deel) or {})}
    return uit


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/contract/confirm"})
@websocket_api.async_response
async def async_contract_confirm(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """"Ja, dit klopt": de bewoner of de installateur bevestigt het opgeslagen contract (v0.129.0).

    Met wie en wanneer, en de waarden die er toen stonden (`vingerafdruk`):
    verandert er daarna iets, dan geldt de bevestiging niet meer. Iedereen
    mag dit, want het verandert geen bedrag en geen sensor.
    """
    from .prijsopbouw import vingerafdruk

    store = async_get_store(hass)
    settings = await store.async_load()
    user = getattr(connection, "user", None)
    bevestigd = {
        "at": dt_util.now().isoformat(timespec="seconds"),
        "by": str(getattr(user, "name", "") or ""),
        "values": vingerafdruk(settings.get("contract") or {}),
    }
    settings = await store.async_save({"contract": {"confirmed": bevestigd}})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/battery/recalculate",
        vol.Required("device_id"): str,
        vol.Required("from"): _DATUM,
        # Zonder: alleen laten zien wat het zou worden.
        vol.Optional("apply", default=False): bool,
    }
)
@websocket_api.async_response
async def async_battery_recalculate(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """"Opgeleverd" van een batterij opnieuw uitrekenen vanaf een dag (v0.130.1).

    Eerst zonder `apply`, zodat de installateur ziet wat het wordt; dan met.
    Zie `async_herreken_batterij` in coach.py.
    """
    from datetime import date as _date

    from .coach import async_get_coach

    if not msg.get("from"):
        connection.send_error(msg["id"], "invalid_format", t("geen dag gekozen"))
        return
    settings = await async_get_store(hass).async_load()
    uit = await async_get_coach(hass).async_herreken_batterij(
        settings, msg["device_id"], _date.fromisoformat(msg["from"]), bool(msg.get("apply"))
    )
    if uit.get("toegepast"):
        instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], uit)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/phase_test",
        vol.Required("device_id"): str,
        # start: de test met de bewoner begint; stop: hij houdt op; zonder: alleen de stand.
        vol.Optional("action"): vol.In(["start", "stop"]),
    }
)
@websocket_api.async_response
async def async_phase_test(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De fasetest bij Hangt op fase (v0.301.0): de stand, of de test met de bewoner starten of stoppen.

    Zie `async_fasetest_start` en `fasetest_stand` in coach.py. De coach zet de fase nooit zelf; Overnemen doet het
    paneel, in het concept van de bewoner.
    """
    from .coach import async_get_coach

    coach = async_get_coach(hass)
    if msg.get("action") == "start":
        await coach.async_fasetest_start(msg["device_id"])
    elif msg.get("action") == "stop":
        coach.async_fasetest_stop(msg["device_id"])
    settings = await async_get_store(hass).async_load()
    connection.send_result(msg["id"], coach.fasetest_stand(settings, msg["device_id"]))


@websocket_api.require_admin
@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/savings/recalculate",
        vol.Required("from"): _DATUM,
        # Zonder: alleen laten zien wat het zou worden.
        vol.Optional("apply", default=False): bool,
    }
)
@websocket_api.async_response
async def async_savings_recalculate(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De opgeslagen sessies opnieuw uitrekenen met het contract van die dag (v0.136.0).

    Eerst zonder `apply`, zodat de installateur ziet wat het wordt; dan met.
    Zie `async_herreken_beurten` in coach.py.
    """
    from datetime import date as _date

    from .coach import async_get_coach

    if not msg.get("from"):
        connection.send_error(msg["id"], "invalid_format", t("geen dag gekozen"))
        return
    settings = await async_get_store(hass).async_load()
    uit = await async_get_coach(hass).async_herreken_beurten(
        settings, _date.fromisoformat(msg["from"]), bool(msg.get("apply"))
    )
    connection.send_result(msg["id"], uit)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/afrekening",
        vol.Required("van"): _DATUM,
        vol.Required("tot"): _DATUM,
    }
)
@websocket_api.async_response
async def async_afrekening(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Salderen per afrekenperiode en de schaal van de terugleverkosten, voor Historie (v0.135.0).

    Zie `async_afrekening` in coach.py.
    """
    from datetime import date as _date

    from .coach import async_get_coach

    if not msg.get("van") or not msg.get("tot"):
        connection.send_error(msg["id"], "invalid_format", t("geen periode"))
        return
    settings = await async_get_store(hass).async_load()
    connection.send_result(msg["id"], await async_get_coach(hass).async_afrekening(
        settings, _date.fromisoformat(msg["van"]), _date.fromisoformat(msg["tot"])
    ))


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/forecast"})
@websocket_api.async_response
async def async_forecast(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De vooruitblik op het overzicht (v0.133.0): zie `vooruitblik` in coach.py."""
    from .coach import async_get_coach

    settings = await async_get_store(hass).async_load()
    connection.send_result(msg["id"], async_get_coach(hass).vooruitblik(settings))


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/berichten/list"})
@websocket_api.async_response
async def async_berichten_list(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De berichtenbox (v0.130.0), voor iedereen: het zijn berichten aan de bewoner."""
    from .storage import async_get_berichten

    connection.send_result(msg["id"], await async_get_berichten(hass).async_list())


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/berichten/read",
        # Leeg of weggelaten is alles. Tot v0.256.0 heette dit `id`, en dat is het nummer van het websocketbericht zelf:
        # Home Assistant zet daar zijn eigen getal, en het schema weigerde het. Geen enkel bericht raakte zo gelezen.
        vol.Optional("bericht"): vol.Any(None, str),
    }
)
@websocket_api.async_response
async def async_berichten_read(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Een bericht, of alles, als gelezen markeren (v0.130.0)."""
    from .storage import async_get_berichten

    items = await async_get_berichten(hass).async_read(msg.get("bericht") or None)
    hass.bus.async_fire(EVENT_BERICHTEN, {"items": items})
    connection.send_result(msg["id"], items)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/berichten/accept",
        vol.Required("bericht"): str,
    }
)
@websocket_api.async_response
async def async_berichten_accept(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Overnemen wat een bericht voorstelt (v0.277.0): de grens van een boiler bij een andere gasprijs.

    Alleen wat de coach zelf in het bericht zette (`action`), niets uit het verzoek, en daarna gelezen.
    """
    from .storage import async_get_berichten

    box = async_get_berichten(hass)
    bericht = next((b for b in await box.async_list() if b.get("id") == msg["bericht"]), None)
    actie = (bericht or {}).get("action") or {}
    if actie.get("soort") != "boiler_grens":
        connection.send_error(msg["id"], "not_found", t("Dit bericht heeft niets om over te nemen."))
        return
    store = async_get_store(hass)
    settings = await store.async_load()
    try:
        devices = voorkeuren_bijwerken(settings.get("devices"), str(actie.get("device") or ""), {"boiler": {
            "grid_below": float(actie["grid_below"]), "grid_below_gas": float(actie["grid_below_gas"])}})
    except (KeyError, ValueError, TypeError):
        connection.send_error(msg["id"], "not_found", t("Dit apparaat of deze auto bestaat niet meer."))
        return
    await store.async_save({"devices": devices})
    instellingen_gewijzigd(hass)
    items = await box.async_read(msg["bericht"])
    hass.bus.async_fire(EVENT_BERICHTEN, {"items": items})
    connection.send_result(msg["id"], items)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/reminders/set",
        vol.Optional("meter_date"): _DATUM,
        vol.Optional("meter_repeat"): vol.In(["once", "month", "quarter", "year"]),
    }
)
@websocket_api.async_response
async def async_reminders_set(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De herinnering voor de meterstanden (v0.130.0). De bewoner zet hem zelf, onder Meldingen."""
    wijziging = {k: msg[k] for k in ("meter_date", "meter_repeat") if k in msg}
    settings = await async_get_store(hass).async_save({"reminders": wijziging})
    instellingen_gewijzigd(hass)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/coach/state"})
@callback
def async_coach_state(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """What the coach decided the last time it looked.

    The panel follows along on the event bus after this, but a dashboard that
    was just opened would otherwise stare at nothing for up to a minute.
    """
    from .coach import async_get_coach

    connection.send_result(msg["id"], async_get_coach(hass).state)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/approve",
        vol.Required("device_id"): str,
        vol.Required("approve"): bool,
    }
)
@callback
def async_coach_approve(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Say yes to what the coach proposed, for this session.

    Not admin-only: agreeing that the car may charge tonight is a decision of
    whoever is standing in the driveway, exactly like releasing a dishwasher.
    """
    from .coach import async_get_coach

    coach = async_get_coach(hass)
    if msg["approve"]:
        coach.async_approve(msg["device_id"])
    else:
        coach.async_withdraw(msg["device_id"])
    connection.send_result(msg["id"], coach.state)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/report/store",
        vol.Required("pdf"): str,
        vol.Required("filename"): str,
        # Sinds v0.180.0 ook het bestand voor Excel uit Historie, in hetzelfde veld.
        vol.Optional("soort", default="pdf"): vol.In(["pdf", "csv"]),
    }
)
@callback
def async_store_report(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Neem een rapport aan en zeg waar het op te halen is.

    Het paneel maakt de pdf zelf en zou hem in de browser kunnen aanbieden, maar
    een webweergave kan een `blob:` niet downloaden en levert dan een bestand op
    dat niet open gaat. Dus komt hij hierlangs en gaat hij als een gewone
    download naar buiten. Zie report.py.

    Niet alleen voor beheerders: wie het rapport mag zien, mag het bewaren.
    """
    try:
        pdf = base64.b64decode(msg["pdf"], validate=True)
    except (ValueError, binascii.Error):
        connection.send_error(msg["id"], "invalid_format", t("Dit is geen leesbaar rapport."))
        return

    csv = msg["soort"] == "csv"
    if csv:
        try:
            pdf.decode("utf-8")
        except UnicodeDecodeError:
            connection.send_error(msg["id"], "invalid_format", t("Dit is geen leesbaar bestand."))
            return
    elif not pdf.startswith(b"%PDF-"):
        connection.send_error(msg["id"], "invalid_format", t("Dit is geen pdf."))
        return
    if len(pdf) > report.MAX_BYTES:
        connection.send_error(msg["id"], "too_large", t("Dit rapport is te groot."))
        return

    # De naam komt uit de browser en belandt in een kopregel, dus alles wat daar
    # een tweede regel van zou kunnen maken gaat eruit.
    filename = re.sub(r'[\r\n"\\]', "", msg["filename"]).strip() or ("historie.csv" if csv else "rapport.pdf")

    connection.send_result(
        msg["id"],
        {"url": report.async_put(hass, pdf, filename[:120], "text/csv" if csv else "application/pdf")},
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/boost",
        vol.Required("device_id"): str,
        vol.Required("boost"): bool,
        # Bij een thuisbatterij: tot welke accustand (v0.141.0); zonder is het vol.
        vol.Optional("to_percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(0, 100))),
    }
)
@callback
def async_coach_boost(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Snelladen aan of uit zetten.

    Niet alleen voor beheerders. Wie eerder weg moet dan gepland is degene die
    in de auto stapt, en die staat meestal niet als beheerder in Home Assistant.
    Het gaat bovendien om deze ene sessie: de kabel eruit en het staat weer uit.
    """
    from .coach import async_get_coach

    async_get_coach(hass).async_boost(msg["device_id"], msg["boost"], msg.get("to_percent"))
    connection.send_result(msg["id"], {"boost": msg["boost"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/target",
        vol.Required("device_id"): str,
        # None gaat terug naar het doel uit het autoprofiel.
        vol.Required("percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(10, 100))),
    }
)
@callback
def async_coach_target(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tot hoeveel procent deze laadbeurt gaat (v0.88.0), zoals de schuif van evcc.

    Niet alleen voor beheerders: wie inplugt weet hoe ver hij morgen moet.
    De kabel eruit en het is weer het doel uit het autoprofiel.
    """
    from .coach import async_get_coach

    async_get_coach(hass).async_target(msg["device_id"], msg["percent"])
    connection.send_result(msg["id"], {"percent": msg["percent"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/mode",
        vol.Required("device_id"): str,
        # "" gaat terug naar de voorkeur van de paal.
        vol.Required("mode"): vol.In(["snel", "continu", "zon", "goedkoopst", ""]),
    }
)
@callback
def async_coach_mode(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De laadmodus voor deze beurt: snel, continu of zon (v0.87.0).

    Niet alleen voor beheerders, om dezelfde reden als snelladen: wie de auto
    inplugt kiest hoe. De kabel eruit en het is weer de voorkeur van de paal.
    """
    from .coach import async_get_coach

    async_get_coach(hass).async_mode(msg["device_id"], msg["mode"])
    connection.send_result(msg["id"], {"mode": msg["mode"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/drain",
        vol.Required("device_id"): str,
        vol.Required("to_percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(0, 100))),
    }
)
@callback
def async_coach_drain(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De thuisbatterij nu leegladen tot een accustand, of daarmee ophouden (None)."""
    from .coach import async_get_coach

    async_get_coach(hass).async_drain(msg["device_id"], msg["to_percent"])
    connection.send_result(msg["id"], {"to_percent": msg["to_percent"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/wake",
        vol.Required("device_id"): str,
    }
)
@websocket_api.async_response
async def async_coach_wake(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De auto aan dit laadpunt wekken, zodat hij zijn accustand meldt.

    Niet alleen voor beheerders, om dezelfde reden als snelladen: wie wil weten
    hoe vol de auto is, is degene die erin stapt.
    """
    from .coach import async_get_coach

    gewekt = await async_get_coach(hass).async_wake(msg["device_id"])
    connection.send_result(msg["id"], {"woken": gewekt})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/coach/pause",
        vol.Required("device_id"): str,
        vol.Required("paused"): bool,
    }
)
@callback
def async_coach_pause(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Het laden met de hand stilzetten of hervatten.

    Om dezelfde reden geen beheerdersrecht als snelladen: dit is iets van de
    bewoner die bij de auto staat. En net als een akkoord duurt het precies zo
    lang als de kabel erin zit.
    """
    from .coach import async_get_coach

    async_get_coach(hass).async_pause(msg["device_id"], msg["paused"])
    connection.send_result(msg["id"], {"paused": msg["paused"]})


# Wat het paneel volgt, en onder welk event het op de bus van Home Assistant staat.
_VOLGEN = {
    "berichten": EVENT_BERICHTEN,
    "decision": EVENT_DECISION,
    "notification": EVENT_NOTIFICATION,
    "settings": EVENT_SETTINGS_UPDATED,
}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/subscribe",
        vol.Required("event"): vol.In(sorted(_VOLGEN)),
    }
)
@callback
def async_subscribe(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """De besluiten, meldingen of instellingen volgen, ook zonder beheerder te zijn.

    Home Assistant laat een gewone gebruiker zich niet abonneren op de events van
    een integratie. In de klantwoning stond het log sinds 08-10-2026 vol met
    "Refusing to allow ... to subscribe to event domotiapp_coach_settings_updated",
    en het overzicht van een bewoner haalde de stand van de coach één keer op en
    werkte daarna nooit meer bij. Dit geeft hetzelfde door als wat zo iemand al
    mag opvragen (`coach/state`, `notifications/list`, `settings/get`). Sinds
    v0.114.0 ziet een bewoner daar alle personen, dus hier ook.
    """
    soort = msg["event"]

    @callback
    def doorgeven(event: Any) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], dict(event.data)))

    connection.subscriptions[msg["id"]] = hass.bus.async_listen(_VOLGEN[soort], doorgeven)
    connection.send_result(msg["id"])


# --- De tickets voor Coach Assist (v0.220.0, tot v0.223.0 de DomotiTech Bot) ----------------------------------
#
# De afspraak met de kaart van DomotiApp Lovelace en met wie de vragen beantwoordt is `CONTRACT` in tickets.py.
# Een huis is één huishouden: elke gebruiker ziet alle tickets van dit huis. Antwoorden en de stand zetten mag
# alleen een beheerder; een systeemgebruiker stelt geen vragen.


def melding_data(ticket_id: int) -> dict[str, str]:
    """Waar tikken op de pushmelding van Coach Assist heen gaat: het paneel, met het venster op dit ticket (v0.229.0)."""
    adres = f"/{PANEL_URL_PATH}?coach_assist={int(ticket_id)}"
    return {"url": adres, "clickAction": adres, "tag": f"coach-assist-{int(ticket_id)}"}


def _ticket_fout(connection: websocket_api.ActiveConnection, msg: dict[str, Any], fout: Exception) -> None:
    connection.send_error(msg["id"], getattr(fout, "code", "fout"), str(fout))


def _ticket_uit(ticket: dict[str, Any]) -> dict[str, Any]:
    """Wat er over de websocket gaat; van het gesprek alleen de laatste berichten."""
    from .tickets import voor_buiten

    return voor_buiten(ticket)


def _gebruiker(connection: websocket_api.ActiveConnection) -> tuple[str, str]:
    user = connection.user
    return str(getattr(user, "id", "") or ""), str(getattr(user, "name", "") or "")


def _ticket_gebeurtenis(hass: HomeAssistant, ticket: dict[str, Any], bericht: dict[str, Any] | None,
                        pakket: Any = ...) -> None:
    """De gebeurtenis van de afspraak (bij nieuw, reactie en antwoord), en het ticket voor `subscribe`. Het gesprek
    (0) heeft geen stand; `bijlagen` is het aantal foto's bij het bericht. Met `pakket` gaat het pakket mee
    (v0.225.0), na een vraag of een nieuw ticket, die meetellen."""
    from .tickets import voor_buiten

    if bericht is not None:
        hass.bus.async_fire(EVENT_TICKET, {
            "ticket_id": ticket["id"], "bericht_id": bericht["id"], "van": bericht["van"],
            "soort": ticket["soort"], "stand": ticket.get("stand"), "bijlagen": len(bericht.get("bijlagen") or []),
        })
    hass.bus.async_fire(EVENT_TICKET_BIJGEWERKT, {"ticket": voor_buiten(ticket),
                                                  **({} if pakket is ... else {"pakket": pakket})})


async def _ticket_wijzig(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any],
                         wijziging: Any) -> dict[str, Any] | None:
    """Een wijziging in de opslag; bij een fout de fout terug en None."""
    from .storage import async_get_tickets
    from .tickets import TicketFout

    try:
        return await async_get_tickets(hass).async_wijzig(wijziging)
    except TicketFout as fout:
        _ticket_fout(connection, msg, fout)
        return None


@websocket_api.websocket_command(
    {vol.Required("type"): "domotiapp_coach/tickets/list", vol.Optional("oud", default=False): bool}
)
@websocket_api.async_response
async def async_tickets_list(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Het gesprek en de tickets van dit huis, nieuwste eerst. Een ticket dat langer dan een dag gesloten is staat er
    niet in (v0.230.0), behalve met `oud` voor een beheerder, om terug te zoeken."""
    from .storage import async_get_tickets
    from .tickets import overzicht

    oud = bool(msg.get("oud")) and bool(getattr(connection.user, "is_admin", False))
    connection.send_result(msg["id"], overzicht(await async_get_tickets(hass).async_data(), dt_util.now(), oud))


@websocket_api.websocket_command({vol.Required("type"): "domotiapp_coach/tickets/subscribe"})
@websocket_api.async_response
async def async_tickets_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Eerst de lijst als event, daarna bij elke wijziging het ticket. Ook zonder beheerder te zijn."""
    from .storage import async_get_tickets
    from .tickets import overzicht

    @callback
    def doorgeven(event: Any) -> None:
        # Het ticket, en sinds v0.225.0 het pakket als dat veranderde; alleen wat er is.
        connection.send_message(websocket_api.event_message(
            msg["id"], {sleutel: event.data[sleutel] for sleutel in ("ticket", "pakket") if sleutel in event.data}))

    connection.subscriptions[msg["id"]] = hass.bus.async_listen(EVENT_TICKET_BIJGEWERKT, doorgeven)
    connection.send_result(msg["id"])
    data = await async_get_tickets(hass).async_data()
    connection.send_message(websocket_api.event_message(msg["id"], overzicht(data, dt_util.now())))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/new",
        vol.Required("soort"): str,
        vol.Optional("tekst", default=""): str,
        vol.Optional("bijlagen", default=[]): [str],
    }
)
@websocket_api.async_response
async def async_tickets_new(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Een nieuw ticket: een storing of een aanvraag, eventueel met foto's. Over de grens van het pakket de fout
    `pakket_op` (v0.225.0); anders gaat het pakket mee in het event."""
    from .storage import async_get_tickets
    from .tickets import nieuw, pakket_stand

    if getattr(connection.user, "system_generated", False):
        connection.send_error(msg["id"], "geen_systeem", t("Een systeemgebruiker stelt geen vragen."))
        return
    user_id, naam = _gebruiker(connection)
    uit = await _ticket_wijzig(hass, connection, msg,
                               lambda data: nieuw(data, msg["soort"], msg.get("tekst", ""), user_id, naam, dt_util.now(),
                                                  msg.get("bijlagen")))
    if uit is None:
        return
    ticket, bericht = uit
    _ticket_gebeurtenis(hass, ticket, bericht,
                        pakket_stand(await async_get_tickets(hass).async_data(), dt_util.now()))
    connection.send_result(msg["id"], _ticket_uit(ticket))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/reply",
        vol.Required("ticket_id"): int,
        vol.Optional("tekst", default=""): str,
        vol.Optional("bijlagen", default=[]): [str],
    }
)
@websocket_api.async_response
async def async_tickets_reply(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Een vraag in het gesprek (`ticket_id` 0), of een reactie op een ticket, eventueel met foto's. Een vraag over
    de grens van het pakket geeft de fout `pakket_op` (v0.225.0); dan is er niets bewaard."""
    from .storage import async_get_tickets
    from .tickets import GESPREK, pakket_stand, reageer

    if getattr(connection.user, "system_generated", False):
        connection.send_error(msg["id"], "geen_systeem", t("Een systeemgebruiker stelt geen vragen."))
        return
    user_id, naam = _gebruiker(connection)
    uit = await _ticket_wijzig(hass, connection, msg,
                               lambda data: reageer(data, msg["ticket_id"], msg.get("tekst", ""), user_id, naam,
                                                    dt_util.now(), msg.get("bijlagen")))
    if uit is None:
        return
    ticket, bericht = uit
    if ticket["id"] == GESPREK:
        pakket = pakket_stand(await async_get_tickets(hass).async_data(), dt_util.now())
        _ticket_gebeurtenis(hass, ticket, bericht, pakket)
    else:
        _ticket_gebeurtenis(hass, ticket, bericht)
    connection.send_result(msg["id"], _ticket_uit(ticket))


@websocket_api.websocket_command(
    {vol.Required("type"): "domotiapp_coach/tickets/read", vol.Required("ticket_id"): int}
)
@websocket_api.async_response
async def async_tickets_read(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Deze gebruiker zag het ticket."""
    from .tickets import gelezen

    user_id, _ = _gebruiker(connection)
    ticket = await _ticket_wijzig(hass, connection, msg, lambda data: gelezen(data, msg["ticket_id"], user_id))
    if ticket is None:
        return
    _ticket_gebeurtenis(hass, ticket, None)
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/answer",
        vol.Required("ticket_id"): int,
        vol.Required("tekst"): str,
        vol.Optional("stand"): str,
    }
)
@websocket_api.async_response
async def async_tickets_answer(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Een antwoord van DomotiTech, alleen door een beheerder; daarna een pushmelding (soort `tickets`)."""
    from .ontvangers import ontvangers
    from .tickets import antwoord

    if not getattr(connection.user, "is_admin", False):
        connection.send_error(msg["id"], "unauthorized", t("Alleen een beheerder antwoordt."))
        return
    uit = await _ticket_wijzig(hass, connection, msg,
                               lambda data: antwoord(data, msg["ticket_id"], msg["tekst"], dt_util.now(), msg.get("stand")))
    if uit is None:
        return
    ticket, bericht = uit
    _ticket_gebeurtenis(hass, ticket, bericht)
    connection.send_result(msg["id"], _ticket_uit(ticket))
    settings = await async_get_store(hass).async_load()
    for doel in ontvangers(settings, "tickets"):
        try:
            await hass.services.async_call("notify", doel, {
                "title": "Coach Assist",
                "message": t("Coach Assist heeft je vraag beantwoord") if ticket["id"] == 0
                else t("Coach Assist heeft geantwoord op ticket #{nr}", nr=ticket["id"]),
                # Tikken opent Coach Assist op dit ticket in het paneel (v0.229.0; tot dan de startpagina): `url`
                # voor iOS, `clickAction` voor Android. De eigenaar op 15-11-2026: "als ik op de notificatie klik
                # van coach assist gaat hij niet naar de coach toe". Met een `tag` per ticket vervangt een nieuw
                # antwoord de oude melding.
                "data": melding_data(ticket["id"]),
            }, blocking=False)
        except Exception:  # noqa: BLE001 - één slechte ontvanger is niet alle
            continue


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/busy",
        vol.Required("ticket_id"): int,
        vol.Optional("minuten"): vol.All(int, vol.Range(min=0)),
    }
)
@websocket_api.async_response
async def async_tickets_busy(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Coach Assist werkt aan het gesprek of een ticket (v0.243.0): de puntjes, `minuten` lang (standaard 15,
    hoogstens 120; 0 haalt ze weg). Alleen een beheerder, net als een antwoord, en zonder pushmelding."""
    from .tickets import zet_bezig

    if not getattr(connection.user, "is_admin", False):
        connection.send_error(msg["id"], "unauthorized", t("Alleen een beheerder zet Coach Assist op bezig."))
        return
    ticket = await _ticket_wijzig(hass, connection, msg,
                                  lambda data: zet_bezig(data, msg["ticket_id"], msg.get("minuten"), dt_util.now()))
    if ticket is None:
        return
    _ticket_gebeurtenis(hass, ticket, None)
    connection.send_result(msg["id"], _ticket_uit(ticket))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/set_state",
        vol.Required("ticket_id"): int,
        vol.Required("stand"): str,
    }
)
@websocket_api.async_response
async def async_tickets_set_state(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """De stand van een ticket, alleen door een beheerder."""
    from .tickets import zet_stand

    if not getattr(connection.user, "is_admin", False):
        connection.send_error(msg["id"], "unauthorized", t("Alleen een beheerder zet de stand."))
        return
    ticket = await _ticket_wijzig(hass, connection, msg,
                                  lambda data: zet_stand(data, msg["ticket_id"], msg["stand"], dt_util.now()))
    if ticket is None:
        return
    _ticket_gebeurtenis(hass, ticket, None)
    connection.send_result(msg["id"], _ticket_uit(ticket))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "domotiapp_coach/tickets/set_plan",
        vol.Required("naam"): vol.Any(None, str),
        vol.Required("vragen_per_dag"): vol.Any(None, int),
        vol.Optional("tickets_per_dag", default=None): vol.Any(None, int),
        vol.Optional("coach_assist", default=True): bool,
    }
)
@websocket_api.async_response
async def async_tickets_set_plan(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Het pakket van dit huis (v0.225.0), alleen door een beheerder: de naam, en hoeveel vragen en nieuwe tickets
    per dag, `None` voor onbeperkt, en of Coach Assist erin zit; `naam` None haalt het weg. Antwoord en event: het
    pakket zoals in `list`."""
    from .tickets import pakket_stand, zet_pakket

    if not getattr(connection.user, "is_admin", False):
        connection.send_error(msg["id"], "unauthorized", t("Alleen een beheerder zet het pakket."))
        return
    if await _ticket_wijzig(hass, connection, msg,
                            lambda data: zet_pakket(data, msg["naam"], msg["vragen_per_dag"],
                                                      msg.get("tickets_per_dag"), msg.get("coach_assist", True))) is None:
        return
    from .storage import async_get_tickets

    pakket = pakket_stand(await async_get_tickets(hass).async_data(), dt_util.now())
    hass.bus.async_fire(EVENT_TICKET_BIJGEWERKT, {"pakket": pakket})
    connection.send_result(msg["id"], pakket)


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the panel's websocket commands."""
    websocket_api.async_register_command(hass, async_phase_test)
    websocket_api.async_register_command(hass, async_tickets_list)
    websocket_api.async_register_command(hass, async_tickets_subscribe)
    websocket_api.async_register_command(hass, async_tickets_new)
    websocket_api.async_register_command(hass, async_tickets_reply)
    websocket_api.async_register_command(hass, async_tickets_read)
    websocket_api.async_register_command(hass, async_tickets_answer)
    websocket_api.async_register_command(hass, async_tickets_busy)
    websocket_api.async_register_command(hass, async_tickets_set_state)
    websocket_api.async_register_command(hass, async_tickets_set_plan)
    websocket_api.async_register_command(hass, async_store_report)
    websocket_api.async_register_command(hass, async_get_settings)
    websocket_api.async_register_command(hass, async_set_settings)
    websocket_api.async_register_command(hass, async_set_device_ready)
    websocket_api.async_register_command(hass, async_set_device_program)
    websocket_api.async_register_command(hass, async_clear_measurements)
    websocket_api.async_register_command(hass, async_set_strategy)
    websocket_api.async_register_command(hass, async_set_notifications)
    websocket_api.async_register_command(hass, async_set_my_notifications)
    websocket_api.async_register_command(hass, async_set_household)
    websocket_api.async_register_command(hass, async_set_device_preferences)
    websocket_api.async_register_command(hass, async_set_display)
    websocket_api.async_register_command(hass, async_set_device_schedule)
    websocket_api.async_register_command(hass, async_set_active_car)
    websocket_api.async_register_command(hass, async_set_car_soc)
    websocket_api.async_register_command(hass, async_history_quarters)
    websocket_api.async_register_command(hass, async_history_blocks)
    websocket_api.async_register_command(hass, async_coach_state)
    websocket_api.async_register_command(hass, async_prices)
    websocket_api.async_register_command(hass, async_contract_check)
    websocket_api.async_register_command(hass, async_contract_confirm)
    websocket_api.async_register_command(hass, async_berichten_list)
    websocket_api.async_register_command(hass, async_forecast)
    websocket_api.async_register_command(hass, async_afrekening)
    websocket_api.async_register_command(hass, async_battery_recalculate)
    websocket_api.async_register_command(hass, async_savings_recalculate)
    websocket_api.async_register_command(hass, async_berichten_read)
    websocket_api.async_register_command(hass, async_berichten_accept)
    websocket_api.async_register_command(hass, async_reminders_set)
    websocket_api.async_register_command(hass, async_notifications_list)
    websocket_api.async_register_command(hass, async_savings_list)
    websocket_api.async_register_command(hass, async_coach_approve)
    websocket_api.async_register_command(hass, async_coach_boost)
    websocket_api.async_register_command(hass, async_coach_mode)
    websocket_api.async_register_command(hass, async_coach_target)
    websocket_api.async_register_command(hass, async_coach_wake)
    websocket_api.async_register_command(hass, async_coach_drain)
    websocket_api.async_register_command(hass, async_coach_pause)
    websocket_api.async_register_command(hass, async_subscribe)
