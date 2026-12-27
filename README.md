# Vampire : Day Turn Day

**URL du manifeste (Foundry VTT)** :
```text
https://github.com/El1xio/vampire-day-turn-day/releases/latest/download/module.json
```

Extension pour **Calendaria** (Foundry VTT v14) : la date du calendrier change à midi au lieu de minuit. Une nuit de jeu Vampire, du crépuscule à l'aube, reste ainsi sur la même date.

L'heure affichée ne change pas : seule la bascule de la date (jour, mois, année) est décalée.

## Paramètres

| Paramètre | Portée | Défaut |
| :--- | :--- | :--- |
| Activer le changement de jour à midi | Monde | Oui |
| Heure de changement de journée (0 à 23) | Monde | 12 |
| Afficher l'indicateur dans le HUD Calendaria | Client | Oui |

L'indicateur du HUD montre l'heure de bascule. Le MJ peut cliquer dessus pour activer ou désactiver le décalage.

## API

```js
const api = game.modules.get("vampire-day-turn-day").api;
api.isEnabled();
api.getTurnHour();
await api.setEnabled(true);
await api.setTurnHour(12);
await api.toggle();
```

## Compatibilité

- **Foundry VTT** : v14
- **Module requis** : Calendaria
- **Langues** : français, anglais
