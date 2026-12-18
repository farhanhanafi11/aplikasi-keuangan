export function getUserStorageKey(key: string, userId: string): string {
  return `${key}_${userId}`;
}

export function migrateLegacyUserStorage(userId: string): void {
  const legacyKeys = [
    'budget_cycle_start_day',
    'mobile_grid_menus',
    'mobile_bottom_menus',
    'budget_income_source',
  ];

  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key?.startsWith('budget_rollover_action_')) continue;

    const userSuffix = `_${userId}`;
    if (!key.endsWith(userSuffix)) {
      legacyKeys.push(key);
      continue;
    }

    const onceSuffixedKey = key.slice(0, -userSuffix.length);
    let unsuffixedKey = onceSuffixedKey;
    while (unsuffixedKey.endsWith(userSuffix)) {
      unsuffixedKey = unsuffixedKey.slice(0, -userSuffix.length);
    }
    if (unsuffixedKey !== onceSuffixedKey) {
      const normalizedKey = `${unsuffixedKey}${userSuffix}`;
      const value = window.localStorage.getItem(key);
      if (value !== null && window.localStorage.getItem(normalizedKey) === null) {
        window.localStorage.setItem(normalizedKey, value);
      }
      window.localStorage.removeItem(key);
      index -= 1;
    }
  }

  for (const key of legacyKeys) {
    const userKey = getUserStorageKey(key, userId);
    const legacyValue = window.localStorage.getItem(key);
    if (legacyValue === null) continue;

    if (window.localStorage.getItem(userKey) === null) {
      window.localStorage.setItem(userKey, legacyValue);
    }
    window.localStorage.removeItem(key);
  }
}

export function getUserStorageItem(key: string, userId: string): string | null {
  return window.localStorage.getItem(getUserStorageKey(key, userId));
}

export function setUserStorageItem(key: string, userId: string, value: string): void {
  window.localStorage.setItem(getUserStorageKey(key, userId), value);
  window.localStorage.removeItem(key);
}

export function removeUserStorageItem(key: string, userId: string): void {
  window.localStorage.removeItem(getUserStorageKey(key, userId));
  window.localStorage.removeItem(key);
}
