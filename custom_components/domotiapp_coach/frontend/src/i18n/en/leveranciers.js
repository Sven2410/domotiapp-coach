/**
 * Het Engels van de leverancierscatalogus (v0.140.0, stap 3); zie docs/taal.md.
 *
 * De tekst die Contract uit leveranciers.js en leveranciers-data.js toont, per leverancier: de
 * woorden voor de opbouw (`namen`), de uitleg (`uitleg`), de teruglevering (`terug`) en wat er
 * onzeker bleef (`onzeker`); `voorstel` vertaalt ze. Namen van leveranciers, producten (zoals
 * Zonnebonus en Dynamische Stroom) en sites blijven zoals ze zijn. De drie soorten (SOORTEN)
 * staan in contract.js, want het zijn de knoppen van dat scherm.
 */
export const LEVERANCIERS = {
  // Zonneplan
  "Inkoopvergoeding": "Purchasing fee",
  "ZonneBonus": "ZonneBonus",
  "Inkoopvergoeding, terug": "Purchasing fee, back",
  "Zonnebonus": "Zonnebonus",
  "Je betaalt per kWh (marktprijs per kwartier + energiebelasting) × 1,21, plus € 0,02 inkoopvergoeding met btw. Vaste leveringskosten € 6,25 per maand.":
    "Per kWh you pay (market price per quarter hour + energy tax) × 1.21, plus a € 0.02 purchasing fee including VAT. Fixed supply costs € 6.25 per month.",
  "Vanaf 1 januari 2027 krijg je de kale marktprijs terug, zonder btw en zonder energiebelasting. In zonuren, van zonsopkomst tot zonsondergang in De Bilt, komt de Zonnebonus erbij: de € 0,02 inkoopvergoeding terug en 10% extra over (marktprijs + € 0,02), het 10%-deel alleen als dat positief is. Samen (marktprijs + € 0,02) × 1,10, tot 7.500 kWh per jaar. Buiten de zonuren alleen de kale marktprijs. Niet over teruglevering uit de thuisbatterij van Zonneplan. Geen terugleverkosten.":
    "From 1 January 2027 you get the bare market price back, without VAT and without energy tax. During sun hours, from sunrise to sunset in De Bilt, the Zonnebonus is added: the € 0.02 purchasing fee back and 10% extra on (market price + € 0.02), the 10% part only when that is positive. Together (market price + € 0.02) × 1.10, up to 7,500 kWh per year. Outside sun hours only the bare market price. Not on export from the Zonneplan home battery. No export costs.",
  "Of de vaste leveringskosten van € 6,25 per maand met of zonder btw zijn, zeggen alleen vergelijkers.":
    "Only comparison sites say whether the fixed supply costs of € 6.25 per month include VAT.",
  "De Zonnebonus geldt tot 7.500 kWh teruglevering per jaar. De coach rekent daar niet mee: dat is ruim meer dan een gemiddeld huishouden teruglevert.":
    "The Zonnebonus applies up to 7,500 kWh of export per year. The coach does not count that limit: it is well above what an average household exports.",

  // ANWB Energie
  "Inkoopkosten": "Purchasing costs",
  "ANWB: de prijs per kWh bestaat uit de kale energieprijs van het uur, de energiebelasting en inkoopkosten. Sinds 1 januari 2027 zijn de inkoopkosten 1,7 cent per kWh met zonnepanelen en 1,5 cent zonder (was 1,8 cent). Vaste leveringskosten € 8,50 per maand.":
    "ANWB: the price per kWh consists of the bare energy price of the hour, the energy tax and purchasing costs. Since 1 January 2027 the purchasing costs are 1.7 cents per kWh with solar panels and 1.5 cents without (was 1.8 cents). Fixed supply costs € 8.50 per month.",
  "Je krijgt de kale energieprijs van het uur, zonder terugleverkosten. Sinds 1 januari 2027 over elke teruggeleverde kWh, zonder salderen. Bij een negatieve prijs betaal je voor teruglevering.":
    "You get the bare energy price of the hour, without export costs. Since 1 January 2027 on every exported kWh, without netting. At a negative price you pay for export.",
  "Gasprijs per dag: kale prijs, energiebelasting en inkoopkosten, sinds 1 september 2026 € 0,0768 per m³ (ANWB zet '(incl. btw)' achter die zin).":
    "Gas price per day: bare price, energy tax and purchasing costs, since 1 September 2026 € 0.0768 per m³ (ANWB puts '(incl. btw)', including VAT, after that sentence).",
  "Inkoopkosten niet ingevuld: ANWB zegt niet of de 1,7 en 1,5 cent van 2027 met of zonder btw zijn, en de coach kent maar één bedrag, niet een met en een zonder zonnepanelen.":
    "Purchasing costs not filled in: ANWB does not say whether the 1.7 and 1.5 cents of 2027 include VAT, and the coach knows only one amount, not one with and one without solar panels.",
  "Vaste leveringskosten € 8,50: ANWB zegt niet of dat met of zonder btw is.":
    "Fixed supply costs € 8.50: ANWB does not say whether that includes VAT.",
  "Of ANWB de teruglevering met of zonder btw vergoedt, staat er niet.":
    "Whether ANWB pays for export with or without VAT is not stated.",
  "De site en de prijs-API zeggen per uur; één vergelijker noemt kwartier.":
    "The site and the price API say per hour; one comparison site says per quarter hour.",
  "De HACS-integratie van vinnie1234 geeft de prijs standaard in cent per kWh (euro is een optie).":
    "The HACS integration by vinnie1234 gives the price in cents per kWh by default (euros are an option).",

  // Budget Thuis
  "Budget Thuis: (beursprijs + inkoopvergoeding + energiebelasting) + btw, per uur. De inkoopvergoeding publiceert Budget niet; volgens Gaslicht.com € 0,0168 met btw, en vaste leveringskosten € 6,49 per maand met btw.":
    "Budget Thuis: (exchange price + purchasing fee + energy tax) + VAT, per hour. Budget does not publish the purchasing fee; according to Gaslicht.com it is € 0.0168 including VAT, with fixed supply costs of € 6.49 per month including VAT.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de beursprijs van het uur, zonder btw en zonder terugleverkosten; gemiddeld over een maand is de vergoeding niet negatief. Daarbij een ZonneBonus van 30% over de beursprijs, binnen een vast tijdvak per maand (januari en december 09:00 tot 17:00, juni 05:00 tot 22:00), hooguit € 0,06 per kWh, over de eerste 5.000 kWh per leveringsjaar en niet bij een prijs van nul of lager. Een thuisbatterij gebruiken om meer ZonneBonus te krijgen, mag niet.":
    "Since 1 January 2027 you get the exchange price of the hour for every kWh, without VAT and without export costs; averaged over a month the compensation is not negative. On top of that a ZonneBonus of 30% on the exchange price, within a fixed time window per month (January and December 09:00 to 17:00, June 05:00 to 22:00), at most € 0.06 per kWh, on the first 5,000 kWh per supply year and not at a price of zero or lower. Using a home battery to get more ZonneBonus is not allowed.",
  "Tot en met 2026 terugleverkosten in 26 schalen: een vast bedrag per dag naar je teruglevering (nooit boven je jaarverbruik), van € 0 tot € 7,73 per dag met btw; de tabel staat op de pagina terugleverkosten. Vanaf 2027 een bedrag per kWh. De terugleverkosten en de terugleververgoeding staan in het tariefblad bij je contract en zijn niet openbaar.":
    "Up to and including 2026 export costs in 26 brackets: a fixed amount per day depending on your export (never above your annual consumption), from € 0 to € 7.73 per day including VAT; the table is on the export costs page. From 2027 an amount per kWh. The export costs and the feed-in compensation are on the tariff sheet of your contract and are not public.",
  "Tot en met 2026 terugleverkosten in dezelfde 26 schalen als bij vast, per dag naar je teruglevering. Vanaf 2027 een bedrag per kWh. De terugleverkosten en de terugleververgoeding staan in het tariefblad bij je contract; de vergoeding wordt maandelijks herzien.":
    "Up to and including 2026 export costs in the same 26 brackets as with fixed, per day depending on your export. From 2027 an amount per kWh. The export costs and the feed-in compensation are on the tariff sheet of your contract; the compensation is reviewed monthly.",
  "Gas dynamisch: (beursprijs + inkoopvergoeding + energiebelasting) + btw.":
    "Dynamic gas: (exchange price + purchasing fee + energy tax) + VAT.",
  "Gas vast, ook als Dynamisch + Gas Vast: dynamische stroom met een jaar vast gas.":
    "Fixed gas, also as Dynamisch + Gas Vast: dynamic electricity with gas fixed for a year.",
  "Gas variabel; de prijs per m³ staat in je contract.":
    "Variable gas; the price per m³ is in your contract.",
  "De inkoopvergoeding (€ 0,0168 met btw) en de vaste leveringskosten (€ 6,49 per maand) komen alleen van Gaslicht.com (14-10-2026); Budget publiceert ze niet.":
    "The purchasing fee (€ 0.0168 including VAT) and the fixed supply costs (€ 6.49 per month) only come from Gaslicht.com (14-10-2026); Budget does not publish them.",
  "ZonneBonus: de coach rekent hem van zonsopkomst tot zonsondergang in plaats van in het tijdvak van de maand, en telt het maximum van € 0,06 per kWh, de grens van 5.000 kWh en de regel over de thuisbatterij niet. De maandbodem van € 0 rekent hij ook niet.":
    "ZonneBonus: the coach counts it from sunrise to sunset instead of in the time window of the month, and does not count the maximum of € 0.06 per kWh, the limit of 5,000 kWh or the rule about the home battery. It does not count the monthly floor of € 0 either.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; ze staan in het tariefblad bij je contract.":
    "Fixed and variable: the amounts for 2027 have not been published; they are on the tariff sheet of your contract.",
  "Geen sensor: de HACS-integraties rekenen de all-in prijs zelf uit met een inkoopvergoeding die je instelt, of hebben geen vaste entiteitnaam.":
    "No sensor: the HACS integrations work out the all-in price themselves with a purchasing fee you set, or have no fixed entity name.",

  // Clean Energy
  "Tot en met 2026 terugleverkosten volgens de productvoorwaarden € 0,14 per kWh met btw over elke teruggeleverde kWh, en voor wat na salderen overbleef € 0,15 per kWh met btw. Vanaf 2027 een terugleververgoeding van minstens 50% van je leveringstarief, en terugleverkosten gelijk aan die vergoeding min € 0,01 (met btw): netto € 0,01 per kWh. Ingevuld als € 0,01 vergoeding en € 0 kosten. Vaste leveringskosten € 0,24863 per dag met btw.":
    "Up to and including 2026 export costs according to the product terms € 0.14 per kWh including VAT on every exported kWh, and € 0.15 per kWh including VAT for what was left after netting. From 2027 a feed-in compensation of at least 50% of your supply rate, and export costs equal to that compensation minus € 0.01 (including VAT): net € 0.01 per kWh. Filled in as € 0.01 compensation and € 0 costs. Fixed supply costs € 0.24863 per day including VAT.",
  "Tot en met 2026 terugleverkosten volgens de productvoorwaarden € 0,14 per kWh met btw over elke teruggeleverde kWh, en voor wat na salderen overbleef € 0,15 per kWh met btw. Vanaf 2027 een terugleververgoeding van minstens 50% van je leveringstarief, en terugleverkosten gelijk aan die vergoeding min € 0,01 (met btw): netto € 0,01 per kWh. Ingevuld als € 0,01 vergoeding en € 0 kosten.":
    "Up to and including 2026 export costs according to the product terms € 0.14 per kWh including VAT on every exported kWh, and € 0.15 per kWh including VAT for what was left after netting. From 2027 a feed-in compensation of at least 50% of your supply rate, and export costs equal to that compensation minus € 0.01 (including VAT): net € 0.01 per kWh. Filled in as € 0.01 compensation and € 0 costs.",
  "Gas vast, 1 tot 5 jaar; de prijs per m³ staat in je contract.":
    "Fixed gas, 1 to 5 years; the price per m³ is in your contract.",
  "Terugleverkosten voor 2026 niet ingevuld: de productvoorwaarden en de rekenvoorbeelden zeggen € 0,14 per kWh, één zin op de pagina terugleveren zegt € 0,15.":
    "Export costs for 2026 not filled in: the product terms and the worked examples say € 0.14 per kWh, one sentence on the export page says € 0.15.",
  "Vanaf 2027 staat de terugleververgoeding zelf in je offerte en je bevestigingsbrief; voor wat de coach rekent telt alleen het verschil van € 0,01.":
    "From 2027 the feed-in compensation itself is in your quote and your confirmation letter; for what the coach calculates only the difference of € 0.01 counts.",
  "Geen dynamisch contract gevonden.": "No dynamic contract found.",

  // Coolblue Energie
  "Inkoopvergoeding, bij teruglevering": "Purchasing fee, on export",
  "Coolblue Energie levert op de vergunning van ServiceHouse. De kwartierprijs is de EPEX-beursprijs plus inkoopvergoeding, energiebelasting en btw. Het bedrag staat in je persoonlijke aanbod; volgens Keuze.nl € 0,02 per kWh, zonder dat duidelijk is of dat met of zonder btw is.":
    "Coolblue Energie supplies under the licence of ServiceHouse. The quarter-hour price is the EPEX exchange price plus purchasing fee, energy tax and VAT. The amount is in your personal offer; according to Keuze.nl € 0.02 per kWh, without it being clear whether that includes VAT.",
  "Je krijgt de actuele kwartierprijs min de inkoopvergoeding; aparte terugleverkosten rekent Coolblue niet. Over de terugleververgoeding wordt geen btw en energiebelasting gerekend of vergoed.":
    "You get the current quarter-hour price minus the purchasing fee; Coolblue does not charge separate export costs. No VAT or energy tax is charged or paid on the feed-in compensation.",
  "Terugleverkosten per kWh over alle teruglevering; het bedrag staat in je contract, volgens Keuze.nl € 0,115 in 2026. Over de terugleververgoeding wordt geen btw en energiebelasting gerekend of vergoed; volgens Keuze.nl was hij in 2026 € 0,06017 per kWh.":
    "Export costs per kWh on all export; the amount is in your contract, according to Keuze.nl € 0.115 in 2026. No VAT or energy tax is charged or paid on the feed-in compensation; according to Keuze.nl it was € 0.06017 per kWh in 2026.",
  "Gas alleen vast, ook naast Dynamische Stroom; de prijs per m³ staat in je contract.":
    "Gas only fixed, also alongside Dynamische Stroom; the price per m³ is in your contract.",
  "Inkoopvergoeding (€ 0,02) alleen van vergelijkers, zonder btw-vermelding; daarom niet ingevuld. De vaste leveringskosten van Dynamische Stroom zijn niet gevonden.":
    "Purchasing fee (€ 0.02) only from comparison sites, without mention of VAT; so not filled in. The fixed supply costs of Dynamische Stroom were not found.",
  "Hoeveel er bij teruglevering afgaat hangt aan diezelfde inkoopvergoeding; wanneer de regel 'Teruggave inkoopvergoeding' uit het aanbod geldt, legt Coolblue niet uit.":
    "How much is deducted on export depends on that same purchasing fee; Coolblue does not explain when the line 'Teruggave inkoopvergoeding' (refund of the purchasing fee) in the offer applies.",
  "Wat er bij een negatieve kwartierprijs met teruglevering gebeurt: niet gevonden.":
    "What happens with export at a negative quarter-hour price: not found.",
  "De bedragen bij vast komen alleen van Keuze.nl.": "The amounts for fixed only come from Keuze.nl.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd; de site van Coolblue was op 01-01-2027 niet te lezen, en vergelijkers spreken elkaar tegen.":
    "Fixed: the amounts for 2027 have not been published; the Coolblue site could not be read on 01-01-2027, and comparison sites contradict each other.",
  "Geen sensor: de HACS-integratie rekent de all-in prijs uit met een inkoopvergoeding die je zelf instelt.":
    "No sensor: the HACS integration works out the all-in price with a purchasing fee you set yourself.",

  // DELTA Energie
  "Verkoopvergoeding": "Selling fee",
  "DELTA: totale prijs = beursprijs (het uurgemiddelde van de kwartierprijzen) + inkoopvergoeding + energiebelasting, alles met 21% btw. Inkoopvergoeding € 0,012548 met btw (prijsblad 23 april 2026). Vaste leveringskosten € 8,49 per maand met btw.":
    "DELTA: total price = exchange price (the hourly average of the quarter-hour prices) + purchasing fee + energy tax, all with 21% VAT. Purchasing fee € 0.012548 including VAT (price sheet 23 April 2026). Fixed supply costs € 8.49 per month including VAT.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de beursprijs van het uur zonder btw, en rekent DELTA per teruggeleverde kWh een verkoopvergoeding met btw; het bedrag staat alleen in MijnDELTA en kan nul zijn. Tot 2030 krijg je per uur het hoogste van de beursprijs en 50% van beursprijs plus inkoopvergoeding, en gemiddeld over een maand minstens € 0.":
    "Since 1 January 2027 you get the exchange price of the hour without VAT for every kWh, and DELTA charges a selling fee including VAT per exported kWh; the amount is only in MijnDELTA and can be zero. Until 2030 you get per hour the higher of the exchange price and 50% of exchange price plus purchasing fee, and averaged over a month at least € 0.",
  "Tot en met 2026 terugleverkosten in 45 schalen, een bedrag per jaar naar je teruglevering (tabel 'vanaf 12 juni 2025'), en voor netto teruglevering € 0,165 per kWh, btw-vrij. Vanaf 2027 per kWh (prijsblad 17 december 2026), de vergoeding btw-vrij en de kosten met btw: DELTA Groene Stroom 1 jaar vast € 0,08306 vergoeding en € 0,06806 kosten, 3 jaar € 0,07665 en € 0,06665; Groene Actiestroom 1 jaar € 0,07918 en € 0,06418, 3 jaar € 0,07373 en € 0,06373. Ingevuld: Groene Stroom 1 jaar.":
    "Up to and including 2026 export costs in 45 brackets, an amount per year depending on your export (table 'from 12 June 2025'), and € 0.165 per kWh for net export, VAT-free. From 2027 per kWh (price sheet 17 December 2026), the compensation VAT-free and the costs including VAT: DELTA Groene Stroom 1 year fixed € 0.08306 compensation and € 0.06806 costs, 3 years € 0.07665 and € 0.06665; Groene Actiestroom 1 year € 0.07918 and € 0.06418, 3 years € 0.07373 and € 0.06373. Filled in: Groene Stroom 1 year.",
  "Tot en met 2026 terugleverkosten in dezelfde 45 schalen als bij vast, en voor netto teruglevering € 0,165 per kWh, btw-vrij (prijsblad 1 april 2026). Vanaf 2027 (prijsblad 23 november 2026) een terugleververgoeding van € 0,09878 per kWh, btw-vrij, en terugleverkosten van € 0,06378 per kWh met btw.":
    "Up to and including 2026 export costs in the same 45 brackets as with fixed, and € 0.165 per kWh for net export, VAT-free (price sheet 1 April 2026). From 2027 (price sheet 23 November 2026) a feed-in compensation of € 0.09878 per kWh, VAT-free, and export costs of € 0.06378 per kWh including VAT.",
  "DELTA Gas Dynamisch, in dezelfde productvoorwaarden en op hetzelfde prijsblad als de dynamische stroom.":
    "DELTA Gas Dynamisch, in the same product terms and on the same price sheet as the dynamic electricity.",
  "DELTA MixGroen Gas vast; de prijs per m³ staat op het prijsblad met de vaste prijzen.":
    "DELTA MixGroen Gas vast; the price per m³ is on the price sheet with the fixed prices.",
  "Hoogte van de verkoopvergoeding bij dynamisch: alleen in MijnDELTA, en volgens de voorwaarden kan hij ook nul zijn.":
    "Size of the selling fee with dynamic: only in MijnDELTA, and according to the terms it can also be zero.",
  "De inkoopvergoeding bij dynamisch komt van het prijsblad van 23 april 2026; of die in 2027 nog geldt, staat er niet.":
    "The purchasing fee for dynamic comes from the price sheet of 23 April 2026; whether it still applies in 2027 is not stated.",
  "Het minimum per uur (50% van beursprijs plus inkoopvergoeding) en de maandbodem van € 0 bij dynamisch rekent de coach niet; de verkoopvergoeding staat niet in de velden omdat het bedrag niet openbaar is.":
    "The coach does not count the minimum per hour (50% of exchange price plus purchasing fee) or the monthly floor of € 0 for dynamic; the selling fee is not in the fields because the amount is not public.",
  "Bij vast hangen de bedragen af van de datum van afsluiten en het product; die van je eigen contract staan in je contractbevestiging.":
    "With fixed the amounts depend on the date you signed and the product; those of your own contract are in your contract confirmation.",

  // Dynamiq
  "Dynamiq Energy Services levert op de vergunning van Kikker Energie. Je betaalt de inkoopprijs per uur, plus vaste kosten en belastingen. De site zegt 'geen opslag', de FAQ noemt 'meestal een kleine marge per kWh'; er zijn geen bedragen gepubliceerd.":
    "Dynamiq Energy Services supplies under the licence of Kikker Energie. You pay the purchase price per hour, plus fixed costs and taxes. The site says 'no markup', the FAQ mentions 'usually a small margin per kWh'; no amounts are published.",
  "Alleen 'een eerlijke terugleververgoeding', zonder bedragen.":
    "Only 'a fair export tariff', without amounts.",
  "Gas dynamisch, inkoopprijs per dag.": "Dynamic gas, purchase price per day.",
  "Geen tarieven gepubliceerd; de site spreekt zichzelf tegen over een opslag.":
    "No tariffs published; the site contradicts itself about a markup.",
  "Of het merk werkelijk nieuwe klanten aanneemt.": "Whether the brand actually takes on new customers.",
  "De ACM legde Kikker Energie in 2026 een bindende aanwijzing op.":
    "In 2026 the ACM imposed a binding instruction on Kikker Energie.",

  // easyEnergy
  "easyEnergy: leveringstarief = kwartiertarief EPEX + inkoopvergoeding + 21% btw, plus energiebelasting. Inkoopvergoeding € 0,02178 per kWh met btw (€ 0,018 zonder). Lidmaatschap € 7 per maand voor stroom.":
    "easyEnergy: supply rate = EPEX quarter-hour rate + purchasing fee + 21% VAT, plus energy tax. Purchasing fee € 0.02178 per kWh including VAT (€ 0.018 excluding). Membership € 7 per month for electricity.",
  "Je krijgt de beursprijs van het kwartier waarin je teruglevert. Sinds 1 januari 2027 rekent easyEnergy de inkoopvergoeding alleen over wat je van het net afneemt, en geen extra terugleverkosten; een terugleveropslag die in je contract staat, blijft gelden.":
    "You get the exchange price of the quarter hour in which you export. Since 1 January 2027 easyEnergy charges the purchasing fee only on what you take from the grid, and no extra export costs; an export surcharge that is in your contract still applies.",
  "Alleen het wettelijke modelcontract (tarieven 2026): teruglevertarief € 0,00 per kWh. Terugleverkosten noemt het tarievenblad niet.":
    "Only the statutory model contract (2026 rates): export rate € 0.00 per kWh. The tariff sheet does not mention export costs.",
  "Gas: dagtarief LEBA + inkoopvergoeding + 21% btw, plus energiebelasting. Lidmaatschap € 7 per maand voor gas.":
    "Gas: LEBA daily rate + purchasing fee + 21% VAT, plus energy tax. Membership € 7 per month for gas.",
  "Lidmaatschap € 7 per maand: of dat met of zonder btw is, staat er niet letterlijk.":
    "Membership € 7 per month: it does not literally say whether that includes VAT.",
  "Een terugleveropslag uit een contract: easyEnergy noemt geen bedrag; daarom niet ingevuld.":
    "An export surcharge from a contract: easyEnergy does not name an amount; therefore not filled in.",
  "Vast en variabel (modelcontract): de bedragen voor 2027 zijn niet gepubliceerd.":
    "Fixed and variable (model contract): the amounts for 2027 have not been published.",
  "Of teruglevering de beursprijs met of zonder btw krijgt, zegt easyEnergy niet; de HA-bibliotheek gebruikt de prijs met btw.":
    "easyEnergy does not say whether export gets the exchange price with or without VAT; the Home Assistant library uses the price including VAT.",
  "De core-integratie easyEnergy geeft de kale prijs met btw, zonder energiebelasting en inkoopvergoeding; de all-in prijs alleen via een actie, niet als sensor.":
    "The easyEnergy core integration gives the bare price including VAT, without energy tax and purchasing fee; the all-in price only through an action, not as a sensor.",

  // Eneco
  "Eneco: (EPEX-uurprijs + inkoopvergoeding + energiebelasting) × 1,21. Inkoopvergoeding € 0,01898 zonder btw (€ 0,02297 met), uit de prijs-API achter de tarievenpagina van Eneco. De vaste leveringskosten staan niet op de site.":
    "Eneco: (EPEX hourly price + purchasing fee + energy tax) × 1.21. Purchasing fee € 0.01898 excluding VAT (€ 0.02297 including), from the price API behind the Eneco tariff page. The fixed supply costs are not on the site.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de marktprijs van het uur min een vaste verkoopvergoeding per kWh; dat bedrag publiceert Eneco niet. Geen terugleverkosten. Is de gemiddelde prijs over een maand negatief, dan compenseert Eneco die naar € 0.":
    "Since 1 January 2027 you get the market price of the hour for every kWh minus a fixed selling fee per kWh; Eneco does not publish that amount. No export costs. If the average price over a month is negative, Eneco compensates it to € 0.",
  "Terugleverkosten sinds 1 juni 2024 een vast bedrag per kWh over alle teruglevering; het bedrag staat in je contract. Vanaf 2027 een terugleververgoeding over alle teruglevering van minimaal 50% van je leveringstarief zonder energiebelasting en btw; het bedrag staat ook in je contract.":
    "Export costs since 1 June 2024 a fixed amount per kWh on all export; the amount is in your contract. From 2027 a feed-in compensation on all export of at least 50% of your supply rate without energy tax and VAT; the amount is also in your contract.",
  "Terugleverkosten een vast bedrag per kWh over alle teruglevering; het bedrag staat in je contract. Vanaf 2027 een terugleververgoeding over alle teruglevering van minimaal 50% van je leveringstarief zonder energiebelasting en btw; het bedrag staat ook in je contract.":
    "Export costs a fixed amount per kWh on all export; the amount is in your contract. From 2027 a feed-in compensation on all export of at least 50% of your supply rate without energy tax and VAT; the amount is also in your contract.",
  "Gas vast, ook naast Eneco Dynamisch: dynamische stroom met een jaar vast gas.":
    "Fixed gas, also alongside Eneco Dynamisch: dynamic electricity with gas fixed for a year.",
  "Verkoopvergoeding bij dynamisch: Eneco publiceert hem niet; vergelijkers noemen € 0,0292 (Keuze.nl) en € 0,0241 met btw.":
    "Selling fee with dynamic: Eneco does not publish it; comparison sites mention € 0.0292 (Keuze.nl) and € 0.0241 including VAT.",
  "Dynamisch: de maandbodem van € 0 rekent de coach niet, en of de marktprijs bij teruglevering met of zonder btw is, zeggen de voorwaarden niet.":
    "Dynamic: the coach does not count the monthly floor of € 0, and the terms do not say whether the market price for export includes VAT.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; ze staan in je contract.":
    "Fixed and variable: the amounts for 2027 have not been published; they are in your contract.",
  "Vaste leveringskosten bij dynamisch alleen van vergelijkers, en die verschillen: € 8,99 met btw (Gaslicht.com) tegen € 7 (Keuze.nl).":
    "Fixed supply costs with dynamic only from comparison sites, and they differ: € 8.99 including VAT (Gaslicht.com) against € 7 (Keuze.nl).",
  "De HACS-integratie Dynamic Energy Prices haalt onder 'eneco' de prijzen van EnergyZero op, niet die van Eneco.":
    "The HACS integration Dynamic Energy Prices fetches the EnergyZero prices under 'eneco', not those of Eneco.",

  // Energie VanOns
  "Opslag levering": "Supply markup",
  "Afslag teruglevering": "Export deduction",
  "Energie VanOns: uurprijs EPEX Day Ahead (het gemiddelde van de vier kwartieren) + opslag levering, vermeerderd met energiebelasting en btw. De opslag staat niet op de site; vergelijkers noemen € 0,029 per kWh. Vaste leveringskosten € 6,99 per maand.":
    "Energie VanOns: EPEX Day Ahead hourly price (the average of the four quarter hours) + supply markup, plus energy tax and VAT. The markup is not on the site; comparison sites mention € 0.029 per kWh. Fixed supply costs € 6.99 per month.",
  "Je krijgt de marktprijs van dat uur, zonder energiebelasting en btw, min een afslag teruglevering per kWh; dat bedrag is niet gepubliceerd. Geen vaste terugleverkosten.":
    "You get the market price of that hour, without energy tax and VAT, minus an export deduction per kWh; that amount has not been published. No fixed export costs.",
  "Tot en met 2026 terugleverkosten per jaar in schalen: tot 999 kWh € 0, vanaf 1.000 kWh € 166,31 en per 500 kWh daarboven € 66,55 extra, met btw. Vanaf 2027 per kWh (rekenvoorbeeld 3 jaar vast: € 0,07 met btw), en een terugleververgoeding van minimaal 50% van het kale leveringstarief. De kolommen voor de vergoeding op de tarievenpagina zijn leeg.":
    "Up to and including 2026 export costs per year in brackets: up to 999 kWh € 0, from 1,000 kWh € 166.31 and € 66.55 extra per 500 kWh above that, including VAT. From 2027 per kWh (worked example 3 years fixed: € 0.07 including VAT), and a feed-in compensation of at least 50% of the bare supply rate. The compensation columns on the tariff page are empty.",
  "Tot en met 2026 terugleverkosten in dezelfde schalen als bij vast; vanaf 2027 per kWh, het bedrag staat er niet. Het tarievenblad noemt voor januari 2027 een netto teruglevertarief van € 0,158372 per kWh met btw, en bij het coöperatieve contract € 0,123186.":
    "Up to and including 2026 export costs in the same brackets as with fixed; from 2027 per kWh, the amount is not stated. The tariff sheet gives a net export rate of € 0.158372 per kWh including VAT for January 2027, and € 0.123186 for the cooperative contract.",
  "Opslag levering (€ 0,029) alleen van vergelijkers, en niet eenduidig met of zonder btw; daarom niet ingevuld.":
    "Supply markup (€ 0.029) only from comparison sites, and not clearly with or without VAT; so not filled in.",
  "Afslag teruglevering bij dynamisch: bedrag nergens gevonden.":
    "Export deduction with dynamic: amount not found anywhere.",
  "Of de vaste leveringskosten van € 6,99 met of zonder btw zijn, staat er niet.":
    "It does not say whether the fixed supply costs of € 6.99 include VAT.",
  "Vast en variabel: de terugleverkosten voor 2027 zijn niet gepubliceerd, en bij vast ook de vergoeding niet. Of de € 0,158372 van het variabele tarievenblad in 2027 over alle teruglevering geldt, zegt het blad niet; daarom niet ingevuld.":
    "Fixed and variable: the export costs for 2027 have not been published, and for fixed the compensation has not been either. The sheet does not say whether the € 0.158372 of the variable tariff sheet applies to all export in 2027; therefore not filled in.",
  "De schalen boven 1.999 kWh volgen uit de regel van € 66,55 per 500 kWh; een maximum is niet gevonden.":
    "The bands above 1,999 kWh follow from the rule of € 66.55 per 500 kWh; no maximum was found.",

  // Energiebesteding
  "Opslag inkoopkosten": "Purchasing costs markup",
  "Energiebesteding (gericht op senioren) werkt met Hezelaer Energy, waarmee je het contract sluit. Dynamisch: ieder uur de marktprijs plus een opslag inkoopkosten; het bedrag is niet gepubliceerd.":
    "Energiebesteding (aimed at older people) works with Hezelaer Energy, with whom you sign the contract. Dynamic: the market price every hour plus a purchasing costs markup; the amount is not published.",
  "Geen regeling voor teruglevering gepubliceerd; Hezelaer rekent terugleveringskosten per kWh over je hele teruglevering, het bedrag staat in je contract. Energiebesteding raadt met zonnepanelen een vast contract aan.":
    "No arrangement for export published; Hezelaer charges export costs per kWh on all your export, the amount is in your contract. With solar panels Energiebesteding recommends a fixed contract.",
  "Vast 1 tot en met 5 jaar, en ZekerVoordeel (april tot en met september dynamisch, oktober tot en met maart vast). Voor teruglevering krijg je 50% van het leveringstarief met btw en zonder energiebelasting, en je betaalt terugleverkosten van € 0,08407 per kWh. Vaste leveringskosten € 8,99 per product per maand met btw.":
    "Fixed 1 to 5 years, and ZekerVoordeel (April to September dynamic, October to March fixed). For export you get 50% of the supply rate including VAT and without energy tax, and you pay export costs of € 0.08407 per kWh. Fixed supply costs € 8.99 per product per month including VAT.",
  "Variabel; de bedragen staan in je contract.": "Variable; the amounts are in your contract.",
  "Gas dynamisch, prijs per dag.": "Dynamic gas, price per day.",
  "Gas vast, 1 tot en met 5 jaar; de prijs staat in je contract.":
    "Fixed gas, 1 up to and including 5 years; the price is in your contract.",
  "Gas variabel; de prijs staat in je contract.": "Variable gas; the price is in your contract.",
  "Opslag van het dynamische contract niet gepubliceerd.": "Markup of the dynamic contract not published.",
  "Of de vaste leveringskosten van € 8,99 ook bij dynamisch gelden.":
    "Whether the fixed supply costs of € 8.99 also apply with dynamic.",
  "Vast: de terugleververgoeding voor 2027 is niet gepubliceerd als bedrag (50% van je eigen leveringstarief). Daarom zijn ook de terugleverkosten van € 0,08407 niet ingevuld: alleen samen kloppen ze. Vul ze allebei in uit je contract.":
    "Fixed: the feed-in compensation for 2027 has not been published as an amount (50% of your own supply rate). That is why the export costs of € 0.08407 are not filled in either: they are only right together. Fill in both from your contract.",
  "Of de terugleverkosten van € 0,08407 met of zonder btw zijn, staat er niet.":
    "Whether the export costs of € 0.08407 include VAT is not stated.",
  "Variabel: de bedragen voor 2027 zijn niet gepubliceerd.":
    "Variable: the amounts for 2027 have not been published.",
  "Uur of kwartier: de pagina's spreken elkaar tegen.":
    "Hour or quarter hour: the pages contradict each other.",

  // Energiedirect
  "Energiedirect, een merk van Essent op hetzelfde platform: (beursprijs + inkoopvergoeding + energiebelasting) × 1,21, per uur met het gemiddelde van de vier kwartierprijzen. Inkoopvergoeding € 0,01694 zonder btw (€ 0,0205 met), uit de prijs-API van Energiedirect.":
    "Energiedirect, a brand of Essent on the same platform: (exchange price + purchasing fee + energy tax) × 1.21, per hour with the average of the four quarter-hour prices. Purchasing fee € 0.01694 excluding VAT (€ 0.0205 including), from the Energiedirect price API.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de beursprijs van het uur zonder btw; de verkoopvergoeding is sinds 1 januari € 0. Is het gemiddelde kale leveringstarief over een maand negatief, dan wordt de terugleververgoeding € 0. Geen terugleverkosten.":
    "Since 1 January 2027 you get the exchange price of the hour without VAT for every kWh; the selling fee has been € 0 since 1 January. If the average bare supply rate over a month is negative, the feed-in compensation becomes € 0. No export costs.",
  "Tot en met 2026 terugleverkosten in 42 schalen: een vast bedrag per dag naar je teruglevering, met btw ('geldig per 1 januari 2025'); de tabel staat op de pagina terugleverkosten. Vanaf 2027 per kWh in plaats van schalen; de bedragen voor 2027 krijg je van de leverancier.":
    "Up to and including 2026 export costs in 42 brackets: a fixed amount per day depending on your export, including VAT ('valid from 1 January 2025'); the table is on the export costs page. From 2027 per kWh instead of brackets; you get the amounts for 2027 from the supplier.",
  "Tot en met 2026 terugleverkosten in dezelfde 42 schalen als bij vast, per dag. Vanaf 2027 per kWh in plaats van schalen; de bedragen voor 2027 krijg je van de leverancier.":
    "Up to and including 2026 export costs in the same 42 brackets as with fixed, per day. From 2027 per kWh instead of brackets; you get the amounts for 2027 from the supplier.",
  "Gas dynamisch; de prijs-API van Energiedirect geeft de gasprijs naast die van stroom.":
    "Dynamic gas; the Energiedirect price API gives the gas price alongside the electricity price.",
  "Gas vast, 1, 2 of 3 jaar; de prijs per m³ staat in je contract.":
    "Fixed gas, 1, 2 or 3 years; the price per m³ is in your contract.",
  "Vaste leveringskosten bij dynamisch: niet gevonden.": "Fixed supply costs with dynamic: not found.",
  "De schalen voor terugleverkosten staan er als 'geldig per 1 januari 2025'; of ze in 2026 gelijk zijn, staat er niet.":
    "The bands for export costs are listed as valid from 1 January 2025; it does not say whether they are the same in 2026.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd. Variabel volgens Selectra (een vergelijker), niet op essent.nl bevestigd: vanaf januari 2027 een vergoeding van € 0,11330 per kWh zonder btw en € 0,03117 terugleverkosten.":
    "Fixed and variable: the amounts for 2027 have not been published. Variable according to Selectra (a comparison site), not confirmed on essent.nl: from January 2027 a compensation of € 0.11330 per kWh without VAT and € 0.03117 export costs.",
  "Dynamisch: de verkoopvergoeding voor 2027 is niet gepubliceerd. Ingevuld staat nog de € 0,02089 van 2026, dus de coach rekent de teruglevering iets te laag. De maandbodem van € 0 rekent hij niet.":
    "Dynamic: the selling fee for 2027 has not been published. The € 0.02089 of 2026 is still filled in, so the coach values export slightly too low. It does not count the monthly floor of € 0.",
  "Dynamisch: de maandbodem van € 0 rekent de coach niet.":
    "Dynamic: the coach does not count the monthly floor of € 0.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; Energiedirect informeert klanten zelf. Zonder die bedragen rekent de coach met € 0 vergoeding en € 0 kosten.":
    "Fixed and variable: the amounts for 2027 have not been published; Energiedirect informs customers itself. Without those amounts the coach calculates with € 0 compensation and € 0 costs.",

  // Energiek
  "Beursprijs-afslag": "Exchange price deduction",
  "Energiek: kwartierprijs EPEX Day Ahead + inkoopvergoeding, vermeerderd met energiebelasting en btw. Inkoopvergoeding € 0,0149 zonder btw (€ 0,018029 met). Vaste leveringskosten € 5,99 per maand met btw.":
    "Energiek: EPEX Day Ahead quarter-hour price + purchasing fee, plus energy tax and VAT. Purchasing fee € 0.0149 excluding VAT (€ 0.018029 including). Fixed supply costs € 5.99 per month including VAT.",
  "Je krijgt de beursprijs van het kwartier zonder btw, min de beursprijs-afslag van € 0,0149 per kWh. Geen vaste terugleverkosten.":
    "You get the exchange price of the quarter hour without VAT, minus the exchange price deduction of € 0.0149 per kWh. No fixed export costs.",
  "Terugleverkosten € 0,0605 per kWh met btw over alle teruglevering, zonder schalen, bij 1 en 3 jaar vast. Terugleververgoeding zonder btw, over alle teruglevering: 1 jaar vast € 0,09 (was € 0,075), 3 jaar vast € 0,07. Ingevuld: 1 jaar.":
    "Export costs € 0.0605 per kWh including VAT on all export, without brackets, for 1 and 3 years fixed. Feed-in compensation without VAT, on all export: 1 year fixed € 0.09 (was € 0.075), 3 years fixed € 0.07. Filled in: 1 year.",
  "Terugleverkosten € 0,0605 per kWh met btw over alle teruglevering, zonder schalen (was € 0,069). Terugleververgoeding € 0,11 per kWh, zonder btw (was € 0,075). Uit de product-API, bijgewerkt 28-12-2026.":
    "Export costs € 0.0605 per kWh including VAT on all export, without brackets (was € 0.069). Feed-in compensation € 0.11 per kWh, without VAT (was € 0.075). From the product API, updated 28-12-2026.",
  "Gas vast, 1 of 3 jaar; de prijs per m³ staat in je contract.":
    "Fixed gas, 1 or 3 years; the price per m³ is in your contract.",
  "Gas variabel, ook als Energiek Duo: dynamische stroom met variabel gas.":
    "Variable gas, also as Energiek Duo: dynamic electricity with variable gas.",
  "De beursprijs-afslag, de terugleverkosten en de terugleververgoeding komen uit velden van de product-API van Energiek; wat elk veld betekent is afgeleid uit die API en de tekst op de site, niet letterlijk zo gezegd.":
    "The exchange price deduction, the export costs and the export tariff come from fields in the Energiek product API; what each field means is derived from that API and the text on the site, not stated literally.",
  "Wat er bij een negatieve prijs met teruglevering gebeurt: niet beschreven.":
    "What happens with export at a negative price: not described.",

  // EnergyZero
  "EnergyZero: kwartierprijs EPEX + inkoopvergoeding, met energiebelasting en 21% btw over alles. De prijs-API van EnergyZero gaf op 18-10-2026 € 0,01853 inkoopvergoeding zonder btw (€ 0,02242 met); de kennisbank noemt € 0,028 zonder btw voor 2026. Vaste leveringskosten volgens Gaslicht.com € 7,49 per maand met btw.":
    "EnergyZero: EPEX quarter-hour price + purchasing fee, with energy tax and 21% VAT on everything. On 18-10-2026 the EnergyZero price API gave a purchasing fee of € 0.01853 excluding VAT (€ 0.02242 including); the knowledge base mentions € 0.028 excluding VAT for 2026. Fixed supply costs according to Gaslicht.com € 7.49 per month including VAT.",
  "Je krijgt voor elke kWh de beursprijs min een verkoopvergoeding (in 2026 € 0,02242 per kWh). Geen vaste terugleverkosten. Met de gratis module ZonOptimaal zet EnergyZero sinds 1 januari je zonnepanelen uit zodra de beursprijs negatief is.":
    "For every kWh you get the exchange price minus a selling fee (€ 0.02242 per kWh in 2026). No fixed export costs. With the free ZonOptimaal module EnergyZero has switched your solar panels off since 1 January as soon as the exchange price is negative.",
  "Alleen het wettelijke modelcontract: een verkoopvergoeding van € 0,02242 met btw per teruggeleverde kWh, en tot en met 2026 over een jaaroverschot € 0,045 per kWh terug.":
    "Only the statutory model contract: a selling fee of € 0.02242 including VAT per exported kWh, and up to and including 2026 € 0.045 per kWh back on an annual surplus.",
  "Inkoopvergoeding niet ingevuld: de prijs-API (18-10-2026) en Gaslicht.com (prijswijziging 14-10-2026) zeggen € 0,01853 zonder btw, de kennisbank van EnergyZero € 0,028 zonder btw voor 2026, en Overstappen.nl rekent bij merken op dit platform met € 0,03388 met btw. Omdat de core-integratie de inkoopvergoeding niet bevat, kan de controle het niet nagaan.":
    "Purchasing fee not filled in: the price API (18-10-2026) and Gaslicht.com (price change 14-10-2026) say € 0.01853 excluding VAT, the EnergyZero knowledge base € 0.028 excluding VAT for 2026, and Overstappen.nl uses € 0.03388 including VAT for brands on this platform. Because the core integration does not include the purchasing fee, the check cannot verify it.",
  "Verkoopvergoeding bij dynamisch niet ingevuld: € 0,02242 staat bij het modelcontract met btw en in de ZonOptimaal-voorwaarden zonder btw-vermelding; het bedrag voor 2027 is niet gepubliceerd.":
    "Selling fee for dynamic not filled in: € 0.02242 is listed with the model contract including VAT and in the ZonOptimaal terms without mention of VAT; the amount for 2027 has not been published.",
  "Vaste leveringskosten alleen van Gaslicht.com.": "Fixed supply costs only from Gaslicht.com.",
  "De core-integratie EnergyZero noemt een prijs all-in, maar daar zit de inkoopvergoeding niet in; hij ligt € 0,0224 per kWh onder je echte prijs.":
    "The EnergyZero core integration calls a price all-in, but the purchasing fee is not in it; it is € 0.0224 per kWh below your real price.",

  // ENGIE
  "ENGIE: beursprijs per uur (EPEX Day Ahead) + inkoopvergoeding + energiebelasting, met btw. Inkoopvergoeding € 0,0157 zonder btw (€ 0,018997 met), uit het aanbod voor nieuwe klanten. Vaste leveringskosten € 0,2285 per dag met btw, ongeveer € 6,95 per maand.":
    "ENGIE: exchange price per hour (EPEX Day Ahead) + purchasing fee + energy tax, including VAT. Purchasing fee € 0.0157 excluding VAT (€ 0.018997 including), from the offer for new customers. Fixed supply costs € 0.2285 per day including VAT, about € 6.95 per month.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de beursprijs van het uur zonder btw en energiebelasting, verminderd met een verkoopvergoeding. Geen terugleverkosten; de vergoeding kan negatief zijn.":
    "Since 1 January 2027 you get the exchange price of the hour without VAT and energy tax for every kWh, reduced by a selling fee. No export costs; the compensation can be negative.",
  "Terugleverkosten per kWh over alle teruglevering, zonder schalen, met btw: 1 jaar vast € 0,1668, 2 jaar € 0,1464, 3 jaar € 0,1335. Terugleververgoeding zonder btw: € 0,1768, € 0,1564 en € 0,14345, in oktober 2026 voor wat na salderen overbleef. Uit het aanbod voor nieuwe klanten op 18-10-2026.":
    "Export costs per kWh on all export, without brackets, including VAT: 1 year fixed € 0.1668, 2 years € 0.1464, 3 years € 0.1335. Feed-in compensation without VAT: € 0.1768, € 0.1564 and € 0.14345, in October 2026 for what was left after netting. From the offer for new customers on 18-10-2026.",
  "ENGIE Open: terugleverkosten € 0,1902 per kWh met btw over alle teruglevering, zonder schalen; terugleververgoeding € 0,2002 per kWh, zonder btw, in oktober 2026 voor wat na salderen overbleef. Uit het aanbod voor nieuwe klanten op 18-10-2026.":
    "ENGIE Open: export costs € 0.1902 per kWh including VAT on all export, without brackets; feed-in compensation € 0.2002 per kWh, without VAT, in October 2026 for what was left after netting. From the offer for new customers on 18-10-2026.",
  "Gas vast; de prijs per m³ staat in je contract.": "Fixed gas; the price per m³ is in your contract.",
  "Gas variabel (ENGIE Open); de prijs per m³ staat in je contract.":
    "Variable gas (ENGIE Open); the price per m³ is in your contract.",
  "Alle bedragen komen uit het aanbod voor nieuwe klanten op 18-10-2026 (start rond half november); ze kunnen per klant en startdatum verschillen.":
    "All amounts come from the offer for new customers on 18-10-2026 (starting around mid November); they can differ per customer and start date.",
  "ENGIE gaat naar kwartierprijzen 'vanaf dat en/of enig moment', zonder datum.":
    "ENGIE is moving to quarter-hour prices 'from that and/or any moment', without a date.",
  "Verkoopvergoeding bij dynamisch: de voorwaarden trekken hem af, de productpagina zegt 'ENGIE rekent geen verkoopvergoeding'. Ingevuld staat de € 0,0157 van oktober 2026; het bedrag voor 2027 is niet gepubliceerd.":
    "Selling fee for dynamic: the terms deduct it, the product page says 'ENGIE does not charge a selling fee'. The € 0.0157 of October 2026 is filled in; the amount for 2027 has not been published.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd. Bij variabel staan die van oktober 2026 ingevuld, en die gelden nu over alle teruglevering.":
    "Fixed and variable: the amounts for 2027 have not been published. For variable those of October 2026 are filled in, and they now apply to all export.",
  "De HACS-integratie van ENGIE geeft de kale day-ahead-prijs, zonder energiebelasting en inkoopvergoeding.":
    "The ENGIE HACS integration gives the bare day-ahead price, without energy tax and purchasing fee.",

  // Essent
  "Essent: (beursprijs + inkoopvergoeding + energiebelasting) × 1,21, per uur met het gemiddelde van de vier kwartierprijzen. Inkoopvergoeding € 0,02089 zonder btw (€ 0,02528 met), uit de prijs-API van Essent.":
    "Essent: (exchange price + purchasing fee + energy tax) × 1.21, per hour with the average of the four quarter-hour prices. Purchasing fee € 0.02089 excluding VAT (€ 0.02528 including), from the Essent price API.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de beursprijs van het uur zonder btw, min een verkoopvergoeding. Essent zegt dat die vanaf 1 januari lager wordt dan de € 0,02089 van 2026. Is het gemiddelde kale leveringstarief over een maand negatief, dan wordt de terugleververgoeding € 0. Geen terugleverkosten.":
    "Since 1 January 2027 you get the exchange price of the hour without VAT for every kWh, minus a selling fee. Essent says it will be lower from 1 January than the € 0.02089 of 2026. If the average bare supply rate over a month is negative, the feed-in compensation becomes € 0. No export costs.",
  "Gas dynamisch; de prijs-API van Essent en de core-integratie geven de gasprijs met inkoopvergoeding en energiebelasting.":
    "Dynamic gas; the Essent price API and the core integration give the gas price with purchasing fee and energy tax.",
  "Vaste leveringskosten bij dynamisch alleen van vergelijkers, en die spreken elkaar tegen (€ 7,49 tegen € 10,49 tot € 10,99).":
    "Fixed supply costs with dynamic only from comparison sites, and they contradict each other (€ 7.49 against € 10.49 to € 10.99).",
  "De core-integratie Essent is waarschijnlijk stuk sinds juni 2026: de prijs-API vraagt een extra header die de bibliotheek niet meestuurt.":
    "The Essent core integration has probably been broken since June 2026: the price API asks for an extra header that the library does not send.",

  // Frank Energie
  "Inkoopvergoeding teruglevering": "Purchasing fee on export",
  "Terugleverbonus": "Export bonus",
  "Frank Energie: (marktprijs + energiebelasting) × 1,21, plus € 0,01815 inkoopvergoeding met btw (€ 0,015 zonder), uit de prijs-API van Frank. In de app kies je zelf tussen kwartier- en uurprijzen.":
    "Frank Energie: (market price + energy tax) × 1.21, plus a € 0.01815 purchasing fee including VAT (€ 0.015 excluding), from the Frank price API. In the app you choose between quarter-hour and hourly prices yourself.",
  "Je krijgt de EPEX-marktprijs van het uur of kwartier van teruglevering, sinds 2027 zonder energiebelasting en btw. Terugleverkosten zijn er niet, behalve de inkoopvergoeding teruglevering; of die erbij komt of eraf gaat, zegt Frank niet eenduidig. Met de dienst Slim Terugleveren komt er overdag, bij een positieve prijs, een terugleverbonus van ongeveer 15% over de marktprijs bij, tot 7.500 kWh per jaar; de hoogte bepaalt Frank zelf, en over de bonus rekent Frank btw.":
    "You get the EPEX market price of the hour or quarter hour of export, since 2027 without energy tax and VAT. There are no export costs, except the purchasing fee on export; Frank does not say clearly whether it is added or deducted. With the Slim Terugleveren service, during the day and at a positive price, an export bonus of about 15% on the market price is added, up to 7,500 kWh per year; Frank sets the amount itself, and Frank charges VAT on the bonus.",
  "Vaste terugleveringskosten: een vast bedrag per dag naar je opgewekte stroom per jaar, in schalen die op het tarievenblad bij je overeenkomst staan. De terugleververgoeding staat ook in je overeenkomst.":
    "Fixed export costs: a fixed amount per day depending on your generated electricity per year, in brackets listed on the tariff sheet of your agreement. The feed-in compensation is also in your agreement.",
  "Vaste terugleveringskosten: een vast bedrag per dag naar je opgewekte stroom per jaar, in schalen die op het tarievenblad bij je overeenkomst staan. De terugleververgoeding staat ook in je overeenkomst en kan met elke tariefwijziging veranderen.":
    "Fixed export costs: a fixed amount per day depending on your generated electricity per year, in brackets listed on the tariff sheet of your agreement. The feed-in compensation is also in your agreement and can change with every tariff change.",
  "Gas dynamisch.": "Dynamic gas.",
  "Gas vast, ook naast dynamische stroom (Dynamisch Product met Vaste Gasprijs) en als wintervast contract.":
    "Fixed gas, also alongside dynamic electricity (Dynamisch Product met Vaste Gasprijs) and as a winter-fixed contract.",
  "Inkoopvergoeding teruglevering niet ingevuld: de kennisbank zegt € 0,0182 bovenop de marktprijs, de productvoorwaarden noemen hem als enige terugleverkosten, Gaslicht.com zegt 'in mindering', Keuze.nl € 0,0127 eraf zonder Slim Terugleveren.":
    "Purchasing fee on export not filled in: the knowledge base says € 0.0182 on top of the market price, the product terms name it as the only export costs, Gaslicht.com says 'deducted', Keuze.nl € 0.0127 off without Slim Terugleveren.",
  "Terugleverbonus: Frank zegt ongeveer 15%, de voorwaarden zeggen variabel en naar eigen inzicht; daarom geen percentage ingevuld.":
    "Export bonus: Frank says about 15%, the terms say variable and at its own discretion; so no percentage filled in.",
  "Uur of kwartier kies je zelf in de app; hier staat kwartier, de standaard van de HACS-integratie.":
    "You choose hour or quarter hour yourself in the app; quarter hour is set here, the default of the HACS integration.",
  "Vaste leveringskosten alleen van vergelijkers, en die verschillen: € 6,00 (Gaslicht.com) tegen € 7,00 (Overstappen.nl).":
    "Fixed supply costs only from comparison sites, and they differ: € 6.00 (Gaslicht.com) against € 7.00 (Overstappen.nl).",
  "Vast en variabel: de bedragen van de schalen en de terugleververgoeding voor 2027 zijn niet gepubliceerd.":
    "Fixed and variable: the bracket amounts and the feed-in compensation for 2027 have not been published.",

  // Gewoon Energie
  "Gewoon Energie is een handelsnaam van Innova Energie. Vast 1 of 3 jaar: de terugleverkosten en de terugleververgoeding staan in je persoonlijke aanbod; een openbaar tariefblad is er niet.":
    "Gewoon Energie is a trade name of Innova Energie. Fixed 1 or 3 years: the export costs and the export tariff are in your personal offer; there is no public tariff sheet.",
  "Gewoon Energie is een handelsnaam van Innova Energie. Tot en met 2026 terugleverkosten € 0,1331 per kWh met btw over elke teruggeleverde kWh, en voor wat na salderen overbleef € 0,05 per kWh. Vanaf 2027 (tariefblad 1 januari 2027): terugleverkosten € 0,09264 per kWh met btw, en een terugleververgoeding van 50% van het normaaltarief, € 0,10946 per kWh, voor een huishouden zonder btw. Vaste leveringskosten € 107,69 per jaar met btw.":
    "Gewoon Energie is a trade name of Innova Energie. Up to and including 2026 export costs € 0.1331 per kWh including VAT on every exported kWh, and € 0.05 per kWh for what was left after netting. From 2027 (tariff sheet 1 January 2027): export costs € 0.09264 per kWh including VAT, and a feed-in compensation of 50% of the normal rate, € 0.10946 per kWh, without VAT for a household. Fixed supply costs € 107.69 per year including VAT.",
  "Gas vast, 1 of 3 jaar; de prijs per m³ staat in je aanbod.":
    "Fixed gas, 1 or 3 years; the price per m³ is in your offer.",
  "Gas variabel; de prijs per m³ staat op het variabele tariefblad.":
    "Variable gas; the price per m³ is on the variable tariff sheet.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd; ze staan alleen in het persoonlijke aanbod.":
    "Fixed: the amounts for 2027 have not been published; they are only in the personal offer.",
  "De terugleververgoeding vanaf 2027 is 50% van je eigen normaaltarief; ingevuld staat het bedrag van het tariefblad, en dat moet bij een nieuwe prijs met de hand mee.":
    "The feed-in compensation from 2027 is 50% of your own normal rate; the amount of the tariff sheet is filled in, and it has to be updated by hand with a new price.",
  "Of het variabele tarief nog voor nieuwe klanten geldt; de site verkoopt vooral vast.":
    "Whether the variable rate still applies to new customers; the site mainly sells fixed.",

  // Gezinsenergie
  "Gezinsenergie is tussenpersoon; je contract sluit je met Hezelaer Energy. Bij dynamisch betaal je de beursprijs plus een inkoopvergoeding. Er zijn geen bedragen gepubliceerd; het aanbod gaat op maat.":
    "Gezinsenergie is an intermediary; you sign your contract with Hezelaer Energy. With dynamic you pay the exchange price plus a purchasing fee. No amounts are published; the offer is tailored.",
  "Tot en met 2026 kreeg je voor elke teruggeleverde kWh het tarief van dat uur, inclusief energiebelasting. Over teruglevering vanaf 2027 publiceren Gezinsenergie en Hezelaer niets. Hezelaer rekent terugleveringskosten per kWh over je hele teruglevering; het bedrag staat in je contract.":
    "Up to and including 2026 you got the rate of that hour for every exported kWh, including energy tax. Gezinsenergie and Hezelaer publish nothing about export from 2027. Hezelaer charges export costs per kWh on all your export; the amount is in your contract.",
  "Vast 1 of 3 jaar, en dynamisch-vast (zomer dynamisch, winter 6 maanden vast). Bedragen voor levering en teruglevering op maat; Hezelaer rekent terugleveringskosten per kWh, het bedrag staat in je contract.":
    "Fixed 1 or 3 years, and dynamic-fixed (dynamic in summer, fixed for 6 months in winter). Amounts for supply and export are tailored; Hezelaer charges export costs per kWh, the amount is in your contract.",
  "Variabel, op maat; Hezelaer rekent terugleveringskosten per kWh, het bedrag staat in je contract.":
    "Variable, tailored; Hezelaer charges export costs per kWh, the amount is in your contract.",
  "Gas vast, via Hezelaer Energy; de prijs staat in je contract.":
    "Fixed gas, through Hezelaer Energy; the price is in your contract.",
  "Gas variabel, via Hezelaer Energy; de prijs staat in je contract.":
    "Variable gas, through Hezelaer Energy; the price is in your contract.",
  "Geen enkel tarief gepubliceerd; het aanbod gaat op maat.":
    "Not a single tariff published; the offer is tailored.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd.":
    "Fixed and variable: the amounts for 2027 have not been published.",
  "Het minimum per kwartier en de maandbodem van € 0 bij dynamisch rekent de coach niet.":
    "The coach does not count the minimum per quarter hour or the monthly floor of € 0 for dynamic.",
  "Uur of kwartier: de FAQ zegt uur, de pagina dynamisch-vast kwartierprijzen, en Hezelaer rekent af op de kleinste beschikbare meetgegevens.":
    "Hour or quarter hour: the FAQ says hour, the dynamic-fixed page quarter-hour prices, and Hezelaer bills on the smallest available metering data.",
  "Of de inkoopvergoeding van Hezelaer ook over teruglevering gaat (de voorwaarden zeggen 'verbruikte én/of teruggeleverde hoeveelheid').":
    "Whether the Hezelaer purchasing fee also applies to export (the terms say 'consumed and/or exported quantity').",
  "De privacyverklaring noemt nog VanHelder als vergunninghouder.":
    "The privacy statement still names VanHelder as licence holder.",

  // Greenchoice
  "Het dynamische contract van Greenchoice draait op het platform van EnergyZero, dat dan je leverancier is. De prijs per kwartier is de EPEX-marktprijs plus inkoopvergoeding, energiebelasting en btw; Greenchoice noemt de inkoopvergoeding en de vaste leveringskosten zonder bedrag.":
    "The Greenchoice dynamic contract runs on the EnergyZero platform, which is then your supplier. The price per quarter hour is the EPEX market price plus purchasing fee, energy tax and VAT; Greenchoice names the purchasing fee and the fixed supply costs without an amount.",
  "Je krijgt de actuele terugleververgoeding op het moment dat je panelen stroom leveren, en betaalt een verkoopvergoeding: een vast bedrag per teruggeleverde kWh, volgens Keuze.nl € 0,0224, net als bij EnergyZero. Bij een negatieve prijs betaal je voor teruglevering.":
    "You get the current feed-in compensation at the moment your panels deliver electricity, and pay a selling fee: a fixed amount per exported kWh, according to Keuze.nl € 0.0224, as with EnergyZero. At a negative price you pay for export.",
  "Terugleverkosten per kWh over alle teruglevering, op het tarievenblad bij je contract (volgens Keuze.nl 13,6 cent in 2026). Sinds 2027 krijg je een terugleververgoeding per teruggeleverde kWh, zonder belastingen.":
    "Export costs per kWh on all export, on the tariff sheet of your contract (according to Keuze.nl 13.6 cents in 2026). Since 2027 you get a feed-in compensation per exported kWh, without taxes.",
  "Terugleverkosten per kWh over alle teruglevering, op het tarievenblad bij je contract. Bij het modelcontract variabel per 1 januari 2027: € 0,09074 per kWh met btw, en een terugleververgoeding van € 0,12074 per kWh, zonder btw.":
    "Export costs per kWh on all export, on the tariff sheet of your contract. For the model contract variable from 1 January 2027: € 0.09074 per kWh including VAT, and a feed-in compensation of € 0.12074 per kWh, without VAT.",
  "Gas dynamisch, prijs per dag, met inkoopvergoeding, energiebelasting en btw.":
    "Dynamic gas, price per day, with purchasing fee, energy tax and VAT.",
  "Gas variabel; de prijs per m³ staat op het tarievenblad bij je contract.":
    "Variable gas; the price per m³ is on the tariff sheet with your contract.",
  "Inkoopvergoeding en vaste leveringskosten van het dynamische contract staan niet op de site van Greenchoice; of de bedragen van EnergyZero zelf gelden, is niet bevestigd.":
    "The purchasing fee and fixed supply costs of the dynamic contract are not on the Greenchoice site; it is not confirmed whether the amounts of EnergyZero itself apply.",
  "De verkoopvergoeding van € 0,0224 komt van Keuze.nl en klopt met EnergyZero, maar Greenchoice noemt zelf geen bedrag.":
    "The selling fee of € 0.0224 comes from Keuze.nl and matches EnergyZero, but Greenchoice does not state an amount itself.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd; Keuze.nl (€ 0,15) en Overstappen.nl (€ 0,0846) spraken elkaar in 2026 tegen.":
    "Fixed: the amounts for 2027 have not been published; Keuze.nl (€ 0.15) and Overstappen.nl (€ 0.0846) contradicted each other in 2026.",
  "Dynamisch: of de terugleververgoeding met of zonder btw is, staat er niet.":
    "Dynamic: whether the feed-in compensation includes VAT is not stated.",
  "De HACS-integratie van Greenchoice geeft de tarieven van een vast of variabel contract, geen dynamische prijs. De core-integratie EnergyZero geeft een all-in prijs zonder inkoopvergoeding.":
    "The Greenchoice HACS integration gives the tariffs of a fixed or variable contract, no dynamic price. The EnergyZero core integration gives an all-in price without purchasing fee.",

  // GroeneStroomLokaal
  "GroeneStroomLokaal is een wederverkoper van EnergyZero, zonder eigen vergunning. Flexcontract (voorwaarden april 2021): EPEX-prijs + inkoopkosten, vermeerderd met energiebelasting en btw. Op de eigen site staan geen bedragen; Overstappen.nl noemt € 0,03388 opslag en € 5 vaste kosten per maand.":
    "GroeneStroomLokaal is a reseller of EnergyZero, without its own licence. Flexcontract (terms April 2021): EPEX price + purchasing costs, plus energy tax and VAT. Its own site shows no amounts; Overstappen.nl mentions € 0.03388 markup and € 5 fixed costs per month.",
  "Kennisbank (2020): tot en met 2026 kreeg je binnen salderen het actuele uurtarief inclusief belastingen en inkoopkosten. Over teruglevering vanaf 2027 is niets gepubliceerd.":
    "Knowledge base (2020): up to and including 2026 you got the current hourly rate including taxes and purchasing costs within netting. Nothing has been published about export from 2027.",
  "Tot 3 jaar vast. Kennisbank (2020): tot en met 2026 teruglevering tegen hetzelfde tarief als afname, inclusief inkoopkosten en belastingen, en netto teruglevering tegen het overeengekomen tarief. Over terugleverkosten en over 2027 is niets gevonden.":
    "Up to 3 years fixed. Knowledge base (2020): up to and including 2026 export at the same rate as consumption, including purchasing costs and taxes, and net export at the agreed rate. Nothing was found about export costs or about 2027.",
  "Of GroeneStroomLokaal nog nieuwe klanten aanneemt: het certificaat van de site was verlopen en de voorwaarden en kennisbank zijn van 2020 en 2021.":
    "Whether GroeneStroomLokaal still takes on new customers: the site's certificate had expired and the terms and knowledge base date from 2020 and 2021.",
  "Opslag en vaste kosten alleen van Overstappen.nl, zonder btw-vermelding; daarom niet ingevuld.":
    "Markup and fixed costs only from Overstappen.nl, without mention of VAT; so not filled in.",
  "Uur of kwartier: de voorwaarden van 2021 zeggen uur, de huidige stand is niet gevonden.":
    "Hour or quarter hour: the 2021 terms say hour, the current situation was not found.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd, en bij dynamisch ook de verkoopvergoeding en wat er bij een negatieve prijs gebeurt niet; mogelijk gelden die van EnergyZero.":
    "Fixed: the amounts for 2027 have not been published, and for dynamic neither have the selling fee and what happens at a negative price; possibly those of EnergyZero apply.",
  "De core-integratie EnergyZero geeft een all-in prijs zonder inkoopkosten.":
    "The EnergyZero core integration gives an all-in price without purchasing costs.",

  // Groenmij
  "Groenmij levert op de vergunning van ServiceHouse (onderdeel van Coolblue). Vast 1, 3 of 5 jaar; tarieven en terugleverkosten zijn niet gepubliceerd.":
    "Groenmij supplies under the licence of ServiceHouse (part of Coolblue). Fixed 1, 3 or 5 years; tariffs and export costs are not published.",
  "Of Groenmij nog nieuwe klanten aanneemt: de aanmeldsite was op 18-10-2026 onbereikbaar.":
    "Whether Groenmij still takes on new customers: the sign-up site could not be reached on 18-10-2026.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd, ook de terugleverkosten en de terugleververgoeding niet.":
    "Fixed: the amounts for 2027 have not been published, nor the export costs and the feed-in compensation.",

  // Groenpand Energie
  "Opslag": "Markup",
  "Groenpand Energie (handelsnaam van Chiriqui B.V., eigen vergunning): marktprijs + opslag van € 0,02 zonder btw (€ 0,0242 met), plus energiebelasting en 21% btw, volgens de tariefwidget op de site. Vastrecht € 8,47 per maand.":
    "Groenpand Energie (trade name of Chiriqui B.V., own licence): market price + markup of € 0.02 excluding VAT (€ 0.0242 including), plus energy tax and 21% VAT, according to the tariff widget on the site. Standing charge € 8.47 per month.",
  "Volgens de gegevens achter de tariefwidget krijg je de kale marktprijs min een afslag van € 0,02 per kWh zonder btw (€ 0,0242 met). Bij negatieve prijzen betaal je zelf voor teruglevering.":
    "According to the data behind the tariff widget you get the bare market price minus a deduction of € 0.02 per kWh excluding VAT (€ 0.0242 including). With negative prices you pay for export yourself.",
  "Nieuwe klanten: alleen het modelcontract 1 jaar vast (per 1 april 2026), andere vaste tarieven op aanvraag. Tot en met 2026 een netto terugleververgoeding van € 0,02 per kWh met btw, voor wat je op jaarbasis meer terugleverde dan afnam. Vastrecht € 22,99 per maand met btw.":
    "New customers: only the model contract 1 year fixed (from 1 April 2026), other fixed rates on request. Up to and including 2026 a net feed-in compensation of € 0.02 per kWh including VAT, for what you exported more than you consumed on an annual basis. Standing charge € 22.99 per month including VAT.",
  "Nieuwe klanten: alleen het modelcontract variabel (per 1 april 2026). Tot en met 2026 een netto terugleververgoeding van € 0,02 per kWh met btw, voor wat je op jaarbasis meer terugleverde dan afnam. Bestaande variabele tarieven wijzigen maandelijks.":
    "New customers: only the model contract variable (from 1 April 2026). Up to and including 2026 a net feed-in compensation of € 0.02 per kWh including VAT, for what you exported more than you consumed on an annual basis. Existing variable rates change monthly.",
  "Gas variabel; de prijs staat in de tariefwidget op de site.":
    "Variable gas; the price is in the tariff widget on the site.",
  "Uur of kwartier: de eigen pagina zegt per uur (met voorbeelden uit 2024), de voorwaarden laten het open.":
    "Hour or quarter hour: its own page says per hour (with examples from 2024), the terms leave it open.",
  "Of het vastrecht van € 8,47 met of zonder btw is, staat er niet (8,47 is precies 7,00 × 1,21).":
    "It does not say whether the standing charge of € 8.47 includes VAT (8.47 is exactly 7.00 × 1.21).",
  "De afslag bij teruglevering staat alleen in de gegevens achter de widget, en of Groenpand teruglevering met of zonder btw vergoedt, zegt het niet; daarom niet ingevuld.":
    "The deduction on export is only in the data behind the widget, and it does not say whether Groenpand pays for export with or without VAT; so not filled in.",
  "De modelcontracttarieven zijn van 1 april 2026; het variabele modelcontract wijzigt per kwartaal.":
    "The model contract tariffs date from 1 April 2026; the variable model contract changes every quarter.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd. Ingevuld staat nog de € 0,02 van 2026; Groenpand noemt zelf het wettelijke minimum van 50% van het stroomtarief, en daar ligt € 0,02 ver onder.":
    "Fixed and variable: the amounts for 2027 have not been published. The € 0.02 of 2026 is still filled in; Groenpand itself mentions the statutory minimum of 50% of the electricity rate, and € 0.02 is far below that.",
  "Terugleverkosten bij vast en variabel: 'geen terugleverboetes' op de site, maar de bevestigingsbrieven hebben een veld voor terugleverkosten.":
    "Export costs with fixed and variable: 'no export penalties' on the site, but the confirmation letters have a field for export costs.",

  // Hegg Energy
  "Hegg Energie Diensten is een handelsnaam van EnergyZero en draait op dat platform. Kwartierprijs EPEX + inkoopvergoeding, vermeerderd met energiebelasting en btw. Inkoopvergoeding € 0,02242 per kWh (bij de varianten Batterij sturing en V2G € 0,017), zonder btw-vermelding. Vaste leveringskosten € 7,50 per maand per aansluiting.":
    "Hegg Energie Diensten is a trade name of EnergyZero and runs on that platform. EPEX quarter-hour price + purchasing fee, plus energy tax and VAT. Purchasing fee € 0.02242 per kWh (€ 0.017 for the Batterij sturing and V2G variants), without mention of VAT. Fixed supply costs € 7.50 per month per connection.",
  "Je krijgt de kwartierprijs min een verkoopvergoeding van € 0,02242 per kWh (bij Batterij sturing en V2G € 0), ook over teruglevering uit een batterij of auto. Hegg rekent geen terugleverkosten. Sinds 2027 is dat de kale beursprijs, zonder energiebelasting en btw.":
    "You get the quarter-hour price minus a selling fee of € 0.02242 per kWh (€ 0 with Batterij sturing and V2G), also on export from a battery or car. Hegg charges no export costs. Since 2027 that is the bare exchange price, without energy tax and VAT.",
  "Gas dynamisch (variant Alleen gas/stroom); vaste leveringskosten € 7,50 per maand per aansluiting.":
    "Dynamic gas (Alleen gas/stroom variant); fixed supply costs € 7.50 per month per connection.",
  "Of de inkoopvergoeding, de verkoopvergoeding en de vaste kosten met of zonder btw zijn, zegt Hegg niet: de eigen tabel met eerdere inkoopvergoedingen is zonder btw, EnergyZero noemt hetzelfde bedrag als verkoopvergoeding met btw. Daarom niet ingevuld.":
    "Hegg does not say whether the purchasing fee, the selling fee and the fixed costs include VAT: its own table of earlier purchasing fees is excluding VAT, EnergyZero names the same amount as a selling fee including VAT. So not filled in.",
  "Overstappen.nl noemt voor Hegg € 0,03388 per kWh, Hegg zelf € 0,02242.":
    "Overstappen.nl mentions € 0.03388 per kWh for Hegg, Hegg itself € 0.02242.",
  "Of de verkoopvergoeding in 2027 blijft: de supportpagina noemt hem nog, de homepage zegt 'Geen terugleverkosten'.":
    "Whether the selling fee remains in 2027: the support page still mentions it, the home page says 'No export costs'.",
  "De core-integratie EnergyZero geeft een all-in prijs zonder de inkoopvergoeding van Hegg.":
    "The EnergyZero core integration gives an all-in price without the Hegg purchasing fee.",

  // Holland Energie
  "Holland Energie (Nieuw-Hollands Energiebedrijf, vooral zakelijk): de EPEX-kwartierprijs plus een inkoopvergoeding, met btw over alle kosten en heffingen. De link naar de tarieven op de site geeft 'pagina niet gevonden'.":
    "Holland Energie (Nieuw-Hollands Energiebedrijf, mainly business): the EPEX quarter-hour price plus a purchasing fee, with VAT on all costs and levies. The link to the tariffs on the site gives 'page not found'.",
  "Je krijgt de actuele kwartierprijs min een lage vergoeding, en dat blijft zo. Sinds 2027 vervalt de jaarlijkse verrekening met je verbruik, en daarmee het voordeel op de energiebelasting.":
    "You get the current quarter-hour price minus a low fee, and that stays the same. Since 2027 the annual offset against your consumption has ended, and with it the benefit on energy tax.",
  "Modelcontract vast: tot en met 2026 terugleverkosten € 0,01 per kWh en een terugleververgoeding van € 0,026 per kWh (per 1 juli 2026). Vanaf 1 januari 2027 een terugleververgoeding van € 0,20 en terugleverkosten van € 0,18 per kWh, plus € 5,99 per maand vaste terugleverkosten. Alle tarieven met btw. Vaste leveringskosten € 10,99 per maand.":
    "Model contract fixed: up to and including 2026 export costs € 0.01 per kWh and a feed-in compensation of € 0.026 per kWh (from 1 July 2026). From 1 January 2027 a feed-in compensation of € 0.20 and export costs of € 0.18 per kWh, plus € 5.99 per month fixed export costs. All rates including VAT. Fixed supply costs € 10.99 per month.",
  "Modelcontract variabel: tot en met 2026 terugleverkosten € 0,01 per kWh en een terugleververgoeding van € 0,026 per kWh (per 1 juli 2026). Vanaf 1 januari 2027 een terugleververgoeding van € 0,20 en terugleverkosten van € 0,18 per kWh, plus € 5,99 per maand vaste terugleverkosten. Alle tarieven met btw. Vaste leveringskosten € 10,99 per maand.":
    "Model contract variable: up to and including 2026 export costs € 0.01 per kWh and a feed-in compensation of € 0.026 per kWh (from 1 July 2026). From 1 January 2027 a feed-in compensation of € 0.20 and export costs of € 0.18 per kWh, plus € 5.99 per month fixed export costs. All rates including VAT. Fixed supply costs € 10.99 per month.",
  "Gas vast, in hetzelfde modelcontract als stroom.": "Fixed gas, in the same model contract as electricity.",
  "Gas variabel, in hetzelfde modelcontract als stroom.":
    "Variable gas, in the same model contract as electricity.",
  "Inkoopvergoeding en vaste leveringskosten van het dynamische contract niet gevonden.":
    "Purchasing fee and fixed supply costs of the dynamic contract not found.",
  "Teruglevering bij dynamisch: de hoogte van de vergoeding die van de kwartierprijs afgaat, en de btw, staan er niet.":
    "Export with dynamic: the amount of the fee deducted from the quarter-hour price, and the VAT, are not stated.",
  "De pagina's over salderen zijn voor zakelijke klanten geschreven.":
    "The pages about net metering are written for business customers.",
  "De bedragen bij vast en variabel gelden voor het modelcontract; of huishoudens andere vaste of variabele contracten kunnen kiezen, staat er niet.":
    "The amounts for fixed and variable apply to the model contract; it does not say whether households can choose other fixed or variable contracts.",
  "Vast en variabel: de vaste terugleverkosten van € 5,99 per maand staan niet in de velden, alleen de kosten per kWh. Of de vergoeding van € 0,20 met btw is, zegt de pagina niet apart; de tarieven staan er als inclusief btw.":
    "Fixed and variable: the fixed export costs of € 5.99 per month are not in the fields, only the costs per kWh. The page does not say separately whether the € 0.20 compensation includes VAT; the rates are listed as including VAT.",

  // Innova Energie
  "Afslag": "Deduction",
  "Innova: de spotprijs per uur (EPEX Day Ahead) plus een opslag per kWh, daarover btw en daarna de energiebelasting. Volgens de voorwaarden staat de opslag op de website, maar daar is hij niet te vinden; vergelijkers noemen € 0,01243 en € 0,018.":
    "Innova: the spot price per hour (EPEX Day Ahead) plus a markup per kWh, VAT on top of that and then the energy tax. According to the terms the markup is on the website, but it cannot be found there; comparison sites mention € 0.01243 and € 0.018.",
  "Voor teruglevering krijg je de gewogen gemiddelde spotprijs min een afslag per kWh (bedrag niet gevonden). Sinds 2027 betaal je bij dynamisch geen terugleverkosten, en de vergoeding over een maand mag niet negatief zijn. De site noemt een 'hoge terugleverbonus' zonder bedrag of voorwaarden.":
    "For export you get the weighted average spot price minus a deduction per kWh (amount not found). Since 2027 you pay no export costs with dynamic, and the compensation over a month may not be negative. The site mentions a 'high export bonus' without amount or conditions.",
  "Vast 1 of 3 jaar: terugleverkosten en vergoeding staan in je persoonlijke aanbod. Bij het modelcontract vast 1 jaar (tariefblad 2 december 2026) vanaf 2027: terugleverkosten € 0,08538 per kWh met btw, en een terugleververgoeding van 50% van het normaaltarief, € 0,10220 per kWh zonder btw. Die bedragen staan ingevuld.":
    "Fixed 1 or 3 years: export costs and compensation are in your personal offer. For the model contract fixed 1 year (tariff sheet 2 December 2026) from 2027: export costs € 0.08538 per kWh including VAT, and a feed-in compensation of 50% of the normal rate, € 0.10220 per kWh without VAT. Those amounts are filled in.",
  "Tot en met 2026 terugleverkosten € 0,1331 per kWh met btw over elke teruggeleverde kWh, en voor wat na salderen overbleef € 0,05 per kWh. Vanaf 2027 (tariefblad 1 januari 2027): terugleverkosten € 0,09264 per kWh met btw, en een terugleververgoeding van 50% van het normaaltarief, € 0,10946 per kWh, voor een huishouden zonder btw. Vaste leveringskosten € 107,69 per jaar met btw.":
    "Up to and including 2026 export costs € 0.1331 per kWh including VAT on every exported kWh, and € 0.05 per kWh for what was left after netting. From 2027 (tariff sheet 1 January 2027): export costs € 0.09264 per kWh including VAT, and a feed-in compensation of 50% of the normal rate, € 0.10946 per kWh, without VAT for a household. Fixed supply costs € 107.69 per year including VAT.",
  "Gas vast, ook als Hybride: dynamische stroom met vast gas.":
    "Fixed gas, also as Hybride: dynamic electricity with fixed gas.",
  "Opslag, afslag en vaste leveringskosten van het dynamische contract: niet op de site, en vergelijkers spreken elkaar tegen (€ 0,01243 en € 0,018 per kWh).":
    "Markup, deduction and fixed supply costs of the dynamic contract: not on the site, and comparison sites contradict each other (€ 0.01243 and € 0.018 per kWh).",
  "Hoogte en voorwaarden van de 'hoge terugleverbonus'.": "Size and conditions of the 'high export bonus'.",
  "Of en wanneer Innova naar kwartierprijzen gaat ('voorlopig uurprijzen', 'verwacht in 2026').":
    "Whether and when Innova moves to quarter-hour prices ('hourly prices for now', 'expected in 2026').",
  "Bij een vast contract met een persoonlijk aanbod staan de bedragen voor 2027 in dat aanbod; ingevuld zijn die van het modelcontract.":
    "For a fixed contract with a personal offer the amounts for 2027 are in that offer; those of the model contract are filled in.",
  "Of het variabele contract nog voor nieuwe klanten openstaat.":
    "Whether the variable contract is still open to new customers.",

  // Kikker Energie
  "Kikker levert vooral via wederverkopers onder hun eigen naam (zoals Noord Dynamic, Dynamiq en Volti); openbaar is alleen het modelcontract (vanaf 1 oktober 2026). Tot en met 2026 terugleverkosten in schalen naar je teruglevering per jaar; je schaal staat in je bevestigingsbrief (schatting € 0,67 per dag bij 2.350 kWh). Voor wat na salderen overbleef € 0,0242 per kWh, met btw.":
    "Kikker mainly supplies through resellers under their own name (such as Noord Dynamic, Dynamiq and Volti); only the model contract is public (from 1 October 2026). Up to and including 2026 export costs in brackets depending on your export per year; your bracket is in your confirmation letter (estimate € 0.67 per day at 2,350 kWh). For what was left after netting € 0.0242 per kWh, including VAT.",
  "Of Kikker zelf nog nieuwe klanten aanneemt buiten wederverkopers om; alleen het modelcontract is openbaar.":
    "Whether Kikker itself still takes on new customers outside its resellers; only the model contract is public.",
  "De schalen van de terugleverkosten zijn niet gepubliceerd.":
    "The bands of the export costs are not published.",
  "Variabel: de bedragen voor 2027 zijn niet gepubliceerd; ingevuld staat nog de € 0,0242 van het modelcontract van oktober 2026.":
    "Variable: the amounts for 2027 have not been published; the € 0.0242 of the October 2026 model contract is still filled in.",
  "De ACM legde Kikker in 2026 een bindende aanwijzing op; het beroep loopt nog.":
    "In 2026 the ACM imposed a binding instruction on Kikker; the appeal is still ongoing.",

  // Live Energy
  "Live Energy, een handelsnaam van OpenSource Energie: leveringstarief zonder btw = EPEX-kwartierprijs + inkoopvergoeding (bij groene stroom ook de kosten van garanties van oorsprong), vermeerderd met energiebelasting en btw. Het bedrag staat in je klantportaal; volgens Selectra € 0,0242 per kWh.":
    "Live Energy, a trade name of OpenSource Energie: supply rate excluding VAT = EPEX quarter-hour price + purchasing fee (for green electricity also the cost of guarantees of origin), plus energy tax and VAT. The amount is in your customer portal; according to Selectra € 0.0242 per kWh.",
  "Je krijgt de prijs van het kwartier min de inkoopvergoeding, en geen terugleverkosten. Tot en met 2029 per kwartier minstens de helft van je stroomprijs zonder energiebelasting en btw; is de prijs onder nul, dan betaal je hooguit de helft. Over een hele maand is de vergoeding nooit lager dan nul.":
    "You get the quarter-hour price minus the purchasing fee, and no export costs. Up to and including 2029 per quarter hour at least half of your electricity price without energy tax and VAT; if the price is below zero, you pay at most half. Over a whole month the compensation is never below zero.",
  "Inkoopvergoeding € 0,0242 alleen van Selectra, zonder btw-vermelding; daarom niet ingevuld.":
    "Purchasing fee € 0.0242 only from Selectra, without mention of VAT; so not filled in.",
  "Vaste leveringskosten en het bedrag dat bij teruglevering afgaat: niet gepubliceerd.":
    "Fixed supply costs and the amount deducted on export: not published.",
  "Het minimum per kwartier en de maandbodem van € 0 rekent de coach niet.":
    "The coach does not count the minimum per quarter hour or the monthly floor of € 0.",

  // Mega
  "Verbruiksopslag": "Consumption markup",
  "Inkooptoeslag": "Purchasing surcharge",
  "Mega: de kwartierprijs bestaat uit de EPEX-prijs, een vaste verbruiksopslag per kWh en de overheidsheffingen (energiebelasting en btw). Mega publiceert de opslag niet; volgens Gaslicht.com € 0,0182 met btw (Keuze.nl € 0,01815), en vaste leveringskosten € 6,05 per maand met btw.":
    "Mega: the quarter-hour price is made up of the EPEX price, a fixed consumption markup per kWh and the government levies (energy tax and VAT). Mega does not publish the markup; according to Gaslicht.com € 0.0182 including VAT (Keuze.nl € 0.01815), and fixed supply costs € 6.05 per month including VAT.",
  "Per kwartier verrekend: voor netto teruglevering de kale kwartierprijs min een inkooptoeslag; volgens Keuze.nl € 0,03025 per kWh. Bij een negatieve prijs betaal je voor teruglevering.":
    "Settled per quarter hour: for net export the bare quarter-hour price minus a purchasing surcharge; according to Keuze.nl € 0.03025 per kWh. At a negative price you pay for export.",
  "Contracten van na 9 januari 2026 betalen een vast bedrag per teruggeleverde kWh, oudere vaste contracten schalen. Terugleverkosten en vergoeding zijn volgens Mega zonder btw, staan in je overeenkomst en blijven na 1 januari 2027 ongewijzigd; Keuze.nl noemt 17,2 cent terugleverkosten.":
    "Contracts from after 9 January 2026 pay a fixed amount per exported kWh, older fixed contracts brackets. According to Mega, export costs and compensation are without VAT, are in your agreement and remain unchanged after 1 January 2027; Keuze.nl mentions 17.2 cents export costs.",
  "Terugleverkosten een vast bedrag per teruggeleverde kWh, geleidelijk ingevoerd sinds 9 januari 2026. Terugleverkosten en vergoeding zijn volgens Mega zonder btw en staan in je overeenkomst.":
    "Export costs are a fixed amount per exported kWh, introduced gradually since 9 January 2026. According to Mega, export costs and tariff are excluding VAT and are in your agreement.",
  "De verbruiksopslag en de vaste leveringskosten komen alleen van vergelijkers (Gaslicht.com, Keuze.nl).":
    "The consumption markup and the fixed supply costs only come from comparison sites (Gaslicht.com, Keuze.nl).",
  "Inkooptoeslag bij teruglevering (€ 0,03025) alleen van Keuze.nl, zonder btw-vermelding; daarom niet ingevuld.":
    "Purchasing surcharge on export (€ 0.03025) only from Keuze.nl, without mention of VAT; so not filled in.",
  "Of Mega de kale kwartierprijs bij teruglevering met of zonder btw vergoedt, staat er niet.":
    "It does not say whether Mega pays the bare quarter-hour price for export with or without VAT.",
  "Terugleverkosten bij vast (17,2 cent) alleen van Keuze.nl.":
    "Export costs with fixed (17.2 cents) only from Keuze.nl.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; ze staan in je overeenkomst.":
    "Fixed and variable: the amounts for 2027 have not been published; they are in your agreement.",

  // NextEnergy
  "NextEnergy: leveringsprijs = beursprijs (het uurgemiddelde van de kwartierprijzen) + inkoopvergoeding, totaalprijs = leveringsprijs + energiebelasting, en btw over alles. Inkoopvergoeding 2,1 cent per kWh met btw voor nieuwe klanten (bestaande klanten naar het moment waarop ze klant werden). Vaste kosten € 7,99 per maand per aansluiting (was € 5,99), zonder btw-vermelding. NextBattery heeft geen inkoopvergoeding.":
    "NextEnergy: supply price = exchange price (the hourly average of the quarter-hour prices) + purchasing fee, total price = supply price + energy tax, and VAT on everything. Purchasing fee 2.1 cents per kWh including VAT for new customers (existing customers according to when they became customers). Fixed costs € 7.99 per month per connection (was € 5.99), without mention of VAT. NextBattery has no purchasing fee.",
  "Terugleveringsprijs = beursprijs min verkoopvergoeding, en voor nieuwe contracten is dat de beursprijs. Geen vaste terugleverkosten. Zonnebonus: 50% over de beursprijs, voor zonnestroom tussen 06:00 en 22:00 en alleen bij een positieve prijs, sinds 1 januari 2027 tot hooguit € 75 per contractjaar (was 6.000 kWh). Met een thuisbatterij, een auto die teruglevert (V2G) of een windturbine vervalt de Zonnebonus sinds 1 januari 2027.":
    "Export price = exchange price minus selling fee, and for new contracts that is the exchange price. No fixed export costs. Zonnebonus: 50% on the exchange price, for solar power between 06:00 and 22:00 and only at a positive price, since 1 January 2027 up to at most € 75 per contract year (was 6,000 kWh). With a home battery, a car that exports (V2G) or a wind turbine the Zonnebonus has lapsed since 1 January 2027.",
  "Gas dynamisch, met 7,9 cent per m³ inkoopvergoeding met btw.":
    "Dynamic gas, with a purchasing fee of 7.9 cents per m³ including VAT.",
  "Gas vast of met een prijsplafond (ook als Wintervast).":
    "Gas fixed or with a price cap (also as Wintervast).",
  "Inkoopvergoeding niet ingevuld: NextEnergy zegt 2,1 cent met btw (de btw-vermelding staat direct na het gasbedrag), Gaslicht.com en Keuze.nl zeggen 2,19 cent, en bestaande klanten kunnen een ander bedrag hebben.":
    "Purchasing fee not filled in: NextEnergy says 2.1 cents including VAT (the mention of VAT comes right after the gas amount), Gaslicht.com and Keuze.nl say 2.19 cents, and existing customers may have a different amount.",
  "Verkoopvergoeding niet ingevuld: NextEnergy zegt dat nieuwe contracten de beursprijs krijgen, Keuze.nl noemt € 0,01.":
    "Selling fee not filled in: NextEnergy says new contracts get the exchange price, Keuze.nl mentions € 0.01.",
  "Of de beursprijs bij teruglevering, en de Zonnebonus daarover, met of zonder btw is, staat er niet.":
    "It does not say whether the exchange price for export, and the Zonnebonus on it, include VAT.",
  "De Zonnebonus geldt van 06:00 tot 22:00; de coach rekent hem van zonsopkomst tot zonsondergang, en telt het maximum van € 75 per contractjaar niet. Heb je een thuisbatterij, een auto die teruglevert of een windturbine, zet het percentage van de Zonnebonus dan op 0.":
    "The Zonnebonus applies from 06:00 to 22:00; the coach counts it from sunrise to sunset, and does not count the maximum of € 75 per contract year. If you have a home battery, a car that exports or a wind turbine, set the Zonnebonus percentage to 0.",
  "De HACS-integratie van larsjuhw leest de anonieme prijzen van het klantportaal, met twee decimalen en zonder je eigen inkoopvergoeding; de entiteitnaam is afgeleid uit de code.":
    "The HACS integration by larsjuhw reads the anonymous prices from the customer portal, with two decimals and without your own purchasing fee; the entity name is derived from the code.",
  "ANWB kondigde op 16-10-2026 aan NextEnergy over te nemen (ACM-goedkeuring nodig); prijzen en voorwaarden kunnen in 2027 veranderen.":
    "On 16-10-2026 ANWB announced it would take over NextEnergy (ACM approval needed); prices and terms may change in 2027.",

  // Noord Dynamic
  "Variabele vergoeding": "Variable fee",
  "Noord Dynamic is een merk op de vergunning van Kikker Energie (niet hetzelfde als Noord Energie). Je betaalt de beursprijs plus een variabele vergoeding; er zijn geen bedragen gepubliceerd.":
    "Noord Dynamic is a brand under the licence of Kikker Energie (not the same as Noord Energie). You pay the exchange price plus a variable fee; no amounts are published.",
  "Niets over teruglevering gepubliceerd.": "Nothing published about export.",
  "Geen tarieven, geen interval en niets over teruglevering gepubliceerd.":
    "No tariffs, no interval and nothing about export published.",
  "Of het merk nog nieuwe klanten aanneemt.": "Whether the brand still takes on new customers.",

  // Noord Energie
  "Variabele leveringsvergoeding": "Variable supply fee",
  "Noord Energie: leveringstarief = beursprijs per kwartier (EPEX Spot Power NL Day Ahead) + inkoopvergoeding, met energiebelasting en btw daarover. De inkoopvergoeding staat in je bevestigingsbrief; volgens Keuze.nl € 0,01936 per kWh. Niet te verwarren met Noord Dynamic, dat via Kikker levert.":
    "Noord Energie: supply rate = exchange price per quarter hour (EPEX Spot Power NL Day Ahead) + purchasing fee, with energy tax and VAT on top. The purchasing fee is in your confirmation letter; according to Keuze.nl € 0.01936 per kWh. Not to be confused with Noord Dynamic, which supplies through Kikker.",
  "Je krijgt de gerealiseerde beursprijs min de overeengekomen variabele leveringsvergoeding (volgens Keuze.nl € 0,0194). Sinds 2027 over alle teruglevering, zonder salderen.":
    "You get the realised exchange price minus the agreed variable supply fee (according to Keuze.nl € 0.0194). Since 2027 on all export, without netting.",
  "Tot en met 2026 terugleverkosten € 0,121 per kWh met btw, voor teruglevering op momenten dat je opwek hoger is dan je verbruik. Vanaf 2027 een terugleververgoeding van 50% van je leveringstarief, en terugleverkosten gelijk aan die vergoeding min € 0,01 (met btw): netto € 0,01 per kWh. Ingevuld als € 0,01 vergoeding en € 0 kosten.":
    "Up to and including 2026 export costs € 0.121 per kWh including VAT, for export at moments when your generation exceeds your consumption. From 2027 a feed-in compensation of 50% of your supply rate, and export costs equal to that compensation minus € 0.01 (including VAT): net € 0.01 per kWh. Filled in as € 0.01 compensation and € 0 costs.",
  "Flexibel, maandelijks opzegbaar. Bij het modelcontract variabel (1 oktober 2026): terugleverkosten € 0,14 en terugleververgoeding € 0,15 per kWh, met btw.":
    "Flexible, cancellable monthly. With the variable model contract (1 October 2026): export costs € 0.14 and export tariff € 0.15 per kWh, including VAT.",
  "Gas vast, ook als hybride: dynamische stroom met vast gas.":
    "Fixed gas, also as hybrid: dynamic electricity with fixed gas.",
  "Inkoop- en verkoopvergoeding bij dynamisch alleen van Keuze.nl, zonder btw-vermelding; daarom niet ingevuld.":
    "Purchasing fee and selling fee with dynamic only from Keuze.nl, without mention of VAT; so not filled in.",
  "Of de terugleverkosten van € 0,121 per kWh ook bij dynamisch gelden: Keuze.nl zegt ja, de dynamische voorwaarden 2026 noemen ze niet.":
    "Whether the export costs of € 0.121 per kWh also apply with dynamic: Keuze.nl says yes, the 2026 dynamic terms do not mention them.",
  "Variabel: de bedragen voor 2027 zijn niet gepubliceerd; het modelcontract variabel van 1 november 2026 noemt nog € 0,15 vergoeding en € 0,14 kosten, en bij Flexibel zijn ook de terugleverkosten niet gevonden.":
    "Variable: the amounts for 2027 have not been published; the model contract variable of 1 November 2026 still gives € 0.15 compensation and € 0.14 costs, and for Flexibel the export costs were not found either.",

  // om | nieuwe energie
  "Inkoopvergoeding levering": "Purchasing fee on supply",
  "om | nieuwe energie: het leveringstarief per kwartier (EPEX Spot Power NL Day Ahead) + inkoopvergoeding levering, daarover energiebelasting en btw. Inkoopvergoeding € 0,020661 zonder btw; voor consumenten staat hij als € 0,13585 per kWh met btw en energiebelasting. Vaste leveringskosten € 0,281781 per dag met btw.":
    "om | nieuwe energie: the supply rate per quarter hour (EPEX Spot Power NL Day Ahead) + purchasing fee on supply, with energy tax and VAT on top. Purchasing fee € 0.020661 excluding VAT; for consumers it is listed as € 0.13585 per kWh including VAT and energy tax. Fixed supply costs € 0.281781 per day including VAT.",
  "Je krijgt de marktprijs van het kwartier min de inkoopvergoeding teruglevering (€ 0,025 met btw, € 0,020661 zonder). Sinds 1 januari 2027 is de saldering gestopt; die aftrek blijft.":
    "You get the market price of the quarter hour minus the purchasing fee on export (€ 0.025 including VAT, € 0.020661 without). Netting stopped on 1 January 2027; that deduction remains.",
  "Een 1 of 3 Jaar Vast betaalt terugleverkosten per kWh en krijgt een terugleververgoeding per kWh over alle teruglevering, met btw, gepubliceerd per maand van afsluiten. Januari 2027: 1 jaar een vergoeding van € 0,104758 en kosten van € 0,062900, 3 jaar € 0,080202 en € 0,048590. Ingevuld: 1 jaar, januari 2027. Vaste contracten uit 2024 en 2025 betaalden tot en met 2026 in schalen.":
    "A 1 or 3 Jaar Vast pays export costs per kWh and gets a feed-in compensation per kWh on all export, including VAT, published per month of signing. January 2027: 1 year a compensation of € 0.104758 and costs of € 0.062900, 3 years € 0.080202 and € 0.048590. Filled in: 1 year, January 2027. Fixed contracts from 2024 and 2025 paid in brackets up to and including 2026.",
  "Flex en Variabel: tot en met 2026 vaste terugleveringskosten per dag in schalen naar je totale teruglevering vóór salderen. Sinds januari 2027 per kWh en niet meer volgens een staffel, met btw: Variabel een terugleververgoeding van € 0,123186 en terugleverkosten van € 0,085718 per kWh, Flex € 0,158372 en € 0,00. Ingevuld: Variabel.":
    "Flex and Variabel: up to and including 2026 fixed export costs per day in brackets depending on your total export before netting. Since January 2027 per kWh and no longer by a scale, including VAT: Variabel a feed-in compensation of € 0.123186 and export costs of € 0.085718 per kWh, Flex € 0.158372 and € 0.00. Filled in: Variabel.",
  "De inkoopvergoeding teruglevering is niet ingevuld: de voorwaarden zeggen dat de contractprijs voor teruglevering zonder btw is, de tarievenpagina geeft de aftrek als € 0,025 met btw.":
    "The purchasing fee on export is not filled in: the terms say the contract price for export is excluding VAT, the tariff page gives the deduction as € 0.025 including VAT.",
  "Kwartier of uur: voorwaarden en tarievenpagina zeggen kwartier, de productpagina nog per uur.":
    "Quarter hour or hour: terms and tariff page say quarter hour, the product page still per hour.",
  "Bij het ophalen meldde de tarievenpagina een storing bij de dynamische tarieven.":
    "When it was fetched, the tariff page reported a fault with the dynamic tariffs.",
  "Flex en Variabel kunnen per maand andere bedragen krijgen, en een vast contract heeft die van de maand van afsluiten; met Flex of een ander vast contract vul je de bedragen van je eigen tariefblad in.":
    "Flex and Variabel can get different amounts each month, and a fixed contract has those of the month of signing; with Flex or another fixed contract you fill in the amounts of your own tariff sheet.",
  "om fuseert met Energie VanOns en gaat op termijn verder als Energie VanOns; naam, voorwaarden en platform kunnen veranderen.":
    "om is merging with Energie VanOns and will eventually continue as Energie VanOns; name, terms and platform may change.",

  // OpenSource Energie
  "Vergoeding voor afhandeling": "Handling fee",
  "OpenSource Energie is vooral een platform voor partners die onder eigen naam leveren. Zelf: (marktprijs per kwartier + inkoopvergoeding + energiebelasting) × 1,21, met € 0,02 inkoopvergoeding zonder btw volgens de prijswidget op de site; bij groene stroom komen de kosten van garanties van oorsprong erbij. Wie een batterij of laadpaal laat sturen, moet dat vooraf melden (SMART-contract).":
    "OpenSource Energie is mainly a platform for partners who supply under their own name. Itself: (market price per quarter hour + purchasing fee + energy tax) × 1.21, with a € 0.02 purchasing fee excluding VAT according to the price widget on the site; for green electricity the cost of guarantees of origin is added. If you have a battery or charger controlled, you must report that in advance (SMART contract).",
  "Voor wat je meer opwekt dan je verbruikt krijg je de marktprijs per tijdseenheid, aangevuld of verminderd met een vergoeding per kWh voor afhandeling; dat bedrag staat nergens.":
    "For what you generate beyond what you consume you get the market price per time unit, increased or reduced by a handling fee per kWh; that amount is not stated anywhere.",
  "Bij dynamisch betaal je geen terugleverkosten. Per kwartier krijg je tot en met 2029 minstens de helft van je stroomprijs, zonder energiebelasting en btw; is de prijs onder nul, dan betaal je hooguit de helft. Over een hele maand is de vergoeding nooit lager dan nul.":
    "With dynamic you pay no export costs. Per quarter hour you get, up to and including 2029, at least half of your electricity price, without energy tax and VAT; if the price is below zero, you pay at most half. Over a whole month the compensation is never below zero.",
  "Alleen het wettelijke modelcontract (vanaf 1 december 2026). Tot en met 2026 € 0,015 per kWh met btw voor wat na salderen overbleef. Vanaf 2027 een terugleververgoeding van € 0,1318 per kWh met btw (enkeltarief; normaal € 0,1388, dal € 0,1238) en terugleverkosten van € 0,0484 per kWh met btw. Vaste leveringskosten € 8,50 per maand.":
    "Only the statutory model contract (from 1 December 2026). Up to and including 2026 € 0.015 per kWh including VAT for what was left after netting. From 2027 a feed-in compensation of € 0.1318 per kWh including VAT (single rate; normal € 0.1388, off-peak € 0.1238) and export costs of € 0.0484 per kWh including VAT. Fixed supply costs € 8.50 per month.",
  "Alleen het wettelijke modelcontract (vanaf 9 november 2026). Tot en met 2026 € 0,015 per kWh met btw voor wat na salderen overbleef. Vanaf 2027 een terugleververgoeding van € 0,1468 per kWh met btw (enkeltarief; normaal € 0,1538, dal € 0,1388) en terugleverkosten van € 0,0484 per kWh met btw.":
    "Only the statutory model contract (from 9 November 2026). Up to and including 2026 € 0.015 per kWh including VAT for what was left after netting. From 2027 a feed-in compensation of € 0.1468 per kWh including VAT (single rate; normal € 0.1538, off-peak € 0.1388) and export costs of € 0.0484 per kWh including VAT.",
  "Gas dynamisch; de prijswidget rekent € 0,09 per m³ inkoop zonder btw, met de transportkosten erbij.":
    "Dynamic gas; the price widget uses € 0.09 per m³ purchasing excluding VAT, with the transport costs added.",
  "De inkoopvergoeding van € 0,02 komt uit de prijswidget (het standaardmerk), niet uit een tariefblad; volgens de voorwaarden staat het bedrag in de offerte, en merken op het platform kunnen een eigen opslag hebben.":
    "The € 0.02 purchasing fee comes from the price widget (the default brand), not from a tariff sheet; according to the terms the amount is in the quote, and brands on the platform may have their own markup.",
  "De kosten van garanties van oorsprong bij groene stroom: geen bedrag gevonden.":
    "The cost of guarantees of origin for green electricity: no amount found.",
  "Teruglevering bij dynamisch: bedrag en richting van de vergoeding voor afhandeling, en of de marktprijs met of zonder btw wordt vergoed, staan nergens.":
    "Export with dynamic: the amount and direction of the handling fee, and whether the market price is paid with or without VAT, are not stated anywhere.",
  "Vaste leveringskosten van het dynamische contract: niet op de site.":
    "Fixed supply costs of the dynamic contract: not on the site.",
  "Het modelcontract geeft de terugleververgoeding met en zonder btw (vast € 0,1318 en € 0,1089, variabel € 0,1468 en € 0,1213); welke een huishouden krijgt, staat er niet. Ingevuld is die met btw, zoals in de tabel eerst staat.":
    "The model contract gives the feed-in compensation with and without VAT (fixed € 0.1318 and € 0.1089, variable € 0.1468 and € 0.1213); which one a household gets is not stated. The amount including VAT is filled in, as the table lists it first.",
  "Een aparte vergoeding voor normaal en dal kent de coach niet; ingevuld is het enkeltarief.":
    "The coach does not know a separate compensation for normal and off-peak; the single rate is filled in.",
  "Of je als particulier zonder partnermerk een contract kunt afsluiten: alleen via een offerte of contact.":
    "Whether you can sign a contract as a private customer without a partner brand: only through a quote or by contacting them.",

  // Oxxio
  "Oxxio (op het platform van Eneco Group): de marktprijs per uur (EPEX Spot Power NL Hourly) + een kleine inkoopvergoeding + energiebelasting en btw. Oxxio publiceert de inkoopvergoeding niet; Gaslicht.com noemt 2,30 cent met btw, Keuze.nl € 0,02237.":
    "Oxxio (on the Eneco Group platform): the market price per hour (EPEX Spot Power NL Hourly) + a small purchasing fee + energy tax and VAT. Oxxio does not publish the purchasing fee; Gaslicht.com mentions 2.30 cents including VAT, Keuze.nl € 0.02237.",
  "Sinds 1 januari 2027 krijg je voor elke kWh het actuele uurtarief zonder btw, en betaal je een vaste verkoopvergoeding per kWh met btw (volgens Keuze.nl € 0,02237). Geen terugleverkosten. Is de gemiddelde marktprijs over een maand negatief, dan compenseert Oxxio die naar € 0.":
    "Since 1 January 2027 you get the current hourly rate without VAT for every kWh, and pay a fixed selling fee per kWh including VAT (according to Keuze.nl € 0.02237). No export costs. If the average market price over a month is negative, Oxxio compensates it to € 0.",
  "Terugleverkosten een bedrag per kWh over alle teruglevering, in je contract (volgens Keuze.nl 14,2 cent). Over de terugleververgoeding betaal je geen btw; sinds 2027 krijg je hem over alle teruglevering.":
    "Export costs an amount per kWh on all export, in your contract (according to Keuze.nl 14.2 cents). You pay no VAT on the feed-in compensation; since 2027 you get it on all export.",
  "Gas dynamisch: de marktprijs op het moment van verbruik, plus een kleine inkoopvergoeding per m³, energiebelasting en btw.":
    "Dynamic gas: the market price at the moment of consumption, plus a small purchasing fee per m³, energy tax and VAT.",
  "Gas vast, 1 of 3 jaar, ook als Oxxio Hybride: dynamische stroom met vast gas.":
    "Fixed gas, 1 or 3 years, also as Oxxio Hybride: dynamic electricity with fixed gas.",
  "Inkoopvergoeding niet ingevuld: Gaslicht.com zegt 2,30 cent met btw, Keuze.nl € 0,02237 zonder btw-vermelding.":
    "Purchasing fee not filled in: Gaslicht.com says 2.30 cents including VAT, Keuze.nl € 0.02237 without mention of VAT.",
  "Verkoopvergoeding bij dynamisch: Oxxio rekent hem met btw, maar het bedrag voor 2027 is niet gepubliceerd (Keuze.nl noemde € 0,02237); daarom niet ingevuld. De maandbodem van € 0 rekent de coach niet.":
    "Selling fee for dynamic: Oxxio charges it including VAT, but the amount for 2027 has not been published (Keuze.nl mentioned € 0.02237); therefore not filled in. The coach does not count the monthly floor of € 0.",
  "Vaste leveringskosten alleen van Gaslicht.com (€ 6,49 per maand met btw).":
    "Fixed supply costs only from Gaslicht.com (€ 6.49 per month including VAT).",
  "Bij vast komen de bedragen alleen van Keuze.nl, dat zelf twee verschillende terugleververgoedingen noemt (€ 0,15156 en € 0,060). Oxxio prijst vast aan voor huizen zonder zonnepanelen.":
    "With fixed, the amounts only come from Keuze.nl, which itself mentions two different export tariffs (€ 0.15156 and € 0.060). Oxxio recommends fixed for homes without solar panels.",
  "Vast: de bedragen voor 2027 zijn niet gepubliceerd.":
    "Fixed: the amounts for 2027 have not been published.",

  // Powerpeers
  "Powerpeers Helemaal Dynamisch: de kwartierprijs op de beurs (EPEX NL Day Ahead) plus een inkoopvergoeding, daarbovenop energiebelasting en btw. Powerpeers noemt € 0,01 inkoopvergoeding, zonder te zeggen of dat met of zonder btw is.":
    "Powerpeers Helemaal Dynamisch: the quarter-hour price on the exchange (EPEX NL Day Ahead) plus a purchasing fee, with energy tax and VAT on top. Powerpeers mentions a € 0.01 purchasing fee, without saying whether that includes VAT.",
  "Je krijgt de beursprijs per kwartier zonder btw, min een verkoopvergoeding met btw over elke teruggeleverde kWh; volgens Keuze.nl € 0,01. Geen terugleverkosten. Van 2027 tot 2030 per kwartier het hoogste van de beursprijs en 50% van beursprijs plus inkoopvergoeding; het maandtotaal gaat niet onder € 0.":
    "You get the exchange price per quarter hour without VAT, minus a selling fee including VAT on every exported kWh; according to Keuze.nl € 0.01. No export costs. From 2027 to 2030 per quarter hour the higher of the exchange price and 50% of exchange price plus purchasing fee; the monthly total does not go below € 0.",
  "Vast (voorwaarden 1 augustus 2026): terugleverkosten per teruggeleverde kWh, het bedrag staat in je contract. Oudere vaste contracten kunnen nog de schalen per jaar hebben (tabel 'versie 24 december 2025', € 0 tot 999 kWh).":
    "Fixed (terms 1 August 2026): export costs per exported kWh, the amount is in your contract. Older fixed contracts may still have the bands per year (table 'version 24 December 2025', € 0 up to 999 kWh).",
  "Tot en met 2026 vaste terugleverkosten in 40 schalen per jaar, € 0 tot 999 kWh (tabel 'versie 24 december 2025'); vanaf 2027 per kWh. De terugleverkosten en de terugleververgoeding staan in je contract.":
    "Up to and including 2026 fixed export costs in 40 brackets per year, € 0 up to 999 kWh (table 'version 24 December 2025'); from 2027 per kWh. The export costs and the feed-in compensation are in your contract.",
  "Gas vast, ook als Half Dynamisch: dynamische stroom met een vaste gasprijs.":
    "Fixed gas, also as Half Dynamisch: dynamic electricity with a fixed gas price.",
  "Gas variabel (Maandelijks Wisselend).": "Variable gas (Maandelijks Wisselend).",
  "Inkoopvergoeding niet ingevuld: Powerpeers zegt niet of € 0,01 met of zonder btw is; Gaslicht.com zegt met btw, Energievergelijk.nl noemde in juni € 0,0085.":
    "Purchasing fee not filled in: Powerpeers does not say whether € 0.01 includes VAT; Gaslicht.com says including VAT, Energievergelijk.nl mentioned € 0.0085 in June.",
  "Verkoopvergoeding (€ 0,01) alleen van Keuze.nl; daarom niet ingevuld.":
    "Selling fee (€ 0.01) only from Keuze.nl; so not filled in.",
  "Vaste kosten stroom alleen van Gaslicht.com (€ 6,26 per maand met btw).":
    "Fixed electricity costs only from Gaslicht.com (€ 6.26 per month including VAT).",

  // Pure Energie
  "Pure Energie: bij netto levering in een tariefperiode betaal je de beursprijs plus inkoopvergoeding, met btw; de energiebelasting komt erbovenop. Pure Energie noemt geen bedrag; volgens Keuze.nl € 0,01799 per kWh.":
    "Pure Energie: with net supply in a tariff period you pay the exchange price plus purchasing fee, including VAT; the energy tax comes on top. Pure Energie does not state an amount; according to Keuze.nl € 0.01799 per kWh.",
  "Per tariefperiode (nu per uur) verrekend: bij teruglevering de beursprijs zonder energiebelasting, min een verkoopvergoeding per kWh (volgens Keuze.nl € 0,01499), met 0% btw. Sinds 2027 telt alle teruglevering per tariefperiode als netto teruglevering. Geen terugleverbijdrage bij dynamisch. Gemiddeld over een maand mag de vergoeding niet negatief zijn.":
    "Settled per tariff period (now per hour): for export the exchange price without energy tax, minus a selling fee per kWh (according to Keuze.nl € 0.01499), at 0% VAT. Since 2027 all export per tariff period counts as net export. No export contribution with dynamic. Averaged over a month the compensation may not be negative.",
  "Contract afgesloten na 1 april 2026: terugleverkosten per kWh, het bedrag staat in je contract (volgens Keuze.nl € 0,139). Daarvoor: een terugleverbijdrage in schalen, per maand in het termijnbedrag. Netto teruglevering heeft 0% btw.":
    "Contract signed after 1 April 2026: export costs per kWh, the amount is in your contract (according to Keuze.nl € 0.139). Before that: an export contribution in bands, per month in the instalment amount. Net export has 0% VAT.",
  "Contract afgesloten na 1 april 2026: terugleverkosten per kWh, het bedrag staat in je contract. Daarvoor: een terugleverbijdrage in schalen, per maand in het termijnbedrag. Netto teruglevering heeft 0% btw; tot en met 2026 werden normaal en dal apart gesaldeerd.":
    "Contract signed after 1 April 2026: export costs per kWh, the amount is in your contract. Before that: an export contribution in brackets, monthly in the instalment. Net export has 0% VAT; up to and including 2026 normal and off-peak were netted separately.",
  "Gas vast, ook als Hybride: dynamische stroom met een vast tarief voor gas.":
    "Fixed gas, also as Hybride: dynamic electricity with a fixed rate for gas.",
  "Alle dynamische bedragen (inkoopvergoeding € 0,01799, verkoopvergoeding € 0,01499, abonnement € 12,10) komen alleen van Keuze.nl, zonder btw-vermelding.":
    "All dynamic amounts (purchasing fee € 0.01799, selling fee € 0.01499, subscription € 12.10) only come from Keuze.nl, without mention of VAT.",
  "Uur of kwartier: de website zegt uur, de voorwaarden laten 'ieder uur of ieder kwartier' open.":
    "Hour or quarter hour: the website says hour, the terms leave 'every hour or every quarter hour' open.",
  "Terugleverkosten per kWh voor contracten na 1 april 2026: Keuze.nl noemt € 0,139, niet bevestigd.":
    "Export costs per kWh for contracts after 1 April 2026: Keuze.nl mentions € 0.139, not confirmed.",
  "Terugleververgoeding bij vast en variabel: Keuze.nl spreekt zichzelf tegen (€ 0,11 tegenover € 0,060).":
    "Export tariff with fixed and variable: Keuze.nl contradicts itself (€ 0.11 against € 0.060).",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; vanaf 2027 'een redelijke vergoeding conform de vigerende wet- en regelgeving'. Of een contract van vóór 1 april 2026 met schalen in 2027 per kWh gaat, staat er niet.":
    "Fixed and variable: the amounts for 2027 have not been published; from 2027 'a reasonable compensation in accordance with current laws and regulations'. Whether a contract from before 1 April 2026 with brackets goes per kWh in 2027 is not stated.",
  "De maandbodem van € 0 bij dynamisch rekent de coach niet.":
    "The coach does not count the monthly floor of € 0 for dynamic.",
  "De core-integratie Pure Energie is voor hun energiemeter en geeft geen prijzen.":
    "The Pure Energie core integration is for their energy meter and gives no prices.",

  // SamSam Energie
  "SamSam levert via EnergyZero (en voor een deel via Kikker Energie). Bovenop de kale uurprijs komen 21% btw, een inkoopvergoeding van € 0,021118 per kWh met btw (de FAQ zegt € 0,02118) en de energiebelasting. Vaste leveringskosten € 7,99 per maand per aansluiting.":
    "SamSam supplies through EnergyZero (and partly through Kikker Energie). On top of the bare hourly price come 21% VAT, a purchasing fee of € 0.021118 per kWh including VAT (the FAQ says € 0.02118) and the energy tax. Fixed supply costs € 7.99 per month per connection.",
  "Je krijgt de marktprijs voor elke teruggeleverde kWh. Tot en met 2026 streepte je binnen salderen per uur weg tegen de prijs met btw; over 2027 zegt SamSam alleen 'salderen is voorbij'. Een verkoopvergoeding of terugleverkosten noemt SamSam niet.":
    "You get the market price for every exported kWh. Up to and including 2026 you netted per hour against the price including VAT; about 2027 SamSam only says 'netting is over'. SamSam does not mention a selling fee or export costs.",
  "Gas dynamisch, prijs per dag, met een inkoopvergoeding van € 0,08275 per m³ met btw.":
    "Dynamic gas, price per day, with a purchasing fee of € 0.08275 per m³ including VAT.",
  "Inkoopvergoeding niet ingevuld: de site noemt € 0,021118 met btw, de FAQ € 0,02118.":
    "Purchasing fee not filled in: the site mentions € 0.021118 including VAT, the FAQ € 0.02118.",
  "Uur of kwartier: SamSam zegt uur, EnergyZero rekent volgens een nieuwsbericht sinds 2026 per kwartier.":
    "Hour or quarter hour: SamSam says hour, according to a news item EnergyZero has charged per quarter hour since 2026.",
  "Of de vaste kosten met of zonder btw zijn.": "Whether the fixed costs include VAT.",
  "Verkoopvergoeding of terugleverkosten: niet genoemd, dus onbekend of ze er zijn.":
    "Selling fee or export costs: not mentioned, so it is unknown whether there are any.",
  "Home Assistant verwijst voor SamSam naar de core-integratie EnergyZero; die geeft een all-in prijs zonder de inkoopvergoeding van SamSam.":
    "For SamSam, Home Assistant refers to the EnergyZero core integration; it gives an all-in price without the SamSam purchasing fee.",

  // Shave Energy
  "Shave Energy is een handelsnaam van OpenSource Energie en levert op diens vergunning. Leveringstarief zonder btw = EPEX-kwartierprijs + inkoopvergoeding (bij groene stroom ook garanties van oorsprong), vermeerderd met energiebelasting en btw. De prijswidget op de site rekent met € 0,02 zonder btw. Wie een batterij of laadpaal laat sturen, moet dat vooraf melden (SMART-contract).":
    "Shave Energy is a trade name of OpenSource Energie and supplies under its licence. Supply rate excluding VAT = EPEX quarter-hour price + purchasing fee (for green electricity also guarantees of origin), plus energy tax and VAT. The price widget on the site uses € 0.02 excluding VAT. If you have a battery or charger controlled, you must report that in advance (SMART contract).",
  "Inkoopvergoeding niet ingevuld: de prijswidget geeft € 0,02 zonder btw voor elk merk, dus misschien niet het bedrag van Shave; een vergelijker noemde op 10-12-2025 € 0,0303.":
    "Purchasing fee not filled in: the price widget gives € 0.02 excluding VAT for every brand, so perhaps not the Shave amount; a comparison site mentioned € 0.0303 on 10-12-2025.",
  "Vaste leveringskosten (€ 6,05 per maand) alleen van een vergelijker, zonder btw-vermelding.":
    "Fixed supply costs (€ 6.05 per month) only from a comparison site, without mention of VAT.",
  "De productvoorwaarden noemen nog een vergoeding per kWh voor afhandeling bij teruglevering; de pagina over het einde van salderen zegt dat er geen terugleverkosten zijn. Of de kwartierprijs bij teruglevering met of zonder btw is, staat er niet.":
    "The product terms still mention a fee per kWh for handling export; the page about the end of netting says there are no export costs. Whether the quarter-hour price for export includes VAT is not stated.",

  // Tibber
  "Tibber: de kwartierprijs zonder btw is de EPEX Day Ahead-prijs plus een inkoopvergoeding van € 0,018 per kWh, verhoogd met energiebelasting en btw. Tibber zegt niet of die € 0,018 met of zonder btw is. Vaste kosten € 6,99 per maand voor stroom, sinds 1 september 2026.":
    "Tibber: the quarter-hour price excluding VAT is the EPEX Day Ahead price plus a purchasing fee of € 0.018 per kWh, increased by energy tax and VAT. Tibber does not say whether that € 0.018 includes VAT. Fixed costs € 6.99 per month for electricity, since 1 September 2026.",
  "Je krijgt de gewogen gemiddelde EPEX-kwartierprijs, min een verkoopvergoeding van € 0,018 per kWh met btw (sinds 1 september 2026). Sinds 2027 over alle teruglevering, zonder salderen.":
    "You get the weighted average EPEX quarter-hour price, minus a selling fee of € 0.018 per kWh including VAT (since 1 September 2026). Since 2027 on all export, without netting.",
  "Alleen het wettelijke modelcontract 1 jaar vast. Vanaf 1 januari 2027: stroom € 0,36 per kWh, terugleverkosten € 0,084579 per kWh met btw, en een terugleververgoeding van € 0,10475 per kWh, btw-vrij. Tot en met 2026 (vanaf 1 april 2026) € 0,10 kosten en € 0,12 vergoeding, met btw.":
    "Only the statutory model contract 1 year fixed. From 1 January 2027: electricity € 0.36 per kWh, export costs € 0.084579 per kWh including VAT, and a feed-in compensation of € 0.10475 per kWh, VAT-free. Up to and including 2026 (from 1 April 2026) € 0.10 costs and € 0.12 compensation, including VAT.",
  "Alleen het wettelijke modelcontract variabel: terugleverkosten € 0,084579 per kWh met btw, en een terugleververgoeding van € 0,10475 per kWh, btw-vrij. Tot en met 2026 een vergoeding van € 0,01 per kWh, met btw.":
    "Only the statutory model contract variable: export costs € 0.084579 per kWh including VAT, and a feed-in compensation of € 0.10475 per kWh, VAT-free. Up to and including 2026 a compensation of € 0.01 per kWh, including VAT.",
  "Gas dynamisch, prijs per dag; vaste kosten € 5,99 per maand voor gas.":
    "Dynamic gas, price per day; fixed costs € 5.99 per month for gas.",
  "Of de inkoopvergoeding (€ 0,018) en de vaste kosten (€ 6,99) met of zonder btw zijn, zegt Tibber niet; daarom geen opslag ingevuld.":
    "Tibber does not say whether the purchasing fee (€ 0.018) and the fixed costs (€ 6.99) include VAT; so no markup filled in.",
  "Verkoopvergoeding niet ingevuld: Tibber noemt hem met btw, maar zegt niet of de kwartierprijs bij teruglevering met of zonder btw wordt vergoed. Keuze.nl noemt nog het oude bedrag van € 0,0248.":
    "Selling fee not filled in: Tibber states it including VAT, but does not say whether the quarter-hour price for export is paid with or without VAT. Keuze.nl still mentions the old amount of € 0.0248.",
  "De core-integratie Tibber geeft de all-in prijs als sensor.<huisnaam>_electricity_price; die naam hangt van je huis af en staat hier daarom niet bij. Of die prijs precies die van de app is, is niet nagerekend.":
    "The Tibber core integration gives the all-in price as sensor.<homename>_electricity_price; that name depends on your home and is therefore not listed here. Whether that price is exactly the one in the app has not been checked.",

  // UnitedConsumers
  "Terugleverkosten een vast tarief per teruggeleverde kWh, op de jaarnota (volgens Keuze.nl 15,4 cent). Terugleververgoeding zonder btw en energiebelasting, sinds 2027 over alle teruglevering; volgens Keuze.nl € 0,17411 bij 1 jaar en € 0,14171 bij 3 jaar vast. De afgesproken bedragen blijven voor en na 1 januari 2027 gelijk zolang je contract loopt.":
    "Export costs a fixed rate per exported kWh, on the annual bill (according to Keuze.nl 15.4 cents). Feed-in compensation without VAT and energy tax, since 2027 on all export; according to Keuze.nl € 0.17411 for 1 year and € 0.14171 for 3 years fixed. The agreed amounts stay the same before and after 1 January 2027 as long as your contract runs.",
  "Terugleverkosten een tarief per teruggeleverde kWh, op de jaarnota; tarieven kunnen op 1 januari, 1 april, 1 juli en 1 oktober wijzigen. De bedragen staan in Mijn UnitedConsumers.":
    "Export costs are a rate per exported kWh, on the annual statement; rates can change on 1 January, 1 April, 1 July and 1 October. The amounts are in Mijn UnitedConsumers.",
  "Terugleverkosten en terugleververgoeding komen alleen van Keuze.nl; UnitedConsumers publiceert ze niet openbaar.":
    "Export costs and export tariff only come from Keuze.nl; UnitedConsumers does not publish them.",
  "Terugleververgoeding bij variabel: niet gevonden.": "Export tariff with variable: not found.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd; bij vast gelden die van je contract.":
    "Fixed and variable: the amounts for 2027 have not been published; for fixed those of your contract apply.",

  // Vandebron
  "Vandebron: je betaalt de marktprijs van het uur (het gemiddelde van vier kwartieren), met energiebelasting en btw, plus een inkoopvergoeding. Vandebron noemt geen bedrag; Keuze.nl noemt € 0,02208, Energievergelijk.nl eerder € 0,0257.":
    "Vandebron: you pay the market price of the hour (the average of four quarter hours), with energy tax and VAT, plus a purchasing fee. Vandebron does not state an amount; Keuze.nl mentions € 0.02208, Energievergelijk.nl earlier € 0.0257.",
  "Sinds 1 januari 2027 krijg je voor elke kWh de marktprijs van het uur zonder energiebelasting en btw, en geen inkoopvergoeding meer. Je betaalt een verkoopvergoeding over alle teruglevering (volgens Keuze.nl € 0,01361). Geen vaste terugleverkosten.":
    "Since 1 January 2027 you get the market price of the hour without energy tax and VAT for every kWh, and no purchasing fee any more. You pay a selling fee on all export (according to Keuze.nl € 0.01361). No fixed export costs.",
  "Terugleverkosten in schalen of per kWh, afhankelijk van je contract: contracten van na 15 juli 2024 hebben 51 schalen, oudere 6. De tabel staat in je contract; per 1 januari 2027 wijzigen de terugleverkosten. De terugleververgoeding staat ook in je contract: vanaf 2027 50% van het kale leveringstarief, zonder btw.":
    "Export costs in brackets or per kWh, depending on your contract: contracts from after 15 July 2024 have 51 brackets, older ones 6. The table is in your contract; the export costs change from 1 January 2027. The feed-in compensation is also in your contract: from 2027 50% of the bare supply rate, without VAT.",
  "Terugleverkosten in schalen of per kWh, afhankelijk van je contract; de tabel en de terugleververgoeding staan in je contract.":
    "Export costs in brackets or per kWh, depending on your contract; the table and the feed-in compensation are in your contract.",
  "Inkoopvergoeding niet ingevuld: Keuze.nl € 0,02208 (18-10-2026) tegen Energievergelijk.nl € 0,0257 (30-06-2026), allebei zonder btw-vermelding.":
    "Purchasing fee not filled in: Keuze.nl € 0.02208 (18-10-2026) against Energievergelijk.nl € 0.0257 (30-06-2026), both without mention of VAT.",
  "Verkoopvergoeding (€ 0,01361) alleen van Keuze.nl, zonder btw-vermelding.":
    "Selling fee (€ 0.01361) only from Keuze.nl, without mention of VAT.",
  "Vaste kosten: alleen € 14 per maand voor stroom en gas samen gevonden.":
    "Fixed costs: only € 14 per month for electricity and gas together was found.",
  "Terugleverkosten bij vast en variabel: de schalen bij Overstappen.nl zijn van mei 2025, Keuze.nl noemt 15,0 cent en ook € 0,053 per kWh.":
    "Export costs with fixed and variable: the bands at Overstappen.nl date from May 2025, Keuze.nl mentions 15.0 cents and also € 0.053 per kWh.",

  // Vattenfall
  "Vattenfall FlexPrijs: de beursprijs per uur (het gemiddelde van de vier EPEX-kwartierprijzen) plus inkoopvergoeding, daarbovenop energiebelasting en btw. Vattenfall publiceert de inkoopvergoeding niet openbaar; volgens Keuze.nl € 0,0255 per kWh en vaste kosten € 7,95 per maand, zonder btw-vermelding.":
    "Vattenfall FlexPrijs: the exchange price per hour (the average of the four EPEX quarter-hour prices) plus purchasing fee, with energy tax and VAT on top. Vattenfall does not publish the purchasing fee; according to Keuze.nl € 0.0255 per kWh and fixed costs € 7.95 per month, without mention of VAT.",
  "Je krijgt de beursprijs van het uur zonder btw. De verkoopvergoeding (met btw, over elke teruggeleverde kWh) is volgens Vattenfall nu € 0. Van 2027 tot 2030 krijg je per uur het hoogste van de beursprijs en 50% van beursprijs plus inkoopvergoeding, allebei zonder btw. Is het totaal over een kalendermaand negatief, dan wordt het € 0. Geen vaste terugleverkosten.":
    "You get the exchange price of the hour without VAT. The selling fee (including VAT, on every exported kWh) is € 0 now according to Vattenfall. From 2027 to 2030 you get per hour the higher of the exchange price and 50% of exchange price plus purchasing fee, both without VAT. If the total over a calendar month is negative, it becomes € 0. No fixed export costs.",
  "Tot en met 2026 vaste terugleverkosten per schaal, naar je totale teruglevering; onder 500 kWh niets. De tabel staat in je aanbod en in Mijn Vattenfall (Keuze.nl noemt 60 schalen). Vanaf 2027 terugleverkosten per kWh, en de vaste terugleverkosten vervallen. De terugleververgoeding staat in je contract. Bij Groen met ZonBonus een bonus per teruggeleverde kWh, tot 10.000 kWh per jaar; het bedrag is niet gevonden.":
    "Up to and including 2026 fixed export costs per bracket, depending on your total export; nothing below 500 kWh. The table is in your offer and in Mijn Vattenfall (Keuze.nl mentions 60 brackets). From 2027 export costs per kWh, and the fixed export costs lapse. The feed-in compensation is in your contract. With Groen met ZonBonus a bonus per exported kWh, up to 10,000 kWh per year; the amount was not found.",
  "Tot en met 2026 vaste terugleverkosten per schaal, naar je totale teruglevering; onder 500 kWh niets. De tabel staat in je aanbod en in Mijn Vattenfall. Vanaf 2027 terugleverkosten per kWh, en de vaste terugleverkosten vervallen. De terugleververgoeding staat in je contract.":
    "Up to and including 2026 fixed export costs per bracket, depending on your total export; nothing below 500 kWh. The table is in your offer and in Mijn Vattenfall. From 2027 export costs per kWh, and the fixed export costs lapse. The feed-in compensation is in your contract.",
  "Inkoopvergoeding (€ 0,0255) en vaste kosten (€ 7,95 per maand) alleen van Keuze.nl, zonder btw-vermelding; daarom niet ingevuld.":
    "Purchasing fee (€ 0.0255) and fixed costs (€ 7.95 per month) only from Keuze.nl, without mention of VAT; so not filled in.",
  "Verkoopvergoeding niet ingevuld: Vattenfall zegt nu € 0, de leverancierspagina van Keuze.nl noemt € 0,02549.":
    "Selling fee not filled in: Vattenfall currently says € 0, the Keuze.nl supplier page mentions € 0.02549.",
  "De schalen komen alleen van vergelijkers; volgens Overstappen.nl kan Vattenfall de bedragen per week wijzigen.":
    "The bands only come from comparison sites; according to Overstappen.nl Vattenfall can change the amounts every week.",
  "Vast en variabel: de bedragen voor 2027 zijn niet gepubliceerd, ook het bedrag van de ZonBonus niet. Energievergelijk (een vergelijker, juli 2026) noemt 6,50 cent vergoeding en 4,40 cent kosten.":
    "Fixed and variable: the amounts for 2027 have not been published, nor the amount of the ZonBonus. Energievergelijk (a comparison site, July 2026) mentions 6.50 cents compensation and 4.40 cents costs.",
  "Het minimum per uur en de maandbodem van € 0 bij dynamisch rekent de coach niet.":
    "The coach does not count the minimum per hour or the monthly floor of € 0 for dynamic.",

  // Ventum
  "Ventum: de kale marktprijs per uur, met daarop energiebelasting en btw. Een opslag per kWh en de vaste kosten staan alleen in je persoonlijke aanbod.":
    "Ventum: the bare market price per hour, with energy tax and VAT on top. A markup per kWh and the fixed costs are only in your personal offer.",
  "Met zonnepanelen reken je bij dynamisch je teruglevering per uur af. Tegen welke prijs, en hoe salderen werkt, legt Ventum volgens de site later uit.":
    "With solar panels and dynamic, your export is settled per hour. According to the site, Ventum will explain later at what price, and how net metering works.",
  "Alleen het wettelijke modelcontract: terugleverkosten € 0,00 per kWh met btw, en een teruglevertarief van € 0,05 per kWh; er staat geen datum bij en niets over 2027. Vastrecht € 145,20 per jaar met btw.":
    "Only the statutory model contract: export costs € 0.00 per kWh including VAT, and an export rate of € 0.05 per kWh; there is no date and nothing about 2027. Standing charge € 145.20 per year including VAT.",
  "Alleen het wettelijke modelcontract: terugleverkosten € 0,00 per kWh met btw, en een teruglevertarief van € 0,05 per kWh; er staat geen datum bij en niets over 2027. Vastrecht € 72,60 per jaar met btw; tarieven kunnen op 1 januari, 1 april, 1 juli en 1 oktober wijzigen.":
    "Only the statutory model contract: export costs € 0.00 per kWh including VAT, and an export rate of € 0.05 per kWh; there is no date and nothing about 2027. Standing charge € 72.60 per year including VAT; rates can change on 1 January, 1 April, 1 July and 1 October.",
  "Opslag per kWh en vaste leveringskosten van het dynamische contract staan alleen in het persoonlijke aanbod.":
    "Markup per kWh and fixed supply costs of the dynamic contract are only in the personal offer.",
  "Teruglevering bij dynamisch: niet tegen welke prijs, en niets over terugleverkosten, negatieve prijzen of salderen.":
    "Export with dynamic: not at what price, and nothing about export costs, negative prices or net metering.",
  "Teruglevertarief van het modelcontract (€ 0,05): bij de regel zelf staat niet of het met of zonder btw is; daarom niet ingevuld.":
    "Export rate of the model contract (€ 0.05): the line itself does not say whether it includes VAT; so not filled in.",
  "Of 'per uur' het uurgemiddelde van de kwartierprijzen is, staat er niet.":
    "It does not say whether 'per hour' is the hourly average of the quarter-hour prices.",

  // Zonopnaam Energie (voorheen Vrijopnaam)
  "Zonopnaam Energie (tot 22 juni 2026 Vrijopnaam): (EPEX-uurprijs + inkoopvergoeding + energiebelasting) × 1,21. Inkoopvergoeding € 0,0165 zonder btw (tariefblad januari 2027). Vaste leveringskosten € 0,2466 per dag met btw (was € 0,263).":
    "Zonopnaam Energie (Vrijopnaam until 22 June 2026): (EPEX hourly price + purchasing fee + energy tax) × 1.21. Purchasing fee € 0.0165 without VAT (tariff sheet January 2027). Fixed supply costs € 0.2466 per day including VAT (was € 0.263).",
  "Met eigen zonnepanelen kan dynamisch (nog) niet: levert je aansluiting terug, dan wordt het contract omgezet naar variabel.":
    "Dynamic is not possible (yet) with your own solar panels: if your connection exports, the contract is switched to variable.",
  "Terugleverkosten per kWh over alle teruglevering, met btw, en sinds 2027 een terugleververgoeding per kWh over alle teruglevering; bij een vast contract geldt het tariefblad van de maand van aanmelden. Januari 2027: een vergoeding van € 0,1050 en terugleverkosten van € 0,1025 per kWh (oktober 2026: allebei € 0,10).":
    "Export costs per kWh on all export, including VAT, and since 2027 a feed-in compensation per kWh on all export; with a fixed contract the tariff sheet of the month of signing up applies. January 2027: a compensation of € 0.1050 and export costs of € 0.1025 per kWh (October 2026: both € 0.10).",
  "Variabel energiezuinig (tariefblad januari 2027): terugleverkosten € 0,1025 per kWh met btw, en een terugleververgoeding van € 0,13 per kWh, allebei over alle teruglevering. In oktober 2026 allebei € 0,10.":
    "Variabel energiezuinig (tariff sheet January 2027): export costs € 0.1025 per kWh including VAT, and a feed-in compensation of € 0.13 per kWh, both on all export. In October 2026 both € 0.10.",
  "Gasprijs per dag (TTF day-ahead, bepaald om 06:00) + inkoopvergoeding € 0,081 per m³ (was € 0,066) + energiebelasting, met 21% btw daarover (tariefblad januari 2027).":
    "Gas price per day (TTF day-ahead, set at 06:00) + purchasing fee € 0.081 per m³ (was € 0.066) + energy tax, with 21% VAT on top (tariff sheet January 2027).",
  "Gas vast; de prijs staat op het tariefblad.": "Fixed gas; the price is on the tariff sheet.",
  "Gas variabel; de prijs staat op het tariefblad.": "Variable gas; the price is on the tariff sheet.",
  "Bij variabel noemt het dynamische tariefblad van januari 2027 voor het variabele contract andere bedragen (€ 0,16 vergoeding en € 0,1175 kosten) dan het variabele tariefblad; ingevuld zijn die van het variabele blad.":
    "For variable the dynamic tariff sheet of January 2027 gives different amounts for the variable contract (€ 0.16 compensation and € 0.1175 costs) than the variable tariff sheet; those of the variable sheet are filled in.",
  "Bij vast hangen de bedragen af van de maand van aanmelden (augustus 2026 € 0,089, september € 0,078, oktober € 0,10, januari 2027 € 0,1050); die van je eigen contract staan op het blad van jouw maand.":
    "With fixed the amounts depend on the month of signing up (August 2026 € 0.089, September € 0.078, October € 0.10, January 2027 € 0.1050); those of your own contract are on the sheet of your month.",
  "Of de terugleververgoeding met of zonder btw is, staat op geen tariefblad.":
    "No tariff sheet says whether the export tariff includes VAT.",
  "Hoe Zonopnaam van vier kwartierprijzen één uurprijs maakt, staat er niet.":
    "It does not say how Zonopnaam turns four quarter-hour prices into one hourly price.",
  "De HACS-integratie van groninge01 geeft de prijs die je in de app hebt gekozen (all-in, Marktprijs+ of Marktprijs) en heeft geen vaste entiteitnaam; daarom geen sensor.":
    "The HACS integration by groninge01 gives the price you chose in the app (all-in, Marktprijs+ or Marktprijs) and has no fixed entity name; so no sensor.",
};
