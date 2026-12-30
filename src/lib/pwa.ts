import { registerSW } from 'virtual:pwa-register';

export interface PwaUpdateState {
  offlineReady: boolean;
  needRefresh: boolean;
  checking: boolean;
  lastCheckedAt: string | null;
}

type Listener = (state: PwaUpdateState) => void;

let state: PwaUpdateState = {
  offlineReady: false,
  needRefresh: false,
  checking: false,
  lastCheckedAt: null,
};

const listeners = new Set<Listener>();
let swRegistration: ServiceWorkerRegistration | undefined;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function emit() {
  for (const listener of listeners) {
    listener({ ...state });
  }
}

export function initPwaAutoUpdate() {
  if (typeof window === 'undefined') return;

  updateSWFn = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration;
      state = { ...state, lastCheckedAt: new Date().toISOString() };
      emit();

      // Automatically check for updates whenever user brings the tablet app back to foreground
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void checkForPwaUpdate();
        }
      });

      // Also check every 30 minutes while open
      window.setInterval(() => {
        void checkForPwaUpdate();
      }, 30 * 60 * 1000);
    },
    onOfflineReady() {
      state = { ...state, offlineReady: true };
      emit();
    },
    onNeedRefresh() {
      state = { ...state, needRefresh: true };
      emit();
    },
  });
}

export async function checkForPwaUpdate(): Promise<'updated' | 'latest' | 'unsupported'> {
  if (!swRegistration) {
    return 'unsupported';
  }
  state = { ...state, checking: true };
  emit();
  try {
    await swRegistration.update();
    state = {
      ...state,
      checking: false,
      lastCheckedAt: new Date().toISOString(),
    };
    emit();
    return state.needRefresh ? 'updated' : 'latest';
  } catch {
    state = { ...state, checking: false };
    emit();
    return 'latest';
  }
}

export async function applyPwaUpdate(): Promise<void> {
  if (updateSWFn) {
    await updateSWFn(true);
  } else {
    window.location.reload();
  }
}

export function subscribePwaState(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}
