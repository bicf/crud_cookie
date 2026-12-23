# CRUD Cookie & Storage

Estensione Chrome (Manifest V3) per creare, leggere, modificare ed eliminare cookie, `localStorage` e `sessionStorage` della scheda attiva. Non ha dipendenze e non richiede una build.

## Installazione

1. Apri `chrome://extensions`.
2. Attiva **Modalità sviluppatore**.
3. Premi **Carica estensione non pacchettizzata** e seleziona questa cartella.

## Regole

- L'elenco dei cookie mostra i cookie dell'host della pagina e dei suoi domini padre, con qualsiasi path, inclusi gli `HttpOnly`.
- `localStorage` e `sessionStorage` riguardano solo il frame principale, non gli `iframe`.
- La creazione e la rinomina non sovrascrivono una voce esistente.
- Con un filtro attivo, **Elimina filtrati** elimina solo le voci visibili.
- Le pagine non `http`/`https` (per esempio `chrome://`) non sono supportate.

## Permessi

- `cookies` e accesso a tutti i siti `http`/`https`: servono per leggere e scrivere i cookie.
- `scripting`: serve per accedere allo storage della pagina.
- L'estensione non invia dati in rete.
