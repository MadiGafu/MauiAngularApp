# Databáze plánovače cest

Aplikace ukládá itineráře do souboru SQLite itineraries.db v datovém adresáři
MAUI. V prohlížeči se při samostatném spuštění Angularu ukládají do localStorage.

## Současná databáze (verze 7)

| Tabulka | Povinné sloupce (NOT NULL) | Nepovinné sloupce (NULL) |
| --- | --- | --- |
| Trips | Id, Position, Title, StartDate, EndDate | Description, ImageUrl, Notes, BudgetCurrency, BudgetPlanned, BudgetSpent, SelectedCityJson |
| TripDestinations | TripId, Position, Name | žádné |
| Places | TripId, Id, Position, Name, Category, Address, Latitude, Longitude | OsmType, OsmId, WikidataId, WikipediaPageTitle, WikipediaTitle, WikipediaExtract, WikipediaUrl, VisitDate, VisitTime, WikimediaFile, PhotoJson |
| Tasks | Id, TripId, Position, Text, IsDone | žádné |

Místa mají klíč (TripId, Id). Dvojice OsmType a OsmId určuje místo z vyhledávání
a v jedné cestě se nesmí opakovat. U vlastních míst jsou oba sloupce NULL.
Pořadí míst se zapisuje podle seznamu v editoru. Prázdná adresa vlastního místa
se v této verzi ukládá jako prázdný text. Migrace z verze 4 kopíruje všechna
místa do tabulky s novým omezením pro dvojici OSM sloupců. Odstranění cesty
odstraní i její místa, destinace a úkoly.

Verze 6 přidává datum návštěvy ve formátu YYYY-MM-DD a volitelný místní čas
HH:MM. Při migraci zůstávají obě hodnoty u dosavadních míst prázdné.
Editor zobrazuje dny podle termínu cesty a místa bez data v seznamu Bez termínu.
Při zkrácení termínu se místa mimo nový rozsah při uložení přesunou do tohoto seznamu.

Verze 7 přidává volitelný název souboru z Wikimedia Commons a metadata
fotografie včetně autora a licence. Starší místa si mohou načíst fotografii
podle uloženého odkazu na Wikipedii nebo položky Wikidata.

SelectedCityJson je pole ze starší verze. Při ukládání starého itineráře se jeho
obsah zachová. Vyhledávání už na výběru města nezávisí.

## Cílový model

Cesta má místo pro seznam lokalit, plán po dnech, úkoly, poznámky a odkazy.
Do dne lze naplánovat návštěvu místa ze seznamu nebo přesun. Ubytování
a dopravu lze zapsat jako rezervace i bez přesného dne v plánu. Výdaje se
zapisují jednotlivě a jejich součet tvoří skutečně utracenou částku. Tato
část je návrh pro další vývoj.

V diagramu je u každého sloupce uvedeno, zda je povinný. Čas se ukládá
v UTC ve formátu ISO 8601. Datum dne v itineráři je místní kalendářní datum.

```mermaid
erDiagram
    TRIP ||--o{ DESTINATION : zahrnuje
    TRIP ||--o{ DAY : ma
    TRIP ||--o{ PLACE : uklada
    TRIP ||--o{ TASK : ma
    TRIP ||--o{ NOTE : ma
    TRIP ||--o{ LINK : uklada
    TRIP ||--o{ BOOKING : eviduje
    TRIP ||--o| BUDGET : ma
    BUDGET ||--o{ EXPENSE : obsahuje
    DAY ||--o{ PLAN_ITEM : obsahuje
    DAY o|--o{ TASK : prirazuje
    PLACE o|--o{ PLAN_ITEM : cil
    PLACE o|--o{ BOOKING : misto
    BOOKING o|--o{ PLAN_ITEM : casovy_plan
    BOOKING o|--o{ EXPENSE : plati
    PLACE ||--o| WIKIPEDIA : popis

    TRIP {
        TEXT id PK "NOT NULL"
        INTEGER position "NOT NULL"
        TEXT title "NOT NULL"
        TEXT start_date "NOT NULL"
        TEXT end_date "NOT NULL"
        TEXT description "NULL"
        TEXT cover_uri "NULL"
    }
    DESTINATION {
        TEXT trip_id PK, FK "NOT NULL"
        INTEGER position PK "NOT NULL"
        TEXT name "NOT NULL"
    }
    DAY {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT local_date "NOT NULL"
        TEXT title "NULL"
    }
    PLACE {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        INTEGER position "NOT NULL"
        TEXT name "NOT NULL"
        TEXT address "NULL"
        TEXT category "NULL"
        REAL latitude "NOT NULL"
        REAL longitude "NOT NULL"
        TEXT osm_type "NULL"
        INTEGER osm_id "NULL"
        TEXT wikidata_id "NULL"
    }
    PLAN_ITEM {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT day_id FK "NOT NULL"
        INTEGER position "NOT NULL"
        TEXT kind "NOT NULL"
        TEXT title "NOT NULL"
        TEXT place_id FK "NULL"
        TEXT booking_id FK "NULL"
        TEXT starts_at "NULL"
        TEXT ends_at "NULL"
        TEXT note "NULL"
    }
    WIKIPEDIA {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT place_id PK, FK "NOT NULL"
        TEXT page_title "NOT NULL"
        TEXT extract "NULL"
        TEXT url "NULL"
    }
    TASK {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT day_id FK "NULL"
        INTEGER position "NOT NULL"
        TEXT text "NOT NULL"
        INTEGER is_done "NOT NULL"
    }
    NOTE {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT title "NULL"
        TEXT text "NOT NULL"
    }
    LINK {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT url "NOT NULL"
        TEXT label "NULL"
    }
    BOOKING {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT place_id FK "NULL"
        TEXT kind "NOT NULL"
        TEXT title "NOT NULL"
        TEXT booking_reference "NULL"
        TEXT starts_at "NULL"
        TEXT ends_at "NULL"
        TEXT note "NULL"
    }
    BUDGET {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT currency "NOT NULL"
        INTEGER limit_minor "NULL"
    }
    EXPENSE {
        TEXT trip_id PK, FK "NOT NULL"
        TEXT id PK "NOT NULL"
        TEXT booking_id FK "NULL"
        TEXT title "NOT NULL"
        TEXT category "NULL"
        INTEGER amount_minor "NOT NULL"
        TEXT paid_on "NULL"
    }
```

### Pravidla pro uložení

- Všechny tabulky patří k jedné cestě. Když záznam odkazuje na den, místo
  nebo rezervaci, cizí klíč zahrne i trip_id. Položka tím nemůže ukazovat
  do jiné cesty.
- Datum konce cesty musí být stejné nebo pozdější než datum začátku.
  Den musí spadat do termínu cesty. Dny mají unikátní (trip_id, local_date).
  Pokud jsou u položky plánu nebo rezervace vyplněné oba časy, konec nesmí
  předcházet začátku.
- Pořadí míst i úkolů je unikátní v rámci cesty. Pořadí položek plánu je
  unikátní v rámci dne. Přesuny pořadí se zapisují v jedné transakci.
- Položka plánu může být návštěva, přesun nebo volný blok. Návštěva vyžaduje
  místo. Rezervace má druh ubytování nebo doprava a může mít odkaz na místo.
  Při zrušení místa v seznamu se v jedné transakci odpojí z rezervací
  a odstraní se návštěvy, které na něm závisejí.
- Výdaje a limit používají nejmenší jednotku měny rozpočtu. Například
  125,50 Kč se uloží jako 12550. Výdaje mají kladnou částku. Utracená částka
  se počítá jako součet výdajů. Při odstranění rezervace zůstanou výdaje
  v rozpočtu a odkaz na rezervaci se vymaže.
- Zeměpisná šířka je od −90 do 90, délka od −180 do 180. Dvojice
  OSM typu a ID je buď celá vyplněná, nebo celá prázdná.
- Smazání cesty odstraní její podřízené záznamy. Smazání dne odstraní
  jeho plán a odpojí přiřazené úkoly. Volitelné odkazy se vymažou
  v transakci bez změny trip_id.
- Při budoucí migraci se zachovají ID a pořadí míst, destinace a úkoly.
  Starou poznámku lze převést do tabulky NOTE a existující utracenou částku
  na jeden počáteční výdaj. Vybrané město ze starší databáze lze převést na
  destinaci, pokud v ní ještě není.
