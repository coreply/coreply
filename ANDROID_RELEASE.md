# Release Coreply for Android

After merging into the default branch, open Actions → Android release → Run workflow. Select the reviewed v3 branch. Each run builds one variant of app.coreply.coreplyapp.

| Destination | Billing | Result |
| --- | --- | --- |
| apk-artifact | web | Signed APK for sideload testing |
| bundle-artifact | rc | Signed AAB for manual Play upload |
| github-release | web | Public GitHub release and new vVERSION tag with APK |
| play-internal | rc | Completed release for internal Play testers |

Use the **signed** artifact. The intermediate unsigned artifact expires after one day. Artifacts in this public repository can be downloaded by signed-in users. Never include private configuration in the app.

## Set up GitHub

1. Under Settings → Secrets and variables → Actions → Secrets, create two repository secrets for EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (OAuth web client ID) and EXPO_PUBLIC_REVENUECAT_API_KEY (public Android SDK key beginning with goog_). Expo embeds these public values in the app. Never use an OAuth client secret or a RevenueCat private key here. Both cloud URLs default to https://cloud.coreply.app in the workflow. Register Android OAuth clients for the package and actual distribution certificate SHA-1 fingerprints, including the Play app signing certificate.
2. In Settings → Environments, create android-apk and android-play. Limit deployments to the protected v3 branch and require a reviewer where available. Put the four secrets below in each environment separately. Only configure the destinations you use.
3. For automated Play uploads create play-publish with the same restrictions. Store only PLAY_SERVICE_ACCOUNT_JSON there. Protect workflow edits with code review.

## Signing keys

**Existing installs** need the original distribution key for APK updates. Check the previous release with `apksigner verify --print-certs old.apk`. For Play use the registered **upload** key. Compare fingerprints in Play Console → App integrity → App signing. If lost, request an upload key reset. Generating a replacement locally does not register it.

Play signs delivered APKs with the app signing key. Different Play and GitHub signing certificates prevent in-place updates between channels. If cross-channel updates matter, plan the app signing key before initial Play enrollment and keep version codes coordinated. Keep Google's app signing private key out of CI when Google manages it.

**New keys only** — run locally outside the repository with a JDK installed. Choose strong passwords at the prompts. Repeat with a different filename and alias for a new independent APK key if needed.

```bash
umask 077
keytool -genkeypair -keystore upload.jks -storetype JKS -alias upload \
  -keyalg RSA -keysize 3072 -validity 10000
keytool -list -v -keystore upload.jks -alias upload
keytool -exportcert -rfc -keystore upload.jks -alias upload -file upload.pem
```

The PEM is the public certificate for registration when requested. Back up the JKS and passwords securely offline. Never commit the JKS, base64, passwords or JSON. Base64 is reversible.

| Environment secret | Value |
| --- | --- |
| KEYSTORE_BASE64 | Single-line base64 of the binary keystore |
| STORE_PASSWORD | Keystore password |
| KEY_ALIAS | Private key alias, e.g. upload |
| KEY_PASSWORD | Private key password, repeat the store password if identical |

With authenticated GitHub CLI, run locally to avoid printing the key. Repeat for android-apk using its own file and credentials.

```bash
base64 < upload.jks | tr -d '\r\n' | gh secret set KEYSTORE_BASE64 --repo coreply/coreply --env android-play
for name in STORE_PASSWORD KEY_ALIAS KEY_PASSWORD; do
  gh secret set "$name" --repo coreply/coreply --env android-play
done
```

## Play Console and release checklist

1. For a new listing, create the app, configure Play App Signing, run bundle-artifact and manually upload the signed AAB to internal testing first. Complete required declarations, configure testers and finish the first rollout. For an existing listing verify the package and upload certificate.
2. In Google Cloud enable Google Play Android Developer API and create a dedicated service account. In Play Console → Users and permissions invite its email with app-specific read access and permission to release to testing tracks. No production release permission is needed. Create a JSON key if allowed by your organization. Store the full raw JSON via `gh secret set PLAY_SERVICE_ACCOUNT_JSON --repo coreply/coreply --env play-publish < account.json`. Keep it private and rotate regularly.
3. Leave reuse_run_id blank for a new release. CI compares versionName in coreply-app/android/app/build.gradle with the highest numeric vX.Y.Z Git tag. It uses a higher source version as written, otherwise increments the tag’s patch. For example, after v3.1.9, source 3.1.0 produces 3.1.10 and source 3.2.0 produces 3.2.0. Without stable tags it uses the source version. Prerelease tags are ignored. Only GitHub releases create tags here. Play-only and artifact runs can share a version name until the next tag.

   CI adds the workflow run number to the Gradle versionCode independently. Keep the base code stable and verify it covers previous Play uploads. Failed runs may leave gaps in codes. Changes stay in the runner checkout. A full rerun reevaluates current tags. Use reuse_run_id to recover both values from a successful signing job on the same commit while its job history is available.
4. Test apk-artifact on a device, including upgrades, sign-in and billing. For the same version, enter the original successful run’s numeric URL ID (from /actions/runs/123456) in reuse_run_id on the same commit. Always use the original run ID, even for a third destination. Check the run summary for the version. Use github-release when ready. Use a fresh number if Play already received that code. For Play run play-internal, test through the opt-in link, then promote the tested release in Play Console when ready for production. Check current target API and policy requirements before rollout.

## References

[Android signing](https://developer.android.com/studio/publish/app-signing) · [Play API access](https://developers.google.com/android-publisher/getting_started) · [Upload action and first upload](https://github.com/r0adkll/upload-google-play) · [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
