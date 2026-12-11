import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextService } from '../core/services/context.service';
import { FarmService } from '../core/services/farm.service';
import { NotificationService } from '../core/services/notification.service';
import { TaskService } from '../core/services/task.service';
import { UserService } from '../core/services/user.service';
import { HomePage } from './home.page';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: FarmService,
          useValue: {
            getMyFarms: vi.fn().mockReturnValue(of([])),
          },
        },
        {
          provide: ContextService,
          useValue: {
            clearFarmContext: vi.fn(),
            setSelectedFarm: vi.fn(),
          },
        },
        {
          provide: NotificationService,
          useValue: {
            unreadCount$: of(0),
            unreadTasksCount$: of(0),
            globalPendingTasksCount$: of(0),
            loadGlobalPendingCounts: vi.fn(),
            syncFarmTaskSubscriptions: vi.fn(),
          },
        },
        {
          provide: TaskService,
          useValue: {
            getMyAssignedTasks: vi.fn().mockReturnValue(of([])),
          },
        },
        {
          provide: UserService,
          useValue: {
            getCurrentUser: vi.fn().mockReturnValue(of({ id: 'u1', name: 'Owner', lastName: 'Test' })),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
