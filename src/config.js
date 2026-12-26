// Central monetization config for TableHarvest
// Starts in clean Free Launch Mode for fast Chrome Web Store approval & 5-star reviews.
// Flip freeLaunchPromo to false and plug in your Lemon Squeezy URL when ready to monetize Pro features.

export const MONETIZATION = {
  freeLaunchPromo: true,
  proCheckoutUrl: "",
  licenseValidateApi: "https://api.lemonsqueezy.com/v1/licenses/validate",
  freeRowLimit: 100,
};
