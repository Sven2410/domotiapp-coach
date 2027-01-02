# DomotiApp Coach

Een custom integration voor Home Assistant die apparaten in huis op het
gunstigste moment laat draaien: de laadpaal, de thuisbatterij, de vaatwasser, de wasmachine, de droger,
de boiler en de airco, houdt een smart plug aan als dat moet, en meldt het als de vriezer
of de koelkast openstaat of te warm wordt. Hij
wordt via HACS verspreid, dus alleen `custom_components/` gaat mee naar de klant.

De eigenaar beoordeelt en beslist; ik bouw, test, commit, tag en breng uit.

**Deze repo is publiek, en er gaat nooit iets persoonlijks naar GitHub.**
Harde eis van 21-09-2026: "alles moet universeel en niet te linken zijn aan mij
of mijn klanten." Niet in de code, niet in het commentaar, niet in een
commit message, niet in releasenotes, niet in een issue, en niet in een
voorbeeld op het scherm. Dus geen namen van de eigenaar of van klanten, geen
adressen, geen IP-adressen of hostnamen, geen tokens, geen entiteit-id's van
één woning, geen meterstanden en geen schermafdrukken uit een echte
installatie.

Wat uit de praktijk komt hoort er wél in, maar als meting met de datum erbij:
"De eigenaar op 17-09-2026" en "in de klantwoning" zeggen genoeg om te weten
waar een regel vandaan komt. Alles wat herleidbaar is gaat naar de
privénotities ernaast (`../notities/`), die daarvoor bestaan.

**Controleer het vóór elke push**, want daarna staat het er voorgoed:

```
git diff --cached | grep -inE "<achternaam>|<straat>|192\.168|@gmail"
git diff --cached -U0 | sed -n 's/^+//p' | tr -d '\r' | tr '\n' ' ' | tr -s ' ' \
  | grep -ioE ".{30}(<achternaam>|<straat>).{30}"
```

De tweede regel is er sinds 24-09-2026. Een naam met een tussenvoegsel valt
makkelijk over een regeleinde, en dan ziet de eerste regel hem niet; zo stond
er tot die dag twee keer de achternaam van een klant in dit bestand. Zoek je in
een bestand in plaats van in de diff, haal dan ook de `\r` eruit: de werkmap
op Windows heeft CRLF, en daarop liep de eerste poging die dag stuk.

Dat één keer overslaan kostte op 21-09-2026 een opruimactie over 36 bestanden
en zeven releasenotes, en de commitgeschiedenis is er nog steeds niet van
schoon.

## Werkafspraken

- **Nederlands** in het gesprek, in commit messages en in releasenotes.
  Codecommentaar in het Engels of Nederlands, zoals het bestand het al doet.
- **Geen gedachtestreepjes** in teksten die de klant leest.
- **Ik doe git zelf**: feature-branch, één commit, `--no-ff` merge naar `main`,
  tag, push, en een GitHub release. HACS kijkt naar releases en niet naar tags,
  dus zonder release krijgt niemand de update.
- **Testen vóór opleveren.** De eigenaar installeert meteen bij zichzelf; alles wat ik
  zelf had kunnen zien kost hem een ronde. Meld eerlijk wat niet getest is.
- **Niets van één installatie in de code.** Elke sensor komt uit de instellingen
  van de klant, nooit uit een naam in de broncode. Proef 42 in `test_coach.py`
  leest de eigen bron en valt om zodra er een entiteitnaam of een merknaam van
  één woning in staat; in een uitleg mag hij wel, want daar is het een bewijsstuk.
  Vraag bij een nieuwe regel altijd welke installatievormen er zijn en dek ze
  allemaal: een gesplitste meter én een meter met een teken, in allebei de
  richtingen, met en zonder zonnepanelen. Proef 43 doet dat voor het huisverbruik.
- **Nooit verzonnen getallen.** Elk getal in de code of op het scherm komt uit
  een meting, uit een instelling van de klant of uit een som die daarop rust.
  Weet de coach iets niet, dan zegt hij dat in plaats van iets aan te nemen.
- **Lees zijn klacht letterlijk.** Hij beschrijft wat hij zag, niet wat er
  technisch misging. Vraag je af wat hij verwáchtte te zien.
- **Koppel alles terug in de chat**, niet alleen de conclusie. De gemeten regels,
  de tijdstippen en de getallen erbij, ook als ze mijn eigen conclusie
  tegenspreken. Draait er een monitor, laat dan zien wat erin staat. Hij
  beoordeelt en beslist, en dat kan alleen met de meting eronder. Gevraagd op
  30-08-2026, nadat ik een monitor aanzette, er zelf uit las en hem alleen de
  uitkomst gaf; diezelfde dag citeerde ik ook een regel van tien minuten oud als
  de stand van nu, en met de hele reeks erbij had hij dat meteen gezien.
- **Zomer- en wintertijd gaan vanzelf goed.** De eigenaar op 19-10-2026: "ik wil dat je sowieso
  rekening houd met de zomer en wintertijd. Dat moet allemaal vanzelf gaan." Bij elke wijziging aan
  tijden, prijzen per uur, planningen of opslag: denk aan de dag van 25 en die van 23 uur, gebruik
  geen lokale tijd als sleutel waar het herhaalde uur kan botsen, en meet een duur met `_tussen`
  (coach.py) of `echte_duur` en `echt_verder` (planner.py, batterij.py) (`docs/zomertijd.md`).
- Niets bouwen zonder zijn seintje. Wat er op de lijst staat betekent niet dat
  het aan mag.
- **Meldingen naar de telefoon: per beurt één verslag, plus wat de bewoner
  zelf moet oplossen.** De eigenaar op 06-09-2026: "alleen laden voltooid met een
  kleine samenvatting, en niet telkens onnodig meldingen sturen." Wie wat
  krijgt staat per persoon in het tabje Meldingen (`ontvangers.py`);
  besluiten staan standaard uit, "doet het weer" gaat alleen in de
  geschiedenis (`telefoon=False` bij `_async_tell`).
- **Elke melding is kort, en er staat geen entiteit-id in.** De eigenaar op
  21-09-2026, over "Sinds 14:47 ging er 3,2 kWh in, en toen liep hij al": "ik
  vind dat en toen liep hij al onnodig. Alle meldingen moeten gewoon duidelijk
  en kort zijn." Die bijzin is eruit; "sinds" zegt al dat de coach het begin
  niet zag. En over de sensorwacht, die de hele entiteit-id noemde: "meld zo'n
  sensor niet volledig, zeg gewoon dat er iets mis is met de integratie." De
  naam die de bewoner zelf invulde mag erin, de id gaat naar het log
  (`_LOGGER.warning` in `_async_sensorwacht`). Een bijzin die de bewoner niets
  laat doen en niets laat begrijpen hoort er niet te staan (v0.71.1).
- **Een verslag is een paar korte regels, geen alinea.** De eigenaar op
  30-09-2026, over een laadverslag van vijf zinnen: "deze tekst is veel te
  lang, moet korter en overzichtelijker. Op de telefoon past die melding
  niet." Per regel één ding: wat er klaar is, hoeveel en wanneer, waar het
  vandaan kwam, wat het scheelde (`_verslag` in coach.py, v0.102.1). Uitleg en
  uitsplitsingen horen in het paneel, niet in de melding.

## De eisen van de eigenaar

Vastgelegd op 04-09-2026, in zijn woorden, en hard: elke regel in de coach
hoort hieraan te voldoen en elke nieuwe regel wordt hieraan getoetst. Het
virtuele huis (`tests/test_virtueel.py`) meet ze na.

1. **Zo min mogelijk kosten.** "Als er bespaard kan worden, doe dat." Alle
   manieren om een kilowattuur in de auto te krijgen worden tegen elkaar
   gezet, zon en net, met teruglevering en salderen erin. Bij een vast
   contract is laden op eigen zon goedkoper en hoeft er niet naar een prijs
   gekeken te worden; bij een dynamisch contract telt alles mee.
2. **De klaar-tijd is heilig, en een uur daarvoor is hij klaar.** Het plan
   eindigt een uur vóór de klaar-tijd (`plan_end`), de klaar-tijdregel grijpt
   in zodra er minder dan dat uur over is bovenop wat er nog nodig is, en een
   lopende beurt stopt niet voor een goedkoper uur als er daarna geen uur
   reserve overblijft (`cheap-hour+reserve`).
   **Behalve met het vinkje Zonder accustand, in de goedkope uren** bij de paal (v0.185.0, standaard uit):
   dan telt de klaar-tijd niet, en eis 7 ook niet. De eigenaar op 30-10-2026: "het zou kunnen dat de auto
   niet vol is in de ochtend maar dat is dan aan de klant." (`docs/laadpaal.md`)
3. **Geen fasewissel, behalve bij een Alfen die het mag.** Een auto laadt op
   één fase of op drie, zoals het autoprofiel zegt, en aan een Easee wisselt
   de coach dat nooit: dat beschadigt het relais. Hij moduleert van 6 A tot
   het maximum van de paal, op het aantal fasen dat er is. **Sinds v0.104.0
   wel bij een Alfen** met het vinkje Fasen wisselen en de keuzelijst
   `phases`: de eigenaar op 30-09-2026, "alfen zegt zelf dat je fase wissel
   mag doen. Dus Easee houden we zo en alfen passen we aan." Op zon één fase
   zolang het dak minder geeft dan drie fasen op hun laagst, van het net drie
   (`kies_fasen` in planner.py), en alleen stilstaand: eerst 0 A, dan de
   keuzelijst (`_fasen_besluit`, `_async_fasen` in coach.py; `docs/alfen.md`).
   Buiten `_async_fasen` staat er nergens code die een fasemodus schrijft;
   dat hoort zo te blijven. **De paal zelf wisselt wel**, in de automatische fasemodus van
   een Easee, en die modus blijft: de eigenaar op 06-09-2026, "belangrijk voor
   gastauto's." In de klantwoning koos hij die nacht om 04:17 één fase op een
   driefasig profiel; de Ford trok 16,9 A op een groep van 16 A, de paal
   herstartte op drie fasen en de Ford ging in storing. Sindsdien: laadt de
   paal aantoonbaar op één fase (`_fase_nu` in coach.py, uit de verhouding
   vermogen en stroom, drie ronden stabiel), dan rekent de coach die beurt
   met één fase (`Car.phases_measured`); en trekt de auto meer dan de
   limiet, dan blijft de coach evenveel onder de groep van de paal
   (`circuit_ceiling` in planner.py, met de laagste van `circuit_limit` en
   `circuit_max`, sinds v0.108.1; `docs/laadpaal.md`).
4. **Niets van het net in de avondpiek**, van `EVENING_PEAK_START` (18:00,
   de keuze van 05-09-2026; 17:00 kostte die dag 1,65 euro) tot
   `EVENING_START` (20:00). **Sinds v0.79.0 alleen bij een vast contract**
   (`piek_dicht` in planner.py): bij een dynamisch contract is de avondpiek
   een gewoon uur op zijn eigen prijs, want daar kiest de som hem toch niet
   tenzij hij een keer goedkoop of negatief is. De bewoner van de eerste
   woning op 22-09-2026: "zou geen harde blokkade hoeven zijn als je al met
   laagste prijzen werkt"; de eigenaar: "bouw dat maar." Geldt voor de paal
   (`schijven`, `capaciteit_kwh`, `timeline`, `_keep_alive`), de batterij
   (`_Som.piek`, `_rustig_vermogen`, de negatieve prijs), de boiler
   (`boiler_schijven`) en de vaatwasser (`plan_programma`). Bij een
   vast contract komt er bovendien vóór 20:00 helemaal niets van het net bij
   op de avond die bij de klaar-tijd hoort. Zon blijft altijd beschikbaar,
   want die belast de aansluiting niet. Alleen de klaar-tijdregel en snelladen
   gaan hier overheen.
5. **Het schema van een laadpaal kent alleen "klaar om".** "Niet eerder dan"
   en "uiterlijk starten" zijn er voor een laadpaal uit; de coach kiest zelf
   het goedkoopste moment. Andere apparaten houden alle drie. Wel mag een dag sinds
   v0.270.0 meer dan één "klaar om" hebben (07:00 én 19:00), zoals de boiler.
6. **Nooit blind laden.** Zonder accustand wacht hij op de bewoner, zonder
   prijzen wacht hij op de prijssensor, allebei met de klaar-tijd als vangnet.
   Reiken de bekende prijzen niet tot een uur vóór de klaar-tijd, dan komt er
   tot ze er zijn alleen zon in: geen geschatte prijzen, geen uur zonder zon
   van het net (`alleen_zon` in planner.py). Een uur mét zon telt wel, ook
   als het dak te weinig geeft om zonder net te laden: dan vult hij aan tot
   de ondergrens van de paal tegen de bekende prijs van dat uur; bij een
   vast contract vóór 20:00 pas vanaf een kwart van die ondergrens, ook voor
   het uur van nu (`ZON_AANDEEL`, v0.109.0). De eigenaar op
   05-09-2026: "wat zon om 14 uur met een goedkope prijs weegt zwaarder dan
   een iets goedkopere nacht." Met zondag uitgevinkt en klaar-tijd maandag
   06:00 laadt hij dus het hele weekend op zon, en plant hij de nacht zodra
   de prijzen van maandag zondag rond 13:00 binnen zijn. De klaar-tijdregel
   rekent daarbij met wat er fysiek nog in kan (`capaciteit_kwh`), niet met
   wat er aan prijzen bekend is.
7. **Liever iets eerder vol dan niet vol.** De eigenaar op 06-09-2026, na de nacht
   waarin de Ford op 86% in storing bleef staan. Vier dingen horen erbij.
   "Klaar" van de paal is niet "vol": zegt de accustand dat er nog iets in
   moet, dan start de coach de paal één keer opnieuw en gelooft hij "klaar"
   pas als de auto na een kwartier nog niets doet (`_niet_vol`,
   `HERSTART_WACHT` in coach.py); dat geldt ook voor een auto die niet in
   Home Assistant zit, want na een opgegeven stand telt de coach zelf verder
   met de teller van de paal. Zo'n geschatte stand krijgt een uur extra in
   de klaar-tijdsom (`Car.soc_estimated`, `ESTIMATED_SOC_EXTRA_HOURS`). Een
   auto die bovenin gas terugneemt wordt gemeten terwijl hij zelf de rem is,
   per band van tien procent, en de volgende beurt rekent daarmee
   (`car_pace` in de instellingen, `_tempo_leren` in coach.py,
   `_uren_met_afbouw` in planner.py). Sinds v0.128.0 het gemiddelde van de
   remronden vanaf de accustand waar hij begon te remmen, niet het laagste
   punt voor de hele band (`docs/laadpaal.md`). En is de klaar-tijd voorbij terwijl de
   auto niet vol is, dan laadt hij op vol vermogen door (`overdue`).
   Sinds v0.153.0 laadt hij bij het inpluggen even proef als hij wil wachten
   (`proefladen` in het autoprofiel, standaard aan): neemt de auto niets, dan
   probeert hij het opnieuw en meldt hij het binnen het uur, en een laadstatus
   met een storing (`status_entity`) geeft een nieuwe proef (`docs/laadpaal.md`).

## Waar de rest staat

Wat hierboven staat geldt altijd. Waarom een regel is zoals hij is, met de
metingen en de woorden van de eigenaar erbij, staat per onderwerp in `docs/`.
**Lees het bestand van het onderwerp waar je aan werkt voordat je iets
verandert, en schrijf nieuwe uitleg bij een uitgave dáár, niet hier.** Dit
bestand leest Claude Code elke sessie helemaal in, en boven 150.000 tekens
(samen met `C:\dev\CLAUDE.md`) waarschuwt hij; op 24-09-2026 stond het op
143.500 en is het daarom gesplitst. Verwijs er gewoon naar en niet met
`@docs/...`, want zo'n verwijzing wordt alsnog elke sessie ingelezen.

| werk je aan | lees eerst |
|---|---|
| de laadpaal: proefladen bij het inpluggen en een auto in storing, de zonverwachting per voorspeller (Forecast.Solar telt op het eind van het uur) en de zoncorrectie, die bij zonsopkomst nog niet oordeelt (v0.189.0), de zon zonder paneelgegevens (eigen opwek en het weer, zon.py), een herstart midden in een beurt en de zekering van de groep als vast plafond, omlaag snel voor de zekering: twee metingen of een stand die blijft staan (v0.218.0), en één meting telt ook niet met te weinig punten voor een mediaan (v0.221.0), de modus zonder planning (Snel, Continu, Zon), "laden tot" en de laadlimiet van de planning, het verslag, de zon en de meter, wekken en fasen, het laadtempo, de accustand, de sensorwacht (één melding als het internet weg is, v0.175.0; het internet alleen als de integraties zelf stil zijn, niet sinds de herstart en geen kritiek voor wat de coach herlaadt, v0.291.0, `_integratie_meldt`; alleen wat het eerst deed, v0.178.0; geen kritiek voor wat nog nooit iets meldde en een paal zonder auto, v0.184.0; en voor een apparaat dat hij alleen uitleest, v0.190.0; en de accustand van een auto die niet aan de paal hangt, v0.211.0), één melding per storing en een tweede pas na drie dagen (v0.248.0), een accustand die vastzit (v0.176.0), zonder accustand in de goedkope uren (v0.185.0), de marge onder de hoofdzekering zelf instellen en een auto die laadt die ook uitgaat (v0.192.0), het verslag dat de kWh van het geld noemt (v0.193.0), hervat in de Easee-app als Snel en de velden voor de kaart (v0.197.0; alleen het maximum, en niet als slim laden van Easee meestuurt, v0.197.1), iets anders dat de Easee ook stuurt: één melding en niet vechten, en de fasemelding die de groep noemt (v0.198.0), en uitleg in plaats van kritiek als de paal zelf één fase kiest bij een auto die er op drie laadde (v0.200.0), en na een opstart eerst herstellen, dan melden (v0.203.0), een paal die een auto meldt terwijl de auto zegt dat hij weg is of dat er geen kabel in zit (v0.208.0), een paal die offline is: één keer herladen en het zeggen, klaar blijft klaar na een dip van de Equalizer, en een melding over de paal als die de limiet niet aannam (v0.209.0), en online na herladen of een herstart dat nog niet terug is (v0.210.0), een herinnering als de auto niet aan de paal hangt, vast of slim (v0.212.0), meer klaar-tijden op een dag: 07:00 én 19:00, met de herinnering per klaar-tijd (v0.270.0, `MEER_KLAAR_TYPES`), een opgegeven accustand die niet achterloopt op de teller, en het verslag dat eindigt als hij stopte (v0.234.0), de tweede vraag naar de accustand bij elke beurt (v0.238.0), herladen tijdens een internetstoring: nog eens als het internet terug is, en geen "komt niet terug" als de paal er al is (v0.240.0), een paal die de stroom aanneemt en niets vrijgeeft: de paal krijgt de schuld, niet de auto (v0.241.0), Snelladen en een klaar-tijd die voorbij is in de tijdlijn, de vooruitblik en de batterij, en de accustand die een herstart overleeft: het ijkpunt in de bewaarde beurt, een kwartier de laatste stand als de sensor zwijgt, en een verslag dat na een herstart niet dubbel telt (v0.252.0, `SOC_STIL_HOUDEN`), en een herstart vóór de eerste stap van de teller die die stap niet kwijtraakt (v0.298.0, `staart_voor`), en geen melding over een herstart als de stekker eruit gaat terwijl de paal even klaar zegt (v0.257.0), en de vraag naar de accustand die van elke telefoon weggaat na een antwoord, met Zonder accustand standaard aan bij vaste goedkope tijden (v0.259.0), een teller die eens per uur een stap zet en de accustand die daardoor vast leek, een offline paal die na de storing nog eens herladen wordt, de naam van een integratie in plaats van de titel, en een sensor die niet meer bestaat (v0.265.0), geen "nog niet vol" over een auto op de laatste procent (v0.287.0), een nieuwe beurt als de auto terugkomt na een paal die bleef hangen (v0.216.0), weg is ver weg en een kabelsensor met tekst (v0.213.0), de tijdlijn, het gemeten plafond, een slapende omvormer, het merk van de auto en een slapende Tesla, de laadbeurt en de actieradius op de kaart | `docs/laadpaal.md` |
| een Alfen, of iets aan de paalsturing | `docs/alfen.md` |
| onderverdeelkasten en groepen met een eigen zekering, de kaart Belastingen in je huis (v0.168.0), en de fase per apparaat (v0.169.0), gemeten aan een sprong en voorgesteld bij Hangt op fase (v0.301.0, fasetest.py, `phase_measured`) | `docs/groepen.md` |
| de thuisbatterij: de standen, de regelaar en zijn geduld, de batterij die zelf nul op de meter doet, de sensor, de volle beurt, de auto helpen, voorrang bij zon en bij planningen, het laadrendement van de auto, een herstart, hoe de coach prijslijsten leest, de temperatuur met de melding en de ventilator, en Growatt (uitlezen, en sinds v0.150.0 sturen met een laadschema), en een integratie die na een storing niet opkomt (v0.166.0, elke integratie) of geladen is en niets meer meldt (v0.188.0, niet bij een omvormer die slaapt of een helper, v0.190.0; stil sinds de opstart bij de eerste controle, v0.195.0; niet na een waarde sinds de start, v0.223.1) of om opnieuw inloggen vraagt (v0.176.0), en het huisverbruik na een nieuwe netmeter (v0.170.0, `_net_afname`), en de nachttelling van een Growatt die een herstart overleeft (v0.171.0), het schema dat na het vak eruit gaat en een dag die hij achteraf narekent (v0.174.0), en een nacht zonder netladen die de dag ook afsluit (v0.179.0) en zon die de accu laadt die geen vak is (v0.181.0), en bij een laadschema geen noodstroom, balanceren of vakantiestand en de auto helpen tot de vloer (v0.186.0), en netladen met een zon die de verwachting niet zag (v0.194.0, `zon_marge`; de dagen van voor de coach nagerekend, v0.196.0, en vandaag na zonsondergang, v0.196.1), en een batterij die even weg is en daarna geen andere sturing (v0.199.0), en een andere opgegeven inhoud waarna hij opnieuw leert, met geen stukken die niet kunnen (v0.201.0), en een batterij die niets levert terwijl het huis van het net haalt, ook een Growatt (v0.202.0), en een laadschema van iemand anders in de Growatt (v0.215.0), en een voorzichtige zon vóór zonsopkomst als de ruil met de zon de reden is om van het net te laden, en vasthouden alleen voor een tik (v0.219.0), en een batterij die niets opneemt (v0.228.0, `_neemt_niet_op`), met een half uur dat ook vol raakt als een ronde net langer duurt dan een minuut (v0.235.0, `_half_uur`), en netladen boven de inkoopgrens dat zegt wat het is (v0.244.0, `_netladen_zin`), en de wekelijkse volle beurt van het net, ook met laden uit het net uit (v0.246.0, `vol_lukt_nog`), en de vloer van een Growatt die ook omhoog leert, na een half uur (v0.249.0, `GROWATT_VLOER_DUUR`), en niet meezakt met een accu die stil leegloopt (v0.255.0, `growatt_ontladen`), en het kasboek dat niet meer over de bus gaat: het event `domotiapp_coach_settings_updated` zonder de instellingen (v0.251.0, `instellingen_gewijzigd`), en een accu die zelf nul doet die het huis niet voedt om het daarna terug te kopen (v0.254.0, `_terugkopen`), en een bedrijfsmodus die de bewoner zelf koos: laten staan en zeggen (v0.258.0, `_async_hand`), bij de naam die Home Assistant hem geeft (v0.264.0), en een zonmarge per soort dag: de dagen met een verwachting als die van morgen (v0.260.0, `ZON_SOORT_DEEL`), en de zin als de laadpaal laadt bij een batterij met een laadschema (v0.261.0), en de wekelijkse volle beurt die drie dagen mag schuiven (v0.262.0, `VOL_RUIMTE`), en zon opladen dat geen laadbeurt van het net is: niet elke minuut wisselen (v0.263.0, `_laadt_van_net`), en vasthouden voor een kleine terugkoop dat niet aan en uit springt (v0.265.0, `HOUD_MIN`), en handelen voor een kleine verkoop dat niet pendelt: een beurt die loopt afmaken, en de regelaar die bij handelen op de meter mikt (v0.266.0, `_handel_verder`), en herladen op de achtergrond dat de ronde niet afbreekt, met de naam van de integratie per apparaat (v0.267.0, `_herlaad`), en een volle beurt die vandaag niet lukt: alleen op de laatste dag van de ruimte op de telefoon (v0.275.0, `vol_morgen_nog`), en de boiler van het net: standaard staat de batterij stil, met het vinkje helpt ze boven haar grens (v0.278.0, `met_boiler`, `boiler_grens`, `hulp_grens`), en elke nacht gisteren nakijken met het cijfer op de kaart, en voorzichtiger van het net laden na verlies (v0.283.0, `nakijken`, `net_schaal`, `_voorzichtig_netladen`), ook met een accustand zonder statistiek: uit de recorder (v0.286.0, `_async_uur_uit_recorder`), en een Growatt die vol in zijn vak vasthoudt in plaats van nul te heten, met zijn laadschema over een herstart (v0.285.0, `_growatt_naar_geheugen`, `growatt_hersteld`), en een vak dat om 08:00 nog loopt dat niet doorschuift naar het stuk van vannacht (v0.289.0, `growatt_stuk_eind`; ook een stopgrens van daarvoor uit het geheugen, v0.292.0, `growatt_vol_nakijken`), en vasthouden dat blijft tot het laadvak begint (v0.293.0, ook voor het vak loopt als de stopgrens bij de accu ligt), en de laatste procent van de volle beurt die de batterij zelf afmaakt: geen "volgt niet" (v0.290.0, `VOL_ZELF`), ook boven zijn eigen laadgrens en na Nu vol laden (v0.297.0, `vol_eind`) | `docs/batterij.md` |
| de vaatwasser: de accu als derde bron, Mag uit de accu en mag uitlopen tot (v0.281.0, `AccuUur`, `_accu_uren`, `may_overrun`), Home Connect, Home Connect Local, een domme vaatwasser, de eindtijd, na de klaar-tijd; en de wasmachine en de droger (Miele, tellen op een energieteller), en een herstart midden in een beurt (de recorder in de woorden van Miele, v0.187.0), en een nu-startknop naast de vrijgaveknop (v0.204.0), en even van het netwerk: offline, het laatste programma, een start die niet aankomt en een melding als hij geen programma laat zien (v0.242.0), en een seconde `unknown` bij het terugkomen, midden in een beurt (v0.245.0), en even weg is geen kritiek: de sensorwacht alleen in de geschiedenis, en één melding als hij vrijgegeven is en de klaar-tijd dichtbij komt (v0.250.0, `_sensoren_opgevangen`), en de machine zelf aanzetten als de startknop weg is (v0.294.0, `_async_stroom_aan`, het veld Aan/uit), en de vooruitblik die zegt welk deel uit de zon en de accu komt (v0.299.0, `programma_bronnen`), en met de stroom uit eerst aanzetten, ook met de startknop erbij, met de eerste mislukte druk als INFO (v0.305.0), en bij gelijke kosten het moment met de meeste zon in plaats van het eerste (v0.311.0, `programma_zon`) | `docs/vaatwasser.md` |
| de boiler, en met het schema uit geen valse kritiek, eruit per uur van vol tot vol, meer klaar-tijden op een dag en een beurt die loopt afmaken (v0.269.0, `vol_echt`, `also_done_by`, `afmaken`), en aan op zon vanaf een eigen drempel met hysterese en nalooptijd, op de meter van nu (v0.271.0, `boiler_zon`, `_meter_nu`), en Nu opwarmen tot vol en een keer per week helemaal heet tegen legionella (v0.276.0, `nu-opwarmen`, `legionella_voor`), en van het net alleen onder een eigen grens met een gascontract, Reken uit, een bericht met Overnemen bij een andere gasprijs, en het stilstandverlies met de watermeter (v0.277.0, `boiler_net_grens`, `gas_grens`, `stil_kwh_h`), en de bewoner die wint: met de hand aan is Nu opwarmen, met de hand uit blijft uit tot de volgende geplande beurt, en een tweede tik zet hem echt uit (v0.279.0, `_boiler_hand`, `hand_uit`, `niet_afmaken`), en een gemist vol vat: eerst vol meten, dan uit, een proef die trekt wint van de som, en het vat uit één beurt (v0.280.0, `vol-meten`, `vat_onbekend`, `vol_uit_beurt`), en Laatst vol met het aantal dagen, ook zonder legionella, en de sensor Laatst vol voor een kaart (v0.282.0, `heetTekst`, `BoilerLaatstVolSensor`), en geen minuut aan op het restje van een uur boven de grens of in de avondpiek (v0.288.0, `speling`), en de vooruitblik met de uren onder de grens en de beurten voor latere klaar-tijden (v0.295.0, `boiler_later`, `blokken_later`), en het geleerde vermogen uit dezelfde aanzettingen als de seconden, en vervangen als het een kwart afwijkt (v0.296.0, `BOILER_VERMOGEN_AFWIJKING`), en na tappen niet drie uur wachten, een poging op de zon op een vol vat en geen start op één ronde (v0.302.0, `BOILER_TAP_L`, `zon-poging`, `_meter_vast`), en geen zon in het plan die een batterij of paal hoger in de voorrang krijgt (v0.302.0, `zon_bezet`, `_zon_bezet`), en de zin onder de grens met het rendement van de ketel en een zin als de grens van Reken uit afwijkt, en de zin van gasgrens met het eerste blok voor een latere klaar-tijd (v0.303.0, `gasZin`, `gasGrensZin`, `boiler_later_zin`), en 's avonds "vannacht om" in elke zin met `_dag_om`, met de klaar-tijd in de zin van gasgrens (v0.304.0), en een batterij hoger in de voorrang die even ontlaadt die haar ruimte houdt, en geen `from_grid` voor een boiler die de coach uitzet (v0.305.0, `_zon_correctie`), en een beurt van het net afmaken zolang later niet echt goedkoper is (v0.307.0, `net_loopt`, `_boiler_echt_goedkoper`) | `docs/boiler.md` |
| de airco: bijverwarmen of bijkoelen op zon (of op goedkope uren als de bewoner dat kiest), geen thermostaat, Mitsubishi Electric en Fujitsu (Atlantic Cozytouch) als merk (v0.205.0), de bewoner die wint, de cloud die een minuut doet, eerst de stand en dan de temperatuur, en een airco die niet luistert (v0.205.0), wat hij van de kamer leert: afkoelen en wat een graad kost (v0.207.0, `kamer.py`), en het contract met de airco-kaart | `docs/airco.md` |
| Historie en het rapport, het verbruik per apparaat (zoals het energiedashboard), batterij geladen en ontladen, de tijdlijn in Historie, meerdere omvormers, gas en water, eerdere contracten, de lekmelding, de batterij op de kaart en in de pop-up, en Per fase, de datum bij een kwartier en het bestand voor Excel (v0.180.0), met een fasepiek die tien seconden aanhield (v0.182.0), en een laadbeurt die op de dag staat dat hij laadde (v0.193.0), en een sensor die er later bij komt met een eigen inhaalslag (v0.247.0), en aanwijzen bij water en gas op de goede balk (v0.256.0), en water in liters (v0.264.0, `volume`), en Per apparaat: elk apparaat bij naam in de lijst, de kosten per apparaat zoals het rapport, en tikken voor zijn verloop met de piek (v0.268.0, `vakKosten`, `paintVerloop_`), en Gedetailleerd: een dag per vijf minuten voor Energie, Per apparaat, Gas en Water, de blokjes van gas en water in de eigen opslag, en Historie indelen zoals het overzicht (v0.273.0, `detail.js`, `blokjes`, `HISTORIE`), en In geld per uur bij Week, Maand en Jaar, ook per apparaat en in het rapport, zonder het vak op de eindtijd (v0.310.0, `laadUren_`, `kostenPerVak`, `voorEinde`) | `docs/eerste-woning.md` |
| een smart plug: de lijst met apparaten en hun iconen, altijd aan (ook voor een vaatwasser, en sinds v0.177.0 een vriezer, koelkast, wasmachine en droger aan een smart plug, met meten op de stekker), de melding Apparaat staat uit, en één melding voor stekkers die samen wegvallen (v0.178.0), vanaf het wegvallen zelf en terug in één regel (v0.183.0), en die na elkaar wegvallen in één keer de telefoon (v0.203.0) | `docs/smart-plug.md` |
| de vriezer en de koelkast: uitlezen en melden (deur open, te warm, storing), niet sturen, en een storing die een open deur is (v0.214.0) | `docs/vriezer.md` |
| het paneel: alleen wat van toepassing is per installatie (v0.186.0, `toepassing.js`), wie wat ziet (bewoner en installateur, Instellen achter de kaart), de apparaatlijst en de ruimtes daarin, de volgorde op het overzicht en twee kolommen apparaten op een telefoon (v0.206.0), waar het schema van een apparaat staat, de vooruitblik op het overzicht en "Wat gaat hij doen" voor boiler en programma's, en een venster dat de pagina erachter stilhoudt (`openSheet`, v0.222.0), en een kop die op elke breedte past (`STANDEN`, v0.226.0), met het abonnement onder het logo en COACH (v0.237.0), met tabbladen die elk een eigen icoon hebben en nooit gemengd zijn (v0.227.0), en een woning zonder zonnepanelen (v0.231.0; het rondje Opwek en Historie, v0.233.0; Verbruikt in Historie, v0.236.0), en tikvlakken van minstens 44 px in Instellen, zoals Reken uit (v0.300.0), en Wat gaat hij doen bij elk apparaat dat de coach stuurt: de boiler met blokken voor later en zijn grens als lijn, en zonder plan de prijzen met de reden (v0.303.0, `zonderPlan`) | `docs/paneel.md` |
| de berichtenbox (het belletje), de herinnering voor de meterstanden, het bericht dat een contract afloopt of dat de prijscontrole omslaat, en Vraag het de DomotiTech Bot: het gesprek, tickets met foto's, de websocket, de gebeurtenis en de pushmelding (v0.220.0), en de namen COACH en Coach Assist en het logo (v0.223.0), en het gesprek zoals WhatsApp: eigen rechts, eerdere dagen in een keuzelijst, openen bij het laatste bericht (v0.224.0), en het pakket: een grens op vragen en tickets per dag, geen Coach Assist, het abonnement in het paneel, de fabrikant COACH en nergens meer DomotiApp (v0.225.0), en zonder Coach Assist wel een storing (v0.226.0), en tikken op de melding opent Coach Assist op het ticket (v0.229.0), en gesloten is gesloten met opruimen na 1, 30 en 90 dagen (v0.230.0), dat sinds v0.239.0 ook elk uur echt loopt, en drie bewegende puntjes zolang Coach Assist bezig is (v0.243.0), en elke melding opent de plek in het paneel, met knoppen voor de accustand (v0.232.0), en een bericht dat echt gelezen raakt: `bericht` in plaats van `id` (v0.256.0), en een regel als het vinkje sturen uit of aan gaat, met wie (v0.264.0, `async_mag_sturen`) | `docs/berichten.md` |
| zomer- en wintertijd: wat de coach daar zelf goed doet (de kwartieropslag in UTC, de klok van de regelaar, het uur dat twee keer komt, `_tussen`), de planner en de batterij in echte uren (`zet_zone`, `echte_duur`, `_klokuren`), en wat er nog open staat | `docs/zomertijd.md` |
| wat een herstart overleeft: waar elke sessie bewaard wordt, `GeheugenStore` (v0.172.0), en de proef met een herstart halverwege bij elke nieuwe regel; eerst herstellen, dan sturen: een reserve niet vasthouden als de bron er weer is, en hoe lang elke integratie na de opstart nodig heeft (v0.217.0), zonder een omvormer die slaapt of wat al weg was (v0.223.2); niets van het net inplannen op de schatting zolang de voorspeller eraan komt, met een geleerde wachttijd (v0.253.0, `_bron_wacht_tot`); en komt hij niet terug, zijn laatste kromme in plaats van de schatting (v0.274.0, `_zon_laatste`); het laadschema van een Growatt (v0.285.0) | `docs/herstart.md` |
| de taal: Nederlands en Engels, de instelling Taal bij Installatie, `t()` en de Engelse lijsten (`i18n.js`, `i18n/en/`), de woordenlijst, en wat (nog) Nederlands blijft | `docs/taal.md` |
| het contract: de leverancierscatalogus, de prijsopbouw en de controle tegen de all-in sensor, "Ja, dit klopt", de kale marktprijs als reserve, gas en water per energiebron, vast/variabel/dynamisch, looptijden en "nieuw contract afgesloten", teruglevering voor en na 1-1-2027 en salderen per afrekenperiode, de schaal in de coach, Portugal, en een prijs vanaf een datum: de energiebelasting op 1 januari voor vast, gas en dynamisch (v0.272.0, `prices_from`, `op_dag`), en salderen per blok: op oudjaar de uren van 1 januari zonder salderen, ook in de vlakke uren van een vast contract (v0.284.0, `Tariff.later`), en een vergoeding alleen overdag en de teruglevering vanaf een datum, met de catalogus voor 2027 (v0.306.0, `fee_daytime`, `vergoeding`), en na salderen een contract zonder bedragen dat het zegt, minstens de helft van je stroomprijs en de maandbodem (v0.308.0, `na_salderen_leeg`, `feed_in_half`, `feed_in_month_floor`), en op Contract een blok per periode met alle bedragen ingevuld, en een nieuwe periode die alles overneemt (v0.309.0, `paintVanaf_`, `nieuwePeriode_`, `vastzetten_`) | `docs/contract.md` |

## Wat gelijk moet blijven

Twee plekken die hetzelfde doen en uit elkaar kunnen lopen. Verander je de ene,
dan de andere in dezelfde uitgave.

- **De paalsturing, voor Easee en Alfen.** Elke wijziging wordt voor allebei
  gebouwd en beproefd (`CHARGER_CONTROL` in const.py; `docs/alfen.md`). De ene
  uitzondering is de fasewissel (v0.104.0), die alleen voor Alfen bestaat; de
  proef is dan dat een Easee nooit wisselt (proef 130, test_virtueel.py).
- **Elk nieuw veld van `Plan`** hoort ook in `_tijdlijn` in coach.py, anders
  haalt het het paneel niet; proef 69 in test_coach.py (`docs/laadpaal.md`).
- **De vormen van een prijslijst**: `_prijsrijen` in coach.py en
  `readSchedule` in data-source.js lezen dezelfde vier (`docs/batterij.md`).
  De ingebouwde Nord Pool en de reserveprijssensor (v0.101.3) lopen via de coach:
  `_prijsbron` en `_async_nordpool` in coach.py, en het paneel neemt die lijst
  over via `domotiapp_coach/prices` (`laadCoachPrijzen` in data-source.js).
- **De voorrang**: `zon_regels` en `plan_regels` in planner.py tegenover
  `zonRegels` en `planRegels` in voorrang.js (`docs/batterij.md`).
- **Wat er aan een smart plug hangt** (v0.120.0): `STEKKER_APPARATEN` in const.py
  (met het lidwoord voor een melding) en `PLUG_APPLIANCES` in devices.js (met het
  icoon); test_rapport.mjs legt ze naast elkaar (`docs/smart-plug.md`).
- **Een batterij die de coach alleen uitleest** (v0.123.0): `BATTERIJ_ALLEEN_LEZEN` in
  const.py en `readOnly` in `BATTERY_BRANDS` (devices.js); en een batterij met een laadschema
  (v0.150.0, Growatt): `BATTERIJ_SCHEMA` en `schema`. test_rapport.mjs legt ze naast elkaar.
- **Mag uitlopen tot** (v0.281.0): `uitloop` in `_days` (coach.py, alleen `PROGRAMMA_TYPES`) en `UITLOOP` in
  `timesFor` (schedule-sheet.js, alleen `PROGRAM_TYPES`); test_rapport.mjs en proef 311 (`docs/vaatwasser.md`).
- **De vaatwasserprogramma's**: `PROGRAMMAS` in planner.py en
  `DISHWASHER_PROGRAMS` in devices.js; test_rapport.mjs legt ze naast elkaar.
- **De typen met een programma**: `PROGRAMMA_TYPES` in const.py en
  `PROGRAM_TYPES`, `RELEASE_TYPES` in devices.js (`docs/paneel.md`); sinds v0.124.0 ook
  wasmachine en droger, en test_rapport.mjs legt ze naast elkaar.
- **De merken**: elke lijst in devices.js hoort in `ALL_BRANDS` van const.py, anders weigert de
  websocket het opslaan (de airco tot v0.124.0); test_rapport.mjs controleert het.
- **Salderen en de terugleverprijs**: `_salderen`, `_tariff`, `_prices` en
  `NETTING_ENDS` in coach.py en const.py tegenover `salderen`, `prijsOp` en
  `SALDEREN_TOT` in geld.js (`docs/eerste-woning.md`), en `terugleverBekend`
  in geld.js, dat zegt of een batterij kan handelen (v0.128.2, `docs/batterij.md`). Sinds
  v0.134.0 saldeert de coach niet meer als het huis over de afrekenperiode netto teruglevert
  (`_saldeert`, `_tarief`; Historie rekent nog met het vinkje), en heeft een vast contract
  een vergoeding en kosten voor na 1-1-2027: `_teruglevering` in coach.py tegenover
  `vasteTeruglevering` in geld.js (`docs/contract.md`). Opnieuw uitrekenen (v0.136.0) neemt de
  prijs van toen met `_vast_op` in coach.py, dat `prijsOp` volgt zonder de verdeling per
  afrekenperiode.
- **De zon in de thuisbatterij**: `zon_in_accu` in batterij.py (per dag in
  `solar_stored_days`) en de schatting `zonInAccu` in `huisMetAccu`
  (views/history.js) voor de uren daarvoor; `balans` in geld.js telt ze op
  dezelfde manier (`docs/eerste-woning.md`).
- **Portugal** (v0.137.0): `periodo`, `preco`, `terug` en `zomertijd` in tarifas.py tegenover dezelfde
  namen in tarifas.js; test_prijsopbouw.py en test_rapport.mjs rekenen dezelfde 22 gevallen na (`docs/contract.md`).
- **De prijsopbouw** (v0.129.0): `zon_op_onder`, `overdag`, `bonus`, `markt_terug` en `terug` in
  prijsopbouw.py tegenover `zonOpOnder`, `overdag`, `bonusOp`, `marktTerug` en `terugOp` in geld.js
  (`docs/contract.md`). Sinds v0.135.0 ook `kosten_per_kwh` en `schaal_per_jaar` tegenover
  `kostenPerKwh` en `schaalPerJaar`, en salderen per afrekenperiode: `async_afrekening` in coach.py
  levert wat `aandeelOp` en `schaalKosten` in geld.js voor Historie lezen.
- **Na salderen** (v0.308.0): `na_salderen_leeg` in berichten.py tegenover `naSalderenLeeg` in geld.js, en `helft_minimum`
  in prijsopbouw.py tegenover `helftMinimum` in geld.js; test_coach.py (proef 330), test_prijsopbouw.py en test_rapport.mjs
  rekenen dezelfde gevallen na (`docs/contract.md`).
- **Een prijs vanaf een datum** (v0.272.0): `op_dag` en `contract_op` in prijsopbouw.py tegenover `opDag` en
  `contractOp` in vanaf.js, voor `fixed`, `gas` en `dynamic` (`VANAF_VELDEN`); test_prijsopbouw.py en
  test_rapport.mjs rekenen dezelfde gevallen na (`docs/contract.md`).
- **De fase van een apparaat en een groep** (v0.169.0): `apparaat_fase`, `groep_fase` en `groepen_keten` in
  planner.py tegenover `apparaatFase`, `groepFase` en `groepenKeten` in devices.js; test_planner.py en
  test_rapport.mjs rekenen dezelfde gevallen na (`docs/groepen.md`).
- **De taal** (v0.139.0): `kiesTaal` in i18n.js (het paneel) en `kies` in taal.py (wat de coach
  schrijft) kiezen dezelfde taal uit `installation.language` en die van Home Assistant. Elke tekst die
  iemand leest gaat door `t()`; het Nederlands is de sleutel en blijft in de bron (`docs/taal.md`).
- **De klok van het huis** (v0.138.1): de coach schrijft zijn tijden zonder tijdzone, in de tijd van
  Home Assistant. Leg ze in het paneel naast `huisNu()` uit format.js, niet naast `new Date()`, en zet
  een tijd met tijdzone uit Home Assistant om met `huisTijd`; wat Home Assistant om een echt moment
  vraagt krijgt `vanHuis(...)` (`docs/paneel.md`).
- **De volgende keer meterstanden** (v0.130.0): `meterstand_volgende` in berichten.py en
  `volgendeMeterstand` in views/notifications.js (`docs/berichten.md`). In Portugal geen van
  beide (v0.138.0): `meterstand_bericht` met het land, en de groep Herinneringen weg.
- **Het contract met de kaarten van DomotiApp Lovelace** (v0.110.0, `CONTRACT` in
  entiteit.py, `docs/vaatwasser.md`). De eigenaar op 11-10-2026: "wanneer er iets bij komt in
  de coach wat invloed heeft op de lovelace kaart, dat dat goed opgepakt wordt." Een kaart
  vindt de entiteiten aan het apparaat en de `translation_key`, en leest alleen attributen
  (`contract`, `type`, `stand`, `entiteiten`, ...), nooit de tekst van de toestand. Dus: niets
  daarvan hernoemen of weghalen; toevoegen mag. Moet er toch iets anders, dan `CONTRACT`
  omhoog en de docs mee. Zeg het in dezelfde sessie tegen de lovelace-sessie (of in de
  notities als die niet open staat), en geef na de uitgave een echte dump van de entiteiten
  door. De vaatwasserkaart ging eerder stuk doordat de startsensor van tijdstip naar tekst
  ging (v0.100.1), en niemand zag het.
- **De vooruitblik** (v0.133.0): `vooruitblik` in coach.py schrijft de vorm die `vooruitUren`
  en `momentRegels` in vooruitblik.js lezen (`van`, `tot`, `prijzen`, `zon`, `huis`,
  `apparaten` met `blokken`, `voorrang_zon`, `voorrang_plan`); proef 174 in test_coach.py en de
  proef "de vooruitblik" in test_rapport.mjs (`docs/paneel.md`).
- **De fasen in de kwartieropslag** (v0.180.0): welke sensoren `_wat_volgen` in archive.py van een fase
  bewaart (de stroom, anders het vermogen en de spanning) en `faseBronnen` in fasen.js leest; de ampères
  met `phaseAmps` (data-source.js), zoals `_phase_amps` in monitor.py (`docs/eerste-woning.md`).
- **Wat van toepassing is** (v0.186.0): elke functie in `toepassing.js` volgt wat de coach doet, met de
  functie in coach.py of monitor.py erbij (`_temp_nodig`, `_async_verbruikswacht`, `async_current_load`,
  `_growatt_batterij`, `_batterij_van`, `_fasetest_kan` naast `fasetestKan`), en `paal_velden` in entiteit.py naast `klaarTijdTelt` (v0.197.0). Gaat de coach iets anders doen met een instelling, dan de voorwaarde
  mee; test_rapport.mjs tekent het paneel per installatievorm (`docs/paneel.md`).
- **De marge onder de hoofdzekering** (v0.192.0): `hoofd_marge` in planner.py en `hoofdMarge` in toepassing.js
  (de kaart in Voorkeuren) trekken dezelfde ondergrens; proef 80 in test_planner.py en test_rapport.mjs rekenen
  dezelfde gevallen na (`docs/laadpaal.md`).
- **De herinnering om de auto aan te sluiten** (v0.212.0): `HERINNERING_STANDAARD` en `HERINNERING_LEREN` in planner.py
  tegenover dezelfde namen in voorkeur-velden.js, en `STANDAARD_SOORTEN` in ontvangers.py tegenover die in
  notifications.js; proef 81 in test_planner.py en test_rapport.mjs (`docs/laadpaal.md`).
- **De tickets voor de DomotiTech Bot** (v0.220.0): `CONTRACT` en de standen in tickets.py, de opdrachten
  `domotiapp_coach/tickets/*` in websocket.py (sinds v0.225.0 met `set_plan` en `pakket`) en de gebeurtenis `domotiapp_coach_ticket` zijn de afspraak met de kaart
  van DomotiApp Lovelace en met de beheerkant; `STANDEN` in tickets-sheet.js volgt dezelfde standen. Toevoegen mag,
  hernoemen of weghalen alleen met een hoger contract (`docs/berichten.md`).
- **Wanneer een kaart vraagt hoe vol de auto is** (v0.117.0): `soc_ask` in coach.py
  (de number `accustand` voor DomotiApp Lovelace) en `vraagAccustand` in devices.js
  trekken dezelfde grens (`docs/laadpaal.md`).
- **Opgeleverd en wat er in de batterij zit** (v0.107.0): `Voorraad` in
  batterij.py schrijft per dag `realized_days` naast het kasboek `earned_days`,
  en `stock_euro`; `accuVerdiend` in geld.js leest ze allebei, `balans` haalt
  het verschil van zonder af, en `opgeleverdTekst` in battery.js zet Opgeleverd op
  de kaart (sinds v0.118.1 zonder "Wat erin zit"; `docs/batterij.md`).

## Hoe het in elkaar zit

| bestand | wat het doet |
|---|---|
| `planner.py` | alle denkwerk, kent Home Assistant niet, is los te draaien |
| `planner.py`, onderaan | het denkwerk voor een apparaat met een programma: `plan_programma`, `programma_kosten`, `PROGRAMMAS`, en daaronder dat voor een boiler: `plan_boiler`, `boiler_schijven`, `boiler_nodig`, en voor een airco: `plan_airco`, `airco_nodig`, `airco_goedkoop`, `AIRCO_AAN_OP` (v0.119.0) |
| `batterij.py` | het denkwerk voor een thuisbatterij, kent Home Assistant ook niet: `plan_batterij` (de stand), `Regelaar` (de snelle lus), `verdiend` (het kasboek), `rendement_uit_tellers` |
| `coach.py` | leest sensoren, stuurt de paal aan, houdt de laadbeurt bij |
| `websocket.py` | wat het paneel mag opvragen en wijzigen |
| `sensor.py` | de eerste eigen entiteiten (v0.100.0): per apparaat met een programma een sensor "<apparaat> start" ("om 14:00", "morgen om 09:00", het tijdstip in `start`), voor een keukenkaart of een automatisering. Volgt het besluit op de eventbus, rekent zelf niets (`docs/vaatwasser.md`) |
| `entiteit.py`, `button.py`, `binary_sensor.py`, `select.py`, `switch.py`, `time.py`, `number.py` | het contract met de kaarten van DomotiApp Lovelace (v0.110.0): per coach-apparaat een eigen apparaat in Home Assistant, vaste `translation_key`s, en op de sensor `contract`, `type`, `stand`, `entiteiten`. De attributen zijn het contract, niet de toestand (`docs/vaatwasser.md`) |
| `storage.py` | de instellingen op schijf |
| `monitor.py` | de zekeringbewaking en de wachthond |
| `report.py` | het pdf-rapport |
| `frontend/src/` | het paneel, ES-modules zonder buildstap |
| `frontend/src/schedule-sheet.js` | Instellen: het schema van één apparaat en wat de bewoner eraan kiest (`voorkeur-velden.js`), als pop-up achter zijn kaart. Wie wat ziet: `docs/paneel.md` |
| `ontvangers.py` | wie welke melding krijgt: personen (een telefoon, een naam, eventueel een gebruiker van Home Assistant) met een schakelaar per soort: kritiek, melding, besluit, belasting, en sinds v0.212.0 herinnering (standaard aan, ook voor wie er al stond). Kent Home Assistant niet |
| `frontend/src/views/notifications.js` | Meldingen, twee in een sinds 06-09-2026: bovenaan de personen (sinds v0.114.0 voegt de bewoner ze zelf toe en ziet hij iedereen, via `notifications/household`), de zekeringmelding "Zware belasting" (uit Strategie verhuisd), en daaronder alles wat de coach de afgelopen twee weken stuurde én elk besluit dat hij nam (`_async_noteer_besluit`, `recent` in notifications.js, sinds v0.101.5), uit `MeldingenStore` in storage.py |
| `frontend/src/geld.js` | In geld in Historie en het rapport (v0.101.0): uitgegeven, bespaard in zon, thuisbatterij en coach, en salderen zoals de coach. Geen terugverdientijd en geen aankoopprijzen, sinds v0.101.1 (`docs/eerste-woning.md`) |
| `frontend/src/savings.js` | Sessies (tot v0.116.0 Bespaard, tot v0.126.4 Beurten), onder Historie: de laadbeurten uit `BeurtenStore` (storage.py) opgeteld per periode en per apparaat. De coach telt per ronde wat een beurt kost (`_geld_bij`) en wat dezelfde tijd op vol vermogen vanaf het inpluggen met alles van het net gekost had (`_basis_bij`, de maat); bespaard is maat min betaald, nooit onder nul, in twee delen: door de zon (`zon_winst`) en door te wachten. Stapt hij midden in een beurt in, dan rekent `_async_terugrekenen` het begin terug uit de recorder en de kwartieropslag |
| `kamer.py` | Wat een kamer met een airco doet (v0.207.0): het verlies per graad verschil met buiten en wat een kWh verwarmen of koelen doet, uit rustige vensters, als lopend gemiddelde. Kent Home Assistant niet; `_async_airco_leren` in coach.py geeft de metingen (`docs/airco.md`) |
| `fasetest.py` | Op welke fase een apparaat hangt (v0.301.0): een sprong van het apparaat die op één fase van de netmeter terugkomt, en het voorstel na twee gelijke waarnemingen. Kent Home Assistant niet; `_async_fasetest` in coach.py geeft de sprongen (`docs/groepen.md`) |
| `zon.py` | De zon zonder paneelgegevens (v0.151.0): de heldere dag uit de eigen opwek, meegeschoven met de zonnestand, maal wat er bij de bewolking van het weerbericht kwam. Kent Home Assistant niet; `_async_zon_uit_opwek` in coach.py gebruikt hem als vierde bron (`docs/laadpaal.md`) |
| `prijsopbouw.py` | De prijsopbouw (v0.129.0): de inkoopprijs uit de kale prijs en de velden, de controle tegen de all-in sensor (uur tegen kwartier), de terugleverprijs met bonus, zonsopkomst en -ondergang, de vingerafdruk voor "Ja, dit klopt". Kent Home Assistant niet; `async_prijscontrole` in coach.py en `contract/check` in websocket.py gebruiken hem (`docs/contract.md`) |
| `tarifas.py`, `frontend/src/tarifas.js` | Portugal (v0.137.0): de tijdvakken van de ERSE (simples, bi-horário, tri-horário; ciclo diário en semanal; winter en zomer) in de tijd van Lissabon, de prijs per kWh met IEC en IVA, en wat teruglevering opbrengt. Geen salderen. Kent Home Assistant niet; `_pt_rijen` in coach.py maakt er de prijslijst van, Historie rekent met de tweeling in tarifas.js (`docs/contract.md`) |
| `frontend/src/leveranciers.js`, `leveranciers-data.js` | De leverancierscatalogus (v0.129.0): per leverancier en soort de velden die Contract voorinvult, de woorden voor de opbouw, bronnen, peildatum en wat onzeker is, en de energiebelasting per jaar. Een voorstel; de coach rekent alleen met wat de klant bevestigde |
| `tickets.py`, `bijlagen.py`, `frontend/src/tickets-sheet.js` | Vraag het de DomotiTech Bot (v0.220.0): een doorlopend gesprek (id 0) en tickets van het huis (storing of aanvraag) met foto's. tickets.py kent Home Assistant niet; de opslag is `TicketsStore` in storage.py, de opdrachten staan in websocket.py, de foto's gaan over HTTP in bijlagen.py, het venster opent vanuit de kop (`docs/berichten.md`) |
| `berichten.py`, `frontend/src/berichten-sheet.js` | De berichtenbox (v0.130.0): wanneer een herinnering aan de beurt is (meterstanden, een vast contract dat afloopt, de prijscontrole die omslaat), en de pop-up achter het belletje in de kop. Bewaard in `BerichtenStore` (storage.py) (`docs/berichten.md`) |
| `frontend/src/opbouw.js` | "Zo komt je prijs tot stand" (v0.129.0), op Contract (sinds v0.130.1 ook voor de bewoner): toont wat de coach uitrekent, in woorden en cijfers, in de volgorde van de leverancier |
| `frontend/src/vooruitblik.js` | De vooruitblik op het overzicht (v0.133.0): per uur de prijs, de zon, het huis en wat elk apparaat doet, in de volgorde van de voorrang, uit `domotiapp_coach/forecast` (`vooruitblik` in coach.py). Rekent zelf niets bij (`docs/paneel.md`) |
| `frontend/src/detail.js` | Gedetailleerd in Historie (v0.273.0): de keuze per uur of per vijf minuten (per scherm), het fijnste van een sensor (vijf minuten, anders kwartieren), het net in twee richtingen en de tekening van een hele dag. Kent Home Assistant niet (`docs/eerste-woning.md`) |
| `frontend/src/fasen.js`, `frontend/src/csv.js` | Per fase en het bestand voor Excel in Historie (v0.180.0): de ampères per kwartier uit de kwartieropslag, hoe vaak een fase boven een zekering kwam, en de tabel voor Excel per taal. Kennen Home Assistant niet (`docs/eerste-woning.md`) |
| `frontend/src/tijdlijn.js` | De tijdlijn in Historie (v0.115.0): per dag een baan per apparaat dat de coach stuurt, uit de besluiten in Meldingen (sinds v0.115.0 met `device`, `rule`, `mode`, `charge` erbij), en de kleur zon of net uit de kwartieren van het apparaat en het net, niet uit de regel. Kent Home Assistant niet (`docs/eerste-woning.md`) |

De scheiding tussen `planner.py` en `coach.py` is de kern: het denkwerk is los
te draaien tegen een hele dag echte historie voordat er ook maar iets geschakeld
wordt. Zet daar niets in dat `hass` nodig heeft.

**Sinds 30-08-2026 is er geen ladder van regels meer maar een vergelijking.**
Elk uur tussen nu en de klaar-tijd levert twee manieren om een kilowattuur in de
auto te krijgen: uit je eigen zon, tegen wat je er anders voor gekregen had, of
van het net, tegen de prijs van dat uur. Alle manieren op een hoop, sorteren op
prijs, van onder af vullen tot er genoeg in zit. Zie `schijven` en `goedkoopste`
in planner.py; dat laatste is het gebroken-knapzakprobleem en dus aantoonbaar
optimaal.

Wat daar niet in zit zijn de dingen die niet over geld gaan, en die staan er nog
gewoon boven: de kabel, de zekering, de lastbewaker, een eigen pauze, snelladen,
de klaar-tijd en de avondregel. Zie de opsomming in `_decide`.

De eigenaar op 30-08-2026: "het eindoel is altijd lage kosten, zo min mogelijk geld
uitgeven, en dat moet optimaal gestuurd worden. Dus alle scenario's moeten
vergeleken worden met elkaar." De keuze tussen laagste kosten en zoveel mogelijk
zon is daarmee uit Strategie verdwenen: zon wint vanzelf zodra hij goedkoper is.

## Proeven draaien

```
python tests/test_planner.py     # 566 controles op het denkwerk
python tests/test_batterij.py    # 363 op het denkwerk van de thuisbatterij en op de regelaar
python tests/test_coach.py       # 1515 op de bedrading, met een nagebouwde HA
python tests/test_virtueel.py    # 2939 op hele laadbeurten in het virtuele huis
python tests/test_archive.py     # 48 op de kwartieropslag
python tests/test_prijsopbouw.py # 59 op de prijsopbouw, de controle, zonsopkomst en Portugal
node   tests/test_rapport.mjs    # 249 op het rapport en op het paneel
node   tools/laadcheck.mjs       # laadt elke paneelmodule echt in
node   tools/vertaalcheck.mjs    # welke zinnen in het paneel nog geen Engels hebben
python tools/vertaalcheck.py     # en welke zinnen van de coach
python tools/stijlcheck.py       # backticks in css-commentaar
```

Het virtuele huis draait zijn scenario's sinds 25-10-2026 naast elkaar, op elke kern
(`VIRTUEEL_KERNEN=4` voor minder, `=1` voor één voor één); op de mini-pc 8 minuten in
plaats van 35, met dezelfde uitvoer. Alleen met `fork`, dus op Windows nog één voor één.

De nagebouwde Home Assistant staat in `tests/harnas.py` en wordt door
`test_coach.py` en het virtuele huis gedeeld.

### Het virtuele huis

Sinds 04-09-2026 hoeft er geen lege bus meer aan een echte paal te hangen om
een laadbeurt te beproeven. `tests/virtueel.py` is een huis met een zon die
opkomt en ondergaat, een huis dat kookt, een auto die voller wordt van wat de
paal hem geeft, een meter die dat ziet, en een prijslijst die om 13:00 de dag
van morgen leert. De echte `coach.py` draait er elke minuut een ronde in en
krijgt alleen terug wat zijn eigen opdrachten teweegbrengen. Een nacht duurt
een seconde.

```
python tests/virtueel.py                   # de lijst van scenario's
python tests/virtueel.py vast-zonnig       # één scenario, per minuut, met de reden erbij
python tests/virtueel.py vast-zonnig kort  # dezelfde dag in blokken
python tests/virtueel.py alles             # alle scenario's, één regel per stuk
```

De scenario's staan in `tests/scenarios.py`, langs de assen die er bij klanten
zijn: vast of dynamisch, met of zonder salderen, zonnig, bewolkt, wisselend of
zonder panelen, een gesplitste meter of een meter met een teken, een krappe
zekering, een auto die niet wakker wordt, een bewoner die pauzeert, een P1 die
wegvalt. **Voeg bij elke nieuwe regel een scenario toe** dat laat zien waarom
die regel bestaat, en een controle in `test_virtueel.py` op wat de bewoner ervan
merkt: kilowattuur, kosten, of de klaar-tijd gehaald is, en welke meldingen er
kwamen.

**Een echte woning nabouwen** kan sinds 04-09-2026 met drie velden: `Zon(kromme=...)`
met de uurkromme van het energiedashboard in kWh per lokaal uur, `Huis(profiel=...)`
met de mediaan van het huisverbruik in watt per uur uit de eigen opslag
(`domotiapp_coach/history/quarters`), en `Prijzen(per_dag={"2026-09-05": [...]})`
met de all-in prijzen zoals de klant ze zag: 24 per dag, of 96 voor kwartierprijzen
(sinds v0.102.3, `batterij-kwartier-zelf`). Let op: het energiedashboard en de
prijssensor geven hun uren in UTC; twee uur erbij voor de lokale lijst. De negen
`klantwoning-*`-scenario's zijn zo gebouwd, uit de stand van vrijdagavond
04-09-2026, en `test_virtueel.py` meet er de vijf controlepunten van die
laadbeurt op na.

Twee gebeurtenissen die er sinds 04-09-2026 's avonds bij horen: `("10:30",
"herstart", None)` zet een nieuwe coach neer met een leeg geheugen en dezelfde
opslag, zoals Home Assistant dat na een herstart doet; `("13:30", "sensor_weg",
("soc", 45))` maakt één sensor zoveel minuten `unavailable` (namen: de sleutels
van `E` in virtueel.py). Een tijd mag een dag vooruit: `"+1 04:20"`. De coach
meldt elke sensor die hij gebruikt na tien minuten stilte één keer, en één keer
als hij terug is (`_async_sensorwacht` in coach.py, `SENSOR_STIL`); de slimme
meter heeft zijn eigen melding na vijf minuten (`_nettip`). Elke melding gaat
ook in de geschiedenis (`domotiapp_coach/notifications/list`, tab Meldingen).

Elk scenario meldt ook een **optimum**: wat dezelfde laadbeurt gekost had als
de coach de hele dag vooraf had gekend. Dezelfde som als `goedkoopste`, met de
werkelijke zon en alle prijzen. Zit de coach daar ver boven, dan is er iets te
vinden.

Wat er op de eerste dag uit kwam: een valse melding "nog niet vol" over een
auto die vol was, een tip die de verkeerde minuten telde, en een rustig tempo
dat door het uur heen zakte en met een sprint eindigde. Alle drie in v0.46.3.
Wat er nog open staat: zie de notities van 04-09-2026.

Het huis is nagemaakt en dus niet de waarheid over een echte Easee of een echte
Ford: wekken, de minimale stroom, faseomschakeling en netwerkhaperingen blijven
dingen om aan een echte paal te zien. Wel is de teller van de paal er even traag
als in het echt (eens per uur), en volgt de auto een limiet met een minuut
aanloop.

Die laatste draait het paneel in node, met een nagemaakte browser eromheen: de
module registreert zich als custom element en de proef pakt de prototype. Zo is
het rapport na te meten zonder scherm.

Home Assistant hoeft er niet voor te draaien; de handvol namen die `coach.py`
eruit gebruikt worden nagemaakt. **Draai ze allemaal voor elke uitgave.**

**Python 3.11 of nieuwer.** `coach.py` gebruikt `asyncio.timeout`, dat pas in
3.11 bestaat. Op macOS levert Apple bij zijn ontwikkelaarsgereedschappen nog een
3.9 mee, en die viel op 26-08-2026 midden in proef 9 om met een `AttributeError`
die eruitzag als een bug in de coach. Dat is het niet: Home Assistant zelf draait
op 3.13. Oplossing daar is `brew install python`, en dan **een nieuw
terminalvenster**, want een venster dat al openstond kent de nieuwe Python niet.
De proeven controleren dit nu zelf en zeggen het in één zin.

Bij een rode proef: verdenk eerst de proef en dan pas de code. Van de zeventien
"fouten" die de scenario's ooit opleverden waren er vijftien van het harnas.

Een proefopzet die begint met een paal die al laadt is geen gewone laadbeurt maar
een herstart middenin, en daar gedraagt de coach zich bewust anders. Doe eerst
één ronde met de kabel erin en nog geen stroom.

## Het paneel bekijken

```
python tools/serve.py            # http://127.0.0.1:8899/preview.html
```

`preview.html` staat in `.gitignore`: het is een lokaal harnas dat de serverkant
nabootst. Handige parameters: `?empty=1`, `?klant=1`, `?phone=390&h=700`,
`?coach=fase`, `?stuurfout=1`.

Serveer altijd met `Cache-Control: no-store` (dat doet `serve.py`), want Chrome
houdt ES-modules anders vast en dan meet je een oude versie. Ververs met een
unieke querystring (`?v=2`) als het in een iframe draait.

**Meten of iets verborgen is: kijk naar `getComputedStyle(el).display`, niet
naar `el.hidden`.** Het attribuut `hidden` is niets meer dan een regel van de
browser zelf en verliest van elke `display` die in de eigen stijlen staat. Elke
klasse die een `display` krijgt hoort dus een eigen `[hidden]`-regel te hebben.
Op 27-08-2026 kostte dat een ronde: de nieuwe pop-up had er geen, en `el.hidden`
stond keurig op `true` terwijl het blok gewoon in beeld stond.

Meet smalle schermen op **320 én 280 px**, niet alleen 390: zodra iOS inzoomt op
een invoerveld wordt de viewport smaller en komt echte overflow er alsnog uit.

**`node --check` is niet genoeg, en twee keer heeft dat een zwart paneel
gekost.** Draai deze twee erbij, altijd, voor je iets aan het paneel oplevert:

```
node   tools/laadcheck.mjs     # laadt elke module in zoals de browser dat doet
python tools/stijlcheck.py     # backticks in css-commentaar
```

`laadcheck.mjs` is de belangrijkste van de drie. Op 30-08-2026 stond er een
tweede `const device` in een functie die er al een in zijn parameters had. Dat is
een `SyntaxError`, dus een module die niet laadt, dus een paneel dat helemaal
zwart blijft. `node --check` gaf groen: die leest een bestand met `import` erin
niet als de module die het is. De eigenaar keek naar een zwart scherm en dacht dat zijn
herstart mislukt was.

`stijlcheck.py` gaat over iets anders. De stijlen staan in een template literal
en een backtick sluit de string af; op 27-08-2026 gaf `node --check` daar ook
groen op een bestand dat de browser weigerde met "Unexpected identifier". Die
zoekt het echte kenmerk op: een stijlblok dat middenin een commentaar ophoudt.

Drie controles die elkaar niet vervangen. `node --check` blijft nuttig voor
gewone tikfouten.

### Klikken in de browser: eerst een schermafdruk, dan de coordinaten daarvan

Nagemeten op 26-08-2026, met een knop op een bekende plek en een luisteraar die
opschreef waar de klik landde.

1. **Stel eerst vast of er iets is aangekomen, voor je iets over een knop
   concludeert.** Hang een luisteraar op en lees `composedPath()`:

   ```js
   window.__kliks = [];
   document.addEventListener("click", (e) =>
     window.__kliks.push({x: e.clientX, y: e.clientY, op: e.composedPath()[0]?.tagName,
                          echt: e.isTrusted}), true);
   ```

   Nul kliks betekent iets anders dan een klik die ergens anders landde, en dat
   verschil bepaalt wat je repareert. In mijn meting van 26-08-2026 kwam er
   zonder schermafdruk vooraf **geen enkel** event door (`visibilityState:
   hidden`), en landde dezelfde klik na een schermafdruk wel. De lovelace-sessie
   mat op diezelfde dag het tegenovergestelde: bij haar kwam er wél een echt
   event door, alleen op `HTML` in plaats van op de knop. Het is dus geen
   algemene regel maar iets om per geval vast te stellen. Een schermafdruk nemen
   is hoe dan ook verstandig: die maakt het tabblad wakker en geeft je meteen de
   coordinaten van punt 2.
2. **Klik in de coordinaten van die schermafdruk, niet in CSS-pixels.** De
   viewport was 1920 breed en de schermafdruk 1456; een klik op (531, 25) raakte
   de knop die op de schermafdruk op (531, 25) staat, niet die op CSS (531, 25).
3. **Die verhouding is geen vast getal.** In dezelfde sessie was hij eerst 0,817
   (1568 van 1920) en daarna 0,758 (1456 van 1920), want het venster was
   veranderd. Reken hem uit als schermafdrukbreedte gedeeld door
   `window.innerWidth`, of lees de plek gewoon van de verse schermafdruk af.

**Meet daarom bij voorkeur met `getBoundingClientRect` en `getComputedStyle` via
`javascript_tool`**, want die geven CSS-pixels en zijn niet van dit alles
afhankelijk. Klikken alleen waar het echt om de klik gaat.

De lovelace-sessie liep hier op dezelfde dag twee keer in, beide keren met de
conclusie "die knop doet niets".

## Meekijken in een echte installatie

`tools/ha.py` leest alleen. Hij zoekt een tokenbestand in `~/dev/tokens/` of
`C:\dev\tokens\`, met een bestand per installatie:

```
tokens/thuis.txt
tokens/jansen.txt
```

**Een installatie heet naar de achternaam, zonder voorvoegsel.** Dus
`jansen.txt` en niet `klant-jansen.txt`, en dat terugzien in de bestandsnaam, in
`HA_INSTALLATIE` en in de kop van elk stuk gereedschap. Een tussenvoegsel wordt
een streepje: `van-der-berg.txt`.

Adres op de ene regel, het long-lived token op de andere. **Die bestanden horen
op geen enkele remote, ook niet op een privérepo.** Maak op een nieuwe machine
gewoon een nieuw token aan in Home Assistant (Profiel → Beveiliging), of laat
`dev/tokens/nieuw.sh` het bestand aanleggen.

Er mogen **twee adressen** in: dat op het eigen netwerk en dat van buitenaf.
`ha.py` probeert ze in die volgorde en houdt het eerste dat antwoord geeft, vier
seconden per poging. Zo werkt hetzelfde bestand op locatie en op afstand. Een logger op de websocket (`ws.WS`) kiest bij elke
nieuwe verbinding opnieuw, met het eerste adres voorop, zodat hij na een uitval van Nabu Casa vanzelf terug is
op het eigen netwerk (`ha.opnieuw_kiezen`, sinds v0.267.0). Let op
de poort: een kaal IP krijgt 8123 en http, een hostnaam krijgt https en zonder
poort erbij is dat 443, wat Nabu Casa gebruikt.

```
python tools/ha.py                                   # werkt de verbinding?
HA_INSTALLATIE=jansen python tools/ha.py         # een andere installatie
python tools/logboek.py 2026-08-29T06:00             # tijdlijn uit de recorder
python tools/besluiten.py                            # live meeluisteren
python tools/toestanden.py t.log plus=solix,p1_meter # elke toestandswissel, ook van
                                                     # entiteiten die het paneel niet kent
python tools/schaduw.py s.log sturen=<id> zelf=1      # de coach van deze map in de schaduw:
                                                     # wat hij zou doen, zonder iets te schrijven
```

`schaduw.py` is er sinds 25-09-2026, toen in de eerste woning een andere sturing de
batterij had: hij draait de coach uit deze map in het nagemaakte Home Assistant van de
proeven, met de echte toestanden, en schrijft per minuut wat hij zou doen naast wat er
gebeurt. De lus is open (zijn opdrachten gaan nergens heen), dus hij vergelijkt het
doel en niet de regeling.

`plus=` bij `toestanden.py` is er sinds 23-09-2026: een batterij die door iets
anders gestuurd wordt laat dat alleen in haar eigen entiteiten zien, en het
paneel kent daar maar een handvol van. In de nacht van 22 op 23-09-2026 stonden
er daardoor geen sporen van de andere sturing in het log.

### Eén sessie kijkt naar één installatie

**De installatie waarop de sessie gestart is, is de installatie waar het over
gaat.** Vraagt de eigenaar naar "mijn laadpaal" terwijl de sessie op een klant staat,
dan bedoelt hij de laadpaal van die klant, want daar is hij mee bezig. Ga daar
niet zelf van afwijken, en kijk er nooit "even ook" naast bij een andere
installatie om te vergelijken.

Daar hoort dit bij:

- **Zet `HA_INSTALLATIE` niet zelf om** en gebruik geen `HA_TOKEN_FILE` om er
  omheen te gaan. `start.sh` zet `HA_VAST=1`, en dan weigert `ha.py` allebei met
  een uitleg. Wil de eigenaar uitdrukkelijk twee installaties vergelijken, dan mag
  `HA_VAST=0` ervoor, en zeg er dan bij dat je dat doet.
- **De entiteit-id's in de privénotities zijn die van de eigen woning.** Bij een
  klant heten ze anders. Zoek ze op met `/api/states` of via `logboek.py`, die
  het aan het paneel zelf vraagt, in plaats van ze aan te nemen.
- Klopt de installatie niet met wat de eigenaar wil, zeg dat dan en laat hem de sessie
  opnieuw starten. Stiekem omschakelen is erger dan een ronde vertraging.

Dit staat hier omdat het op 27-08-2026 misging: een sessie was op een klant
gestart en las toch de laadpaal van de eigen woning uit.

**Welke installatie het is, moet altijd zichtbaar zijn.** Elk stuk gereedschap
dat `ha` importeert schrijft daarom één regel naar stderr:

```
[ha] installatie: jansen (uit HA_INSTALLATIE)
```

Zonder dat schrijft een logger die een uur meeloopt stilzwijgend de verkeerde
installatie mee, en dat merk je pas achteraf. `HA_STIL=1` zet die regel uit voor
een script met een eigen kop. Voor een hele sessie kies je de installatie bij
het opstarten, in plaats van bij elk commando:

```
./start.sh coach jansen      # macOS
start.cmd coach jansen       # Windows
```

`logboek.py` vraagt aan het paneel zelf welke entiteiten erbij horen, dus hij
werkt bij een klant net zo goed als thuis. Geef de history-API altijd een
`end_time` mee, anders krijg je maar één dag vanaf de starttijd terug.

De besluiten van de coach staan **niet** in de recorder; die gaan over de
eventbus. Wil je die van een laadbeurt hebben, laat dan `tools/besluiten.py`
meelopen terwijl het gebeurt.

## Waar we staan

De lopende stand, de openstaande vragen en wat er in het echt nog beproefd moet
worden staan in de privérepo ernaast: `../notities/domotiapp-coach/`. Die staat
er niet in deze publieke repo omdat er IP-adressen, klantgegevens en
meterstanden in staan. **Lees dat bestand aan het begin van een sessie.**

Staat die map er niet, dan werk je op een machine waar alleen deze repo is
uitgecheckt. Zeg dat dan, en vraag om de privérepo `dev` erbij.
