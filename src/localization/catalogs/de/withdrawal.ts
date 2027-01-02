/** What private customers read of their right to withdraw from a contract. The words are those that the law of the European Union proposes in its model. */
import { Array } from "effect";

import type { Messages } from "../../Messages.ts";
import { pluralOf } from "../../Plural.ts";

const plural = pluralOf("de");

export const withdrawal: Messages["document"]["withdrawal"] = {
  instructions: (days, company, page) => {
    const period = plural(days, { one: `${days.text} Tag`, other: `${days.text} Tagen` });
    const length = plural(days, { one: `${days.text} Tag`, other: `${days.text} Tage` });
    return Array.join(
      [
        "## Widerrufsrecht",
        `Sie haben das Recht, binnen ${period} ohne Angabe von Gründen diesen Vertrag zu widerrufen.`,
        `Die Widerrufsfrist beträgt ${length} ab dem Tag des Vertragsabschlusses.`,
        `Um Ihr Widerrufsrecht auszuüben, müssen Sie uns mittels einer eindeutigen Erklärung (z. B. mit der Post versandter Brief oder E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.\n${company}`,
        `Sie können Ihr Widerrufsrecht auch online unter <${page}> ausüben. Wenn Sie diese Online-Funktion nutzen, übermitteln wir Ihnen auf einem dauerhaften Datenträger (z. B. durch eine E-Mail) unverzüglich eine Eingangsbestätigung mit Informationen zum Inhalt der Widerrufserklärung sowie dem Datum und der Uhrzeit ihres Eingangs.`,
        "Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.",
        "## Folgen des Widerrufs",
        "Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, einschließlich der Lieferkosten (mit Ausnahme der zusätzlichen Kosten, die sich daraus ergeben, dass Sie eine andere Art der Lieferung als die von uns angebotene, günstigste Standardlieferung gewählt haben), unverzüglich und spätestens binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.",
        "Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen sollen, so haben Sie uns einen angemessenen Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen Dienstleistungen entspricht.",
        "Ihr Widerrufsrecht erlischt, sobald wir eine Dienstleistung vollständig erbracht haben, wenn Sie verlangt haben, dass sie während der Widerrufsfrist beginnt, und dies zur Kenntnis genommen haben.",
        "## Muster-Widerrufsformular",
        "(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück)",
        `– An: ${company}\n– Hiermit widerrufe(n) ich/wir (\\*) den von mir/uns (\\*) abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung:\n– Bestellt am:\n– Name des/der Verbraucher(s):\n– Anschrift des/der Verbraucher(s):\n– Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier):\n– Datum:`,
        "(\\*) Unzutreffendes streichen.",
      ],
      "\n\n",
    );
  },
  request:
    "Ich verlange, dass die Leistung vor Ablauf der Widerrufsfrist beginnt. Widerrufe ich, zahle ich, was bis dahin erbracht wurde. Mir ist bekannt, dass mein Widerrufsrecht mit vollständiger Vertragserfüllung erlischt.",
  confirmed: (request) => `Mit dieser Bestellung haben Sie erklärt: „${request}“`,
  waits:
    "Die Leistung beginnt nach Ablauf der Widerrufsfrist, da Sie keinen früheren Beginn verlangt haben. Verlangen können Sie ihn auf der Seite der Bestellung.",
  unreserved: (names) => `Bis dahin weder registriert noch reserviert: ${names}`,
  setup:
    "Die Einrichtungsgebühr gilt der Einrichtung, die zu Beginn vollständig erbracht wird. Sie wird nach einem Widerruf nicht erstattet.",
  subject: "Widerruf von",
  refund: "Erstattung",
  provider: "Auf das ursprüngliche Zahlungsmittel",
  credit: "Als Guthaben",
  toBank: "Erstattung auf ein Bankkonto",
  toBankLater: "Eine Überweisung nennt kein Konto für Erstattungen. Es wird nach dem Widerruf erfragt.",
  ends: "Dienste enden sofort",
};
