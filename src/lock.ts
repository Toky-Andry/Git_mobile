import * as LocalAuthentication from 'expo-local-authentication';

/** Vrai si le telephone a un code (PIN, schema, mot de passe) ou une biometrie. */
export async function isLockAvailable(): Promise<boolean> {
  try {
    const [hardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hardware && enrolled;
  } catch {
    return false;
  }
}

/**
 * Demande le deverrouillage du telephone (empreinte, puis code en secours).
 * Renvoie true si le telephone n'a aucun verrou : on ne bloque pas l'app.
 */
export async function requestUnlock(): Promise<boolean> {
  if (!(await isLockAvailable())) return true;

  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Deverrouiller GitMobile',
      cancelLabel: 'Annuler',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
