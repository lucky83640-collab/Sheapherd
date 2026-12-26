/** Widget « Ma zone » : écran d'accueil et écran verrouillé (iOS 17 et plus). */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "widget",
  name: "SheapherdWidget",
  displayName: "Sheapherd",
  bundleIdentifier: ".widget",
  deploymentTarget: "17.0",
  frameworks: ["SwiftUI", "WidgetKit", "CoreLocation"],
  images: { logo: "../../assets/widget-logo.png" },
  entitlements: {
    "com.apple.security.application-groups": config.ios.entitlements["com.apple.security.application-groups"],
  },
});
