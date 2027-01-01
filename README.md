# Worshipster

Muziek-tijdlijnspel met je eigen Spotify-playlist, voor privégebruik. Geen fysieke kaartjes, server of dependencies.

## Eenmalig instellen
1. Start het spel in deze map: `python3 -m http.server 8000 --bind 127.0.0.1` (Windows: `py` in plaats van `python3`).
2. Open **http://127.0.0.1:8000/** (niet `localhost`, dat weigert Spotify).
3. Maak een app op https://developer.spotify.com/dashboard met Web API en Web Playback SDK. Gebruik als Redirect URI `http://127.0.0.1:8000/`.
4. Zet de Client ID in `config.js`. Spelers hoeven dan alleen op Inloggen met Spotify te klikken. Laat je hem leeg, dan vraagt het spel erom.

Je hebt Spotify Premium nodig. Laat je iemand anders inloggen, voeg die dan toe bij User Management (maximaal 5 accounts). Medespelers hoeven niet in te loggen.

## Online spelen (ook op je telefoon)
Zet GitHub Pages aan (Settings > Pages, branch `main`) en voeg `https://rubenmeijerr.github.io/Worshipster/` toe als Redirect URI in je Spotify-app.

## Meespelen op eigen telefoon
Kies bij het instellen **Laat spelers meedoen**. Anderen scannen de QR-code of vullen de code in; zij hebben geen Spotify nodig.
De muziek speelt op het hoofdscherm. Houd dat open. De telefoons verbinden via de gratis openbare server van PeerJS.

## Iemand anders laten hosten
Kies op het playlistscherm **Iemand anders laten hosten** en stuur de link. Diegene heeft Spotify Premium nodig en moet bij User Management in je Spotify-app staan (maximaal 5 accounts).
Medespelers kunnen in de wachtkamer ook een openbare playlist voorstellen, zonder in te loggen.

## Jaartallen
Spotify geeft het jaar van het album. Het spel zoekt daarom altijd het jaar van de eerste uitgave op bij MusicBrainz; titel en artiest worden daarvoor naar die site gestuurd. Lukt dat niet, dan telt het albumjaar.

## Spelregels
- Speel ieder voor zich (elk een eigen tijdlijn) of in teams (samen één tijdlijn). Iedereen begint met één kaart. Luister en kies waar het nummer op je tijdlijn hoort.
- Goed: je houdt de kaart en er licht een ruitje op in je glas-in-loodraam, in de kleur van het decennium. Wie als eerste het ingestelde aantal kaarten heeft, wint.
- Een joker gebruik je om een nummer over te slaan of om te kapen: je kiest een andere plek op de tijdlijn van het team aan de beurt.
- Wie aan de beurt is, mag titel en artiest raden. Allebei goed: één joker erbij (maximaal 5). Kapen gaat alleen over de plek op de tijdlijn.
- Een tijdslimiet per beurt is optioneel. Is de tijd om, dan telt de gekozen plek.
- Klopt een jaar niet? Tik bij de onthulling op **Klopt dit jaar niet?**. Het spel onthoudt dat.

Tests: `node --test`
