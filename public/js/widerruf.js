/* Elektronische Widerrufsfunktion auf /widerruf: Formular, Zusammenfassung, Bestätigung.
   Erst „Widerruf bestätigen“ sendet etwas ab. Erfolg erscheint nur nach ok vom Server. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const start = $("wf-start"), form = $("wf-form"), pruefen = $("wf-pruefen"), fertig = $("wf-fertig");
  if (!start || !form || !pruefen || !fertig) return;
  const senden = $("wf-senden"), zurueck = $("wf-zurueck"), meldung = $("wf-meldung"), status = $("wf-status");
  const FELDER = ["name", "vertrag", "angabe", "email"];
  const PFLICHT = {
    name: "Bitte geben Sie Ihren Namen ein.",
    vertrag: "Bitte wählen Sie den Vertrag aus.",
    email: "Bitte geben Sie eine gültige E-Mail-Adresse ein.",
  };
  const MELDUNG = {
    ungueltig: "Ihr Widerruf wurde nicht übermittelt, weil Angaben nicht verarbeitet werden konnten.",
    zu_viele: "Ihr Widerruf wurde nicht übermittelt, weil in kurzer Zeit zu viele Anfragen eingegangen sind.",
    bestaetigung_fehlt: "Ihre Erklärung ist bei uns angekommen, aber die Bestätigung per E-Mail konnte nicht verschickt werden.",
    nicht_verfuegbar: "Das hat nicht geklappt. Wir können nicht bestätigen, dass Ihr Widerruf bei uns eingegangen ist.",
  };
  let laeuft = false;

  const zeige = (teil) => {
    [form, pruefen, fertig].forEach((el) => { el.hidden = el !== teil; });
    const titel = teil.querySelector("h3");
    titel.focus({ preventScroll: true });
    teil.scrollIntoView({ block: "nearest" });
  };
  const wert = (feld) => $("wf-" + feld).value.trim();

  function setzeFehler(fehler) {
    let erstes = null;
    FELDER.forEach((feld) => {
      const eingabe = $("wf-" + feld), text = $("wf-" + feld + "-fehler");
      text.textContent = fehler[feld] || "";
      text.hidden = !fehler[feld];
      if (fehler[feld]) { eingabe.setAttribute("aria-invalid", "true"); erstes = erstes || eingabe; }
      else eingabe.removeAttribute("aria-invalid");
    });
    if (erstes) erstes.focus();
    return !erstes;
  }

  start.addEventListener("click", () => {
    start.hidden = true;
    zeige(form);
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fehler = {};
    Object.keys(PFLICHT).forEach((feld) => { if (!wert(feld)) fehler[feld] = PFLICHT[feld]; });
    if (!fehler.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(wert("email"))) fehler.email = PFLICHT.email;
    if (!setzeFehler(fehler)) return;
    const auswahl = $("wf-vertrag");
    $("wf-z-name").textContent = wert("name");
    $("wf-z-vertrag").textContent = auswahl.options[auswahl.selectedIndex].text;
    $("wf-z-angabe").textContent = wert("angabe") || "keine Angabe";
    $("wf-z-email").textContent = wert("email");
    meldung.hidden = true;
    zeige(pruefen);
  });

  zurueck.addEventListener("click", () => { if (!laeuft) zeige(form); });

  senden.addEventListener("click", async () => {
    if (laeuft) return;
    laeuft = true;
    senden.setAttribute("aria-disabled", "true");
    zurueck.setAttribute("aria-disabled", "true");
    meldung.hidden = true;
    status.textContent = "Ihr Widerruf wird übermittelt …";
    let daten = null;
    try {
      const res = await fetch("/api/widerruf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: wert("name"), vertrag: wert("vertrag"), angabe: wert("angabe"), email: wert("email"),
          website: $("wf-website").value,
        }),
      });
      daten = await res.json();
    } catch { /* bleibt null, die Meldung unten nennt den Ausweg */ }
    laeuft = false;
    status.textContent = "";
    senden.removeAttribute("aria-disabled");
    zurueck.removeAttribute("aria-disabled");

    if (daten && daten.ok === true && daten.eingang) {
      $("wf-eingang").textContent = daten.eingang;
      $("wf-ziel").textContent = wert("email");
      form.reset();
      zeige(fertig);
      return;
    }
    if (daten && daten.fehler) {
      zeige(form);
      setzeFehler(daten.fehler);
      return;
    }
    $("wf-meldung-text").textContent = MELDUNG[daten && daten.code] || MELDUNG.nicht_verfuegbar;
    meldung.hidden = false;
    meldung.focus();
  });
})();
