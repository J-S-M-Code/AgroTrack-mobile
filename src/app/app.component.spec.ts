import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppComponent } from './app.component';
import { AuthService } from './core/auth/services/auth.service';
import { ContextService } from './core/services/context.service';
import { NetworkService } from './core/services/network.service';
import { NotificationService } from './core/services/notification.service';
import { SyncService } from './core/services/sync.service';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            authStatus$: new BehaviorSubject<boolean>(false).asObservable(),
            logout: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ContextService,
          useValue: {
            isFarmContext$: new BehaviorSubject<boolean>(false).asObservable(),
            selectedFarm$: new BehaviorSubject<any>(null).asObservable(),
            userRole$: new BehaviorSubject<string>('').asObservable(),
            clearFarmContext: vi.fn(),
          },
        },
        {
          provide: NotificationService,
          useValue: {
            unreadCount$: of(0),
            unreadTasksCount$: of(0),
          },
        },
        {
          provide: NetworkService,
          useValue: {
            isOnline$: new BehaviorSubject<boolean>(true).asObservable(),
            isOnlineSnapshot: true,
            checkStatus: vi.fn().mockResolvedValue(true),
          },
        },
        {
          provide: SyncService,
          useValue: {
            pendingCount$: of(0),
            isSyncing$: of(false),
            lastSyncAt$: of(null),
            operations$: of([]),
            processQueue: vi.fn().mockResolvedValue(undefined),
            retryOperation: vi.fn().mockResolvedValue(undefined),
            discardOperation: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(app).toBeTruthy();
    fixture.destroy();
  });
});
