# Bruno Air

Symulator lotów i katastrof 3D działający w przeglądarce: fizyka lotu, uszkodzenia i rozpad samolotu na części, służby ratunkowe (straż pożarna z działkami wodnymi, karetki, policja, śmigłowiec, łodzie), ewakuacja po rękawach, pogoda, dzień i noc oraz powtórki w zwolnionym tempie.

**Zagraj:** po włączeniu GitHub Pages gra działa pod adresem `https://pabo-ai.github.io/Bruno-air/`.

## Samoloty
- **Meridian MJ-200**: dwusilnikowy wąskokadłubowiec (64 t)
- **Meridian MJ-350**: dalekodystansowy szerokokadłubowiec (230 t)
- **Meridian MJ-900 Atlas**: dwupokładowy, czterosilnikowy olbrzym (420 t, 80 m rozpiętości)
- **Corvid CT-72**: regionalny turbośmigłowiec z usterzeniem T (20 t)
- **Vireo VX-7**: prywatny odrzutowiec z silnikami z tyłu (16 t, 9 miejsc)
- **Corvid CT-10**: jednosilnikowy turbośmigłowiec (4,7 t, 8 miejsc)
- **Aerodyne AF-9 Stinger**: myśliwiec z dopalaczem, działkiem i czterema rakietami

## Baza wojskowa
Po drugiej stronie pasa: schrony z myśliwcami, hangar, wieża, koszary, paliwo, radar, ogrodzenie, działka przeciwlotnicze (strzelają do myśliwców, można je wyłączyć w Ustawieniach), uzbrojeni wartownicy, strzelnica, ciężarówki i drony-cele. Start „Military base, on foot” stawia cię na nogach: karabin i pistolet, a do każdego myśliwca można wsiąść (F / ENTER). Przycisk **Get out** wysiada z samolotu po zatrzymaniu.
- **Kestrel K-1**: lekki samolot szkolny

## Katastrofy
Poszycie rozrywa się w miejscach uderzeń i odpada płatami, pod spodem widać wręgi i wnętrze kabiny. Skrzydła i ogon wyginają się przed oderwaniem, kadłub pęka na puste w środku sekcje, a koła z oderwanego podwozia toczą się dalej same. Na ziemi zostają bruzdy i ślady spalenizny. Wszystko da się obejrzeć w powtórce. Przycisk **Snap wings** (klawisz N) odrywa skrzydła w locie. Licznik u góry pokazuje, ile osób jest na pokładzie, a po katastrofie: ilu przeżyło.

## Jako aplikacja na iPadzie / iPhonie
1. Otwórz adres gry w Safari.
2. Stuknij **Udostępnij → Do ekranu początkowego**.
3. Uruchamiaj z ikony: pełny ekran, działa też offline po pierwszym uruchomieniu.

Na Androidzie / w Chrome: menu → **Zainstaluj aplikację**.

## Publikacja (GitHub Pages)
Settings → Pages → Source: **Deploy from a branch** → Branch: `main`, folder `/ (root)` → Save. Po 1–2 minutach gra jest dostępna pod adresem podanym na tej stronie.

## Sterowanie
W, S: pochylenie · A, D: przechylenie · Q, E: ster kierunku · Shift / Z: ciąg · F / V: klapy · G: podwozie · B: hamulce · C: kamera · R: powtórka · K: służby ratunkowe · J: ewakuacja · Esc: menu. Na ekranie dotykowym pojawiają się drążek, przepustnica i przyciski.

## Struktura
- `js/aircraft` – definicje samolotów, model lotu, budowa modeli 3D
- `js/world` – teren (generowany w workerze), woda, niebo, chmury, pogoda, lotnisko, miasto
- `js/emergency` – pojazdy ratunkowe, załogi, ewakuacja
- `js/fx` – cząsteczki, odłamki, rozpad, dźwięk
- `vendor/three` – three.js r170 (licencja MIT, `vendor/three/LICENSE.txt`)

Wszystkie samoloty, linie lotnicze i miejsca są fikcyjne.
