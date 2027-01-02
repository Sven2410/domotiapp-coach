"""Proeven op de prijsopbouw: de opbouw, de controle tegen de all-in sensor, en overdag.

Alleen rekenwerk, zonder Home Assistant. De getallen van de controle zijn die van
een avond in de eerste woning, 18-10-2026: de all-in sensor van de leverancier
per uur, de kale prijs van Nord Pool per kwartier. Marktprijzen, niets van de
woning zelf.

    python tests/test_prijsopbouw.py
"""

import datetime as dt
import importlib.util
import pathlib
import sys

if sys.version_info < (3, 11):
    print("Deze proeven willen Python 3.11 of nieuwer; "
          f"dit is {sys.version_info.major}.{sys.version_info.minor}.")
    sys.exit(1)

BRON = pathlib.Path(__file__).resolve().parent.parent / "custom_components" / "domotiapp_coach"
spec = importlib.util.spec_from_file_location("prijsopbouw", BRON / "prijsopbouw.py")
po = importlib.util.module_from_spec(spec)
spec.loader.exec_module(po)

GOED = FOUT = 0


def controle(naam, gelukt, uitleg=""):
    global GOED, FOUT
    if gelukt:
        GOED += 1
        print(f"  goed  {naam}")
    else:
        FOUT += 1
        print(f"  FOUT  {naam}  {uitleg}")


def uur(h, m=0):
    return dt.datetime(2026, 10, 18, h, m)


# De leverancier per uur, Nord Pool per kwartier, lokale tijd.
ALL_IN = {uur(20): (uur(21), 0.4482672), uur(21): (uur(22), 0.4090149)}
KWARTIER = [0.28563, 0.25721, 0.25704, 0.24944, 0.24205, 0.23912, 0.22556, 0.21283]
MARKT = {uur(20) + dt.timedelta(minutes=15 * i): (uur(20) + dt.timedelta(minutes=15 * (i + 1)), p)
         for i, p in enumerate(KWARTIER)}
# Energiebelasting 2026 zoals de leverancier hem zelf doorgeeft (all-in min zijn
# prijs zonder belasting, gedeeld door 1,21), en wat er van het gemeten verschil
# overblijft als opslag.
GOED_CONTRACT = {"energy_tax": 0.09161, "supplier_markup": 0.01653, "vat_percent": 21}
OUD_CONTRACT = {"energy_tax": 0.1088, "supplier_markup": 0.02, "vat_percent": 21}

print("1. de opbouw van de inkoopprijs")
o = po.inkoop(0.22989, GOED_CONTRACT)
print(f"  {o['markt']:.4f} + {o['belasting']:.4f} + {o['opslag']:.4f} = {o['subtotaal']:.4f}, "
      f"+ {o['btw']:.4f} btw = {o['totaal']:.4f}")
controle("kaal + belasting + opslag, maal de btw", abs(o["totaal"] - 0.40897) < 0.00005, f"{o['totaal']}")
controle("de btw is het verschil tussen het totaal en het subtotaal",
         abs(o["subtotaal"] + o["btw"] - o["totaal"]) < 1e-12)

print("2. de controle: uur tegenover kwartier")
c = po.controleer(ALL_IN, MARKT, GOED_CONTRACT, uur(21, 30))
print(f"  {c['status']}, {c['blokken']} blokken van {c.get('stap_minuten')} min, grootste {c['grootste']:+.5f}")
controle("met de belasting en opslag van de leverancier klopt het", c["status"] == "correct", f"{c}")
controle("vergeleken per uur, want de leverancier rekent per uur", c["blokken"] == 2 and c["stap_minuten"] == 60)
controle("het blok van nu is 21:00", c["blok"]["start"] == uur(21) and abs(c["blok"]["markt"] - 0.22989) < 1e-5,
         f"{c['blok']}")
c = po.controleer(ALL_IN, MARKT, OUD_CONTRACT, uur(21, 30))
print(f"  oude velden: {c['status']}, grootste {c['grootste']:+.5f}, vast {c['vast']}")
controle("met de energiebelasting van een ander jaar klopt het niet", c["status"] == "afwijking")
controle("het verschil is in elk uur even groot: een bedrag per kWh", c["vast"])
controle("en dat is 2,5 cent te veel", abs(c["grootste"] + 0.02505) < 0.0002, f"{c['grootste']}")
controle("zonder all-in sensor valt er niets te controleren",
         po.controleer({}, MARKT, GOED_CONTRACT, uur(21))["status"] == "onbekend")
controle("zonder marktprijs ook niet", po.controleer(ALL_IN, {}, GOED_CONTRACT, uur(21))["status"] == "onbekend")
# Een uur waarvan de marktprijs maar half bekend is telt niet mee.
half = {k: v for k, v in MARKT.items() if k < uur(21, 30)}
c = po.controleer(ALL_IN, half, GOED_CONTRACT, uur(21))
controle("een uur dat niet helemaal bekend is telt niet", c["blokken"] == 1, f"{c}")
# Allebei per kwartier: dan per kwartier.
kw_all_in = {k: (e, po.inkoop(p, GOED_CONTRACT)["totaal"]) for k, (e, p) in MARKT.items()}
c = po.controleer(kw_all_in, MARKT, GOED_CONTRACT, uur(21))
controle("allebei per kwartier: per kwartier vergeleken", c["status"] == "correct" and c["stap_minuten"] == 15
         and c["blokken"] == 8, f"{c}")

# Een leverancier die zijn lijsten op drie decimalen afrondt (Frank Energie bij een
# klant op 20-10-2026): de toestand klopt tot op de vijfde decimaal, de lijsten
# wijken door de afronding tot ruim een tiende cent af. Dat is geen afwijking.
FRANK = {"energy_tax": 0.09161, "supplier_markup": 0.015, "vat_percent": 21}
kw = [0.2584, 0.2905, 0.25818, 0.2496]
f_markt = {uur(20) + dt.timedelta(minutes=15 * i): (uur(20) + dt.timedelta(minutes=15 * (i + 1)), p)
           for i, p in enumerate(kw)}
f_all_in = {k: (e, po.inkoop(p, FRANK)["totaal"]) for k, (e, p) in f_markt.items()}
drie = lambda b: {k: (e, round(p, 3)) for k, (e, p) in b.items()}
c = po.controleer(drie(f_all_in), drie(f_markt), FRANK, uur(20))
print(f"  op drie decimalen: {c['status']}, grootste {c['grootste']:+.5f}, afronding {c['afronding']:.5f}")
controle("de afronding van de lijst ging over de oude grens heen", abs(c["grootste"]) > po.TOLERANTIE, f"{c}")
controle("een lijst op drie decimalen geeft geen afwijking", c["status"] == "correct", f"{c}")
controle("de afronding is een halve tiende cent plus die van de marktprijs maal de btw",
         abs(c["afronding"] - (0.0005 + 0.0005 * 1.21)) < 1e-12, f"{c['afronding']}")
c = po.controleer(drie(f_all_in), drie(f_markt), {**FRANK, "energy_tax": 0.1088}, uur(20))
controle("een energiebelasting van een ander jaar valt er nog steeds uit", c["status"] == "afwijking" and c["vast"],
         f"{c}")
controle("lijsten op vijf decimalen houden de grens bijna gelijk",
         po.controleer(f_all_in, MARKT, GOED_CONTRACT, uur(21))["afronding"] < 0.0001)
controle("een lijst met een prijs op meer decimalen heeft geen afronding",
         po.afronding({uur(20): (uur(21), 0.4482672)}) < 1e-6 and po.afronding(ALL_IN) == 0.0)

print("3. teruglevering")
d = {**GOED_CONTRACT, "feed_in_bonus": 0.02, "feed_in_costs": 0.0}
t = po.terug(0.22989, 0.4090149, d, salderen=True, overdag=False)
print(f"  salderen: {t['basis']:.4f} - {t['opslag']:.4f} + {t['vergoeding']:.4f} = {t['bedrag']:.4f}")
controle("met salderen en een vergoeding gelijk aan de opslag: de all-in prijs",
         abs(t["bedrag"] - 0.4090149) < 0.0001, f"{t}")
t = po.terug(0.22989, 0.4090149, d, salderen=False, overdag=False)
controle("zonder salderen: de kale prijs plus de vergoeding", abs(t["bedrag"] - 0.24989) < 1e-9, f"{t}")
controle("zonder all-in prijs is het met salderen onbekend",
         po.terug(0.22989, None, d, salderen=True, overdag=False)["bedrag"] is None)
controle("zonder marktprijs is het zonder salderen onbekend",
         po.terug(None, 0.40, d, salderen=False, overdag=False)["bedrag"] is None)
zb = {**d, "feed_in_bonus_percent": 10, "bonus_daytime": True, "bonus_base": "market_plus_fee"}
controle("een bonus van 10% over markt plus vergoeding, overdag",
         abs(po.bonus(0.08, zb, overdag=True) - 0.01) < 1e-12, f"{po.bonus(0.08, zb, True)}")
controle("en 's avonds niet", po.bonus(0.08, zb, overdag=False) == 0.0)
controle("en niet als markt plus vergoeding niet positief is", po.bonus(-0.03, zb, overdag=True) == 0.0)
controle("over alleen de markt als het contract dat zegt",
         abs(po.bonus(0.08, {**zb, "bonus_base": "market"}, True) - 0.008) < 1e-12)
t = po.terug(0.08, 0.30, zb, salderen=False, overdag=True)
controle("de bonus telt mee in de terugleverprijs", abs(t["bedrag"] - 0.11) < 1e-12 and abs(t["bonus"] - 0.01) < 1e-12,
         f"{t}")

# Het rekenvoorbeeld van Zonneplan zelf, met prijzen inclusief btw: "is de
# marktprijs € 0,08 per kWh? Dan krijg je € 0,11 per kWh (€ 0,08 + € 0,02
# inkoopvergoeding + 10% extra)". Zonneplan betaalt de marktprijs met btw.
zp = {"vat_percent": 21, "feed_in_bonus": 0.02, "feed_in_bonus_percent": 10, "bonus_daytime": True,
      "bonus_base": "market_plus_fee", "feed_in_vat": True}
t = po.terug(0.08 / 1.21, None, zp, salderen=False, overdag=True)
print(f"  het voorbeeld van Zonneplan: {t['basis']:.4f} + {t['vergoeding']:.4f} + {t['bonus']:.4f} = {t['bedrag']:.4f}")
controle("Zonneplan: € 0,08 + € 0,02 + 10% is € 0,11", abs(t["bedrag"] - 0.11) < 1e-9, f"{t}")
controle("en 's avonds zonder bonus € 0,10", abs(po.terug(0.08 / 1.21, None, zp, False, False)["bedrag"] - 0.10) < 1e-9)
o = po.inkoop(0.2, {"energy_tax": 0.09161, "supplier_markup": 0.02 / 1.21, "vat_percent": 21})
controle("de opslag na de btw is dezelfde som: (markt + belasting) x 1,21 + 0,02",
         abs((o["zonder_opslag"] + o["btw_zonder_opslag"] + o["opslag_met_btw"]) - o["totaal"]) < 1e-12
         and abs(o["opslag_met_btw"] - 0.02) < 1e-12)

# Essent: binnen salderen "per uur hetzelfde tarief terug als je betaalt, inclusief
# btw, energiebelasting en inkoopvergoeding"; buiten salderen de beursprijs min
# 0,02089 (v0.129.1).
es = {"vat_percent": 21, "supplier_markup": 0.02089, "feed_in_bonus": -0.02089, "netting_full": True}
controle("binnen salderen de hele all-in prijs terug", po.terug(0.15, 0.40, es, salderen=True, overdag=False)["bedrag"] == 0.40)
controle("en buiten salderen de beursprijs min de aftrek",
         abs(po.terug(0.15, 0.40, es, salderen=False, overdag=False)["bedrag"] - (0.15 - 0.02089)) < 1e-12)
controle("zonder het vinkje binnen salderen de all-in prijs min de opslag",
         abs(po.terug(0.15, 0.40, {**es, "netting_full": False, "feed_in_bonus": 0}, True, False)["bedrag"]
             - (0.40 - 0.02089 * 1.21)) < 1e-12)

# Een vaste terugleververgoeding naast een dynamische inkoop (v0.132.0): buiten
# salderen het vaste bedrag min de kosten, wat de markt ook doet; binnen salderen
# blijft het de inkoopprijs.
vt = {"vat_percent": 21, "supplier_markup": 0.02, "feed_in_costs": 0.01, "feed_in_mode": "fixed", "feed_in_fixed": 0.07,
      "feed_in_bonus": 0.02, "feed_in_bonus_percent": 10}
t = po.terug(0.15, 0.40, vt, salderen=False, overdag=True)
print(f"  vast: {t['basis']:.4f} - {t['kosten']:.4f} = {t['bedrag']:.4f}")
controle("vast bedrag: 0,07 min 0,01 kosten, zonder vergoeding of bonus over de markt",
         abs(t["bedrag"] - 0.06) < 1e-12 and t.get("vast") is True and t["bonus"] == 0.0, f"{t}")
controle("ook zonder marktprijs bekend", abs(po.terug(None, 0.40, vt, False, True)["bedrag"] - 0.06) < 1e-12)
controle("binnen salderen nog steeds de inkoopprijs", po.terug(0.15, 0.40, vt, salderen=True, overdag=False).get("vast") is None)
basis = {"type": "dynamic", "netting": True, "supplier": "", "fixed": {}, "dynamic": {"energy_tax": 0.09161, "vat_percent": 21}}
met_standaard = {**basis, "dynamic": {**basis["dynamic"], "feed_in_mode": "market", "feed_in_fixed": 0.0}}
controle("de nieuwe velden op hun standaard laten een bevestiging staan",
         po.vingerafdruk(basis) == po.vingerafdruk(met_standaard))
controle("maar een vast bedrag kiezen vraagt opnieuw om Ja, dit klopt",
         po.vingerafdruk(basis) != po.vingerafdruk({**basis, "dynamic": {**met_standaard["dynamic"], "feed_in_mode": "fixed"}}))

# De vier vormen van terugleverkosten (v0.135.0).
v = {"feed_in_costs": 0.05}
controle("per kWh over alles", po.kosten_per_kwh(v, True) == 0.05 and po.kosten_per_kwh(v, False) == 0.05)
controle("alleen over het overschot: gesaldeerd niets",
         po.kosten_per_kwh({**v, "feed_in_costs_mode": "overschot"}, True) == 0.0
         and po.kosten_per_kwh({**v, "feed_in_costs_mode": "overschot"}, False) == 0.05)
controle("schalen en geen: niets per kWh", po.kosten_per_kwh({**v, "feed_in_costs_mode": "schalen"}, False) == 0.0
         and po.kosten_per_kwh({**v, "feed_in_costs_mode": "geen"}, False) == 0.0)
t = po.terug(0.15, 0.40, {"supplier_markup": 0.0, "vat_percent": 21, **v, "feed_in_costs_mode": "overschot"}, salderen=True, overdag=False)
controle("de terugleverprijs volgt de vorm", abs(t["bedrag"] - 0.40) < 1e-12, f"{t}")
schalen = [{"vanaf": 500, "per_jaar": 70}, {"vanaf": 0, "per_jaar": 0}, {"vanaf": 750, "per_jaar": 140}]
controle("de schaal: onder 500 niets, 500 tot 750 het tweede bedrag, daarboven het derde",
         po.schaal_per_jaar(schalen, 499.9) == 0 and po.schaal_per_jaar(schalen, 500) == 70
         and po.schaal_per_jaar(schalen, 6800) == 140 and po.schaal_per_jaar([], 100) is None)
basis_v = {"type": "fixed", "netting": True, "supplier": "", "fixed": {"all_in_price": 0.25}, "dynamic": {}}
controle("de nieuwe velden op hun standaard laten een bevestiging staan",
         po.vingerafdruk(basis_v) == po.vingerafdruk({**basis_v, "fixed": {**basis_v["fixed"], "feed_in_costs_mode": "kwh",
                                                                          "feed_in_scales": [], "feed_in_scales_until": ""}}))

print("4. zonsopkomst en zonsondergang")
def lokaal(d, lat=52.09, lon=5.12, uren=2):
    op, onder = po.zon_op_onder(d, lat, lon)
    return op + dt.timedelta(hours=uren), onder + dt.timedelta(hours=uren)
op, onder = lokaal(dt.date(2026, 10, 18))
print(f"  Utrecht 18-10-2026: op {op:%H:%M}, onder {onder:%H:%M}")
def bij(t, h, m, minuten=3):
    return abs((t.hour * 60 + t.minute) - (h * 60 + m)) <= minuten
controle("18 oktober: op 08:08 en onder 18:40, op een paar minuten", bij(op, 8, 8) and bij(onder, 18, 40), f"{op} {onder}")
op, onder = lokaal(dt.date(2026, 6, 21))
controle("21 juni: op 05:20 en onder 22:04", bij(op, 5, 20) and bij(onder, 22, 4), f"{op} {onder}")
op, onder = lokaal(dt.date(2026, 12, 21), uren=1)
controle("21 december: op 08:45 en onder 16:29", bij(op, 8, 45) and bij(onder, 16, 29), f"{op} {onder}")
cest = dt.timezone(dt.timedelta(hours=2))
middag = dt.datetime(2026, 10, 18, 12, 0, tzinfo=cest)
avond = dt.datetime(2026, 10, 18, 21, 0, tzinfo=cest)
controle("een blok rond de middag is overdag", po.overdag(middag, middag + dt.timedelta(hours=1), 52.09, 5.12))
controle("een blok om 21:00 niet", not po.overdag(avond, avond + dt.timedelta(hours=1), 52.09, 5.12))
grens = dt.datetime(2026, 10, 18, 18, 30, tzinfo=cest)
controle("18:30 tot 18:45 nog wel, 18:45 tot 19:00 niet meer",
         po.overdag(grens, grens + dt.timedelta(minutes=15), 52.09, 5.12)
         and not po.overdag(grens + dt.timedelta(minutes=15), grens + dt.timedelta(minutes=30), 52.09, 5.12))
controle("zonder ligging van de woning telt het niet", not po.overdag(middag, middag + dt.timedelta(hours=1), None, None))

print("=== Portugal: de tijdvakken van de ERSE en de prijs (v0.137.0) ===")
spec_t = importlib.util.spec_from_file_location("tarifas", BRON / "tarifas.py")
ta = importlib.util.module_from_spec(spec_t)
spec_t.loader.exec_module(ta)
UTC = dt.timezone.utc


def u(*a):
    return dt.datetime(*a, tzinfo=UTC)


controle("zomertijd volgens de EU-regel, rond 29-03 en 25-10-2026",
         not ta.zomertijd(u(2026, 3, 29, 0, 59)) and ta.zomertijd(u(2026, 3, 29, 1, 0))
         and ta.zomertijd(u(2026, 10, 25, 0, 59)) and not ta.zomertijd(u(2026, 10, 25, 1, 0)))
controle("Lissabon is UTC in de winter en een uur later in de zomer",
         ta.lissabon(u(2026, 1, 15, 12, 0))[0] == dt.datetime(2026, 1, 15, 12, 0)
         and ta.lissabon(u(2026, 7, 15, 12, 0))[0] == dt.datetime(2026, 7, 15, 13, 0))
# De gevallen die test_rapport.mjs ook uitrekent met tarifas.js (dezelfde tabel).
GEVALLEN = [
    # (UTC, tarifa, ciclo, verwacht)
    ((2026, 1, 15, 21, 59), "bi", "diario", "fora_vazio"),
    ((2026, 1, 15, 22, 0), "bi", "diario", "vazio"),
    ((2026, 1, 16, 7, 59), "bi", "diario", "vazio"),
    ((2026, 1, 16, 8, 0), "bi", "diario", "fora_vazio"),
    ((2026, 7, 15, 20, 59), "bi", "diario", "fora_vazio"),   # 21:59 in Lissabon
    ((2026, 7, 15, 21, 0), "bi", "diario", "vazio"),         # 22:00 in Lissabon
    ((2026, 1, 15, 9, 0), "tri", "diario", "ponta"),
    ((2026, 1, 15, 10, 30), "tri", "diario", "cheias"),
    ((2026, 1, 15, 18, 0), "tri", "diario", "ponta"),
    ((2026, 7, 15, 9, 30), "tri", "diario", "ponta"),        # 10:30 in Lissabon
    ((2026, 7, 15, 12, 0), "tri", "diario", "cheias"),       # 13:00 in Lissabon
    ((2026, 1, 14, 6, 59), "bi", "semanal", "vazio"),        # woensdag
    ((2026, 1, 14, 7, 0), "bi", "semanal", "fora_vazio"),
    ((2026, 1, 14, 9, 30), "tri", "semanal", "ponta"),
    ((2026, 1, 14, 12, 0), "tri", "semanal", "cheias"),
    ((2026, 1, 14, 23, 0), "tri", "semanal", "cheias"),
    ((2026, 7, 15, 8, 15), "tri", "semanal", "ponta"),       # 09:15 zomer
    ((2026, 1, 17, 9, 30), "bi", "semanal", "fora_vazio"),   # zaterdag
    ((2026, 1, 17, 13, 0), "tri", "semanal", "vazio"),
    ((2026, 1, 17, 18, 30), "tri", "semanal", "cheias"),
    ((2026, 1, 18, 12, 0), "bi", "semanal", "vazio"),        # zondag
    ((2026, 1, 18, 12, 0), "simples", "diario", "simples"),
]
fout_t = [(g, ta.periodo(u(*g[0]), g[1], g[2])) for g in GEVALLEN if ta.periodo(u(*g[0]), g[1], g[2]) != g[3]]
controle(f"de tijdvakken van de ERSE, {len(GEVALLEN)} gevallen", not fout_t, f"{fout_t}")
EDP = {"tarifa": "bi", "ciclo": "diario", "energia": {"vazio": 0.1340, "fora_vazio": 0.2198}, "iec": 0.001, "iva": 23}
controle("de prijs: (energie + IEC) maal 1 + IVA",
         ta.preco(EDP, "vazio") == round((0.1340 + 0.001) * 1.23, 6) and ta.preco(EDP, "fora_vazio") == round((0.2198 + 0.001) * 1.23, 6),
         f"{ta.preco(EDP, 'vazio')} {ta.preco(EDP, 'fora_vazio')}")
controle("zonder prijs onbekend", ta.preco(EDP, "ponta") is None and ta.preco({}, "vazio") is None)
controle("de opbouw per tijdvak, in de volgorde van het scherm",
         [r["periodo"] for r in ta.opbouw(EDP)] == ["vazio", "fora_vazio"]
         and ta.opbouw(EDP)[0]["all_in"] == ta.preco(EDP, "vazio")
         and [r["periodo"] for r in ta.opbouw({**EDP, "tarifa": "tri"})] == ["vazio", "cheias", "ponta"])
controle("teruglevering: nog niet gekozen is onbekend en niet nul",
         ta.terug(EDP) is None and ta.terug({}) is None and ta.terug({"excedente": {"modo": "onbekend"}}) is None)
controle("teruglevering: niet verkocht is nul, vast is de prijs, OMIE maal de factor",
         ta.terug({"excedente": {"modo": "nenhum"}}) == 0.0 and ta.terug({"excedente": {"modo": "fixo", "preco": 0.03}}) == 0.03
         and ta.terug({"excedente": {"modo": "omie", "fator": 75}}, 0.08) == 0.06
         and ta.terug({"excedente": {"modo": "omie", "fator": 75}}) is None)

print("een prijs vanaf een datum (v0.272.0)")
# Een vast contract en een dynamisch contract over de jaarwisseling, met de energiebelasting
# van 2027 (de leverancier van een vast contract op 14-12-2026; de Fiscale sleuteltabel 2027).
VAST = {"all_in_price": 0.24171, "feed_in_tariff": 0.07,
        "prices_from": [{"from": "2027-01-01", "all_in_price": 0.237366}]}
controle("vast: op 31-12 de oude prijs, op 1-1 de nieuwe",
         po.op_dag(VAST, "fixed", dt.date(2026, 12, 31))["all_in_price"] == 0.24171
         and po.op_dag(VAST, "fixed", dt.date(2027, 1, 1))["all_in_price"] == 0.237366
         and po.op_dag(VAST, "fixed", "2027-06-30")["all_in_price"] == 0.237366)
controle("een tijdstip telt als zijn dag: 31-12 23:59 oud, 1-1 00:00 nieuw",
         po.op_dag(VAST, "fixed", dt.datetime(2026, 12, 31, 23, 59))["all_in_price"] == 0.24171
         and po.op_dag(VAST, "fixed", dt.datetime(2027, 1, 1, 0, 0))["all_in_price"] == 0.237366)
controle("het antwoord heeft geen regels meer, en de rest blijft",
         "prices_from" not in po.op_dag(VAST, "fixed", "2027-01-01")
         and po.op_dag(VAST, "fixed", "2027-01-01")["feed_in_tariff"] == 0.07
         and VAST["all_in_price"] == 0.24171 and len(VAST["prices_from"]) == 1)
controle("zonder regels precies zoals het was",
         po.op_dag({"all_in_price": 0.3}, "fixed", "2027-01-01") == {"all_in_price": 0.3}
         and po.op_dag({"all_in_price": 0.3, "prices_from": []}, "fixed", "2027-01-01") == {"all_in_price": 0.3, "prices_from": []})
DYN = {"energy_tax": 0.09161, "supplier_markup": 0.015, "vat_percent": 21,
       "prices_from": [{"from": "2027-07-01", "supplier_markup": 0.02, "energy_tax": None},
                       {"from": "2027-01-01", "energy_tax": 0.08802, "supplier_markup": None}]}
controle("dynamisch: op volgorde van datum, en een leeg veld houdt de waarde van ervoor",
         po.op_dag(DYN, "dynamic", "2027-03-01") == {"energy_tax": 0.08802, "supplier_markup": 0.015, "vat_percent": 21}
         and po.op_dag(DYN, "dynamic", "2027-07-01") == {"energy_tax": 0.08802, "supplier_markup": 0.02, "vat_percent": 21})
controle("een regel zet alleen zijn eigen velden",
         po.op_dag({"price": 1.54, "prices_from": [{"from": "2027-01-01", "price": 1.559545, "all_in_price": 9}]},
                   "gas", "2027-01-01") == {"price": 1.559545})
# De som van de werkbon: Nord Pool 0,10 met de reserve.
voor = po.inkoop(0.10, po.op_dag(DYN, "dynamic", dt.datetime(2026, 12, 31, 23, 45)))["totaal"]
na = po.inkoop(0.10, po.op_dag(DYN, "dynamic", dt.datetime(2027, 1, 1, 0, 0)))["totaal"]
print(f"  markt 0,10: {voor:.6f} op 31-12 23:45, {na:.6f} op 1-1 00:00")
controle("(0,10 + 0,09161 + 0,015) x 1,21 en (0,10 + 0,08802 + 0,015) x 1,21",
         abs(voor - 0.2499981) < 1e-9 and abs(na - 0.2456542) < 1e-9, f"{voor} {na}")
CONTRACT = {"type": "fixed", "fixed": VAST, "dynamic": DYN,
            "gas": {"price": 1.540645, "periods": [], "prices_from": [{"from": "2027-01-01", "price": 1.559545}]}}
op = po.contract_op(CONTRACT, "2027-01-01")
controle("het hele contract: vast, gas en dynamisch, en nog eens doorgeven verandert niets",
         op["fixed"]["all_in_price"] == 0.237366 and op["gas"]["price"] == 1.559545
         and op["dynamic"]["energy_tax"] == 0.08802 and po.contract_op(op, "2026-01-01") == op
         and CONTRACT["gas"]["price"] == 1.540645)
# De controle over middernacht: een all-in sensor die de nieuwe belasting al heeft.
def oud(h):
    return dt.datetime(2026, 12, 31, h)
NIEUWJAAR = dt.datetime(2027, 1, 1, 0)
# Op vijf decimalen, zoals Nord Pool en een leverancier ze geven.
MARKT_NJ = {oud(22): (oud(23), 0.10234), oud(23): (NIEUWJAAR, 0.09871),
            NIEUWJAAR: (NIEUWJAAR + dt.timedelta(hours=1), 0.09512)}
ALL_IN_NJ = {s: (e, round(po.inkoop(m, po.op_dag(DYN, "dynamic", s))["totaal"], 5)) for s, (e, m) in MARKT_NJ.items()}
zonder = {k: v for k, v in DYN.items() if k != "prices_from"}
controle("de controle legt elk blok naast de belasting van zijn dag",
         po.controleer(ALL_IN_NJ, MARKT_NJ, DYN, NIEUWJAAR)["status"] == "correct"
         and po.controleer(ALL_IN_NJ, MARKT_NJ, zonder, NIEUWJAAR)["status"] == "afwijking",
         f"{po.controleer(ALL_IN_NJ, MARKT_NJ, DYN, NIEUWJAAR)}")
# "Ja, dit klopt": een lege lijst verandert niets aan een bevestiging van voor deze uitgave,
# een regel wel.
kaal = {"type": "fixed", "fixed": {"all_in_price": 0.24171}, "dynamic": {"energy_tax": 0.09161},
        "gas": {"price": 1.54, "periods": []}}
leeg = {"type": "fixed", "fixed": {"all_in_price": 0.24171, "prices_from": []},
        "dynamic": {"energy_tax": 0.09161, "prices_from": []}, "gas": {"price": 1.54, "periods": [], "prices_from": []}}
controle("lege regels houden de bevestiging, een regel vraagt opnieuw",
         po.vingerafdruk(kaal) == po.vingerafdruk(leeg)
         and po.vingerafdruk(leeg) != po.vingerafdruk({**leeg, "fixed": VAST})
         and po.vingerafdruk(leeg) != po.vingerafdruk({**leeg, "gas": CONTRACT["gas"]})
         and po.vingerafdruk(leeg) != po.vingerafdruk({**leeg, "dynamic": {"energy_tax": 0.09161, "prices_from": DYN["prices_from"]}}))


# v0.306.0: Zonneplan vanaf 1-1-2027. In zonuren (kale marktprijs + € 0,02) x 1,10, buiten
# de zonuren de kale marktprijs, zonder btw. De getallen van de werkbon van 01-01-2027:
# 04:00 markt 0,0465 en 12:00 markt 0,0612; de coach rekende 0,0763 en 0,1035.
print("\nv0.306.0, een vergoeding alleen overdag en de teruglevering vanaf een datum:")
ZP27 = {"vat_percent": 21, "feed_in_bonus": 0.02, "fee_daytime": True, "feed_in_vat": False,
        "feed_in_bonus_percent": 10, "bonus_daytime": True, "bonus_base": "market_plus_fee",
        "feed_in_costs": 0, "netting_full": True}
nacht306 = po.terug(0.0465, None, ZP27, False, False)
dag306 = po.terug(0.0612, None, ZP27, False, True)
controle("04:00: alleen de kale marktprijs", abs(nacht306["bedrag"] - 0.0465) < 1e-9
         and nacht306["vergoeding"] == 0 and nacht306["bonus"] == 0, f"{nacht306}")
controle("12:00: (0,0612 + 0,02) x 1,10", abs(dag306["bedrag"] - 0.08932) < 1e-9
         and dag306["vergoeding"] == 0.02, f"{dag306}")
neg306 = po.terug(-0.05, None, ZP27, False, True)
controle("een negatieve marktprijs overdag: de vergoeding wel, de 10% niet",
         abs(neg306["bedrag"] - (-0.03)) < 1e-9 and neg306["bonus"] == 0, f"{neg306}")
controle("de vergoeding zelf: overdag 0,02, 's nachts 0, zonder vinkje altijd",
         po.vergoeding(ZP27, True) == 0.02 and po.vergoeding(ZP27, False) == 0.0
         and po.vergoeding({**ZP27, "fee_daytime": False}, False) == 0.02)
# Een bonus over marktprijs plus vergoeding die niet alleen overdag geldt: 's nachts zonder de vergoeding.
alle306 = {**ZP27, "bonus_daytime": False}
controle("een bonus die altijd geldt, 's nachts over de marktprijs zonder vergoeding",
         abs(po.bonus(0.05, alle306, False) - 0.005) < 1e-12 and abs(po.bonus(0.05, alle306, True) - 0.007) < 1e-12)
controle("binnen salderen 's nachts ook geen vergoeding",
         abs(po.terug(0.05, 0.25, {**ZP27, "netting_full": False, "supplier_markup": 0.016529}, True, False)["bedrag"]
             - (0.25 - 0.016529 * 1.21)) < 1e-9)
# Het contract van 2026 met een regel vanaf 1-1-2027: Historie 2026 blijft met btw en met de vergoeding elk uur.
ZP26 = {**ZP27, "feed_in_vat": True, "fee_daytime": False,
        "prices_from": [{"from": "2027-01-01", "energy_tax": 0.08802, "supplier_markup": None,
                         "feed_in_bonus": None, "feed_in_vat": False, "fee_daytime": True}]}
oud306 = po.op_dag(ZP26, "dynamic", dt.date(2026, 12, 31))
nieuw306 = po.op_dag(ZP26, "dynamic", dt.date(2027, 1, 1))
controle("31-12 met btw en de vergoeding elk uur, 1-1 zonder btw en alleen overdag",
         oud306["feed_in_vat"] is True and oud306["fee_daytime"] is False
         and nieuw306["feed_in_vat"] is False and nieuw306["fee_daytime"] is True
         and nieuw306["feed_in_bonus"] == 0.02 and nieuw306["energy_tax"] == 0.08802, f"{oud306} {nieuw306}")
controle("31-12 04:00 rekent nog zoals 2026: 0,0465 x 1,21 + 0,02",
         abs(po.terug(0.0465, None, oud306, False, False)["bedrag"] - (0.0465 * 1.21 + 0.02)) < 1e-9
         and abs(po.terug(0.0465, None, nieuw306, False, False)["bedrag"] - 0.0465) < 1e-9)
controle("de drie velden staan in VANAF_VELDEN",
         {"feed_in_bonus", "feed_in_vat", "fee_daytime"} <= set(po.VANAF_VELDEN["dynamic"]))
# Een bevestiging van voor deze uitgave blijft gelden: het vinkje uit telt niet mee.
controle("het vinkje uit verandert de vingerafdruk niet, aan wel",
         po.vingerafdruk({"type": "dynamic", "dynamic": {"feed_in_bonus": 0.02}})
         == po.vingerafdruk({"type": "dynamic", "dynamic": {"feed_in_bonus": 0.02, "fee_daytime": False}})
         != po.vingerafdruk({"type": "dynamic", "dynamic": {"feed_in_bonus": 0.02, "fee_daytime": True}}))


# v0.308.0: het wettelijke minimum per uur of kwartier, max(marktprijs, 50% x (marktprijs + opslag)), zonder btw, zoals
# Vattenfall, DELTA, Powerpeers, Shave en Live Energy het bij dynamisch rekenen (werkbon leverancierslijst-2027).
print("\nv0.308.0, minstens de helft van marktprijs plus opslag:")
HELFT = {"vat_percent": 21, "supplier_markup": 0.02, "feed_in_half": True, "feed_in_vat": False, "feed_in_costs": 0}
h308 = {m: po.terug(m, None, HELFT, False, True) for m in (0.10, 0.01, -0.10, -0.01)}
print("  " + ", ".join(f"{m}: {t['bedrag']:.4f}" for m, t in h308.items()))
controle("markt 0,10: de marktprijs, want de helft van 0,12 is minder", abs(h308[0.10]["bedrag"] - 0.10) < 1e-12
         and not h308[0.10]["minimum"])
controle("markt 0,01: de helft van 0,03 is 0,015", abs(h308[0.01]["bedrag"] - 0.015) < 1e-12 and h308[0.01]["minimum"])
controle("markt -0,10: hooguit de helft, -0,04", abs(h308[-0.10]["bedrag"] - -0.04) < 1e-12 and h308[-0.10]["minimum"])
controle("markt -0,01: het hoogste van de twee, 0,005", abs(h308[-0.01]["bedrag"] - 0.005) < 1e-12)
controle("zonder het vinkje de marktprijs", po.terug(0.01, None, {**HELFT, "feed_in_half": False}, False, True)["bedrag"] == 0.01
         and po.helft_minimum(0.01, {**HELFT, "feed_in_half": False}) is None)
controle("met btw op teruglevering gaat de btw er ook over", abs(po.helft_minimum(0.01, {**HELFT, "feed_in_vat": True}) - 0.015 * 1.21) < 1e-12)
controle("met salderen telt het minimum niet", po.terug(0.01, 0.30, {**HELFT, "netting_full": True}, True, True)["bedrag"] == 0.30)
controle("de vingerafdruk verandert niet met de twee vinkjes uit",
         po.vingerafdruk({"type": "dynamic", "dynamic": {"feed_in_bonus": 0.02}})
         == po.vingerafdruk({"type": "dynamic", "dynamic": {"feed_in_bonus": 0.02, "feed_in_half": False, "feed_in_month_floor": False}}))

print()
print(f"{GOED} goed, {FOUT} fout")
sys.exit(1 if FOUT else 0)
