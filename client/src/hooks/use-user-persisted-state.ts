import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export type PersistedStateValidator<T> = (value: unknown) => value is T;

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function getUserPersistedStateKey(userId: string, stateName: string) {
  return `ui-state:${encodeURIComponent(userId)}:${stateName}`;
}

export function readPersistedState<T>(
  key: string,
  fallback: T,
  validate: PersistedStateValidator<T>,
  storage?: KeyValueStorage,
): T {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    const raw = target?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const value: unknown = JSON.parse(raw);
    return validate(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writePersistedState<T>(
  key: string,
  value: T,
  storage?: KeyValueStorage,
): boolean {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
    target?.setItem(key, JSON.stringify(value));
    return !!target;
  } catch {
    // The page remains usable when browser storage is unavailable or full.
    return false;
  }
}

export function useUserPersistedState<T>(
  userId: string | null | undefined,
  stateName: string,
  initialValue: T,
  validate: PersistedStateValidator<T>,
): [T, Dispatch<SetStateAction<T>>] {
  const storageKey = userId ? getUserPersistedStateKey(userId, stateName) : null;
  const [value, setValue] = useState<T>(() =>
    storageKey ? readPersistedState(storageKey, initialValue, validate) : initialValue,
  );
  const [loadedKey, setLoadedKey] = useState<string | null>(storageKey);

  useEffect(() => {
    if (loadedKey === storageKey) return;
    setValue(
      storageKey
        ? readPersistedState(storageKey, initialValue, validate)
        : initialValue,
    );
    setLoadedKey(storageKey);
  }, [storageKey, loadedKey, initialValue, validate]);

  useEffect(() => {
    if (!storageKey || loadedKey !== storageKey) return;
    writePersistedState(storageKey, value);
  }, [storageKey, loadedKey, value]);

  return [value, setValue];
}
