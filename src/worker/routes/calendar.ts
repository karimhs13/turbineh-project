import { Hono } from 'hono';
import { parseBusinessDate } from '../../shared/datetime';
import {
  CheckBusinessDayQuerySchema,
  CreateCalendarSchema,
  CreateHolidaySchema,
  ListCalendarsQuerySchema,
  UpdateCalendarSchema,
} from '../../shared/schemas/calendar';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Calendario laboral y festivos (FR-28, NFR-20, RB-03).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ComunicacionesFacade`.
 */
export const calendarRoutes = new Hono<AppEnv>();

calendarRoutes.get('/', authSession, async (c) => {
  const query = ListCalendarsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  const items = await authorization.listCalendars(requireAuth(c).actor, query, requestContext(c));
  return c.json({ items }, 200);
});

calendarRoutes.post('/', authSession, async (c) => {
  const input = CreateCalendarSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const calendar = await authorization.createCalendar(requireAuth(c).actor, input, requestContext(c));
  return c.json({ calendar }, 201);
});

// Ruta estática registrada ANTES de `/:id` para evitar colisión de parámetro.
calendarRoutes.get('/check-business-day', authSession, async (c) => {
  const query = CheckBusinessDayQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.checkBusinessDay(
    requireAuth(c).actor,
    parseBusinessDate(query.fecha),
    query.pais,
    requestContext(c),
  );
  return c.json(result, 200);
});

calendarRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const calendar = await authorization.getCalendar(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ calendar }, 200);
});

calendarRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateCalendarSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const calendar = await authorization.updateCalendar(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ calendar }, 200);
});

calendarRoutes.post('/:id/holidays', authSession, async (c) => {
  const input = CreateHolidaySchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const holiday = await authorization.addCalendarHoliday(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ holiday }, 201);
});

calendarRoutes.delete('/:id/holidays/:holidayId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.deleteCalendarHoliday(
    requireAuth(c).actor,
    c.req.param('id'),
    c.req.param('holidayId'),
    requestContext(c),
  );
  return c.json(result, 200);
});
