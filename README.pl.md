<div align="center">

# Chico Signalbox

[English](README.md) · [Deutsch](README.de.md) · **Polski**

### Twoje projekty, zadania dla AI i zużycie tokenów w jednym miejscu

Własna tablica, na której zapisujesz, co ma zrobić twoja AI (Claude Code, Codex, Antigravity), i widzisz, ile zużyła. Działa na twoim komputerze lub serwerze. Bez konta w chmurze i bez śledzenia.

![Node 22.5+](https://img.shields.io/badge/Node-22.5%2B-339933)
![Platformy](https://img.shields.io/badge/dzia%C5%82a%20na-Linux%20%C2%B7%20Windows%20%C2%B7%20macOS-555)
![Aplikacja Windows](https://img.shields.io/badge/aplikacja%20Windows-natywna%20(Rust)-0078D6)
![Licencja MIT](https://img.shields.io/badge/licencja-MIT-green)
[![Wesprzyj mnie na Ko-fi](https://img.shields.io/badge/Ko--fi-Wesprzyj%20mnie-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/signalbox)

<img src="docs/screenshots/overview.png" alt="Przegląd w aplikacji Windows" width="820" />

<sub>Zrzuty ekranu pokazują niemiecki interfejs. Aplikacja jest też po polsku.</sub>

</div>

---

## ⚡ Szybki start

**Aplikacja Windows (bez terminala):** pobierz `chico-signalbox-….exe` (x86_64) z [najnowszego wydania](https://github.com/Alan1411/chico-signalbox/releases/latest) i uruchom. Przy pierwszym starcie aplikacja pyta, jak chcesz używać Signalbox. Przy „lokalnie, na tym PC” sama instaluje serwer (w `%LOCALAPPDATA%\ChicoSignalbox\server`, w razie potrzeby pobiera Node.js) i otwiera pierwszą konfigurację w przeglądarce.

**Aplikacja na Linux i macOS (nowa, mało testowana):** `chico-signalbox-linux-x86_64.deb` lub `chico-signalbox-macos.dmg` z [najnowszego wydania](https://github.com/Alan1411/chico-signalbox/releases/latest). Łączy się z istniejącym serwerem Signalbox. Mostek PC do liczby tokenów wymaga Node.js 22.5 lub nowszego. Aplikacja macOS nie jest poświadczona przez Apple: zezwól na nią w Ustawieniach systemowych → Prywatność i ochrona.

**Albo przez npx** (Windows, Linux, macOS; wymaga [Node.js](https://nodejs.org) 22.5 lub nowszego i Gita):

```
npx chico-signalbox
```

Pobiera to Signalbox przez Git do `~/chico-signalbox` i uruchamia konfigurację.

Konfiguracja sama uruchamia serwer i otwiera przeglądarkę (`http://localhost:4321/einrichtung.html`). Tam ustawiasz nazwę, hasło i moduły, gotowe.

**Co dostajesz**

- 📋 Projekty z zadaniami, notatkami i historią oraz skrzynkę, którą obrabia twoja AI
- 📊 Zużycie tokenów według dnia, modelu i projektu, z szacowanym kosztem
- 🏠 Local first: wszystko leży u ciebie jako czytelny JSON
- 🖥️ Aplikacja webowa i natywna aplikacja Windows po angielsku, niemiecku i polsku

---

## ✨ Funkcje

Zawsze włączone: przegląd, projekty, skrzynka, ustawienia. Resztę włączasz i wyłączasz w pierwszej konfiguracji lub w `config.json` pod `module`, potem restartujesz serwer.

| Moduł | Co robi | Wymaga |
|---|---|---|
| `laeufe`, `tokens`, `statistik` | przebiegi AI, zużycie tokenów, statystyki | |
| `bewerbungen`, `fristen` | aplikacje o pracę, terminy i subskrypcje | |
| `zwischenablage` | historia schowka i fragmenty | Windows do obserwowania |
| `anmeldedaten` | zaszyfrowana lista haseł | |
| `chats` | pytania do Claude na twoim PC. **Claude działa bez pytania o zgodę.** | Claude Code |
| `dateien` | Google Drive, linki udostępniania | serwer, rclone |
| `rdp`, `terminal` | pulpit zdalny, terminal serwera | serwer, guacd, python3 |
| `waechter`, `besucher` | wykrywanie ataków, liczba odwiedzin | serwer |
| `briefing` | poranna wiadomość na telefon | serwer |
| `praktikumCheck` | czyta odpowiedzi na aplikacje z Gmaila (domyślnie wyłączone) | serwer, hasło aplikacji |
| `driveSicherung` | codzienna kopia projektów (domyślnie wyłączone) | Windows |

Czaty, terminal i pulpit zdalny są zablokowane, dopóki nie włączysz ich w **Ustawienia → Bezpieczeństwo**.

---

## 🖼️ Podgląd

**Tokeny**: sumy, udział cache, szacowany koszt i przebieg dzienny

<img src="docs/screenshots/tokens.png" alt="Strona tokenów z sumami i wykresem dziennym" width="820" />

---

## 🔌 Obsługiwane narzędzia AI

| Narzędzie | Czytane z | Co jest liczone |
|---|---|---|
| **Claude Code** | `~/.claude/projects` | wejście, wyjście, cache, model, projekt |
| **Codex CLI** | `~/.codex/sessions` | to samo oraz limit użycia |
| **Antigravity** (eksperymentalnie) | `~/.gemini/antigravity-cli` | wejście, wyjście, model. Format nieoficjalny, może się zepsuć po aktualizacji |
| **rtk** | `rtk gain` | zaoszczędzone tokeny |

Stare czaty też się liczą, dopóki ich pliki logów istnieją. Claude Code sam usuwa stare (domyślnie po około 30 dniach).

---

## 🏗️ Jak to działa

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

---

## 🛡️ Prywatność i bezpieczeństwo

| | |
|---|---|
| **Dane zostają u ciebie** | Leżą na twoim komputerze lub serwerze. Nie stoi za tym żadna nasza usługa. |
| **Bez promptów i kodu** | Do liczenia tokenów wysyłane są tylko liczby, czas, model i nazwa folderu projektu. |
| **Schowek** | Przy włączonym module skopiowana treść trafia na twój serwer. Pomijane są teksty wyglądające na hasło lub klucz, menedżery haseł i to, co wyklucza Windows. |
| **Logowanie** | Hasło, przy własnej domenie obowiązkowe 2FA. Serwer nasłuchuje tylko na `127.0.0.1`. |
| **Zakładka haseł** | Szyfrowanie AES-256-GCM. Klucz leży na tym samym serwerze: chroni kopie, nie chroni przed pełnym dostępem do serwera. |
| **Podpisane aktualizacje** | Aplikacja Windows instaluje tylko aktualizacje z ważnym podpisem Ed25519. |

---

## 📦 Instalacja na własnym serwerze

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

---

## ⚙️ Konfiguracja

Twoje ustawienia (nazwa, domena, ścieżki, programy, moduły) są w `config.json`, który nie trafia do Gita. Przykład: [config.example.json](config.example.json). Własne polecenia terminala wpisujesz w `terminalBefehle`; zastępują listę domyślną.

---

## 🛠️ Rozwój

```
npm start
npm test
```

Aplikacja Windows: `cargo build --release` w `windows-app`. Plik instalacyjny (wymaga [Inno Setup 6](https://jrsoftware.org/isinfo.php)): `powershell -ExecutionPolicy Bypass -File windows-app\installer\bauen.ps1`.

Publikacja: `node scripts/app-veroeffentlichen.js github "Co nowego"`. Do własnych buildów najpierw utwórz własny klucz podpisu: `node scripts/app-veroeffentlichen.js schluessel`.

Budowa, formaty danych i zasady dla agentów AI są w [CLAUDE.md](CLAUDE.md) (po niemiecku).

---

## 🔧 Rozwiązywanie problemów

<details>
<summary><b>Strona tokenów jest pusta</b></summary>

Przy własnym serwerze liczby pochodzą z mostka PC. Sprawdź, czy działa (aplikacja Windows → Ustawienia), poczekaj minutę i wczytaj ponownie. Log: `%LOCALAPPDATA%\ChicoSignalbox\bruecke\cache\bruecke.log`.

</details>

<details>
<summary><b>Windows ostrzega przed plikiem instalacyjnym</b></summary>

Plik instalacyjny nie ma podpisu kodu, dlatego SmartScreen ostrzega.

</details>

<details>
<summary><b>Port 4321 jest zajęty</b></summary>

Wpisz inny `KZ_PORT` w `.env`.

</details>

---

## Licencja

[MIT](LICENSE), © 2026 Chico. Biblioteki i czcionki w `vendor/` i `windows-app/assets/` mają własne licencje ([vendor/lizenzen](vendor/lizenzen) oraz `vendor/*.LICENSE.txt`).
