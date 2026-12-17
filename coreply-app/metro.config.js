const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");
const path = require("path");
const billingVariant = require("./billing-variant");

const config = getDefaultConfig(__dirname);
const previousResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = previousResolveRequest || context.resolveRequest;
  if (moduleName === "#manage-subscription") {
    const variant = platform === "android" ? billingVariant() : "web";
    return resolve(
      context,
      path.resolve(__dirname, `src/billing/manageSubscription.${variant}.ts`),
      platform,
    );
  }
  return resolve(context, moduleName, platform);
};

module.exports = withUniwindConfig(config, {
  // relative path to your global.css file (from previous step)
  cssEntryFile: "./global.css",
  // (optional) path where we gonna auto-generate typings
  // defaults to project's root
  dtsFile: "./src/uniwind-types.d.ts",
});
