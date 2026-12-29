# Het paneel: wat waar staat

Uit `CLAUDE.md` gehaald op 24-09-2026, zodat dat bestand kort blijft. De eisen
van de eigenaar en de werkafspraken staan daar en gaan boven alles hier.
Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

## Wie wat ziet: de bewoner en de installateur (v0.114.0)

De eigenaar op 08-10-2026, nadat hij wilde dat een klant zonder beheerrechten
"overal bij kan": "Ik wil inderdaad niet dat een klant iets kan wijzigen wat
kritisch is. [...] Voorop staat dat de klant geen entiteiten moet kunnen kiezen,
alleen bij meldingen de telefoon entiteiten kunnen kiezen." Op 12-10-2026 gaf hij
de antwoorden op de acht vragen (privénotities, `indeling-bewoner-installateur.md`).

| tab | wie | wat |
|---|---|---|
| Overzicht | iedereen | de kaarten, met per apparaat **Instellen** |
| Historie | iedereen | |
| Meldingen | iedereen | personen toevoegen en weghalen, de schuiven, de drempels (zware belasting, lekkage, temperatuur van de batterij) |
| Voorkeuren | iedereen | hoeveel de coach zelf doet, de voorrang, de nacht, de marge onder de hoofdzekering (v0.192.0, `docs/laadpaal.md`), en het overzicht (kleurdrempels, de kaart met de fasen) |
| Apparaten | installateur | alleen de hardware: type, merk, entiteiten, mag sturen, fasen wisselen, de technische kant van de batterij, de auto's (merk, accu, stroom, fasen, sensoren, wekknop), de programmatabel, ruimtes |
| Installatie | installateur | woning en aansluiting, kasten en groepen, energiebronnen, fasen, zonverwachting, meterstanden, navigatie |
| Contract | iedereen | het contract van nu en de eerdere; de bewoner leest, en bevestigt zijn stroomprijs met "Ja, dit klopt" |

De bewoner ziet de tabs van de installateur niet, ook niet grijs
(`adminOnly` in header.js). Contract is sinds v0.130.1 de uitzondering: de
eigenaar op 19-10-2026, "je energieprijs staat nu in voorkeuren maar dat moet
onder contract". De bewoner ziet daar per bron wat voor contract, bij wie en van
wanneer tot wanneer, de opbouw van zijn stroomprijs en de eerdere contracten als
regels; elke sensor en elk bedrag staat in een blok met `data-installateur`, en
dat is er in de leesstand niet (`:host([readonly])` in contract.js). "Ja, dit
klopt" heeft de klasse `vrij`, die de leesstand in editor-base.js met rust laat,
want `contract/confirm` is niet alleen voor de beheerder. Voorkeuren heette Strategie; het id `strategie`
bleef, zodat een bladwijzer blijft werken. Instellingen is opgegaan in
Installatie, het contract kreeg een eigen tab (`views/contract.js`).

**Instellen achter de kaart.** De eigenaar koos "A": één pop-up met het schema
erin. Dat is `schedule-sheet.js`, met bovenaan het schema (als het apparaat er
een heeft) en daaronder "Zo wil je het" uit `voorkeur-velden.js`: bij de laadpaal
de modus zonder planning, continu laden op, zon beginnen vanaf, en per auto
laden tot en (bij een Tesla met wekknop) hoe vaak hij gewekt wordt; bij de
thuisbatterij de reserve, handelen, een keer per week vol, de vakantiestand, de
auto helpen en de ventilator (alleen met een ventilator); bij een vaatwasser die
zelf kan starten het vinkje vrijgeven. Op de kaart heet de knop bij het schema
"Instellen"; een apparaat zonder schema met iets in te stellen (de batterij)
krijgt een eigen knop (`data-settings`). Elk veld slaat meteen op.

**De server dwingt het af.** Geen admin-slot gaat open; de bewoner krijgt eigen
commando's die alleen hun eigen velden aannemen:

- `device/preferences`: per type de velden uit `VOORKEUREN`, `VOORKEUREN_AUTO`
  en `VOORKEUREN_ACCU` in storage.py (`voorkeuren_bijwerken`). Een veld dat niet
  bij het type hoort is een fout, geen stille no-op.
- `notifications/household`: de personen en de drempels. De koppeling aan een
  account laat hij staan (`huishouden_bijwerken` in ontvangers.py).
- `display/set`: de kleurdrempels en `sources.phases_on_overview`.
- `strategy/set` neemt geen `schedules` meer aan: wie Voorkeuren opsloeg met
  een oude kopie zette een schema terug dat iemand net op een kaart wijzigde.
  Schema's gaan alleen via `device/schedule`.

**Iedereen ziet alle personen.** Tot v0.114.0 zag een bewoner alleen zichzelf
(de eigenaar op 06-09-2026); op 12-10-2026: "Ja dat mag de bewoner." Daarmee had
de koppeling aan een account geen taak meer op het scherm, en die keuze is uit
het formulier. Wat er al gekoppeld is blijft bewaard, en `notifications/mine`
bestaat nog.

Proef 150 in test_coach.py; in test_rapport.mjs de proeven onder "de indeling
bewoner en installateur".

**Een uitklaplijst krijgt de kleuren van het thema** (v0.114.2). De keuzelijst
"Zonder planning" in Instellen was wit met lichte letters: de browser tekent de
opties zelf. De eigenaar op 12-10-2026: "dit is wit moet ook donker zijn". Op
06-09-2026 gebeurde precies dat bij Meldingen. Nu staat het in een proef: elk
bestand met een uitklaplijst heeft `select option` met `--dac-bg-raise`, of de
stijlen van de bewerkschermen (`editorCss`) waar die regel in zit.

## De apparaatlijst

**De apparaatlijst noemt alleen wat de coach werkelijk kan** (v0.70.0). De eigenaar op
19-09-2026: bij Apparaten gingen de thuisbatterij, de warmtepomp, de wasmachine,
de droger en de zwembadpomp eruit, en bij een laadpaal het merk "overig". Over
blijven: laadpaal, boiler, vaatwasser, airco en overig. (De thuisbatterij kwam
in v0.73.0 terug, en nu omdat de coach hem werkelijk stuurt. De airco stuurt hij
sinds v0.119.0: `docs/airco.md`.) Hetzelfde argument als
bij de merken van 04-09-2026, een regel in een lijst leest als een belofte. Wat
er niet in staat past onder "overig" met een eigen naam, en wordt gemeten zoals
elk apparaat met een vermogenssensor.

Twee lijsten hangen eraan vast en zijn meegekrompen: `PROGRAM_TYPES` en
`RELEASE_TYPES` in devices.js waren `vaatwasser, wasmachine, droger` en zijn nu
alleen de vaatwasser, net als `PROGRAMMA_TYPES` in const.py altijd al was.

**Wat er bij een klant al stond verandert niet stil.** Een keuzelijst zonder de
opgeslagen waarde toont zijn eerste regel, en bij de volgende opslag zou een
zwembadpomp een laadpaal zijn. `_migrate` in storage.py maakt er daarom
"overig" van, met de oude typenaam als naam wanneer het apparaat er zelf geen
had (`VERVALLEN_TYPES` in const.py); een laadpaal van het merk "overig" blijft
een laadpaal die gemeten wordt, maar verliest zijn merk en de vink "mag sturen",
want sturen kon de coach hem nooit. Autoprofielen en het schema blijven staan.
Proef 24b in test_coach.py.

## De volgorde op het overzicht

**Sinds v0.96.0 ook zonder Indelen, met het knopje rechtsboven in de kaart**
(`#steer-sort`, `startSorteren_` in overview.js): het icoon van "Indeling aanpassen",
zonder tekst. Daarna staan de pijltjes onder de rij, en zet "Klaar" of het
knopje zelf het weer uit. De eigenaar op 23-09-2026: "waarom kan ik hier de
volgorde niet aanpassen, drag en drop wat ik vroeg toch?" en, na een versie met
lang indrukken: "niet lang indrukken maar het zelfde icoontje als indeling
aanpassen beneden, alleen dan zonder tekst, en dat je dan kan slepen."

**Sinds v0.102.1 wordt er nergens meer gesleept, alleen nog met pijltjes.** De
eigenaar op 30-09-2026: "ook werkt de indeling aanpassen drag en drop niet. Dat
moet weg en wel de pijltjes behouden om dat aan te passen." De greep op de
kaarten (`startDrag_`) en het slepen van de apparaten (`startTabDrag_`) zijn uit
overview.js; de kaarten houden omhoog en omlaag (`moveCard_`), de apparaten
links en rechts (`moveDevice_`). Niet opnieuw voorstellen.

De kaarten zijn te verplaatsen in de stand "Indelen" (`layout.js`, per scherm in
de browser en niet per persoon). Sinds v0.91.0 ook de rij met aanstuurbare
apparaten, na de bewoner van de eerste woning op 23-09-2026: "apparaten die ik veel
gebruik wil ik vooraan kunnen zetten." `orderDevices`, `deviceOrder` en
`saveDeviceOrder` in layout.js (`dac-device-order`); een nieuw apparaat komt
achteraan. "Standaard terugzetten" zet ook de apparaten terug.

Sinds v0.273.0 heeft Historie dezelfde Indelen, met een eigen sleutel (`dac-history-layout`): `indeling(kaarten,
sleutel)` in layout.js voor beide schermen, en `schuif` dat een kaart overslaat die er niet is (docs/eerste-woning.md).

## De volgorde in Apparaten

Sinds v0.103.0 met pijltjes omhoog en omlaag naast de prullenbak, zodra er meer
dan één apparaat is. De bewoner van de eerste woning op 30-09-2026, bij de lijst van
negen apparaten: "Deze zou ik ook customizable maken. Zelf slepen op de volgorde
die je wil." Pijltjes en geen slepen, om dezelfde reden als hierboven. Het is de
volgorde van `devices` in de instellingen, dus voor iedereen, en pas na Opslaan.
De pijlen staan in één knop van 36 bij 36 px, even hoog als de prullenbak; op een
scherm tot 360 px valt het pijltje naar rechts weg en wordt het icoon 30 px,
anders hield de naam op 280 px 45 px over (nu 83).

## Ruimtes in Apparaten

Sinds v0.105.0. De bewoner van de eerste woning op 30-09-2026: "Verder kun je er nog
over denken om apparaten in een ruimte te zetten. Stel dat iemand 25 apparaten
heeft, dan is ie snel het overzicht kwijt." De eigenaar op 01-10-2026, op de vraag of
dat de ruimtes van Home Assistant moesten zijn: "eigen ruimtes in de coach. Alleen in
lijst apparaten."

- **Opslag**: `rooms` bovenaan in de instellingen (`{id, name}`, in de volgorde van
  het scherm) en `room` per apparaat (het id, of leeg). Het scherm Apparaten bewaart
  beide (`sections = ["devices", "rooms"]`). Het schema in websocket.py gooit
  onbekende velden weg en de opslag snoeit onbekende sleutels, dus allebei staan ze
  in het schema en in `DEFAULT_SETTINGS`. De coach zelf leest ze niet (proef 131).
- **Op het scherm**: zonder ruimtes is de lijst zoals hij was. Met ruimtes een
  tussenkop per ruimte (de naam is een invulveld, het aantal, pijltjes, prullenbak),
  en onderaan "Zonder ruimte" als daar iets in staat. Bij een apparaat een keuzelijst
  Ruimte. "Ruimte toevoegen" naast "Apparaat toevoegen" zet een lege ruimte onderaan
  met de cursor in de naam; opslaan kan pas als elke ruimte een naam heeft.
- **De pijltjes van een apparaat schuiven binnen zijn ruimte**: het ruilt met de
  buur in dezelfde groep (`buur` in `paintDevices_`). Een ruimte weg: de apparaten
  erin blijven, zonder ruimte; niets te bevestigen, want Ongedaan maken zet het terug.
- **Smal**: tot 360 px valt het aantal weg. Gemeten met "Keuken en bijkeuken": op 390
  en 320 px past de naam (194 en 189 px), op 280 px valt het eind weg (149 px).

## Waar het schema van een apparaat staat

Sinds 27-08-2026 staat dat bij het apparaat zelf en niet meer in Strategie (nu
Voorkeuren). Op de kaart in Overzicht: de schuif die het schema aan en uit zet.
Wie er voorgaat staat sinds v0.93.0 op Voorkeuren ("Voorrang bij planningen").
Achter de knop Instellen (tot v0.114.0 Schema): de tijden en het per-dag-werk, in
`schedule-sheet.js`. Voor een laadpaal is dat sinds 04-09-2026 alleen nog
"klaar om" (`timesFor` in dat bestand); `_days` in coach.py negeert de andere
twee voor een laadpaal, ook als ze nog in oude instellingen staan. Alles gaat langs één commando,
`domotiapp_coach/device/schedule`, dat precies dat ene apparaat aanraakt en de
nieuwe lijst zelf uitrekent.

**Voorkeuren gaat over hoeveel de coach zelf mag, de voorrang, de nacht en het
overzicht.** De meldingen staan sinds 06-09-2026 onder Meldingen, en de
apparaten op hun eigen kaart.

Het schuifje is geen apart begrip: het is de `enabled` die elk schema al had.
Staat hij uit, dan slaat `_days` in `coach.py` het schema over en vervalt in
`planner.py` de hele klaar-tijdtak.

## Het bolletje op de tabbladen

**Groen is vrijgegeven, of aan het draaien** (v0.100.0). Tot dan betekende het
alleen "vrijgegeven". De eigenaar op 26-09-2026, met een schermafdruk: "bij
aanstuurbare apparaten in het overzicht draait de vaatwasser maar het bolletje
is niet groen." Thuis was hij met de hand gestart en de vrijgave stond uit.
Alleen bij apparaten die een vrijgave kennen (`needsRelease`); de schermlezer
hoort " (draait)" of " (vrijgegeven)". Proef in test_rapport.mjs.

**En elk apparaat dat aan staat** (v0.101.0). De eigenaar op 28-09-2026: "bolletje
van de batterij is niet groen. Als die laadt of ontlaadt moet hij groen zijn. Staat
hij echt niks te doen dan moet hij uit zijn." En: "laadpaal moet ook groen worden.
Eigenlijk elk apparaat als die aan staat." Gemeten aan het vermogen, met dezelfde
grens als "Doet nu" op de kaart (`ACTIVE_WATTS`); de schermlezer hoort " (laadt)",
" (ontlaadt)", " (verwarmt)" of " (aan)". De vrijgave blijft ook groen. Proeven in
test_rapport.mjs.

**Een tab is het anker van zijn onzichtbare woord** (v0.102.2). In elke tab van
de rij apparaten staat een woord voor de schermlezer (`.sr`, absoluut
geplaatst). Zonder `position: relative` op `.steer-tab` hing dat woord aan de
pagina en schoof het niet mee met de rij: met meer apparaten dan er naast elkaar
passen werd de hele pagina zo breed als de rij, en schoof het paneel op een
telefoon zijwaarts. Gemeten op 30-09-2026 met twaalf tabs: op 390 px breed een
pagina van 1.227 px, met het anker 375; op 320 en 280 px net zo (305 en 265).
Proef in test_rapport.mjs.

## Twee kolommen op een telefoon (v0.206.0)

Tot v0.206.0 stonden de aanstuurbare apparaten op het overzicht in één rij die
opzij scrolde (`.steer-tabs`). Een bewoner met vijf apparaten zag op zijn telefoon
(390 px) op 06-11-2026 er ruim één, met een half woord aan de rand, en niet
welke er nog meer waren: "Bij mobiele weergave wordt dit lijstje
horizontaal te lang. Idealiter maak je van apparaten 2 kolommen, en dan meerdere
rijen."

- **Smal scherm** (tot 560 px, dezelfde grens als de rest van het overzicht): een
  raster van twee kolommen, zoveel rijen als nodig.
- **Breed scherm**: de rij breekt af in plaats van opzij te scrollen, zodat daar
  ook nooit een apparaat buiten beeld valt.
- **Een lange naam** krijgt een beletselteken in de knop (`.tab-name`), met de
  hele naam als `title`. De volgorde blijft die van `orderDevices`.

Gemeten in Chrome met vijf knoppen met namen van vijf tot achttien tekens: op 390,
320 en 280 px staan ze in drie rijen van twee, binnen de kaart, en is de pagina zo
breed als het scherm. Op 390 px krijgt de naam van achttien tekens het
beletselteken, op 280 px alles vanaf elf tekens. Op 1200 px staan ze naast elkaar zoals
voorheen. Proef in test_rapport.mjs.

## Volgen zonder beheerder te zijn (v0.108.1)

Home Assistant laat een gebruiker zonder beheerdersrechten zich niet abonneren op de
events van een integratie. In de klantwoning stond het log sinds 08-10-2026 23 keer
vol met "Refusing to allow ... to subscribe to event domotiapp_coach_settings_updated",
en het overzicht van een bewoner haalde de stand van de coach één keer op en werkte
daarna nooit meer bij. Het paneel volgt de coach nu via een eigen commando,
`domotiapp_coach/subscribe` (`async_subscribe` in websocket.py, `volgCoach` in
data-source.js), voor besluiten, meldingen en instellingen. Het geeft door wat zo
iemand al mag opvragen, en van de instellingen net als `settings/get` alleen zijn
eigen persoon. Proef 139 in test_coach.py en een proef in test_rapport.mjs, die ook
nagaat dat er buiten `state-feed.js` en `data-source.js` geen `subscribeEvents` meer
staat.

## Licht en donker (v0.113.0)

De eigenaar op 11-10-2026, bij de lichte kaarten van DomotiApp Lovelace: "alles moet ook goed
licht zijn. Ook de coach." Het paneel volgt nu Home Assistant zelf: staat dat licht
(`hass.themes.darkMode` false), dan is het paneel licht (`setLight` in theme.js, vanuit `set hass`
in domotiapp-coach-panel.js).

- **Twee sets in theme.js.** `tokens` is het donkere thema zoals het was, `lightTokens` zet alleen
  wat in het licht anders moet. Elk element zet de tokens op zijn eigen `:host`, dus een eigenschap
  op het paneel alleen bereikt ze niet; elk element krijgt daarom het attribuut `light`
  (`followTheme` in `DacElement`), ook een element dat later bijkomt, en `:host([light])` zet de
  lichte set.
- **Tinten over de achtergrond** zijn `rgba(var(--dac-veil), a)`: wit in het donker, zwart in het
  licht. Net zo `--dac-ink-rgb`, `--dac-bg-rgb` en `--dac-raise-rgb` voor de verlopen onder de kop
  en de balk onderaan, `--dac-popover` voor uitklaplijsten, `--dac-knob` voor de schuifjes en
  `--dac-shadow-deep` voor zware schaduwen. `color-scheme` volgt mee (`--dac-scheme`), zodat de
  browser een uitklaplijst of een datumveld in hetzelfde thema tekent.
- **De stroomkleuren blijven**: het zijn vlakken met een eigen icoon en naam, en op wit houden ze
  hun volgorde. De statuskleuren en de blauwe tekst gaan in het licht donkerder, want ze zijn ook
  tekst: gemeten in de preview (`?licht=1`) over alle zeven schermen was het laagste contrast eerst
  3,05 (blauwe tekst op een blauw labeltje bij Meldingen) en 3,1 (oranje waarschuwing bij
  Apparaten). Daarna is het laagste 4,08 (datzelfde labeltje), en de lichtste grijze tekst 4,33.
- Het rapport en de pdf zijn papier en houden hun eigen kleuren.

Proef "licht en donker" in test_rapport.mjs leest elk scherm en valt om zodra er weer een kleur van
alleen het donkere thema in staat (wit over donker, `#12120f`, `color-scheme: dark`). In de preview
op de pc staat `?licht=1` (preview.html staat niet in git).

## Hoofdletters op de kaart (v0.119.2)

Elke waarde in de regels van een apparaatkaart begint met een hoofdletter. De
eigenaar op 14-10-2026, bij de batterijkaart met "ontlaadt", "ongeveer 89%,
gemeten in de accu" en "de batterij zelf, met zijn eigen meter; de coach kijkt
mee": "even alles met een hoofdletter beginnen." Dat gebeurt op één plek, waar
de kaart de regel neerzet (`metHoofdletter` in format.js, in `views/overview.js`),
en niet in de teksten zelf: dezelfde woorden staan elders midden in een zin. Een
getal of een teken vooraan ("58 %", "€ 4,26") blijft zoals het is.

Sinds v0.119.3 ook in de pop-up van een bel in de energiestroom (`openDetail_` in
`components/energy-flow.js`), want daar staan dezelfde regels. De eigenaar op
15-10-2026, bij de pop-up van de batterij met "laadt" en "ongeveer 93%, gemeten in
de accu": "hier ook hoofdletters toepassen."

## De vooruitblik (v0.133.0)

De eigenaar op 19-10-2026, bij voorbeelden van andere apps (een dynamisch-contract-app, een
energie-app met een prijsgrafiek en de bèta van een optimizer): "Wat helemaal vet zou zijn is als
er nog een overall predictive modus komt op je hoofd dashboard", en "Dan zie je in één oogopslag
wat er toekomstig gaat gebeuren, en krijg je een visuele bevestiging of je ingestelde
prioriteiten ook kloppen."

Een kaart op het overzicht, direct onder de coach (`vooruit` in `OVERVIEW_CARDS`). Wie de
volgorde al eens veranderde krijgt hem ook daar, na zijn voorganger, en niet achteraan:
`reconcile` in layout.js zet een nieuwe kaart sindsdien op zijn plek.

- **De gegevens** komen van de coach: `domotiapp_coach/forecast` (websocket.py) roept
  `vooruitblik` in coach.py aan. De prijzen, de zonverwachting per uur (`_zon_kwh`) en het
  huisverbruik per uur (`_huis_kwh`, de mediaan van de afgelopen week) waar de coach zelf mee
  plant, en per apparaat het plan dat hij al had: de blokken van de laadpaal (`plan_ahead`), het
  hele uurplan van de batterij (`uren` in het geheugen, de toestand neemt er maar 48 van), de
  blokken die de boiler koos (`blokken` op `Decision`, uit `plan_boiler`), de start en de duur
  van een programma, en van een airco alleen wat hij nu doet. Van nu tot het eind van de bekende
  prijzen, minstens twaalf uur, hooguit tot morgen 24:00. Plus de volgorde van de voorrang bij
  zon en bij planningen.
- **De kaart** (`vooruitblik.js`, element `dac-vooruitblik`): bovenaan de prijs per uur in de
  kleuren van Voorkeuren, daaronder de vermogens. De apparaten staan gestapeld in de volgorde
  van de voorrang, ontladen van de batterij onder de lijn, de zon als geel vlak, het huis als
  stippellijn en de accustand als lijn op zijn eigen schaal (0 tot 100%). Een programma waarvan
  het verbruik niet bekend is krijgt een streepje en geen hoogte. Vegen gaat vooruit, tikken op
  een uur zet het in het vlak erboven: de prijs en per laag wat er gebeurt ("Thuisbatterij:
  Handelen, 2,5 kW eruit, naar 55%"). Met de keuzeknoppen zet je lagen aan en uit; dat onthoudt
  het scherm (`dac-vooruitblik` in localStorage), want het is een voorkeur van wie kijkt.
  Onderaan de voorrang in woorden. Tussen de kop en de keuzeknoppen 12 px, zoals bij de energiestroom
  (v0.191.0, `#vooruitblik` in overview.js). De eigenaar op 02-11-2026: "nu staat het bijna tegen elkaar".
- **Haalt op** bij het openen, bij een besluit van de coach hooguit eens per minuut, en anders
  eens per vijf minuten (`haalVooruit_` in overview.js). Een coach van voor v0.133.0 kent het
  commando niet: dan blijft de kaart weg.

**Wat gaat hij doen** bestond voor de laadpaal en de batterij. Sinds v0.133.0 ook voor de boiler
en een apparaat met een programma: dezelfde pop-up met de prijsgrafiek, groen waar hij draait,
en de vakken en de uren eronder (`apparaatVooruit` en `paintAnder_` in plan-ahead-sheet.js). De
prijzen zijn die van de coach (`coachRijen` in data-source.js); de duur van een programma
staat sinds deze uitgave in de toestand (`program_minutes`). De eigenaar op 18-10-2026: "Zou bij
zowel batterij, als ev laden, als boiler, etc op dezelfde manier weergegeven mogen worden." Een
airco had geen plan en dus geen knop (tot v0.303.0, hieronder).

Proef 174 in test_coach.py, de boiler in test_planner.py, en in test_rapport.mjs "de
vooruitblik" en "Wat gaat hij doen: de boiler en een programma".

### Bij elk apparaat dat de coach stuurt, ook zonder plan (v0.303.0)

Een bewoner van een klantwoning op 29-12-2026: "Bij de boiler wil ik ook graag de button 'wat gaat hij doen', zoals je
bij de auto en laadpaal hebt. Eigenlijk elk stuurbaar apparaat zou deze button mogen hebben." Om 17:05 lag er voor de
klaar-tijd van 18:00 geen uur onder zijn grens, dus `blokken` was leeg, terwijl `blokken_later` zes blokken van de
nacht had voor 06:45. De vooruitblik toonde ze; de knop keek alleen naar `blokken`.

- **De boiler** tekent ook `blokken_later`, groen, met de klaar-tijd erbij ("verwarmt voor morgen 06:45, 1,9 kWh"),
  op volgorde naast de blokken van nu (`apparaatVooruit`). Met een gascontract staat de grens als lijn in de
  prijsgrafiek, ook als elke prijs erboven of eronder ligt (`prijsBalken(rijen, { grens })` in prijsgrafiek.js), met
  "Je grens € 0,16" in de legenda. De zin van `gasgrens` noemt dan het eerste blok: "Hij verwarmt vannacht om 00:00,
  voor morgen 06:45: dan is stroom goedkoper dan je grens." (`boiler_later_zin` in planner.py, aangeroepen in
  `_one_boiler` met dezelfde `boiler_later` als de vooruitblik).
- **Elk apparaat met een besluit** krijgt de knop, ook zonder plan: de laadpaal zonder auto, een programma dat niet
  vrijgegeven is, een boiler zonder beurt, de airco. Dan toont de pop-up de prijzen van nu tot het eind van de bekende
  prijzen, zonder groen, en eronder in woorden waarom er niets staat (`zonderPlan` en `paintLeeg_` in
  plan-ahead-sheet.js). Zonder dynamisch contract is er geen grafiek, wel de reden.
- **Wat de coach alleen uitleest** (`level` read: een batterij met `readOnly`, een vriezer) heeft geen coachblok en
  dus geen knop (`paintCoach_` in overview.js).

De zon per uur staat er niet in: de pop-up krijgt alleen de prijzen (`coachRijen`), en de zon per uur staat in de
vooruitblik op het overzicht. Proef 93 in test_planner.py, proef 326 in test_coach.py, en in test_rapport.mjs
"de boiler met alleen blokken voor later", "zonder plan" en "bij elk apparaat dat de coach stuurt".

## Prijskleuren naar de bekende prijzen (v0.133.1)

De bewoner van de eerste woning op 19-10-2026, bij de vooruitblik waarin alle staven rood
waren: "elke app kiest ervoor om de kleurstelling van de kolommen aan te passen, relatief gezien
naar de spread op de dag. In de huidige versie is alles oranje omdat de prijs inderdaad hoog is.
Sommige mensen vinden dit misschien fijn!" en "Als je namelijk móet laden (ev) wil je dat op het
goedkoopste moment doen van de dag." En meteen daarna: "Worden de nieuwe prijzen om 14u bekend,
dan past ie zijn kleurstelling aan. Het kán dan zo zijn dat een kolom die om 13.59 nog groen
was, rood wordt, omdat de prijzen morgen veel lager zijn."

Onder Voorkeuren, bij Het overzicht, het vinkje **Prijskleuren naar de bekende prijzen**
(`thresholds.price.relative`, via `display/set`, dus ook voor de bewoner). Aan: het goedkoopste
derde van het verschil tussen de goedkoopste en de duurste bekende prijs is groen, het duurste
derde rood, van het lopende uur af (`prijsGrenzen` in format.js). Een uur dat voorbij is telt
niet mee. De vaste grenzen verdwijnen dan van het scherm. Uit: de vaste grenzen, zoals altijd.

Het geldt overal waar een prijs een kleur heeft: de vooruitblik, de prijsgrafiek achter het
tegeltje, het tegeltje Energieprijs zelf, en de zin van de coach ("Stroom is nu duur",
"Goedkoop moment"). De legenda van de prijsgrafiek noemt dan geen bedragen maar derden. Proef
"prijskleuren naar de bekende prijzen" in test_rapport.mjs.

In Portugal (v0.138.0) krijgen het tegeltje en de prijsgrafiek de lijst van de coach, dezelfde als
de vooruitblik, en is het tegeltje klikbaar zoals bij een dynamisch contract: daar zijn twee of
drie prijzen per dag. De kaart Je meter staat er dan niet. Zie `docs/contract.md`, Portugal op het
overzicht.

## Meldingen in groepen die uitklappen (v0.133.2)

De eigenaar op 19-10-2026: "ik wil wel bij meldingen dat je alles groepeert en alles kan
uitklappen, nu staat alles op een vaste positie onder elkaar en wordt het onoverzichtelijk."

Meldingen bestaat nu uit vier groepen (`details.groep` in views/notifications.js), elk met een
korte stand in de kop, zodat je niet hoeft uit te klappen om te zien hoe het staat
(`paintStanden_`):

| groep | stand in de kop |
|---|---|
| Wie krijgt wat | hoeveel personen |
| Herinneringen | wanneer de meterstanden weer aan de beurt zijn |
| Waarschuwingen | hoeveel van de waarschuwingen aan staan; daarbinnen zware belasting, lekkage, batterij te warm en apparaat staat uit elk apart uit te klappen, met aan of uit |
| Geschiedenis | hoeveel meldingen er vandaag waren, en hoeveel kritiek (`geschiedenisStand`); daarbinnen elke dag apart, met het aantal |

Standaard staat alleen de geschiedenis open, en daarin vandaag (of de eerste dag als er vandaag
niets was, of de dag die je koos). Wat je open- of dichtklapt onthoudt het scherm
(`dac-meldingen-open` in localStorage), want het is een voorkeur van wie kijkt. Een waarschuwing
die in dit huis niet kan (geen batterij, niets dat altijd aan moet) staat er niet, en zijn er
geen, dan ook de groep niet. Proeven "Meldingen: vier groepen die uitklappen" en "het scherm
tekent een kop per dag en een rij per melding" in test_rapport.mjs.

## De accustand boven de 0-lijn (v0.137.0)

De eigenaar op 19-10-2026, bij een schermafdruk van de vooruitblik: "Er is nu een 0-lijn, maar hier
kijkt de soc niet naar." De accustand liep van 0 tot 100% over de hele hoogte van de vermogens, dus
ook onder de lijn, en 20% leek dan ontladen. Nu staat 0% op de 0-lijn en 100% bovenaan (`vooruitSvg`
in vooruitblik.js), en krijgt de ruimte boven de lijn minstens evenveel hoogte als die eronder zodra
er een accustand te tekenen is (`schalen`). De legenda zegt "Accustand: 0% op de lijn, 100%
bovenaan". Proef in test_rapport.mjs.

## De klok van het huis (v0.138.1)

De coach schrijft elke tijd in de tijd van Home Assistant en zonder tijdzone: een prijsrij,
de vooruitblik, een besluit, een melding ("2026-10-19T15:45:00"). De browser leest zo'n tijd als
zijn eigen tijd. Dat ging goed zolang huis en browser in hetzelfde land stonden. Gemeten op
19-10-2026 bij de woning in Portugal, vanaf een pc op Nederlandse tijd: de vooruitblik zei "15:00
tot 16:00", de prijsgrafiek eronder "Nu 16:45 tot 17:00" en "Duurst: vandaag 15:45". De eigenaar:
"bouw inderdaad een reparatie voor een installatie niet in NL."

Sindsdien rekent het paneel "nu" op de klok van het huis: `huisNu()` in format.js, een Date
waarvan dag en uur die van Home Assistant zijn, net als de tijden van de coach. De tijdzone komt
uit `hass.config.time_zone` (`zetHuisZone` in domotiapp-coach-panel.js). Een tijd uit Home
Assistant met een tijdzone erbij, zoals de lijst van een prijssensor (Nord Pool, Frank), gaat door
`huisTijd`/`alsHuis` naar dezelfde klok (`readSchedule` in data-source.js). Zonder tijdzone (de
preview, de proeven) is het de klok van de browser, dus bij een Nederlands huis vanuit Nederland
verandert er niets.

Waar het gebruikt wordt: `priceAt` en het daggemiddelde in data-source.js, `prijsGrenzen`, de
prijsgrafiek ("Nu", wat voorbij is, Morgen), de vooruitblik ("morgen"), Wat gaat hij doen, het
schema, de zin "De coach heeft N minuten niets beslist" (`minutenGeleden`, die met een uur
verschil altijd in beeld stond), de dag bij de batterij (`dagKlok` in battery.js, die de dag in
UTC nam), de tijdlijn in Historie en wat er per kwartier van het net kwam (`herkomst`), de lijsten
onder Meldingen en in de berichtenbox, en de schaal in geld.js.

Wat er niet onder valt: `ptPrijsOp` (tarifas.js) rekent zelf vanuit UTC in de tijd van Lissabon en
krijgt dus het echte moment.

**Historie sinds v0.138.2.** De eigenaar op 19-10-2026: "waarom is er nog iets niet opgelost kan dat
niet of?", en daarna "ja bouw het maar". Historie werkt nu ook op de klok van het huis, en zet om aan
de randen. Een dag, week, maand of jaar begint om middernacht in het huis (`periodStart` met
`huisNu`). Wat het paneel aan Home Assistant vraagt gaat met het echte moment (`vanHuis(...)
.toISOString()` bij de recorder en de kwartieropslag), en wat terugkomt gaat weer naar de klok van
het huis (`alsHuis` op `row.start`). `prijsOp` in geld.js geeft `ptPrijsOp` en zon op en onder het
echte moment. De afrekening (`domotiapp_coach/afrekening`) krijgt gewoon de dag van het huis.

**De wintertijd.** Een Date op de klok van het huis kan het uur dat bij het ingaan van de wintertijd
twee keer komt (02:00 tot 03:00 in Nederland) maar één keer aanwijzen. Zou het paneel altijd omzetten,
dan vielen die twee uren samen en verloor Historie een uur verbruik, ook bij een Nederlands huis vanuit
Nederland. Daarom geeft `alsHuis` het moment zelf terug zolang de klok van de browser op dat moment
hetzelfde aanwijst als die van het huis (v0.138.2). Alleen wie vanuit een andere tijdzone kijkt ziet
op die dag twee uren als één.

**Een nieuwe vergelijking met een tijd van de coach gaat tegen `huisNu()`, niet tegen
`new Date()`.** Proef "de klok van het huis" in test_rapport.mjs rekent het na in Lissabon en
Kiritimati, wat de tijdzone van de machine ook is (en "Historie op de klok van het huis" de
perioden, de vragen aan de recorder en de wintertijd), en kijkt of de bekende plekken geen
`new Date()` meer hebben. In de preview: `?pt=1&tz=Europe/Lisbon`.

## Lange namen in de energiestroom (v0.141.0)

De eigenaar op 19-10-2026: "Anker Solix Solarbank Max AC" liep bij een bol over de rand. Een naam
staat nu op hooguit twee regels van 18 tekens (12 op een smal scherm), op woorden gebroken, en
wat er dan nog overblijft wordt afgekapt met "…" (`naamRegels` in components/energy-flow.js). Boven
de zon groeit de naam omhoog. En het vermogen van de woning staat op één regel, "178 W", zoals bij
de andere bollen.

## Datum en tijd op een iPhone (v0.141.2)

De eigenaar op 21-10-2026, met schermafdrukken van Contract op zijn telefoon: "op telefoon zien de
velden er heel raar uit". De datumvelden ("ingegaan op", "loopt af op", "opnieuw uitrekenen
vanaf") liepen rechts buiten de kaart, een leeg datumveld was hoger dan de rest, en de datum stond
in het midden. iOS geeft een datumveld een eigen minimale breedte en zet de waarde neer met de
flexbox van het veld zelf, en die centreert; Chrome laat daar niets van zien. Nu staat in
`baseCss` (theme.js) voor elk datum- en tijdveld in het paneel `appearance: none`, `min-width: 0`,
`max-width: 100%` en een flexbox die links begint, en `::-webkit-date-and-time-value` zonder marge
en links; de velden onder Contract en Apparaten zijn 44 px hoog, ook leeg. Dezelfde oplossing als
de laadpaalkaart van DomotiApp Lovelace (valkuil 78 daar). Op een iPhone niet nagemeten: er staat
op de Mac geen Simulator. Proef "datum en tijd op een iPhone" in test_rapport.mjs.

Daarbij nagemeten in Chrome op 390, 320 en 280 px, alle tabbladen met elke groep opengeklapt:
niets breder dan het scherm. De pop-up met de schuif en Instellen van een batterij ook; daar viel
"de coach bepaalt" in de prijsvelden af, die zijn nu 190 px. En de ring om vol of leeg laden had
een doorschijnend binnenvlak, waardoor het draaiende verloop door de knop scheen.

## Koppen en blokken per onderwerp (21-10-2026)

De eigenaar op 21-10-2026: "alle menus dan maar eens door lopen, en een beetje herstructureren
met koppen en aparte blokken per onderwerp", en na de eerste ronde, bij Onderverdeelkasten: "Ik
vind de opzet zoals je bij installatie gebruikt wel echt duidelijk", "daar zou over de hele app
meer uniformiteit in mogen komen."

**Eén vorm.** Een kaart (`section.card` met een `h2` en een korte uitleg) per onderwerp, en
daarbinnen per deelonderwerp een omkaderd blok met de kop erin: `.block` en `.block-title` in
`baseCss` (theme.js), hetzelfde vak als een kast of groep bij Installatie (`.circuit`). Elk element
heeft hem, ook de pop-up Instellen. Een kaart met maar één onderwerp houdt zijn velden los. Een
vinkje in een blok heeft geen eigen kader (editorCss): het blok is het kader.

**Elke functie een vinkje.** Wat aan of uit kan is een vinkje met een vette titel en uitleg; een
getal dat erbij hoort staat in hetzelfde blok en verschijnt pas als het vinkje aan staat. De
eigenaar: "Vakantiestand is een optie, maar accu inzetten bij auto is ook een optie. Ene is een
checkbox (bold font), ander is gewoon een regel." Zo nu ook "De accu mag de auto helpen"
(`car_above`) en "De coach zet de ventilator aan" (`fan_above_c`), die tot dan een veld waren met
"leeg is nooit". Het vinkje bewaart niets eigens (`data-vk-aan` in voorkeur-velden.js): aan is een
getal, uit is null, zoals altijd. Aanzetten zet alleen het veld neer; zonder getal blijft het uit,
want de coach verzint geen grens. Net zo de herinnering voor de meterstanden in Meldingen: een
schuif zoals de waarschuwingen, en de datum pas als hij aan staat; uit wist de datum.

- **Voorkeuren**: Hoeveel doet de coach zelf, de twee voorrangen en de nacht los; Weergave met de
  blokken Kleuren, Kaarten (weg zonder fasen) en Historie.
- **Installatie**: Woning (los), Aansluiting (Zekering, Lastbewaker), Onderverdeelkasten, Groepen,
  Energiebronnen (Zonnepanelen, Slimme meter), Fasen, Zonverwachting (Per uur, Per dag),
  Meterstanden (Stroom, Gas, Water), Navigatie (los).
- **Contract**: stroom begint met Leverancier en looptijd (het land, de soort, de leverancier of
  die van Portugal, de datums). Dan bij vast of variabel Prijs, Teruglevering en Vanaf 1 januari
  2027; bij dynamisch Prijssensoren, Belasting en opslag en Teruglevering; in Portugal Prijs per
  tijdvak, Teruglevering en Vaste kosten. Daarna Salderen (in Portugal weg, `#salderen-blok`), Zo
  komt je prijs tot stand, Eerdere stroomcontracten en het opnieuw uitrekenen. Gas: Leverancier en
  looptijd, Prijs, Eerdere gascontracten. Water: Prijs, Eerdere waterprijzen.
- **Apparaten**: per apparaat Apparaat (type, naam, ruimte, energieteller, merk; `brandHtml_` met
  `deel` "kop"), dan Koppeling of Stekker, Bediening, Opdrachten, Programma's, Auto's, De batterij,
  Hoe de coach hem aanstuurt, Opgeleverd opnieuw uitrekenen, De airco en als laatste Sturen.
- **Instellen**: Schema; bij de laadpaal Zonder planning en Auto's; bij de thuisbatterij
  Noodstroom, Handelen, Balanceren, Vakantiestand, De auto en Ventilator; bij een vaatwasser
  Vrijgeven, bij een airco Zo wil je het.
- **Meldingen**: de groepen die uitklappen bleven (v0.133.2); elke waarschuwing staat nu in een
  eigen vak. Elke `.velden[hidden]` is echt weg: bij Lekkage en Thuisbatterij te warm bleven de
  velden staan met de melding uit.

## Eén prijs voor elk uur: wat er dan niet staat (v0.149.0)

De eigenaar op 22-10-2026: "als iemand een vast contract heeft ingesteld moeten er opties verborgen
worden voor opties die niet van toepassing zijn op verschillende apparaten. Zoals de accu met
handelen etc dat is niet van toepassing op een vast contract." Bij één prijs voor elk uur doet niets
iets dat op een goedkoper of duurder uur wacht. `vlakkePrijs(contract)` in geld.js zegt wanneer dat
zo is: een vast of variabel contract in Nederland, of in Portugal het tarief simples zolang
teruglevering niet de marktprijs volgt (zonder tarief rekent Portugal met bi-horário, dus niet
vlak). Zonder contract of bij een dynamisch contract blijft alles staan. Het is de gedachte van
`_vlak` in batterij.py, maar uit het contract in plaats van uit de prijzen.

Wat er dan niet staat:

- Instellen van de thuisbatterij: het blok Handelen (laden uit het net, ontladen naar het net en
  de grenzen erbij), `data-vk-rij="handelen"` in voorkeur-velden.js.
- Instellen van een airco: de keuze Aan op (zon, goedkope uren, beide), `data-vk-rij="run_on"`.
  Er is geen uur onder het daggemiddelde, dus hij draait op zon (`airco_goedkoop` in planner.py).
- Overzicht: de adviezen "Stroom is nu duur" en "Goedkoop moment" (`advise(..., vlak)`); die
  stonden bij een vaste prijs boven of onder de grens anders altijd in beeld. Bij Energieprijs
  geen laag, gemiddeld of hoog en geen kleur, maar "Elk uur dezelfde prijs".
- De vooruitblik: geen laag Prijs, geen as en geen bedrag zolang er niet minstens twee prijzen
  zijn (vooruitblik.js, uit de gegevens zelf; een vast contract levert er geen).
- Voorkeuren: de prijskleuren (`#prijs-kleuren` en "Prijskleuren naar de bekende prijzen").
- Historie, Sessies: "Door te wachten", tenzij er in die periode toch iets door wachten bespaard
  is (een eerdere periode met een dynamisch contract).

Wat verandert maar blijft: Goedkoopst bij de laadpaal heet dan "Slim: eerst zon, dan het net buiten
de avondpiek", want zo werkt de som bij een vaste prijs (de avondpiek is dicht, `piek_dicht`). De
eigenaar koos hernoemen boven verbergen. Bij Voorrang bij planningen blijft de thuisbatterij in de
lijst, met "laadt bij één prijs voor elk uur niet van het net", zodat haar plek bewaard blijft.

Wat er bewust blijft staan: Nu leegladen op de kaart van de batterij (een handmatige knop, keuze van
de eigenaar), de afschrijving (die weegt ook zon opslaan tegen terugleveren), noodstroom,
balanceren, de auto helpen, de schema's, en de prijsgrafiek in "Wat gaat hij doen" (die laat ook
zien wanneer een apparaat laadt).

Wat er stond wordt niet gewist. De coach doet er bij een vlakke prijs niets mee, en na een overstap
naar een dynamisch contract staat het er weer zoals het was. Proef "één prijs voor elk uur" in
test_rapport.mjs.

## Alleen wat van toepassing is (v0.186.0)

De eigenaar op 30-10-2026, bij "Thuisbatterij te warm" in Meldingen, in een klantwoning met een batterij
zonder temperatuursensor: "Zijn er apparaten ingesteld waar het niet van toepassing is moet de instelling
weg natuurlijk. Zo houd je de coach heel overzichtelijk voor iedereen. Snap je. Check dus de hele coach en
maak dat zo dat klanten alleen instellingen zien waar het van toepassing is."

**De regel**: een blok, schuif of veld staat alleen in beeld als de coach er bij deze installatie iets mee
doet. Dat hangt af van het apparaat, de sensor, het land, het contract en de stand van een andere
instelling. Het is de gedachte van v0.149.0 (één prijs voor elk uur), nu over het hele paneel. Elk scherm
vraagt het aan `toepassing.js`, met per vraag één functie die volgt wat de coach zelf doet.

| waar | wat | alleen als |
|---|---|---|
| Instellen, thuisbatterij | Noodstroom, Balanceren, Vakantiestand, De auto | geen batterij met een laadschema (`accuKeuzes`); zie hieronder |
| Instellen, thuisbatterij | Ontladen naar het net en de grens erbij | geen laadschema, en teruglevering levert iets op (`handelenKan`; in Portugal niet met nenhum of een vaste prijs van nul) |
| Instellen, thuisbatterij | Ventilator | een ventilator én een temperatuursensor |
| Instellen, laadpaal | de modus Zon, Zon: beginnen vanaf | zonnepanelen (`heeftZon`); een Zon die al gekozen was blijft te zien |
| Instellen en de kaart, laadpaal | het schema (klaar om) | niet met Zonder accustand, in de goedkope uren (`canHaveDeadline`) |
| Instellen, schema van de laadpaal | Laden tot | een auto van het huis met een accu-inhoud, en de klaar-tijd telt (`kentDoel`) |
| Meldingen | Thuisbatterij te warm | een thuisbatterij met een temperatuursensor (`_temp_nodig` in coach.py) |
| Meldingen | Lekkage of abnormaal verbruik | een gas- of watermeter; het lopende water alleen met de sensor van het verbruik nu |
| Meldingen | Zware belasting, ook de schuif per persoon | de fasen tegen de hoofdzekering, een groep met een zekering, of een plafond (`async_current_load` in monitor.py) |
| Contract | de kaarten gas en water | het vinkje gas of watermeter (ook onder Installatie, Meterstanden); tot dan stond er "Geen gas." |
| Contract | Salderen | Nederland, tot 1 januari 2027 of zolang het contract dagen van daarvoor dekt (`salderenTelt`) |
| Contract | Laadbeurten en programma's opnieuw uitrekenen | een laadpaal of een programma-apparaat, en niet dynamisch in Nederland |
| Voorkeuren | Hoeveel doet de coach zelf? | minstens één apparaat dat de coach stuurt |
| Voorkeuren | Voorrang bij zonoverschot | zonnepanelen en minstens twee regels |
| Voorkeuren | Voorrang bij planningen | minstens twee regels |
| Voorkeuren | Nachtstrategie | een thuisbatterij die de coach stuurt |
| Voorkeuren, Weergave | de kleuren van Zelfbenutting | zonnepanelen |
| Installatie | Zonverwachting | een omvormer onder Energiebronnen; de kaart komt zodra er een ingevuld is |
| Installatie | Terugverdiend ook aan de bewoner tonen | een thuisbatterij |
| Apparaten | Hangt op fase | een huis met drie fasen |

**Wat al aan staat en verborgen raakt, blijft in de opslag.** Het doet dan niets. Er gaat geen instelling
stil om. Komt de voorwaarde terug (een temperatuursensor erbij, een overstap naar dynamisch), dan staat het
er weer zoals het was.

**Wat de coach daarvoor zelf veranderde.** Twee punten, want daar deed een verborgen instelling nog wel iets:

- Een batterij met een laadschema (`BATTERIJ_SCHEMA`, de Growatt) negeert Noodstroom, Balanceren en de
  Vakantiestand, en helpt de auto standaard tot zijn eigen ondergrens. Zie docs/batterij.md.
- Met Zonder accustand, in de goedkope uren telt een schema dat nog aan staat ook niet. Dan beslist de
  modus zonder planning (`_decide` in planner.py). Zie docs/laadpaal.md.

**Wat bewust blijft.** De modus zonder planning bij de paal met het goedkope blok: Zon en Continu gaan daar
voor, en Goedkoopst heet dan "het goedkoopste blok van het etmaal". De lijst blijft zoals hij was. De
vakantieschakelaar van DomotiApp Lovelace bij een Growatt bestaat nog, en staat al sinds v0.150.0 op niet
beschikbaar (`AccuBediening`). Het contract met de kaarten verandert dus niet.

**Meten zonder browser.** De proef "alleen wat van toepassing is" in test_rapport.mjs tekent Voorkeuren,
Meldingen, Installatie en Instellen voor vijf vormen: kaal (geen zon, geen batterij, één fase), een Growatt
zonder temperatuur in Portugal zonder teruglevering met het goedkope blok, een Anker met alles, Nederland
dynamisch met alles, en een paal met het goedkope blok. In node is er geen `getComputedStyle`. De proef telt
een element daarom als weg bij `hidden` of display none, en kijkt in de bron of elk element dat met `hidden`
weg gaat een `[hidden]`-regel heeft. Het waterveld in Meldingen is een `.veld` met `display: grid`, en
kreeg die regel erbij.


## Een venster open: de pagina erachter staat stil (v0.222.0)

De eigenaar op 13-11-2026, met de DomotiTech Bot open op zijn telefoon: "ik kan de achtergrond scrollen als de bot
geopend is, dat moet ook niet". Een `<dialog>` met `showModal` maakt de pagina erachter onbruikbaar, maar niet stil:
op iOS scrolt hij gewoon mee.

Elk venster opent daarom met `openSheet` uit base.js, niet meer met `showModal` zelf. Die zet alles wat de pagina
kan laten scrollen op `overflow: hidden`: de houders die scrollen tussen het venster en het document, ook door de
schaduw van Home Assistant heen, en het document zelf. Gaat het laatste open venster dicht, of verdwijnt het element
met een open venster van de pagina, dan krijgt elke houder zijn eigen waarde terug. In het venster zelf stopt scrollen
aan de rand (`overscroll-behavior: contain` in `sheetCss`). De proef in test_rapport.mjs bouwt zo'n keten na, en
controleert dat er nergens anders nog `showModal` staat.

Dezelfde dag, over de bot: "dat oranje vind ik niet mooi, moet de kleuren zijn van onze huisstijl". Het oranje was
`--warn`, de kleur voor een waarschuwing. De gekozen tab en soort, de hoofdknop, een ticket met een nieuw antwoord en
een bericht van DomotiTech hebben nu het accent, zoals de knoppen in Instellen (`--dac-accent-soft`, de rand in het
blauw van `--dac-accent-hi`). De kaart van DomotiApp Lovelace krijgt hetzelfde, zodat ze gelijk blijven.

## De kop past op elke breedte (v0.226.0)

Tot v0.226.0 had de kop vaste breekpunten. Bij 1200 px pasten de zeven tabbladen van de installateur al niet, en dan
schoven ze. De eigenaar op 15-11-2026: "Ik wil dat alles past".

- **Stappen in plaats van breekpunten** (`STANDEN` in header.js): eerst de knoppen rechts alleen een icoon (`ki`,
  met de naam in `title`), dan het abonnement onder COACH (`ao`), dan de tabbladen alleen een icoon behalve het
  actieve (`ta`), dan alle tabbladen een icoon (`ti`). Daarna komen de tabbladen op een eigen rij (`rijen`), net als
  eerder op een telefoon, en dan minder ruimte (`krap`). Dan het abonnement weg naast COACH (`aw`); het staat ook bij
  Coach Assist en op Contract. Als laatste alleen het logo (`zn`).
- **Gemeten, niet geraden** (`pas_`): een `ResizeObserver` op de kop en de navigatie probeert de standen van ruim
  naar krap en houdt de eerste die past (`kiesStand`). Opnieuw meten gebeurt ook als de letters binnen zijn
  (`document.fonts.ready`), als het abonnement verandert of het actieve tabblad, en als de naam van de knop
  verandert. Past is:
  - geen schuiven in de balk of de navigatie;
  - COACH niet afgeknipt;
  - het logo en de knoppen op één rij.
- **Nagemeten in Chrome** op 320, 390, 768, 1024, 1200, 1280, 1440 en 1920 px. Voor de bewoner en de installateur,
  zonder etiket en met het langste etiket, met en zonder Coach Assist: overal past het, en niets valt over iets
  anders.
  - Vanaf 1440 px staat alles met tekst.
  - Op 768 en 1024 px hebben de tabbladen een icoon en houdt het actieve zijn tekst.
  - Op 320 px staan de tabbladen op een eigen rij, allemaal als icoon, en het etiket valt weg naast COACH.
- **Let op bij meten met headless Chrome**: met `--dump-dom` is het venster minstens 500 px breed, wat je ook vraagt.
  Meet een smalle kop in een blok met een vaste breedte, of met een schermafdruk.

De proef "de kop past op elke breedte" in test_rapport.mjs legt de volgorde en de keuze vast. Het meten zelf kan
alleen in een browser.

**Elk tabblad een eigen icoon, en altijd allemaal hetzelfde (v0.227.0).** De eigenaar op 15-11-2026 op zijn telefoon, met
v0.226.0: "je hebt voor home en history hetzelfde icoontje" (Overzicht en Historie hadden allebei de meter), en
"sommige icoontjes hebben wel tekst, sommige niet" (de stand `ta`, waarin alleen het actieve tabblad tekst had).

- **De iconen:** Overzicht heeft nu tegels, Historie een klok met een pijl terug, en Meldingen een megafoon (de bel
  is van Berichten). In de hele kop staat geen icoon twee keer.
- **De stand `ta` is weg.** Daarvoor in de plaats komt `onder`: elk tabblad een icoon met de naam klein eronder,
  zoals een tabbalk in een app.
- **Zonder tekst ernaast** (`onder`, `ti`) heeft het actieve tabblad geen pil maar de accentkleur en een streep
  eronder. Elk tabblad heeft zijn naam als `title` en `aria-label`.
- **Nagemeten** van 320 tot 1920 px, voor de bewoner en de installateur, met en zonder het langste etiket. Overal past
  het, nergens is het gemengd en geen naam is afgeknipt.
  - De bewoner ziet op 390 px een icoon met de naam eronder.
  - De installateur ziet op 390 px alleen iconen; zijn zeven namen passen daar niet.
  - Op 768 en 1024 px staat er icoon met naam eronder op één rij.
  - Vanaf 1440 px staat alles met tekst ernaast.
- **De proef** houdt vast dat geen icoon twee keer in de kop staat en dat er geen stand `ta` meer is.

## Een woning zonder zonnepanelen (v0.231.0)

In een klantwoning op 15-11-2026 was er geen zon ingevuld: er zijn nog geen panelen, ze komen later. Op het Overzicht
stond Verbruik woning op "—" en "Geen meetwaarde", terwijl het huis 3,44 kW van het net haalde. De opwek en de
zelfbenutting zeiden ook "Geen meetwaarde", en de zin bovenaan zei "terwijl de zon weinig levert". De eigenaar wilde
een keuze als "geen zonnepanelen aanwezig".

- **Zonder omvormer** (`solar` en `solar_extra` leeg) telt de zon als 0 W voor het verbruik van de woning (`sample`
  in data-source.js): afname min teruglevering, min wat de batterij doet. Met een omvormer die niets zegt blijft
  het een streepje, zoals altijd.
- **De keuze bij Installatie**, Zonnepanelen: Ja, Nee of Komen later (`sources.solar_panels`, standaard "ja"). Bij
  Nee en Komen later verdwijnen de velden voor de omvormer, en worden ze leeg gemaakt. Anders leest de coach een
  sensor die er niet hoort te zijn.
- **De opwek en de zelfbenutting** zeggen zonder omvormer waarom er niets staat: "Geen zonnepanelen", "Zonnepanelen
  komen later", of zonder keuze "Nog niet ingesteld" (`zonStand`).
- **De zin bovenaan** bij veel vraag uit het net noemt de zon dan niet.
- **De coach zelf** rekende al met een woning zonder zon, en meldt geen lege zonbron (de sensorwacht kijkt alleen naar
  wat er is ingevuld). Daar verandert niets.

**Het rondje Opwek en Historie (v0.233.0).** In een klantwoning op 16-11-2026, met de keuze "later", stond het rondje Opwek
in de energiestroom nog op "—"; de eigenaar: "ja zet het op een werkbon".
- **De energiestroom:** bij "nee" verdwijnen de bol en de lijn naar Woning, bij "later" staat er "Later" in de bol
  (`setNode_` met een woord). Een streepje staat er alleen nog bij een omvormer die er hoort te zijn maar niets meet.
- **Historie en het rapport** lieten het verbruik zonder opwekteller met opzet weg, want de opwek is dan onbekend.
  Bij "nee" en "later" is die bekend, namelijk nul (`geenPanelen_`). Dan staan Verbruikt, het verbruik bij de
  apparaten en zelfvoorzienend er weer; opgewekt en zelfbenutting blijven weg.


**Historie zonder zonnepanelen, nu echt (v0.236.0).** In dezelfde klantwoning op 17-11-2026, met v0.235.0 en de keuze
"later", stond Verbruikt er in Historie toch niet. Er stonden alleen Van het net, Naar het net en Zelfvoorzienend 0 %, met "Eigen zon
gebruikt" in de legenda. Eronder stond de zin om bij Installatie de teller van de omvormer in te vullen, maar er is geen omvormer.
v0.233.0 rekende het verbruik wel uit, maar de tegels (`paintTotals_`) toonden Verbruikt alleen samen met Opgewekt. De proef
van v0.233.0 las alleen de bron en tekende niets.
- **De tegels:** Verbruikt staat er zodra het verbruik bekend is, los van Opgewekt. Dat geldt ook als je één uur aanwijst.
  Zonder opwekteller staat er dan geen Opgewekt van 0 meer, ook niet zonder keuze.
- **Zelfvoorzienend** blijft zonder opwekteller weg. Zonder zonnepanelen komt alles van het net, en is het altijd 0 %.
- **De legenda** noemt Eigen zon gebruikt alleen met een opwekteller, zoals het rapport (`metZon`).
- **De zin eronder:** bij "later" staat er "Zonnepanelen komen later. Zodra ze er zijn, staan hier ook je opwek en je
  zelfbenutting.", en bij "nee" niets. De vraag om de teller van de omvormer staat er alleen nog als er geen keuze is gemaakt.
- **Het rapport** krijgt in de tabel per tijdvak een kolom Verbruikt.
- **De proef** tekent Historie nu echt, bij "later", "nee", zonder keuze en met een opwekteller.

## Het abonnement onder het logo en COACH (v0.237.0)

De eigenaar op 17-11-2026, met een schermafdruk van zijn eigen woning: "ik wil dat het abbonnement onder het logo komt te
staan en COACH en dan uitgelijnd. Nu staat het raar". In de stand `ao` (zie `STANDEN`) stond het etiket onder COACH,
en dus naast het logo.
- **Nu** is `.brand` in de stand `ao` een raster. Bovenaan staan het logo en COACH naast elkaar, en daaronder staat het etiket
  over de hele breedte, links gelijk met het logo. `.brand-text` krijgt `display: contents`, zodat de opmaak (en
  `pas_`) gelijk blijft.
- **De kolommen zijn `auto 1fr`.** Met `auto auto` maakte het brede etiket de kolom van het logo breder, en dan stond COACH
  ver van het logo af.
- **Nagemeten** in Chrome op 280 tot 1920 px. Het etiket begint op dezelfde x als het logo (16 px op een telefoon, 20 px
  breder), COACH staat 10 px naast het logo, en het etiket valt binnen de kop. Op een telefoon wordt de kop 14 px hoger
  (110 naar 124), want het etiket heeft nu een eigen regel. Op 800 px en breder blijft de kop 64 px. Zonder abonnement
  verandert er niets. In de ruime standen staat het etiket gewoon naast COACH.

## Tikvlakken in Instellen: minstens 44 px (v0.300.0)

In een klantwoning deed Reken uit bij de grens van de boiler "het een paar keer niet" (26-12-2026). In de code zat geen
fout: de uitklapper was een kale regel van 13 px zonder ruimte, een tikvlak van zo'n 16 bij 60 px, en een tik er net
naast doet niets. Nu is het een vlak met een rand, een pijltje zoals de andere uitklappers en minstens 44 px hoog (de
richtlijn voor tikvlakken). Ook de knoppen voor een extra klaar-tijd (`button.meer`) en Overnemen (`button.knop`) gaan
van 36 naar 44 px; het rondje om een tijd te wissen blijft 36 px, met een tikvlak van 44 eromheen (`::before`). Proef in
test_rapport.mjs; in Chrome gemeten 97 bij 44 px, zonder horizontaal schuiven.
