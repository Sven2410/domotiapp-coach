# De feedback van de eerste woning, 22-09-2026 (v0.77.0)

Uit `CLAUDE.md` gehaald op 24-09-2026, zodat dat bestand kort blijft. De eisen
van de eigenaar en de werkafspraken staan daar en gaan boven alles hier.
Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

Vijf punten van de bewoner van de eerste woning, doorgestuurd door de eigenaar,
allemaal gebouwd in v0.77.0.

1. **Zelfvoorzienend in Historie**, "zoals in het native HA Energie
   dashboard": welk deel van het verbruik niet van het net kwam, `1 - bought /
   used` (`totals.selfSufficient` in views/history.js), naast "Zelf gebruikt"
   (welk deel van de opwek zelf gebruikt is), ook per balk en in de tegels van
   het rapport. Van v0.116.0 tot v0.126.5 stond op het scherm alleen
   Zelfvoorzienend; sinds v0.126.5 staat hij er weer, als "Zon zelf gebruikt"
   (zie "Historie overzichtelijk").
2. **De batterijzin loopt tot morgenvroeg en sluit af met een conclusie.**
   "De meeste consumenten hebben een accu om de nacht te overbruggen." `OCHTEND_UUR`
   (zeven uur), `nachtbalans` en `balans_kwh` in batterij.py: zon, huis en wat er
   bruikbaar in de batterij zit tot morgenvroeg, met het rendement erin ("goed
   voor X kWh na het verlies"), en dan "Je houdt naar verwachting X kWh over in
   je accu" of "Je komt naar verwachting X kWh tekort om de nacht te overbruggen;
   hij laadt bij als de stroom goedkoop genoeg is." De kaart maakt de conclusie
   groen of oranje (`balance_kwh` in de stand, `.says-plan.good/.warn` in
   overview.js). Proef 12 in test_batterij.py.
3. **Meerdere omvormers.** "Steeds meer consumenten hebben meerdere omvormers."
   `sources.solar_extra` (vermogens) en `sources.meters.solar_total_extra`
   (kWh-tellers), lijsten naast de eerste; bij Instellingen "Nog een omvormer"
   en "Nog een opwekteller" (`paintExtra_` in views/settings.js). `zonsensoren`
   in coach.py is de ene lijst voor alle vier de lezers (de sensorwacht, met per
   omvormer een eigen naam; de slapende-omvormer-uitzondering; het huisverbruik
   uit de kwartieropslag; `_zon_bijhouden`), en `_zon_w` telt op maar wordt
   onbekend zodra één omvormer zwijgt: een halve meting zou het dak naar beneden
   rekenen. Het archief volgt ze (`_wat_volgen`). In het paneel `solarEntities`
   en `readSolarAll` in data-source.js (op het scherm telt wat er is), de
   tellers in `meters_()` en "Zon 2", "Zon 3" in het rapport. Proef 83 in
   test_coach.py, test_archive.py en test_rapport.mjs.
4. **Gasprijs en eerdere contracten.** "Gascontract 1: van-tot + prijs,
   gascontract 2: van-tot + prijs; dat kun je ook doen bij de stroomprijzen."
   `contract.gas_price` (euro per m³) en `contract.periods` (van, tot, all-in
   stroomprijs, terugleververgoeding, gasprijs; een leeg veld valt terug op het
   huidige contract). `contractAt(contract, dag)` in data-source.js kiest per
   dag het contract van toen; Historie en het rapport rekenen daar per bucket
   mee (`priceAt`, `feedInAt`, `gasAt` in `paintMoney_` en `reportData_`), met
   de tegel "Gas gekocht voor" zodra er een gasprijs is. **Alleen voor
   terugkijken**: wat de coach nu doet rekent met het huidige contract
   (`_tariff` in coach.py is ongewijzigd), en de laadbeurten in `BeurtenStore`
   hebben hun prijzen al bevroren. Formulier bij Installatie onder Contract:
   "Gasprijs" en "Eerdere contracten" (`paintPeriods_`).
5. **Een kort rapport naast het uitgebreide.** "Omdat ie nu zó uitgebreid is
   downloaden consumenten m straks niet meer." Twee knoppen in Historie: "Kort
   rapport" (`#report-short`, `reportData_(true)`: de tegels van energie, geld
   en bespaard, het verloop en per apparaat; geen regels per beurt, geen
   vermogen, geen "Alle cijfers", kop "Beknopt") en "Uitgebreid rapport". Het
   rapport zelf (report.js) is niet veranderd: elk deel stond er al alleen als er
   gegevens voor zijn.

**Morgenvroeg nooit meer over dan er in de accu past** (v0.86.1). De bewoner
van de eerste woning op 23-09-2026, bij "je houdt naar verwachting 15,9 kWh over
in je accu" onder een accu van 14,6 kWh: "hoe kan je ooit 16 kWh in een accu
hebben van 14 kWh?" `balans_kwh` telde alle zon tot morgenvroeg op bij wat erin
zat (10,8 x 0,736 + 12,4 - 4,5). Nu rekent `nachtverloop` in batterij.py het uur
voor uur: overschot gaat erin tot `soc_max` en de rest naar het net, het huis
haalt eruit met het rendement tot de ondergrens, en wat er dan ontbreekt is
tekort (dat komt 's ochtends niet terug met de zon). De zin noemt de zon die
er niet in past. Handelen rekent met dezelfde balans, en handelt daardoor nu
met minder. Proef 31 in test_batterij.py.

**Het plan op de kaart, en "Nu vol laden"** (v0.78.0). De eigenaar op
22-09-2026: "ik kan nu niet zien wat de coach van plan is met de batterij; want
eigenlijk wil je nu dat de batterij handmatig vol wordt geladen." Twee dingen.
`planRegels` in battery.js voegt de uren van het plan (`hours` in de stand)
samen per stand tot regels als "18:00 tot 21:00: nul op de meter, van 80 naar
60%" en "21:00 tot 23:00: laden van het net, van 60 naar 90%, 4,2 kWh tegen
€ 0,130", onder het kopje "Plan" op de kaart. En de knop "Nu vol laden": dezelfde
knop en hetzelfde commando als snelladen bij de paal (`coach/boost`,
`self._boost`); in `_one_batterij` wordt het besluit dan `MAX_LADEN` op het
laadvermogen tot de laadgrens (`vol-laden`), ook in de avondpiek, en zodra hij
vol is gaat de knop vanzelf uit met een regel in de geschiedenis. Proef 84 in
test_coach.py, `planRegels` in test_rapport.mjs.

**De tip bovenaan noemt nooit wat de coach zelf stuurt of plant, en als de
batterij handelt zegt hij "alles uit"** (v0.79.0). De eigenaar op 22-09-2026,
bij een kaart die "gebruik je overschot, zet de vaatwasser of de Anker aan"
zei terwijl de batterij 2,3 kW aan het net verkocht: "je mag nooit de batterij
adviseren om aan te zetten, dat doet de coach zelf. Ook met een laadpaal die
stuurbaar is. Adviseer alleen apparaten die de coach niet aanstuurt."
`apparatenZin` in devices.js laat de thuisbatterij, elke paal die de coach kan
sturen (`canSteer`) en elk programma-apparaat weg; wat overblijft zit op een
meetstekker. En `advise` in overview.js krijgt de gestuurde batterij mee
(`batterijNu_`): handelt hij, dan is het advies in de woorden van de bewoner
van de eerste woning ("je hebt toegestaan om te handelen met je batterij; de
spread is groot genoeg en je batterij is vol genoeg om de nacht door te komen;
de komende uren ontlaadt hij op X W; je kunt nog Y kWh ontladen en alsnog de
nacht doorkomen", met `balance_kwh`), plus "gebruik nu zo min mogelijk stroom:
stel de wasmachine uit tot de prijs weer zakt", want "in dit geval had ie alle
apparaten juist uit moeten schakelen". Het huis gaat voor ("nul op de meter
heeft prioriteit, het overschot verhandelen"). En wat de batterij afgeeft telt
niet als overschot voor de tip (`echtOverschot`). Proeven in test_rapport.mjs.
De bewoner wees er ook op dat het handelen vanaf 01-01-2027 verandert doordat
bij teruglevering de btw vervalt; dat zit al in `NETTING_ENDS` en in de
terugleverprijs uit de kale marktprijs.

**Het plan van de batterij in een pop-up** (v0.85.0). De eigenaar op
23-09-2026: "ik wil het plan van de accu net als de laadpaal hebben, zo'n
pop-up; nu is de kaart best groot en onoverzichtelijk." De knop "Wat gaat hij
doen" staat nu ook op de batterijkaart zodra er uren in het plan staan, en
opent dezelfde pop-up als bij de paal (`plan-ahead-sheet.js`, tak
`paintAccu_`): bovenaan Accu nu, Morgenvroeg (`balance_kwh`), Van het net en
(sinds v0.102.3) onder welke prijs bijkopen loont; daaronder per uur de tijd, de prijs, de
accustand aan het eind van het uur en wat hij doet, met laden van het net in
groen (`batterijVooruit` in battery.js). Van de kaart zijn "Een kWh erin is
straks waard" en het plan per stand af; van de nachtzin blijft daar alleen
de conclusie (`nachtConclusie`), de hele zin staat onderaan de pop-up.
Proeven in test_rapport.mjs.

**De prijs per uur als staafjes in die pop-up** (v0.86.0), bij de paal en bij
de batterij. De bewoner van de eerste woning op 23-09-2026, over evcc: "met
groene balkjes laat hij precies zien welke (goedkope) uren hij gaat laden, en
wat de gemiddelde prijs wordt; zo heb je als gebruiker een visuele check." De
eigenaar: "ook voor de batterij." `prijsgrafiek.js`: `prijsBalken` rekent (een
staafje per blok, een negatieve prijs onder de nullijn, een tijd onder elk
derde hele uur), `prijsSvg` en `prijsLabels` tekenen, en `paintPrijs_` in
`plan-ahead-sheet.js` zet het boven de uren. Groen is bij de paal `charging`,
bij de batterij `grid_kwh`; het gemiddelde is gewogen naar de kWh **van het
net** (bij de paal `kwh - solar_kwh`), dus een laaduur op zon trekt het niet
omlaag. Bij een vast contract geen grafiek. Proeven in test_rapport.mjs.

**Kwartierprijzen in de pop-up** (v0.88.1). De eigenaar op 23-09-2026: "hij moet
kwartierprijzen laten zien als dat is ingesteld, geen uurprijzen." Het rekenen
kon het al: de planner en de batterij werken per prijsblok, en met de uurprijs
op alle vier de kwartieren komt er precies hetzelfde uit als per uur (proef 62
in test_planner.py); met echte kwartierprijzen pakt hij de goedkoopste
kwartieren. Nu ook het scherm: de grafiek tekent een staafje per blok en heet
dan "Prijs per kwartier" (`stap` in `prijsBalken`), en de lijst eronder houdt
een regel per uur (`perUur` in prijsgrafiek.js, `paalPerUur` in
plan-ahead-sheet.js, en in `batterijVooruit`), met "in 2 van de 4 kwartieren"
als hij maar een deel laadt. **De Zonneplan-integratie in Home Assistant geeft
alleen uurprijzen** (de `forecast` van `sensor.zonneplan_current_electricity_tariff`
is een rij per uur); evcc haalt zijn kwartieren zelf. Nord Pool met kwartieren
wordt als kwartieren gelezen (test_coach.py, na de prijslijstproeven).

**Vakantiestand, handelen met wat de nacht overhoudt, en iets anders dat
stuurt** (v0.80.0, allemaal 22-09-2026).

- **Vakantiestand** (`battery.holiday`, `holiday_max_percent`, standaard 50):
  de bewoner van de eerste woning, "met name in de zomer met veel opwek en
  minimaal verbruik moet de accu regelmatig leeggetrokken worden; slecht voor
  de accucellen als ze te lang op 100% blijven staan." `_vakantie` in coach.py
  verlaagt `Batterij.soc_max` voor de som en de regelaar; de laadgrens van de
  batterij zelf blijft met rust, en de wekelijkse volle beurt vervalt zolang
  de stand aanstaat. Boven de grens gaat er geen zon in, wat erboven zit gaat
  naar het huis of, met handelen, naar het net. Proef 85 in test_coach.py.
- **Handelen alleen met wat er boven de nacht uitkomt** (`balans_kwh` in
  `plan_batterij`): de eigenaar, "nul op de meter heeft prioriteit, het
  overschot verhandelen met hoge tarieven." De som zelf verkocht alles zodra
  terugkopen 's nachts goedkoper was. Proef 11 in test_batterij.py.
- **Iets anders stuurt de batterij** (`VREEMD_RONDEN`, `VREEMD_PAUZE` in
  coach.py): staat de bedrijfsmodus twee ronden op iets anders dan de coach
  zette, dan laat hij los zónder zelf nog iets te schrijven (een 0 W zou de
  ander overschrijven), zegt het één keer op de telefoon, en probeert het na
  een uur opnieuw; de kaart zegt `foreign`. In de eerste woning nam evcc op
  22-09-2026 om 18:17 de Anker over terwijl de coach op voorstellen stond;
  de coach zei toen keurig "zou op nul staan, maar de coach stuurt nu niet",
  en evcc verkocht van 81% naar 19% op 2,5 tot 3,5 kW tot 21:15. Proef 86.
- **Uit een artikel over het einde van het salderen** dat de eigenaar op
  22-09-2026 doorstuurde: `dynamic.feed_in_bonus`, wat de leverancier bovenop
  de marktprijs betaalt per teruggeleverde kWh (het artikel noemt Zonneplan,
  Frank Energie en ANWB 2 cent, Tibber niets, Next Energy 2,19 cent eraf; mag
  negatief), in `_prices`, `_async_terugrekenen` en `tariff()`; bij een vast
  contract de zin dat de vergoeding zonder salderen ongeveer een kwart cent
  is; en de tip "De stroomprijs is negatief" (573 uur in 2025 volgens dat
  artikel): terugleveren kost dan geld, zet aan wat toch moet draaien. Proef
  87 in test_coach.py, de tip in test_rapport.mjs. Niet overgenomen: de btw op
  teruglevering na 2027, want of die er voor een particulier bij komt staat
  niet vast, en de coach rekent niet met wat niet vaststaat.

**Water, de lekmelding, nu leegladen, en de accu die geen kans is** (v0.81.0,
de laatste punten van de eerste woning op 22-09-2026).

- **Water** naast gas: `sources.meters.water_enabled`, `water` (de teller in
  m³, bij de eerste woning de HomeWizard Watermeter) en `water_flow` (L/min,
  optioneel, voor de lekmelding); `contract.water_price` en `water_price` in
  de eerdere contracten (`contractAt` geeft `water`); bij Instellingen onder
  Meterstanden, bij Installatie onder Contract. In Historie een eigen kaart
  (`paintVolume_`, dezelfde tekening als gas), de tegel "Water gekocht voor",
  en in het rapport de kolom en de tegels. "Water toevoegen, incl prijs, dan
  is je nutsrapport compleet."
- **Lekkage of abnormaal verbruik** (`notifications.usage_alert`,
  `_async_verbruikswacht` in coach.py, het blok bij Meldingen). Twee tekenen:
  water dat langer dan `water_flow_minutes` (twee uur) onafgebroken loopt
  volgens de debietsensor, één melding per keer; en een dag die meer dan
  `factor` (drie) keer de mediaan van de dagen ervoor vroeg, na `min_days`
  gemeten dagen, één melding per dag. Voor gas zijn dat sinds v0.157.0 alleen
  de laatste zeven dagen (`GAS_VERGELIJK_DAGEN`): in een klantwoning kwam op
  25-10-2026 een kritieke melding over 4,1 m³ tegen "normaal 0,72", omdat de
  helft van de dertig dagen nog zomer was. Water heeft geen seizoen en houdt
  alles wat er bewaard is. Proef 199. Het dagverbruik komt uit de tellers
  zelf: de coach bewaart per meter de stand waarmee de dag begon
  (`usage_start`) en schrijft bij de eerste ronde van een nieuwe dag het
  verschil weg (`usage_days`, hooguit dertig dagen per meter). Lijsten, want
  `_prune` laat lijsten met rust. Proef 89 in test_coach.py.
- **Nu leegladen tot X%** (`coach/drain`, `async_drain`, `_drain`, regel
  `leeg-laden`): naast "Nu vol laden" een knop met een veld voor de accustand;
  de batterij levert dan aan het net op zijn ontlaadvermogen tot die stand,
  nooit onder zijn eigen ondergrens, niet zolang de paal laadt, en daarna
  weer het plan. "Nu maximaal ontladen tot 50%, daarna terug naar normale
  modus." Onthouden over een herstart (`drain_to` in `sessions`). Proef 88.
  **Het veld (v0.106.4).** De eigenaar op 05-10-2026, op een iPhone in deze
  woning: "Kan die 50% niet aanpassen. Ik kan er 30 van maken, maar verandert
  hem weer naar 50." Twee fouten: een ander getal ging nooit naar de coach
  zolang hij al leegliep, en het veld keek naar `document.activeElement`,
  dat binnen de shadow root het paneel zelf is (in de preview nagemeten:
  `DOMOTIAPP-COACH-PANEL`) en nooit het veld, dus elke ververs overschreef
  wat er getypt werd. Nu `syncLeegVeld_` (focus in de eigen shadow root, of
  ingetypt en nog niet doorgegeven) en `zetLeegTot_` op de change van het
  veld: loopt hij al leeg, dan gaat het nieuwe getal meteen naar de coach.
  Proef "leegladen: wat de bewoner in het veld zet" in test_rapport.mjs.
- **Wat de accu afgeeft is nooit een kans**, wie hem ook stuurt: `advise`
  trekt de gemeten afgifte van elke thuisbatterij (`r.devices`) van de
  teruglevering af. Om 23:01 zei de kaart "gebruik je overschot, 1,73 kW"
  terwijl de accu die 1,73 kW afgaf. En het label van de zwaarst belaste fase
  krijgt geen dubbele haakjes meer bij een groep.
- **Historie opent op vandaag** (`period_` in history.js). De eigenaar om
  23:12: "niet logisch, want vaak wil je even kijken wat er vandaag is
  gedaan; dag is het eerste bolletje van de rij, terwijl standaard de tweede
  geselecteerd wordt." Een rij die op de tweede knop opent leest als een
  fout. Proef in test_rapport.mjs leest het uit de bron van de constructor.

**Gemeten in de eerste woning op 22-09-2026 's avonds, vier sturingen naast
elkaar** (uit de toestanden-logger): de coach in een rustig huis 4
opdrachten per uur en 93% van de P1-metingen binnen 50 W, zo goed als
Omnibattery; bij een last die elke 10 tot 60 s aan en uit gaat 144
opdrachten per uur, 15% binnen 50 W en 0,69 kWh van het net in drie kwartier,
terwijl de Anker in eigen verbruik dezelfde last met 89% binnen 50 W en 0,13
kWh in anderhalf uur opving. Een lus via Home Assistant (meter per 5 s,
batterij na 5 s, bevestiging tot 15 s) verliest van de lus in de batterij
zelf. Voorstel aan de eigenaar, nog niet gebouwd: laat een batterij met een
eigen meter nul op de meter zelf doen (eigen verbruik) en laat de coach alleen
de uitzonderingen schakelen. evcc verkocht die avond 6,2 kWh van 81% naar 19%
zonder aan de nacht te denken.

## In geld (v0.101.0)

De eigenaar op 28-09-2026: "ik wil op het historie overzicht duidelijk hebben wat
ik heb bespaard die dag, totaal uitgegeven en totaal bespaard. Maak een mooi
overzicht, want de klant wil natuurlijk ook zijn investering weten, wanneer hij
het heeft terugverdiend." En: "stel alles goed op elkaar af." Dat laatste deel is
er in v0.101.1 weer uit, zie onderaan.

**In geld** (kaart onder de grafiek, en dezelfde tegels in het rapport): drie
getallen (sinds v0.116.0 twee, zie "Historie overzichtelijk"), uitgegeven (stroom van het net, gas en water, min wat teruglevering
opbracht; onder nul heet het verdiend), bespaard, en wat het zonder zon, batterij
en coach gekost had; een balk met die verdeling; en twee kolommen. De som staat
in `geld.js` (`balans`), zodat Historie en het rapport (`reportData_`) hem delen:
bespaard is het verbruik tegen de prijs van het net min wat de stroom werkelijk
kostte, plus wat de coach won door te wachten, in drie delen die samen precies
het geheel zijn: de coach (de beurten onder Bespaard), de thuisbatterij (haar
kasboek, `battery_state.earned_days`, `accuVerdiend`) en de zon (de rest).

**Salderen rekent in het paneel nu zoals in de coach** (`salderen`, `prijsOp` in
geld.js tegenover `_salderen`, `_tariff` en `_prices` in coach.py): tot 1 januari
2027 is een teruggeleverde kWh de inkoopprijs waard min de terugleverkosten (bij
dynamisch ook min de opslag). Tot v0.101.0 rekende Historie met de
terugleververgoeding; bij de eigenaar gaf dat 1,9 cent per kWh waar de coach 18,9 rekende.

**Geen terugverdientijd (v0.101.1).** In v0.101.0 stond onder In geld een kaart
Terugverdiend: per investering een balk en een datum, met de aankoopprijs van de
thuisbatterij bij Apparaten (sinds v0.73.0 op haar kaart) en de prijs van de
zonnepanelen en de coach op Installatie onder Investeringen. De eigenaar op
29-09-2026: "haal het invullen van de kosten van de panelen weg en de batterij.
Dat is niet verdedigbaar voor mij als ik een terugverdientijd heb opgegeven bij
klanten en die wordt niet gehaald." Alles is eruit: de velden, de kaart, de
tabel in het rapport en de regels "Terugverdiend" op de kaart van de batterij.
Wat blijft is wat gemeten is, zonder belofte: In geld, en "Opgeleverd" op de
kaart van de batterij (`earned` in de stand van de coach, `opgeleverdTekst` in
battery.js). Een oude `investments` valt bij het laden weg (`_prune` in
storage.py), een oude `purchase_price` bij de volgende opslag (`REMOVE_EXTRA`).
Proef "geen datum, geen investeringen" in test_rapport.mjs houdt de woorden uit de bron.
Sinds v0.148.0 staat er op de kaart van de thuisbatterij weer Terugverdiend: wat er al
terug is, zonder datum, en voor de bewoner alleen met een vinkje bij Installatie. Historie
en het rapport blijven zonder; zie `docs/batterij.md`, onderaan.

**De thuisbatterij in Historie (v0.101.2).** Bij de eigenaar op 29-09-2026 om 10:00 stond er
onder In geld "Door je zon € -0,56" naast "Door je thuisbatterij € 0,60". Alle
zeven bedragen op het scherm zijn nagerekend en kwamen precies terug: net 2,506
kWh (€ 0,6057), gas € 0,0971, uitgegeven € 0,6998, bespaard € 0,0388, zonder
€ 0,7386. Twee fouten. Verbruik was opwek plus inkoop min teruglevering, dus de
nacht op de batterij (0,77, 0,57, 0,56, 0,57 en 0,15 kWh per uur, om 04:00 op
5%) zat er niet in: 2,65 kWh verbruikt waar het huis er 5,26 gebruikte. En de
zon was de rest (bespaard min het kasboek), dus kreeg hij het hele kasboek als
min. De eigenaar: "repareer alles."

Nu haalt `fetchBattery` (statistics.js) per batterij wat ze netto opnam: de twee
tellers van een kWh-meter, anders het gemiddelde van de vermogenssensor met een
teken, anders van de losse sensoren voor laden en ontladen; per uur, over een
jaar per dag met van vandaag alleen de verstreken uren. `huisMetAccu`
(views/history.js) maakt daar per vak verbruik van (eigen zon plus inkoop min
wat de batterij opnam), en van het net naar het huis (de batterij laadt eerst
uit de zon, zoals het energiedashboard het verdeelt). Verbruikt, zelfvoorzienend
en de balken rekenen daarmee; de legenda zegt "Eigen zon en batterij".

In geld rekent de zon nu zelf uit (`balans` in geld.js): de eigen zon tegen de
inkoopprijs, teruglevering tegen wat die opbracht, min wat de zon die de
batterij in ging minder waard was dan zelf gebruikt; het kasboek komt erbij in
plaats van eraf. Dat laatste telt de coach per stap naast het kasboek
(`zon_in_accu` in batterij.py, `solar_stored_days` en `solar_stored_from` in
`battery_state`). Voor de uren van voor die telling schat Historie het uit het
vak zelf: wat de batterij opnam, hooguit de eigen zon (`zonInAccu`). Met de uren
van 29-09 tot 10:00: verbruikt 4,37 wordt 6,85 kWh, zelfvoorzienend 22,8 wordt
50,7%, "Door je zon" € -0,28 wordt € 0,24, bespaard € 0,25 wordt € 0,77.

**Laden is inkopen (v0.107.0).** Door je thuisbatterij is sindsdien wat ze
opleverde: pas als ze ontlaadt, min wat die stroom kostte (`realized_days`). Wat
er in de periode aan stroom in de batterij bij kwam is wel uitgegeven, staat onder
Uitgegeven als "Waarvan nog in je batterij" (of "En uit je batterij, eerder
betaald" als er meer uit ging dan in), en gaat van zonder af; de balk begint met
wat je uitgaf aan wat je gebruikte, zodat hij op zonder uitkomt. Zie
`docs/batterij.md` onder Het kasboek. Dezelfde uitgave: de twee kolommen onder In
geld waren minstens 240 px breed en liepen op 280 px 14 px over de kaart
(`minmax(min(240px, 100%), 1fr)`).

Wat blijft: het kasboek telt alleen sinds de coach de batterij stuurt. Een
batterij die hij niet stuurt telt in het verbruik wel mee, maar wat ze bespaarde
niet. En "Zonder" in geld en verbruikt maal de prijs kunnen een paar cent
verschillen: het kasboek rekent met de metingen van de coach, het verbruik met
de uurgemiddelden van Home Assistant (op 29-09 2,48 tegen 2,61 kWh ontladen).

**Batterij geladen en ontladen (v0.126.0).** De eigenaar op 16-10-2026: "bij
historie zie ik nu niet de thuisbatterij van zoveel geladen en zoveel
ontladen kan dat er ook nog in?" Twee tegels onder Energie, na Naar het net en
voor Zelfvoorzienend, en dezelfde twee vakjes in het rapport; bij het
aanwijzen van een balk die van dat uur of die dag. Ze staan er alleen als de
batterij in de periode samen minstens 0,05 kWh deed (`accuTegels_`), en tellen
nergens bij op: wat erin ging kwam van de zon of van het net.

De bron is dezelfde als die van het verbruik (`fetchBattery`), die nu per uur
ook `erin` en `eruit` apart geeft, zodat geladen min ontladen precies is wat
Verbruikt eraf haalt. Tellers en losse sensoren voor laden en ontladen meten
dat apart. Eén vermogenssensor met een teken geeft per uur alleen netto, en
wordt daarom ook over een jaar per uur gevraagd: per dag valt middag laden en
avond ontladen tegen elkaar weg. Laden en ontladen binnen één uur ziet die nog
steeds niet.

**De eigen tellers van de batterij voor de vermogenssensoren (v0.126.1).** In
v0.126.0 rekende Historie bij de eigenaar met de twee vermogenssensoren van de
batterij, en het energiedashboard van Home Assistant met haar eigen tellers.
Dat gaf andere getallen: op 14-10-2026 13,4 kWh geladen en 5,7 ontladen tegen
12,5 en 5,9 op het dashboard, op 15-10 12,4 en 14,6 tegen 11,2 en 13,2. Over
434 uur vanaf 28-09 telde het vermogen 181,1 erin en 150,6 eruit, de tellers
165,1 en 149,3. Dat is geen netkant tegen accukant: dan zou het vermogen bij
ontladen minder tellen, en op dagen als 12-10 telde het meer (8,0 tegen 6,8).
Het gemiddelde van een vermogenssensor valt hier te hoog uit, de teller is de
batterij die zelf optelt. De eigenaar, voor de keuze gezet: "bouw maar wat jij
aanraadt".

Sindsdien is de volgorde in `fetchBattery`: een kWh-meter op de batterij
(`energy_in`, `energy_out`), dan de eigen tellers van de batterij (`accu_in`,
`accu_out`), dan de vermogenssensoren. Een bron zonder statistiek over de
periode, of een paar tellers waarvan er maar één statistiek heeft, slaat hij
over. Het geldt voor de tegels én voor Verbruikt, Zelfvoorzienend en In geld,
want die rekenen met hetzelfde netto. Bij de eigenaar, met dezelfde meters als
het dashboard en opgeteld over de dag: Verbruikt op 14-10 34,09 kWh werd 35,19,
op 15-10 24,32 werd 24,07, en het energiedashboard zei 35,19 en 24,07. De
kWh-meter gaat voor, omdat de tellers van de batterij het verlies in de
omvormer niet zien; in de eerste woning telden ze 102,6% rendement tegen 73,6%
op de kWh-meter (`docs/batterij.md`). In de sommen van de coach (het rendement)
blijven ze daarom alleen voor de kaart.

**De batterij in de grafiek (v0.126.2).** De eigenaar op 16-10-2026, bij de
tegels van v0.126.1 met de juiste getallen: "ik zie geen geschiedenis van de
batterij?" Uit drie voorstellen (in de grafiek, een eigen kaart met de
accustand, of allebei) koos hij de grafiek, zoals het energiedashboard. De
batterij heeft één kleur, `--dac-device-1`, dezelfde als in de energiestroom
en bij ontladen in de tijdlijn (sinds v0.126.3 groenblauw, zie hieronder); boven de lijn is wat eruit kwam,
onder de lijn wat erin ging. Boven: eigen zon gebruikt, batterij, van het net;
onder: batterij, naar het net. De legenda zegt "Batterij", de zin boven de
grafiek "onder de lijn wat naar de batterij of het net ging", en wie een balk
aanwijst ziet de getallen in de tegels. Tot nu toe zat wat de batterij afgaf in
het oranje ("Eigen zon en batterij") en stond laden nergens.

De stapeling staat in `stapel` (views/history.js), en het rapport tekent
dezelfde (`schrijfGrafiek` in report.js); die tekende tot nu toe nog zon plus
inkoop zonder de batterij. Uit de batterij is hooguit wat het huis niet van het
net kreeg, zodat de balk precies Verbruikt blijft; sinds v0.144.0 alleen het
zondeel ervan (`herkomst`, zie onderaan), dus stroom die 's nachts van het net de
batterij in ging en later eruit staat als van het net, ook over vakken heen. De kleuren zijn nagemeten met het
script van de dataviz-richtlijn, op #161613 en op wit, alle paren: slechtste
paar het bestaande van het net tegen naar het net (ΔE 8,2 voor kleurenblinden),
batterij tegen naar het net ΔE 19,4. In het rapport haalde dat bestaande paar in
de printkleuren (#0f7fbb tegen #a30fae) maar ΔE 5,0.

**Geen roze voor de batterij (v0.126.3).** De eigenaar op 16-10-2026: "ja fix ook
voor kleurenblinden en ik wil geen roze hebben voor de batterij dat moet een
andere kleur zijn." Een nieuwe kleur naast de vijf andere stroomkleuren is
gezocht met hetzelfde script (OKLCH, licht 0,48 tot 0,67, alle paren, op
#12120f en op wit, zonder rood, groen en amber van de status): wat slaagt is
bruin, olijf of grijsblauw met chroma 0,10, want de levendige plekken zijn bezet.
Daarom zijn de twee bolletjes omgedraaid: `--dac-device-1` (de batterij, die
altijd in het eerste bolletje staat) is nu het groenblauw #039580 en
`--dac-device-2` het roze. Dezelfde zes kleuren dus, met dezelfde marges als
voorheen: in de energiestroom slechtste paar ΔE 8,0 voor kleurenblinden, in de
grafiek van Historie (zon, batterij, van en naar het net) 8,2, normaal 15,2.
In de tijdlijn had nul op de meter het tweede bolletje; dat werd roze, dus nul
staat nu in de kleur van de batterij op 45%, ontladen in de volle kleur.

Het rapport tekent sindsdien met de kleuren van het scherm (#dc7300, #039580,
#129be4, #bc10c8): op wit alle paren ΔE 8,2 of meer voor kleurenblinden en 15,2
normaal, alle vier boven 3:1. Met de oude printkleuren had ook het net tegen de
batterij gefaald (normaal ΔE 12,8). "Coach" in de kop houdt #0f7fbb, want dat is
tekst (`KLEUR.merk` in report.js).

## De tijdlijn (v0.115.0)

De eigenaar op 11-10-2026: "Ik wil kunnen zien wat de coach en de aanstuurbare
apparaten hebben gedaan ... de geschiedenis kort en krachtig", en over de vorm:
"een tijdlijn inderdaad en als je op de tijdlijn klikt een korte tekst. Het moet
visueel sterk zijn. Niet teveel tekst, alles heel overzichtelijk." Twee weken
terug is genoeg. Op 12-10-2026 nog eens: "zoals de verloop van wat hij heeft
gedaan".

**Waar hij staat.** Een kaart onder de energiegrafiek in Historie, alleen bij
Dag: een week aan balken leest niemand meer in één oogopslag. Een baan per
apparaat dat de coach stuurt (laadpaal, thuisbatterij, vaatwasser, wasmachine,
droger, boiler; `balkSoort` in tijdlijn.js), de uren eronder, een streep op nu,
en de meldingen en verslagen van die dag als stippen erboven (kritiek rood).
Een tik op een stuk of een stip zet een korte tekst eronder: wanneer, wat,
hoeveel, en waarom. Wie de coach niets laat sturen ziet de kaart niet. Sinds
v0.152.0 krijgt een apparaat alleen een baan als minstens één besluit die dag echt
uitgevoerd is (`applied` niet false): een wasmachine of droger die hij alleen
uitleest, en een batterij in de schaduw, staan er niet meer in. De eigenaar op
23-10-2026: "wordt helemaal niet aangestuurd door de coach". De meldingen erover
blijven als stippen.

**Inzoomen** (v0.154.0). De eigenaar op 23-10-2026, op een telefoon: de stippen "staan te
dicht op elkaar kan je het niet scrollable maken met in en uitzoomenn en scrollen". De banen
en de uren staan op een doek dat `--zoom` keer zo breed is als de kaart en opzij scrolt; de
namen blijven staan (`position: sticky`). Zoomen met + en − (1, 2, 4, 8, 12×, `zoomStap`),
met twee vingers knijpen, of op een trackpad (een wiel met ctrl). Het moment tussen de
vingers blijft op zijn plek (`zoomTijdlijn_` in history.js). Tijdens het knijpen schuift
alleen `--zoom`; daarna tekent hij opnieuw, met een tijd om de 6, 3, 2 of 1 uur (`urenStap`)
en een lijntje elk uur vanaf 3×. Opnieuw tekenen houdt de scrollplek vast. Op 390 px breed
is 12× twee uur op het scherm, en liggen meldingen van vijf minuten uit elkaar los.

**Wat er gebeurde komt uit Meldingen.** Elk besluit staat daar al op het moment
dat het veranderde (`_async_noteer` in coach.py), en daar bouwt `tijdlijn` de
stukken uit: een stand loopt tot het volgende besluit dat iets anders zegt, de
stand van gisteravond loopt door in de ochtend, en vandaag houdt op bij nu. De
tekst alleen is te los om op te bouwen, dus staan bij een besluit sinds v0.115.0
ook het apparaat, de regel, de stand en of er geladen wordt (`extra` in
`MeldingenStore.async_add`). Een regel van daarvoor wordt herkend aan de naam
vooraan, zodat de weken van voor de update er meteen staan. Proef 151 in
test_coach.py houdt bij dat elke plek die een besluit noteert het apparaat
meegeeft.

**De kleur is een meting.** Oranje is eigen stroom, blauw het net, net als in de
grafiek erboven. De eerste opzet (tak `historie-tijdlijn`, 11-10-2026) kleurde
een laadbeurt naar de regel van de coach, en dat loog: bij de eigenaar stond
12:08 tot 13:47 als "vooral op zon" (82% van de tijd een zonregel), terwijl de
meter per kwartier 3,7 van de 6,6 kWh van het net zag. Nu komt de kleur van een
stuk waar stroom door liep (laden, een programma, een boiler met stroom erop)
uit de kwartieren van de eigen opslag (`history/quarters`): per kwartier wat
het apparaat trok en wat er van het net kwam, tot wat het apparaat trok. Dat is
dezelfde som als de coach per ronde maakt (`_geld_bij`: het huis krijgt eerst de
zon). Meer dan de helft van het net is blauw. Met een thuisbatterij is wat niet
van het net kwam zon of batterij, want de meter ziet het verschil niet, en zo
heet het dan ook ("Eigen zon en batterij", zoals in de grafiek). Een gesplitste
meter en een meter met een teken, in beide richtingen: `netReeks`.

Nagerekend op de beurt van de eigenaar van 11-10-2026: de kwartieren zeggen
15,57 kWh, waarvan 12,23 van het net; het eigen kasboek van de coach zei
15,53 kWh met 13,19 van het net. Bij de vaatwasser op 10, 11 en 12-10: 10%, 65%
en 60% van het net tegen 3%, 60% en 56% in het kasboek. Binnen een kwartier
middelen afname en zon uit, dus de tekst zegt "ongeveer", op vijf procent.

Aan zonder dat er iets liep (een auto die niet wakker werd, een vol vat) is geen
zon en geen net: een gestippelde rand, "er liep niets". Zonder kwartieren valt
de kleur terug op de regel en zegt de tekst "vooral op zon".

**De reden bij een klik is de reden die het langst gold.** Wekken en nog even
doorladen op de laagste stand (`+wake`, `+hold`) zijn bijzaken; anders stond
"hij biedt even 16 A aan om hem wakker te maken" bij elke laadbeurt als de
reden. Een stuk korter dan drie minuten tussen twee stukken van dezelfde stand
gaat erin op (`samenvoegen`).

**Niet in het echt gezien:** de kaart met de eigen gegevens van een installatie;
de preview draait op een verzonnen dag (`?licht=1` en `?phone=390` gemeten, 280
px zonder overloop). Met de gegevens van de eigenaar van 10 tot 12-10 is de som
in node nagerekend, niet op het scherm.

## Historie overzichtelijk (v0.116.0)

De eigenaar op 13-10-2026, bij een batterij op € 0,00 bespaard waarvan de uitleg
in een alinea van zes zinnen stond: "ik wil alles zo duidelijk mogelijk hebben en
zo kort mogelijk", en daarna: "kijk ook waar verbeterpunten liggen het moet
overzichtelijk zijn. Het moet niet zo zijn dat het gigantisch veel wordt alle
datat dat mensen het niet meer snappen." En: "periode onderwerp en verloop moet
een drop down worden wat je kiest". Hij koos alle vier de voorstellen:

- **Bovenaan.** De inleiding is één zin. Onderwerp, Periode en Verloop in het
  rapport zijn uitklaplijsten in plaats van rijen knoppen. Een verloop dat bij de
  periode niet kan is uitgegrijsd, en een eerdere keuze valt terug op wat bij de
  periode past (`korrel_id`). De regel "ongeveer 768 regels over 8 apparaten" is
  weg. Kort en uitgebreid rapport zitten achter één knop Rapport.
- **Energie.** Vier tegels en één percentage: Zelfvoorzienend. "Zelf gebruikt"
  leek er te veel op en staat alleen nog in het rapport. "Hele periode" boven de
  tegels is weg.
- **In geld.** Twee getallen: "Zonder zon, batterij en coach" was Uitgegeven plus
  Bespaard, en is weg van het scherm en uit het rapport. De uitleg is per zin één
  ding. Met salderen staat erbij wat zelf gebruiken of opslaan per kWh scheelt:
  de stroomprijs min wat terugleveren opbrengt (`prijsOp`), bij de eigenaar
  € 0,05. Dat is het antwoord op de vraag waarom de batterij zo weinig bespaart.
- **Beurten** (heette Bespaard; botste met Bespaard in In geld). Drie tegels:
  Bespaard (met zon en wachten eronder), Betaald, en Geladen of Verbruikt (met zon
  en batterij eronder). Eén zin uitleg (`woorden` in savings.js), en één lijst met
  Wanneer, Apparaat, kWh, Betaald, Bespaard. De tabel per apparaat en de kolommen
  zon, accu, ijkpunt en door zon staan alleen nog in het uitgebreide rapport.

Wat de batterij bij de eigenaar opleverde, nagerekend op 13-10-2026. De kWh komen
uit de kwartieren van de vermogenssensoren van de batterij, de bedragen uit
`realized_days`:

| dag | erin | eruit | opgeleverd |
|---|---|---|---|
| 10-10 | 9,65 kWh | 8,28 kWh | € 0,13 |
| 11-10 | 2,21 kWh | 1,55 kWh | € 0,005 |
| 12-10 | 14,29 kWh | 7,98 kWh | € 0,22 |

Op 11-10 nam de auto de zon (15,6 kWh), en zolang de paal laadde stond de
batterij op alleen zonneladen. Met salderen verdient een batterij pas als er meer
dan 78% terugkomt (€ 0,1890 / € 0,2417 bij dat contract). Over 12 en 13-10 samen
ging er 16,0 kWh in en kwam er 13,0 uit, voor € 0,07.

**v0.116.1, dezelfde avond.** De eigenaar, bij Week: "waarom is de tijdlijn weg die
wil ik wel behouden", "check pijltje bij verloop die komt er buiten" en "leg eens
beurten uit dat snap ik niet".

- **De tijdlijn staat ook bij Week**: zeven dagen naast elkaar, de dag langs de as
  en een lijntje per dag (`TIJDLIJN_PERIODES` in history.js, `meerDagen` in
  tijdlijn.js). De tekst bij een klik noemt dan de dag: "za 10 22:30 tot zo 11
  01:40". Bij Maand en Jaar staat er "De tijdlijn staat bij Dag en Week."; zonder
  die regel leek hij weg.
- **Het pijltje van een uitklaplijst** stond naast de lijst, omdat het omhulsel zo
  breed werd als het opschrift erboven. Nu is het zo breed als de lijst.
- **Beurten** begint met wat een beurt is: "Een beurt is één keer dat de coach een
  apparaat liet draaien, zoals de auto laden of de vaatwasser."

**v0.126.4: Beurten heet Sessies.** De eigenaar op 16-10-2026: "we hebben nu in de
geschiedenis Energie en Beurten maar maak daar Energie en Sessies van." De keuzelijst
Onderwerp, de kop van de kaart en de zinnen eronder zeggen nu sessie ("Een sessie is één
keer dat de coach een apparaat liet draaien"). De waarde in de keuzelijst blijft
`bespaard`, de opslag `BeurtenStore`, en het hoofdstuk in het rapport heet nog Bespaard.
Elders blijft beurt staan waar het over één apparaat gaat: de laadbeurt op de kaart van de
laadpaal en het aantal beurten achter een gemeten programma.

**v0.126.5: Zon zelf gebruikt is terug.** De eigenaar op 16-10-2026: "ik wil zelf
verbruikte zonne-energie wel terug hebben weer." Het percentage dat tot v0.116.0 "Zelf
gebruikt" heette staat weer als tegel voor Zelfvoorzienend, ook bij aanwijzen per vak,
zoals het energiedashboard die twee naast elkaar zet: `(opgewekt - naar het net) /
opgewekt`, dus wat de batterij in ging telt als zelf gebruikt. "Zon" staat erin omdat
"Zelf gebruikt" naast Zelfvoorzienend op hetzelfde leek; het rapport heet nu net zo.
Thuis op 14-10: 21,1 kWh opgewekt, 0,23 naar het net, dus 99%.

## Per apparaat (v0.121.0)

De eigenaar op 15-10-2026: "ik wil ook het energieverbruik per apparaat kunnen zien in
historie zoals het HA energy dashboard snap je? En dat per dag per jaar etc moet op die
pagina's er bij komen."

Onder de grafiek van Energie staat bij elke periode de kaart **Per apparaat**, zoals
"Afzonderlijke apparaten" in het energiedashboard van Home Assistant (`paintApparaten_`
in views/history.js):

- **Gestapelde balken** over dezelfde vakken als de grafiek erboven: bij Dag per uur, bij
  Week en Maand per dag, bij Jaar per maand. Elk apparaat houdt zijn kleur op de volgorde
  van Apparaten en niet op grootte (`--dac-app-1` tot en met 6 in theme.js, de reeks van
  de dataviz-richtlijn zonder rood en groen, die zijn van de status). Vanaf het zevende
  apparaat is het grijs: "Overige apparaten" (`apparaatReeksen`).
- **Een lijst** eronder, van groot naar klein: per apparaat zijn kWh en zijn deel van wat
  het huis verbruikte, en onderaan "Rest van het huis", wat de apparaten samen niet
  verklaren. Aanwijzen of tikken zet de lijst en de kop op dat ene uur, die dag of die
  maand, zoals bij gas (`paintAppLijst_`).
- De thuisbatterij staat er niet in: die verbruikt niet, die schuift op.
- Het deel en de rest staan er alleen als het huisverbruik bekend is (met een
  opwekteller) en de apparaten samen niet meer dan 2% boven het huis uitkomen; dezelfde
  regel als in het rapport. Anders staat er waarom.
- Een apparaat zonder energieteller wordt geschat uit zijn vermogen en krijgt een ≈.

**De schatting zelf is rechtgezet.** `fetchDevices` in statistics.js nam het gemiddelde
vermogen van een heel vak maal 24 uur, of maal 730 voor een maand. Een dag die nog liep
telde daardoor alsof hij om was, en het rapport zag apparaten die samen meer
verbruikten dan het huis. Nu komt het gemiddelde per uur (over een jaar per dag, en van
vandaag alleen de uren die voorbij zijn), net als bij de batterij, en legt `perVak` het
in de vakken van de grafiek. Het rapport rekent daarmee ook per vak met de prijs van dat
vak (`deviceRows_`).

Proeven: vier "per apparaat" in test_rapport.mjs.

## Het jaar begint in een gekozen maand (v0.132.0)

Uit de voorbeelden die de eigenaar op 19-10-2026 stuurde: een andere energie-app laat het jaar
beginnen in de maand waarin het contract ingaat. Onder Voorkeuren, bij Het overzicht, staat nu
**Het jaar in Historie begint in** met de twaalf maanden; standaard januari. Het slaat meteen op
via `display/set` (`year_start_month`, in `settings.history`), dus ook de bewoner kan het kiezen.

`periodStart` in statistics.js krijgt de maand mee: het jaar van nu begon dit jaar of vorig jaar,
afhankelijk van of die maand al geweest is. Elke periode in Historie gaat via `periodeStart_`
(views/history.js), zodat de grafiek, In geld, de tijdlijn en het rapport hetzelfde jaar nemen.
Een jaar dat niet in januari begint heet "juli 2026 tot juni 2027". Proef 173 in test_coach.py
(het opslaan) en "Historie: het jaar begint in de gekozen maand" in test_rapport.mjs.

## Jaar vanaf, in Historie zelf (v0.137.0)

De eigenaar op 19-10-2026: "In historie kan ik nu verloop energie kiezen en dan periode jaar maar
ik kan niet van 1 sept tot 1 sept bijvoorbeeld kiezen? En dat is wel handig als je je jaar contract
periode wilt vergelijken." Die instelling bestond (v0.132.0), maar alleen onder Voorkeuren. Bij
Periode Jaar staat er nu in Historie zelf een keuze **Jaar vanaf**, met de maand van het contract
erbij ("september (je contract)", `jaarMaandContract`). Het is dezelfde instelling
(`year_start_month` via `display/set`): kiezen slaat meteen op en tekent de periode opnieuw
(`jaarVanaf_` in views/history.js). Een jaar begint op de eerste van de maand; een afrekenperiode van
15 september tot 14 september valt daar dus net naast. Proef "de schaal met en zonder thuisbatterij,
het jaar vanaf een maand, en de accustand boven de 0-lijn" in test_rapport.mjs.

## Zelfvoorzienend: waar de stroom in de batterij vandaan kwam (v0.144.0)

De eigenaar op 22-10-2026, bij een schermafdruk van Historie in een klantwoning (een dag tot 08:45,
verbruikt 1,4 kWh, van het net 10,3, batterij geladen 9,1 tussen 03 en 05 van het net, ontladen 174 Wh,
geen zon): "Als mijn accu is geladen met netstroom, kan dat nooit resultaat hebben in mijn
zelfvoorzienendheid. Zelfvoorzienend kan alleen maar door gebruikte stroom afkomstig van de zon die ik
direct verbruik, óf eerst in de accu is opgeslagen." Er stond 12 %, en Opgewekt 4 Wh.

De oorzaak: `huisMetAccu` haalde netladen alleen binnen één vak van het verbruik af, en alles wat de
batterij afgaf telde als niet van het net. Een nacht laden en een ochtend ontladen zijn twee vakken.
En Opgewekt was eigen zon plus teruglevering, dus teruglevering uit de batterij (of 4 Wh meterruis)
werd opwek.

Nu houdt `herkomst` (views/history.js) uur voor uur bij wat er in de batterij zit en hoeveel daarvan
zon is, over de periode plus een aanloop van twee dagen (`laadHerkomst_`, `AANLOOP_MS`), dus ook over
de grens van een dag, een week of een maand. Per uur:

- wat terugging is eerst zon, tot er geen zon meer is; de rest kwam uit de batterij en is geen opwek;
- de overige zon gaat eerst de batterij in, de rest naar het huis; wat de batterij verder opnam kwam
  van het net (sinds v0.144.1, zoals het energiedashboard van Home Assistant en Historie voor v0.144.0;
  in v0.144.0 ging de zon eerst naar het huis, en dan steeg zelfvoorzienend in een klantwoning op
  20-10-2026 van 43,1 naar 46,4 %, omdat een uur waarin de batterij op zon laadde en het huis wat net
  nam het net de batterij in schoof);
- wat eruit kwam heeft de verhouding zon en net van wat erin zat; wat eruit kwam zonder dat er iets
  bekend in zat telt als net (liever een procent te weinig dan netstroom als eigen zon).

Het verlies in de batterij valt naar verhouding weg zodra de inhoud boven de opgegeven capaciteit
zou komen (de som van alle batterijen, alleen als ze allemaal een capaciteit hebben). Een uur waarin
elke batterij op de laagste accustand van die dagen stond (op een procent na, en dat laagste hooguit
25 %, `LEEG_HOOGSTENS`) begint opnieuw: daarna zit er alleen in wat er opnieuw in ging. De accustand
komt uit de statistiek van Home Assistant (`fetchSoc` in statistics.js, het laagste per uur).
Meerdere batterijen zijn één voorraad.

Per vak telt `herkomstPerVak_` de uren op, en `huisMetAccu` maakt er met `herk` van: eigen is de zon
die meteen het huis in ging plus het zondeel van wat de batterij aan het huis gaf. Dat geldt voor de
totalen, het aanwijzen van een vak, de grafiek (`accuEigen` in `stapel`: het netdeel van het ontladen
staat bij van het net) en het rapport. Opgewekt is met een batterij de opwekmeter, plus wat er
terugging boven zon en batterij samen (`opwek` in `herkomst`): in de klantwoning bestaat de opwekmeter
pas sinds juli 2026, en daarvoor ging er per maand tot 515 kWh terug. Sinds v0.144.2 alleen in uren
waarin de opwekmeter niets meldde (`zonGemeten`): meldde hij wel iets, dan is een verschil ruis tussen
meters die op andere momenten tellen (thuis in oktober 2026 3,1 kWh) en geen opwek. Zon zelf gebruikt (en de kolom
Eigen zon in het rapport) is opwek min de zon die naar het net ging (`zonZelf`). Verbruikt is met een
batterij opwek plus afname min teruglevering min wat de batterij netto opnam, zonder eerst de eigen zon
op nul af te kappen; voorheen telde een uur waarin de batterij terugleverde dat als verbruik (in de
klantwoning op 21-10-2026 12,3 kWh, nu 3,9).

Zonder batterij is er geen herkomst en rekent alles precies zoals voorheen. In geld (`balans` in
geld.js) rekent nog met `own` zoals voorheen.

Zon die eerst de batterij in ging en daarna naar het net (handelen) is geen Zon zelf gebruikt; de
eigenaar op 22-10-2026, uitgebracht in v0.144.1 (`zonAccuNet` in `herkomst`). Het gaat af in het vak
waarin hij terugging; per vak nooit onder nul, over de periode telt de som (`zonZelfSom`).

**Per uur is eigen nooit meer dan voorheen** (proef met vijftig willekeurige dagen). Dat een week, een
maand of een jaar toch hoger kan uitvallen komt doordat de oude som per vak van die periode rekende: een
dag of een maand als één blok, zodat laden en ontladen tegen elkaar wegvielen. In de klantwoning, week
van 19-10-2026: eigen voor 10,5 kWh, maar de dagen zelf opgeteld 38,6, en nu 8,2; 2026 tot 22-10: voor
623, per uur 829, nu 703. En Verbruikt daalt op dagen met handelen. Nameten:
`notities/domotiapp-coach/gereedschap/zelfvoorzienend/meet.mjs` (privé). Proeven "zelfvoorzienend: ..."
in test_rapport.mjs.

## Kosten en Bespaard: twee losse sommen (v0.147.0)

De eigenaar en de bewoner van een klantwoning op 22-10-2026, bij "Verdiend € 0,94" en "Bespaard
€ 8,88, door je zon € 7,54" bij 10,7 kWh opgewekt: "verdienen is een verkeerde benaming. Het is
altijd besparen", "Het zijn twee opzichzelfstaande berekeningen", en "Financieel resultaat zou
evntueel ook gewoon kosten vandaag / de week / deze maand / dit jaar kunnen zijn."

- **Kosten** (`kostenNaam_` in views/history.js): "Kosten vandaag", "Kosten deze week" enzovoort, of
  "Opbrengst ..." als teruglevering meer opbracht. Dezelfde som als voorheen (`uitgegeven` in
  `balans`): stroom, gas en water, min alle teruglevering, ook wat de batterij verkocht. De balk die
  kosten en bespaard optelde tot "zonder" is weg, en `zonder` ook.
- **Bespaard** (`balans` in geld.js), met de namen van de bewoner:
  - *Direct verbruikte zonnestroom*: zon die meteen het huis in ging, maal de inkoopprijs van dat uur
    (`zonEuro` uit `herkomst`; zonder batterij de eigen zon van het vak). Teruglevering telt hier
    niet meer: die zit in de kosten, en wat de batterij verkocht stond ook in haar kasboek.
  - *Opgeslagen zonnestroom, later verbruikt*: de inkoopprijs toen hij het huis in ging, min wat
    terugleveren had opgeleverd toen hij erin ging (`accuEuro`). De bewoner: "Dus de besparing bij
    vast is op dat moment nog €0. Besparing bij dynamisch is op dat moment 0,20." Met het verlies in
    de batterij erbij (`rte`) kan dat bij salderen onder nul uitkomen: opslaan kost dan het verlies.
  - *Door de coach*: wachten op een goedkoper moment bij de beurten (wat er op zon ging staat bij de
    zon), plus het handelen met de batterij (`handelEuro`): netstroom die later het huis in ging tegen
    de prijs van toen min de inkoop ("Inkopen op €0,10, en gebruiken op €0,30 levert een besparing op
    van €0,20!"), en verkoop uit de batterij min wat die stroom kostte. De eigenaar: "de acuu goedkoop
    laten inkopen en duur ontladen dat is wel besparen door de coach"; nul op de meter door de batterij
    zelf niet.
  - De afschrijving telt niet mee, alleen in de spread (v0.146.0). De bewoner: "Want je rekent je
    afschrijving van zonnepanelen etc ook niet mee."
- **Zon zelf gebruikt** is sindsdien zon die het huis in ging, meteen of via de batterij
  (`zonHuis + accuZon`), gedeeld door opgewekt; dezelfde twee als bij Bespaard. De bewoner: "Eigenlijk
  zouden die eerste twee exact overeen moeten komen met zelf verbruikt."

`herkomst` houdt daarvoor naast de kWh ook bij wat de inhoud kostte om erin te krijgen (zon tegen de
terugleverprijs van dat uur, net tegen de inkoopprijs), en haalt er `eruit / rte` uit
(`accuRendement` in data-source.js, dezelfde volgorde als `_rendement_bron`). De prijs per uur komt
over de aanloop en de periode (`fetchPrices` met `bereik`, `rekenHerkomst_`). Zonder herkomst valt
`balans` terug op het kasboek en `zonInAccu`.

In de klantwoning, nagerekend tegen de echte statistiek (oud is v0.146.0, dat precies de schermafdruk
gaf): 22-10 Bespaard 9,68 → 1,36 (directe zon 8,15 → 0,16, opgeslagen zon 1,53 → 0,02, coach 0 →
1,18); week vanaf 19-10 35,97 → 2,95; oktober 161,18 → 20,53, waarin opgeslagen zon −1,00 (het
verlies bij salderen). Kosten blijven gelijk. Proef "bespaard: directe zon, opgeslagen zon en de
coach" in test_rapport.mjs.

**v0.147.1**, na de controle van 22-10-2026 op vijf woningen. Opgeslagen zonnestroom kwam thuis op −€ 0,05
(vast met salderen: opslaan kost alleen het verlies) en in een woning met twee tijdvakken en zonder
terugleverprijs op −€ 0,33. De eigenaar: "0 tonen dan", en over die woning: "onbekende teruglevering 0
inderdaad." Dus: `balans` toont opgeslagen zon nooit onder nul, en `herkomst` telt een onbekende
terugleverprijs als nul (zoals `_kosten` in batterij.py), niet meer als de inkoopprijs van dat uur. Een
tekort staat er als "− € 0,05" en een afgerond nul als "€ 0,00" (`geldBedrag` in format.js), en in
Portugal zegt de uitleg "Gerekend met de tijdvakken van je contract." in plaats van een tarief van nu.

**v0.154.0: goedkoop laden is alleen van de coach als hij de batterij stuurt.** In een klantwoning
stond op 23-10-2026 "Door de coach − € 0,02" bij een batterij die de coach niet stuurde (in de
schaduw): een laadtest had in de goedkope uren geladen en weer ontladen, en dat kost alleen het
verlies. `balans` krijgt `handelCoach` (een thuisbatterij met het vinkje "mag sturen"); zonder
staat `handelEuro` in `delen.accuNet`, en Historie toont het als "Goedkoop geladen, later verbruikt",
alleen als er iets was. "Door de coach" staat er alleen bij een apparaat of een batterij die de coach
stuurt. Bespaard blijft hetzelfde getal. De eigenaar: "ja bouw dat maar". Proef "goedkoop laden is
van de coach alleen als hij de batterij stuurt" in test_rapport.mjs.

## Per fase, de datum bij een kwartier, en een bestand voor Excel (v0.180.0)

Een bewoner in een klantwoning onderzocht op 29-10-2026 een thuisbatterij en een kleinere aansluiting,
van 3x50 A naar 3x25 A. Hij liep in Historie tegen drie dingen aan.

**De datum.** Bij de korrel Kwartier in het rapport stond alleen de tijd ("14:15"), ook over een week.
Bij Uur stonden de weekdag en het uur ("di 14:00"), en over een maand zeg je dan niet welke dinsdag.
Sinds deze versie staat de dag erbij zodra de periode langer is dan een dag: "di 27 okt 14:15"
(`metDag` in views/history.js). Binnen een dag blijft het kort.

**Het uur dat twee keer komt.** Een kwartier telt nu op zijn echte moment (`utc` uit `quarters`), en
een uur op het echte begin van dat uur. Tot nu kwamen bij het ingaan van de wintertijd de twee uren van
02:00 in het verloop per uur samen in één regel, met de piek van allebei. Bij een huis in een andere
tijdzone dan de browser gold dat ook voor de kwartieren.

**Per fase.** Of een kleinere aansluiting past, hangt af van L1, L2 en L3 elk apart. Een zekering
beslist op minuten, niet op een uur. De coach kende de fasen al voor de lastbewaker (`sources.phases`),
maar bewaarde ze niet:

- **De opslag.** `_wat_volgen` in archive.py volgt ze per kwartier, net als het net en de zon: de stroom
  als die er is, anders het vermogen en de spanning. Een stroom in A en een spanning in V gaan zoals ze
  zijn de opslag in, want `to_watts` kent die eenheden niet en laat ze staan. De inhaalslag haalt de
  veertien dagen ervoor uit de recorder, zoals bij elke nieuwe sensor.
- **De ampères.** `faseKwartieren` in fasen.js rekent ze uit met `phaseAmps` (data-source.js), dezelfde som
  als `_phase_amps` in monitor.py: de stroom zoals hij is, of het vermogen gedeeld door de spanning van
  dat kwartier, en anders door 230 V. Welke sensoren een fase heeft, bepaalt `faseBronnen` op dezelfde
  manier als `_wat_volgen`.
- **De kaart Per fase** in Historie (alleen met de fasen ingevuld; bij een eenfasige installatie één
  lijn) heeft deze onderdelen:
  - een lijn per fase in ampère: het gemiddelde per kwartier op een dag of week, per uur over een maand,
    per dag over een jaar;
  - een stippellijn op de zekering, met een keuzeveld om een andere te proberen (`zekeringKeuzes`);
  - per fase hoeveel kwartieren gemiddeld boven de zekering zaten, in hoeveel er een piek boven kwam,
    en de hoogste piek met de datum (`overZekering`).

  Het tellen gebeurt altijd per kwartier. Teruglevering belast de zekering ook, dus telt de grootte en
  niet de richting. Een tik op de lijnen geeft de stroom van dat tijdvak.

**Een bestand voor Excel.** De knop CSV naast Rapport geeft de gekozen periode als bestand, zo fijn
als het verloop in het rapport (`csv_` in views/history.js, `csvTabel` in csv.js). Per tijdvak:

- de datum en de tijd op de klok van het huis, en het moment in UTC voor het uur dat twee keer komt;
- per bron het laagste, het gemiddelde en de piek: het net, de zon, elk apparaat (in W) en de fasen
  (in A).

In het Nederlands een puntkomma en een decimale komma, in het Engels een komma en een punt, en altijd een
BOM. Het gaat langs `domotiapp_coach/report/store` met `soort` csv, net als de pdf. Een webweergave in de
app van Home Assistant kan een `blob:` niet downloaden.

Proeven:

- test_archive.py, proef 11: welke sensoren, een stroom die ampère blijft, en een herstart halverwege
  een kwartier.
- test_rapport.mjs, "Historie: de datum bij kwartier en uur, de fasen en het bestand voor Excel": de
  nacht van 25-10-2026 (twintig kwartieren, twee uren van 02:00), de fasen, en een installatie zonder
  fasen.
- test_coach.py, proef 221: `report/store` met een csv.

## Een piek per fase is wat tien seconden aanhield (v0.182.0)

Thuis op 29-10-2026 zei de kaart Per fase bij L1: "Gemiddeld nooit boven 25 A, in één kwartier een piek
erboven. Hoogste piek 41,0 A om 19:00." De eigenaar: "41A om 19:00 uur?" Die 41 A heeft er nooit gelopen. De
slimme meter meldde hem om 19:05:56 één keer, twee seconden lang. In hetzelfde bericht gaf dezelfde fase
282 W op 232 V, en de lastbewaker van de paal bleef op 1 à 2 A. De kwartieropslag zette elke melding meteen in
de piek, hoe kort ook. Bij een kaart die de piek tegen een zekering legt, geeft zo'n meetfout een verkeerd
antwoord op de vraag of een kleinere aansluiting past.

Sindsdien is de piek van een fase de hoogste stroom waar de fase tien seconden onafgebroken op of boven zat
(`FASE_VAST`, `_Meter.vast` en `_venster` in archive.py). Het laagste werkt andersom. Wiskundig is dat het
hoogste van de laagste waarden in elk venster van tien seconden. Bij een trap ligt zo'n venster altijd met
zijn eind op een melding of een kwartiergrens, en daar rekent de meter het uit. Dat werkt voor een meter die
elke seconde een ander getal geeft net zo goed als voor een die elke dertig seconden meldt:

| meter | piek |
|---|---|
| elke seconde 29, 30, 31, 30 A, een minuut lang | 29 A |
| elke dertig seconden 32 A | 32 A |
| één melding van 41 A tussen 1 en 2 A | het gemiddelde, ongeveer 1,6 A |

Een venster dat over een kwartiergrens loopt, telt bij het kwartier waarin de tien seconden vol raken. Een
kwartier waarin niets zo lang aanhield (een paar seconden gedekt), en een stroom die steeds wisselt, krijgen
het gemiddelde als piek en als laagste. De piek komt nooit onder het gemiddelde.

Dit geldt alleen voor de fasen (`_fase_sensoren`). Bij het net, de zon en een apparaat blijft de piek de
hoogste melding, zoals de uitleg bovenaan archive.py het bedoelt. Uit de vijfminutenblokken van de recorder
(de inhaalslag en gaten na een herstart) is de duur niet te zien. Daar is de piek van een fase het hoogste
gemiddelde van vijf minuten (`vlak` in `kwartieren_uit_blokjes`). Een korte zware belasting komt er dan lager
uit dan hij was, maar een losse melding telt niet (de keuze van de eigenaar, 29-10-2026).

Wat er al in de opslag staat, blijft staan: thuis de 41 A van 29-10 19:00, bij de woning die de kaart
aanvroeg de pieken sinds 19-10. Proef 12 in test_archive.py heeft de melding van thuis, een echte minuut op
30 A, de twee meters, tien seconden tegen negen, een kwartiergrens, een herstart halverwege en de recorder.


## Een laadbeurt staat op de dag dat hij laadde (v0.193.0)

In een klantwoning op 03-11-2026 ging de auto om 14:42 aan de kabel, laadde hij van 22:00 tot 00:12 in de goedkope uren,
en zat de kabel 's ochtends nog in. Historie gaf die ochtend "Van de coach € 0,00", terwijl de beurt € 1,87
bespaarde. De eigenaar: "Ik heb hem ingeplugd in de duurdere uren en geladen in de goedkope uren. Dat verschil is
dan toch je besparing."

De beurt stond op de dag van het inpluggen. `moment` in savings.js nam het eind van de beurt, en een beurt met de
kabel er nog in heeft geen eind, dus viel hij terug op het inpluggen. Ging de kabel eruit, dan sprong hij naar de dag
van het uittrekken. Op welke dag een besparing stond hing dus af van wanneer de bewoner de kabel uittrok, en een dag
die hij al bekeken had kon achteraf veranderen.

Nu schrijft de coach bij elke beurt `charged_until`: de laatste minuut waarin er iets in ging (`geld["laatst"]`,
bijgehouden in `_geld_bij`). Daarop valt de beurt in Historie, in In geld en in Sessies, en in het rapport. Een beurt
die nog laadt staat zo op nu, want de coach schrijft hem elke vijf minuten weg. Een beurt die nog niet geladen heeft
staat op het inpluggen, met nul erin. Een beurt van voor v0.193.0 heeft het veld niet en staat op zijn eind, zoals
hij stond.

Het veld overleeft een herstart: `_geld_uit_regel` leest het terug uit de opslag, en het terugrekenen uit de
kwartieropslag (`_async_terugrekenen`) zet het op het laatste kwartier waarin de paal iets trok. Een beurt over
middernacht wordt niet per dag gesplitst; hij telt helemaal op de dag dat hij klaar was met laden.

In Sessies staat bij een dag de klok van het inpluggen. Werd de beurt de dag ervoor ingeplugd, dan staat de datum
erbij, anders leest "14:42" als vanmiddag.

Proeven: 233 in test_coach.py (de beurt tot 00:13, ná het laden en na een herstart om 08:13), en "een beurt staat op
de dag dat hij laadde" in test_rapport.mjs.

## Een sensor die er later bij komt, krijgt zijn eigen inhaalslag (v0.247.0)

Komt er een sensor bij in de coach, dan haalt de kwartieropslag zijn vijfminutenblokken van de laatste veertien dagen
uit de recorder (`_async_inhalen` in archive.py). Lukt dat een dag lang niet, dan houdt hij op (`CATCHUP_GIVE_UP`):
dan zijn die blokken toch al opgeruimd.

Die dag telde vanaf de start van Home Assistant, niet vanaf het moment dat de sensor erbij kwam. `_inhalen_sinds`
werd één keer gezet en nooit meer leeggemaakt. In een klantwoning kwam op 23-11-2026, drie dagen na de laatste
herstart, een stekker in de coach. Dezelfde seconde stond in het systeemlog "de inhaalslag is opgegeven", zonder één
poging, en de geschiedenis van die stekker begon bij nu.

Nu begint de klok opnieuw als er niets meer in te halen stond, en ook de melding dat het nog niet lukte. Komt er een
sensor bij terwijl er nog een inhaalslag loopt, dan telt hij mee met de klok die al liep. Een recorder die een dag
lang niet antwoordt, wordt nog steeds na een dag opgegeven.

Proef 13 in test_archive.py: de start, een stekker 2 dagen en 16 uur later, een recorder die steeds faalt, en daarna
nog een sensor.

## Aanwijzen bij water en gas wijst de goede balk aan (v0.256.0)

De eigenaar op 01-12-2026: "als ik hover over water verbruik dan hovert hij niet goed op wat ik hover met de muis dat
gaat wel goed bij energasverbruik". De kop boven de grafiek noemde wel de goede periode, maar de balk die oplichtte was
een andere. `paintVolume_` tekent geen balk voor een periode zonder verbruik (minder dan 0,4 px hoog), en lichtte de
n-de balk op in plaats van die van de n-de periode. Bij water zijn de meeste uren nul, dus daar lichtte bijna altijd
een balk rechts van de muis op; bij gas in de winter zelden, maar het zat er net zo in. Elke balk draagt nu zijn
periode (`data-index`), en het oplichten zoekt hem daarop. De stroomgrafiek deed dat al goed.

Proef in test_rapport.mjs: voor water en gas, met uren zonder verbruik, licht de muis midden op elke periode precies de
balk van die periode op, en noemt de kop dat uur.


## Water in liters (v0.264.0)

Een bewoner op 02-12-2026, met de grafiek van Home Assistant ernaast: om 06:50 ging er 30 liter door, en Historie zei bij
het aanwijzen "0,0 m³ op 06:00 tot 07:00". Met één decimaal in m³ is alles onder de 50 liter nul. De eigenaar:
"Wellicht water op L zetten ipv m3". Nu staat water overal in Historie en in het rapport in liters, zoals Home Assistant
het toont: "155 L verbruikt", "50 L op 06:00 tot 07:00" (`volume` in views/history.js). Gas blijft in m³, met twee
decimalen onder de 1 m³ ("0,05 m³"), anders is een rustig uur ook nul. De kwartieropslag en de prijs per m³ blijven
zoals ze waren; het is alleen hoe het er staat. Proef "water en gas" in test_rapport.mjs.


## Per apparaat: elk apparaat bij naam, de kosten, en zijn verloop (v0.268.0)

Een bewoner van een klantwoning hield op 13-12-2026 de app van zijn energiemeter naast de coach aan, "omdat ik daar
snel bepaalde pieken in gebruik kan zien, en kosten per apparaat inzichtelijk heb". Met negen apparaten viel alles
vanaf het zevende onder "Overige apparaten", ook in de lijst: "Nu kun je in principe nergens zien wat een betreffend
apparaat heeft verbruikt die dag, tenzij die bij de eerste 6 hoort." Op 12-12 was dat bij hem 30% van het huis,
grotendeels de boiler. Drie dingen erbij, voor elke installatie:

- **Elk apparaat een eigen regel in de lijst.** In de balken blijft het zevende en verder grijs onder "Overige
  apparaten" (zes kleuren is wat de dataviz-reeks onderscheidbaar houdt), maar `apparaatReeksen` houdt die apparaten
  apart bij in `leden`, en de lijst noemt ze bij naam met een grijs vlakje (`alleApparaten`). Aanwijzen in de balken
  zet de lijst op dat vak, ook voor de grijze.
- **De kosten per apparaat, achter de kWh.** Elk vak tegen de inkoopprijs van dat vak, ook voor wat uit de eigen zon of
  de thuisbatterij kwam: dat is wat het apparaat "kost" als je het los ziet. Dezelfde prijs als In geld (`prijsOp`,
  dus een eerder contract, een vast tarief en de tijdvakken van Portugal gaan vanzelf goed) en dezelfde som als de
  kolom Kosten in het rapport (`vakKosten`, `koopPrijs_`; `deviceRows_` gebruikt hem sinds deze uitgave ook, en telt
  een vak onder nul niet meer mee). Een geschat apparaat (≈) krijgt ook kosten. Zonder bekende prijs blijft de kolom weg.
- **Tik op een apparaat voor zijn verloop** (`kiesApparaat_`, `paintVerloop_`). Erboven zijn kWh, zijn kosten en zijn
  piek met het moment. Bij Dag het vermogen per kwartier uit de kwartieropslag: het gemiddelde als lijn, de piek in
  elk kwartier licht erboven, en de hoogste piek als stip met de waarde. Bij Week, Maand en Jaar zijn kWh per vak als
  balken. Een apparaat met alleen een energieteller heeft geen bewaard vermogen; dan ook bij Dag de kWh per uur.
  Aanwijzen in het verloop zegt de waarde van dat kwartier of vak. De lijn staat op het echte moment, zodat een dag
  van 23 of 25 uur klopt. Nog een keer tikken klapt hem dicht; bij een andere periode blijft hetzelfde apparaat open.

Op een scherm smaller dan 360 px valt het deel (%) uit de lijst, anders blijft er van de naam niets over.

Wat de app van de energiemeter nog meer heeft, de tussenmeters in de meterkast, staat er niet in; in de coach kan zo'n
meter als groep (`docs/groepen.md`) of als apparaat Overig.

Proeven in test_rapport.mjs: negen apparaten allemaal bij naam, met kosten ook voor een geschat apparaat; de kosten
in de lijst gelijk aan het rapport, vast en dynamisch; en tikken voor het verloop, op een dag en over een week.

## Gedetailleerd: een dag per vijf minuten, en Historie indelen (v0.273.0)

Een bewoner van een klantwoning op 14-12-2026, met de app van zijn energiemeter naast Historie. Over gas per uur:
"Dit vertelt me namelijk heel duidelijk wat mijn ketel aan het doen is. Het verbruik per uur zegt me helemaal niks."
Over het net: "nu is het één staaf", en over de as van de hele dag en de schaal in watt: "Dan kun je verbruik beter op
waarde schatten. Piek t.o.v. normaal bijvoorbeeld." De eigenaar die dag: "Je zou gebruikers de keuze kunnen laten maken,
tussen gedetailleerde weergave en weergave per uur", en "die dikke staven [moeten] te wisselen [zijn] met
gedetailleerd": Energie, Per apparaat, Gas en Water.

**Weergave bij Dag: Per uur of Gedetailleerd.** Eén keuze voor heel Historie, onthouden op dit scherm
(`dac-history-detail`, `weergave` in detail.js); standaard per uur. Week, Maand en Jaar blijven zoals ze waren.
Gedetailleerd tekent elke grafiek over de hele dag, van 00:00 tot 24:00, ook vandaag (met een stippel bij nu), op het
echte moment, zodat een dag van 23 of 25 uur klopt (`detailDag_`, `tekenDetail`):

- **Energie:** het net in watt, afname boven de lijn en teruglevering eronder, het gemiddelde als vlak met de piek
  licht erboven, de zon als lijn, en een stippellijn op het gewone verbruik van die dag (de mediaan van de afname). De
  tegels erboven blijven de dag; aanwijzen zet het tijdstip en de waarden erboven. Een meter met een teken, met het
  vinkje omdraaien, of twee losse meters, en na een nieuwe meter de andere vorm als de gekozen niets heeft, zoals
  `netReeks` (`netPunten`). Zonder vermogen van het net (alleen tellers) blijft het per uur.
- **Per apparaat:** het vermogen van elk apparaat gestapeld, in de kleuren van de balken; "Overige apparaten" is de som
  van zijn leden. Een apparaat met alleen een energieteller staat er niet in, wel in de lijst. Het verloop van één
  apparaat (tik op de regel) is dan ook per vijf minuten.
- **Gas en water:** wat de meter per vijf minuten deed, als treden, in m³ en in liters. Zo zie je wanneer de ketel
  brandde en hoe lang. Een kwartier was te grof: op 14-12-2026 tussen 03:00 en 05:00 gaf de recorder per vijf minuten
  `0, .030, .017, 0, .028, .025, ...` m³, per kwartier steeds zo'n 0,05: een vlakke lijn.

**Waar het vandaan komt.** Het vermogen per vijf minuten uit de recorder van Home Assistant (`vijfMinuten` in
statistics.js, `mean`, `min`, `max`), en voor een dag die de recorder niet meer heeft (standaard tien dagen) de
kwartieren uit de eigen opslag, met een zin die zegt waarom (`fijnste`). Voor gas en water houdt de opslag sinds deze
uitgave zelf de blokken van vijf minuten bij, net zo lang als de kwartieren (`blokjes` in archive.py, 288 regels per
dag per meter): elke halfuur, bij het opstarten en voor elke vraag van het paneel wat er sinds het laatste blok bij
kwam, en bij de eerste keer de tien dagen die de recorder nog heeft. Een herstart kost dus niets. Een blok zonder
verschil is een gat, een teller die terugloopt geen verbruik. Het paneel vraagt ze met
`domotiapp_coach/history/blocks`. Van een dag van daarvoor blijven gas en water per uur, en dat staat eronder.

**Indelen**, zoals het overzicht: onder de laatste kaart "Indeling aanpassen", per kaart een oog om te verbergen en
omhoog en omlaag met pijltjes, niet slepen (de eigenaar op 14-12-2026: "met pijltjes zoals het overzicht, niet
slepen"; zie docs/paneel.md, De volgorde op het overzicht). Per scherm, met een eigen sleutel (`dac-history-layout`,
`HISTORIE` en `HISTORY_CARDS` in layout.js, dat sindsdien met `indeling(kaarten, sleutel)` voor beide schermen werkt).
Een kaart die er niet is (geen fasen, geen gas) krijgt geen balk en de pijltjes slaan hem over (`schuif`). Het rapport
staat los van wat er op het scherm verborgen is. Sessies hoort er niet bij.

Proeven in test_rapport.mjs: de keuze die blijft staan; ketelpulsen als 24 treden in twee uur, de as van de hele dag
op 280 px; een gat dat geen schuine lijn wordt; aanwijzen; de schaal in watt; een dag van 25 en van 23 uur; het net met
en zonder teken; Gas, Water zonder blokjes en een dag ouder dan tien dagen in de kaarten; en Indelen: verbergen, de
volgorde, een nieuwe kaart in een oude indeling, wat er niet is, en het rapport. In test_archive.py (14): de blokjes,
288 per dag, na een herstart vanaf het laatste blok, een maand later nog, een recorder die er nog niet is, en
opruimen na twee jaar.

## In geld per uur, en de dag na de periode telt niet mee (v0.310.0)

Een bewoner van een klantwoning op 02-01-2027: "Bij afname net zie ik 473€ staan in december. De app van de leverancier zelf zegt
€399,72". Twee fouten, gemeten in zijn recorder (Europe/Amsterdam, december 2026):

| som | € |
|---|---|
| per uur: 1.273,8 kWh, elk uur tegen zijn prijs | 399,75 (de leverancier: 399,72) |
| per dag: kWh van de dag maal het daggemiddelde (Maand tot nu) | 469,62 |
| per maand: alles maal het maandgemiddelde (Jaar tot nu) | 454,38 |
| per dag, met 1 januari erbij | 473,23 (wat hij zag) |

- **Per uur.** Bij Week, Maand en Jaar is een vak van de grafiek een dag of een maand, en In geld rekende de kWh van het
  vak maal het gemiddelde van de prijs van het vak. Wie in de goedkope uren laadt betaalt per kWh veel minder dan dat
  gemiddelde (bij hem gewogen € 0,314 tegen € 0,357). Nu haalt Historie bij Week, Maand en Jaar ook de uren en de prijs
  per uur (`laadUren_`), maakt daar rijen van zoals `buckets_` (`uurRijen_`), en rekent `balans` daarmee; de grafiek
  blijft per dag of maand. Bij Dag zijn de vakken al uren. Dezelfde uren voor de kosten per apparaat (`fetchDevices`
  haalt sinds nu ook de tellers per uur, en over een jaar ook per uur; `kostenPerVak`, `reeksKosten`) en voor de tabel
  per tijdvak in het rapport: Kosten is de som van de uren, Prijs wat een kWh in dat vak gemiddeld kostte. Komen de
  uren niet binnen, dan per vak zoals ervoor. De bonus of vergoeding alleen overdag valt zo ook per uur goed.
- **Het vak op de eindtijd.** `recorder/statistics_during_period` met `day` of `month` geeft ook het vak dat precies op
  `end_time` begint: een week had acht dagen, december 32 en een jaar een dertiende maand. Dat raakte ook de kWh op het
  scherm, bij elke klant. `voorEinde` in statistics.js gooit het weg in `fetchPeriod`, `fetchPrices`, `fetchDevices` en
  `fetchBattery`. Met `hour` gebeurde het niet.

`buckets_` zoekt sinds nu met een Map in plaats van `find` per vak: een jaar heeft 8760 uren. Proef: "In geld per uur bij
Week, Maand en Jaar" in test_rapport.mjs, met een december waarin alle afname om 03:00 valt, een recorder die het vak op
de eindtijd meegeeft, de auto in Per apparaat en het rapport.
