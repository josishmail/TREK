import { PluginGuards } from '../../nest-rpc/plugin-guards.service';
import { BadParams, ForbiddenResource } from '../../nest-rpc/rpc-errors';
import { PluginController, PluginMethod } from '../../nest-rpc/rpc-kit/decorators';
import type { PluginRpcContext } from '../../nest-rpc/rpc-kit/types';
import { num, str, rowIdParam } from '../../nest-rpc/rpc-params';
import { RealtimeService } from '../realtime/realtime.service';
import { AssignmentsService } from './assignments.service';

/** Assigning a place to a day counts as a DAY edit in the app, not an edit of its own. */
const DAY_EDIT_ACTION = 'day_edit';

/** "HH:MM", null/'' to clear, undefined to keep. */
function time(v: unknown, name: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const t = str(v, name);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new BadParams(`${name} must be HH:MM`);
  return t;
}

/**
 * The itinerary surface a plugin may reach (#plugins).
 *
 * Both the day AND the place have to belong to the trip. AssignmentsService does not
 * check that itself, the controllers do, so it is reproduced here: without it a
 * plugin could cross-link another trip's rows.
 */
@PluginController()
export class ItineraryRpc {
  constructor(
    private readonly assignments: AssignmentsService,
    private readonly realtime: RealtimeService,
    private readonly guards: PluginGuards,
  ) {}

  @PluginMethod('itinerary.assign', { permission: 'db:write:itinerary' })
  async assign(params: Record<string, unknown>, ctx: PluginRpcContext): Promise<unknown> {
    const tripId = rowIdParam(params.tripId, 'tripId');
    const dayId = rowIdParam(params.dayId, 'dayId');
    const placeId = rowIdParam(params.placeId, 'placeId');
    const actor = this.guards.requireActor(ctx, 'itinerary');
    const notes = params.notes === undefined || params.notes === null ? null : str(params.notes, 'notes');
    await this.guards.requireTripEdit(tripId, actor, DAY_EDIT_ACTION);
    if (!(await this.assignments.dayExists(dayId, tripId)))
      throw new ForbiddenResource(`no day ${dayId} on trip ${tripId}`);
    if (!(await this.assignments.placeExists(placeId, tripId)))
      throw new ForbiddenResource(`no place ${placeId} on trip ${tripId}`);
    const assignment = await this.assignments.createAssignment(dayId, placeId, notes);
    this.realtime.broadcast(tripId, 'assignment:created', { assignment });
    await this.assignments.reconcile(tripId);
    return assignment;
  }

  /**
   * A visit's own start and end ("HH:MM", or null to clear), the plugin twin of
   * PUT /assignments/:id/time and the update_assignment_time MCP tool: an omitted
   * field keeps what is stored, and a start that moved re-sorts the day.
   */
  @PluginMethod('itinerary.setTime', { permission: 'db:write:itinerary' })
  async setTime(params: Record<string, unknown>, ctx: PluginRpcContext): Promise<unknown> {
    const tripId = rowIdParam(params.tripId, 'tripId');
    const assignmentId = rowIdParam(params.assignmentId, 'assignmentId');
    const actor = this.guards.requireActor(ctx, 'itinerary');
    const placeTime = time(params.placeTime, 'placeTime');
    const endTime = time(params.endTime, 'endTime');
    await this.guards.requireTripEdit(tripId, actor, DAY_EDIT_ACTION);
    const existing = await this.assignments.getAssignmentForTrip(assignmentId, tripId);
    if (!existing) throw new ForbiddenResource(`no assignment ${assignmentId} on trip ${tripId}`);
    const { assignment, reordered, vias } = await this.assignments.updateTime(
      assignmentId,
      placeTime !== undefined ? placeTime : existing.assignment_time,
      endTime !== undefined ? endTime : existing.assignment_end_time,
    );
    // Same three events as the REST route, so open planners re-sort with it.
    this.realtime.broadcast(tripId, 'assignment:updated', { assignment });
    if (reordered) this.realtime.broadcast(tripId, 'assignment:reordered', reordered);
    if (vias) this.realtime.broadcast(tripId, 'roadtripVia:changed', vias);
    await this.assignments.reconcile(tripId);
    return assignment;
  }

  /**
   * Moves a visit to another day of the same trip (PUT /assignments/:id/move).
   * With placeTime and/or endTime it also sets the visit's times in the same
   * transaction (omitted keeps, null clears), so a refused time moves nothing.
   */
  @PluginMethod('itinerary.move', { permission: 'db:write:itinerary' })
  async move(params: Record<string, unknown>, ctx: PluginRpcContext): Promise<unknown> {
    const tripId = rowIdParam(params.tripId, 'tripId');
    const assignmentId = rowIdParam(params.assignmentId, 'assignmentId');
    const dayId = rowIdParam(params.dayId, 'dayId');
    const orderIndex = params.orderIndex === undefined || params.orderIndex === null ? null : num(params.orderIndex, 'orderIndex');
    const placeTime = time(params.placeTime, 'placeTime');
    const endTime = time(params.endTime, 'endTime');
    const actor = this.guards.requireActor(ctx, 'itinerary');
    await this.guards.requireTripEdit(tripId, actor, DAY_EDIT_ACTION);
    const existing = await this.assignments.getAssignmentForTrip(assignmentId, tripId);
    if (!existing) throw new ForbiddenResource(`no assignment ${assignmentId} on trip ${tripId}`);
    if (!(await this.assignments.dayExists(dayId, tripId)))
      throw new ForbiddenResource(`no day ${dayId} on trip ${tripId}`);
    if (placeTime === undefined && endTime === undefined) {
      const { assignment, oldDayId } = await this.assignments.moveAssignment(assignmentId, dayId, orderIndex);
      this.realtime.broadcast(tripId, 'assignment:moved', { assignment, oldDayId: Number(oldDayId), newDayId: dayId });
      await this.assignments.reconcile(tripId);
      return assignment;
    }
    const { assignment, oldDayId, reordered, vias } = await this.assignments.moveWithTime(
      assignmentId,
      dayId,
      orderIndex,
      placeTime !== undefined ? placeTime : existing.assignment_time,
      endTime !== undefined ? endTime : existing.assignment_end_time,
    );
    // The REST client sees a move then a time edit; send the same pair.
    this.realtime.broadcast(tripId, 'assignment:moved', { assignment, oldDayId: Number(oldDayId), newDayId: dayId });
    this.realtime.broadcast(tripId, 'assignment:updated', { assignment });
    if (reordered) this.realtime.broadcast(tripId, 'assignment:reordered', reordered);
    if (vias) this.realtime.broadcast(tripId, 'roadtripVia:changed', vias);
    await this.assignments.reconcile(tripId);
    return assignment;
  }

  @PluginMethod('itinerary.unassign', { permission: 'db:write:itinerary' })
  async unassign(params: Record<string, unknown>, ctx: PluginRpcContext): Promise<unknown> {
    const tripId = rowIdParam(params.tripId, 'tripId');
    const assignmentId = rowIdParam(params.assignmentId, 'assignmentId');
    const actor = this.guards.requireActor(ctx, 'itinerary');
    await this.guards.requireTripEdit(tripId, actor, DAY_EDIT_ACTION);
    const existing = await this.assignments.getAssignmentForTrip(assignmentId, tripId);
    if (!existing) throw new ForbiddenResource(`no assignment ${assignmentId} on trip ${tripId}`);
    await this.assignments.deleteAssignment(assignmentId);
    // The dayId is what the client reducer keys the eviction on. Without it nothing
    // leaves the day, so keep the payload shape identical to the REST/MCP delete.
    this.realtime.broadcast(tripId, 'assignment:deleted', { assignmentId, dayId: existing.day_id });
    // Create, delete, move and time re-mirror the linked journey skeletons afterwards,
    // in the controller and the MCP tool alike; reorder, transport and participants do
    // not. Without it an open journey keeps the removed place until the next reload.
    await this.assignments.reconcile(tripId);
    return { deleted: true };
  }
}
