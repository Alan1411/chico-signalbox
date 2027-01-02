<div align="center">

<img src="docs/screenshots/banner.jpg" alt="Chico Signalbox jako świetlna tablica ze śniegiem, poniżej przegląd w aplikacji" width="100%" />

[Strona](https://chico-signalbox.cc) · [English](README.md) · [Deutsch](README.de.md) · **Polski**

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Platformy](https://img.shields.io/badge/dzia%C5%82a%20na-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Aplikacja Windows](https://img.shields.io/badge/aplikacja%20Windows-natywna%20(Rust)-0078D6)
![Licencja MIT](https://img.shields.io/badge/licencja-MIT-green)
[![Wesprzyj mnie na Ko-fi](https://img.shields.io/badge/Ko--fi-Wesprzyj%20mnie-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

</div>

Chico Signalbox to tablica do pracy z AI do programowania, którą hostujesz samodzielnie. Zapisujesz, co mają zrobić Claude Code, Codex lub Antigravity, pilnujesz swoich projektów i widzisz, ile tokenów zużyły. Działa na twoim komputerze albo serwerze, bez konta w chmurze i bez śledzenia.

https://github.com/user-attachments/assets/ac50123f-d5af-441d-82f4-0ba80915f00a

[Film w pełnej jakości (19 MB)](https://github.com/Alan1411/chico-signalbox/releases/download/v0.3.41/chico-signalbox-video.mp4)

## Co potrafi

Wszystkie dane na zrzutach są zmyślone. Zrzuty pokazują angielski interfejs.

### Przegląd

Jedna strona na cały dzień, na komputerze bez przewijania. U góry wpisujesz nowe zadanie. Niżej każda lampka oznacza tę samą liczbę tokenów: kolor to narzędzie AI, grupa to projekt. Dalej widać następny krok każdego projektu, godziny pracy i ostatnie zmiany. Wszystko możesz ukryć albo przestawić.

<img src="docs/screenshots/overview.webp" alt="Przegląd z polem na nowe zadanie, lampkami tokenów dla projektów, następnymi krokami, godzinami pracy i ostatnimi zmianami" width="100%" />

### Skrzynka

Zapisz zadanie, pomysł, błąd albo pytanie. Twoje AI je odbiera, oznacza jako przeczytane i notuje, co zrobiło.

<img src="docs/screenshots/inbox.webp" alt="Skrzynka z polem na nowe zadania i listą z wynikami" width="100%" />

### Projekty

Status, postęp i następny krok każdego projektu, jako karty, tabela lub kanban, z zadaniami, notatkami i historią.

<img src="docs/screenshots/projects.webp" alt="Projekty ze statusem, następnym krokiem i postępem" width="100%" />

### Tokeny

Zużycie według dnia, modelu i projektu, z udziałem cache i szacowanym kosztem.

<img src="docs/screenshots/tokens.webp" alt="Zużycie tokenów dziennie dla Claude, Codex i Antigravity" width="100%" />

### Statystyki

Commity, ukończone zadania i sesje AI dziennie, zadania tygodniowo i postęp w czasie.

<img src="docs/screenshots/statistics.webp" alt="Statystyki z aktywnością w ciągu roku" width="100%" />

### Aplikacje o pracę i terminy

Dwa opcjonalne moduły: śledzenie podań o pracę oraz abonamentów i kończących się terminów.

<p>
<img src="docs/screenshots/applications.webp" alt="Aplikacje o pracę ze statusem i następnym krokiem" width="49%" />
<img src="docs/screenshots/deadlines.webp" alt="Terminy i abonamenty z cenami" width="49%" />
</p>

<details>
<summary><b>Wszystkie moduły</b></summary>

Zawsze włączone: przegląd, projekty, skrzynka, ustawienia. Resztę włączasz i wyłączasz w pierwszej konfiguracji lub w `config.json` pod `module`, potem restartujesz serwer.

| Moduł | Co robi | Wymaga |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | przebiegi AI, zużycie tokenów, statystyki | |
| `bewerbungen`, `fristen` | aplikacje o pracę, terminy i subskrypcje | |
| `zwischenablage` | historia schowka i fragmenty | Windows do obserwowania |
| `anmeldedaten` | zaszyfrowana lista haseł | |
| `chats` | pytania do Claude na twoim PC. **Claude działa bez pytania o zgodę.** | Claude Code |
| `dateien` | pliki z Google Drive, iCloud, OneDrive, Dropbox, Nextcloud, SFTP, SMB, S3 i innych („Połącz dysk” na stronie Pliki), linki udostępniania | rclone |
| `rdp`, `terminal` | pulpit zdalny, terminal serwera | serwer, guacd, python3 |
| `waechter`, `besucher` | wykrywanie ataków, liczba odwiedzin | serwer |
| `briefing` | poranna wiadomość na telefon | serwer |
| `praktikumCheck` | czyta odpowiedzi na aplikacje z Gmaila (domyślnie wyłączone) | serwer, hasło aplikacji |
| `driveSicherung` | codzienna kopia projektów (domyślnie wyłączone) | Windows |
| `server` | stan serwera, monitor stron, subskrypcja kalendarza, połączenie MCP dla Claude (domyślnie wyłączone) | serwer |
| `converter` | konwersja obrazów, PDF, audio, wideo i plików Office na własnym serwerze, bez zewnętrznych usług | ffmpeg, LibreOffice, poppler |

Czaty, terminal i pulpit zdalny są zablokowane, dopóki nie włączysz ich w **Ustawienia → Bezpieczeństwo**.

</details>

## Motywy

Dziesięć motywów, wszystkie z zaokrąglonymi kartami i lampkami zamiast linii. Aplikacja webowa oraz aplikacje dla Windows, Linuksa i macOS wyglądają tak samo. Nawigację umieszczasz z dowolnej strony, a jeśli chcesz, pada śnieg. W projektancie możesz też przygotować własny plik motywu. Zrzuty pokazują „Warsztat”, motyw domyślny, z włączonym śniegiem.

<img src="docs/screenshots/designs.webp" alt="Ta sama strona we wszystkich dziesięciu motywach, po jednym pasku" width="100%" />

<details>
<summary><b>Wszystkie dziesięć motywów osobno</b></summary>

Warsztat, Zima, Żar, Papier, Studio, Nocny pociąg, Fuzja, Tablica odjazdów, Galeria, Wir

<p>
<img src="docs/screenshots/design-werkstatt.webp" alt="Warsztat" width="49%" />
<img src="docs/screenshots/design-winter.webp" alt="Zima" width="49%" />
<img src="docs/screenshots/design-glut.webp" alt="Żar" width="49%" />
<img src="docs/screenshots/design-papier.webp" alt="Papier" width="49%" />
<img src="docs/screenshots/design-studio.webp" alt="Studio" width="49%" />
<img src="docs/screenshots/design-nachtzug.webp" alt="Nocny pociąg" width="49%" />
<img src="docs/screenshots/design-fusion.webp" alt="Fuzja" width="49%" />
<img src="docs/screenshots/design-tafel.webp" alt="Tablica odjazdów" width="49%" />
<img src="docs/screenshots/design-galerie.webp" alt="Galeria" width="49%" />
<img src="docs/screenshots/design-sog.webp" alt="Wir" width="49%" />
</p>

</details>

## Instalacja

| System | Pobierz | Potem |
|---|---|---|
| Windows | `chico-signalbox-….exe` z [najnowszego wydania](https://github.com/Alan1411/chico-signalbox/releases/latest) | Uruchom. Aplikacja zapyta, jak chcesz używać Signalbox. |
| Linux | `chico-signalbox-linux-x86_64.deb` (lub `.tar.gz`) z [najnowszego wydania](https://github.com/Alan1411/chico-signalbox/releases/latest) | Wpisz adres swojego serwera Signalbox. |
| macOS | `chico-signalbox-macos.dmg` z [najnowszego wydania](https://github.com/Alan1411/chico-signalbox/releases/latest) | Wpisz adres serwera. Zezwól na aplikację w Ustawieniach systemowych → Prywatność i bezpieczeństwo. |
| Serwer i aplikacja webowa, każdy system | `npx chico-signalbox` | Konfiguracja otworzy się w przeglądarce. |

- W Windows wybierz „Lokalnie, na tym komputerze”, a aplikacja sama zainstaluje serwer (w `%LOCALAPPDATA%\ChicoSignalbox\server`, i pobierze Node.js, jeśli go brakuje). Terminal nie jest potrzebny.
- Aplikacje dla Linuksa i macOS są nowe i mało przetestowane. Łączą się z istniejącym serwerem. Do liczby tokenów potrzebują Node.js 22.5 lub nowszego. Aplikacja dla macOS nie jest notaryzowana przez Apple.
- Do `npx` potrzebujesz [Node.js](https://nodejs.org) 22.5 lub nowszego oraz Gita. Signalbox trafi do `~/chico-signalbox` i otworzy się `http://localhost:4321/einrichtung.html`, gdzie ustawisz nazwę, hasło i moduły. Uruchomienie z własną domeną opisuje sekcja [Instalacja na własnym serwerze](#instalacja-na-własnym-serwerze).
- Aplikacja dla macOS ma też menu na pasku z otwartymi zadaniami, liczbą wpisów w skrzynce, przezroczystością, ciemnym motywem i kolorem sygnału.

## Czat na stronie logowania

Ustawienia → „Czat na stronie logowania”: ustaw 4-cyfrowy PIN. Kto go zna, może tam czytać i pisać wiadomości bez konta. Bez PIN-u czat jest wyłączony. Liczba błędnych PIN-ów jest ograniczona (5 na adres w ciągu 15 minut, łącznie 30 dziennie), podobnie jak liczba wiadomości.

## Pamięć w chmurze

Otwórz stronę Pliki i kliknij „Połącz dysk”. Dla Google Drive, OneDrive i Dropbox na serwerze wklejasz tekst, który `rclone authorize "drive"` (albo `onedrive`, `dropbox`) wypisze na twoim komputerze. Jednocześnie aktywna jest jedna pamięć. iCloud działa eksperymentalnie: wymaga hasła Apple i kodu 2FA, zaawansowana ochrona danych musi być wyłączona, a połączenie trzeba odnawiać mniej więcej co 30 dni.

## Obsługiwane narzędzia AI

| Narzędzie | Czytane z | Co jest liczone |
|---|---|---|
| Claude Code | `~/.claude/projects` | wejście, wyjście, cache, model, projekt |
| Codex CLI | `~/.codex/sessions` | to samo oraz limit użycia |
| Antigravity (eksperymentalnie) | `~/.gemini/antigravity-cli` | wejście, wyjście, model. Format nieoficjalny, może się zepsuć po aktualizacji |
| rtk | `rtk gain` | zaoszczędzone tokeny |

Stare czaty też się liczą, dopóki ich pliki logów istnieją. Claude Code sam usuwa stare (domyślnie po około 30 dniach).

## Jak to działa

```mermaid
flowchart LR
    A["Narzędzia AI na PC<br/>Claude Code · Codex · Antigravity"] --> B[Mostek PC]
    B -->|liczby, schowek| C[(Serwer Signalbox<br/>pliki JSON)]
    C --> D[Aplikacja webowa]
    C --> E[Aplikacja Windows]
    C -.->|opcjonalnie| F[Powiadomienia na telefon przez ntfy]
```

1. Narzędzia AI zapisują logi jak zwykle. Nic nie jest w nie wbudowywane.
2. Mostek czyta je i wysyła liczby na twój serwer.
3. Aplikacja webowa i aplikacja Windows pokazują te same dane na żywo.

W instalacji lokalnej serwer czyta logi bezpośrednio.

## Prywatność i bezpieczeństwo

| | |
|---|---|
| Dane zostają u ciebie | Leżą na twoim komputerze lub serwerze. Nie stoi za tym żadna nasza usługa. |
| Bez promptów i kodu | Do liczenia tokenów wysyłane są tylko liczby, czas, model i nazwa folderu projektu. |
| Schowek | Przy włączonym module skopiowana treść trafia na twój serwer. Pomijane są teksty wyglądające na hasło lub klucz, menedżery haseł i to, co wyklucza Windows. |
| Logowanie | Hasło, przy własnej domenie obowiązkowe 2FA. Serwer nasłuchuje tylko na `127.0.0.1`. |
| Zakładka haseł | Szyfrowanie AES-256-GCM. Klucz leży na tym samym serwerze: chroni kopie, nie chroni przed pełnym dostępem do serwera. |
| Podpisane aktualizacje | Aplikacja Windows instaluje tylko aktualizacje z ważnym podpisem Ed25519. |

## Instalacja na własnym serwerze

Najpierw skieruj rekord A domeny na serwer. Na Ubuntu:

```
sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
npx chico-signalbox --modus domain
```

Skrypt pyta o domenę i e-mail, sprawdza DNS i na życzenie ustawia Caddy (HTTPS), zaporę (ufw, port SSH zostaje otwarty) i usługę systemd. Przed każdą instalacją pyta. Na końcu pokazuje `https://twoja-domena/einrichtung.html?code=…`. Kod działa raz i nie pozwala nikomu innemu skonfigurować serwera przed tobą. Z zewnątrz potrzebne są porty 22, 80 i 443.

### Połączenie aplikacji Windows

Wpisz adres serwera i zaloguj się. Jeśli PC nie ma jeszcze mostka, aplikacja sama go ustawi, z autostartem.

Bez aplikacji użyj skryptu (pyta o adres i klucz API z **Ustawienia → Dostęp**):

```
node scripts/bruecke-einrichten.js
```

Później uruchamiasz `start.bat`, zatrzymujesz `stop.bat`. Jeśli port 4321 jest zajęty, skrypt proponuje inny (`KZ_PORT` w `.env`).

### Aktualizacja i usuwanie

| Polecenie na serwerze | Działanie |
|---|---|
| `signalbox help` / `info` | lista poleceń, informacje o instalacji |
| `signalbox health` | kontrola stanu |
| `signalbox update` | nowa wersja razem z aplikacją Windows, potem restart |
| `signalbox restart` / `stop` / `logs` | sterowanie usługą |
| `signalbox uninstall` | usuwa wszystko (najpierw pyta, **usuwa też dane**) |

Bez własnego serwera Linux aplikacja Windows pobiera aktualizacje z wydań na GitHubie. W Windows usuwasz ją w „Aplikacje”; deinstalator pyta, czy usunąć też dane.

### Terminal, pulpit zdalny i powiadomienia

Oba są w nowej instalacji wyłączone i działają tylko z własną domeną na serwerze Linux. Włączasz je na własne ryzyko w **Ustawienia → Bezpieczeństwo**. Aplikacja Windows ma w ustawieniach konfigurację pulpitu zdalnego dla „Mój PC” (Windows Pro) i pokazuje polecenie dla serwera; `sudo bash scripts/vps-rdp-einrichten.sh --desktop` instaluje pulpit na serwerze. Do powiadomień na telefon wpisz adres [ntfy](https://ntfy.sh) i zasubskrybuj ten sam kanał w aplikacji ntfy.

## Konfiguracja

Twoje ustawienia (nazwa, domena, ścieżki, programy, moduły) są w `config.json`, który nie trafia do Gita. Przykład: [config.example.json](config.example.json). Własne polecenia terminala wpisujesz w `terminalBefehle`; zastępują listę domyślną.

## Rozwój

```
npm start
npm test
```

Aplikacja Windows: `cargo build --release` w `windows-app`. Plik instalacyjny (wymaga [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Publikacja: `node scripts/app-veroeffentlichen.js github "Co nowego"`. Do własnych buildów najpierw utwórz własny klucz podpisu: `node scripts/app-veroeffentlichen.js schluessel`.

Budowa, formaty danych i zasady dla agentów AI są w [CLAUDE.md](CLAUDE.md) (po niemiecku).

## Rozwiązywanie problemów

<details>
<summary><b>Coś nie działa, gdzie są logi?</b></summary>

Od pierwszego uruchomienia Signalbox zapisuje, co się dzieje (otwarte strony, żądania z czasem, połączenia, aktualizacje, błędy, awarie), tylko na twoich komputerach. Aplikacja na Windows, Linux i macOS: **Ustawienia → Logi błędów → Zapisz logi** zapisuje w Pobranych jeden plik z logami aplikacji, mostka PC i serwera. W przeglądarce: **Ustawienia → Logi błędów**. W Windows możesz też wpisać `signalbox logs` w dowolnym terminalu, plik otworzy się sam (Linux: `chico-signalbox logs`). Na serwerze: `signalbox logs`.

Hasła, tokeny i adresy e-mail są usuwane. Mogą pojawić się nazwy plików: przejrzyj plik, zanim dołączysz go do [zgłoszenia](https://github.com/Alan1411/chico-signalbox/issues).

</details>

<details>
<summary><b>Strona tokenów jest pusta</b></summary>

Przy własnym serwerze liczby pochodzą z mostka PC. Sprawdź, czy działa (aplikacja Windows → Ustawienia), poczekaj minutę i wczytaj ponownie. Log: `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows ostrzega przed aplikacją</b></summary>

Aplikacja i plik instalacyjny nie mają podpisu kodu, dlatego SmartScreen ostrzega.

</details>

<details>
<summary><b>Port 4321 jest zajęty</b></summary>

Wpisz inny `KZ_PORT` w `.env`.

</details>

## Licencja

[MIT](LICENSE), © 2026 Chico. Biblioteki i czcionki w `vendor/` i `windows-app/assets/` mają własne licencje ([vendor/lizenzen](vendor/lizenzen) oraz `vendor/*.LICENSE.txt`).

<p align="center">
<b>⭐ Jeśli Signalbox oszczędza ci czas, <a href="https://github.com/Alan1411/chico-signalbox">zostaw gwiazdkę na GitHubie</a>. Dzięki temu znajdą go też inni.</b>
</p>

<p align="center">
<a href="https://ko-fi.com/signalbox"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" /></a>
</p>
