(function initRosterSort(root) {
  const RARITY_ORDER = Object.freeze({ UR: 4, SSR: 3, SR: 2, R: 1 });

  function rarityRank(rarity) {
    return RARITY_ORDER[String(rarity || "").toUpperCase()] || 0;
  }

  function compareGenerals(a, b, { byProgress = false } = {}) {
    const rarityDiff = rarityRank(b?.rarity) - rarityRank(a?.rarity);
    if (rarityDiff !== 0) return rarityDiff;
    if (!byProgress) return 0;
    const starDiff = (Number(b?.star) || 0) - (Number(a?.star) || 0);
    if (starDiff !== 0) return starDiff;
    const levelDiff = (Number(b?.level) || 0) - (Number(a?.level) || 0);
    if (levelDiff !== 0) return levelDiff;
    const powerDiff = (Number(b?.power) || 0) - (Number(a?.power) || 0);
    if (powerDiff !== 0) return powerDiff;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  }

  function sortByRarity(list, options = {}) {
    if (!Array.isArray(list)) return [];
    return [...list].sort((a, b) => compareGenerals(a, b, options));
  }

  function canStarUp(general) {
    const cost = Number(general?.nextStarCost);
    const shards = Number(general?.shards) || 0;
    return Number.isFinite(cost) && cost > 0 && shards >= cost;
  }

  const api = { RARITY_ORDER, rarityRank, compareGenerals, sortByRarity, canStarUp };
  root.MbtRosterSort = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
