# Spuštění a vyhledávání míst

Aplikace má jedno vyhledávací pole. Po stisku tlačítka Hledat se celý dotaz
pošle do Nominatimu. Výsledky mohou být města, adresy, památky nebo přírodní
místa. Například ZOO Praha najde pražskou zoo a Sněžka nabídne hlavní vrchol
pod názvem Śnieżka / Sněžka. V editoru se u každého výsledku zobrazuje adresa,
aby šlo rozlišit místa se stejným názvem.

V MAUI požadavky z Angularu zpracuje knihovna PlacesLibrary. Agregátor spojuje
výsledky podle OSM ID a typu nebo podle Wikidata ID. Shodný název sám o sobě
ke sloučení nestačí. K výsledku s odkazem na českou Wikipedii přidá dostupné
shrnutí. Chybějící článek ani výpadek Wikipedie nezruší výsledky z OSM.
V samostatně spuštěném Angularu se požadavky posílají přímo ze stránky.

Fotografie výsledků se načítají samostatně z Wikimedia Commons podle odkazu
u OSM objektu, položky Wikidata nebo propojeného článku na Wikipedii. U snímku
je uvedena dostupná atribuce a odkaz na originál i licenci. Místa bez dostupného
snímku mají v kartě značku mapy.

## Sestavení a spuštění

Použijte .NET SDK podle global.json, odpovídající workload MAUI a Node.js 24
s npm. Pro Windows je při spuštění potřeba také WebView2 Runtime.
Při sestavení MSBuild podle potřeby spustí npm ci a zabalí zkompilovaný
Angular do wwwroot. Vývojový server Angularu není při spuštění MAUI potřeba.

Ve Windows spusťte z kořenové složky projektu:

```powershell
dotnet build .\MyMauiApp\MyMauiApp.csproj -c Release -f net10.0-windows10.0.19041.0 -p:MauiTargetFrameworks=net10.0-windows10.0.19041.0 -p:RuntimeIdentifier=win-x64 -p:BaseOutputPath=bin/windows-build/
& ".\MyMauiApp\bin\windows-build\Release\net10.0-windows10.0.19041.0\win-x64\MyMauiApp.exe"
```

Pro iOS a Mac Catalyst je potřeba macOS s Xcode kompatibilním s instalovanými
.NET workloady. Cíle lze sestavit jednotlivě:

```sh
dotnet build MyMauiApp/MyMauiApp.csproj -p:MauiTargetFrameworks=net10.0-ios
dotnet build MyMauiApp/MyMauiApp.csproj -p:MauiTargetFrameworks=net10.0-maccatalyst
```

Pro Android použijte Android SDK a JDK 21. Ve Windows sestavujte z cesty
s latinkou, například C:\Dev\MauiAngularApp. Pokud je v cestě složka
jako 3 курс, může nástroj AAPT2 skončit chybou APT2265.

Způsob načtení HTML závisí na platformě. Windows používá
WebView2 s lokální adresou appassets.example. Android, iOS a Mac Catalyst
používají HybridWebView a stejné soubory z wwwroot. Odkazy na externí stránky
se otevírají ve výchozím prohlížeči.

Na Androidu má HybridWebView jinou interní adresu než původní WebView.
Itineráře z SQLite jsou dostupné dál. Staré koncepty uložené pouze
v localStorage původního WebView se automaticky nepřenesou.

## Práce s mapou

Pro vlastní bod použijte tlačítko Přidat vlastní místo. Kliknutím do mapy
vyplníte souřadnice. Souřadnice lze zapsat i přímo. Kliknutí na existující
značku otevře nabídku Upravit a Odebrat. Podklad se přepíná mezi uliční
a terénní mapou. Body se řadí přetažením úchytu u názvu nebo volbou čísla
v poli Pořadí. Změny se zapíší tlačítkem Uložit itinerář.

Dny se vytvoří podle termínu v horní části plánu cesty. Pod mapou je seznam
zastávek právě otevřeného dne. U místa lze vybrat den a zadat čas návštěvy.
Pole Bez termínu slouží pro místa čekající na zařazení. Výsledky hledání mají
vlastní posuvný seznam, ve kterém jsou najednou vidět tři karty.

Obálka cesty používá fotografii první zastávky prvního naplánovaného dne.
Pokud den ještě není vybraný u žádné zastávky, použije se první místo ze seznamu.
Pokud místo nemá fotografii, zobrazí se výchozí obrázek. Výchozí název se stejnou
zastávkou doplní na „Itinerář do …“. Vlastní název zůstává zachovaný.

Optimalizace pro 2 až 12 zastávek používá matici dob jízdy OSRM. Hledá
nejkratší celkovou dobu jízdy ve zvoleném dni. Místa se zadaným časem
zůstávají na své pozici. Editor zobrazí pořadí, odhad doby jízdy před
a po optimalizaci a případnou úsporu. Oba průběhy lze přepínat na mapě
včetně čísel zastávek. Nové pořadí lze potvrdit tlačítkem
Použít nové pořadí a zapsat tlačítkem Uložit itinerář. Samotný výpočet
neověřuje, zda se lze na místo dostavit v zadaný čas.

Podklady OpenStreetMap a OpenTopoMap, vyhledávání a výpočet trasy přes OSRM
vyžadují internet. Pokud vyhledávání není dostupné, do plánu lze dál
přidávat body ručním zadáním souřadnic.
