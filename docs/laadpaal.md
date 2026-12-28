# De laadpaal

Uit `CLAUDE.md` gehaald op 24-09-2026, zodat dat bestand kort blijft. De eisen
van de eigenaar en de werkafspraken staan daar en gaan boven alles hier.
Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

## Na de eisen: wat er per uitgave bij kwam

**Zonder planning bepaalt de modus: Snel, Continu of Zon** (v0.87.0). De
eigenaar op 23-09-2026, naar het voorbeeld van evcc: "de modus is leidend (snel,
continu of zon), tenzij er een planning ingesteld is. Geen planning, standaard
terug naar zon, of welke voorkeursmodus dan ook." En over de namen: "continu is
wellicht een betere benaming; en PV zon noemen."

- **Een planning wint.** Staat het schema aan, dan rekent hij zoals altijd naar
  de klaar-tijd; de modus doet dan niets. Alleen Snel (snelladen) gaat
  daaroverheen, zoals het al deed.
- **Zon** (`zon-modus`, `zon-wacht` in `_modus_zonder_planning`, planner.py):
  alleen op overschot, vanaf `SURPLUS_SLACK` van de ondergrens van de paal; de
  kaart zegt vanaf hoeveel. Een wolk breekt een lopende beurt niet meteen af
  (`_keep_alive`), dus dan kan er een paar minuten wat van het net bijkomen:
  in `modus-zon-bewolkt` 0,2 van 10,9 kWh. Geen accustand nodig, dus ook geen
  melding om de accustand; een bekende accustand stopt hem wel op zijn doel.
- **Vanaf hoeveel zon, per paal** (v0.103.0, `solar_start_percent`,
  `Charger.zon_start`). De eigenaar op 30-09-2026, over evcc: "Stel je hebt een
  3F lader en je wil zoveel mogelijk op de zon laden. Dan start de lader pas bij
  4,1 kW zonopbrengst. In evcc kun je nu instellen dat de lader al mag starten
  bij bijv 50% van die 4,1 kW ... en vult 2,1 kW aan uit het net." Standaard 90,
  zoals `SURPLUS_SLACK` het tot dan vast zette; 10 tot 100. De kaart zegt nu de
  echte drempel ("Hij begint vanaf 3,7 kW", daarvoor stond er 4,1 terwijl hij op
  3,7 begon) en wat er van het net bij komt ("met 1,6 kW van het net erbij").
  Alleen de modus Zon: met een planning of op Goedkoopst mengt de som zon en net
  al op prijs, zonder drempel op het lopende uur. Scenario `modus-zon-half`
  (bewolkt, 50%): begint om 10:00 in plaats van 11:30, 13,4 in plaats van
  10,8 kWh zon, 1,9 kWh net, en de bus is dinsdag om 14:14 vol, op 90% niet.
  Proef 61 in test_planner.py.
- **Continu** (`continu`): altijd op `continuous_amps` (per paal, standaard 6),
  met meer als de zon meer geeft; nooit boven het plafond. **In de avondpiek van
  een vast contract komt er niets van het net bij** (eis 4): dan is het zon.
- **Goedkoopst**: wat de coach zonder schema altijd deed, de goedkoopste
  bekende uren. Alleen als voorkeur, niet als knop.
- **Voorkeur per paal** bij Apparaten (`charge_mode`, "Zonder planning"). Een
  bestaande paal wordt `goedkoopst` (`_migrate` in storage.py, en de standaard
  in `_DEVICE`), zodat er bij een klant niets stil verandert; een nieuwe paal
  krijgt in het paneel `zon`.
- **Per beurt kiezen op de kaart** (`coach/mode`, `async_mode`, `_modus` in
  coach.py): de knoppen Snel, Continu en Zon, alleen zonder planning; nog een
  keer op de actieve modus gaat terug naar de voorkeur. Onthouden over een
  herstart (`mode` in `sessions`), weg zodra de kabel eruit gaat.
- **Geen tijdlijn in de modus zon of continu**: `plan_ahead` is dan None, want
  een lijst met goedkoopste uren zou iets beloven wat hij niet doet.

Proef 61 in test_planner.py, proef 93 in test_coach.py, scenario's
`modus-zon`, `modus-zon-bewolkt` en `modus-continu` (dynamisch, 8 A: vol om
12:42 op dag één, 3,0 kWh van het net en € 0,90, tegen een dag later en € 0,00
in Goedkoopst), en het formulier en de knoppen in test_rapport.mjs.

**"Vol" is wat de bewoner instelt, en een accustand telt pas als hij bezonken
is** (v0.65.0). De eigenaar op 16-09-2026: "ik wil een optie hebben op de kaart dat ik
kan aangeven tot hoever de bus laadt. Mijne laadt tot 80% namelijk maar ik kan
hem ook op 100% instellen." Twee dingen, en ze horen bij elkaar.

Per auto staat er in Apparaten **Laadt tot (%)** (`target_percent`, 10 tot 100,
standaard 100). Alles wat "vol" betekende rekent nu tot dat doel: `doel_van`,
`doel_bereikt` en `klaar_zin` in planner.py, en daarmee `energy_needed_kwh`,
`worst_case_kwh`, `_uren_met_afbouw` en `_niet_vol` in coach.py. Een doel van
100 is precies wat `FULL_PERCENT` altijd deed, dus wie het veld leeg laat merkt
er niets van. Een procent speling (`DOEL_MARGE`), want een accusensor is nooit
fijner dan dat. **Dit is niet de laadgrens in de auto**: die stuurt de auto,
deze stuurt de coach. Staan ze gelijk, dan weet de coach waar de beurt eindigt
in plaats van het achteraf te merken; staat het doel lager, dan stopt de coach
eerder. Daarvoor moest `NO_WRITE_RULES` een uitzondering krijgen
(`_niets_schrijven` in coach.py): laadt de paal nog, dan is "klaar" een besluit
en geen constatering, en gaat die 0 er wél heen, blijvend (zonder houdbaarheid,
anders loopt hij af en laadt de auto door; in het virtuele huis gaf dat honderd-
veertig wissels en 3,2 kWh van het net op een auto die allang op 80% stond).

**Het verslag noemt de accustand, het net en de zon** (v0.89.0). De bewoner van
de eerste woning op 23-09-2026: "tijdens deze laadsessie is er X kWh geladen,
en is de accu gestegen van A% naar B%. C kWh is afgenomen van het net met een
totaalprijs van € D; E kWh heb je direct verbruikt van je zonopwek."
`_beurt_cijfers` in coach.py, achter het verslag bij "vol" en bij afkoppelen:
"De accu ging van 30 naar 100%. 6,3 kWh kwam van het net voor € 2,40; 9,0 kWh
kwam direct van je zon." Alleen wat bekend is (`soc_begin` in de sessie, `geld`),
en "(geschat)" bij een opgegeven stand. Op de kaart staat onder "Hoe vol is de
auto nu?" een "%" achter het veld, en na een opgave "Sinds je 59% doorgaf is er
3,4 kWh geladen. De coach verwacht dat de auto nu 63% vol is." (`soc_now` in de
stand). Proef 97 in test_coach.py.

**De laadlimiet van de planning is leidend** (v0.96.0). De bewoner van de eerste
woning op 23-09-2026, naar evcc: "de algemene 90 geldt voor snelladen, continu en
zon. Stel je een planning in, dan is de laadlimiet van de planning leidend."
Met als voorbeeld een maandag met een korte rit (50%) en een dinsdag met een
lange (100%). De eigenaar: akkoord. In het schema van een laadpaal staat onder "Uiterlijk klaar om" nu
"Laden tot" (%), bij elke dag hetzelfde en per dag (`target` in `window` en in
`days`, `_WINDOW` in websocket.py, `kentDoel` en `doelUit` in schedule-sheet.js);
leeg is de algemene limiet. `DayWindow.target` en `Window.target` in planner.py:
het doel van de dag waarvan de klaar-tijd geldt, dus zondagavond inpluggen voor
maandag 07:00 is het doel van maandag. In `_read` (coach.py) wint dat doel zolang
de planning geldt, en niet bij snelladen (dat gaat boven de planning); anders de
algemene limiet, dat is "Laden tot" op de kaart of het doel uit het autoprofiel.
De keuzelijst op de kaart blijft de algemene limiet (`target_general`), met eronder
"Deze beurt laadt tot 50%, volgens je planning van maandag" (`target_plan`,
`target_day`). Een boiler kent geen limiet. Proef 67 in test_planner.py, proef 105
in test_coach.py, het veld en de zin in test_rapport.mjs.

Het veld is sinds v0.114.0 124 px breed in plaats van 96. De eigenaar op
08-10-2026, met een schermafdruk waarin "algemee" stond: "algemeen staat niet
helemaal lekker in het veld." Gemeten in Chrome: het woord is 61 px op 14 px
letters en 69 px op de 16 van een telefoon, de pijltjes van een getalveld zo'n
15; op 96 px bleef er 55 over. Nu 83, ook op 280 px breed en per dag zonder
overloop. Proef in test_rapport.mjs.

**En per beurt op de kaart** (v0.88.0): "Laden tot", met als eerste keuze
het doel uit het autoprofiel en daarna 50 tot 100%. De bewoner van de eerste
woning op 23-09-2026, over evcc: "in de auto een harde max (100%), en in evcc
een gewenste accustand van bijvoorbeeld 80." `coach/target`, `async_target`,
`_doel` in coach.py: gaat in `Car.target_percent`, dus alles wat met het doel
rekent (plan, klaar, verslag) volgt vanzelf; nooit onder de 10%; onthouden over
een herstart (`target` in `sessions`) en weg zodra de kabel eruit gaat. Proef 95.

En de melding wacht op een accustand die bij het einde hoort. Die ochtend zei de
paal om 10:46:21 "completed" terwijl de Ford-app nog 70% toonde; om 10:47:19
werd dat 80. De coach besloot om 10:46:57, tweeëntwintig seconden te vroeg,
herstartte de paal voor niets en stuurde een kritieke melding over 70%.
`_soc_bezonken` deed dit al voor het verslag en doet het nu ook voor het oordeel
"niet vol" (`_klaar_sinds` en `_soc_op` in coach.py, los van de sessie omdat die
een ronde achterloopt). De herstart komt daarmee hooguit `SOC_SETTLE` later; de
auto staat toch stil. Scenario's `laadgrens-80-ingesteld` (de auto stopt op 80%
en dat staat ook in het profiel: geen herstart, geen alarm) en `doel-80` (de auto
kan tot 100, de bewoner wil tot 80: de coach houdt zelf op), `Auto.doel` in het
virtuele huis, proef 53 in test_planner.py, proef 15c en 18 in test_coach.py.

**Een zonuur moet de zon ook echt dragen, en de meter stelt de verwachting bij**
(v0.67.0). De eigenaar op 17-09-2026 om 16:33: "waarom ging hij niet laden om 16 uur
terwijl hij net zei ik ga laden om 16 uur, nu gaat hij om 17 uur. En om 20 uur
gaat hij meer laden maar dan is er geen zon toch? Dan is het nu toch sowieso met
een beetje eigen zon goedkoper?" In zijn eigen besluitenlog:

```
15:43:14  wait-for-sun  Hij wacht op je eigen zon van 16:00
16:00:14  wait-for-sun  Hij wacht op je eigen zon van 17:00
```

De voorspeller zei 1,552 kWh voor het uur van 16:00 en 1,364 voor 17:00; het dak
deed 0,58 kWh en het huis gebruikte 881 W tegen 748 W van het dak, dus de meter
leverde vanaf 15:41 geen seconde terug. Voor het lópende uur zag de coach dat
(daar telt de meter sinds v0.57.0), voor het uur erna geloofde hij de
voorspelling weer, en zo schoof de belofte elk uur op. Drie dingen erbij.

1. **De voorspelling wordt bijgesteld met wat het dak gaf** (`overschot_kwh` in
   planner.py, `Forecast.solar_factor`). De coach legt per ronde de belofte van
   de zonverwachting naast de zonnesensor (`_zon_bijhouden`, `_zon_gemeten` in
   coach.py, `ZON_VENSTER` twee uur, `ZON_MEETTIJD_MIN` een half uur,
   `ZON_MIN_VOORSPELD` 0,5 kWh) en vermenigvuldigt de verwachte opbrengst van
   de uren die komen daarmee; pas dáárna gaat het huisverbruik eraf. **Het dak
   en niet het overschot**, want in de ochtend liggen opbrengst en huisverbruik
   vlak bij elkaar en is de verhouding tussen voorspeld en gemeten overschot
   wilde onzin: op het overschot gemeten kostte dit `dynamisch-zonnig` vijf cent
   op een dag waarop de voorspelling gewoon klopte. **Nooit boven één**: meer
   zon verwachten dan voorspeld is een gok, en dit hoort een correctie te zijn.
   Geldt ook voor de vaatwasser (`programma_kosten`) en voor de klaar-tijdsom
   (`capaciteit_kwh`).
2. **De zon moet een kwart van het uur dragen** (`ZON_AANDEEL`, de keuze van
   17-09-2026). Daarvoor was `SCHIJF_MINIMUM` genoeg: tien wattuur verwacht
   overschot maakte een heel uur tot zonuur en kocht tot de ondergrens van de
   paal bij. In die woning was dat 0,24 kWh zon die 3,90 kWh van het net meesleepte,
   vóór 20:00, terwijl eis 4 juist zegt dat er bij een vast contract voor de
   avond niets van het net bij hoort te komen. **Alleen voor de uren die nog
   komen**: voor het uur waar de coach in zit meet de meter het overschot, en
   een meting is nooit een gok; 0,9 kW echte zon onder de ondergrens van een
   driefasige paal maakt dat uur nog steeds goedkoper dan een avonduur, en dat
   is de som van 30-08-2026.

   Dat laatste is op 17-09-2026 nog een keer tegen het licht gehouden en
   bevestigd. Die middag startte de coach om 16:56 op 230 W gemeten overschot
   en trok hij daarna elf minuten 4,06 kW van het net, vóór 20:00; ik stelde
   voor de kwartregel ook op het lopende uur te zetten. De eigenaar: **"bij een vast
   contract is het wel beter om met overschot te laden."** En dat klopt: een
   teruggeleverde kilowattuur brengt hem € 0,0193 op en een ingekochte kost
   € 0,2417, dus elke gemeten watt overschot maakt dat uur goedkoper dan de
   avond (bij 230 W € 0,2294 tegen € 0,2417, bij 2 kW € 0,1343). Een drempel
   op een meting gooit dat weg. **Geen drempel op het lopende uur, in geen
   enkel contract.**
3. **De kaart zegt het** (`solar_measured_note`, `Plan.solar_note`,
   `plan-ahead-sheet.js`): "Je dak gaf de afgelopen uren X% minder dan de
   zonverwachting zei, dus hij rekent verder met wat hij mat."

**Pas een oordeel bij genoeg zon voor de dag** (v0.189.0). Het venster moet
behalve de vaste 0,5 kWh (`ZON_MIN_VOORSPELD`) ook de helft beloven van het beste
uur van vandaag (`ZON_MIN_BESTE_UUR`). Bij zonsopkomst is het venster bijna
helemaal nacht, en de verwachting belooft voor het eerste uur meer dan een lage
zon geeft. In een klantwoning op 02-11-2026 om 07:25: 0,502 kWh beloofd, 0,007
gemeten, factor 0,01 voor een dag van 48 kWh. De batterij zag geen zon meer en
laadde tot het eind van het goedkope blok (08:00) 3,6 kWh van het net, voor
ongeveer € 0,60, en de zon vulde hem daarna alsnog. Drie ochtenden achter elkaar.
Met het beste uur van die dag (6,5 kWh) oordeelt hij pas rond 08:35, met 0,50.

Eerst is een demping geprobeerd, (gemeten + 1 kWh) / (beloofd + 1 kWh): bij
zonsopkomst 0,67 in plaats van 0,01. Die tilde ook een middag op die echt
tegenviel. In `zonbelofte-vast` werd om 15:00 0,30 (6,22 kWh beloofd, 1,86 gekomen)
0,40, en toen beloofde de paal weer "eigen zon van 16:00", de fout van 17-09. De
drempel naar het beste uur laat dat staan: daar is het venster ruim genoeg, en in de
woning van 17-09 ook (het beste uur 1,55 kWh, de drempel 0,78). Wat ervoor betaald
wordt: een ochtend die echt tegenvalt ziet hij later, pas als er een half beste uur
beloofd is. Geldt voor de batterij en de paal, want ze lezen dezelfde
`solar_factor`. Proef 229 in test_coach.py, proef 62 in test_batterij.py.

**De correctie geldt alleen voor uren van de dag waarop gemeten is**
(`Forecast.solar_day`, v0.67.2). In die woning liep de zin diezelfde avond tussen
17:46 en 20:00 op van "50% minder" naar "86% minder", en dat klopte voor die
uren: de voorspeller zei 769 Wh voor 19:00 en 406 voor 20:00 terwijl het dak op
nul stond. Maar zonder deze grens zou een meting bij zonsondergang ook de uren
van de volgende dag inkrimpen, en dat is geen meting meer maar een
weersvoorspelling. Het gaat mis bij een klaar-tijd die over een dag heen loopt:
zaterdagavond om 20:00 met klaar-tijd maandag 06:00 kwam zondagmiddag op 14% te
staan. Scenario `weekend-voorspelling-mis` (zaterdag bewolkt terwijl helder
voorspeld was, zondag klopt het): oud 23,0 kWh zon en € 10,80, nieuw 37,6 kWh
zon en € 9,35 bij een optimum van € 8,00. Het virtuele huis kent daarvoor
`Zon.wolken_per_dag`.

   In v0.67.0 haalde die zin de tijdlijn niet: `_tijdlijn` in coach.py bouwt de
   lijst voor het paneel veld voor veld op en `solar_note` stond er niet bij,
   terwijl `plan-ahead-sheet.js` er wel naar keek. In de reden op de kaart
   stond hij wel. Gerepareerd in v0.67.1, met een proef die elk veld dat het
   scherm leest langs die lijst houdt (proef 69 in test_coach.py). **Elk nieuw
   veld van `Plan` hoort in die twee lijsten tegelijk.**

**Bij allebei de contracten, en het bijt verschillend.** De eigenaar vroeg ernaar: "je
weet ook dat dit thuis een vast contract is, dus ik weet niet hoe het met een
dynamisch moet." Bij een vast contract is de zonvloer vóór 20:00 de enige deur
naar dat uur (`netto_vanaf`), dus daar sluit regel 2 het uur en wacht hij tot
20:00. Bij een dynamisch contract houdt datzelfde uur gewoon zijn eigen
netschijf tegen de prijs van dat uur; wat verdwijnt is alleen de korting die op
een voorspelling rustte, en dat maakt het goedkoper in plaats van duurder.
Scenario's `zonbelofte-vast` (oud: 15:05 "zon van 16:00", 16:05 "zon van 17:00";
nieuw: meteen "wacht tot 20:00" met de meterzin erbij, € 4,60 = het optimum) en
`zonbelofte-dynamisch` (oud € 3,12 en vol om 02:18, nieuw € 2,99 bij een optimum
van € 2,95). Proef 56 in test_planner.py, proef 69 in test_coach.py.

**Forecast.Solar zet zijn uurwaarde op het eind van het uur** (v0.100.0). De
eigenaar op 26-09-2026, na een vaatwasser die om 12:16 werd vrijgegeven en op
14:00 wachtte: "check of de coach alles goed uitleest." De uurkromme van het
energiedashboard (`_async_zon_uit_dashboard`) bestaat per voorspeller uit
tijdstippen met wattuur, en Forecast.Solar zegt in zijn eigen documentatie: "the
value is always for the period from last timestamp to the timestamp in the
key." De waarde bij 14:00 is dus die van 13:00 tot 14:00. De coach las alles als
het begin van het uur, en daarmee stond de hele verwachting van Forecast.Solar
een uur te laat, voor elk apparaat tegelijk: de paal, de batterij, de
vaatwasser en de boiler. Aan de kromme van de eigen woning die dag was het
zelf te zien: `05:28:26` met 0 Wh bij zonsopkomst en `17:25:37` (UTC) met 37 Wh
bij zonsondergang, dus wat er van 17:00 tot dan kwam. Het verklaart ook een
deel van 17-09-2026 hierboven: 406 Wh "voor 20:00" terwijl het dak op nul
stond, was de verwachting van 19:00 tot 20:00.

Solcast zet het begin van elk half uur (`period_start` in zijn
`get_energy_data`), Open-Meteo het begin van elk uur (`wh_period` uit
`[time, time + 15 min)`); die twee klopten al. Nagelezen in hun broncode op
26-09-2026. `zonkromme_uit` in coach.py legt per domein van de integratie
(`VOORSPELLER_OP_EIND`) een eindpunt een seconde terug, zodat hij in het goede uur
valt, ook bij zonsondergang. Proef 109 in test_coach.py (alle drie de
voorspellers), en het virtuele huis kent `voorspeller="forecast_solar"`: de
kromme met de sleutels zoals Forecast.Solar ze zet. Over alle scenario's
gemeten geeft dat met v0.100.0 precies dezelfde uitkomst als een kromme op het
begin van het uur; met de oude lezing bijvoorbeeld `vast-voorspelling-mis`
€ 2,68 en 7,7 kWh zon tegen € 2,38 en 9,1, `weekend-voorspelling-mis` € 9,47
tegen € 9,25, en de vaatwasser in `vaatwasser-zon` om 09:35 in plaats van
09:00. Scenario's `forecast-solar-vast` en `vaatwasser-forecast-solar`. Eén
keer viel de oude lezing goedkoper uit, `dynamisch-grote-auto` (€ 7,45 tegen
€ 7,58, bij een optimum van € 7,45); dat gat van dertien cent zat er met een
goed uitgelijnde kromme al.

**Zonder energiedashboard dezelfde kromme, via de ingevulde sensoren**
(v0.100.1, de eigenaar: "ja repareer dat ook"). Staat de voorspeller niet in het
energiedashboard, dan rekende de coach met de losse sensoren die de klant
invult (`_zon_uit_sensoren`). Die van Forecast.Solar lezen dezelfde lijst als
begin van het uur, en worden maar eens per uur bijgewerkt: thuis zei "dit uur"
op 26-09-2026 om 12:16 1,228 kWh, en dat was de verwachting van 10:00 tot 11:00,
bijgewerkt om 11:48. Nu zoekt `_async_zon_uit_integratie` in de
entiteitregistratie bij welke config entry de ingevulde sensoren horen, en
vraagt die om dezelfde `async_get_solar_forecast` als het energiedashboard
(`_async_kromme_van`, met `zonkromme_uit`). Pas als dat niets oplevert (een
sjabloonsensor, een integratie zonder energieplatform) blijven de losse
sensoren. Scenario `forecast-solar-sensoren`: nieuw € 2,38 met 9,1 kWh zon, net
als via het energiedashboard; met de losse sensoren een uur achter € 2,59 met
8,1 kWh. Het virtuele huis kent `voorspeller="forecast_solar_sensoren"`.

**Twee omvormers met dezelfde voorspeller tellen hem één keer** (v0.100.1).
Het energiedashboard heeft per omvormer een lijst voorspellers, en wijzen er
twee naar dezelfde, dan telde de coach die kromme dubbel. Het energiedashboard
zelf doet dat niet. Proef 111 in test_coach.py, samen met de weg via de
sensoren.

**Wekken doet de coach op het plafond, want de paal kiest daarop zijn fasen**
(v0.66.0). Thuis op 17-09-2026: om 14:10 stopte de coach om op de zon van 15:00
te wachten, om 14:14 wekte hij met tien ampère, en de Easee begon op één fase.
Te zien aan de verhouding vermogen en stroom: 5,900 A bij 4070 W om 14:05 is
690 V per ampère, 5,875 A bij 1323 W om 14:15 is 225, en 15,498 A bij 10652 W
om 14:26 weer 687. De eigenaar: "hoe kon de laadpaal opeens op één fase gaan laden?
Die 10 A wekstroom, doe dat gewoon 16 A maken." De automatische fasemodus
blijft (eis 3), de coach schrijft nog steeds geen fasemodus, maar hij zorgt dat
de paal bij elke start genoeg aangeboden krijgt om er drie te kiezen.
`WAKE_AMPS` staat dus op 16 en blijft begrensd door `ceiling_amps`. Het
virtuele huis kent daarvoor `Paal.fase_drempel`; scenario `easee-fasekeuze`
(oud: één fase vanaf 08:31, vol pas dinsdag 04:47, € 10,30; nieuw: drie fasen,
vol maandag 22:50, € 9,60 bij een optimum van € 9,59). Een auto die pas boven
het plafond wakker wordt bestaat daarmee niet meer als scenario;
`auto-wordt-niet-wakker` meet nu wat de coach zegt en niet meer of hij wakker
wordt.

**Een halve meting wordt geen laadtempo, en de klaar-tijdregel laat weer los**
(v0.66.0). Dezelfde middag om 14:24:58 herstartte de paal voor snelladen en
meldde "charging" terwijl de stroomsensor nog op 0,152 A van de vorige stand
stond. `_tempo_leren` zag een sessie die al tien minuten liep, rekende 0,152 A
maal 690 V naar 0,1 kW en schreef dat op als het tempo van de bus tussen 0 en
10 procent. De ronde erna stond er 21,41 uur nodig waar het er 1,93 waren, de
klaar-tijdregel sloeg aan, en die bleef staan: 11,2 kW van het net bij 452 W
zon, terwijl `latest_start` 03:24 die nacht zei. Vier dingen erbij:

- **De aanloop hoort bij de paal en niet bij het besluit.** `_since` in coach.py
  begint opnieuw zodra de paal uit `charging` valt en terugkomt (`_laadde`).
  Zolang het aan het besluit hing liep de klok door, want de coach wilde al die
  tijd laden.
- **Twee ronden hetzelfde voordat een band telt** (`_tempo_vorig`,
  `TEMPO_SPELING`), zoals `_eindtijd_vast` bij de vaatwasser en
  `_fasen_stabiel` bij de fasen.
- **Onder `TEMPO_ONDERGRENS` (6 A op één fase, 1,38 kW) is het geen tempo.** Een
  paal levert daar niets onder, dus wat lager gemeten wordt komt van een auto
  die stilstaat. `_tempo_uit` gooit zulke rijen ook bij het lézen weg, want ze
  staan al in de opslag van klanten en een herstart haalt ze er niet uit.
- **`must_finish` vervalt zodra er weer ruim tijd is** (`DEADLINE_RELEASE_HOURS`,
  drie uur bovenop de speling). Grijpen bij een uur, loslaten bij vier: dat
  verschil is er tegen het pendelen van 18-08-2026, maar het vasthouden vroeg
  nooit meer of de reden er nog was.

Proef 53b in test_coach.py, proef 54 in test_planner.py.

**Een accustand die met stappen meldt wordt bijgeteld** (v0.68.0). de eigen Ford
meldt per tien procent, ongeveer elk half uur: op 17-09-2026 stond hij van
21:58:43 tot 22:30:37 op zeventig terwijl de paal 4.072 W leverde, dus 1,90 kWh
aan de stekker en bijna negen procentpunt in de accu. Om 22:26 zei de kaart
"nog 2,2 kWh, vol rond 23:00" terwijl er 0,18 kWh in ging en de bus om 22:29 op
zijn doel stond. De eigenaar: "dat hoeft helemaal niet en is onzin." Het was ook de
bús die stopte en niet de coach, want die wachtte nog tot de sensor 79 zou
zeggen.

`_soc_bijgeteld` in coach.py doet voor een auto mét sensor wat `_typed_soc` al
voor een opgegeven stand deed: de laatste meting plus wat de paal sindsdien
geleverd heeft, uit de eigen meting per ronde (`_eigen`, zie `_geladen`) en niet
uit de teller van de paal, want die stapt zelf ook maar eens per uur. Drie
grenzen, allemaal de veilige kant op:

- **Nooit meer dan één stap van de sensor.** De correctie kan niet groter worden
  dan de onnauwkeurigheid die hij repareert.
- **Die stap wordt geleerd** uit de sprongen die de sensor zelf maakt, en begint
  op `SOC_STAP_START` (één procent). Een sensor die per procent meldt merkt er
  dus niets van; te hoog rekenen laat de coach te vroeg stoppen en dat is de
  richting die ertoe doet. Een sprong boven `SOC_STAP_MAX` telt niet mee.
- **De kale meting blijft apart staan** (`_soc_ruw`), want `_soc_op`,
  `sessie["soc_gezien"]` en daarmee `_soc_bezonken` horen tot rust te komen
  zodra de sénsor stilstaat. Zonder dat ging het verslag van `ford-storing` in
  het virtuele huis meteen bij de storing de deur uit in plaats van te wachten
  tot de auto zich meldde.

Scenario `accustand-per-tien` (`Auto.soc_stap` in het virtuele huis, en
`Regel.nodig_kwh` om het te kunnen meten): over de hele beurt zat "nog te laden"
er gemiddeld 0,63 kWh naast, nu 0,19. Proef 70 in test_coach.py, met de eigen
getallen: 70% plus 1,90 kWh geleverd wordt 78,7%.

**Een auto die nog bijkomt is geen auto die afbouwt** (v0.69.0). In de
klantwoning in de nacht van 18 op 19-09-2026 zakte de coach een paar keer voor de
zekering; om 03:17 naar 8 A, om 03:33:13 bood hij weer 16 A aan, en de Ford
bleef tot 03:44 op 8 A en 5,49 kW hangen. De meter bevestigde het (afname 6,8 kW
tot 03:42, 10,7 kW om 03:44). Om 01:35 duurde dat negen minuten; na een dip van
een minuut kwam hij binnen een halve minuut terug. De eigenaar zag "16 A op maar 5,49
kW". `_tempo_leren` zag een auto die zelf de rem was en schreef 5,52 kW op voor
band 6 en 7,58 voor band 4, terwijl hij daar 10 kW trok. Twee dingen erbij:

- **Na een verhoging van de limiet krijgt de auto `TEMPO_HERSTEL` (een kwartier)**
  voordat wat hij neemt zijn tempo is (`_limiet_vorig`, `_limiet_omhoog`).
- **Een bewaard tempo vervalt zodra de auto het weerlegt** (`_tempo_weerleggen`):
  twee ronden duidelijk meer (`TEMPO_SPELING`) in dezelfde band, bij dezelfde of
  een hogere accustand. Een rij weet sinds v0.69.0 bij welke stand hij gemeten is
  (`soc` in `car_pace`); een oudere telt als gemeten onderin zijn band. Zo gaan
  de rijen die al bij klanten staan er bij de volgende beurt vanzelf uit.

Het virtuele huis kent daarvoor `Auto.bijkomen_min`; scenario's `ford-bijkomen`
(oud leerde {7: 6,9, 9: 6,9} bij een auto die 11 kW kan, nieuw niets) en
`ford-oude-opslag` (oud hield {6: 5,52, 7: 6,9} en voegde band 9 toe, nieuw ruimt
ze op). Proef 71 in test_coach.py. `afbouw-boven-80` leert zijn echte afbouw nog
precies zo.

**Een omvormer die slaapt is geen storing** (v0.69.0). De SolarEdge in de
klantwoning wordt 's nachts onbereikbaar (18-09-2026 om 21:40, zon onder om 20:31), en om
21:51 kwam er een kritieke melding; zo elke nacht. Onder `ZON_SLAAPT_ONDER` (tien
graden zonshoogte, uit `sun.sun`) telt een zonnesensor die niets zegt niet als
stilte (`_zon_slaapt` in coach.py): 's ochtends leverde hij op 17 en 18-09-2026
pas 64 en 55 minuten na zonsopkomst iets. En het paneel toonde de hele nacht een
streepje bij Woning, want verbruik is zon plus net: met de zon onder de horizon is
een onbereikbare omvormer nu 0 W (`readSolar` in data-source.js). Overdag blijft
het een streepje, want dan kan hij best leveren. Zonder `sun.sun` blijft alles
zoals het was. Proef 72 in test_coach.py, vier proeven in test_rapport.mjs.

**Een laaduur op de kaart staat nooit onder de ondergrens van de paal**
(v0.67.3). De eigenaar op 17-09-2026 om 22:10, met 2,5 kWh te gaan: "dit klopt niet,
4 A laden." Het restje werd uitgesmeerd over de vijftig minuten die nog van dat
uur over waren, 2,94 kW, en dat is 4 A; zijn paal trok 5,92 A en 4,08 kW en was
om 22:45 klaar in plaats van om 23:00. De regel die dit sinds 05-09-2026 al
oploste ("nu staat er ineens 2 A, dat is helemaal niet de bedoeling") eist een
vol uur ervóór, en bij het uur waar de coach ín zit ligt dat in het verleden,
dus er bestaat geen schijf van. Een netblok toont nu minstens `MIN_AMPS`, en is
het het laatste laaduur dan staat er "nog X kWh, vol rond HH:MM" bij, waar ook
`expected_done` mee rekent. Zonuren blijven zoals ze waren: daar is de
ondergrens al het antwoord. **Getoetst op het vermogen en niet op de afgeronde
stroom** (v0.67.4): 2,19 kWh over vierendertig minuten is 3,86 kW en dat rondt
af naar 6 A, dus op de stroom getoetst glipte het er later in het uur alsnog
doorheen terwijl het vermogen en "vol rond" nog fout stonden. Proef 57 in
test_planner.py dekt allebei.

**De tijdlijn viel om bij een uur dat hij zelf had gewist** (v0.66.0). De
crash in `_restje_naar_achteren` die op 15-09-2026 gevonden en niet gerepareerd
werd: `sorted(uit)` is een momentopname en de lus wist er zelf uren uit, en een
gewist uur gaf daarna een `KeyError`. Dan stond er niets op de kaart, dertien
keer in één nacht in `warmtepomp-nacht`. Eén regel (`start not in uit`), proef
55 in test_planner.py.

**De tijdlijn zegt waarom een uur leeg is** (v0.66.0). De eigenaar diezelfde dag: "hij
zegt nu 14:00 wachten buiten je tijden, maar dat klopt ook niet." Klopte ook
niet: zijn tijden lopen tot 06:00. Een uur zonder enkele schijf kreeg altijd
"buiten je tijden", ook als het gewoon de avondpiek was of de avondregel van een
vast contract (`netto_vanaf` in `schijven`). `timeline` rekent die grens nu zelf
uit en zegt "de avondpiek, daar komt niets van het net bij" of "geen zon over,
en voor 20:00 geen net". Sinds v0.68.1 ook de derde grens: reiken de prijzen
niet tot de klaar-tijd, dan zegt een leeg uur boven het gemiddelde van de
bekende prijzen "duurder dan gemiddeld, dus hij wacht eerst op de nieuwe
prijzen" (`_gemiddeld_bekend`, dezelfde som als in `schijven`). In de klantwoning
stond op 18-09-2026 de hele vrijdagavond "buiten je tijden" bij een klaar-tijd
op zondag 06:00. Proef 58 in test_planner.py.

**De tijdlijn rekent met dezelfde som als het besluit** (v0.72.0). De eigenaar
op 21-09-2026, met twee schermafdrukken erbij: "die 14 A klopt totaal niet, dat
moet toch gewoon 6 A zijn?" Op de kaart stond bij het lopende uur "14 A, laden
op 9,4 kW" en een kwartier later "16 A, 11,0 kW", terwijl de paal de hele beurt
op 6 A liep (dynamische laadgrens 6 vanaf 14:31:22, gemeten 5,85 tot 5,90 A) en
het besluit ook 6 A zei. De kop beloofde "vol rond 15:00"; het werd 15:32.

De oorzaak: bij gelijke prijzen spreidt `_decide` het laden over alle uren die
er zijn (`easy-pace`), en `timeline` riep gewoon `goedkoopste` aan. Die knapzak
is bij gelijke prijzen onverschillig en propt de vroegste uren vol, dus 4,4 kWh
over de achtentwintig minuten die van dat uur over waren: 9,4 kW, oftewel 14 A.
Twee sommen die hetzelfde hoorden te doen en uit elkaar gelopen waren; de
docstring van `timeline` beloofde het tegenovergestelde.

Nu delen ze de som: `vlakke_prijzen` en `rustig_tempo` in planner.py, gebruikt
door allebei, en `_rustig_spreiden` legt de kilowatturen per uur neer op dat
tempo in plaats van de knapzak te volgen. Het laatste (deel)uur zegt dan
vanzelf "nog X kWh, vol rond HH:MM", want daar valt het tempo onder de
ondergrens van de paal. Een uur dat niets krijgt heet bij gelijke prijzen niet
meer "duurder dan wat hij nodig heeft" (drie uren van € 0,242 naast een uur van
€ 0,242) maar "hij is dan al klaar". Bij verschillende prijzen verandert er
niets: daar is haasten wél iets waard en hoort de knapzak de goedkoopste uren
vol te pakken. Proef 59 in test_planner.py zet de twee sommen naast elkaar;
**die proef ontbrak, en daarom kon dit erin blijven zitten.**

**Het plafond voor de uren die komen is een meting van deze beurt** (v0.61.0).
In de nacht van 09 op 10-09-2026 ging in de klantwoning om het kwartier een
warmtepomp aan op één fase, tot 22 A; de paal kreeg 8 A waar het plan met 16
rekende, en de klaar-tijdregel zag dat pas om 03:01. De eigenaar: "er zit geen
patroon in, en dat kan bij andere woningen ook zo zijn", dus voorspellen mag
niet en een verlaagd plafond aannemen ook niet. Wat wel mag is meten: sinds
het inpluggen telt de coach elke ronde wat er voor de paal overbleef
(`ceiling_amps`, onder de ondergrens telt als nul; vroeg hij het volle
plafond, dan wat er werkelijk liep), en het gemiddelde van de afgelopen drie
uur (`PLAFOND_VENSTER`, `_plafond_gemeten` in coach.py) gaat als
`Charger.expected_amps` naar `structural_ceiling` in planner.py. Daar rekenen
het plan, "uiterlijk beginnen" en de klaar-tijdregel mee. Een rustig huis
meet het volle plafond en merkt er niets van; een huis met een warmtepomp
begint eerder, en de kaart en de reden zeggen erbij dat het een meting is
(`Plan.measured`, `measured_ceiling_note`). Drie uur en niet de hele beurt,
want de kookpiek van de avond hoort niet in de nacht mee te tellen. Na een
herstart begint de meting opnieuw. Scenario's `warmtepomp-nacht` (oud: 85% om
06:00, nieuw: vol om 05:25) en `warmtepomp-uit` (hetzelfde als zonder de
regel); proef 51 in test_planner.py, proef 65 in test_coach.py.

## Een herstart midden in een beurt, en de zekering van de groep (v0.98.0)

De eigenaar op 25-09-2026 om 00:45, bij een auto die laadde terwijl de pop-up "van
plan te laden tussen 01:00 en 06:00" zei: "laadde hij op het juiste moment en is de
visualisatie niet goed, of is de visualisatie wel goed maar het sturen niet?" En
daarna: "onthoudt de coach de accu % die handmatig is ingevuld, werkt hij die
tijdens het laden bij, en weet hij na een herstart alles nog? Repareer alles als
dat nodig is."

Wat er die nacht in de eerste woning gebeurde, uit de eigen geschiedenis van de
coach: om 22:30 "nu doorladen, anders is de auto om 08:00 niet vol; de afgelopen
uren bleef er gemiddeld 12 A over" (de paal hangt op een groep van 3x16 A); om
22:49 een herstart en tien minuten 6 A, "net begonnen met laden"; om 22:59 "wacht
tot 01:00", want na de herstart was de meting weg en rekende hij met 16 A; om
23:20 weer "nu doorladen"; om 00:39 een herstart en weer 6 A. Het sturen volgde
de regels, maar de coach vergat bij elke herstart wat hij over de beurt wist.

**De opgegeven accustand zelf ging goed**: die staat in `car_soc` met de
meterstand van de paal erbij, en `_typed_soc` telt live verder met de teller;
dat overleeft een herstart. Wat er misging en nu gerepareerd is:

1. **Het vaste plafond van de zekeringen.** `zekering_plafond` in planner.py:
   de krapste zekering in de keten van de paal min haar marge, zonder het huis.
   Op een groep van 16 A is dat 14 A. `Charger.zekering_amps` en
   `zekering_naam`, gezet in `_read`; `vast_plafond` is paal, auto en zekering
   samen, en `structural_ceiling` begint daar in plaats van bij wat paal en auto
   kunnen. Daarmee rekent het plan ook direct na een herstart niet meer met
   16 A. `Plan.fuse_name` gaat naar de pop-up: "14 A, meer past er niet onder de
   zekering van de groep Garage".
2. **De beurt over een herstart** (`_sessie_bewaren`, `_hervat_uit`,
   `HERVAT_MAX` een half uur). Bij de beurt in `BeurtenStore` staat nu ook
   `session`: het begin, de meterstand en het ijkpunt, de begin-accustand,
   sinds wanneer de paal laadt, het gemeten plafond van de afgelopen drie uur,
   de verloren tijd en wat er al gemeld is. `_async_beurten_laden` zet het in
   `_hervat`; `_plafond_gemeten` en het zetten van `_since` in `_read` lezen het
   in de eerste ronde, `_bijhouden` neemt het over. Wat er tijdens de herstart
   geladen werd komt er bij de eerste stap van de teller bij (`gat_vullen`):
   het verschil tussen de teller voor de hele beurt en het geld, zodat het
   verslag niet "51,3 kWh geladen" naast "50,6 kWh van het net" zegt.
3. **"Zegt niets" is geen "kabel eruit".** Na een herstart kent de coach de
   laatste status van de paal nog niet (`_laatste_status`), en een paal
   waarvan de integratie nog laadt zegt eerst niets. Dat telde als kabel eruit,
   en dan wiste `_async_forget` de opgegeven accustand en de knoppen, en sloot
   `_bijhouden` de open beurt af. Nu alleen als de paal zelf "disconnected" zegt
   (`_echt_los`).
4. **De sensorwacht onthoudt wat hij meldde** (`sensor_quiet` in de
   instellingen). In de eerste woning kwam "Airco F&R meldt al 10 minuten niets"
   na elke herstart opnieuw als kritieke melding.
5. **De naam van de auto houdt zijn hoofdletters** (`_hoofdletter`):
   `str.capitalize` maakte van "Proefauto zonder HA" in het verslag "Proefauto
   zonder ha".
6. **"Hoe vol is de auto nu?" loopt live mee.** De eigenaar diezelfde nacht:
   "ik wil dat je hoe vol is de auto nu live mee laat lopen en dat de bewoner
   hem kan bijstellen waar nodig." Het veld op de kaart toont na een opgave de
   stand die de coach nu verwacht (`socVeld` in devices.js, uit `soc_now`), en
   niet meer de opgave van toen; elke ronde bij. Wat de bewoner intypt blijft
   staan tot hij het doorgeeft (`dataset.bewerkt`), Escape zet de stand van de
   coach terug, en doorgeven legt een nieuw beginpunt vast bij de meterstand van
   dat moment. Eronder: "Dit loopt mee met wat de paal erin doet: sinds je 32%
   doorgaf is er 12,2 kWh geladen. Zegt de auto iets anders, vul dat in en druk
   op Doorgeven."

Het virtuele huis kent daarvoor groepen (`Scenario.groep_amps`, `groep_last_w`;
de groep in `installation.circuits` met een meter per fase). Scenario
`herstart-groep` (de nacht van de eerste woning: een grote auto op 40%
opgegeven, een groep van 3x16 A met 400 W van de rest van de garage, klaar om
08:00, herstarts om 23:30 en 00:40, en na de tweede zegt de status van de paal
twee minuten niets) tegen `herstart-groep-zonder`:

| | v0.97.0 | v0.98.0 | zonder herstarts |
|---|---|---|---|
| na de herstart van 23:30 | tien minuten 6 A, dan van 23:40 tot 00:22 niets | laadt door op 12 A | laadt door op 12 A |
| vol | 05:33 | 04:44 | 04:44 |
| verslag | "sinds 23:30 ging er 48,3 kWh in, van 44 naar 94%", en "mogelijk staat er een laadgrens in de auto" | "geladen van 22:33 tot 05:03, 51,3 kWh, van 40 naar 100%; 51,4 kWh van het net" | "51,3 kWh; 51,3 van het net" |
| kosten | € 17,26 | € 17,42 | € 17,42 |

Dat v0.97.0 hier goedkoper uitkwam is toeval: zijn gat na de herstart viel in
een duurder uur, en het plan had ruimte genoeg om het daarna nog te halen. De
klaar-tijdregel is dezelfde. Met de controles van v0.98.0 vallen er zes om op
v0.97.0. Proef 68 in test_planner.py, proef 107 in test_coach.py, de kop van de
pop-up in test_rapport.mjs.

## Na de nacht van 25-09-2026 (v0.99.0)

Vier dingen die de nacht met de schaduw liet zien, en de eigenaar: "bouw alles maar."

- **Zo weer verder** (`DOORLADEN_BINNEN`, vijf minuten, in `_keep_alive`). Het vasthouden liep
  om 01:58:57 af, een minuut voor het blok van 02:00; de auto stond die minuut stil en moest
  daarna weer gewekt worden. Begint het volgende laadblok zo, dan laadt hij tot dan door op de
  laagste stand ("Om 02:00 begint het volgende laaduur, dus hij laadt tot dan door"). Daarvoor
  draagt een besluit om te wachten nu het begin van dat blok (`starts_at`, net als de vaatwasser).
- **Een rest van niets is klaar**: onder `SCHIJF_MINIMUM` (tien wattuur) kiest `goedkoopste`
  niets meer, en dan hield hij op 24-09-2026 om 02:48 een minuut 6 A vast met "het is nu niet
  het goedkoopste moment" voor een auto die op zijn doel stond (`_decide`).
- **Afronden en niet afkappen**: "staat op 92%" en "ging naar 93%" stonden in één verslag.
  `klaar_zin` en de meldingen in coach.py ronden nu af, net als `_beurt_cijfers`.
- **Het plafond telt de zekering bij een auto die niets neemt** (`_bijhouden`). Vroeg de coach
  het volle plafond, dan telde wat er liep; bij een auto die klaar is of niets neemt was dat nul,
  en na "klaar" zakte het van 12 naar "gemiddeld 7 A over". Een paal die tegengehouden wordt
  (de Equalizer) telt nog steeds wat er liep.

Proef 69 in test_planner.py, proef 108 in test_coach.py.

## Het merk van de auto, en een Tesla die slaapt

Sinds 22-09-2026 (v0.76.0) heeft een autoprofiel een merk: Ford of Tesla
(`CAR_BRANDS` in devices.js, `brand` in `_CAR` in websocket.py). De eigenaar:
"als je 1 van die selecteert kan je de naam invullen en komen de juiste
invulvelden tevoorschijn." Een nieuwe auto begint dus met alleen de keuzelijst;
een profiel van voor er merken waren (leeg merk, wel een naam of een accu)
houdt zijn velden. Een Ford heeft de velden die er al waren; een Tesla krijgt
er twee dingen bij.

**Een Tesla slaapt als hij niet laadt en meldt dan geen accustand.** De
eigenaar: "daardoor krijg ik telkens een melding van tesla meldt al 10 min
niks." De Tesla-integratie heeft een knop "Wake up"; die staat in het profiel
als `wake_entity`, en de accustand van een auto mét wekknop staat niet in de
sensorwacht (`_sensoren`): slapen is zijn aard, geen storing. Hoe de coach
aan de accustand komt kiest de bewoner (`wake_mode`, `WAKE_MODES`):

- **Handmatig opvragen** (standaard, het zuinigst): op de laadpaalkaart staat
  de knop "Accustand opvragen" (`data-wake` in overview.js,
  `domotiapp_coach/coach/wake`, `async_wake` in coach.py), die op de wekknop
  drukt; de sensor komt daarna vanzelf binnen.
- **Elk uur wakker maken**: staat hij stil en meldt hij niets, dan wekt de
  coach hem hooguit eens per `WEK_INTERVAL` (`_async_auto_wekken`). Met de
  waarschuwing erbij dat elke keer wakker worden accu kost en de auto uit zijn
  diepe slaap houdt.

**Bij het inpluggen wekt hij hem altijd één keer**, in beide standen
(`_kabel_erin`): zonder accustand laadt de coach niet blind (eis 6) en wacht
hij op de bewoner, en dat is precies het moment waarop de auto het zelf kan
zeggen. Daarna niet meer, tot de kabel er weer uit en in gaat. De eigenaar:
"wekken bij inpluggen is goed."

**Een Ford houdt zijn melding, maar pas na een uur.** De eigenaar: "alleen wil
ik wel een melding ontvangen bij de ford als ik niks krijg; bij ford zet dat
maar op een uur polling." De accustand van elke auto zonder wekknop staat dus
gewoon in de sensorwacht, met `SENSOR_STIL_AUTO` (een uur) in plaats van
`SENSOR_STIL` (tien minuten): een auto-integratie haalt zijn stand eens per
zoveel tijd op, en een auto die stilstaat verandert niet. Proef 41 in
test_coach.py meet dat (59 minuten niets, 61 wel), scenario
`klantwoning-accustand-weg` is daarvoor vijf kwartier geworden. Proef 82 in
test_coach.py (de sensorwacht, handmatig nooit uit zichzelf, elk uur op 0, 60
en 120 minuten en niet vaker, niet als de sensor iets zegt, één keer bij het
inpluggen, de knop), en het formulier in test_rapport.mjs. **Nog niet aan een
echte Tesla gehangen.**

**Het laadverslag in de zinnen van de andere apparaten** (v0.101.0): de herkomst
("6,2 kWh kwam van je zon, 3,0 kWh uit je thuisbatterij en 21,9 kWh van het net
voor € 6,72", `_herkomst_zin`), met het bedrag alleen voor het net (`net_eur`, tot
dan het betaalde inclusief de zon tegen de terugleverprijs), en daarna wat de beurt
bespaarde met dezelfde maat als Bespaard (`_beurt_bespaard`). Proef 97 en 113.

**Het verslag is vier korte regels** (v0.102.1). De eigenaar op 30-09-2026, met
het verslag van die middag op zijn telefoon (vijf zinnen, 330 tekens): "deze tekst
is veel te lang, moet korter en overzichtelijker. Op de telefoon past die melding
niet." Sindsdien, voor de paal, de vaatwasser en de boiler (`_verslag` in coach.py,
de regels gescheiden door een regeleinde en elk met een punt erachter):

```
De blauwe bus geladen van 44 naar 80%.
16,4 kWh, 12:01 tot 13:41.
1,5 kWh zon, 14,9 kWh net (€ 3,71).
Bespaard € 0,080.
```

Een auto die tot 100% laadt heet nog steeds vol: "De blauwe bus is vol, van 30
naar 100%." Wat eruit ging: "aan Laadpaal" bij een auto met een eigen naam (`_wie`; zonder
naam en bij een gast staat de paal er nog bij), "en verder hoefde hij niet", de
losse zin over de accustand (die staat nu in de kop, `_accu_verloop`), waar de
tijd bleef ("Sinds de kabel erin ging is er 239 minuten naar wachten op een
goedkoper uur gegaan"; `_waarom` staat alleen nog in de melding dat de auto te
laat is), en bij Bespaard de uitsplitsing in zon en wachten en de uitleg over
salderen. Die uitsplitsing staat in het paneel onder Bespaard. Een auto die onder
zijn doel stopt houdt zijn volle zin ("laadt niet verder en staat op 74%. Mogelijk
staat er een laadgrens in de auto."), want dat is een afwijking. Afkoppelen:
"De blauwe bus is afgekoppeld om 19:12." en dan "4,2 kWh sinds 19:00, van 44 naar
61%." Proef 15, 97, 113 en 116.

**De tip over de lastbewaker alleen zolang de coach wil laden** (v0.102.1). De
eigenaar op 30-09-2026 kreeg "Je lastbewaker geeft op dit moment 15 A vrij en je
lader kan 16 A" als melding, 24 minuten nadat de auto op zijn doel stond: "waarom
krijg ik deze melding als de auto al vol is?" `_bewakertip` keek alleen naar die
twee getallen. Nu alleen bij een besluit dat laadt (`decision.charge` in `_one`);
proef 123.

**En hij gaat niet naar de telefoon** (v0.102.2). Dat de lastbewaker het tempo
bepaalt is uitleg, niets dat de bewoner moet oplossen: de tip staat op de kaart
en in de geschiedenis, als gewone melding (`telefoon=False` in `_one`). Een
netmeting die wegvalt en een fase-instelling die niet klopt blijven kritiek.
Proef 127.

**Omhoog alleen als de hoogste meting van het venster ook past** (v0.102.2). De
eigenaar op 30-09-2026, snelladen op 16 A aan 3x25 A met een lastbewaker, en een
apparaat van zo'n 10 A op één fase dat om de tien tot twintig seconden aan en
uit ging. De coach zakte voor de zekering naar 13 en 12 A, en ging een minuut
later terug naar 16: om 12:46:28 stond die fase op 10 A, twaalf seconden later
weer op 21, en met de auto terug op 16 A daarna telkens op 24 A. Vier keer in
een kwartier: 16, 13, 12, 16.

Twee dingen maakten dat. De ronde na een stap omlaag rekent met wat de sensor op
dat moment zegt (`_daling` in `_gladde_fase`: de metingen van ervoor dragen de
oude stroom van de paal), en dat is bij zo'n apparaat de helft van de tijd een
dal. En de mediaan zelf valt bij een last die aan en uit gaat alle kanten op:
een meter die hele ampères meldt geeft alleen de wissels door, en dan telt hoog
even vaak als laag.

Omlaag blijft op de mediaan gaan, want één sample dat nergens bij hoort mag een
laadbeurt niet knijpen (de nacht van 30-08-2026). Omhoog niet
meer: wat er boven de staande limiet bij zou komen, komt er alleen bij als het
ook past naast de hoogste meting van de laatste anderhalve minuut
(`ruimten_nu` in planner.py, `phase_peak_amps` in `Grid` en `Circuit`,
`_fase_piek` in coach.py). Nooit lager dan wat er al stond. Alleen voor een paal
die laadt en zijn limiet teruggeeft (`dynamic_limit`, bij een Easee en bij een
Alfen); een beurt die begint telt zoals altijd. Na een stap omlaag blijft hij
dus anderhalve minuut staan, en gaat het apparaat uit, dan is hij binnen
tweeënhalve minuut terug op vol. De luisteraar op de fasen bewaart daarvoor één
meting van vóór het venster: die zegt wat er aan het begin ervan stond.

In het virtuele huis (`puls-tijdens-snelladen`, met een meter die hele ampères
meldt en een auto die iets minder neemt dan de limiet, zoals de echte): 18 keer
terug naar 16 A in twintig minuten werd 1 keer zakken en 1 keer terug. In de
scenario's die er al waren verschoof alleen "vol om" met een of twee minuten,
in vier stuks met een oven, een warmtepomp of een Equalizer (`ford-bijkomen`,
`ford-oude-opslag`, `klantwoning-oven`, en `equalizer-knijpt` met vier cent
erbij). Proef 70 in test_planner.py, proef 128 in test_coach.py.

**Omlaag snel** (v0.218.0). In een klantwoning op 05-11-2026 laadde de auto op Snel, en om 14:56 kwam er bijna
8 kW bij. Fase 3 stond van 14:58:17 tot 14:59:13 op 35 A bij een grens van 30 A; om 14:59:10 zette de coach de paal
op 0 A. De meter meldde elke 14 s, en de mediaan over anderhalve minuut had pas na ongeveer de helft van het venster
de meerderheid. Daarbij kwam de tweede meting boven de grens 14 s na de eerste, en `HURRY_INTERVAL` (15 s) hield de
extra ronde tegen.

Nu telt een fase omlaag ook zo hoog als hij volgehouden is (`_fase_volgehouden` naast de mediaan in `_gladde_fase`):
- twee metingen na elkaar (`FASE_BEVESTIGD`): het laagste van die twee. De enkele uitschieter van 30-08 (10, 27, 10)
  telt zo niet.
- of één meting die al twee keer het gewone tempo van zijn meter staat (`FASE_STAAT`, het tempo per sensor in
  `_fase_tempo`). Een meter met hele ampères meldt een stand die blijft niet opnieuw, want Home Assistant geeft
  alleen een wissel door; in een klantwoning stond 11 A er zo tien seconden zonder melding. Eén tussentijd telt niet,
  dus de uitschieter van 30-08 ook hier niet.

De meting die het bevestigt krijgt altijd een ronde, ook binnen `HURRY_INTERVAL`, en de eerste meting boven de grens
zet een klok die na twee tussentijden nog eens kijkt (`_fase_klok_zetten`). Omhoog blijft zoals hierboven. Het tempo
staat alleen in het geheugen: na een herstart is het er binnen een paar metingen weer, en tot dan telt de mediaan,
of met minder dan drie metingen wat de meter nu zegt.

Gemeten in vier woningen: een meter elke 14 s met drie decimalen, een elke 5 s met drie decimalen, en twee met
hele ampères (alleen de wissels). In het virtuele huis (`zekering-sprong`, een meter van 14 s, twee keer
6 kW erbij tijdens Snel): 70 s boven de zekering per sprong werd 28 s. Met hele ampères
(`zekering-sprong-hele-amps`) was het al 5 s en bleef het 5 s. `warmtepomp-nacht` werd er goedkoper van: de coach
staat korter onterecht op 0 A, meet meer ruimte over, en begint om 23:05 op het goedkopere uur in plaats van om
22:06 (€ 10,20 tegen € 10,30, 52 wissels tegen 58, vol om 05:43). Het virtuele huis heeft daarvoor een echte klok
voor `async_call_later` gekregen. Proef 262 in test_coach.py.

**Eén meting is geen sprong, ook niet met te weinig punten** (v0.221.0). In een klantwoning in de nacht van 12 op
13-11-2026 laadde de bus met haast (klaar om 07:00, aangesloten om 00:38 op 20%). De meter meldde elke 10 s hele
ampères, en fase 3 stond minuten achter elkaar op 16 à 17 A. Om het half uur trok een last in huis één meting lang
ongeveer 9 A extra op die fase: 26 A om 03:03:23, 17 A om 03:03:33. Twee seconden na die ene meting zette de coach de
paal van 16 op 9 à 11 A, twaalf keer die nacht (01:10, 01:35, 02:02, 03:03, 03:34, 04:04, 04:34, 05:05, 05:36, 06:28
en daarna). Na twee minuten ging hij terug naar 16, maar de Ford klom pas tien minuten later weer op naar 9 kW. Om
07:00 stond de bus op 91%.

De oorzaak: met minder dan drie metingen in het venster telde `_gladde_fase` wat de meter nu zegt, rauw. Een fase
die blijft staan komt niet opnieuw binnen, dus een rustige fase had er maar één: de uitschieter zelf. Daar ging
v0.218.0 dus langs. De werkbon dacht eerst aan de batterij, die ernaast van het net laadde. Die hing op L1 en week
voor de paal zoals bedoeld (`_batterij_wijkt`); tussen de dips stond de paal gewoon op 16 A.

Nu:
- **de stand van daarvoor telt mee als de vorige meting.** Die stond er tot de uitschieter, dus omlaag gaat het pas
  na twee metingen of een stand die blijft staan, net als met de mediaan. Zonder iets van daarvoor (na een herstart)
  telt de meting zelf: voorzichtig.
- **het tempo is dat van de meter, niet van één fase** (`_meter_tempo`, de meters uit `_watch_phases`: de drie van de
  hoofdaansluiting samen, elke groep apart). Een rustige fase leert anders geen tempo, of een te traag: de tijd tussen
  twee wissels. Kent geen fase van de meter een tempo, dan telt de meting zelf, zoals voorheen.
- **een stand telt na anderhalf tempo** (`FASE_STAAT` van 2 naar 1,5). Staat een meting een tempo lang zonder wissel,
  dan was de volgende meting er al en zei die hetzelfde; de halve tussentijd is speling. De uitschieters stonden 9 à
  10 s bij een meter van 10 s, onder de 15 s.

In het virtuele huis (`uitschieter-hele-amps`, deze nacht nagebouwd met een herstart om 03:00 en een auto die na een
verlaging pas na tien minuten terugkomt): elf keer omlaag werd één keer, bij de herstart, en de bus is om 05:55 vol in
plaats van om 06:20 (zonder uitschieters 05:59). Een echte sprong met hele ampères (`zekering-sprong-hele-amps`) staat
nu hoogstens 15 s boven de zekering in plaats van 5: de eerste meting telt niet meer alleen, en het huis rekent in
stappen van 5 s; in het echt is het anderhalf tempo plus een seconde. Proef 266 in test_coach.py.

**Waarom hij minder vraagt dan hij kan** (v0.102.2). Diezelfde middag stond er
tien minuten "Snelladen staat aan, dus hij laadt op 14 A, ongeacht de prijs" bij
een paal van 16 A. Wat hem op 14 hield was de rail van `ceiling_amps`: de paal
gaf 13 A door, de auto nam dus meer dan een ampère minder dan er gevraagd was
(`meter_loopt_achter`), en dan vraagt de coach niet meer. `fuse_limited` kent
alleen de zekering, dus alles wat het plafond verder laag houdt viel in de zin
die zegt dat er niets aan de hand is. `plafond_zin` in planner.py geeft nu de
eerste reden die past: de zekering ("Meer past er nu niet onder je zekering"),
de lastbewaker ("Meer geeft je lastbewaker nu niet vrij."), de groep van de
lader ("Meer past er niet op de groep van de lader.") of de auto ("Hoger gaat
hij zodra de auto dat ook neemt."). Op vol vermogen blijft de zin zoals hij was.

**De rail heeft een einde** (v0.113.1). Een auto die blijvend meer dan een
ampère onder zijn limiet bleef, hield de limiet vast op wat er stond, ook als er
allang ruimte was; tot 12-10-2026 was dat alleen gemeld, op grond van de
afspraak van 26-08-2026. De eigenaar op 12-10-2026: "ja is goed". Nu houdt de
coach bij hoe lang de paal al onder zijn limiet blijft (`_achter_sinds` in
coach.py, `achter_s` in de meting). Langer dan de aanloop (`RAMP_MINUTES`, drie
minuten: daarna zegt de meting wat de beurt doet) is het geen naijl meer maar
de auto, en dan rekent het plafond met wat de paal zelf meet. Elke stap omhoog
begint de klok opnieuw, want daarna loopt de meter echt even achter. De naijl
na een stop blijft zoals hij was. Geen nieuw getal, en de marge is
onaangeroerd.

Het was ook een kwestie van veiligheid. Zolang de rail stond rekende de som de
paal de limiet toe in plaats van wat hij trok, dus het huis 1,5 A lichter dan
het was. Scenario `auto-neemt-minder` (snelladen, 3x25 A, de auto neemt 1,5 A
minder, een oven van 2,5 kW op de eerste fase van 12:15 tot 12:30): vóór
v0.113.1 zakte hij naar 12 A en bleef daar de hele beurt, met de zware fase op
22,9 A tijdens de oven, boven de zekering min de marge (22). Nu zakt hij naar
10 A, staat die fase op 20,9 A, en om 12:31:45 is hij terug op 16 A. Proef 73
in test_planner.py, proef 149 in test_coach.py.

## De accustand op de kaarten (v0.101.6)

De eigenaar op 29-09-2026: "Ook wil ik op de laadpaalkaart de batterijstand van de
auto zien als die in HA staat, en de accu kWh van de batterij, nu zie ik alleen het
percentage." De laadpaalkaart kreeg tot nu alleen een invulveld voor een auto
zonder eigen sensor; een auto met een sensor stond er niet op.

Nu staat er "Accu auto: 68 % · 13,4 van 19,7 kWh" (`deviceDetails` in
data-source.js, `gekozenAutoMetStand` en `accuTekst`), voor de auto die op de
kaart gekozen staat, en zonder keuze de eerste, net als de keuzelijst (`carsFor`).
Een gast en een auto zonder sensor krijgen geen regel; die laatste vraagt zijn
stand op de kaart zelf. In v0.101.6 bleef de Ford staan als de gast gekozen was
(de gast zit niet in `device.cars` maar komt er in `carsFor` bij); de eigenaar:
"hij moet de accu tonen van de auto die geselecteerd is" (v0.101.7). Zonder bekende accu blijft het bij het percentage. De
thuisbatterij kreeg dezelfde vorm, "Accustand: 39 % · 5,7 van 14,5 kWh", met de
inhoud uit haar sensor of zoals ingevuld. Bij de eigenaar stond de Ford die dag op
0 % (15 → 14 → 2 → 0 % op 28-09 tussen 15:44 en 17:01); dat is ook wat de coach
gebruikt, dus dat staat er. Proeven in test_rapport.mjs.

## De laadbeurt en de actieradius op de kaart (v0.106.0)

De bewoner van de eerste woning op 01-10-2026, met een schermafdruk van de
laadpaalkaart: "'Deze sessie - x kWh', of 'geladen deze laadbeurt' ... Evt + x% of
+ x km als extra toevoeging. Op die manier weet je dat er tijdens de huidige sessie
al daadwerkelijk is gebeurd." Even later: "Of 'laatste sessie' oid. De waardes
zouden kunnen blijven staan, totdat een nieuwe laadbeurt wordt gestart." En over
"Accu auto 28 % · 21,8 van 78,0 kWh": "Ik denk dat de meeste consumenten dat niets
zegt ... Omdat je het percentage en de beschikbare range weet, kun je de max range
laten berekenen. Dus 'accu auto - 28% - 138 van 493 km'."

**De laadbeurt.** De coach geeft in zijn besluit `session` mee: `active`, `kwh`,
`soc_start`, `soc_end`, `soc_estimated` (`_beurt_kaart` in coach.py). De kWh zijn
die van het verslag (`_geladen`), de procenten die van `_accu_verloop`, zodat kaart
en melding hetzelfde zeggen. Op de kaart (`laadbeurtRegels` in data-source.js):

- kabel erin: "Deze laadbeurt: 4,2 kWh · +5% · +25 km", of "nog niets" zolang hij
  wacht. Een nieuwe kabel is een nieuwe beurt, ook voor er stroom loopt: dat is
  precies wat de bewoner wilde zien.
- kabel eruit: "Laatste laadbeurt: 20,4 kWh · +26% · +128 km". Die blijft staan tot
  de volgende beurt; een kabel die erin en eruit gaat zonder te laden (minder dan
  `BEURT_KAART_MIN_KWH`) laat hem staan.
- na een herstart van Home Assistant komt de laatste uit de opslag van de beurten
  (`_async_beurten_laden`, `_beurt_kaart_uit`). Elke beurtregel heeft daarvoor
  `charged_kwh`, `soc_start`, `soc_end` en `soc_estimated` naast de kWh van het
  geld. Een regel van vóór v0.106.0 geeft alleen de kWh van het geld.

Geen procenten bij een geschatte stand (een opgegeven stand plus de teller van de
paal): dan zegt de kWh al alles. `soc_end` is de bijgetelde stand (`_soc_bijgeteld`),
dus net als in het verslag soms een paar tienden boven de sensor; de kaart rondt af.

**De actieradius.** Een auto kan in zijn profiel een sensor voor de actieradius
krijgen (`range_entity`, het filter `distance` in de entiteitkiezer). Dan staat er
"Accu auto: 28% · 138 van 493 km" (`actieradius`, `radiusTekst`). De volle radius
is radius gedeeld door procent, twee metingen van de auto zelf; een opgave van de
fabrikant of een aangenomen verbruik per kilometer is er niet. Alleen vanaf
`RADIUS_MIN_PROCENT` (10%): de accustand komt in hele procenten, en op 5% kan dat
de volle radius tien procent laten schuiven. Daaronder "6% · 30 km". Eenheden km,
mi en m; een andere eenheid telt niet en dan blijft het bij de kWh. De kilometers
van een beurt zijn de procenten erbij maal wat één procent nu waard is. Zonder
sensor blijft de regel zoals hij was. De coach zelf leest de radius niet (proef 132).

Gemeten in de preview op 390, 320 en 280 px: geen overloop; op 280 lopen beide
waarden over twee regels, zoals "Reden geen stroomvraag" erboven. Proeven: 132 in
test_coach.py, drie in test_rapport.mjs.


## Een ronde zonder fasemeting laat de gemeten fase staan (v0.106.1)

In de eerste woning op 03-10-2026, van 12:29 tot 12:53: een Tesla met een driefasig
profiel aan een Alfen die op "1 Phase" stond, modus Zon, 4,0 tot 4,3 kW over. De
limiet ging om de paar minuten van 13 naar 6 A en terug (12:29:18 13, 12:35:18 6
"4,3 kW zon over", 12:38:18 13, 12:42:18 6 "3,9 kW, met 0,3 kW van het net erbij",
12:45:18 13, 12:53:18 6). Op 6 A slokte de thuisbatterij de rest op, 2,5 kW. De
bewoner: "blijft op en neer pendelen."

De fasemeting (`_measured_phases`) gebruikt vermogen en stroom alleen als ze binnen
`FASEMETING_VERS` (10 s) van elkaar gemeld zijn. De integratie alfen_modbus pollt
elke 30 s en schrijft een sensor alleen als zijn waarde verandert; het vermogen
schommelt met de spanning, maar de stroom bleef soms gelijk (13,09 om 12:34:46 en
12:35:16). Dan was de stroom 30 s ouder dan het vermogen en zei de meting niets.
`_fasen_stabiel` wiste daarop de gemeten fase, `phases_measured` viel weg, en de
coach rekende met de drie fasen van het profiel: 4,3 kW is op drie fasen 6 A. Drie
ronden later mat hij weer één fase. `last_reported` helpt hier niet: nagemeten om
13:00, een gelijke waarde schuift ook die niet op.

Nu laat een ronde zonder bruikbare meting de stand van deze beurt staan, en de
teller ook. Alleen een andere meting, drie ronden lang, of een nieuwe beurt zet hem
om. Een meting die weifelt (een andere uitkomst) zet de teller zoals altijd op nul.

In het virtuele huis (`Paal.stroom_meldt_wissel`, met de schommeling van de stroom
zoals die middag gemeten, `STROOM_RUIS`): `alfen-een-fase-zon` met v0.106.0 16 en 6 A
om de zeven minuten en vol om 16:25, nu de hele middag 16 A en vol om 13:32, gelijk
aan `alfen-een-fase-zon-vers` met een stroom die elke ronde meldt (13:31). Proef 133
in test_coach.py, voor een Easee en een Alfen. Een Alfen met het vinkje Fasen
wisselen gebruikt deze meting niet (v0.104.0); in de eerste woning staat dat vinkje
sinds 03-10-2026 13:08 aan.

## De klantwoning nagelopen, 30-09 tot 10-10-2026 (v0.108.1)

Vier dingen uit de recorder en de meldingengeschiedenis van tien dagen, met twee
laadbeurten van de Ford (04/05-10 en 09/10-10).

**De groep van de paal is de laagste van twee grenzen** (`_groep_amps` in coach.py,
veld `circuit_max` in devices.js). Een Easee kent een dynamische en een vaste
circuitlimiet en houdt zich aan de laagste. In de klantwoning stond de dynamische
sinds 30-09 op 40 A, de vaste op 16 A, en het veld "Dynamisch limiet stroomcircuit"
wees naar de dynamische; op 06-09-2026 stond die nog op 16. In de nacht van
10-10-2026 koos de Easee na een 0 A van de coach (de zekering, door iets van 2,2 kW
op L3) om 00:41:20 zelf één fase, de Ford trok om 00:43:52 16,83 A op een limiet van
16, de coach rekende met 40 A in plaats van 16 (`circuit_ceiling`), en om 00:50:50
hield de paal ermee op: de Ford in storing, net als op 06-09. Het nieuwe veld
"Maximale limiet stroomcircuit" is de vaste grens; zonder dat veld blijft het zoals
het was. Proef 136 in test_coach.py.

**Na "laadt niet verder" komt er nog een verslag als hij toch vol wordt.** De Ford
ging om 00:51:54 in storing op 36% (`elvehcharging` FAULT), de herstart van de coach
om 00:55 deed niets, en om 01:22:01 begon hij uit zichzelf weer: 27 minuten na de
herstart. Om 01:10 kwam "laadt niet verder en staat op 36%. Mogelijk staat er een
laadgrens in de auto ... zonder gevolg", en toen hij om 06:48 vol was kwam er niets,
want "vol" stond al in `gemeld`. Gaat de auto na zo'n verslag weer laden, dan gaat
die vlag eraf (`niet_vol` in de sessie, `_async_verslag`), en het verslag van daarna
zegt niet "zonder gevolg". De zin noemt nu ook een storing. Scenario
`ford-storing-traag` (`storing_herstel_min=27`).

**Wat de auto hoger aanneemt kon hij lager ook** (`_tempo_weerleggen`). Op
04-10-2026 leerde de coach 5,98 kW voor 50 tot 60 procent, bij 59,7%: de Ford
startte op 6 A, ging na negen minuten naar 8,7 A en pas na negentien naar 13,2 A.
Om 15:36:30 nam hij 9,1 kW op 61%, in de volgende band, en weerleggen kon alleen
tussen 59,7 en 60%. Nu vervalt elke band tot en met de huidige, gemeten bij een
lagere of gelijke stand, zodra de auto twee ronden duidelijk meer neemt. Een band
erboven blijft. Proef 138, en proef 71 aangepast (daar bleef een lagere band staan).

**Wat er toen niet veranderde: het tempo bovenin gold voor de hele band.** Band 9
stond op 1,57 kW, gemeten bij 99,5%. `_uren_met_afbouw` rekende daarmee voor 90 tot
100 procent, 4,4 uur, terwijl de Ford op 10-10 van 95 naar 99% in zestien minuten ging
en het laatste procent 66 minuten duurde. Op 05-10 greep de klaar-tijdregel daardoor
om 00:51 in in plaats van op 02:45 te wachten; vol om 02:41, € 0,22 duurder dan het
optimum. Toen nog zo bedoeld; zie hieronder.

## De afbouw bovenin: het gemiddelde vanaf waar hij remt (v0.128.0)

In de eerste woning op 16-10-2026, met de auto op 13 A driefasig en klaar om 08:00.
Om 20:17:40 sloeg de klaar-tijdregel aan ("Nu doorladen, anders is de auto om 08:00
niet vol") en hij laadde de hele avond voor € 0,38 tot € 0,40, terwijl het plan op
de kaart pas om 01:00 begon. De eigenaar om 21:33: "Sterker nog, hij is NU aan t
laden tegen 0,394."

De oorzaak was band 9: 1,69 kW, geleerd op 10-10-2026 om 06:12:20 vlak voor 100%.
Daarmee rekende de som 8,2 kWh / 1,69 = 4,85 uur voor 90 tot 100 procent, samen 9,31
uur. Gemeten op 10-10 (de recorder van de paal):

| tijd | accustand | vermogen | stroom |
|---|---|---|---|
| 05:03:49 | 90% | 9.159 W | 13,15 A |
| 05:33:49 | 96% | 9.157 W | 13,13 A |
| 05:43:49 | 98% | 7.709 W | 11,01 A |
| 05:53:49 | 99% | 4.053 W | 5,87 A |
| 06:12:20 | | 1.611 W | 2,45 A |
| 06:13:49 | 100% | 0 W | 0 A |

Van 90 naar 100 in 70 minuten, 7,74 kWh aan de stekker. De eigenaar: "ik wil een
gemiddelde hebben en niet de laagste band kiezen."

**Per band nu twee dingen: het gemiddelde van de remronden (`kw`) en de accustand
waar het remmen begon (`van`).** `_uren_met_afbouw` rekent tot `van` met wat de paal
geeft en daarboven met het laagste van paal en gemiddelde (`Car.tempo_vanaf`). Een
gemiddelde over de hele band had afgehangen van wat de paal toen gaf: gemeten op één
fase en later op drie (een Alfen die wisselt) rekende het dan veel te traag. Zo niet:
op één fase (3,2 kW) neemt de auto tot 99% alles, en de afbouw van 3,6 kW maakt dan
niets uit. Met de getallen van 10-10 wordt het 1,17 uur tegen 1,14 gemeten (proef 76
in test_planner.py).

- **Een remronde telt pas als de volgende er ook een is**, en dan telt de eerste
  alsnog mee (`_tempo_vorig`). Hetzelfde tempo hoeven ze niet te geven: een auto die
  afbouwt zakt soms meer dan `TEMPO_SPELING` per minuut.
- **Hij schrijft als het gemiddelde `TEMPO_STAP` (0,1 kW) verschuift**, de grens een
  halve procent of de meting een procent hoger komt (`_tempo_te_schrijven`). Het
  bewaarde kan dus tot 0,1 kW naast het laatste gemiddelde liggen.
- **Een meting die minder hoog in de band kwam vervangt er geen die hoger kwam**
  (`TEMPO_BEREIK`, een procentpunt): een beurt tot 98% weet niet wat er tussen 98 en
  100 gebeurt.
- **Rijen zonder `van` vallen eruit**, bij het lezen (`_tempo_uit`) en bij het opslaan
  (`_tempo_klopt` in storage.py). Dat zijn de laagste punten van daarvoor. De volgende
  beurt door die band meet het opnieuw; tot dan rekent de som die band op de paal, en
  daar is het uur reserve voor.
- **Weerleggen blijft** (`_tempo_weerleggen`): binnen een band loopt het tempo alleen
  af, dus wat de auto na de meting duidelijk meer neemt dan het gemiddelde, kon hij
  tijdens de meting ook.

**En de tijdlijn zegt het als de klaar-tijdregel laadt** (`_doorladen` in planner.py,
`doorladen` in `_tijdlijn`). Tot nu toe rekende de tijdlijn dan gewoon de goedkoopste
uren en stond er "Wachten, duurder dan wat hij nodig heeft" boven een paal die laadde.
Nu laadt de tijdlijn vanaf nu op het plafond tot hij vol is, en komt "vol rond" uit
dezelfde som als de regel (`hours_needed`, met de afbouw). De batterij leest die
blokken ook (`_auto_laden`). Proef 77 in test_planner.py, 163 en 164 in test_coach.py;
scenario's `afbouw-bovenin` en `afbouw-bovenin-oud` (begin 00:02 tegen 23:29, € 10,98
tegen € 11,14, optimum € 10,92).

**Een stille paal is geen stille meter, en het wordt één keer gezegd** (`_nettip`,
`_getipt`). Van 25-09 15:00 tot 27-09 22:00 had de Easee geen vermogen; de slimme
meter liep gewoon door (tarief 1 van 52.791,9 naar 52.837,6 kWh). De coach meldde
"De coach kan je netmeting al ... minuten niet lezen", als kritiek, en elke minuut
opnieuw: 2.540 keer, tot "3279 minuten", omdat een paal zonder kabel elke ronde wiste
wat er al gezegd was. Nu noemt de tip de laadpaal als het diens vermogen is dat
ontbreekt (`_net_stil_wat`), en blijft een stilte gemeld tot hij voorbij is, ook
zonder kabel. De vloed duwde ook alles van voor 26-09 uit de geschiedenis
(`MELDINGEN_MAX`, 3.000). Proef 137.

## Een stop die de paal nog niet volgt is geen nieuwe beurt (v0.108.3)

Bij de eigenaar op 11-10-2026, met de bus op een vast contract en klaar om 06:00.
Om 13:35:46 viel de zon weg en hield de coach de paal tien rondes vast op 6 A
(`_keep_alive`, `STOP_ROUNDS`); om 13:45:46 besloot hij te stoppen tot 20:00 ("Hij
wacht tot 20:00. Elk uur kost hetzelfde ..."). Een stop wist het begin van de beurt
(`_since` in `_one`). De Easee zette de 0 A pas om 13:47:00 door, dus de ronde van
13:46:46 zag nog "charging", zonder begin, en dan werd "nu" het begin: "Net begonnen
met laden, dus hij houdt het nog even vol op de laagste stand", 6 A naar de paal.
Die 6 kwam niet meer aan (om 13:47:02 `awaiting_start`, en de ronde daarna zei weer
0), maar was hij na de 0 aangekomen, dan had de bus nog tien minuten van het net
geladen en had het daarna opnieuw gekund.

Nu krijgt een paal die laadt zonder begin alleen een begin als het laatste wat de
coach stuurde geen stop was. Een paal die na een stop uit zichzelf weer gaat laden
valt eerst uit `charging` en krijgt dan wel een nieuw begin, zoals altijd. Proef 141
in test_coach.py: met v0.108.2 "Net begonnen" en 6 A in de ronde na de stop, nu 0.

## Home Assistant gaat uit: daarna besluit de coach niets meer (v0.108.4)

Bij de eigenaar op 11-10-2026, bij het installeren van v0.108.3. De bus stond tot 20:00
stil (de 0 A had een houdbaarheid tot dan), de batterij deed zelf nul op de meter.

| tijd | wat |
|---|---|
| 14:41:40 | `homeassistant_stop`: `_async_bij_stop` zet de batterij op 0 W in de externe modus (v0.96.0) |
| 14:41:40 | de slimme meter valt weg, de integraties gaan één voor één uit |
| 14:41:46 | de gewone minuutronde draait nog: "Batterij doet zelf nul op de meter" en "Laadpaal: laden op 16 A ... om hem wakker te maken" |
| 14:41:47 | de Easee neemt 16 A aan; 14:42:12 `charging`, 14:42:44 10,8 kW |
| 14:42:32 | de batterij, terug in zijn eigen stand, geeft 3,45 kW aan de auto |
| 14:43:14 | de coach is terug, neemt de batterij over; 14:43:20 de paal op 6 A |

Waarom die ronde zonder meter tot laden besloot is niet nagegaan: de besluitenlogger
was om 14:41:41 al weg, en in het nagebouwde Home Assistant besluit de coach zonder
meter gewoon te wachten. Het hoeft ook niet: na `homeassistant_stop` hoort de coach
helemaal niets meer te besluiten. Nu zet `_async_bij_stop` `_stopt`, wacht hij een
ronde of een stap van de regelaar die al liep af (`STOP_WACHT_STAPPEN`), en doen
`_tick` en `_async_regel_tik` daarna niets meer. Bij een herstart zonder ronde in die
paar seconden (12:03 en 12:28 die dag) ging het al goed. Proef 142 in test_coach.py:
met v0.108.3 na het afsluiten nog 0 W, `self_consumption` en een limiet naar de paal,
nu niets.

Na de herstart zag de coach een paal die al laadde, en dat is een herstart midden in
een beurt (`_hervat`): 14:43:20 6 A ("Er is 0,2 kW zon over ..."), 14:44:15 "Net
begonnen met laden, dus hij houdt het nog even vol". Dat gedrag is bewust (v0.98.0);
het begin lag hier alleen bij de coach zelf.

## Een kruimel zon opent bij een vast contract geen uur van het net (v0.109.0)

Bij de eigenaar op 11-10-2026: vast contract met salderen, de bus op 42% om 15:22,
klaar om 06:00, een middag met weinig zon. De thuisbatterij deed zelf nul op de meter
en laadde in zijn eigen stand 510 W van het dak; voor de coach was dat zon voor de
auto (de auto gaat standaard voor). In `schijven` maakt elke gemeten zon in het lopende
uur een vloerschijf ("wat zon, aangevuld tot de ondergrens van je paal"), en bij een
vast contract is die altijd net iets goedkoper dan een netuur na 20:00. Dus:

| tijd | wat | zon in het blok | totaal |
|---|---|---|---|
| 15:22 | bus wekken op 16 A, laden tot 16:17 | 0,29 kWh | 2,6 kWh |
| 16:06 | "Er is 0,0 kW zon over. Met de ondergrens ... goedkoper" | 0,03 kWh | 3,71 kWh |
| 17:05 | opnieuw wekken, laden tot 17:22 | 0,016 kWh | 3,77 kWh |

Na het overnemen van de batterij was die zon weg (de meter zag 3,6 kW afname), en
dan hield "Net begonnen met laden" hem nog tien minuten vast. Scheelde per uur een
paar tienden van een cent, tegen de avondregel (eis 4) en de eigen reden om op 20:00
te wachten.

De regel van 17-09-2026 (`ZON_AANDEEL`: een uur dat voor minder dan een kwart op zon
draait is geen zonuur) gold alleen voor komende uren; het uur van nu liet hij bewust
vrij, want "een meting is nooit een gok" (de som van 30-08-2026, 0,9 kW op een
driefasige paal). Nu geldt hij bij een vast contract vóór de avond ook voor het uur
van nu. Voorgelegd met drie opties; eerst stelde ik "Zon: beginnen vanaf" van de paal
(90%) voor, maar dat liet een driefasige auto op een gewone zonnige dag met 2 à 3 kW
over helemaal niet meer op zon laden (proef 30 in test_planner.py). De eigenaar koos
"25%, je regel van 17-09". Het geval van 30-08 (22%) valt er daarmee net onder: met
salderen ongeveer 5 cent per uur, zonder ongeveer 21 cent. Bij een dynamisch contract
en na 20:00 verandert er niets.

Scenario `vast-kruimelzon` (salderen, zwakke middagzon, de batterij doet zelf nul op
10%, driefasige bus op 40% om 15:00): met v0.108.4 4 wissels, 1,1 kWh zon en 12,0 kWh
van het net, € 3,62, 10,9 A op de zwaarste fase en de batterij twee keer van stand
gewisseld; nu 2 wissels, alles na 20:00, € 3,68 (gelijk aan het optimum), 7,4 A.
Proef 30 en 72 in test_planner.py.

De zin "Er is 0,0 kW zon over" laat het getal weg als het in een tiende kW op nul
uitkomt. Bij een vast contract vóór 20:00 kan dat nu niet meer voorkomen.

## De laadpaalkaart en de coach: entiteiten per paal (v0.111.0)

De eigenaar op 11-10-2026: een laadpaalkaart in DomotiApp Lovelace "met een afbeelding
van de laadpaal en de noodzakelijke sensoren en aansturingsknoppen en instellingen zoals
schema", en "in de laadpaal kaart moet ook de batterij % komen van de auto". Hetzelfde
contract als de vaatwasser (contract 1, `entiteit.py`, zie docs/vaatwasser.md): een eigen
apparaat per paal (model "Laadpaal"), vaste `translation_key`s, en de kaart leest de
attributen, niet de tekst.

| entiteit | translation_key | wat |
|---|---|---|
| sensor | `coach` | state "Laadt op zon", "Wacht tot 20:00", "Vol", ...; de rest in de attributen |
| select | `modus` | `planning`, `snel`, `continu`, `zon`, voor deze beurt (`async_mode`); nog een keer de actieve kiezen gaat terug naar de voorkeur (v0.112.3) |
| switch | `pauze` | via de coach (`async_pause`), vervalt als de kabel eruit gaat |
| switch | `schema` | de planning met een klaar-tijd aan of uit |
| time | `klaar_om` | de tijd voor elke dag; `unavailable` zolang het schema per dag is |
| number | `laden_tot` | 10-100 %, stap 5, voor deze beurt (`async_target`) |
| number | `accustand` | 0-100 %, stap 1, invulvak: hoe vol de auto is als hij het zelf niet zegt (v0.117.0) |

Attributen van de sensor: `contract`, `type`, `stand` (`laadt_zon`, `laadt`, `wacht`, `vol`,
`geen_auto`, `pauze`, `storing`; `paal_stand`), `rule`, `amps`, `reason`, `brand`, `soc`,
`soc_geschat`, `actieradius_km` (uit de sensor in het autoprofiel, `_actieradius`; de coach
rekent er niet mee), `target_percent`, `doel_beurt`, `modus`, `modus_beurt`, `pauze`,
`expected_done`, `kwh_needed`, `plan` (de blokken van de tijdlijn met tijden met zone en de
prijs), `sessie` (`actief`, `begin`, `einde`, `kwh`, `kosten`, `zon_kwh`, `soc_begin`,
`soc_eind`), `schema_aan`, `per_dag`, `schema_dagen` (altijd zeven, **index 0 is maandag**,
zoals `weekday()`; let op in JavaScript, waar `getDay()` 0 voor zondag geeft),
`klaar_om_volgende` en `entiteiten` (wat de klant bij de paal invulde, plus `soc` en `range`
uit het autoprofiel).

De laadbeurt op de coachkaart (`_beurt_kaart`) heeft er `plugged_at`, `ended`, `paid` en
`solar_kwh` bij. Die gaan **niet** mee in de bewaarde beurt (`_beurt_regel`): daar staan ze
al, met meer decimalen en het echte eind, en de eerste versie overschreef ze (proef 48 viel
om: betaald 0,02 in plaats van 0,0256, en het eind leeg).

Bij deze uitgave ook het opruimen van het oude lege apparaat "DomotiApp Coach": in v0.110.0
liep dat buiten de lus van Home Assistant en faalde het (`oude_coach_opruimen`, nu een
callback). Proef 144 in test_coach.py.

**Welke modus geldt (v0.111.1).** De lovelace-sessie op 11-10-2026: bij de eigenaar stond
de select op "zon" (de voorkeur van zijn paal) terwijl het schema won; welke knop is dan
aan? Nu zegt de coach het zelf: `modus_actief` (`snel` als snelladen aan staat, anders
`planning` als er deze beurt een planning geldt, anders de modus; `paal_modus_actief`),
`modus_keuzes` (welke knoppen er zijn; sinds v0.112.3 zonder Planning, zie hieronder;
`paal_modus_keuzes`) en `planning_nu` (het venster van vandaag, niet "schema aan":
een weekschema kan vandaag uit staan). De select toont `modus_actief` als toestand. Proef
144.

**Meer voor de laadpaalkaart (v0.112.0).** `paal_fabrikant` en `paal_model` komen uit het
apparatenregister van de paal zelf (`paal_apparaat`), zodat de kaart de juiste foto kan
kiezen zonder dat de klant het opnieuw invult; leeg als de paal geen apparaat heeft. In
`sessie` staan er `kosten_net` (alleen wat het net kostte, het bedrag van het verslag),
`net_kwh` en `accu_kwh` bij; op de coachkaart heet dat `grid_cost`, `grid_kwh` en
`battery_kwh` (`_beurt_kaart`).

**Het verslag na een herstart midden in een beurt (v0.112.0).** De teller van een Easee
stapt traag, en wat er sinds de laatste stap in ging telt de coach zelf (de staart,
`_geladen`). Die staart stond alleen in het geheugen. Bij de eigenaar op 11-10-2026 stapte
de teller na 18:10 niet meer en herstartte Home Assistant drie keer tijdens het laden; het
verslag zei 12,5 kWh, precies de teller, terwijl de paal 15,0 zei en het geld 15,4 telde.
Nu gaat de staart mee in de bewaarde beurt (`staart_kwh` in `_sessie_bewaren`), telt hij
na een herstart mee bovenop wat de nieuwe coach zelf telt (`staart_hervat`), en vervalt hij
zodra de teller weer stapt, want dan zit hij in de teller. Proef 145 in test_coach.py.

**Planning is geen knop (v0.112.3).** De eigenaar op 11-10-2026 bij de laadpaalkaart 0.59.0: met het
schema uit stonden er vier modusknoppen, afgekapt op de pc en nog meer op de telefoon, en "wat is
de knop planning". Planning is wat het schema aanzet; zonder schema betekende die knop Goedkoopst,
dat in de coach een voorkeur is en geen knop (zie Zonder planning bepaalt de modus, v0.87.0). Hij
koos de knoppen van de coachkaart: `modus_keuzes` is met een planning voor vandaag `["snel"]`,
zonder `["snel", "continu", "zon"]` (`paal_modus_keuzes`). De select houdt zijn vier opties en
`modus_actief` blijft `planning` als die geldt; de kaart zet dat als toestand neer naast Snel.
Nog een keer de modus kiezen die al geldt gaat terug naar de voorkeur (`async_mode(device, "")`),
voor Snel en voor een gekozen Continu of Zon, zoals op de coachkaart; daarvoor kreeg je Snel van
de kaart niet meer uit tot de kabel eruit ging. En zonder auto (`geen_auto`) laat de kaart het
percentage weg: "Als er geen auto aan hangt moet hij dat zeggen en de percentages weg laten."
De coach geeft `soc` wel door, als laatst bekende stand. Proef 144.

## De accustand opgeven als de sensor van de auto zwijgt (v0.116.2)

De eigenaar op 14-10-2026, met de integratie van de auto voor een proef even uit Home
Assistant. De coach meldde "De coach wil de auto aan Laadpaal gaan laden, maar weet niet
hoe vol hij is. Geef de accustand door op de laadpaalkaart", en: "Maar ik kan nergens de
accustand doorgeven. ... dat wanneer de accustand niet bekend is dat ik hem toch kan
invullen."

Het veld "Hoe vol is de auto nu?" stond er alleen bij een auto zonder sensor in zijn
profiel. De coach zelf nam een opgave al aan zodra de sensor niets zei (`_typed_soc` in
`_car`, met de sensor voorop), dus het ontbrak alleen op de kaart. Nu vraagt de kaart het
ook als de sensor `unavailable`, `unknown`, leeg of geen getal is, of niet meer bestaat
(`vraagAccustand` in devices.js, dezelfde grens als `_number` in coach.py). Zegt de sensor
weer iets, dan gaat die voor en verdwijnt het veld; gaat de kabel eruit, dan is de opgave
vergeten zoals altijd (`_async_forget`).

Onder het veld staat dan eerst "De auto geeft zijn accustand nu niet door." Zag de coach
eerder in deze beurt wel een stand, dan rekent hij daarmee verder (`_onthouden_soc`) en
zegt de kaart dat, met het getal: "De coach rekent met wat hij het laatst zei, nu ongeveer
62%." De regel "Accu auto: —" boven het veld is weg: met de vraag eronder zei die niets.
DomotiApp Lovelace leest de stand uit de coach (`soc`, `soc_geschat`), dus een opgave
staat daar als geschatte stand.

Proef 152 in test_coach.py (eerst `no-soc`, met 40% opgegeven `soc_now` 40 en geschat,
de sensor terug op 70% en dan 70 en niet geschat), een in test_rapport.mjs. In de preview
`?coach=soc&stil=1`, gemeten op 320 en 280 px zonder overloop.

## De accustand opgeven op de laadpaalkaart van DomotiApp Lovelace (v0.117.0)

De eigenaar op 14-10-2026, na v0.116.2: "ja ook op de lovelace kaart wil ik die." Aan
het laadpaal-apparaat komt de number `accustand` (0-100 %, stap 1, invulvak; contract
blijft 1, er komt alleen iets bij).

- **Toestand**: na een opgave de stand waar de coach nu mee rekent, afgerond, die meeloopt
  met wat de paal erin doet; zonder opgave onbekend. Hetzelfde als het veld op de
  coachkaart (`socVeld`).
- **Schrijven** gaat door `async_accustand` in entiteit.py, dezelfde weg als Doorgeven op
  de coachkaart (`domotiapp_coach/device/soc`): de gekozen auto (`_chosen_car`, en zonder
  keuze de eerste), de meterstand van de paal erbij, en meteen een ronde
  (`coach_verversen`).
- **Attributen**: `vragen` (de kaart toont het veld; `soc_ask` in het besluit: kabel erin,
  geen gast, accu bekend, en geen sensor of een sensor die zwijgt, dezelfde grens als
  `vraagAccustand`), `wacht` (`needs_soc`) en `sensor` (de gekozen auto heeft een
  accusensor in zijn profiel, `soc_sensor`). Om dat laatste vroeg de lovelace-sessie: de
  zin "De auto geeft zijn accustand nu niet door." hoort alleen bij een auto met sensor,
  en raden mag de kaart niet.

Proef 153 in test_coach.py: sensor stil en geen opgave (onbekend, vragen, wacht, sensor),
35 opgegeven (bewaard met auto en meterstand, daarna 35 en niet meer wachten), de sensor
terug op 70 (geen veld meer), en zonder sensor, een gast en zonder kabel. Proef 102 leest
de meterstand sinds deze uitgave in entiteit.py in plaats van websocket.py.

## De zin onder het besluit noemt de uren van de tijdlijn (v0.117.1)

De eigenaar op 14-10-2026 om 16:20, vast contract, 21% met 80% als doel, klaar 06:00: op de
kaart stond "Van plan te laden tussen 20:00 en 22:00", terwijl de tijdlijn van 20:00 tot
22:57 op 6 A laadde (drie uur van 4,14 kW). "ja dat is een beetje raar inderdaad zoek het
uit."

Bij gelijke prijzen laadt de coach rustig (`easy-pace` in `_decide`) en spreidt de tijdlijn
(`_rustig_spreiden`, proef 59 in test_planner.py), maar de zin (`_describe`) nam de uren van
de knapzak op vol vermogen, die de eerste uren volpropt. Nu neemt de zin bij gelijke prijzen
dezelfde spreiding (`_uren_gespreid`, `plan_zin`). Alleen de zin: wanneer hij begint en
waarom hij wacht blijven uit de knapzak komen. Het eind is het hele uur van het laatste
laadblok, net als voorheen; "vol rond" staat in de tijdlijn. Bij een dynamisch contract
verandert er niets.

Proef 74 in test_planner.py, met de cijfers van die middag: de zin zegt nu "tussen 20:00 en
00:00" boven een tijdlijn van 20:00 tot 23:07 (de proef rekent met 90% laadrendement, thuis
gold 94,8%, vandaar 22:57 daar).

## Een laadpaal zonder auto plant niets (v0.141.0)

Een klantwoning op 19-10-2026: er hing de hele dag geen auto aan de paal, de accustand van de
auto was van 01:15 tot 20:27 onbekend en toen weer 42%, en vanaf dat moment toonde de vooruitblik
laadblokken van 9,66 kW tot 08:00 ("vol rond 01:55" en daarna nog twee blokken), terwijl de paal
op `disconnected` stond. `plan_ahead` werd ook zonder kabel gemaakt. De eigenaar: "niet weergeven
of meenemen".

Nu is `plan_ahead` leeg bij de regel `disconnected`, dus geen tijdlijn, geen blokken voor de
batterij (`_auto_laden`) en geen rij in de vooruitblik (`vooruitblik` slaat een paal zonder auto
over). De kaart houdt de volgende klaar-tijd: `klaar_om_volgende` komt dan uit `deadline_next` in
de stand, de klaar-tijd van het schema. Proef 184 in test_coach.py.

## De zon zonder paneelgegevens (v0.151.0)

De eigenaar op 22-10-2026, via de beheersessie, bij de Growatt: "Zon ZONDER paneelgegevens. Leer per
uur van de dag een helderhemel-omhullende uit de eigen opwek, meegeschoven met de zonnestand. Schaal
die met de weersverwachting die HA al heeft. Staat Forecast.Solar of Solcast er, gebruik die dan."
Hij wil niet afhangen van kWp, helling en richting.

De vierde bron in `_async_zonkromme`, na het energiedashboard, de integratie en de ingevulde sensoren,
en alleen als die laatste niets zeggen over de rest van de dag. Dit uur en het volgende uit de sensoren
gaan voor, want dat zijn metingen. Het rekenwerk staat in zon.py (kent Home Assistant niet), alles in
UTC:

* **de heldere dag** (`heldere_kromme`): per uur het meeste dat het dak de laatste 14 dagen op dat uur
  deed, uit de eigen kwartieropslag, omgerekend naar de stand van de zon op de verwachte dag
  (`zonhoogte`, de benadering van NOAA, met de plek uit Home Assistant);
* **welk deel daarvan komt** (`zonfactor`): de verhouding tussen wat het dak deed en de heldere dag, per
  klasse bewolking (vijf, van 20%), geleerd uit de eigen uren vanaf zes uren per klasse. De bewolking
  komt uit de eerste weerentiteit met een uurverwachting (`weather.get_forecasts`, Met.no doet dat bij
  elke nieuwe installatie), en wat die op elk uur zei bewaart `ZonStore` 30 dagen (eigen bestand, niet
  in de instellingen). Zonder weer, of zolang een klasse te weinig uren heeft: de mediaan van de laatste
  drie dagen;
* **de verwachting** (`zon_uit_opwek`): de heldere dag maal die factor, 40 uur vooruit, in de tijd van
  het huis. Een schatting, en het scherm zegt dat erbij; wat het dak nu doet stuurt de coach bij zoals
  altijd (`_zon_gemeten`).

In het virtuele huis (`growatt-eigen-zon`, met een weerentiteit en een plek waar de echte zon opkomt en
ondergaat zoals die van de wereld, `plek_voor`) volgt de verwachting de zon per uur op een paar procent
(13:00: 5,96 tegen 6,00 kWh), en laadt een Growatt de nacht voor een zonnige dag niets van het net:
€ 0,63 tegen € 2,62 zonder batterij. Proef 51 in test_batterij.py, 193 in test_coach.py.


## Proefladen bij het inpluggen, en een auto in storing (v0.153.0)

In de klantwoning op 23-10-2026 ging de kabel om 19:29:13 in de paal, om 19:29:24 eruit en om 19:29:29
weer erin. Om 19:30:04 zei de Ford-integratie FAULT. De paal stond op "wacht op goedkeuring", de coach op
0 A met "wacht tot 00:45", en niemand wist het. Om 21:24:19 zette de bewoner Snel aan: limiet 16 A en een
start. Om 21:24:35 laadde de paal, om 21:25:13 zei de Ford IN_PROGRESS. Op 19-10 ging het inpluggen
precies zo, maar toen bleef de Ford op PAUSED en laadde hij om 21:45 gewoon. De eigenaar: "alles moet zo
fail safe mogelijk", en het proefladen per auto instelbaar.

**Proefladen** (`proefladen` in het autoprofiel, standaard aan). Gaat de kabel erin en wil de coach
wachten (op een prijs, op zon of op de bewoner: `PROEF_REGELS` in planner.py), dan laadt hij eerst even
op het wekaanbod (`WAKE_AMPS`, binnen het plafond), met een start erbij. Zodra de paal "laadt" zegt is de
proef geslaagd, en in diezelfde ronde stopt hij weer, zonder het vasthouden van een sessie die net begon
(`proef="klaar"` in `decide`, `_proef_stand` in coach.py). Een statuswissel van de paal start een ronde,
dus de proef duurt niet langer dan het aanlopen van de auto. Laadt de auto na `PROEF_DUUR` (tien minuten) niet, dan één ronde 0 A en
een nieuwe poging; na `PROEF_POGINGEN` (drie) één kritieke melding: "neemt geen stroom aan, trek de
kabel er even uit en doe hem er weer in". Dat komt binnen het uur na het inpluggen, terwijl de bewoner
er nog is, en niet pas op het goedkope uur.

Wat er niet bij hoort: een volle auto, een bewoner die pauzeert, een zekering of groep die vol zit, een
paal die de lastbewaking stillegt, en bij een vast contract de avondpiek (eis 4: dan wacht de proef tot
20:00, tenzij de zon de ondergrens draagt). Een coach die opstart terwijl de kabel er al in zit doet
geen proef, anders gaf elke herstart van Home Assistant er een. Een proefronde telt niet mee in het
gemeten plafond: een auto in storing zette het anders op nul, en dan begon de klaar-tijdregel om 20:01
alsnog te laden (`_bijhouden`).

**De laadstatus van de auto** (`status_entity`, optioneel). Zegt die iets met fault, error of storing
(`AUTO_STORING`) terwijl de auto stilstaat, dan opent de coach een nieuwe proef, hooguit eens per
`HERSTART_WACHT` en `PROEF_POGINGEN` keer per beurt. Een geslaagde keer gaat alleen in de
geschiedenis. "Unsupported" of onbekend is geen storing; dat zegt de Ford-integratie bij een herstart.

Wat het kost: in het virtuele huis (`ford-storing-inpluggen`) bood de proef 19:30 en 19:31 stroom aan
(de auto loopt daar een minuut aan), en de beurt kostte € 12,43 tegen € 12,40 zonder proef
(`ford-storing-inpluggen-zonder-proef`). Daar kwam de auto er op
het goedkope uur ook uit, net als de Ford: Snel deed om 21:24 wat de coach om 00:45 gedaan had. De proef
gaat dus over de auto die er met een start niet uit komt (`ford-storing-kabel`: drie pogingen, melding om
20:04, opnieuw ingestoken om 21:02, op tijd vol) en over weten dat het werkt voordat de bewoner wegloopt.

In het virtuele huis staat het proefladen standaard uit (`Auto.proefladen`): de scenario's van voor
v0.153.0 meten de planregels, en met de proef aan vielen er 62 van de 2729 controles om, allemaal op een
minuut laden na het inpluggen (zoals "niets van het net voor acht uur" of "vrijdagnacht 0 A" in de
klantwoning, waar 19:01 tot 19:03 0,37 kWh van het net kwam bij een dynamisch contract met nog onbekende
prijzen). Dat is de afweging die de eigenaar maakte: een paar cent tegen weten dat de auto laadt. De
`ford-storing-*`-scenario's en `vast-avond-proef` zetten hem aan.

Proef 79 in test_planner.py, proef 195 in test_coach.py (ook voor een Alfen: daar is de proef de limiet,
zonder startcommando), de vier `ford-storing-*`-scenario's in test_virtueel.py. **Nog niet aan een echte
paal gezien.**

## De naijl na een stop telt vanaf de eerste ronde op nul (v0.157.0)

In een klantwoning in de nacht van 23 op 24-10-2026 laadde een bus op snelladen met
15 A. Om 00:08:43 herstartte de Easee zijn laadbeurt: twee seconden `disconnected`,
daarna `awaiting_authorization` en `awaiting_start`, en de eigen meter van de paal op
nul. De fasemeting van het huis droeg de 15 A nog tot 00:09:02 (18 A per fase). De
vorige ronde van de coach was om 00:07:46, de volgende om 00:08:46: één minuut en een
paar honderdsten later. `METER_NAIJL` telde vanaf de laatste ronde die de paal zag laden,
dus de 15 A was vergeten, het huis kwam op 18 A, er paste 4 A onder de zekering van
25 A, en de coach schreef 0 A met "je aansluiting is te zwaar belast" (`no-room`). Een
minuut later bood hij weer 16 A aan, maar de auto had om 00:09:26 zelf gepauzeerd en
nam de rest van de nacht en de hele volgende dag niets meer, ook niet na de herhaalde herstarts
van de paal. Hij bleef op 78% staan; in de auto stond geen laadgrens.

Nu begint de minuut bij de eerste ronde die de paal op nul ziet (`_laatste_stroom` in
coach.py bewaart dat moment). Een echte stop is daarmee hooguit een ronde langer
"de paal" in de som, en die som mag in die tijd toch al niet hoger dan er gevraagd
was (de rail in `ceiling_amps`). Proef 197 in test_coach.py speelt die nacht na: zonder
de reparatie een plafond van 4 A, met 14 A.

## De zon binnen het uur, ook voor de paal (v0.160.0)

De zonverwachting staat per uur. Met kwartierprijzen zocht `schijven` (en `boiler_schijven`) de zon op
met het begin van het kwartier (`overschot_kwh`), en dan kreeg het eerste kwartier van een uur de hele
zon van dat uur en de andere drie niets. Nu komt het overschot van een blok uit `overschot_tussen`:
per uur op de klok de zon van dat stuk, oplopend of aflopend binnen het uur (`zon_tussen`), min het
huis van dat stuk. Over een heel uur is de som dezelfde als voorheen. Waarom: `docs/batterij.md`, De
zon binnen het uur.

## Een paal die even geen opdrachten aanneemt (v0.163.3)

In een klantwoning herstartte een Alfen zich op 26-10-2026 twee keer. Zes minuten lang faalde elke
opdracht met een `ConnectionException` van Modbus, en elke ronde gaf "kon ... niet beoordelen" met de
hele traceback in het systeemlog. De auto stond al stil, en zodra de paal terug was stuurde de coach hem
meteen weer goed: een storing buiten de coach, gemeld als een fout in hem.

Nu gaat elke opdracht aan de paal door `_paal_dienst` (de limiet en het startwoord, voor Easee en Alfen).
Faalt die, dan wordt het `PaalOnbereikbaar`, behalve een dienst die nog niet bestaat (`ServiceNotFound`,
het opstarten). De lus van de palen schrijft dan één waarschuwing "... is niet bereikbaar, de coach
probeert het elke ronde opnieuw", en na `SENSOR_STIL` (tien minuten) nog één, met een kritieke melding
voor de bewoner, zoals bij een sensor die zwijgt (`_async_paal_weg`). Is hij terug, dan staat "doet het
weer" in de geschiedenis (`_async_paal_terug`). Wat de paal de vorige ronde toezegde blijft zolang staan
voor de batterij en de lastbewaker, want misschien laadt hij nog.

Proef 204 in test_coach.py; in het virtuele huis `vast-zonnig-paal-weg` (een Easee, zes minuten, geen
melding) en `alfen-paal-weg` (twaalf minuten, één melding), met de gebeurtenis `paal_onbereikbaar`.

## De sensorwacht: één melding als het internet thuis weg is (v0.175.0)

In de klantwoning viel op 28-10-2026 het internet weg, van 18:16 tot 18:54. Home Assistant liep door,
maar de cloudintegraties zwegen. Om 18:27:55 stuurde de sensorwacht in één ronde vier kritieke meldingen,
voor de koelkast, de vriezer, de droger en de wasmachine, elk met "waarschijnlijk hapert de integratie
erachter". Eén oorzaak, en de bewoner kan er maar één ding mee: kijken of het internet het doet. De
eigenaar zei daarover: "ja graag alles moet helemaal werken en zo fail safe mogelijk zijn".

- **Eén melding per storing** (`_async_sensoren_stil`). Gaat er een sensor over zijn grens, dan neemt de
  melding elke sensor mee die al minstens `SENSOR_BUNDEL` (vijf minuten) minder lang zwijgt. Een sensor
  die later stilvalt krijgt een eigen melding. Het getal in de melding is het kleinste aantal minuten,
  want dat geldt voor allemaal.
- **Twee integraties of meer** (`config_entry_id` uit het register, zoals `_async_integraties`): dan zegt
  de melding "Waarschijnlijk is het internet thuis weg." Zijn het er minder, of is het register er niet,
  dan blijft het "hapert de integratie erachter".
- **Kritiek alleen als de coach er iets mee moet.** Een wasmachine of droger zonder "mag sturen", en een
  batterij die hij alleen leest (`_sensoren_meelezen`), geven een gewone melding, zonder "de coach rekent
  zolang zonder". Zit er één andere sensor in de bundel, dan is de hele melding kritiek. De temperatuur
  van een vriezer of koelkast telt altijd (`_temp_nodig`).
- **Terug is één regel in de geschiedenis** ("... doen het weer."), en gaat net als voorheen niet naar de
  telefoon.
- **Een herstart** verandert niets: `sensor_quiet` onthoudt per sensor dat hij gemeld is, zoals sinds
  v0.98.0.

Eén sensor alleen geeft dezelfde melding als voorheen. Proef 216 in test_coach.py dekt de volgende
gevallen:
- vier integraties tegelijk geeft één kritieke melding met "internet";
- de herstart halverwege maakt niets dubbel;
- terug is één regel;
- één integratie achter alle vier geeft "hapert";
- drie minuten later stil valt in dezelfde melding, acht minuten later niet;
- een droger die de coach alleen uitleest geeft een gewone melding;
- de oude zin blijft voor één sensor.

**Sinds v0.178.0 telt voor het internet alleen wat het eerst deed** (`_sensor_ooit`). Een sensor die de coach
nog nooit een waarde zag geven, zoals het vermogen van een stekker die net is toegevoegd, zegt niets over het
internet. Bij een klant op 29-10-2026 zei de melding over vijf nieuwe stekkers van vier integraties "het
internet thuis weg", terwijl de meter, de zon en de batterij het gewoon deden. Welke sensoren ooit iets zeiden
staat in `GeheugenStore` (`meldingen`), zodat een internetstoring vlak na een herstart nog steeds het internet
heet. Nog niet gebouwd, en voor de eigenaar om te beslissen: "internet" alleen als er ook sensoren buiten de
bundel stil zijn. Proef 219.

**Sinds v0.184.0 geeft een sensor die nog nooit iets meldde geen kritieke melding.** In een klantwoning op
30-10-2026 kwam er een Easee bij, zonder auto en eerst alleen meten. Zijn vermogen en stroom bleven `unknown`,
want zonder auto meldt een Easee ze niet, ook niet na het herladen van de integratie. Twee meldingen waren
onterecht:
- **18:13, de sensorwacht, kritiek:** "Waarschijnlijk hapert de integratie erachter." De integratie liep gewoon:
  de spanning, de teller en `online` kwamen binnen.
- **18:20, `_nettip`:** een minuut nadat de coach de paal mocht sturen, zei de melding dat hij het vermogen van
  de paal niet kon lezen.

Er zijn drie regels bij gekomen:
- **Een paal die de coach niet stuurt** (`controllable` uit) leest alleen mee (`_sensoren_meelezen`). Een sensor
  die zwijgt is dan een gewone melding, zoals bij een droger die de coach alleen uitleest.
- **Een sensor die nog nooit iets meldde** (niet in `_sensor_ooit`) krijgt een eigen gewone melding, zonder
  "hapert": "De stroommeting van fase L3 heeft nog niets gemeld sinds hij in de coach staat." Komt hij er, dan
  staat "... doet het nu." in de geschiedenis.
  - `_sensor_ooit` staat in `GeheugenStore`. Een sensor die werkte en midden in een storing een herstart
    meemaakt, blijft dus kritiek.
- **Een paal die zelf zegt dat er geen auto aan hangt** (`_paal_zonder_auto`: `disconnected` in de status, of
  de kabelmelding uit bij een Alfen) trekt niets.
  - Een vermogen dat dan `unknown` is, telt als 0 W, dus zonder `_net_stil_sinds`, tip of melding. Het
    vermogen en de stroom van zo'n paal tellen dan ook niet bij de sensorwacht.
  - Alleen `unknown`: een paal die niet bereikbaar is (`unavailable`) is een storing en wordt gemeld zoals
    altijd (proef 137).
  - Plugt de auto in en blijft het vermogen weg, dan komt de melding zoals voorheen.

Proef 224, met een herstart halverwege. Wat er nog zo is: de klok van tien minuten van de sensorwacht
(`_sensor_stil`) begint na een herstart opnieuw.

**Sinds v0.190.0 leest ook een airco, boiler, smart plug of overig apparaat zonder "mag sturen" alleen mee**
(`MEELEZEN_TYPES`, `_sensoren_meelezen`). In een klantwoning was de stekker onder een airco die de coach niet
stuurt op 31-10-2026 elf minuten van de wifi. De airco stond uit (1,5 W), en toch kwam er om 22:38 een kritieke
melding met "De coach rekent zolang zonder". Van 21-09 tot 31-10 gingen 35 van de 47 kritieke stiltemeldingen
zo: twee airco's, een boiler en een stofzuiger aan een stekker. Nu is het een gewone melding, zonder die zin. Het
vermogen blijft wel in de sensorwacht, want Historie trekt het af van het huisverbruik.

Drie uitzonderingen blijven kritiek:
- **Een stekker die altijd aan moet staan** (`_altijd_aan`), want daar doet de coach iets mee.
- **Een apparaat waarmee de coach een groep zonder meter bewaakt** (`devices` van een groep in de installatie).
- **Een vriezer of koelkast**: daar is melden het werk (`_temp_nodig`).

Leest de hele bundel alleen mee, dan staat het in het log als info en niet als waarschuwing. Wie het log
bewaakt krijgt er anders alsnog een alarm op. Proef 230, met een herstart halverwege.

**Sinds v0.211.0 telt ook de accustand van een auto die niet aan de paal hangt niet bij de sensorwacht.** In een
klantwoning kwam de integratie van de auto op 09-11-2026 na een herstart om 04:45 niet op: de fabrikant weigerde
het inloggen, met "429 Too Many Requests", na vier herstarts de dag ervoor. Om 05:46 kwam de kritieke melding
"De accustand van ... meldt al 60 minuten niets", terwijl de paal sinds de middag ervoor op `disconnected` stond.
Zonder auto doet de coach niets met de accustand, en een integratie die zichzelf opnieuw probeert is niets wat
de bewoner hoeft op te lossen.
- **Zegt de paal zelf dat er geen auto aan hangt** (`_paal_zonder_auto`, zoals hierboven), dan is de accustand van
  zijn auto's geen stilte, ook niet bij `unavailable`. De klok van `SENSOR_STIL_AUTO` begint pas bij het inpluggen.
- **Staat dezelfde auto bij twee palen**, dan pas als geen van beide een auto meldt.
- **Een paal die niets zegt over een auto** (geen status en geen kabelmelding) is geen "geen auto": dan blijft het
  zoals het was.
- **Was de melding al gestuurd en gaat de kabel eruit**, dan blijft hij gemeld: geen "doet het weer" over een auto
  die er niet is. Komt de accustand terug, dan staat dat in de geschiedenis, zoals elke "doet het weer".

Proef 253, met een herstart halverwege, voor een Easee en een Alfen; en het scenario
`klantwoning-accustand-weg-zonder-auto`: de accustand weg van 17:30 tot 20:15, de kabel erin om 19:01, één
melding om 20:01.

## Een accustand die vastzit (v0.176.0)

In een klantwoning stond de accustand van een bus op 28-10-2026 de hele dag op 25%. Er gingen in twee beurten
52,4 en 20,6 kWh in, met tussendoor een uur zonder kabel. De integratie van de auto vroeg om opnieuw inloggen
en werkte niets meer bij (`docs/batterij.md`). Wat er daardoor misging:
- de coach plande 51,8 kWh;
- om 23:29 zei de paal "klaar";
- de coach herstartte toen de paal en stuurde een kritieke melding: "staat op 26% en dat is niet vol".

De bus was vol.

**Wat de coach bijhoudt.** Per laadpunt de stand, en wat de teller van de paal er sinds de laatste
verandering in deed (`_soc_vast_bij`, `self._soc_vast`). Daarvoor dient de teller en niet de eigen meting:
de teller overleeft een herstart en een nieuwe beurt. Wat een gast of een andere auto aan dezelfde paal laadt,
telt niet mee.

**Wanneer hij de stand niet meer gelooft.** Zodra een van deze twee waar is:
- er ging meer in de accu dan er volgens die stand nog in paste, plus `SOC_VAST_MARGE` (10 punt);
- er ging `SOC_VAST_PROCENT` (50%) van de accu in zonder één verandering.

Gerekend met het laadrendement. Het moeten in beide gevallen minstens `SOC_VAST_MIN` (25 punt) zijn. Een auto op
100% neemt nog een tijd wat af terwijl zijn stand blijft staan: in het virtuele huis was dat 2,9 kWh, en
dat is geen storing. Een auto die per tien procent meldt, of eens per uur, haalt geen van beide.

**Wat hij dan doet.**
- Hij rekent zoals bij een auto zonder accustand (eis 6): wachten met het net, en op tijd beginnen alsof de
  accu leeg is. Zon gaat er gewoon in.
- De kaart vraagt hoe vol de auto is (`soc_ask`).
- "Klaar" van de paal is klaar: geen herstart en geen melding "niet vol".
- Er komt één kritieke melding: "De accustand van {auto} blijft op 25% staan, terwijl er 36,2 kWh in ging.
  Waarschijnlijk wordt hij niet meer bijgewerkt. Tot hij weer iets meldt, rekent de coach zonder."

**Wanneer hij hem weer gelooft.** Zodra de sensor een andere stand geeft. Dat komt als één regel in de
geschiedenis.

**Een herstart:** de sleutel `accustand:<id>` in `GeheugenStore` bewaart dit.

Proef 217 in test_coach.py controleert de volgende gevallen:
- 25% blijft staan: na 36,2 kWh telt de stand niet meer, met een herstart ervoor en erna;
- de paal zegt klaar: geen herstart;
- opnieuw inpluggen: de stand telt nog steeds niet;
- er komt een nieuwe stand: die telt weer;
- een stand die per tien procent springt, zit nooit vast;
- 85% met 14 kWh erin telt nog, met 20 kWh niet meer;
- een gast aan dezelfde paal telt niet mee.


## Zonder accustand, in de goedkope uren (v0.185.0)

Een vinkje bij de laadpaal (`goedkoop_blok`), onder Sturen, standaard uit. Het is er voor een auto die zijn
accustand niet doorgeeft, bij een klant die die stand ook niet telkens wil intypen. De eigenaar op 30-10-2026,
over een klant in Portugal met bi-horário (vazio van 22:00 tot 08:00): "De klant wilt niet telkens de accustand
doorgeven. gewoon vol vermogen laden in de goedkope uren. Dat moet een instelling worden in de coach." En:
"Dit is dus een nieuw scenario snap je? niet het standaard als in NL." Met het vinkje uit verandert er niets,
en blijft de coach om de accustand vragen.

**Staat het vinkje aan** (`_goedkoop_blok` in planner.py):
- **Wat voor alles gaat.** De pauze, een volle aansluiting, Snel, een gast en een laadmodus zonder planning
  gaan voor, zoals altijd. Sinds v0.186.0 telt een schema hier niet. Het paneel laat het weg, ook op de kaart.
  Een schema dat nog aan staat zet de modus dus niet meer opzij: met Zon of Continu doet hij dat, met
  Goedkoopst het blok. Tot dan won een schema dat aan stond van Zon en Continu, onzichtbaar.
- **Zon** gaat er altijd in.
- **Van het net** laadt hij alleen in het goedkoopste blok van het komende etmaal (`blok_van`), op het
  plafond, tot de auto zelf stopt. Het blok is de laagste prijs, en minstens een uur:
  - bij bi- en tri-horário het hele goedkope tijdvak;
  - bij een dynamisch contract het goedkoopste uur. Dat is minder precies dan met een accustand. In het
    virtuele huis is het zonder panelen één uur op een dag, en dus 3,6 kWh voor een bus op één fase.
- **Wachten** heet `blok-wacht`. De paal krijgt een pauze tot het begin van het blok mee (`hold_minutes`):
  valt de coach weg, dan begint de paal op tijd. Na het blok laadt hij niet nog even door (`NEVER_HOLD`).
  Het proefladen bij het inpluggen blijft wel, want dat ziet een auto in storing.
- **De klaar-tijd telt niet.** Er is geen `deadline` en geen `overdue` van het net in een duur uur. De coach
  stuurt ook geen melding dat de auto om de klaar-tijd niet vol was, en start de paal niet opnieuw voor "niet
  vol" (`_niet_vol`). Eis 2 en 7 gelden hier dus niet. De eigenaar: "het zou kunnen dat de auto niet vol is
  in de ochtend maar dat is dan aan de klant."
- **Nooit om de accustand vragen.** Er is geen `needs_soc` en geen `soc_ask`, dus ook geen vraag op de kaarten
  van DomotiApp Lovelace. `vraagAccustand` in devices.js krijgt de paal mee en trekt dezelfde grens.
- **De accu-inhoud** uit het autoprofiel is alleen om te laten zien. De coach plant er niet mee.

**Zonder prijslijst:**
- Bij een vast Nederlands contract kost elk uur hetzelfde. De coach kent daar geen dag- en nachttarief, dus
  laadt hij meteen, behalve in de avondpiek (eis 4).
- Bij een dynamisch contract zonder prijzen wacht hij (`no-prices`, eis 6).

Proeven:
- test_planner.py, "zonder accustand, in de goedkope uren";
- proef 225 in test_coach.py: de bedrading, de melding over de klaar-tijd met het vinkje uit en aan, en een
  herstart;
- het virtuele huis: `pt-bi-zonder-accustand` (een herstart om 23:30), `pt-bi-zonder-accustand-groot` ('s
  ochtends niet vol, de volgende nacht verder), `dynamisch-zonder-accustand` en `-donker`. `pt-bihorario` is
  dezelfde avond zonder het vinkje.

## De marge onder de hoofdzekering zelf instellen, en een auto die laadt gaat ook uit (v0.192.0)

De eigenaar op 02-11-2026, in een klantwoning met 30 A: "ik wil eigenlijk de load balancing marge zelf kunnen
instellen. Ik wil hem iets veiliger zetten eigenlijk". En daarna: "marge stel ik zelf in dat moet de klant ook
kunnen instellen tot een minimum veiligheidsmarge hard gecodeerd snap je. 2. Auto gewoon stop zetten. veiligheid
voorop". Gemeten die avond om 22:34:57: de paal op 15 A en fase 3 op 27,0 tot 27,3 A; de coach ging tot 27,6 A.

- **Eén som voor de marge** (`hoofd_marge` in planner.py, `_hoofd_marge` in coach.py): het grootste van
  `FUSE_MARGIN_AMPS` (2 A, met een lastbewaker `BALANCER_MARGIN_AMPS`, 3 A) en `FUSE_MARGIN_SHARE` (8%) van de
  zekering, zoals altijd, of wat de bewoner of installateur koos als dat meer is. Lager kan niet. De paal
  (`Grid.margin_amps`), de batterij (`_laadruimte_w`, `_laadruimte_plan`) en de fasewacht (`_watch_phases`)
  rekenden elk dezelfde regel zelf uit; nu gaan ze alle drie hierlangs. De groepen houden hun eigen regel
  (`fuse_margin_van` met 2 A); per groep instellen kan later.
- **Het veld staat in Voorkeuren** (`strategy.fuse_margin_amps`, kaart "Marge onder de hoofdzekering"), niet bij
  Installatie: die tab ziet de bewoner niet (`docs/paneel.md`), en `strategy/set` mag de bewoner gebruiken. Leeg
  is de ondergrens. Onder het veld staat "Minstens 2,4 A. De drukste fase blijft onder 26 A.", en bij een te lage
  waarde "de coach rekent met 2,4 A". De kaart staat er alleen als de coach iets stuurt en de stroom per fase
  meet (`margeTelt` in toepassing.js); `hoofdMarge` daar is de tweeling van `hoofd_marge`.
- **`tight` is weg.** Sinds de nacht van 30-08-2026 hield de coach een auto die al laadde op 6 A zolang dat zonder de
  marge nog onder de zekering paste (`nood_ruimte`), omdat de Ford na 0 A zijn beurt beëindigde. Nu is het
  `no-room`, 0 A. Tegen één uitschieter van de meter helpt de mediaan over `FASE_VENSTER`.
- **Na een stop voor de zekering geen naijl.** Zonder `tight` liet het virtuele huis (`eenfase-krappe-zekering`) een
  fout zien die er al lag: de minuut na het stoppen trok de coach de 16 A die de paal net nog trok van de fasemeting
  af (`recent_charger_amps`, `METER_NAIJL`), het huis leek leeg, en de paal ging meteen weer op 16 A. Elke drie
  minuten 34 A op een zekering van 25, 66 wissels. Nu vergeet de coach die stroom bij een eigen `no-room`
  (`_laatste_stroom`), en een meter die nog achterloopt maakt het huis zwaarder. In dat scenario nu van 17:30 tot
  19:01 0 A, 4 wissels, en om 22:43 vol (klaar-tijd 23:45).
- **Komt de auto daarna zelf niet terug**, dan zegt de paal "klaar" terwijl de accustand zegt dat hij niet vol is,
  en start de coach de paal één keer opnieuw (`_niet_vol`, `HERSTART_WACHT`). Scenario `ford-geen-ruimte`: een auto
  die bij 0 A zijn beurt beëindigt (`storing_bij_nul`), om 19:02 de herstart, om 19:10 laadt hij weer, om 22:51 vol.
  Een auto zonder accustand heeft dat vangnet niet; daar blijft de melding dat hij geen stroom afneemt
  (`STIL_AANBOD`), met een klaar-tijd.

Proef 80 in test_planner.py, 34b en 232 in test_coach.py, de scenario's `eenfase-krappe-zekering`,
`ford-geen-ruimte` en `eigen-marge` (6 A marge op 3x25 A: de drukste fase blijft tijdens de oven onder 19 A), en
de proef "de marge onder de hoofdzekering" in test_rapport.mjs.


## Het verslag noemt de kWh die het geld telt (v0.193.0)

In een klantwoning op 03-11-2026 zei het verslag om 00:12 "15,7 kWh, 14:42 tot 00:12", terwijl het geld in hetzelfde
verslag (€ 2,95) met 17,75 kWh rekende. De teller van de Easee kwam pas om 01:08 bij, op 17,97.

`_geladen` nam de teller van de paal als maat, met de eigen meting alleen voor de staart na zijn laatste stap. Dat
gaat goed zolang een stap van de teller alles tot het moment van die stap dekt. Bij een Easee is dat niet zo: de stap
brengt een stand van een tijdje terug, en wat er tussen die stand en de stap in ging stond nergens, niet in de teller
en niet in de staart. Proef 20 legde dat zelfs vast: zeven minuten laden (0,7 kWh), de teller zei 0,6, en het verslag
0,9 waar het geld 1,0 telde.

Nu is de eigen meting van de beurt, dezelfde die het geld telt (`geld["kwh"]`), de ondergrens van `_geladen`. Is de
teller hoger, dan blijft de teller staan, want die is geijkt. Dat geldt voor het verslag bij een volle auto, bij het
uittrekken en voor de kaart (`_beurt_kaart`, `charged_kwh`). Het vullen van het gat na een herstart rekent met
hetzelfde verschil en verandert niet.

Het virtuele huis heeft er een teller bij die zo achterloopt (`Paal(teller_achter_min=15)`, scenario
`teller-achter`): v0.192.0 zei daar "14,5 kWh" bij 15,4 kWh in het geld, v0.193.0 zegt 15,4. Elk scenario met één
laadbeurt controleert nu dat het verslag nooit minder noemt dan het geld, en niet meer dan het geld of de auto. Meer
dan het geld kan wel: in `warmtepomp-nacht` (58 wissels van de limiet) loopt de eigen meting iets achter, en zegt het
verslag met de teller 42,6 kWh bij 41,8 in het geld en 42,8 in de auto.

## Hervat in de Easee-app: Snel voor de beurt (v0.197.0)

De eigenaar op 04-11-2026: "als de lader zichzelf pauzeert. En de klant drukt op de hervat knop in easee. Dan moet de
coach dat zien en dan moet de coach hem gaan laden. Ondanks dat het een duur moment is want de klant kiest er immers
zelf voor om hem te starten." Tot dan zag `_following` een limiet boven de 0 terwijl het besluit "niet laden" was, en
schreef hij binnen een ronde weer 0. De knop in de app deed dus niets.

Hervatten in de app zet de dynamische limiet van de 0 van de coach op het maximum van de paal. `_app_hervat` ziet dat,
en dan is het Snel voor deze beurt, net als de knop op de kaart: op vol vermogen, ook op een duur uur en in de
avondpiek, tot de auto vol is of de kabel eruit gaat. De zekering en de groep gaan voor, zoals bij Snel altijd. Het
staat bij de knoppen in de opslag (`boost_app`), dus na een herstart laadt hij door. In de geschiedenis één regel,
niet op de telefoon: "Laadpaal: je startte het laden in de Easee-app. Hij laadt nu door tot de auto vol is."

Een limiet die omhooggaat is niet altijd de app. Het telt alleen als:
- **de coach die 0 zelf schreef en hem daarna ook zag staan** (`_nul_geschreven`, `_nul_gezien`). Een paal die na
  een pauze nog een ronde zijn oude limiet meldt, is geen hervat.
- **de pauze van de coach nog ruim geldt**: tot een minuut voor `_pause_until` (`APP_HERVAT_MARGE`). Een pauze met
  een houdbaarheid die afloopt zet de limiet in de paal net zo goed op het maximum. In een klantwoning op
  02-11-2026 ging het zo: om 21:58:37 een pauze van één minuut tot het blok van 22:00, om 21:59:50 de limiet op 32
  en om 21:59:54 weer de 0 van de coach. Dat was de houdbaarheid, niet de app, en het blijft zo.
- **de limiet en de status er al die tijd waren** (`_async_state_changed`). Een Easee die opnieuw opstart begint
  ook op zijn maximum; een limiet of status die even `unavailable` was, of een status met een storing, telt dan niet.

Na een herstart van de coach midden in een pauze weet hij niet wie de limiet zette, en doet hij wat hij altijd deed.
Een Alfen krijgt zijn limiet elke ronde opnieuw en heeft geen app die dit doet; daar verandert niets. Een limiet die
van de 0 omhooggaat krijgt meteen een ronde, dus de auto begint binnen een paar seconden.

**Alleen het maximum, en niet als er iets anders meestuurt (v0.197.1).** In de woning van de eigenaar op 05-11-2026, op v0.197.0, zette slim
laden van Easee zelf (de schakelaar in de app) de limiet om 09:22:23 op 6 A, 14 s na het inpluggen, en daarna steeds
binnen 3 tot 35 s na elke 16 van de coach. v0.197.0 las de sprong van zijn 0 naar 6 als een hervat in de app en zette
twee keer Snel aan, de tweede keer 18 s nadat de eigenaar het uitzette: "Ik had snelladen uitgezet en wordt automatisch
weer aangezet en nu laad hij 1 fases en allemaal ongein check alles en repareer". Nu:
- telt alleen een sprong naar het maximum van de paal (`max_limit`, op een halve ampère). Zonder dat maximum telt het
  niet.
- verschijnt er deze beurt een limiet die niet van de coach is (niet bij zijn laatste drie opdrachten, `_geschreven`),
  geen 0 en niet het maximum, dan stuurt er iets anders mee (`_vreemde_limiet`, met een regel in het log). Dan is ook
  het maximum geen hervat meer, tot de kabel eruit gaat.
- zet de bewoner Snel uit, dan telt pas een 0 die de coach daarna ziet staan, en dan het maximum. Een limiet die nog
  van voor zijn keuze is zet Snel niet terug.

**Het maximum als entiteit, het gemeten maximum apart (v0.217.1).** De herinnering van v0.212.0 bewaarde het
maximum uit de ronde onder dezelfde naam (`_paal_max`) als de entiteit van het maximum hierboven. Na de eerste ronde
stond er dus 16.0 waar `_number` een entiteit verwacht, en in een klantwoning viel op 12-11-2026 om 19:51 het nakijken
van een limiet die de coach niet schreef om (`AttributeError`): die wissel werd niet verwerkt. Het gemeten maximum heet
nu `_paal_ampere`. Het nagemaakte Home Assistant in de proeven valt sindsdien om op een getal of None in plaats van
een entiteit, zoals het echte; tot dan gaf het stil niets terug, en daardoor zag proef 238 het niet. Proef 260.

Proef 238 in test_coach.py. Wat er bij de eigenaar verder gebeurde (de coach en slim laden die om de limiet vechten, de
fasemelding die de groep niet noemt) kwam in v0.198.0, hieronder.

**Wat er overblijft:** start een Easee opnieuw zonder dat Home Assistant een `unavailable` ziet, dan leest dat als een
hervat in de app, en laadt hij die beurt op Snel. Gezien is dat nog niet.

Voor de laadpaalkaart van DomotiApp Lovelace twee attributen erbij op de sensor van de paal, `CONTRACT` blijft 1:
- `modus_bron`: `"app"` als Snel uit de app kwam, anders leeg.
- `velden`: wat de bewoner bij deze paal kan zetten (`paal_velden` in entiteit.py). Met Zonder accustand, in de
  goedkope uren (`goedkoop_blok`) alleen `modus` en `pauze`: geen klaar-tijd, geen doel en geen schema, want die
  gelden dan niet. Anders `klaar_tijd`, `doel`, `schema`, `modus`, `pauze`. Dezelfde grens als `klaarTijdTelt` in
  toepassing.js. De eigenaar op 04-11-2026, over een kaart die bij zo'n paal een klaar-tijd en "laden tot" liet zien:
  "ik wil er niet in hebben dat ik dat kan aanvinken. alleen nu starten bijvoorbeeld."

Proef 237 in test_coach.py: hervat in de avondpiek, een herstart erna, Snel van de kaart, een pauze die afloopt, een
herstart midden in de pauze, een limiet die even weg was, een paal die zijn 0 nog niet liet zien, een Alfen, een
coach die zelf laadt, en wat de kaart leest.


## Iets anders stuurt de Easee ook: één melding, en de coach vecht niet (v0.198.0)

In de woning van de eigenaar op 05-11-2026 ging slim laden van Easee aan, 14 s na het inpluggen. Dat kwam via de cloud
van Easee: in Home Assistant zonder gebruiker en zonder dienst, en de knop op de paal stond uit. Wie het aanzette is
niet te zien. Daarna zette Easee de limiet van de paal binnen 3 tot 35 s terug op 6 A, elke keer dat de coach 16 A
schreef, en de dynamische limiet van de groep op 16, 0 en 0 A. De auto laadde op één fase met ongeveer 1,3 kW, met
elke minuut een paar seconden 16 A, en de coach meldde "zet de auto op eenfasig". Twee sturingen die om dezelfde
limiet vechten, en een advies dat niet klopte.

Nu doet de coach bij een Easee wat hij bij een batterij al deed (`VREEMD_RONDEN`, `VREEMD_PAUZE`):
- **Slim laden van de paal zelf staat aan** (`_slim_laden`: een switch aan hetzelfde apparaat met `smart_charging` als
  `translation_key` of aan het eind van de unique_id): dan laat de coach de paal los zolang het aanstaat. Staat het
  uit, dan stuurt hij in de volgende ronde weer. Aan of uit geeft meteen een ronde.
- **Een limiet van de coach wordt overschreven** door een die niet van hem is (niet bij zijn laatste drie opdrachten,
  geen 0 en niet het maximum), twee keer (`_vreemd_aantal`, één keer per opdracht van de coach), of zo'n limiet
  blijft `VREEMD_PROEF` (10 minuten) staan zonder dat de coach opnieuw schrijft: dan laat hij de paal een uur los.
  Daarna schrijft hij weer. Wordt hij weer overschreven, dan weer een uur; blijft zijn limiet 10 minuten staan, dan
  is het over en verdwijnt de tip.
- **Loslaten** is: niets schrijven, ook geen 0. Behalve voor de zekering: is er geen ruimte (`no-room`), of geeft de
  ander meer dan er onder de zekering en de groep past (`ceiling_amps` zonder het maximum van de auto), dan zet de
  coach zijn besluit er toch in. Na het loslaten schrijft hij meteen, ook als zijn besluit niet veranderde.
- **Eén kritieke melding per beurt** (de tip, `tipsoort` "vreemd"), zonder entiteit-id. Hij zegt wat er gebeurt en
  niet wie het deed: "Slim laden staat aan in de Easee-app en stuurt hem ook. De coach laat hem los tot het uit
  staat." of "Iets anders stuurt hem ook: de limiet gaat steeds naar 6 A, en dat doet de coach niet. De coach laat
  hem los en probeert het elk uur opnieuw. Zet de andere sturing uit, zoals slim laden in de Easee-app." Deze tip gaat
  voor de fasemelding: dan is het profiel van de auto niet de oorzaak.
- Een keuze van de bewoner in de coach (de modus, Snel, de pauze) krijgt meteen een nieuwe poging, behalve tegen slim
  laden van de paal zelf.
- Geen hervat in de app (`_app_hervat`) zolang er iets anders meestuurt.
- Het overleeft een herstart: wat de coach zag, sinds wanneer hij loslaat en de limiet staan bij de knoppen in de
  opslag (`foreign`, `foreign_since`, `foreign_probe`, `foreign_amps`), en de melding gaat niet opnieuw.
- Een Alfen krijgt zijn limiet elke ronde opnieuw en kent dit niet.

**De fasemelding noemt de groep.** Geeft de dynamische limiet van de groep van een Easee maar op één fase stroom
(`state_dynamicCircuitCurrentP1` tot en met `P3` op de entiteit van `circuit_limit`, `_groep_een_fase`), en laadt de
auto op één fase terwijl het profiel driefasig zegt, dan zegt de coach: "Hij laadt op één fase, want de groep van de
paal krijgt in de Easee maar op één fase stroom. Aan de auto ligt het niet; laat het profiel zoals het is." Zonder die
attributen blijft de melding zoals hij was.

Proef 239 in test_coach.py: de reeks van de eigenaar (twee keer overschreven, één melding, daarna niets geschreven), een
herstart terwijl hij loslaat, een nieuwe poging na een uur, een keuze van de bewoner, de ander die weg is, een limiet
die blijft staan, de zekering die voorgaat, slim laden aan en uit, een Alfen, en de fasemelding met en zonder de
fasen van de groep. Elke beveiliging is met een mutatie nagekeken.

**Wat er overblijft:** stuurt iets anders de paal alleen naar het maximum, dan ziet de coach dat niet als een tweede
sturing (dat kan ook de app of een houdbaarheid die afloopt zijn). Gezien is dat nog niet.


## De paal kiest zelf één fase: uitleg in plaats van kritiek (v0.200.0)

Bij een klant op 28-10-2026 ging een Easee in de automatische fasemodus midden in de beurt naar één fase, en na een
kwartier vanzelf terug naar drie. Op 05-11-2026 begon hij bij het inpluggen op één fase, zes minuten lang, terwijl
dezelfde Ford er 25 minuten eerder op drie fasen laadde. Beide keren kwam de kritieke melding "zet de auto dan op
eenfasig", en dat advies was fout: het profiel klopte, de paal koos zelf.

Nu houdt de coach per auto aan een paal bij wat hij zag (`car_phases` in de instellingen: `three`, wanneer hij er voor
het eerst op drie fasen laadde, en `one`, hoeveel beurten alleen op één fase). Drie fasen gezien gaat meteen de
opslag in en overleeft een herstart; een beurt op één fase telt als de kabel eruit gaat.
- **Laadde deze auto hier ooit op drie fasen** (in deze beurt of een eerdere), dan geen kritiek en niet naar de
  telefoon, ook niet de melding over de laderlimiet. Op de kaart en één keer in de geschiedenis: "De paal laadt nu op
  één fase. Dat kiest hij zelf; deze auto laadde hier eerder op drie fasen. De coach rekent zolang met één fase."
  (`_fase_uitleg`, tipsoort `fase-uitleg`).
- **Nog nooit op drie fasen**: de melding van nu ("Dit profiel staat op driefasig ..."), maar pas vanaf de tweede beurt
  op één fase (`FASE_BEURTEN`), niet in de eerste.
- De groep op één fase (v0.198.0) blijft gaan zoals hij ging; een auto die eenfasig staat en driefasig laadt ook.
- Het rekenen verandert niet: één fase zolang die gemeten wordt (`phases_measured`), na `FASEMETING_RONDEN` op drie
  weer drie.
- Een Alfen zonder fasewissel net zo; een Alfen met fasewissel krijgt niets, zoals altijd.

Proef 241 in test_coach.py: van drie naar één midden in de beurt, een nieuwe beurt meteen op één fase met een herstart
erin, een auto die nooit driefasig was (eerste beurt niets, tweede de melding), de laderlimiet, en een Alfen met en
zonder fasewissel. Proef 21, 51, 133 en 239 gaan uit van een auto die al een beurt op één fase had, en in het
virtuele huis ook `easee-een-fase-groep` en `alfen-een-fase-zon` (`een_fase_eerder`). Het scenario
`easee-een-fase-drie-eerder` is dezelfde beurt met een auto die er eerder op drie fasen laadde: geen melding, even snel
vol. Elke beveiliging is met een mutatie nagekeken.


## Na een opstart eerst herstellen, dan melden (v0.203.0)

In een klantwoning ging op 04-11-2026 de stroom uit, en Home Assistant kwam op zonder netwerk. De Easee-integratie
laadde zonder paal, de Growatt-integratie gaf een fout. De coach meldde de paal na een minuut als kritiek ("kan het
vermogen van je laadpaal al een minuut niet lezen") en na tien minuten nog eens (de sensorwacht), en een stekker na twee
minuten. Pas bij de eerste controle, een kwartier na de opstart, herlaadde hij de integraties (v0.195.0), en binnen drie
seconden was alles terug. Die avond gebeurde het nog twee keer: vier kritieke meldingen over iets wat de coach daarna
zelf herstelde.

Nu wacht de coach met melden over wat bij zijn eerste ronde al weg was (`_opstart_rust`), tot `OPSTART_RUST`: de eerste
controle (`INTEGRATIE_CONTROLE`) en vijf minuten om terug te komen.
- Komt het in die tijd terug, dan is er niets gemeld, en dus ook geen "doet het weer".
- Is het daarna nog weg, dan komt de melding van altijd, met alles wat tegelijk stilviel erbij.
- Het geldt voor de sensorwacht, de melding over de netmeting of het vermogen van de paal (de tip blijft op de kaart
  staan, alleen de melding wacht), een paal die geen opdracht aanneemt (`_async_paal_weg`) en een stekker die altijd
  aan moet en niet bereikbaar is (niet een stekker die uit staat: die zet de coach zelf aan).
- Wat na de eerste ronde wegvalt, telt zoals altijd.
- Een herstart is een nieuwe start: het moment is de eerste ronde van deze coach (`_opstart`), en er hoeft niets te
  worden bewaard. Op 04-11 was de rust om 17:07 om; van de drie kritieke meldingen na de opstart was alleen die van de
  haard overgebleven, een stekker die tot 17:51 weg bleef.

Stekkers die na elkaar wegvallen staan in `docs/smart-plug.md`. Proef 244 in test_coach.py: de sensorwacht (terug na de
herstelpoging, nog weg na de rust, later weggevallen, een herstart halverwege), een paal die geen opdracht aanneemt
vanaf de opstart en vanaf een minuut later, het vermogen van de paal in een hele ronde, en de stekkers. Elke beveiliging
is met een mutatie nagekeken. Vijf oudere proeven bleven ongewijzigd groen.

## De paal meldt een auto, maar de auto zegt dat hij weg is (v0.208.0)

In een klantwoning op 07-11-2026 reed de Tesla om 15:38 weg. De Alfen bleef "auto aangesloten" en modus 3 `B1`
melden, ook na een herstart van Home Assistant om 18:49. De coach geloofde de paal, plande "wacht tot 02:00" en bood
om 02:00 13 A aan. Om 02:20 kwam de kritieke melding: "neemt al 20 minuten geen stroom af ... Meestal helpt het om de
kabel er even uit te trekken". Er zat geen kabel in een auto. Daarnaast wekte de coach de Tesla van 19:00 tot 01:00
elk uur. Om 02:00:11 nam hij ook de batterij over, "want de laadpaal gaat laden". De Tesla wist het de hele tijd:
kabel `off`, laadklep dicht, locatie `not_home`.

Nu mag de auto de paal tegenspreken (`_auto_zegt`):
- **Twee velden in het autoprofiel, allebei optioneel.**
  - **Locatie** (`location_entity`): leeg is de `device_tracker` op hetzelfde apparaat als het accupercentage, uit
    het register (`_auto_locatie`). Zo werkt het bij een Tesla zonder dat iemand iets invult.
  - **Kabel in de auto** (`plug_entity`): een binary_sensor. De kabelsensor van een Tesla heeft device_class
    connectivity, niet plug, dus de coach raadt niet en gebruikt alleen wat aangewezen is. Sinds v0.213.0 ook een
    sensor met tekst, en vanzelf een kabelsensor die zich als zodanig laat kennen; zie hieronder.
- **Wanneer:** zegt de auto `AUTO_WEG_NA` (tien minuten) dat hij niet thuis is (alles behalve `home`, ook een zone),
  of dat er geen kabel in zit, terwijl de paal een auto meldt en niet laadt. Onbekend of onbeschikbaar telt niet. De
  tien minuten komen uit `last_changed`. Daarbij nog twee voorwaarden:
  - De paal meldt de auto zelf ook al tien minuten (`_paal_auto_sinds`). Een gastauto die net ingeplugd is terwijl
    de eigen auto weg is, is geen paal die hangt.
  - Wat de auto zei telt alleen als het begon na de laatste keer dat de paal in deze aansluiting laadde
    (`_paal_laadde`, `paal-laadde:<paal>` in het geheugen). Bij de klant laadde de Tesla tot 05:45 en reed hij om
    15:38 weg; dat telt. Een gast die geladen heeft en vol is, terwijl de eigen auto al eerder weg was, telt niet.
- **Wat er dan gebeurt:**
  - Geen kritieke "neemt geen stroom af".
  - Eén gewone melding: "{paal} meldt een auto, maar {auto} is niet thuis. Hangt er een andere auto aan, kies die dan
    op de kaart. Anders hangt de paal: haal de kabel eruit en doe hem er weer in." Of "... maar de kabel zit niet in
    {auto}." Eén keer per keer dat het gebeurt. Of hij al gemeld is, overleeft een herstart (`auto-weg:<paal>` in het
    geheugen).
  - Het besluit zegt de eerste zin erbij.
  - Geen wekken, ook niet elk uur. Niet thuis telt daarvoor meteen; een kabelsensor kan bij het inpluggen even
    achterlopen, dus die pas na de tien minuten.
  - De paal zegt de batterij en de boiler niets toe (`_toezeggingen`), ook niet voor een groep zonder meter.
- **Wat de auto nu zegt, ook korter dan tien minuten** (`_weg_nu`): geen kritieke "neemt geen stroom af" over
  die auto, en geen herstart van de paal omdat de accustand "niet vol" zegt. In het virtuele huis was de auto om
  15:12 vol, reed hij om 15:38 weg op 27%, en startte de coach de paal opnieuw met een kritieke melding over 27%.
- **De sturing van de paal blijft zoals hij was**, voor Easee en Alfen gelijk: er kan een andere auto aan hangen.
  Laadt die, dan is er niets aan de hand. Het einde staat alleen in de geschiedenis: "{paal} meldt geen auto meer",
  "{paal} laadt weer", "{auto} is weer thuis" of "De kabel zit weer in {auto}".
- **Een herstart:** daarna begint `last_changed` opnieuw, dus de auto zegt tien minuten niets. Dat telt niet als "weer
  thuis": dat komt alleen als de auto het zelf zegt (`_auto_zegt` geeft ook of hij het nu zegt).
- **Daarna:** "neemt geen stroom af" telt pas vanaf het moment dat de auto weer thuis is (`_weg_eind`), niet over de
  tijd dat hij weg was.
- **Een auto zonder locatie of kabelsensor:** alles zoals altijd.

Waarom de batterij: de toezegging van de paal (13 A gevraagd, nog niet getrokken) maakte de ruimte voor de batterij
krap, en dan neemt de coach hem over. Na twee ronden zonder afname valt die toezegging al weg, maar het overnemen was
dan gebeurd. Bij een auto die weg is telt hij vanaf de eerste ronde niet.

Proef 248 in test_coach.py:
- ter vergelijking thuis en kabel erin (de kritieke melding zoals altijd);
- niet thuis, en alleen de kabel;
- de tien minuten;
- een gastauto die laadt;
- elk uur wekken;
- de toezegging;
- een herstart halverwege;
- een auto zonder die velden;
- de locatie uit het register;
- een Alfen.

In het virtuele huis `alfen-auto-weg` en `alfen-auto-weg-gast`.

## Weg is ver weg, en een kabelsensor met tekst (v0.213.0)

In een klantwoning op 09-11-2026 ging de auto over op een andere integratie. Het autoprofiel wees naar de nieuwe
accustand, en daarmee nam de coach vanzelf de nieuwe `device_tracker` op hetzelfde apparaat. Die zei `not_home`
terwijl de auto aan de paal hing: de zone Thuis had een straal van 13 m, en de auto stond 17 m van het midden. Na
tien minuten had de coach "is niet thuis" gemeld, de paal niet opnieuw gestart bij "klaar" en niet vol (eis 7), de
kritieke "neemt geen stroom af" overgeslagen en de batterij geen ruimte voor de auto gelaten. De bewoner zette de zone
op 42 m. De straal van een zone is een instelling van de bewoner, en een oprit valt makkelijk buiten een kleine zone.

En de kabelsensor van die auto is een `sensor` met `CONNECTED` en `DISCONNECTED`. Het veld Kabel in de auto las
alleen `off` van een binary_sensor.

Nu:
- **Weg is ver weg** (`_weg_sinds`, `_ver_van_huis`). Heeft de locatie `latitude` en `longitude`, en `zone.home`
  ook, dan telt alleen de afstand tot het midden van Thuis (haversine, `_afstand_m`). Weg is meer dan
  `AUTO_WEG_AFSTAND` (250 m), of de straal van de zone als die groter is, plus `gps_accuracy`. Een zone van de buren
  op 100 m is dus thuis, een zone Werk op 3 km weg.
- **Zonder coördinaten** blijft het zoals v0.208.0: alles behalve `home` is weg, ook een andere zone. Een opgegeven
  Locatie volgt dezelfde regel als de gevonden tracker.
- **De tien minuten vanaf het wegrijden.** Een tracker die op de oprit al `not_home` zei, houdt die toestand als de
  auto wegrijdt, dus `last_changed` is dan van de avond ervoor. De coach onthoudt wanneer hij de auto voor het laatst
  dichtbij zag (`_dichtbij`) en telt vanaf het latere van de twee. Niet in de opslag: na een herstart telt het vanaf de
  herstart, zoals `last_changed`, en "al gemeld" staat al in het geheugen (`auto-weg:<paal>`).
- **De kabel als tekst** (`KABEL_UIT`). Als "geen kabel" tellen `off`, `disconnected`, `unplugged`, `false` en
  `not_connected`, zonder hoofdletters. Alleen die; elk ander woord zegt niets. Onbekend en onbeschikbaar tellen niet.
  Het veld laat al elke entiteit kiezen.
- **Vanzelf een kabelsensor** (`_auto_kabel`), zoals de tracker: is het veld leeg, dan neemt de coach van het apparaat
  van de accustand een binary_sensor met device_class plug (zoals Home Assistant die bedoelt: aan is ingeplugd), of een
  sensor met `plug` in zijn `translation_key` of zijn naam. Geen binary_sensor op naam: een kabelslot heet ook plug en
  zegt `off` als het open is. Een Tesla blijft zonder: die kabelsensor heeft device_class connectivity. De werkplaats
  koos dit op 09-11-2026: van zo'n sensor telt alleen de vaste lijst, dus een sensor die iets anders zegt doet niets.

Proef 255 in test_coach.py: de oprit, 5 km, een zone Werk op 3 km en een zone op 100 m, een tracker zonder
coördinaten, de grens met de straal en de gps, wegrijden van de oprit, de kabel als tekst, een kabelsensor die vanzelf
gevonden wordt (en een slot dat het niet is), en een herstart halverwege. In het virtuele huis `alfen-auto-oprit`: een
tracker die de hele dag `not_home` zegt op 17 m, dezelfde kilowatturen als `alfen-auto-weg`, en om 15:48 dezelfde ene
melding als hij 5 km verderop staat.

## De auto komt terug na een paal die bleef hangen: een nieuwe beurt (v0.216.0)

In een klantwoning bleef een Alfen van 07-11-2026 05:45 tot 08-11 18:10 op `B1` en "auto aangesloten" staan, ook toen
de Tesla weg was. Voor de coach was het één beurt van anderhalve dag. Om 08:00 ging de klaar-tijd voorbij en zette hij
de beurt op te laat (`_te_laat`, eis 7), en een herstart om 10:52 zette dat uit het geheugen terug. Om 18:10 stak de
bewoner de Tesla echt in; de Alfen ging van `B1` meteen naar `C2`, zonder dat de kabel er voor de paal uit was. De
coach laadde door op vol vermogen ("De klaar-tijd is voorbij en de auto is nog niet vol"), 15,25 kWh tegen 0,50-0,51 in
plaats van 0,40 om 23:00: ongeveer € 1,79 te veel. De vooruitblik plande intussen 23:00 en 03:00.

Nu, voor Easee en Alfen gelijk:
- **Geen te laat voor een auto die zegt dat hij weg is** of dat er geen kabel in zit (`_weg_nu`, v0.208.0). Die
  afspraak kon niemand halen; de volgende klaar-tijd telt.
- **Komt de auto terug** (thuis, de kabel weer in de auto, of de paal laadt) nadat hij als weg gemeld was
  (`_async_auto_weg`), dan is dat een nieuwe beurt (`_async_terug_na_weg`). De oude beurt gaat dicht zoals bij een kabel
  die eruit gaat (`_beurt_afsluiten`, in Sessies, als vorige beurt op de kaart, zonder verslag want de auto reed al uren
  eerder weg), en alles ervan wordt vergeten zoals bij "geen auto" (`_async_beurt_vergeten`): te laat, de klaar-tijd
  waar hij naartoe werkte, de pauze, het mikpunt, het wekken, de herstart van eis 7, het tempo, een opgegeven accustand.
  Ook een gastauto die gaat laden is zo een nieuwe beurt.
- **Een herstart:** dat de auto als weg gemeld was staat in het geheugen (`auto-weg:<paal>`), dus komt hij tijdens of
  na een herstart terug, dan is het ook een nieuwe beurt, en te laat dat het geheugen van de oude beurt terugzette
  (`laden:<paal>`) gaat mee weg; de ronde schrijft `laden:<paal>` daarna zonder.
- **Een auto zonder locatie of kabelsensor:** alles zoals altijd, ook te laat. Een veilige vangst zonder die velden
  (een paal die na de klaar-tijd nog `B1` meldt zonder een kWh te leveren) zou raden: een auto die vol was en weer
  wil laden ziet er net zo uit. Dus niet.

Proef 258 in test_coach.py: thuis en niet vol (te laat zoals altijd), weg en geen kabel (niet te laat), terug met wat
er van de oude beurt stond, een herstart terwijl hij weg is, en een auto zonder die velden. In het virtuele huis
`alfen-auto-terug`: de klaar-tijd van dinsdag gaat voorbij terwijl de auto weg is, hij komt dinsdag om 18:10 terug op
27%, laadt niet op de avond maar in de goedkope nacht, en is woensdag om 04:51 vol.

## De paal is offline: één keer herladen, en het zeggen (v0.209.0)

In een klantwoning op 08-11-2026 ging de automaat van de Easee uit. De integratie bleef op loaded met de laatste
waarden; alleen de sensor online ging uit (`binary_sensor` met device_class connectivity). De herlaadregels van
v0.166.0 (een integratie die niet geladen is) en v0.188.0 (alles een uur `unavailable`) grepen dus niet in. De coach
bleef "Laadt" zeggen, schreef elke minuut "bevestigde de limiet niet; toch gestart" in het log, en niemand zei dat
de paal weg was.

Nu (`_async_paal_online`, `_async_offline_melden`):
- **Welke sensor:** het nieuwe veld Online van de paal (`entities.online`, Easee en Alfen), en leeg elke
  `binary_sensor` met device_class connectivity op hetzelfde apparaat als de paal (`_online_entiteiten`). Geen
  merknamen. Geen sensor, of onbekend of onbeschikbaar: alles zoals altijd.
- **Offline** is elke sensor al `PAAL_OFFLINE_NA` (twee minuten) uit. Die sensor knippert ook: diezelfde avond om
  19:06 anderhalve minuut.
- **Wat er dan gebeurt:**
  - Het besluit wordt `offline`: "Laadpaal is offline sinds 23:08. De coach stuurt hem weer zodra hij terug is."
  - De sensor van de paal zegt "Offline sinds 23:08", met `stand` offline en het attribuut `offline_sinds`.
  - Niets naar de paal, dus ook geen "toch gestart". Eén logregel als hij offline gaat en één als hij terugkomt.
  - Geen wekken, geen proefladen, geen tijdlijn, en geen accustand vragen.
  - De herstart van eis 7 en "de auto is weg" (v0.208.0) wachten. Wat de paal laatst zei is van voor hij wegviel.
- **Herladen, één keer per storing:** na `PAAL_OFFLINE_HERLADEN` (vijf minuten) de integratie van de sensor, met
  dezelfde tijdslimiet als v0.166.0. Dat helpt als het aan de kant van Home Assistant hangt. Heeft de paal geen
  stroom of geen netwerk, dan blijft hij offline. Tijdens het herladen is de sensor even onbeschikbaar; dat laat de
  stand zoals hij was, en "sinds" blijft het moment dat hij echt offline ging.
- **Eén melding** `PAAL_OFFLINE_MELDEN` (tien minuten) na het herladen: "Laadpaal is sinds 23:08 offline en komt niet
  terug na herladen. Staat de automaat aan en heeft hij internet?" Zonder integratie om te herladen zonder "na
  herladen". Alleen als de coach zonder de storing zou laden. Een automaat die bewust uit staat zonder auto die moet
  laden, stoort niemand. Niet tussen 22:00 en 07:00 (`PAAL_OFFLINE_RUST`); wilde hij 's nachts laden, dan komt de
  melding om 07:00. Een gewone melding, geen kritieke.
- **Terug:** de sensor online staat in de lijst die de coach volgt (`_watch`), dus zodra hij aangaat komt er een
  ronde, en de coach vergat wat hij het laatst stuurde (`_last`), dus hij schrijft meteen. "Laadpaal is weer online."
  gaat alleen in de geschiedenis, en alleen als er herladen of gemeld was. Sinds v0.210.0 is online alleen niet
  genoeg; zie hieronder.
- **Herstart:** sinds wanneer, of er herladen is, of het gemeld is en of hij 's nachts wilde laden staat in
  `paal-offline:<paal>` in het geheugen. Na een herstart herlaadt hij dus niet nog eens en meldt hij niet twee keer.

Proef 249 in test_coach.py:
- online;
- offline na twee minuten, herladen, de melding om 14:15;
- terug;
- zonder auto die moet laden;
- de nacht;
- twee herstarts;
- knipperen;
- onbekend;
- het veld zelf;
- een Alfen.

In het virtuele huis `paal-offline` (overdag) en `paal-offline-nacht` (de melding om 07:00).

## Online na herladen is nog niet terug (v0.210.0)

v0.209.0 draaide in dezelfde klantwoning op 09-11-2026 vanaf 04:31, met de automaat van de paal nog uit. Na elke
herstart en elke herlaadbeurt zei de Easee-integratie 17:59 lang online, met de oude stand uit de cloud: dezelfde
status en spanning als vóór de storing, en `latestPulse` op het moment van laden. De coach geloofde dat. Hij zette
"weer online" in de geschiedenis en laadde op 16 A met de regel deadline. Na 18 minuten begon er een nieuwe storing
met een nieuwe herlaadbeurt: een rondje van 23 minuten. De melding kwam nooit, want die wacht tien minuten na het
herladen, en de storing was drie seconden na het herladen al voorbij.

Nu (`_paal_doet_iets`, `PAAL_ECHT_TERUG`):
- **Terug is pas terug** als de sensor online aan staat én de paal zelf iets zegt dat er in de storing nog niet stond:
  een status, een stroom of een limiet (`PAAL_TEKENEN`: status, current, dynamic_limit, en bij een Alfen charging,
  connected, mode3). Alles wat de integratie tijdens de storing gaf, telt niet: dat is de oude stand. De accustand
  en de plek van de auto horen er niet bij, want die veranderen ook als de paal geen stroom heeft.
- **Of na `PAAL_ECHT_TERUG`** (30 minuten) online. Dat is ruim boven de 18 minuten die de cloud na herladen of een
  herstart online zegt.
- **Tot dan blijft het dezelfde storing:**
  - de kaart blijft "Offline sinds 04:49";
  - geen tweede herlaadbeurt en geen "weer online";
  - wat er gemeld is en dat hij 's nachts wilde laden blijft staan, dus de melding komt zoals bedoeld.
- **Eén keer schrijven per keer online.** Zegt de integratie online en wil de coach laden, dan schrijft hij één keer
  wat hij wil. Een paal die echt terug is, neemt die limiet aan, en dat is een nieuw teken. Geen "toch gestart" elke
  minuut.
- **Iets anders stuurt de paal** (v0.198.0) telt niet zolang de paal offline is. Een limiet die niet aankomt leek
  anders op een tweede sturing, en na de storing kwam er dan een kritieke melding.
- **Herstart:** wat de paal in de storing zei staat bij de storing in `paal-offline:<paal>`. Online bij het opstarten
  beëindigt de storing dus ook niet.
- **De herlaadregel in het log** noemt de integratie bij zijn domein. De titel is bij een Easee het e-mailadres van
  het account, en dat hoort niet in een log dat iemand doorstuurt.

De keerzijde: een paal die na een korte storing terugkomt zonder auto die moet laden, en die verder niets laat zien,
staat 30 minuten te lang op Offline. De coach wilde dan toch niets van hem.

Proef 252 in test_coach.py:
- overdag: herladen, 18 minuten online met de oude stand, één keer geschreven, de melding om 10:15;
- een herstart midden in de storing;
- 30 minuten online;
- een nieuwe status;
- de nacht, met de melding om 07:00;
- een Alfen;
- het domein in de herlaadregel.

In het virtuele huis `paal-offline-herladen`, `paal-offline-herladen-nacht` (met een herstart om 04:31) en
`alfen-offline-herladen`, met een integratie die na herladen 18 minuten online zegt (`paal_cache_min`).

## Klaar blijft klaar na een dip van de Equalizer (v0.209.0)

In een klantwoning was een auto op 07-11-2026 om 04:38 klaar, op een geschatte 72%. Op 08-11 om 13:39 zette de
Equalizer de paal op 0 A, en een Easee die `completed` is springt dan naar `awaiting_start`. Eerdere dips naar 6 A
die dag lieten `completed` staan. De coach las alleen de status van nu en plande de beurt opnieuw. Hij wekte de auto
om 20:00 en meldde om 20:20 als kritiek dat hij geen stroom afnam.

Nu (`_klaar_blijft`, `KLAAR_BLIJFT`): meldde de paal deze beurt `completed`, en wacht hij daarna alleen weer
(`awaiting_start`, `ready_to_charge`, de wachtstanden van de lastbewaking), dan is de auto nog klaar. Dat houdt op als:
- de kabel eruit gaat, of de paal iets anders meldt, zoals een storing;
- de auto zelf weer laadt (`charging`);
- de coach de paal een keer opnieuw start (eis 7): meldt hij daarna weer klaar, dan geldt dat weer;
- de bewoner iets kiest: Snel, een modus, een doel (`_klaar_vergeten`), of een andere auto of accustand
  (`_klaar_keuze`).

De coach schrijft bij een klare auto niets (`NO_WRITE_RULES`). Geeft de Equalizer daarna weer stroom en wil de auto nog
iets, dan gaat de paal vanzelf laden en ziet de coach dat.

Alleen met een eigen statussensor: wat de coach bij een Alfen zelf afleidt (`_status_afgeleid`) blijft zoals het was.

In het geheugen als `paal-klaar:<paal>`, met het moment van de ene herstart erbij. Zonder dat moment startte een
herstart van Home Assistant de paal nog een keer opnieuw, en dan was klaar weer weg.

Proef 250 in test_coach.py:
- de dip;
- een herstart;
- de auto die zelf weer laadt;
- kabel eruit en erin;
- Snel;
- een nieuwe accustand;
- een Alfen.

In het virtuele huis `klaar-equalizer-dip`.

## Neemt de paal de limiet niet aan, dan gaat de melding over de paal (v0.209.0)

Dezelfde avond om 20:20: "neemt al 20 minuten geen stroom af ... trek de kabel eruit". De paal had toen sinds 19:50
geen stroom. Zijn limiet bleef op 0 A staan terwijl de coach 16 en daarna 6 A schreef.

Staat de teruggelezen limiet (`dynamic_limit`) bij die melding onder wat de coach aanbiedt (en onder `MIN_AMPS`), dan
gaat de melding over de paal: "Laadpaal neemt al 20 minuten de stroom van de coach niet aan en blijft op 0 A staan.
Tesla staat op 27%. Zo wordt 07:00 niet gehaald. Kijk of de paal stroom en internet heeft." Nog steeds kritiek. Zonder
teruggelezen limiet, of als hij klopt, gaat de melding over de auto, zoals altijd.

Proef 251 in test_coach.py.

## Een paal die de stroom aanneemt en niets vrijgeeft: de paal, niet de auto (v0.241.0)

In een klantwoning stak de bewoner op 21-11-2026 om 12:00 een Tesla in een Alfen. De coach schreef 13 A, en de paal
nam dat aan (de teruggelezen limiet stond op 13). Toch bleef de modus 3-toestand op `B1`, "aangesloten, de paal biedt
niets aan" (IEC 61851), en de toegepaste stroom op 0 A. De Tesla zei `no_power`. Om 12:20 kwam de kritieke melding
"neemt al 20 minuten geen stroom af ... trek de kabel eruit", en na het proefladen nog een met "Trek de kabel er even
uit". Op de kaart: "Kijk of het laden in de auto zelf is uitgesteld of geblokkeerd." Alle drie wezen de auto aan. Het
gebeurde ook op 04-11 en 23-11. Op 04-11 kwam de paal pas los na twee herstarts. Op 22-11 en 24-11 kwam hij vanzelf los
toen de coach na uren 0 A bij de geplande start weer stroom zette. Wat hem tegenhield is niet gevonden; de paal hangt
aan een backoffice, en wat die doet staat niet in Home Assistant.

**Het teken** (`_houdt_tegen` in coach.py, `Charger.paal_houdt_tegen`): modus 3 op `B1`, de kabel erin, en de
teruggelezen limiet (`dynamic_limit`) minstens `MIN_AMPS`. Na de 0 A van de coach staat een Alfen ook op `B1`, en dan
telt het niet. Zonder teruggelezen limiet telt `B1` alleen. Op `B2` (aanbod, de auto neemt niets) blijft het de auto.
Een paal zonder modus 3-toestand, zoals een Easee, houdt nooit tegen. Een veld voor de toegepaste stroom is er niet:
`B1` met de limiet aangenomen zegt het al.

**Wat de bewoner ziet:**
- Op de kaart, na dezelfde minuut als bij de auto (`WAITING_SECONDS`): "De coach biedt 13 A aan, maar de paal geeft
  niets vrij aan de auto." Plan: "De paal houdt de stroom zelf tegen. Kijk in de app van de paal of daar iets het
  laden tegenhoudt; helpt dat niet, herstart de paal." (`+paal-houdt-tegen`). In Historie: "een paal die de stroom
  zelf tegenhield".
- Na 20 minuten aanbod: "Laadpaal geeft al 20 minuten geen stroom vrij aan Tesla, hoewel de coach 13 A aanbiedt. ...
  De paal houdt de stroom zelf tegen: kijk in de app van de paal ..., en herstart de paal als dat niet helpt." De
  melding van v0.209.0 (een limiet die niet aangenomen is) gaat voor.
- Na drie mislukte proeven: "Laadpaal geeft geen stroom vrij aan Tesla. De coach probeerde het 3 keer. ..." Hield de
  paal bij de laatste proef tegen, dan deze; anders die over de kabel, zoals altijd.

De coach blijft het elke ronde proberen, zoals nu. Herstarten doet hij niet: bij alfen_modbus is daar geen knop voor,
en een paal uitzetten is niet aan de coach. Een ronde die tegengehouden werd telt niet als een auto die niets nam
voor het gemeten plafond (`auto_neemt_niets`).

Proef 279 in test_coach.py, proef 8 in test_planner.py, en in het virtuele huis `alfen-houdt-tegen` (de paal houdt
van 07:00 tot 11:00 tegen, de bus is daarna op zon om 15:11 vol), dezelfde met een herstart om 09:30 (elke melding
één keer), en `alfen-auto-wordt-niet-wakker` (`B2`: geen woord over de paal). Niet aan een echte Alfen beproefd.

## Een herinnering als de auto niet aan de paal hangt (v0.212.0)

In een klantwoning werd de bus op 08-11-2026 vergeten aan te sluiten. Om 20:09 stond hij op 18%, de klaar-tijd was
07:00, en pas op 07-11 om 03:17 was hij de vorige keer ingeplugd, op 11,5%. De eigenaar op 09-11-2026: "altijd om x uur
een notificatie sturen als auto onder x% is", en een slimme, "zelflerend obv rij- of laadgedrag". Hij koos het
voorstel van de werkbon: vast en slim allebei, met een keuze per paal, standaard 21:00 en 50%, en een eigen soort
"herinnering" in Meldingen, standaard aan.

**Instellen, bij de paal** (`reminder` op het apparaat, `herinnering_instelling` in planner.py): Uit (standaard),
Vast of Slim, met een tijd (21:00), een drempel (50%) en bij Slim een reserve (10%). Alleen bij een paal met een auto.

**Wanneer** (`_async_herinnering` in coach.py), elke ronde, per paal die de coach stuurt:
- De paal zegt zelf dat er geen auto aan hangt (`_paal_zonder_auto`) en is niet offline. Zegt hij niets, dan niets.
- Er staat een klaar-tijd aan (`_volgende_klaar`, uit het schema), en de accustand ligt onder de drempel.
- Op de gekozen tijd, de laatste keer vóór de klaar-tijd. Haalt de coach de klaar-tijd vanaf dan niet meer, met zijn
  uur reserve (eis 2, `_latest_start`), dan een half uur vóór dat laatste moment (`herinnering_moment`). Met de echte
  uren, ook op de dag van 23 en van 25 uur.
- Eén keer per klaar-tijd (`herinnering:<paal>` in het geheugen), dus ook na een herstart om 21:05 niet nog eens, en
  ook niet als de kabel erin en weer uit gaat. Drie uur na het moment niet meer (`HERINNERING_TE_LAAT`), zoals na een
  herstart midden in de nacht.

**Slim** (`autoverbruik_bij`, `verbruik_op`, `herinnering_drempel`): de coach telt per dag wat de accustand daalt;
een stijging van 2% of meer is laden en telt niet, aan de paal of ergens anders. Minder is ruis. Een dag telt als de
accustand er 18 uur van te lezen was. De drempel is het 80e percentiel van die weekdag over acht weken, plus de reserve.
Een weekdag met minder dan twee metingen neemt alle dagen samen. Onder zeven gemeten dagen geldt de vaste drempel, en
zegt Instellen hoe ver hij is. De lopende dag staat in het geheugen (`autoverbruik:<paal>:<auto>`), een afgesloten dag
in `car_usage` in de instellingen, want het geheugen vergeet na 48 uur.

**De tekst**, met de naam die de bewoner invulde:
- Vast: "Ford staat op 18% en hangt niet aan de paal."
- Slim: "Ford staat op 30%. Morgen rijd je meestal 28%. Vergeet hem niet aan te sluiten."
- De accustand weg: "Ford hangt niet aan de paal. Laatst bekend: 18% om 20:09." Geen schatting.
- Niets bekend, alleen in de vaste stand: "Ford hangt niet aan de paal."

**Wie hem krijgt**: de soort "herinnering" in `ontvangers.py`. Wie er al stond en de soort nog niet heeft, krijgt hem
(`STANDAARD_SOORTEN`), ook met alle andere soorten uit; zo krijgt een tweede bewoner die verder niets wil hem toch.

Keerzijde: bij een auto die lang moet laden (één fase en een grote accu) komt de herinnering ver vóór 21:00, bij
65 kWh op 5% en 14 A op één fase al om 08:12 de ochtend ervoor. Zo stond het in het voorstel.

Proef 81 in test_planner.py (het verbruik, de drempel, het moment, de klokwissel), proef 254 in test_coach.py (vast,
slim, de accustand weg, te weinig tijd, Easee en Alfen, een herstart, het leren met een herstart), de proef "de
herinnering bij de paal" in test_rapport.mjs, en de scenario's `vast-vergeten-aan-te-sluiten` en
`vast-op-tijd-aangesloten`.

## Een opgegeven accustand loopt niet achter op de teller (v0.234.0)

Thuis op 16-11-2026 gaf de eigenaar 12% op voor een auto zonder accusensor, bij teller 281,32. De auto laadde van 20:02
tot 23:35 ongeveer 4 kW en stopte toen op zijn doel van 80%. De teller van de Easee stapt ongeveer eens per uur, en
stond sinds 23:01 op 293,34. `_typed_soc` rekende alleen met de teller: 12,02 kWh, dus 70%. Daarop volgden een herstart
van de paal, 16 A om te wekken, een kritieke melding "70%, niet vol" en een kwartier later het verslag "laadt niet
verder en staat op 70%, 14,4 kWh, 20:02 tot 23:54". De coach telde zelf 14,35 kWh, en dat is 81%.

Nu telt een opgegeven stand zoals `_geladen` en `_staart`: de teller tot zijn laatste stap, en daarna wat de coach zelf
per ronde mat (`_eigen`), maar nooit van vóór de opgave (`_typed_staart`, `_typed_ijk`). In de ronde dat de teller
stapt telt alleen de teller, want de eigen meting legt die stap pas later in de ronde vast. Na een herstart begint de
eigen meting opnieuw. De bewaarde staart van de beurt telt alleen als hij op de tellerstand van nu volgt
(`staart_teller`), en die stand van na de opgave is. Wat er tijdens de herstart en sinds de laatste opslag (tot vijf
minuten) in ging, telt pas als de teller stapt. Zo rekent hij soms te laag en nooit te hoog: te hoog zou hem te vroeg
laten stoppen.

Het oordeel "niet vol" en het verslag wachten op de stand met alleen de teller erbij (`_soc_opgegeven`), zoals
voorheen. De stand met de eigen meting loopt elke ronde door, en dat is geen auto die zich meldt (`_soc_bezonken`).
Het verslag eindigt sindsdien op het moment dat de paal klaar zei, of later als hij daarna nog laadde (`gestopt`), en
niet op het moment van het verslag.

Wat er nog kan: een herstart in de minuten vóór de auto zijn doel haalt. In het scenario
`opgegeven-doel-80-herstart` (herstart om 12:20, auto vol om 12:28) kent de coach 79% in plaats van 80%, en komt er
dus nog één herstart en een melding. Voorheen was dat 71%.

Proef 274 in test_coach.py, en de scenario's `opgegeven-doel-80`, `opgegeven-doel-80-herstart` en
`opgegeven-grens-60` (een auto die echt op 60% stopt krijgt de melding nog wel, nu met 60% in plaats van 54%).
Dezelfde valse herstart zat ook in `herstart-groep` (04:49, "92%") en `groep-paal-en-batterij-los` (05:49, "91%"). In
`herstart-groep` wacht de coach nu van 23:16 tot 00:07 op de goedkopere uren, met en zonder herstarts precies hetzelfde
(€ 17,26 tegen € 17,42); de proef vergelijkt daarom met de nacht zonder herstarts in plaats van "nooit stil".

## De tweede vraag naar de accustand komt bij elke beurt (v0.238.0)

Zonder accustand vraagt de coach er twee keer om (`_async_ask_soc`). De eerste keer als hij wil laden, en de tweede
keer als het vangnet ingrijpt ("is nog steeds niet doorgegeven ... laadt nu door"). Elke vraag heeft een eigen merk in
`_soc_asked`: `<paal>` en `<paal>:deadline`. Dat merk wordt bewaard (`soc_gevraagd`, v0.173.0), zodat een herstart
niet nog eens vraagt.

Bij het afkoppelen (`_async_beurt_vergeten`) ging alleen `<paal>` weg. Het merk van het vangnet bleef staan, ook na een
herstart. Daardoor kwam de tweede vraag per paal maar één keer in zijn hele leven. Dat werd gevonden op 17-11-2026, bij
het nalezen voor de eigenaar. Hij zei: "ik zou nu kunnen rijden en is die leger en dan kan ik het vergeten om te updaten".
- **Nu** gaan bij het afkoppelen allebei de merken weg. Een herstart midden in een beurt vraagt nog steeds niet opnieuw.
- **Een woning waar het merk al van eerder staat**, raakt het kwijt bij het eerstvolgende afkoppelen met deze versie.
  Hangt de auto er tijdens de update al aan, dan komt de tweede vraag pas bij de beurt daarna weer.
- **Proef 276** beproeft het met twee beurten, een herstart midden in een beurt, en een herstart na het afkoppelen.

## Herladen tijdens een internetstoring: nog eens als het internet terug is (v0.240.0)

In een klantwoning lag het internet op 17-11-2026 weg van 11:10 tot 14:56, en op 19-11 van 09:54 tot 15:41. Home
Assistant bleef draaien, maar alle integraties met een cloud vielen stil. De coach herlaadde de Easee na een uur stil
(`_async_stil_herladen`, v0.188.0), midden in de storing. Zonder internet vond die zijn server niet ("Unexpected error
creating device ... DNS"), bleef op `loaded` zonder apparaat, en kwam ook na de storing niet terug. Herladen doet de
coach één keer per storing, dus de paal bleef dood tot iemand hem met de hand herlaadde. Op 17-11 was dat toevallig
de herstart van 18:35. Op 19-11 werd hij om 16:10:39 met de hand herladen, en om 16:10:41 was hij er weer. Met
internet helpt herladen dus meteen.

- **Het teken dat het internet terug is** (`_internet_terug_bijhouden`): een andere integratie waarvan alles wat de
  coach gebruikt bij een controle `unavailable` was, meldt weer iets. Op 17-11 was dat de auto, om 15:01. Een
  omvormer telt niet, want die gaat elke avond weg en komt elke ochtend terug.
- **Dan nog één keer herladen:** een integratie die de coach in de storing herlaadde en die nog stil is, herlaadt
  hij bij de controle waarin hij dat teken ziet. Elk teken na zijn laatste herladen geeft nog één keer, hoogstens
  `INTEGRATIE_OPNIEUW` (3) keer per storing. Eén keer was te krap: op 19-11 kwam de batterij al om 14:41 terug, een uur
  voordat het internet er volgens de verbindingsmeter weer was. Komt er niets terug, dan herlaadt hij niet nog eens,
  zoals v0.188.0.
- **De melding** "komt niet op" blijft één keer per integratie. Is hij terug, dan "doet het weer" in de geschiedenis,
  en begint een volgende storing weer bij nul.
- **Een herstart halverwege:** het teken, welke integraties stil waren, en hoe vaak hij al nog eens herlaadde, staan
  in de opslag (`integratie_leeg`, `integratie_terug` en `integratie_opnieuw` in `meldingen`). Het moment gaat er
  vóór het herladen in, net als bij v0.188.0.
- **Geen "komt niet terug na herladen" als de paal er al is** (`_async_offline_melden`). Op 19-11 om 16:10:49 kreeg de
  bewoner die melding toch, acht seconden nadat de paal terug was. Online alleen is nog niet terug (v0.210.0), en
  een status die de paal in de hele storing niet gaf, telde de eerste keer niet als nieuw. Nu: zegt de paal online,
  met iets wat hij in de storing niet zei (`vers`, in de opslag), dan komt die melding niet. Een Easee die na
  herladen de oude stand uit de cloud geeft (v0.210.0), heeft niets nieuws en krijgt hem wel.
- **Voor elke integratie**, dus Easee en Alfen, de auto en de batterij. Een Alfen hangt niet aan de cloud, maar een
  netwerkstoring geeft hetzelfde beeld.

Proef 278 in test_coach.py, voor Easee en Alfen, met en zonder een herstart om 13:30; zonder teken herlaadt hij niet
nog eens, en een auto die steeds even terugkomt geeft hoogstens drie keer extra. In het virtuele huis de scenario's
`internet-storing`, `internet-storing-herstart` en `alfen-internet-storing` (gebeurtenis `internet_weg`,
`internet_integraties`). Daar gaat de bus om 15:30 erin en is hij op tijd vol. Het virtuele huis bewaart nu na elke
ronde wat `_tick` bewaart. Daarvoor verloor een herstart daar alles sinds het laatste moment dat de coach zelf iets
wegschreef, en kwam "komt niet op" na een herstart nog eens.


## De sensorwacht: één melding per storing, een tweede pas na drie dagen (v0.248.0)

In een klantwoning haperde het internet op 17 en 18-11-2026. De integratie van de vriezer en de koelkast viel op
17-11 21 keer weg en op 18-11 tot half drie al 25 keer. Elke keer dat dat tien minuten duurde kwam er een nieuwe
kritieke melding op de telefoon, op 18-11 drie in 70 minuten, en tussendoor "doet het weer" in de geschiedenis. Bij
elke terugkomst stonden de vriezer en de koelkast gewoon op temperatuur. Elke melding klopte, maar de vierde in een
middag vertelt de bewoner niets nieuws.

De eigenaar op 26-11-2026: "1 melding is goed, pas na 3 dagen 2e". Dus per sensor:

- **Eén melding op de telefoon** per storing. Valt dezelfde sensor binnen drie dagen (`STIL_OPNIEUW`) opnieuw stil,
  dan komt dat alleen in de geschiedenis, nog steeds als kritiek, en "doet het weer" ook. Zit er in dezelfde bundel
  een sensor bij die de afgelopen drie dagen niet in een melding stond, dan gaat hij wel naar de telefoon.
- **Een tweede na drie dagen**, als hij al die tijd niets meldde: "... meldt al 3 dagen niets." Blijft hij daarna
  stil, dan weer na drie dagen.
- **Een storing die alleen in de geschiedenis komt, staat niet als waarschuwing in het log.** De wachter op de
  mini-pc maakt van elke waarschuwing een alarm.
- **Een herstart vergeet het niet.** Wanneer een sensor voor het laatst op de telefoon stond, staat in
  `GeheugenStore` (`sensor_gebeld`). Een sensor die al gemeld was voor deze versie telt vanaf het moment in
  `sensor_quiet`.

Een nieuwe storing binnen drie dagen na de vorige melding komt dus ook alleen in de geschiedenis, ook als de
sensor ertussen een dag goed was. Dat is de regel van de eigenaar letterlijk. Blijft die nieuwe storing duren, dan
gaat hij drie dagen na de vorige melding toch naar de telefoon.

De integratie die niet opkomt (`_async_integraties`) had al één melding per storing en verandert niet. Komt hij
drie dagen niet op, dan zijn zijn sensoren ook drie dagen stil, en dan meldt de sensorwacht het een tweede keer.

Proef 283 in test_coach.py: vijf keer twaalf minuten weg met een herstart ertussen, drie dagen stil met een
herstart, terug, een week later weer weg, en een sensor die al gemeld was voor deze versie.

## Snelladen in de tijdlijn, en de accustand over een herstart heen (v0.252.0)

In de eigen woning zette de eigenaar op 27-11-2026 om 16:07 Snelladen aan. De auto laadde tot 17:25 op 16 A,
ongeveer 10,5 kW. Om 17:24 zei de vooruitblik voor 17:00 tot 18:00 "Laadpaal: wacht, geen zon over, en voor
20:00 geen net", met een blok om 20:00. De eindtijd (`expected_done`) stond op 23:15. De eigenaar: "dit klopt toch
niet nu? De auto is aan het laden en de voorspelling zegt wat anders".

**De tijdlijn volgt Snelladen.** `plan_ahead` rekende het plan zonder Snelladen uit, want alleen de
klaar-tijdregel gaf `doorladen` mee (v0.128.0). De vooruitblik, de eindtijd en het uurplan van de batterij
(`_auto_laden`) lezen die tijdlijn. Sinds v0.252.0 laadt de tijdlijn ook van nu tot vol als de regel `boost` of
`overdue` is (de klaar-tijd is voorbij), met de reden per uur (`waarom_vol` in `timeline` en `_doorladen`). In de
modus zon of continu zonder klaar-tijd is er met Snelladen ook een tijdlijn. De batterij ziet de auto nu laden en
kan hem helpen als dat aan staat. Dat deed ze bij de klaar-tijdregel al.

**De accustand over een herstart heen.** Om 16:28 en 17:19 herstartte Home Assistant (de uitrol van een nieuwe
versie). Twee dingen gingen mis:

- In de eerste ronde na de herstart gaf de accusensor nog niets. De coach nam toen de stand die de eigenaar om
  16:00 had opgegeven: 13%.
- Het bijtellen tussen twee stappen van de sensor (`_soc_bijgeteld`) stond alleen in het geheugen. De sensor
  meldt per tien procent. Na de herstart begon de coach weer bij 70, met een stap van één procent. Bij "klaar" van
  de paal om 17:25:02 stond hij daardoor op 71%. Het besluit was: "De auto laadt niet verder en staat op 71%.
  Mogelijk staat er een laadgrens in de auto." Negen seconden later meldde de sensor 80.

Sinds v0.252.0:

- **Het ijkpunt reist mee met de bewaarde beurt.** In `_sessie_bewaren` staan nu de laatste stand van de sensor,
  de kWh die er daarna in gingen en de stap van de sensor. `_soc_ijk_terug` zet ze na de herstart terug. Wat er
  tijdens de herstart zelf in ging telt niet, want te laag is beter dan te hoog.
- **Een sensor die even niets geeft**, na een herstart of een integratie die opnieuw verbindt, laat de stand staan
  zoals hij was, met de eigen meting erbij, hooguit `SOC_STIL_HOUDEN` (een kwartier). De opgegeven stand telt dan
  niet, want die is ouder dan de laatste waarde van de sensor. Een nieuwe opgave gaat wel voor
  (`accustand_opgegeven` vergeet het ijkpunt). Na een kwartier geldt weer wat zonder sensor geldt en vraagt de
  kaart om de stand. Als de kabel eruit gaat, wordt het ijkpunt vergeten.

**Erbij gevonden: een verslag dat dubbel telde na een herstart.** De lopende beurt wordt elke vijf minuten
bewaard, met wat de coach zelf telde na de laatste stap van de teller (de staart, v0.112.0). Dat bewaren gebeurt
in de ronde vóór de teller stapt. Valt een onverwachte herstart na zo'n stap, dan zat die staart al in de teller,
en telde `_staart` hem nog een keer. In het virtuele huis zei het verslag dan 18,2 kWh waar er 14,7 in ging, en
vulde het geld het verschil aan. `_typed_staart` keek al naar de stand van de teller (`staart_teller`), en `_staart`
doet dat nu ook. In de eerste ronde na een herstart wordt de tellerstand van de staart meebewaard, ook als de coach
de teller nog niet gelezen heeft.

Scenario's `snelladen-avond` en `accustand-herstart` in het virtuele huis, en proef 287 in test_coach.py.

## Klaar en daarna de kabel eruit: geen melding over een herstart (v0.257.0)

Wie de stekker eruit trekt, laat de auto eerst de sessie stoppen. De paal zegt dan een paar tellen `completed`, en
daarna `disconnected`. In een klantwoning op 20-11-2026, met Snelladen:

| tijd | wat |
|---|---|
| 11:25:36 | de paal zegt `completed`, de auto meldt 55,5%; de coach gelooft "klaar" niet en start de paal opnieuw (eis 7, `_niet_vol`) |
| 11:25:38 | de paal zegt `disconnected` |
| 11:25:44 | kritieke melding: "Laadpaal zei dat ... klaar was, maar hij staat op 56% en dat is niet vol. De coach heeft de paal een keer opnieuw gestart." |

De coach gelooft een kabel eruit pas na `KABEL_ONTDREUN` (30 s), tegen een Easee die bij een herstart twee tellen
`disconnected` zegt. Voor hem hing de auto om 11:25:44 dus nog aan de paal, en de melding ging.

Nu gaat die melding niet als de paal op dat moment zelf zegt dat de kabel eruit is (`_echt_los`, ook bij een Alfen,
die het uit zijn kabelsensor afleidt). De start van 11:25:36 blijft: naar een paal zonder auto doet hij niets, en de
herstart van eis 7 komt bij een echte storing zo nog steeds meteen. De werkbon stelde ook voor om "klaar" pas te
geloven als het een halve minuut blijft staan; dat schuift de herstart bij een echte storing tot ruim een minuut op en
raakt de proeven van eis 7, en het was voor de melding niet nodig.

Proeven: 291 in test_coach.py (klaar bij 55% en twee tellen later los: geen melding, wel "afgekoppeld"; klaar dat blijft:
de melding zoals altijd; een Alfen zonder kabel). In het virtuele huis `snelladen-stekker-eruit`, met de gebeurtenis
`stekker_eruit` (de paal zegt `completed` tot de kabel los is, en de auto meldt bij het stoppen een verse stand): met
v0.256.0 om 12:40:02 de melding "opnieuw gestart", nu alleen "afgekoppeld om 12:40". Niet in het echt beproefd.

## De vraag naar de accustand: weg op elke telefoon na een antwoord, en vaste goedkope tijden (v0.259.0)

De eigenaar op 12-11-2026, op het kostenverslag van 10-11: "de coach moet altijd de accu stand weten", behalve bij een
contract "met vaste tijden van goedkope prijzen": "Bij dynamisch contract en vast contract moet hij de accu stand weten
en dat geeft de bewoner dan door. Misschien iets van een clickable notificatie." Eis 6 blijft dus: geen
lege accu aannemen om te kunnen plannen. Het verslag rekende het na in het virtuele huis: de Ford zonder accustand
vrijdag 19:01 aan de paal, niemand geeft hem door, en het vangnet laadt zaterdag van 22:30 tot 04:30. € 18,10, tegen
€ 7,78 met een bekende stand.

Het antwoord in de melding zelf (knoppen en een veld) en tikken naar de kaart zijn er sinds v0.232.0. Nu:

- **De vraag gaat van elke telefoon weg zodra iemand de stand doorgeeft**, in de melding, op de kaart of in het paneel
  (`accustand_opgegeven` → `_async_vraag_weg`: `clear_notification` met de tag `coach-accustand-<paal>`, naar iedereen
  die kritiek krijgt). Alleen als de coach erom vroeg (`_soc_asked`, dat een herstart overleeft); een tweede bewoner
  hoeft dan niet nog eens.
- **Een nieuwe paal onder een contract met vaste goedkope tijden** krijgt Zonder accustand, in de goedkope uren
  standaard aan (`vasteGoedkopeTijden` in toepassing.js): Portugal met bi- of tri-horário. Een vast contract in Nederland
  kent in de coach één prijs per uur, een dynamisch contract geen vaste tijden. Bij een paal die er al is verandert
  niets.

In het virtuele huis `klantwoning-geen-accustand-antwoord`: dezelfde beurt, en de bewoner geeft om 19:20 de stand door
in de melding (gebeurtenis `melding_antwoord`). € 7,78, net als met een auto die zijn stand meldt, en de vraag gaat weg.
Het virtuele huis zet de coach nu in `hass.data`, zoals `async_get_coach`. Proef 293 in test_coach.py (twee bewoners: in
de melding, op de kaart na de vraag van het vangnet, zonder vraag niets, en een antwoord na een herstart), en een proef
in test_rapport.mjs. Of `clear_notification` op elke telefoon werkt, kan alleen in het echt.


## Een teller die eens per uur een stap zet, en een paal die offline herladen is (v0.265.0)

**De accustand die "vastzit".** In de eigen woning op 02-12-2026 kwam om 18:07 de kritieke melding "De accustand van ...
blijft op 70% staan, terwijl er 8,5 kWh in ging", terwijl de auto zijn stand om 17:59:57 nog bijwerkte. De teller van de
Easee zet eens per uur een stap: 8,52 kWh om 18:06, voor alles sinds 17:04, en `_soc_vast_bij` telde die hele stap op na
de laatste verandering van de stand. Nu telt een stap die over zo'n verandering heen valt naar rato:
`stap × (nu − sinds) / (nu − vorige stap)`, hier 0,9 kWh. `sinds` en `stap_op` staan bij de rij in de opslag
(`accustand:<id>`); weet hij niet wanneer de vorige stap was (de eerste na een opstart), dan telt die stap niet. Een stand
die echt een dag stilstaat blijft melden (proef 217). Proef 297 in test_coach.py: een auto die elke 10 minuten 5% stijgt
en een uurteller, met een herstart halverwege.

**Herladen in een internetstoring.** Een paal die offline was en herladen werd (`_async_online_herladen`, v0.209.0) liet
de regel van v0.240.0 liggen: in een klantwoning op 03-12-2026 kwam de Easee daardoor 44 minuten na het internet terug,
na een uur stil. Nu staat dat herladen in `_integratie_online` (in de opslag); komt er daarna een andere integratie terug
(`_integratie_terug`), dan herlaadt hij de paal nog eens, hoogstens `INTEGRATIE_OPNIEUW` keer. "De integratie ... komt
niet op" komt daardoor niet eerder dan voorheen: na zo'n herladen pas een uur en een kwartier later. Proef 298, Easee en
Alfen, met een herstart midden in de storing.

**De naam van een integratie.** Een melding over een integratie noemde de titel van de config entry, en die is bij een
Easee het e-mailadres van het account ("The <e-mailadres> integration is working again."). Nu de naam uit het manifest
van de integratie, anders het domein (`_async_integratie_naam`); ook in het log. Proef 278 met een e-mailadres als titel.

**Een sensor die niet meer bestaat.** Niet in de toestanden en niet in het register is weg, niet stil. In een
klantwoning op 02-12-2026 was de integratie van de wasmachine, de droger, de vriezer en de koelkast de dag ervoor
weggehaald, en zei de sensorwacht kritiek dat die "waarschijnlijk hapert", elke drie dagen opnieuw. Nu één gewone
melding: "... bestaat niet meer in Home Assistant. Kies een andere, of haal hem weg." Niet kritiek, niet na drie dagen
opnieuw (`_sensor_weg`, in de opslag), in het log als info. Komt hij terug: "doet het weer"; verdwijnt hij weer, dan
weer één melding. Wat nog in het register staat (de integratie niet geladen) blijft "hapert". Een YAML-sensor zonder
unique_id staat in de toestanden en valt er niet onder. Het paneel zet onder het veld al "bestaat niet" in rood. Proef 299.

## Meer klaar-tijden op een dag: 07:00 én 19:00 (v0.270.0)

Een bewoner van een klantwoning op 13-12-2026, bij de twee klaar-tijden voor de boiler: "Zou eventueel bij een auto
ook kunnen. Moet op maandag om 7u vol zijn, moet op dinsdag om 7u én 19u vol zijn (want ik moet dinsdags trainen)."
Tot nu toe kende de paal per dag één klaar-tijd. Kwam de auto dinsdag om 17:00 thuis, dan plande de coach naar
woensdag 07:00, en was hij om 19:00 misschien niet vol genoeg.

**Hetzelfde als bij de boiler** (v0.269.0, docs/boiler.md): met "Nog een klaar-tijd" komen er tot drie bij, voor elke
dag of per dag (`also_done_by`). Welke typen het mogen staat in `MEER_KLAAR_TYPES` (planner.py) en dezelfde lijst in
schedule-sheet.js; test_rapport.mjs legt ze naast elkaar. Het blijft alleen "klaar om" (eis 5). `resolve_window` neemt
de eerstvolgende die nog moet komen, en alles wat bij een klaar-tijd hoort geldt per tijd: het plan eindigt een uur
ervoor (eis 2), de klaar-tijdregel, de avondpiek met de klaar-tijdregel erdoorheen (eis 4), en "laden tot" van die
dag, voor elke tijd van die dag.

**De herinnering om de auto aan te sluiten gaat per klaar-tijd.** `_volgende_klaar` geeft de vorige klaar-tijd mee,
en `herinnering_moment` neemt de gekozen tijd (21:00) alleen als die na de vorige ligt. Anders hoort die tijd bij de
vorige: maandag 21:00 gaat over dinsdag 07:00, niet over 19:00. Voor 19:00 komt hij dan alleen als de coach het anders
niet meer haalt, een half uur voor het laatste moment. Ligt ook dat vóór 07:00, of is er geen accustand, dan geen
herinnering voor 19:00: anders kwam hij meteen nadat de auto om 07:10 wegreed.

**Wie de extra tijden niet kent, laat ze staan.** De klaar-tijd op de laadpaalkaart (time.py) schrijft alleen
`done_by`; `schema_bijwerken` (storage.py) houdt de extra tijden dan aan, per venster en per dag. Wie ze kent stuurt
ze altijd mee, ook leeg. De kaart leest ze als `ook_klaar_om` naast `klaar_om` (`paal_schema`, voor elke dag en in
`schema_dagen`); dat is toegevoegd aan het contract, er is niets hernoemd.

**In het virtuele huis**: `auto-twee-tijden` (dynamisch, klaar om 07:00 en 19:00, de bus 50% in de nacht naar 80%,
weg om 07:10, terug om 17:00 op 40%, een herstart om 17:30) is om 18:00 weer op 80%. `auto-twee-tijden-vast` (vast
contract, terug om 18:00 op 40%) laadt in de avondpiek, alleen met de klaar-tijdregel, en is om 18:50 op 80%.

**Een gebeurtenis na het einde van een scenario gaat nu fout.** Bij het bouwen bleek dat "+1 02:00" in een scenario
dat 's avonds begint de nacht daarna is, na het einde: "+1" telt vanaf de eerste keer dat de tijd nog komt. Zo
gebeurde de herstart in zes scenario's nooit (`paal-offline-herladen-nacht`, `vaatwasser-herstart`, `herstart-groep`,
`opstart-growatt-*`, `opstart-batterij-*` en `boiler-twee-tijden`). Ze staan nu op de bedoelde tijd, en `draai` in
virtueel.py weigert een scenario met een gebeurtenis na het einde.

## Geen "nog niet vol" over een auto op de laatste procent (v0.287.0)

In een klantwoning op 18-12-2026 stond een bus om 05:50 op 99%, ruim een uur voor de klaar-tijd van 07:00. Daarna nam
hij bovenin steeds minder (10,2 kW om 05:43, 6,1 om 05:50, 3,2 om 05:59, 1,5 om 06:23). Om 07:00, op 99,5%, kwam er
een kritieke melding: "was om 07:00 nog niet vol. Hij staat nu op 100%. Sinds de kabel erin ging is er 433 minuten
naar wachten op een goedkoper uur gegaan." Er klopte voor de bewoner niets aan: "nog niet vol" naast "100%", een
storing die er geen was, en een reden die er niet toe deed.

- **Op het doel, op de laatste procent na** (`doel_bereikt`, met `DOEL_MARGE`): geen melding om de klaar-tijd. Dat is de
  auto die zelf afbouwt, en daar is niets aan op te lossen. Het verslag komt zodra hij vol is.
- **Daaronder** blijft de kritieke melding. Afgerond kan de accustand daarin geen 100% meer zijn: vanaf 99,5% is het
  doel bereikt.

Het scenario `afbouw-laatste-procent` (een grote auto om 01:30 aan de paal, klaar om 06:00, vanaf 97% nog 6 A): om
06:00 op 99,1% en 4,1 kW, vol om 06:11. Tot nu een kritieke melding "nog niet vol. Hij staat nu op 99%" om 06:00; nu
alleen het verslag om 06:11. In elk scenario: geen "100%" in een melding over niet vol. Een auto die echt achterblijft
(`pauze-vergeten`) krijgt de melding nog wel.


## De sensorwacht: het internet alleen als de integraties zelf stil zijn (v0.291.0)

De eigen woning op 23-12-2026, na de herstart van 21:46. Twee sensoren kwamen niet terug: de status van de vaatwasser
(de hele integratie was weg) en de temperatuur van de Anker (de rest van die integratie, accu, meter en laadstand, meldde
elke minuut). Om 22:08 kwam er een kritieke melding: "De status van Vaatwasser en de temperatuur van Batterij melden al
20 minuten niets. Waarschijnlijk is het internet thuis weg." Het internet was er gewoon. De oorzaak was "het internet"
zodra een bundel sensoren van twee integraties had, en twee sensoren die na dezelfde herstart wegblijven vallen altijd
"tegelijk" stil.

- **Het internet alleen als de integraties zelf stil zijn** (`_integratie_meldt`): een integratie in de bundel telt
  alleen mee als niets anders wat de coach ervan gebruikt sinds het begin van de storing iets meldde (een toestand die
  geen `unavailable`, `unknown` of leeg is, met `last_reported` of `last_updated` op of na het begin). Een waarde van
  voor de storing telt dus niet. Pas bij twee of meer integraties die echt stil zijn het internet; anders "Waarschijnlijk
  haperen de integraties erachter".
- **Sinds de herstart is geen internet**: was alles in de bundel al weg bij de opstart, dan zegt de melding "melden niets
  sinds de herstart van Home Assistant", zonder het internet.
- **Wat de coach net herlaadt** (`_herladen_om`, minder dan `INTEGRATIE_MELDEN` geleden): geen kritiek en niet op de
  telefoon, alleen in de geschiedenis. Het herladen heeft zijn eigen melding.

Proef 319 in test_coach.py: een integratie die verder meldt en een die helemaal weg is (niet het internet, wel kritiek om de
temperatuur), twee integraties helemaal stil (het internet, zoals altijd), de rest van de integratie met een waarde van
voor de storing (het internet), alles weg sinds de herstart (niet het internet, en dat zegt hij), en wat de coach herlaadt
(geen kritiek). Met de oude code drie keer fout: twee keer het internet, en kritiek tijdens het herladen.

## Een herstart vóór het ijkpunt raakt de stap van de teller niet kwijt (v0.298.0)

Gevonden in het virtuele huis bij v0.284.0 (`vast-avond-erin` met een herstart om 20:30): het verslag zei 15,2 kWh en
€ 4,25, waar er 15,3 kWh in ging en zonder herstart € 4,29 stond. Met een tweede herstart om 20:50 was het 15,0.

- **Waarom**: de beurt begon om 20:02, de teller van de paal stapte om 20:25 (eens per uur), en de coach bewaarde de beurt
  om 20:25 vlak daarvoor (elke vijf minuten). Na de herstart van 20:30 zag de nieuwe coach als eerste stand 100,705, al na
  die stap. Bij de volgende stap (21:25) nam hij die als de eerste stap na het begin (het ijkpunt, `_geladen`), en viel de
  stap van 100,0 naar 100,705 weg. Het geld miste 20:25 tot 20:30 (de laatste opslag), en `gat_vullen` zag dat niet,
  omdat het tellerdeel net zo kort was.
- **Nu**: bij het ijkpunt telt ook het stuk van de teller tussen het begin van de beurt en de eerste stand na de herstart,
  hooguit zoveel als de coach er zelf van telde tot de laatste opslag (`staart_voor_herstart`). Dat getal gaat mee in de
  bewaarde beurt (`staart_voor`), zodat het ook een tweede en derde herstart vóór het ijkpunt overleeft. Het geld vult
  daarna het gat bij de eerste stap, zoals sinds v0.98.0.

Virtueel `vast-avond-herstart-vroeg` (herstarts om 20:30 en 20:50): oud 15,0 kWh in het verslag, nu 15,3 en € 4,29, gelijk
aan zonder herstart. Ook nagerekend met één herstart (20:30), drie (20:30, 20:50, 21:20), en twee later in de beurt.

