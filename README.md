# Bruno Air

Symulator lotów i katastrof 3D działający w przeglądarce: fizyka lotu, uszkodzenia i rozpad samolotu na części, służby ratunkowe (straż pożarna z działkami wodnymi, karetki, policja, śmigłowiec, łodzie), ewakuacja po rękawach, pogoda, dzień i noc oraz powtórki w zwolnionym tempie.

**Zagraj:** po włączeniu GitHub Pages gra działa pod adresem `https://<twoja-nazwa>.github.io/bruno-air/`.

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
