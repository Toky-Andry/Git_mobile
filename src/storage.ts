import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { Repo } from './types';

const TOKEN_KEY = 'gitmobile.token';
const REPOS_KEY = 'gitmobile.repos';
const MESSAGE_KEY = 'gitmobile.message';

export const DEFAULT_MESSAGE = 'chore: activite du jour';

export async function loadToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function clearToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function loadRepos(): Promise<Repo[]> {
  const raw = await AsyncStorage.getItem(REPOS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Repo[]) : [];
  } catch {
    return [];
  }
}

export async function saveRepos(repos: Repo[]): Promise<void> {
  await AsyncStorage.setItem(REPOS_KEY, JSON.stringify(repos));
}

export async function loadMessage(): Promise<string> {
  return (await AsyncStorage.getItem(MESSAGE_KEY)) ?? DEFAULT_MESSAGE;
}

export async function saveMessage(message: string): Promise<void> {
  await AsyncStorage.setItem(MESSAGE_KEY, message);
}
