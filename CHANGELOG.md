# Přehled změn

## Přehlednější plán cesty a náhled tras

- Ve vyhledávání jsou najednou vidět tři výsledky. Další se zobrazí po posunutí seznamu.
- Termín cesty jsem přesunul na začátek záložky **Plán cesty**. Seznam zastávek je teď vpravo pod mapou.
- Obálka cesty se vybírá podle fotky první zastávky. Když fotka chybí, zobrazí se výchozí obrázek.
- Cesta s výchozím názvem dostane název podle první zastávky, třeba **Itinerář do Zoo Praha**. Vlastní název zůstává.
- Při porovnání tras se dá na mapě přepínat mezi původní a navrženou trasou. Mění se i čísla zastávek. Nové pořadí se použije po potvrzení.

## Úpravy plánovače cest a optimalizace tras

Změny v commitu `b524052`.

- Rozdělil jsem plán cesty, nastavení, úkoly a rozpočet do samostatných záložek.
- Přidal jsem plán po dnech. Místa se dají přesouvat mezi dny, nastavit jim čas návštěvy a měnit pořadí přetažením.
- Vyhledávání má jedno pole pro názvy míst a adresy. K výsledkům z OpenStreetMap se přidá popis z Wikipedie, pokud je k dispozici.
- Na mapě lze přidat vlastní místo, upravit nebo odebrat zastávku a přepnout mezi uličním a terénním podkladem. Odkazy se otevírají v běžném prohlížeči.
- Přidal jsem fotky do výsledků hledání i k uloženým zastávkám. Upravil jsem také písmo, barvy, ikony a obrázek v záhlaví.
- Tlačítko **Optimalizovat pořadí** porovná původní a navržené pořadí zastávek a ukáže odhad doby jízdy. Nové pořadí se použije až po potvrzení.
- Upravil jsem ukládání míst do databáze a doplnil návrh databáze o přehled povinných a nepovinných polí. Původní zastávky bez data zůstávají v seznamu **Bez termínu**.
- Upravil jsem načítání rozhraní v MAUI a odstranil volání `FileSystem.AppPackageDirectory`, které blokovalo sestavení pro iOS a Mac Catalyst.
