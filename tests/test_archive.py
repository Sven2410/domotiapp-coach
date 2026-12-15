"""Proeven op de eigen geschiedenis: het kwartier, de piek en het gemiddelde.

Alleen het denkwerk, dus zonder Home Assistant en zonder schijf. Wat hier
getoetst wordt is de rekenkant van `archive.py`: hoe een reeks metingen in
kwartierregels valt, en of het gemiddelde naar tijd weegt en niet naar aantal.

Dat laatste is de kern. Hoe vaak een sensor zich meldt verschilt per klant: de
ene slimme meter elke seconde, de volgende elke dertig seconden. Zou het
gemiddelde per meting tellen, dan zou hetzelfde huis bij twee klanten een ander
getal opleveren, en dat is precies het soort verzonnen getal dat hier niet in
hoort.

    python tests/test_archive.py
"""

import datetime as dt
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

if sys.version_info < (3, 11):
    print("Deze proeven willen Python 3.11 of nieuwer; "
          f"dit is {sys.version_info.major}.{sys.version_info.minor}.")
    sys.exit(1)

# archive.py importeert Home Assistant. Voor het rekenwerk is dat niet nodig, dus
# de module wordt hier los geladen met de handvol namen die hij eruit gebruikt
# nagemaakt, en zonder `__init__.py` te draaien. Dezelfde aanpak als in
# test_coach.py.
import importlib.util
import types

BRON = pathlib.Path(__file__).resolve().parent.parent / "custom_components" / "domotiapp_coach"

ha = types.ModuleType("homeassistant")
core = types.ModuleType("homeassistant.core")
core.HomeAssistant = type("HomeAssistant", (), {})
core.Event = type("Event", (), {})
core.State = type("State", (), {})
core.callback = lambda func: func

helpers = types.ModuleType("homeassistant.helpers")
gebeurtenis = types.ModuleType("homeassistant.helpers.event")
gebeurtenis.async_track_state_change_event = lambda *a, **k: (lambda: None)
gebeurtenis.async_track_time_interval = lambda *a, **k: (lambda: None)
starthulp = types.ModuleType("homeassistant.helpers.start")
starthulp.async_at_started = lambda *a, **k: (lambda: None)
opslag = types.ModuleType("homeassistant.helpers.storage")
opslag.Store = type("Store", (), {"__init__": lambda self, *a, **k: None})

util = types.ModuleType("homeassistant.util")
dtutil = types.ModuleType("homeassistant.util.dt")
dtutil.now = lambda: dt.datetime.now()
dtutil.utcnow = lambda: dt.datetime.now(dt.timezone.utc)
dtutil.parse_datetime = lambda w: dt.datetime.fromisoformat(w)
dtutil.utc_from_timestamp = lambda ts: dt.datetime.fromtimestamp(ts, dt.timezone.utc)
dtutil.as_utc = lambda m: m.astimezone(dt.timezone.utc)
dtutil.DEFAULT_TIME_ZONE = dt.datetime.now().astimezone().tzinfo
# Zoals Home Assistant het doet: een tijd met zone naar lokale tijd, en een
# naieve tijd als UTC lezen.
dtutil.as_local = lambda m: m.astimezone() if m.tzinfo else m
util.dt = dtutil

sys.modules.update({
    "homeassistant": ha,
    "homeassistant.core": core,
    "homeassistant.helpers": helpers,
    "homeassistant.helpers.event": gebeurtenis,
    "homeassistant.helpers.start": starthulp,
    "homeassistant.helpers.storage": opslag,
    "homeassistant.util": util,
    "homeassistant.util.dt": dtutil,
})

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
laad("units")
laad("storage")
archive = laad("archive")

GOED = 0
FOUT = 0


def controle(naam, gelukt, uitleg=""):
    global GOED, FOUT
    if gelukt:
        GOED += 1
    else:
        FOUT += 1
        print(f"  FOUT  {naam}: {uitleg}")


def t(uur, minuut, seconde=0):
    return dt.datetime(2026, 8, 28, uur, minuut, seconde)


print("=== 1. het kwartier waar een moment in valt ===")
# Sinds v0.139.1 geeft bucket_start het kwartier in UTC; hetzelfde moment, dus gelijk.
controle("14:07 hoort bij 14:00", archive.bucket_start(t(14, 7)) == archive._utc(t(14, 0)))
controle("14:15 begint zelf een kwartier", archive.bucket_start(t(14, 15)) == archive._utc(t(14, 15)))
controle("14:59 hoort bij 14:45", archive.bucket_start(t(14, 59)) == archive._utc(t(14, 45)))


print("=== 2. het gemiddelde weegt naar tijd, niet naar aantal metingen ===")
# Dezelfde werkelijkheid, twee meters. De ene meldt elke minuut, de andere elke
# vijf. Vijf minuten 1000 W en tien minuten 100 W: het gewogen gemiddelde is
# (5*1000 + 10*100) / 15 = 400 W. Bij tellen per meting zou de snelle meter iets
# heel anders geven dan de trage, en dat is precies wat er niet mag gebeuren.
def loop(stap_minuten):
    meter = archive._Meter("sensor.proef")
    minuut = 0
    while minuut < 15:
        meter.meet(t(14, 0) + dt.timedelta(minutes=minuut),
                   1000.0 if minuut < 5 else 100.0)
        minuut += stap_minuten
    meter.tot(t(14, 15))
    return meter.oogst()


for stap in (1, 5):
    rijen = loop(stap)
    controle(f"om de {stap} min: precies een kwartier", len(rijen) == 1, f"{rijen}")
    start, laagste, piek, gemiddeld, seconden = rijen[0]
    controle(f"om de {stap} min: het gemiddelde is 400 W",
             abs(gemiddeld - 400.0) < 1e-6, f"{gemiddeld}")
    controle(f"om de {stap} min: de piek is 1000 W", piek == 1000.0, f"{piek}")
    controle(f"om de {stap} min: het laagste is 100 W", laagste == 100.0, f"{laagste}")
    controle(f"om de {stap} min: het hele kwartier is gedekt",
             abs(seconden - 900.0) < 1e-6, f"{seconden}")

print(f"  meldsnelheid maakt niet uit: {loop(1)[0][3]:.0f} W tegen {loop(5)[0][3]:.0f} W")


print("=== 3. een piek van een seconde overleeft het kwartier ===")
# Waar het hele ding om begonnen is. Een kwartier rustig op 200 W met één
# seconde 9000 W erin: het gemiddelde merkt daar bijna niets van, de piek staat
# er onverkort in.
meter = archive._Meter("sensor.proef")
meter.meet(t(14, 0), 200.0)
meter.meet(t(14, 7, 30), 9000.0)
meter.meet(t(14, 7, 31), 200.0)
meter.tot(t(14, 15))
rijen = meter.oogst()
_, laagste, piek, gemiddeld, _ = rijen[0]
print(f"  een seconde 9000 W: piek {piek:.0f} W, gemiddeld {gemiddeld:.1f} W")
controle("de piek van een seconde staat er", piek == 9000.0, f"{piek}")
controle("het gemiddelde blijft er bijna gelijk van",
         abs(gemiddeld - (200.0 + 8800.0 / 900.0)) < 1e-6, f"{gemiddeld}")
controle("en het laagste ook", laagste == 200.0, f"{laagste}")


print("=== 4. een meting die blijft staan vult meerdere kwartieren ===")
# Een sensor die een uur lang hetzelfde meldt hoort in vier regels te staan.
# Zonder dit zou een rustige nacht één regel opleveren en zou het rapport over
# die nacht niets te tekenen hebben.
meter = archive._Meter("sensor.proef")
meter.meet(t(14, 0), 500.0)
meter.tot(t(15, 0))
rijen = meter.oogst()
controle("een uur stilte geeft vier kwartieren", len(rijen) == 4, f"{len(rijen)}")
controle("die allemaal 500 W zeggen",
         all(abs(r[3] - 500.0) < 1e-6 for r in rijen), f"{rijen}")
controle("en die op de kwartieren beginnen",
         [r[0] for r in rijen] == [archive._utc(t(14, m)) for m in (0, 15, 30, 45)],
         f"{[r[0] for r in rijen]}")

print("=== 5. stilte is geen gat, maar wegvallen wel ===")
# Veel sensoren melden alleen bij verandering: een laadpaal die niet laadt meldt
# uren niets. Zou stilte als een gat gelden, dan kwam een rustige nacht half leeg
# in de opslag. Een sensor die werkelijk wegvalt zegt dat zelf.
meter = archive._Meter("sensor.proef")
meter.meet(t(14, 0), 800.0)
meter.tot(t(18, 0))
rijen = meter.oogst()
gedekt = sum(r[4] for r in rijen)
print(f"  vier uur zwijgen op 800 W: {len(rijen)} kwartieren, {gedekt:.0f} seconden")
controle("vier uur stilte geeft zestien volle kwartieren", len(rijen) == 16,
         f"{len(rijen)}")
controle("en die zijn helemaal gedekt", abs(gedekt - 4 * 3600) < 1e-6, f"{gedekt}")
controle("allemaal op 800 W", all(abs(r[3] - 800.0) < 1e-6 for r in rijen))

# Een minuut gemeten, tien minuten weg, vier minuten weer terug: van het
# kwartier is dan vijf minuten gedekt en niet vijftien.
meter = archive._Meter("sensor.proef")
meter.meet(t(14, 0), 800.0)
meter.verloren(t(14, 1))
meter.meet(t(14, 11), 800.0)
meter.tot(t(14, 15))
rijen = meter.oogst()
gedekt = rijen[0][4] if rijen else 0
print(f"  een gat van tien minuten: {gedekt:.0f} van de 900 seconden gedekt")
controle("na 'onbeschikbaar' telt de tijd niet meer mee",
         bool(rijen) and abs(gedekt - 300.0) < 1e-6, f"{rijen}")
controle("dus het gat is te zien in plaats van weggerekend", gedekt < 900.0,
         f"{gedekt}")


print("=== 6. wat er gevolgd wordt komt uit de instellingen ===")
# Geen lijst in de code, want dan zou een apparaat dat de klant koppelt er niet
# in komen. Precies wat hij zelf heeft ingevuld, en niets erbuiten.
instellingen = {
    "sources": {
        "grid_import": "sensor.afname",
        "grid_export": "sensor.teruglevering",
        "grid_signed": "",
        "solar": "sensor.zon",
        "solar_extra": ["sensor.zon2", ""],
    },
    "devices": [
        {"id": "d1", "entity": "sensor.laadpaal"},
        {"id": "d2", "entity": "sensor.warmtepomp"},
        {"id": "d3", "entity": ""},
    ],
}
volgt = archive.Archive._wat_volgen(instellingen)
controle("het net, de zon (elke omvormer) en elk gekoppeld apparaat",
         volgt == {"sensor.afname", "sensor.teruglevering", "sensor.zon", "sensor.zon2",
                   "sensor.laadpaal", "sensor.warmtepomp"}, f"{sorted(volgt)}")
controle("en een leeg veld levert geen sensor op", "" not in volgt, f"{sorted(volgt)}")


print("=== 7. wat twee jaar aan regels kost ===")
# Geen proef op de code maar op de belofte: 96 regels per dag per sensor.
per_dag = int(dt.timedelta(days=1) / archive.BUCKET)
totaal = per_dag * archive.KEEP.days
print(f"  {per_dag} regels per dag, {totaal:,} voor de hele bewaartermijn"
      .replace(",", "."))
controle("een kwartier geeft 96 regels per dag", per_dag == 96, f"{per_dag}")
controle("en de bewaartermijn is twee jaar", archive.KEEP.days == 730,
         f"{archive.KEEP.days}")

print("=== 8. de inhaalslag: vijfminutenblokjes worden kwartieren ===")
# Bij de eerste keer wordt overgenomen wat Home Assistant zelf nog heeft, zodat
# de geschiedenis niet pas begint op de dag dat de klant bijwerkt. Drie blokjes
# van vijf minuten zijn samen een kwartier.
#
# Deze samenvatting is op 28-08-2026 naast de uurstatistiek van Home Assistant
# gelegd bij een echte installatie: piek, laagste en gemiddelde kwamen tot op de
# decimaal overeen. Die meting staat in de privénotities; hier staan verzonnen
# getallen omdat de meterstanden van een klant niet in een publieke repo horen.
def ms(minuut, laag, hoog, gem):
    return {"start": t(14, minuut), "min": laag, "max": hoog, "mean": gem}


blokjes = {"sensor.proef": [
    ms(0, 100.0, 900.0, 300.0),
    ms(5, 50.0, 400.0, 200.0),
    ms(10, 200.0, 1500.0, 400.0),
    ms(15, 0.0, 100.0, 60.0),
]}
kwartieren = archive.Archive.kwartieren_uit_blokjes(blokjes)
controle("vier blokjes geven twee kwartieren", len(kwartieren) == 2,
         f"{len(kwartieren)}")
_, _, laagste, piek, gemiddeld, seconden = kwartieren[0]
print(f"  eerste kwartier: laag {laagste:.0f}, piek {piek:.0f}, "
      f"gemiddeld {gemiddeld:.0f}, {seconden:.0f} s")
controle("de piek is de hoogste van de drie", piek == 1500.0, f"{piek}")
controle("het laagste is de laagste van de drie", laagste == 50.0, f"{laagste}")
controle("het gemiddelde is het gemiddelde van de drie",
         abs(gemiddeld - 300.0) < 1e-9, f"{gemiddeld}")
controle("en drie blokjes dekken een heel kwartier", seconden == 900.0, f"{seconden}")
controle("het losse blokje staat er als een kwart kwartier",
         kwartieren[1][5] == 300.0, f"{kwartieren[1]}")

# Een blokje zonder gemiddelde is geen meting en telt niet mee.
leeg = {"sensor.proef": [ms(0, 1.0, 2.0, None), ms(5, 50.0, 400.0, 200.0)]}
uit = archive.Archive.kwartieren_uit_blokjes(leeg)
controle("een blokje zonder gemiddelde wordt overgeslagen",
         len(uit) == 1 and uit[0][5] == 300.0, f"{uit}")

print("=== 8b. gaten rond een herstart: ontbrekende en halve kwartieren aanvullen ===")
# In de klantwoning raakte op 05-09-2026 bij vijf herstarten zes van de vijftig
# kilowattuur van een laadbeurt kwijt: kwartier 10:30 ontbrak, 13:45 had 44
# seconden. Na de start zoekt het archief zulke kwartieren op en vult ze uit
# de vijfminutenblokken van de recorder, maar alleen als die meer dekken.
van8b = t(10, 0)
tot8b = t(11, 0)
bestaand8b = {
    ("sensor.proef", int(t(10, 0).timestamp())): 900.0,
    ("sensor.proef", int(t(10, 15).timestamp())): 900.0,
    # 10:30 ontbreekt helemaal
    ("sensor.proef", int(t(10, 45).timestamp())): 44.0,
}
gaten8b = archive.Archive.gaten(["sensor.proef"], bestaand8b, van8b, tot8b)
print(f"  gaten: {sorted(dt.datetime.fromtimestamp(s).strftime('%H:%M') for _, s in gaten8b)}")
controle("een ontbrekend en een half kwartier zijn gaten, volle niet",
         {dt.datetime.fromtimestamp(s).strftime("%H:%M") for _, s in gaten8b} == {"10:30", "10:45"},
         f"{gaten8b}")
def ms10(minuut, gem):
    return {"start": t(10, minuut), "min": gem, "max": gem, "mean": gem}
rijen8b = archive.Archive.kwartieren_uit_blokjes({"sensor.proef": [
    ms10(15, 300.0), ms10(30, 300.0), ms10(35, 300.0), ms10(40, 300.0), ms10(45, 300.0),
]})
aan8b = archive.Archive.aanvullingen(gaten8b, bestaand8b, rijen8b)
print(f"  aanvullingen: {[(dt.datetime.fromtimestamp(r[1]).strftime('%H:%M'), r[5]) for r in aan8b]}")
controle("10:30 komt er vol bij en 10:45 wordt 300 s in plaats van 44",
         sorted((dt.datetime.fromtimestamp(r[1]).strftime("%H:%M"), r[5]) for r in aan8b)
         == [("10:30", 900.0), ("10:45", 300.0)], f"{aan8b}")
controle("een kwartier dat al vol was blijft met rust",
         all(dt.datetime.fromtimestamp(r[1]).strftime("%H:%M") != "10:15" for r in aan8b), "")
kort8b = archive.Archive.aanvullingen(gaten8b, {**bestaand8b, ("sensor.proef", int(t(10, 45).timestamp())): 600.0}, rijen8b)
controle("en een blokje dat minder dekt dan wat er al staat vervangt niets",
         all(dt.datetime.fromtimestamp(r[1]).strftime("%H:%M") != "10:45" for r in kort8b), f"{kort8b}")

print("=== 9. de recorder telt in seconden, niet in milliseconden ===")
# Deze proef bestaat omdat het bij de eerste klant precies hier misging. Het
# websocketcommando van Home Assistant geeft `start` in milliseconden, de
# Python-API in seconden. Die vorm had ik overgenomen, en dus kwamen alle
# kwartieren in januari 1970 terecht; de eerste opruimronde veegde ze weg en er
# stond nul in de opslag zonder dat er iets fout leek te gaan.
sec = dt.datetime(2026, 8, 28, 14, 0).timestamp()
uit = archive.Archive.kwartieren_uit_blokjes(
    {"sensor.proef": [{"start": sec, "min": 10.0, "max": 90.0, "mean": 50.0}]}
)
controle("een tijdstempel in seconden landt op het goede kwartier",
         bool(uit) and uit[0][1] == int(sec), f"{uit}")
if uit:
    print(f"  {sec:.0f} -> {dt.datetime.fromtimestamp(uit[0][1]):%d-%m-%Y %H:%M}")

# En de ondergrens vangt de fout die dit was, mocht hij ooit terugkomen.
in_ms = {"sensor.proef": [{"start": sec * 1000 / 1_000_000, "min": 1.0, "max": 2.0,
                           "mean": 1.5}]}
controle("een tijdstempel uit 1970 wordt niet weggeschreven",
         archive.Archive.kwartieren_uit_blokjes(in_ms) == [],
         f"{archive.Archive.kwartieren_uit_blokjes(in_ms)}")

print("=== 10. de wintertijd: het uur van 02:00 twee keer, elk zijn eigen kwartieren (v0.139.1) ===")
# De eigenaar op 19-10-2026: "ik wil dat je sowieso rekening houd met de zomer en
# wintertijd. Dat moet allemaal vanzelf gaan." Op 25-10-2026 gaat in Nederland om 01:00 UTC
# de klok van 03:00 terug naar 02:00. Tot v0.139.1 rekende de opslag in naïeve lokale tijd:
# het hele tweede uur kwam in één kwartier van 75 minuten.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from zomertijd import AMSTERDAM, UTC  # noqa: E402

oud_utc, oud_zone = dtutil.as_utc, dtutil.DEFAULT_TIME_ZONE
# Zoals Home Assistant: een naïeve tijd is de lokale tijd, met fold voor het herhaalde uur.
dtutil.DEFAULT_TIME_ZONE = AMSTERDAM
dtutil.as_utc = lambda m: m.astimezone(UTC) if m.tzinfo else m.replace(tzinfo=AMSTERDAM).astimezone(UTC)
try:
    z = lambda u, m: dt.datetime(2026, 10, 25, u, m, tzinfo=UTC)
    meter10 = archive._Meter("sensor.proef")
    meter10.meet(z(0, 50), 1000.0)      # 02:50 zomertijd
    meter10.meet(z(1, 10), 2000.0)      # 02:10 wintertijd: de klok ging terug
    meter10.tot(z(2, 5))                # 03:05
    rijen10 = meter10.oogst()
    starts10 = [r[0].strftime("%H:%MZ") for r in rijen10]
    print(f"  kwartieren: {[(s, round(r[4])) for s, r in zip(starts10, rijen10)]}")
    controle("elk kwartier apart, ook het herhaalde uur",
             starts10 == ["00:45Z", "01:00Z", "01:15Z", "01:30Z", "01:45Z"], f"{starts10}")
    controle("geen kwartier langer dan 900 seconden", all(r[4] <= 900.0 for r in rijen10), f"{rijen10}")
    controle("de waarde van na de klokwissel in de kwartieren erna",
             abs(rijen10[2][3] - 2000.0) < 1e-6 and abs(rijen10[1][3] - (1000 * 600 + 2000 * 300) / 900) < 1e-6, f"{rijen10}")

    # Dezelfde nacht met naïeve lokale tijden, zoals een aanroeper ze kan geven: fold houdt
    # de twee keer 02:10 uit elkaar.
    meter10b = archive._Meter("sensor.proef")
    meter10b.meet(dt.datetime(2026, 10, 25, 2, 50), 1000.0)
    meter10b.meet(dt.datetime(2026, 10, 25, 2, 10, fold=1), 2000.0)
    meter10b.tot(dt.datetime(2026, 10, 25, 3, 5))
    controle("naïeve lokale tijden met fold geven hetzelfde",
             [(r[0], r[4]) for r in meter10b.oogst()] == [(r[0], r[4]) for r in rijen10])

    # Uit de recorder: blokjes van vijf minuten over beide uren van 02:00.
    blokjes10 = [{"start": z(0, 0).timestamp() + 300 * i, "mean": 100.0 + i, "min": 0, "max": 500}
                 for i in range(24)]
    uit10 = archive.Archive.kwartieren_uit_blokjes({"sensor.proef": blokjes10})
    controle("uit de recorder: acht kwartieren van 900 seconden, niet vier van 1800",
             len(uit10) == 8 and all(r[5] == 900.0 for r in uit10) and len({r[1] for r in uit10}) == 8,
             f"{[(r[1], r[5]) for r in uit10]}")

    # Een dag van 25 uur heeft 100 kwartieren, en elk is een kandidaat als hij leeg is.
    van10 = dt.datetime(2026, 10, 25, 0, 0)            # middernacht in Amsterdam
    tot10 = dt.datetime(2026, 10, 26, 0, 0)
    gaten10 = archive.Archive.gaten(["sensor.proef"], {}, van10, tot10)
    controle("25-10 heeft 100 kwartieren", len(gaten10) == 100, f"{len(gaten10)}")
    gaten10b = archive.Archive.gaten(["sensor.proef"], {}, dt.datetime(2027, 3, 28), dt.datetime(2027, 3, 29))
    controle("28-03-2027 heeft er 92", len(gaten10b) == 92, f"{len(gaten10b)}")
finally:
    dtutil.as_utc, dtutil.DEFAULT_TIME_ZONE = oud_utc, oud_zone

print("=== 11. de fasen van de lastbewaker per kwartier, ook over een herstart (v0.180.0) ===")
# Een bewoner in een klantwoning wilde op 29-10-2026 weten of een aansluiting van 3x25 A
# past. Dat hangt af van elke fase apart, en de opslag bewaarde ze niet.
fasen11 = {
    "sources": {**instellingen["sources"], "phases_enabled": True, "phases": {
        "l1": {"current": "sensor.l1_a", "power": "sensor.l1_w", "voltage": "sensor.l1_v"},
        "l2": {"current": "", "power": "sensor.l2_w", "voltage": "sensor.l2_v"},
        "l3": {"current": "", "power": "sensor.l3_w", "voltage": ""},
    }},
    "devices": [],
}
volgt11 = archive.Archive._wat_volgen(fasen11)
controle("de stroom als die er is, anders het vermogen en de spanning",
         {"sensor.l1_a", "sensor.l2_w", "sensor.l2_v", "sensor.l3_w"} <= volgt11
         and not {"sensor.l1_w", "sensor.l1_v"} & volgt11 and "" not in volgt11, f"{sorted(volgt11)}")
uit11 = archive.Archive._wat_volgen({**fasen11, "sources": {**fasen11["sources"], "phases_enabled": False}})
controle("zonder het vinkje van de fasen geen fasen", not any("sensor.l" in e for e in uit11), f"{sorted(uit11)}")


def staat11(waarde, eenheid):
    toestand = core.State()
    toestand.state, toestand.attributes = str(waarde), {"unit_of_measurement": eenheid}
    return toestand


# Een stroom in A en een spanning in V gaan zoals ze zijn de opslag in, een vermogen in kW als watt.
meter11 = archive._Meter("sensor.l1_a")
archive.Archive._verwerk(meter11, staat11(23.5, "A"), t(19, 0))
archive.Archive._verwerk(meter11, staat11(31.2, "A"), t(19, 4))
# Home Assistant gaat om 19:07 uit; bij het stoppen schrijft hij het halve kwartier weg.
meter11.verloren(t(19, 7))
meter11._sluit()
voor11 = meter11.oogst()
# Na de herstart, om 19:09, meet een nieuwe meter verder.
na11 = archive._Meter("sensor.l1_a")
archive.Archive._verwerk(na11, staat11(12.0, "A"), t(19, 9))
na11.tot(t(19, 30))
na11 = na11.oogst()
print(f"  voor de herstart {voor11}, erna {na11}")
controle("een stroom in ampere blijft ampere", voor11 and voor11[0][2] == 31.2 and voor11[0][1] == 23.5, f"{voor11}")
controle("het halve kwartier voor de herstart is bewaard, met zijn eigen seconden",
         voor11 and voor11[0][4] == 420.0, f"{voor11}")
controle("en erna gaat de opslag gewoon door, op ampere",
         len(na11) == 2 and na11[0][4] == 360.0 and na11[1][4] == 900.0 and na11[1][3] == 12.0, f"{na11}")
kw11 = archive._Meter("sensor.l3_w")
archive.Archive._verwerk(kw11, staat11(5.75, "kW"), t(19, 0))
controle("een fasevermogen in kW wordt watt", kw11.waarde == 5750.0, f"{kw11.waarde}")

print("=== 12. de piek van een fase is wat tien seconden aanhield, niet één melding (v0.182.0) ===")
# Thuis op 29-10-2026 om 19:05:56 meldde de slimme meter één keer 41 A op L1, twee seconden lang,
# terwijl hetzelfde bericht 282 W gaf. De kaart Per fase zei "Hoogste piek 41,0 A".
def fase12(meldingen, vast=archive.FASE_VAST, tot=None):
    """meldingen: (seconden na 19:00, ampere); geeft de kwartieren."""
    meter = archive._Meter("sensor.l1_a", vast=vast)
    for sec, amps in meldingen:
        meter.meet(t(19, 0) + dt.timedelta(seconds=sec), amps)
    meter.tot(tot or t(19, 15))
    return meter.oogst()


# Elke twee seconden een melding, 1 of 2 A, en om 19:05:56 één keer 41 A.
thuis12 = [(s, 41.0 if s == 356 else (5.0 if s == 358 else (1.0 if s % 4 else 2.0))) for s in range(0, 900, 2)]
r12 = fase12(thuis12)
oud12 = fase12(thuis12, vast=0.0)
print(f"  thuis: piek {r12[0][2]}, laagste {r12[0][1]}, gemiddeld {r12[0][3]:.2f}; zonder venster piek {oud12[0][2]}")
controle("één melding van 41 A is geen piek", r12 and r12[0][2] <= 5.0, f"{r12}")
controle("laagste, gemiddeld en piek in die volgorde", r12[0][1] <= r12[0][3] <= r12[0][2], f"{r12}")
controle("zonder het venster (net, zon, apparaten) blijft de secondepiek", oud12[0][2] == 41.0, f"{oud12}")
controle("het gemiddelde verandert niet", abs(r12[0][3] - oud12[0][3]) < 1e-9, f"{r12} {oud12}")

# Een echte belasting: een minuut 30 A, met een meter die elke seconde meldt.
echt12 = [(s, 30.0 if 300 <= s < 360 else 2.0) for s in range(0, 900)]
controle("een minuut op 30 A is een piek van 30 A", fase12(echt12)[0][2] == 30.0, f"{fase12(echt12)}")
# Een P1 die elke seconde een ander getal meldt: de piek is het hoogste niveau van tien seconden.
ruis12 = [(s, (29.0, 30.0, 31.0, 30.0)[s % 4] if 300 <= s < 360 else 2.0) for s in range(0, 900)]
controle("een stroom die elke seconde wisselt rond 30 A: piek 29 A, niet 31",
         fase12(ruis12)[0][2] == 29.0, f"{fase12(ruis12)}")
# Een meter die elke dertig seconden meldt: elke waarde houdt dertig seconden aan.
traag12 = [(0, 10.0), (30, 32.0), (60, 12.0)]
controle("een meter van dertig seconden: de piek is gewoon zijn melding", fase12(traag12)[0][2] == 32.0, f"{fase12(traag12)}")
# Precies tien seconden telt, negen niet.
controle("tien seconden telt, negen niet",
         fase12([(0, 2.0), (100, 30.0), (110, 2.0)])[0][2] == 30.0 and fase12([(0, 2.0), (100, 30.0), (109, 2.0)])[0][2] < 3.0)
# Over een kwartiergrens: het venster loopt door, en de piek komt bij het kwartier waarin het vol raakte.
grens12 = fase12([(0, 2.0), (895, 30.0), (906, 2.0)], tot=t(19, 30))
controle("over de kwartiergrens heen: de piek in het kwartier waarin de tien seconden vol waren",
         grens12[0][2] < 3.0 and grens12[1][2] == 30.0, f"{grens12}")

# Een herstart halverwege: voor de stop een minuut 30 A, erna 12 A.
voor12 = archive._Meter("sensor.l1_a", vast=archive.FASE_VAST)
for s in range(0, 420):
    voor12.meet(t(19, 0) + dt.timedelta(seconds=s), 30.0 if s >= 360 else 3.0)
voor12.verloren(t(19, 7))
voor12._sluit()
voor12 = voor12.oogst()
na12 = archive._Meter("sensor.l1_a", vast=archive.FASE_VAST)
for s in range(540, 900):
    na12.meet(t(19, 0) + dt.timedelta(seconds=s), 12.0 if s != 600 else 40.0)
na12.tot(t(19, 15))
na12 = na12.oogst()
print(f"  herstart: voor {voor12}, na {na12}")
controle("voor de stop: de minuut op 30 A is bewaard", voor12 and voor12[0][2] == 30.0 and voor12[0][4] == 420.0, f"{voor12}")
controle("na de herstart: 12 A, en de losse 40 A niet", na12 and 12.0 <= na12[0][2] < 13.0, f"{na12}")
# Een kwartier waarin maar vijf seconden gedekt is: het gemiddelde, geen losse melding.
kort12 = archive._Meter("sensor.l1_a", vast=archive.FASE_VAST)
kort12.meet(t(19, 14, 55), 38.0)
kort12.verloren(t(19, 15))
kort12._sluit()
controle("vijf seconden gedekt: piek en laagste zijn het gemiddelde", kort12.oogst()[0][1:4] == (38.0, 38.0, 38.0))

# Uit de recorder: voor een fase het hoogste vijfminutengemiddelde, voor de rest de max.
blok12 = [{"start": t(17, 0).replace(tzinfo=dt.timezone.utc).timestamp() + 300 * i, "mean": m, "min": 1.0, "max": 41.0}
          for i, m in enumerate((2.0, 6.0, 3.0))]
uit12 = {r[0]: r for r in archive.Archive.kwartieren_uit_blokjes({"sensor.l1_a": blok12, "sensor.net": blok12}, {"sensor.l1_a"})}
controle("uit de recorder: bij een fase de piek uit de gemiddelden", uit12["sensor.l1_a"][2:4] == (2.0, 6.0), f"{uit12}")
controle("en bij een andere sensor de max zoals altijd", uit12["sensor.net"][2:4] == (1.0, 41.0), f"{uit12}")
controle("welke sensoren een fase zijn", archive.Archive._fase_sensoren(fasen11) == {"sensor.l1_a", "sensor.l2_w", "sensor.l2_v", "sensor.l3_w"},
         f"{archive.Archive._fase_sensoren(fasen11)}")

print("=== 13. een sensor die later in de coach komt krijgt zijn eigen inhaalslag (v0.247.0) ===")
# In de klantwoning op 23-11-2026: drie dagen na een herstart kwam er een stekker bij in de
# coach, en dezelfde seconde stond in het systeemlog "de inhaalslag is opgegeven", zonder één
# poging. De nieuwe sensor erfde de klok van de start.
import asyncio
from pathlib import Path  # noqa: E402
import logging  # noqa: E402


class _Hass13:
    def __init__(self):
        self.data = {}
        self.config = types.SimpleNamespace(path=lambda naam: naam)
        self.states = types.SimpleNamespace(get=lambda e: None)

    async def async_add_executor_job(self, functie, *args):
        return functie(*args)


class _Store13:
    def __init__(self):
        self.settings = {"sources": {"grid_import": "sensor.afname"}, "devices": []}

    async def async_load(self):
        return self.settings


class _Log13(logging.Handler):
    def __init__(self):
        super().__init__()
        self.regels = []

    def emit(self, record):
        self.regels.append(record.getMessage())


def _archief13(recorder_faalt=False):
    """Een archief zonder schijf: alles leeg, en de recorder geeft één kwartier per sensor."""
    arch = archive.Archive(_Hass13())
    arch._zonder_regels = lambda ids: list(ids)
    arch.geschreven = []
    arch._schrijf = lambda rijen, opruimen, nu: arch.geschreven.extend(rijen)
    arch.pogingen = []

    async def uit_recorder(ids, nu):
        arch.pogingen.append((list(ids), nu))
        if recorder_faalt:
            raise RuntimeError("recorder nog niet zover")
        return [(e, int(nu.timestamp()) - 900, 1.0, 2.0, 1.5, 900.0) for e in ids]

    arch._async_uit_recorder = uit_recorder
    return arch


opslag13 = _Store13()
oud_store13, oud_nu13 = archive.async_get_store, dtutil.utcnow
archive.async_get_store = lambda hass: opslag13
log13 = _Log13()
archive._LOGGER.addHandler(log13)
try:
    start13 = dt.datetime(2026, 11, 20, 17, 5, tzinfo=dt.timezone.utc)
    klok13 = [start13]
    dtutil.utcnow = lambda: klok13[0]

    arch13 = _archief13()
    asyncio.run(arch13._async_volg())
    controle("bij de start: de sensor van het net ingehaald",
             [r[0] for r in arch13.geschreven] == ["sensor.afname"] and not arch13._inhalen, f"{arch13.geschreven}")

    # Drie dagen later komt er een stekker bij.
    klok13[0] = start13 + dt.timedelta(days=2, hours=16, minutes=41)
    opslag13.settings = {**opslag13.settings, "devices": [{"id": "d1", "entity": "sensor.stekker"}]}
    asyncio.run(arch13._async_volg())
    print(f"  pogingen: {[(ids, n.strftime('%d-%m %H:%M')) for ids, n in arch13.pogingen]}")
    controle("de nieuwe stekker wordt uit de recorder gehaald",
             [r[0] for r in arch13.geschreven] == ["sensor.afname", "sensor.stekker"], f"{arch13.geschreven}")
    controle("en er is niets opgegeven", not any("opgegeven" in r for r in log13.regels), f"{log13.regels}")
    controle("en niets meer in te halen", not arch13._inhalen, f"{arch13._inhalen}")

    # Blijft de recorder falen, dan houdt het na een dag nog steeds op: één waarschuwing, dan klaar.
    log13.regels.clear()
    opslag13.settings = {"sources": {"grid_import": "sensor.afname"}, "devices": []}
    klok13[0] = start13
    arch13b = _archief13(recorder_faalt=True)
    asyncio.run(arch13b._async_volg())
    klok13[0] = start13 + dt.timedelta(hours=20)
    asyncio.run(arch13b._async_inhalen(klok13[0]))
    # Een sensor die erbij komt terwijl de eerste nog loopt, telt mee met de klok die al liep.
    opslag13.settings = {**opslag13.settings, "devices": [{"id": "d1", "entity": "sensor.stekker"}]}
    asyncio.run(arch13b._async_volg())
    klok13[0] = start13 + dt.timedelta(hours=24, minutes=1)
    asyncio.run(arch13b._async_inhalen(klok13[0]))
    print(f"  log: {log13.regels}")
    controle("een recorder die steeds faalt: na een dag opgegeven",
             not arch13b._inhalen and sum("opgegeven" in r for r in log13.regels) == 1, f"{log13.regels}")
    controle("en de mislukte poging maar één keer gemeld",
             sum("lukte nog niet" in r for r in log13.regels) == 1, f"{log13.regels}")
    # En een stekker die daarna komt, begint weer met een eigen dag en een eigen melding.
    log13.regels.clear()
    opslag13.settings = {**opslag13.settings, "devices": [{"id": "d1", "entity": "sensor.stekker"},
                                                         {"id": "d2", "entity": "sensor.droger"}]}
    asyncio.run(arch13b._async_volg())
    controle("daarna een nieuwe sensor: weer een poging, niet meteen opgegeven",
             arch13b._inhalen == {"sensor.droger"} and arch13b.pogingen[-1][0] == ["sensor.droger"]
             and not any("opgegeven" in r for r in log13.regels)
             and sum("lukte nog niet" in r for r in log13.regels) == 1, f"{log13.regels} {arch13b._inhalen}")
finally:
    archive.async_get_store, dtutil.utcnow = oud_store13, oud_nu13
    archive._LOGGER.removeHandler(log13)

print("=== 14. de blokjes van gas en water: per vijf minuten, en over een herstart (v0.273.0) ===")
# Een bewoner van een klantwoning op 14-12-2026: per uur zegt gas hem niets, de ketel brandt
# in pulsen van één of twee blokken van vijf minuten. Home Assistant bewaart die tien dagen.
import tempfile

instellingen14 = {"sources": {"meters": {"gas_enabled": True, "gas": "sensor.gas",
                                          "water_enabled": False, "water": "sensor.water"}}}
controle("alleen de tellers die aan staan", archive.Archive._wat_tellen(instellingen14) == {"sensor.gas"})
controle("zonder meters niets", archive.Archive._wat_tellen({}) == set())

nul14 = dt.datetime(2026, 12, 14, 2, 0, tzinfo=dt.timezone.utc)
regels14 = archive.Archive.blokjes_uit_recorder({"sensor.gas": [
    {"start": nul14.timestamp(), "change": 0.030},
    {"start": nul14.timestamp() + 300, "change": None},
    {"start": nul14.timestamp() + 600, "change": -2.5},
    {"start": 12.0, "change": 0.1},
]})
print(f"  regels: {regels14}")
controle("seconden sinds 1970, een blok zonder verschil is een gat, terugloop is geen verbruik, 1970 bestaat niet",
         regels14 == [("sensor.gas", int(nul14.timestamp()), 0.030),
                      ("sensor.gas", int(nul14.timestamp()) + 600, 0.0)], f"{regels14}")

with tempfile.TemporaryDirectory() as map14:
    class _Hass14(_Hass13):
        def __init__(self):
            super().__init__()
            self.config = types.SimpleNamespace(path=lambda naam: str(Path(map14) / naam))

    log14 = _Log13()
    archive._LOGGER.addHandler(log14)
    oud_nu14 = dtutil.utcnow
    try:
        def nieuw_archief(gevraagd, faalt=None):
            arch = archive.Archive(_Hass14())
            arch._maak_tabel()
            arch._tellers = {"sensor.gas"}

            async def uit_recorder(ids, van, tot):
                gevraagd.append((list(ids), van, tot))
                if faalt and faalt[0]:
                    raise RuntimeError("recorder nog niet zover")
                # De recorder heeft de laatste tien dagen, elk blok 0,01 m³.
                begin = max(van, tot - dt.timedelta(days=10))
                blokken = []
                t = begin.replace(minute=begin.minute - begin.minute % 5, second=0, microsecond=0)
                while t < tot:
                    blokken.append({"start": t.timestamp(), "change": 0.01})
                    t += dt.timedelta(minutes=5)
                return {"sensor.gas": blokken}

            arch._async_blokjes_uit_recorder = uit_recorder
            return arch

        nu14 = dt.datetime(2026, 12, 15, 12, 0, tzinfo=dt.timezone.utc)
        dtutil.utcnow = lambda: nu14
        gevraagd14 = []
        a14 = nieuw_archief(gevraagd14)
        asyncio.run(a14._async_blokjes(nu14))
        controle("de eerste keer: zo ver terug als de recorder kan",
                 gevraagd14[0][1] == nu14 - archive.CATCHUP, f"{gevraagd14}")
        rijen14 = asyncio.run(a14.async_lees_blokjes(["sensor.gas"], nu14 - dt.timedelta(days=1), nu14))
        controle("288 blokjes voor een dag", len(rijen14["sensor.gas"]) == 288, f"{len(rijen14['sensor.gas'])}")

        # Een herstart: een nieuw archief op dezelfde schijf haalt vanaf het laatste blok.
        nu14b = nu14 + dt.timedelta(hours=3)
        dtutil.utcnow = lambda: nu14b
        gevraagd14b = []
        b14 = nieuw_archief(gevraagd14b)
        asyncio.run(b14._async_blokjes(nu14b))
        laatste14 = nu14 - dt.timedelta(minutes=5)
        controle("na een herstart vanaf een uur voor het laatste blok, niet weer tien dagen",
                 gevraagd14b[0][1] == laatste14 - archive.BLOKJES_OVERLAP, f"{gevraagd14b[0][1]}")
        rijen14b = asyncio.run(b14.async_lees_blokjes(["sensor.gas"], nu14 - dt.timedelta(days=1), nu14b))
        controle("en de drie uur erbij, zonder dubbele blokjes", len(rijen14b["sensor.gas"]) == 288 + 36,
                 f"{len(rijen14b['sensor.gas'])}")

        # Ouder dan de recorder: wat er bewaard is blijft, ook als de recorder het niet meer heeft.
        nu14c = nu14 + dt.timedelta(days=30)
        dtutil.utcnow = lambda: nu14c
        c14 = nieuw_archief([])
        oud14 = asyncio.run(c14.async_lees_blokjes(["sensor.gas"], nu14 - dt.timedelta(days=1), nu14))
        controle("een maand later staat de dag er nog per vijf minuten", len(oud14["sensor.gas"]) == 288)

        # Een recorder die er nog niet is: één regel in het log, en de volgende ronde opnieuw.
        faalt14 = [True]
        d14 = nieuw_archief([], faalt14)
        asyncio.run(d14._async_blokjes(nu14c))
        asyncio.run(d14._async_blokjes(nu14c))
        controle("een mislukte poging één keer gemeld",
                 sum("blokjes van gas en water" in r for r in log14.regels) == 1, f"{log14.regels}")
        faalt14[0] = False
        asyncio.run(d14._async_blokjes(nu14c))
        controle("en daarna gewoon verder",
                 len(asyncio.run(d14.async_lees_blokjes(["sensor.gas"], nu14c - dt.timedelta(hours=1), nu14c))["sensor.gas"]) == 12)

        # Opruimen na twee jaar, net als de kwartieren.
        d14._schrijf([], True, nu14 + archive.KEEP + dt.timedelta(days=2))
        over14 = d14._lees_blokjes(["sensor.gas"], nu14 - dt.timedelta(days=20), nu14c)
        controle("na twee jaar opgeruimd", not any(r["start"] < int(nu14.timestamp()) + 86400 for r in over14["sensor.gas"]),
                 f"{len(over14['sensor.gas'])}")
    finally:
        dtutil.utcnow = oud_nu14
        archive._LOGGER.removeHandler(log14)

print()
print(f"{GOED} goed, {FOUT} fout")
sys.exit(1 if FOUT else 0)
