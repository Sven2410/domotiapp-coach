/** Het Engels van een deel van het paneel (v0.139.0); zie docs/taal.md. */
export const CONTRACT = {
  // tarifas.js: de tijdvakken, met de Portugese naam tussen haakjes zoals op de factuur.
  "Enkel (simples)": "Single rate (simples)",
  "Daluren (vazio)": "Off-peak (vazio)",
  "Buiten de daluren (fora do vazio)": "Peak hours (fora do vazio)",
  "Normaal (cheias)": "Standard (cheias)",
  "Piek (ponta)": "Peak (ponta)",

  // views/editor-base.js: de opslaanbalk en de meldingen van elk bewerkscherm.
  "Je bent geen beheerder in Home Assistant, dus je kunt dit wel bekijken maar niet opslaan.":
    "You are not an administrator in Home Assistant, so you can view this but not save it.",
  "Ongedaan maken": "Undo",
  "Opslaan": "Save",
  "Sluiten": "Close",
  "Niet-opgeslagen wijzigingen": "Unsaved changes",
  "Opslaan…": "Saving…",
  "Opgeslagen": "Saved",
  "Opslaan mislukt: {fout}": "Saving failed: {fout}",

  // opbouw.js: zo komt je prijs tot stand.
  "Opslag van je leverancier": "Supplier markup",
  "Vergoeding van je leverancier": "Supplier export fee",
  "Terugleverkosten": "Export costs",
  "Bonus": "Bonus",
  "je leverancier": "your supplier",
  "Je saldeert niet volgens de instellingen. Tot 1 januari 2027 krijg je over wat je teruglevert, tot aan je eigen verbruik, ook de energiebelasting en btw terug. Klopt dat bij jou, zet dan bij Contract \"Je levert nog gesaldeerd terug\" aan.":
    "According to the settings you have no net metering. Until 1 January 2027 you also get the energy tax and VAT back on what you export, up to your own consumption. If that applies to you, turn on \"You still have net metering\" under Contract.",
  "Je terugleverkosten zijn een vast bedrag per jaar, in schalen. Wat je schaal kost staat in Historie, per dag.":
    "Your export costs are a fixed amount per year, in bands. What your band costs is shown in History, per day.",
  "Je leverancier rekent terugleverkosten alleen over wat er na salderen overblijft: een gesaldeerde kWh kost niets.":
    "Your supplier only charges export costs on what is left after net metering: a net metered kWh costs nothing.",
  "Je leverancier rekent geen terugleverkosten.": "Your supplier charges no export costs.",
  "{van} tot {tot} kWh": "{van} to {tot} kWh",
  "vanaf {van} kWh": "from {van} kWh",
  "het einde": "the end",
  "Tot {datum} naar verwachting {kwh} kWh teruglevering: de schaal van {vak}, € {bedrag} per jaar.":
    "Until {datum} an expected {kwh} kWh of export: the band of {vak}, € {bedrag} per year.",
  "Zonder je thuisbatterij {kwh} kWh: {vak}, € {bedrag} per jaar.":
    "Without your home battery {kwh} kWh: {vak}, € {bedrag} per year.",
  "Elke kWh die je minder teruglevert scheelt nu {bedrag}, dus gebruikt de coach je zon liever zelf.":
    "Every kWh you export less now saves {bedrag}, so the coach would rather use your solar at home.",
  "Nog niet uit te rekenen of je over je afrekenperiode meer teruglevert dan je afneemt: de meter heeft geen metingen van dezelfde weken vorig jaar. De coach rekent tot dan met salderen.":
    "It cannot be worked out yet whether you export more than you import over your billing period: the meter has no readings from the same weeks last year. Until then the coach calculates with net metering.",
  "het begin van je afrekenperiode": "the start of your billing period",
  "Sinds {sinds} nam je {afname} af en leverde je {terug} terug. Tot 1 januari 2027 komt daar naar verwachting {afname_rest} afname en {terug_rest} teruglevering bij, zoals in dezelfde weken vorig jaar.":
    "Since {sinds} you imported {afname} and exported {terug}. Until 1 January 2027 an expected {afname_rest} of import and {terug_rest} of export will be added, as in the same weeks last year.",
  "Je levert meer terug dan je afneemt, dus een kWh extra naar het net krijgt de vergoeding na saldering.":
    "You export more than you import, so an extra kWh to the grid gets the export tariff after net metering.",
  "Alles wat je teruglevert valt dus weg tegen inkoop.": "So everything you export is netted against import.",
  "Teruglevering vanaf 1 januari 2027": "Export from 1 January 2027",
  "Terugleververgoeding": "Export tariff",
  "Per teruggeleverde kWh": "Per exported kWh",
  "Dan stopt salderen, en geldt dit voor alles wat je teruglevert.":
    "Net metering then ends, and this applies to everything you export.",
  "Vaste terugleververgoeding": "Fixed export tariff",
  "All-in prijs (je saldeert)": "All-in price (you have net metering)",
  "Kale marktprijs": "Bare market price",
  "Energiebelasting, terug omdat je saldeert": "Energy tax, back because you have net metering",
  "{opslag}, ook terug": "{opslag}, also back",
  "{bonus} {procent}%, overdag": "{bonus} {procent}%, during the day",
  "{bonus} {procent}%, alleen overdag: nu niet": "{bonus} {procent}%, only during the day: not now",
  "Samen, zonder btw": "Subtotal, excluding VAT",
  "Btw {procent}%": "VAT {procent}%",
  "Niet te controleren: een vaste of variabele prijs staat in je contract, en er is geen sensor om hem mee te vergelijken.":
    "Cannot be checked: a fixed or variable price is set in your contract, and there is no sensor to compare it with.",
  "De ingevoerde gegevens zijn correct. Nagerekend over {n} kwartieren.":
    "The details you entered are correct. Checked over {n} quarter hours.",
  "De ingevoerde gegevens zijn correct. Nagerekend over {n} uur.":
    "The details you entered are correct. Checked over {n} hours.",
  "Dit klopt niet: de opbouw komt elk kwartier {bedrag} hoger uit dan {leverancier} zegt. Dat zit in een bedrag per kWh: kijk de energiebelasting en de {opslag} na.":
    "This is not right: every quarter hour the breakdown comes out {bedrag} higher than {leverancier} says. That is in an amount per kWh: check the energy tax and the {opslag}.",
  "Dit klopt niet: de opbouw komt elk kwartier {bedrag} lager uit dan {leverancier} zegt. Dat zit in een bedrag per kWh: kijk de energiebelasting en de {opslag} na.":
    "This is not right: every quarter hour the breakdown comes out {bedrag} lower than {leverancier} says. That is in an amount per kWh: check the energy tax and the {opslag}.",
  "Dit klopt niet: de opbouw komt elk uur {bedrag} hoger uit dan {leverancier} zegt. Dat zit in een bedrag per kWh: kijk de energiebelasting en de {opslag} na.":
    "This is not right: every hour the breakdown comes out {bedrag} higher than {leverancier} says. That is in an amount per kWh: check the energy tax and the {opslag}.",
  "Dit klopt niet: de opbouw komt elk uur {bedrag} lager uit dan {leverancier} zegt. Dat zit in een bedrag per kWh: kijk de energiebelasting en de {opslag} na.":
    "This is not right: every hour the breakdown comes out {bedrag} lower than {leverancier} says. That is in an amount per kWh: check the energy tax and the {opslag}.",
  "Dit klopt niet: de opbouw wijkt tot {bedrag} af van wat {leverancier} zegt, en niet elk uur even veel. Kijk de btw na, en of je leverancier per uur of per kwartier rekent.":
    "This is not right: the breakdown differs by up to {bedrag} from what {leverancier} says, and not by the same amount every hour. Check the VAT, and whether your supplier charges per hour or per quarter hour.",
  "Niet te controleren: bij de marktprijs staat dezelfde sensor als bij de all-in prijs. Kies een kale marktprijs, zoals de ingebouwde Nord Pool.":
    "Cannot be checked: the market price uses the same sensor as the all-in price. Choose a bare market price, such as the built-in Nord Pool.",
  "Niet te controleren: er is geen all-in sensor van {leverancier} om mee te vergelijken. De coach rekent met de kale marktprijs plus de bedragen hierboven.":
    "Cannot be checked: there is no all-in sensor from {leverancier} to compare with. The coach calculates with the bare market price plus the amounts above.",
  "Niet te controleren: er is geen kale marktprijs (zoals de ingebouwde Nord Pool). Zonder kan de coach je prijs niet nagaan, en valt hij niet terug als je leverancier wegvalt.":
    "Cannot be checked: there is no bare market price (such as the built-in Nord Pool). Without it the coach cannot verify your price, and has nothing to fall back on if your supplier drops out.",
  "Nog niet te controleren: de twee sensoren hebben nog geen uur samen. Kijk over een uur nog eens.":
    "Cannot be checked yet: the two sensors do not have an hour in common. Look again in an hour.",
  "De opbouw wordt opgehaald.": "Fetching the breakdown.",
  "Stroom": "Electricity",
  "All-in prijs, zoals in je contract": "All-in price, as in your contract",
  "niet ingevuld": "not filled in",
  "Teruglevering (je saldeert: je inkoopprijs min de kosten)": "Export (you have net metering: your import price minus the costs)",
  "Teruglevering (vergoeding min de kosten)": "Export (tariff minus the costs)",
  "onbekend": "unknown",
  "Inkoop nu ({van} tot {tot})": "Import now ({van} to {tot})",
  "Inkoop nu": "Import now",
  "Kale marktprijs, gemiddelde van {n} {blokken}": "Bare market price, average of {n} {blokken}",
  "vier": "four",
  "kwartieren": "quarter hours",
  "blokken": "blocks",
  "Energiebelasting": "Energy tax",
  "All-in": "All-in",
  "Wat {leverancier} zegt": "What {leverancier} says",
  "All-in, van {leverancier}": "All-in, from {leverancier}",
  "Inkoop": "Import",
  "Er is nu geen prijs: de sensoren geven niets voor dit moment.": "There is no price right now: the sensors give nothing for this moment.",
  "Teruglevering nu": "Export now",
  "Het vaste bedrag uit je contract.": "The fixed amount from your contract.",
  "Niet te controleren: {leverancier} geeft de terugleverprijs niet door. Zo rekent de coach.":
    "Cannot be checked: {leverancier} does not pass on the export price. This is how the coach calculates.",
  "Teruglevering": "Export",
  "Onbekend: er is nu geen all-in prijs.": "Unknown: there is no all-in price right now.",
  "Onbekend: zonder kale marktprijs weet de coach niet wat teruglevering opbrengt, en kan een thuisbatterij niet handelen.":
    "Unknown: without a bare market price the coach does not know what export earns, and a home battery cannot trade.",
  "Daluren doordeweeks van 00:00 tot 07:00, op zaterdag het grootste deel van de dag en op zondag de hele dag, in de tijd van Portugal.":
    "Off-peak on weekdays from 00:00 to 07:00, most of the day on Saturday and all day on Sunday, in Portuguese time.",
  "Daluren elke dag van 22:00 tot 08:00, in de tijd van Portugal.": "Off-peak every day from 22:00 to 08:00, in Portuguese time.",
  "{energia} + IEC {iec}, plus {iva} IVA": "{energia} + IEC {iec}, plus {iva} IVA",
  "{naam}, nu: {som}": "{naam}, now: {som}",
  "Teruglevering: nog niet ingevuld, dus weet de coach niet wat het opbrengt. In Portugal is er geen salderen.":
    "Export: not filled in yet, so the coach does not know what it earns. There is no net metering in Portugal.",
  "Teruglevering: niet verkocht, dus niets. In Portugal is er geen salderen.":
    "Export: not sold, so nothing. There is no net metering in Portugal.",
  "Teruglevering: {bedrag} per kWh, uit je verkoopcontract. In Portugal is er geen salderen.":
    "Export: {bedrag} per kWh, from your sales contract. There is no net metering in Portugal.",
  "Teruglevering: een deel van de OMIE-prijs van dat moment. In Portugal is er geen salderen.":
    "Export: a share of the OMIE price at that moment. There is no net metering in Portugal.",
  "potência {bedrag} per dag": "potência {bedrag} per day",
  "diensten {bedrag} per maand": "services {bedrag} per month",
  "Stroom in Portugal": "Electricity in Portugal",
  "Vaste kosten, zonder IVA en niet in de sturing: {kosten}.": "Fixed costs, excluding IVA and not used by the coach: {kosten}.",
  "Bevestigd door {naam} op {datum}.": "Confirmed by {naam} on {datum}.",
  "Bevestigd door {naam}.": "Confirmed by {naam}.",
  "Bevestigd op {datum}.": "Confirmed on {datum}.",
  "Bevestigd.": "Confirmed.",
  "Er is iets veranderd sinds de vorige bevestiging. Kijk het na en bevestig opnieuw.":
    "Something has changed since the last confirmation. Check it and confirm again.",
  "Nog niet bevestigd.": "Not confirmed yet.",

  // views/contract.js: het scherm Contract.
  "vast": "fixed",
  "variabel": "variable",
  "dynamisch": "dynamic",
  "{van} tot {tot}": "{van} to {tot}",
  "nu": "now",
  "stroom": "electricity",
  "gas": "gas",
  "water": "water",
  "Vanaf {datum} is er geen afgeronde beurt met een vaste prijs.": "From {datum} there is no completed session with a fixed price.",
  "Vanaf {datum}, {n} beurt: betaald was {betaaldVoor} en wordt {betaaldNa}, bespaard was {bespaardVoor} en wordt {bespaardNa}.":
    "From {datum}, {n} session: paid goes from {betaaldVoor} to {betaaldNa}, saved from {bespaardVoor} to {bespaardNa}.",
  "Vanaf {datum}, {n} beurten: betaald was {betaaldVoor} en wordt {betaaldNa}, bespaard was {bespaardVoor} en wordt {bespaardNa}.":
    "From {datum}, {n} sessions: paid goes from {betaaldVoor} to {betaaldNa}, saved from {bespaardVoor} to {bespaardNa}.",
  "{n} beurt met een dynamische prijs blijft zoals hij was.": "{n} session with a dynamic price stays as it was.",
  "{n} beurten met een dynamische prijs blijven zoals ze waren.": "{n} sessions with a dynamic price stay as they were.",
  "Overgenomen.": "Applied.",
  "Per kWh, over alles wat je teruglevert": "Per kWh, on everything you export",
  "Per kWh, alleen over wat er na salderen overblijft": "Per kWh, only on what is left after net metering",
  "Een vast bedrag per jaar, in schalen": "A fixed amount per year, in bands",
  "Geen terugleverkosten": "No export costs",
  "Hoe rekent je leverancier terugleverkosten?": "How does your supplier charge export costs?",
  "De tabel van je leverancier: vanaf hoeveel kWh teruglevering over je afrekenperiode een schaal geldt, en wat hij per jaar kost met btw. Onder de eerste schaal kost het niets. Een kWh extra kost dan niets; het bedrag staat in Historie per dag.":
    "Your supplier's table: from how many kWh of export over your billing period a band applies, and what it costs per year including VAT. Below the first band it costs nothing. An extra kWh then costs nothing; the amount is shown in History per day.",
  "Vanaf (kWh)": "From (kWh)",
  "Per jaar (€)": "Per year (€)",
  "Schaal toevoegen": "Add band",
  "De schalen gelden tot": "The bands apply until",
  "Leeg is de hele afrekenperiode. Stoppen de vaste terugleverkosten op 1 januari 2027, zoals bij veel leveranciers, vul dan die datum in: dan telt de teruglevering tot die dag voor de schaal.":
    "Empty means the whole billing period. If the fixed export costs stop on 1 January 2027, as with many suppliers, enter that date: export up to that day then counts towards the band.",
  // De soorten uit SOORTEN in leveranciers.js, getoond als knoppen op dit scherm.
  "Vast": "Fixed",
  "Eén prijs voor de hele looptijd.": "One price for the whole term.",
  "Variabel": "Variable",
  "De leverancier past de prijs aan, maandelijks opzegbaar.": "The supplier adjusts the price, cancellable monthly.",
  "Per uur of kwartier de marktprijs, maandelijks opzegbaar.": "The market price per hour or quarter hour, cancellable monthly.",
  "Andere leverancier": "Other supplier",
  "Geen eerdere contracten.": "No previous contracts.",
  "Eerder contract": "Previous contract",
  "Dynamisch": "Dynamic",
  "Contract": "Contract",
  "Wat je energie kost": "What your energy costs",
  "Per energiebron je contract van nu en wat je eerder had. De coach rekent met je stroomcontract; gas en water zijn voor de historie en het rapport.":
    "Your current contract and your previous ones, per energy source. The coach calculates with your electricity contract; gas and water are for the history and the report.",
  "Je installateur vult je contract in. Kijk hieronder of je stroomprijs klopt met de app of site van je leverancier, en bevestig hem. Klopt er iets niet, laat het je installateur dan weten.":
    "Your installer fills in your contract. Check below whether your electricity price matches your supplier's app or website, and confirm it. If something is wrong, let your installer know.",
  "Mijn huidige stroomcontract": "My current electricity contract",
  "Land": "Country",
  "Nederland": "Netherlands",
  "Soort contract": "Contract type",
  "Leverancier": "Supplier",
  "Mijn contract is ingegaan op": "My contract started on",
  "Mijn contract loopt af op": "My contract ends on",
  "Alleen bij een vast contract. Variabel en dynamisch zijn maandelijks opzegbaar.":
    "Only for a fixed contract. Variable and dynamic can be cancelled monthly.",
  "Herinner me zoveel dagen vooraf": "Remind me this many days before",
  "Bijvoorbeeld EDP Comercial": "For example EDP Comercial",
  "Eén prijs, de hele dag.": "One price, all day.",
  "Daluren (vazio) en de rest.": "Off-peak (vazio) and the rest.",
  "Daluren, normaal (cheias) en piek (ponta).": "Off-peak, standard (cheias) and peak (ponta).",
  "Elke dag hetzelfde, daluren van 22:00 tot 08:00.": "The same every day, off-peak from 22:00 to 08:00.",
  "Doordeweeks daluren van 00:00 tot 07:00, in het weekend meer.": "Off-peak on weekdays from 00:00 to 07:00, more at the weekend.",
  "Staat op je factuur. De tijden zijn die van Portugal.": "Shown on your invoice. The times are Portuguese time.",
  "Prijs (€ per kWh)": "Price (€ per kWh)",
  "Daluren, vazio (€ per kWh)": "Off-peak, vazio (€ per kWh)",
  "Buiten de daluren, fora do vazio (€ per kWh)": "Peak hours, fora do vazio (€ per kWh)",
  "Normaal, cheias (€ per kWh)": "Standard, cheias (€ per kWh)",
  "Piek, ponta (€ per kWh)": "Peak, ponta (€ per kWh)",
  "De prijs na korting en zonder belastingen, zoals in de tabel van je contract (preço a pagar).":
    "The price after discount and excluding taxes, as in the table of your contract (preço a pagar).",
  "Meestal 23%. Alleen de eerste 200 kWh per 30 dagen vallen onder 6%, en alleen bij hooguit 6,9 kVA. Wat de coach verschuift valt daarboven.":
    "Usually 23%. Only the first 200 kWh per 30 days fall under 6%, and only up to 6.9 kVA. What the coach shifts falls above that.",
  "De belasting op elektriciteit: € 0,001 in 2026.": "The tax on electricity: € 0.001 in 2026.",
  "Teruglevering (excedentes)": "Export (excedentes)",
  "Niet verkocht": "Not sold",
  "Wat je teruglevert brengt niets op.": "What you export earns nothing.",
  "Vaste prijs": "Fixed price",
  "Een verkoopcontract met een prijs per kWh.": "A sales contract with a price per kWh.",
  "OMIE-prijs": "OMIE price",
  "Een deel van de marktprijs, zoals bij EDP.": "A share of the market price, as with EDP.",
  "In Portugal is er geen salderen.": "There is no net metering in Portugal.",
  "Prijs per teruggeleverde kWh (€)": "Price per exported kWh (€)",
  "Deel van de OMIE-prijs (%)": "Share of the OMIE price (%)",
  "EDP betaalt 75%.": "EDP pays 75%.",
  "Potência (€ per dag, zonder IVA)": "Potência (€ per day, excluding IVA)",
  "Diensten (€ per maand)": "Services (€ per month)",
  "Zoals EDP Smart. Vaste kosten staan er voor het overzicht; de coach stuurt er niet op.":
    "Such as EDP Smart. Fixed costs are shown for the overview; the coach does not act on them.",
  "All-in prijs (€ per kWh)": "All-in price (€ per kWh)",
  "Inclusief energiebelasting, opslag en btw, zoals op je contract.": "Including energy tax, supplier markup and VAT, as on your contract.",
  "Terugleververgoeding (€ per kWh)": "Export tariff (€ per kWh)",
  "Wat je krijgt voor wat je teruglevert boven je eigen verbruik.": "What you get for what you export beyond your own consumption.",
  "Terugleverkosten (€ per kWh)": "Export costs (€ per kWh)",
  "Wat je leverancier per teruggeleverde kWh rekent. Rekent hij een vast bedrag per jaar in schalen, kies dat hierboven.":
    "What your supplier charges per exported kWh. If it charges a fixed amount per year in bands, choose that above.",
  "Vanaf 1 januari 2027": "From 1 January 2027",
  "Dan stopt salderen. Vul in wat je contract voor daarna zegt; leeg is hetzelfde als hierboven.":
    "Net metering then ends. Enter what your contract says for after that; empty is the same as above.",
  "Hoe vaak verandert de prijs?": "How often does the price change?",
  "Per uur": "Per hour",
  "Eén prijs per klokuur.": "One price per clock hour.",
  "Per kwartier": "Per quarter hour",
  "Vier prijzen per uur.": "Four prices per hour.",
  "De lengte van de blokken waarin de coach plant. Met kwartieren komt hij dichter bij het goedkoopste moment, als je leverancier ook zo afrekent.":
    "The length of the blocks the coach plans in. With quarter hours it gets closer to the cheapest moment, if your supplier also bills that way.",
  "All-in prijssensor van je leverancier": "All-in price sensor from your supplier",
  "De prijs zoals je hem betaalt. Dit is de prijs waar de coach mee rekent.": "The price as you pay it. This is the price the coach calculates with.",
  "Zonder belasting en btw, zoals de ingebouwde Nord Pool van Home Assistant. Hiermee rekent de coach je prijs na, weet hij wat teruglevering opbrengt, en neemt hij het over als je leverancier geen prijs geeft. Zonder all-in sensor rekent hij er je prijs mee uit.":
    "Excluding tax and VAT, such as the built-in Nord Pool of Home Assistant. With it the coach checks your price, knows what export earns, and takes over when your supplier gives no price. Without an all-in sensor it works out your price from it.",
  "Reserveprijssensor": "Backup price sensor",
  "Een tweede all-in prijs voor als die van je leverancier wegvalt. Meestal niet nodig: de kale marktprijs neemt het dan al over.":
    "A second all-in price for when your supplier's drops out. Usually not needed: the bare market price already takes over then.",
  "Energiebelasting (€ per kWh, zonder btw)": "Energy tax (€ per kWh, excluding VAT)",
  "Btw (%)": "VAT (%)",
  "{opslag} (€ per kWh, zonder btw)": "{opslag} (€ per kWh, excluding VAT)",
  "Marktprijs": "Market price",
  "Per uur of kwartier, zoals de inkoop.": "Per hour or quarter hour, like the import.",
  "Vast bedrag": "Fixed amount",
  "Een vaste vergoeding per kWh.": "A fixed tariff per kWh.",
  "Zolang je saldeert telt een teruggeleverde kWh tot aan je eigen verbruik als je inkoopprijs, wat je hier ook kiest.":
    "As long as you have net metering, an exported kWh up to your own consumption counts at your import price, whatever you choose here.",
  "Vaste terugleververgoeding (€ per kWh)": "Fixed export tariff (€ per kWh)",
  "Vergoeding bij teruglevering (€ per kWh)": "Export fee (€ per kWh)",
  "Wat je leverancier per teruggeleverde kWh bovenop de marktprijs betaalt. Haalt hij er iets af, dan een negatief getal.":
    "What your supplier pays per exported kWh on top of the market price. If it deducts something, enter a negative number.",
  "Binnen salderen de hele all-in prijs terug": "The full all-in price back within net metering",
  "Ook de opslag. Anders rekent de coach binnen salderen met de all-in prijs min de opslag.":
    "Including the supplier markup. Otherwise the coach calculates with the all-in price minus the markup within net metering.",
  "Teruglevering met btw": "Export with VAT",
  "De leverancier betaalt de marktprijs voor teruglevering inclusief btw.": "The supplier pays the market price for export including VAT.",
  "Bonus op teruglevering (%)": "Export bonus (%)",
  "Een bonus in procenten, zoals de Zonnebonus. Leeg of 0 is geen bonus.": "A bonus as a percentage, such as the Zonnebonus. Empty or 0 means no bonus.",
  "Over": "On",
  "de marktprijs": "the market price",
  "de marktprijs plus de vergoeding": "the market price plus the fee",
  "Bonus alleen overdag": "Bonus only during the day",
  "Van zonsopkomst tot zonsondergang, uitgerekend voor waar het huis staat.": "From sunrise to sunset, calculated for where the house is.",
  "Je levert nog gesaldeerd terug": "You still have net metering",
  "Dan streept elke teruggeleverde kWh weg tegen een ingekochte, tot aan wat je zelf verbruikt, en is hij je inkoopprijs waard in plaats van je terugleververgoeding. De regeling loopt af op 1 januari 2027.":
    "Then every exported kWh is netted against an imported one, up to what you consume yourself, and is worth your import price instead of your export tariff. The scheme ends on 1 January 2027.",
  "Je afrekenperiode begon op": "Your billing period started on",
  "De dag na de einddatum op je laatste jaarafrekening. Salderen telt per afrekenperiode, ook over een nieuw contract heen. Wat je daarin meer teruglevert dan je afneemt krijgt de vergoeding.":
    "The day after the end date on your last annual statement. Net metering counts per billing period, also across a new contract. What you export beyond what you import in that period gets the export tariff.",
  "Zo komt je prijs tot stand": "How your price is made up",
  "Ja, dit klopt": "Yes, this is correct",
  "Ik heb een nieuw stroomcontract afgesloten": "I have taken out a new electricity contract",
  "Zet dit contract bij de eerdere, en begin een nieuw formulier.": "Moves this contract to the previous ones, and starts a new form.",
  "Eerdere stroomcontracten": "Previous electricity contracts",
  "Historie en rapport rekenen elke dag met de prijs van toen. Wat de coach nu doet rekent altijd met het contract hierboven.":
    "History and the report calculate each day with the price at the time. What the coach does now always uses the contract above.",
  "Eerder stroomcontract toevoegen": "Add previous electricity contract",
  "Laadbeurten en programma's opnieuw uitrekenen": "Recalculate charging sessions and programmes",
  "Na een gewijzigde prijs: wat de opgeslagen beurten kostten en bespaarden, opnieuw met het contract van die dag. Alleen bij een vaste of variabele prijs. Eerst zie je wat het wordt.":
    "After a price change: what the stored sessions cost and saved, again with the contract of that day. Only for a fixed or variable price. You see the result first.",
  "Uitrekenen": "Calculate",
  "Overnemen": "Apply",
  "Mijn huidige gascontract": "My current gas contract",
  "Deze woning gebruikt gas": "This home uses gas",
  "Staat dit uit, dan blijft gas weg, hier en op het overzicht.": "If this is off, gas is left out, here and on the overview.",
  "Mag een andere zijn dan die van je stroom.": "May be different from your electricity supplier.",
  "Gasprijs, all-in (€ per m³)": "Gas price, all-in (€ per m³)",
  "Sensor met de all-in gasprijs": "Sensor with the all-in gas price",
  "Een dynamische gasprijs verandert per dag. Historie neemt de prijs van elke dag uit deze sensor.":
    "A dynamic gas price changes per day. History takes each day's price from this sensor.",
  "Ik heb een nieuw gascontract afgesloten": "I have taken out a new gas contract",
  "Eerdere gascontracten": "Previous gas contracts",
  "Eerder gascontract toevoegen": "Add previous gas contract",
  "Mijn huidige waterprijs": "My current water price",
  "Deze woning heeft een watermeter in Home Assistant": "This home has a water meter in Home Assistant",
  "Staat dit uit, dan blijft water weg, hier en op het overzicht.": "If this is off, water is left out, here and on the overview.",
  "Waterbedrijf": "Water company",
  "Bijvoorbeeld Vitens": "For example Vitens",
  "Waterprijs, all-in (€ per m³)": "Water price, all-in (€ per m³)",
  "Eerdere waterprijzen": "Previous water prices",
  "Eerdere waterprijs toevoegen": "Add previous water price",
  "Zoek een OMIE-prijssensor…": "Search for an OMIE price sensor…",
  "Zoek een prijssensor…": "Search for a price sensor…",
  "Zoek een gasprijssensor…": "Search for a gas price sensor…",
  "Bevestigd": "Confirmed",
  "Bevestigen mislukt: {fout}": "Confirmation failed: {fout}",
  "Kies eerst een dag.": "Choose a day first.",
  "De beurten zijn opnieuw uitgerekend": "The sessions have been recalculated",
  "Uitrekenen mislukt: {fout}": "Calculation failed: {fout}",
  "Bezig…": "Working…",
  "Terugleververgoeding tot 1 januari 2027 (€ per kWh)": "Export tariff until 1 January 2027 (€ per kWh)",
  "Terugleverkosten tot 1 januari 2027 (€ per kWh)": "Export costs until 1 January 2027 (€ per kWh)",
  "Een prijs per tijdvak, zonder salderen.": "A price per time period, without net metering.",
  "Een all-in prijs of een dynamisch contract, salderen tot 2027.": "An all-in price or a dynamic contract, net metering until 2027.",
  "Nog niet gekozen: dan weet de coach niet wat teruglevering opbrengt. In Portugal is er geen salderen.":
    "Not chosen yet: then the coach does not know what export earns. There is no net metering in Portugal.",
  "{soort} contract bij {naam}": "{soort} contract with {naam}",
  "{soort} contract": "{soort} contract",
  "ingegaan op {datum}": "started on {datum}",
  "loopt af op {datum}": "ends on {datum}",
  "Portugal, {tarifa} bij {naam}": "Portugal, {tarifa} with {naam}",
  "Ingevuld uit de gegevens van {naam}, nagekeken op {datum}": "Filled in from the details of {naam}, checked on {datum}",
  "bron": "source",
  "Kijk ze na en bevestig onderaan.": "Check them and confirm at the bottom.",
  "Niet zeker:": "Not certain:",
  "{naam} heeft geen {soort} stroomcontract in de lijst. Vul de bedragen van je contract zelf in.":
    "{naam} has no {soort} electricity contract in the list. Fill in the amounts of your contract yourself.",
  "Staat je leverancier er niet tussen? Vul de bedragen van je contract zelf in.":
    "Is your supplier not listed? Fill in the amounts of your contract yourself.",
  "Met btw {bedrag} per kWh. Bij salderen komt dit bedrag niet terug: het hangt aan wat je afneemt.":
    "Including VAT {bedrag} per kWh. With net metering this amount does not come back: it depends on what you import.",
  "Wat je leverancier per kWh bovenop de marktprijs rekent, zonder btw.": "What your supplier charges per kWh on top of the market price, excluding VAT.",
  "In {jaar} {bedrag} zonder btw. Verandert elk jaar op 1 januari.": "In {jaar} {bedrag} excluding VAT. Changes every year on 1 January.",
  "Verandert elk jaar op 1 januari; kijk het na op je jaarnota.": "Changes every year on 1 January; check it on your annual statement.",
  "Dit is dezelfde sensor als de all-in prijs, en die telt niet als marktprijs. Zolang je saldeert rekent de coach de terugleverprijs uit de all-in prijs; daarna heeft hij een kale marktprijs nodig, zoals de ingebouwde Nord Pool.":
    "This is the same sensor as the all-in price, and that does not count as a market price. As long as you have net metering the coach derives the export price from the all-in price; after that it needs a bare market price, such as the built-in Nord Pool.",
  "Dit is dezelfde sensor als de all-in prijs, en die telt niet als marktprijs. Zo kent de coach je terugleverprijs niet, en kan een thuisbatterij niet handelen. Kies een kale marktprijs, zoals de ingebouwde Nord Pool.":
    "This is the same sensor as the all-in price, and that does not count as a market price. So the coach does not know your export price, and a home battery cannot trade. Choose a bare market price, such as the built-in Nord Pool.",
  "Geen gas.": "No gas.",
  "Bij {naam}": "With {naam}",
  "Geen watermeter.": "No water meter.",
  "Nog geen waterprijs ingevuld.": "No water price filled in yet.",
  "Uit de gegevens van {naam}, nagekeken op {datum}.": "From the details of {naam}, checked on {datum}.",
  "Vanaf kWh": "From kWh",
  "Bedrag per jaar": "Amount per year",
  "Weghalen": "Remove",
  "Nog geen schalen.": "No bands yet.",
  "Bijvoorbeeld Zonneplan Elektra 2026": "For example Zonneplan Elektra 2026",
  "Bijvoorbeeld Delta Gas 07/26 tot 06/27": "For example Delta Gas 07/26 to 06/27",
  "Bijvoorbeeld Waterbedrijf 2025": "For example Water company 2025",
  "Naam": "Name",
  "Van": "From",
  "Tot": "To",
  "{soort} bij {naam}": "{soort} with {naam}",
  "{wat}: Historie neemt de prijzen van toen uit de prijssensor.": "{wat}: History takes the prices of that time from the price sensor.",
  "Stroom, all-in (€ per kWh)": "Electricity, all-in (€ per kWh)",
  "Gas, all-in (€ per m³)": "Gas, all-in (€ per m³)",
  "Water, all-in (€ per m³)": "Water, all-in (€ per m³)",
  "nog geen datums": "no dates yet",
  "Je wijzigingen worden eerst opgeslagen.": "Your changes are saved first.",
  // De koppen van de blokken (21-10-2026).
  "Prijs per tijdvak": "Price per time period",
  "Vaste kosten": "Fixed costs",
  "Prijssensoren": "Price sensors",
  "Belasting en opslag": "Tax and markup",
  "Vergoeding": "Compensation",
  "Salderen": "Net metering",
  // Elk onderwerp een blok, en een vinkje bij elke functie (21-10-2026).
  "Leverancier en looptijd": "Supplier and term",
  "Inclusief energiebelasting, opslag en btw.": "Including energy tax, supplier markup and VAT.",
  "Inclusief belasting.": "Including tax.",
  // Een prijs vanaf een datum (v0.272.0).
  "{vergoeding}, overdag": "{vergoeding}, during the day",
  "{vergoeding}, alleen overdag: nu niet": "{vergoeding}, only during the day: not now",
  "Vergoeding alleen overdag": "Fee only during the day",

  // views/contract.js: een blok per periode (v0.309.0).
  "All-in prijs (€ per kWh, met btw)": "All-in price (€ per kWh, including VAT)",
  "Verandert je prijs op een datum binnen je contract, zoals de energiebelasting op 1 januari? Tik op Nieuwe periode: die neemt de prijs over, en dan vul je de nieuwe in. Vanaf die dag rekent de coach ermee, ook in Historie.":
    "Does your price change on a date within your contract, such as the energy tax on 1 January? Tap New period: it copies the price, and then you fill in the new one. From that day the coach uses it, in History as well.",
  "Opslag (€ per kWh, zonder btw)": "Markup (€ per kWh, excluding VAT)",
  "Vergoeding bij teruglevering (€ per kWh, met btw)": "Export fee (€ per kWh, including VAT)",
  "Verandert de energiebelasting, de opslag of de teruglevering op een datum, zoals op 1 januari? Tik op Nieuwe periode: die neemt alle bedragen over, en dan pas je aan wat verandert. Vanaf die dag rekent de coach ermee, ook in Historie.":
    "Do the energy tax, the markup or the export terms change on a date, such as on 1 January? Tap New period: it copies all amounts, and then you change what is different. From that day the coach uses it, in History as well.",
  "Gasprijs, all-in (€ per m³, met btw)": "Gas price, all-in (€ per m³, including VAT)",
  "Verandert je gasprijs op een datum, zoals de energiebelasting op 1 januari? Tik op Nieuwe periode: die neemt de prijs over, en dan vul je de nieuwe in.":
    "Does your gas price change on a date, such as the energy tax on 1 January? Tap New period: it copies the price, and then you fill in the new one.",
  "Vanaf het begin van je contract": "From the start of your contract",
  "Nieuwe periode": "New period",
  "Prijs per periode": "Price per period",
  "Geldt voor elke periode.": "Applies to every period.",
  "Geldt voor elke periode. De vergoeding, de btw en overdag staan per periode bij Prijs per periode.":
    "Applies to every period. The fee, the VAT and daytime only are set per period under Price per period.",
  "tot en met {datum}": "up to and including {datum}",
  "geldt nu": "applies now",
  "Vanaf {datum}": "From {datum}",
  "Periode weghalen": "Remove period",
  "De vergoeding hierboven krijg je alleen van zonsopkomst tot zonsondergang, uitgerekend voor waar het huis staat.":
    "You only get the fee above from sunrise to sunset, worked out for where the house is.",
  "Aangevuld tot de helft van marktprijs plus {opslag}":
    "Topped up to half of market price plus {opslag}",
  "Salderen is gestopt, en hier staat nog niets. De coach rekent nu met de bedragen hierboven. Vul de vergoeding en de kosten van je tariefblad voor 2027 in.":
    "Net metering has ended, and nothing is filled in here yet. The coach now uses the amounts above. Enter the fee and costs for 2027 from your tariff sheet.",
  "Minstens de helft van je stroomprijs":
    "At least half of your electricity price",
  "Per uur of kwartier het hoogste van de marktprijs en de helft van marktprijs plus opslag, zonder belastingen. Bij een negatieve prijs betaal je dan hooguit de helft.":
    "Per hour or quarter hour the higher of the market price and half of market price plus markup, without taxes. With a negative price you then pay at most half.",
  "Over een maand nooit onder nul":
    "Never below zero over a month",
  "Komt teruglevering over een hele kalendermaand negatief uit, dan zet je leverancier die maand op € 0. Historie rekent dat zo.":
    "If feed-in comes out negative over a whole calendar month, your supplier sets that month to € 0. History calculates it that way.",
};
