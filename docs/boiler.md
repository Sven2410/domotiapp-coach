# De boiler

Uit `CLAUDE.md` gehaald op 24-09-2026, zodat dat bestand kort blijft. De eisen
van de eigenaar en de werkafspraken staan daar en gaan boven alles hier.
Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

Sinds 19-09-2026 stuurt de coach ook een boiler, na de eigen "ik wil gewoon een
sturing maken op een boiler waar je alleen stroom op moet zetten, met een smart
plug bijvoorbeeld. Als je er stroom op zet en de boiler is warm moet de coach
detecteren dat hij warm genoeg is omdat de boiler dan onder een bepaald
vermogen zit. Ik wil dit zelflerend hebben. Alleen de switch invullen en power
invullen."

**Twee velden, en verder niets.** De schakelaar (`switch` in `entities`, een
smart plug, een switch of een input_boolean) en de vermogenssensor die elk
apparaat al heeft. Geen merk, geen temperatuur, geen tabel: `FIELDS_BY_TYPE` in
devices.js geeft een type zijn eigen velden zonder dat er een merk aan te pas
komt, en `canSteer` telt een boiler met een schakelaar gewoon mee.

**De coach schakelt, de thermostaat beslist hoe warm.** Dezelfde afspraak als
"geen fasewissel" en "de coach kiest nooit zelf een programma": wij kiezen het
moment, het apparaat kiest de temperatuur. Daardoor kan dit niets kapotmaken en
niets onveiligs doen, en blijft de legionellaronde van de boiler zelf staan.

**Een boiler is geen programma-apparaat maar een buffer**, en staat daarmee
dichter bij de auto dan bij de vaatwasser: er moet een hoeveelheid energie in
vóór een moment, hij mag onderbroken worden, en de goedkoopste blokken mogen er
zelf uit gekozen worden. `boiler_schijven` in planner.py zet elk blok tussen nu
en de klaar-tijd op een prijs per kWh (eigen zon tegen de terugleverprijs, de
rest tegen de prijs van dat uur, precies zoals `charge_cost` bij de paal), en
`goedkoopste` pakt daar de goedkoopste uit. Eén schijf per blok en niet twee,
want een boiler moduleert niet: hij staat aan op zijn eigen vermogen of hij
staat uit. In de avondpiek telt alleen een blok dat de zon helemaal draagt
(eis 4). De eigenaar koos "klaar om, zoals de auto" (`DEADLINE_ONLY_TYPES`), en
zonoverschot mag hij pakken: staat er meer overschot dan het element trekt, dan
gaat hij aan, want het vat is de goedkoopste plek om overschot in te stoppen.

**Wat hij zelf leert** staat per apparaat in `boiler_learned` in de
instellingen, als lopend gemiddelde over de laatste beurten (`METING_MAX_N`):
het vermogen van het element, hoeveel er in een vol vat gaat (de grootste volle
beurt die hij zag, want dat is een grens uit de natuurkunde), wat er per uur uit
het vat gaat (afkoelen en douchen samen, over de tijd tussen twee volle beurten),
wanneer het vat voor het laatst vol was en wanneer er voor het laatst
werkelijk stroom liep. Te wissen met `device/measurements/clear`, hetzelfde
commando als bij de vaatwasser. Zolang er nog niets gemeten is rekent de coach
niet maar meet hij: aanzetten en kijken (`leren`).

**"Vol" is een meting.** Er staat stroom op, de aanloop is voorbij
(`BOILER_AANLOOP`), en hij trekt `BOILER_STIL` lang niets meer: dan is het vat
vol. De grens waaronder "niets" begint is een vijfde van het gemeten
elementvermogen, met `BOILER_DRAAI_W` als bodem. Gaat de stroom eraf, dan weet
de coach niets meer; daarom gelooft hij een verse meting `BOILER_KIJKEN` lang
(drie uur) en kijkt hij daarna opnieuw door even aan te zetten (`proef`). Dat
kost niets zolang het vat vol is, want dan vraagt de boiler geen stroom.

**Drie valkuilen die het virtuele huis eruit haalde**, alle drie op 19-09-2026:

1. *Aan en uit, elke minuut.* Een proef die na één ronde alweer door het gewone
   plan werd afgebroken. Een proef loopt nu af (`proef_sinds`), en pas als hij
   iets opgeleverd heeft telt het plan weer mee.
2. *De boiler at zijn eigen overschot op.* Zodra hij aanging zakte de
   teruglevering onder zijn eigen vermogen en zette de zonregel hem weer uit.
   Het overschot dat de coach gebruikt is daarom wat er naar het net zou gaan
   als deze boiler níet liep, net als bij de paal.
3. *Bijvullen wat een thermostaat niet aanneemt.* Vlak na een volle beurt zegt
   de som "er kan nog 0,8 kWh bij", vraagt de boiler niets, noemt de coach dat
   vol, en begint hij opnieuw. Een verse volmeting gaat daarom vóór de som
   (`boiler_nodig`), en onder `BOILER_KRUIMEL` van het vat valt er sowieso
   niets te verwarmen.

**Vol of een stekker die niets doet**, dat is het lastigste onderscheid van
deze sturing: allebei leveren ze nul watt. Wat ze uit elkaar houdt is de tijd.
Een vat loopt leeg, dus na `vol_kwh / verbruik` uur moet elke werkende boiler
een keer warmte gevraagd hebben; is er in die hele tijd geen watt gelopen, dan
is het de stekker (`BOILER_VERDACHT`). Geteld vanaf de laatste keer dat hij
werkelijk iets trok (`getrokken_op`) en niet vanaf de laatste keer dat de coach
"vol" concludeerde, want dat laatste schuift bij elke vergeefse poging mee op.
Na `BOILER_VERGEEFS` vergeefse pogingen zegt hij het één keer op de telefoon en
houdt hij op met schakelen (`geen-stroom`), tot het volgende kijkmoment.

**Meldingen: alleen als er iets aan de hand is.** Dat een boiler om drie uur
's nachts weer warm is hoeft niemand te wekken; dat verslag gaat wel de
geschiedenis in (`telefoon=False`). Op de telefoon komt alleen de stekker die
niets doet. De beurt zelf staat onder Bespaard (`kind` is `boiler`), gemeten
tegen wat hij gekost had als hij meteen was gaan verwarmen toen er warm water
bij moest.

**Gaat de coach weg, dan gaat de stroom erop.** `async_stop` zet elke gestuurde
boiler aan. Een auto die blijft staan is een ongemak, een koud vat merk je
onder de douche, en zonder coach hoort de thermostaat gewoon weer de baas te
zijn. Hetzelfde geldt als het schema uitstaat (`schema-uit`).

Vier scenario's in het virtuele huis: `boiler-leert` (de coach kent hem nog
niet), `boiler-nacht` (de goedkope nacht en warm om 07:00), `boiler-zon` (op
eigen zon) en `boiler-stekker-stuk`. Proef 73, 74 in test_coach.py en de
boilerproeven in test_planner.py. **Nog nooit aan een echte boiler gehangen**,
dus wat er in het echt anders kan zijn: hoe snel een meetstekker zijn vermogen
meldt, hoeveel speling de thermostaat heeft, en of een boiler bovenin
terugregelt in plaats van hard af te slaan.

**"Is weer warm" met herkomst en bespaard** (v0.101.0), in dezelfde twee zinnen als
de vaatwasser en de paal; nog steeds alleen in de geschiedenis.



## Met het schema uit geen valse kritiek, eruit per uur van vol tot vol, en meer klaar-tijden (v0.269.0)

Een klantwoning, 12 en 13-12-2026: een boiler van 2,4 kW aan een smart plug, met het schema uit. De coach laat de
stroom er dan op staan en de thermostaat doet het werk, en die vroeg elke 3 à 4 uur zo'n 0,4 kWh. Toch kwam elke paar
uur de kritieke melding "De coach zet ... wel aan, maar er loopt geen stroom". Op de kaart stond bij Eruit per uur
1,66 kWh, waar het vat ongeveer 0,1 kWh per uur verloor. Drie dingen zaten fout, en ze zijn alle drie rechtgezet:

- **Eruit per uur van vol tot vol.** Met de stroom erop concludeert de coach elke zes minuten "vol" (er staat stroom op
  en hij vraagt niets), en dat schoof `vol_sinds` op. De som telde vanaf dat moment: een paar minuten voor de beurt
  begon, zodat een beurt van een uur eruit per uur maakte wat het element trekt. Nu telt hij vanaf de vorige echte
  volle beurt (`vol_echt`), met alles wat er sindsdien in ging (`kwh_sinds_echt`, ook uit beurten die de coach
  afbrak), en weegt hij naar de uren (`verbruik_uren`, hoogstens een week, `BOILER_VERBRUIK_GEHEUGEN`): een badavond
  telt mee zoals hij echt was. Een getal van voor deze uitgave (zonder `verbruik_uren`) vervangt hij bij de eerste
  nieuwe meting; wissen hoeft niet. Zonder `vol_echt` meet de eerste echte beurt niets en begint hij daar.
- **De stekkercontrole met ruimte.** Een stekker die niets doet meldt hij pas na een etmaal zonder één beurt
  (`BOILER_STIL_MIN`), en `getrokken_op` gaat nu ook mee als de coach een beurt afbreekt waarin de boiler stroom trok.
  Tot dan telde alleen een volle beurt, en na een nacht met afgebroken beurten leek een werkende boiler na een etmaal
  een stekker die niets doet.
- **Met het schema uit zegt de melding niet dat de coach hem aanzet**, want dat doet hij dan niet: "Boiler vraagt al
  24 uur geen stroom, terwijl de stroom erop staat. Kijk of de stekker doet wat hij hoort te doen." Op de kaart zegt
  Schema uit bij een boiler: "Uit. De coach stuurt hem niet; de thermostaat van de boiler doet het zelf." Daar stond
  "kijkt puur naar het gunstigste moment", en de bewoner dacht daardoor dat de coach het goedkoopste uur koos. De
  uitleg onder het schema gaat over het vat ("Om 07:00, 18:00 hoort het vat warm te zijn") en niet meer over de auto.

**Meer klaar-tijden op een dag.** Dezelfde bewoner: "Ik wil dat hij om 7.00 én 18.00 klaar is." Een boiler kan nu
naast de gewone klaar-tijd tot drie extra hebben, voor elke dag of per dag (`also_done_by`, knop "Nog een klaar-tijd").
`resolve_window` neemt de eerstvolgende die nog moet komen: na 07:00 is dat 18:00 dezelfde dag. Sinds v0.270.0 ook
bij een laadpaal (`MEER_KLAAR_TYPES`, docs/laadpaal.md); de rest houdt één klaar-tijd.

**Een beurt die loopt maakt hij af.** Het virtuele huis liet zien dat de coach de stroom eraf haalde zodra de
klaar-tijd voorbij was, midden in een beurt, omdat de som al "genoeg" zei. Dan mat hij nooit "vol", bleef het laatste
vol een dag oud, en dacht hij na de douche van 07:30 dat er voor 18:00 nog genoeg in zat. Nu maakt hij een beurt die
hij voor warmte aanzette af zolang de boiler nog stroom vraagt (regel `afmaken`, `BOILER_AFMAKEN`): een vol vat vraagt
niets, dus dan klopt de som niet. Een proef (even kijken) maakt hij niet af.

Proeven: 82 in test_planner.py (de eerstvolgende klaar-tijd, ook per dag), 301 in test_coach.py (30 uur met het schema
uit, een bad en een herstart zonder melding, eruit per uur opnieuw geleerd, en een stekker die echt stuk is na een
etmaal één keer gemeld zonder "De coach zet"), de scenario's `boiler-schema-uit` (twee dagen, 0,2 kWh per uur geleerd)
en `boiler-twee-tijden` (om 07:00 en om 18:00 5,7 kWh in een vat van 6), en de boilerproef in test_rapport.mjs.

## Aan op zon vanaf een eigen drempel, met hysterese en nalooptijd (v0.271.0)

Een bewoner van een klantwoning op 13-12-2026: "Als teruglevering minimaal x is, boiler aanzetten." Met 1500 W
teruglevering en "starten vanaf 1000 W" haalt zijn boiler van 2400 W de rest van het net. "Als iemand de boiler
uitsluitend op zonnestroom wil, zet hij de drempel gelijk aan het vermogen van de boiler. Hier nog een nalooptijd (als
de teruglevering door een wolk onder de drempel komt, een bepaalde tijd door blijven gaan) en een hysterese op het
drempelpunt." De eigenaar koos bouwen op 14-12-2026, tegen het advies in (tot 2027 salderen, dan scheelt het niets).

**De instelling** staat onder het schema van de boiler, voor de bewoner (`boiler` bij het apparaat: `sun_from_w`,
`sun_hysteresis_w`, `sun_overrun_min`; `VOORKEUREN_BOILER` in storage.py, `_BOILER` en `_BOILER_VOORKEUREN` in
websocket.py). Leeg is zoals het was: aan als de zon het hele element draagt. Nul of negatief weigert de server. Onder
het veld staat wat het betekent, met het gemeten element (`zonDrempelZin` in voorkeur-velden.js): "Vanaf 1000 W: de
rest, tot 1400 W, komt van het net." Staat de boiler bij zon niet bovenaan, dan zegt een regel dat wat hoger staat de
zon eerst neemt. Met het schema uit is het blok weg: dan stuurt de coach niet.

**De regel** is `boiler_zon` in planner.py, op de plek van de oude zonregel in `plan_boiler`. Aan vanaf de drempel
(`zon-drempel`, of `zon` als de zon het hele element draagt). Draait hij op de zon, dan pas uit onder de drempel min de
hysterese, en daarna nog de nalooptijd (`zon-naloop`). Het overschot is wat er naar het net zou gaan als deze boiler
niet liep, dus zonder zijn eigen verbruik (valkuil 2). In de avondpiek van een vast contract (eis 4) komt er niets van
het net bij: dan alleen het hele element op zon, zonder naloop.

**De meter van nu.** Met een eigen drempel, hysterese of naloop kijkt de coach naar het overschot van deze ronde
(`_meter_nu`), niet naar het laagste van tien minuten (`_meter_zeker`). Met dat laatste zag hij na elke wolk tien
minuten niets, en ging de boiler in `boiler-zon-drempel` na drie minuten uit: de hysterese en de naloop deden niets.
De bewoner koos zelf hoe de boiler met een wolk omgaat. Zonder eigen instelling blijft het zoals het was. Net
aangezet, zolang de meetstekker nog niets zegt, telt het element als zijn eigen verbruik.

**Over een herstart.** Het einde van een naloop staat in de opslag van de boilerbeurt (`zon_naloop_tot`, meteen
bewaard), zodat een herstart midden in een naloop die naloop afmaakt en niet opnieuw begint of vergeet. Zonder meting
van deze minuut (net na de herstart) maakt hij een lopende naloop af en begint hij geen nieuwe.

**In het virtuele huis** (dak van 3 kW met wolkjes die om de vier minuten tweederde van de zon wegnemen, element 2 kW,
om 08:30 een bad, vast contract):

| scenario | aan | kWh in de boiler | waarvan zon | van het net | vat om 18:00 |
|---|---|---|---|---|---|
| `boiler-zon-drempel-zonder` (zoals het was) | 9x | 5,30 | 3,06 | € 0,63 | 6,0 kWh |
| `boiler-zon-drempel-kaal` (1000 W) | 14x | 4,93 | 3,76 | € 0,33 | 5,6 kWh |
| `boiler-zon-drempel` (1000 W, 200 W, 5 min, herstart 10:30) | 7x | 4,87 | 2,86 | € 0,56 | 5,5 kWh |
| `boiler-zon-drempel-accu` (batterij erboven) | 8x | 5,20 | 3,74 | € 0,41 | 5,9 kWh |

Met alleen de drempel springt hij het vaakst aan en uit; de hysterese en de naloop halveren dat en kosten wat meer net.
De herstart om 10:30 valt in de naloop van 10:28: hij gaat om 10:33 uit, net als zonder herstart.

**De batterij geeft niets af zolang de boiler op de drempel draait** (`met_boiler` in batterij.py, `_boiler_op_drempel`
in coach.py), zoals bij de laadpaal ("als een laadpaal aan gaat moet de batterij niet ontladen"). Zon opslaan mag hij
wel. Zonder dat leverde een batterij die nul op de meter doet de rest, en laadde hij daarna weer op van de zon:
in `boiler-zon-drempel-accu` 17 keer van richting. Nu 8, tegen 10 zonder drempel
(`boiler-zon-drempel-accu-zonder`). Een batterij met een laadschema (Growatt) doet buiten zijn vakken zelf nul op de
meter; die houdt de coach niet tegen. Met wolkjes om de vier minuten volgt een batterij de wolken, ook zonder drempel;
die twee scenario's meten daarom of de drempel het niet erger maakt, niet de algemene grens van een wissel per twee uur.

**Een fout in de telling van het virtuele huis**: de zon in de boiler werd geteld met het overschot ná de boiler
(`over` telt hem als verbruik). Een boiler die liep kreeg zo bijna geen zon. Nu met het overschot zonder de boiler;
`boiler-zon` komt daarmee op 3,25 van 3,27 kWh uit zon, waar het eerder 0,39 leek.


## Nu opwarmen, en een keer per week helemaal heet tegen legionella (v0.276.0)

**Nu opwarmen.** De eigenaar op 14-12-2026: "Nog een boilerfunctie trouwens: Nu vol laden. Vergelijkbaar als met de
auto. Een handmatige override." En op 15-12: "Nu vol laden is gewoon direct gas erop." Op de boilerkaart staat sinds
deze uitgave de knop **Nu opwarmen** op de plek van Snelladen, met dezelfde opdracht (`coach/boost`, `async_boost`).
Aan: de stroom erop tot het vat vol is, over de prijs, de voorrang bij zon, de zondrempel en de avondpiek heen (regel
`nu-opwarmen`, bovenaan `plan_boiler` na een gemeten vol vat). Is het vat vol (`_async_boiler_vol`), dan gaat de knop
vanzelf uit, met in de geschiedenis "Boiler: het vat is vol. Hij volgt weer het schema." Nog een keer tikken zet hem
uit. Met het schema uit is de knop er niet: dan staat de stroom er toch op, en een knop die nog aan stond vervalt. De
zekering blijft wel gelden (`no-room`). Een beurt die zo eindigt is een echte volle beurt (`vol_echt`). Over een
herstart gaat hij mee zoals Snelladen (`_remember`, `boost` in `sessions`). Voor DomotiApp Lovelace is er de
schakelaar `nu_opwarmen` bij de boiler (switch.py, `BoilerOpwarmen`; toevoegen, het contract blijft 1).

**Een keer per week helemaal heet.** Een bewoner van een klantwoning op 15-12-2026: "Wel een functie (welke je zwaar
moet aanbevelen!) om het boilervat 1x per week naar 60 graden te brengen als legionella-run." Met het schema aan haalt
de coach de stroom eraf tot het goedkoopste moment, de zondrempel warmt op stukjes zon, en zo staat een vat dagen lauw.
Per boiler staat nu onder het schema **Eén keer per week helemaal heet** (`boiler.legionella`), standaard aan, ook voor
een boiler die er al stond. Uit zetten mag, met de waarschuwing dat legionella kan groeien als het vat lang lauw blijft.

- **Wanneer** (`legionella_voor`): zeven dagen (`LEGIONELLA_NA`) nadat het vat voor het laatst helemaal heet was, op
  het goedkoopste moment binnen de dag daarna (`LEGIONELLA_RUIMTE`), met dezelfde som als de rest (`boiler_schijven`,
  `goedkoopste`). De avondpiek kiest hij niet zolang er tijd is; vlak voor het eind van de dag gaat hij aan, op elk uur.
  Is de beurt begonnen, dan loopt hij tot het vat vol is (regel `legionella`), ook als de som zegt dat er genoeg in zit.
- **Helemaal heet** is een vol vat: er stond stroom op en de thermostaat nam niets meer aan (`heet_op` in
  `boiler_learned`, elke volle meting, dus wie de boiler gewoon gebruikt merkt er niets van). Een boiler van voor deze
  uitgave telt vanaf zijn laatste volle vat (`vol_sinds`).
- **60 graden.** De coach zet de temperatuur niet; onder de instelling staat dat de knop van de boiler op 60 °C of hoger
  hoort. Met een temperatuursensor bij de boiler (een nieuw veld, optioneel) telt een vol vat pas als heet vanaf 60 °C
  (`LEGIONELLA_C`). Haalt de wekelijkse beurt dat niet, dan één melding met de temperatuur, en de volgende beurt pas
  over een week (`heet_poging`), niet elke dag.
- **Op de kaart**: "Laatst helemaal heet", vandaag, een weekdag of een datum (`heetTekst` in data-source.js).
- Gaat de grens voor het net er straks bij (werkbon boiler-gasgrens), dan gaan Nu opwarmen en deze beurt eroverheen.

In het virtuele huis (dynamisch, geen zon, element 2 kW):

| scenario | wat | boiler |
|---|---|---|
| `boiler-nu-vol` | om 15:00 Nu opwarmen, herstart om 15:30 | aan 15:00 tot 16:41 (vol), daarna alleen 's nachts wat er uit ging; 4,0 kWh, € 0,90 |
| `boiler-legionella` | een week niet heet, genoeg volgens de coach, herstart om 13:30 | één beurt van 13:00 tot 14:20, tot vol; 3,1 kWh, € 0,56 |
| `boiler-legionella-uit` | dezelfde week, de beurt uit | geen beurt; 0,8 kWh, € 0,21, het vat blijft lauw |

Proeven: 85 in test_planner.py, 307 in test_coach.py (de knop, vol, vanzelf uit, nog eens tikken, het schema uit, een
herstart midden in het opwarmen en midden in de beurt, en een thermostaat op 52 °C), de drie scenario's in
test_virtueel.py, en de proef "boiler: de knop Nu opwarmen" in test_rapport.mjs. Niet in het echt beproefd.

## Van het net alleen onder een eigen grens, want daarboven is de ketel goedkoper, en het stilstandverlies (v0.277.0)

Een bewoner van een klantwoning op 15-12-2026, via de eigenaar: "Bij laden van de boiler uit het net zou ik aan moeten
kunnen geven wat het break-even punt is (€) tussen het opladen van de boiler en warm water maken met de cv-ketel. Dat
zou dus de drempel zijn die ik ingeef, waarboven de boiler nooit mag inkopen vanaf het net." Bij hem zit de ketel achter
de boiler: een koud vat betekent dat de ketel het water opwarmt. Met gas van € 1,18 per m³ (9,77 kWh) kost warmte uit
gas € 0,12 per kWh plus het verlies van de ketel; zijn stroom kostte die week € 0,27 tot € 0,37.

**De instelling** staat onder het schema van de boiler, in het blok **Van het net**: "Van het net alleen onder (€ per
kWh)" (`boiler.grid_below`). Leeg is geen grens. Eronder staat wat gas nu kost per kWh warmte, uit Contract, als hulp en
niet als ingevuld getal. **Alleen met een gascontract** (`gasInfo` in voorkeur-velden.js, `_gas_nu` in coach.py: een
prijs, met een prijs vanaf een datum, of dynamisch gas met een sensor): zonder gas staat er geen ketel achter de boiler.
Een grens die er stond blijft in de opslag, maar geldt dan niet.

**Wat de coach doet** (`net_grens` op de boiler, `boiler_net_grens` in planner.py):
- Een blok van het net boven de grens bestaat niet als keuze (`boiler_schijven`, zoals de avondpiek bij een vast
  contract): alleen zon die het hele element draagt.
- Staat het uur van nu boven de grens, dan geen drempelbeurt (de rest zou van het net komen), geen proef (die haalt
  stroom op het dure uur) en **geen klaar-tijd**: is er geen uur onder de grens en geen zon, dan blijft het vat koud en
  maakt de ketel het warme water (regel `gasgrens`): "Stroom kost nu € 0,33, boven je grens van € 0,14. De ketel maakt
  het warme water." Met het eerste uur eronder erbij als dat er is. Geen kritieke melding.
- Nu opwarmen en de beurt tegen legionella gaan eroverheen: die kiest de bewoner, of zijn voor de gezondheid.

**Reken uit** (`rekenGrens`, `rekenTekst`; `gas_grens` in planner.py, `GAS_KWH_M3`). Twee getallen: de gasprijs
(voorgevuld uit Contract) en het rendement van de ketel voor warm water, dat de bewoner invult (1 tot 110%; de coach
vult het niet in, het is geen meting). Gasprijs / (9,77 × rendement) is wat een kWh warm water uit gas kost. Heeft de
coach het stilstandverlies gemeten, dan maal verbruik min verlies gedeeld door verbruik: in de boiler gaat het verlies
mee, uit de ketel niet. Elke stap staat er met de getallen bij. **Overnemen** zet de grens, de gasprijs van toen
(`grid_below_gas`) en het rendement (`gas_efficiency`). Niet in Portugal: daar klopt 9,77 kWh per m³ niet.

**Een andere gasprijs** (vast of variabel gas): één bericht per boiler in de berichtenbox, met de nieuwe grens uit het
rendement, of anders naar verhouding, en de knop **Overnemen** (`boiler_grens_berichten` in berichten.py, `action` op
het bericht, `domotiapp_coach/berichten/accept`). De coach past de grens nooit zelf aan; de bewoner koos het getal.
**Dynamisch gas** met een rendement: dan is de grens elke dag de gasprijs van die dag / (9,77 × rendement), maal het
deel zonder verlies, en is er geen bericht nodig. De eigenaar op 16-12-2026: "De coach vult geen rendement in en past de
grens niet vanzelf aan. Bij dynamisch gas rekent hij elke dag met de gasprijs van die dag."

**Een gasmeter zonder gasprijs** (bij de coach of in het Energie-dashboard): één bericht "Vul je gasprijs in", met een
knop naar Contract (`gasprijs_bericht`), en gelezen zodra er een prijs staat.

**Het stilstandverlies.** Dezelfde bewoner op 14-12-2026: "Wat betekent 'eruit per uur'?", en "Als [het
waterverbruik] in een bepaalde periode niet oploopt, maar je moet wel af en toe de boiler bijladen [...] dan betekent dat
verbruik het stilstandverlies." Op de kaart heet Eruit per uur nu **Verbruik per uur**, "warm water en verlies samen".
Met een watermeter bij de coach (Contract, `sources.meters.water`) meet de coach het verlies apart: van vol tot vol, net
als het verbruik, maar alleen over stukken waarin de watermeter hoogstens `BOILER_STIL_LITERS` (8 L, eens de wc
doortrekken) liep, gewogen naar de uren (`stil_kwh_h`, `stil_uren`, met de meterstand `water_l` bij elke echte volle
beurt, in de opslag). Op de kaart **Stilstandverlies per uur**, zonder watermeter niet. `boiler_nodig` rekent nog met
het ene getal: dat het verlies apart de som voor een klaar-tijd preciezer maakt, heeft nog geen scenario laten zien.

In het virtuele huis (dynamisch, geen zon, all-in € 0,16 tot € 0,41, klaar om 07:00, herstart om 02:30):

| scenario | grens | boiler |
|---|---|---|
| `boiler-nacht` | geen | 5,2 kWh, € 1,22, vijf keer aan (drie proeven) |
| `boiler-gasgrens` | € 0,14 | niets van het net, geen melding; de ketel maakt het warme water |
| `boiler-gasgrens-nacht` | € 0,24 | 5,2 kWh van 01:00 tot 03:39, € 1,19, één keer aan |

Proeven: 86 in test_planner.py, 308 in test_coach.py (de gasprijs uit Contract, dynamisch, de grens bij het besluit,
zonder gas niet, het stilstandverlies met 3 en 60 L, het bericht en Overnemen, de herinnering), de twee scenario's, en
de proef "boiler: van het net alleen onder een grens" in test_rapport.mjs. Het blok met Reken uit headless bekeken op
390 en 280 px. Niet in het echt beproefd.

## De batterij en de boiler (v0.278.0)

Warmt de boiler van het net, dan staat een batterij standaard stil; met het vinkje "De accu mag de boiler helpen." bij
de batterij helpt ze boven haar grens. Het besluit van de boiler zegt of hij van het net warmt (`from_grid`). Zie
docs/batterij.md.

## De bewoner wint: met de hand aan of uit, en een tweede tik op Nu opwarmen (v0.279.0)

Een bewoner op 16-12-2026 zette de stekker van zijn boiler met de knop aan (17:16:52), en een seconde later zette de
coach hem weer uit: het schema hield de stroom eraf tot een goedkoop uur, en de coach zag niet wie de stekker aanzette.
Na de uitgave van Nu opwarmen tikte hij om 18:12:38 op "Warmt op tot vol" om te stoppen. Dat zette Nu opwarmen uit,
maar de regel `afmaken` (v0.269.0) hield de stroom erop: "De boiler vraagt nog warmte, dus hij maakt deze beurt af."
Om 18:19:21 zette hij de stekker met de knop uit, en om 18:19:22 zette de coach hem weer aan. De bewoner: "Hij is nu
zelfs al niet uit te zetten." De eigenaar: "Dat de bewoner zijn eigen stekker niet uit krijgt, is het ergste wat een
sturing kan doen."

**Wie de stekker omzette.** De coach onthoudt wat hij wil (`opdracht` in de boilersessie): hij zet het vóór hij
schakelt (`_async_boiler_zetten`), en elke ronde waarin de stekker staat zoals hij wil. Wisselt de stekker tussen twee
rondes van aan naar uit of andersom, en is de nieuwe stand niet wat de coach wil, dan zette de bewoner hem om
(`_boiler_hand`): met de knop, de app van de stekker, een dashboard of een automatisering. Twee dingen tellen niet:

- een opdracht die niet aankwam, want dan wisselt er niets en schrijft de coach hem gewoon opnieuw;
- een stekker die via onbereikbaar terugkomt, want die zette niemand om (een stroomstoring).

Alleen als de coach de boiler stuurt, met het schema aan. Anders wint de bewoner al.

**Met de hand aan is Nu opwarmen**: tot het vat vol is, zonder grens (ook de gasgrens niet), en daarna weer het schema.
**Met de hand uit blijft uit**, ook tijdens Nu opwarmen of een beurt die hij afmaakt, tot zijn volgende geplande beurt:
de regel `hand-uit` houdt elk besluit om aan te gaan tegen, tot de coach hem zelf niet meer aan wil, of er een nieuwe
klaar-tijd is (`hand_uit`, `hand_uit_tot`). Een tik op Nu opwarmen wint daarvan. Allebei een regel in de geschiedenis,
geen melding op de telefoon: "Je zette de boiler zelf aan. Hij blijft aan tot het vat vol is en volgt daarna weer het
schema." Of: "Je zette de boiler zelf uit. Hij blijft uit tot zijn volgende geplande beurt."

**Een tweede tik op Nu opwarmen zet de stroom eraf**: die beurt maakt hij niet af (`niet_afmaken`, tot de coach de
stroom weer zelf erop zet). Valt die tik in een gepland blok, dan blijft hij aan voor dat blok.

Alles overleeft een herstart: `_boost` stond al in de opslag, en `opdracht`, `hand_uit`, `hand_uit_tot` en
`niet_afmaken` staan in het geheugen van de boilersessie. De stand van de vorige ronde (`gezien`) niet: na een
herstart begint de vergelijking opnieuw, zodat de opstart zelf geen hand is.

Op het overzicht draait de ring om de knop zolang Nu opwarmen loopt, zoals bij de batterij. De bewoner: "Deze zou ik
ook met zo'n draaiende ring maken, zoals bij de accu."

In het virtuele huis, `boiler-hand-aan` (dynamisch, geen zon, klaar om 07:00): om 17:15 op een duur uur met de hand
aan, herstart om 17:45. Hij blijft aan als Nu opwarmen tot het vat om 18:55 vol is, en daarna komen er voor 07:00 alleen
de gewone proeven en een kleine aanvulling op het goedkoopste uur bij: 4,0 kWh in totaal, 5,8 kWh in het vat op de
klaar-tijd, geen melding.

Proeven: 309 in test_coach.py (met de hand aan zonder opdracht van de coach, tot vol, door een herstart heen; een tweede
tik terwijl het element trekt; met de hand uit tijdens Nu opwarmen en tijdens een geplande beurt, door een herstart
heen; een tik op Nu opwarmen daarna; een nieuwe klaar-tijd; een stekker die de opdracht niet aanneemt; onbereikbaar en
dan uit), en het scenario. Niet in het echt beproefd.

## Een gemist vol vat: eerst vol meten, een proef die trekt wint, en het vat uit één beurt (v0.280.0)

In een klantwoning sloeg de thermostaat op 15-12-2026 om 02:10:48 af, aan het eind van een beurt die de coach afmaakte.
Twintig seconden later zei de som "genoeg" en ging de stekker uit. Vol is pas een meting na drie minuten stroom zonder
vraag (`BOILER_STIL`), dus het volle vat werd niet gezien. Daarna kwam wat er sinds het vorige volle vat in ging (6,64
kWh) boven het vat dat hij kende (5,31). `boiler_nodig` kapte het verbruik af op een heel vat voordat het aftrok, en gaf
twee dagen 0. Elke proef van drie minuten trok 2,4 kW, en toch bleef het "genoeg". Bij het volgende volle vat telde hij
alles tussen de twee volle vaten op tot de inhoud: 13,4 kWh, waar er 6,79 in ging. Het verslag zei "13,4 kWh vanaf
19:18", met 19:18 van de dag ervoor.

**Eerst vol meten, dan pas uit.** Trok de boiler in deze aanzetting stroom (`trok` in de boilersessie) en is hij net
stil, dan blijft de stroom erop tot de coach "vol" meet (regel `vol-meten`, hoogstens `BOILER_AANLOOP` plus
`BOILER_STIL`). Dat kost niets, want een thermostaat die afslaat trekt niets. Niet als de bewoner hem uitzette (met de
hand, `hand-uit`, of een tweede tik op Nu opwarmen). `trok` staat in het geheugen: na een herstart meet hij eerst vol.

**Een proef die trekt wint van de som.** Vraagt de boiler bij een proef warmte terwijl de som "genoeg" zegt, dan klopt
de som niet. Vanaf dan rekent hij met een heel vat (`vat_onbekend` bij het geleerde, `kwh_sinds_vol` telt vanaf dat
moment), en plant hij de goedkoopste blokken vóór de klaar-tijd, tot hij weer een vol vat meet. Eis 7: liever eerder vol
dan niet vol. Eén regel in de geschiedenis, geen melding: "De boiler vroeg bij de proef warmte, terwijl de coach dacht
dat er genoeg in zat. Hij plant nu een heel vat, tot hij vol is."

**Meer erin dan er past is geen 0.** Is wat er sinds het volle vat in ging meer dan het vat, dan was het vat ertussen
vol, en heeft de som geen vast punt meer. `boiler_nodig` zegt dan een heel vat; de thermostaat neemt niet meer dan er
past.

**Het vat uit één beurt.** Wat er tussen twee volle vaten in ging is het verbruik, en pas de inhoud als het vat ertussen
leeg was. `vol_kwh` is nu het meeste wat één aanzetting in ging die op een vol vat eindigde (`beurt_kwh`), en groeit
alleen door een grotere beurt. Een `vol_kwh` van vóór v0.280.0 was zo'n som; die vervangt de eerste volle beurt eenmalig
(`vol_uit_beurt`). Is die eerste beurt een kleine aanvulling, dan is het vat even te klein geschat. De coach maakt een
beurt dan toch af tot de thermostaat afslaat (`afmaken`), en een proef die trekt plant een heel vat, dus het groeit
binnen een dag of twee naar de echte maat.

**Het verslag noemt deze beurt**: dezelfde kWh als de regels over het geld eronder en de beurt onder Sessies (`kwh` van
de boilersessie), en het begin met de dag erbij als die niet vandaag was: "6,8 kWh vanaf 17:58", of "vanaf gisteren
19:18" (`_dag_klok_terug`). Tot v0.280.0 telde het alles sinds het vorige volle vat, en zette het alleen de klok.

In het virtuele huis, `boiler-vol-gemist` (dynamisch, geen zon, klaar om 07:00): een vat van 6,8 kWh dat de coach op
5,3 schat, 2,2 kWh douchen om 07:20 en 2,4 om 19:30, een herstart in de tweede nacht. Met v0.279.0 zat er op de
klaar-tijd 6,63, 1,07 en 0,02 kWh in het vat, 0 keer vol, 17 keer "genoeg". Met v0.280.0 6,63, 6,51 en 6,51 kWh, 11 keer
vol (2 keer na `vol-meten`), 20,4 kWh in 62 uur. `boiler-legionella` veranderde mee: het lauwe vat vroeg daar bij de
eerste proef al warmte, en dan wordt het nu vol, en dus ook helemaal heet, zonder aparte beurt tegen legionella. Die
beurt zelf beproeft proef 307.

Proeven: 310 in test_coach.py (de thermostaat slaat af in een beurt die hij afmaakt: aan tot vol, ook door een herstart
heen; niet na een tweede tik; niet als hij nog trekt; een proef die trekt bij "genoeg": een heel vat, één regel, door een
herstart heen tot vol; twee beurten tussen twee volle vaten; een grotere beurt; een vat van vóór v0.280.0; het verslag
met "gisteren"), boiler_nodig in test_planner.py, en het scenario. Niet in het echt beproefd.

## Laatst vol, met het aantal dagen erbij (v0.282.0)

Een bewoner van een klantwoning op 20-12-2026: "aantal dagen sinds laatste keer vol. Op die manier weet je ook meteen
wat de laatste keer +60 graden was." Tot nu toe stond er alleen **Laatst helemaal heet**, alleen met de beurt tegen
legionella aan, en na een week alleen een datum.

- **Op de kaart staat altijd Laatst vol** (`vol_sinds`), ook met de beurt tegen legionella uit: "vandaag 06:10",
  "gisteren 20:53", "4 dagen geleden (woensdag 20:53)", en na een week "12 dagen geleden (8 december)" (`heetTekst` in
  data-source.js). De dagen zijn kalenderdagen in de tijd van het huis, dus de nacht van 23 of 25 uur telt als één.
- **Vol** is voor de coach: de thermostaat slaat af terwijl de stroom erop staat. Hoe heet het water dan is, hangt af
  van de knop op de boiler. Laatst vol is dus "+60 graden" als die knop op 60 °C of hoger staat.
- **Laatst helemaal heet** staat er alleen nog als dat een ander moment was dan Laatst vol: met een temperatuursensor
  telt een vol vat onder `LEGIONELLA_C` niet als heet, en dan is het verschil de moeite van het zeggen waard. Met de
  beurt tegen legionella uit staat hij er niet.
- **Voor een kaart of een automatisering** is er per boiler de sensor **Laatst vol** (sensor.py,
  `BoilerLaatstVolSensor`, `translation_key` `laatst_vol`, een tijdstip), met de attributen `contract`, `type`
  (`boiler`), `laatst_vol` en `laatst_heet`, met de zone van het huis. Het komt uit het besluit van elke ronde
  (`learned.full_at` en `hot_at`), en na een herstart, vóór de eerste ronde, uit het geleerde in de opslag. Toevoegen:
  het contract blijft 1. Proef 312 in test_coach.py, en de proef "Laatst vol" in test_rapport.mjs.

## Geen minuut aan op het restje van een uur boven de grens of in de avondpiek (v0.288.0)

In een klantwoning met een grens voor het net van € 0,13 en stroom van € 0,26 of meer ging de boiler op 20-12-2026 elk
uur om xx:59:53 aan met `cheapest-hour` ("Dit is een van de goedkoopste uren"), en een minuut later weer uit met
`gasgrens`. Elke keer zo'n 0,04 kWh tegen € 0,38, een klik van de stekker, en de batterij die vier minuten naar
standby ging omdat de boiler van het net warmde (v0.278.0).

Waarom: boven de grens en in de avondpiek van een vast contract telt in `boiler_schijven` alleen zon die het hele
element draagt, met `SCHIJF_MINIMUM` (tien wattuur) speling. Met zeven seconden over van het uur is wat erin past
0,004 kWh, en `past_kwh - SCHIJF_MINIMUM` negatief: een blok zonder zon telde als zon, `goedkoopste` koos het, en het
gewone plan zei `cheapest-hour` voor dat restje.

- **De speling is hoogstens de helft van het blok** (`speling` in `boiler_schijven`): met zeven seconden over moet de
  zon het restje ook echt dragen. Een gewoon blok houdt de tien wattuur. Zon die het element draagt houdt hem op het
  restje gewoon aan, ook iets eronder (1,9 kW op 2 kW).
- De laadpaal en de programma's hebben deze val niet: de paal vraagt echt overschot (`over > SCHIJF_MINIMUM`), en
  `plan_programma` gebruikt de speling niet.

Proef 88 in test_planner.py (19:59:53 en 13:59:52 boven de grens zonder zon: de ketel; met zon 2,5 en 1,9 kW: aan; een
vast contract om 18:59:53 en 19:59:53: niet aan; geen zonschijf voor het restje). Het scenario `boiler-gasgrens-restje`
in het virtuele huis, met de ronden op xx:59:53: tot nu 14 keer aan en 0,47 kWh van het net (€ 0,13), nu niets.

## De vooruitblik toont de geplande uren, ook boven de grens en voor latere klaar-tijden (v0.295.0)

Een klantwoning op 26-12-2026: grens voor het net € 0,16, klaar om 09:00 en 17:30, overdag elk uur € 0,23 tot € 0,25 en
de nacht vanaf 23:00 onder de grens (03:00 tot 05:00 € 0,138). De bewoner: "Toch zie ik in de planning van komende dag niet
dat de boiler geladen gaat worden." De vooruitblik had voor de boiler geen blokken, om twee redenen.

- **`gasgrens` gaf geen blokken.** Het besluit koos de uren onder de grens wel (`gekozen_grens`), maar gaf ze alleen als
  `starts_at` door. Nu staan ze als `blokken` in het besluit, in dezelfde vorm als bij `wait-for-cheap`. Zonder uur onder
  de grens blijft het leeg.
- **Het plan loopt tot de volgende klaar-tijd.** Om 14:00 hoorde de nacht bij 09:00, niet bij 17:30. Nu rekent
  `boiler_later` (planner.py) per klaar-tijd daarna dezelfde som: wat er tot die klaar-tijd uit het vat gaat
  (`boiler_nodig`), op de goedkoopste uren ertussen (`boiler_schijven`, met de grens). Zolang er prijzen zijn, en hooguit
  `BOILER_LATER_MAX` (4) klaar-tijden. Het vat is op de vorige klaar-tijd vol als daar een beurt voor gepland is; zo niet
  (boven de grens, of genoeg), dan staat het er zoals nu. Met alleen "vol op de klaar-tijd" toonde hij om 15:30 4,65 kWh
  voor de nacht, en plande hij om 18:00 zelf 7,2.
- Die blokken staan in de toestand als `blokken_later`, met `voor` (de klaar-tijd), en alleen in de vooruitblik: "verwarmt
  voor morgen 09:00". **Het besluit van nu verandert er niet door**; de beurt hoort bij zijn klaar-tijd.

Proeven in test_planner.py (de nacht onder de grens als blokken; om 14:00 met 17:30 de nacht voor 09:00, alleen onder de
grens; zonder prijzen niets). Virtueel `boiler-vooruitblik-grens` (met een herstart om 15:00): oud om 14:00, 15:30 en 18:00
niets in de vooruitblik; nu 00:00 tot 03:00 voor 09:00, om 14:00 al dezelfde uren als hij om 18:00 zelf plant. De beurt
zelf is gelijk: 5,60 kWh voor € 0,77, oud en nieuw.

Niet gebouwd: hetzelfde voor een laadpaal met meer klaar-tijden.

## Het geleerde vermogen uit dezelfde aanzettingen als de seconden (v0.296.0)

Een klantwoning, december 2026: het geleerde vermogen van de boiler (`heat_w`) zakte van 2187,5 via 2024,8 en 1980,8 naar
1745,8 W, terwijl het element 2,4 tot 2,6 kW trekt. Op 27-12 ging hij om 10:32 aan op zon, om 10:41 uit (de zon zakte
onder `heat_w`), om 10:42 weer aan, en om 10:46 sloeg de thermostaat af.

- **Waarom**: zet de coach een beurt halverwege uit, dan gaat `beurt_kwh` naar `kwh_sinds_vol` en weer op 0, maar
  `draai_seconden` bleef staan. Bij het volle vat deelde `_async_boiler_vol` dus de kWh van de laatste aanzetting door de
  tijd van allemaal: 0,18 kWh over 13 minuten, ongeveer 0,8 kW. Dat versterkt zichzelf: een lager vermogen laat
  `boiler_zon` eerder aangaan, dan zakt de zon sneller onder het vermogen, en dan breekt de coach vaker af.
- **Nu**: het vermogen is `kwh` (alles wat hij in deze beurt trok, dat niet verhuist) gedeeld door `draai_seconden`.
  `draai_seconden` blijft doortellen, want de maat (wat meteen verwarmen gekost had) rekent ermee. `beurt_kwh` blijft
  voor `vol_kwh`.
- **Herstel**: wijkt het geleerde meer dan `BOILER_VERMOGEN_AFWIJKING` (een kwart) af van wat een volle beurt mat, dan
  vervangt de meting het in plaats van een zesde mee te tellen. Anders duurde het vijf schone beurten.

Proef 322 in test_coach.py (1,0 kWh in 25 minuten met een laatste aanzetting van 0,18 kWh: 2400 W, ook vanaf 1745,8;
binnen een kwart gemiddeld): oud 1526,8 W. Virtueel `boiler-zon-wolken` (element 2400 W, geleerd 1745,8, drie dagen
wisselende zon, een herstart): oud zakte het naar 1468,3 W, nu 2400,0 W, en de boiler kost € 0,36 in plaats van € 0,39.


## Na tappen niet drie uur wachten, op de zon beslist de thermostaat, en geen start op één ronde (v0.302.0)

Werkbon boiler-zon-na-tappen. Een klantwoning op 27-12-2026: de thermostaat sloeg om 10:46 af, om 10:58 ging er 50 liter
door de watermeter (een douche), en van 11:25 tot 13:40 ging er 2,5 tot 3,6 kW naar het net terwijl de boiler uit bleef.
De bewoner: "Toch heb ik net gedoucht, maar laadt de boiler nog niet bij." En: "Niet 3 uur wachten." Om 13:54 en 14:03
ging hij wel aan, op een opklaring van twintig seconden, en dan vulde de batterij het gat. Op 28-12 om 09:16 telde het plan
één ronde overschot (een batterij die na een piek in huis terugging) als zon, en koos het blok van nu boven de grens voor
het net.

- **Tappen beëindigt de wachttijd** (`boiler_vers_vol`, `BOILER_TAP_L`). Met een watermeter bij Contract bewaart de coach
  bij elk vol vat de stand (`water_vol_l` in `boiler_learned`). Is er sindsdien 10 liter of meer getapt, dan telt het vat
  niet meer vers vol (`BOILER_KIJKEN`), en rekent `boiler_nodig` gewoon. De som zelf is gelijk: wat er per liter uit het
  vat gaat leert hij (nog) niet.
- **Op de zon beslist de thermostaat** (`_boiler_zon_poging`, regel `zon-poging`). Zegt de som "genoeg", maar draagt het
  overschot het hele element, dan krijgt de boiler toch stroom. Vraagt hij niets, dan meet de coach een vol vat en gaat de
  stroom eraf; vraagt hij wel, dan gaat er zon in die anders naar het net ging. Hooguit eens per half uur, en
  niet in het half uur na een vol vat (`BOILER_ZON_POGING`, `zon_poging` in de sessie en in het geheugen), niet in de avondpiek van een vast contract, en niet
  als de bewoner hem met de hand uitzette. Een poging die niets oplevert telt niet als vergeefs: dat zegt niets over de
  stekker. Een poging die loopt gaat door zolang de zon het element draagt, en na een herstart tot de meter er weer is.
- **Geen start op één ronde** (`_meter_vast`, `BOILER_ZON_VAST`). Met een eigen drempel, hysterese of naloop ging de
  boiler aan op de meting van deze ronde (`_meter_nu`, v0.271.0). Nu pas als het overschot twee minuten bleef (drie
  rondes): het laagste daarvan, over de tijd en niet over een aantal rondes. Draait hij al op de zon, dan telt deze ronde, voor de hysterese en de naloop. Het blok
  van nu in het plan (`boiler_schijven`) krijgt dezelfde meting. Zonder eigen instelling was het al het laagste van tien
  minuten (`_meter_zeker`).

Proef 92 in test_planner.py en proef 325 in test_coach.py (één en twee rondes 3 kW niets, de derde een poging; een vol vat
dat niets vraagt is na zes minuten weer uit, zonder vergeefs en zonder melding, ook als de som veel zegt; de volgende pas
een half uur na het volle vat, ook na een herstart; 50 liter getapt laat de som rekenen, 6 liter niet; op 0,19 boven de grens van 0,16
één ronde 2,4 kW na een piek: de ketel, drie rondes: het blok van nu is zon). Virtueel `boiler-zon-na-douche` (vol om
10:25, om 11:00 2 kWh gedoucht, zon tot 13:00 en een opklaring van een minuut om 14:00, drempel 1000 W, een watermeter
en een herstart om 11:40 midden in de beurt): oud uit tot 13:25 en dan van het net, 2,32 kWh waarvan 0,97 uit de zon,
€ 0,38; nu om 11:00 aan, 2,12 kWh, alles uit de zon. `-salderen` is dezelfde dag zonder watermeter: daar doet de poging
het, om 11:29, een half uur na het volle vat van 10:59, en ook dan alles uit de zon (2,16 kWh). `boiler-accu-zomer`
gaat twee minuten later aan, en de batterij zet daardoor drie keer eerst 0 W voor ze omdraait (21 wissels werden 24;
van richting wisselt ze even vaak, 18 keer).

## Het plan rekent niet op zon die een batterij of paal hoger in de voorrang krijgt (v0.302.0)

Werkbon boiler-zon-na-voorrang. Een bewoner van een klantwoning op 28-12-2026: "Ik zie dat je de boiler morgen om 12u
ingepland hebt, wanneer er veel zonopwek is. Toch gaat dan ook de accu laden." De vooruitblik gaf om 12:00 dezelfde 2,2 kWh
aan de batterij (hoger in de voorrang bij zon) en aan de boiler. In het echt krijgt de batterij hem (`_zon_correctie`), en
dan gaat de boiler niet aan; boven de grens voor het net haalt hij zijn klaar-tijd dan niet op stroom.

- `Forecast.zon_bezet` (planner.py) is per blok de zon die een apparaat hoger in de voorrang al krijgt, en
  `overschot_tussen` haalt die eraf (`_bezet_tussen`, naar rato van de tijd). Leeg is zoals het was.
- `_zon_bezet` (coach.py) vult het voor de boiler: een batterij die hoger staat en die de coach stuurt, neemt per blok van
  haar plan wat ze op zon laadt (`kwh` min `net_kwh`), tot de grens van haar regel (die staat per blok op de accustand
  aan het begin; haalt ze hem halverwege, dan naar rato). Een paal die hoger staat neemt de zon van zijn plan
  (`solar_kwh`). Hetzelfde als `_zon_correctie`, maar vooruit.
- Het plan, de beurten voor latere klaar-tijden (`boiler_later`) en dus de vooruitblik rekenen ermee. Het blok van nu
  blijft de meter, die de batterij al meeneemt.

Proef 92 in test_planner.py (2,6 kWh overschot min 2,2: geen zonuur maar de nacht onder de grens; een batterij die om
11:00 vol is laat 12:00; `boiler_later` net zo) en proef 325 in test_coach.py (`_zon_bezet`: een batterij boven de boiler,
eronder, met een grens van 40% en een paal erboven). Virtueel `boiler-accu-voorrang` (dynamisch, grens € 0,16, morgen 3 kW
zon die een batterij op 30% krijgt, en een herstart om 03:30): oud om 17:00 11:00 tot 13:00 op de zon, 1,30 kWh in de
nacht en een leeg vat om 18:00; nu 00:00 tot 03:11 onder de grens, 6,33 kWh voor € 0,88, en om 18:00 nog 2,6 kWh na de
douche van 07:20.

## De zin onder de grens met het rendement van de ketel, en de zin van gasgrens met een later blok (v0.303.0)

Een bewoner van een klantwoning op 28-12-2026, met gas € 1,18 per m³ en een rendement van 85% in Reken uit: "De
berekening van gisteren kwam uit op ruim € 0,14, maar hij blijft in tekst zeggen € 0,12." Onder het veld stond "dat is
€ 0,12 per kWh warmte, plus het verlies van je ketel", in Reken uit "€ 0,142 per kWh warm water uit gas". Allebei
waar, maar het getal waar de grens op hoort stond alleen in de uitklapper.

- **Met een rendement** zegt de zin onder het veld wat de eerste stap van Reken uit zegt: "Gas kost je € 1,18 per m³:
  met je ketel (85%) is dat € 0,14 per kWh warm water." (`gasZin(gas, rendement)` in voorkeur-velden.js). Zonder
  rendement, met dynamisch gas en in Portugal blijft hij zoals hij was.
- **Staat de grens meer dan een halve cent naast wat Overnemen zou zetten** (met het stilstandverlies, net als Reken
  uit), dan één zin erbij: "Je grens staat op € 0,16, Reken uit komt op € 0,14. Daartussen warmt de boiler van het
  net terwijl gas goedkoper is." Of, met een lagere grens, dat de ketel het doet terwijl stroom goedkoper is
  (`gasGrensZin`). Die zin wordt bij elke verfbeurt opnieuw gezet (`vulVoorkeuren`, `[data-vk-gasgrens]`), dus ook na
  Overnemen en terwijl iemand typt. De coach past niets aan; Overnemen blijft de knop.

Op dezelfde dag, om 17:05: boven de grens tot de klaar-tijd van 18:00, en de nacht eronder voor 06:45. Het besluit zei
"Met zon die het hele element draagt gaat hij wel aan." Sinds deze uitgave noemt `gasgrens` zonder blok voor deze
klaar-tijd het eerste blok uit `boiler_later`: "Hij verwarmt vannacht om 00:00, voor morgen 06:45: dan is stroom
goedkoper dan je grens." (`boiler_later_zin`). De knop Wat gaat hij doen toont die blokken ook (`docs/paneel.md`).

Proef 93 in test_planner.py, proef 326 in test_coach.py, en "de zin onder de grens rekent met het rendement" in
test_rapport.mjs.

## 's Avonds heet de nacht vannacht, en de zin van gasgrens noemt de klaar-tijd (v0.304.0)

In dezelfde klantwoning om 19:40 op 29-12-2026: `gasgrens` met blokken om 00:00 tot 05:00 voor 06:45, en de zin "Hij
verwarmt morgen om 00:00, als stroom goedkoper is dan je grens." Om 17:05 heette dezelfde nacht "vannacht om 00:00,
voor morgen 06:45". "Morgen om 00:00" leest 's avonds als morgenavond.

- **`_dag_om` zegt zelf "vannacht om"** voor een moment morgen vóór 06:00 als het nu 12:00 of later is. Dat geldt voor
  elke zin die hem gebruikt: de boiler, de start van een vaatwasser of wasmachine ("Hij start vannacht om 01:00"), de
  melding na de vrijgaveknop en de startsensor van een apparaat met een programma. Overmorgen blijft de dagnaam, 06:00
  en later blijft "morgen om", en voor 12:00 blijft het "morgen om". De kaarten van DomotiApp Lovelace rekenen zelf
  uit het tijdstip (`start`), niet uit de tekst van de sensor.
- **De zin van `gasgrens` met blokken noemt de klaar-tijd**, zoals `boiler_later_zin`: "Hij verwarmt vannacht om
  00:00, voor morgen 06:45: dan is stroom goedkoper dan je grens." Zonder klaar-tijd blijft hij "..., als stroom
  goedkoper is dan je grens."

Proef 94 in test_planner.py.

## Een batterij hoger in de voorrang die even ontlaadt, en een boiler die de coach uitzet (v0.305.0)

In een klantwoning op 31-12-2026 om 13:52:32 ging de boiler aan op "Je levert op dit moment 3,8 kW terug". De batterij
stond op 18%, deed zelf nul op de meter en ging bij zon voor de boiler. Zon min huis was zo'n 3,3 kW, 0,8 kW meer dan haar
2,5 kW laden, en de boiler heeft een drempel van 1000 W. Haar eigen regeling sloeg elke minuut door: rond de ronde stond
de P1 op -2,1 kW, en precies om 13:52:32 ontlaadde ze 250 W. `_zon_correctie` telde een batterij die ontlaadt dan als
"geen zon, en klaar", ook als ze hoger stond, en haar ruimte ging er niet af. De boiler zag zo alle zon als de zijne.
Twee minuten later ging hij weer uit.

- **Een batterij hoger in de voorrang die nog wil laden houdt haar hele ruimte, ook als ze even ontlaadt.** Wat ze
  afgeeft is nog steeds geen zon; daarbovenop gaat haar laadvermogen eraf (`_zon_correctie`). Boven haar grens, of
  lager in de voorrang, blijft het zoals het was. `_zon_bezet` (het plan) had dit al goed: een batterij die zelf nul doet
  is daar een batterij die de coach stuurt.
- **Zet de coach een boiler in deze ronde uit, dan warmt hij niet meer van het net** (`from_grid`). Om 13:55:32 stond de
  batterij nog stil voor "de boiler warmt van het net", terwijl de coach hem om 13:54:33 had uitgezet: `from_grid` kwam
  uit het vermogen van vóór het uitzetten, en bleef staan tot de volgende ronde van de boiler. Met de coach op
  adviseren, of een boiler zonder schakelaar, blijft het zoals het was.

Proef 328 in test_coach.py. Een scenario in het virtuele huis met een batterij die zelf nul doet, gaf met de oude en de
nieuwe code hetzelfde: de virtuele batterij slingert niet zoals de echte, dus het moment van de ronde valt daar niet op
een ontlading. De proef bouwt de meting van 13:52 na.

## Een beurt van het net afmaken zolang later niet echt goedkoper is (v0.307.0)

In het virtuele huis (`boiler-vast-afmaken`: vast contract, wolkjes, een batterij op 18% die bij zon voorgaat en alle zon
krijgt) ging de boiler tussen 09:44 en 12:16 twaalf keer aan en weer uit, om de paar minuten, van het net. Bij een vast
contract kost elk uur van het net hetzelfde (€ 0,28). Na de zon voor de batterij (`zon_bezet`) bleef er voor een later
uur soms een restje verwachte zon over van 0,01 tot 0,02 kWh: dan kostte 12:00 € 0,2778 en nu € 0,28, en koos de som
12:00 (`wait-for-cheap`). De minuut erna was het restje weg, alle uren kostten weer € 0,28, en won het uur van nu
(`cheapest-hour`). De eigenaar op 01-01-2027 (afvinklijst): "Het relais hoort niet om de paar minuten te schakelen, en
bij elke klant met een vast contract, een boiler en een batterij kan het gebeuren."

- **Zette de coach hem aan op een van de goedkoopste uren en staat hij nog aan** (`net_loopt`, uit `reden_aan`, dat in
  de opslag staat en dus een herstart overleeft), **dan maakt hij de beurt af** zolang het uur dat de som nu kiest niet
  echt goedkoper is: "Hij verwarmt al, en later is het niet echt goedkoper, dus hij maakt deze beurt af." De regel blijft
  `cheapest-hour`.
- **Echt goedkoper** (`_boiler_echt_goedkoper` in planner.py): de som vindt het latere blok goedkoper, en dat komt door
  het net (zijn prijs van het net is lager, zoals een goedkoper uur bij een dynamisch contract) of door zon die er echt
  is, minstens `ZON_AANDEEL` (een kwart) van wat er in het blok past. Dan wacht hij wel.
- Alleen voor het blok van nu dat de som mag kiezen: in de avondpiek van een vast contract en boven de grens voor het
  net verandert er niets, en de klaar-tijd en de zon van nu gaan er nog steeds boven.

In `boiler-vast-afmaken` gaat hij nu om 09:44 aan en om 12:10 uit als het vat vol is, over een herstart om 10:30 heen: 8
schakelingen in de hele dag in plaats van 30. Het kost 1,2 cent: € 0,612 van het net in plaats van € 0,600, en 2,65 kWh
van de zon in plaats van 2,82, want de beurt loopt door in uren waarin de zon later een fractie meer had gegeven. De
batterij wisselt die dag 17 keer van stand in plaats van 49: ze hoeft niet meer elke paar minuten om te gaan voor een
boiler die aan en uit gaat; de rest is het volgen van de wolkjes, zoals in `boiler-accu-zomer`.
Proef 95 in test_planner.py.
