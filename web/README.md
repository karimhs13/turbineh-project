# Turbine: prototipo visual

Prototipo navegable de la interfaz de Turbine, hecho solo con HTML, CSS y JavaScript. **No hay servidor ni base de datos**: los datos son ficticios y los cambios se guardan en el navegador de quien lo usa. Sigue las pantallas, la navegación y las reglas de [`doc/entrega3/report/DisenoInterfaz.md`](../doc/entrega3/report/DisenoInterfaz.md).

## Cómo abrirlo

- **Descargando el repositorio:** abre `web/index.html` con doble clic. No hace falta instalar nada.
- **Con GitHub Pages:** en el repositorio, *Settings → Pages*, elige la rama y la carpeta raíz. La web queda en `https://<usuario>.github.io/<repositorio>/web/`. Con una cuenta gratuita, GitHub Pages solo funciona en repositorios públicos.

Sin conexión a internet funciona igual; solo cambia la tipografía (se usa la del sistema).

## Usuarios de prueba

En la pantalla de inicio de sesión hay un botón por usuario. Vale cualquier contraseña.

| Usuario | Rol | Qué puede probar |
|---|---|---|
| Ana Ruiz (`ana@turbineh.com`) | Lector | Trabajo diario, clientes de su cartera, emitir facturas, resolver un fallo de entrega, conciliar cobros, registrar bajas |
| Pablo Serrano (`pablo@turbineh.com`) | Administrador | Lo anterior en su cartera, más resolver aprobaciones, la bandeja de administración y anonimizar datos personales |

También se puede entrar directamente con `index.html?usuario=ana` o `index.html?usuario=pablo`.

«Restablecer datos de ejemplo», en el menú, devuelve todo al punto de partida.

## Recorridos que se pueden probar

| Recorrido | Dónde empieza | Casos de uso |
|---|---|---|
| Iniciar sesión, correo fuera del dominio, recuperar contraseña | Inicio de sesión | CU-01, CU-02 |
| Ver lo pendiente de hoy y abrir cada elemento donde se resuelve | Trabajo diario | CU-38 |
| Avisos: marcar como leído, atender una alerta, preferencias | Avisos | CU-39 |
| Buscar clientes y facturas de la cartera; acceso denegado fuera de ella | Buscador, Clientes | CU-11, CU-12 |
| Editar la ficha, añadir y desactivar contactos, comentar con adjunto | Ficha de Talleres Arnedo | CU-08, CU-09, CU-13 |
| Emitir una factura; bloqueo por datos fiscales (Bodegas Lazcano) | Ficha o Facturas | CU-20, CU-21, CU-22 |
| Pedir aprobación por importe (Ana) y aprobarla o rechazarla (Pablo) | Nueva factura, Aprobaciones | CU-26, CU-27 |
| Resolver el fallo de entrega de la F-2026-0141 corrigiendo el correo de Luis | Trabajo diario | CU-23, CU-24 |
| Conciliar a mano un cobro retenido y revertir una conciliación | Cobros | CU-35, CU-36 |
| Registrar una baja manteniendo el recobro | Ficha del cliente | CU-17 |
| Anonimizar los datos personales de un contacto (Pablo) | Ficha de Transportes Ebro Norte | CU-54 |

## Qué no es

- No tiene reglas de negocio reales ni control de acceso: el filtro de cartera y los permisos se simulan en el navegador.
- El umbral de aprobación (3.000 €) y el aviso de importe atípico son valores de ejemplo; en el diseño son parámetros configurables (FR-49, CU-21 FA-1).
- Las pantallas sin boceto en la Entrega 3 (alta de cliente, suscripción, incidencias) no están, salvo la bandeja de aprobaciones, que se incluye en versión sencilla para cerrar el circuito de aprobación.

## Estructura

| Archivo | Contenido |
|---|---|
| `index.html` | Página única |
| `css/app.css` | Estilos y adaptación a móvil |
| `js/datos.js` | Datos de ejemplo de partida |
| `js/app.js` | Rutas, pantallas y acciones simuladas |
