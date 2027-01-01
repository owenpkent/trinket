# The Android app

Trinket for Android is the site itself, carried inside the package and shown in
a web view. It lives in `android/`, and it is one small class:
`android/app/src/main/java/studio/ok/trinket/MainActivity.java`.

## What it is

- **The site, offline.** `npm run build` writes the site to `dist/`. The Gradle
  build copies that into the app's assets, and the web view is served from
  there under an address that never leaves the phone.
- **No permissions.** The manifest asks for none, not even the network. A saved
  picture goes through the media store, which needs no permission from
  Android 10 on.
- **What the app adds to the site.** Back goes from a toy to the shelf, and
  from the shelf out of the app. A link to somewhere else opens in the browser.
  **Save picture** writes the PNG to `Pictures/Trinket`, under the name the
  site would have given the download. Turning the phone over does not start
  the toy again, and a toy stops while the app is out of sight.
- **Android 10 and later** (`minSdk` 29), built for Android 16 (`targetSdk` 36),
  which Google Play requires of a new app.
- **One version.** The app takes its version from `package.json`.
- **The same name as the desktop window:** `studio.ok.trinket`. Once an app is
  uploaded to Google Play under a name, that name is permanent.

The toys are still made for a mouse. A finger is the left button and nothing
else: what a toy does with the right button, the wheel or a cursor that is only
passing over has no finger equivalent yet.

## Building it

It needs a JDK (17 or later) and the Android SDK with platform 36, found
through `JAVA_HOME` and `ANDROID_HOME`, or an `android/local.properties` that
names `sdk.dir`.

```sh
npm run build                 # the site, into dist/
cd android
./gradlew assembleDebug       # app/build/outputs/apk/debug/app-debug.apk
./gradlew lintDebug           # fails on any error
./gradlew bundleRelease       # app/build/outputs/bundle/release/app-release.aab
```

The build stops with a plain message if there is no `dist/` to copy.

The launcher icon's foreground and the icon for the store listing are made from
`assets/icon.svg` by `npm run android:icon`. Commit what it writes.

## Signing a release

Google Play takes a signed bundle. The upload key is kept out of the
repository: `.gitignore` refuses `*.jks` and `*.keystore`. The build reads it
from the environment, and without it leaves the bundle unsigned.

| Variable                    | What it is                |
| --------------------------- | ------------------------- |
| `TRINKET_KEYSTORE`          | The path to the key store |
| `TRINKET_KEYSTORE_PASSWORD` | Its password              |
| `TRINKET_KEY_ALIAS`         | The name of the key in it |
| `TRINKET_KEY_PASSWORD`      | The key's own password    |

Google Play refuses a version number it has seen before. The number is made
from the version in `package.json`; to send the same version again, add
`-Pupload=1` (then 2, and so on) to the Gradle command.

## What has been checked, and what has not

Checked: the debug app and the release bundle build, lint passes with no
errors, the package contains the built site, and it declares no permissions.

Not checked yet, because it needs a phone or an emulator: that the app opens
and the toys run, above all that the web view will serve the pages with no
network permission; Back; **Save picture**; a link out; turning the phone over.
To check by hand: install `app-debug.apk`, open a toy, press **Save picture**
and look for it in the gallery, press Back twice, and turn the phone over with
a toy running.
