# Installera Navet-bron (en gång, ca 5 minuter)

Bron låter Navet ändra Huslistan och hämta kalender och mail direkt när du drar ner för att uppdatera. Den körs som du i ditt Google-konto, och bara Navets edge-funktion kan anropa den.

1. Gå till **script.google.com** (inloggad som du) och tryck **Nytt projekt**.
2. Döp projektet till **Navet-bron** (klicka på "Namnlöst projekt" uppe till vänster).
3. Ta bort allt i `Kod.gs` och klistra in hela innehållet i `bridge/Code.gs` från repot. Spara med ⌘S.
4. Till vänster: **Tjänster +** → välj **Google Calendar API** → **Lägg till**.
5. Kugghjulet **Projektinställningar** → längst ner **Skriptegenskaper** → **Lägg till skriptegenskap**:
   - Egenskap: `NAVET_SECRET`
   - Värde: innehållet i `~/Desktop/Flexverksamhet/specs/navet-bridge-secret.txt` (öppna filen och kopiera allt)
   - Tryck **Spara skriptegenskaper**.
6. Uppe till höger: **Distribuera** → **Ny distribution** → kugghjulet → **Webbapp**.
   - Beskrivning: `Navet-bron`
   - Kör som: **Jag**
   - Vem har åtkomst: **Alla**
   - Tryck **Distribuera**.
7. Godkänn behörigheterna: välj ditt konto → **Avancerat** → **Gå till Navet-bron (osäkert)** → **Tillåt**. Varningen visas för att skriptet är ditt eget och inte granskat av Google.
8. Kopiera **webbappens URL** (slutar på `/exec`) och skicka den till Claude. Claude lägger den i Vault, och sedan fungerar redigeringen i appen.

**Bra att veta**
- "Åtkomst: Alla" behövs för att edge-funktionen ska nå bron utan Google-inloggning. Utan hemligheten svarar bron bara "Fel hemlighet".
- Ändrar du koden senare: **Distribuera** → **Hantera distributioner** → pennan → Version: **Ny version** → **Distribuera**. Då behålls samma URL.
- Hemligheten finns bara i filen ovan, i Vault (`navet_bridge_secret`) och i skriptets egenskaper. Den ligger aldrig i git.
