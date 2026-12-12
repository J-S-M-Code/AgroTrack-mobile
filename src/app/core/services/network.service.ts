import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { Network, ConnectionStatus } from '@capacitor/network';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class NetworkService implements OnDestroy {
  private onlineSubject = new BehaviorSubject<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  private connectionTypeSubject = new BehaviorSubject<string>('unknown');
  private hardwareConnected =
    typeof navigator !== 'undefined' ? navigator.onLine : true;

  readonly isOnline$: Observable<boolean> = this.onlineSubject.asObservable();
  readonly connectionType$: Observable<string> =
    this.connectionTypeSubject.asObservable();

  private listenerHandle: { remove: () => Promise<void> } | null = null;
  private recoveryTimer: ReturnType<typeof setInterval> | null = null;
  private probeInFlight = false;
  private windowOnlineHandler = () => {
    this.updateStatus(true, 'unknown');
    void this.probeBackendReachability();
  };
  private windowOfflineHandler = () => this.updateStatus(false, 'none');

  constructor() {
    void this.init();
  }

  get isOnlineSnapshot(): boolean {
    return this.onlineSubject.value;
  }

  get isHardwareConnected(): boolean {
    return this.hardwareConnected;
  }

  reportNetworkFailure(): void {
    if (this.onlineSubject.value) {
      this.onlineSubject.next(false);
    }
    this.startRecoveryProbe();
  }

  reportNetworkSuccess(): void {
    this.hardwareConnected = true;
    this.stopRecoveryProbe();
    if (!this.onlineSubject.value) {
      this.onlineSubject.next(true);
    }
  }

  isNetworkError(err: any): boolean {
    return (
      !this.isOnlineSnapshot ||
      err?.name === 'TimeoutError' ||
      (err?.status ?? 0) === 0
    );
  }

  async checkStatus(): Promise<boolean> {
    try {
      const status = await Network.getStatus();
      this.hardwareConnected = status.connected;
      if (!status.connected) {
        this.updateStatus(false, status.connectionType);
        return false;
      }
      if (!this.onlineSubject.value) {
        return this.probeBackendReachability();
      }
      this.updateStatus(true, status.connectionType);
      return true;
    } catch {
      const fallback = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (!fallback) {
        this.updateStatus(false, 'none');
        return false;
      }
      if (!this.onlineSubject.value) {
        return this.probeBackendReachability();
      }
      this.updateStatus(true, 'unknown');
      return true;
    }
  }

  async probeBackendReachability(): Promise<boolean> {
    if (this.probeInFlight || typeof fetch === 'undefined') {
      return this.onlineSubject.value;
    }
    this.probeInFlight = true;
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), 3000)
      : null;

    try {
      const res = await fetch(`${environment.apiUrl}/auth/login`, {
        method: 'OPTIONS',
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (res && res.status > 0) {
        this.reportNetworkSuccess();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      this.probeInFlight = false;
    }
  }

  private startRecoveryProbe(): void {
    if (this.recoveryTimer !== null) return;
    this.recoveryTimer = setInterval(() => {
      if (this.onlineSubject.value) {
        this.stopRecoveryProbe();
        return;
      }
      if (this.hardwareConnected) {
        void this.probeBackendReachability();
      }
    }, 4000);
  }

  private stopRecoveryProbe(): void {
    if (this.recoveryTimer !== null) {
      clearInterval(this.recoveryTimer);
      this.recoveryTimer = null;
    }
  }

  private async init(): Promise<void> {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.windowOnlineHandler);
      window.addEventListener('offline', this.windowOfflineHandler);
    }

    try {
      const status = await Network.getStatus();
      this.updateStatus(status.connected, status.connectionType);

      this.listenerHandle = await Network.addListener(
        'networkStatusChange',
        (next: ConnectionStatus) => {
          this.updateStatus(next.connected, next.connectionType);
          if (next.connected) {
            void this.probeBackendReachability();
          }
        }
      );
    } catch {
      // Fallback en navegadores sin plugin nativo
    }
  }

  private updateStatus(connected: boolean, connectionType: string): void {
    this.hardwareConnected = connected;
    if (!connected) {
      this.stopRecoveryProbe();
    }
    if (this.onlineSubject.value !== connected) {
      this.onlineSubject.next(connected);
    }
    if (this.connectionTypeSubject.value !== connectionType) {
      this.connectionTypeSubject.next(connectionType);
    }
  }

  ngOnDestroy(): void {
    this.stopRecoveryProbe();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.windowOnlineHandler);
      window.removeEventListener('offline', this.windowOfflineHandler);
    }
    if (this.listenerHandle) {
      void this.listenerHandle.remove();
    }
  }
}
