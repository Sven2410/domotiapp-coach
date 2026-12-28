# De thuisbatterij

Uit `CLAUDE.md` gehaald op 24-09-2026, zodat dat bestand kort blijft. De eisen
van de eigenaar en de werkafspraken staan daar en gaan boven alles hier.
Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

Sinds 22-09-2026 stuurt de coach ook een thuisbatterij (v0.73.0), na de eigen
"Ik wil de coach gaan uitbreiden met een thuisbatterij. Ik wil hem kunnen
aansturen in HA. Laden, ontladen, blokkeren als de laadpaal laadt. Laden op
goedkope tarieven overdag en in de nacht. Laden op overschot zonne-energie. Hij
moet helemaal samenwerken met de energiecoach." En diezelfde avond, toen ik
voorstelde de batterij zijn eigen nul-op-de-meter te laten doen: **"het doel is
om hem volledig third party te sturen, dus via HA."**

**Twee lagen, en dat is de kern.** `batterij.py` kent Home Assistant niet, net
als planner.py.

* `plan_batterij` kiest elke minuut een **stand**. Het is een som over de tijd
  (`_waarde_vooruit`): van achter naar voren over alle blokken met een bekende
  prijs, per inhoud van de batterij wat de rest nog kost, met het verwachte
  huisverbruik en de zon erin (`_netto_huis_kwh`, dezelfde bronnen als
  `overschot_kwh`). Aan het eind is wat er nog in zit waard wat een gemiddeld
  bekend uur kost (`_gemiddeld_bekend`). Dat is dezelfde gedachte als
  `schijven` en `goedkoopste`, alle manieren op een hoop, maar een batterij kan
  twee kanten op en onthoudt wat erin zit.
* `Regelaar` voert die stand uit op het tempo van de meter (`_async_regel` in
  coach.py, gewekt door de netsensor en daarnaast elke `REGEL_TIK`).

**De standen** (de namen zijn van de bewoner van de eerste woning, 21-09-2026):
`nul`, `zonneladen`, `ontladen`, `netladen`, `max-laden`, `handelen`, `standby`.
`Besluit.grenzen` zegt per stand of de regelaar mag laden en mag ontladen; meer
verschil is er voor de regelaar niet.

**Zon opslaan en het huis voeden gaan tegen wat een kilowattuur straks waard
is** (`erbij` en `eraf`, het verschil in de som over een stap van het rooster).
Bij gelijkspel wint wat je in handen hebt: op een zonnige dag komt de batterij
toch vol, en wie dan "straks" kiest rekent op zon die er nog niet is. **Van het
net laden en handelen volgen het plan zelf** (`_rustig_vermogen`): de
vergelijking staat in het randuur precies op gelijkspel en viel in het virtuele
huis elke minuut anders, zeven wissels in een kwartier.

**Rustig laden.** De bewoner van de eerste woning: "als we 5u lang een
energieprijs van 13 cent hebben, heb ik liever dat ie 5u lang laadt op 50%
capaciteit, dan 2,5u op 100%." Wat het plan in de aaneengesloten even dure uren
van het net wil halen wordt over al die uren uitgesmeerd; dezelfde gedachte als
`rustig_tempo` bij de paal. Hij noemde erbij dat een omvormer tussen 30 en 75%
van zijn vermogen het zuinigst is. **Dat getal staat er niet in**: het is een
vuistregel en geen meting van deze batterij. Uitsmeren over even dure uren kost
nooit geld; een duurder uur erbij nemen om rustiger te laden is pas een som als
het rendement per vermogen gemeten is. Dat is het sinds v0.142.0 (hieronder), en
de som rekent nu met het rendement bij het vermogen van elk blok; het uitsmeren
over even dure uren is gebleven zoals het was.

**Het rendement per vermogen, zelf geleerd** (v0.142.0). De eigenaar op
19-10-2026, bij een grafiek van een thuisbatterij die bij 200 W ongeveer 70% haalt
en vanaf 1.200 W 92 tot 93%: "RTE is dramatisch op lage vermogens.. NoM in de
nacht niet bevorderlijk dus." Eerst gemeten in de eerste woning, tien dagen, 896
schone stappen van een procent (de scripts en de uitkomst staan in de
privénotities): laden 92% boven 1,2 kW; ontladen 88% bij gemiddeld 0,58 kW (vooral
's nachts nul op de meter), 93% bij 0,7 tot 1,2 kW en 96% daarboven; een vast
verlies bij ontladen van ongeveer 68 W. Heen en terug over die tien dagen 83,2%.
De eigenaar: "ja, bouwen" (21-10-2026).

De coach doet die som nu zelf (`Rendementmeter` in batterij.py), in de regelaar
(`_async_regel`), dus alleen bij een batterij die hij stuurt. Een stap begint als
de accustand een procent omslaat en eindigt bij de volgende omslag dezelfde kant
op: dan ging er een procent van de capaciteit in of uit de cellen. Daartegenover
wat er aan de wisselstroomkant doorheen ging, uit de tellers van een kWh-meter op
de batterij als die er is en anders uit het vermogen van de batterij zelf (de
sensor, niet de opdracht). Niet geteld: een sprong van twee procent, een
omkering, een gat van meer dan 90 seconden in de metingen, meer dan 2% de andere
kant op (`RTE_TEGEN`), onder 10 of boven 90% (`RTE_SOC_LAAG`, `RTE_SOC_HOOG`; daar
kalibreert de batterij zich en kwamen er in de meting waarden boven 100% uit), en
een stap waarvan niet de helft van de tijd in één vermogensband lag. De banden
(`RTE_BANDEN`): onder 300 W, 300 tot 700, 700 tot 1.200, 1.200 tot 2.000 en
daarboven. Per band per richting gaan de sommen naar `rte_steps` in
`battery_state`; boven 400 stappen in een band telt alles voor de helft, zodat
een batterij die ouder wordt meegenomen wordt.

`rendement_uit_stappen` maakt daar per richting punten van (het gemiddelde
vermogen aan de accukant, het rendement over de band), zodra een band tien
stappen heeft en een richting dertig. Tussen twee punten recht getrokken, buiten
de punten het dichtstbijzijnde: verder dan de metingen reiken neemt de coach
niets aan, ook niet bij 100 W als hij alleen vanaf 300 W gemeten heeft. **Het
gaat voor alles**: voor de kWh-meter heen en terug, en voor wat de bewoner
invulde, want het is een meting en per richting. In het virtuele huis
(`batterij-rendement-leren`, een batterij met 68 W vast verlies en 92% laden,
zonder kWh-meter) leert hij in zestig uur 79% bij 0,33 kW, 90% bij 0,68, 93% bij
0,97 en 96% bij 1,83 kW, en laden 92%, op een procent na wat de batterij doet.

Waar het meetelt (`eta_in`, `eta_uit`, `_ac`, `_cel_in`, `_cel_uit`): in de som
over de tijd per blok, bij het vermogen dat de batterij in dat blok zou draaien;
in het besluit van het moment of zon opslaan en het huis voeden lonen, bij wat het
huis nu vraagt of er nu over is; en in de nachtbalans per uur, bij wat het huis in
dat uur vraagt. Wat geen vermogen kent (wat een kWh in de batterij straks waard is,
onder welke prijs inkopen loont) rekent met het gemiddelde per richting. Zonder
rendement per vermogen is het per richting de wortel van het rendement heen en
terug, zoals altijd. **Daarbij rechtgezet:** de nachtbalans, de grens voor de auto
en de hulp aan de auto rekenden het hele verlies heen en terug als ontlaadverlies,
en hielden dus te veel over (in `batterij-helpt-auto-nacht` 6% om 07:00 in plaats
van ruim 8; de accu haalt de ochtend nog steeds zonder de bodem te raken).

In de pop-up staat het als "83% zelf geleerd", uit `rte_power` in `battery_state`.
De punten per richting ("Laden: 92% bij 2,3 kW", "Ontladen: 88% bij 0,6 kW, 96% bij 2,1 kW") staan sinds
v0.191.0 bij de batterij in Apparaten, onder het rendement (`geleerdRendement` in data-source.js). De eigenaar op
02-11-2026, over de pop-up met drie regels rendement: "waarom zie ik zoveel info bij rendament?" De bewoner kan
met die getallen niets; de installateur ziet ze in Apparaten. Wissen van de metingen (`device/measurements/clear`) haalt
`rte_steps` en `rte_power` weg, en de regelaar begint opnieuw. Wat er bij een
batterij die zelf nul doet uit komt, kan hij alleen als hij hem stuurt: stilstaan
mag daar niet (de eigenaar op 21-10-2026), dus 's nachts op 300 W het huis voeden
blijft wat die batterij doet; het rendement maakt dan vooral de sommen en de
nachtbalans eerlijker.

**Het rendement is een meting of een opgave, nooit een aanname.** In de eerste
woning kwam van elke kilowattuur die de kWh-meter op de batterij erin zag gaan
73,6% er weer uit.
De eigen tellers van die batterij telden meer eruit dan erin,
want die meten aan de accukant. `rendement_uit_tellers` wil tien keer de inhoud
aan doorzet (`RTE_MIN_DOORZET`) en weigert alles buiten 30 tot 100%. Zonder
kWh-meter geldt wat de bewoner invult, en alleen dat: tot v0.101.2 ging een
ingevuld rendement ook de opslag in (`rte` in `battery_state`) en won die daarna
van het veld, zodat aanpassen of leegmaken niets deed. Nu staat daar alleen een
meting, en telt die alleen met een kWh-meter (`_batterij_van`, proef 114). Sinds
v0.142.0 gaat het rendement per vermogen daar nog boven, ook zonder kWh-meter (zie
hierboven). De
eigenaar op 29-09-2026: "ik wil wel het rendement erin zetten als ik geen kWh
meter heb." Zolang er gesaldeerd wordt levert opslaan niet meer op dan de
terugleverkosten: onder (prijs min terugleverkosten) gedeeld door de prijs, bij
de eigenaar 78,2%, laat de coach de zon liever naar het net gaan. Zonder
rendement wordt er niet gepland: alleen nul op de meter (`rendement-onbekend`),
en met volledig salderen standby, want dan verliest opslaan altijd.

**Op de kaart: ongeveer, uit de tellers van de batterij zelf** (v0.118.0). Zonder
kWh-meter en zonder opgave stond er "Rendement: nog niet bekend", terwijl de
meeste batterijen zelf tellen wat erin en eruit gaat. Twee optionele velden
onder de kWh-meter, "Batterij zelf: geladen" en "Batterij zelf: ontladen"
(`accu_in`, `accu_out`), geven dan op de kaart "ongeveer 88%, gemeten in de
accu". Met dezelfde toets als de kWh-meter (`rendement_uit_tellers`: tien keer
de inhoud aan doorzet, 30 tot 100%), maar in een eigen sleutel `rte_accu` in
`battery_state`, die `_batterij_van` nooit leest. **De coach rekent er niet
mee**, want die tellers zien het verlies in de omvormer niet: in de eerste
woning telden ze 102,6% tegen 73,6% op de kWh-meter, en bij salderen begint
opslaan pas boven ongeveer 78% iets op te leveren. Een te hoog rendement laat
laden van het net en handelen lonen terwijl het geld kost. De eigenaar op
14-10-2026: "ja alleen op de kaart". Volgorde op de kaart: gemeten, opgegeven,
ongeveer uit de accu, nog niet bekend; het wissen van de metingen (`device/measurements/clear`) haalt `rte_accu` ook
weg. Proef 154 in test_coach.py. Historie telt er sinds v0.126.1 wel geladen en
ontladen mee, na een kWh-meter en voor de vermogenssensoren (`fetchBattery`,
`docs/eerste-woning.md`); dat raakt geen besluit van de coach.

**Kost stroom elk uur hetzelfde, dan zegt de coach dat inkopen nooit loont**
(v0.101.10, `_vlak` in batterij.py). Bij de eigenaar stond op 29-09-2026 met een
vast contract "het rendement van de batterij is nog niet bekend, dus van het net
laden doet hij nog niet", met de oproep het rendement in te vullen. De eigenaar:
"waarom zegt de coach dit terwijl ik een vast contract heb? Inkopen is niet
rendabel en heeft alleen maar verlies." Zijn alle bekende prijzen gelijk, dan is
het besluit gewoon nul op de meter met "stroom kost bij je contract elk uur
hetzelfde, dus van het net laden levert nooit iets op", en eindigt de nachtbalans
met "dat komt van het net" in plaats van "hij laadt bij als de stroom goedkoop
genoeg is". Het gaat om de prijzen en niet om het soort contract: een vast
contract met dal- en piektarief houdt de oude uitleg, want daar kan bijladen
lonen. Proef 36 in test_batterij.py.

**Wat niet over geld gaat staat erboven**, zoals bij de paal: geen accustand is
standby; een negatieve prijs (de prijs die de bewoner betaalt, en de eigenaar op
21-09-2026: "dit jaar een paar keer voorgekomen") is maximaal laden met
ontladen dicht; de avondpiek blijft dicht voor het net (eis 4); onder de reserve
voor noodstroom komt er niets uit; en **laadt er een paal, dan geeft de batterij
niets af** (`_met_paal`, `_paal_laadt` in coach.py: gemeten aan het vermogen
van de paal en niet aan het besluit van de coach, want in de eerste woning
stuurde iets anders de paal). Sinds v0.87.1 ook aan wat de paal zelf zegt ("auto laadt" bij een
Alfen, "charging" bij een Easee), want het vermogen van een Alfen komt eens per
30 s; en de snelle regelaar past het elke stap toe (`met_paal` in
`_async_regel`) in plaats van op de besluitronde te wachten. In de eerste
woning op 23-09-2026 om 15:59 gaf de batterij daardoor 25 s lang 3,45 kW aan
de auto. Proef 94 in test_coach.py.

**De laadgrens van de batterij is van de batterij.** De eigenaar: "die instelling
van 95% is belangrijk, daar blijft hij continu op staan. Dit is een waarde waar
niet aan gekomen moet worden." De coach leest `charge_limit` en
`discharge_limit` en schrijft ze niet, **met één uitzondering** (v0.74.0, de
keuze van de eigenaar op 22-09-2026): de wekelijkse volle beurt voor het
balanceren (`vol_voor`, `VOL_GEWICHT`) is er voor de cellen, en tot 95%
balanceert niets. Op de dag van die beurt zet de coach de laadgrens op het
maximum van de entiteit (`_async_laadgrens_omhoog`), en zodra de batterij vol
is, de dag om is, de coach niet meer stuurt of stopt, zet hij hem terug op
wat er stond (`_async_laadgrens_terug`, ook vanuit
`_async_batterij_loslaten`). Wat er stond staat in `battery_state` als
`limit_restore`, zodat een herstart het niet vergeet. Alleen op het niveau
sturen; op adviseren blijft de grens met rust. "Vol" voor de opslag
(`full_at`) is dan ook 100 en niet de eigen grens, anders is een batterij die
in de zomer elke middag op 95% staat nooit aan een volle beurt toe. Proef 79
in test_coach.py; scenario `batterij-volle-beurt` (grens om 00:05 naar 100,
om 23:56 op 98,8% terug naar 95).

In het echt gezien in de eerste woning op zondag 27-09-2026: de grens om
00:00:05 van 95 naar 100, de accu om 14:47 op 95%, om 15:07:01 op 100%, en op
diezelfde seconde de grens terug op 95. **Het paneel zei tot v0.103.0 het
omgekeerde** ("Vol is de laadgrens van de batterij zelf; daar komt de coach niet
aan", en bij het veld Laadgrens "verandert het nooit"), en de eigenaar las het
zo op 30-09-2026: "Die moet juist tot 100% voor het balanceren van de cellen,
niet tot de ingestelde max van de accu." Dat deed hij al; alleen de tekst klopte
niet.

**De regelaar**, na de eigen "als je realistisch kijkt verbruik je nooit steady
350 W, hoe zorgen we dat we niet gaan pendelen?" Gemeten in de eerste woning,
waar een andere sturing de batterij toen regelde: 1.713 opdrachten en 233
statuswissels per dag, een dode band van 40 W die de meter 98,9% van de tijd
binnen 50 W hield, een sprong van 2,1 kW die na tien seconden weg was, de meter
elke vijf seconden in Home Assistant en de batterij die een opdracht binnen
vijf seconden volgde. Het pendelen zat rond nul: standby en ontladen om de tien
tot vijftien seconden. Daaruit:

- **Een som en geen versterkingsfactor**: het huis vraagt wat de meter zegt plus
  wat de batterij nu doet, en dat is de nieuwe opdracht.
- **Niet opnieuw corrigeren voordat de vorige te zien is** (`bezonken`,
  `WACHT_OP_BATTERIJ`). Hier komt pendelen vandaan. Te zien is: de batterij
  heeft `VOLGT_NA` gehad om hem uit te voeren, de sensor meldt hem, en de
  meter heeft daarna nog gemeten; hooguit vijftien seconden wachten, de
  keuze van de eigenaar op 22-09-2026.
- **Een dode band** (`DODE_BAND_W`), **groot meteen en klein pas als het blijft**
  (`GROOT_W`, `KLEIN_METINGEN`), **rond nul twee grenzen** (`BEGIN_W`, `STOP_W`)
  en een kleine wens die de richting niet binnen een minuut omkeert
  (`RICHTING_WACHT`).
- **Mikken op de goedkope kant van nul** (`doel_w`): waar terugleveren minder
  opbrengt dan inkopen kost, een halve dode band onder nul.
- **Zwijgt de meter `METER_STIL`, dan gaat de batterij naar 0 W.** Een enkele
  gemiste meting niet: veel integraties melden tussendoor even "niet
  beschikbaar".
- De officiele stuurentiteit van de eerste woning **leest niet terug** wat erin
  geschreven is (hij stond op 0 W terwijl de batterij 2250 W ontlaadde). De
  regelaar leest dus nooit uit die entiteit; hij onthoudt zijn opdracht zelf.

**De sensor is de bevestiging en niet de bron** (v0.74.0). Op 22-09-2026 een
etmaal meegekeken in de eerste woning, waar toen nog een andere sturing de
batterij regelde, met een kWh-meter op de batterij als meetlat. Die sturing
schreef 1.713 opdrachten per dag en slingerde bij elke korte last: zeven
slingers in zes minuten, vijf keer 3.500 W laden met 1 tot 1,9 kW inkoop op
een zonnige ochtend, drie keer ontladen met 1,4 tot 1,7 kW teruglevering. De
oorzaak zat niet in die sturing maar in de sensor: het vermogen dat de
Anker-integratie meldt loopt vijf tot tien seconden achter op de kWh-meter,
toont onderweg een aanloop die er niet is (1040, 1020, 1010, 1000, 940 en dan
pas 2500, terwijl de meter meteen 2580 zag) en vlak na een opdracht soms de
opdracht zelf (0 W terwijl er aantoonbaar 2215 W liep). Wie de sensor bij de
meter optelt telt zijn eigen opdracht dubbel. Drie dingen, alle drie in de
`Regelaar`:

1. **De som rekent met de eigen opdracht** (`vermogen_w`): nieuwe opdracht is
   vorige opdracht plus wat de meter zegt. De sensor telt pas als hij de
   opdracht `AFWIJK_METINGEN` keer achter elkaar tegenspreekt buiten het
   venster na een opdracht, want een batterij die blijvend niet doet wat er
   gevraagd is (vol, leeg, te warm) moet wel gezien worden.
2. **Een aanloop is geen bevestiging.** Alleen een sensorwaarde binnen de dode
   band van de opdracht telt als aangekomen, en pas na `VOLGT_NA`; een sensor
   die twee seconden na de opdracht al "klopt" toont de opdracht en niet de
   meting. Zonder sensor is de meter het bewijs, en dan met dubbele tijd.
3. **Het overschot voor de andere apparaten rekent ook zo**
   (`_batterij_geregeld_w` in coach.py, in `_batterijen_w` en dus in
   `_netto_export_w`): anders ziet de paalplanner bij elke omslag een
   schijnoverschot van de sensor die nog op de oude stand staat.

Het virtuele huis kent daarvoor de sensor van de Anker (`sensor_na_s`,
`sensor_aanloop`, `sensor_echo_s` op `Batterij`, samen `ANKER_SENSOR` in
scenarios.py) en de uurlast van die woning (`Huis.puls`: elk uur veertig
seconden 2,5 kW, een boiler of een warmtepomp zei de eigenaar). Scenario
`batterij-anker-sensor` (de sprong van 3 kW; oud: 241 opdrachten en 118
richtingwissels in een uur, 0,87 kWh van het net; nieuw: 3 en 0, 0,39 kWh,
gelijk aan de eerlijke sensor) en `batterij-uurlast` (oud: 180 opdrachten in
drie uur, slingerend tussen 357 en 3.500 W; nieuw: twee per puls en 0,17 kWh
van het net op een hele dag, de tien seconden aanloop van elke puls). Proef
26 tot 29 in test_batterij.py, proef 80 in test_coach.py.

**"Daarna" is na de bevestiging, niet na de opdracht plus vijf seconden**
(v0.81.1). De eerste nacht met de coach aan het stuur in de eerste woning,
22-09-2026 vanaf 23:21: een last van 2,1 kW die vijf seconden aanstond, een
batterij die de opdracht pas na tien seconden uitvoerde, en toen om :08 de
meter met de oude stand (−2141 W) en om :09 de sensor met de nieuwe (228 W).
`meter_na` eiste alleen een meting van na de opdracht plus `VOLGT_NA`, en
:08 was dat; de regelaar telde −2141 bij 230 op en vroeg 966 W laden, op 12%
midden in de nacht. Daarna elke tien seconden de andere kant op: 1155
ontladen, 195, 1781, 220. De `Regelaar` onthoudt nu wanneer de sensor de
opdracht voor het eerst bevestigde (`bevestigd_op`) en telt alleen een meting
van daarná; zonder sensor blijft het de opdracht plus tweemaal `VOLGT_NA`. De
meter meldt eens per vijf seconden, dus dit kost hooguit één tik. Het virtuele
huis kan dit sinds die nacht nadoen: `Batterij.meter_tik_s` en `meter_fase_s`
(een P1 die om :03 en :08 meldt en daartussen vasthoudt) met stappen van een
seconde. Scenario `batterij-klapperlast` (oud: 286 opdrachten, 143 wissels,
0,86 kWh van het net in een uur op 30%; nieuw: 181, 0, 0,25), proef 30 in
test_batterij.py met de getallen van die nacht. Wat er overblijft is één
opdracht per puls en één terug: de batterij reageert op een puls die allang
voorbij is, en dat is geen slinger maar de vertraging van de batterij zelf.

**Geduld met een last die korter duurt dan de lus** (v0.97.0). In de nacht van
23 op 24-09-2026 ging in de eerste woning om de dertig seconden een last van
490 W tien seconden aan (een broodbakmachine, denkt de bewoner), van 03:50 tot
08:20. De lus via Home Assistant is daar te traag voor: de P1 komt eens per vijf
seconden binnen, de coach schrijft in dezelfde seconde, en de batterij voert
het drie tot acht seconden later uit (de kWh-meter op de accu: 07:44:06 de meter
+468 W en de opdracht 688, 07:44:14 de accu op 681, 07:44:16 de last weg en de
meter -511 W, opdracht 197, 07:44:19 nog 681, 07:44:24 op 194). De regelaar stond
in tegenfase: tot 210 opdrachten per uur, de P1 43% van de tijd binnen 50 W, en
een derde van wat de accu gaf ging naar het net. De bewoner: "je zou ervoor
kunnen kiezen om de accu pas bij te laten springen als een load minimaal 30 of
60 seconden boven een bepaalde waarde komt." De eigenaar: "ja bouw."

Niet altijd wachten, want dat meet slechter: `_geduld` in de `Regelaar` gaat pas
aan als de regelaar net een grote last achterna ging die binnen `KORTE_LAST`
(30 s) alweer weg was (`_tegenfase`), houdt het `GEDULD_DUUR` (een kwartier) vol,
en verlengt het zolang er grote lasten komen en gaan die korter duren. Met
geduld volgt hij van een grote sprong (boven `GROOT_W`) alleen wat er
`VOLG_WACHT` (30 s) lang de hele tijd was; een kleine stap en terug naar nul gaan
zoals altijd. In het virtuele huis, oud tegen altijd wachten tegen geduld na
tegenfase:

| scenario | oud | altijd 30 s wachten | geduld na tegenfase |
|---|---|---|---|
| `batterij-wisselende-last` (490 W, 10 s per 30 s) | 240 opdr/h, P1 43%, 0,20 kWh accu naar net | 1 opdr/h, 66%, 0,01 | 2 opdr/h, 67%, 0,02 |
| `batterij-klapperlast` (2 kW, 5 s per 20 s) | 181 opdr/h, 0,51 kWh accu naar net | 2, 0,02 | 3, 0,02 |
| `batterij-sprong` (oven 3 kW, 20 min) | 0,387 kWh van het net | 0,407 | 0,387 |
| `batterij-uurlast` (2,5 kW, 40 s per uur, een dag) | 0,174 kWh van het net | 0,467 | 0,174 |
| `batterij-vast-zon` (een gewone dag) | 0,076 kWh van het net | 0,084 | 0,076 |

Altijd wachten kost bij elke lange last de eerste halve minuut, en maakt het bij
een last net boven de wachttijd erger: 1000 W, 25 s per minuut, met 20 s wachten
gaf 120 opdrachten en 0,26 kWh accu naar het net, meer dan zonder wachten. Een oven
op zijn thermostaat (45 s aan, 45 s uit) volgt hij met geduld na tegenfase nog
precies zoals vroeger. In geld is het dicht bij quitte: in de wisselende last
gaf de accu 0,25 kWh meer voor 0,065 kWh minder inkoop, dus volgen loont alleen
als een kWh in de accu minder dan acht cent waard is. Het gaat vooral om de
tweehonderd opdrachten per uur. Proef 34 in test_batterij.py, scenario
`batterij-wisselende-last` (`Huis(puls=(490, 10, 0.5))`).

**De batterij doet zelf nul op de meter** (v0.97.0). De eigenaar op 24-09-2026:
"anker mag zelf nul op de meter doen", en erbij: "ook goed voor een vast
contract, want dan heb je niks aan het strategisch inkopen." De Anker van de
eerste woning heeft een eigen P1 die alleen met de batterij praat; in zijn eigen
stand stond hij op 22-09-2026 om 21:24:39 binnen vier seconden op 812 W na een
sprong van 1438 W, en een piek van minder dan vijf seconden liet hij liggen. Dat
kan geen lus via Home Assistant.

Per batterij het vinkje "De batterij doet zelf nul op de meter" (`self_zero` in
`_BATTERY`, websocket.py), alleen bruikbaar met een modus-entiteit en allebei de
modi ingevuld (`_zelf_instelling`). Is het plan gewoon nul op de meter (ook
`auto-helpen`), dan zet de coach hem in `idle_mode` en schrijft hij verder niets
(`_async_zelf_wissel` in coach.py, vanuit `_async_regel`, dus op het tempo van de
meter). Hij neemt het meteen over, op 0 W in `control_mode`, zodra
`_zelf_niet` een reden heeft: een andere stand (laden van het net, handelen,
standby, de paal die laadt), de vakantiestand, geen accustand, de reserve voor
noodstroom als die boven de eigen ondergrens van de batterij ligt, of minder dan
`ZELF_ZEKERING_W` (500 W) ruimte op de krapste zekering in zijn keten. Teruggeven
doet hij pas als dat `ZELF_WACHT` zo bleef: twee minuten sinds v0.102.1, daarvoor
vijf (de eigenaar op 30-09-2026: "zet die 5 min terug naar 2 min"). Allebei de kanten op
eerst 0 W in het register, zodat een overname nooit op een oude opdracht begint.
Elke wissel gaat in de geschiedenis ("doet zelf nul op de meter", "de coach
neemt het over, want de laadpaal laadt"). Iets anders dat stuurt herkent hij
zoals altijd, met de eigen stand als wat de coach zette. Het kasboek en de
rest van de coach (`_batterij_geregeld_w`) rekenen dan met de sensor, want er is
geen opdracht. Bij een herstart gaat hij ook uit zijn eigen stand naar 0 W in de
externe stand, "bij herstart accu op 0 en dan pas kijken". Op de kaart "Wie
regelt: de batterij zelf" (`self_zero` in de stand, `batteryRows`).

**De reden van een overname is wat de bewoner ziet gebeuren** (v0.102.2). De
eigenaar op 30-09-2026 om 12:01:42: "de coach neemt het over, want de zekering
wordt krap", terwijl de fase van de batterij op 4 A stond. De paal had zestien
seconden eerder 16 A toegezegd en nam die nog niet (`_hogere_toezeggingen`), en
daarmee bleef er minder dan `ZELF_ZEKERING_W` over. Is het alleen krap door zo'n
toezegging, dan zegt `_zelf_niet` nu "want de laadpaal gaat laden", of bij een
ander apparaat "want een ander apparaat krijgt de ruimte" (`kaal_w`,
`_paal_belooft`). En de kaart zegt "De batterij doet dat zelf, met zijn eigen
meter" alleen nog als het plan ook nul op de meter is: terwijl de coach op de
stuurknop wachtte stond het die dag een ronde lang achter "De laadpaal laadt,
dus de batterij geeft niets af". Proef 106 en 126.

**Met het vinkje plant de coach ook niets anders** (v0.101.9). In de klantwoning
nam de coach een Anker op 29-09-2026 zelf in handen, zonder het vinkje, met een
dynamisch contract en een P1 die eens per tien seconden meldt. De batterij liet
een opdracht pas na mediaan tien seconden zien (tot 27), en de regelaar hield de
meter maar 6 tot 22% van de tijd binnen 50 W, met ruim honderd opdrachten per
uur; de Anker zelf had die ochtend 4 tot 13% gehaald. Het plan koos daar ook
's middags stilstaan ("vanavond is een kWh meer waard"), en met het vinkje had de
coach hem daarvoor overgenomen. De eigenaar: "de coach moet de batterij niet zelf
sturen ... alleen goedkoop inkopen en de anker stoppen als de laadpaal aan gaat."

Met het vinkje (`Batterij.zelf_nul`) mag de som per blok alleen nog wat de
batterij in zijn eigen stand doet (precies het huis voeden of precies het
overschot opslaan), van het net laden daarboven, en met handelen aan ontladen
daaronder (`_zelf_toegestaan` in `_waarde_vooruit` en `_beste_stap`). Het besluit
van nu is dan nul, van het net laden, handelen of de paal; stilstaan, alleen zon
opslaan en alleen ontladen komen niet meer voor, ook de salderen-standby zonder
rendement niet. De overnames voor de vakantiestand, de reserve, de zekering en een
ontbrekende accustand blijven. In het virtuele huis: `batterij-dynamisch-zelf`
(bewolkt) € 1,49 met 14 opdrachten tegen € 1,48 met 161 als de coach alles stuurt,
twee keer overgenomen om goedkoop bij te laden; `batterij-dynamisch-zon-zelf`
€ -0,54 tegen € -1,01, want hij slaat alle zon op waar terugleveren soms meer
oplevert, en eindigt op 48% in plaats van 39%. Proef 35 in test_batterij.py.

**En het vinkje staat standaard aan** (v0.101.10). De eigenaar op 29-09-2026: "de
coach moet niet meer de batterij sturen, dat vinkje moet theoretisch gewoon
standaard aan staan." Een batterij zonder `self_zero` in de opslag telt als aan
(`_zelf_instelling`), de server vult `True` in (`_BATTERY` in websocket.py) en het
paneel geeft een nieuwe batterij `self_zero: true` mee (`defaultBattery`). Uit is
voor een batterij zonder eigen meter in de meterkast; dan regelt de coach de meter
via Home Assistant, met de `Regelaar` hierboven. Zonder modus-entiteit kan het
vinkje niets en regelt de coach ook. Wat al in de opslag stond blijft staan: in de
eerste woning staat het nog uit (daar stuurt een andere sturing en is "mag sturen"
uit). Proef 119 in test_coach.py (de proeven met de regelaar zetten het vinkje
nu zelf uit) en een proef in test_rapport.mjs.

Het virtuele huis kent `Batterij.eigen_nul` (een eigen lus van 2 s plus 2 s; een
opdracht aan de knop doet hij in die stand niet) en `zelf_nul` (het vinkje).
Scenario `batterij-zelf-nul` (de avond van `batterij-paal-laadt`): de paal begint
om 20:01:15 en de coach neemt het in diezelfde ronde over, de auto is om 04:21
vol en om 04:26 doet de batterij het weer zelf; € 5,21 en 53% aan het eind, net
als wanneer de coach alles regelt, met 4 opdrachten in plaats van 14. Scenario
`batterij-zelf-wisselend`: stond hij nog in de externe stand, dan zet de coach
hem om en schrijft daarna niets meer. Proef 106 in test_coach.py.

**In zijn eigen stand is de stuurknop weg** (v0.100.2). Bij de Anker van de
eigenaar op 28-09-2026: om 11:07:55 naar `self_consumption`, en om 11:07:56 waren
het stuurgetal en de richting `unavailable`. Home Assistant slaat een dienst aan
een onbereikbare entiteit zonder melding over, dus de 0 W die de coach vóór het
overnemen schreef kwam nooit aan: de batterij begon in de externe stand op wat er
nog in het register stond. In het virtuele huis (`Batterij.knop_weg`, scenario
`batterij-zelf-knop-weg`, met 2500 W ontladen van een vorige sturing in het
register) gaf dat de hele nacht 2500 W aan de auto, van 80 naar 5%, met nul
opdrachten: de regelaar dacht dat hij op 0 W stond en had niets te veranderen.
`_async_overnemen_op_nul` in coach.py zet nu bij een weggevallen knop eerst de
stand om, wacht tot de knop er weer is (`KNOP_WACHT_STAPPEN` keer
`KNOP_WACHT_STAP`, samen tien seconden) en schrijft dan de 0 W; met een knop die
er gewoon is blijft het eerst 0 W en dan de stand. Bij het overnemen en bij een
herstart. Proef 112 in test_coach.py.

**En de knop kan langer wegblijven dan de coach wacht** (v0.101.8). In de
klantwoning begon de coach op 29-09-2026 een Anker (Solarbank Max AC, firmware
1.0.1.14) te sturen zonder "zelf nul op de meter": om 15:51:42 naar
`third_party_control`, om 15:51:51 van 1310 W laden naar 0 W en `standby` (in het
register stond 0), en pas om 15:51:56 waren het stuurgetal en de richting er weer,
na veertien seconden. Het wachten van `_async_overnemen_op_nul` hield na tien op, en
het beginnen met sturen zonder dat vinkje zette alleen de modus en schreef de eerste
opdracht meteen naar de onbereikbare knop; Home Assistant meldde "Referenced
entities ... are missing or not currently available" en sloeg hem over. In allebei
de gevallen dacht de regelaar daarna dat zijn opdracht stond. Nu:

- `_async_batterij_zetten` schrijft niets naar een onbereikbare knop en zegt dat
  terug; `_async_overnemen_op_nul` zegt of de 0 W erin staat.
- Kwam een opdracht niet aan, of is de knop na het wachten nog weg, dan onthoudt de
  sessie dat (`nul_open`). De regelaar stuurt dan niets, en zodra de knop er is
  schrijft hij eerst 0 W en begint opnieuw, want wat er intussen in het register
  staat weet hij niet.
- Beginnen met sturen gaat bij een weggevallen knop via dezelfde weg als het
  overnemen; met een knop die er gewoon is schrijft de regelaar in dezelfde ronde
  meteen zijn opdracht, zoals altijd.

In het virtuele huis (`Batterij.knop_terug_s`): `batterij-zelf-knop-traag` gaf met
v0.101.7 160 minuten 2500 W uit de batterij in de bus (6,67 kWh, eindigt op 5%), nu
0,3 minuut en 53%, gelijk aan `batterij-zelf-nul`. `batterij-knop-traag-start` is
het beginnen met sturen. Proef 118 in test_coach.py (acht van de elf controles
vallen om met v0.101.7).

**De batterij helpt de auto met wat er echt over is, en de nachtstrategie**
(v0.90.0). De bewoner van de eerste woning op 23-09-2026, naar evcc: "bij laden van
de auto mag alle batterijcapaciteit boven X% gebruikt worden." De eigenaar: de
nachtbalans gaat voor, want "auto laden vanuit de batterij doe je echt alleen als
er te veel capaciteit over is; in het kader van efficiëntie is het niet top,
namelijk drie keer verlies." Per batterij `battery.car_above` ("De auto mag de
accu gebruiken boven (%)", leeg is nooit); op Strategie `strategy.night_strategy`
(standaard aan): "Coach moet rekening houden met een nachtstrategie, zodat je de
nacht door komt met opgeslagen energie"; uit mag de batterij voor de auto en voor
handelen leeg tot zijn eigen ondergrens. `auto_grens` in batterij.py is de hoogste
van de grens van de bewoner, `bodem` en (met de nachtstrategie aan) de accustand
die de nacht nog nodig heeft (`balans_kwh` terug naar de accukant); weet hij de
nacht niet, dan helpt hij niet. Boven die grens maakt `_met_paal` er nul op de
meter van (`auto-helpen`), en dan komt wat de auto vraagt uit de batterij.
**De grens wordt eens per minuut vastgesteld** (`auto_grens` in de sessie) en de
snelle regelaar gebruikt die, met hysterese: al aan het helpen, dan tot de grens;
opnieuw beginnen pas `AUTO_MARGE` (5%) erboven. Zonder dat schoof de grens met
elke tik mee en zakte hij 's nachts vanzelf, en hielp de batterij in het virtuele
huis zeventien keer een paar minuten (34 wissels, nu 6). Scenario's
`batterij-helpt-auto` (grens 40%: eindigt op 35% in plaats van 53%, de dag
€ 4,07 in plaats van € 5,21), `batterij-helpt-auto-nacht` en
`-zonder-nacht` (grens 10%: 9% met de nachtstrategie, 5% zonder). Proef 32 in
test_batterij.py, proef 98 in test_coach.py.

**Voorrang bij zonoverschot** (v0.92.0). De bewoner van de eerste woning op
23-09-2026, naar evcc: "bepalen prioriteit auto of accu; wie moet als eerste vol
zijn, of tot hoeveel procent. Bijvoorbeeld eerst moet de accu 40% vol zijn, daarna
mag het zonoverschot naar de auto. Niet automatisch de auto voorrang geven op alles
dus." De eigenaar: "helemaal juist", met slepen zoals de kaarten op het overzicht,
en onder Strategie (strategieën zijn een eenmalige instelling, planningen horen
bij de apparaten).

- `strategy.solar_priority`: regels `{device, limit}`, van boven naar beneden.
  `zon_regels` in planner.py (en `zonRegels` in voorrang.js, dezelfde regels)
  vult aan: een apparaat zonder regel komt achteraan zonder grens, in de volgorde
  auto, boiler, batterij, en dat is ook de standaard bij een lege lijst: zo deed
  de coach het. Een boiler heeft nooit een grens (geen temperatuur).
- `zon_rang`: een apparaat staat op de eerste regel waarvan de grens nog niet
  gehaald is (de accustand van de auto, `_auto_soc`, of van de batterij).
- `_zon_correctie` in coach.py is wat de paal (in `_read`) en de boiler (op de
  meter van tien minuten) bij de teruglevering optellen: een batterij die
  ontlaadt is nooit zon; een lagere batterij die laadt wijkt (zoals altijd); een
  hogere batterij onder haar grens die mag laden wijkt niet en haar ruimte gaat
  eraf, zodat de paal wijkt; een lagere paal of boiler wijkt met zijn zondeel
  (verbruik, maar niet meer dan er aan zon was, dus een paal die volgens planning
  van het net laadt maakt voor de boiler geen zon). Een apparaat dat niet in de
  voorrang staat houdt het oude gedrag.
- Het scherm: de kaart "Voorrang bij zonoverschot" op Strategie (`paintZon_`,
  `sleepZon_` in views/strategy.js), met een greep om te slepen, pijltjes, een
  grens per regel, "regel toevoegen" (een tweede regel voor een auto of batterij)
  en "standaard terugzetten".
- **De grens is voorrang, geen eindpunt** (v0.114.1). Het veld heet "eerst tot
  __ %" en de regel zegt "eerst tot 40%, daarna wat er over is" (`regelUitleg` in
  voorrang.js). Ik had op 08-10-2026 voorgesteld hem samen te voegen met "Laden
  tot" van de auto, en trok dat op 12-10-2026 in: dan kan "eerst de accu tot 40%,
  daarna de auto" niet meer. De eigenaar koos "A": allebei houden, met een naam
  die zegt wat hij doet. Waar het laden stopt staat op de kaart, onder Instellen.

Scenario's `voorrang-auto-eerst` en `voorrang-accu-eerst` (heldere dag, bus op
30%, accu op 20%): om 11:00 standaard auto 56% en accu 17%, met de accu eerst tot
50% auto 30% en accu 48%; de bus is in beide gevallen dezelfde dag vol op zon (om
13:38 en 15:18). Die twee scenario's mogen 15 opdrachten per uur aan de batterij
in plaats van 10: de batterij volgt de auto die met de zon meeloopt, met en
zonder de voorrang precies evenveel (171 in veertien uur). Proef 63 in
test_planner.py, proef 99 in test_coach.py, de voorrang in test_rapport.mjs.

**Voorrang bij planningen** (v0.93.0). De bewoner van de eerste woning op
23-09-2026: "stel, er is geen zonoverschot. Eerst de auto (volgens laadplanning);
dan kijk ik naar de accu volgens laadplanning; laadt de accu maar met 3500 W en heb
ik nog ruimte op mijn aansluiting, dan kan ik ook mijn boiler nog vol laden." De
eigenaar: standaard auto, accu, boiler, en het keuzelijstje "wie gaat voor" op de
paalkaart vervalt. Tot dan ging in de praktijk de batterij voor: hij werd eerst
behandeld en laden van het net wijkt niet, en de boiler keek niet naar de
aansluiting.

- `strategy.plan_priority`: apparaat-ids van eerst naar laatst. `plan_regels` in
  planner.py (en `planRegels` in voorrang.js) vult aan in de volgorde auto, accu,
  boiler, palen onderling in hun oude hoog/midden/laag.
- **Toezeggingen** (`_toezeggingen`, `_hogere_toezeggingen` in coach.py): wat elk
  apparaat er de komende minuut bij neemt bovenop wat de meter ziet (een paal zijn
  claim, een batterij die van het net laadt het verschil tot haar vermogen, een
  boiler die aangaat zijn element). Elk apparaat krijgt de ruimte onder de
  zekeringen min wat apparaten **hoger** toezegden: de palen in de ronde via
  `vergeven` plus de batterij en boiler, de batterij in `_laadruimte_w`, de boiler
  ook (die gaat pas aan als zijn element past; zonder gemeten vermogen wordt er
  niet gegokt).
- Een batterij die van het net laadt **wijkt** voor een paal die hoger staat
  (`_batterij_wijkt` met `voor`), en telt dus niet als belasting voor die paal.
- **De klaar-tijd gaat boven de volgorde** (eis 2): een paal in de klaar-tijdregel
  (`_deadline_for`) of te laat (`_te_laat`) krijgt plek -1 in `_plan_voorrang`.
  Zonder dat haalde de auto met de accu bovenaan 96% om 07:00.
- Op Strategie de kaart "Voorrang bij planningen" (`paintPlan_`, `sleepIn_` gedeeld
  met de zonlijst).
- **De warmtepomp en de rest van het huis gaan altijd voor.** De eigenaar op
  23-09-2026: "warmtepomp moet prio 1 zijn, net als in de tweede woning, waar de
  paal geknepen werd omdat de warmtepomp 's nachts aanging; je wilt 's ochtends
  niet in de kou zitten." Dat was het al: wat de coach niet stuurt meet hij als
  huis op de fasen, en hij verdeelt alleen wat er daarna onder de zekering over
  is. Boven beide lijsten staat het nu als vaste regel 0.
- **In de energiestroom staat de thuisbatterij altijd rechts** (`chooseBubbles` in
  components/energy-flow.js), ook als hij stilstaat, met de pijl naar hem toe als
  hij laadt en naar het huis als hij levert; de draaiende apparaten komen onder,
  één met zijn naam of opgeteld. De eigenaar: "die kan bidirectioneel; nu staat de
  accu onder meerdere die verbruiken, maar hij levert."

Scenario's `planning-auto-eerst` en `planning-accu-eerst` (twee goedkope uren, een
grote auto op 50% en een accu op 10%, 3x25 A): om 00:30 laadt de auto 16 A of 7 A,
om 02:00 staat de accu op 23% of 39%, de auto is in beide gevallen op tijd vol en
fase 3 blijft op 23 A. Proef 64 in test_planner.py, proef 100 in test_coach.py
(proef 96 aangepast: standaard wijkt ook een batterij die van het net laadt voor de
auto), de lijst in test_rapport.mjs.

**Het laadrendement is een meting per auto** (v0.94.0). De bewoner van de eerste
woning op 23-09-2026: 78 kWh van 60 naar 90% is 23,4 kWh, "nog te laden is 23,4 in
plaats van 26." De 26 was 23,4 gedeeld door `CHARGE_EFFICIENCY` (90%), en dat is
een aanname. `Car.efficiency` en `rendement_van` in planner.py; in coach.py meet
`_rendement_meten` bij elke nieuwe stand van de accusensor hoeveel procentpunt er
bijkwam tegenover wat de paal in die tijd leverde (`_eigen`), over minstens
`REND_MIN_PROCENT` (tien) en `REND_MIN_KWH` (drie), en alleen een uitkomst tussen
`REND_LAAGST` en `REND_HOOGST`. `_async_rendement_bewaren` houdt per paal en auto
een lopend gemiddelde bij in `car_efficiency` (hooguit vijf beurten). Zolang er
niets gemeten is blijft het 90%, en de pop-up zegt dat: "23,4 kWh in de accu, 10%
laadverlies (aangenomen, nog niet gemeten)". Het bijtellen van een accustand
(`_soc_bijgeteld`, `_typed_soc`) rekent met hetzelfde rendement. Proef 65 in
test_planner.py, proef 101 in test_coach.py.

Dezelfde avond, bij het meekijken, nog twee fouten die met de kaart te maken hadden:

- **Een opgegeven accustand telde niet door aan een Alfen.** Het paneel bewaarde de
  teller van de paal als kale toestand (`coach/soc` in websocket.py), en die telt
  bij een Alfen in Wh: een factor duizend boven wat `_teller` in kWh leest. Het verschil was
  onder nul, dus de proefauto bleef de hele beurt op 60% en "nog te laden" op 26
  kWh. Nu in kWh met de eenheid van de sensor (`to_kwh`), en `_typed_soc` herstelt
  een oude stand die een factor duizend te hoog ligt. Bij een Easee (teller in kWh)
  viel het nooit op. Proef 102.
- **Alleen de paal stuurde zijn besluit naar het paneel.** `EVENT_DECISION` ging
  alleen in `_one` af; een batterij, boiler of vaatwasser kreeg zijn besluit alleen
  bij het openen van het paneel. De accukaart zei daardoor om 23:15 "de coach heeft
  43 minuten niets beslist" en "accu nu 79%" terwijl de accu op 71% stond.
  `_besluit_melden` na elke `_one_batterij`, `_one_programma` en `_one_boiler`.
  Proef 103.

**De batterij en het plan van de auto kennen elkaar** (v0.95.0). De bewoner van de
eerste woning op 23-09-2026 om 22:40: "'wat gaat hij doen' zou nu moeten kijken naar
de EV-laadplanning, en zien dat hij om 23 uur mee moet gaan helpen laden à 3500 W. Aan
de andere kant zou de EV-laadplanning moeten weten dat de accu mee gaat helpen,
mogelijk van invloed op de laadstrategie." Die avond hielp de Anker van 23:00:48 tot
23:17:43 op 3,45 kW, van 78 naar de 70% die de grens was, en geen van de twee
pop-ups wist ervan.

- **Het uurplan van de batterij** (`auto_hulp`, `_met_auto` in batterij.py): het plan
  van de paal gaat mee in `plan_batterij` (`auto_laden`, uit de stand van de vorige
  ronde via `_auto_laden` in coach.py, want de batterij wordt eerst behandeld). Per
  blok dezelfde regels als `_met_paal`: niet als hij zelf van het net laadt, boven
  `auto_grens` (eerst plus `AUTO_MARGE`), op wat er naast het huis over is van het
  ontlaadvermogen, en met de nachtstrategie nooit meer dan wat er morgenvroeg over
  is. `Uur.auto_kwh`, de accustand van de uren daarna zakt mee, `Besluit.auto_weg`,
  en de nachtbalans op de kaart en in de zin rekent ermee ("de auto krijgt er 1,0
  kWh uit"). De grens voor de auto zelf (`nacht_over`, `car_floor`) rekent zonder,
  anders telt de hulp dubbel. Een uur op standby telt ook: bij gelijke prijzen kiest
  het uurplan standby waar de coach die minuut nul op de meter kiest.
- **Het plan van de auto** (`accu_in_plan` in planner.py, `_accu_hulp` in
  coach.py): wat de batterij per blok geeft komt als `accu_kwh` bij de blokken van
  de paal, nooit meer dan wat er van het net zou komen. De pop-up zegt "Laden op
  9,0 kW, waarvan 1,0 kWh uit je thuisbatterij", een vak "Uit je thuisbatterij, tot
  hij op 70% staat", en de prijsgrafiek telt het niet als net. "Nog te laden" zegt
  nu "in de auto" in plaats van "in de accu", want die pop-up kent nu twee accu's.
- **Welke uren de auto kiest verandert niet.** De batterij maakt geen uur goedkoper
  dan een ander; wat verandert is hoeveel er van het net komt. Dat is het antwoord op
  "mogelijk van invloed op de laadstrategie".
- **Op de duurste laaduren eerst** (v0.104.1). Tot dan hielp hij zodra de paal laadde,
  tot zijn grens, dus op het eerste laaduur. De eigenaar op 30-09-2026 om 23:48, bij het
  plan van de eerste woning (laden om 00:00 voor € 0,319, 02:00 voor € 0,326, 04:00 voor
  € 0,325, en 2,3 kWh uit de batterij om 00:00): "hij pakt het goedkoopste uur om te
  ondersteunen. Eigenlijk moet hij meehelpen op de duurste momenten, om daar de
  financiële pijn het meest te verzachten." Nu verdeelt `auto_hulp` de hulp over de
  laaduren van duur naar goedkoop: elk krijgt wat er naast het huis van het
  ontlaadvermogen over is en wat de batterij aan het eind van dat blok boven de grens
  heeft, zonder dat een later blok dat al hulp kreeg eronder zakt. Het huis mag daarna
  gewoon verder uit de batterij; de grens is er voor de auto. Beginnen pas `AUTO_MARGE`
  boven de grens, bij gelijke prijzen het vroegste eerst, zoals het was.
  **En de regelaar volgt het plan** (`Besluit.auto_hulp_nu`, `_met_paal`): laadt de paal
  volgens zijn plan in een blok zonder hulp, dan geeft de batterij niets af, en de kaart
  zegt "De batterij helpt de auto om 02:00, op een duurder laaduur, en geeft nu niets
  af" (`auto_hulp_om`). Laadt de paal buiten zijn plan (Snel, of een andere sturing zoals
  evcc in de eerste woning), dan helpt hij zoals altijd boven de grens. De vier
  hulpscenario's in het virtuele huis (vast contract, overal dezelfde prijs) geven
  precies hetzelfde als daarvoor. Een dynamisch scenario lukte niet: de accu laadt dan
  's nachts zelf goedkoop bij, en in zo'n uur helpt hij terecht niet. Proef 39 in
  test_batterij.py (de nacht van de schermafdruk: alles om 02:00, en 1,91 kWh is precies
  wat er boven 50% over is).

Gemeten in het virtuele huis, plan vlak voor het laden tegen wat de auto kreeg:
`batterij-helpt-auto` 2,90 tegen 3,01 kWh, `-zonder-nacht` 5,78 tegen 5,83. Met de
nachtstrategie (`-nacht`) 4,05 tegen 5,60: de grens zakt 's nachts als het huis minder
vraagt dan verwacht, en dan belooft het plan minder dan er komt, nooit meer. Proef 33
in test_batterij.py, proef 66 in test_planner.py, proef 104 in test_coach.py, de
teksten in test_rapport.mjs, `accu_plan_kwh` en `bat_auto_plan_kwh` in de `Regel` van
het virtuele huis.

**Gaat de coach weg, dan gaat de batterij terug** (`_async_batterij_loslaten`):
vermogen op nul en `idle_mode` in de modus. Ook als het vinkje "mag sturen" eraf
gaat of het niveau naar adviseren. Dezelfde gedachte als de stroom terug op de
boiler.

**Ook bij een herstart van Home Assistant** (v0.82.0). Bij een herstart roept
Home Assistant `async_unload_entry` niet aan, dus `async_stop` ook niet; er
komt alleen het event `homeassistant_stop`, en daar bewaarde `_async_bij_stop`
tot 23-09-2026 alleen de lopende beurten. In de eerste woning bleef de batterij
daardoor bij de herstart voor v0.81.1 (23-09-2026 om 00:44) gewoon 235 W
ontladen in de externe modus tot de coach twee minuten later terug was, en een
boiler was zonder stroom gebleven. `_async_bij_stop` geeft nu zelf de
batterijen terug en zet de boilers aan, en wacht daarop, want een taak die bij
het afsluiten nog in de wachtrij staat wordt niet meer gedraaid. Proef 79d in
test_coach.py. **In het echt nog niet gezien**: of de integratie van de
batterij op dat moment de opdracht nog aanneemt blijkt bij de volgende
herstart in de eerste woning.

**Maar bij een herstart blijft hij in de externe modus, op 0 W** (v0.96.0). In de
eerste woning ging de batterij bij de herstart van 23-09-2026 om 23:53 netjes naar
eigen verbruik, en daar doet de Anker zelf nul op de meter: met een Tesla die 9 kW
trok gaf hij 3,45 kW aan de auto, tot de coach om 23:55:13 terug was (70 naar 69%).
De eigenaar: "bij herstart accu op 0 en dan pas kijken." `_async_bij_stop` zet hem
dus op 0 W en laat de modus staan (`herstart` in `_async_batterijen_los` en
`_async_batterij_loslaten`); na de herstart neemt de coach het gewoon weer over.
Het uitzetten van de integratie (`async_stop`) geeft hem wel terug aan zijn eigen
stand, want dan komt de coach niet terug. Proef 79d.

**Na een herstart houdt de coach een ladende auto nog tien minuten vast.** Dezelfde
nacht om 00:02 vroeg de eigenaar "waarom laadt hij nu 6 A terwijl hij later
goedkoper is": de coach zag na de herstart een auto die al laadde, en `_keep_alive`
in planner.py houdt een beurt die net begonnen is `MIN_RUN_MINUTES` op de ondergrens,
en stopt pas na `STOP_ROUNDS` ronden "stop" achter elkaar. De coach weet na een
herstart niet hoe lang de auto al laadde (`_since` begint opnieuw), dus telt hij hem
als net begonnen. Zo bedoeld: een auto die aan en uit gaat stopt soms helemaal met
luisteren.

**De knoppen van de batterij hebben eigen iconen** (v0.82.0): "Nu vol laden"
een accu met een pijl erin (`accuVol`), "Nu leegladen" een accu met een pijl
eruit (`accuLeeg`), en de paal houdt de bliksem (`data-boost-icon` in
overview.js). De eigenaar op 23-09-2026: het pauzeteken bij leegladen klopte
niet.

**De batterij vervalst de meter voor de andere apparaten.** Wat hij opslokt is
geen huisverbruik maar zon die ook naar de auto had gekund, en wat hij afgeeft
is geen zon. `_batterijen_w` telt het terug in `_netto_export_w` en in `_read`;
`_async_huisverbruik` trekt een batterij met zijn teken van het huis af, en het
paneel doet dat in `data-source.js` (`batteryWatts`). De auto laadt op zon
zonder verlies en de batterij verliest een kwart, dus de andere apparaten gaan
voor; de batterij krijgt vanzelf wat er daarna over is.

**Het kasboek.** `verdiend` is per stap het verschil tussen de rekening zoals
hij loopt en zoals hij zonder batterij gelopen had (de meter min wat de batterij
doet); het rendement zit er vanzelf in. Het gaat per dag naar `battery_state` in
de instellingen, en staat als "Opgeleverd" op de kaart (`earned` in de stand van
de coach) en als "Door je thuisbatterij" onder In geld in Historie. Wat de
batterij verdiende voordat de coach erbij kwam wordt niet geschat. Naast het
kasboek telt de coach sinds v0.101.2 wat de zon die erin ging minder waard was
dan zelf gebruikt (`zon_in_accu`, `solar_stored_days`), zodat Historie de zon
niet meer als rest hoeft te rekenen; zie `docs/eerste-woning.md` onder In geld. Een
aankoopprijs en een terugverdientijd stonden er van v0.73.0 tot v0.101.1; zie
`docs/eerste-woning.md` onder In geld waarom ze eruit zijn.

**Laden is inkopen (v0.107.0).** De eigenaar op 05-10-2026, bij "Opgeleverd € 0,74
in 8 dagen" op de kaart thuis: "dat geld fluctueert telkens en klopt niet, waar
wordt dat vandaan gehaald? Komt ook niet overeen met de historie." Het kasboek
rekent laden af op het moment zelf (van het net de inkoop, uit de zon wat
terugleveren had opgebracht, met salderen bijna de hele prijs) en ontladen
levert het later terug, dus zakte "Opgeleverd" elke dag terwijl de batterij
laadde. In het virtuele huis (`batterij-dynamisch-winter`, dinsdag): 09:00
€ 1,39, 17:00 € 0,85, 23:00 € 2,69, voor een dag die € 1,45 opleverde. En de
kaart telde alle dagen plus vandaag tot nu, Historie alleen de gekozen periode.
Op de schermafdruk van de eigenaar was het deel van de batterij in de week
ongeveer € 1,9 (afgelezen van de balk), tegen € 0,74 op de kaart.

Nu houdt de coach naast het kasboek een voorraad bij (`Voorraad` in
batterij.py): wat laden kostte gaat erin, en bij ontladen gaat er een deel uit,
zoveel als wat eruit komt van wat er boven de ondergrens nog uit kan
(gemiddelde kostprijs). Wat er nog uit kan komt bij elke nieuwe accustand uit
die stand en de inhoud, met het rendement voor het verlies; daartussen telt hij
de kWh zelf. Niet per procent afrekenen: de accustand komt in hele procenten, en
zo gerekend zakte het bedrag op proef 41 bij de eerste stap na het laden 2,7
cent onder nul. Wat ze opleverde staat per dag in `realized_days` (en
`realized_total`), wat er nog in zit in `stock_euro`, allebei in
`battery_state`, naast het kasboek. Opgeleverd min wat er nog in zit is altijd
het kasboek; leeg is het precies het kasboek. Een dag van voor v0.107.0 telt
zoals hij geteld is (`_opgeleverd_dagen`), en wat er al in zat toen de coach
begon te tellen kostte niets, net als in het kasboek.

Op de kaart: "Opgeleverd" uit `realized_total` (`opgeleverdTekst` in
battery.js). Tot v0.118.1 stond eronder "Wat erin zit: ingekocht voor € 0,55"
(`stock_euro` in `earned`); de eigenaar op 14-10-2026, bij "ingekocht voor
€ 2,02" met een vast contract waarin alles zon was: "snap ik nog niet
helemaal", en daarna weghalen. `stock_euro` blijft in `earned` en in de
opslag, want Historie en de sommen hebben hem nodig. In
Historie telt Door je thuisbatterij wat ze opleverde, en staat wat er in de
periode in de batterij bij kwam onder Uitgegeven ("Waarvan nog in je batterij",
of "En uit je batterij, eerder betaald"); zonder trekt het eraf, zodat dat
blijft wat het gekost had zonder batterij (`accuVerdiend` en `balans` in
geld.js). Met salderen laat opgeleverd thuis na het ontladen eerlijk een klein
min zien: zon erin kost bijna de hele prijs, en het verlies is er echt.

Nagemeten in het virtuele huis: dinsdag blijft de kaart de hele laaddag (09:00
tot 17:00) op € 1,40 staan terwijl de voorraad van € 0,01 naar € 0,55 loopt, en
om 23:00 staat er € 2,88 met € 0,19 in de batterij (kasboek € 2,69). Elk
batterijscenario in test_virtueel.py controleert nu dat opgeleverd min de
voorraad het kasboek is, en dat de kaart niet zakt terwijl de batterij laadt.

In het paneel: het type thuisbatterij staat er weer in (`DEVICE_TYPES`; het is
uit `VERVALLEN_TYPES`), merken Anker en Overig met dezelfde velden
(`BATTERY_FIELDS` in devices.js), de instellingen van de bewoner in
`batteryHtml_` (views/devices.js, `battery` op het apparaat, `_BATTERY` in
websocket.py), en de regels op de kaart in `battery.js`.

Het virtuele huis heeft een `Batterij` die een opdracht na vijf seconden
uitvoert en daarna vasthoudt, zoals een batterij in externe sturing doet.
Zestien scenario's `batterij-*` in scenarios.py, met per scenario het aantal
opdrachten, de richtingwissels, en de kosten van de dag met en zonder batterij.
Wat eruit kwam en gerepareerd is: het klapperen in het randuur, en een waarde
die vlak onder de laadgrens een achtste te laag uitkwam, waardoor de batterij op
een zonnige dag op 93% bleef staan. test_batterij.py, proef 75 tot 80 in
test_coach.py, en de batterijproeven in test_rapport.mjs.

**Nog nooit aan een echte batterij gehangen.** Wat er in het echt anders kan
zijn: in welke volgorde vermogen en richting geschreven moeten worden (ze delen
bij Anker een register), wat de batterij doet als Home Assistant zelf vastloopt
terwijl er een opdracht staat, of `BEGIN_W` en `STOP_W` bij de echte omvormer
passen, en of het opgegeven laadvermogen klopt. Eerst meekijkend installeren
(niveau adviseren), dan pas sturen. Wat wél al aan de echte woning gemeten is
(22-09-2026): de P1 elke vijf seconden, de batterij die een opdracht binnen
vijf seconden volgt, de sensor die vijf tot tien seconden achterloopt, de
accustand per procent om de vijf minuten, een nette herstart van Home
Assistant (de andere sturing zette eerst 0 W, dertig seconden stil, daarna
weer verder), en de omvormer van de zon die 's nachts onbereikbaar is
(`_zon_slaapt` geldt daar ook).

**De coach leest elke vorm van prijslijst die het paneel ook leest** (v0.74.1).
De eerste dag op sturen in de eerste woning (22-09-2026) stond er de hele dag
"de prijs van dit uur is niet bekend": het contract was dynamisch met Zonneplan,
en die integratie geeft zijn lijst als `forecast` met alleen een `datetime` en
een `electricity_price` in tienmiljoensten van een euro (3355224 naast een
toestand van 0,3355224 €/kWh), terwijl `_slots` alleen `prices` met `from`,
`till` en `price` kende (Frank Energie). `_prijsrijen` in coach.py leest nu
dezelfde vier vormen als `readSchedule` in data-source.js: Frank Energie, Nord
Pool (`raw_today`/`raw_tomorrow`), Tibber en EnergyZero (`data`) en Zonneplan
(`ZONNEPLAN_DELER`). Een blok zonder eindtijd loopt tot het volgende blok, het
laatste blok is even lang als het blok ervoor, en zonder blok ervoor zo lang
als het contract zegt; paneel en coach houden daar dezelfde regel voor. **Houd
die twee lijsten gelijk.** En dezelfde sensor als all-in én als marktprijs
ingevuld maakt de terugleveropbrengst onbekend in plaats van gelijk aan de
inkoopprijs; het formulier zegt dat erbij. In de energiestroom wijst de pijl
van een ontladende batterij nu naar het huis (`batteryWatts < 0` in
energy-flow.js); de bewoner zette er een rode kring om. Proeven bij de
prijslijst in test_coach.py (na de datetime-proef) en in test_rapport.mjs.

**Een reserveprijssensor, en de ingebouwde Nord Pool** (v0.101.3). Bij de
eigenaar op 29-09-2026 gaf de integratie van Frank Energie "Graphql validation
error" (Frank had iets aan zijn kant veranderd) en stonden al zijn sensoren op
`unavailable`. De eigenaar: "Ik heb ook Nord Pool draaien. Dat wil ik als
fallback hebben, zodat als Frank eruit ligt dat hij dat oppakt, en is Frank weer
terug dat hij dat weer pakt." Onder het dynamische contract staan daarvoor twee
velden: `fallback_entity` en `fallback_source` (marktprijs of all-in). De eigen
prijsbron telt zolang hij een prijs voor dit moment heeft; anders de reserve,
en een marktprijs krijgt dezelfde belasting, opslag en btw als altijd. Er wordt
niet gemengd. Zie `_prijsbron` in coach.py; de sensorwacht zegt dan "de coach
rekent zolang met je reserveprijzen" in plaats van "zonder", en bewaakt de
reserve zelf ook. Na een herstart valt de terugrekening op de reserve terug als
de eigen sensor in dat venster niets gaf (`_async_reserveverloop`).

De ingebouwde Nord Pool van Home Assistant hangt geen lijst aan zijn sensoren,
anders dan de Nord Pool uit HACS (`raw_today`). Hij geeft hem alleen via de
dienst `nordpool.get_prices_for_date`: bij de eigenaar 96 kwartieren per dag,
in euro per MWh (195,3 voor € 0,1953 per kWh), en morgen pas rond 13:00.
`_async_nordpool` haalt vandaag één keer op en morgen vanaf 12:00 tot hij er is,
hooguit eens per tien minuten; config entry, gebied en munt uit de
entiteitregistratie (`platform` nordpool, unieke id "NL-current_price"). Dat
werkt voor Nord Pool als eigen marktprijs én als reserve.

Het paneel leest een lijst uit de attributen, en daar staat van de ingebouwde
Nord Pool niets. Daarom geeft de coach zijn lijst via `domotiapp_coach/prices`
(`_prijzen_voor_paneel`), en tekent het paneel die zodra de reserve invalt of de
sensor zelf geen lijst heeft (`laadCoachPrijzen`, `priceForecast`, `priceNow`
en `tariff` in data-source.js). Historie vult een uur zonder prijs van de eigen
sensor aan met de statistieken van de reserve (`allInPrijzen`); daarbij bleek
dat Historie bij een marktprijssensor de kale beursprijs als inkoopprijs nam,
zonder belasting, opslag en btw. Dat is in dezelfde uitgave rechtgezet.
Proef 115 in test_coach.py, drie proeven in test_rapport.mjs.

**Wat een apparaat uit de batterij kreeg staat in zijn verslag** (v0.101.0). Bij de eigenaar
op 28-09-2026: een vaatwasser van 0,908 kWh kreeg 0,329 van de zon, 0,553 uit de
Anker en 0,026 van het net, en het verslag zei "ongeveer € 0,199, bespaard € 0,018,
allemaal door de zon". De eigenaar: "moet daar niet iets van de batterij bij? er is
niks van het net af gehaald." `_uit_accu` in coach.py verdeelt wat niet van de zon
kwam over batterij en net naar rato (afgifte tegen inkoop op de meter),
`_herkomst_bij` telt het per ronde bij elke paal, vaatwasser en boiler, en de beurt
bewaart `battery_kwh` en `grid_cost`. **Het geld verandert niet**: het deel uit de
batterij telt in de beurt als netstroom, want de winst ervan staat in het kasboek
van de batterij, en In geld in Historie telt ze samen zonder iets twee keer.
Onder salderen levert dat deel weinig op: een kWh uit de batterij is eerder
opgeslagen zon die anders voor de prijs min de terugleverkosten was teruggekomen.

**Waarom eigen zon zo weinig scheelt, staat erbij zolang je saldeert** (v0.101.4).
Bij de eigenaar op 29-09-2026: "0,9 kWh. 0,7 kWh kwam van je zon en 0,2 kWh uit je
thuisbatterij. Bespaard € 0,036, allemaal door de zon." De eigenaar: "hoe kan je dan
uitkomen op 0,036 bespaard, je hebt dan toch alles bespaard? 0,24171 betaal ik per
kWh." Nagerekend: maat 0,906 × 0,24171 = € 0,2189, betaald 0,678 × 0,188954 (zon,
teruggeleverd waard) + 0,215 × 0,24171 (batterij, telt als net) + 0,013 × 0,24171 =
€ 0,1832, bespaard € 0,0357 = 0,678 × 0,052756. Klopt dus, maar de zin legde het
niet uit. Nu: "Bespaard € 0,036 door de zon: zolang je saldeert scheelt een eigen
kWh alleen de terugleverkosten." Bij een dynamisch contract "de opslag en de
terugleverkosten", na het salderen niets erbij (`_zon_scheelt`, `_bespaard_zin`
in coach.py, voor paal, vaatwasser en boiler; proef 116). Vanaf 1-1-2027 bespaart
dezelfde beurt 0,678 × (0,24171 − 0,0193) = ongeveer € 0,15 door de zon.

**Die uitleg is er sinds v0.102.1 weer uit, met de hele uitsplitsing.** De
eigenaar op 30-09-2026, over een laadverslag van vijf zinnen: "deze tekst is veel
te lang, moet korter en overzichtelijker. Op de telefoon past die melding niet."
Een verslag is nu een paar korte regels (`_verslag` in coach.py) en de laatste is
alleen het bedrag: "Bespaard € 0,036." `_zon_scheelt` bestaat niet meer. De som
hierboven klopt nog steeds; wat de zon scheelde staat in het paneel onder Bespaard
("Door zon"). Zie `docs/laadpaal.md`, "Het verslag is vier korte regels".

## De paal stopt: wachten op een meting van daarna

v0.102.2. De eigenaar op 30-09-2026, met de batterij door de coach overgenomen
zolang de auto laadde. Om 13:39:53 zei de meter 7.338 W afname, midden in het
afbouwen van de auto; om 13:39:54 meldde de paal "completed" en 0 W, en in
diezelfde seconde draaide de ronde. Het besluit werd weer nul op de meter, de
regelaar rekende met de meterwaarde van een seconde eerder en zette de batterij
op ontladen op vol vermogen (3.500 W), terwijl er 1 kW zon over was. De meter
van 13:39:55 zei al 1.020 W teruglevering. De batterij volgde om 13:40:02, van
13:40:04 tot 13:40:08 ging er 4,2 kW het net op, en daarna hield ze er zelf mee
op. De regelaar zakte in stappen van een kwartminuut terug (2.033, 782, 0 W),
zag zijn eigen sprong aan voor een korte last en kreeg er geduld van
(`_tegenfase`); laden op de zon begon pas om 13:41:10.

Stopt een paal, dan telt hij voor de batterij nog als ladend tot de meter een
waarde gaf van meer dan `PAAL_UIT_WACHT` (vijf seconden, de `VOLGT_NA` van een
batterij) na het laatste moment waarop hij laadde (`_paal_net_uit` in coach.py,
vanuit `_async_regel`). Op een kopie van het besluit, zodat het besluit van de
ronde blijft wat het is. Een meter die zwijgt houdt dat niet vast: na
`PAAL_UIT_LANGST` (een halve minuut) geldt het besluit weer, en dan zet de
regelaar de batterij zelf op nul (`METER_STIL`). Geldt net zo voor een paal die
de coach zelf stillegt of die een lastbewaker pauzeert, en voor een batterij die
zelf nul op de meter doet: die krijgt haar eigen stand dan vijf seconden later
terug.

In het virtuele huis (`batterij-paal-stopt`, een meter die eens per vijf
seconden meldt en een ronde in de seconde dat de paal stopt,
`Scenario.ronde_bij_status`): acht seconden 2,25 kW het net op werd niets, en
acht seconden na het stoppen voedt de batterij het huis. Proef 125 in
test_coach.py.

## Een beurt van het net loopt door, en een kleine is geen overname

v0.102.3. In de klantwoning op 30-09-2026, een Anker die zelf nul op de meter
doet en een dynamisch contract in kwartieren. Twee dingen uit de recorder:

- **Overdag laadde hij elk kwartier twaalf minuten en drie niet.** Van 10:45 tot
  14:27 steeds "laadt op 3,5 kW" op :x0:40 en "nul op de meter" op :x2:40.
  `_rustig_vermogen` begon niet aan wat er in dit blok nog bij moest als dat
  minder was dan een procent van de batterij (0,145 kWh), en 3,5 kW maal de
  laatste 2:20 van een kwartier is 0,136. Met uurprijzen speelde dat een paar
  minuten per uur, met kwartierprijzen elk kwartier.
- **'s Nachts laden en ontladen door elkaar.** Van 03:15 tot 06:00 ging er per
  uur 1,40/1,97/0,50 kWh in en 0,37/0,17/0,45 uit. De accustand liep sneller
  op dan het plan dacht, het restje van het kwartier zakte onder de procent,
  en het besluit werd nul op de meter. De coach had de batterij in handen, en
  zijn eigen regelaar dekte toen de warmtepomp (2,4 kW) uit de batterij: om
  03:26:30 3.500 W eruit, om 03:27:25 weer 3.500 W erin. Elke tik van de
  accustand (8 ↔ 9%) wisselde het.

En met `ZELF_WACHT` van twee minuten (v0.102.1) werd dat erger: drie rondes
"nul" aan het eind van een kwartier (met rondes op :40) is teruggeven en een
minuut later weer overnemen, elk kwartier.

Nu:

- **Of hij begint gaat over de hele beurt** (`_rustig_vermogen`): deze even dure
  blokken plus de blokken erna waarin het plan ook van het net laadt, wat ze ook
  kosten. De procent blijft, maar dan over die beurt.
- **Een beurt die loopt maakt hij af** (`Batterij.vorige_stand`): zolang het plan
  in dit blok nog iets van het net wil, hoe weinig ook. Dan houdt hij de
  batterij vast en neemt het huis van het net ("Hij maakt het laden van het net
  af tot 05:45 en geeft tot dan niets af").
- **Met het vinkje zelf nul is van het net laden minstens één stap van het
  rooster, of zoveel als er in het blok nog kan** (`_zelf_toegestaan`). De som
  kent daar geen stilstaan, en koos voor stilstaan het eerstvolgende
  roosterpunt erboven: "laden van het net, 0,01 kWh" om 21:45 midden in een
  avond ontladen. Dat is een overname om stil te staan, en die wil de eigenaar
  niet ("de coach moet de batterij niet zelf sturen ... alleen goedkoop
  inkopen"). In het blok waarin hij al laadt mag het restje kleiner
  (`_loopt_al`), want een procent is 0,145 kWh en een stap 0,33: anders stopte
  hij na elke tik. In het blok erna weer niet, zodat hij hem niet blok na blok
  vasthoudt.
- **Voor een kleine beurt neemt hij een batterij die het zelf doet niet over**
  (`_overname_drempel`, `Batterij.overgenomen`): minstens één stap van het
  rooster aan de wisselstroomkant, bij 14,5 kWh 0,38 kWh. Die dag nam hij hem om
  16:00:41 over voor drie minuten op 1,2 kW, en om 15:00:41 voor een plan van
  0,35 kWh. Heeft de coach hem al, dan geldt de procent.

In het virtuele huis (`batterij-kwartier-zelf`, de kwartierprijzen van die dag,
rondes op :40, een warmtepomp van 1,6 kW van 03:00 tot 06:00): met v0.102.2
44 wissels van de modus, 160 opdrachten en tien kwartieren met laden én
ontladen; nu 8 wissels (vier echte beurten: 04:15:40, 10:45:40, 11:15:40 en
14:00:40), 73 opdrachten en één zo'n kwartier, aan het eind van de nachtbeurt.
Het virtuele huis kent daarvoor dagen met 96 prijzen (`Prijzen.per_dag`).
`batterij-dynamisch-zelf` (uurprijzen) kost nu € 1,51 met 11 opdrachten, was
€ 1,49 met 14, tegen € 1,50 als de coach alles stuurt.
Proef 37 in test_batterij.py, proef 129 in test_coach.py.

**Ook niet vlak onder de bovengrens** (v0.103.0). De eigenaar op 30-09-2026 om
22:42, bij de uurlijst van de eerste woning (77%, overal "nul op de meter" en om
02:00 "laden van het net, 0,1 kWh"): "Waarom koopt de accu heel iets van het net?"
Nagebouwd met de echte prijzen: de som waardeert wat er aan het eind van de
bekende prijzen nog in zit tegen hun gemiddelde (€ 0,368), de nacht kost
€ 0,319-0,335, dus hij staat 's nachts liever stil dan dat hij het huis voedt.
Stilstaan kan niet met zelf nul, en v0.102.2 koos het eerstvolgende
roosterpunt: om 02:00 lag dat 0,097 kWh boven de inhoud, € 0,0037 goedkoper in
de som. v0.102.3 vroeg een stap, "of zoveel als er in het blok nog kan", en dat
laatste gold ook voor de 95%: over 1.320 plannen (accu 30-95%, vier tijdstippen)
tien keer 0,14-0,20 kWh bijvullen, allemaal op 94 of 95%. Nu telt alleen de tijd
in het blok als "wat er nog kan" (`op_blok` in `_zelf_toegestaan`), niet de
grens van de accustand: nul keer. Het restje van een kwartier dat bijna om is
mag wel, anders stopt een beurt elk kwartier te vroeg (proef 37). Proef 38 in
test_batterij.py doet de 264 plannen van die avond na; op v0.102.3 valt hij om
op 94 en 95%.
Wat het elders deed, gemeten over de negen batterijscenario's met zelf nul of
handelen: alleen `batterij-kwartier-zelf` verandert. De nachtbeurt begint om
03:45 op 1,6 à 2 kW in plaats van om 04:15 op 3,5 kW en haalt 10,1 in plaats van
9,5 kWh; de dag kost € 2,48 tegen € 2,35 en hij eindigt op 13 in plaats van 10%
(0,44 kWh meer over). 9 wissels van de modus, net als eerst; de opdrachten
(100 tegen 73) zijn de vermogensstappen van het rustige laden.

**Wat er overblijft:** slaat het plan één kwartier over (13:45 in dat scenario,
€ 0,257 tussen € 0,230 en € 0,236), dan geeft hij hem na `ZELF_WACHT` terug en
een kwartier later weer over. Dat is het plan zelf, en twee minuten is de keuze
van de eigenaar.

## Bijkopen loont onder, op de kaart en in de nachtzin

v0.102.3. De eigenaar op 30-09-2026 om 19:45, met "Een kWh erin € 0,301, is
straks waard", 8,1 kWh tekort voor de nacht en "Van het net: niets": "hij komt
te kort, is het niet goedkoper om iets bij te kopen?" Die € 0,301 was `eraf`:
wat een kWh **in** de batterij waard is. Naast de prijslijst hoort die min het
verlies bij het laden, maal √0,736: € 0,259 (`Besluit.inkoop_tot`, `erbij`
maal `eta`, dezelfde grens als waar hij zon opslaat). Het vak in de pop-up
heet nu "Bijkopen loont, onder € 0,259, nu € 0,446" (`buy_below` in de stand,
`batterijVooruit` in battery.js). Bij een volle batterij staat het er niet.

En de nachtzin eindigde bij een tekort altijd met "hij laadt bij als de stroom
goedkoop genoeg is". Nu zegt hij wat het plan tot morgenvroeg van het net haalt
("hij laadt er 3,1 kWh van op de goedkoopste momenten van het net bij, de rest
komt rechtstreeks van het net"), of waarom niet: "dat komt van het net, want
bijladen kost via de batterij minstens € 0,425 per kWh (€ 0,313 om 00:15, plus
het verlies)", de goedkoopste prijs tot morgenvroeg gedeeld door het rendement
(`_bijladen_zin`). Reiken de prijzen niet tot morgenvroeg, dan staat er "in de
bekende uren" bij. Eén zin, want de kaart toont alleen de laatste
(`nachtConclusie`).

## Geen handelen zonder terugleverprijs (v0.106.2)

In de eerste woning op 03-10-2026 stond de batterij van 09:00 tot 12:01 drie keer op
"handelen. Terugleveren brengt nu € 0,000 op". De marktsensor is daar de all-in sensor,
dus wat teruglevering oplevert is onbekend (`_prices` in coach.py geeft dan `feed_in`
None), en `_kosten` telt het als nul. De dag had meer zon dan er in de batterij paste
("van die zon past 6,7 kWh niet meer in de accu"), dus voor de som was zon nu opslaan
even veel waard als straks. Stilstaan mag niet als de batterij zelf nul doet
(`_zelf_toegestaan`), en bij gelijke kosten wint in `_beste_stap` het kleinste gebaar:
één stap naar het net (0,33 kWh) was kleiner dan de ochtendzon opslaan.

Gemeten: 4,57 kWh zon naar het net (P1 export 09:00 tot 12:00), de batterij bleef op
21% en gaf er 0,48 kWh aan het net bij. Om 12:16 kwam de auto en die gaat voor, dus die
zon kwam er die dag niet meer in. Om 13:22 nog eens: de kabel was een minuut uit de
auto, en meteen leverde de batterij 200 W aan het net terwijl er 3,8 kW zon heen ging.

Nu mag de batterij alleen aan het net leveren in een blok met een bekende
terugleverprijs (`_mag_handelen`, in `_mogelijk` en `_zelf_toegestaan`). Zonder valt hij
terug op nul op de meter en slaat hij de zon op. Met een bekende terugleverprijs
verandert er niets: met € 0,05 koos dezelfde som de ochtendzon al op te slaan, en een
avond met een prijs die hoger is dan de nacht wordt nog gewoon verhandeld. Proef 40 in
test_batterij.py (valt om met v0.106.1). Een echte terugleverprijs krijgt de coach met
een marktsensor die niet de all-in sensor is; het paneel zegt dat bij de prijsbron.

## Handelen zonder terugleverprijs: het scherm zegt het (v0.128.2)

De bewoner van de eerste woning op 18-10-2026, met de batterij op 95%, "7,1 kWh over" tot
morgenvroeg en een avond van 17:45 tot 20:15 boven de 45 cent: "Het enige waar ik op dit
moment nog niet echt tevreden over ben is het handelen (of eigenlijk het ontbreken ervan)."
Handelen stond aan, maar in beide prijsvelden stond dezelfde all-in sensor en salderen stond
uit. Dus was `feed_in` None in alle 50 blokken, liet `_mag_handelen` nooit iets naar het net
gaan (v0.106.2), en zei de kaart alleen "Hij houdt de meter op nul". Dat het marktveld niet
telde stond in de kleine letters erboven, en verder nergens.

Nu zegt het scherm het op drie plekken, elk voor wie daar kijkt:

- **De kaart van de batterij**, als tip naast de reden (`tip` in de toestand, zoals de tips
  van de laadpaal): "Handelen staat aan, maar kan nu niet: de coach kent je terugleverprijs
  niet. Daarvoor is bij Contract een marktprijssensor nodig, of salderen." Uit de prijzen
  zelf (`handelen_kan_niet` in batterij.py): handelen aan en geen enkel komend blok met een
  terugleverprijs. Zonder prijzen staat er al een andere reden, en een vast contract heeft
  altijd een vergoeding. Niet naar de telefoon: het is een instelling, geen gebeurtenis.
- **Het vinkje Handelen in Instellen**: zonder terugleverprijs kan het niet aan, wel uit, en
  eronder staat waarom. Uit het contract (`terugleverBekend` in geld.js, dezelfde regels als
  `_prices` en `_tariff`): een vast contract, salderen tot 2027, of een marktprijs die niet
  de all-in sensor is.
- **Contract**, bij het marktveld: een melding zodra daar dezelfde sensor staat als bij de
  all-in prijs. Met salderen zegt die dat het tot 2027 niets uitmaakt.

Proef 43 in test_batterij.py, 165 in test_coach.py, en de proef "handelen zonder
terugleverprijs" in test_rapport.mjs.

Wat de coach vanavond met een terugleverprijs had gedaan, nagerekend met de instellingen
van de woning (rendement 74%, per richting 0,86): de batterij kwam de volgende dag om 14:00
toch vol van de zon, dus een kWh die om 19:00 (€ 0,464) naar het net ging was vervangen
door zon van 13:00 (€ 0,326). Met salderen en de verkoopvergoeding gelijk aan de opslag
scheelt dat ongeveer 2 cent per kWh; met de Zonnebonus van die leverancier erbij (10% van
de kale prijs overdag, die de coach niet kent) ongeveer niets. Handelen tegen eigen zon
levert bij salderen weinig op: een teruggeleverde kWh is dan bijna de inkoopprijs waard.

## Het plan houdt de nacht vast (v0.133.1)

De bewoner van de eerste woning op 19-10-2026, bij de vooruitblik, met de nachtstrategie aan,
een volle batterij en de prijzen tot middernacht: "Ondanks dat handelen aan staat (volle bak
vandaag!), zou ik verwachten dat ie om 19u nog zo'n 20 a 30% over heeft om de nacht door te
komen." Het plan liet hem om 17:00 tot 21:00 handelen en om 23:00 op 5% staan.

Het besluit van het moment hield zich al aan de nacht: handelen alleen zolang er morgenvroeg
nog iets over is (`balans_kwh` in `plan_batterij`, sinds 22-09-2026). De som niet. Die gaf
wat er aan het eind van de bekende prijzen nog in zat de gemiddelde prijs als waarde, en een
kWh die om 18:00 € 0,469 opbrengt is dan meer waard dan een die om middernacht blijft zitten.
Dus verkocht de som alles, en dat stond in het uurplan en in de vooruitblik. Nagebouwd met de
prijzen van die dag: in het plan 5% om 23:00, terwijl het besluit om 18:05 op 40% al nul op de
meter deed ("morgenvroeg 0,74 kWh tekort").

Nu heeft de som dezelfde grens. Per blok de inhoud waaronder hij aan het eind niet aan het
net levert (`_nacht_vloer`): de ondergrens plus wat er nodig is tot morgenvroeg 07:00
(`_nacht_nodig`, dezelfde som als `nachtverloop` maar achterstevoren, met de zon die
onderweg nog komt). Het huis voeden mag eronder; handelen niet (`vloer` in `_mogelijk`).
Zonder nachtstrategie of zonder handelen verandert er niets. Met de prijzen van die dag zegt
het plan nu: handelen van 17:00 tot 19:00 tot 41%, daarna nul op de meter, 29% om 23:00.
Proef 45 in test_batterij.py. In het virtuele huis levert `batterij-handelen` daardoor € 1,01 op
in plaats van € 1,33: de prijs van de nacht vasthouden op een avond van tachtig cent.

## De optimizer in het virtuele huis (v0.132.0)

De bewoner van de eerste woning stuurde op 18-10-2026 het plan van de optimizer van evcc
(bèta): per kwartier wat de batterij doet, met de verwachting van zon, huis en prijzen, en de
ruwe gegevens die erin gaan. De afspraak met de eigenaar: hun aanpak als vergelijking in het
virtuele huis, geen afhankelijkheid. evcc rekende daar met 90% rendement per richting (de coach
mat 74% heen en terug) en een terugleverprijs gelijk aan de inkoopprijs, dus die getallen zijn
niet over te nemen; de aanpak wel.

`bat_optimizer` in virtueel.py is zo'n optimizer, met alles vooraf bekend: dynamisch
programmeren over wat er in de batterij zit (stappen van 0,05 kWh), per kwartier één vermogen,
met hetzelfde huis, dezelfde zon, dezelfde prijzen en dezelfde grenzen als de coach had. Een
kwartier kost wat het per minuut kost, zoals `bat_kosten_met`. Hij eindigt minstens op de
accustand waar de coach eindigde. Hij kent geen reserve, geen volle beurt en geen voorrang voor
de auto. Er is geen solver geïnstalleerd en de proeven horen zonder downloads te draaien; daarom
dit en geen lineair programma.

Gemeten op 19-10-2026, 36 scenario's met een batterij (coach, optimizer, zonder batterij):

| scenario | coach | optimizer | verschil |
|---|---|---|---|
| batterij-kwartier-zelf | € 2,48 | € 1,77 | € 0,70 |
| batterij-volle-beurt | € 3,12 | € 2,73 | € 0,40 (de volle beurt, bewust) |
| batterij-dynamisch-zon-zelf | € -0,54 | € -0,93 | € 0,38 |
| batterij-kwartier-voorloper | € 2,91 | € 2,53 | € 0,38 |
| batterij-handelen | € -1,01 | € -1,30 | € 0,29 (sinds v0.133.1; met de nacht in de som, daarvoor € -1,33 tegen € -1,62) |
| planning-auto-eerst | € 10,88 | € 10,67 | € 0,20 |
| batterij-dynamisch-zon | € -1,01 | € -1,16 | € 0,15 |
| batterij-rendement-onbekend | € 1,29 | € 1,14 | € 0,15 (de coach kent het rendement niet) |

De andere 28 zitten binnen € 0,06, of de coach doet het beter, tot € 0,15 in
batterij-uurlast. Dat kan, want de coach volgt het huis per minuut en de optimizer rekent per
kwartier. `test_virtueel.py` print per scenario de drie bedragen en valt om zodra de coach
meer dan € 0,75 boven de optimizer zit (de volle beurt niet meegeteld).

**Wat er te vinden is**, en nog open staat: de drie scenario's waarin de batterij zelf nul op de
meter doet (`-zelf`) en het kwartierscenario. Daar zit de coach het verst van het optimum. Het
verschil is deels de verwachting: de coach kent de zon van morgen alleen als verwachting, de
optimizer weet hem precies.

## Opgeleverd opnieuw uitrekenen (v0.130.1)

In de eerste woning telde het kasboek van 22-09 tot 19-10-2026 teruglevering als € 0: de
terugleverprijs was onbekend (zie hierboven). Dan lijkt zon in de batterij opslaan gratis en
levert elke ontlading de volle prijs op, en stond "Opgeleverd" te hoog. Die dagen komen niet
vanzelf goed, want het kasboek telt per ronde en kijkt niet terug.

Onder de batterij in Apparaten (alleen de installateur) staat daarom "Opgeleverd opnieuw
uitrekenen": een dag kiezen, Uitrekenen, en dan pas Overnemen. `battery/recalculate`
(websocket) roept `async_herreken_batterij` in coach.py aan, eerst zonder `apply`.

- **De metingen**: per kwartier het net en de batterij uit de eigen kwartieropslag
  (`_async_kwartieren`), de accustand per uur uit de statistiek van Home Assistant
  (`_async_uurgemiddelden`).
- **De prijzen van toen**: de kale marktprijs per kwartier bij de ingebouwde Nord Pool, die
  met zijn dienst ook voorbije dagen geeft (`_async_marktprijzen`); een prijssensor heeft niet
  altijd een statistiek. Lukt dat niet, dan de statistiek van de sensoren. De all-in prijs uit
  de statistiek van de all-in sensor, en anders opgebouwd uit de marktprijs met het contract
  zoals het nu is (`prijsopbouw.inkoop`); de terugleverprijs met `prijsopbouw.terug`, met
  salderen zoals het op die dag gold. Een kwartier zonder prijs telt niet mee, en het paneel
  zegt hoeveel.
- **De som**: `herreken` in batterij.py, met `verdiend`, `Voorraad` en `zon_in_accu` zoals de
  ronde ze gebruikt, en dezelfde grenzen voor laden en ontladen. Wat er op de gekozen dag al
  in zat telt als gratis, net als bij de eerste ronde van de coach.
- **Overnemen** vervangt de dagen vanaf de gekozen dag in `earned_days`, `realized_days` en
  `solar_stored_days`, zet de totalen opnieuw en de voorraad op wat eruit kwam, en begint de
  lopende tellingen van vandaag opnieuw. Wat ervoor ligt blijft staan.

Per kwartier en niet per minuut, dus het is de beste schatting achteraf. Proef 44 in
test_batterij.py (de som) en 171 in test_coach.py (laten zien, overnemen, Nord Pool), en de
proef "Opgeleverd opnieuw uitrekenen" in test_rapport.mjs.

## De temperatuur, de melding en de ventilator (v0.108.0)

De eigenaar op 10-10-2026, met een schermafdruk van de batterijtemperatuur van zijn
Anker: "ik wil dat ik die kan invullen en dat je die toont op de batterijkaart." En
daarna, in hetzelfde gesprek: "ook wil ik een melding kunnen laten sturen wanneer de
temperatuur te hoog is en dat je zelf een doel kan instellen zoals boven x dan
melding", en "ik wil de mogelijkheid om een smart plug in te schakelen om een
ventilator aan te sturen als de batterij te heet wordt."

Drie dingen, voor elk merk (`BATTERY_FIELDS` in devices.js), en de coach stuurt de
batterij er niet anders door:

- **Twee velden bij de batterij**: Temperatuur (`temperature`) en Ventilator (`fan`),
  allebei optioneel. De kaart toont ze onder de accustand, de temperatuur met één
  cijfer achter de komma (`decimals` in het veld, `deviceDetails` in data-source.js).
  De keuzelijst zet temperatuursensoren bovenaan (`temperature` in de `MATCHERS` van
  entity-picker.js; zonder die regel werd een onbekend filter stil `all`).
- **De melding** staat in Meldingen onder "Thuisbatterij te warm" (`temp_alert` in
  const.py: `enabled` en `max_c`), naast lekkage en zware belasting. Geen
  standaardgrens: welke temperatuur te hoog is weet de fabrikant, niet de coach. Eén
  bericht als hij er `TEMP_AANHOUDEND` (twee minuten) boven blijft, zodat één
  verkeerde meting niemand wekt, als kritiek. Weer gewoon is hij `TEMP_TERUG` (een
  graad) onder de grens, en dat staat alleen in de geschiedenis. Een sensor in
  Fahrenheit rekent de coach om (`_celsius`). Na een herstart van Home Assistant
  terwijl hij nog warm is komt het bericht één keer opnieuw: wat al gemeld is staat
  in het geheugen, niet op schijf.
- **De ventilator**: een plug bij de batterij en een grens onder Wat jij wilt
  (`fan_above_c`, leeg is nooit). Boven de grens gaat hij aan, een graad eronder uit,
  ertussen blijft hij staan zoals hij staat (`_async_ventilator` in coach.py). Een
  plug die `unavailable` is laat de coach met rust. Niet bij Alleen uitlezen en
  Adviseren, want daar belooft de coach niets aan te raken; wel bij Voorstellen, want
  wie een plug en een grens invult heeft ja gezegd. Elke keer dat hij schakelt staat
  in de geschiedenis, niet op de telefoon. Wie de ventilator met de hand aanzet
  terwijl de batterij koeler is dan de grens min een graad, ziet hem de volgende
  minuut weer uitgaan: de coach bedient hem.

Hangt er een melding of een ventilator aan de temperatuur, dan bewaakt de
sensorwacht de sensor ook (`_temp_nodig`), met als slotzin "Zolang weet de coach niet
of hij te warm wordt." Dat is er voor het geval bij de eigenaar: de Anker-integratie
heeft de temperatuur (nog) niet zelf, hij zette hem er met de hand in, en na elke
update van die integratie is hij weg.

Proef 135 in test_coach.py (de melding, de ventilator, de niveaus, Fahrenheit, de
sensorwacht en een gewone ronde), en vier in test_rapport.mjs (de kaart, de
keuzelijst, het blok in Meldingen, de velden). In het virtuele huis zit geen
temperatuur, dus daar is geen scenario voor.

## Een tik voor op het plan: vasthouden tot het blok om is (v0.108.1)

In de klantwoning in de nacht van 05 op 06-10-2026 laadde de coach rustig van het net
in kwartieren van € 0,309 tot € 0,322. Elke keer dat de accustand een procent
voorliep op het plan (23:42 naar 46%, 00:25, 00:42, 01:28) wilde het plan in de rest
van het kwartier niets meer, gaf `_rustig_vermogen` 0, en viel `plan_batterij` met
zelf nul naar nul op de meter: de Anker dekte de warmtepomp uit wat hij net gekocht
had, en na `ZELF_WACHT` gaf de coach hem terug. Tussen 22:45 en 05:30 7,68 kWh erin
en 2,36 kWh eruit. Op 10-10-2026 tussen 15:46 en 16:00 tikte de stand elke minuut
tussen 83 en 84%, met vier moduswissels.

Het besluit om dit blok te laden is aan het begin van het blok genomen. Loopt de
beurt al in dit blok (`_houden_tot`, met `_loopt_al`), dan houdt hij de batterij nu
vast tot het blok om is: laden van het net op één watt (`HOUD_W`), niets eruit, zon
er nog wel in, met "Hij maakt het laden van het net af tot HH:MM en geeft tot dan
niets af." Het volgende blok besluit opnieuw. Dit was voorstel (1) van 30-09-2026;
v0.102.3 bouwde het doorladen, niet het vasthouden.

Scenario `batterij-kwartier-voorloper`, met de echte kwartierprijzen van die nacht
(`KWARTIER_05_10`): v0.108.0 12 keer de modus om en laden en ontladen in zes
kwartieren, nu 8 keer en alleen aan het eind van de nachtbeurt. De kosten tot
10:30 bleven gelijk (€ 2,89 en € 2,91, met een procent meer in de batterij): het
scheelt moduswissels, geen geld. Proef 42 in test_batterij.py.

**Open, in hetzelfde scenario gezien:** rustig verdeeld laden met een accustand in hele
procenten geeft een zaagtand. `_rustig_vermogen` rekent elke ronde wat er in de rest
van de even dure blokken nog bij moet, de stand blijft een paar minuten op hetzelfde
procent staan terwijl de batterij laadt, dus het vermogen loopt elke minuut op tot de
stand tikt en zakt dan terug: 03:00 tot 05:30 zo'n 50 opdrachten per uur, met v0.108.0
precies zo. In de eerste woning gezien als twee à drie nieuwe opdrachten per minuut
(03-10-2026). Bijtellen zoals bij de auto (`_soc_bijgeteld`) zou het rustiger maken;
niet gebouwd. Het scenario valt daarom buiten de algemene controles op opdrachten,
wissels en kosten per dag in test_virtueel.py.

## Het kasboek telt niet meer dan de batterij kan (v0.108.1)

De ontlaadsensor van de Anker gaf tussen 30-09 en 10-10-2026 2.856 keer meer dan
3.600 W, tot 7.000 W, bij een batterij van 3.500 W. Op 02-10-2026 om 15:52:30 zag de
meter op L1 5,1 kW teruglevering bij 6,0 kW zon over drie fasen; dat past bij 3,5 kW
uit de batterij, niet bij 7. In zijn eigen stand telde de coach de sensor zoals hij
was, en elke tik ging in het kasboek als stroom die het huis niet hoefde te kopen:
tot ongeveer € 2,35 van de € 19,81 "Opgeleverd" van die dagen (een bovengrens; dat
deel is niet teruggerekend). Nu begrenst het kasboek op het hoogste laad- en
ontlaadvermogen uit Apparaten (`_async_regel`).

**Niet veranderd, wel gezien:** van de negen overnames "want de zekering wordt krap"
zonder auto waren er zeven bij teruglevering op L1 (18 tot 23 A), niet bij afname.
De fasestromen van een DSMR-meter zijn hele ampères zonder teken, en `_laadruimte_w`
neemt `abs()`. Voor de zekering zelf klopt dat, maar laden verlaagt de stroom bij
teruglevering. Om dat te onderscheiden is de richting per fase nodig, en een fout
daarin haalt een beveiliging weg; voorgelegd, niet gebouwd.

## Overnemen terwijl er rondes lopen (v0.108.2)

Bij de eigenaar op 11-10-2026 om 12:08:04 ging de kabel van de bus erin. De batterij
deed zelf nul op de meter, en de regelaar (een tik van de meter, die naast de ronde
loopt) nam hem over voor de paal: om 12:08:05 de modus naar de externe stand, en dan
wachten op de stuurknop, die in de eigen stand van deze Anker weg is en pas om
12:08:08 terugkwam (`_async_overnemen_op_nul`). Pas daarna zet `_async_zelf_wissel`
de sessie op "niet zelf". Intussen kwamen er rondes, want elke wissel van de paal
geeft er een (`awaiting_authorization`, `awaiting_start`). Die vergeleken de modus
met de eigen stand, want de sessie stond nog op "zelf", zagen twee keer iets anders
(`VREEMD_RONDEN`), en om 12:08:08 kwam de kritieke melding "Iets anders stuurt
Batterij: de bedrijfsmodus staat niet meer op wat de coach zette." De coach liet de
batterij een uur los (`VREEMD_PAUZE`), in de externe stand op 0 W. In de logboeken
staat de melding van het overnemen ("de coach neemt het over, want de laadpaal gaat
laden", met de tijd 12:08:04) ná die van 12:08:08: het overnemen was nog niet klaar.

Nu telt een ronde de modus niet zolang de regelaar bezig is (`bezig` in de sessie),
en zet hij de teller dan ook niet terug. Een echte andere sturing houdt de modus
langer dan één stap van de regelaar om, en die ziet hij nog steeds. Proef 140 in
test_coach.py draait twee rondes in het wachten op de knop: met v0.108.1 de melding
en een uur los, nu niets, en een omgezette modus daarna wordt nog gezien.

## De batterijkaart en de coach: entiteiten per batterij (v0.112.0)

Voor de batterijkaart van DomotiApp Lovelace, met hetzelfde contract als de vaatwasser en de
laadpaal (contract 1, `entiteit.py`, docs/vaatwasser.md): een eigen apparaat per batterij
(model "Thuisbatterij"), vaste `translation_key`s, en de kaart leest de attributen.

| entiteit | translation_key | wat |
|---|---|---|
| sensor | `coach` | state de naam van de stand ("Nul op de meter"); de rest in de attributen |
| button | `vol_laden` | nu vol laden (`async_boost`), gaat vanzelf uit als hij vol is |
| button | `leegladen` | nu leegladen tot `leeg_tot` (`async_drain`), nooit onder de ondergrens |
| button | `terug_naar_plan` | vol en leeg eraf |
| number | `leeg_tot` | tot welk % leegladen gaat; staat in het geheugen, na een herstart weer de ondergrens |
| number | `vol_tot` | tot welk % vol laden gaat (v0.141.0); leeg is de laadgrens, nooit erboven |
| switch | `vakantiestand` | `battery.holiday` in Apparaten; de grens blijft een instelling van de installateur |

Attributen van de sensor: `contract`, `type`, `stand` (`nul_op_de_meter`, `zonneladen`,
`laden`, `ontladen`, `stil`; `accu_stand`), `zelf` (doet hij zelf nul op de meter), `soc`,
`reason`, `temperatuur` (uit de temperatuursensor van Apparaten), `plan` (per uur: `start`,
`end`, `actie` uit `nul`, `laden`, `ontladen`, `stil`, `kw` positief laden en negatief
ontladen, `price`, `soc_eind`), `opgeleverd_vandaag`, `opgeleverd_maand` (uit
`realized_days`), `opgeleverd_totaal`, `opgeleverd_sinds`, `override` (`vol`, `leeg` of
niets), `leeg_tot`, `vakantie`, `vakantie_max`, `reserve` (alleen als die aan staat),
`ondergrens` en `entiteiten`. Proef 146 in test_coach.py. Sinds v0.123.0 ook `capaciteit`,
`brand` en `alleen_lezen` (zie Growatt, onderaan).

Sinds v0.112.1 ook `accu_fabrikant` en `accu_model`, zoals `paal_fabrikant` en `paal_model` bij de
laadpaal: wat de integratie van de batterij in het apparatenregister zet, zodat de kaart
"Automatisch" de juiste foto kiest. Eerst het apparaat dat bij de coach is ingevuld, anders dat
van de accustand, de modus, het vermogen (`accu_apparaat`, `register_apparaat` in entiteit.py);
een lege tekst als er niets te vinden is. Gevraagd door de lovelace-sessie op 11-10-2026. Proef 147.

En `vakantie_max` is sindsdien altijd een getal, ook als de vakantiestand uit staat: zonder ingevulde
grens 50, waar de coach al mee rekende (`HOLIDAY_MAX_DEFAULT` in const.py, voor `_vakantie` en de
sensor allebei). In v0.112.0 gaf de sensor dan niets, en zag de kaart geen grens terwijl de coach
de batterij onder de helft hield.

Wat er in dezelfde uitgave voor de laadpaalkaart bij kwam, en de reparatie van het verslag
na een herstart, staat in docs/laadpaal.md.

## Zelf nul op de meter zonder vermogenssensor (v0.112.2)

Doet de batterij zelf nul op de meter, dan is haar vermogenssensor de enige bron voor het
kasboek (`verdiend` in `_async_regel`). Was die sensor onbekend, dan viel het kasboek om met
een TypeError, en daarmee de rest van de stap van de regelaar: ook `_zelf_niet`, dat de
batterij uit haar eigen stand haalt als de paal gaat laden, de zekering krap wordt of de
vakantiestand aan gaat. De schaduw zag het bij de eigenaar op 11-10-2026 tussen 22:34 en 22:36,
toen de integratie van de batterij onbekend was: 47 keer "de regelaar struikelde". Nu telt
het kasboek die stap niet (er valt niets te weten) en loopt de rest gewoon door. Proef 148
bouwt het na: sensor weg, paal gaat laden, en de coach neemt de batterij meteen over op 0 W.
Daarvoor bleef ze in haar eigen stand.

## Growatt: alleen uitlezen (v0.123.0)

*Sinds v0.150.0 stuurt de coach een Growatt die dat kan met een laadschema; zie "Growatt sturen
met een laadschema" hieronder. Wat hier staat geldt nog voor een Growatt die het niet kan (een MIX,
de klassieke inlog).*

De eigenaar op 15-10-2026: "nee sturen niet voor growatt alleen uitlezen", en "dat ik dus
alleen invulvelden krijg die noodzakelijk zijn voor growatt". De Growatt-integratie van Home
Assistant (`growatt_server`) haalt alles eens per vijf minuten uit de cloud, en heeft voor
een MIX alleen sensoren: laden en ontladen in kW, de accustand, en tellers per dag en voor
levenslang. Een stuurgetal in watt, waar de regelaar van de coach op draait, is er niet.

**Wat er in Apparaten staat.** Bij het merk Growatt vijf velden: Accustand, Laadvermogen,
Ontlaadvermogen, Batterij zelf: geladen en Batterij zelf: ontladen. Geen vermogenssensor
met een teken, geen stuurgetal, richting of modus, geen grenzen, temperatuur, ventilator of
kWh-meter. Onder De batterij alleen de capaciteit als getal, want een sensor daarvoor heeft
de integratie niet. Waar bij een ander merk het vinkje "De coach mag dit apparaat aansturen"
staat, staat hier dat de coach hem alleen uitleest (`readOnly` in `BATTERY_BRANDS`,
`isReadOnly` in devices.js; `canSteer` is dan onwaar). Wie van een ander merk naar Growatt
gaat, verliest het vinkje en alles wat hier geen veld heeft (`alleenUitlezen`), want de coach
zou zo'n sensor nog lezen: een vermogenssensor met een teken gaat bij `_batterij_w` voor.

**Vanzelf invullen.** Kies je de accustand van een Growatt, dan vult het paneel de andere
vier in uit hetzelfde apparaat, op hun `translation_key` in `hass.entities`
(`growattVanzelf`). Alleen de vorm `mix_*`, die een MIX en een SPH allebei hebben:
`mix_battery_charge`, `mix_battery_discharge_kw` (een SPH heeft die niet, dan
`mix_battery_discharge_w`), `mix_battery_charge_lifetime` en `mix_battery_discharge_lifetime`.
Zo staan ze in de bron van de integratie, en zo stonden ze op 15-10-2026 in een klantwoning.
De tellers voor levenslang en niet die van vandaag: een dagteller begint om middernacht
opnieuw. Een MIN (`tlx_*`) en een opslag (`storage_*`) heten anders, en een MIN kan twee
accu's hebben; daar kiest de installateur zelf. Wat er al staat blijft staan.

**De coach stuurt hem nooit**, ook niet met het vinkje aan of een stuurgetal van vroeger:
`BATTERIJ_ALLEEN_LEZEN` in const.py haalt hem uit de lijst die `_one_batterij` krijgt. Dus geen
stand, geen plan, geen kasboek. Wat hij wel doet, voor elke batterij die hij niet stuurt:
het rendement uit de eigen tellers voor de pop-up ("ongeveer 90%, gemeten in de accu",
`_async_batterij_uitlezen`, net als `rte_accu` in `_one_batterij` sinds v0.118.0). Laden en
ontladen tellen mee in de energiestroom, in het overschot (`_batterijen_w`) en in Historie;
kW of W maakt niet uit (`to_watts`). Op het overzicht staat hij niet als kaart: daar staan
alleen apparaten die de coach mag sturen.

In de klantwoning gaf de datasheet 15,3 kWh, en kwam er op 15-10-2026 ongeveer 12 kWh uit
per 100% van de accustand. De installateur vult in wat hij wil; het paneel zegt er niets over.

Proef 159 in test_coach.py (een Growatt met het vinkje aan en een stuurgetal: niets naar de
batterij, 5,4 kW ontladen is -5400 W, het rendement uit de twee tellers), en vier
proeven in test_rapport.mjs (de velden, van een ander merk naar Growatt, het vanzelf invullen,
kW en het rendement in de pop-up).

Voor de batterijkaart van DomotiApp Lovelace komen er drie attributen bij op de sensor
`coach`, zonder dat het contract verandert (alleen toegevoegd, contract 1): `capaciteit` (in
kWh, de sensor uit Apparaten en anders wat er ingetypt is, of null; `accu_capaciteit` in
entiteit.py, waarmee de kaart bij een Growatt het type kiest), `brand` (hoe de
coach hem kent, `growatt`, zoals `brand` bij de laadpaal) en `alleen_lezen` (waar bij een
Growatt altijd, en bij elke batterij die de coach niet mag sturen). Dan is er geen stand
(`stil`), geen plan en geen accustand in de attributen, want `_one_batterij` draait voor hem
niet; de kaart leest de accustand, het laden en het ontladen zelf uit `entiteiten`. Het merk
voor de foto komt zoals bij elke batterij uit het register (`accu_fabrikant`): de
Growatt-integratie zet daar "Growatt", en bij een MIX geen model. Proef 159.

**Sinds v0.123.1** zegt die sensor dan "Alleen uitlezen" in plaats van niets, en staan vol
laden, leegladen, terug naar het plan, de vakantiestand en leegladen tot op niet beschikbaar
(`AccuBediening`, `accu_alleen_lezen` in entiteit.py). De beheersessie zag ze op 15-10-2026 bij
een Growatt en vroeg: "Die doen bij een Growatt niets." Niet weggehaald, want dan blijven ze
als wees in het register staan, en bij een batterij die de coach later wel mag sturen komen
ze vanzelf terug. De accustand blijft bewust leeg op de sensor: die wordt alleen bij een
besluit of een wijziging in Apparaten opnieuw geschreven, en zou dus een oude waarde tonen.

## Handelen in twee, met een grens per richting (v0.141.0)

De eigenaar op 19-10-2026, bij de pop-up van een batterij met Handelen aan: "ik zou van
Handelen een kop maken, en vervolgens 2 opties eronder hangen: Batterij mag laden van het net
tijdens lage tarieven / Batterij mag ontladen naar het net tijdens hoge tarieven. Ik wil bijv
NIET dat ie gaat laden, maar WEL dat ie overschot in de accu dat ik niet meer nodig heb bovenop
mijn nachtverbruik, gaat verkopen." En op 21-10-2026, per richting: "laat coach de beste
strategie bepalen, óf laad uitsluitend uit het net als de energieprijs onder x is", hetzelfde
voor ontladen boven x, "in alle gevallen met de all-in energieprijs". Een bewoner wil wel van
het net laden "als de prijs bijv. <15 cent is".

In Instellen van de batterij staat nu een kop Handelen met twee vinkjes, elk met een veld voor
de grens in euro per kWh; leeg is "de coach bepaalt":

| instelling | standaard | in batterij.py |
|---|---|---|
| `grid_charge` Laden uit het net tijdens lage tarieven | aan, zoals het altijd was | `Batterij.net_laden` |
| `grid_charge_below` Alleen als de prijs onder | leeg | `Batterij.net_laden_onder` |
| `trade` Ontladen naar het net tijdens hoge tarieven | uit, zoals het altijd was | `Batterij.handelen` |
| `trade_above` Alleen als de prijs boven | leeg | `Batterij.handelen_boven` |

`_mag_netladen` zegt per blok of er iets van het net bij mag; mag het niet, dan rekent
`_mogelijk` net als in de avondpiek: alleen zon erin. Ook de negatieve prijs (`max-laden`) volgt
het. `_mag_handelen` zegt hetzelfde voor naar het net, met de grens erbij. Beide vergelijken
met `price` van het blok, de all-in inkoopprijs; ook bij ontladen, zoals gevraagd, en niet de
terugleverprijs. Er hoeft niets omgezet te worden: een batterij zonder de nieuwe velden laadt
van het net en handelt zoals voorheen.

Proef 47 in test_batterij.py, de scenario's `batterij-netladen-onder` (grens 0,16 bij prijzen
van 0,156 tot 0,41: alleen het uur van 0,156) en `batterij-netladen-uit` in het virtuele huis.

## Vol laden tot een doel, met de schuif (v0.141.0)

De eigenaar op 19-10-2026: "Nu vol laden" en "Nu leegladen" openen een pop-up met een schuif
tussen de ondergrens en het plafond (`floor` en `ceiling` in de stand), het vak "tot 50 %" naast
de knop is weg, en zolang het loopt draait er een blauwe ring om de knop (`accu-doel-sheet.js`,
`openDoel_` en `kiesDoel_` in overview.js). Vol laden kreeg daarvoor een doel:
`domotiapp_coach/coach/boost` neemt een optionele `to_percent`, de coach houdt het bij in
`_vol_tot` en bewaart het over een herstart (`boost_to`), en stopt op de laagste van het doel en
de laadgrens ("{naam} is geladen tot 80%; hij volgt het plan weer."). Voor de kaarten van
DomotiApp Lovelace: de number `vol_tot` en het attribuut `vol_tot` op de sensor; het contract
blijft 1, want er komt alleen iets bij. Proef 185 in test_coach.py.


## Met welk rendement de coach rekent (v0.145.0)

De eigenaar op 22-10-2026: "ik zou bij rendement altijd het gemeten rendement hanteren uit de aparte
kwh meter, mits die aanwezig is. Is er geen aparte meter aanwezig, dan moet je de interne RTE
hanteren", en die interne "zouden de eigen tellers moeten zijn, of het zelf geleerde mits dat
betrouwbaarder is". Aanleiding: in een klantwoning leerde de coach uit stappen van een procent 85%
rond 2 kW, terwijl de kWh-meter op de batterij over alles samen 76% telde. Bij een verkoop op 0,353
na laden op 0,296 rekende hij met 85% winst (omslag 0,348); met 76% ligt de omslag rond 0,39.

`_rendement_bron` in coach.py, in deze volgorde:

1. een kWh-meter op de batterij (`energy_in`, `energy_out`): wat die over alles samen meet
   (`rendement_uit_tellers`, na tien keer de inhoud aan doorzet), of de laatste meting (`rte` in
   `battery_state`). Geen rendement per vermogen: de meter telt ook wat de batterij stil verbruikt
   en wat er buiten 10 tot 90% gebeurt, het zelf geleerde niet;
2. zonder meter het zelf geleerde per vermogen (`rte_steps`, v0.142.0), als het genoeg stappen heeft.
   Dat gaat voor de eigen tellers, omdat het aan de wisselstroomkant meet, met het verlies in de
   omvormer erbij;
3. de eigen tellers van de batterij (`accu_in`, `accu_out`, of de laatste `rte_accu`); tot v0.145.0
   stonden die alleen in de pop-up;
4. wat de bewoner invulde (`rte_percent`); zonder dat is het onbekend en plant hij niet.

Een meting gaat dus altijd voor wat er ingevuld is; tot v0.145.0 ging een ingevuld rendement voor
de eigen tellers. De pop-up volgt dezelfde volgorde ("gemeten met de kWh-meter", "zelf geleerd",
"gemeten in de accu", "opgegeven"; `data-source.js`). Proef 154 en 190 in test_coach.py.

## De afschrijving in de minimale spread (v0.146.0)

De eigenaar op 22-10-2026: "Nu rekent coach alleen met het rendementsverlies. Maar ook afschrijving
moet meegerekend worden om de minimale prijsspread te bepalen", met een veld dat de bewoner invult en
een hulp: "wil je dat ik je help met het berekenen van je afschrijving? Bij klik, verschijnen extra
velden waar je de aanschafprijs en minimum laadcycli (door leverancier) kunt invullen." En: "Voor de
eenvoud.. aanschafprijs/minimaal aantal cycli. Zou restwaarde oid niet meenemen, die weet je toch
niet."

In Instellen van de batterij staat een vak Afschrijving: `wear_per_kwh` (euro per kWh uit de
batterij, leeg is geen), en onder het vinkje "Help me dit uit te rekenen." `wear_price` (de
aanschafprijs) en `wear_cycles` (de laadcycli volgens de leverancier). Met beide ingevuld rekent de
coach aanschafprijs / (cycli × capaciteit) en gaat dat voor het veld (`_slijtage` in coach.py; het
paneel toont het bedrag als het de capaciteit kent, `afschrijvingPerKwh` in voorkeur-velden.js). Een
cyclus is de hele inhoud er een keer uit, dus het bedrag geldt per kWh die uit de cellen komt. De
namen zijn bewust niet `purchase_price`: dat was de aankoopprijs voor een terugverdientijd, en die
blijft weg (v0.101.1).

In de som (`Batterij.slijtage`): `_blok_kosten` telt de slijtage op voor elke kWh die uit de cellen
gaat, en wat er aan het eind van de bekende uren nog in zit is waard wat het ontladen oplevert min
die slijtage. Laden en later ontladen loont dus pas als het verschil in prijs het verlies in de
batterij én de afschrijving dekt; dat geldt voor van het net laden, handelen en zon die eerst in de
batterij gaat. Het voorbeeld van de eigenaar (laden op 0,290 tot 0,296, ontladen op 0,353 tot
0,379, 85%): zonder afschrijving laadt hij 's nachts, met 4 cent per kWh niet meer; bij een ochtend
van 0,45 wel. Proef 49 in test_batterij.py, 191 in test_coach.py. Het kasboek boekt de afschrijving
(nog) niet.

## Terugverdiend op de kaart, zonder datum (v0.148.0)

De eigenaar op 22-10-2026, na de afschrijving: "ja ik wil hem toch terug hebben", over de
terugverdientijd die in v0.101.1 verdween. Gekozen: alleen voor de thuisbatterij, alleen wat er al
terug is, en per installatie een vinkje of de bewoner het ziet. De reden van 29-09-2026 blijft
staan: een datum is een belofte, en een datum die afwijkt van wat een installateur de klant
voorrekende is niet te verdedigen. Er komt dus geen datum, geen "klaar", en niets in Historie of
het rapport.

Op de kaart van de batterij staat onder Opgeleverd de regel Terugverdiend, "€ 45,00 van € 4.500",
met een balk eronder (`terugverdiendRegel` in battery.js, `aanschaf_` in views/overview.js). Het
bedrag is Opgeleverd zelf, dus wat de batterij opleverde sinds de coach haar volgt; wat ze daarvoor
verdiende weet de coach niet en schat hij niet. Het kasboek boekt de afschrijving niet (v0.146.0),
dus die gaat er niet twee keer af. Kostte de batterij tot nu toe geld, dan staat er "€ 0,00" en
blijft de balk leeg (v0.148.1, zie hieronder).

De aanschafprijs is die van de afschrijving (`wear_price`, onder "Help me dit uit te rekenen"), zodat
hij maar op één plek staat. Zonder laadcycli (`wear_cycles`) telt hij niet mee in de afschrijving
(`_slijtage` in coach.py), dus wie alleen Terugverdiend wil hoeft de coach niet anders te laten
sturen. De installateur ziet de regel altijd (`hass.user.is_admin`), de bewoner alleen met
"Terugverdiend ook aan de bewoner tonen" bij Installatie, onder Woning
(`installation.payback_resident`, standaard uit). De proef "geen datum, geen investeringen" in
test_rapport.mjs houdt investeringen, een datum en Terugverdiend in Historie en het rapport buiten
de bron.

**Geen min op de kaart (v0.148.1).** Thuis stond er na de eerste installatie "Opgeleverd € -7,46 in
25 dagen" en "Terugverdiend − € 7,46 van € 3.682": bij een vast contract met salderen levert
opslaan niets op en kost het het verlies in de batterij. De eigenaar op 22-10-2026: "min getal wil
ik niet, zet dan nul tot dat hij boven de nul is." Opgeleverd en Terugverdiend op de kaart tonen
daarom nooit minder dan € 0,00 (`nietOnderNul` in battery.js). Het kasboek houdt het echte bedrag:
een tekort moet eerst ingelopen worden voor er iets boven nul verschijnt. Opgeleverd opnieuw
uitrekenen (Apparaten) toont wel het echte bedrag, want daar kijkt de installateur na.

## Growatt sturen met een laadschema (v0.150.0)

De eigenaar op 22-10-2026, via de beheersessie: de Growatt-thuisbatterij sturen vanuit de coach,
universeel voor elke klant met een Growatt, en zelflerend. Zijn keuze van 15-10-2026 ("nee sturen
niet voor growatt alleen uitlezen") vervalt waar sturen kan. In twee stappen (zijn keuze): eerst
sturen, met de inhoud en het vermogen zelf geleerd; daarna de zon zelf leren zonder paneelgegevens
en na elke nacht nakijken of er te veel of te weinig geladen is. En bij de klantwoning eerst in de
schaduw: zonder het vinkje rekent de coach en zegt hij wat hij zou schrijven.

**Wat er kan.** De integratie `growatt_server` heeft voor een SPH op het API-token geen stuurgetal en
geen number of switch, wel acties: `write_ac_charge_times` (laadvermogen in procent, de accustand
waar hij stopt, `mains_enabled` voor laden van het net, drie vakken met een begin- en eindtijd) en
`read_ac_charge_times`, dat alleen met `return_response` antwoord geeft. Bewezen in de klantwoning
op 22-10-2026 (beheer): mains aan, 20%, vakken 23:40-23:59 en 00:00-00:30; om 23:41 had de omvormer
het, en de volgende meting laadde hij met 1.570 W. Daarbij gezien: de sensoren lopen vijf tot tien
minuten achter, een tweede schrijfactie vlak na de eerste faalt ("Error during writing ...") en lukt
een minuut later wel, het schema herhaalt zich elke dag, en het teruglezen gaf als stopgrens 100
terwijl er 25 in stond (de omvormer heeft er twee velden voor). Een MIN heeft tijdsegmenten
(`read_time_segments`, `update_time_segment`); die stuurt de coach nog niet.

**Herkennen** (`_async_growatt_soort` in coach.py). Niet uit een naam of model, want dat geeft de
integratie niet: de coach vraagt het laadschema op, op het apparaat van de accustand in het
register (`_growatt_apparaat`). Geeft de omvormer zijn vakken terug, dan is het een SPH die hij kan
sturen; anders een uur later opnieuw. Een MIX of de klassieke inlog heeft de acties niet en blijft
alleen uitlezen. In const.py staat Growatt daarom niet meer in `BATTERIJ_ALLEEN_LEZEN` maar in
`BATTERIJ_SCHEMA`; in devices.js `schema` in plaats van `readOnly`, met het vinkje.

**Het plan** is dezelfde som als bij een batterij die zelf nul op de meter doet (`zelf_nul`),
zonder handelen: een schema kan niet op een prijs naar het net ontladen. Van het plan neemt
`growatt_schema` (batterij.py) alleen de blokken van het net, en dan alleen het eerstvolgende stuk
even dure uren waar ze in vallen: de Growatt heeft één stopgrens voor alle vakken, en het schema
herhaalt zich elke dag. Sinds v0.152.0 aan het eind van dat stuk, zo laat als het kan: de eigenaar op
23-10-2026, "de laatste 2 uur van de goedkope uren de accu vol laden", en "je wilt uiteindelijk gewoon
dat je de goedkope uren en de zon zoveel mogelijk gebruikt". Het vak eindigt met het stuk en duurt
minstens `GROWATT_LAAT_MIN` (twee uur), en langer als hij anders boven `GROWATT_LAAT_DEEL` (de helft)
van zijn vermogen moet: die marge vangt een opdracht op die een keer niet aankomt, en een accu die
trager laadt dan gedacht. Past het er zo niet in, dan begint het vak waar het stuk begint. De duur is
in echte uren (`echt_verder`): in de nacht van de wintertijd begint zeven uur voor 08:00 om 02:00, niet
om 01:00. Zo laat mogelijk betekent ook dat hij over de hoeveelheid beslist met de verste
zonverwachting, een half uur voor het vak (`GROWATT_VOORAF`), en binnen het stuk kost het niets extra.
Tot v0.152.0 was het uitgesmeerd over het hele stuk. Loopt het vak dat de coach schreef al
(`loopt`), dan blijft het lopen tot het eind, met wat er nog moet over de rest: terwijl hij laadt
schuift het berekende begin anders voorbij nu, en dan stond de batterij tot dat nieuwe begin buiten een
vak en voedde hij het huis in de goedkope uren. Om dezelfde reden kijkt `_growatt_vroeg` naar het vak
dat in de Growatt staat, niet naar het nieuwe; zonder dat bleef in het virtuele huis een hogere
stopgrens liggen en stond hij om 09:00 op 76% in plaats van vol. Het vermogen is wat erin moet over wat er van het
vak over is, naar boven afgerond op een procent van wat hij kan, en de stopgrens waar het plan na het
stuk zit. Een vak over middernacht wordt er twee (23:00-23:59 en 00:00-09:00), want een
vak loopt van een kloktijd naar een latere. Een vak reikt hooguit een etmaal vooruit, behalve als nu
even goedkoop is; het begin staat op het kwartier.

**Vasthouden** (v0.155.0). De eigenaar op 23-10-2026: "kunnen we de accu net als anker ook op hold
zetten? Dus pas als het dure uur in gaat dan pas ontladen?", en over bi-horário: "Bij [de klantwoning] moet de
accu vanwege de 2 prijzen weer op nul op de meter op de dure prijs". Een Growatt heeft geen stand om
stil te staan, maar in een vak van zijn laadschema ontlaadt hij niet; met de stopgrens op de accustand
staat hij daar stil en haalt het huis van het net. Dus:

* de som mag bij een Growatt (`kan_vasthouden`, gezet in `_growatt_batterij`) stilstaan als het huis
  vraagt (`_zelf_toegestaan`), maar alleen in een blok waarna nog een duurder blok komt
  (`_duurder_later`). Zonder die regel koos de som bij gelijke kosten stilstaan ook op de dure prijs,
  omdat morgen even duur was, en hield hij in het virtuele huis de hele dure dag vast (€ 1,93 tegen
  € 1,82). Bij twee prijzen is dat precies vazio; bij een dynamisch contract kiest de som per uur, en
  kiest hij niet voor vasthouden als het goedkoper is nu te gebruiken en straks bij te laden;
* `Uur.vast` zegt welke blokken dat zijn: het huis vraagt, er zit iets in, en hij geeft niets. Stilstaan
  omdat het huis niets vraagt of omdat hij leeg is, is iets anders;
* `growatt_schema` begint het vak waar het vasthouden begint, met `houden`, de stopgrens op wat er dan
  in zit (niet de stand van nu: een vak dat om 18:00 geschreven wordt begint om 22:00) en 10% vermogen
  (`GROWATT_HOUDEN_PCT`, sinds v0.156.1; 1% nam de Growatt niet aan).
  Moet er later bij, dan wordt het op het late moment een schema om te laden in hetzelfde vak; van
  `houden` naar laden is altijd een nieuw schema (`wijkt_af`), terug niet als de oude stopgrens niet
  hoger ligt (na vol laden tot 100% staat hij al stil);
* vanaf `GROWATT_HOUDEN_KWH` (0,5 kWh) boven de vloer, want minder is een schrijfopdracht niet waard;
* `growatt_vol` zet een vasthoudschema niet uit, en na een laadschema op de stopgrens houdt de coach
  hem vast als het plan dat wil, in plaats van het schema uit te zetten;
* het besluit heet dan "vasthouden" (`STANDBY`, regel `vasthouden`);
* komt het laden in het plan vóór het vasthouden (een beetje bij, dan vast), dan eerst een schema om te
  laden; op de stopgrens houdt de coach hem daarna vast;
* een vak dat later begint mag op de klok nu niet al lopen, want een vak herhaalt zich elke dag. In het
  virtuele huis schreef hij om 05:50 het vasthouden van morgen vanaf 05:15, en hield hij hem meteen vast.

Alleen voor een Growatt: elke andere batterij die zelf nul doet rekent als voorheen (proef 53 in
test_batterij.py). In het virtuele huis (`growatt-vasthouden`, de batterij om 21:30 op 50%): in vazio
0,0 kWh uit de batterij tegen 2,3 kWh, € 1,75 tegen € 1,82. Het virtuele huis staat in een vak op de
stopgrens nu stil (`schema_vak` in virtueel.py), en niet meer op nul op de meter. In het echt nog niet
gezien: dat de SPH op de stopgrens in zijn vak echt stilstaat.

**Schrijven** (`_async_growatt`). Eén schema per goedkoop stuk:

* over het volgende stuk beslist hij pas `GROWATT_VOORAF` (30 minuten) voordat het begint
  (`_growatt_wacht`), want het plan schuift overdag mee met de zon en de prijzen;
* daarvoor alleen als de vakken of aan en uit veranderen, binnen het vak ook als er meer vermogen of
  een hogere stopgrens nodig is (`wijkt_af`, vanaf 5 procentpunt en 3%); lager schrijft hij niet,
  want dan zet het plan het schema zelf uit zodra er genoeg in zit;
* aan of uit pas als het plan dat vijf minuten wil (`GROWATT_BESTENDIG`);
* nooit twee keer binnen vijf minuten (`GROWATT_PAUZE`), en na zes minuten teruglezen (`GROWATT_TERUG`;
  `gelijk` vergelijkt aan, vermogen en vakken, niet de stopgrens). Uitgezocht op 23-10-2026 in de bron
  van `growatt_server` en `growattServer` 2.2.0: Growatt neemt per onderdeel van zijn API één vraag per
  vijf minuten aan (fout 10012, "Access Frequency Limitation of 5 Minutes/Time"); Home Assistant vraagt
  elke vijf minuten (`SCAN_INTERVAL`) vier dingen op, plus elk uur drie voor een scan.
  `read_ac_charge_times` vraagt Growatt niets, maar leest wat Home Assistant onthield, en na een
  schrijfopdracht zet Home Assistant daar zelf in wat er geschreven werd. Wat de omvormer echt heeft,
  staat er pas na de volgende ronde; tot v0.152.0 las de coach na 90 seconden dus zijn eigen opdracht
  terug. Schrijven is één aanroep (`mixSet`). Een daggrens voor een token is niet gevonden; de blokkade
  van 24 uur geldt alleen voor de oude inlog met wachtwoord;
* na drie keer niet aangenomen één melding, kritiek als het laden van het net er niet uit wil.

**De stopgrens bewaakt hij zelf** (`growatt_vol`): zit de accustand erop, dan zet hij het schema uit
en in dat stuk niet opnieuw aan. Behalve bij een stopgrens van 100%: vol stopt hij zelf, en zolang het
vak loopt staat hij stil terwijl het huis goedkoop van het net haalt. Zou de coach het schema dan
uitzetten, dan voedde de batterij het huis in de goedkope uren en laadde de coach hem daarna weer bij,
met het verlies twee keer; zo ging het in het virtuele huis zeventien keer aan en uit in een nacht.

**Het vinkje eraf** zet het laden van het net eruit, en daarna schrijft hij niets meer. Bij een herstart
van Home Assistant niet: daarna schrijft de coach meteen opnieuw, en twee opdrachten vlak na elkaar
faalt de tweede. Zonder het vinkje (de schaduw) schrijft hij niets en noteert hij op dezelfde momenten
"zou dit schrijven" met het schema erbij, alleen bij andere vakken of aan en uit.

**Zelf geleerd** (`_async_growatt_leren`, bewaard in `battery_state`; een meting gaat voor een opgave,
net als bij het rendement):

* de inhoud: per stuk alleen laden van minstens 10% wat de eigen teller "geladen" per procent opliep
  (`growatt_kwh_pct`, `growatt_inhoud`, de mediaan na drie stukken). In de klantwoning ongeveer 12 kWh
  per 100% tegen 15,3 op het typeplaatje;
* het laadvermogen bij 100%: in een vak dat de coach schreef en dat teruggelezen klopte, zonder zon,
  wat hij laadt gedeeld door het deel in het schema (`growatt_w_pct`, `growatt_max_w`, de mediaan na
  zes metingen). Tot dan wat de installateur invulde, of anders het hoogste dat de coach hem ooit zag
  laden (`growatt_in_w`): een ondergrens, dus eerder te snel dan te langzaam. Zonder dat laadt hij niet
  van het net en zegt de kaart het;
* wat hij eruit kan: ingevuld, of het hoogste dat de coach hem zag ontladen (`growatt_uit_w`), en
  zolang hij dat nog niet zag het hoogste uur uit de statistiek van Home Assistant (v0.161.0);
* zijn vloer: de accustand waarop hij stil staat terwijl het huis van het net haalt, buiten een vak
  (`growatt_vloer`). Die staat in geen entiteit; in de klantwoning 15%, terwijl het ontlaadschema 10
  zei. Sinds v0.249.0 pas na een half uur op dezelfde stand, en dan ook omhoog (zie hieronder).

Het kasboek ("Opgeleverd") boekt hij eens per ronde met de sensor van de batterij (`_kasboek`, sinds
v0.150.0 uit de regelaar gehaald). Vol laden, leegladen en de vakantiestand op de kaart blijven bij een
Growatt niet beschikbaar; `alleen_lezen` op de sensor voor DomotiApp Lovelace is waar tot de coach er
een schema in schrijft.

**In het virtuele huis** (`growatt-bihorario`, `growatt-zon`, `growatt-schaduw`; een Growatt met een
schema, sensoren eens per vijf minuten, en een tweede schrijfactie binnen een minuut die faalt): op een
donkere dag met bi-horário sinds v0.152.0 drie schrijfacties in 29 uur, laden vanaf 02:30 tot 09:00 (de
coach rekent de eerste nacht met het laadvermogen dat hij op zon zag, een ondergrens, dus de echte
Growatt laadt sneller), om 09:00 op 97%, in vazio 0,08 kWh uit de batterij, en € 2,91 tegen € 4,13
zonder batterij (v0.151.0: uitgesmeerd over vazio, € 2,98). Op een bewolkte dag vult de
zon hem en laadt hij de eerste nacht niet van het net. Proef 50 in test_batterij.py, 192 in
test_coach.py.

**Nog niet:** een MIN (blijft alleen uitlezen tot iemand er een gezien heeft). Vol laden en leegladen
vanaf de kaart komen er bij een Growatt bewust niet (v0.156.0, zie onder). Ontladen stuurt de coach bewust niet: de eigenaar op 23-10-2026, "ontladen gaat zoals
de omvormer het nu zelf doet"; in de uurdata van de klantwoning kostte 's nachts vasthouden precies
hetzelfde, want daar is de accu aan het begin van vazio al leeg. In het echt nog niet
beproefd: of de omvormer zelf op de stopgrens stopt, en of hij met mains uit toch van het net bijlaadt
bij zijn vloer (in de klantwoning stond `acChargeEnergyToday` vóór de test al op 2 kWh).

**Geen noodstroom, balanceren of vakantiestand, en de auto helpen (v0.186.0).** De eigenaar op 30-10-2026:
"growatt moet geen noodstroom hebben. geen balanceren geen vakantiestand accu helpen ook niet. Dus de accu
mag gewoon standaard de auto helpen bij growat. Verander dus niks aan de anker bijvoorbeeld snap je?" Bij
een batterij met een laadschema (`BATTERIJ_SCHEMA`) gaat het zo:

- Instellen laat Noodstroom, Balanceren, Vakantiestand en De auto weg (`accuKeuzes` in toepassing.js).
- De coach negeert ze ook als er nog iets van in de opslag staat (`_batterij_van`, `_vakantie`). Er is dan
  geen reserve, geen `vol_voor` en geen vakantiegrens.
- De sensor voor DomotiApp Lovelace meldt `vakantie` onwaar en geen `reserve`.
- De auto helpen staat standaard aan, tot de eigen ondergrens van de batterij: `auto_boven` is 0, en
  `auto_grens` neemt de hoogste van die en `bodem`, dus de vloer die de coach leerde (`growatt_vloer`).

De Growatt houdt de meter zelf op nul, dus wat de paal trekt komt uit de accu zolang die iets heeft. De
coach houdt hem daar niet meer tegen met `paal-laadt`. De nachtstrategie (Voorkeuren) blijft gelden, zoals
bij elke batterij: met die aan helpt hij alleen met wat de nacht niet nodig heeft.

Een Anker en elke batterij zonder laadschema blijven precies zoals ze waren: dezelfde blokken, en De auto
zonder grens uit. Proef 226 in test_coach.py, en "alleen wat van toepassing is" in test_rapport.mjs.

## Growatt, stap 2: de zon en het schema na elke nacht bijstellen (v0.151.0)

De eigenaar op 23-10-2026, via de beheersessie: "Sven wil alles: bouw stap 2 ook, niet wachten op de
schaduw van stap 1." De zon zonder paneelgegevens staat in `docs/laadpaal.md` (het geldt voor de paal
net zo goed). Hier het bijstellen.

**Na elke nacht nakijken** (`_async_growatt_nacht` in coach.py). Vanaf het eind van een vak dat de coach
schreef tot het begin van het volgende telt hij, elke ronde:

* in het vak: wat er van het net de batterij in ging;
* erna: zon die naar het net gaat terwijl de batterij vol is (te veel van het net geladen, want die zon
  had erin gekund), en wat het huis van het net haalt terwijl de batterij op zijn vloer staat (te weinig).

Begint het volgende vak, dan gaat `growatt_nacht` (te weinig min te veel, waarbij te veel nooit meer is
dan wat er van het net in ging) als één getal in `growatt_nachten` (14 bewaard). `growatt_bijstelling`
neemt daar de mediaan van de laatste zeven van, vanaf drie nachten en nooit meer dan de inhoud, en
`growatt_schema` laadt zoveel meer of minder dan het plan: het vermogen en de stopgrens schuiven mee,
de vakken niet. Eén nacht met een feest of een dag zonder zon bepaalt het dus niet. Proef 51 (de som) en
193 (het tellen).

## Growatt: de eerste echte nacht, en wat daaruit kwam (v0.156.0)

De klantwoning stuurde vanaf 23-10-2026 23:53 echt. Geschreven: laden van het net 06:00-08:00, 15%, tot
32%. Gemeten: tot 06:00 op de vloer (15%), van 06:00 tot 07:57 laden op ~1,2 kW tot 35% (2,4 kWh), van
08:00 tot 08:55 1,0 kWh ontladen voor het huis, vol om 13:31 en daarna teruglevering. Het schema deed
wat het moest. Vijf dingen klopten niet; alle vijf zijn in v0.156.0 opgelost.

**De nacht telde het tekort ook in de goedkope uren.** Na die eerste nacht stond er +11 kWh in
`growatt_nachten`: het huis haalde van 23:53 tot 06:00 op de vloer van het net, in vazio, en dat telde
als "te weinig". Na drie nachten had de mediaan het schema elke nacht ruim 10 kWh extra laten laden.
Nu telt het tekort alleen in een uur dat duurder is dan het goedkoopste van het komende etmaal
(`growatt_duur`), en tellen de nachten van voor v0.156.0 niet mee (`growatt_nachten`, met
`growatt_nachten_v` in `battery_state`).

**Het besluit wisselde elk kwartier.** Van 06:15 tot 07:45 twaalf besluiten: in de laatste minuut van
elk kwartier zag het plan laden, daarna weer vasthouden, terwijl de Growatt gewoon zijn schema afwerkte.
Nu komt het besluit uit het schema (`growatt_besluit` in batterij.py): in een vak om te laden "laden van
het net" met de stopgrens en het eind in de reden, in een vak om vast te houden "standby", daarbuiten
nul op de meter. Met de coach aan het stuur is dat het schema dat erin staat, in de schaduw wat hij zou
schrijven. Het plan per kwartier blijft de som erachter (`sessie["besluit"]`). Een vak tot 23:59 dat om
00:00 doorgaat telt in die laatste minuut mee. In het virtuele huis van twaalf naar drie à vijf
besluiten per nacht.

**De conclusie zei "tekort, dat komt van het net".** Bij een schema zegt de laatste zin van de nachtzin
wat het schema doet ("In de goedkope uren laadt hij 2,3 kWh van het net bij (06:00-08:00), tot 32%"),
zonder oranje, en staat "Morgenvroeg" niet in de pop-up: dat tekort telde de goedkope uren mee
(`conclusie` in `_vooruitkijk_zin`). Zonder schema blijft de gewone conclusie.

**De Growatt-API weigerde elk vasthouden.** Om 07:45 (1%, stopgrens 32, het laatste kwartier van vazio)
en om 21:31 en 21:36 (1%, stopgrens 27, 22:00-08:00): "Growatt API error: Error during writing AC charge
time periods". De schema's om te laden (15% en 22%, stopgrens boven de accustand) kwamen wel aan.
Het is het vermogen (v0.156.1): de beheersessie schreef om 22:37 hetzelfde vasthouden met 10% en de
stopgrens op de accustand (22%), en dat nam hij meteen aan, 53 seconden na een geslaagde opdracht van de
coach. Een grens van één opdracht per vijf minuten is het dus niet; van de schema's zonder 1% werd er die
dag één van de vijf geweigerd (22:31), wat een hapering van de cloud lijkt. Vasthouden gaat sindsdien op
`GROWATT_HOUDEN_PCT` (10%). De twee vangnetten blijven: van laden naar
vasthouden in hetzelfde vak schrijft de coach niet meer voor minder dan `GROWATT_HOUDEN_KWH`, of als hij
op de stopgrens al stilstaat (en sinds v0.156.1 andersom: van vasthouden naar laden in hetzelfde vak ook
pas vanaf een halve kWh; met 10% schreef hij in het virtuele huis om 08:57 nog laden op 100% voor de
laatste drie minuten, en ging de zekering eroverheen); en drie keer geweigerd vasthouden laat de coach voor dat goedkope stuk
weg (`growatt_houden_mis`, `vasthouden` in `growatt_schema`), met een regel in de geschiedenis.

**De melding "hij laadt vannacht niet van het net"** kwam om 07:55 op de telefoon, terwijl hij al
geladen had. Een geweigerd schema gaat nu alleen naar de telefoon als wat er nog in staat anders van
het net laadt dan wat de coach wilde; anders alleen in de geschiedenis. En zonder "vannacht".

**De kaart** (de eigenaar op 23-10-2026, met een schermafdruk): de stand in de taal van het paneel
(`standNaam` in plaats van `mode_name`, het Nederlands van de coach), het schema in plaats van de
blokken van het plan ("Laadt van het net 06:00-08:00, tot 32%, ongeveer 2,3 kWh" of "Houdt vast
22:00-08:00, op 24%"; `schedule.hold` is nieuw), en geen "Opdracht van de coach" (`setpoint_w` is bij
een Growatt leeg). In een lopend vak toont de kaart het schema dat in de Growatt staat, daarbuiten wat
de coach erin gaat zetten.

**Geen vol laden en leegladen.** De eigenaar op 24-10-2026: "knoppen weg want ik wil niet kunnen
handmatig laden en ontladen bij growatt". De knoppen staan er niet bij een Growatt (`isSchema` in
overview.js), en een opdracht die toch binnenkomt laat de coach meteen vallen.

Proef 54 in test_batterij.py, 196 in test_coach.py, de proef "de kaart van een Growatt" in
test_rapport.mjs, en "het besluit wisselt niet elk kwartier" in test_virtueel.py.

## Het setpoint binnen het bereik van de knop van dat moment (v0.157.0)

Een Anker Solix maakt het bereik van zijn vermogensknop kleiner als hij bijna vol is. In
een klantwoning op 25-10-2026 om 14:55, op 99%, ging de `max` van 10000 naar 1428 W; de
regelaar schreef 2376 W, Home Assistant weigerde dat met een `ServiceValidationError`, en de
regelaar struikelde. Een uur later stond er weer 10000.

`_async_batterij_zetten` leest nu vlak voor het schrijven `min` en `max` van de knop en
houdt het getal daartussen, met een richting-entiteit (zonder teken) en met een teken
(ook `setpoint_invert`). Een knop zonder `min` en `max` krijgt het getal zoals het was.
Het lage `max` wordt nergens onthouden: `max_charge_w` komt elke ronde opnieuw uit de knop
(`uit_knop` in `_batterij_van`), dus alleen de som van die ene ronde rekent met minder.
Proef 198 in test_coach.py.

## Een volle batterij die zelf nul doet blijft vol zolang de volle beurt open staat (v0.158.0)

Een batterij die zelf nul op de meter doet kan in zijn eigen stand niet stilstaan, en
daarom liet de som voor hem stilstaan nooit toe (`_zelf_toegestaan`). Op het bovenste
punt van de som bleef er dan maar één ding over als het huis stroom vroeg: ontladen. Op
de dag van de wekelijkse volle beurt moest hij daarna weer bijladen, en zo sloeg hij om.

In een klantwoning op zondag 25-10-2026: om 09:40 van het net van 5 naar 95% om 14:00, en
daarna van 14:30 tot 16:00 acht wissels tussen nul op de meter en laden van het net, elke
keer met de Anker naar zijn eigen stand en terug, en kort ontladen van 1 tot 2,8 kW. Van
95 naar 98% duurde ruim twee uur.

Nu mag een batterij met een stuurgetal (`vol_vasthouden`; de coach neemt hem over en zet
0 W) op het bovenste punt van de som stilstaan als het huis stroom vraagt, zolang de volle
beurt nog open staat (`_vol_open`: er is een `vol_voor` en die komt nog). Het besluit is
dan `vasthouden`. Is de beurt geboekt, dan voedt hij het huis weer gewoon. Een Growatt
houdt zijn eigen regel (`vol_vasthouden` staat daar uit).

Eerst stond het vol blijven open voor elk duurder blok verderop, zoals bij een Growatt.
Dat brak batterij-kwartier-zelf: bovenin staan werd elk middaguur waard, hij laadde 's
middags vol van het net en hield dat vast door de dure avond, voor de nog duurdere uren
van de volgende dag (21,2 kWh erin, € 6,62 tegen € 2,94 zonder batterij, eindigend op 95%).

Proef 55 in test_batterij.py, en het scenario batterij-volle-beurt-zelf (de prijzen van
die middag): zonder 13 richtingwissels, vijf keer de modus om en bovenin blijven hangen op
98,3%; met 3 wissels, om 17:00 op 99% en daarna het huis voeden in de dure avond.


## De nachtzin zegt waarom hij niet bijlaadt (v0.159.0)

In de klantwoning op 25-10-2026 om 21:33 (Growatt, een nacht van € 0,166 tot 08:00 en daarna
€ 0,272) stond de batterij op de vloer en eindigde de kaart met "bijladen kost via de batterij
minstens € 0,184 per kWh". De eigenaar: "waarom gaat hij niet laden en houdt hij de batterij niet
vast tot het dure uur dat om 8 uur begint?" Die € 0,184 stond naast niets, en naast € 0,272 leest
hij als een fout. Het plan had een goede reden: het tekort viel in de nacht zelf, die goedkoper was
dan dezelfde stroom via de batterij, en vanaf 09:00 laadde hij op zon tot 100% om 14:00. De som
zette een kWh erbij op € 0,150 (`buy_below`), onder de € 0,166 van de nacht.

Nu zegt `_bijladen_zin` dat zelf, met de grens van de som (`inkoop_tot`) erbij, in één zin:

- valt het tekort vanaf het goedkoopste uur alleen in uren die niet duurder zijn dan dat uur
  gedeeld door het rendement: "dat komt van het net tegen € 0,166, goedkoper dan via de batterij
  (€ 0,184 met het verlies)";
- anders, als de grens van de som onder de goedkoopste prijs ligt: "dat komt van het net tegen
  € 0,200, want een kWh erbij loont pas onder € 0,150";
- en komt hij morgen op zon aan zijn laadgrens, dan het moment erbij: "en om 14:00 is hij op zon
  vol (100%)", of na de grens ": om 14:00 is hij op zon vol (100%)";
- zegt de som dat bijladen wel loont en laadt hij toch niet (een stap van het rooster, een grens
  van de batterij), of is er geen grens, dan blijft de zin van v0.102.3.

Wat voor het goedkoopste uur valt telt niet mee: dat haalt bijladen toch niet meer in. Voor elke
batterij, ook een Growatt zonder schema voor vannacht (`growatt_besluit`), en met vaste tijdvakken of
dynamische prijzen. Proef 37 in test_batterij.py.

## De zon binnen het uur, en een ondergrens aan bijladen (v0.160.0)

In de klantwoning op 26-10-2026 (Growatt, tijdvakken: nacht € 0,166 tot 08:00, daarna € 0,272,
rendement 0,901) was de batterij om 21:28 leeg. De coach laadde 's nachts niet bij voor het dure uur
van 08:00, want hij zag daar 0,1 kWh tekort (zon 2,95, huis 3,06 kWh). Er kwam 0,8 kWh van het net;
vanaf 08:45 draaide er een apparaat, en zonder dat was het ongeveer 0,3.

**De zon binnen het uur.** Tot v0.160.0 kreeg elk kwartier een kwart van de zon van zijn uur
(`_netto_huis_kwh`). In het eerste zonuur loopt de zon op, dus het tekort aan het begin van de dag
leek kleiner dan het was, en aan het eind van de middag net zo. Nu loopt het vermogen binnen een uur
recht op of af, met de helling van het uur ervoor naar het uur erna (`zon_tussen` in planner.py); een
heel uur houdt zijn eigen opbrengst, en het vermogen komt nooit onder nul. Voor dat uur van 08:00
geeft dat 0,53, 0,67, 0,81 en 0,95 kWh per kwartier, en 0,34 kWh tekort in plaats van 0,11. De paal
rekent met dezelfde verdeling (`overschot_tussen`). Met kwartierprijzen kreeg die tot dan de hele zon
van het uur in het eerste kwartier, omdat de verwachting per uur staat en hij die op het begin van
het kwartier opzocht.

**Een ondergrens aan bijladen.** De eigenaar op 26-10-2026: bijladen van het net pas als het verwacht
meer dan € 0,05 oplevert, tegen een verwachting die net niet uitkomt. Een keuze, geen meting. Het is
een instelling van de batterij (Instellen, Handelen: "Alleen als het minstens oplevert", leeg is
€ 0,05, nul is geen grens; `grid_charge_min_gain`, `BIJLADEN_MIN_WINST` in const.py).

De som toetst het per laadbeurt en niet per kwartier (`_bijladen_loont`): vanaf het eerste blok
waarin het plan van het net laadt tot het plan de batterij weer laat leveren, de som zonder laden van
het net in die tijd naast die met. Levert dat minder op dan de grens, dan rekent hij verder alsof hij
daar niet van het net mag laden (`net_laden_vanaf`), en zegt de kaart waarom: "dat komt van het net,
want bijladen zou € 0,026 opleveren, minder dan de ondergrens van € 0,050." Een latere beurt toetst
hij als hij aan de beurt is; zo telt een beurt aan het eind van de bekende prijzen niet mee bij de
ochtend van nu. Een beurt die al loopt maakt hij af (de vorige ronde laadde hij van het net, of hij
laadt nu zonder zon over), want aan het eind levert de rest altijd weinig op: zonder dat schreef de
Growatt in `growatt-bihorario` vanaf 04:10 elk half uur een nieuw schema. Laden om terug te leveren is
ook laden van het net, dus de grens geldt daar evengoed.

In het virtuele huis: `growatt-ochtend` (de ochtend van 26-10, met de grens) laadt 's nachts niets en
schrijft twee keer een schema, voor € 0,775; `growatt-ochtend-zonder-grens` laadt 1,03 kWh bij,
schrijft vijf keer, voor € 0,748. In `batterij-kwartier-zelf` levert de nachtbeurt € 0,022 op; met de
grens slaat hij hem over en kost de dag € 2,15 in plaats van € 2,45, met 21 opdrachten in plaats van
108. Dat scenario en `batterij-kwartier-voorloper` staan op nul, want ze zijn er voor de nachtbeurt
zelf. Proef 56 in test_batterij.py.

## Een Growatt die de coach nog nooit zag ontladen (v0.161.0)

Wat een Growatt eruit kan leert de coach door te kijken (`growatt_uit_w`). Zolang hij dat niet
zag, rekende de som met 0 W eruit: de batterij kon in het plan niets leveren, dus laden van het
net leverde ook niets op, en sinds de ondergrens aan bijladen (v0.160.0) laadde hij dan nooit van
het net. Bij een nieuwe klant die 's avonds leeg begint kan dat dagen duren, want zonder bijladen
ontlaadt hij pas na een dag met genoeg zon. Gevonden bij het bouwen van v0.160.0; in de klantwoning
was het ontlaadvermogen al geleerd.

Nu kijkt de coach zolang er geen meting is eens per dag in de statistiek van Home Assistant
(`_async_hoogste_ontladen`): het hoogste uur van de sensor voor ontladen over de laatste dertig
dagen (`GROWATT_TERUGKIJK_DAGEN`), of het laagste van een sensor met een teken. Dat is wat de
batterij vóór de coach deed, dus een meting en net als `growatt_uit_w` een ondergrens. Staat het er
ook niet in, dan blijft het 0 W en zegt de kaart waarom hij niet van het net laadt, zoals bij een
onbekend laadvermogen. Proef 200 in test_coach.py.

## Handelen alleen als het onder de streep iets oplevert (v0.162.0)

De eigenaar op 26-10-2026: "Handelen moet alleen wat opleveren als alle kosten er afgehaald zijn
zoals belasting, rendement etc, dus onder aan de streep moet het geld opleveren en niet gaan
pendelen."

Wat de som al meenam: de all-in prijs met belasting en opslag voor elke kWh van het net, de
terugleverprijs na de terugleverkosten (en zonder prijs geen handelen, v0.106.2), het rendement
bij het vermogen van elk blok (v0.142.0) en de afschrijving per kWh uit de cellen (v0.146.0, alleen
als die is ingevuld). Wat er ontbrak: een beurt naar het net die na dat alles een paar cent oplevert
deed hij toch, en een verwachting komt niet altijd uit.

Nu geldt de ondergrens van bijladen (`min_winst`, standaard € 0,05, v0.160.0) ook voor een beurt naar
het net (`_handelen_loont`). Op dezelfde manier: per beurt, van het eerste blok waarin het plan aan het
net levert tot de batterij weer geladen wordt, de som zonder leveren naast die met. Onder de grens
levert hij niet, en zegt de kaart "Aan het net leveren zou deze keer € 0,028 opleveren, minder dan de
ondergrens van € 0,050, dus dat doet hij niet." Een beurt die al loopt toetst hij niet opnieuw, zodat
hij niet aan en uit gaat. Het veld staat in Instellen bij Handelen, onder beide vinkjes, en is te zien
zodra een van de twee aanstaat.

Proef 57 in test_batterij.py: nacht € 0,20 en een piek van € 0,40, terugleveren € 0,13 onder de prijs,
rendement 73,6%: de beurt levert € 0,028 op en gaat niet door; met een nacht van € 0,10 wel. In het
virtuele huis `batterij-handelen-krap` (een avond van € 0,40): met de grens niets naar het net en op
42% de nacht in, zonder grens één beurt en op 29%. En `batterij-handelen` (€ 0,80) houdt één beurt.

## Een Growatt na een herstart van Home Assistant (v0.162.0)

Of een Growatt een laadschema kan krijgen vraagt de coach aan de omvormer (`_async_growatt_soort`), en
tot v0.161.0 onthield hij elk antwoord een uur, ook "geen antwoord". In een klantwoning op 26-10-2026
herstartte Home Assistant om 12:50; de coach vroeg het om 12:51:22, de accustand van de Growatt kwam
pas om 12:51:42 terug, en tot 13:51 stond de batterij buiten de coach: geen besluit, een lege kaart,
en een schema dat er stond bleef staan. De eigenaar: "zodra de batterij weer communicatie heeft moet
ie niet dat uur afwachten."

Nu onthoudt hij alleen een echt antwoord een uur (een omvormer zonder laadvakken, of een integratie
zonder de actie). Zolang de accustand er niet is vraagt hij elke ronde opnieuw (`_growatt_klaar`),
zonder de cloud te storen; gaf het lezen geen antwoord, dan na vijf minuten (`GROWATT_NOG_NIET`).
Wacht hij langer dan tien minuten (`GROWATT_WACHT_MELDEN`), dan één waarschuwing in het log. De soort
bewaart hij niet over een herstart heen: dan zou hij sturen op een integratie die er nog niet is, en
met het opnieuw vragen is hij er binnen een minuut nadat zij er is.

Proef 201 in test_coach.py, en in het virtuele huis `growatt-herstart` (een herstart om 21:00 met de
integratie drie minuten later): de batterij is om 21:05 terug en het nachtvak staat er meteen; op
v0.161.0 was hij weg tot 21:59 en kwam het vak om 22:00.

## Een Growatt die een laag laadvermogen weigert (v0.163.0)

In een klantwoning op 26-10-2026 schreef de coach om 13:51 een vak van 06:00 tot 08:00 op 8% van het
vermogen, tot 100% (1,1 kWh). De Growatt-API nam het vak, laden van het net en de stopgrens aan, maar
niet 8%: na zijn eigen ronde van vijf minuten gaf hij 100 terug. De coach waarschuwde, schreef opnieuw
8, en zo om de paar minuten. Op 24-10 weigerde dezelfde API zeven keer 1%, en nam hij 10% meteen aan
(`GROWATT_HOUDEN_PCT`).

Nu zet de coach nooit minder dan 10% in een schema (`GROWATT_MIN_PCT`). Hoeveel erin gaat bepaalt de
stopgrens, niet het vermogen: een hoger vermogen laadt dezelfde kWh, alleen eerder in het vak, en tegen
dezelfde prijs. Zegt het teruglezen dat alles er staat behalve het vermogen
(`_growatt_vermogen_geweigerd`), dan onthoudt hij dat getal (`growatt_pct_geweigerd` in
`battery_state`) en schrijft hij voortaan het volgende tiental (`_growatt_min_pct`): na 8 is dat 10,
na 10 is dat 20. Met een procent tegelijk schreef hij in het virtuele huis achttien keer voordat hij
er was.

Een "veilig schema" als het vermogen afwijkt (het voorstel op de werkbon) is er niet bij gekomen: wat
er van het net in gaat begrenst de stopgrens, die de API aanneemt, en wat de coach bovendien zelf
bewaakt (`growatt_vol`). Een te hoog vermogen kost dus geen extra kWh.

Proef 58 in test_batterij.py, 202 in test_coach.py. In het virtuele huis weigert de Growatt sindsdien
alles onder 10% (`growatt_min_pct` in `GROWATT_SPH`), en in `growatt-weigert` alles onder 30%: de coach
schrijft 10, 20 en 30, en daarna niet meer.

## Een te hoge stopgrens, en een schema dat niet bleef staan (v0.163.1)

Twee dingen die na v0.163.0 in dezelfde klantwoning naar boven kwamen.

**De stopgrens van de middag bleef 's nachts staan.** De coach schreef op 26-10-2026 om 13:51, vlak na
een herstart, bij 84% en met zon: een vak van 06:00 tot 08:00 tot 100% voor 1,1 kWh. Het plan dacht
toen dat de accu de nacht vol in zou gaan. 's Avonds liep hij leeg tot zijn vloer van 15%, en dan laadt
dat vak van 15 tot 100%. Om 05:30 (`GROWATT_VOORAF`) wilde de coach een veel lagere grens, maar die
schreef hij niet: `wijkt_af` telde alleen een hogere stopgrens, omdat het plan elke minuut een beetje
schuift, en een lagere zou `growatt_vol` vanzelf afvangen. Op 100 doet `growatt_vol` dat bewust niet.
Het lage vermogen (8%) was daar dus de enige rem, en de correctie bij v0.163.0 ("de stopgrens begrenst
de hoeveelheid al") klopte niet. Nu is een stopgrens die `GROWATT_ZAK_SOC` (10%) of meer lager uitkomt
wel een nieuw schema, ook voor het vak begint (`alleen_vakken`). Een paar procent lager niet.

**Een bevestigd schema dat er niet stond.** Na de herstart van 15:21 schreef de coach 8%, las hij zes
minuten later 8 terug en bevestigde hij het; de Growatt zelf gaf daarna 100. Het eerste teruglezen kan
nog de buffer van Home Assistant zijn, van voor de eigen ronde van de Growatt. Nu leest de coach een
schema dat van het net laadt elk half uur opnieuw terug (`GROWATT_CONTROLE`), en wijkt het af, dan
schrijft hij het opnieuw. Geeft zo'n controle geen antwoord, dan kijkt hij na `GROWATT_TERUG` nog eens,
zonder te schrijven.

Proef 51 in test_batterij.py (100 naar 84 is een nieuw schema, 5% lager niet), 203 in test_coach.py.

## De stopgrens vanaf het plan, niet vanaf nu (v0.163.2)

Na v0.163.1 in dezelfde klantwoning, op 26-10-2026 om 16:01: een vak van 06:00 tot 08:00 voor 1,1 kWh,
met de stopgrens op 97 bij een accustand van 96. `growatt_schema` legde de stopgrens altijd minstens
een procent boven de accustand van nu, zodat `growatt_vol` het schema niet meteen uitzette. Maar om
16:00 is dat de volle batterij van de middag, en om 06:00 zit hij op zijn vloer. 's Avonds zakte de
stopgrens mee met de batterij, en schreef de coach hem pas opnieuw bij elke 10% (`GROWATT_ZAK_SOC`).

Nu begint die ondergrens bij de accustand die het plan verwacht waar het laden begint, als het vak nog
moet komen; loopt het vak al, dan bij die van nu. En `growatt_vol` telt alleen binnen een vak: daarbuiten
doet de stopgrens niets, dus een batterij die er nu nog boven zit is niet "vol".

Wat de Growatt na zijn eigen ronde als stopgrens teruggeeft (100 na een geschreven 97) telt nog steeds
niet mee: de omvormer heeft er twee velden voor (22-10-2026, `gelijk`).

Proef 59 in test_batterij.py.

## Een vermogen dat er stond is niet geweigerd (v0.165.1)

In dezelfde klantwoning, in de nacht van 26 op 27-10-2026: 48% las van 20:39 tot 23:30 elke vijf minuten
goed terug, en daarna gaf de Growatt na zijn eigen ronde telkens 100 vermogen en 100 stopgrens terug. Elke
keer telde v0.163.0 dat als geweigerd en ging hij een tiental omhoog: 50, 60, 70, 80, 90, en om 04:40 100.
Het plan wilde 11,2 kWh over 05:00-08:00 spreiden; het werd vol vermogen vanaf 05:00 (9,1 kW van het net).

Nu:

- Wat er één keer goed terugkwam onthoudt de coach (`growatt_pct_aangenomen`, het laagste), en de
  ondergrens komt daar nooit boven (`_growatt_min_pct`).
- Geweigerd (`growatt_weigert_pct`) is alleen een vermogen dat al bij het eerste teruglezen na het
  schrijven niet staat, en dat lager is dan wat hij ooit aannam. Zo blijft de 8% van 26-10-2026 geweigerd.
- Komt een vermogen dat er stond later anders terug, dan schrijft hij het één keer opnieuw, zonder
  melding. Komt het daarna weer anders terug, dan laat hij het zo: de stopgrens begrenst wat erin gaat.
- `growatt_pct_geweigerd` van v0.163.x telt niet meer en verdwijnt bij het eerstvolgende bewaren.

Wat de omvormer zelf laadt na zo'n teruggelezen 100 is nog niet gemeten. Proef 208 in test_coach.py,
scenario `growatt-terug-100` in het virtuele huis.

## Een integratie die na een storing niet opkomt (v0.166.0)

Geldt voor elke integratie achter de coach, niet alleen die van een batterij. In een klantwoning viel op
27-10-2026 de stroom uit, en startte Home Assistant eerder dan het internet. De integratie van de Growatt
(een cloud) ging naar `setup_error`, en daaruit probeert Home Assistant het niet zelf opnieuw, anders dan bij
`setup_retry`. De coach zag de batterij niet meer en kon 's nachts geen schema schrijven; de eigenaar moest de
integratie zelf herladen. De eigenaar: "Ik wil dat de coach dat doet. Elk kwartier", en "is die wel online
dan niet herladen".

Nu kijkt de coach elk kwartier (`INTEGRATIE_CONTROLE`, het eerste kwartier na de start niet) de config
entries na achter elke entiteit die in zijn instellingen staat (`_eigen_entiteiten`: apparaten, bronnen,
installatie, contract). Hij herlaadt alleen `setup_error`, en `not_loaded` als de gebruiker hem niet uitzette
(`disabled_by`); een geladen integratie, `setup_retry` en de coach zelf nooit. Elke poging staat in het log.
Lukt het na een uur nog niet (`INTEGRATIE_MELDEN`), dan één melding met de naam van de integratie; lukt het,
dan één keer "doet het weer" in de geschiedenis. Daarna gaat de gewone weg verder (v0.162.0).

Proef 209 in test_coach.py. De echte toets is de volgende storing.

## Een integratie die om opnieuw inloggen vraagt (v0.176.0)

In een klantwoning vroeg de integratie van de auto op 28-10-2026 om opnieuw inloggen, en bleef ze toch op
`loaded` staan. Daardoor zag `_async_integraties` niets, want die kijkt naar `setup_error` en `not_loaded`.
De accustand stond van 27-10 15:55 tot de volgende avond op 25%. Een vaatwasser bij dezelfde klant (Home
Connect) vroeg er al sinds mei om, met de integratie op `setup_error`. De coach herlaadde hem elk kwartier,
en dat helpt dan niet. De eigenaar: "vang dat ook af en stuur een melding zodra die daarom vraagt. Dit is
vaak ook zo bij andere integraties."

- **Waar de coach naar kijkt:** in dezelfde kwartierronde, voor elke integratie achter de eigen entiteiten,
  of er een lopende flow is met `context.source == "reauth"` en dat `entry_id` (`_inloggen_gevraagd`, uit
  `config_entries.flow.async_progress()`).
- **De melding:** dan komt er één kritieke melding: "De integratie {naam} vraagt om opnieuw in te loggen.
  Doe dat in Home Assistant bij Instellingen, Apparaten en diensten."
- **Niet herladen:** de coach herlaadt de integratie dan niet, ook niet bij `setup_error`.
- **Na het inloggen:** dan komt "doet het weer", alleen in de geschiedenis.
- **Een herstart:** `inloggen` in de sleutel `meldingen` van `GeheugenStore` onthoudt dat de melding al
  verstuurd is.

De melding komt binnen een kwartier na het eerste kwartier na de start, net als die voor een integratie die
niet opkomt. Proef 217 in test_coach.py.

## Een geladen integratie die niets meer meldt (v0.188.0)

In een klantwoning viel Home Assistant op 01-11-2026 ruim een halfuur weg, en bij het
opstarten was DNS er nog niet. De integratie van de paal bleef op `loaded` staan, maar elke sensor ervan
bleef `unavailable`, om 14:50 nog steeds. De eigenaar herlaadde hem toen met de hand, en om 14:52:37 kwam de
paal terug. De coach zag het niet, want een geladen integratie raakte hij bewust nooit aan. De eigenaar: "maak
inderdaad dat de coach alles herlaadt". Bij dezelfde storing stond de Growatt op `setup_error`, en die
herlaadde de coach om 11:59 wel.

- **Wanneer:** in dezelfde kwartierronde (`_async_stil_herladen`). Een geladen integratie waarvan **alle**
  entiteiten die de coach gebruikt `unavailable` zijn, en de laatste daarvan al een uur
  (`INTEGRATIE_STIL`, gerekend vanaf de `last_changed` van de laatste die stilviel).
- **Niet:** als er nog één entiteit iets zegt, want dan is hij online (de regel van v0.166.0). `unknown`
  telt als iets zeggen: een paal zonder auto heeft geen vermogen, en de integratie doet het gewoon.
- **Eén keer per storing:** daarna niet weer tot er een entiteit terugkomt. Dan komt er één keer "doet het
  weer" in de geschiedenis, en mag een volgende storing weer één keer.
- **Helpt het niet:** dan komt er bij de volgende controle één kritieke melding "komt niet op".
- **Een herstart:** het moment van herladen gaat naar de opslag voordat hij herlaadt (`integratie_stil` in
  de sleutel `meldingen` van `GeheugenStore`). Een herstart halverwege herlaadt dus niet nog eens.

Proef 228 in test_coach.py, ook zonder het teruglezen uit de opslag (dan herlaadt hij twee keer).

Sinds v0.240.0 nog eens als het internet terug is: zie `docs/laadpaal.md`, Herladen tijdens een internetstoring.

### Niet bij een omvormer die slaapt, en niet bij een helper (v0.190.0)

In een klantwoning gaat de omvormer elke avond bij zonsondergang van het netwerk, en komt hij 's ochtends
vanzelf terug: op 30-10, 31-10 en 01-11-2026 tussen 07:39 en 07:51. v0.188.0 herlaadde hem op 02-11 om 18:39,
een uur nadat hij stilviel. Daarna bleef hij op `setup_retry`, en ook de kWh-teller die de coach van hem leest
werd `unavailable`. Die teller is een `utility_meter`, en die herlaadde de coach om 19:54 ook. Twee keer
herladen op één avond, voor iets dat met herladen niet te verhelpen is.

- **Een omvormer die slaapt:** is alles wat de coach van een integratie gebruikt van de omvormers
  (`zon_entiteiten`: de vermogenssensoren en de kWh-tellers), en staat de zon onder `ZON_SLAAPT_ONDER`
  (10°), dan wacht hij. Dat is dezelfde regel als in de sensorwacht. Een integratie met ook iets anders erin,
  zoals een batterij, blijft zoals hij was.
- **'s Ochtends** telt het uur vanaf het moment dat de zon boven de 10° kwam (`_zon_wakker`), niet vanaf de
  avond ervoor. Anders herlaadt hij hem meteen bij 10°, terwijl een omvormer er in een klantwoning op 17 en
  18-09-2026 pas 55 tot 64 minuten na zonsopkomst was. Dat moment staat in de opslag (`zon_wakker` in
  `meldingen`). Na een herstart overdag zonder dat moment telt de start: hoogstens later herladen, nooit
  eerder. Voor de kritieke melding na een herladen die niet hielp geldt hetzelfde uur.
- **Overdag** is een stille omvormer een storing, en herlaadt hij zoals v0.188.0.
- **Een helper herlaadt hij nooit** (`integration_type` `helper` in het manifest: `utility_meter`,
  `template`, `derivative`, `integration`, `statistics`). Een helper is stil omdat zijn bron stil is, en de bron
  zelf valt al onder deze regel. Weet de coach het type niet, dan herlaadt hij zoals voorheen.
- **Een integratie van apparaten die de coach alleen uitleest** (`_alleen_uitlezen`, met hun kWh-teller erbij,
  zoals de stekker onder een airco zonder sturen) herlaadt hij nog wel, want het vermogen telt in Historie. Het staat dan als info in het log, en "komt niet
  op" is een gewone melding, geen kritieke.
- **Goed nieuws** ("meldt weer iets na het herladen", "is herladen en doet het weer", "is weer ingelogd") staat
  als info in het log en niet als waarschuwing.

Proef 231 in test_coach.py, met een herstart 's nachts en een 's ochtends, en zonder `sun.sun` en zonder
integratietype (dan herlaadt hij zoals voorheen).

### Stil sinds de opstart: bij de eerste controle (v0.195.0)

In een klantwoning viel de stroom op 03-11-2026 twee keer weg, om 12:36 en om 16:00, en beide keren startte
Home Assistant voordat de router het internet terug had. De paal kon zijn server niet vinden ("DNS server returned
general failure"), bleef op `loaded` zonder apparaat, en alles ervan was `unavailable`. De eerste keer herlaadde de
coach hem om 14:06, na het uur van v0.188.0: 75 minuten zonder paal. Om 14:06:09 was hij terug. Dat uur is er voor
een cloud die even hapert en vanzelf terugkomt; een integratie die bij de start zijn apparaat niet kon aanmaken
probeert dat niet opnieuw.

- **Stil sinds de opstart:** de laatste entiteit die stilviel deed dat binnen een kwartier rond de start van de
  coach (`INTEGRATIE_OPSTART`), ervoor of erna. Dan herlaadt hij hem bij de eerste controle, een kwartier na de
  start, in plaats van een uur na het stilvallen. Ervoor telt mee, want de coach kan na de integratie starten.
- **Eerst wel een waarde en daarna stil** (later dan dat kwartier): het uur van v0.188.0, zoals het was.
- **Een omvormer die slaapt en een helper:** zoals v0.190.0. Ook na een opstart overdag wacht een omvormer het
  uur vanaf het moment dat de coach de zon zag.
- **Een nieuwe start mag weer één keer.** Een herladen van een vorige start telt dan niet meer: na elke
  stroomstoring één keer herladen. De kritieke melding als het niet helpt blijft één keer, tot hij terugkomt.
- **Een herstart halverwege:** het kwartier telt opnieuw vanaf de nieuwe start. De start zelf staat niet in de
  opslag, want hij hoort bij deze start.
- **Na de start terug en dan even weg** (sinds v0.223.1): geen opstartstilte maar een hapering, en die krijgt het
  uur. Of er na de start iets van de integratie terugkwam, staat al in de meting van v0.217.0 (`_opstart_entries`,
  zie `docs/herstart.md`). Tot v0.223.1 telde alleen het kwartier rond de start. Thuis bij de eigenaar op 13-11-2026
  kwam de stekker van de vaatwasser na de start van 11:45 meteen terug, gaf een kwartier lang waarden, en viel om
  12:00:31 een halve minuut weg. De eerste controle herlaadde de Shelly-integratie midden in een programma, met een
  waarschuwing in het log en dus een alarm. Een stekker op wifi doet dat een paar keer per uur.

Proef 235 in test_coach.py: de start van 16:03 (herladen om 16:18 in plaats van 17:18), een tweede stroomstoring,
een herstart halverwege, een coach die na de integratie start, een paal die na de start nog iets meldde (het uur),
en een omvormer die 's nachts opstart. Proef 228 begint nu met een coach die al draaide. Sinds v0.223.1 ook met de meting erbij:
na de start terug en om 11:59:50 even weg (niet herladen, en na een uur stil om 13:00 wel), en wat na de start nooit
iets gaf (nog steeds om 16:18).

## Een batterij die de coach niet volgt (v0.167.0)

In een klantwoning laadde de batterij op 27-10-2026 van 16:00:54 tot 16:17 2,5 kW van het net, in het duurste
uur van de dag. Eerst wilde de coach terugleveren, daarna stond hij op nul op de meter in haar eigen stand. Ze
ging door tot 99%, boven haar eigen laadgrens van 95. Elke eerdere keer volgde ze binnen 5 tot 15 s. De coach
bleef 14 minuten "Nul op de meter" zeggen terwijl het huis 4,6 kW van het net nam. Waarom ze het deed is niet
zeker (een eigen kalibratie bovenin?); het is iets van de batterij, maar de coach hoort het te zien.

Nu kijkt de coach elke ronde naar het gemeten vermogen van de batterij en de meter, niet naar zijn opdracht
(`_volgt_niet`). Niet volgen is: meer dan `VOLGT_NIET_W` (500 W) laden terwijl het net meer dan 500 W levert en
de coach nul, alleen zon, ontladen, handelen of stilstaan wil; of meer dan 500 W ontladen terwijl hij laden,
alleen zon of stilstaan wil (behalve als ze de auto helpt). Na `VOLGT_NIET_NA` (3 min):

- een waarschuwing in het log met wat de coach wil en wat ze doet, en een besluit in de geschiedenis;
- de reden op de kaart zegt het ("laadt zelf van het net, en niet wat de coach wil");
- één keer opnieuw: extern gestuurd 0 W en de regelaar opnieuw; in haar eigen stand overnemen op 0 W, en
  `VOLGT_NIET_EXTERN` (30 min) niet teruggeven;
- volgt ze na `VOLGT_NIET_MELDEN` (10 min) nog niet, één melding aan de bewoner; volgt ze weer, dan "volgt de
  coach weer" in de geschiedenis.

Het kasboek telt het al als wat het was: de regelaar neemt de sensor zodra die de opdracht een tijdje
tegenspreekt (`vermogen_w`). Scenario's `batterij-volgt-niet`, `-volgt-niet-zelf` en `-volgt-even-niet` (twee
minuten: niets), en geen enkel ander scenario zegt "volgt de coach niet".

## Een nieuwe netmeter: het huisverbruik van de week blijft (v0.170.0)

In een klantwoning kwam op 27-10-2026 een meter met een teken bij, naast de twee losse meters die er al stonden.
`_async_huisverbruik` nam toen "signed zodra die reeks iets heeft", en telde het net voor elk ouder kwartier als
nul. Het huis werd zon plus batterij, en 's nachts nul: de verwachting voor 06:00 en 07:00 zakte van 2,67 en
2,31 kWh naar 0,00, een week lang (`HUIS_VENSTER`). Het volgde ook `grid_mode` niet: op split telde een ingevulde
meter met een teken toch.

- **Eén regel** (`_net_afname` in coach.py): per kwartier de meter van `grid_mode`, en zegt die niets, dan de
  andere vorm als die nog is ingevuld. Twee losse meters tellen alleen samen. Zegt geen meter iets, dan is het
  kwartier onbekend en telt het niet mee, in plaats van een net van nul. Zonder enige netmeter rekent het
  huisverbruik zoals altijd met de zon en de apparaten.
- **Dezelfde regel** in het terugrekenen van een beurt (`_async_terugrekenen`), in de beurt achteraf en in de
  tijdlijn van Historie (`netReeks` in tijdlijn.js). Die volgden `grid_mode` al, maar zonder terugval: na een
  wissel hadden de oude kwartieren geen net.
- **Nog niet**: het vermogensdeel van het rapport in Historie (`netBronnen` in views/history.js) laat per meter zijn eigen
  regels zien en valt niet terug; de dagen van voor de wissel staan daar zonder net.
- Een verkeerde avond op een nieuwe meter (in die woning +2,4 kW door een verkeerd aangesloten klem) weegt nu
  als één dag tussen de week ervoor, want de mediaan krijgt de oude kwartieren erbij.

## Growatt: de nachttelling overleeft een herstart (v0.171.0)

In de klantwoning op 27-10-2026 laadde de accu 's nachts 11,1 kWh van het net. Vanaf 07:00 stond hij op
93 tot 100%, en tot 14:49 ging er 12,9 kWh zon naar het net. De volgende ochtend hoorde die dag als "te
veel" in `growatt_nachten` te komen, maar er kwam niets. `_async_growatt_nacht` telde de dag in
`sessie["growatt_dag"]`, en dat stond alleen in het geheugen. Home Assistant herstartte die dag zes keer:
vier uitgaven en twee stroomstoringen. Na de laatste herstart, om 22:12, telde hij alleen nog de nacht, en
in vazio telt er niets. Om 06:00 stonden alle drie de getallen op nul, en de nacht werd overgeslagen.

Sindsdien staat de telling in de opslag, als `growatt_dag` bij de batterijrij:

- de drie getallen;
- of hij in het vak zat;
- hoe lang hij niet telde;
- het moment van de laatste telling, in UTC.

Hij gaat elk kwartier naar de opslag (`GROWATT_DAG_BEWAREN`), en ook bij het stoppen
(`_async_batterijen_los`, dat `_async_bij_stop` aanroept). Een herstart kost zo alleen de minuten dat de
coach weg was. Na een stroomstoring, zonder stop, kost hij hooguit het laatste kwartier.

Telde de coach op een dag samen langer dan `GROWATT_DAG_GAT` (een uur) niet, dan telt die dag niet mee.
Hij logt dan "nacht niet nagekeken". Sinds v0.174.0 rekent hij zo'n dag eerst na (zie hieronder). Een half getelde dag geeft te weinig "te veel", en dat is een getal
dat niet klopt. Hetzelfde geldt voor de eerste dag zonder iets in de opslag: wat er voor de eerste ronde
gebeurde zag hij niet. Bij elk nieuw vak begint de dag met een schone lei. Een coach die vlak voor het vak
opkomt, telt de volgende dag dus gewoon.

Proef 212 in `test_coach.py` laat een herstart halverwege zien:

| geval | in `growatt_nachten` |
|---|---|
| herstart met een stop | −4,97 (de twee minuten zonder coach niet) |
| stroomstoring zonder stop | −4,47 (het kwartier sinds de laatste opslag niet) |
| twee uur geen coach | niets |

Proef 193 telt sindsdien elke minuut van de dag, want een sprong in de tijd is nu een gat.

## Growatt: na het vak het schema eruit, en een dag narekenen (v0.174.0)

**Na het vak.** Het laadschema van een Growatt herhaalt zich elke dag. De coach haalde het er na het vak
alleen uit als de accu de stopgrens haalde (`growatt_vol`). Haalde hij die niet, dan zag `_growatt_wacht`
het voorbije vak als het volgende, ruim twintig uur weg, en liet hij het staan. In de klantwoning op
28-10-2026 eindigde het vak 06:30-08:00 op 98% bij stop 100. Het schema stond er tot 09:49 nog in, en
ging er alleen uit door een sprong naar 100/100 bij het teruglezen. Was de coach daarna weggevallen, dan
had de Growatt de volgende ochtend vol geladen van het net, op een dag met 49 kWh zon.

Sindsdien gaat het schema eruit zodra het geschreven vak voorbij is (`verlopen` in `_async_growatt`),
na `GROWATT_BESTENDIG`. Begint er binnen `GROWATT_VOORAF` een nieuw vak, dan schrijft hij dat. Hetzelfde
geldt voor vasthouden. Het volgende vak schrijft hij zoals altijd een half uur vooraf. In het virtuele
huis bleef het schema in `growatt-bihorario` van vrijdag 09:00 tot 22:30 staan. Nu gaat het er om 09:05
uit. `test_virtueel.py` kijkt het bij elk Growatt-scenario na.

**Een dag narekenen.** Een dag die de coach niet helemaal zag liet hij tot v0.174.0 weg. Dan leerde hij
juist niets van de dagen die het meest misgaan: een installatie, een stroomstoring, een Home Assistant
die uren weg was. Op 28-10-2026 kwam er een uitgave om 11:01. Die ochtend ging er 10,3 kWh van het net
in de accu, en om 11:00 ging er 4,4 kW zon naar het net bij 100%. De eerste ronde zonder opslag zette het
gat op twee uur, en de dag telde niet.

Nu rekent `_async_growatt_dag_af` zo'n dag na (`_async_growatt_narekenen`, `growatt_narekening` in
batterij.py):

- **De gegevens**: het net en de batterij uit de kwartieropslag (`archive.py`), de accustand uit de
  recorder (tien dagen, `GROWATT_NAREKENEN_MAX`).
- **De periode**: vanaf het begin van het vorige vak (`begon` in `growatt_dag`), of de laatste 24 uur.
- **Het vak**: een kwartier waarin de batterij laadt terwijl het huis van het net haalt. Buiten een vak
  doet een Growatt nul op de meter, en dan gebeurt dat niet.
- **Een nieuwe nacht** begint bij een vak waar drie uur geen vak voor lag (`GROWATT_NIEUWE_NACHT`). Twee
  gemiste dagen geven zo twee nachten, zoals per ronde.
- **Vol en leeg** gelden alleen als het het hele kwartier zo was.
- **Te weinig** telt alleen in een uur met een prijs die de coach nog kent (`growatt_duur`). Bij een
  prijssensor zonder de dag van gisteren telt het dus minder: liever te weinig bijstellen dan te veel.

Wat ontbreekt blijft ontbreken. Mist er in een nacht meer dan `GROWATT_DAG_GAT` aan kwartieren of
accustand, dan valt die nacht weg, met de reden in het log. Het log zegt bij elke nacht of hij "geteld"
of "nagerekend" is. Eén rare nacht, bijvoorbeeld door een netmeter die wisselde, halveert het vak niet:
de bijstelling is de mediaan van de laatste nachten (`growatt_bijstelling`).

Proef 215 in `test_coach.py`:

| geval | uitkomst |
|---|---|
| coach weg van 06:00 tot 10:48, twee nachten gemist | −1 en −8 in `growatt_nachten` |
| een gat van 2,5 uur in de kwartieren over het vak | niets, met de reden in het log (sinds v0.179.0 telt de dag ervoor wel: die zag hij helemaal) |
| een dag die hij helemaal zag | telling en narekening gelijk (5,0 en 1,0) |

Proef 61 in `test_batterij.py` rekent de som zelf na.

Over de installatie van v0.173.0 bij de klant (28-10-2026, om 10:48 binnen, om 11:01 herstart). Tot de
herstart stond er geen `growatt_dag` in de opslag, en dat klopt. Een installatie via HACS zet alleen de
bestanden neer. Home Assistant draait de nieuwe code pas na de herstart, en de versie die tot dan draaide
kende `growatt_dag` niet. De eerste ronde na de herstart bewaarde hem meteen (11:02:26). Proef 215 kijkt
dat na.

## Growatt: een nacht zonder netladen sluit de dag ook af (v0.179.0)

De dag van `growatt_dag` sloot alleen af als er een vak begon dat de coach schreef. In de klantwoning
laadde de coach in de nacht van 28 op 29-10-2026 terecht niet van het net (het schema stond leeg sinds
28-10 20:28). De dag van 28-10 liep daardoor door in 29-10: op 29-10 om 19:55 stond `teveel` op 13,24
(11,05 van 28-10 plus de zon van 29-10), en `growatt_nachten` nog altijd op `[0.0]`. Juist zo'n nacht
laat zien of het te weinig was: op 29-10 stond de accu van 08:00 tot 09:45 op 15 tot 17%, en haalde het
huis 2,1 kWh van het net tegen het dagtarief.

Sindsdien sluit de dag op twee momenten af, wat eerst komt:

- **Een vak begint**, zoals tot nu.
- **Een etmaal na het begin van de dag** (`GROWATT_DAG`), buiten een vak. Op de klok, dus op het moment
  van het vak van de nacht ervoor, ook op de dag van 23 of 25 uur. Een nacht zonder netladen geeft dan
  `net` 0, en dus hoogstens te weinig: meer laden. Te veel kan in zo'n nacht niet, want `growatt_nacht`
  begrenst het op wat er van het net in ging.

Het begin is niet het goedkope stuk van de prijzen, zoals de werkbon voorstelde. Met een dynamisch
contract kan het goedkoopste uur midden op de dag liggen, en dan knipt de dag de zon in tweeën. Begint
het volgende vak eerder, dan sluit dat de dag. Begint het later, dan sluit het etmaal hem, en het vak
daarna een dag van een paar minuten zonder iets erin, die niet telt.

Was de coach weg over de grens heen, dan sluit de dag op de grens, niet bij de eerste ronde daarna. Wat
er na de grens ontbrak hoort bij de nieuwe dag. Telde de coach na de grens nog bij de oude dag (een
begin dat hij net opzocht), dan geldt die tijd als niet geteld, en rekent hij de dag na bij meer dan een
uur. Een vak dat begon terwijl de coach weg was sluit nu ook op het begin van het vak: tot nu rekende hij
dan na tot de eerste ronde, en kwam het begin van het vak als een halve nacht in `growatt_nachten`.

**Narekenen vanaf het begin van de dag.** `growatt_narekening` houdt een nacht zonder vak nu ook na een
etmaal op. Met `begin` is het eerste kwartier het begin van een dag die de coach kende, en geen nacht die
hij half ziet. Ligt het begin verder terug dan de recorder (`GROWATT_NAREKENEN_MAX`), dan begint hij bij
het eerste etmaal daarna.

**Een telling zonder begin.** Een coach van voor v0.174.0 bewaarde geen begin, en in de klantwoning
stond `begon` op null. Hij rekende dan na over de laatste 24 uur, en het vak van 28-10 (06:30 tot 08:00)
viel daarbuiten. Nu zoekt de eerste ronde het laatste vak in de kwartieren op (`growatt_laatste_nacht`,
`_async_growatt_begin`), en begint de dag daar. Een eerste ronde zonder iets in de opslag zet het begin
op nu, of op het begin van het vak als er een loopt, met de tijd sinds dat begin als niet geteld. Na een
installatie zoekt hij niet in de kwartieren: die nachten stuurde de coach niet.

**Een gat in een nacht blijft een gat.** De werkbon vroeg of een nacht met een gat toch mag tellen als de
uitkomst al vaststaat. Dat staat hij niet: in een gat kan een vak zitten (meer van het net), te veel of
te weinig, en die drie trekken de uitkomst elk een andere kant op. Proef 215 laat het zien: een gat van
2,5 uur over het vak geeft een dag zonder `net` met 8 kWh te veel, en dat lijkt een goede nacht terwijl
het −8 was. In de klantwoning valt de nacht van 29-10 daardoor weg (Home Assistant was weg van 11:06 tot
14:00).

Proef 220 in `test_coach.py`, elke minuut:

| geval | in `growatt_nachten` |
|---|---|
| vak, twee nachten zonder vak, weer een vak (een uur eerder), met een herstart halverwege | −8, +2,1 en +1,2 |
| een telling zonder begin sinds 27-10, de coach terug op 29-10 om 10:00 | −8 en +2,1 meteen, +1,2 bij het vak |
| twee nachten zonder vak, een stroomstoring over de grens heen | +2,1 en +1,2, de dag daarna op dezelfde klok |

Zonder het etmaal geeft de eerste rij −4,7: één dag die doorloopt tot het vak van 30-10.

## Growatt: zon die de accu laadt is geen vak (v0.181.0)

`growatt_narekening` en `growatt_laatste_nacht` kennen het vak niet uit het schema. Een vak was tot nu elk
kwartier waarin de batterij laadde terwijl het huis van het net haalde (`_growatt_vak`), elk boven 30 W.

In de klantwoning zocht v0.179.0 op 29-10-2026 om 22:08 het laatste vak op. Hij vond het kwartier van 29-10
08:00, met 2164 W zon, 620 W laden en 316 W van het net. De accu laadde van de zon terwijl het huis in
hetzelfde kwartier even van het net haalde. Dat kan bij zonsopkomst elke ochtend. Het echte vak lag een dag
eerder, van 28-10 06:00 tot 08:00, met 6 tot 9 kW van het net en geen zon. `begon` kwam op 29-10 08:00, en de
nacht van 28-10 (−10,3) kwam niet meer in `growatt_nachten`.

Sindsdien is een kwartier alleen een vak als de batterij meer laadt dan de zon geeft. Dus `bat_w − zon_w` en
`net_w` liggen allebei boven `GROWATT_STIL_W`. De zon komt uit de kwartieropslag, opgeteld over elke
omvormer (`sources.solar` en `solar_extra`, `_async_growatt_kwartieren`). Zonder zonsensor, of zonder zon
in dat kwartier, geldt de regel van voor v0.181.0. De telling per ronde verandert niet: die kent het vak uit
het schema.

De nacht van 28-10 is bij die klant bewust niet teruggehaald. Een `begon` die gezocht is, is in de opslag
niet te onderscheiden van een echte afsluiting. Opnieuw zoeken kan dan dagen twee keer narekenen. Het kost
één nacht van de drie die de bijstelling nodig heeft (de eigenaar, 29-10-2026).

Proeven:

- test_batterij.py, proef 61: het kwartier van 08:00 is geen vak, een echt vak met al wat zon wel, en in de
  narekening telt het niet als van het net geladen (zonder de zon 0,079 kWh).
- test_coach.py, proef 222: dezelfde zoektocht als proef 220 (b). Met de zon vindt hij het vak van 27-10, en
  rekent hij −8 en +2,1 na. Zonder de zon vindt hij 29-10 08:00, zoals in de klantwoning.


## Netladen met een zon die de verwachting niet zag (v0.194.0)

In een klantwoning op 03-11-2026 (Growatt, bi-horário, teruglevering € 0, rendement 0,898) laadde de coach de
accu 's nachts van het net van 15 naar 100% (04:50-07:51, ~13 kWh op € 0,166). De verwachting zei 16,6 kWh zon;
het dak gaf er ruim twee keer zoveel, en om 10:30 ging er 2,1 kW voor niets naar het net. De eigenaar: "de accu
heeft naar mijn idee teveel geladen."

Over acht dagen gaf het dak daar 0,79 tot 2,33 keer de verwachting: op een heldere dag zat Forecast.Solar ~20% te
hoog, op een dag die hij bewolkt noemde ver te laag. De coach rekende met de verwachting alsof die zeker was. Maar een
vergissing naar de ene kant kost daar meer dan naar de andere:

- **te veel van het net** (de zon had hem gevuld): (inkoop − teruglevering) / rendement, daar € 0,185 per kWh;
- **te weinig** (de zon vulde hem niet, het huis koopt het later): later − inkoop / rendement, daar € 0,087.

**De afweging van de krantenjongen.** Van het net laden loont tot de kans dat de zon die kWh toch had gebracht
gelijk is aan te weinig / (te veel + te weinig), daar 0,32. De zon die daarbij hoort is het kwantiel 0,68 van wat het
dak gaf tegenover de verwachting: daar 1,25. De batterij rekent dan met 25% meer zon dan voorspeld, in de uren waar
hij vandaag nog niets van het dak gemeten heeft (`solar_prior` in `Forecast`, `zon_factor` in planner.py). Zodra
`_zon_gemeten` vandaag oordeelt, geldt die meting weer.

- **Meten**: per dag de verwachting tot het eerste uur met zon (daarmee laadde hij 's nachts), en wat de omvormers
  gaven (`_zon_dag_bijhouden` in coach.py). Elke ronde in het geheugen (`zon_dag`), dus een herstart midden op de dag
  kost alleen de minuten dat hij weg was. Een dag telt niet als de coach de zon niet van begin tot eind zag, of als
  er overdag meer dan `ZON_DAG_GAT_MIN` (30 minuten) ontbrak. Een dag die telt gaat als [dag, verwacht, gemeten]
  naar `zon_dagen` bij elke batterij in `battery_state` (de laatste 30), en het log zegt welke dag telde of waarom
  niet.
- **Rekenen**: `zon_vergissing` in batterij.py haalt de twee prijzen uit het komende etmaal: het goedkoopste blok,
  het gemiddelde van de duurdere blokken, en de teruglevering in de uren met zon. `zon_marge` neemt het kwantiel van
  de verhoudingen, vanaf zeven dagen (`ZON_DAGEN_MIN`), en dagen met minder dan 1 kWh verwacht tellen niet.
- **Alleen naar boven.** Komt het kwantiel onder één, dan verandert er niets: minder zon rekenen dan voorspeld zou
  meer van het net laden op een gok, en een verwachting die te hoog zit vangen de meting van vandaag (nooit boven één)
  en bij een Growatt de bijstelling per nacht al op. Bij salderen of een hoge teruglevering is te veel bijna gratis;
  het kwantiel komt dan laag uit, en er verandert ook niets. Zonder bekende terugleverprijs (Portugal op "onbekend")
  is te veel niet te zeggen, en verandert er niets.
- **Op de kaart**, zolang hij vandaag nog niets gemeten heeft: "Hij rekent met 25% meer zon dan voorspeld: de
  voorspelling zat de afgelopen 8 dagen vaak te laag."

Alleen voor de thuisbatterij. De paal, de boiler en de programma's rekenen met de verwachting zoals hij is: een auto
heeft een klaar-tijd, en daar is te weinig duurder.

Wat er niet in zit: één marge voor alle dagen, niet apart voor een dag die de voorspeller helder of bewolkt noemt.
In de klantwoning zat de verwachting op heldere dagen te hoog en op bewolkte te laag. Op een heldere dag laadt hij
toch niet van het net, dus daar doet de marge weinig; op een bewolkte dag rekent hij nog voorzichtig. Een marge per
soort dag kan erbij zodra er genoeg dagen van elk zijn. Een dynamisch contract rekent met het goedkoopste blok en het
gemiddelde van de rest, niet per uur.

Open, gevonden met deze scenario's en al zo in v0.193.0: in alle drie zakt Opgeleverd op de kaart om 10:01 van
€ 0,22 naar € 0,21, terwijl de batterij laadt. Om 10:00 houdt het zware apparaat in het huisprofiel op, en de
batterij gaat van 2,3 kW ontladen naar 1 kW laden op zon. De controle daarop staat voor deze drie uit.

Proeven: 63 in test_batterij.py (de som met de getallen van de klantwoning: € 0,1849 en € 0,0871, marge 1,251; om
04:45 3,93 kWh van het net zonder en 1,64 met), 234 in test_coach.py (een dag over een herstart: 10 kWh verwacht,
19,67 gemeten; een uur gat en een dag die na zonsopkomst begon tellen niet; de zin op de kaart). In het virtuele
huis `growatt-zon-onzeker` tegen `growatt-zon-onzeker-zonder` (bewolkt voorspeld, helder geworden): 's nachts 4,86
tegen 6,35 kWh van het net, de dag € 1,34 tegen € 1,59 (zonder batterij € 1,45); `growatt-zon-te-hoog` laadt precies
als zonder.

### De dagen van voor de coach, nagerekend (v0.196.0)

Met v0.194.0 begon de reeks op de dag van de installatie, dus een batterij rekende pas na zeven dagen met de marge.
In de klantwoning van 03-11-2026 stond alles wat nodig was er al: "vandaag nog" van Forecast.Solar in de recorder
sinds 26-10, en de omvormer al weken in de kwartieropslag. De eigenaar koos op 03-11 uit drie wegen: "1, bouw de
uitgave".

- **Wanneer:** in de ronde van de batterij (`_async_zon_dagen_terug`), zolang een batterij minder dan zeven dagen
  heeft, en dan elk uur (`ZON_TERUG_NOG_EENS`, sinds v0.196.1). `zon_terug` in `battery_state` zegt wanneer er voor
  het laatst iets bij kwam. Vandaag telt zodra de zon onder is.
- **Waarom elk uur en vandaag erbij (v0.196.1).** v0.196.0 deed het één keer en liet vandaag weg. In de klantwoning
  ging hij op 03-11-2026 om 20:02 erin, na zonsondergang: zes dagen, en 03-11 kwam er nooit meer bij, want het meten
  zelf zag die dag niet vanaf zonsopkomst. Daarmee bleef het een nacht langer onder de zeven. Een dag die het meten
  zelf niet kon tellen (na zonsopkomst begonnen) vult het narekenen zo ook aan, als de kwartieren hem wel hebben.
- **Verwacht:** "vandaag nog" (`remaining_today` bij Zonverwachting) uit de recorder, gemiddeld over de tijd van de
  eerste stand na middernacht tot zonsopkomst. Voor de zon op is dat de hele dag. De recorder bewaart zijn
  toestanden tien dagen, dus verder terug gaat het niet.
- **Het gemiddelde over de nacht, ook bij het meten zelf.** In de klantwoning las de coach van die woning de recorder na voor deze uitgave: op
  03-11 rekende de batterij om 04:45 met 16,6 kWh, en om 06:57 had Forecast.Solar het bijgesteld naar 11,2. Op 28-10
  van 31,6 naar 20,9. Met de stand vlak voor zonsopkomst lijkt de voorspelling verder ernaast te zitten dan bij het
  netladen, en wordt de marge te groot. Het meten zelf (`_zon_dag_bijhouden`, v0.194.0) nam die laatste stand ook; dat
  is nu het gemiddelde van elke ronde tot het eerste uur met zon (`verwacht_som` en `verwacht_min` in het geheugen,
  ook over een herstart).
- **Gemeten:** de kwartieren van alle omvormers samen uit de eigen kwartieropslag, met alleen de seconden die er
  gedekt zijn (`zon_dag_terug` in zon.py).
- **Gat:** overdag (de zon boven de horizon, `zonhoogte`) telt elk kwartier waarin één omvormer niets zei als 15
  minuten, en een kwartier dat niet helemaal gedekt is voor wat er ontbrak. Meer dan `ZON_DAG_GAT_MIN` en de dag
  telt niet, zoals bij het meten zelf. Een tijd dat Home Assistant zelf uit stond zit soms niet in de seconden: de
  kwartieropslag schrijft een kwartier dat half gedekt was met wat er wel was.
- **Wat de coach zelf mat wint.** Een dag die al in de reeks staat blijft zoals hij is.
- **Niet:** zonder "vandaag nog" ingevuld, of zonder omvormer. Lukt het lezen niet (de recorder is er na een start nog
  niet), dan na een kwartier opnieuw (`ZON_TERUG_OPNIEUW`).
- In de klantwoning (nagelezen op 03-11) staat "vandaag nog" in de recorder vanaf 26-10 20:20, en
  zijn de kwartieren van 27-10 tot en met 03-11 er. Zeven dagen tellen; 29-10 niet (230 minuten gat). De
  kwartieren gaven op 03-11 35,2 kWh tegen 33,2 uit de recorder met het gat doorgetrokken; op de andere dagen
  scheelde het ongeveer 0,5 kWh.

Proef 236 in test_coach.py: de som (het gemiddelde over de nacht, niet de stand van 11:00; een gat van 225
minuten, twee en vier halve kwartieren; de dag dat de wintertijd ingaat), en in de coach negen dagen waarvan zes
tellen naast een eigen dag, een recorder die er nog niet is, één keer ook over een herstart, zonder "vandaag nog",
en de zin op de kaart in dezelfde ronde; de klantwoning van 03-11 (zes dagen en `zon_terug` al gezet: om 15:00
nog niet, om 20:10 wel, en niet elk kwartier); en het meten zelf met een verwachting die om 04:00 van 16,6 naar 11,2 gaat,
over een herstart om 02:00 (13,88).


## Even weg is geen andere sturing (v0.199.0)

Bij de eigenaar op 29-10-2026 om 03:12 en opnieuw op 05-11-2026 om 03:52 viel het netwerk ruim een minuut weg. De
Anker deed zelf nul op de meter. Zijn accustand, zijn modus en zijn stuurknop werden `unavailable`, de coach besloot
standby ("De coach weet niet hoe vol de batterij is") en nam hem over, "want het plan zegt standby". Die overname
schreef de modus aan een onbereikbare select, en Home Assistant slaat zo'n dienst zonder melding over. Toen de Anker
terugkwam op zijn eigen stand, telde de coach dat na twee ronden als een andere sturing: een kritieke melding "Iets
anders stuurt Batterij" om kwart voor vier, en een uur niet gestuurd. Er stuurde niets anders.

Nu:
- **Een batterij die zelf nul doet en even helemaal weg is, houdt haar eigen stand.** Zolang de accustand weg is, of
  het besluit van de ronde nog zonder accustand is genomen (`geen-accustand`), neemt de coach haar niet over
  (`_async_regel`). Er valt dan toch niets te schrijven. Daarna beslist hij gewoon opnieuw. Blijft de accustand weg,
  dan doet de batterij wat ze zelf doet: nul op de meter.
- **"Iets anders stuurt" telt alleen als de modus van de coach aankwam.** Schreef hij zijn modus terwijl de select
  onbereikbaar was (`modus_gezien` in de sessie, gezet in `_async_batterij_modus`), dan is een andere stand daarna
  geen andere sturing. Hij schrijft de modus dan opnieuw zodra de select er weer is, met een regel in het log, hooguit
  `VREEMD_RONDEN` keer. Zet iets anders hem daarna nog steeds terug, dan telt het zoals altijd.
- Na een herstart weet de coach niet wat hij zag, en telt het zoals voorheen (proef 86, 140 en 214).

Proef 240 in test_coach.py: een Anker die zelf nul doet en een minuut helemaal weg is (geen overname, niets
geschreven, ook niet bij een tik van de meter met de accustand terug terwijl het besluit nog zonder is), een modus die
niet aankwam en opnieuw geschreven wordt zonder melding, en iets anders dat hem steeds terugzet (wel de melding). Elke
beveiliging is met een mutatie nagekeken.


## Een andere opgegeven inhoud: de coach leert opnieuw (v0.201.0)

In een klantwoning ging de Growatt op 06-11-2026 van zes naar tien modules, van 15,36 naar 25,6 kWh, en de opgave bij
de batterij ging mee naar 25,6. De coach bleef rekenen met 12,73 kWh. Een gemeten inhoud gaat voor de opgave
(`growatt_inhoud`), en de dertig stukken in `growatt_kwh_pct` waren van de oude accu: 0,12 tot 0,14 kWh per procent.
Het had weken geduurd voor nieuwe stukken de mediaan haalden, en al die tijd plande hij het netladen voor de helft van
de accu. Tijdens het werk van de installateur hingen er bovendien maar vier modules aan; de accustand sprong van 50
naar 13% en van 13 naar 99%, en er kwamen elf stukken van 0 tot 0,05 kWh per procent bij. Nog een paar van die en de
mediaan was naar 5 kWh gezakt.

Nu:
- **Een andere opgave is een andere accu.** Bij elke batterij bewaart de coach bij welke opgave hij leerde
  (`capacity_given` in de batterijrij). Wijkt de opgave meer dan `INHOUD_ANDERS` (10%) af, dan gaan eruit
  (`_async_opgave_anders`): bij een Growatt de stukken, de nachten en de telling van die dag (`telt_niet`: die dag
  gaat niet in `growatt_nachten`), en bij elke batterij de stappen van het rendement (`rte_steps`), want die rekenen
  met de inhoud. Tot er weer genoeg is, geldt de opgave. In de geschiedenis staat één regel. De vloer en het hoogste
  vermogen blijven: die horen bij de omvormer, en een grotere accu levert niet minder. Zet de installateur de vloer
  anders, dan volgt de coach dat sinds v0.249.0 vanzelf na een half uur.
- **Van voor deze versie** staat er geen opgave bij. Een Growatt met stukken leert dan één keer opnieuw, want bij welke
  accu ze horen weet de coach niet; een andere batterij houdt haar rendement en krijgt de opgave erbij.
- **Een stuk dat niet kan telt niet** (`growatt_stuk_kan`): buiten 50 tot 130% van de opgave per procent
  (`GROWATT_STUK_MARGE`; op 15-10-2026 gemeten 12 kWh tegen 15,3 op het typeplaatje, 78%). Dat geldt bij het meten en
  bij het rekenen, dus ook voor wat er al in de lijst staat.
- **Een sprong in de accustand is geen laden.** Gaat hij tussen twee rondes meer dan `GROWATT_SPRONG_PCT` (10) omhoog,
  dan begint het stuk opnieuw zonder te tellen, ook als de teller meesprong. Een Growatt meldt eens per vijf minuten;
  op 25,6 kWh is dat bij vol vermogen nog geen 3%.

Een spanning die verspringt (een accu die eraf gaat) breekt een stuk nog niet af: de coach kent bij een batterij geen
spanningssensor. Proef 242 in test_coach.py: dezelfde opgave (niets leeg, de onzin telt niet), 15,3 naar 25,6 met een
herstart ertussen (leeg, de dag telt niet, de opgave geldt, één regel), een wijziging onder de 10%, een sprong met en
zonder de teller, een stuk van 0,04 bij 25,6, en een rij van voor deze versie bij een Growatt en bij een andere batterij.
Elke beveiliging is met een mutatie nagekeken.


## Een batterij die niets levert terwijl het huis van het net haalt (v0.202.0)

In een klantwoning stopte de Growatt op 05-11-2026 om 17:06 met ontladen. De accu stond op 95%, de coach op nul, en
er stond geen laadschema in. Tot 22:00 haalde het huis gemiddeld 4,25 kW van het net, op het dure tarief. Op 06-11 om
08:20 weer, op 95%. Wat hem stopte stond niet in Home Assistant. De coach zag het niet: `_volgt_niet` (v0.167.0) keek
alleen naar laden van het net en ontladen dat niet hoorde, en draaide voor een Growatt helemaal niet.

Nu:
- **"niets"** (`_levert_niet`): de coach wil nul, ontladen of handelen, de accu zit `LEVERT_NIET_BOVEN` (15) punten
  boven zijn vloer (de hoogste van de ontlaadgrens, de geleerde vloer van een Growatt en de reserve), er laadt geen
  paal die hij niet helpt, en gemiddeld over `LEVERT_NIET_VENSTER` (een half uur, minstens tien rondes) komt er minder
  dan 100 W uit de batterij terwijl het huis meer dan 1 kW van het net haalt. Een gemiddelde en geen blik per ronde,
  want een Growatt meldt eens per vijf minuten.
- Daarna zoals bij de andere twee: bij een batterij met een regelaar één keer opnieuw (in de eigen stand overnemen),
  en tien minuten later één kritieke melding: "levert niets terwijl het huis van het net haalt. Kijk in de app van de
  batterij of hij in storing staat of een andere stand heeft." Levert hij weer, dan een regel in de geschiedenis.
- **Een Growatt** krijgt nu ook "net" (laden van het net in zijn eigen stand, zoals op 05-11 om 14:56) en "niets",
  niet "ontladen", en niet in een vak van het schema. Er valt buiten een vak niets te schrijven: de coach zegt het
  op de kaart en meldt het, zonder opnieuw te proberen. Een sensor die vijf minuten blijft hangen haalt de tien
  minuten van de melding niet.
- **Herstart:** of het al gemeld is stond al in het geheugen (`volgt_niet_gemeld`); het venster staat er nu ook
  (`batterij-venster:<id>`), met de gewone slag van vijf minuten in plaats van meteen, want het verandert elke ronde.

Wat de werkbon ook vroeg en er niet in zit: het plan met 0 W uit de accu laten rekenen zolang het duurt. Bij een
Growatt zou een ontlaadvermogen van nul hem het netladen afnemen ("weet nog niet hoeveel deze Growatt kan leveren"),
en bij een batterij met een regelaar zou het plan zelf niets meer vragen, zodat hij nooit meer zou leveren. Het plan
van de nacht rekent toch met de accustand van dat moment.

Proef 243 in test_coach.py: een Growatt op nul die niets levert met 4 kW van het net (na 39 minuten niets, dan één
kritieke melding, de kaart, niets geschreven, en terug als regel), een herstart na twintig minuten (de melding op
dezelfde tijd) en nog een (niet opnieuw), de accu bij zijn vloer, een batterij die levert, weinig van het net, een
paal die laadt, vasthouden in een vak, en een batterij met een regelaar (eerst opnieuw, dan de melding). Het
virtuele huis: `growatt-levert-niets` (melding om 19:10 na een stop om 18:30) en `growatt-levert`, en geen enkel
ander scenario krijgt hem. Elke beveiliging is met een mutatie nagekeken.

## Growatt: een laadschema van iemand anders (v0.215.0)

In een klantwoning op 06-11-2026 zette de coach om 08:05 het laadschema uit ("no charging from the grid"); om 08:10 las
hij terug dat alles uit stond. Die dag breidde de installateur de accu uit. Om 22:05 stond er een vak 01:00-07:00 met
laadvermogen 100, stopgrens 100 en laden van het net aan, terwijl de coach niets geschreven had: uit de app of van de
installateur. De coach las alleen terug na zijn eigen schrijven en zolang hij van het net laadde, dus hij zag het
niet. Het had elke nacht de accu vol van het net geladen, ook vóór een zonnige dag, en dan is er geen plek meer voor de
zon: bij 10 kWh die de zon had gevuld zo'n € 1,85 per zonnige dag.

Nu:
- **Elk uur teruglezen** (`GROWATT_VREEMD_LEZEN`), ook als het schema van de coach uit staat. Met laden van het net
  bleef hij al elk half uur nakijken (`GROWATT_CONTROLE`, v0.163.1); een ander vak dan het zijne schrijft hij dan
  opnieuw, zoals altijd.
- **Uit stond er en nu laadt hij van het net** (`_async_growatt_vreemd`): de eerste keer vervangt hij het, met één regel
  in de geschiedenis: "Er stond een ander laadschema in {naam} (01:00-07:00, tot 100%); de coach vervangt het."
- **Komt het binnen `GROWATT_VREEMD_OPNIEUW` (24 uur) terug**, dan vecht hij niet: één gewone melding ("Iemand zet
  steeds een ander laadschema in ..."), hij schrijft niets meer, en de kaart zegt dat iets anders hem stuurt
  (`foreign`). Elk uur kijkt hij of het eruit is (`_async_growatt_laat`); dan één regel in de geschiedenis en stuurt hij
  weer. Een dag later is een nieuw vak weer de eerste keer.
- **Zonder het vinkje** (de schaduw) schrijft hij niets en zegt hij één keer per schema in de geschiedenis dat er een
  laadschema in staat dat niet van hem is (`_async_growatt_kijk`), elk uur gekeken.
- **Een herstart:** wanneer hij vervangen heeft en of hij het laat staan staan in het geheugen (`growatt_vreemd`,
  `growatt_laat` in `batterij:<id>`). Wat hij schreef niet: na een herstart schrijft hij zijn eigen schema meteen, en
  dat vervangt een ander vak ook, zonder regel, want dan weet hij niet of het vak van hemzelf was.
- Een Growatt die de coach alleen uitleest (v0.123.0) heeft geen laadschema in de coach, en blijft zoals hij was.

Punt 3 van de werkbon (vasthouden onder de ontlaadgrens niet schrijven) is vervallen: de weigeringen van 06-11 kwamen
van de cloud, niet van de lage stopgrens.

Proef 257 in test_coach.py: uit en bevestigd, elk uur lezen, een vreemd vak binnen het uur vervangen met één regel, het
vak dat terugkomt (één melding, niets meer schrijven, `foreign`), een herstart terwijl hij het laat staan, het vak
eruit, een dag later weer de eerste keer, en een Growatt zonder het vinkje.

## De ochtend: een ruil met de zon die niet kwam, en vasthouden na een plan dat omsloeg (v0.219.0)

In een klantwoning op 11-11-2026 (een Anker van 2,5 kW, dynamisch met salderen, gemeten rendement 76%) laadde de
batterij van 06:04 tot 08:05 op vol vermogen van het net, tegen € 0,427, € 0,479 en € 0,547. Om 06:04 sprong de waarde
van een kWh in de accu van € 0,447 naar € 0,667 en de inkoopgrens van € 0,390 naar € 0,583: het plan laadde tot 93% en
stond van 11:00 tot 15:00 vol stil, zodat de middagzon tegen € 0,58 het net op ging. Netstroom en zon gaan door
hetzelfde laadrendement, dus dat is een ruil: teruglevering min inkoop. Die klopt alleen als de zon de accu toch
gevuld had. Hij kwam niet (0,24 van de verwachting), en ochtenden als die gaven daar vaak 0,2 tot 0,7. Om 08:04 sloeg
het plan om naar nul, en hield hij tot 09:00 vast terwijl het huis tegen € 0,547 van het net haalde.

**Een voorzichtige zon vóór er vandaag iets gemeten is.** De eigenaar op 12-11-2026, na uitleg van de regel "alleen
naar boven" (v0.194.0) tegenover dit voorstel: ja, en het kost de ruil op een dag dat de zon wel komt. Laadt de som van
het net terwijl er vandaag nog geen zon gemeten is (`_zon_gemeten`), dan rekent de coach nog eens met een voorzichtige
zon: het kwantiel `ZON_VOORZICHTIG` (0,25) van wat het dak gaf tegenover de verwachting, uit dezelfde dagen als
`zon_marge` (`zon_dagen`, in de opslag, dus ook na een herstart), alleen als dat onder `ZON_VOORZICHTIG_ONDER` (0,9)
ligt (`zon_voorzichtig` in batterij.py). Valt het laden van het net met die zon weg, dan was de ruil de reden, en dan
laadt hij niet: "Van het net laden voor de zon van straks doet hij nog niet". Laadt hij met de voorzichtige zon ook
(of meer) van het net, zoals voor een avond in het goedkope uur, dan blijft het plan zoals het was. Na de eerste
meting van vandaag geldt die meting, zoals altijd. Voor die woning is het kwantiel 0,26.

**Vasthouden alleen voor een tik.** `_houden_tot` hield een beurt tot het eind van het blok vast zodra de vorige ronde
van het net laadde (v0.108.0, een accustand die een procent voorloopt). Maar de vorige ronde is het eigen besluit, dus
een plan dat omsloeg hield zichzelf ook vast. Nu houdt hij alleen vast als het plan met een procent minder binnen twee
uur nog van het net zou laden (`_een_tik`, `HOUD_KIJK`); en dan zonder de zin dat stroom nu goedkoper is, want hij koopt
niets. Twee uur en niet alleen dit blok: met kwartierprijzen laadt het plan vaak een paar kwartieren verder, in een die
net goedkoper is (`batterij-kwartier-voorloper`, dat met alleen dit blok weer laden en ontladen in één kwartier gaf). Op
11-11-2026 laadde het plan om 08:04 pas om 22:00 weer.

**De vooruitblik volgt het besluit** voor het blok van nu (`_uren_met_besluit` in coach.py): vasthouden staat er als
van het net op niets, niet als "nul, 0,1 kW eruit".

Wat niet nagerekend is: het virtuele huis en de som op de getallen van die ochtend kwamen niet tot de ruil van 06:04
(de zonverwachting per uur van toen staat in geen log). Proef 263 in test_coach.py zet daarom de uitkomst van de som
vast en meet de bedrading na; proef 64 in test_batterij.py het vasthouden en het kwantiel. `anker-ochtend` in het
virtuele huis bewaakt dat laden voor de avond in het goedkope uur blijft.

## Een batterij die niets opneemt: één kritieke melding (v0.228.0)

In een klantwoning nam de Growatt vanaf 13-11-2026 21:58 niets meer op, en leverde hij ook niets. Een paar dingen
gebeurden tegelijk. Om 21:58 sprong de accustand in vijf minuten van 41 naar 17%, bij 2,4 kW ontladen. 's Nachts
stond er een netlaadvak tot 100%, en er ging niets in. Overdag ging er 3 tot 4 kW zon naar het net, met de accu op
15% en later op 0%. Op 15-11 om 13:15 was de accuspanning 0 V. In 44 uur kwam er geen enkele melding. `_levert_niet`
(v0.202.0) ziet alleen een batterij die niets levert, en dan alleen ruim boven de vloer.

Nu is er ook `_neemt_niet_op`, in dezelfde vorm: het gemiddelde over `LEVERT_NIET_VENSTER`, met minstens
`LEVERT_NIET_RONDEN` rondes. Het venster gaat mee over een herstart (`batterij-neemt:` in `GeheugenStore`). Het telt
in twee gevallen:

- **In een vak van het net**: bij een Growatt het vak van het geschreven laadschema (niet vasthouden), bij een
  andere batterij de stand netladen of max laden. Er gaat minder dan `NEEMT_NIET_W` (100 W) in, met de accu meer dan
  `NEEMT_NIET_MARGE` onder de stopgrens.
- **In nul of zonneladen**: er gaat gemiddeld meer dan `NEEMT_NIET_NET_W` (1 kW) naar het net en minder dan 100 W de
  accu in, met de accu onder `NEEMT_NIET_ONDER` (95%).

Het telt niet bij een volle accu, bij de afbouw bovenin, bij stand-by of vasthouden, en ook niet als er een paal laadt
die de batterij niet helpt: dan wil de coach zelf geen zon in de accu.

Dan volgt één kritieke melding: "{naam} neemt niets op. Laat hem nakijken: hij staat misschien uit of in storing."
Op de kaart staat de reden. Laadt hij weer (meer dan `NEEMT_WEER_W`), dan komt er één regel in de geschiedenis,
niet op de telefoon. Dat de melding gedaan is, gaat mee over een herstart (`_BATTERIJ_VLAGGEN`).

Niet gedaan, en waarom:

- **De accuspanning.** De coach kent geen spanningssensor van de batterij: die staat niet in de instellingen. Een
  accu op 0% die niets opneemt terwijl er zon over is of een vak loopt, valt al onder de regels hierboven.
- **Het plan zonder netlaadvak.** Het plan rekent nog steeds met een netlaadvak dat niets doet. De melding is er om
  de batterij te laten nakijken; het plan aanpassen aan een batterij die stuk is, is een eigen werkbon.
- **Een scenario in het virtuele huis.** Proef 269 bouwt het na met de ronde van een Growatt en rechtstreeks, met
  twee herstarts.

`tools/besluiten.py` kapt `overig` niet meer af op 300 tekens. Het geschreven laadschema van een Growatt stond
daarachter, en was achteraf niet na te lezen.


## Het half uur raakt ook in het echt vol (v0.235.0)

De melding van v0.228.0 kwam in de klantwoning nooit. In de nacht van 16 op 17-11-2026 stond de Growatt uit, op 0%,
en liep het netlaadvak van de coach vanaf 01:00:47. De melding hoorde om 01:30:47 te komen; om 02:10 was er nog
niets. `_levert_niet` (v0.202.0) had hetzelfde.

Het venster gooide alles weg wat ouder was dan `LEVERT_NIET_VENSTER`, en eiste daarna dat het oudste punt minstens
zo oud was. Dat kan alleen als er precies een half uur geleden een ronde was. Een ronde van Home Assistant duurt net
iets langer dan een minuut: in de klantwoning 60,0005 tot 60,046 s, nooit precies 60. Het punt van dertig rondes
terug was dus net te oud en viel eruit, en het oudste punt bleef op 29:00 staan. In de proeven duurde een ronde
altijd precies 60 s, en daar ging het goed.

Nu doen allebei het venster met `_half_uur`, zoals de regelaar het al deed in `_geduld`: één punt van vóór het half
uur blijft staan, en het oordeel komt zodra dat punt een half uur oud is. Een punt dat meer dan `LEVERT_NIET_RUIM`
(5 minuten) voorbij het half uur ligt, zoals van vóór een lange herstart, telt niet. Het half uur is echte tijd
(`_tussen`), ook over de wintertijd.

**Het virtuele huis laat zijn rondes nu uitlopen** (`UITLOOP_S`, 2 ms per stap), zoals Home Assistant. Met de oude
code gaven `growatt-levert-niets` en het nieuwe `growatt-neemt-niets` dan geen melding; met `_half_uur` komt die
een half uur na het begin. Proef 275 doet het rechtstreeks, met de rondes van de klantwoning, met rondes van
60,002 s en met af en toe een ronde vier seconden later.

**Een ronde waarin de coach zelf (bijna) niets vraagt, telt niet.** Een batterij met een regelaar kreeg in
`groep-paal-en-batterij-zonder-meter` in netladen van de coach zelf 0 W, omdat de paal de groep vol had. Na een
half uur kwam dan "neemt niets op", en een uur later nog een keer. Dat zat er sinds v0.228.0 al in, en geen proef
keek ernaar. Nu telt een ronde waarin de opdracht van de regelaar onder `NEEMT_NIET_W` ligt niet mee, en het venster
blijft staan. Een nieuwe controle in het virtuele huis zegt dat geen ander scenario die melding krijgt.

Wat de uitloop verder liet zien, in proeven die op de seconde vergeleken: een melding om 13:00:02 in plaats van
13:00:00, en een herinnering 45 minuten en 90 ms na de vraag. Die kijken nu naar de minuut, of naar de eerste ronde
erna. De melding over een stille P1 kwam om 12:04:00,6 met "5 minuten" in plaats van om 12:05 met "6 minuten": de
laatste meting was van 11:59, en de coach meldt zodra er meer dan vijf minuten om zijn. Allebei juist; de proef
rekent de duur nu na. En in `voorrang-auto-eerst` ging de batterij tussen 09:05 en 10:40 zestien keer aan en uit,
bij evenveel opdrachten (170 tegen 171). De paal schuift daar elke tien minuten een ampère bij, en met de stap een
ronde eerder zakte de wens van de regelaar naar 49 W, onder `STOP_W` (50 W). Dan staat hij stil tot er weer
`BEGIN_W` (100 W) over is. Dat is de bestaande drempel rond nul; de proef telt bij de voorrang nu alleen de
richting. Of de regelaar daar beter kan, staat open.

Andere vensters in de coach zijn nagekeken: `_meter_zeker` vraagt 8 minuten dekking van een venster van 10, en
`_geduld` in de regelaar hield al een punt van vóór het venster vast. Die hebben dit niet.

## Netladen boven de inkoopgrens: de zin zegt wat het is (v0.244.0)

In een klantwoning op 24-11-2026 om 22:08 (een batterij die zelf nul op de meter doet, 73%) zei de kaart "Stroom
kost nu € 0,400 en dat is goedkoper dan wat de batterij je straks bespaart. Hij laadt van het net op 0,5 kW, rustig
verdeeld tot 23:00", met een inkoopgrens (`inkoop_tot`) van € 0,3597 ernaast. Het plan laadde elk uur van de nacht
0,36 kWh, ook in het duurste.

**Nagerekend** met `plan_batterij` op de prijzen en de zon van die nacht:
- 0,36 kWh is precies één stap van het rooster. `_zelf_toegestaan` kent bij `zelf_nul` geen stilstaan: een nachtuur
  heeft dan alleen het huis voeden of minstens een stap laden. Het huis voeden levert € 0,33 per kWh in de cel op,
  terwijl die kWh straks € 0,415 waard is; een stap laden kost € 0,44 per kWh in de cel. Dat laatste is het kleinere
  verlies, dus is een stap laden de vorm waarin de som vasthoudt.
- `inkoop_tot` is de waarde van één kWh extra bovenop dat plan, en die loont terecht niet. Het zijn twee verschillende
  vragen; de zin "goedkoper dan" klopte alleen niet.
- Het is de ruil met de zon: zonder zon morgen, of met teruglevering op € 0,05, laadt hij 's nachts niets. Komt de zon,
  dan scheelt het netladen € 0,43 tot € 0,47; komt hij niet, dan kost het € 0,18 tot € 0,21.

**De zin** (`_netladen_zin`): ligt de prijs boven de inkoopgrens, dan "Stroom kost nu € 0,393, en wat er in de batterij
zit is straks meer waard (€ 0,415 per kWh). Hij laadt een beetje van het net in plaats van het huis nu uit de batterij
te voeden." Eronder blijft "goedkoper dan wat de batterij je straks bespaart".

**Niet gedaan: 's nachts stilstaan.** Met stilstaan erbij (de coach neemt een batterij met een stuurgetal over op
0 W) laadt die nacht alleen om 04:00 en 05:00, € 0,07 tot € 0,10 beter. Maar in het virtuele huis werd
batterij-kwartier-zelf er € 0,71 duurder van, batterij-volle-beurt-zelf € 0,34, batterij-kwartier-voorloper € 0,36
goedkoper, en batterij-dynamisch-zelf kreeg 74 opdrachten in plaats van 16. Dat is geen verbetering die vaststaat; het
staat op de werkbon.

Proef 65 in test_batterij.py.

## De wekelijkse volle beurt mag van het net, ook met laden uit het net uit (v0.246.0)

In de eigen woning staat "Laden uit het net" uit (een vast contract: van het net laden levert daar niets op) en
"Een keer per week helemaal vol" aan, voor de cellen. De coach opende de beurt elke zondag, maar mocht hem alleen met
zon vullen, en in november geeft het dak daar een paar procent per dag. Op zondag 22-11-2026 kwam de batterij niet
hoger dan 16% (14:13), en `full_at` stond op 04-10-2026: zeven zondagen geen volle beurt, zonder dat iemand het hoorde.
De eigenaar op 23-11: "laat hem zondag van het net volladen", en op 26-11 akkoord op de werkbon.

- **Van het net op de dag van de beurt** (`_mag_netladen`): zolang de beurt open staat (`_vol_open`, de blokken vóór
  `vol_voor`) mag hij van het net laden, ook met het vinkje uit en boven een grens (`grid_charge_below`): de beurt is
  er voor de cellen, niet voor het geld. Een laadbeurt die te weinig oplevert (`net_laden_vanaf`, v0.160.0) blijft
  weg zoals altijd. De som pakt de goedkoopste blokken en de zon eerst; bij een vast contract blijft de avondpiek
  dicht (`_mogelijk`). Op de andere dagen verandert er niets.
- **Niet uitsmeren voorbij `vol_voor`** (`_rustig_vermogen`): bij een vast contract is elk uur even duur, en het
  uitsmeren liep door tot de avondpiek van morgen. In het virtuele huis stond de batterij om 20:30 op 93,6%, en laadde
  hij de laatste 0,6 kWh met 47 W: de beurt kwam niet rond. Nu smeert hij de beurt uit tot middernacht; om 23:26 vol.
- **Lukt het toch niet**, een batterij die te traag laadt of niet opneemt: één melding op de dag zelf, zodra het op vol
  laadvermogen niet meer kan (`vol_lukt_nog`, zonder de avondpiek als die dicht is): "Thuisbatterij wordt vandaag
  niet meer helemaal vol voor de wekelijkse volle beurt: hij staat op 40% en de tijd is te kort. Volgende week
  probeert de coach het opnieuw." Eén keer per beurt, ook over een herstart (`vol_mislukt` in het geheugen).
  Alleen als de coach hem stuurt.
- Bij het vinkje in Voorkeuren staat nu dat de coach die dag ook van het net laadt als laden uit het net uit staat.

Wat het kost: van 5 naar 100% is ongeveer 13,7 kWh in de accu, die daarna gewoon het huis voedt. Wat het echt kost is
het verlies: bij een rendement van 0,82 ongeveer 2,5 kWh, zo'n € 0,60 per beurt, met wat zon minder.

Proef 66 in test_batterij.py, en in het virtuele huis `batterij-volle-beurt-zonder-net` (een grijze zondag in november,
vast, een batterij die zelf nul doet: om 23:26 vol, niets van het net in de avondpiek), dezelfde met een herstart om
15:00 (om 23:56 vol), de zaterdag ervoor (niets van het net) en `batterij-volle-beurt-te-traag` (500 W: om 00:00 één
melding, na de herstart om 12:00 niet nog eens). Niet in het echt beproefd.

## De vloer van een Growatt volgt wat hij doet, ook omhoog (v0.249.0)

De vloer van een Growatt staat in geen entiteit. De coach leert hem: de accu staat stil (minder dan `GROWATT_STIL_W`),
het huis haalt van het net (meer dan `GROWATT_VLOER_NET_W`), de stand is onder de 50%, en het is buiten een vak van
het net. Tot deze versie werd dat meteen de vloer, en alleen als hij lager was dan de vorige.

In een klantwoning ging dat op twee manieren mis. De Growatt geeft soms één keer een losse 0 en daarna weer de echte
stand; op 15-11-2026 om 00:44 werd die 0 de vloer. En de installateur had in november aan de Growatt gewerkt, en
daarna stopte hij op 21%. Een hogere vloer leerde de coach nooit. Op 25 en 26-11-2026:

- het plan liet de accu 's avonds leeglopen tot 7%, maar in het echt stond hij om 21:10 op 21% stil, en kwam het huis
  tot 22:00 van het net op het dure tarief;
- het vasthouden voor de nacht zei "op 9%", en het werd 21%;
- de waarde van wat er in de accu zit, en dus de keuze om 's nachts van het net te laden, rekende met ongeveer 3 kWh
  die er niet uit kwam;
- en `_levert_niet` zag 21% als 21 punten boven de vloer, en dus een accu die niets levert terwijl hij kan.

Nu wordt een stand de vloer als hij een half uur (`GROWATT_VLOER_DUUR`) binnen een procent (`GROWATT_VLOER_MARGE`)
blijft, met al die tijd de voorwaarden van hierboven. Dat geldt omhoog en omlaag. Een losse 0 duurt geen half uur, en
de waarde erna (boven 50%, of meer dan een procent anders) begint opnieuw. Het half uur staat in de sessie: na een
herstart begint het opnieuw, en de vloer zelf staat al in de opslag (`battery_state`). Het systeemlog krijgt een
regel (info) als de vloer verandert.

Stil is voor de vloer minder dan 100 W eruit (`GROWATT_VLOER_STIL_W`), dezelfde grens als `_levert_niet`. Op zijn
vloer gaf de Growatt in de klantwoning 0 tot 30 W; met de oude grens van 30 W begon het leren dan steeds opnieuw. Een
vak van het net, ook vasthouden, telt niet: dan staat hij stil omdat de coach dat schreef.

**Eerst de vloer, dan pas "levert niets".** Op 26-11-2026 om 19:57 UTC kreeg de bewoner de kritieke melding dat de
batterij niets levert terwijl het huis van het net haalt: op 21%, met een vloer van 0, sinds 19:16 stil. Het leren van
de vloer en `_levert_niet` kijken allebei een half uur. Zolang de accu stil staat op een stand die de vloer aan het
worden is (`growatt_vloer_kandidaat` in de sessie, binnen `GROWATT_VLOER_MARGE`), zegt `_levert_niet` niets. Is de
vloer geleerd, dan zit de accu niet meer `LEVERT_NIET_BOVEN` erboven. De keerzijde: een Growatt die onder de 50% echt
stopt door een storing, wordt na een half uur zijn vloer, en dan komt die melding niet. Boven de 50%, zoals op
05-11-2026 op 95%, blijft hij zoals hij was.

Proeven: 284 in test_coach.py (van 0 naar 21 na een half uur, ook met 30 W eruit, een half uur dat onderbroken wordt, een losse 0, een vak, een volle
accu, een accu die levert, omlaag, een herstart halverwege, en `_levert_niet` op 21% en terwijl hij de vloer leert),
192 (die nu het half uur laat lopen), en in het virtuele huis `growatt-vloer-omhoog` (de coach kent 10%, de
installateur zet 20%) en `growatt-vloer-van-nul` (de coach kent 0%, hij stopt op 21%: geen melding).

### De vloer zakt niet mee met een accu die stil leegloopt (v0.255.0)

Een accu die stil op zijn vloer staat, loopt langzaam leeg: de Growatt gebruikt zelf wat, en dat staat in geen van zijn
sensoren. In de klantwoning stopte hij op 21%, en in de nacht van 29 op 30-11-2026 liep hij daar in zes uur stil naar
18%, met 0 tot 6 W eruit (~130 W). De coach leerde dat weglopen als een nieuwe vloer:

| tijd (UTC) | stand | vloer van de coach |
|---|---|---|
| 29-11 12:00 | 21 | 21 |
| 20:41 | 20 | 20 (om 20:43) |
| 23:31 | 19 | 19 (om 00:03) |
| 30-11 02:16 | 18 | 18 (om 02:18) |

Twee dingen deden dat. Na het half uur schreef hij de stand van nú (`round(soc)`), niet die van de kandidaat; binnen de
marge van een procent werd 20 zo de vloer. En was de stand meer dan een procent onder de kandidaat, dan begon er een
nieuwe. Het plan van de volgende avond rekende zo met drie punten (~0,7 kWh) die er niet uitkomen, net als de waarde van
wat erin zit en de keuze om 's nachts van het net te laden. Een accu die dagen stil staat, zakte verder, en de vloer zakte
mee.

Nu is de vloer de stand waar hij stopte met ontladen:

- **Hij schrijft de stand van de kandidaat**: waar hij stil kwam te staan, ook als hij in het half uur daarna al een
  punt wegzakt (in het virtuele huis, met 130 W op 12,5 kWh, ging hij binnen dat half uur van 21 naar 20).
- **Onder de bewaarde vloer begint er alleen een kandidaat na echt ontladen**, minstens `GROWATT_VLOER_STIL_W` eruit
  (`growatt_ontladen` in de sessie). Wegzakken is geen ontladen. Een echt lagere vloer leert hij nog steeds: de
  installateur zet 10%, de accu ontlaadt tot 10 en stopt, en na een half uur is de vloer 10. Op of boven de bewaarde
  vloer begint er een zoals altijd, dus ook omhoog blijft het werken.
- **Dat hij ontlaadde overleeft een herstart** (`_BATTERIJ_VLAGGEN`). Een herstart midden in het wegzakken leert dus geen
  lagere vloer, en een herstart net nadat hij tot een lagere vloer ontlaadde, leert die wel. Het half uur zelf begint na
  een herstart opnieuw, zoals sinds v0.249.0.
- `_levert_niet` blijft zoals hij was: op 19% met een vloer van 21 komt er geen melding.

Wat er nog kan: stopt de Growatt terwijl het huis even niets van het net haalt, en zakt hij daarna meer dan een punt
voor het huis weer haalt, dan begint de kandidaat op de lagere stand. Dat vraagt twee punten wegzakken op een stil huis;
gezien is het niet.

Proeven: 289 in test_coach.py (ontladen tot 21 en in zes uur stil naar 18: vloer 21; dezelfde nacht met een uur weinig
van het net; ontladen tot 10; wegzakken naar 19 en daarna ontladen tot 15; een accu die al in het eerste half uur een punt zakt; een echte
herstart na ontladen en midden in het wegzakken; `_levert_niet` op 19), 284 (omlaag nu na ontladen), en in het virtuele
huis `growatt-vloer-wegzakken` en `-herstart`: een Growatt die op zijn vloer 130 W zelf gebruikt (`eigen_w` in
virtueel.py).


## Het kasboek niet meer over de bus: het event zegt alleen dat er iets veranderde (v0.251.0)

In een klantwoning stond het systeemlog van 24-11 08:03 tot 25-11 07:30 366 keer vol met:

```
Event data for domotiapp_coach_settings_updated exceed maximum size of 32768 bytes.
This can cause database performance issues; Event data will not be stored
```

Elke vijf minuten bewaart de coach het kasboek van de batterij (`_async_batterij_bewaren`, `BATTERIJ_BEWAREN`): drie
getallen veranderen (`earned_days` van vandaag, `earned_total`, `stock_euro`). Daarna ging
`domotiapp_coach_settings_updated` over de bus met **alle** instellingen erin, 37,7 kB bij die klant. Boven 32 kB
weigert de recorder het, met elke keer een waarschuwing. Eronder bewaart hij het wél, elke vijf minuten. Bij een batterij
met de volle 400 dagen per lijst (`BATTERIJ_DAGEN_MAX`) en een enkel ander apparaat is dat al 28,5 kB (proef 286),
gerekend 8 MB per dag in de tabel met events. Elke installatie met een batterij komt daar vroeg of laat.

- **Het event draagt niets meer mee** (`instellingen_gewijzigd` in storage.py): `{}`, één helper voor alle ruim dertig
  plekken in coach.py, websocket.py en entiteit.py. De naam en het moment blijven: wie er van buiten op luistert, hoort
  nog steeds dat er iets veranderde, en haalt de instellingen op met `settings/get`. De kaarten van lovelace luisteren
  er niet naar, en het paneel ook niet: dat abonneert zich alleen op besluiten en meldingen.
- **Wie in de coach luistert, haalt ze uit de opslag**: `async_get_store(hass).async_load()`, uit het geheugen. archive.py
  en de entiteiten (entiteit.py, sensor.py) deden dat al; alleen de lastbewaking (`_async_settings_changed` in
  monitor.py) las ze uit het event.
- **De klok van de lastbewaking loopt door bij het kasboek.** Bij elk event begon ze opnieuw te tellen hoe lang de
  belasting al boven de drempel zat, en zette ze de herberekening af. Met het kasboek elke vijf minuten haalde een
  belasting die langer moest aanhouden dat nooit. Nu alleen als de melding zelf (`load_alert`) of de sensoren die ze
  volgt veranderden.
- **Het kasboek gaat net als eerst elke vijf minuten naar schijf**, dus een herstart verandert niets: het kasboek van
  vandaag staat er nog.

Proef 286 in test_coach.py (na het kasboek één event `{}`, de instellingen wel in de opslag en na een herstart nog
het kasboek van vandaag; nergens meer de instellingen in het event; de lastbewaking met de nieuwe instellingen, de klok
die doorloopt bij het kasboek en opnieuw begint bij een andere drempel). Niet in het echt beproefd.


## Niet afgeven en daarna terugkopen: een accu die zelf nul doet houdt vast (v0.254.0)

In een klantwoning op 11-11-2026 stond een batterij die zelf nul op de meter doet om 06:28 op 93%, na een nacht
rustig bijladen. De prijzen liepen 's ochtends op van € 0,437 naar € 0,496, en de rest van de dag lagen ze tussen
€ 0,55 en € 0,68. Van 06:30 tot 08:00 ging het vier keer zo:

| tijd | wat hij deed | prijs |
|---|---|---|
| 06:30-06:36 | het huis uit de batterij | € 0,437 |
| 06:37 | van het net, 3,5 kW | € 0,437 |
| 06:45-07:04 | het huis uit de batterij | € 0,473 en € 0,448 |
| 07:05 | van het net | € 0,448 |
| 07:16-07:25 | het huis uit de batterij | € 0,474 |
| 07:26 | van het net | € 0,474 |
| 07:46-07:55 | het huis uit de batterij | € 0,496 |
| 07:56 | van het net | € 0,496 |

Elke keer ging de batterij naar zijn eigen stand en terug. Wat erin zat was volgens de som € 0,50 tot € 0,56 waard.

Een batterij die zelf nul doet kan in de som niet stilstaan (`_zelf_toegestaan`, v0.102.3): wat hij wel kan is het
huis voeden, of een stap van het net laden. Bovenin past die stap niet, of loont hij niet, dus kiest de som het huis
voeden. Een paar procent lager loont een stap weer, en dan koopt hij het terug. De volle beurt had dit al opgelost
(v0.158.0); op een gewone dag niet.

Nu kijkt `_terugkopen` of het plan na het afgeven binnen `HOUD_KIJK` weer van het net laadt. Kost dat terugkopen,
gedeeld door het rendement heen en terug, meer dan de prijs van nu, dan houdt hij vast (`vasthouden`, de coach neemt
hem over op 0 W). Met 73,6% kost een kWh terugkopen tegen € 0,448 € 0,61, dus afgeven tegen € 0,473 is verlies.

- **Beginnen** alleen als hij tot het terugkopen minstens een stap van de som uitspaart: dezelfde ondergrens als voor
  een laadbeurt.
- **Doorgaan** zolang het plan nog terugkoopt en dat duurder blijft, ook als het plan in dit blok een kleine stap
  bijlaadt (zo houdt de som zelf vast) of verder dan `HOUD_KIJK` terugkoopt. Zonder dat twijfelde hij op de randen.
- **Alleen** voor een batterij die de coach op 0 W kan zetten (`vol_vasthouden`). Een Growatt houdt vast met zijn
  laadschema, en een batterij die de coach zelf stuurt kon in de som al stilstaan.
- Niet in de avondpiek van een vast contract, niet als hij leeg is en niet als de paal laadt.

In het virtuele huis, met de prijzen en het huis van die dag (`batterij-zaagtand-zelf`, en met een herstart om 07:10):

| scenario | voor | na |
|---|---|---|
| batterij-zaagtand-zelf | € 17,54, 4 wissels van de modus, terugkopen om 07:00 | € 17,32, 2 wissels, niets terug |
| batterij-kwartier-voorloper, 24 uur | € 2,92, 16 wissels | € 2,70, 2 wissels |
| batterij-volle-beurt-zelf, 36 uur | € 11,32, 6 wissels | € 11,37, 10 wissels |

De andere batterijscenario's veranderen niet. In volle-beurt-zelf houdt hij 's avonds vast tegen € 0,22 tot € 0,24
voor een nacht van € 0,19; volgens de som loont dat, in het huis kost het per saldo € 0,05.

**Wat er nog ligt.** Stilstaan overal in de som toestaan (geprobeerd op 30-11-2026) bracht batterij-zaagtand-zelf op
€ 16,55, vlak bij de optimizer (€ 16,48): hij hield de batterij vol tot de dure avond. Maar in batterij-kwartier-zelf
laadde hij dan 's middags van het net om dat voor de avond en de volgende dag vast te houden, met 18 wissels in plaats
van 8, en over twee dagen was dat niet goedkoper (€ 6,15 tegen € 4,95, met 4,5 kWh meer in de batterij). Dat is een
keus voor de eigenaar; tot dan zit batterij-zaagtand-zelf € 0,84 boven de optimizer en is hij uitgezonderd van die
grens in test_virtueel.py.

Proef 67 in test_batterij.py.

## Een bedrijfsmodus die de bewoner zelf kiest: laten staan, en zeggen (v0.258.0)

De eigenaar op 29-11-2026, thuis, met de Anker op nul op de meter (75%):

| tijd | modus van de Anker | wie |
|---|---|---|
| 19:48:18 | `third_party_control` | de eigenaar, in Home Assistant |
| 19:48:46 | `self_consumption` | de coach |
| 19:49:36 | `custom_mode` | de eigenaar |
| 20:15:46 | `self_consumption` | de coach |

Tussen 19:48 en 20:15 stond de batterij niet in de stand van de coach, en leverde ze 0 W terwijl het huis ~1 kW van het
net haalde. Wat de coach deed, staat in de stand die hij om de vijf minuten liet zien: om 19:44:53 met de batterij erin,
om 19:49:54 zonder. Dat gebeurt alleen als de batterij niet meer bij de batterijen hoort die hij stuurt: "mag sturen"
ging uit. Het loslaten (`_async_batterij_loslaten`) zet de batterij dan terug op zijn eigen stand, en dat was de
`self_consumption` van 19:48:46, over de keuze van de eigenaar van 28 s eerder heen. Om 20:15:46 stond "mag sturen"
weer aan, en nam de coach hem over. De coach zet "mag sturen" nooit zelf uit.

De eigenaar wil dat de coach "een handkeuze laat staan en meldt als hij loslaat of terugneemt". Home Assistant zegt bij
elke toestand wie hem zette (`context.user_id`); de coach schrijft zelf zonder gebruiker (`_door_wie`). Nu:

- **Zet een mens de modus om naar iets anders dan de coach wil**, dan is dat een keuze, geen modus die niet aankwam
  (v0.199.0) en geen andere sturing (`VREEMD_RONDEN`). De coach laat hem meteen staan, schrijft niets, en zegt het één
  keer (geen kritiek): "Je zette Batterij zelf op custom_mode. De coach stuurt hem niet tot je hem terugzet, of op Terug
  naar het plan drukt." De batterij blijft in de stand, met `hand` en een besluit "zou op ... staan, maar je zette hem
  zelf op ...".
- **Terug** is: de bewoner zet de modus op een van de twee van de coach (zijn eigen stand of de externe), of hij drukt
  op Terug naar het plan (de knop van de kaart, `async_hand_los`). Dan zegt de coach "De coach stuurt Batterij weer."
  en neemt hij hem over. Wat er na Terug naar het plan nog op de select staat, telt niet meer als keuze
  (`hand_genegeerd`, het id van die context). Niet vanzelf na een tijd: dat is aan de bewoner.
- **Het overleeft een herstart** (`hand` in `_BATTERIJ_MOMENTEN`, `hand_modus` en `hand_genegeerd` ernaast). Na een
  herstart herstelt Home Assistant de toestand zonder gebruiker; zonder dit telde Custom Mode dan als een andere
  sturing, met een kritieke melding.
- **Loslaten schrijft niet over een modus die een mens zette**, ook niet als "mag sturen" uitgaat: precies wat er om
  19:48:46 misging.
- Zonder gebruiker (evcc, een automatisering, de app van de fabrikant buiten Home Assistant om) blijft het zoals het
  was: twee ronden, dan "iets anders stuurt".

Of de coach ook iets moet zeggen als "mag sturen" uit of aan gaat, ligt bij de eigenaar (de afvinklijst, 02-12-2026).

Proeven: 292 in test_coach.py (Custom Mode met een gebruiker: één melding, niets geschreven, een uur later en na een
herstart nog zo; terug op de eigen stand; Terug naar het plan met Custom Mode nog op de select, ook als zijn eigen
stand niet aankomt; zonder gebruiker de oude weg; loslaten met en zonder gebruiker). Het harnas kent nu `context` op een toestand. In het virtuele huis de
gebeurtenis `bewoner_modus` en de scenario's `batterij-handkeuze` en `-herstart`. Niet in het echt beproefd.

## Een marge per soort dag (v0.260.0)

Uit het kostenverslag van 10-11-2026 (de eigenaar op 12-11-2026: "2. Ja."). In een
klantwoning met een Growatt, bi-horário en € 0 voor teruglevering zat de zonverwachting twee kanten op fout:

| verwacht | gaf het dak |
|---|---|
| bewolkt, ~10 kWh | vaak 2,2 tot 2,5 keer zoveel (03-11 16,6 tegen 36,0; 09-11 10,5 tegen 26,5), soms minder (11-11 10,0 tegen 4,5) |
| helder, ~48 kWh | ~20% minder (02-11 48,5 tegen 38,6; 04-11 49,4 tegen 39,8) |

`zon_marge` (v0.194.0) nam één kwantiel over alle bewaarde dagen. Op een bewolkte voorspelling was dat te weinig: op
09-11 laadde de coach van 05:30 tot 08:00 naar 100%, en ging er 8,84 kWh zon voor niets het net op.

Nu kijkt hij naar de dagen met een verwachting als die van de komende dag (`zon_verhoudingen` met `verwacht`): de
dichtstbijzijnde op een logaritmische schaal, de helft van de bruikbare dagen (`ZON_SOORT_DEEL`) en minstens
`ZON_DAGEN_MIN`. Geen grens tussen bewolkt en helder: die zou per dak en per seizoen anders moeten. De komende dag is
vandaag zolang er nog niets van het dak gemeten is, en anders morgen (`_zon_komend`). Dezelfde keuze geldt voor de
voorzichtige zon van v0.219.0 (`zon_voorzichtig`): op een helder voorspelde dag rekent hij met de heldere dagen.

Nagerekend met de 30 bewaarde dagen van die woning (02-11 tot 01-12), elke dag met de dagen ervoor, als de vergissing
van de krantenjongen (te veel zon aangenomen: de kWh die er niet is; te weinig: de kWh die voor niets van het net kwam;
hooguit een volle accu): met alle dagen samen € 18,05, met de helft als soortgenoten € 14,50, met de zeven
dichtstbijzijnde € 15,31, zonder marge € 30,02 (rendement 0,81). Een ruwe maat, geen rekening: hij zegt welke keuze
beter is, niet hoeveel het oplevert.

**De zin op de kaart** zegt nu ook op welke dagen hij het baseert ("op de 9 dagen met een verwachting als deze"), en
staat er sinds deze versie ook 's avonds, als de zon van vandaag voorbij is: dan beslist hij over de nacht. Bij een
Growatt viel hij tot nu toe altijd weg, want daar komt de reden uit het laadschema (`growatt_besluit`); nu staat hij
erachter.

In het virtuele huis `growatt-zon-soort`: zes bewolkt voorspelde dagen die twee keer zoveel gaven en twaalf heldere die
minder gaven, en morgen bewolkt voorspeld en helder. Met v0.259.0 laadde hij 's nachts 3,58 kWh van het net (€ 1,235),
nu 3,09 kWh (€ 1,082). Proef 68 in test_batterij.py en 294 in test_coach.py.

Wat er van de werkbon nog ligt: (c) elke dag de eigen nacht nakijken en een cijfer op de kaart, en (b) het huis in
dezelfde som (de fout van zon min huis). Niet in het echt beproefd.

## De laadpaal laadt, bij een batterij met een laadschema: de zin zegt wat er gebeurt (v0.261.0)

In een klantwoning op 05-11-2026 zei de kaart van 13:25 tot 14:59, 28 keer: "De laadpaal laadt, dus de batterij geeft
niets af." De Growatt ontlaadde intussen 3 tot 4 kW in de auto, van 96 naar 62%, en het laadverslag van 16:09 zei dat
4,7 kWh van die beurt uit de thuisbatterij kwam. Een batterij met een laadschema houdt de coach alleen in een vak van dat
schema vast; daarbuiten doet hij zelf nul op de meter, ook met de auto erbij (v0.186.0).

De eigenaar koos op 12-11-2026 voor de zin, niet voor het gedrag (geen vasthouden schrijven zolang de paal laadt). Bij
zo'n batterij (`kan_vasthouden` in `_met_paal`) staat er nu: "De laadpaal laadt. Buiten de vakken van zijn laadschema
helpt de batterij de auto zelf mee; dat kan de coach niet tegenhouden." Bij een batterij die de coach rechtstreeks stuurt
blijft de oude zin, want daar klopt hij. Helpt hij de auto boven de grens van de bewoner, dan blijft die zin.

Proef 69 in test_batterij.py, en in het virtuele huis `growatt-paal-laadt` (de Growatt op 96%, de auto om 13:20 op
Snel). Niet in het echt beproefd.

## De wekelijkse volle beurt mag drie dagen schuiven (v0.262.0)

Uit het kostenverslag van 10-11-2026: de volle beurt op een vaste dag kostte € 0,52 tot € 0,66 per keer, ongeveer € 30
per jaar per huis, en maakte in vijf van de 63 batterijscenario's het huis met batterij duurder dan zonder. De eigenaar op
12-11-2026, op het advies "ja, met hoogstens drie dagen": "5. ja."

- **Het venster** (`vol_voor`, `VOL_RUIMTE`): de beurt gaat open op de gekozen dag, als de batterij de afgelopen zes dagen
  (`VOL_NA`) niet vol was, en moet af zijn voor middernacht na de derde dag daarna. Was de vorige keer vol meer dan
  `VOL_NA` plus `VOL_RUIMTE` geleden, dan blijft het eind daar, en anders minstens het eind van vandaag: nooit langer dan
  ongeveer negen dagen zonder volle batterij.
- **De goedkoopste kans die hij ziet.** De laadgrens gaat aan het begin van het venster naar 100, dus een middag waarop de
  zon hem vol brengt telt meteen. Het gewicht van `VOL_GEWICHT` hangt aan het blok met het eind erin: zolang dat voorbij
  de bekende prijzen ligt, dwingt de som niets af; komt het in beeld, dan pakt hij de goedkoopste uren tot dan, zoals op
  de dag zelf. Op de laatste dag gaat het zoals altijd.
- **Wat het zegt**: "Uiterlijk morgen hoort de batterij een keer helemaal vol ..." zolang de laatste dag niet vandaag is,
  en in het paneel "uiterlijk donderdag een keer helemaal vol ...; eerder als de zon of een goedkope nacht het kan"
  (`volleBeurtTekst`). `vol_lukt_nog` telt de avondpiek van elke dag tot het eind.
- **Per merk.** Anker schrijft geen strikte wekelijkse beurt voor: de handleidingen noemen een volle lading eens per drie
  maanden, en het balanceren doet het BMS zelf bovenin. Een Growatt doet niet mee aan de beurt van de coach. Van andere
  merken weten we het niet; er is geen merk dat het strikt wekelijks vraagt.

In het virtuele huis, vier dagen vanaf de gekozen maandag, bewolkt en woensdag helder: `batterij-volle-beurt-schuift` is
woensdag om 13:27 vol uit de zon, € 0,27 over de vier dagen, tegen € 2,22 als maandag de laatste dag is en hij die dag van
het net moet (`batterij-volle-beurt-vast`). Zonder zon (`batterij-volle-beurt-donker`) op donderdag, de laatste dag. De
scenario's van v0.158.0 en v0.246.0 kregen een gekozen dag drie dagen eerder, zodat hun dag de laatste van het venster
is. Proef 8 en 70 in test_batterij.py, en een proef in test_rapport.mjs. Niet in het echt beproefd.


## Lukt de volle beurt vandaag niet, dan alleen op de laatste dag een melding (v0.275.0)

Bij een klant kwam op 15-12-2026 om 22:54 op de telefoon: "... wordt vandaag niet meer helemaal vol voor de wekelijkse
volle beurt: hij staat op 82% en de tijd is te kort. Volgende week probeert de coach het opnieuw." Om 22:30 was de auto
ingeplugd, met een klaar-tijd die voorgaat (eis 2), en de paal nam de aansluiting. Om 00:00 begon de coach de volle beurt
gewoon opnieuw: het was de eerste dag na de gekozen zondag, en `vol_voor` geeft binnen `VOL_RUIMTE` elke dag "vóór
vannacht 24:00". De melding klopte dus niet. De eigenaar op 16-12-2026: "Ja. Alleen een pushmelding op de laatste dag van
de ruimte, en op een eerdere dag een regel in de geschiedenis met 'morgen opnieuw'."

- **Op een eerdere dag** (de gekozen dag tot en met de tweede dag erna): alleen in de geschiedenis, "... wordt vandaag
  niet meer helemaal vol: hij staat op 82%. Morgen probeert de coach het opnieuw." (`vol_morgen_nog` in batterij.py).
- **Op de laatste dag van de ruimte**: de melding op de telefoon, met "volgende week", zoals sinds v0.246.0.
- Eén keer per dag, ook over een herstart (`vol_mislukt`).

Proef 306 in test_coach.py en een proef in test_batterij.py. Niet in het echt beproefd.

## Zon opladen is geen laadbeurt van het net (v0.263.0)

In het virtuele huis (`batterij-volle-beurt-vast`) wisselde de batterij op een heldere ochtend elke minuut tussen nul op
de meter en ontladen, met een terugleverprijs van € 0,13: 57 wissels in vier dagen, elk een opdracht aan de batterij.

- **Waarom:** `_bijladen_loont` toetst een laadbeurt van het net niet als die al loopt. "Loopt" was: de batterij laadt
  meer dan `LOOPT_W` in een blok waarin de verwachting geen zon over heeft. Op een ochtend met meer zon dan verwacht
  laadde de batterij zon op in nul op de meter, terwijl het blok nog 50 Wh tekort verwachtte: een lopende beurt, dus
  niet getoetst, en een kWh erbij was meer waard dan terugleveren. Een minuut later, stil in ontladen, wel getoetst:
  de grens aan bijladen (`min_winst`) haalde de beurt van 17:00 weg, en een kWh erbij was minder waard. Zo om en om.
- **Nu** (`_laadt_van_net`): met een meter loopt er een beurt van het net als de batterij laadt en het huis tegelijk van
  het net haalt, allebei boven `LOOPT_W` (`Batterij.net_w`, uit `_net_nu`). Zonder meter zoals het was.
- **Erbij:** de zin "Terugleveren brengt nu {prijs} op, meer dan opslaan oplevert" zei altijd € 0,000. De naam `terug`
  (de terugleverprijs) werd overschreven door de uitkomst van `_terugkopen`; die heet nu `terugkoop`.
- Daarna 39 wissels in vier dagen, bij dezelfde kosten (€ 2,22). Wat er overblijft is één wissel rond een heel uur: de
  terugleverprijs verandert per uur (€ 0,10 om 09:00, € 0,06 om 10:00), en een voller wordende batterij maakt een
  kWh erbij minder waard dan terugleveren. Dat is een keuze, geen pendel. De grens "hooguit een richtingwissel per
  twee uur" in test_virtueel.py geldt weer voor dit scenario. Proef 71 in test_batterij.py.

## De modus die de bewoner koos, bij zijn naam (v0.264.0)

De melding van een handkeuze (v0.258.0) zei op 02-12-2026 "Je zette Batterij zelf op custom_mode", waar Home Assistant
"Aangepaste modus" toont. De eigenaar: dat is een woord voor de computer, niet voor de bewoner. De melding en het besluit
nemen nu de naam uit de vertalingen van de integratie (`_async_staat_naam`, via de `translation_key` van de select), en
zonder vertaling de waarde netjes ("Custom mode"). `hand_modus` in de opslag en `hand` op de stand blijven de ruwe waarde:
daarmee vergelijkt de coach, en de kaart leest het attribuut. `_async_staat_naam` zoekt sindsdien in de taal van de
coach (`taal.taal()`, Installatie > Taal), niet in die van Home Assistant, want de naam staat in een zin van de coach;
dat geldt ook voor de programma's van een wasmachine. Proef 296 in test_coach.py.

## Vasthouden voor een terugkoop springt niet aan en uit (v0.265.0)

Het vasthouden van v0.254.0 (`_terugkopen`) hing in een klantwoning op 03-12-2026 aan één kleinste stap van het net in
het plan: 0,4 kWh om 16:00 tegen € 1,100, met nu € 1,139 en een rendement van 0,852. Die stap stond de ene minuut wel in
de som en de volgende niet, omdat de accu een fractie leger was; met de batterij vast verdween hij, los kwam hij terug.
Vijf keer vast en los tussen 14:48 en 15:07, elke keer de bedrijfsmodus om, en de wachter gaf het alarm "in 2 uur 4 keer
overgenomen". Op 04-12 opnieuw, met een stap die tussen 11:00, 11:30 en 11:45 schoof.

- **Beginnen** alleen op een terugkoop van meer dan `HOUD_STAPPEN` (1,5) keer de drempel: één stap van de som is
  afronding, geen plan (zie `_overname_drempel`). Wat hij tot dan afgeeft blijft ook boven de drempel.
- **Niet opnieuw beginnen** binnen `HOUD_RUST` (30 minuten) nadat hij het laatst losliet (`vast_los`).
- **Eenmaal begonnen minstens `HOUD_MIN`** (15 minuten) vast (`_nog_vasthouden`, `vast_sinds`), ook als de terugkoop een
  ronde uit het plan valt. Met zon over laat hij meteen los; die hoort erin. De zin zegt het: "Hij houdt de batterij nog
  tot 14:59 vast, zodat hij niet elke paar minuten omschakelt."
- `vast_sinds` en `vast_los` staan in de opslag (`_BATTERIJ_MOMENTEN`): na een herstart midden in het vasthouden houdt
  hij het kwartier vol.

In het virtuele huis `batterij-vasthouden-flakkert` (50% van 10 kWh, 1,2 kW, huis 3,5 kW, de middagprijzen met het dal om
16:00): voorheen twaalf keer de modus om tussen 14:30 en 15:17 (€ 11,916), nu één keer vast en één keer los (€ 11,929).
Met een herstart om 14:40 hetzelfde. Proef 72 in test_batterij.py.

## Handelen voor een kleine verkoop pendelt niet (v0.266.0)

Met de nachtstrategie verkoopt de coach alleen wat er boven de nacht overblijft. In een klantwoning op 08-12-2026
(dynamisch met salderen, een accu van 14 kWh die zelf nul doet, 92% om 14:00) was dat 0,1 tot 0,4 kWh, ongeveer één stap
van de som. Die kleine verkoop viel de ene minuut in het uur van nu (€ 0,551) en de volgende in dat van 18:00
(€ 0,560): de som legt hem in het ene of het andere blok naargelang waar de accustand tussen twee roosterpunten valt.
Viel hij in dit uur, dan nam de coach de batterij over voor handelen; viel hij weer in het volgende, dan zei hij "nul op
de meter" en gaf hij hem twee minuten later terug. Zes keer op die dag (14:00, 14:51, 15:05, 17:18, 17:26, 17:33), met
twee keer een bedrijfsmodus naar de cloud per keer. In die paar minuten leverde de accu 320 tot 530 W, en de wachter
gaf het alarm "in 2 uur 4 keer overgenomen". Het was niet het pendelen van v0.263.0 (nul en ontladen).

- **Beginnen**: een batterij die zelf nul doet neemt hij voor handelen pas over bij een beurt van meer dan
  `HOUD_STAPPEN` (1,5) keer de drempel van `_overname_drempel`, net als het vasthouden van v0.265.0. Eén stap is
  afronding, geen plan.
- **Afmaken** (`_handel_verder`): loopt een beurt handelen, en schuift het plan wat er nog te verkopen is naar een blok
  binnen `HOUD_KIJK` (twee uur) zonder dat de batterij ertussen laadt, dan levert hij het nu, verdeeld tot het eind van
  die blokken. Alleen als wachten minder oplevert dan de ondergrens van een beurt (`min_winst`, standaard € 0,05), met de
  terugleverprijs per blok. Staat de ondergrens op nul, dan wacht hij op een duurder uur. De zin zegt het: "Hij maakt
  deze beurt af tot 19:00, in plaats van de batterij straks opnieuw over te nemen."

- **De regelaar mikt bij handelen op de meter.** `power_w` van handelen is wat er naar het net gaat (`_rustig_vermogen`
  telt `net_kwh`), maar de regelaar gaf de batterij dat vermogen, en dan ging alleen wat het huis overliet naar het
  net. In de klantwoning leverde de accu op 08-12-2026 320 tot 530 W en ging er 3 tot 223 W naar het net, tegen een plan van 2 kW. Omdat er
  zo steeds evenveel te verkopen bleef in minder tijd, liep het vermogen elke minuut op: in het virtuele huis van 570
  naar 1.474 W, met 40 opdrachten per uur. Nu zet hij de meter op min `power_w`, en geeft de batterij het huis erbij.
  Een nieuw vermogen van het plan neemt de regelaar pas over als het meer dan `GROOT_W` (200 W) verschilt
  (`_handel_w`): met een accustand in hele procenten rekent het plan tussen twee tikken elke minuut iets hoger en bij
  de tik weer lager. Het plan rekent elke minuut opnieuw, dus de beurt komt toch rond. In `batterij-handelen` levert de
  avond zo € 1,76 op in plaats van € 1,13, in `batterij-handelen-krap-zonder-grens` € 0,38 in plaats van € 0,30, met
  29 opdrachten in plaats van 52.

In het virtuele huis `batterij-handelen-pendelt` (de prijzen van 08-12, een huis dat 350 W minder vraagt dan verwacht,
zodat het overschot groeit zoals die avond): voorheen om 17:25, 17:40 en 18:00 overgenomen en er tussendoor twee keer
teruggegeven, 124 opdrachten (€ -0,622). Nu om 18:00 overgenomen, om 19:02 teruggegeven toen het overschot verkocht was,
en om 20:11 voor een nieuwe beurt weer overgenomen, 27 opdrachten (€ -0,745). Met een herstart om 18:10 hetzelfde.
Proef 73 in test_batterij.py.

## Herladen op de achtergrond, en de naam van de integratie per apparaat (v0.267.0)

Op 07-12-2026 antwoordde de dienst van de zonvoorspeller een middag niet. In drie klantwoningen herlaadde de coach hem na
een uur stil (v0.188.0), en dat herladen wachtte hij af in zijn eigen ronde. Het hing langer dan de ronde mag duren
(`ROUND_TIMEOUT`, 45 s), dus:

- viel de ronde uit ("een ronde duurde langer dan 45 seconden en is afgebroken"): die minuut geen besluit voor de paal en
  de batterij;
- annuleerde het afbreken ook het opzetten van de integratie ("Setup of config entry ... cancelled"), en stond hij daarna
  op `setup_error`. Daaruit haalt Home Assistant hem niet zelf; zonder afbreken was het `setup_retry` geworden, en dat
  probeert hij wel zelf opnieuw;
- herlaadde de coach hem daarom een kwartier later weer, met hetzelfde gevolg, zolang de dienst niet antwoordde.

De grens van het herladen zelf (`INTEGRATIE_WACHT`, 60 s) ging nooit af, want de ronde was er altijd eerder.

Nu start `_herlaad` het herladen als taak op de achtergrond, hooguit één tegelijk per integratie, en zonder grens die het
opzetten afbreekt. Hij begint meteen (`eager_start`), dus een herladen dat niet hoeft te wachten is klaar voor de ronde
verder gaat. Een integratie op `setup_error` die na het herladen loaded is, geeft "doet het weer" zodra het herladen klaar
is. Dat geldt voor alle drie de plekken: een integratie die niet opkwam (`_async_integraties`), een geladen integratie
die stil is (`_async_stil_herladen_nu`) en een paal die offline is (`_async_online_herladen`). Proef 300 in test_coach.py,
met een herladen dat langer duurt dan de ronde: de ronde loopt door, het herladen wordt niet geannuleerd, en een dienst
die niet antwoordt eindigt op `setup_retry` zonder tweede herladen.

**De naam.** Sinds v0.265.0 noemde een melding de integratie naar zijn manifest, omdat de titel bij een Easee het
e-mailadres van het account is. Maar in een klantwoning met elf slimme stekkers van één merk zei "De integratie <merk> komt
niet op" niet welke stekker het was. Nu staat de titel erachter, "Stekkermerk (Keukenkraan)", behalve als die een @ heeft of gelijk is
aan de naam (`_async_integratie_naam`).

## De boiler van het net: de batterij staat stil, of helpt boven haar grens (v0.278.0)

Een bewoner van een klantwoning, via de eigenaar op 14-12-2026: "mag de accu de boiler helpen? En zo ja, alleen het
gedeelte boven een x-%? Eigenlijk vergelijkbaar als met de auto." Op 15-12: "Maar ook de keuze of de boiler stroom uit
de accu mag trekken bij het warm maken van de boiler. Of dat de accu in standby moet wanneer de boiler stroom van het
net vraagt." En op 16-12, met het vinkje van de auto omcirkeld: "Die functie dus ook voor de boiler".

**Tot nu** gaf de batterij niets af als de boiler op de zondrempel draaide (v0.271.0), maar daarbuiten dekte een
batterij die nul op de meter doet de boiler als gewoon huisverbruik, ook in een uur dat de coach juist van het net koos
omdat het goedkoop was. Die stroom miste dan later, op een duur uur.

**Nu, standaard** (het vinkje uit): warmt de boiler van het net, dan geeft de batterij niets af, zoals bij de laadpaal
(`met_boiler` in batterij.py, regel `boiler-net`): "De boiler warmt op van het net. De batterij staat stil en bewaart
haar stroom." Zon opslaan mag. **Dat is een verandering voor wie al een batterij en een boiler heeft.** Van het net
telt als de boiler stroom trekt en het overschot zonder hem (en zonder de batterij) kleiner is dan het element
(`from_grid` bij het besluit van de boiler, `_boiler_net` in coach.py), om welke reden ook: een gepland uur, de
klaar-tijd, de thermostaat met het schema uit, Nu opwarmen of de beurt tegen legionella. Op de zondrempel blijft de zin
van v0.271.0. Draagt de zon het hele element, dan is er niets om tegen te houden.

**Met het vinkje** "De accu mag de boiler helpen." in het blok De boiler (alleen als er een boiler is, en niet bij een
batterij met een laadschema, zoals De auto; `boiler_above`): boven de hoogste van de grens, de eigen ondergrens en met
de nachtstrategie wat de nacht nodig heeft, houdt hij de meter op nul en komt de boiler uit de batterij (regel
`boiler-helpen`). Dezelfde som als bij de auto (`hulp_grens`, `auto_grens` en `boiler_grens`), beginnen pas
`AUTO_MARGE` erboven, en als hij al helpt door tot de grens (`boiler_helpt` in de sessie). Ook op de zondrempel.

In het virtuele huis, vast contract, geen zon, batterij op 80%, de boiler van 20:00 tot 22:24 van het net (herstart
20:30):

| scenario | accu 20:05 | accu 22:20 | accu 's ochtends |
|---|---|---|---|
| `boiler-accu-standby` (uit) | 57,0% | 56,6% | 31,0% |
| `boiler-accu-helpt` (boven 30%) | 57% | 30,4% | 5,5% |

Wat het huis die nacht van het net kost: met de batterij stil € 2,13, met helpen € 1,24, maar dan staat de batterij 's
ochtends op 5% in plaats van 31%. Bij een vast contract is de stroom in de batterij even veel waard als die van het
net, dus levert stilstaan daar niets op; het helpt waar de stroom in de batterij later meer waard is (een dynamisch
contract, een duur uur, de nacht).

Op een zomerdag met wolkjes om de vier minuten, een drempel van 1000 W en helpen boven 50% (`boiler-accu-zomer`)
helpt hij ook op de drempel en laadt hij daarna weer op van de zon: 18 keer van richting (21 wissels, 130 opdrachten)
tegen 8 zonder het vinkje (`boiler-zon-drempel-accu`, 102 opdrachten). Het huis kost dan € 0,22 tegen € 0,42. Het
volgt de wolken, zoals elke batterij die nul op de meter doet; daarom staat dit scenario, net als de andere met
wolkjes, buiten de algemene grens van een wissel per twee uur, en meet het zelf dat het er niet meer dan 21 worden.
`boiler-zon-drempel-accu-zonder` (geen drempel) wisselt nu 4 keer in plaats van 10: de batterij staat ook daar stil
als de boiler van het net warmt. Tot 1-1-2027 is batterijstroom bij salderen even veel waard als het net; daarna
levert wat over is alleen de lage terugleverprijs op, en kost wat er in de boiler gaat het rendement heen en terug en
de slijtage.

Proeven: in test_batterij.py (`boiler_grens`, `met_boiler`), 303 en 307 in test_coach.py (`_boiler_net`,
`from_grid`), de drie scenario's in test_virtueel.py, en een proef in test_rapport.mjs. Niet in het echt beproefd.


## Elke nacht gisteren nakijken, en voorzichtiger van het net laden na verlies (v0.283.0)

In een klantwoning laadde de coach in het najaar 's nachts van het net voor dagen waarop de zon het ook had gedaan
(verslag van 10-11-2026: 78,9 kWh van het net in dertien dagen, achteraf was 47,9 genoeg). De marge per soort dag
(v0.260.0) dekt de voorspelling; dit kijkt achteraf naar wat het echt opleverde. De eigenaar op 16-12-2026, op het
voorstel: "Advies volgen".

- **Nakijken** (`_async_nakijken` in coach.py, `nakijken` in batterij.py): elke nacht na 01:00 (`NAKIJK_UUR`) de dag
  van gisteren, per thuisbatterij, uit de eigen kwartieren van het net en de batterij, de accustand en de prijzen van
  toen (`_async_batterij_stappen`, dezelfde als Opgeleverd opnieuw uitrekenen). Drie getallen:
  - **echt**: wat het net die dag kostte;
  - **eigen**: wat het had gekost met de batterij in haar eigen stand, nul op de meter vanaf dezelfde accustand,
    zonder van het net te laden (het huis is net min batterij);
  - **beste**: hoeveel er achteraf het best van het net in was gegaan, tussen nul en wat er werkelijk van het net in
    ging (**geladen**), in dezelfde som en tegen dezelfde prijs, met die kWh erbij op het moment dat het laden begon.
    **Verlies** is wat geladen kostte boven het beste.
  Een dag met minder dan 90% van de kwartieren (`NAKIJK_DEKKING`) telt niet. In de opslag: `nagekeken` (de laatste
  30) en `nagekeken_op` in battery_state, dus over een herstart. Zonder accustand in de statistiek komt hij sinds
  v0.286.0 uit de recorder (zie hieronder); is hij er nergens, dan na een half uur opnieuw, tot 12:00.
- **Voorzichtiger** (`net_schaal`): over de laatste zeven nagekeken dagen het verlies samen. Boven € 0,50 laadt hij de
  komende nacht van het net naar beste/geladen van die dagen, hoogstens tot de helft (`NAKIJK_SCHAAL_MIN`), nooit
  meer dan de som zelf wil. Zonder verlies verandert er niets; met salderen of een hoge teruglevering is er bijna
  nooit verlies.
- **Hoe** (`_voorzichtig_netladen`): eerst de som zoals altijd. Laadt die vóór de middag (`net_begin_tot`, 12:00) van
  het net tot een accustand L, dan mag het net hem tot begin + schaal × (L − begin), met begin de inhoud toen het
  laden deze nacht begon (`net_begin` in de opslag, `_async_net_begin`), anders die van nu. Het plafond zit in de
  som zelf (`_mogelijk`): zon mag erboven. Zo gaat het deel over de hele nacht, ook over een herstart, en niet over
  wat er elke ronde nog over is. Tot de middag en niet tot morgenvroeg: anders schoof de som het laden naar het blok
  van 07:00 tot 08:00.
- **Eis 7 gaat voor**: met de wekelijkse volle beurt, of een auto die deze nacht laadt, verandert er niets.
- **Op de kaart**: "Nagekeken: gisteren: € 0,89 goedkoper dan de batterij uit zichzelf", met als er verlies was "van
  het net laden kostte € 0,65 meer dan achteraf nodig" (`nagekekenRegel` in battery.js, `reviewed` in de stand). En
  bij het besluit, zolang hij voorzichtiger is: "Voorzichtiger: van het net hoogstens tot 28% in plaats van 40%. De
  afgelopen 7 dagen laadde hij van het net meer dan achteraf nodig was, samen € 2,10 te veel." (`careful`).

Niet in deze uitgave: het huis in dezelfde som als de zon (deel b van de werkbon).

Proef 74 in test_batterij.py (een zonnige en een bewolkte dag met 6 kWh van het net, salderen, te weinig kwartieren,
de schaal over zeven dagen, het plafond in de nacht van proef 63: 3,93 kWh gewoon en 1,96 met schaal 0,5, halverwege
de nacht de andere helft, en eis 7), proef 313 in test_coach.py (na 01:00 in de opslag, de schaal, het begin van de
nacht één keer en tot de middag, alles over een herstart), en de proef Nagekeken in test_rapport.mjs.

## Growatt: vol in zijn vak, en het laadschema over een herstart (v0.285.0)

Twee dingen uit een klantwoning met een Growatt, allebei in `growatt_besluit` en het laadschema.

**Vol in zijn vak heet vasthouden.** Een Growatt laadt in een vak van zijn laadschema tot de stopgrens, en ontlaadt
daar niet tot het eind van het vak (v0.155.0, `kan_vasthouden`): het huis haalt zolang van het net. Het plan zegt
dat ook (stand-by per kwartier). Maar het besluit kende in een vak maar twee takken, laden onder de stopgrens en anders
"nul op de meter: wat het huis vraagt komt eruit". In de klantwoning op 18-12-2026 stond dat er van 06:21 tot 08:00, op
100% met 3,2 kW van het net. Nu is het stand-by met de regel `vasthouden`: "Hij is vol tot 100% en houdt dat vast tot
08:00. Het huis haalt zolang van het net, tegen € 0,166." Na het vak is het weer nul op de meter. De tijdlijn, de kaart
en de controles (`_levert_niet` en "volgt de coach niet" slaan een vak over) doen met stand-by hetzelfde als bij
vasthouden met een laadschema; er hangt verder niets aan nul.

**Het laadschema over een herstart.** Wat de coach in de Growatt schreef (`growatt_geschreven`), wanneer
(`growatt_op`, voor `GROWATT_PAUZE`), wanneer het teruggelezen klopte (`growatt_bevestigd`), tot wanneer hij op zijn
stopgrens uit blijft (`growatt_vol_tot`) en hoeveel opdrachten er mislukten, staat sinds v0.285.0 in `batterij:<id>`
van `GeheugenStore` (`_growatt_naar_geheugen`, `_batterij_onthouden`). Tot dan stond het alleen in het geheugen, en na
een herstart:

1. schreef de coach meteen een nieuw schema, ook als het oude er nog in stond en de Growatt al laadde. De cloud weigert
   zo'n opdracht vlak na de opstart vaak ("error_Set Parameter Failure (Code: 10001)");
2. heette het besluit tot het schrijven lukte "nul op de meter", terwijl de Growatt in zijn vak van het net laadde;
3. kwam er "volgt de coach niet (net)", want zonder schema was er geen vak;
4. ging na drie weigeringen "hij laadt niet van het net zoals gepland" naar de telefoon.

In de klantwoning op 20-12-2026 om 23:30, toen de uitrol midden in het netladen herstartte, alle vier.

Nu neemt de nieuwe coach het schema van voor de herstart over (`growatt_hersteld`) en leest hij het na `GROWATT_TERUG`
terug. Zelfde schema is niets schrijven; een ander pas na `GROWATT_PAUZE` vanaf de bewaarde opdracht. Geeft het
teruglezen geen antwoord (de integratie is er na de opstart soms nog niet), dan probeert hij het later, in plaats van
opnieuw te schrijven. Klopt het niet, dan schrijft hij zoals altijd.

**De melding na drie weigeringen** zegt "het vorige blijft staan" (niet naar de telefoon) als de Growatt aantoonbaar
van het net laadt terwijl de coach dat wil: de accu neemt meer dan `VOLGT_NIET_W` op en het huis haalt meer dan dat van
het net. Zonder meter blijft het de melding dat hij niet van het net laadt zoals gepland.

In het virtuele huis (`growatt-herstart-vak`): een herstart om 03:00 midden in het nachtvak, en een cloud die een
kwartier lang elke opdracht weigert. Tot v0.284.0: "nul op de meter" vanaf 03:00, drie geweigerde opdrachten, "volgt
de coach niet en laadt van het net" om 03:10, een ander schema om 03:15 en "levert niets" om 03:33. Nu: niets
geschreven, niets geweigerd, geen melding, en hij laadt door. En `growatt-bihorario` is om 05:05 vol: tot 09:00
vasthouden, daarna nul op de meter. Proef 54 in `test_batterij.py` en 315 in `test_coach.py`.

## Nakijken met een accustand zonder statistiek (v0.286.0)

In de klantwoning met een Growatt deed het nakijken van v0.283.0 niets: de accustand van die integratie heeft geen
`state_class`, dus Home Assistant maakt er geen statistiek van, en de stappen van `_async_batterij_stappen` hadden geen
accustand. `_async_nakijken` sloeg de batterij dan over, elk half uur opnieuw, de hele dag, zonder een regel in het log.
`reviewed` bleef leeg en `net_schaal` werkte nooit. Op 20-12-2026 had de statistiek 0 rijen voor de accustand, terwijl
de recorder hem elke minuut had (21% om 00:00, 94% om 04:00). Universeel: elke accustand zonder `state_class`
(een cloudintegratie, een sjabloonsensor, sommige Modbus-opzetten).

- **Uit de recorder** (`_async_uur_uit_recorder` in coach.py): heeft de statistiek niets voor de accustand, dan het
  gemiddelde per uur uit de toestanden in de recorder, gewogen naar hoe lang elke stand gold (`_tussen`, dus in
  echte tijd over de klokwissel heen), met de stand van vóór het begin erbij. Een toestand die geen getal is telt
  niet. Dezelfde vorm als de statistiek, dus `nakijken` en Opgeleverd opnieuw uitrekenen (`async_herreken_batterij`)
  krijgen hem allebei. De recorder bewaart tien dagen; nakijken gaat over gisteren.
- **Is hij er nergens**, ook niet in de recorder (die is er na een start misschien nog niet): na een half uur opnieuw,
  tot 12:00 (`NAKIJK_TOT_UUR`). Daarna één regel in het log ("niet na te kijken: geen accustand in de statistiek of
  de recorder"), `nagekeken_op` voor die dag, en geen vraag meer aan de recorder. Na de middag heeft nakijken voor
  de komende nacht geen zin meer.

Proef 316 in test_coach.py: het gemiddelde per uur (een stand van vóór middernacht, een kwartier unavailable),
gisteren nagekeken uit de recorder, een recorder die er om 01:05 nog niet is en na een herstart om 01:40 wel, geen
tweede keer na nog een herstart, en zonder accustand tot 12:00 stil en daarna één regel.

## Growatt: een vak dat om 08:00 nog loopt schuift niet door naar vannacht (v0.289.0)

In een klantwoning met een Growatt op 24-12-2026: het netladen van de ochtend liep nog, de stopgrens (49) was om 07:56
op 48% niet gehaald, en het plan wilde voor 08:00 niets meer van het net. `growatt_schema` koos dan het volgende stuk
met netladen, de nacht erna, en met `loopt` (het geschreven vak loopt nu) begon dat vak op nu. Zo werd het schema
{07:45-23:59, 00:00-08:00, 10%}: een vak over alle dure uren, dat zichzelf in stand hield, want het liep. Overdag laadde
de zon de accu met 780 W en ging de rest het net op (2 tot 3 kW), het besluit zei `netladen` tegen € 0,272 terwijl het
plan `nul` zei, en kwam hij overdag op de stopgrens, dan hield `growatt_vol_tot` (het eind van dat vak, morgen 08:00)
het netladen van de nacht erna tegen. Universeel voor elke Growatt met een laadschema.

- **`loopt` alleen in het stuk van nu** (`growatt_schema`): het begin van het vak gaat alleen naar nu als nu in het
  gekozen stuk valt. Een vak met netladen begint nooit vóór zijn stuk. Om 07:56 is het dan het vak van vannacht, aan
  het eind van vazio, en dat schrijft de coach pas `GROWATT_VOORAF` ervoor; het lopende vak gaat om 08:00 uit
  (`verlopen`, v0.174.0).
- **Een vak dat loopt terwijl het plan zijn vak pas later wil** (`_async_growatt`, `los`): eruit, na
  `GROWATT_BESTENDIG`. Het oude vak dekt het nieuwe (`wijkt_af` ziet een vak dat even lang doorloopt als geen
  verschil), dus zonder dit bleef het staan. Dat ruimt ook een schema op dat er van vóór deze versie nog in staat; sinds
  v0.285.0 overleeft dat een herstart.
- **Op de stopgrens niet verder dan het stuk van nu** (`growatt_stuk_eind`): "in dit stuk niet opnieuw" eindigt waar de
  even dure uren van nu eindigen, niet bij het eind van het vak.

Proef 75 in test_batterij.py (om 07:56 zonder netladen voor 08:00: met en zonder `loopt` hetzelfde vak, vannacht; met
netladen voor 08:00 loopt het vak van nu door), proef 317 in test_coach.py (het vak van de klantwoning op 16%: na vijf
minuten uit en de nacht erna 05:00-08:00; na een herstart met dat vak uit het geheugen ook na vijf minuten uit; op de
stopgrens niet opnieuw tot 22:00 en de nacht erna toch netladen. De oude code schreef om 10:47 een vak 10:45-23:59, hield
het ook na de herstart, en had op de stopgrens de nacht erna niets). In het virtuele huis kwam het met de oude code niet
voor: daar wil het plan tot het eind van vazio nog iets van het net, en dan loopt het vak van nu gewoon door.

### Een stopgrens van vóór v0.289.0 uit het geheugen (v0.292.0)

Dezelfde klantwoning, dezelfde dag, nog op v0.288.0: om 16:57 haalde de accu op de zon de stopgrens van 75, het schema
ging uit, en `growatt_vol_tot` werd het eind van het vak, morgen 08:00. Die staat sinds v0.285.0 in het geheugen
(`_BATTERIJ_MOMENTEN`), en de afkapping van v0.289.0 zit alleen in het moment dat hij op de stopgrens komt. Na de
update met zijn herstart kwam dat moment niet meer, dus bleef 08:00 staan, en het plan zette de nacht op stand-by in
plaats van netladen tot 75%.

- **Afkappen na de herstart** (`growatt_vol_nakijken`): een `growatt_vol_tot` uit het geheugen gaat in de eerste ronde
  met een plan voor nu naar het eind van het stuk van nu (`growatt_stuk_eind`), als hij verder ligt. Daarna niet meer:
  in een lopende sessie kapt v0.289.0 hem al af bij het zetten, en elke ronde opnieuw afkappen kan bij een dynamisch
  contract een stuk korter maken dan het was.

Proef 317 in test_coach.py: op de stopgrens om 10:47 met de oude waarde (morgen 08:00) in het geheugen en een herstart om
17:00: daarna tot 22:00, en de nacht erna 05:00-08:00 van het net. De oude code hield 08:00 vast en schreef die nacht
niets. Een stopgrens in het stuk van nu (de nacht, herstart om 04:00) blijft 08:00.

### Vasthouden tot het laadvak begint (v0.293.0)

Een klantwoning in de nacht van 25 op 26-12-2026: het vasthouden in vazio liep, en het plan wilde later in hetzelfde stuk
laden. De coach schreef meteen het laadvak, dat pas later begon. Tot dat begin stond de Growatt buiten elk vak en voedde
hij het huis, in de goedkope uren. Dan zakte de accu, wilde het plan weer vasthouden, en schoof het begin van het laadvak
telkens een kwartier op. Zo kwamen er zestien opdrachten, de cloud weigerde er twee (Code 10001), en er ging 1,2 kWh uit
de accu in de goedkope uren.

- **Het vasthouden blijft tot het laadvak begint.** Staat er vasthouden in de Growatt, en wil het plan in hetzelfde stuk
  (dezelfde `tot`) laden in een vak dat nu nog niet loopt, dan blijft het vasthouden staan. Is het laadvak aan de beurt,
  dan schrijft hij het gewoon.
- Ook als het vasthouden zelf nog niet loopt, als het eerder begint dan het laadvak (`_growatt_begint`) en zijn stopgrens
  bij de accu van nu ligt (minder dan `GROWATT_HOUDEN_KWH` erboven). Met alleen "terwijl het vasthoudvak loopt" ging het
  er in de minuut tussen twee vakken toch uit (23:59, tussen 23:00-23:59 en 00:00-09:00: `_growatt_in_vak` zag geen vak),
  en 's avonds wisselde hij in het virtuele huis tussen 22:31 en 23:00 om de zeven minuten tussen vasthouden vanaf 23:00
  en laden vanaf 05:45.
- Die stopgrens telt: in `growatt-bihorario` stond er vasthouden van 18:00 op 45%, en om 22:30 zat de accu op 19% en wilde
  het plan vanaf 02:00 laden. Zonder die grens bleef dat "vasthouden" staan, laadde de Growatt de hele nacht langzaam op
  10% van 19 naar 56%, met een nieuwe opdracht elk half uur (17 in plaats van 4).
- En alleen als de accu boven de ondergrens zit: dan is er iets om vast te houden. In `growatt-opstart` en
  `growatt-zon-onzeker` zat de accu om 22:30 op 11%, onder de ondergrens van 15, en liet het plan het vasthouden van 21:30
  los voor laden in de ochtend. Bleef het staan, dan laadde een Growatt die niet zelf op de stopgrens stopt de nacht door
  op 10%, met een opdracht elk half uur. Een grens van een halve kWh erboven was te veel: in `growatt-houden-tot-laden`
  zat de accu op 18%, en die 0,35 kWh boven de ondergrens is precies wat er anders in vazio uit ging.

Proef 320 in test_coach.py: vasthouden vanaf 22:00, het plan wil laden vanaf 05:00. Van 00:30 tot 05:10 één opdracht, om
05:00, en ook met een herstart om 01:00. De oude code schreef om 00:30 het laadvak van 05:00. Virtueel
`growatt-houden-tot-laden` (20% om 21:30, twee nachten, een herstart om 23:30 op de tweede): oud zes opdrachten op de tweede
avond en 0,35 kWh uit de accu in vazio, nu één opdracht en 0,01 kWh.

## De laatste procent van de volle beurt maakt de batterij zelf af (v0.290.0)

De eigen woning op 23-12-2026, de volle beurt van het net. Om 14:20:36 op 98% zei het plan stand-by, en de Anker laadde
toch door: 3,5 kW, zakkend naar 1,6 kW, tot hij om 14:30:59 op 100% stond. Dat is wat een volle beurt hoort te doen: de
laatste procent, waarin het BMS de cellen gelijk trekt. De coach rekende 99% al als vol (`VOL_MARGE`), zette om 14:22:36
de laadgrens terug, zag een batterij die van het net laadt terwijl hij stand-by wilde, probeerde het om 14:23:36 opnieuw
met een opdracht om te ontladen, en gaf om 14:30:36 een kritieke melding "volgt de coach niet en laadt van het net", 23
seconden voor 100%. Universeel: elke batterij met de wekelijkse volle beurt die de coach stuurt.

- **Bovenin zelf afmaken** (`VOL_ZELF`, 2 procentpunt onder de laadgrens): in de volle beurt, of tot `VOL_ZELF_MAX` nadat
  hij vol heette, laadt de batterij meer dan `VOLGT_NIET_W` van het net terwijl de coach geen netladen wilde (de vorige
  stand was geen netladen of max laden). Dan volgt hij de coach: `_volgt_niet` zegt geen "net", er komt geen nieuwe
  poging en geen kritiek, en de geschiedenis zegt één keer "laadt zelf de laatste procent tot 100%" (niet op de
  telefoon).
- **Vol pas op de laadgrens**: zolang hij zo zelf bovenin laadt, is de beurt onder de laadgrens niet af. Vol is hij op de
  laadgrens, als het laden onder `VOLGT_NIET_W` zakt, of na `VOL_ZELF_MAX` (30 minuten). Het begin (`vol_zelf_sinds`)
  staat in het geheugen, dus een herstart zet die tijd niet terug.
- **Laadt de coach hem zelf van het net**, dan is 99% vol, zoals altijd. Zo niet, dan kwam in het virtuele huis de beurt
  met laden uit het net uit pas na middernacht af (`batterij-volle-beurt-zonder-net-herstart`), en ging de modus bij
  `batterij-volle-beurt-zelf` vaker heen en weer.

Het virtuele huis: `batterij-volle-beurt-laatste` (een Anker die vanaf 98% zelf met 1 kW doorlaadt tot 100%, wat de
coach ook zegt) en dezelfde met een herstart om 17:03. Met de oude code: vol om 16:56:43 (99%), om 17:00:43 een nieuwe
poging en om 17:07:43 de kritieke melding; nu geen van beide, en één regel in de geschiedenis. Daar laadt de coach hem
op 99% nog zelf, dus de beurt sluit op 99% zoals altijd; het vol op 100% staat in proef 318 in test_coach.py (op 99% met
2 kW en het plan stand-by blijft de laadgrens op 100 tot de accustand 100 zegt; met 200 W, of met netladen van de coach,
vol op 99%; na een half uur toch vol, ook met een herstart na twintig minuten).

### Boven zijn eigen laadgrens, en na Nu vol laden (v0.297.0)

Een klantwoning op 27-12-2026. De bewoner tikte om 21:51 op Nu vol laden (tot 95%, de laadgrens van de Anker). Om 08:16 op
94% was dat klaar, en daarna laadde de Anker zelf door, 2,5 kW van het net, boven zijn eigen laadgrens, tot hij om 08:32 op
100% stond. De coach probeerde het om 08:19 opnieuw en gaf om 08:26 op 96% de kritieke melding "volgt de coach niet". Pas op
99% greep `VOL_ZELF`. Het was de derde keer in drie maanden (27-10, 24-11, 27-12). Waarom de Anker dat doet is niet gemeten.

- **Boven zijn eigen laadgrens is het de batterij zelf.** Staat de accu boven de laadgrens die de klant opgaf
  (`charge_limit`, `soc_max` onder 100), en laadt hij van het net terwijl de coach geen netladen of maximaal laden vraagt,
  dan is dat `VOL_ZELF`: geen nieuwe poging, geen kritiek, één regel in de geschiedenis ("laadt zelf door boven zijn
  laadgrens van 95%"). Hooguit `VOL_ZELF_MAX`; duurt het langer, dan de kritiek zoals altijd.
- **Na Nu vol laden** (`vol_eind`, in het geheugen): Nu vol laden stopt op de laadgrens min `VOL_MARGE` (94%). Een half uur
  daarna telt ook `VOL_ZELF` onder de laadgrens, net als na een volle beurt (`full_at`). De regel zegt dan "laadt na het
  vol laden zelf door".
- Zonder opgegeven laadgrens blijft het zoals het was. Een batterij die midden in de accu niet volgt (60%, of 94% zonder Nu
  vol laden vlak ervoor) krijgt de kritiek zoals altijd.

Proef 323 in test_coach.py (op 96% met een herstart; op 60%; op 97% langer dan een half uur; na Nu vol laden op 94%, en
94% zonder). Virtueel `batterij-laadt-zelf-door` en `-herstart` (een Anker met laadgrens 95 die na Nu vol laden zelf met
2,5 kW doorlaadt tot 100%): oud de kritiek om 10:39, nu één regel om 10:30; van het net evenveel.

