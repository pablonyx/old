'use client';

import { useState } from 'react';
import { CalendarDays, RefreshCcw, MoreHorizontal, Globe, Clock } from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@/shared/ui/button';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { useSchedules } from '@/features/schedules/hooks';
import { useSuites } from '@/features/suites/hooks';
import { useTimezone } from '@/features/schedules/hooks/useTimezone';
import { Card } from '@/shared/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { ScheduleModal } from '@/features/schedules/components/schedule-modal';
import { DeleteScheduleDialog } from '@/features/schedules/components/delete-schedule-dialog';
import type { BackendAppFeaturesSchedulesSchemasScheduleRead } from '@/generated';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import { TableEmptyState } from '@/shared/ui/table-empty-state';
import { Title } from '@/shared/ui/Title';
import { getTimezoneAbbreviation } from '@/shared/utils/time';
import { Calendar } from 'lucide-react';

type ViewMode = 'list' | 'day' | 'week';

export default function SchedulesPage() {
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedSchedule, setSelectedSchedule] = useState<BackendAppFeaturesSchedulesSchemasScheduleRead | undefined>(undefined);

  const { data: schedules = [], isLoading, refetch } = useSchedules();
  const { data: suites = [] } = useSuites({});
  const { toggleTimezone, isUTC } = useTimezone();

  // Helper function to get suite name by id
  const getSuiteName = (suiteId: number) => {
    const suite = suites.find(s => s.id === suiteId);
    return suite?.name || `Suite ${suiteId}`;
  };

  // Get human-readable schedule frequency based on cron
  const getFrequencyText = (cron: string) => {
    if (cron.includes('* * * * *')) return 'Every minute';
    if (cron.includes('0 * * * *')) return 'Hourly';
    if (cron.includes('0 0 * * *')) return 'Daily';
    if (cron.includes('0 0 * * 0')) return 'Weekly (Sundays)';
    if (cron.includes('0 0 1 * *')) return 'Monthly';
    return 'Custom';
  };

  /** Make sure we always work with a real Date instance. */
  const toDate = (d: string | Date) => (d instanceof Date ? d : new Date(d));

  // Format the next run date
  const formatNextRun = (raw: string | Date | null | undefined, scheduleTimezone?: string) => {
    if (!raw) return 'Not scheduled';

    const date = toDate(raw);
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // Get timezone abbreviation for display
    const timeSuffix = isUTC ? ' UTC' : ` ${getTimezoneAbbreviation(date, scheduleTimezone)}`;

    if (date.toDateString() === now.toDateString()) {
      return `Today at ${format(date, 'h:mm a')}${timeSuffix}`;
    } else if (date.toDateString() === tomorrow.toDateString()) {
      return `Tomorrow at ${format(date, 'h:mm a')}${timeSuffix}`;
    } else {
      return format(date, "MMM d, yyyy 'at' h:mm a") + timeSuffix;
    }
  };

  const handleOpenCreateModal = () => {
    setSelectedSchedule(undefined);
    setIsScheduleModalOpen(true);
  };

  const handleOpenEditModal = (schedule: BackendAppFeaturesSchedulesSchemasScheduleRead) => {
    setSelectedSchedule(schedule);
    setIsScheduleModalOpen(true);
  };

  const handleOpenDeleteModal = (schedule: BackendAppFeaturesSchedulesSchemasScheduleRead) => {
    setSelectedSchedule(schedule);
    setIsDeleteModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsScheduleModalOpen(false);
    setIsDeleteModalOpen(false);
    setSelectedSchedule(undefined);
    // Refresh data after modal is closed
    refetch();
  };

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Schedules' }
      ]}
    >
      <div className="py-4 gap-y-4 flex flex-col">
        <div className="flex justify-between items-center">
          <Title removeMargin title="Schedules" />
          <Button variant="outline" size="sm" onClick={handleOpenCreateModal}>
            <CalendarDays className="mr-2 h-4 w-4" />
            New Schedule
          </Button>
        </div>
        <div className="flex justify-between">
          <div className="flex space-x-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
            >
              <RefreshCcw className="h-4 w-4 mr-1" />
              Refresh
            </Button>

            <Button
              variant={isUTC ? "outline" : "secondary"}
              size="sm"
              onClick={toggleTimezone}
              className="flex items-center gap-2"
            >
              {isUTC ? <Globe className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              <span>{isUTC ? 'UTC' : 'Local Time'}</span>
            </Button>
          </div>

          <div className="flex space-x-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedDate(new Date())}
            >
              Today
            </Button>

            <div className="flex rounded-md overflow-hidden border border-gray-300">
              <Button
                variant={viewMode === 'day' ? 'secondary' : 'ghost'}
                size="sm"
                className="rounded-none border-0"
                onClick={() => setViewMode('day')}
              >
                Day
              </Button>
              <Button
                variant={viewMode === 'week' ? 'secondary' : 'ghost'}
                size="sm"
                className="rounded-none border-0"
                onClick={() => setViewMode('week')}
              >
                Week
              </Button>
              <Button
                variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                size="sm"
                className="rounded-none border-0"
                onClick={() => setViewMode('list')}
              >
                List
              </Button>
            </div>
          </div>
        </div>

        {/* List View */}
        {viewMode === 'list' && (
          <Table>
            <TableHeader>
              <TableRow isHeader>
                <TableHead>Test Suite</TableHead>
                <TableHead>Frequency</TableHead>
                <TableHead>Next Scheduled Run</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-sm text-gray-500">Loading schedules...</TableCell>
                </TableRow>
              ) : schedules.length === 0 ? (
                <TableEmptyState
                  icon={Calendar}
                  title="No scheduled tests"
                  description="Create a schedule to automatically run your test suites"
                  colSpan={5}
                  action={{
                    label: "Add Schedule",
                    onClick: handleOpenCreateModal,
                    variant: "outline"
                  }}
                />
              ) : (
                schedules.map((schedule) => (
                  <TableRow key={schedule.id}>
                    <TableCell className="whitespace-nowrap text-sm font-medium text-gray-900">
                      {getSuiteName(schedule.suite_id)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-gray-500">
                      {getFrequencyText(schedule.cron)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-gray-500">
                      {formatNextRun(schedule.next_run_at, schedule.timezone)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-gray-500">
                      <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${schedule.active ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}`}>
                        {schedule.active ? 'Active' : 'Inactive'}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-gray-500 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleOpenEditModal(schedule)}>
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-red-600"
                              onClick={() => handleOpenDeleteModal(schedule)}
                            >
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}

        {/* Day View */}
        {viewMode === 'day' && (
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-3 bg-white rounded-md border p-4">
              {/* Mini calendar would go here */}
              <div className="text-center p-4 border rounded">
                <p className="text-lg font-medium mb-2">{format(selectedDate, 'MMMM yyyy')}</p>
                <p>Mini Calendar Component</p>
                <p className="mt-2 text-sm text-blue-600">{format(selectedDate, 'EEEE, MMMM d, yyyy')}</p>
              </div>
            </div>
            <div className="col-span-9 bg-white rounded-md border">
              <div className="p-4 border-b">
                <h3 className="text-lg font-medium">{format(selectedDate, 'EEEE, MMMM d, yyyy')}</h3>
              </div>
              <div className="p-4 space-y-2">
                {schedules
                  .filter(schedule => {
                    // If it's a daily schedule, show it on every day
                    if (schedule.cron.includes('0 0 * * *') && schedule.active) {
                      return true;
                    }

                    // Otherwise, only show if next_run_at matches this day
                    return (
                      schedule.next_run_at &&
                      format(toDate(schedule.next_run_at), 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd')
                    );
                  })
                  .map(schedule => (
                    <Card key={schedule.id} className="p-3 border-l-4 border-l-blue-500">
                      <div className="font-medium">{getSuiteName(schedule.suite_id)}</div>
                      <div className="text-sm text-gray-500">
                        {schedule.next_run_at ?
                          format(toDate(schedule.next_run_at), 'h:mm a') + (isUTC ? ' UTC' : ` ${getTimezoneAbbreviation(toDate(schedule.next_run_at), schedule.timezone)}`)
                          : 'No time scheduled'
                        }
                      </div>
                    </Card>
                  ))}
                {(() => {
                  // Count as empty only if there are no daily schedules and no matching next_run_at
                  const hasDaily = schedules.some(s => s.cron.includes('0 0 * * *') && s.active);
                  const hasMatchingDate = schedules.some(s =>
                    s.next_run_at &&
                    format(toDate(s.next_run_at), 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd')
                  );
                  return !hasDaily && !hasMatchingDate && (
                    <p className="text-center text-gray-500 py-6">No scheduled tests for this day</p>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Week View - Placeholder */}
        {viewMode === 'week' && (
          <div className="bg-white rounded-md border">
            <div className="p-4 border-b flex justify-between items-center">
              <h3 className="text-lg font-medium">Week of {format(selectedDate, 'MMM d, yyyy')}</h3>
              <div className="flex space-x-2">
                <Button variant="outline" size="sm" onClick={() => {
                  const prev = new Date(selectedDate);
                  prev.setDate(prev.getDate() - 7);
                  setSelectedDate(prev);
                }}>
                  Previous Week
                </Button>
                <Button variant="outline" size="sm" onClick={() => {
                  const next = new Date(selectedDate);
                  next.setDate(next.getDate() + 7);
                  setSelectedDate(next);
                }}>
                  Next Week
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-7">
              {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day) => (
                <div key={day} className="border-r last:border-r-0 border-b p-1">
                  <div className="text-center font-medium p-2">{day}</div>
                </div>
              ))}
              {Array.from({ length: 7 }).map((_, i) => {
                const date = new Date(selectedDate);
                // Adjust to start from Sunday
                const currentDay = selectedDate.getDay();
                date.setDate(date.getDate() - currentDay + i);

                return (
                  <div key={i} className="border-r last:border-r-0 min-h-[300px] p-2">
                    <div className="text-right text-gray-500 text-sm mb-2">{format(date, 'd')}</div>
                    <div className="space-y-2">
                      {schedules
                        .filter(schedule => {
                          // If it's a daily schedule, show it on every day
                          if (schedule.cron.includes('0 0 * * *') && schedule.active) {
                            return true;
                          }

                          // Otherwise, only show if next_run_at matches this day
                          return (
                            schedule.next_run_at &&
                            format(toDate(schedule.next_run_at), 'yyyy-MM-dd') === format(date, 'yyyy-MM-dd')
                          );
                        })
                        .map(schedule => (
                          <Card key={schedule.id} className="p-2 text-sm border-l-4 border-l-blue-500">
                            <div className="font-medium truncate">{getSuiteName(schedule.suite_id)}</div>
                            <div className="text-xs text-gray-500">
                              {schedule.next_run_at ?
                                format(toDate(schedule.next_run_at), 'h:mm a') + (isUTC ? ' UTC' : ` ${getTimezoneAbbreviation(toDate(schedule.next_run_at), schedule.timezone)}`)
                                : 'No time'
                              }
                            </div>
                          </Card>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Schedule Modal */}
        <ScheduleModal
          isOpen={isScheduleModalOpen}
          onClose={handleCloseModal}
          existingSchedule={selectedSchedule}
        />

        {/* Delete Confirmation Modal */}
        {selectedSchedule && (
          <DeleteScheduleDialog
            isOpen={isDeleteModalOpen}
            onClose={handleCloseModal}
            schedule={selectedSchedule}
            suiteName={getSuiteName(selectedSchedule.suite_id)}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
