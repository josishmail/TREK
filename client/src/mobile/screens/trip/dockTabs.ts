import { Map as MapIcon, TrainFront, Ticket, Wallet, PackageCheck, Route } from 'lucide-react'
import type { ComponentType } from 'react'

/**
 * Which trip sections get a seat in the phone dock, and in which order.
 *
 * The dock is a fixed 62px pill with `justify-around` and no overflow, so seats are
 * a real budget, not a preference: at 375px it measures 343px, 315px of it usable,
 * and every circle is 42px. Five sections plus More leave 9px between them. A sixth
 * takes that down to 3px, which is not a gap any thumb can aim at.
 *
 * Hence DOCK_CAP. Everything past it surfaces as a tile in the More sheet, which is
 * where files, collaboration and plugin tabs have always lived — except a plugin
 * that ranks itself ahead of `plan` (leadingDockTabs).
 *
 * This list is the ONE source for both sides. It used to be two hand-kept copies
 * (one here, one in MMehrSheet), and extending only one of them showed the same tab
 * in the dock AND as a tile.
 */
export const DOCK_PRIORITY: DockTab[] = [
  { id: 'plan', icon: MapIcon },
  { id: 'roadtrip', icon: Route },
  { id: 'transports', icon: TrainFront },
  { id: 'buchungen', icon: Ticket },
  { id: 'finanzplan', icon: Wallet },
  { id: 'listen', icon: PackageCheck },
]

/**
 * What the dock draws in a seat. A lucide icon is a forwardRef object; a core tab may
 * carry a hand-written glyph taking lucide's props instead (the Journey journal), and a
 * plugin tab carries whatever `resolvePluginIcon` returned. Narrow this to `LucideIcon`
 * and that union stops being assignable.
 */
export type DockIcon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>

/** A seat in the dock: the section's id and the icon its circle is drawn from. */
export type DockTab = { id: string; icon: DockIcon }

/** Seats beside the More button. */
export const DOCK_CAP = 5

/**
 * The sections a trip-page plugin put ahead of the trip itself, in tab order.
 *
 * A plugin picks its place in the tab bar with `capabilities.tripPage.position`
 * (useTripPlanner splices it in); `position: 0` is the only value that puts it
 * ahead of `plan`. The dock is the front of that order, so such a section leads
 * it — a section named by the operator outranks a default one, and the core seat
 * that no longer fits gives way from the tail into the More sheet.
 */
export function leadingDockTabs(tabs: ReadonlyArray<{ id: string; icon?: DockIcon }>): DockTab[] {
  const plan = tabs.findIndex(tab => tab.id === 'plan')
  if (plan <= 0) return []
  return tabs.slice(0, plan).flatMap(tab => (tab.icon ? [{ id: tab.id, icon: tab.icon }] : []))
}

/**
 * The dock's seats for a trip, given the tabs that are actually enabled.
 *
 * Priority order decides who is cut, not enabled order: with the road trip addon on,
 * the packing list moves into the More sheet rather than the drive never getting a
 * seat. Turning the addon off puts it straight back.
 */
export function pickDockTabs(
  enabledTabIds: ReadonlySet<string>,
  leading: readonly DockTab[] = [],
): DockTab[] {
  const lead = leading.filter(tab => enabledTabIds.has(tab.id))
  const leadIds = new Set(lead.map(tab => tab.id))
  return [
    ...lead,
    ...DOCK_PRIORITY.filter(tab => enabledTabIds.has(tab.id) && !leadIds.has(tab.id)),
  ].slice(0, DOCK_CAP)
}

/** The ids that got a seat, for the More sheet to leave out. */
export function dockTabIds(enabledTabIds: ReadonlySet<string>, leading: readonly DockTab[] = []): Set<string> {
  return new Set(pickDockTabs(enabledTabIds, leading).map(tab => tab.id))
}
