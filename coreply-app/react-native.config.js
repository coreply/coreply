const billingVariant = require("./billing-variant");

module.exports = {
  dependencies:
    billingVariant() === "web"
      ? {
          "react-native-purchases": { platforms: { android: null } },
          "react-native-purchases-ui": {
            platforms: { android: null },
          },
        }
      : {},
};
