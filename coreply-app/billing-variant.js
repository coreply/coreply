const fs = require("node:fs");
const path = require("node:path");

module.exports = function billingVariant() {
  const file = path.join(__dirname, "android/build/generated/coreply-billing-variant.txt");
  if (!fs.existsSync(file)) {
    return "web";
  }
  const variant = fs.readFileSync(file, "utf8").trim();
  if (variant !== "web" && variant !== "rc") {
    throw new Error('billingVariant must be "web" or "rc"');
  }
  return variant;
};
