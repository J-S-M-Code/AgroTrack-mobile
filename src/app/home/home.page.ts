import { Component, inject, ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule, DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { 
  IonHeader, IonToolbar, IonContent, IonButtons, IonMenuButton, 
  IonIcon, IonBadge, IonAvatar, IonButton, IonCard, IonCardHeader, 
  IonCardTitle, IonCardSubtitle, IonCardContent, IonTitle, IonSpinner,
  IonPopover, ViewWillEnter
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { 
  notificationsOutline, locationOutline, cloudOutline, waterOutline,
  closeOutline, checkmarkCircleOutline, alertCircleOutline, calendarOutline,
  businessOutline, personOutline, optionsOutline, logOutOutline,
  chevronForwardOutline, close
} from 'ionicons/icons';
import { AuthService } from '../core/auth/services/auth.service';
import { FarmService } from '../core/services/farm.service';
import { ClimaService } from '../core/services/clima.service';
import { ContextService } from '../core/services/context.service';
import { NotificationService } from '../core/services/notification.service';
import { TaskService } from '../core/services/task.service';
import { Finca } from '../core/models/finca.model';
import { Tarea } from '../core/models/tarea.model';
import { UserService } from '../core/services/user.service';

import { FincaMinimapComponent } from '../shared/components/finca-minimap/finca-minimap.component';
import { TempUnitPipe } from '../shared/pipes/temp-unit.pipe';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  standalone: true,
  imports: [
    CommonModule, DatePipe, IonHeader, IonToolbar, IonContent, IonButtons, 
    IonMenuButton, IonIcon, IonBadge, IonAvatar, IonButton, 
    IonCard, IonCardHeader, IonCardTitle, IonCardSubtitle, 
    IonCardContent, IonTitle, IonSpinner, IonPopover,
    FincaMinimapComponent, TempUnitPipe
  ],
})
export class HomePage implements ViewWillEnter {
  authService = inject(AuthService);
  farmService = inject(FarmService);
  climaService = inject(ClimaService);
  contextService = inject(ContextService);
  notificationService = inject(NotificationService);
  taskService = inject(TaskService);
  userService = inject(UserService);
  cdr = inject(ChangeDetectorRef);
  router = inject(Router);
  
  fincas: Finca[] = [];
  isLoading = true;
  usuarioNombre = '';
  usuarioNombreCompleto = '';
  usuarioEmail = '';
  errorMessage = '';

  isNotificacionesModalOpen = false;
  notifPopoverEvent: Event | undefined;
  isPerfilMenuOpen = false;
  perfilPopoverEvent: Event | undefined;
  private accionPerfilPendiente: 'perfil' | 'preferencias' | 'logout' | null = null;
  cargandoNotificaciones = false;
  tareasPendientes: Tarea[] = [];

  constructor() {
    addIcons({ 
      notificationsOutline, locationOutline, cloudOutline, waterOutline,
      closeOutline, checkmarkCircleOutline, alertCircleOutline, calendarOutline,
      businessOutline, personOutline, optionsOutline, logOutOutline,
      chevronForwardOutline, close
    });
  }

  ionViewWillEnter() {
    // Asegurar que limpiamos el contexto de finca al volver al dashboard
    this.contextService.clearFarmContext();
    this.notificationService.loadGlobalPendingCounts();
    this.notificationService.syncFarmTaskSubscriptions();
    this.cargarUsuario();
    this.cargarFincas();
  }

  obtenerNombreFinca(tarea: Tarea): string {
    if (tarea.finca && tarea.finca.trim() !== '' && tarea.finca !== tarea.fincaId) {
      return tarea.finca;
    }
    if (tarea.fincaId) {
      const finca = this.fincas.find((f) => String(f.id) === String(tarea.fincaId));
      if (finca?.name) return finca.name;
    }
    return 'Finca';
  }

  abrirModalNotificaciones(event?: Event) {
    this.notifPopoverEvent = event;
    this.isNotificacionesModalOpen = true;
    this.cargandoNotificaciones = true;
    this.taskService.getMyAssignedTasks().subscribe({
      next: (tareas) => {
        this.tareasPendientes = (tareas || []).filter(
          (t) => t.rawStatus === 'CREATED'
        );
        this.cargandoNotificaciones = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.cargandoNotificaciones = false;
        this.cdr.detectChanges();
      },
    });
  }

  cerrarModalNotificaciones() {
    this.isNotificacionesModalOpen = false;
  }

  marcarNotificacionesLeidas() {
    this.notificationService.resetTasksCount();
    this.notificationService.resetCount();
    this.cerrarModalNotificaciones();
  }

  async abrirTareaDesdeNotificacion(tarea: Tarea) {
    this.cerrarModalNotificaciones();
    if (tarea.fincaId) {
      const fincaEncontrada = this.fincas.find(
        (f) => String(f.id) === String(tarea.fincaId)
      );
      if (fincaEncontrada) {
        this.contextService.setFarmContext(fincaEncontrada);
      } else {
        try {
          const finca = await firstValueFrom(
            this.farmService.getFincaById(tarea.fincaId)
          );
          if (finca) {
            this.contextService.setFarmContext(finca);
          }
        } catch (e) {
          console.warn('No se pudo establecer el contexto de la finca', e);
        }
      }
    }
    this.router.navigate(['/tareas', tarea.id]);
  }

  cargarUsuario() {
    this.userService.getCurrentUser().subscribe({
      next: (user) => {
        this.usuarioNombre = user.name;
        this.usuarioNombreCompleto = user.lastName
          ? `${user.name} ${user.lastName}`
          : user.name;
        this.usuarioEmail = user.email || '';
        this.cdr.detectChanges(); // Forzar renderizado
      },
      error: (err) => {
        console.error('Error cargando usuario:', err);
        this.cdr.detectChanges();
      }
    });
  }

  abrirMenuPerfil(event?: Event) {
    this.perfilPopoverEvent = event;
    this.accionPerfilPendiente = null;
    this.isPerfilMenuOpen = true;
  }

  cerrarMenuPerfil() {
    this.isPerfilMenuOpen = false;
  }

  ejecutarAccionPerfil(accion: 'perfil' | 'preferencias' | 'logout') {
    this.accionPerfilPendiente = accion;
    this.isPerfilMenuOpen = false;
  }

  onMenuPerfilDismiss() {
    this.isPerfilMenuOpen = false;
    const accion = this.accionPerfilPendiente;
    this.accionPerfilPendiente = null;

    if (accion === 'perfil') {
      void this.router.navigate(['/configuracion'], {
        queryParams: { tab: 'perfil' },
      });
    } else if (accion === 'preferencias') {
      void this.router.navigate(['/configuracion'], {
        queryParams: { tab: 'preferencias' },
      });
    } else if (accion === 'logout') {
      this.contextService.clearFarmContext();
      void this.authService.logout();
    }
  }

  cargarFincas() {
    this.isLoading = true;
    this.errorMessage = '';
    this.cdr.detectChanges();
    
    this.farmService.getFincas().subscribe({
      next: (fincas) => {
        this.fincas = fincas;
        this.isLoading = false;
        this.cdr.detectChanges(); // Forzar renderizado
        this.cargarClimaFincas(fincas);
      },
      error: (err) => {
        console.error('Error cargando fincas:', err);
        this.errorMessage = err.message || 'Error al conectar con el servidor';
        this.isLoading = false;
        this.cdr.detectChanges();
      }
    });
  }

  private cargarClimaFincas(fincas: Finca[]) {
    fincas.forEach((finca) => {
      const coords = this.resolverCoordenadasFinca(finca);
      if (!coords) return;

      this.climaService
        .obtenerClimaFinca(finca.id, coords.lat, coords.lon)
        .subscribe({
          next: (clima) => {
            if (clima) {
              finca.clima = clima;
              this.cdr.detectChanges();
            }
          },
          error: () => {},
        });
    });
  }

  private resolverCoordenadasFinca(
    finca: Finca
  ): { lat: number; lon: number } | null {
    if (
      typeof finca.lat === 'number' &&
      typeof finca.lon === 'number' &&
      !isNaN(finca.lat) &&
      !isNaN(finca.lon) &&
      (finca.lat !== 0 || finca.lon !== 0)
    ) {
      return { lat: finca.lat, lon: finca.lon };
    }
    if (Array.isArray(finca.polygon) && finca.polygon.length > 0) {
      let sumLat = 0;
      let sumLon = 0;
      let count = 0;
      for (const pt of finca.polygon) {
        if (Array.isArray(pt) && pt.length >= 2) {
          sumLat += Number(pt[0]);
          sumLon += Number(pt[1]);
          count++;
        }
      }
      if (count > 0) {
        return { lat: sumLat / count, lon: sumLon / count };
      }
    }
    return null;
  }

  seleccionarFinca(finca: Finca) {
    this.contextService.setFarmContext(finca);
    this.router.navigate(['/mapa']);
  }
}
