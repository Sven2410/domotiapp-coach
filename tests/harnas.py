"""Home Assistant, net genoeg om coach.py in te laden en te laten draaien.

Wat hier staat is geen Home Assistant maar de handvol namen die coach.py,
monitor.py en storage.py eruit gebruiken, nagemaakt. Het is gedeeld tussen de
proeven op de bedrading (`test_coach.py`) en het virtuele huis (`virtueel.py`),
zodat die twee nooit een andere Home Assistant kunnen zien.

Importeren heeft een bijwerking: `sys.modules` krijgt de nagemaakte pakketten
en de modules van de coach worden ingeladen. Dat hoort zo; het is precies wat
de proeven vroeger zelf bovenaan deden.
"""

import asyncio
import datetime as dt
import importlib.util
import logging
import pathlib
import sys
import tempfile
import types

# De coach schrijft zijn eigen logregels, en sinds v0.71.1 staat daar wat er
# niet meer in een melding hoort: de entiteit-id van een sensor die stil valt.
# Python stuurt die regels naar stderr en dan lopen ze door de uitslag van de
# proeven heen. In Home Assistant horen ze thuis, hier niet.
logging.disable(logging.WARNING)

# Home Assistant draait op een verse Python en `coach.py` gebruikt dingen die
# daarbij horen, zoals `asyncio.timeout` (3.11). Apple levert bij zijn
# ontwikkelaarsgereedschappen nog een 3.9 mee, en die geeft midden in een proef
# een AttributeError die eruitziet als een bug in de coach. Dat is het niet.
if sys.version_info < (3, 11):
    raise SystemExit(
        "Deze proeven willen Python 3.11 of nieuwer; hier draait "
        f"{sys.version_info.major}.{sys.version_info.minor} "
        f"vanuit {sys.executable}. "
        "Op macOS: `brew install python`, daarna een nieuw terminalvenster. "
        "Home Assistant zelf draait op 3.13, dus de coach ziet een 3.9 nooit."
    )


# De code die beproefd wordt, gevonden vanaf dit bestand. Geen absoluut pad,
# want deze repo staat op de ene machine in C:\dev en op de andere in ~/dev.
BRON = pathlib.Path(__file__).resolve().parent.parent / "custom_components" / "domotiapp_coach"

# --- Home Assistant, net genoeg om te draaien ------------------------------

ha = types.ModuleType("homeassistant")
core = types.ModuleType("homeassistant.core")


class HomeAssistant:  # noqa: D101
    pass


core.HomeAssistant = HomeAssistant


def _callback(func):
    """Zoals @callback in Home Assistant: het merkt de functie, zodat een klok weet dat hij op de lus mag."""
    func._hass_callback = True
    return func


core.callback = _callback


class Event:  # noqa: D101
    pass


class State:  # noqa: D101
    pass


# `monitor.py` leest deze twee alleen als typenaam, maar zonder dat ze bestaan
# laadt de module niet.
core.Event = Event
core.State = State

excepties = types.ModuleType("homeassistant.exceptions")


class HomeAssistantError(Exception):  # noqa: D101
    pass


class ServiceNotFound(HomeAssistantError):  # noqa: D101
    pass


excepties.HomeAssistantError = HomeAssistantError
excepties.ServiceNotFound = ServiceNotFound

helpers = types.ModuleType("homeassistant.helpers")
helpers.__path__ = []
start = types.ModuleType("homeassistant.helpers.start")
start.async_at_started = lambda *a, **k: (lambda: None)
gebeurtenis = types.ModuleType("homeassistant.helpers.event")
gebeurtenis.async_track_state_change_event = lambda *a, **k: (lambda: None)


def _job_op_de_lus(doel) -> None:
    """Wat Home Assistant met een klok doet (v0.239.0): een coroutinefunctie of een @callback draait op de lus,
    al het andere in een thread van de executor. Daar mag niets van de lus, dus dat weigert dit harnas meteen."""
    while hasattr(doel, "func") and hasattr(doel, "args"):  # functools.partial, zoals HassJob die uitpakt
        doel = doel.func
    if asyncio.iscoroutinefunction(doel) or getattr(doel, "_hass_callback", False):
        return
    raise RuntimeError(f"{getattr(doel, '__qualname__', doel)} is geen coroutinefunctie en geen @callback: "
                       "Home Assistant draait hem in een thread van de executor")


def _klok(*a, **k):
    _job_op_de_lus(a[1])
    return lambda: None


def _later(*a, **k):
    _job_op_de_lus(a[2])
    return lambda: None


gebeurtenis.async_track_time_interval = _klok
gebeurtenis.async_call_later = _later
opslag = types.ModuleType("homeassistant.helpers.storage")


class Store:  # noqa: D101
    def __init__(self, *a, **k):
        self._data = None

    async def async_load(self):
        return self._data

    async def async_save(self, data):
        self._data = data


opslag.Store = Store

util = types.ModuleType("homeassistant.util")
dtutil = types.ModuleType("homeassistant.util.dt")
dtutil.now = lambda: dt.datetime.now()
dtutil.utcnow = lambda: dt.datetime.now(dt.timezone.utc)
dtutil.as_local = lambda moment: moment
dtutil.utc_from_timestamp = lambda ts: dt.datetime.fromtimestamp(ts, dt.timezone.utc)
# Zoals in Home Assistant: een moment met tijdzone naar UTC (v0.133.3).
dtutil.as_utc = lambda moment: moment.astimezone(dt.timezone.utc) if moment.tzinfo else moment.replace(tzinfo=dt.timezone.utc)


def _lees_tijd(waarde):
    """Zoals `dt_util.parse_datetime` van Home Assistant: die wil tekst.

    Op iets anders dan een string geeft de echte een TypeError. Dat verschil
    stond hier weggepoetst met `except TypeError: return None`, en daarmee was
    dit harnas vergevingsgezinder dan de werkelijkheid. Een `datetime` in een
    attribuut kwam er zo ongemerkt doorheen, en juist daarop liep het in de
    klantwoning op 29-08-2026 stuk: de hele prijslijst sneuvelde en de coach zei dat
    er geen prijzen binnenkwamen.
    """
    if not isinstance(waarde, str):
        raise TypeError(f"parse_datetime wil tekst, kreeg {type(waarde).__name__}")
    try:
        return dt.datetime.fromisoformat(waarde)
    except ValueError:
        return None


dtutil.parse_datetime = _lees_tijd
# De tijdzone van de installatie. Een vaste zomertijd, want tzdata staat niet
# op elke machine en de proeven hoeven geen wisseling van de klok te zien.
dtutil.get_default_time_zone = lambda: dt.timezone(dt.timedelta(hours=2))
util.dt = dtutil

# De sensor van de coach (v0.100.0, sensor.py): net genoeg van de klassen van
# Home Assistant om hem te laden en zijn toestand te lezen.
componenten = types.ModuleType("homeassistant.components")
componenten.__path__ = []
sensormod_ha = types.ModuleType("homeassistant.components.sensor")


class SensorDeviceClass:  # noqa: D101
    TIMESTAMP = "timestamp"


class SensorEntity:
    """Zoals Home Assistant: `hass` is er pas als de entiteit is toegevoegd."""

    hass = None
    entity_id = None
    name = property(lambda self: getattr(self, "_attr_name", None))
    unique_id = property(lambda self: getattr(self, "_attr_unique_id", None))

    def async_write_ha_state(self):
        self.geschreven = getattr(self, "geschreven", 0) + 1


sensormod_ha.SensorDeviceClass = SensorDeviceClass
sensormod_ha.SensorEntity = SensorEntity
# En de knoppen en de vrijgave van de vaatwasser (v0.110.0, button.py en
# binary_sensor.py): dezelfde huls.
binairmod_ha = types.ModuleType("homeassistant.components.binary_sensor")
knopmod_ha = types.ModuleType("homeassistant.components.button")


class BinarySensorEntity(SensorEntity):  # noqa: D101
    pass


class ButtonEntity(SensorEntity):  # noqa: D101
    pass


binairmod_ha.BinarySensorEntity = BinarySensorEntity
knopmod_ha.ButtonEntity = ButtonEntity
# En de laadpaal (v0.111.0): select, switch, time en number.
keuzemod_ha = types.ModuleType("homeassistant.components.select")
schakelmod_ha = types.ModuleType("homeassistant.components.switch")
tijdmod_ha = types.ModuleType("homeassistant.components.time")
getalmod_ha = types.ModuleType("homeassistant.components.number")
keuzemod_ha.SelectEntity = type("SelectEntity", (SensorEntity,), {})
schakelmod_ha.SwitchEntity = type("SwitchEntity", (SensorEntity,), {})
tijdmod_ha.TimeEntity = type("TimeEntity", (SensorEntity,), {})
getalmod_ha.NumberEntity = type("NumberEntity", (SensorEntity,), {})
getalmod_ha.NumberMode = types.SimpleNamespace(AUTO="auto", BOX="box", SLIDER="slider")
configitems = types.ModuleType("homeassistant.config_entries")
configitems.ConfigEntry = object
apparaatreg = types.ModuleType("homeassistant.helpers.device_registry")


class DeviceEntryType:  # noqa: D101
    SERVICE = "service"


apparaatreg.DeviceEntryType = DeviceEntryType
apparaatreg.DeviceInfo = dict
entiteitplatform = types.ModuleType("homeassistant.helpers.entity_platform")
entiteitplatform.AddEntitiesCallback = object

sys.modules.update({
    "homeassistant": ha,
    "homeassistant.core": core,
    "homeassistant.exceptions": excepties,
    "homeassistant.helpers": helpers,
    "homeassistant.helpers.event": gebeurtenis,
    "homeassistant.helpers.start": start,
    "homeassistant.helpers.storage": opslag,
    "homeassistant.util": util,
    "homeassistant.util.dt": dtutil,
    "homeassistant.components": componenten,
    "homeassistant.components.sensor": sensormod_ha,
    "homeassistant.components.binary_sensor": binairmod_ha,
    "homeassistant.components.button": knopmod_ha,
    "homeassistant.components.select": keuzemod_ha,
    "homeassistant.components.switch": schakelmod_ha,
    "homeassistant.components.time": tijdmod_ha,
    "homeassistant.components.number": getalmod_ha,
    "homeassistant.config_entries": configitems,
    "homeassistant.helpers.device_registry": apparaatreg,
    "homeassistant.helpers.entity_platform": entiteitplatform,
})

# --- het pakket zelf, zonder __init__.py te draaien ------------------------

pakket = types.ModuleType("domotiapp_coach")
pakket.__path__ = [str(BRON)]
sys.modules["domotiapp_coach"] = pakket


def laad(naam):
    spec = importlib.util.spec_from_file_location(
        f"domotiapp_coach.{naam}", BRON / f"{naam}.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[f"domotiapp_coach.{naam}"] = module
    spec.loader.exec_module(module)
    return module


laad("const")
planner = laad("planner")
laad("batterij")
storage = laad("storage")
coachmod = laad("coach")
sensormod = laad("sensor")
binairmod = laad("binary_sensor")
knopmod = laad("button")
keuzemod = laad("select")
schakelmod = laad("switch")
tijdmod = laad("time")
getalmod = laad("number")
monitormod = laad("monitor")

# --- een huis om in te meten ------------------------------------------------

class Staat:
    """Een toestand, met attributen als de proef die nodig heeft.

    Een gewone waarde blijft een string, zoals overal hierboven. Een prijslijst
    zit bij Home Assistant in de attributen en niet in de toestand zelf, en
    daarvoor mag een waarde ook een dict zijn met `state` en `attributes`.
    """

    def __init__(self, waarde, last_updated=None):
        if isinstance(waarde, dict):
            self.state = waarde.get("state", "")
            self.attributes = dict(waarde.get("attributes") or {})
            context = waarde.get("context") or {}
        else:
            self.state = waarde
            self.attributes = {}
            context = {}
        # Wie de toestand zette (v0.258.0): een gebruiker van Home Assistant, of None voor een integratie of de coach.
        self.context = types.SimpleNamespace(user_id=context.get("user_id"), id=context.get("id"))
        # Home Assistant zet dit op elke toestand en de coach leest het: twee
        # sensoren van dezelfde paal die niet tegelijk gemeld hebben zeggen
        # samen niets over het aantal fasen. Zonder dit veld hier was het harnas
        # weer vergevingsgezinder dan de werkelijkheid.
        self.last_updated = last_updated or dt.datetime.now(dt.timezone.utc)
        self.last_changed = self.last_updated


class Staten:
    def __init__(self, waarden):
        self.waarden = dict(waarden)
        self.stempels = {}

    def get(self, entity_id):
        # Zoals Home Assistant zelf (`entity_id.lower()`): een getal of None in plaats van een entiteit valt om.
        # Bij een klant op 12-11-2026 kreeg `_number` 16.0, en hier gaf dat stil None (v0.217.1).
        entity_id.lower()
        waarde = self.waarden.get(entity_id)
        if waarde is None:
            return None
        return Staat(waarde, self.stempels.get(entity_id))

    def zet(self, entity_id, waarde, last_updated=None):
        self.waarden[entity_id] = waarde
        if last_updated is not None:
            self.stempels[entity_id] = last_updated
        else:
            self.stempels.pop(entity_id, None)

    def verouder(self, entity_id, seconden):
        """Deze sensor deed er zoveel seconden geleden voor het laatst iets."""
        self.stempels[entity_id] = dt.datetime.now(dt.timezone.utc) - dt.timedelta(
            seconds=seconden
        )


class Diensten:
    def __init__(self):
        self.verstuurd = []
        # Acties die een antwoord geven (v0.150.0, de Growatt): per (domein, dienst)
        # een functie van de data naar het antwoord. Gooit die, dan faalt de actie.
        self.antwoorden = {}

    def has_service(self, domein, dienst):
        return (domein, dienst) in self.antwoorden

    async def async_call(self, domein, dienst, data, blocking=False, return_response=False):
        self.verstuurd.append((domein, dienst, dict(data)))
        doe = self.antwoorden.get((domein, dienst))
        if doe is not None:
            return doe(dict(data))
        return None


class Bus:
    def __init__(self):
        self.gebeurtenissen = []
        self.luisteraars = []

    def async_fire(self, soort, data):
        self.gebeurtenissen.append((soort, data))

    def async_listen_once(self, soort, wat):
        """Zoals in Home Assistant: geeft een functie terug die weer afmeldt."""
        self.luisteraars.append((soort, wat))
        return lambda: None

    async_listen = async_listen_once


class NepConfig:
    """Net genoeg van `hass.config` voor het archief.

    Het archief legt een sqlite-bestand aan naast de configuratie. In de proeven
    mag dat nergens landen, dus wijst dit naar een map die weggegooid mag worden.
    """

    def __init__(self):
        self.config_dir = tempfile.mkdtemp(prefix="domotiapp-proef-")

    def path(self, *delen):
        return str(pathlib.Path(self.config_dir, *delen))


class NepHass:
    def __init__(self, waarden):
        self.config = NepConfig()
        self.states = Staten(waarden)
        self.services = Diensten()
        self.bus = Bus()
        self.data = {}
        self.taken = []

    async def async_add_executor_job(self, func, *args):
        """Zoals Home Assistant het doet, maar zonder aparte draad."""
        return func(*args)

    def async_create_task(self, coro):
        """Zoals HA het doet: erbij zetten en doorgaan.

        In Home Assistant draait er altijd een lus; hier soms niet, want ik roep
        een knop ook wel eens buiten een ronde aan. Dan wordt het werk bewaard
        en bij de volgende ronde alsnog gedaan.
        """
        try:
            taak = asyncio.ensure_future(coro)
        except RuntimeError:
            self.taken.append(coro)
            return None
        self.taken.append(taak)
        return taak

    def async_create_background_task(self, coro, name, eager_start=True):
        """Zoals Home Assistant het doet (v0.267.0): een taak die meteen begint en niet bij een ronde hoort."""
        return asyncio.Task(coro, loop=asyncio.get_running_loop(), name=name, eager_start=eager_start)

    async def afmaken(self):
        """Het uitgestelde werk alsnog doen."""
        wachtend, self.taken = self.taken, []
        for werk in wachtend:
            await werk


class NepStore:
    """De instellingen, zoals storage.py ze zou bewaren."""

    def __init__(self, instellingen):
        self.instellingen = instellingen

    async def async_load(self):
        return self.instellingen

    async def async_save(self, changes):
        self.instellingen.update(changes)
        return self.instellingen
