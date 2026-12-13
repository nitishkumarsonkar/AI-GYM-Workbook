import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { logger } from '../../utils/logger';

type FileSystemModule = {
  cacheDirectory?: string | null;
  documentDirectory?: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean; size?: number } & Record<string, unknown>>;
  makeDirectoryAsync: (uri: string, options?: { intermediates?: boolean }) => Promise<void>;
  readAsStringAsync: (uri: string) => Promise<string>;
  writeAsStringAsync: (uri: string, contents: string) => Promise<void>;
  deleteAsync: (uri: string, options?: { idempotent?: boolean }) => Promise<void>;
  readDirectoryAsync?: (uri: string) => Promise<string[]>;
};

const fs = FileSystem as unknown as FileSystemModule;
const WEB_CACHE_PREFIX = '@gym_file_cache:';

function sanitizeCacheKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function getWebStorageKey(key: string): string {
  return `${WEB_CACHE_PREFIX}${sanitizeCacheKey(key)}`;
}

/**
 * Resolve cache directory lazily so web/SSR/fast-refresh environments never crash at module load.
 * Uses documentDirectory (persists across OS cache purges) with cacheDirectory fallback.
 */
function getAppCacheDir(): string | null {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    const baseDir = fs?.documentDirectory || fs?.cacheDirectory || null;
    return baseDir ? `${baseDir}app-cache/` : null;
  } catch (error) {
    logger.warn('Failed to resolve app cache directory', { error });
    return null;
  }
}

async function ensureCacheDirectory(cacheDir: string): Promise<void> {
  const dirInfo = await fs.getInfoAsync(cacheDir);
  if (!dirInfo.exists) {
    await fs.makeDirectoryAsync(cacheDir, { intermediates: true });
  }
}

function getCacheFileUri(cacheDir: string, key: string): string {
  return `${cacheDir}${sanitizeCacheKey(key)}.json`;
}

/**
 * Read and parse a JSON payload from the file cache (or AsyncStorage on web).
 */
export async function readJsonCache<T>(key: string): Promise<T | null> {
  const cacheDir = getAppCacheDir();

  if (!cacheDir) {
    try {
      const raw = await AsyncStorage.getItem(getWebStorageKey(key));
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch (error) {
      logger.warn('Failed to read JSON cache from AsyncStorage', { key, error });
      return null;
    }
  }

  try {
    const fileUri = getCacheFileUri(cacheDir, key);
    const info = await fs.getInfoAsync(fileUri);
    if (!info.exists) {
      return null;
    }
    const raw = await fs.readAsStringAsync(fileUri);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch (error) {
    logger.warn('Failed to read JSON cache file', { key, error });
    return null;
  }
}

/**
 * Serialize and write a JSON payload to the file cache (or AsyncStorage on web).
 */
export async function writeJsonCache<T>(key: string, data: T): Promise<void> {
  const serialized = JSON.stringify(data);
  const cacheDir = getAppCacheDir();

  if (!cacheDir) {
    try {
      await AsyncStorage.setItem(getWebStorageKey(key), serialized);
    } catch (error) {
      logger.warn('Failed to write JSON cache to AsyncStorage', { key, error });
    }
    return;
  }

  try {
    await ensureCacheDirectory(cacheDir);
    const fileUri = getCacheFileUri(cacheDir, key);
    await fs.writeAsStringAsync(fileUri, serialized);
  } catch (error) {
    logger.warn('Failed to write JSON cache file', { key, error });
  }
}

/**
 * Remove a cached JSON entry if it exists.
 */
export async function removeJsonCache(key: string): Promise<void> {
  const cacheDir = getAppCacheDir();

  if (!cacheDir) {
    try {
      await AsyncStorage.removeItem(getWebStorageKey(key));
    } catch (error) {
      logger.warn('Failed to remove JSON cache from AsyncStorage', { key, error });
    }
    return;
  }

  try {
    const fileUri = getCacheFileUri(cacheDir, key);
    await fs.deleteAsync(fileUri, { idempotent: true });
  } catch (error) {
    logger.warn('Failed to remove JSON cache file', { key, error });
  }
}

/**
 * Remove all cached JSON entries whose sanitized key starts with the given prefix.
 */
export async function clearJsonCacheByPrefix(prefix: string): Promise<void> {
  const safePrefix = sanitizeCacheKey(prefix);
  const cacheDir = getAppCacheDir();

  if (!cacheDir) {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const targetPrefix = `${WEB_CACHE_PREFIX}${safePrefix}`;
      const matching = allKeys.filter((k) => k.startsWith(targetPrefix));
      if (matching.length > 0) {
        await AsyncStorage.multiRemove(matching);
      }
    } catch (error) {
      logger.warn('Failed to clear prefixed JSON cache from AsyncStorage', { prefix, error });
    }
    return;
  }

  try {
    const dirInfo = await fs.getInfoAsync(cacheDir);
    if (!dirInfo.exists || !fs.readDirectoryAsync) return;
    const files = await fs.readDirectoryAsync(cacheDir);
    const matchingFiles = files.filter(
      (name) => name.startsWith(safePrefix) && name.endsWith('.json'),
    );
    await Promise.all(
      matchingFiles.map((name) =>
        fs.deleteAsync(`${cacheDir}${name}`, { idempotent: true }),
      ),
    );
  } catch (error) {
    logger.warn('Failed to clear prefixed JSON cache files', { prefix, error });
  }
}
