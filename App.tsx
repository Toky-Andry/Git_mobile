import * as Clipboard from 'expo-clipboard';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { getRepoInfo, parseRepoUrl, pushCommit, verifyToken } from './src/github';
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
  const [urlInput, setUrlInput] = useState('');
  const [modeInput, setModeInput] = useState<CommitMode>('empty');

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
  }, []);

  const onAddRepo = useCallback(async () => {
    if (!token) {
      Alert.alert('Token manquant', 'Ajoute un token GitHub avant un repo.');
      return;
    }
    const parsed = parseRepoUrl(urlInput);
    if (!parsed) {
      Alert.alert('URL invalide', 'Exemple : https://github.com/utilisateur/repo');
      return;
    }
    if (repos.some((r) => r.owner === parsed.owner && r.repo === parsed.repo)) {
      Alert.alert('Deja ajoute', 'Ce repo est deja dans la liste.');
      return;
    }
    setBusy(true);
    try {
      const info = await getRepoInfo(token, parsed.owner, parsed.repo);
      const next: Repo[] = [
        ...repos,
        {
          id: `${Date.now()}`,
          owner: parsed.owner,
          repo: info.full_name.split('/')[1] ?? parsed.repo,
          branch: info.default_branch,
          mode: modeInput,
        },
      ];
      await persist(next);
      setAddOpen(false);
      setUrlInput('');
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      Alert.alert('Repo non ajoute', text);
    } finally {
      setBusy(false);
    }
  }, [token, urlInput, repos, modeInput, persist]);

  const onPush = useCallback(
    async (repo: Repo) => {
      if (!token) {
        Alert.alert('Token manquant', 'Ajoute un token GitHub.');
        return;
      }
      setPendingId(repo.id);
      const text = message.trim() || DEFAULT_MESSAGE;
      const result = await pushCommit(token, repo, text);
      const stamp = new Date().toLocaleString('fr-FR');
      const next = repos.map((r) =>
        r.id === repo.id
          ? {
              ...r,
              lastStatus: `${result.ok ? 'OK' : 'Erreur'} - ${result.message}`,
              lastPushAt: stamp,
            }
          : r,
      );
      await persist(next);
      setPendingId(null);
    },
    [token, message, repos, persist],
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

  if (!ready) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator color={colors.green} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ExpoStatusBar style="light" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>GitMobile</Text>
          <Text style={styles.subtitle}>
            Un bouton, un commit, un point vert sur GitHub.
          </Text>

          <View style={styles.card}>
            <Text style={styles.label}>Token GitHub</Text>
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
            <Text style={styles.hint}>
              {login ? `Connecte : ${login}` : 'Aucun compte connecte'}
            </Text>
            <View style={styles.row}>
              <Pressable
                style={[styles.button, styles.buttonPrimary]}
                onPress={onSaveToken}
                disabled={busy}
              >
                <Text style={styles.buttonText}>Enregistrer le token</Text>
              </Pressable>
              {token ? (
                <Pressable style={styles.button} onPress={onForgetToken}>
                  <Text style={styles.buttonTextMuted}>Oublier</Text>
                </Pressable>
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
            <Pressable style={styles.addButton} onPress={() => setAddOpen(true)}>
              <Text style={styles.addButtonText}>+ Ajouter</Text>
            </Pressable>
          </View>

          {repos.length === 0 ? (
            <Text style={styles.empty}>
              Aucun repo. Ajoute une URL GitHub pour commencer.
            </Text>
          ) : null}

          {repos.map((repo) => (
            <View key={repo.id} style={styles.repoCard}>
              <View style={styles.repoHead}>
                <Text style={styles.repoName}>
                  {repo.owner}/{repo.repo}
                </Text>
                <Pressable onPress={() => onRemove(repo)} hitSlop={10}>
                  <Text style={styles.remove}>Retirer</Text>
                </Pressable>
              </View>
              <Text style={styles.repoMeta}>
                branche {repo.branch} - mode{' '}
                {repo.mode === 'empty' ? 'commit vide' : 'ligne dans log.md'}
              </Text>

              <View style={styles.row}>
                <Pressable
                  style={[styles.button, styles.buttonCommit]}
                  onPress={() => onPush(repo)}
                  disabled={pendingId !== null}
                >
                  {pendingId === repo.id ? (
                    <ActivityIndicator color="#06210d" size="small" />
                  ) : (
                    <Text style={styles.buttonCommitText}>Commit & Push</Text>
                  )}
                </Pressable>
                <Pressable
                  style={styles.button}
                  onPress={() => onToggleMode(repo)}
                >
                  <Text style={styles.buttonTextMuted}>Changer le mode</Text>
                </Pressable>
              </View>

              {repo.lastStatus ? (
                <Pressable
                  onPress={() =>
                    repo.lastStatus?.includes('https://') &&
                    onCopy(`https://github.com/${repo.owner}/${repo.repo}`)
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
                    {repo.lastStatus}
                    {repo.lastPushAt ? ` - ${repo.lastPushAt}` : ''}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={addOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Ajouter un repo</Text>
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
            <Text style={styles.label}>Type de commit</Text>
            <View style={styles.row}>
              <Pressable
                style={[
                  styles.chip,
                  modeInput === 'empty' ? styles.chipActive : null,
                ]}
                onPress={() => setModeInput('empty')}
              >
                <Text style={styles.chipText}>Commit vide</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.chip,
                  modeInput === 'log' ? styles.chipActive : null,
                ]}
                onPress={() => setModeInput('log')}
              >
                <Text style={styles.chipText}>Ligne dans log.md</Text>
              </Pressable>
            </View>
            <View style={styles.row}>
              <Pressable
                style={[styles.button, styles.buttonPrimary]}
                onPress={onAddRepo}
                disabled={busy}
              >
                <Text style={styles.buttonText}>Ajouter</Text>
              </Pressable>
              <Pressable style={styles.button} onPress={() => setAddOpen(false)}>
                <Text style={styles.buttonTextMuted}>Annuler</Text>
              </Pressable>
            </View>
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
  content: { padding: 16, paddingTop: topInset, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 26, fontWeight: '700' },
  subtitle: { color: colors.muted, marginTop: 4, marginBottom: 16 },
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  label: { color: colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
  input: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
  },
  row: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  button: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 42,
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
    marginBottom: 8,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  addButton: {
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  addButtonText: { color: colors.green, fontWeight: '600' },
  empty: { color: colors.muted, marginBottom: 12 },
  repoCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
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
    minWidth: 130,
    alignItems: 'center',
  },
  buttonCommitText: { color: '#06210d', fontWeight: '700' },
  status: { fontSize: 12, marginTop: 8 },
  statusOk: { color: colors.green },
  statusError: { color: colors.red },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 4,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: { borderColor: colors.green, backgroundColor: colors.greenDark },
  chipText: { color: colors.text, fontSize: 13 },
});
