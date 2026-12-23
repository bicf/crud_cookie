# CRUD Cookie & Storage

Estensione Chrome (Manifest V3) per creare, leggere, modificare ed eliminare cookie, `localStorage` e `sessionStorage` della scheda attiva. L'estensione non ha dipendenze e non richiede una build.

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

## Esportazione e importazione

> **Attenzione:** il file esportato contiene i valori in chiaro, inclusi i cookie di sessione. Chi ha il file può accedere ai tuoi account.

- **Esporta** salva cookie, `localStorage` e `sessionStorage` del sito in un solo file JSON. Il filtro non ha effetto.
- **Importa** ignora le voci già presenti. Con **Sovrascrivi le voci esistenti**, le sostituisce.
- L'importazione non elimina le voci assenti dal file.
- Un file non valido è rifiutato per intero. Un cookie rifiutato (scaduto o di un altro dominio) non ferma gli altri.
- Dal popup, **Importa** apre una scheda, perché il selettore di file può chiudere il popup.

## Test

Richiede Node.js. I test usano il Chromium di Playwright, che `npm test` scarica se manca. Lo script `pretest` richiede Linux o macOS.

```
npm install
npm test
```

## Permessi

- `cookies` e accesso a tutti i siti `http`/`https`: servono per leggere e scrivere i cookie.
- `scripting`: serve per accedere allo storage della pagina.
- L'estensione non invia dati in rete.
