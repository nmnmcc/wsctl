/** What private customers read of their right to withdraw from a contract. The words are those that the law of the European Union proposes in its model. */
import { Array } from "effect";

import type { Messages } from "../../Messages.ts";
import { pluralOf } from "../../Plural.ts";

const plural = pluralOf("fr");

export const withdrawal: Messages["document"]["withdrawal"] = {
  instructions: (days, company, page) => {
    const period = plural(days, {
      one: `${days.text} jour`,
      many: `${days.text} de jours`,
      other: `${days.text} jours`,
    });
    return Array.join(
      [
        "## Droit de rétractation",
        `Vous avez le droit de vous rétracter du présent contrat sans donner de motif dans un délai de ${period}.`,
        `Le délai de rétractation expire ${period} après le jour de la conclusion du contrat.`,
        `Pour exercer le droit de rétractation, vous devez nous notifier votre décision de rétractation du présent contrat au moyen d’une déclaration dénuée d’ambiguïté (par exemple, lettre envoyée par la poste ou courrier électronique). Vous pouvez utiliser le modèle de formulaire de rétractation mais ce n’est pas obligatoire.\n${company}`,
        `Vous pouvez également exercer votre droit de rétractation en ligne sur <${page}>. Si vous utilisez cette fonctionnalité en ligne, nous vous enverrons, sans retard excessif, un accusé de réception de la rétractation sur un support durable (par exemple, par courriel), y compris son contenu ainsi que la date et l’heure de sa soumission.`,
        "Pour que le délai de rétractation soit respecté, il suffit que vous transmettiez votre communication relative à l’exercice du droit de rétractation avant l’expiration du délai de rétractation.",
        "## Effets de la rétractation",
        "En cas de rétractation de votre part du présent contrat, nous vous rembourserons tous les paiements reçus de vous, y compris les frais de livraison (à l’exception des frais supplémentaires découlant du fait que vous avez choisi, le cas échéant, un mode de livraison autre que le mode moins coûteux de livraison standard proposé par nous) sans retard excessif et, en tout état de cause, au plus tard quatorze jours à compter du jour où nous sommes informés de votre décision de rétractation du présent contrat. Nous procéderons au remboursement en utilisant le même moyen de paiement que celui que vous aurez utilisé pour la transaction initiale, sauf si vous convenez expressément d’un moyen différent ; en tout état de cause, ce remboursement n’occasionnera pas de frais pour vous.",
        "Si vous avez demandé de commencer la prestation de services pendant le délai de rétractation, vous devrez nous payer un montant proportionnel à ce qui vous a été fourni jusqu’au moment où vous nous avez informé de votre rétractation du présent contrat, par rapport à l’ensemble des prestations prévues par le contrat.",
        "Vous perdez le droit de rétractation dès que nous avons pleinement exécuté un service, si vous avez demandé qu’il commence pendant le délai de rétractation et l’avez reconnu.",
        "## Modèle de formulaire de rétractation",
        "(Veuillez compléter et renvoyer le présent formulaire uniquement si vous souhaitez vous rétracter du contrat)",
        `– À l’attention de : ${company}\n– Je/Nous (\\*) vous notifie/notifions (\\*) par la présente ma/notre (\\*) rétractation du contrat pour la prestation de service ci-dessous :\n– Commandé le :\n– Nom du (des) consommateur(s) :\n– Adresse du (des) consommateur(s) :\n– Signature du (des) consommateur(s) (uniquement en cas de notification du présent formulaire sur papier) :\n– Date :`,
        "(\\*) Rayez la mention inutile.",
      ],
      "\n\n",
    );
  },
  request:
    "Je demande que l’exécution commence avant la fin du délai de rétractation. Si je me rétracte, je paie ce qui a été fourni jusque-là. Je reconnais perdre mon droit de rétractation une fois le contrat pleinement exécuté.",
  confirmed: (request) => `Vous avez déclaré avec cette commande : « ${request} »`,
  waits:
    "L’exécution commence après le délai de rétractation, car vous n’avez pas demandé un début plus tôt. Vous pouvez le demander sur la page de la commande.",
  unreserved: (names) => `Ni enregistré ni réservé d’ici là : ${names}`,
  setup:
    "Les frais d’installation correspondent à l’installation, exécutée intégralement au début. Ils ne sont pas remboursés après une rétractation.",
  subject: "Rétractation de",
  refund: "Remboursement",
  provider: "Sur le moyen de paiement d’origine",
  credit: "En crédit",
  toBank: "Remboursement sur un compte bancaire",
  toBankLater: "Un virement n’indique aucun compte à rembourser. Il est demandé après la rétractation.",
  ends: "Les services prennent fin immédiatement",
};
