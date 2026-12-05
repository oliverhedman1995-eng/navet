# Installera Navet-bron (en gång, ca 2 minuter)

Bron låter Navet ändra Huslistan och hämta kalender och mail när du drar ner för att uppdatera. Den körs som du i ditt Google-konto, och bara Navets edge-funktion kan anropa den.

**Förbered:** öppna `bridge/Code.gs`, `bridge/appsscript.json` och hemlighetsfilen `~/Desktop/Flexverksamhet/specs/navet-bridge-secret.txt` så att du kan kopiera från dem.

1. Gå till **script.google.com** (inloggad som du) → **Nytt projekt**. Döp det till **Navet-bron**.
2. Ersätt all kod i `Kod.gs` med hela `Code.gs`. Spara (⌘S).
3. Kugghjulet **Projektinställningar** → bocka i **Visa manifestfilen "appsscript.json" i redigeraren**. Gå tillbaka till **Redigerare**, öppna `appsscript.json` och ersätt allt med `appsscript.json` från repot. Spara. (Det slår på Google Calendar API och rätt webbapp-inställningar, så du slipper klicka dem.)
4. Under **Projektinställningar** → **Skriptegenskaper** → **Lägg till skriptegenskap**: egenskap `NAVET_SECRET`, värde = hela innehållet i hemlighetsfilen. Spara.
5. Välj funktionen **kontrollera** i listan i verktygsfältet och tryck **Kör**. Godkänn behörigheterna: välj ditt konto → **Avancerat** → **Gå till Navet-bron (osäkert)** → **Tillåt**. (Varningen visas för att skriptet är ditt eget och inte granskat av Google.) Under **Körningslogg** ska det stå `Allt klart`. Står det `FEL`, åtgärda det raden säger och kör igen.
6. **Distribuera** → **Ny distribution** → kugghjulet → **Webbapp**. Kontrollera att **Kör som: Jag** och **Åtkomst: Alla** är valda (de ska redan vara det) → **Distribuera**.
7. Kopiera **webbappens URL** (slutar på `/exec`) och skicka den till Claude. Claude lägger den i Vault, och sedan fungerar redigeringen i appen.

**Bra att veta**
- "Åtkomst: Alla" behövs för att edge-funktionen ska nå bron utan Google-inloggning. Utan hemligheten svarar bron bara "Fel hemlighet".
- Ändrar du koden senare: **Distribuera** → **Hantera distributioner** → pennan → Version: **Ny version** → **Distribuera**. Då behålls samma URL.
- Hemligheten finns bara i filen ovan, i Vault (`navet_bridge_secret`) och i skriptets egenskaper. Den ligger aldrig i git.
- Går det inte att visa manifestet: hoppa över steg 3 och lägg i stället till **Google Calendar API** under **Tjänster +** i editorn.
