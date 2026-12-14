import * as Clipboard from 'expo-clipboard';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  type StyleProp,
  Text,
  type ViewStyle,
  TextInput,
  View,
} from 'react-native';

import {
  getRepoInfo,
  listRepos,
  parseRepoUrl,
  pushCommit,
  verifyToken,
  type RepoOption,
} from './src/github';
import { requestUnlock } from './src/lock';
import {
  clearToken,
  DEFAULT_MESSAGE,
  loadMessage,
  loadRepos,
  loadToken,
  saveMessage,
  saveRepos,
  saveToken,
} from './src/storage';
import { colors } from './src/theme';
import type { CommitMode, Repo } from './src/types';

/** Petite marque : deux points verts reliés, comme un graphe de commits. */
function Mark({ size = 44 }: { size?: number }) {
  const dot = size * 0.24;
  return (
    <View
      style={[
        styles.mark,
        { width: size, height: size, borderRadius: size * 0.3 },
      ]}
    >
      <View
        style={{
          width: dot,
          height: dot,
          borderRadius: dot / 2,
          backgroundColor: colors.green,
        }}
      />
      <View style={{ width: 3, height: size * 0.16, backgroundColor: colors.green }} />
      <View
        style={{
          width: dot * 1.4,
          height: dot * 1.4,
          borderRadius: dot,
          backgroundColor: colors.green,
        }}
      />
    </View>
  );
}

/** Bouton avec un retour visuel immediat quand on le touche. */
function Tap({
  onPress,
  style,
  disabled,
  hitSlop,
  children,
}: {
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  hitSlop?: number;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      style={({ pressed }) => [
        style,
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {children}
    </Pressable>
  );
}

function LockScreen({
  error,
  busy,
  onUnlock,
}: {
  error: string | null;
  busy: boolean;
  onUnlock: () => void;
}) {
  return (
    <View style={styles.lockRoot}>
      <Mark size={64} />
      <Text style={styles.lockTitle}>GitMobile</Text>
      <Text style={styles.lockText}>
        {error ?? 'Deverrouille avec le code ou l empreinte du telephone.'}
      </Text>
      <Tap
        style={[styles.button, styles.buttonCommit, styles.lockButton]}
        onPress={onUnlock}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator color="#06210d" size="small" />
        ) : (
          <Text style={styles.buttonCommitText}>Deverrouiller</Text>
        )}
      </Tap>
    </View>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [login, setLogin] = useState<string | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [modeInput, setModeInput] = useState<CommitMode>('empty');
  const [options, setOptions] = useState<RepoOption[] | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [urlMode, setUrlMode] = useState(false);
  const [urlInput, setUrlInput] = useState('');

  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(
    null,
  );
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, ok: boolean) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, ok });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const [locked, setLocked] = useState(true);
  const [lockError, setLockError] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  const leftAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    setLockBusy(true);
    const ok = await requestUnlock();
    setLockBusy(false);
    if (ok) {
      setLocked(false);
      setLockError(null);
    } else {
      setLockError('Verrouille. Touche le bouton pour reessayer.');
    }
  }, []);

  useEffect(() => {
    void unlock();
  }, [unlock]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        leftAt.current = Date.now();
        return;
      }
      if (state === 'active') {
        const away = leftAt.current ? Date.now() - leftAt.current : 0;
        leftAt.current = null;
        if (away > 20000 && !locked) {
          setLocked(true);
          void unlock();
        }
      }
    });
    return () => sub.remove();
  }, [locked, unlock]);

  useEffect(() => {
    (async () => {
      const [savedToken, savedRepos, savedMessage] = await Promise.all([
        loadToken(),
        loadRepos(),
        loadMessage(),
      ]);
      setToken(savedToken);
      setTokenInput(savedToken ?? '');
      setRepos(savedRepos);
      setMessage(savedMessage);
      setReady(true);
      if (savedToken) {
        try {
          setLogin(await verifyToken(savedToken));
        } catch {
          setLogin(null);
        }
      }
    })();
  }, []);

  const persist = useCallback(async (next: Repo[]) => {
    setRepos(next);
    await saveRepos(next);
  }, []);

  const loadOptions = useCallback(
    async (value: string) => {
      setOptions(null);
      setOptionsError(null);
      try {
        setOptions(await listRepos(value));
      } catch (error) {
        setOptions([]);
        setOptionsError(
          error instanceof Error ? error.message : String(error),
        );
      }
    },
    [],
  );

  const onSaveToken = useCallback(async () => {
    const value = tokenInput.trim();
    if (!value) return;
    setBusy(true);
    try {
      const name = await verifyToken(value);
      await saveToken(value);
      setToken(value);
      setLogin(name);
      Alert.alert('Token enregistre', `Connecte comme ${name}.`);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      Alert.alert('Token refuse', text);
    } finally {
      setBusy(false);
    }
  }, [tokenInput]);

  const onForgetToken = useCallback(async () => {
    await clearToken();
    setToken(null);
    setTokenInput('');
    setLogin(null);
    setOptions(null);
  }, []);

  const openAdd = useCallback(() => {
    setAddOpen(true);
    setSearch('');
    setUrlMode(false);
    setUrlInput('');
    if (token) void loadOptions(token);
    else setOptionsError('Ajoute d abord un token GitHub.');
  }, [token, loadOptions]);

  const addOption = useCallback(
    async (option: RepoOption) => {
      if (
        repos.some(
          (r) =>
            `${r.owner}/${r.repo}`.toLowerCase() === option.fullName.toLowerCase(),
        )
      ) {
        Alert.alert('Deja ajoute', 'Ce repo est deja dans la liste.');
        return;
      }
      await persist([
        ...repos,
        {
          id: `${Date.now()}`,
          owner: option.owner,
          repo: option.name,
          branch: option.branch,
          mode: modeInput,
        },
      ]);
      setAddOpen(false);
      showToast(`Ajoute : ${option.fullName}`, true);
    },
    [repos, modeInput, persist, showToast],
  );

  const onAddByUrl = useCallback(async () => {
    if (!token) {
      Alert.alert('Token manquant', 'Ajoute un token GitHub avant un repo.');
      return;
    }
    const parsed = parseRepoUrl(urlInput);
    if (!parsed) {
      Alert.alert('URL invalide', 'Exemple : https://github.com/utilisateur/repo');
      return;
    }
    setBusy(true);
    try {
      const info = await getRepoInfo(token, parsed.owner, parsed.repo);
      await addOption({
        owner: parsed.owner,
        name: info.full_name.split('/')[1] ?? parsed.repo,
        fullName: info.full_name,
        branch: info.default_branch,
        isPrivate: info.private,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      Alert.alert('Repo non ajoute', text);
    } finally {
      setBusy(false);
    }
  }, [token, urlInput, addOption]);

  const onPush = useCallback(
    async (repo: Repo) => {
      if (!token) {
        Alert.alert('Token manquant', 'Ajoute un token GitHub.');
        return;
      }
      if (pendingId !== null) return;
      setPendingId(repo.id);
      // On efface l ancien message pour voir tout de suite que l envoi part.
      setRepos((current) =>
        current.map((r) =>
          r.id === repo.id
            ? { ...r, lastStatus: undefined, lastUrl: undefined }
            : r,
        ),
      );
      showToast('Envoi en cours...', true);
      const text = message.trim() || DEFAULT_MESSAGE;
      try {
        const result = await pushCommit(token, repo, text);
        const stamp = new Date().toLocaleString('fr-FR');
        const next = repos.map((r) =>
          r.id === repo.id
            ? {
                ...r,
                lastStatus: `${result.ok ? 'OK' : 'Erreur'} - ${result.message}`,
                lastPushAt: stamp,
                lastUrl: result.commitUrl,
              }
            : r,
        );
        await persist(next);
        if (!result.ok && result.message.includes('change pendant l envoi')) {
          showToast('La branche a bouge. Touche encore Commit & Push.', false);
        } else {
          showToast(
            result.ok
              ? `Point vert fait : ${repo.owner}/${repo.repo}`
              : `Echec : ${result.message}`,
            result.ok,
          );
        }
      } catch (error) {
        showToast(
          `Echec : ${error instanceof Error ? error.message : String(error)}`,
          false,
        );
      } finally {
        setPendingId(null);
      }
    },
    [token, message, repos, persist, pendingId, showToast],
  );

  const onRemove = useCallback(
    (repo: Repo) => {
      Alert.alert('Retirer le repo ?', `${repo.owner}/${repo.repo}`, [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Retirer',
          style: 'destructive',
          onPress: () => {
            void persist(repos.filter((r) => r.id !== repo.id));
          },
        },
      ]);
    },
    [repos, persist],
  );

  const onToggleMode = useCallback(
    (repo: Repo) => {
      void persist(
        repos.map((r) =>
          r.id === repo.id
            ? { ...r, mode: r.mode === 'empty' ? 'log' : 'empty' }
            : r,
        ),
      );
    },
    [repos, persist],
  );

  const onCopy = useCallback((url: string) => {
    void Clipboard.setStringAsync(url);
    Alert.alert('Copie', 'Lien du commit copie.');
  }, []);

  if (locked) {
    return (
      <View style={styles.root}>
        <ExpoStatusBar style="light" />
        <LockScreen error={lockError} busy={lockBusy} onUnlock={unlock} />
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }

  const query = search.trim().toLowerCase();
  const filtered = (options ?? []).filter((o) =>
    o.fullName.toLowerCase().includes(query),
  );

  return (
    <View style={styles.root}>
      <ExpoStatusBar style="light" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <Mark />
            <View style={styles.headerText}>
              <Text style={styles.title}>GitMobile</Text>
              <Text style={styles.subtitle}>Un bouton, un point vert.</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.label}>Token GitHub</Text>
              <View
                style={[
                  styles.badge,
                  login ? styles.badgeOk : styles.badgeOff,
                ]}
              >
                <Text
                  style={login ? styles.badgeOkText : styles.badgeOffText}
                >
                  {login ? `@${login}` : 'hors ligne'}
                </Text>
              </View>
            </View>
            <TextInput
              style={styles.input}
              value={tokenInput}
              onChangeText={setTokenInput}
              placeholder="github_pat_..."
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <View style={styles.row}>
              <Tap
                style={[styles.button, styles.buttonPrimary]}
                                  onPress={onSaveToken}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.buttonText}>Enregistrer le token</Text>
                  )}
                </Tap>
              {token ? (
                <Tap style={styles.button} onPress={onForgetToken}>
                  <Text style={styles.buttonTextMuted}>Oublier</Text>
                </Tap>
              ) : null}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Message de commit</Text>
            <TextInput
              style={styles.input}
              value={message}
              onChangeText={setMessage}
              onBlur={() => void saveMessage(message.trim() || DEFAULT_MESSAGE)}
              placeholder={DEFAULT_MESSAGE}
              placeholderTextColor={colors.muted}
            />
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Repos ({repos.length})</Text>
            <Tap style={styles.addButton} onPress={openAdd}>
              <Text style={styles.addButtonText}>+ Ajouter</Text>
            </Tap>
          </View>

          {repos.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Aucun repo</Text>
              <Text style={styles.empty}>
                Touche « + Ajouter » et choisis un repo dans la liste.
              </Text>
            </View>
          ) : null}

          {repos.map((repo) => (
            <View key={repo.id} style={styles.repoCard}>
              <View style={styles.repoHead}>
                <Text style={styles.repoName} numberOfLines={1}>
                  {repo.owner}/{repo.repo}
                </Text>
                <Tap onPress={() => onRemove(repo)} hitSlop={10}>
                  <Text style={styles.remove}>Retirer</Text>
                </Tap>
              </View>
              <View style={styles.chipsRow}>
                <View style={styles.metaChip}>
                  <Text style={styles.metaChipText}>{repo.branch}</Text>
                </View>
                <Tap
                  style={[styles.metaChip, styles.metaChipActive]}
                  onPress={() => onToggleMode(repo)}
                  hitSlop={6}
                >
                  <Text style={styles.metaChipText}>
                    {repo.mode === 'empty' ? 'commit vide' : 'ligne log.md'}
                  </Text>
                </Tap>
              </View>

              <Tap
                style={[styles.button, styles.buttonCommit]}
                onPress={() => onPush(repo)}
                disabled={pendingId !== null}
              >
                {pendingId === repo.id ? (
                  <View style={styles.pendingRow}>
                    <ActivityIndicator color="#06210d" size="small" />
                    <Text style={styles.buttonCommitText}>Envoi...</Text>
                  </View>
                ) : (
                  <Text style={styles.buttonCommitText}>Commit & Push</Text>
                )}
              </Tap>

              {repo.lastStatus && pendingId !== repo.id ? (
                <Tap
                  onPress={() =>
                    repo.lastUrl ? onCopy(repo.lastUrl) : undefined
                  }
                >
                  <Text
                    style={[
                      styles.status,
                      repo.lastStatus.startsWith('OK')
                        ? styles.statusOk
                        : styles.statusError,
                    ]}
                  >
                    {repo.lastStatus} · {repo.lastPushAt}
                  </Text>
                </Tap>
              ) : null}
            </View>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>

      {toast ? (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            toast.ok ? styles.toastOk : styles.toastError,
          ]}
        >
          <Text style={styles.toastText}>{toast.text}</Text>
        </View>
      ) : null}

      <Modal visible={addOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.sectionTitle}>Ajouter un repo</Text>
              <Tap onPress={() => setAddOpen(false)} hitSlop={10}>
                <Text style={styles.remove}>Fermer</Text>
              </Tap>
            </View>

            <Text style={styles.label}>Type de commit</Text>
            <View style={styles.row}>
              <Tap
                style={[styles.chip, modeInput === 'empty' ? styles.chipActive : null]}
                onPress={() => setModeInput('empty')}
              >
                <Text style={styles.chipText}>Commit vide</Text>
              </Tap>
              <Tap
                style={[styles.chip, modeInput === 'log' ? styles.chipActive : null]}
                onPress={() => setModeInput('log')}
              >
                <Text style={styles.chipText}>Ligne dans log.md</Text>
              </Tap>
            </View>

            {urlMode ? (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.label}>URL du repo</Text>
                <TextInput
                  style={styles.input}
                  value={urlInput}
                  onChangeText={setUrlInput}
                  placeholder="https://github.com/utilisateur/repo"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <View style={styles.row}>
                  <Tap
                    style={[styles.button, styles.buttonPrimary]}
                    onPress={onAddByUrl}
                    disabled={busy}
                  >
                    <Text style={styles.buttonText}>Ajouter</Text>
                  </Tap>
                  <Tap style={styles.button} onPress={() => setUrlMode(false)}>
                    <Text style={styles.buttonTextMuted}>Liste</Text>
                  </Tap>
                </View>
              </View>
            ) : (
              <>
                <TextInput
                  style={[styles.input, { marginTop: 8 }]}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Chercher un repo..."
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <ScrollView style={styles.options} keyboardShouldPersistTaps="handled">
                  {options === null ? (
                    <ActivityIndicator color={colors.green} style={{ margin: 12 }} />
                  ) : null}
                  {optionsError ? (
                    <Text style={styles.statusError}>{optionsError}</Text>
                  ) : null}
                  {options !== null && !optionsError && filtered.length === 0 ? (
                    <Text style={styles.empty}>Aucun repo trouve.</Text>
                  ) : null}
                  {filtered.map((option) => {
                    const added = repos.some(
                      (r) =>
                        `${r.owner}/${r.repo}`.toLowerCase() ===
                        option.fullName.toLowerCase(),
                    );
                    return (
                      <Tap
                        key={option.fullName}
                        style={[styles.option, added ? styles.optionAdded : null]}
                        onPress={() => addOption(option)}
                        disabled={added}
                      >
                        <Text style={styles.optionName} numberOfLines={1}>
                          {option.fullName}
                        </Text>
                        <Text style={styles.optionMeta}>
                          {added
                            ? 'deja ajoute'
                            : `${option.isPrivate ? 'prive' : 'public'} · ${option.branch}`}
                        </Text>
                      </Tap>
                    );
                  })}
                </ScrollView>
                <Tap onPress={() => setUrlMode(true)} style={{ marginTop: 8 }}>
                  <Text style={styles.link}>Ajouter par URL</Text>
                </Tap>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const topInset =
  Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 24) + 12 : 56;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  loader: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 18 },
  headerText: { flexShrink: 1 },
  content: { padding: 16, paddingTop: topInset, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.3 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1 },
  badgeOk: { borderColor: colors.green, backgroundColor: colors.greenDark },
  badgeOff: { borderColor: colors.border },
  badgeOkText: { color: '#d7ffe2', fontSize: 11, fontWeight: '600' },
  badgeOffText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  label: { color: colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
  },
  row: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  button: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  buttonPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  buttonText: { color: '#fff', fontWeight: '600' },
  buttonTextMuted: { color: colors.muted, fontWeight: '600' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 10,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  addButton: {
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addButtonText: { color: colors.green, fontWeight: '600' },
  empty: { color: colors.muted, fontSize: 13 },
  emptyBox: {
    borderColor: colors.border,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 16,
    gap: 4,
  },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chipsRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  metaChip: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  metaChipActive: { borderColor: colors.green, backgroundColor: colors.greenDark },
  metaChipText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  repoCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
  },
  repoHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  repoName: { color: colors.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  remove: { color: colors.muted, fontSize: 12 },
  repoMeta: { color: colors.muted, fontSize: 12, marginTop: 4 },
  buttonCommit: {
    backgroundColor: colors.green,
    borderColor: colors.green,
    alignItems: 'center',
    marginTop: 12,
    minHeight: 50,
    borderRadius: 12,
  },
  buttonCommitText: { color: '#06210d', fontWeight: '700' },
  status: { fontSize: 12, marginTop: 10 },
  statusOk: { color: colors.green },
  statusError: { color: colors.red, fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  options: { maxHeight: 280, marginTop: 8 },
  option: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  optionAdded: { opacity: 0.45 },
  optionName: { color: colors.text, fontSize: 14, fontWeight: '600' },
  optionMeta: { color: colors.muted, fontSize: 12, marginTop: 2 },
  link: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: { borderColor: colors.green, backgroundColor: colors.greenDark },
  chipText: { color: colors.text, fontSize: 13 },
  lockRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  lockTitle: { color: colors.text, fontSize: 22, fontWeight: '700' },
  lockText: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  lockButton: { marginTop: 8, minWidth: 180 },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.45 },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 24,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toastOk: { backgroundColor: colors.greenDark, borderColor: colors.green },
  toastError: { backgroundColor: '#4a1d1d', borderColor: colors.red },
  toastText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
