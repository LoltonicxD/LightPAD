# LightPAD

Surface de contrôle tactile pour **grandMA3 onPC** : une tablette sur le même Wi-Fi que le PC devient un pupitre avec des faders d'executors, des touches d'executors et un clavier de ligne de commande.

LightPAD est un projet indépendant, il n'est ni affilié ni approuvé par MA Lighting.

```
 Tablette (navigateur / app plein écran)
        │  WebSocket (Wi-Fi)
        ▼
 Pont LightPAD sur le PC (Node.js)
        │  OSC en UDP (port 8000)
        ▼
 grandMA3 onPC
```

- **Pont PC** (`bridge/`) : petit serveur Node.js qui sert l'interface à la tablette et traduit chaque geste en message OSC pour grandMA3. Il renvoie aussi le retour OSC de grandMA3 aux tablettes.
- **Interface tablette** (`web/`) : application web plein écran, installable sur l'écran d'accueil (iPad, Android). Rien à installer depuis un store.

## Ce qu'il y a sur la surface

- 10 faders d'executors (201 à 210) multi-touch, chacun avec 3 touches : `Go+`, `Pause` et `Key` (la touche de l'executor, qui fait ce qui est assigné dans grandMA3).
- 2 rangées de 10 touches d'executors (301 à 310 et 401 à 410).
- Changement de page (◀ ▶).
- Clavier de commande : `Store`, `Update`, `Delete`, `Copy`, `Move`, `Edit`, `Assign`, `Label`, `Goto`, `Off`, `Fixture`, `Group`, `Preset`, `Sequence`, `Cue`, `Exec`, `Page`, `At`, `Thru`, `Full`, pavé numérique, `Please`. La commande se construit à l'écran puis part avec `Please`.
- Touches immédiates : `Go+`, `Go-`, `Pause`, `Oops`, `ClearAll`, `Highlight`, `Blind`.
- Champ texte pour taper n'importe quelle commande grandMA3.
- Plusieurs tablettes peuvent se connecter en même temps, et les faders restent synchronisés entre elles.

Tout est réglable dans `config.json` (nombre de faders, numéros d'executors, commandes des touches).

## Installation

### 1. Sur le PC

1. Installer [Node.js](https://nodejs.org) 20 ou plus récent (version LTS).
2. Télécharger ce dépôt, puis dans un terminal ouvert dans le dossier :
   ```
   npm install
   npm start
   ```
3. Le terminal affiche l'adresse à ouvrir sur la tablette, par exemple `http://192.168.1.20:8080`.
4. Sous Windows, accepter la demande du pare-feu pour les **réseaux privés**.

### 2. Dans grandMA3 onPC

`Menu` → `In & Out` → onglet `OSC` :

1. Activer **Enable Input**.
2. Ajouter une ligne pour **recevoir** :
   - Destination IP : `127.0.0.1` (le pont tourne sur le même PC)
   - Port : `8000`, protocole UDP
   - **Receive** : `Yes`
   - **Receive Command** : `Yes` (indispensable pour le clavier de commande)
   - **Fader Range** : `100` (LightPAD envoie des valeurs de 0 à 100)
   - Prefix : vide (sinon mettre le même dans `config.json`)
3. Optionnel, pour le retour vers la tablette : activer **Enable Output** et ajouter une **deuxième** ligne avec Destination IP `127.0.0.1`, Port `8001`, **Send** : `Yes`. Les messages reçus s'affichent dans le journal sous le clavier.

Référence : [Remote Inputs OSC dans le manuel grandMA3](https://help.malighting.com/grandMA3/2.3/HTML/remote_inputs_osc.html).

### 3. Sur la tablette

1. Se connecter au même Wi-Fi que le PC.
2. Ouvrir l'adresse affichée par le pont dans Safari ou Chrome.
3. Pour l'avoir comme une appli : menu Partager → **Sur l'écran d'accueil** (iPad) ou menu ⋮ → **Installer l'application** (Android). Elle s'ouvre alors en plein écran, en paysage.

### Appli Android (APK)

Au lieu du navigateur, la tablette Android peut utiliser l'appli LightPAD :

1. Sur la tablette, ouvrir [la dernière version](https://github.com/LoltonicxD/LightPAD/releases/latest/download/LightPAD.apk) et télécharger `LightPAD.apk`.
2. L'ouvrir et autoriser l'installation d'applis depuis le navigateur quand Android le demande.
3. Au lancement, entrer l'adresse IP du PC (affichée par `npm start`) et le port, puis **Se connecter**. L'adresse est retenue pour la prochaine fois. La touche Retour ramène à cet écran.

L'appli reste en plein écran, en paysage, et empêche la tablette de se mettre en veille. Le pont doit toujours tourner sur le PC. Le code est dans `android/`, et chaque modification de ce dossier construit un nouvel APK sur GitHub (onglet Releases).

## Réglages (`config.json`)

Copier `config.default.json` en `config.json` et ne garder que ce qu'on veut changer :

```json
{
  "httpPort": 8080,
  "pin": "1234",
  "ma": { "host": "127.0.0.1", "port": 8000, "prefix": "", "faderRange": 100 },
  "feedback": { "enabled": true, "port": 8001 },
  "ui": {
    "faders": { "first": 201, "count": 15 },
    "faderButtons": [
      { "label": "Go+", "cmd": "Go+ Page {page}.{exec}" },
      { "label": "Go-", "cmd": "Go- Page {page}.{exec}" },
      { "label": "Key", "key": true }
    ]
  }
}
```

- `pin` : si rempli, la tablette doit ouvrir `http://IP:8080/?pin=1234`. Utile sur un réseau partagé.
- `ma.host` : l'IP du PC qui fait tourner grandMA3, si le pont tourne sur une autre machine.
- `faderButtons` : `cmd` envoie une commande grandMA3 (`{page}` et `{exec}` sont remplacés), `key: true` presse la touche de l'executor.

Options en ligne de commande : `npm start -- --ma-host 192.168.1.50 --ma-port 8000 --http-port 8080 --pin 1234`.

## Messages OSC envoyés

| Geste sur la tablette | Message OSC |
| --- | --- |
| Fader 201, page 1, à 75 % | `/Page1/Fader201 ,f 75` |
| Appui / relâche touche 301 | `/Page1/Key301 ,i 1` puis `,i 0` |
| `Please` sur la ligne de commande | `/cmd ,s "Fixture 1 At 50"` |

## Développement

```
npm test   # nécessite Node.js 22+ pour les tests
```

## Limites connues

- Le retour OSC de grandMA3 s'affiche dans le journal, mais il ne déplace pas encore les faders de la tablette quand on bouge un fader dans grandMA3.
- Le nom des executors n'est pas encore affiché sur la tablette.
- Pas encore d'encodeurs (molettes) : le pont sait déjà les envoyer (`/PageX/EncoderN`), il manque l'interface.
