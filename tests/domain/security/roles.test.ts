import { describe, expect, it } from 'vitest';
import { AccessControlService } from '../../../src/domain/security/access-control';
import {
  createRol,
  listPermisos,
  PERMISOS,
  Rol,
  RolAdministrador,
  RolLector,
  RolSuperadministrador,
} from '../../../src/domain/security/roles';

describe('Jerarquía inclusiva de roles (RB-01)', () => {
  const lector = new RolLector();
  const admin = new RolAdministrador();
  const superadmin = new RolSuperadministrador();

  it('herencia de clases Rol <|-- RolLector <|-- RolAdministrador <|-- RolSuperadministrador', () => {
    expect(lector).toBeInstanceOf(Rol);
    expect(admin).toBeInstanceOf(RolLector);
    expect(superadmin).toBeInstanceOf(RolAdministrador);
    expect(superadmin).toBeInstanceOf(RolLector);
  });

  it('niveles de autoridad estrictamente crecientes 1 < 2 < 3', () => {
    expect([lector.nivelAutoridad, admin.nivelAutoridad, superadmin.nivelAutoridad]).toEqual([1, 2, 3]);
    expect(superadmin.esIgualOSuperiorA(admin)).toBe(true);
    expect(admin.esIgualOSuperiorA(superadmin)).toBe(false);
    expect(lector.esIgualOSuperiorA(lector)).toBe(true);
  });

  it('todo permiso de Lector está en Administrador y todo permiso de Administrador está en Superadministrador', () => {
    for (const permiso of lector.getPermisos()) expect(admin.tienePermiso(permiso)).toBe(true);
    for (const permiso of admin.getPermisos()) expect(superadmin.tienePermiso(permiso)).toBe(true);
    expect(admin.getPermisos().size).toBeGreaterThan(lector.getPermisos().size);
    expect(superadmin.getPermisos().size).toBeGreaterThan(admin.getPermisos().size);
  });

  it('Lector NO tiene users.read ni audit.read', () => {
    expect(lector.tienePermiso(PERMISOS.USERS_READ)).toBe(false);
    expect(lector.tienePermiso(PERMISOS.AUDIT_READ)).toBe(false);
    expect(lector.tienePermiso(PERMISOS.SESSION_SELF_READ)).toBe(true);
    expect(lector.tienePermiso(PERMISOS.SYSTEM_HEALTH_READ)).toBe(true);
  });

  it('Administrador tiene users.create pero NO users.manage_superadmin', () => {
    expect(admin.tienePermiso(PERMISOS.USERS_CREATE)).toBe(true);
    expect(admin.tienePermiso(PERMISOS.AUDIT_READ)).toBe(true);
    expect(admin.tienePermiso(PERMISOS.USERS_MANAGE_SUPERADMIN)).toBe(false);
  });

  it('Superadministrador sí tiene users.manage_superadmin', () => {
    expect(superadmin.tienePermiso(PERMISOS.USERS_MANAGE_SUPERADMIN)).toBe(true);
  });

  it('createRol construye la subclase correcta y listPermisos es estable y ordenado', () => {
    expect(createRol('LECTOR')).toBeInstanceOf(RolLector);
    expect(createRol('ADMINISTRADOR')).toBeInstanceOf(RolAdministrador);
    expect(createRol('SUPERADMINISTRADOR')).toBeInstanceOf(RolSuperadministrador);
    const permisos = listPermisos('SUPERADMINISTRADOR');
    expect(permisos).toEqual([...permisos].sort());
    expect(permisos).toHaveLength(Object.keys(PERMISOS).length);
  });
});

describe('AccessControlService — punto único de decisión', () => {
  const acl = new AccessControlService();

  it('autoriza o deniega según el rol, indicando el permiso requerido', () => {
    expect(acl.can({ id: 'u1', rol: 'ADMINISTRADOR' }, PERMISOS.USERS_READ)).toEqual({
      allowed: true,
      permisoRequerido: PERMISOS.USERS_READ,
    });
    const denied = acl.can({ id: 'u2', rol: 'LECTOR' }, PERMISOS.USERS_READ);
    expect(denied.allowed).toBe(false);
    expect(denied.permisoRequerido).toBe(PERMISOS.USERS_READ);
  });

  it('canManageTargetRole exige users.manage_superadmin para objetivos SUPERADMINISTRADOR', () => {
    expect(acl.canManageTargetRole({ id: 'a', rol: 'ADMINISTRADOR' }, 'SUPERADMINISTRADOR').allowed).toBe(false);
    expect(acl.canManageTargetRole({ id: 'a', rol: 'ADMINISTRADOR' }, 'LECTOR').allowed).toBe(true);
    expect(acl.canManageTargetRole({ id: 's', rol: 'SUPERADMINISTRADOR' }, 'SUPERADMINISTRADOR').allowed).toBe(true);
    expect(acl.canManageTargetRole({ id: 'l', rol: 'LECTOR' }, 'LECTOR').allowed).toBe(false);
  });
});
