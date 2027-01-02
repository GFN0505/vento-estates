# Runbook

## Local setup

See the main [README](../README.md#run-it-locally). `docker-compose.yml` holds throwaway passwords that are safe only on your own computer.

## Resident app

It runs on an Android emulator, as a development build and as a release build. It hasn't run on a real phone or an iPhone. Its [screens](SCREENS.md) are Sign in, Choose home, Home, My home and Add household member.

- **Versions:** Expo decides them. Use the list for the installed SDK in `expo/bundledNativeModules.json`, never the newest from npm. Name every native library in the app's `package.json`, even one that only another library needs. Otherwise pnpm installs its newest version, and the Android build fails.
- **React** must be exactly the version React Native was built with, so it can differ from the web sites.
- **App ID:** `com.ventoliving.resident`, for Android and iPhone. It can change until the first store release, and never after it.
- **API address:** `EXPO_PUBLIC_API_URL`, with nothing after the host. It is built into the app. A release build refuses anything but `https`, and anything after the host such as a path or a slash. So does the app itself when it opens.
- **Permissions:** Android gives the app the internet and lets it see whether there is a connection. `app.config.ts` blocks the rest that libraries ask for. A development build also keeps two that only React Native's tools use: drawing over other apps, and the local network. After adding a library, look at the release build: `aapt2 dump permissions <apk>`.
- **Backups** are off, because the session token is on the phone.
- **Links** that start with `ventoliving://` open the app and nothing more: see `src/app/+native-intent.ts`. Any app or web page can send one, so a link must never skip sign-in.
- **Settings changed while the app is open,** such as text size, must not restart the screen, or what was typed is lost. `app.config.ts` lists them.
- Expo makes the `android` and `ios` folders. They are never committed.
- Don't use `expo start --android` or `expo run:android`. They can start large downloads without asking.

### Android tools, once

About 1.4 GB to download and 3.3 GB on disk, then about 11 GB more for the phone, libraries and first builds. Accepting Google's licence is the owner's decision. These steps are for a Mac with Apple silicon and the Android command-line tools.

1. Download Azul Zulu JDK 17 (`macosx_aarch64.tar.gz`) from azul.com and check its SHA-256. Unpack it so that `~/.vento-living-android/jdk-17/Contents/Home/bin/java` exists. Nothing else on the computer uses this folder.
2. Install the Android tools:

   ```sh
   export JAVA_HOME=~/.vento-living-android/jdk-17/Contents/Home
   sdk=~/Library/Android/sdk/cmdline-tools/latest/bin
   $sdk/sdkmanager "platforms;android-37.0" "build-tools;37.0.0" "ndk;27.1.12297006" "cmake;3.30.5"
   ```

3. Make the virtual phone. It is 360 by 640 points. In `~/.android/avd/vento_living_resident.avd/config.ini`, set `hw.ramSize=2048` and `disk.dataPartition.size=4G`.

   ```sh
   $sdk/avdmanager create avd -n vento_living_resident -d small_phone \
     -k "system-images;android-35;google_apis_playstore;arm64-v8a"
   ```

Some libraries ask for other build tools and CMake. `one-toolset.gradle` makes them all use these.

### Run it

1. Start the phone, always on port 5580 so that commands can't reach another one:

   ```sh
   ~/Library/Android/sdk/emulator/emulator -avd vento_living_resident -port 5580 -no-snapshot
   ```

2. In `apps/resident`, run `./build-android.sh debug`. Build again only after a change to a native library or `app.config.ts`.
3. Install it, and tell it where Metro is. Do this again after each install:

   ```sh
   adb() { ~/Library/Android/sdk/platform-tools/adb -s emulator-5580 "$@"; }
   id=com.ventoliving.resident
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   adb reverse tcp:8091 tcp:8091
   echo '<map><string name="debug_http_host">localhost:8091</string></map>' |
     adb shell "run-as $id sh -c 'mkdir -p shared_prefs; cat > shared_prefs/${id}_preferences.xml'"
   ```

4. Run the API as in the main README. Codes appear in its terminal.
5. Run `EXPO_PUBLIC_API_URL=http://10.0.2.2:8787 pnpm start`, then open the app on the phone. Use your API's own port. Changes to screens appear when you save.

Metro accepts only requests addressed to `localhost`, so the app can't use `10.0.2.2` for it. Our API has no such rule: the phone reaches it at `http://10.0.2.2:<port>`. Only the development build may use `http`.

`EXPO_PUBLIC_API_URL=https://… ./build-android.sh release` makes a version that needs no Metro. It is signed with the debug key, so it is only for testing. Uninstall the app before changing between the two.

To stop, press Ctrl+C in Metro, run `adb emu kill` with the `adb` above, and stop Gradle with `./gradlew --stop` in `android`, using the `JAVA_HOME` and `GRADLE_USER_HOME` from `build-android.sh`.

## Database roles

| Role | Used by | Power |
|---|---|---|
| `vento_owner` | Migrations | Owns the tables |
| `vento_app` | The API | Reads and writes one estate at a time. Owns nothing |
| `vento_platform` | The staff server and `pnpm staff:invite` | Sets up estates and reads their account status. Can't read homes, people, roles or history |

None may be a superuser or bypass row-level security. Each server checks this when it starts and stops if it isn't true. Each also refuses to start in production if it is given another role's database address. So run migrations from their own environment.

## Before any real data (not done yet)

- Choose a Nigerian host, and create the three roles with strong passwords.
- Make `vento_owner` the owner of the database before migrating. Otherwise migration `0004` can't stop other roles making temporary tables, and PostgreSQL only warns about it.
- Serve the estate admin site and the API from one address: pass `/api` to the API without the prefix, and keep the `Origin` header.
- Choose the internal admin's address before inviting anyone. Passkeys are tied to its host name, so changing it makes every one useless. Set it as `STAFF_ORIGIN`.
- Serve the internal admin site and the staff server from that one address, in the same way as the estate admin.
- Send browser protection headers with both admin sites' own pages: a content security policy with `frame-ancestors 'none'`, and HSTS. The servers already send them with their answers, not with the pages.
- Connect an SMS provider. Until then the API refuses to start in production.
- Put the API behind a proxy with HTTPS, and set `TRUSTED_PROXY_COUNT` to match.
- Set up backups, and test a restore.
- Set up monitoring and a written plan for a data breach.

## Platform staff

- **First admin:** run `pnpm staff:invite --name "…"`. It prints a link that works once, for 24 hours. It refuses while any admin has a passkey.
- **Settings it needs in production:** `NODE_ENV=production`, `PLATFORM_DATABASE_URL`, `STAFF_ORIGIN` and `TRUSTED_PROXY_COUNT`. It stops if `DATABASE_URL` or `MIGRATION_DATABASE_URL` is set too. If `NODE_ENV` is wrong, the link may point to `localhost`.
- **Keep two admins.** If one loses their device, the other revokes the passkey and sends a new link.
- **Removing an admin, or replacing the passkey of a lost or stolen device:** the unused links they made stop working. Then check in Activity who they invited, whose links they renewed and whose roles they raised. Anyone who already used one of those links keeps access until you remove them or send a new link.
- **The only admin lost their device:** add `--lost-passkeys`. It cancels every admin's passkey and every unused link, then invites a new admin. It appears in Activity.
- **A lost phone or recycled number:** block it under Blocked numbers. Its sessions end at once.

## Applying migration `0005`

Stop the API, migrate, then start the new version. The old version can't save sessions after this migration. Codes already sent stop working, and people ask for a new one. Anyone signed in stays signed in.

## Applying migration `0006`

Migrate first, then start the new version. The old version keeps working after the migration, but the new one fails without it.

The migration briefly needs `estates`, `estate_roles`, `homes`, `occupancies`, `estate_people` and `audit_log` to itself. It gives up after five seconds if one is busy, with nothing changed. Run it again at a quieter time. Once it has them, requests wait until it ends, which takes longer as `audit_log` grows, because it checks every entry.

## Applying migration `0007`

It changes only how the rules about who can see what are written, so that requests are quick. Apply it before the version that came with it, which needs it. The older version works with it too. It gives up after five seconds like `0006`. Run it again at a quieter time.

## Applying migration `0008`

Stop the API, migrate, then start the new version. An old version left running after the migration doesn't say who is adding people. Their homes would be listed as added by someone unknown, and the contact or a manager would have to check each one. The new version fails without the migration.

The migration needs `occupancies`, `audit_log`, `estate_roles`, `company_estate_access` and `estate_people` while it fills in who added each person from the history. If the API is still running, its requests wait until it ends. On a laptop it took about 2 seconds for 27,600 links between people and homes, and 16 seconds for 120,000. It gives up after five seconds if it can't get a table, with nothing changed. Run it again when nothing else is using the database.

## Applying migration `0009`

Migrate first, then start the new version. The old version keeps working after the migration, but the new one fails without it.

The migration briefly needs `occupancies` to itself. It gives up after five seconds if the table is busy, with nothing changed. Run it again at a quieter time.

## If `AUTH_SECRET` leaks

Replace it and restart the API. Codes already sent stop working, and people ask for a new one. Sessions don't depend on it. End them separately if they may be at risk.
