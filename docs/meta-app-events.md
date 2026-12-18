# Meta App Events for Android

The default web billing build ignores Meta settings. RevenueCat builds also omit Meta unless both environment variables are supplied. This keeps forks independent of Coreply's ad account. No React Native Facebook package or JS event bridge is needed.

## Before enabling

* Review distribution rights. Coreply uses AGPLv3 and [Meta's SDK license](https://github.com/facebook/facebook-android-sdk/blob/main/LICENSE.txt) restricts use to Facebook services. The configured build packages the notice, but that alone does not resolve potential incompatibility. Confirm an appropriate exception or other permission before distributing a combined binary.
* Configured builds, including debug, initialize via FacebookInitProvider at startup. Automatic app events and advertiser ID collection are enabled. Optional metadata and product improvement logging are disabled. Review SDK data collection, Play Data safety, advertising ID declarations and privacy disclosures. Keep the integration off where prior consent is required until a runtime consent flow is implemented. Leave codeless tracking and automatic advanced matching off in Meta. Coreply supplies no chat text or user IDs to the SDK.
* Register Android package `app.coreply.coreplyapp` and launcher `app.coreply.coreplyapp.RnActivity` in Meta, add signing key hashes including Play App Signing, and connect the app to the ad account. Enable automatic app events and in-app purchase logging in Events Manager.

## Build and verify

Supply the numeric `META_APP_ID` and `META_CLIENT_TOKEN` via the build environment alongside the existing RevenueCat settings. Both values are recoverable from the APK. Never use an app secret or access token. Use a separate test app for development. Partial configuration fails the rc build.

From coreply-app/android with the normal Android build prerequisites installed, run both checks with the variables set.

```sh
./gradlew -PbillingVariant=web :app:dependencyInsight --configuration releaseRuntimeClasspath --dependency facebook-core
./gradlew -PbillingVariant=rc :app:dependencyInsight --configuration releaseRuntimeClasspath --dependency facebook-core
```

Only rc should resolve facebook-core. Inspect each merged release manifest for the same isolation of FacebookInitProvider and com.facebook.sdk metadata. Repeat rc without either variable and expect neither. Check the minified release through a Play internal test track.

1. Use a fresh install and first open. Check activation in Events Manager Test Events and install reporting in Meta's app diagnostics. Reopening should not generate a second install.
2. Complete a paid Google Play test subscription through the RevenueCat paywall. Check for one paid event with correct amount and currency. Depending on Meta settings this can be Subscribe or Purchase. Verify cancellation, trial, restore and reopening do not generate new paid conversions.
3. Use the verified paid event for purchase optimization. Keep RevenueCat's Meta forwarding disabled for overlapping events. The SDK observes Play Billing directly. No manual purchase events are sent from paywall callbacks. Server-side renewals and later trial conversions are outside this integration.

See [Meta Android App Events](https://developers.facebook.com/docs/app-events/getting-started-app-events-android/) and the [pinned SDK sources](https://repo.maven.apache.org/maven2/com/facebook/android/facebook-core/19.0.1/facebook-core-19.0.1-sources.jar), especially FacebookSdk, InAppPurchaseManager and AutomaticAnalyticsLogger.
