"""Constants for the DomotiApp Coach integration."""

from __future__ import annotations

from datetime import date

from typing import Any, Final

DOMAIN: Final = "domotiapp_coach"

# --- Sidebar panel ---------------------------------------------------------
PANEL_URL_PATH: Final = "domotiapp-coach"
PANEL_COMPONENT_NAME: Final = "domotiapp-coach-panel"
PANEL_TITLE: Final = "COACH"
PANEL_ICON: Final = "mdi:home-lightning-bolt"

# Public URL under which the panel assets are served.
URL_BASE: Final = "/domotiapp_coach_static"
FRONTEND_DIR: Final = "frontend"
PANEL_FILENAME: Final = "domotiapp-coach-panel.js"

# --- Settings storage ------------------------------------------------------
# Everything configurable lives in the panel's own Instellingen section rather
# than in a Home Assistant options flow: customers run this on a phone behind
# Kiosk Mode, where HA's own settings screens are out of reach.
STORAGE_KEY: Final = f"{DOMAIN}.settings"
STORAGE_VERSION: Final = 1

# Fired on the event bus after a save, so every open panel refreshes itself.
EVENT_SETTINGS_UPDATED: Final = f"{DOMAIN}_settings_updated"

# Elke melding die de coach naar de telefoon stuurt gaat ook hierlangs, zodat
# het paneel een geschiedenis kan tonen. De eigenaar op 04-09-2026: "daarom wil ik
# ook een soort geschiedenis meldingen scherm." Een melding op een telefoon is
# weg zodra hij weggeveegd is; hier blijft hij staan.
EVENT_NOTIFICATION: Final = f"{DOMAIN}_notification"
MELDINGEN_KEY: Final = f"{DOMAIN}.meldingen"
MELDINGEN_VERSION: Final = 1
MELDINGEN_MAX: Final = 3000
# De berichtenbox (v0.130.0): wat de bewoner zelf moet doen, met gelezen of niet.
BERICHTEN_KEY: Final = f"{DOMAIN}.berichten"
BERICHTEN_VERSION: Final = 1
# De bewolking per uur, voor de zon zonder paneelgegevens (v0.151.0, `ZonStore`).
ZON_KEY: Final = f"{DOMAIN}.zon"
ZON_VERSION: Final = 1
ZON_BEWAAR_DAGEN: Final = 30
BERICHTEN_MAX: Final = 200
EVENT_BERICHTEN: Final = f"{DOMAIN}_berichten"
# De tickets voor de DomotiTech Bot (v0.220.0, `TicketsStore`, tickets.py). `EVENT_TICKET` is de afspraak met wie
# de vragen beantwoordt (bij een nieuw ticket, een reactie en een antwoord); `EVENT_TICKET_BIJGEWERKT` draagt het
# hele ticket bij elke wijziging, voor `tickets/subscribe`.
TICKETS_KEY: Final = f"{DOMAIN}.tickets"
TICKETS_VERSION: Final = 1
EVENT_TICKET: Final = f"{DOMAIN}_ticket"
EVENT_TICKET_BIJGEWERKT: Final = f"{DOMAIN}_ticket_updated"

# Wat de coach onthoudt over een herstart heen (v0.172.0, `GeheugenStore`): per sleutel
# een klein stuk van een lopende sessie. Een sleutel die langer dan `GEHEUGEN_MAX` niet
# bijgewerkt werd, telt niet meer.
GEHEUGEN_KEY: Final = f"{DOMAIN}.geheugen"
GEHEUGEN_VERSION: Final = 1
GEHEUGEN_MAX_UREN: Final = 48

# De laadbeurten, met wat ze kostten en wat ze bespaarden. Eigen bestand, net
# als de meldingen. Tweeduizend beurten is jaren.
BEURTEN_KEY: Final = f"{DOMAIN}.beurten"
BEURTEN_VERSION: Final = 1
BEURTEN_MAX: Final = 2000

# --- Device types ----------------------------------------------------------
# "overig" carries a free-text name; the rest are named by their type.
#
# Alleen wat de coach werkelijk iets met een apparaat kan: de laadpaal en de
# vaatwasser stuurt hij, de boiler is het volgende, een airco meet hij mee.
# De eigenaar op 19-09-2026 haalde de thuisbatterij, de warmtepomp, de wasmachine, de
# droger en de zwembadpomp eruit; hetzelfde argument als bij de merken van een
# laadpaal, een regel in een lijst leest als een belofte. Wat er niet in staat
# past nog steeds onder "overig", met een eigen naam.
#
# De thuisbatterij is er sinds 22-09-2026 weer in, en nu omdat de coach hem
# werkelijk stuurt: zie batterij.py.
DEVICE_TYPES: Final = [
    "laadpaal",
    "thuisbatterij",
    "boiler",
    "vaatwasser",
    # Terug sinds v0.124.0, nu de coach ze start zoals de vaatwasser. De eigenaar
    # op 15-10-2026: "Ik wil dat de coach wel weer de apparaten aanmaakt:
    # Wasmachine droger en vriezer."
    "wasmachine",
    "droger",
    # Sinds v0.125.0: een vriezer die de coach in de gaten houdt en niet stuurt.
    "vriezer",
    # Sinds v0.131.0: een koelkast, net als de vriezer, met een eigen grens.
    "koelkast",
    "airco",
    # Sinds v0.120.0: een smart plug, met wat eraan hangt (`STEKKER_APPARATEN`).
    "smartplug",
    "overig",
]

# Wat er aan een smart plug hangt (v0.120.0), met het lidwoord voor een melding
# ("De vriezer staat al 2 minuten uit"). Dezelfde lijst staat in het paneel
# (`PLUG_APPLIANCES` in devices.js), met een icoon erbij; test_rapport.mjs legt
# ze naast elkaar. De eigenaar op 15-10-2026: "een hele lijst met apparaten
# zoals wasmachine, oven vriezer etc etc. Allemaal met de naam en icon."
STEKKER_APPARATEN: Final = {
    "airfryer": ("Airfryer", "de"),
    "aquarium": ("Aquarium", "het"),
    "computer": ("Computer", "de"),
    "droger": ("Droger", "de"),
    "kachel": ("Elektrische kachel", "de"),
    "fietslader": ("Fietslader", "de"),
    "koelkast": ("Koelkast", "de"),
    "koffiezetapparaat": ("Koffiezetapparaat", "het"),
    "lamp": ("Lamp", "de"),
    "maairobot": ("Maairobot", "de"),
    "magnetron": ("Magnetron", "de"),
    "ontvochtiger": ("Ontvochtiger", "de"),
    "oven": ("Oven", "de"),
    "router": ("Router", "de"),
    "server": ("Server", "de"),
    "spelcomputer": ("Spelcomputer", "de"),
    "televisie": ("Televisie", "de"),
    "vaatwasser": ("Vaatwasser", "de"),
    "ventilator": ("Ventilator", "de"),
    "vijverpomp": ("Vijverpomp", "de"),
    "vriezer": ("Vriezer", "de"),
    "wasmachine": ("Wasmachine", "de"),
    "waterkoker": ("Waterkoker", "de"),
    "overig": ("Smart plug", "de"),
}

# De types die er ooit in stonden, met hoe ze in het paneel heetten. Alleen om
# een apparaat dat er al staat netjes om te zetten naar "overig" zonder dat de
# bewoner kwijt is wat het was; zie `_migrate` in storage.py.
VERVALLEN_TYPES: Final = {
    "warmtepomp": "Warmtepomp",
    "zwembadpomp": "Zwembadpomp",
}

# --- Charger brands --------------------------------------------------------
# Which extra entities a charging point offers depends entirely on its brand:
# not every charger can be started, stopped or paused, and the ones that can do
# not agree on how. Picking the brand is what decides which fields are asked
# for. Only Easee is supported. De eigenaar on 04-09-2026: the other brands came out
# of the list, because a brand in a list reads as a promise, and there was
# none. Op 19-09-2026 ging "overig" er om dezelfde reden uit: een laadpaal die
# de coach niet kan sturen is geen laadpaal maar een apparaat dat hij meet, en
# daar is "overig" als type voor. Sinds 23-09-2026 ook Alfen (de eigenaar:
# "ik wil een tweede paalmerk"); elke wijziging aan de paalsturing wordt
# sindsdien voor allebei gebouwd en beproefd.
CHARGER_BRANDS: Final = [
    "easee",
    "alfen",
]

# --- Dishwasher brands -----------------------------------------------------
# Same reasoning as the chargers: what a dishwasher reports and how it is
# started differs per brand. Home Connect covers Bosch, Siemens, Neff,
# Gaggenau and Constructa in one, because they all speak the same API. It is
# the only one supported; same decision as the chargers, 04-09-2026.
DISHWASHER_BRANDS: Final = [
    "home_connect",
    "overig",
]

# --- Washing machine and dryer brands (v0.124.0) ----------------------------
# Miele via de integratie van Home Assistant zelf (`miele`, via de cloud): een
# status, het programma, de resterende tijd, een startknop en "start op
# afstand", maar geen vermogenssensor; het verbruik komt uit de energieteller
# per programma. "overig" is een machine op een meetstekker, zoals de domme
# vaatwasser: de coach zegt wanneer, de bewoner drukt. De eigenaar op
# 15-10-2026: "Starten, zoals vaatwasser", en Miele en Overig als merken.
WASMACHINE_BRANDS: Final = [
    "miele",
    "overig",
]

# --- Freezer brands (v0.125.0) ------------------------------------------------
# De eigenaar op 15-10-2026 over de vriezer: "Uitlezen en melden", niet sturen.
# Miele via de integratie van Home Assistant zelf; "overig" is elke vriezer met
# een temperatuursensor, en eventueel een deursensor.
VRIEZER_BRANDS: Final = [
    "miele",
    "overig",
]
# De koelkast (v0.131.0) kent dezelfde twee: Miele en elke koelkast met een
# temperatuursensor.
KOELKAST_BRANDS: Final = VRIEZER_BRANDS

# --- Battery brands ----------------------------------------------------------
# Anker is de officiele Anker SOLIX-integratie, die lokaal via Modbus praat:
# een modus, een vermogen en een richting. "overig" is elke batterij die in
# Home Assistant dezelfde knoppen heeft: een getal voor het vermogen (met een
# teken, of met een richting ernaast) en eventueel een modus. Welke tekst er in
# die modus hoort staat per merk in devices.js en gaat mee in `battery`.
# Growatt sinds v0.123.0, alleen om uit te lezen (zie hieronder).
BATTERY_BRANDS: Final = [
    "anker",
    "growatt",
    "overig",
]

# De merken die de coach alleen uitleest (v0.123.0), dezelfde lijst als `readOnly` in
# devices.js. Tot v0.150.0 stond Growatt hier: de eigenaar op 15-10-2026, "nee sturen
# niet voor growatt alleen uitlezen". Op 22-10-2026 de andere kant op: sturen, voor
# elke klant met een Growatt die dat kan (`BATTERIJ_SCHEMA`).
BATTERIJ_ALLEEN_LEZEN: Final = ()

# De merken die de coach met een laadschema stuurt in plaats van met een stuurgetal
# (v0.150.0): drie vakken per dag, een vermogen in procent en een accustand om te
# stoppen, via de acties van de integratie. Alleen als de omvormer dat kan (een SPH
# op het API-token); anders leest hij hem uit zoals tot dan. Zie `_async_growatt` in
# coach.py en `schema` in `BATTERY_BRANDS` (devices.js).
BATTERIJ_SCHEMA: Final = ("growatt",)

# Every brand id the panel may send, whatever the device type. Kept as one set
# so the websocket schema does not have to know which brands belong to which
# type -- the panel decides that, and it only ever sends one it offered.
# --- Airco brands (v0.119.1) -------------------------------------------------
# Tot v0.124.0 stond dit merk alleen in het paneel (`AIRCO_BRANDS` in
# devices.js), en weigerde het schema van de websocket een airco met merk bij
# het opslaan. test_rapport.mjs legt sindsdien elke merkenlijst van het paneel
# naast `ALL_BRANDS`.
AIRCO_BRANDS: Final = [
    "mitsubishi_electric",
    "fujitsu",
]

ALL_BRANDS: Final = sorted(
    {*CHARGER_BRANDS, *DISHWASHER_BRANDS, *WASMACHINE_BRANDS, *VRIEZER_BRANDS, *KOELKAST_BRANDS, *BATTERY_BRANDS,
     *AIRCO_BRANDS}
)

# --- Grid metering patterns ------------------------------------------------
# Customers have one of two: a pair of sensors where one is always zero, or a
# single sensor that goes negative while feeding back into the grid.
GRID_MODE_SPLIT: Final = "split"
GRID_MODE_SIGNED: Final = "signed"

# --- Contract --------------------------------------------------------------
CONTRACT_FIXED: Final = "fixed"
CONTRACT_DYNAMIC: Final = "dynamic"
# Variabel (v0.129.0): de leverancier past de prijs per maand of kwartaal aan,
# maandelijks opzegbaar. Voor de coach een vaste prijs tot de klant hem bijwerkt.
CONTRACT_VARIABLE: Final = "variable"

# A dynamic contract either has one entity that already carries the all-in
# price, or a market price that still needs tax, markup and VAT applied.
DYNAMIC_ALL_IN: Final = "all_in"
DYNAMIC_MARKET: Final = "market"

# How often a dynamic price changes. The Dutch market is moving from hourly to
# quarter-hourly settlement, and suppliers are following at their own pace, so
# it is the customer who knows which one their contract is on. It decides the
# block size the coach plans in.
PRICE_INTERVAL_HOUR: Final = "hour"
PRICE_INTERVAL_QUARTER: Final = "quarter"
# Waarover een terugleverbonus in procenten gaat (v0.129.0): de kale prijs, of
# de kale prijs plus de vergoeding per kWh. Zie `prijsopbouw.bonus`.
BONUS_OVER_MARKT: Final = "market"
BONUS_OVER_MARKT_EN_VERGOEDING: Final = "market_plus_fee"
# Waar de terugleverprijs van een dynamisch contract op rust (v0.132.0).
FEED_IN_MARKET: Final = "market"
FEED_IN_FIXED: Final = "fixed"

# Nominal voltage per phase, used to turn the main fuse into a power ceiling.
# 3 x 25 A -> 17250 W, 1 x 25 A -> 5750 W.
GRID_VOLTAGE: Final = 230

# --- How much the coach may do on its own ----------------------------------
# Not a strategy but a level of trust, and they are different questions: a
# strategy says what to aim for, this says how far the coach may go on its own.
# "Voorstellen" is the one that matters most in practice -- it is what lets
# somebody watch the sums be right for a week before letting go.
LEVEL_READ: Final = "read"
LEVEL_ADVISE: Final = "advise"
LEVEL_PROPOSE: Final = "propose"
LEVEL_STEER: Final = "steer"
LEVELS: Final = [LEVEL_READ, LEVEL_ADVISE, LEVEL_PROPOSE, LEVEL_STEER]

# What the coach optimises for once it is allowed to act.

# Fired after every round, so an open panel can show what was decided without
# writing anything to disk a minute at a time.
EVENT_DECISION: Final = f"{DOMAIN}_decision"

# Vanaf welke maximale laderlimiet een paal in fasemodus `auto` een laadbeurt
# op drie fasen begint. Gemeten aan de eigen Easee op 25-08-2026: op 14 A koos hij
# bij elke start één fase (13,85 A, 3.125 W), en op 16 A koos dezelfde paal met
# dezelfde auto meteen drie fasen (15,45 A, 10.855 W). Waar de grens tussen die
# twee precies ligt is niet ingekaderd en Easee noemt zelf nergens een getal,
# dus dit is de laagste waarde waarvan bekend is dat het goed gaat. Het is
# meteen de fabrieksinstelling van de paal.
PHASE_START_AMPS: Final = 16.0

# --- Steering a charging point ---------------------------------------------
# How each brand is told what to do. The dynamic limit is the safe way in: it
# sits under the charger's own maximum, so a mistake there cannot ask for more
# than the installation allows. The words for start and stop differ per brand
# and even per firmware, so what the customer typed in wins over these.
CHARGER_CONTROL: Final = {
    "easee": {
        "limit_service": ("easee", "set_charger_dynamic_limit"),
        "limit_field": "current",
        # De houdbaarheid van die limiet, in minuten, waarbij 0 oneindig is en
        # 1080 het hoogste dat de paal aanneemt. Dit is geen instelling maar een
        # antwoord per geval op de vraag: wat moet er gebeuren als de coach
        # wegvalt terwijl dit getal er staat? Bij een stroom om op te laden is
        # doorladen veilig, dus oneindig. Bij een 0 hangt het ervan af waarom er
        # gepauzeerd wordt; dat staat in coach.py bij `FOREVER_RULES`.
        "ttl_field": "time_to_live",
        "command_service": ("easee", "action_command"),
        "command_field": "action_command",
        "words": {"start": "start", "stop": "stop", "pause": "pause", "resume": "resume"},
    },
    # Alfen (Eve Single en Double Pro-line, NG9xx) via de integratie
    # "alfen_modbus" (Modbus TCP). Drie dingen zijn anders dan bij Easee, en
    # alle drie komen ze uit hoe die paal werkt en niet uit een voorkeur.
    #
    # 1. Er is geen dienst met een woord en geen apparaat-id. De limiet is een
    #    number-entiteit (de maximale stroomlimiet van de socket, 0 tot 32 A)
    #    en gaat er met `number.set_value` in. Starten en stoppen bestaan niet:
    #    een limiet boven de ondergrens ís de start, een 0 is de pauze.
    # 2. Er is geen houdbaarheid om mee te geven, want de paal heeft er zelf
    #    een: de "Modbus slave max current valid time" (register 1209/1210).
    #    Komt er binnen die tijd geen nieuwe waarde, dan valt hij terug op zijn
    #    veilige stroom bij actieve load balancing (in de eerste woning 16 A).
    #    Daarom schrijft de coach de limiet elke ronde opnieuw (`refresh`), ook
    #    als hij niet verandert; evcc doet hetzelfde, elke 25 seconden. De
    #    keerzijde staat vast: valt de coach weg met een 0 erin, dan laadt de
    #    auto na die tijd op de veilige stroom door. Bij Easee is dat andersom.
    # 3. Er is geen statussensor. De coach leest "auto aangesloten", "auto
    #    laadt" en de modus 3-toestand (A, B1, B2, C2) en maakt daar zelf de
    #    woorden van die de rest van de coach kent (`_status_afgeleid`).
    #
    # Gebouwd op 23-09-2026 naar de entiteiten van de eerste woning; nog nooit
    # aan een echte Alfen gestuurd.
    "alfen": {
        "limit_entity": "limit",
        "limit_service": ("number", "set_value"),
        "limit_field": "value",
        "ttl_field": None,
        "command_service": None,
        "command_field": None,
        "words": {},
        "refresh": True,
    },
}

# Wanneer de salderingsregeling afloopt. Op die datum vervalt het wegstrepen
# van teruglevering tegen afname, en daarmee de reden waarom een teruggeleverde
# kWh nu bijna evenveel waard is als een gekochte.
#
# Het staat hier als datum en niet als iets dat de klant moet aanzetten, want
# het is landelijk geregeld en op de dag zelf verandert het voor iedereen
# tegelijk. Zonder deze grens zou de coach na de jaarwisseling maandenlang een
# belastingteruggave blijven inrekenen die niet meer bestaat, en dat merk je
# pas op de eindafrekening. Het vinkje van de klant blijft staan; het telt
# alleen niet meer mee.
NETTING_ENDS = date(2027, 1, 1)


# --- Default settings ------------------------------------------------------
# The panel falls back to simulated values while `sources` is still empty, so a
# fresh install shows a working dashboard before any sensor is mapped.
DEFAULT_SETTINGS: Final[dict[str, Any]] = {
    "navigation": {
        # Where the Home button goes. Customers run Kiosk Mode (no sidebar, no
        # tabs), so the panel has to offer its own way back.
        "home_path": "/lovelace/0",
    },
    "sources": {
        "solar": "",
        # Meer omvormers: de vermogenssensoren van de tweede en derde, bij de
        # eerste opgeteld. De bewoner van de eerste woning op 22-09-2026:
        # "steeds meer consumenten hebben meerdere omvormers."
        "solar_extra": [],
        # Zijn er zonnepanelen (v0.231.0): "ja", of "nee" en "later" als het lege veld bewust is. Een klantwoning
        # zonder panelen, die later komen, zag op 15-11-2026 Verbruik woning op een streepje.
        "solar_panels": "ja",
        # House consumption is never configured: it follows from generation and
        # the meter, and one less mandatory sensor is one less thing to get
        # wrong at a customer.
        "grid_mode": GRID_MODE_SPLIT,
        "grid_import": "",
        "grid_export": "",
        "grid_signed": "",
        # Most single-sensor meters report negative while feeding back, but not
        # all of them. Without this the diagram runs exactly backwards, and it
        # looks plausible enough that nobody questions it.
        "grid_signed_invert": False,
        # Per-phase detail, when the customer's meter offers it. With phase
        # currents the load on the connection can be judged per phase, which is
        # what actually trips a fuse -- an average never does.
        "phases_enabled": False,
        "phases_on_overview": False,
        "phases": {
            "l1": {"current": "", "power": "", "voltage": ""},
            "l2": {"current": "", "power": "", "voltage": ""},
            "l3": {"current": "", "power": "", "voltage": ""},
        },
        # What the sun is expected to bring. Not a measurement but a forecast,
        # and it is used for a different question than the meters are: not "what
        # is happening" but "is it worth waiting". Forecast.Solar and Solcast
        # both publish this as plain sensors, so it is entity fields rather than
        # an integration this panel talks to itself.
        "solar_forecast": {
            "remaining_today": "",
            "tomorrow": "",
            "peak_today": "",
            # Wat er dit uur en het uur erna verwacht wordt, in kWh. Hiermee kan
            # de coach beslissen dat een uur wachten goedkoper is dan nu stroom
            # bijkopen; met alleen dagtotalen kan dat niet.
            "this_hour": "",
            "next_hour": "",
        },
        # The meter readings themselves: the four counters a Dutch smart meter
        # keeps for electricity, plus gas. These are totals rather than a rate,
        # so nothing on the dashboard computes with them -- they are what a
        # customer copies onto a supplier's website, and having them on the
        # overview saves a trip to the meter cupboard.
        #
        # Gas has its own switch because plenty of houses no longer have it,
        # and an empty gas line on the card reads as a broken sensor.
        "meters": {
            # The generation counter, in kWh. Not the same thing as the power
            # sensor above: that one says what the panels do right now, and a
            # counter is what makes it possible to look back at a week.
            "solar_total": "",
        # De kWh-tellers van de andere omvormers, opgeteld bij de eerste.
        "solar_total_extra": [],
            "import_low": "",
            "import_high": "",
            "export_low": "",
            "export_high": "",
            "gas_enabled": False,
            "gas": "",
            # Water: de teller in m³ en, als die er is, het debiet in L/min
            # voor de lekmelding. De bewoner van de eerste woning op
            # 22-09-2026: "water toevoegen, incl prijs, dan is je nutsrapport
            # compleet."
            "water_enabled": False,
            "water": "",
            "water_flow": "",
        },
    },
    "installation": {
        "home_name": "",
        # De taal van het paneel en, vanaf stap 2, van wat de coach schrijft (v0.139.0):
        # "auto" volgt de taal van Home Assistant, of "nl" of "en". Een taal per installatie.
        "language": "auto",
        # Terugverdiend op de kaart van de thuisbatterij (v0.148.0): de installateur
        # ziet het altijd, de bewoner alleen als dit aan staat.
        "payback_resident": False,
        # 1 or 3. With the main fuse it gives the connection's power ceiling.
        "phases": 3,
        "fuse_amps": 25,
        # Derived from phases x fuse x 230 V while `max_grid_auto` holds, but
        # editable: a customer with a limited or reinforced connection knows
        # better than the arithmetic does.
        "max_grid_watts": 17250,
        "max_grid_auto": True,
        # Whether something else already guards this fuse in hardware, such as
        # an Easee Equalizer. It changes how much room the coach leaves under
        # the fuse: with a balancer present it gives way first, so the balancer
        # never has to intervene at all.
        "load_balancer": False,
        # De sensor waarin die lastbewaker meldt hoeveel hij op dit moment
        # vrijgeeft voor het laden. Een Easee Equalizer heeft er een. Dat is een
        # restwaarde en geen tweede zekering: het huisverbruik zit er al af, de
        # laadpaal zelf niet. Zie `beschikbaar_van_bewaker` in planner.py.
        "balancer_entity": "",
        # Groepen onder de aansluiting met een eigen zekering, zoals een
        # onderverdeelkast in de garage van 3x16 A onder een hoofdaansluiting
        # van 3x25 A (de eerste woning, 22-09-2026). Per groep: id, name,
        # fuse_amps, phases (1 of 3), parent (het id van de groep erboven, ""
        # is de hoofdaansluiting) en sensors (per fase current, power,
        # voltage, zoals `sources.phases`). Een apparaat wijst met `circuit`
        # naar zijn groep. Zie `Circuit` in planner.py.
        "circuits": [],
    },
    # Herinneringen in de berichtenbox (v0.130.0): de meterstanden doorgeven, de
    # eerste keer op `meter_date` en daarna elke maand, elk kwartaal, elk jaar of
    # eenmalig (`meter_repeat`). Leeg is geen herinnering. De bewoner zet dit zelf,
    # onder Meldingen. Zie berichten.py.
    "reminders": {"meter_date": "", "meter_repeat": "year"},
    "contract": {
        # Het land (v0.137.0): "NL" of "PT". In Portugal geen salderen, en een prijs per
        # tijdvak van de ERSE in plaats van een all-in prijs (`pt`, zie tarifas.py).
        "country": "NL",
        "pt": {
            "tarifa": "bi", "ciclo": "diario", "fornecedor": "",
            # Per tijdvak de prijs per kWh zonder belastingen, met de korting.
            "energia": {"simples": 0.0, "vazio": 0.0, "fora_vazio": 0.0, "cheias": 0.0, "ponta": 0.0},
            "iec": 0.001, "iva": 23.0,
            # Alleen voor het scherm: de coach stuurt niet op vaste kosten.
            "kva": 0.0, "potencia_dia": 0.0, "servicos_mes": 0.0,
            # Teruglevering: onbekend (nog niet gekozen), nenhum (niet verkocht), fixo (vaste
            # prijs) of omie (OMIE maal de factor).
            "excedente": {"modo": "onbekend", "preco": 0.0, "fator": 75.0, "omie_entity": ""},
        },
        "type": CONTRACT_FIXED,
        # De leverancier uit de catalogus (`LEVERANCIERS` in leveranciers.js), of
        # leeg voor een andere (v0.129.0). Kiezen vult de velden hieronder voor;
        # wat er daarna staat is van de klant, en de coach rekent alleen daarmee.
        "supplier": "",
        # De looptijd van een vast contract (v0.129.0), als "2026-01-01", of leeg.
        # Variabel en dynamisch zijn maandelijks opzegbaar en hebben er geen. De
        # bewoner van de eerste woning op 18-10-2026: "verschillende looptijden,
        # dus ook een melding van contract bijna verlopen."
        "start": "",
        "end": "",
        # Hoeveel dagen voor het einde de berichtenbox het meldt (v0.130.0).
        "reminder_days": 30,
        # Wie de opbouw bevestigde ("Ja, dit klopt"), wanneer, en welke waarden
        # dat waren (`vingerafdruk` in prijsopbouw.py). Verandert er daarna iets,
        # dan geldt de bevestiging niet meer. De eigenaar op 18-10-2026: "ik laat
        # de coach alles vooraf invullen en de eindgebruiker moet de Ja-klap
        # geven en het bevestigen."
        "confirmed": {"at": "", "by": "", "values": ""},
        # Of teruggeleverde stroom nog gesaldeerd wordt. Dat is geen strategie
        # maar één getal: bij salderen is een teruggeleverde kWh precies zoveel
        # waard als een ingekochte, dus wordt de terugleververgoeding de
        # inkoopprijs, min de kosten die de leverancier erover rekent. De sommen
        # eronder veranderen niet; er komt alleen een ander bedrag in.
        #
        # Het staat als vinkje en niet als iets meetbaars, want het is een
        # afspraak met je leverancier en geen sensor. De regeling loopt af op
        # 1 januari 2027, dus dit vinkje gaat vanzelf uit de praktijk verdwijnen.
        "netting": False,
        # Het begin van de afrekenperiode, als "2026-09-15", of leeg (v0.134.0).
        # Salderen telt per jaarafrekening, ook over een nieuw contract heen, en
        # pas wat er aan het eind van die periode meer terugging dan er werd
        # afgenomen krijgt de vergoeding na saldering. Zie `_async_jaarsaldo`
        # in coach.py.
        "billing_start": "",
        # Eerdere stroomcontracten, voor wie van leverancier wisselde: de
        # historie rekent elke dag met de prijs die toen gold. Per contract van,
        # tot (leeg is nog lopend), de all-in stroomprijs en de
        # terugleververgoeding. De bewoner van de eerste woning op 22-09-2026:
        # "gascontract 1: van-tot + prijs, gascontract 2: van-tot + prijs; dat
        # kun je ook doen bij de stroomprijzen, dan kun je een goede weergave
        # bieden van kosten, ook bij wijzigen van aanbieder." Wat de coach nú
        # doet rekent met het contract hierboven; dit is alleen voor
        # terugkijken. Gas en water hebben sinds v0.129.0 hun eigen lijst.
        "periods": [],
        # Gas, los van stroom (v0.129.0): een eigen soort, een eigen
        # leverancier en eigen eerdere contracten. De eigenaar op 18-10-2026:
        # "rekening houden dat je stroom dynamisch kan hebben en gas vast en
        # andersom", en "verschillende leveranciers zoals Vattenfall alleen
        # stroom en dan Frank gas". Alleen voor de historie en het rapport: de
        # coach stuurt niets op gas. Vast is een all-in prijs per m³; dynamisch
        # een sensor met de all-in gasprijs. Nul of leeg is onbekend, en dan
        # staat er geen bedrag.
        "gas": {"type": CONTRACT_FIXED, "supplier": "", "price": 0.0, "entity": "", "start": "", "end": "",
                "reminder_days": 30, "periods": [],
                # Een prijs vanaf een datum (v0.272.0), zoals bij `fixed`.
                "prices_from": []},
        # Water: een prijs per m³, all-in, en eerdere contracten.
        "water": {"supplier": "", "price": 0.0, "periods": []},
        "fixed": {
            "all_in_price": 0.28,
            "feed_in_tariff": 0.07,
            "feed_in_costs": 0.0,
            # Wat een vast contract vanaf 1 januari 2027 (`NETTING_ENDS`) zegt,
            # als dat iets anders is (v0.134.0); None houdt het bedrag erboven.
            # Zie `_teruglevering` in coach.py.
            "feed_in_tariff_after": None,
            "feed_in_costs_after": None,
            # Hoe de leverancier terugleverkosten rekent (v0.135.0): per kWh over
            # alles (`kwh`), alleen over het overschot na salderen (`overschot`), in
            # schalen met een vast bedrag per jaar (`schalen`, met de tabel in
            # `feed_in_scales`), of niet (`geen`). Zie `kosten_per_kwh` in prijsopbouw.py.
            "feed_in_costs_mode": "kwh",
            "feed_in_scales": [],
            # Tot wanneer de schalen gelden (v0.135.0); leeg is de hele
            # afrekenperiode. Een leverancier die vanaf 1-1-2027 per kWh rekent kan
            # de schalen dan laten stoppen, of doorlopen tot de jaarafrekening.
            "feed_in_scales_until": "",
            # Een prijs vanaf een datum binnen dit contract (v0.272.0): de
            # energiebelasting verandert elk jaar op 1 januari, en de leverancier
            # rekent die door, ook bij een vaste leveringsprijs. Elke regel is
            # {"from": "2027-01-01", "all_in_price": 0.237366}; de laatste met een
            # datum tot en met vandaag geldt, anders `all_in_price`. Voor de
            # sturing, de vooruitblik, Historie en het rapport. Zie
            # `prijsopbouw.op_dag`.
            "prices_from": [],
        },
        "dynamic": {
            "source": DYNAMIC_ALL_IN,
            # Hourly or quarter-hourly. Not derivable from the price sensor:
            # a sensor that only publishes hourly prices looks exactly the same
            # as a quarter-hourly one that happens to be flat for an hour.
            "interval": PRICE_INTERVAL_HOUR,
            # One entity that already includes tax, markup and VAT.
            "all_in_entity": "",
            # Or the bare market price, with the rest added here.
            "market_entity": "",
            # Een reserveprijsbron voor als de eigen geen prijzen heeft, en wat
            # voor prijs hij geeft (v0.101.3). De eigenaar op 29-09-2026, toen
            # Frank Energie eruit lag: "ik heb ook Nord Pool draaien, dat wil ik
            # als fallback." Zie `_prijsbron` in coach.py.
            "fallback_entity": "",
            "fallback_source": DYNAMIC_MARKET,
            # De energiebelasting van 2026, zonder btw (Belastingdienst). Tot
            # v0.129.0 stond hier die van 2024, en die bleef staan bij wie het
            # veld nooit aanraakte; de controle bij Contract ziet zoiets nu.
            "energy_tax": 0.09161,
            "supplier_markup": 0.02,
            "vat_percent": 21,
            "feed_in_costs": 0.0,
            # Zoals bij vast (v0.135.0).
            "feed_in_costs_mode": "kwh",
            "feed_in_scales": [],
            "feed_in_scales_until": "",
            # Wat de leverancier per teruggeleverde kWh bovenop de marktprijs
            # betaalt. Uit een artikel over het einde van het salderen dat de
            # eigenaar op 22-09-2026 doorstuurde: Zonneplan, Frank Energie en
            # ANWB 2 cent, Tibber niets, Next Energy 2,19 cent eraf. Mag dus
            # ook negatief zijn.
            "feed_in_bonus": 0.0,
            # Een bonus in procenten bovenop de terugleverprijs (v0.129.0), zoals
            # de Zonnebonus van Zonneplan: 10% over (marktprijs + vergoeding),
            # alleen van zonsopkomst tot zonsondergang. Zie `prijsopbouw.bonus`.
            "feed_in_bonus_percent": 0.0,
            "bonus_daytime": False,
            # De vergoeding (`feed_in_bonus`) alleen van zonsopkomst tot zonsondergang
            # (v0.306.0): Zonneplan vanaf 1-1-2027. Zie `prijsopbouw.vergoeding`.
            "fee_daytime": False,
            # Minstens de helft van (marktprijs + opslag) per blok, zonder btw (v0.308.0, `prijsopbouw.helft_minimum`), en
            # over een kalendermaand nooit onder nul (Historie, `maandBodem` in geld.js).
            "feed_in_half": False,
            "feed_in_month_floor": False,
            "bonus_base": BONUS_OVER_MARKT,
            # Of de leverancier de marktprijs voor teruglevering met btw betaalt
            # (v0.129.0). Zonneplan in 2026: ja, de kale prijs maal 1,21.
            "feed_in_vat": False,
            # Of de leverancier binnen salderen de hele all-in prijs teruggeeft,
            # ook zijn opslag (v0.129.1). Zo niet, dan all-in min de opslag; zie
            # `prijsopbouw.terug`.
            "netting_full": False,
            # Teruglevering tegen de marktprijs of tegen een vast bedrag
            # (v0.132.0): sommige leveranciers combineren een dynamische inkoop
            # met een vaste terugleververgoeding. Uit de voorbeelden van de
            # eigenaar op 19-10-2026. Buiten salderen is een teruggeleverde kWh
            # dan `feed_in_fixed` min de terugleverkosten waard.
            "feed_in_mode": FEED_IN_MARKET,
            "feed_in_fixed": 0.0,
            # De energiebelasting en de opslag vanaf een datum (v0.272.0), zoals bij
            # `fixed`: {"from": "2027-01-01", "energy_tax": 0.08802}; een leeg veld
            # houdt de waarde van ervoor. Voor de reserve met Nord Pool
            # (`_all_in`), de prijslijst, de opbouw en de controle.
            "prices_from": [],
        },
    },
    # Wie welke melding krijgt, en de zekeringmelding zelf. De eigenaar op 06-09-2026:
    # de klant zet zijn meldingen aan en uit in het tabje Meldingen, de admin
    # voegt de personen toe, en een persoon ziet alleen zichzelf. Een persoon
    # is een telefoon (notify-dienst) met een naam, eventueel gekoppeld aan een
    # gebruiker van Home Assistant, en een schakelaar per soort; zie
    # ontvangers.py. Een lijst, want storage.py snoeit dicts tegen deze
    # standaard en zou een vrije map leegmaken.
    "notifications": {
        "people": [],
        # Warn when the connection is being pushed towards its limit. The
        # interval matters as much as the threshold: load swings across the
        # trigger point constantly, so without it one busy hour would send a
        # stream of notifications.
        # Lekkage of abnormaal verbruik van water en gas. De bewoner van de eerste
        # woning op 22-09-2026: "meldingen instellen obv abnormaal water- en
        # gasverbruik, mogelijk lekkage." Water dat langer dan `water_flow_minutes`
        # onafgebroken loopt, of een dag die meer dan `factor` keer het gewone
        # dagverbruik is (na `min_days` gemeten dagen).
        "usage_alert": {
            "enabled": False,
            "water_flow_minutes": 120,
            "factor": 3,
            "min_days": 5,
        },
        "load_alert": {
            "enabled": False,
            "threshold_percent": 80,
            "min_interval_minutes": 30,
            # How long the load has to stay over the line before anything is
            # sent. An oven element or a motor starting produces a spike of a
            # second or two that no fuse minds and nobody can act on, and a
            # notification for it is exactly the kind people switch off. A
            # minute still leaves plenty of room: a fuse carrying a little over
            # its rating holds for the better part of an hour.
            "min_duration_seconds": 60,
        },
        # Een thuisbatterij die te warm wordt (v0.108.0). De eigenaar op
        # 10-10-2026: "ook wil ik een melding kunnen laten sturen wanneer de
        # temperatuur te hoog is en dat je zelf een doel kan instellen zoals
        # boven x dan melding." Geen standaardgrens: welke temperatuur te hoog
        # is weet de fabrikant van de batterij, niet de coach.
        "temp_alert": {
            "enabled": False,
            "max_c": None,
        },
        # Een apparaat dat altijd aan moet staan en dat de coach niet weer aan
        # krijgt (v0.120.0). De eigenaar op 15-10-2026: "Lukt dat niet wil ik na
        # 2 min een melding ontvangen. Pas de melding sturen als je dat hebt
        # ingesteld in meldingen." Dus standaard uit.
        "always_on_alert": {
            "enabled": False,
        },
    },
    "strategy": {
        # How far the coach may go on its own. It starts at "propose": it works
        # out what it would do and shows it, and only acts once somebody agrees.
        # Nobody should have to trust an automation they have never seen be
        # right.
        "level": LEVEL_PROPOSE,
        # De nachtstrategie (v0.90.0): de thuisbatterij houdt genoeg over om de
        # nacht door te komen op wat erin zit. Uit, dan mag hij voor de auto en
        # voor handelen leeg tot zijn eigen ondergrens. Zie `auto_grens`.
        "night_strategy": True,
        # De voorrang bij zonoverschot (v0.92.0): regels {device, limit}, van
        # boven naar beneden. Leeg is de standaard: auto, boiler, batterij. Zie
        # `zon_regels` in planner.py.
        "solar_priority": [],
        # De voorrang bij planningen (v0.93.0): apparaat-ids van eerst naar
        # laatst, voor de ruimte op de aansluiting. Leeg is de standaard: auto,
        # accu, boiler. Zie `plan_regels` in planner.py.
        "plan_priority": [],
        # De marge onder de hoofdzekering in ampère, door de bewoner of de installateur gekozen
        # (v0.192.0). Leeg is de ondergrens die de coach altijd aanhield; lager dan die kan niet
        # (`hoofd_marge` in planner.py).
        "fuse_margin_amps": None,
        # What it aims for when it does act. Lowest cost reckons everything in
        # euros, which by itself already prefers using your own sun over
        # exporting it; "solar" insists on the sun even when buying would be
        # cheaper.
        # "Zware belasting" stond hier tot v0.52.0 als `load_alert`, met de
        # ontvangers erin. Sinds 06-09-2026 staat dat onder `notifications`,
        # in het tabje Meldingen; storage.py verhuist het één keer.
        # When an appliance may run. One entry per device, as a list rather
        # than a map keyed by device id: the storage prunes dictionaries
        # against these defaults, which would empty a free-form map on every
        # load. Nested dictionaries inside a list item are left alone, so the
        # shape of an entry is free.
        #
        # Three times, all optional and all meaning something different:
        # `not_before` is the earliest it may start, `start_by` the latest it
        # may start, `done_by` the moment it has to be finished. A customer who
        # only cares about one of them fills in one of them.
        #
        # At least one of the three is what turns "run this when power is
        # cheap" into a question with an answer. Without any of them the
        # cheapest moment is always later, so nothing would ever start.
        #
        # `per_day` swaps the single window for one per weekday, because
        # weekends are not weekdays.
        "schedules": [],
    },
    "devices": [],
    # Eigen ruimtes om de lijst Apparaten in te delen (v0.105.0): {id, name}, in
    # de volgorde waarin ze op het scherm staan. Een apparaat wijst er een aan met
    # `room`. Alleen voor die lijst; de coach zelf rekent er niet mee.
    "rooms": [],
    # Device ids the customer has released for steering right now: the
    # dishwasher is loaded and its door is shut, the car may charge. Kept as a
    # list rather than a map on purpose -- the storage prunes dictionaries
    # against these defaults, which would empty a free-form map on every load.
    #
    # It is state rather than configuration, but it belongs here all the same:
    # it has to survive a restart (a dishwasher stays loaded) and reach every
    # open panel over the same event.
    "ready_devices": [],
    # Welke daarvan de bewoner "nu starten" gaf in plaats van het goedkoopste
    # moment; altijd ook in `ready_devices`. De eigenaar op 13-09-2026: na de
    # klaar-tijd de keuze "ingeruimd en morgen starten" of "ingeruimd en nu
    # starten".
    "ready_now": [],
    # Which car is hanging on which charging point right now. State rather than
    # configuration, like `ready_devices`: it changes when somebody plugs in a
    # different car, it has to survive a restart, and whoever is standing in the
    # driveway is not an administrator. A list for the same reason as the rest:
    # storage.py prunes dictionaries against these defaults.
    "active_cars": [],
    # Wat de bewoner zelf heeft opgegeven over hoe vol zijn auto zit, voor auto's
    # die dat niet aan Home Assistant vertellen. Per opgave wordt de stand van de
    # kilowattuurteller van de laadpaal bewaard, want daarmee telt de coach zelf
    # verder en hoeft er niet elk uur opnieuw iets ingevuld te worden. Vervalt
    # zodra de kabel eruit gaat: het percentage hoorde bij die auto en die rit.
    "car_soc": [],
    # Wat een auto per band van tien procent aankan, in kW, zoals de coach dat
    # bij een echte beurt mat terwijl de auto zelf de rem was. Sommige auto's
    # nemen bovenin gas terug, en zonder dit rekent de klaar-tijdsom met het
    # tempo van de paal en is de auto 's ochtends niet vol. Per laadpunt en per
    # auto; storage.py snoeit op het laadpunt. Zie `_tempo_leren` in coach.py.
    "car_pace": [],
    # Het gemeten laadrendement per auto aan een paal (v0.94.0): {device, car,
    # eff, n}. Zie `_rendement_meten` in coach.py.
    "car_efficiency": [],
    # Welke fasen een auto aan een paal liet zien (v0.200.0): {device, car, three, one}: wanneer hij voor het eerst
    # op drie fasen laadde, en hoeveel beurten alleen op één. Zie `_fasetip` in coach.py.
    "car_phases": [],
    # Wat een auto per dag verbruikte, in procent van de accu (v0.212.0): {device, car, days: {datum: procent}},
    # over de laatste acht weken. Voor de slimme herinnering om hem aan te sluiten; zie `_async_autoverbruik`.
    "car_usage": [],
    # Hoe lang elke integratie na een opstart en na een herladen nodig had, in seconden (v0.217.0):
    # {source, startup: [...], reload: [...]}, de laatste vijf; None is niet binnen een kwartier.
    # Zie `_async_opstart_meten`.
    "startup_learned": [],
    # Wat de coach bij een echte beurt mat van een programma-apparaat: per
    # apparaat en per programma de duur, het verbruik, de piek en het verloop
    # (watt per vijf minuten vanaf de start), als lopend gemiddelde over de
    # laatste beurten. Wint van de tabel van de klant zodra hij er is. De eigenaar op
    # 06-09-2026: "dat gaan meten en dan die waardes in kunnen vullen." Zie
    # `_async_meting_bewaren` in coach.py en `met_metingen` in planner.py.
    "program_measured": [],
    # Op welke fase een apparaat hangt, gemeten (v0.301.0, fasetest.py): per apparaat de laatste waarnemingen en het
    # voorstel. Van de coach, niet van de bewoner: die kiest zelf bij Hangt op fase.
    "phase_measured": [],
    # Wat de coach van een boiler leerde door hem aan te zetten en te kijken:
    # het vermogen van het element, hoeveel er in een vol vat gaat, wat er per
    # uur uit gaat, wanneer hij voor het laatst vol was en wat er sindsdien in
    # ging. Per apparaat. De eigenaar op 19-09-2026: "alleen de switch invullen en
    # power invullen", de rest zelflerend. Zie `_one_boiler` in coach.py.
    "boiler_learned": [],
    # Wat de coach van de kamer van een airco leerde (v0.207.0): het verlies `k` (°C per
    # uur per °C verschil met buiten) en wat een kWh verwarmen of koelen doet, met het
    # aantal vensters erbij. Zie `_async_airco_leren` in coach.py en kamer.py.
    "airco_learned": [],
    # Wat de coach van een thuisbatterij bijhoudt, per apparaat: het gemeten
    # rendement, wanneer hij voor het laatst vol was (voor de wekelijkse volle
    # beurt), wat hij per dag verdiende (`earned_days`) en wat de zon die erin
    # ging per dag minder waard was dan zelf gebruikt (`solar_stored_days`, vanaf
    # `solar_stored_from`), allebei voor In geld in Historie. Zie `_one_batterij`
    # en `_async_regel` in coach.py.
    "battery_state": [],
    # Het dagverbruik van gas en water dat de coach bijhoudt voor de melding
    # bij abnormaal verbruik: per meter en per dag de m³, en per meter de
    # stand waarmee de dag begon. Lijsten, want `_prune` laat lijsten met rust.
    "usage_days": [],
    # Welke sensoren de sensorwacht al als stil gemeld heeft (v0.98.0): {entity,
    # at}. Zodat een sensor die echt weg is na een herstart niet opnieuw een
    # kritieke melding geeft. Zie `_async_sensorwacht` in coach.py.
    "sensor_quiet": [],
    "usage_start": [],
    # De knoppen van de bewoner per laadpunt: een akkoord, snelladen, een pauze.
    # Opdrachten van een mens, dus ze horen een herstart van Home Assistant te
    # overleven. Ze gelden voor de sessie die er dan hangt: de kabel eruit wist
    # ze, en na twaalf uur zonder toezicht vervallen ze vanzelf.
    "sessions": [],
    "thresholds": {
        # Zelfbenutting in percent: below `low` is bad, above `high` is good.
        "self_use": {"low": 30, "high": 70},
        # Energy price in euro per kWh: below `low` is good, above `high` is bad.
        # `relative` (v0.133.1): de kleuren naar alle bekende prijzen in plaats
        # van deze grenzen; zie `prijsGrenzen` in format.js.
        "price": {"low": 0.20, "high": 0.30, "relative": False},
    },
    # Historie (v0.132.0): de maand waarin een jaar begint, zodat het jaar kan
    # gelijklopen met het contract. Uit de voorbeelden van de eigenaar op
    # 19-10-2026 (een andere energie-app met een startmaand). 1 is januari.
    "history": {"year_start_month": 1},
}

# Apparaten met een programma die de coach start. De eigenaar op 06-09-2026: eerst
# alleen de vaatwasser. Hier en niet in coach.py, omdat de opslag ze ook nodig heeft: een beurt
# van zo'n apparaat is een "programma" en geen laadbeurt.
PROGRAMMA_TYPES = ("vaatwasser", "wasmachine", "droger")

# Wat een laadtempo minstens moet zijn om er een te heten: zes ampère op één
# fase, de laagste stand die een paal kan leveren. Wat daaronder gemeten wordt
# komt van een auto die stilstaat of van een sensor die achterloopt; thuis
# kwam er op 17-09-2026 0,1 kW in de opslag en daarmee rekende de
# klaar-tijdregel twintig uur voor één band. Hier en niet in coach.py, omdat de
# opslag zulke rijen ook opruimt. Zie `_tempo_leren` en `_tempo_uit`.
TEMPO_ONDERGRENS = 6 * 230.0 / 1000.0

# De bovengrens van de vakantiestand als de installateur er geen invulde, in
# procent. De coach rekent ermee (`_vakantie`) en de sensor van de batterij
# toont hem (`vakantie_max`), dus allebei hier vandaan.
HOLIDAY_MAX_DEFAULT = 50

# Met hoeveel van de vorige dagen de lekmelding een dag gas vergelijkt (v0.157.0). Gas volgt het
# seizoen, dus een week en geen dertig dagen; water vergelijkt met alles wat er bewaard is.
GAS_VERGELIJK_DAGEN = 7

# Hoeveel bijladen van het net minstens moet opleveren, in euro, als de bewoner niets invult
# (v0.160.0). De eigenaar op 26-10-2026; een keuze, geen meting. Zie `min_winst` in batterij.py.
BIJLADEN_MIN_WINST = 0.05
