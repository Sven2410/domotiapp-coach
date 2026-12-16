# De berichtenbox en de herinneringen

Uit de eisen van de eigenaar en de werkafspraken in `CLAUDE.md`; die gaan boven alles
hier. Komt er bij een uitgave iets bij over dit onderwerp, schrijf het dan hier.

## Waarom (v0.130.0)

De eigenaar op 18-10-2026: "ik wil een soort berichtenbox met zo'n 1tje wat optelt en dat
je dat kan wegvinken van is gelezen bijvoorbeeld. Berichten zoals denk aan je meterstanden
doorgeven en contract loopt bijna af komen daar in. Ook wil ik een invulveld voor
herinnering meterstanden doorgeven." De bewoner van de eerste woning: "verschillende
looptijden, dus ook een melding van contract bijna verlopen."

## Wat erin komt (`berichten.py`)

Alleen wat de bewoner zelf moet doen; wat de coach meldde en besloot staat onder Meldingen
in de geschiedenis.

- **Meterstanden doorgeven**: de eerste keer op `reminders.meter_date`, daarna elke maand,
  elk kwartaal, elk jaar of eenmalig (`meter_repeat`). De 31e in een kortere maand wordt de
  laatste dag. Het bericht komt op die dag of in de week erna; daarna niet meer.
  **Niet in Portugal** (v0.138.0, `meterstand_bericht` met het land van het contract): daar leest
  de netbeheerder (E-REDES) de slimme meter op afstand, en geeft niemand een stand met laag en
  hoog door. De eigenaar op 19-10-2026: "portugal heeft geen meterstanden dit is iets in
  Nederland." Onder Meldingen staat de groep Herinneringen dan niet, en op het overzicht de kaart
  Je meter niet (`updateMeters_`). Een meter die nog niet op afstand gelezen wordt kan daar wel
  een stand doorgeven, aan E-REDES; daar is de coach niet voor.
- **Een vast contract dat afloopt** (stroom en gas apart): `reminder_days` dagen vooraf
  (standaard 30, `HERINNER_DAGEN`, in te stellen bij de looptijd onder Contract; 0 is
  alleen op de einddatum), en op de einddatum zelf "is afgelopen", tot een week erna.
  Variabel en dynamisch hebben geen einde.
- **De prijscontrole slaat om**: was hij correct en wijkt de opbouw nu af van de all-in
  sensor, dan een bericht, hooguit een per dag. Wie nooit een kloppende opbouw had, ziet
  dat al bij Contract en Voorkeuren.

Elk bericht heeft een sleutel (`meterstanden:2026-11-01`, `contract:stroom:2026-11-10:voor`);
staat die er al, dan komt hij er niet nog eens bij, ook niet na een herstart.

## Hoe

De coach kijkt elke tien minuten (`BERICHTEN_RONDE`) en legt de prijsopbouw eens per uur
naast de all-in sensor (`CONTROLE_RONDE`). Een nieuw bericht gaat in `BerichtenStore`
(storage.py, hooguit `BERICHTEN_MAX`), op de eventbus (`domotiapp_coach_berichten`, te volgen
via `domotiapp_coach/subscribe` met `berichten`), en naar de telefoon en de geschiedenis via
`_async_tell`: het laat iemand iets doen, en dat is wat er naast het verslag naar de
telefoon mag (de eigenaar op 06-09-2026).

Websocket, voor iedereen: `berichten/list`, `berichten/read` (een bericht in `bericht`, of alles zonder; tot v0.256.0 heette dat veld `id`, zie onderaan),
en `reminders/set` voor de herinnering; die zet de bewoner zelf onder Meldingen.

In het paneel een belletje in de kop met het aantal ongelezen berichten (`ongelezen` in
`header.js`, rood bolletje, 9+ boven negen; het getal is een `<i>` omdat de tekst van een
knop in de kop op een smal scherm verdwijnt), en een pop-up met de berichten, nieuwste
bovenaan, met "Gelezen" per bericht en "Alles gelezen" bij twee of meer
(`berichten-sheet.js`).

## Wat gelijk moet blijven

`meterstand_volgende` in berichten.py en `volgendeMeterstand` in views/notifications.js (de
"volgende keer" onder het veld). Proeven: proef 170 in test_coach.py en "de berichtenbox" in
test_rapport.mjs, met dezelfde gevallen.

## Vraag het de DomotiTech Bot: het gesprek, tickets en foto's (v0.220.0)

Sinds v0.223.0 heet dit **Coach Assist** ("Vraag het Coach Assist"). Zie de sectie over de namen hieronder; wat hier
over de bot staat, geldt nu voor Coach Assist.

De eigenaar op 12-11-2026: "Kunnen we niet een soort ticket systeem maken dat klanten aanvraag kunnen doen en ook
gewoon normale vragen kunnen stellen [...] Ik wil het centraal houden dus het moet in een popup komen zoals Vraag het de
DomotiTech Bot snap je? Alles in HA". En: "Lovelace moet een eigen kaart hebben en dat moet hetzelfde zijn in de
coach". Op 13-11-2026, nog voor de uitgave: "Gewoon een vraag stellen over de installatie en echt een ticket aan maken
zijn aparte dingen", met de vragen als één doorlopende chat en een ticket met een soort en een foto.

- **De knop** Vraag het de bot staat in de kop van het paneel, naast Berichten, met een stip zolang er een antwoord
  is dat je nog niet las, in het gesprek en de tickets samen (`ongelezenTickets` in tickets-sheet.js). Het venster
  heeft twee tabbladen: **Vragen**, het gesprek met onderaan het veld, en **Tickets**, de lijst (nieuwste eerst,
  met nummer, soort, stand en tijd), een gesprek per ticket, en Nieuw ticket: Storing of Aanvraag, tekst, en tot vier
  foto's. Tekst is altijd tekst.
- **Het gesprek** is één doorlopende chat per huis, met de vorm van een ticket: `id` 0, soort `vraag`, zonder stand
  of onderwerp. Het bestaat altijd. Een vraag is `reply` op 0, een antwoord `answer` op 0; hoogstens 60 berichten per
  uur per gebruiker. `list` en `subscribe` geven het apart, als `gesprek`, met de laatste 100 berichten.
- **Een ticket** is een storing of een aanvraag, met een nummer per huis dat nooit terugkomt, een onderwerp uit de
  eerste regel (80 tekens), 1 tot 4000 tekens (leeg mag met een foto), hoogstens 20 nieuwe per uur per gebruiker; een
  reactie op een ticket dat klaar was zet het terug op nieuw.
- **Foto's** gaan over HTTP (bijlagen.py): `POST /api/domotiapp_coach/tickets/bijlage` (ingelogd, veld `bestand`,
  jpeg, png of webp, gekeurd op de eerste bytes, hoogstens 10 MB) en `GET .../bijlage/<id>`. Het paneel verkleint vooraf
  tot een JPEG van hoogstens 2000 px en bekijkt ze met een ondertekend pad (`auth/sign_path`). Ze staan in
  `.storage/domotiapp_coach_bijlagen/`, dus ze overleven een herstart en zitten in de back-up; wat na een uur nog aan
  geen bericht hangt gaat weg. Alleen bij tickets, niet in het gesprek.
- **De opslag**: `TicketsStore` in storage.py (`domotiapp_coach.tickets`), na elke wijziging weggeschreven, één
  wijziging tegelijk. Wat een wijziging is staat in tickets.py, dat Home Assistant niet kent.
- **De websocket**, `domotiapp_coach/tickets/`: `list`, `subscribe`, `new`, `reply`, `read` voor elke gebruiker
  (`new` en `reply` niet voor een systeemgebruiker), `answer` en `set_state` alleen voor een beheerder. `subscribe`
  stuurt eerst het gesprek en de tickets met het contract als event, daarna elk ticket dat verandert (het gesprek met
  `id` 0). Een fout komt met een code en een zin in de taal van de installatie.
- **De gebeurtenis** `domotiapp_coach_ticket` bij een vraag, een nieuw ticket, een reactie en een antwoord, met
  `ticket_id`, `bericht_id`, `van`, `soort`, `stand` (leeg bij het gesprek) en `bijlagen` (het aantal foto's).
- **Na een antwoord** een pushmelding naar wie de soort Antwoorden van DomotiTech aan heeft (`tickets` in
  ontvangers.py, standaard aan): "DomotiTech heeft je vraag beantwoord" in het gesprek, "DomotiTech heeft geantwoord op
  je vraag #12" bij een ticket. Tikken opent het dashboard.
- **Het contract** met de kaart van DomotiApp Lovelace is `CONTRACT` in tickets.py (1): toevoegen mag, hernoemen of
  weghalen alleen met een hoger getal. De standen zijn `nieuw`, `in_behandeling`, `bij_beheerder` en `klaar`.

Proef 264 en 265 in test_coach.py; de stip, de lijst, het gesprek en de foto in test_rapport.mjs.

## De namen: COACH en Coach Assist (v0.223.0)

De eigenaar op 13-11-2026 over zijn bedrijfsstructuur: DomotiTech is het bedrijf, DomotiApp de app, **COACH** het
energiemanagementsysteem en **Coach Assist** de digitale hulp. Over de meldingen na een antwoord: "Meldingen boven
moeten niet DomotiTech zijn maar DomotiApp en dan de coach. Niet meer bot". COACH in hoofdletters als naam en titel;
in een gewone zin blijft het "de coach".

- **COACH**: de zijbalk (`PANEL_TITLE`), de kop van het paneel, de naam bij Integraties en in HACS (`manifest.json`,
  `hacs.json`, `strings.json` en de vertalingen), de titel van elke melding van het systeem (`coach.py`, `monitor.py`),
  het rapport en de bestandsnaam van het rapport en het bestand voor Excel.
- **Coach Assist**: de knop en het venster ("Vraag het Coach Assist", Engels "Ask Coach Assist"), de soort in Meldingen
  (Antwoorden van Coach Assist), de afzender van een antwoord, en de pushmelding na een antwoord: titel Coach Assist,
  "Coach Assist heeft je vraag beantwoord" of "Coach Assist heeft geantwoord op ticket #12". Boven het venster staat
  DomotiApp.
- **Een oud antwoord** staat in de opslag met de naam DomotiTech. Het veld blijft zoals het is (`CONTRACT` 1); het
  paneel toont een antwoord met die naam of zonder naam als Coach Assist (`afzender` in tickets-sheet.js). Een nieuw
  antwoord krijgt de naam Coach Assist (`antwoord` in tickets.py).
- **Wat niet verandert**: het domein `domotiapp_coach`, de entiteit-id's, de opdrachten, het event
  `domotiapp_coach_ticket`, de repo en de bestandsnamen. Dat zou installaties breken.
- **De fabrikant van de apparaten bleef tot v0.225.0 DomotiApp Coach.** De kaarten van DomotiApp Lovelace zoeken de
  apparaten van de coach op die naam (`COACH_FABRIKANT`), ook in de apparaatkiezer van hun editors. De uitrol
  installeert coach en lovelace los van elkaar, dus een klant met een oudere lovelace zou die kaarten kwijtraken.
  Omzetten kon pas als elke klant een lovelace had die beide namen kent (0.125.0 of nieuwer); zie hieronder, v0.225.0.
- **Het logo van COACH** (dezelfde dag, "Dat logo moet op alles komen te staan"): een blauwe zeshoekige C met een
  bliksem. Het staat in `frontend/img/coach.png` (`LOGO_URL` in theme.js) voor de kop van het paneel, het venster van
  Coach Assist en het rapport (daar op wit, `jpegVan`), en in `brand/` (`icon.png` en `logo.png` op 256,
  `@2x` op 512) voor Integraties in Home Assistant. Ook bovenaan de README en als `hacs-icon.png`. Het merkteken
  van DomotiTech is uit het paneel. De zijbalk van Home Assistant kent alleen een mdi-icoon; dat blijft
  `mdi:home-lightning-bolt`, al een bliksem.

## Het gesprek zoals WhatsApp (v0.224.0)

De eigenaar op 15-11-2026, nadat een bewoner het vragengesprek een paar keer gebruikte: "kijk even goed hoe whatsapp het
doet. Blokken rechts van je eigen tekst, blokken links van de antwoorden. En duidelijk aangeven of het de gebruiker is met
de naam of de coach snap je", "standaard naar het laatste bericht scrollen, ipv bovenaan beginnen", en "Evt de
historische dagen ingevouwen? Tot een week max".

- **Rechts** staat wat de gebruiker die kijkt zelf schreef (`eigen` in tickets-sheet.js: `user_id` gelijk aan de zijne).
  Een bericht van een bewoner zonder `user_id`, of zonder gebruiker die kijkt, telt als eigen, zoals tot dan.
  **Links** staan Coach Assist en elke huisgenoot, zoals WhatsApp in een groep.
- **De naam** staat boven elk blok, ook boven het eigen. Een antwoord heet Coach Assist (`afzender`), met het logo klein
  ervoor; Coach Assist is wie praat, niet COACH.
- **Een blok** is hoogstens 80% breed: het eigen in de accenttint, links het gewone vlak. De tijd staat klein onderaan in
  het blok (alleen uu:mm); de dag staat in de scheiding.
- **Per dag een scheiding** in het midden (`dagTekst`): "Vandaag", "Gisteren", binnen een week de weekdag met de datum
  ("Vrijdag 13 november"), daarna de datum, met het jaar als dat een ander is.
- **Eerdere dagen in een keuzelijst, alleen in het gesprek (id 0)**. Eerst waren het knoppen per dag; de eigenaar op
  15-11-2026: "Bij datum een dropdown niet zo veel datums laten zien ivm ruimtegebrek".
  - De laatste dag met berichten staat open. Dat is niet per se vandaag: anders zag je bij een stil gesprek niets.
  - Elke dag met een antwoord dat de gebruiker nog niet zag staat ook open.
  - De andere dagen staan bovenaan in één keuzelijst "Eerdere dagen", nieuwste eerst, met het aantal berichten
    ("Gisteren · 3 berichten"). Wat meer dan een week (`GESPREK_DAGEN`) voor het laatste bericht ligt, is daarin één
    keuze "Oudere berichten". Weg is het niet.
  - Een gekozen dag komt op zijn plek in het gesprek, en het gesprek schuift naar het begin ervan. Hij blijft staan tot
    het venster weer opengaat (`gekozenDag_`), ook als er intussen een bericht bijkomt. Alleen vandaag: geen lijst.
  - De keuzelijst en het tekstvak staan op 16 px: met minder zoomt Safari op iOS in zodra je ze aantikt (de
    lovelace-sessie op 15-11-2026).
  - Een ticket is kort: daar alleen de scheiding.
- **Naar onderen** (`naarOnder_`): bij openen, bij een ander tabblad of ticket, en na het eigen bericht. Een antwoord dat
  binnenkomt alleen als het gesprek al (bijna, 40 px) onderaan stond, en na het laden van een foto ook.
  - Tot v0.224.0 opende het venster bovenaan. `paint_` zette `scrollTop` terwijl het gesprek nog verborgen was, en dan
    doet dat niets. Nu scrolt `open()` pas na `openSheet`.

**Gelijk aan de kaart van DomotiApp Lovelace** (`bot-scherm.js`, `bot-logica.js`, lovelace 0.127.0): de zijden, de namen,
de scheiding, wat open staat, de keuzelijst en wanneer hij naar onderen gaat, zoals op 15-11-2026 met die sessie
afgesproken. Het
contract met de kaart verandert er niet door.

Op het scherm nagemeten op 390, 320 en 280 px. De proef "het gesprek zoals WhatsApp" in test_rapport.mjs.

## Het pakket: een grens op vragen en tickets per dag (v0.225.0)

De eigenaar op 15-11-2026: klanten krijgen een abonnement met een grens per dag, "Zo wordt het ook niet overvol en kan
ik alles managen", en "nee elk abbo heeft geen maandlimiet". Voor nieuwe tickets ook: "ook om spammen te voorkomen max
aantal per dag snap je?". En: "ik wil bij de coach assist ook zien welk abbo je hebt". Welke pakketten er zijn en wie
wat heeft, beheert de mini-pc. De coach kent alleen wat hem met `set_plan` gezegd wordt. Er staat geen naam van een
pakket in de code. De afspraak staat in de privénotities, bij de afspraak over de tickets.

- **Wat telt**, per kalenderdag in de tijdzone van Home Assistant:
  - een vraag in het gesprek (`reply` op 0, `van: "klant"`);
  - een nieuw ticket (`new`, storing en aanvraag samen).
  - Een reactie op een ticket telt niet. Er is geen grens per maand.
- **Geteld uit wat er bewaard is** (`pakket_stand` in tickets.py): de berichten in het hele gesprek, niet alleen de
  laatste `GESPREK_MAX`, en `gemaakt` van de tickets. Er is geen eigen teller, dus na een herstart klopt het vanzelf.
  Een tijd in UTC telt op de dag van het huis.
- **`set_plan`**, alleen een beheerder:
  - `naam` (1 tot 40 tekens, of `null`: geen pakket);
  - `vragen_per_dag` en `tickets_per_dag` (1 tot 1000, of `null` voor onbeperkt; `tickets_per_dag` mag ontbreken).
  - Bewaard in `TicketsStore`, onder `pakket`.
- **`list` en `subscribe`** hebben altijd `pakket`: `null`, of `naam`, `vragen_per_dag`, `vragen_vandaag`, `vragen_over`,
  `tickets_per_dag`, `tickets_vandaag`, `tickets_over` en `opnieuw` (de volgende middernacht, met de juiste offset op
  een dag van 23 of 25 uur).
- **Events:** na een vraag en na een nieuw ticket gaat het pakket mee in het event van `subscribe`
  (`{"ticket", "pakket"}`). Na `set_plan` komt een event met alleen `{"pakket"}`. Na een antwoord, gelezen of een stand
  komt er geen pakket mee.
- **Op de grens: de fout `pakket_op`**, met een eigen zin voor vragen en voor tickets. Er is dan niets bewaard (ook
  geen foto vastgemaakt) en er gaat geen gebeurtenis af. Zonder pakket is er geen grens; de 60 berichten en 20 tickets
  per uur per gebruiker blijven.
- **Geen Coach Assist** (`coach_assist` onwaar; de eigenaar: "Dan moet er geen AI assistant in
  zitten etc"): een vraag, een nieuw ticket en een reactie geven de fout `geen_coach_assist`. Er wordt niets bewaard.
  Wat er al was blijft in `list` staan. `coach_assist` mag ontbreken,
  dan is hij waar. **Sinds v0.226.0 wel een storing** (de eigenaar: "Ja zonder care wel een storing melden"): een
  nieuw ticket als storing en een reactie op een ticket kunnen, met de grens `tickets_per_dag` (de mini-pc stuurt er
  dan 3). Een vraag en een aanvraag niet, met de zin "Coach Assist zit niet in je abonnement. Een storing melden kan
  altijd." De knop in de kop heet dan Meld een storing. Het venster heeft dan alleen Tickets, en Nieuw ticket alleen
  Storing, zonder etiket. Contract laat de grens op tickets zien.
- **Het abonnement in het paneel** (de eigenaar: "ja maar ook in de coach zelf"), alleen als er een pakket is:
  - het bovenschrift van het venster wordt de naam als etiket (zonder pakket staat er COACH);
  - een klein etiket naast COACH in de kop, dat op een telefoon net als COACH zelf wegvalt;
  - op Contract een kaart Abonnement, met vragen en tickets per dag en wat er vandaag over is.
- **Het venster:**
  - Onder het veld staat "Nog 7 vragen vandaag", opvallender bij 3 of minder.
  - Op 0 vragen gaat het veld dicht. Eronder komen de zin en een knop "Meld een storing" die Nieuw ticket opent met
    Storing gekozen en de getypte vraag erin.
  - Bij tickets staat "Nog 2 tickets vandaag" naast Nieuw ticket, alleen bij 2 of minder.
  - Op 0 tickets is Nieuw ticket weg, met de zin, en ook "Meld een storing" en Versturen.
  - Na `opnieuw` gaat alles vanzelf weer open, ook zonder bericht van de coach.
  - Gelijk aan de kaart van DomotiApp Lovelace.

Proef 268 in test_coach.py, met een herstart halverwege de dag en middernacht. De proef "het pakket" in
test_rapport.mjs.

## De fabrikant COACH, en nergens meer DomotiApp (v0.225.0)

De eigenaar op 15-11-2026: "de coach staat los snap je? Dus niks van domotiapp namen in de coach".

- **De fabrikant** van de apparaten is nu COACH (tot dan "DomotiApp Coach"). Op 15-11 had elke klant met een coach
  lovelace 0.126.0 of 0.127.0, en lovelace kent sinds 0.125.0 allebei de namen. De identifiers zijn dezelfde, dus het
  blijft hetzelfde apparaat met een nieuwe fabrikant.
- **Het log en de console** zeggen COACH of `[COACH]`.
- **Het bovenschrift** van Coach Assist zegt COACH, of de naam van het abonnement.
- **De technische namen blijven** (`domotiapp_coach`, de repo, id's, events, bestandsnamen), net als het commentaar
  dat over de geschiedenis gaat.
- **De proef** "nergens DomotiApp" in test_rapport.mjs leest elke .js, .py en .json van de integratie zonder
  commentaar. Hij valt om op elke DomotiApp in tekst, behalve een klassenaam.

## Tikken op de melding opent Coach Assist (v0.229.0)

De eigenaar op 15-11-2026: "als ik op de notificatie klik van coach assist gaat hij niet naar de coach toe snap je?
Dan opent hij gewoon HA". In de pushmelding na een antwoord stond `"url": "/"`, de startpagina van Home Assistant.

- **De melding** (`melding_data` in websocket.py) gaat nu naar `/<PANEL_URL_PATH>?coach_assist=<ticket>`, als
  `url` voor iOS en als `clickAction` voor Android. Er gaat ook een `tag` `coach-assist-<ticket>` mee, zodat een nieuw
  antwoord op hetzelfde ticket de oude melding vervangt.
- **Het paneel leest het adres** (`openUitAdres_`) bij het openen, bij een nieuwe route, en bij `location-changed` of
  `popstate`. Dat laatste is voor als de app het paneel hergebruikt terwijl het al open staat. Het haalt eerst de
  parameter weg (`history.replaceState`, zodat verversen het niet opnieuw opent) en opent dan Coach Assist
  (`openOp`).
  - 0 opent Vragen.
  - Een ander nummer opent dat ticket, ook zonder Coach Assist in het abonnement (een storing).
  - Zijn de tickets er nog niet, dan komt het ticket in beeld zodra ze er zijn.
- **Nagemeten** in Chrome op het venster, voor het gesprek, voor een ticket, voor tickets die later binnenkomen, en
  zonder Coach Assist. Of tikken in de app van Home Assistant het paneel zo opent, kan alleen op een echte telefoon.

## Gesloten is gesloten, en tickets opruimen (v0.230.0)

De eigenaar op 15-11-2026: "als een ticket gesloten is moet je niet meer opnieuw kunnen typen en de klant moet ook goed
kunnen zien wat open staat en gesloten is". En: "wanneer worden de tickets verwijderd? Mij lijkt me een dag na gesloten
verwijderen goed?"; op het voorstel (een dag uit het zicht, na 30 dagen de foto's weg, na 90 dagen alles weg) zei hij
"prima".

**Gesloten is gesloten:**
- `reply` en `answer` op een ticket met stand `klaar` geven de fout `ticket_gesloten`, met "Dit ticket is gesloten.
  Is het er weer? Maak dan een nieuw ticket." Er wordt niets bewaard en er gaat geen gebeurtenis af. Tot v0.230.0
  ging een reactie het ticket terug op `nieuw` zetten.
- Een beheerder kan het ticket weer openen met `set_state`. Het vragengesprek sluit niet.
- Bij het sluiten komt de tijd in het ticket (`gesloten`), via `set_state` of een antwoord met stand `klaar`. Bij
  heropenen gaat die weer weg. Een ticket dat al gesloten was zonder die tijd, telt vanaf `bijgewerkt`
  (`gesloten_sinds`).

**In het venster**, gelijk aan de kaart van lovelace 0.129.0:
- Tickets staan in twee groepen. Bovenaan "Open · n". Daaronder "Gesloten · n", ingeklapt, behalve als er een antwoord
  in staat dat de gebruiker nog niet las, of als hij de groep zelf openklapte. Gesloten rijen zijn wat minder
  opvallend.
- Per ticket staat er een etiket: Open (accent) bij `nieuw`, In behandeling (`--dac-warn`) bij `in_behandeling`,
  `bij_beheerder` en een onbekende stand, en Gesloten (grijs) bij `klaar`.
- Een gesloten ticket is om terug te lezen, zonder veld om te typen. In plaats daarvan staat er "Dit ticket is
  gesloten. Is het er weer? Maak een nieuw ticket." met een knop Nieuw ticket, met de soort van het gesloten ticket
  al gekozen en de getypte tekst erin. Op de grens van het pakket staat die knop er niet.
- Bij de fout `ticket_gesloten` blijft de getypte tekst staan (`ticketGesloten`).

**Opruimen** (`opruimen_gesloten` in tickets.py, `async_opruimen` in bijlagen.py, elk uur en één keer bij het starten):
- Een ticket dat langer dan een dag gesloten is, staat niet meer in `list` en `subscribe`, maar blijft in de opslag.
  Een beheerder ziet het nog met `list` en `oud: true`.
- Na 30 dagen gesloten gaan de foto's weg, uit de opslag en van de schijf. Het bericht krijgt `bijlagen_weg: true`, en
  het venster zegt "Foto verwijderd".
- Na 90 dagen gesloten gaat het hele ticket weg.
- Van het vragengesprek gaan berichten ouder dan 90 dagen weg.
- Een open ticket en zijn foto's gaan nooit weg. Wat er weg is, staat met de aantallen in het log, zonder tekst van
  klanten.

Proef 271, met de grenzen, een herstart en heropenen. De proef "gesloten is gesloten" in test_rapport.mjs.

**Elk uur, ook echt (v0.239.0).** Tot v0.239.0 liep de ronde van elk uur nooit. `async_register` gaf een gewone
`lambda` aan `async_track_time_interval`, en zo'n functie (geen coroutine, geen `@callback`) draait Home Assistant in een
thread van de executor. Daar weigert hij `hass.async_create_task`. In een klantwoning stond daardoor van 17 tot
18-11-2026 elk uur "calls hass.async_create_task from a thread other than the event loop" in het systeemlog, plus
"coroutine 'async_opruimen' was never awaited". Er werd alleen opgeruimd bij een start van Home Assistant: losse foto's
na een uur, en de foto's en tickets na 30 en 90 dagen. Dat een gesloten ticket na een dag uit `list` gaat, rekent
`lijst` in tickets.py zelf uit, en dat werkte wel.

- Nu is het een coroutinefunctie (`_elk_uur`), die Home Assistant zelf op de lus draait.
- Het harnas (`tests/harnas.py`) doet net als Home Assistant. `@callback` merkt een functie, en `async_track_time_interval`
  en `async_call_later` weigeren een functie die geen coroutinefunctie en geen `@callback` is. Zo valt een volgende
  klok in een thread al in de proeven op, in elk bestand dat het harnas gebruikt.
- Proef 277 zet de klok van bijlagen.py, draait de ronde zoals Home Assistant dat doet en ziet een ticket van 91
  dagen dicht weggaan. Daarnaast leest hij de bron: nergens een `lambda` met `async_create_task`. Met de oude lambda
  vallen vier controles om.

## Elke melding opent de plek waar je er iets mee doet (v0.232.0)

De eigenaar op 16-11-2026: "Ja ik wil werkende klikbare meldingen. Ook als ik de melding krijg van de coach van zet je
percentage van je auto in de coach dat wil ik ook kunnen doen". Sinds v0.229.0 deed alleen de melding van Coach Assist
dat. Elke andere melding ging naar de startpagina van Home Assistant.

- **Elke pushmelding** (`_async_versturen` in coach.py, de aansluiting in monitor.py) krijgt `data` met `url` (iOS) en
  `clickAction` (Android). Die maakt `melding_data` in ontvangers.py, dat Home Assistant niet kent.
  - Zonder plek gaat de melding naar het tabblad Meldingen.
  - Een melding over een apparaat opent de kaart van dat apparaat op het overzicht: `/<paneel>/overzicht?apparaat=<id>`.
    Elke `_async_tell` in een functie die het apparaat kent, geeft `plek=self._plek(device)` mee. Een besluit gaat
    naar zijn apparaat.
  - De aansluiting gaat naar het overzicht, met de tag `coach-aansluiting`.
- **De vraag naar de accustand** (`_async_ask_soc`) gaat naar `...?apparaat=<paal>&accustand=<auto>`, met de tag
  `coach-accustand-<paal>`, zodat een nieuwe vraag de oude vervangt.
  - Het paneel (`openUitAdres_`, `apparaatUitAdres`) haalt de parameters uit het adres. Het overzicht (`toonApparaat`)
    kiest dan de kaart, brengt hem in beeld en opent het veld met de cursor erin. Dat veld blijft staan tot er een
    stand is doorgegeven (`socVraag_`).
  - In de melding staan knoppen (`accu_acties`): 20, 50 en 80%, en Zelf invullen. Op iOS is dat een veld
    (`behavior: textInput`); Android laat er drie zien, de knoppen.
- **De knop in de melding** komt binnen via `mobile_app_notification_action` (`_async_actie`, aangemeld in
  `async_start`, dus na elke start van Home Assistant). Die zet de stand met `async_accustand`, net als het veld op de
  kaart, en stuurt "De accustand van {auto} staat op {procent}%." terug.
  - Alleen voor een paal en een auto die de coach kent (ook een gastauto), en een getal van 0 tot 100.
  - Wie de knop indrukte, ziet Home Assistant niet in de actie. Daarom telt alleen of de paal en de auto bestaan.

Proef 273, en de proef "elke melding opent de plek" in test_rapport.mjs. Of tikken en de knoppen werken in de app,
kan alleen op een echte telefoon.


## Coach Assist is bezig: drie bewegende puntjes (v0.243.0)

De eigenaar op 25-11-2026: "Laat ook zien dat een bericht in behandeling is met 3 puntjes die bewegen etc anap je? Zo
weet de klant dat je aan het nadenken bent etc". Het doorgeven van een vraag gaat binnen een minuut, het uitzoeken in de
metingen kost twee tot tien minuten, en in die tijd zag de klant niets.

- **Het veld `bezig`** op het gesprek (id 0) en op een ticket: `{"sinds", "tot"}`, met tijdzone. Toegevoegd binnen
  `CONTRACT` 1.
- **Zetten:** `domotiapp_coach/tickets/busy` met `ticket_id` en `minuten` (standaard 15, hoogstens 120; 0 haalt het
  weg). Alleen een beheerder, zoals `answer`. Het ticket gaat meteen naar `subscribe`. Er komt geen gebeurtenis
  `domotiapp_coach_ticket` (er is geen bericht) en geen pushmelding. Een gesloten ticket kan niet (`ticket_gesloten`).
- **Weg:** bij elk antwoord van Coach Assist (`antwoord` in tickets.py), en met `minuten` 0.
- **Verlopen:** na `tot` geldt het niet meer, ook zonder antwoord en na een herstart. Het blijft in de opslag staan,
  maar `voor_buiten` en `lijst` laten een verlopen `bezig` weg. Zo blijven de puntjes nooit hangen.
- **Het paneel** (`bezigNu` en `gesprekHtml` in tickets-sheet.js): onderaan het gesprek of ticket een bubbel aan de kant
  van Coach Assist, met zijn naam en logo en drie puntjes die om de beurt opveren. Met `prefers-reduced-motion` staan
  ze stil. Voor een schermlezer `role="status"` met "Coach Assist is bezig". `tot` is een echt moment, dus naast
  `Date.now()` en niet naast de klok van het huis. Verloopt hij terwijl het venster open is, dan tekent het venster
  zichzelf op dat moment opnieuw.

De kaart van Coach Assist in DomotiApp Lovelace leest hetzelfde veld, en `venster/klantenbot.py` zet `busy` zodra er
een vraag binnenkomt. Proef 281 in test_coach.py en de proef "Coach Assist bezig" in test_rapport.mjs. Niet op een
echt scherm bekeken.

## Een bericht als gelezen markeren werkt (v0.256.0)

In een klantwoning stond op 01-12-2026 om 09:14 in het systeemlog: `expected None or str at 'id'. Got 71
(invalid_format)`. `berichten/read` nam het bericht in het veld `id`, en `id` is het nummer van het websocketbericht
zelf: Home Assistant zet daar zijn eigen getal overheen (`BASE_COMMAND_MESSAGE_SCHEMA`). Het schema weigerde dat getal,
dus elke aanroep mislukte, met en zonder bericht. Sinds v0.130.0 raakte geen enkel bericht in het belletje gelezen, en
"alles gelezen" deed ook niets. De kaarten van lovelace roepen het commando niet aan; de aanroeper was het paneel
(`berichtGelezen_` in domotiapp-coach-panel.js).

Het veld heet nu `bericht`. Proef 290 in test_coach.py roept het commando aan zoals Home Assistant het doorgeeft (met
zijn eigen nummer in `id`), en leest websocket.py: geen enkel commando heeft nog een eigen `id` bovenaan zijn schema.
Genest, in een auto, apparaat of groep, mag het wel. Niet in het echt beproefd.


## "De coach mag dit apparaat aansturen" uit of aan: één regel in de geschiedenis (v0.264.0)

In een klantwoning ging op 29-11-2026 het vinkje van de thuisbatterij om 19:48 uit en om 20:15 weer aan. De coach liet de
batterij los en nam hem weer over, en zei het geen van beide keren. Achteraf wist niemand meer wie het vinkje omzette.
De eigenaar op 02-12-2026: ja, één regel in de geschiedenis, niet op de telefoon.

- Bij het opslaan van de instellingen (`settings/set` in websocket.py) legt `async_mag_sturen` in coach.py de lijst van
  voor naast die van na: "De coach mag {naam} niet meer sturen." of "De coach mag {naam} nu sturen.", met "Gezet door
  {wie}." als Home Assistant de naam van de gebruiker geeft. Tikken gaat naar de kaart van het apparaat.
- Een nieuw apparaat en een opstart geven geen regel. Wat voor en na is staat op schijf, dus een herstart verandert er
  niets aan. Proef 295 in test_coach.py.

## Een bericht met een knop Overnemen, en een gasmeter zonder gasprijs (v0.277.0)

Een bericht kan een voorstel dragen (`actie` in berichten.py, `action` in de opslag): de knop **Overnemen** zet het, via
`domotiapp_coach/berichten/accept`, en markeert het bericht gelezen. De server zet alleen wat de coach zelf in het
bericht zette, niets uit het verzoek. Voor nu één soort: de grens voor het net van een boiler bij een andere gasprijs
(`boiler_grens`, docs/boiler.md). Een gasmeter zonder gasprijs geeft één bericht "Vul je gasprijs in" met een knop naar
Contract (`gasprijs`); zodra er een prijs staat, markeert de coach hem gelezen (`async_read_sleutel`).
