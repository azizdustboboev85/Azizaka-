const TOKEN_STORAGE_KEY = 'fincore_session_token';

let activePreviewRole: string | null = null;
const authListeners = new Set<(signedIn: boolean) => void>();

function notifyAuthListeners(): void {
  const signedIn = Boolean(getStoredToken());
  for (const listener of authListeners) {
    listener(signedIn);
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  notifyAuthListeners();
}

export function subscribeAuthState(callback: (signedIn: boolean) => void): () => void {
  authListeners.add(callback);
  callback(Boolean(getStoredToken()));
  return () => {
    authListeners.delete(callback);
  };
}

export function setPreviewRoleHeader(roleSlug: string | null) {
  activePreviewRole = roleSlug;
}

export function getPreviewRoleHeader(): string | null {
  return activePreviewRole;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.token) {
    throw new Error(json.error || 'Invalid email or password.');
  }
  activePreviewRole = null;
  setStoredToken(json.token);
}

export async function registerWithEmail(
  fullName: string,
  email: string,
  password: string,
): Promise<void> {
  const resp = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName, email, password }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.token) {
    throw new Error(json.error || 'Unable to create account.');
  }
  activePreviewRole = null;
  setStoredToken(json.token);
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const resp = await authFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json.error || 'Unable to update password.');
  }
}

export const logOut = async (): Promise<void> => {
  activePreviewRole = null;
  setStoredToken(null);
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getStoredToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (activePreviewRole) {
    headers.set('X-Preview-Role', activePreviewRole);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401) {
    await logOut();
  }
  return response;
}
