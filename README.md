# Easy Gym

PWA per powerlifting: importa la scheda dell'allenatore (.docx), calcola i kg dai massimali, registra gli allenamenti con un semaforo (verde / giallo / rosso) e mostra l'andamento. In seduta puoi spuntare le serie, far partire il recupero (preimpostato o personalizzato, con bip finale disattivabile) e tenere lo schermo acceso (dove il browser lo permette). Italiano e inglese, design Liquid Glass o Minimale, tema chiaro o scuro. I dati restano sul dispositivo (IndexedDB), con backup JSON.

- App: cartella `docs/` (JavaScript a moduli, nessuna build, pubblicata con GitHub Pages).
- Lettore della scheda: `docs/import/`. Prova da terminale: `npm run leggi -- scheda.docx`.
- Test: `npm test`. Il test sulla scheda reale si attiva con la variabile `EASY_GYM_SAMPLE`.
- Le schede personali non vanno committate (sono nel `.gitignore`).
