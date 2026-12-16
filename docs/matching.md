# Porównanie adresów QField i DeepUp

To lokalna kontrola plików, niezależna od panelu zdjęć. Nie wywołuje API,
nie zapisuje danych do Supabase i nie ustala, czy brygada wykonała przyłącze.
Potrzebny jest Node.js 24 i `npm ci`.

1. Umieść w ignorowanym przez Git katalogu `dane/` plik GeoPackage projektu
   oraz pełny eksport WFS `deepup:address_point` (GeoJSON, EPSG:4326, kolejność
   długość, szerokość) tylko dla powiązanego projektu.
2. Potwierdź, że plan dotyczy tego samego projektu. Przekaż identyfikator
   projektu **DeepUp**, nie QFieldCloud.

```bash
npm run --silent match -- dane/plan.gpkg dane/address_point.geojson ID_PROJEKTU
```

Opcjonalny czwarty argument to dokładna nazwa warstwy, np.
`"Rossleben-Wiehe_20260410 - Adressen"`. Domyślnie import wymaga jednej
warstwy punktowej `Adressen` lub z taką końcówką. Wymagane kolumny:
`fid`, `Adresse`, `ColorSubdu`, `SNRV` i geometria wskazana przez metadane.
Obsługiwane są EPSG:32632, 25832 i 4326. Pomiar w metrach dotyczy strefy
UTM 32N. Poza tym obszarem najpierw należy dobrać właściwy układ.

Wynik JSON na standardowym wyjściu zawiera adresy, więc nie publikuj go
w logach ani w repozytorium. `matched` oznacza tylko jednoznaczną parę
po normalizacji adresu i sprawdzeniu odległości do 25 m. `ambiguous`
oznacza konflikt, `outside` ten sam adres poza promieniem, `incomplete`
braki w danych, `unmatched` brak tej nazwy w eksporcie wykonania.
`unlinkedExecutionIds` obejmuje również konflikty. Kody mikrorurek i pakietów
pochodzą wyłącznie z planu. Ich sprawdzenie wymaga danych o wykonaniu.
