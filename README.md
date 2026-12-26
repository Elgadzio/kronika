# Kronika

Prywatna aplikacja (PWA) do śledzenia obejrzanych filmów i seriali, przeczytanych książek i ukończonych gier.
Działa w przeglądarce i na iPhonie, także offline. Bez serwera i bez kompilacji.

- Statusy: w planach, w trakcie, ukończone, porzucone; ocena 1–10, ulubione, notatki
- Wyszukiwarka z okładkami: Wikipedia (filmy, gry), TVmaze (seriale), Open Library (książki), opcjonalnie TMDB
- Wiele ukończeń jednego tytułu: sezony serialu osobno, powtórne seanse; data może być dokładna, sam rok albo żadna
- Podsumowanie roku: liczby, wykres miesięczny, czas, strony, najlepiej ocenione, rozkład ocen, cele, obrazek do udostępnienia
- Zestawienie wszystkich lat, kopia zapasowa JSON, synchronizacja przez OneDrive

W podsumowaniu liczą się **ukończenia**: dwa sezony serialu w jednym roku to 2.

## Uruchomienie lokalnie

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Aplikacja: <http://localhost:8095/>, testy: <http://localhost:8095/tests.html>.

## Na iPhonie

Otwórz <https://elgadzio.github.io/kronika/> w Safari → **Udostępnij → Do ekranu początkowego**.

Stronę publikuje GitHub Pages z gałęzi `main` (folder `/`). Publiczny jest tylko kod, dane nigdy tam nie trafiają.
Żeby zaktualizować aplikację, wgraj zmienione pliki do repozytorium (**Add file → Upload files**).

Tytuły dodawaj już w aplikacji z ikony: ikona i karta Safari mają osobne dane.

## Synchronizacja przez OneDrive (jednorazowo)

Bez tego kroku każde urządzenie ma osobne dane.

1. <https://entra.microsoft.com> → **App registrations → New registration**
   - Name: `Kronika` (tak nazwie się folder w `OneDrive/Aplikacje`)
   - Supported account types: **Personal Microsoft accounts only**
   - Redirect URI: **Single-page application (SPA)**, `https://elgadzio.github.io/kronika/` (z ukośnikiem na końcu)
2. W **Authentication** dodaj drugi adres SPA: `http://localhost:8095/`.
3. W **API permissions** (Microsoft Graph, delegated) dodaj `Files.ReadWrite.AppFolder`.
4. Skopiuj **Application (client) ID** do `js/config.js` i wgraj zmieniony plik.
5. Na każdym urządzeniu: **Ustawienia → Połącz z OneDrive**.

Każde urządzenie zapisuje tylko swój plik `devices/<id>.json` i scala pliki pozostałych; przy konflikcie wygrywa
nowsza zmiana tytułu. Aplikacja widzi wyłącznie własny folder. W odróżnieniu od „Wydatków” pliki **nie są szyfrowane**.
Microsoft ogranicza sesję aplikacji przeglądarkowych do 24 godzin, więc po przerwie aplikacja może na chwilę przejść
przez stronę logowania albo poprosić o ponowne połączenie.

## Pliki

| Plik | Rola |
|---|---|
| `js/app.js` | widoki, formularze, akcje |
| `js/store.js` | dane, sprawdzanie poprawności, scalanie |
| `js/stats.js` | obliczenia do podsumowań |
| `js/sources.js` | wyszukiwarki tytułów |
| `js/onedrive.js` | logowanie i synchronizacja |
| `js/share.js` | obrazek z podsumowaniem |
| `sw.js` | praca offline (przy dodaniu nowego pliku dopisz go do listy `FILES`) |
