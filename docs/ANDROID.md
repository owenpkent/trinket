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
  from the shelf out of the app. A link to somewhere else opens in the browser,
  and a mail address in the mail app.
- **The privacy page is inside the app.** Google Play asks for the policy to be
  reachable from the app as well as from the store listing. **Privacy**, in the
  shelf's header on a phone, opens `privacy.html` from the package. Back
  returns to the shelf.
  **Save picture** writes the PNG to `Pictures/Trinket`, under the name the
  site would have given the download. Turning the phone over does not start
  the toy again, and a toy stops while the app is out of sight.
- **No Record yet.** The site's Record button is left out of the app
  (`videoKind` in `src/shell/video.ts` looks for the app and says no). The app
  takes a download only as a PNG small enough to pass over in one piece, and a
  video is neither: it needs a way across in parts, and a place in
  `Movies/Trinket`.
- **No listening.** The app has no microphone permission, so `listen()` asks
  for nothing there and reports `unavailable` (`src/sdk/listen.ts` looks for
  the app). Jellyfish's Listen button says so.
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

The launcher icon's foreground, the icon for the store listing and the
listing's feature graphic are made by `npm run android:icon`. Commit what it
writes. The words and pictures for the listing are in `android/store/`.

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

Checked on the Android emulator (a Pixel-sized phone on Android 16, 31
December 2026), with the debug build:

- The app opens to the shelf with no network permission, and toys run
  (Lava Lamp, Falling Sand, Liquid, Tessellation).
- **Save picture** shows "Saved to Pictures/Trinket", and the PNG is there:
  1081 x 1367, 1.2 MB, a valid image.
- Back goes from a toy to the shelf, and from the shelf out of the app.
- Turning the phone over and back keeps the same window and the same sand in
  Falling Sand. So does leaving for the home screen and coming back.
- The package declares no permissions, and Android lint finds no errors.

Not checked:

- A real phone, and any Android before 16. Back on Android 10 to 12 goes
  through older code than the emulator ran.
- **Privacy** in the app by this project's own hand. `npm run phone` checks it
  in a browser at a phone's size: two visits and back, then one Back leaves.
  A reviewer ran the page, Back and the mail address in the app on an
  Android 16 emulator, before **Back to Trinket** was changed to go back a
  step where the shelf is the page behind it.
- That a toy's sound stops when the app is out of sight.
- A signed release bundle on a phone: it builds and its signature verifies,
  and it has not been installed anywhere.

To check on a phone: install `app-debug.apk`, open a toy, press **Save
picture** and look for it in the gallery, press Back twice, and turn the phone
over with a toy running. Then press **Privacy** on the shelf, read to the end,
and press Back.
