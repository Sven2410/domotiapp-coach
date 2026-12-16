"""Een vraag aan Home Assistant die wacht zolang de coach er nog niet is (v0.281.0).

Bij een uitgave herstart de uitrol Home Assistant, en start de wachter de schaduw opnieuw omdat de coach in de map
veranderde. Thuis vallen die twee samen: op 16-12-2026 om 22:22 vroeg de schaduw zijn instellingen terwijl Home
Assistant herstartte, kreeg eerst `Connection refused` en daarna `unknown_command` (de coach laadde nog), en stopte na
vier pogingen. Elf minuten later kwam het alarm. Zolang Home Assistant niet antwoordt of de coach zijn opdrachten nog
niet heeft, wacht hij nu, elke tien seconden, met een regel in het log; een andere fout blijft een fout.
"""
from __future__ import annotations

import time
from typing import Any, Callable

# Hoe lang tussen twee pogingen als de coach er nog niet is, en wanneer dat in het log mag.
WACHT_S = 10.0
LANG_S = 600.0
# Een andere fout: zo vaak, met zoveel ertussen, zoals het was (een hapering van Nabu Casa).
POGINGEN = 4
TUSSEN_S = 3.0


def coach_weg(fout: BaseException) -> bool:
    """Of deze fout zegt dat Home Assistant of de coach er (nog) niet is, en niet dat de vraag fout is."""
    tekst = str(fout)
    return (isinstance(fout, (OSError, TimeoutError, ConnectionError))
            or "unknown_command" in tekst or "Connection refused" in tekst or "gaf antwoord" in tekst
            or "timed out" in tekst)


def met_geduld(doe: Callable[[], Any], wat: str, schrijf: Callable[[str], None], *,
               slaap: Callable[[float], None] = time.sleep, klok: Callable[[], float] = time.monotonic,
               tijd: Callable[[], str] = lambda: time.strftime("%d-%m %H:%M:%S")) -> Any:
    """`doe()`, en opnieuw zolang de coach er niet is; een andere fout na `POGINGEN` keer opnieuw gooien."""
    begin = None
    lang_gezegd = False
    pogingen = 0
    while True:
        try:
            return doe()
        except Exception as fout:  # noqa: BLE001 - zie hieronder: wat het is bepaalt wat hij doet
            if coach_weg(fout):
                begin = klok() if begin is None else begin
                if not lang_gezegd and klok() - begin >= LANG_S:
                    schrijf(f"{tijd()}  [al tien minuten geen coach voor {wat}; hij blijft wachten]")
                    lang_gezegd = True
                schrijf(f"{tijd()}  [nog geen coach voor {wat} ({fout}); over tien seconden opnieuw]")
                slaap(WACHT_S)
                continue
            pogingen += 1
            if pogingen >= POGINGEN:
                raise
            schrijf(f"{tijd()}  [vraag {wat} mislukt: {fout}; opnieuw]")
            slaap(TUSSEN_S)
