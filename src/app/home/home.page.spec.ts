import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../core/auth/services/auth.service';
import { ClimaService } from '../core/services/clima.service';
import { ContextService } from '../core/services/context.service';
import { FarmService } from '../core/services/farm.service';
import { NotificationService } from '../core/services/notification.service';
import { TaskService } from '../core/services/task.service';
import { UserService } from '../core/services/user.service';
import { HomePage } from './home.page';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;
  let router: Router;
  let authServiceMock: { logout: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    authServiceMock = { logout: vi.fn().mockResolvedValue(undefined) };

    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
        {
          provide: FarmService,
          useValue: {
            getFincas: vi.fn().mockReturnValue(
              of([{ id: 'f1', name: 'Paolini', lat: -29.14, lon: -67.46 }])
            ),
            getMyFarms: vi.fn().mockReturnValue(of([])),
          },
        },
        {
          provide: ClimaService,
          useValue: {
            obtenerClimaFinca: vi.fn().mockReturnValue(
              of({
                temperatura: 27,
                condicion: 'Despejado',
                iconoUrl: 'https://openweathermap.org/img/wn/01d@2x.png',
                viento: 14,
                humedad: 42,
              })
            ),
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

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and load weather for farms', () => {
    expect(component).toBeTruthy();
    component.cargarFincas();
    expect(component.fincas.length).toBe(1);
    expect(component.fincas[0].clima?.temperatura).toBe(27);
    expect(component.fincas[0].clima?.condicion).toBe('Despejado');
  });

  it('navigates to profile, preferences, or logs out from avatar menu', () => {
    component.abrirMenuPerfil();
    component.ejecutarAccionPerfil('preferencias');
    component.onMenuPerfilDismiss();
    expect(router.navigate).toHaveBeenCalledWith(['/configuracion'], {
      queryParams: { tab: 'preferencias' },
    });

    component.abrirMenuPerfil();
    component.ejecutarAccionPerfil('logout');
    component.onMenuPerfilDismiss();
    expect(authServiceMock.logout).toHaveBeenCalled();
  });
});
