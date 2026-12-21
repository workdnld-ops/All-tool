const storePrefixes = Object.freeze({ neihu: "1\uFE0F\u20E3", ruiguang: "2\uFE0F\u20E3" });

export function cleaningStoreHeading(storeId, storeName) {
  return (Object.hasOwn(storePrefixes, storeId) ? storePrefixes[storeId] : "") + storeName;
}
