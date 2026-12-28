"""Op welke fase een apparaat hangt, gemeten aan een sprong (v0.301.0). Kent Home Assistant niet.

Werkbon fasetest-per-apparaat. In een klantwoning stond "Hangt op fase" op 28-12-2026 bij alle negen apparaten op
"Weet ik niet": de bewoner wist het niet, en zonder fase rekent de coach een apparaat op een groep van drie fasen niet
op zijn eigen fase. Een meting, geen schatting: springt een apparaat, dan kijkt de coach welke fase van de netmeter
dezelfde sprong maakt. Twee keer dezelfde fase, en geen waarneming die iets anders zegt, en de coach stelt die voor bij
Hangt op fase. De bewoner kiest; de coach zet de fase nooit zelf.

Twee manieren:

- **Vanzelf** (`sprong_fase` met het vermogen van het apparaat): een apparaat met een eigen vermogensmeting springt in
  één ronde minstens `SPRONG_MIN_W`, en één fase springt evenveel (binnen `MARGE`) terwijl de andere twee rustig
  blijven. Alles wat de coach verder ziet bewegen (de zon, de paal, de batterij, andere apparaten met een meter) moet
  in die ronde rustig zijn, anders telt het niet.
- **Met de bewoner** (`sprong_fase` zonder het vermogen van het apparaat): hij zet het apparaat aan en weer uit, en de
  coach kijkt welke fase minstens `SPRONG_HAND_MIN_W` springt terwijl de andere twee rustig blijven.
"""

from __future__ import annotations

FASEN = ("l1", "l2", "l3")

# Een sprong van een apparaat met een eigen meter telt vanaf 500 W: kleiner verdwijnt in wat een huis verder doet.
SPRONG_MIN_W = 500.0
# Met de bewoner kent de coach het vermogen niet; dan is 300 W genoeg, want hij weet wanneer het moet gebeuren.
SPRONG_HAND_MIN_W = 300.0
# Hoeveel de fase mag afwijken van de sprong van het apparaat, en hoe rustig de rest moet zijn: een kwart.
MARGE = 0.25
# Zoveel waarnemingen die hetzelfde zeggen voor een voorstel.
NODIG = 2
# Zoveel waarnemingen bewaart de coach per apparaat; de oudste gaat eruit.
BEWAAR = 6


def sprong_fase(
    fasen_dw: dict[str, float | None],
    apparaat_dw: float | None = None,
    anders_dw: float = 0.0,
    *,
    richting: int = 0,
) -> str | None:
    """De fase van één sprong: "l1", "l2", "l3", "drie", of None als de sprong niets zegt.

    `fasen_dw`: per fase hoeveel watt hij in die ronde veranderde (wat de netmeter per fase ziet). `apparaat_dw`: hoeveel
    het apparaat veranderde, of None als hij geen eigen meter heeft (met de bewoner). `anders_dw`: wat er verder bewoog
    dat de coach ziet, opgeteld zonder teken. `richting`: met de bewoner +1 voor aan en -1 voor uit, 0 maakt niet uit.
    """
    if any(fasen_dw.get(f) is None for f in FASEN):
        return None
    dw = {f: float(fasen_dw[f]) for f in FASEN}
    if apparaat_dw is None:
        # Met de bewoner: de grootste sprong van de drie bepaalt hoe groot de sprong is.
        grootste = max(FASEN, key=lambda f: abs(dw[f]))
        sprong = dw[grootste]
        if abs(sprong) < SPRONG_HAND_MIN_W or (richting and sprong * richting < 0):
            return None
        drie = sum(dw.values())
        if all(dw[f] * sprong > 0 and abs(dw[f] - drie / 3) <= MARGE * abs(drie) / 3 for f in FASEN):
            return "drie"
        rustig = [f for f in FASEN if f != grootste and abs(dw[f]) <= MARGE * abs(sprong)]
        return grootste if len(rustig) == 2 else None
    sprong = float(apparaat_dw)
    if abs(sprong) < SPRONG_MIN_W or abs(anders_dw) > MARGE * abs(sprong):
        return None
    passend = [f for f in FASEN if dw[f] * sprong > 0 and abs(dw[f] - sprong) <= MARGE * abs(sprong)]
    rustig = [f for f in FASEN if abs(dw[f]) <= MARGE * abs(sprong)]
    if len(passend) == 1 and len(rustig) == 2:
        return passend[0]
    if all(dw[f] * sprong > 0 and abs(dw[f] - sprong / 3) <= MARGE * abs(sprong) / 3 for f in FASEN):
        return "drie"
    return None


def voorstel(waarnemingen: list[str]) -> str | None:
    """Wat de coach voorstelt: minstens `NODIG` waarnemingen die allemaal hetzelfde zeggen, anders niets."""
    fasen = [w for w in waarnemingen if w in (*FASEN, "drie")]
    if len(fasen) >= NODIG and len(set(fasen)) == 1:
        return fasen[0]
    return None
