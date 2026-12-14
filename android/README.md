# LightPAD pour Android

Appli Android minimale : un écran de connexion (`app/src/main/assets/connect.html`) puis une WebView plein écran qui affiche la surface servie par le pont LightPAD sur le PC.

## Construire

GitHub Actions construit l'APK à chaque push qui touche `android/` (workflow `.github/workflows/android.yml`) :

- sur `main` : une release `apk-v0.2.N` avec `LightPAD.apk`, marquée comme dernière version ;
- sur une autre branche : une pré-release `apk-dev`.

En local, avec le SDK Android installé : `./gradlew assembleRelease` dans ce dossier.

## Signature

Par défaut l'APK est signé avec `app/lightpad-debug.jks` (mot de passe `lightpad`), une clé de dev publique : chaque build s'installe par-dessus le précédent, mais n'importe qui peut signer avec. Pour une clé privée, ajouter ces secrets au dépôt (Settings, Secrets and variables, Actions) : `LIGHTPAD_KEYSTORE_BASE64` (le fichier .jks en base64), `LIGHTPAD_KEYSTORE_PASSWORD`, `LIGHTPAD_KEY_ALIAS`, `LIGHTPAD_KEY_PASSWORD`. Changer de clé oblige à désinstaller l'appli une fois.
