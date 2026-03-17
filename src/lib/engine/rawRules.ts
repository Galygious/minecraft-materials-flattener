import type { RawTagBucketRule, VersionData } from "../types";

export const TAG_KEY_PREFIX = "tag:";
export const GROUP_KEY_PREFIX = "group:";

function titleCase(input: string) {
  return input
    .replace(/^minecraft:/, "")
    .replace(/^synthetic:/, "")
    .replace(/^group:/, "")
    .replace(/[_/:-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function toTagKey(tagId: string) {
  return `${TAG_KEY_PREFIX}${tagId}`;
}

export function isTagKey(key: string) {
  return key.startsWith(TAG_KEY_PREFIX);
}

export function isGroupKey(key: string) {
  return key.startsWith(GROUP_KEY_PREFIX);
}

export function getTagIdFromKey(key: string) {
  return key.replace(TAG_KEY_PREFIX, "");
}

function rawBucketForItem(itemId: string, data: VersionData): RawTagBucketRule | undefined {
  return data.rawRules.rawTagBuckets.find((bucket) =>
    (data.tags[bucket.tagId] ?? []).includes(itemId),
  );
}

function rawBucketForGroup(groupKey: string, data: VersionData): RawTagBucketRule | undefined {
  return data.rawRules.rawTagBuckets.find((bucket) => bucket.groupKey === groupKey);
}

function tagDisplay(tagId: string, data: VersionData) {
  return (
    data.rawRules.tagDisplayOverrides[tagId] ??
    data.rawRules.rawTagBuckets.find((bucket) => bucket.tagId === tagId)
  );
}

export function getDisplayNameForKey(key: string, data: VersionData) {
  if (isTagKey(key)) {
    const tagId = getTagIdFromKey(key);
    return tagDisplay(tagId, data)?.displayName ?? titleCase(tagId);
  }

  if (isGroupKey(key)) {
    return rawBucketForGroup(key, data)?.displayName ?? titleCase(key);
  }

  return data.items[key]?.displayName ?? data.names[key] ?? titleCase(key);
}

export function getRepresentativeItemForKey(key: string, data: VersionData) {
  if (isTagKey(key)) {
    const tagId = getTagIdFromKey(key);
    return tagDisplay(tagId, data)?.representativeItem;
  }

  if (isGroupKey(key)) {
    return rawBucketForGroup(key, data)?.representativeItem;
  }

  return key;
}

export function getStackSizeForKey(key: string, data: VersionData) {
  const representative = getRepresentativeItemForKey(key, data);
  return representative ? data.stackSizes[representative] ?? 64 : 64;
}

export function getKeyKind(key: string): "item" | "tag" | "group" {
  if (isTagKey(key)) {
    return "tag";
  }
  if (isGroupKey(key)) {
    return "group";
  }
  return "item";
}

export function getRawBucketKeyForItem(itemId: string, data: VersionData) {
  return rawBucketForItem(itemId, data)?.groupKey;
}

export function isExplicitlyRaw(itemId: string, data: VersionData) {
  return data.rawRules.rawOverrides.includes(itemId);
}

export function isExplicitlyNonRaw(itemId: string, data: VersionData) {
  return data.rawRules.nonRawOverrides.includes(itemId);
}

export function isRawItem(itemId: string, data: VersionData) {
  if (isExplicitlyRaw(itemId, data)) {
    return true;
  }
  if (isExplicitlyNonRaw(itemId, data)) {
    return false;
  }
  return (data.recipesByOutput[itemId] ?? []).length === 0;
}

export function isRawTagBucket(tagId: string, data: VersionData) {
  return data.rawRules.rawTagBuckets.some((bucket) => bucket.tagId === tagId);
}
