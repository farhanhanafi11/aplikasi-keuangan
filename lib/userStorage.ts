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
    if (key?.startsWith('budget_rollover_action_')) legacyKeys.push(key);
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
